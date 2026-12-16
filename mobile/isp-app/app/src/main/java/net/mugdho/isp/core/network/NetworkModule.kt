package net.mugdho.isp.core.network

import android.os.Build
import kotlinx.serialization.json.Json
import net.mugdho.isp.BuildConfig
import net.mugdho.isp.core.model.RefreshRequest
import net.mugdho.isp.core.model.RefreshResponse
import net.mugdho.isp.core.storage.TokenStore
import okhttp3.Authenticator
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit

class NetworkModule(private val tokenStore: TokenStore) {

    val json: Json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        isLenient = true
        encodeDefaults = true
    }

    private val cookieJar = object : CookieJar {
        private val memoryStore = mutableMapOf<String, MutableList<Cookie>>()

        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            val host = url.host
            val existing = memoryStore.getOrPut(host) { mutableListOf() }
            cookies.forEach { newCookie ->
                existing.removeAll { it.name == newCookie.name }
                if (newCookie.expiresAt > System.currentTimeMillis()) {
                    existing.add(newCookie)
                }
            }
            val persisted = existing.map { "${it.domain}|${it.name}=${it.value}" }.toSet()
            tokenStore.saveCookies(persisted)
        }

        override fun loadForRequest(url: HttpUrl): List<Cookie> {
            val host = url.host
            val cached = memoryStore[host]
            if (!cached.isNullOrEmpty()) return cached
            val saved = tokenStore.getRawCookies().orEmpty()
            return saved.mapNotNull { entry ->
                val pipeIdx = entry.indexOf('|')
                val cookieHost = if (pipeIdx > 0) entry.substring(0, pipeIdx) else ""
                val kv = if (pipeIdx > 0) entry.substring(pipeIdx + 1) else entry
                if (cookieHost.isNotBlank() && !host.equals(cookieHost, ignoreCase = true) && !host.endsWith(".$cookieHost", ignoreCase = true)) {
                    return@mapNotNull null
                }
                val idx = kv.indexOf('=')
                if (idx <= 0) null
                else Cookie.Builder()
                    .domain(host)
                    .path("/")
                    .apply { if (url.isHttps) secure() }
                    .name(kv.substring(0, idx))
                    .value(kv.substring(idx + 1))
                    .build()
            }
        }
    }

    private val authInterceptor = Interceptor { chain ->
        val original = chain.request()
        val deviceModel = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
        val osVersion = "Android ${Build.VERSION.RELEASE}"
        val builder = original.newBuilder()
            .header("Accept", "application/json")
            .header("X-Client-Type", "mobile")
            .header("X-App-Key", "isp_app")
            .header("X-App-Version", BuildConfig.VERSION_NAME)
            .header("X-App-Version-Code", BuildConfig.VERSION_CODE.toString())
            .header("X-Device-Id", tokenStore.getOrCreateDeviceId())
            .header("X-Device-Model", deviceModel)
            .header("X-OS-Version", osVersion)

        val token = tokenStore.getAccessToken()
        if (!token.isNullOrBlank() && original.header("Authorization") == null) {
            builder.header("Authorization", "Bearer $token")
        }
        chain.proceed(builder.build())
    }

    private val refreshLock = Any()

    private val refreshBareClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .build()
    }

    private val bareClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .cookieJar(cookieJar)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .build()
    }

    private val tokenAuthenticator = Authenticator { _: Route?, response: Response ->
        val path = response.request.url.encodedPath
        if (path.endsWith("/auth/login") || path.endsWith("/auth/refresh")) {
            return@Authenticator null
        }
        if (responseCount(response) >= 2) {
            tokenStore.clearSession()
            return@Authenticator null
        }

        synchronized(refreshLock) {
            val currentToken = tokenStore.getAccessToken()
            val requestAuth = response.request.header("Authorization")?.removePrefix("Bearer ")?.trim()
            if (!currentToken.isNullOrBlank() && currentToken != requestAuth) {
                return@Authenticator response.request.newBuilder()
                    .header("Authorization", "Bearer $currentToken")
                    .build()
            }

            val refreshToken = tokenStore.getRefreshToken()
            val baseUrl = tokenStore.getApiBaseUrl()
            val payloadJson = if (!refreshToken.isNullOrBlank()) {
                json.encodeToString(RefreshRequest.serializer(), RefreshRequest(refreshToken = refreshToken, returnTokens = true))
            } else "{}"

            val refreshReq = Request.Builder()
                .url("${baseUrl}auth/refresh")
                .header("Accept", "application/json")
                .header("X-Client-Type", "mobile")
                .post(payloadJson.toRequestBody("application/json; charset=utf-8".toMediaType()))
                .build()

            val refreshResp = try {
                val clientToUse = if (!refreshToken.isNullOrBlank()) refreshBareClient else bareClient
                clientToUse.newCall(refreshReq).execute()
            } catch (_: Exception) {
                return@Authenticator null
            }

            refreshResp.use { res ->
                if (!res.isSuccessful) {
                    tokenStore.clearSession()
                    return@Authenticator null
                }
                val parsed = runCatching {
                    json.decodeFromString(RefreshResponse.serializer(), res.body?.string().orEmpty())
                }.getOrNull()

                if (parsed?.accessToken != null) {
                    tokenStore.saveTokens(parsed.accessToken, parsed.refreshToken ?: refreshToken)
                    return@Authenticator response.request.newBuilder()
                        .header("Authorization", "Bearer ${parsed.accessToken}")
                        .build()
                }
                if (parsed?.authenticated == true) {
                    tokenStore.markCookieAuthenticated()
                    return@Authenticator response.request.newBuilder().build()
                }
                tokenStore.clearSession()
                null
            }
        }
    }

    private val okHttpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .cookieJar(cookieJar)
            .addInterceptor(authInterceptor)
            .authenticator(tokenAuthenticator)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .build()
    }

    @Volatile
    private var cachedBaseUrl: String? = null
    @Volatile
    private var cachedService: IspApiService? = null

    fun service(): IspApiService {
        val currentUrl = tokenStore.getApiBaseUrl()
        val existing = cachedService
        if (existing != null && cachedBaseUrl == currentUrl) {
            return existing
        }
        return synchronized(this) {
            val recheck = cachedService
            if (recheck != null && cachedBaseUrl == currentUrl) {
                recheck
            } else {
                val created = Retrofit.Builder()
                    .baseUrl(currentUrl)
                    .client(okHttpClient)
                    .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
                    .build()
                    .create(IspApiService::class.java)
                cachedBaseUrl = currentUrl
                cachedService = created
                created
            }
        }
    }

    fun rawClient(): OkHttpClient = okHttpClient

    private fun responseCount(response: Response): Int {
        var res: Response? = response
        var count = 1
        while (res?.priorResponse != null) {
            count++
            res = res.priorResponse
        }
        return count
    }
}
