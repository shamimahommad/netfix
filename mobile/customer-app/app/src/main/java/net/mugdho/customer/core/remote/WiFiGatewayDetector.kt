package net.mugdho.customer.core.remote

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.Inet4Address
import java.net.InetSocketAddress

data class WifiGatewayInfo(
    val isWifiConnected: Boolean,
    val wifiNetwork: Network? = null,
    val gatewayIp: String? = null,
    val routerPort: Int = 80,
    val routerScheme: String = "http",
    val wifiSsid: String? = null,
    val error: String? = null,
)

object WiFiGatewayDetector {
    private val PROBE_PORTS = listOf(80, 8080, 443, 8888, 8443, 8000, 81)
    val ALLOWED_ROUTER_PORTS = setOf(80, 81, 443, 8000, 8080, 8081, 8443, 8888)

    fun isPrivateRfc1918Ipv4(ip: String?): Boolean {
        if (ip.isNullOrBlank()) return false
        val parts = ip.trim().split('.')
        if (parts.size != 4) return false
        val octets = parts.map { it.toIntOrNull() ?: return false }
        if (octets.any { it < 0 || it > 255 }) return false
        val (a, b, _, _) = octets
        return (a == 10) ||
            (a == 172 && b in 16..31) ||
            (a == 192 && b == 168)
    }

    fun findWifiNetworkAndGateway(context: Context): WifiGatewayInfo {
        val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return WifiGatewayInfo(isWifiConnected = false, error = "Connectivity service unavailable")

        @Suppress("DEPRECATION")
        val networks = cm.allNetworks
        var matchedWifi: Network? = null
        var gatewayIp: String? = null

        for (net in networks) {
            val caps = cm.getNetworkCapabilities(net) ?: continue
            if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) continue
            matchedWifi = net
            val lp = cm.getLinkProperties(net) ?: continue
            val defaultRouteIp = lp.routes
                .firstOrNull { it.isDefaultRoute && it.gateway is Inet4Address }
                ?.gateway
                ?.hostAddress
            if (isPrivateRfc1918Ipv4(defaultRouteIp)) {
                gatewayIp = defaultRouteIp
                break
            }
            val fallbackRouteIp = lp.routes
                .mapNotNull { (it.gateway as? Inet4Address)?.hostAddress }
                .firstOrNull { isPrivateRfc1918Ipv4(it) }
            if (fallbackRouteIp != null) {
                gatewayIp = fallbackRouteIp
                break
            }
        }

        if (matchedWifi == null) {
            return WifiGatewayInfo(
                isWifiConnected = false,
                error = "Please connect your phone to your Home Wi-Fi router network first."
            )
        }

        if (gatewayIp.isNullOrBlank()) {
            return WifiGatewayInfo(
                isWifiConnected = true,
                wifiNetwork = matchedWifi,
                error = "Could not detect your home router LAN gateway IP. Check Wi-Fi connection."
            )
        }

        val ssid = runCatching {
            val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            @Suppress("DEPRECATION")
            val raw = wm?.connectionInfo?.ssid?.trim()?.removePrefix("\"")?.removeSuffix("\"")
            if (raw.isNullOrBlank() || raw.equals("<unknown ssid>", ignoreCase = true)) null else raw
        }.getOrNull()

        return WifiGatewayInfo(
            isWifiConnected = true,
            wifiNetwork = matchedWifi,
            gatewayIp = gatewayIp,
            wifiSsid = ssid,
        )
    }

    suspend fun detectAndProbe(context: Context): WifiGatewayInfo = withContext(Dispatchers.IO) {
        val base = findWifiNetworkAndGateway(context)
        if (!base.isWifiConnected || base.wifiNetwork == null || base.gatewayIp.isNullOrBlank()) {
            return@withContext base
        }

        for (port in PROBE_PORTS) {
            val reachable = runCatching {
                base.wifiNetwork.socketFactory.createSocket().use { sock ->
                    sock.connect(InetSocketAddress(base.gatewayIp, port), 750)
                }
                true
            }.getOrDefault(false)
            if (reachable) {
                val scheme = if (port == 443 || port == 8443) "https" else "http"
                return@withContext base.copy(routerPort = port, routerScheme = scheme)
            }
        }

        return@withContext base.copy(routerPort = 80, routerScheme = "http")
    }
}
