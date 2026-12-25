package net.mugdho.customer.core.remote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Base64
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import net.mugdho.customer.BuildConfig
import net.mugdho.customer.MainActivity
import net.mugdho.customer.R
import net.mugdho.customer.core.storage.TokenStore
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

data class RemoteTunnelRuntimeState(
    val isRunning: Boolean = false,
    val wsConnected: Boolean = false,
    val sessionUid: String? = null,
    val pairingCode: String? = null,
    val routerIp: String? = null,
    val routerPort: Int = 80,
    val routerScheme: String = "http",
    val wifiSsid: String? = null,
    val bytesTransferred: Long = 0L,
    val requestsCount: Int = 0,
    val lastError: String? = null,
)

class RemoteRouterTunnelService : Service() {
    companion object {
        const val ACTION_START = "net.mugdho.customer.remote.START"
        const val ACTION_STOP = "net.mugdho.customer.remote.STOP"
        const val EXTRA_SESSION_UID = "session_uid"
        const val EXTRA_WS_PATH = "ws_path"
        const val EXTRA_PAIRING_CODE = "pairing_code"
        const val EXTRA_ROUTER_IP = "router_ip"
        const val EXTRA_ROUTER_PORT = "router_port"
        const val EXTRA_ROUTER_SCHEME = "router_scheme"
        const val EXTRA_WIFI_SSID = "wifi_ssid"
        const val EXTRA_EXPIRES_MS = "expires_ms"

        private const val CHANNEL_ID = "mugdho_remote_router"
        private const val NOTIF_ID = 41051

        private val _runtimeState = MutableStateFlow(RemoteTunnelRuntimeState())
        val runtimeState: StateFlow<RemoteTunnelRuntimeState> = _runtimeState.asStateFlow()

        fun start(
            context: Context,
            sessionUid: String,
            wsPath: String,
            pairingCode: String?,
            routerIp: String,
            routerPort: Int,
            routerScheme: String,
            wifiSsid: String?,
            expiresAtEpochMs: Long,
        ) {
            val intent = Intent(context, RemoteRouterTunnelService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_SESSION_UID, sessionUid)
                putExtra(EXTRA_WS_PATH, wsPath)
                putExtra(EXTRA_PAIRING_CODE, pairingCode ?: "")
                putExtra(EXTRA_ROUTER_IP, routerIp)
                putExtra(EXTRA_ROUTER_PORT, routerPort)
                putExtra(EXTRA_ROUTER_SCHEME, routerScheme)
                putExtra(EXTRA_WIFI_SSID, wifiSsid ?: "")
                putExtra(EXTRA_EXPIRES_MS, expiresAtEpochMs)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            val intent = Intent(context, RemoteRouterTunnelService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var activeWebSocket: WebSocket? = null
    private var reconnectJob: Job? = null
    private var pingJob: Job? = null
    private var currentSessionUid: String? = null
    private var currentWsPath: String? = null
    private var currentRouterIp: String? = null
    private var currentRouterPort: Int = 80
    private var currentRouterScheme: String = "http"
    private var currentExpiresMs: Long = 0L
    private var intentionalStop = false

    private val wsClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .pingInterval(20, TimeUnit.SECONDS)
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .build()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopTunnelCompletely()
            return START_NOT_STICKY
        }

        val sessionUid = intent?.getStringExtra(EXTRA_SESSION_UID).orEmpty()
        val wsPath = intent?.getStringExtra(EXTRA_WS_PATH).orEmpty()
        val routerIp = intent?.getStringExtra(EXTRA_ROUTER_IP).orEmpty()
        val routerPort = intent?.getIntExtra(EXTRA_ROUTER_PORT, 80) ?: 80
        val routerScheme = intent?.getStringExtra(EXTRA_ROUTER_SCHEME) ?: "http"
        val pairingCode = intent?.getStringExtra(EXTRA_PAIRING_CODE)?.takeIf { it.isNotBlank() }
        val wifiSsid = intent?.getStringExtra(EXTRA_WIFI_SSID)?.takeIf { it.isNotBlank() }
        val expiresMs = intent?.getLongExtra(EXTRA_EXPIRES_MS, System.currentTimeMillis() + 1800_000L)
            ?: (System.currentTimeMillis() + 1800_000L)

        if (sessionUid.isBlank() || wsPath.isBlank() || !WiFiGatewayDetector.isPrivateRfc1918Ipv4(routerIp)) {
            stopTunnelCompletely()
            return START_NOT_STICKY
        }

        ensureNotificationChannel()
        val notification = buildNotification(pairingCode, routerIp)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID, notification)
        }

        val alreadySame = currentSessionUid == sessionUid && activeWebSocket != null && _runtimeState.value.isRunning
        currentSessionUid = sessionUid
        currentWsPath = wsPath
        currentRouterIp = routerIp
        currentRouterPort = if (routerPort in WiFiGatewayDetector.ALLOWED_ROUTER_PORTS) routerPort else 80
        currentRouterScheme = if (routerScheme == "https") "https" else "http"
        currentExpiresMs = expiresMs
        intentionalStop = false

        _runtimeState.value = _runtimeState.value.copy(
            isRunning = true,
            sessionUid = sessionUid,
            pairingCode = pairingCode ?: _runtimeState.value.pairingCode,
            routerIp = routerIp,
            routerPort = currentRouterPort,
            routerScheme = currentRouterScheme,
            wifiSsid = wifiSsid ?: _runtimeState.value.wifiSsid,
            lastError = null,
        )

        if (!alreadySame) {
            connectWebSocket()
        }

        return START_NOT_STICKY
    }

    private fun resolveWsUrl(wsPath: String): String {
        val rawApi = BuildConfig.API_BASE_URL.trim().trimEnd('/')
            .replace(Regex("/api(?:/v1)?$"), "")
        val devMapped = rawApi
            .replace("10.0.2.2:4000", "10.0.2.2:4105")
            .replace("127.0.0.1:4000", "127.0.0.1:4105")
            .replace("localhost:4000", "localhost:4105")
        val wsBase = when {
            devMapped.startsWith("https://", ignoreCase = true) -> "wss://" + devMapped.removePrefix("https://")
            devMapped.startsWith("http://", ignoreCase = true) -> "ws://" + devMapped.removePrefix("http://")
            else -> "wss://$devMapped"
        }
        val path = if (wsPath.startsWith("/")) wsPath else "/$wsPath"
        return "$wsBase$path"
    }

    private fun connectWebSocket() {
        reconnectJob?.cancel()
        pingJob?.cancel()
        activeWebSocket?.close(1000, "Reconnecting")
        activeWebSocket = null

        val path = currentWsPath ?: return
        if (intentionalStop || System.currentTimeMillis() > currentExpiresMs) {
            stopTunnelCompletely()
            return
        }

        val url = resolveWsUrl(path)
        val req = Request.Builder().url(url).build()
        activeWebSocket = wsClient.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                _runtimeState.value = _runtimeState.value.copy(
                    wsConnected = true,
                    lastError = null,
                )
                val hello = JSONObject().apply {
                    put("type", "hello")
                    put("router_ip", currentRouterIp ?: "")
                    put("router_port", currentRouterPort)
                    put("router_scheme", currentRouterScheme)
                }
                webSocket.send(hello.toString())

                pingJob?.cancel()
                pingJob = serviceScope.launch {
                    while (!intentionalStop) {
                        delay(15_000L)
                        if (System.currentTimeMillis() > currentExpiresMs) {
                            stopTunnelCompletely()
                            break
                        }
                        runCatching {
                            webSocket.send(JSONObject().put("type", "ping").toString())
                        }
                    }
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                serviceScope.launch {
                    handleIncomingMessage(webSocket, text)
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                _runtimeState.value = _runtimeState.value.copy(wsConnected = false)
                if (code in 4000..4003 || intentionalStop) {
                    stopTunnelCompletely()
                } else {
                    scheduleReconnect()
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                _runtimeState.value = _runtimeState.value.copy(
                    wsConnected = false,
                    lastError = t.message ?: "Tunnel connection interrupted"
                )
                if (!intentionalStop) {
                    scheduleReconnect()
                }
            }
        })
    }

    private fun scheduleReconnect() {
        if (intentionalStop || System.currentTimeMillis() > currentExpiresMs) {
            stopTunnelCompletely()
            return
        }
        reconnectJob?.cancel()
        reconnectJob = serviceScope.launch {
            delay(3000L)
            if (!intentionalStop && System.currentTimeMillis() < currentExpiresMs) {
                connectWebSocket()
            }
        }
    }

    private fun buildLanHttpClient(): OkHttpClient {
        val wifiInfo = WiFiGatewayDetector.findWifiNetworkAndGateway(applicationContext)
        val builder = OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(18, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)

        wifiInfo.wifiNetwork?.let { net ->
            builder.socketFactory(net.socketFactory)
        }

        if (currentRouterScheme == "https") {
            val trustAll = object : X509TrustManager {
                override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {}
                override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {}
                override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
            }
            val ssl = SSLContext.getInstance("TLS")
            ssl.init(null, arrayOf<TrustManager>(trustAll), SecureRandom())
            builder.sslSocketFactory(ssl.socketFactory, trustAll)
            builder.hostnameVerifier { hostname, _ ->
                hostname == currentRouterIp
            }
        }
        return builder.build()
    }

    private fun handleIncomingMessage(ws: WebSocket, rawText: String) {
        val msg = runCatching { JSONObject(rawText) }.getOrNull() ?: return
        val type = msg.optString("type")
        if (type != "http_request") return

        val reqId = msg.optString("id")
        if (reqId.isBlank()) return

        val targetIp = currentRouterIp
        val targetPort = currentRouterPort
        if (!WiFiGatewayDetector.isPrivateRfc1918Ipv4(targetIp) || targetPort !in WiFiGatewayDetector.ALLOWED_ROUTER_PORTS) {
            ws.send(JSONObject().apply {
                put("type", "http_error")
                put("id", reqId)
                put("error", "Invalid local router gateway configuration.")
            }.toString())
            return
        }

        val method = msg.optString("method", "GET").uppercase()
        val reqPath = msg.optString("path", "/").let { if (it.startsWith("/")) it else "/$it" }
        val defaultPort = if (currentRouterScheme == "https") 443 else 80
        val portSuffix = if (targetPort == defaultPort) "" else ":$targetPort"
        val targetUrl = "$currentRouterScheme://$targetIp$portSuffix$reqPath"

        runCatching {
            val lanClient = buildLanHttpClient()
            val reqBuilder = Request.Builder().url(targetUrl)

            var contentTypeHeader: String? = null
            val headersObj = msg.optJSONObject("headers")
            if (headersObj != null) {
                val keys = headersObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val v = headersObj.optString(k, "")
                    if (k.equals("content-type", ignoreCase = true)) {
                        contentTypeHeader = v
                    }
                    if (!k.equals("host", ignoreCase = true) && !k.equals("content-length", ignoreCase = true)) {
                        reqBuilder.header(k, v)
                    }
                }
            }

            val bodyB64 = msg.optString("body_b64", "")
            val bodyBytes = if (bodyB64.isNotEmpty()) Base64.decode(bodyB64, Base64.DEFAULT) else ByteArray(0)
            val needsBody = method in setOf("POST", "PUT", "PATCH", "DELETE")
            val reqBody = if (needsBody) {
                bodyBytes.toRequestBody((contentTypeHeader ?: "application/x-www-form-urlencoded").toMediaTypeOrNull())
            } else null

            reqBuilder.method(method, reqBody)

            lanClient.newCall(reqBuilder.build()).execute().use { resp ->
                val respBytes = resp.body?.bytes() ?: ByteArray(0)
                val outHeaders = JSONObject()
                for (name in resp.headers.names()) {
                    val vals = resp.headers.values(name)
                    if (vals.size == 1) {
                        outHeaders.put(name, vals[0])
                    } else if (vals.size > 1) {
                        val arr = JSONArray()
                        vals.forEach { arr.put(it) }
                        outHeaders.put(name, arr)
                    }
                }

                val outPayload = JSONObject().apply {
                    put("type", "http_response")
                    put("id", reqId)
                    put("status", resp.code)
                    put("headers", outHeaders)
                    put("body_b64", Base64.encodeToString(respBytes, Base64.NO_WRAP))
                }
                ws.send(outPayload.toString())

                _runtimeState.value = _runtimeState.value.copy(
                    bytesTransferred = _runtimeState.value.bytesTransferred + bodyBytes.size + respBytes.size,
                    requestsCount = _runtimeState.value.requestsCount + 1,
                )
            }
        }.onFailure { err ->
            ws.send(JSONObject().apply {
                put("type", "http_error")
                put("id", reqId)
                put("error", err.message ?: "Failed to reach local Wi-Fi router")
            }.toString())
        }
    }

    private fun stopTunnelCompletely() {
        intentionalStop = true
        reconnectJob?.cancel()
        pingJob?.cancel()
        runCatching { activeWebSocket?.close(1000, "Stopped") }
        activeWebSocket = null
        currentSessionUid = null
        _runtimeState.value = RemoteTunnelRuntimeState(isRunning = false, wsConnected = false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    override fun onDestroy() {
        intentionalStop = true
        serviceScope.cancel()
        runCatching { activeWebSocket?.close(1000, "Service destroyed") }
        super.onDestroy()
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Remote Router Support",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Active encrypted tunnel allowing ISP staff to assist with your home Wi-Fi router."
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(pairingCode: String?, routerIp: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            101,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, RemoteRouterTunnelService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            102,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val bodyText = if (!pairingCode.isNullOrBlank()) {
            "Code: $pairingCode • Router $routerIp • Tap Stop anytime"
        } else {
            "Connected to Router $routerIp • Support tunnel active"
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_mugdho_logo)
            .setContentTitle("Remote Router Support Active")
            .setContentText(bodyText)
            .setOngoing(true)
            .setContentIntent(openPending)
            .addAction(0, "Stop Now", stopPending)
            .build()
    }
}
