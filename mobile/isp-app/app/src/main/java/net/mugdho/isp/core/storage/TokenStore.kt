package net.mugdho.isp.core.storage

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import net.mugdho.isp.BuildConfig
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private object KeystoreCipher {
    private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
    private const val KEY_ALIAS = "mugdho_isp_aes_key_v1"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"

    private fun getOrCreateKey(): SecretKey? = runCatching {
        val ks = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        val existing = ks.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return@runCatching existing
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        gen.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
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
        context.getSharedPreferences("mugdho_isp_secure_prefs", Context.MODE_PRIVATE)

    private val _themeMode = MutableStateFlow(prefs.getString(KEY_THEME_MODE, "system") ?: "system")
    val themeMode: StateFlow<String> = _themeMode.asStateFlow()

    private val _isLoggedIn = MutableStateFlow(hasActiveSession())
    val isLoggedIn: StateFlow<Boolean> = _isLoggedIn.asStateFlow()

    fun getAccessToken(): String? = KeystoreCipher.decrypt(prefs.getString(KEY_ACCESS_TOKEN, null))?.takeIf { it.isNotBlank() }
    fun getRefreshToken(): String? = KeystoreCipher.decrypt(prefs.getString(KEY_REFRESH_TOKEN, null))?.takeIf { it.isNotBlank() }

    fun saveTokens(accessToken: String?, refreshToken: String?) {
        prefs.edit().apply {
            if (!accessToken.isNullOrBlank()) putString(KEY_ACCESS_TOKEN, KeystoreCipher.encrypt(accessToken))
            if (!refreshToken.isNullOrBlank()) putString(KEY_REFRESH_TOKEN, KeystoreCipher.encrypt(refreshToken))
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
    fun getApiOrigin(): String = getApiBaseUrl().replace(Regex("/api/v1/?$"), "").trimEnd('/')

    fun getOrCreateDeviceId(): String {
        val existing = prefs.getString(KEY_DEVICE_ID, null)?.takeIf { it.isNotBlank() }
        if (existing != null) return existing
        val created = UUID.randomUUID().toString()
        prefs.edit().putString(KEY_DEVICE_ID, created).apply()
        return created
    }

    fun saveRememberedCredentials(remember: Boolean, login: String, secret: String) {
        prefs.edit().apply {
            putBoolean(KEY_REMEMBER_ME, remember)
            if (remember) {
                putString(KEY_SAVED_LOGIN, login)
                putString(KEY_SAVED_SECRET, KeystoreCipher.encrypt(secret))
            } else {
                remove(KEY_SAVED_LOGIN)
                remove(KEY_SAVED_SECRET)
            }
        }.apply()
    }

    fun isRememberMe(): Boolean = prefs.getBoolean(KEY_REMEMBER_ME, false)
    fun getSavedLogin(): String = prefs.getString(KEY_SAVED_LOGIN, "") ?: ""
    fun getSavedSecret(): String = KeystoreCipher.decrypt(prefs.getString(KEY_SAVED_SECRET, null)) ?: ""

    fun setThemeMode(mode: String) {
        prefs.edit().putString(KEY_THEME_MODE, mode).apply()
        _themeMode.value = mode
    }

    fun saveCookies(entries: Set<String>) {
        val encrypted = entries.mapNotNull { entry ->
            runCatching { KeystoreCipher.encrypt(entry) }.getOrNull()
        }.toSet()
        prefs.edit().putStringSet(KEY_COOKIES, encrypted).apply()
    }

    fun getRawCookies(): Set<String>? {
        val raw = prefs.getStringSet(KEY_COOKIES, emptySet()).orEmpty()
        return raw.mapNotNull { KeystoreCipher.decrypt(it) }.toSet()
    }

    fun saveCachedMeJson(json: String) {
        val enc = runCatching { KeystoreCipher.encrypt(json) }.getOrNull() ?: return
        prefs.edit().putString(KEY_CACHED_ME_JSON, enc).apply()
    }

    fun getCachedMeJson(): String? = KeystoreCipher.decrypt(prefs.getString(KEY_CACHED_ME_JSON, null))?.takeIf { it.isNotBlank() }

    fun clearSession() {
        prefs.edit()
            .remove(KEY_ACCESS_TOKEN)
            .remove(KEY_REFRESH_TOKEN)
            .remove(KEY_COOKIES)
            .remove(KEY_CACHED_ME_JSON)
            .putBoolean(KEY_COOKIE_SESSION, false)
            .apply()
        _isLoggedIn.value = false
    }

    companion object {
        private const val KEY_ACCESS_TOKEN = "access_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_COOKIE_SESSION = "cookie_session"
        private const val KEY_COOKIES = "cookies_set"
        private const val KEY_REMEMBER_ME = "remember_me"
        private const val KEY_SAVED_LOGIN = "saved_login"
        private const val KEY_SAVED_SECRET = "saved_secret"
        private const val KEY_THEME_MODE = "theme_mode"
        private const val KEY_DEVICE_ID = "app_device_id"
        private const val KEY_CACHED_ME_JSON = "cached_me_json"

        fun normalizeBaseUrl(raw: String): String {
            var clean = raw.trim()
            if (clean.isEmpty()) clean = BuildConfig.API_BASE_URL
            if (!clean.endsWith("/")) clean += "/"
            if (!clean.endsWith("api/v1/")) {
                clean = clean.trimEnd('/') + "/api/v1/"
            }
            return clean
        }
    }
}
