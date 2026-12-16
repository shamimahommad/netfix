package net.mugdho.merchant.core.storage

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import net.mugdho.merchant.BuildConfig
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@Serializable
data class PendingMfsPayload(
    val gateway: String,
    val paymentChannel: String,
    val sourceType: String,
    val amount: Double,
    val trxId: String,
    val senderPhone: String,
    val reference: String,
    val allowPhoneMatch: Boolean,
    val queuedAtMs: Long = System.currentTimeMillis(),
)

private object KeystoreCipher {
    private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
    private const val KEY_ALIAS = "mugdho_merchant_aes_key_v1"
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
        context.getSharedPreferences("mugdho_merchant_secure_prefs", Context.MODE_PRIVATE)

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    private val _themeMode = MutableStateFlow(prefs.getString(KEY_THEME_MODE, "system") ?: "system")
    val themeMode: StateFlow<String> = _themeMode.asStateFlow()

    private val _isLoggedIn = MutableStateFlow(hasActiveSession())
    val isLoggedIn: StateFlow<Boolean> = _isLoggedIn.asStateFlow()

    private val _pendingCount = MutableStateFlow(getPendingQueue().size)
    val pendingCount: StateFlow<Int> = _pendingCount.asStateFlow()

    private val _lastDiagnostic = MutableStateFlow(prefs.getString(KEY_LAST_DIAG, "Waiting for incoming MFS SMS or notification...") ?: "")
    val lastDiagnostic: StateFlow<String> = _lastDiagnostic.asStateFlow()

    fun setLastDiagnostic(status: String) {
        prefs.edit().putString(KEY_LAST_DIAG, status).apply()
        _lastDiagnostic.value = status
    }

    fun getAccessToken(): String? = KeystoreCipher.decrypt(prefs.getString(KEY_ACCESS_TOKEN, null))?.takeIf { it.isNotBlank() }
    fun getRefreshToken(): String? = KeystoreCipher.decrypt(prefs.getString(KEY_REFRESH_TOKEN, null))?.takeIf { it.isNotBlank() }

    fun saveTokens(accessToken: String?, refreshToken: String?) {
        prefs.edit().apply {
            if (!accessToken.isNullOrBlank()) putString(KEY_ACCESS_TOKEN, KeystoreCipher.encrypt(accessToken))
            if (!refreshToken.isNullOrBlank()) putString(KEY_REFRESH_TOKEN, KeystoreCipher.encrypt(refreshToken))
            if (prefs.getLong(KEY_CAPTURE_START_MS, 0L) <= 0L) {
                putLong(KEY_CAPTURE_START_MS, System.currentTimeMillis())
            }
        }.apply()
        _isLoggedIn.value = hasActiveSession()
    }

    fun markCookieAuthenticated() {
        prefs.edit().apply {
            putBoolean(KEY_COOKIE_SESSION, true)
            if (prefs.getLong(KEY_CAPTURE_START_MS, 0L) <= 0L) {
                putLong(KEY_CAPTURE_START_MS, System.currentTimeMillis())
            }
        }.apply()
        _isLoggedIn.value = true
    }

    @Synchronized
    fun getOrInitCaptureStartMs(): Long {
        val existing = prefs.getLong(KEY_CAPTURE_START_MS, 0L)
        if (existing > 0L) return existing
        val now = System.currentTimeMillis()
        prefs.edit().putLong(KEY_CAPTURE_START_MS, now).apply()
        return now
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

    // MFS Capture Rule Preferences
    fun isSmsListenerEnabled(): Boolean = prefs.getBoolean(KEY_SMS_ENABLED, true)
    fun setSmsListenerEnabled(enabled: Boolean) { prefs.edit().putBoolean(KEY_SMS_ENABLED, enabled).apply() }

    fun isNotificationListenerEnabled(): Boolean = prefs.getBoolean(KEY_NOTIF_ENABLED, true)
    fun setNotificationListenerEnabled(enabled: Boolean) { prefs.edit().putBoolean(KEY_NOTIF_ENABLED, enabled).apply() }

    fun isMerchantPaymentEnabled(): Boolean = prefs.getBoolean(KEY_CH_MERCHANT, true)
    fun setMerchantPaymentEnabled(enabled: Boolean) { prefs.edit().putBoolean(KEY_CH_MERCHANT, enabled).apply() }

    fun isSendMoneyEnabled(): Boolean = prefs.getBoolean(KEY_CH_SEND_MONEY, true)
    fun setSendMoneyEnabled(enabled: Boolean) { prefs.edit().putBoolean(KEY_CH_SEND_MONEY, enabled).apply() }

    fun isMatchByPhoneEnabled(): Boolean = prefs.getBoolean(KEY_MATCH_BY_PHONE, false)
    fun setMatchByPhoneEnabled(enabled: Boolean) { prefs.edit().putBoolean(KEY_MATCH_BY_PHONE, enabled).apply() }

    fun isKeepAliveEnabled(): Boolean = prefs.getBoolean(KEY_KEEP_ALIVE, true)
    fun setKeepAliveEnabled(enabled: Boolean) { prefs.edit().putBoolean(KEY_KEEP_ALIVE, enabled).apply() }

    fun isProviderEnabled(provider: String): Boolean = prefs.getBoolean("prov_${provider.lowercase()}", true)
    fun setProviderEnabled(provider: String, enabled: Boolean) {
        prefs.edit().putBoolean("prov_${provider.lowercase()}", enabled).apply()
    }

    @Synchronized
    fun hasProcessedTrx(gateway: String, trxId: String): Boolean {
        val key = "${gateway.lowercase()}:${trxId.uppercase()}"
        val existing = prefs.getStringSet(KEY_PROCESSED_TRX, emptySet()) ?: emptySet()
        return existing.contains(key)
    }

    @Synchronized
    fun markTrxProcessed(gateway: String, trxId: String) {
        val key = "${gateway.lowercase()}:${trxId.uppercase()}"
        val list = (prefs.getStringSet(KEY_PROCESSED_TRX, emptySet()) ?: emptySet()).toMutableList()
        if (list.contains(key)) return
        list.add(key)
        val trimmed = if (list.size > 150) list.takeLast(150) else list
        prefs.edit().putStringSet(KEY_PROCESSED_TRX, trimmed.toSet()).apply()
    }

    // Encrypted offline retry queue
    @Synchronized
    fun enqueuePending(item: PendingMfsPayload) {
        val list = getPendingQueue().toMutableList()
        if (list.any { it.gateway == item.gateway && it.trxId == item.trxId }) return
        list.add(item)
        savePendingQueue(list)
    }

    @Synchronized
    fun getPendingQueue(): List<PendingMfsPayload> {
        val raw = KeystoreCipher.decrypt(prefs.getString(KEY_PENDING_QUEUE, null)) ?: return emptyList()
        return runCatching {
            json.decodeFromString(ListSerializer(PendingMfsPayload.serializer()), raw)
        }.getOrDefault(emptyList())
    }

    @Synchronized
    fun savePendingQueue(list: List<PendingMfsPayload>) {
        if (list.isEmpty()) {
            prefs.edit().remove(KEY_PENDING_QUEUE).apply()
        } else {
            val encoded = json.encodeToString(ListSerializer(PendingMfsPayload.serializer()), list)
            prefs.edit().putString(KEY_PENDING_QUEUE, KeystoreCipher.encrypt(encoded)).apply()
        }
        _pendingCount.value = list.size
    }

    fun clearSession() {
        prefs.edit()
            .remove(KEY_ACCESS_TOKEN)
            .remove(KEY_REFRESH_TOKEN)
            .remove(KEY_COOKIES)
            .remove(KEY_CAPTURE_START_MS)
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
        private const val KEY_SMS_ENABLED = "mfs_sms_enabled"
        private const val KEY_NOTIF_ENABLED = "mfs_notif_enabled"
        private const val KEY_CH_MERCHANT = "mfs_channel_merchant"
        private const val KEY_CH_SEND_MONEY = "mfs_channel_send_money"
        private const val KEY_MATCH_BY_PHONE = "mfs_match_by_phone"
        private const val KEY_KEEP_ALIVE = "mfs_keep_alive"
        private const val KEY_PROCESSED_TRX = "mfs_processed_trx"
        private const val KEY_PENDING_QUEUE = "mfs_pending_queue"
        private const val KEY_LAST_DIAG = "mfs_last_diagnostic"
        private const val KEY_CAPTURE_START_MS = "mfs_capture_start_ms"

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
