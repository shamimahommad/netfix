package net.mugdho.customer.core.storage

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import net.mugdho.customer.BuildConfig

private object CustomerKeystoreCipher {
    private const val ALIAS = "mugdho_customer_token_aes_v1"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"

    private fun getOrCreateKey(): SecretKey? = runCatching {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return@runCatching it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(
                ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        gen.generateKey()
    }.getOrNull()

    fun encrypt(plain: String): String {
        if (plain.isEmpty()) return ""
        val key = getOrCreateKey() ?: throw IllegalStateException("Keystore key unavailable")
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val iv = cipher.iv
        val encrypted = cipher.doFinal(plain.toByteArray(StandardCharsets.UTF_8))
        val ivB64 = Base64.encodeToString(iv, Base64.NO_WRAP)
        val dataB64 = Base64.encodeToString(encrypted, Base64.NO_WRAP)
        return "enc:$ivB64:$dataB64"
    }

    fun decrypt(stored: String?): String? {
        if (stored.isNullOrBlank() || !stored.startsWith("enc:")) return null
        return runCatching {
            val parts = stored.removePrefix("enc:").split(":", limit = 2)
            if (parts.size != 2) return@runCatching null
            val key = getOrCreateKey() ?: return@runCatching null
            val iv = Base64.decode(parts[0], Base64.NO_WRAP)
            val data = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
            String(cipher.doFinal(data), StandardCharsets.UTF_8)
        }.getOrNull()
    }
}

class TokenStore(context: Context) {
    private val prefs: SharedPreferences =
        context.getSharedPreferences("mugdho_customer_prefs", Context.MODE_PRIVATE)

    private val _themeMode = MutableStateFlow(prefs.getString(KEY_THEME_MODE, "system") ?: "system")
    val themeMode: StateFlow<String> = _themeMode.asStateFlow()

    private val _isLoggedIn = MutableStateFlow(hasActiveSession())
    val isLoggedIn: StateFlow<Boolean> = _isLoggedIn.asStateFlow()

    fun getAccessToken(): String? = CustomerKeystoreCipher.decrypt(prefs.getString(KEY_ACCESS_TOKEN, null))?.takeIf { it.isNotBlank() }

    fun getRefreshToken(): String? = CustomerKeystoreCipher.decrypt(prefs.getString(KEY_REFRESH_TOKEN, null))?.takeIf { it.isNotBlank() }

    fun saveTokens(accessToken: String?, refreshToken: String?) {
        prefs.edit().apply {
            if (!accessToken.isNullOrBlank()) putString(KEY_ACCESS_TOKEN, CustomerKeystoreCipher.encrypt(accessToken))
            if (!refreshToken.isNullOrBlank()) putString(KEY_REFRESH_TOKEN, CustomerKeystoreCipher.encrypt(refreshToken))
        }.apply()
        _isLoggedIn.value = hasActiveSession()
    }

    fun markCookieAuthenticated() {
        prefs.edit().putBoolean(KEY_COOKIE_SESSION, true).apply()
        _isLoggedIn.value = true
    }

    fun hasActiveSession(): Boolean {
        return !getAccessToken().isNullOrBlank() ||
            !getRefreshToken().isNullOrBlank() ||
            (prefs.getBoolean(KEY_COOKIE_SESSION, false) && !getRawCookies().isNullOrEmpty())
    }

    fun getApiBaseUrl(): String = normalizeBaseUrl(BuildConfig.API_BASE_URL)

    fun resolveAssetUrl(pathOrUrl: String?): String? {
        val raw = pathOrUrl?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        if (raw.startsWith("http://") || raw.startsWith("https://")) return raw
        val origin = getApiOrigin()
        return if (raw.startsWith("/")) "$origin$raw" else "$origin/$raw"
    }

    fun getApiOrigin(): String {
        val base = getApiBaseUrl()
        return base.replace(Regex("/api/v1/?$"), "").trimEnd('/')
    }

    fun saveCompanyBranding(name: String?, logoUrl: String?, supportPhone: String?) {
        prefs.edit()
            .putString(KEY_COMPANY_NAME, name ?: "Broadband ISP")
            .putString(KEY_COMPANY_LOGO, logoUrl)
            .putString(KEY_SUPPORT_PHONE, supportPhone)
            .apply()
    }

    fun getCompanyName(): String = prefs.getString(KEY_COMPANY_NAME, null) ?: "Mugdho"
    fun getCompanyLogoUrl(): String? = prefs.getString(KEY_COMPANY_LOGO, null)
    fun getSupportPhone(): String? = prefs.getString(KEY_SUPPORT_PHONE, null)

    fun saveRememberedCredentials(remember: Boolean, login: String, secret: String) {
        prefs.edit().apply {
            putBoolean(KEY_REMEMBER_ME, remember)
            if (remember) {
                putString(KEY_SAVED_LOGIN, login)
                putString(KEY_SAVED_SECRET, CustomerKeystoreCipher.encrypt(secret))
            } else {
                remove(KEY_SAVED_LOGIN)
                remove(KEY_SAVED_SECRET)
            }
        }.apply()
    }

    fun isRememberMe(): Boolean = prefs.getBoolean(KEY_REMEMBER_ME, false)
    fun getSavedLogin(): String = prefs.getString(KEY_SAVED_LOGIN, "") ?: ""
    fun getSavedSecret(): String = CustomerKeystoreCipher.decrypt(prefs.getString(KEY_SAVED_SECRET, null)) ?: ""

    fun setThemeMode(mode: String) {
        prefs.edit().putString(KEY_THEME_MODE, mode).apply()
        _themeMode.value = mode
    }

    fun getOrCreateDeviceId(): String {
        val existing = prefs.getString(KEY_DEVICE_ID, null)?.takeIf { it.isNotBlank() }
        if (existing != null) return existing
        val created = UUID.randomUUID().toString()
        prefs.edit().putString(KEY_DEVICE_ID, created).apply()
        return created
    }

    fun saveCookies(entries: Set<String>) {
        val encrypted = entries.mapNotNull { entry ->
            runCatching { CustomerKeystoreCipher.encrypt(entry) }.getOrNull()
        }.toSet()
        prefs.edit().putStringSet(KEY_COOKIES, encrypted).apply()
    }

    fun getRawCookies(): Set<String>? {
        val raw = prefs.getStringSet(KEY_COOKIES, emptySet()).orEmpty()
        return raw.mapNotNull { CustomerKeystoreCipher.decrypt(it) }.toSet()
    }

    fun clearSession() {
        prefs.edit()
            .remove(KEY_ACCESS_TOKEN)
            .remove(KEY_REFRESH_TOKEN)
            .remove(KEY_COOKIES)
            .putBoolean(KEY_COOKIE_SESSION, false)
            .apply()
        _isLoggedIn.value = false
    }

    companion object {
        private const val KEY_ACCESS_TOKEN = "access_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_COOKIE_SESSION = "cookie_session"
        private const val KEY_COOKIES = "cookies_set"
        private const val KEY_COMPANY_NAME = "company_name"
        private const val KEY_COMPANY_LOGO = "company_logo"
        private const val KEY_SUPPORT_PHONE = "support_phone"
        private const val KEY_REMEMBER_ME = "remember_me"
        private const val KEY_SAVED_LOGIN = "saved_login"
        private const val KEY_SAVED_SECRET = "saved_secret"
        private const val KEY_THEME_MODE = "theme_mode"
        private const val KEY_DEVICE_ID = "app_device_id"

        fun normalizeBaseUrl(raw: String): String {
            var clean = raw.trim()
            if (clean.isEmpty()) clean = BuildConfig.API_BASE_URL
            if (!clean.endsWith("/")) clean += "/"
            if (!clean.endsWith("api/v1/")) {
                clean = clean.trimEnd('/') + "/api/v1/"
            }
            return clean
        }

        private const val KEY_LAST_SEEN_NOTICE_ID = "last_seen_notice_id"
    }

    fun getLastSeenNoticeId(): Long = prefs.getLong(KEY_LAST_SEEN_NOTICE_ID, 0L)

    fun setLastSeenNoticeId(id: Long) {
        prefs.edit().putLong(KEY_LAST_SEEN_NOTICE_ID, id).apply()
    }
}
