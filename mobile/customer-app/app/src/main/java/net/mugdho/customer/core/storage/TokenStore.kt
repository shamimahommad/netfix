package net.mugdho.customer.core.storage

import android.content.Context
import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.UUID
import net.mugdho.customer.BuildConfig

class TokenStore(context: Context) {
    private val prefs: SharedPreferences =
        context.getSharedPreferences("mugdho_customer_prefs", Context.MODE_PRIVATE)

    private val _themeMode = MutableStateFlow(prefs.getString(KEY_THEME_MODE, "system") ?: "system")
    val themeMode: StateFlow<String> = _themeMode.asStateFlow()

    private val _isLoggedIn = MutableStateFlow(hasActiveSession())
    val isLoggedIn: StateFlow<Boolean> = _isLoggedIn.asStateFlow()

    fun getAccessToken(): String? = prefs.getString(KEY_ACCESS_TOKEN, null)?.takeIf { it.isNotBlank() }

    fun getRefreshToken(): String? = prefs.getString(KEY_REFRESH_TOKEN, null)?.takeIf { it.isNotBlank() }

    fun saveTokens(accessToken: String?, refreshToken: String?) {
        prefs.edit().apply {
            if (!accessToken.isNullOrBlank()) putString(KEY_ACCESS_TOKEN, accessToken)
            if (!refreshToken.isNullOrBlank()) putString(KEY_REFRESH_TOKEN, refreshToken)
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
                putString(KEY_SAVED_SECRET, secret)
            } else {
                remove(KEY_SAVED_LOGIN)
                remove(KEY_SAVED_SECRET)
            }
        }.apply()
    }

    fun isRememberMe(): Boolean = prefs.getBoolean(KEY_REMEMBER_ME, false)
    fun getSavedLogin(): String = prefs.getString(KEY_SAVED_LOGIN, "") ?: ""
    fun getSavedSecret(): String = prefs.getString(KEY_SAVED_SECRET, "") ?: ""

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
        prefs.edit().putStringSet(KEY_COOKIES, entries).apply()
    }

    fun getRawCookies(): Set<String>? = prefs.getStringSet(KEY_COOKIES, emptySet())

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
