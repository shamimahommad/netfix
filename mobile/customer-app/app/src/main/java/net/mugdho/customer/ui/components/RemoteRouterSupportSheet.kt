package net.mugdho.customer.ui.components

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.StopCircle
import androidx.compose.material.icons.rounded.SwapVert
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.mugdho.customer.core.model.RemoteRouterSessionData
import net.mugdho.customer.core.remote.RemoteRouterTunnelService
import net.mugdho.customer.core.remote.WiFiGatewayDetector
import net.mugdho.customer.core.remote.WifiGatewayInfo
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RemoteRouterSupportSheet(
    repository: MugdhoRepository,
    remoteSession: RemoteRouterSessionData?,
    onSessionUpdated: (RemoteRouterSessionData?) -> Unit,
    onDismiss: () -> Unit,
    onShowMessage: (String) -> Unit,
    palette: WebPortalPalette,
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val isDark = isSystemInDarkTheme()
    val tunnelState by RemoteRouterTunnelService.runtimeState.collectAsState()

    var wifiInfo by remember { mutableStateOf<WifiGatewayInfo?>(null) }
    var probingWifi by remember { mutableStateOf(false) }
    var submitting by remember { mutableStateOf(false) }
    var localError by remember { mutableStateOf<String?>(null) }

    fun scanWifi() {
        probingWifi = true
        localError = null
        scope.launch {
            wifiInfo = WiFiGatewayDetector.detectAndProbe(context)
            probingWifi = false
        }
    }

    LaunchedEffect(Unit) {
        scanWifi()
    }

    val status = remoteSession?.status ?: ""
    val isApprovedOrConnected = status in setOf("approved", "connected", "verified") || tunnelState.isRunning

    // Auto-resume foreground tunnel service if session is already active in DB/backend
    LaunchedEffect(remoteSession?.sessionUid, status, wifiInfo?.gatewayIp) {
        val sess = remoteSession
        val gw = wifiInfo?.gatewayIp
        if (sess != null &&
            status in setOf("approved", "connected", "verified") &&
            !tunnelState.isRunning &&
            !gw.isNullOrBlank() &&
            !sess.wsPath.isNullOrBlank()
        ) {
            RemoteRouterTunnelService.start(
                context = context,
                sessionUid = sess.sessionUid,
                wsPath = sess.wsPath,
                pairingCode = sess.pairingCode,
                routerIp = sess.routerIp ?: gw,
                routerPort = sess.routerPort,
                routerScheme = sess.routerScheme,
                wifiSsid = sess.wifiSsid ?: wifiInfo?.wifiSsid,
                expiresAtEpochMs = System.currentTimeMillis() + (sess.remainingSeconds.coerceAtLeast(60) * 1000L),
            )
        }
    }

    fun approveAndStart() {
        val currentWifi = wifiInfo
        if (currentWifi == null || !currentWifi.isWifiConnected || currentWifi.gatewayIp.isNullOrBlank()) {
            localError = currentWifi?.error ?: "Connect your phone to your Home Wi-Fi network first."
            return
        }
        submitting = true
        localError = null
        scope.launch {
            when (
                val res = repository.approveRemoteRouter(
                    sessionUid = remoteSession?.sessionUid,
                    routerIp = currentWifi.gatewayIp,
                    routerPort = currentWifi.routerPort,
                    routerScheme = currentWifi.routerScheme,
                    wifiSsid = currentWifi.wifiSsid,
                )
            ) {
                is ApiResult.Success -> {
                    val session = res.data.session
                    onSessionUpdated(session)
                    if (session != null && !session.wsPath.isNullOrBlank()) {
                        val expiresMs = System.currentTimeMillis() + (session.remainingSeconds * 1000L)
                        RemoteRouterTunnelService.start(
                            context = context,
                            sessionUid = session.sessionUid,
                            wsPath = session.wsPath,
                            pairingCode = session.pairingCode,
                            routerIp = session.routerIp ?: currentWifi.gatewayIp,
                            routerPort = session.routerPort,
                            routerScheme = session.routerScheme,
                            wifiSsid = session.wifiSsid ?: currentWifi.wifiSsid,
                            expiresAtEpochMs = expiresMs,
                        )
                        onShowMessage("Tunnel connected. Share the 6-digit code with your ISP.")
                    }
                }
                is ApiResult.Error -> {
                    localError = res.message
                }
            }
            submitting = false
        }
    }

    fun stopTunnel() {
        submitting = true
        scope.launch {
            RemoteRouterTunnelService.stop(context)
            repository.stopRemoteRouter()
            onSessionUpdated(null)
            onShowMessage("Remote router access stopped.")
            submitting = false
        }
    }

    val headerBadge: Pair<String, PillTone> = when {
        status == "verified" && tunnelState.wsConnected -> "Session Live" to PillTone.SUCCESS
        isApprovedOrConnected && tunnelState.wsConnected -> "Tunnel Online" to PillTone.SUCCESS
        isApprovedOrConnected -> "Connecting" to PillTone.WARNING
        status == "requested" -> "ISP Request" to PillTone.INFO
        wifiInfo?.gatewayIp != null -> "Wi-Fi Ready" to PillTone.SUCCESS
        else -> "Wi-Fi Needed" to PillTone.WARNING
    }

    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val navBottomPadding = WindowInsets.navigationBars.asPaddingValues()
        .calculateBottomPadding()
        .coerceAtLeast(48.dp)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = palette.sheetBg,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        contentWindowInsets = { WindowInsets(0, 0, 0, 0) },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = navBottomPadding + 16.dp),
            verticalArrangement = Arrangement.spacedBy(11.dp)
        ) {
            // 1. Modern Header Bar with Icon Container, Status Badge & Close Button
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        modifier = Modifier.size(46.dp),
                        shape = RoundedCornerShape(15.dp),
                        color = palette.emeraldPrimary.copy(alpha = if (isDark) 0.16f else 0.10f),
                        border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.30f))
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                Icons.Rounded.Router,
                                contentDescription = null,
                                tint = palette.emeraldText,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(
                            text = "Router Remote Support",
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = palette.primaryText,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            StudioStatusBadge(
                                text = headerBadge.first,
                                tone = headerBadge.second,
                                palette = palette,
                                showDot = true,
                            )
                            Text(
                                text = "Encrypted Relay",
                                fontSize = 11.sp,
                                color = palette.mutedText
                            )
                        }
                    }
                }

                Surface(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .clickable { onDismiss() },
                    shape = CircleShape,
                    color = palette.wellBg,
                    border = BorderStroke(1.dp, palette.fieldBorder)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            Icons.Rounded.Close,
                            contentDescription = "Close",
                            tint = palette.mutedText,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            if (!localError.isNullOrBlank()) {
                WebAlertBanner(
                    errorMsg = localError,
                    isDark = isDark,
                    onDismiss = { localError = null }
                )
            }

            // 2. Home Wi-Fi Gateway Card (SaaS Card Pattern)
            val wifiReady = wifiInfo?.isWifiConnected == true && !wifiInfo?.gatewayIp.isNullOrBlank()
            Surface(
                shape = RoundedCornerShape(18.dp),
                color = palette.wellBg,
                border = BorderStroke(1.dp, palette.fieldBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Surface(
                            modifier = Modifier.size(38.dp),
                            shape = RoundedCornerShape(12.dp),
                            color = (if (wifiReady) palette.emeraldPrimary else palette.roseText).copy(alpha = 0.12f),
                            border = BorderStroke(
                                1.dp,
                                (if (wifiReady) palette.emeraldPrimary else palette.roseText).copy(alpha = 0.25f)
                            )
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = if (wifiReady) Icons.Rounded.Wifi else Icons.Rounded.WifiOff,
                                    contentDescription = null,
                                    tint = if (wifiReady) palette.emeraldText else palette.roseText,
                                    modifier = Modifier.size(19.dp)
                                )
                            }
                        }

                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                text = when {
                                    probingWifi -> "Scanning Home Wi-Fi..."
                                    wifiReady -> "Gateway: ${wifiInfo?.gatewayIp}"
                                    else -> "Home Wi-Fi Disconnected"
                                },
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.primaryText,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = when {
                                    probingWifi -> "Checking router port reachability"
                                    wifiReady -> {
                                        val ssidPart = wifiInfo?.wifiSsid?.let { "$it · " } ?: ""
                                        "${ssidPart}Port ${wifiInfo?.routerPort ?: 80} (${(wifiInfo?.routerScheme ?: "http").uppercase()})"
                                    }
                                    else -> wifiInfo?.error ?: "Connect phone to your Home Wi-Fi router"
                                },
                                fontSize = 11.sp,
                                color = palette.mutedText,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    Surface(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(RoundedCornerShape(11.dp))
                            .clickable(enabled = !probingWifi) { scanWifi() },
                        shape = RoundedCornerShape(11.dp),
                        color = palette.sheetBg,
                        border = BorderStroke(1.dp, palette.fieldBorder)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            if (probingWifi) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(16.dp),
                                    strokeWidth = 2.dp,
                                    color = palette.emeraldPrimary
                                )
                            } else {
                                Icon(
                                    Icons.Rounded.Refresh,
                                    contentDescription = "Refresh Wi-Fi",
                                    tint = palette.emeraldText,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                }
            }

            // 3. Request Prompt OR Active 6-Digit Verification & Telemetry Card
            if (!isApprovedOrConnected) {
                val isRequested = status == "requested"
                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = palette.emeraldPrimary.copy(alpha = if (isDark) 0.10f else 0.06f),
                    border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.28f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                Icons.Rounded.Shield,
                                contentDescription = null,
                                tint = palette.emeraldText,
                                modifier = Modifier.size(18.dp)
                            )
                            Text(
                                text = if (isRequested) {
                                    "Request from ${remoteSession?.requestedByName ?: "ISP Support"}"
                                } else {
                                    "One-Time 6-Digit Pairing"
                                },
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = palette.primaryText
                            )
                        }
                        Text(
                            text = if (isRequested) {
                                "${remoteSession?.requestedByName ?: "Your ISP"} requested temporary permission to check your home Wi-Fi router settings. Tap Approve & Connect to generate your 6-digit code."
                            } else {
                                "Generate a temporary 6-digit code so your ISP technician can assist with your router settings. You can stop access anytime."
                            },
                            fontSize = 12.sp,
                            lineHeight = 18.sp,
                            color = palette.labelText
                        )
                    }
                }

                Emerald3DPushButton(
                    text = if (isRequested) "Approve & Connect" else "Start Support Tunnel",
                    loadingText = "Connecting",
                    isLoading = submitting,
                    palette = palette,
                    onClick = { approveAndStart() }
                )
            } else {
                val code = (remoteSession?.pairingCode ?: tunnelState.pairingCode)?.filter { it.isDigit() }
                val remSec = remoteSession?.remainingSeconds ?: 0
                val remMin = remSec / 60
                val remS = remSec % 60
                val totalBytes = maxOf(
                    tunnelState.bytesTransferred,
                    (remoteSession?.bytesIn ?: 0L) + (remoteSession?.bytesOut ?: 0L)
                )
                val totalRequests = maxOf(
                    tunnelState.requestsCount,
                    remoteSession?.requestsCount ?: 0
                )
                val dataText = if (totalBytes >= 1024L * 1024L) {
                    String.format(Locale.US, "%.2f MB", totalBytes / (1024.0 * 1024.0))
                } else {
                    String.format(Locale.US, "%.1f KB", totalBytes / 1024.0)
                }
                val pulseTransition = rememberInfiniteTransition(label = "tunnelPulse")
                val pulseAlpha = if (tunnelState.wsConnected) {
                    pulseTransition.animateFloat(
                        initialValue = 0.35f,
                        targetValue = 1f,
                        animationSpec = infiniteRepeatable(
                            animation = tween(900),
                            repeatMode = RepeatMode.Reverse
                        ),
                        label = "pulseAlpha"
                    ).value
                } else {
                    1f
                }

                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = palette.fieldBg,
                    border = BorderStroke(1.2.dp, palette.emeraldPrimary.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = if (!code.isNullOrBlank()) "SHARE THIS CODE WITH ISP" else "ACTIVE SUPPORT SESSION",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 0.9.sp,
                                color = palette.mutedText
                            )
                            StudioStatusBadge(
                                text = when {
                                    status == "verified" && tunnelState.wsConnected -> "ISP Viewing Router"
                                    tunnelState.wsConnected -> "Tunnel Connected"
                                    else -> "Reconnecting..."
                                },
                                tone = if (tunnelState.wsConnected) PillTone.SUCCESS else PillTone.WARNING,
                                palette = palette,
                                showDot = true
                            )
                        }

                        if (!code.isNullOrBlank() && code.length == 6) {
                            // 6-Box Segmented OTP Display
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                code.forEachIndexed { idx, ch ->
                                    if (idx == 3) {
                                        Text(
                                            text = "·",
                                            fontSize = 24.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = palette.subtleText,
                                            modifier = Modifier.padding(horizontal = 2.dp)
                                        )
                                    }
                                    Surface(
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(48.dp),
                                        shape = RoundedCornerShape(12.dp),
                                        color = palette.sheetBg,
                                        border = BorderStroke(1.2.dp, palette.emeraldPrimary.copy(alpha = 0.35f))
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Text(
                                                text = ch.toString(),
                                                fontSize = 22.sp,
                                                fontFamily = FontFamily.Monospace,
                                                fontWeight = FontWeight.Bold,
                                                color = palette.primaryText,
                                                textAlign = TextAlign.Center
                                            )
                                        }
                                    }
                                }
                            }

                            Surface(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .clickable {
                                        clipboard.setText(AnnotatedString(code))
                                        onShowMessage("6-digit code copied")
                                    },
                                shape = CircleShape,
                                color = palette.emeraldPrimary.copy(alpha = 0.12f),
                                border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.25f))
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        Icons.Rounded.ContentCopy,
                                        contentDescription = "Copy code",
                                        tint = palette.emeraldText,
                                        modifier = Modifier.size(14.dp)
                                    )
                                    Text(
                                        text = "Copy 6-Digit Code",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.emeraldText
                                    )
                                }
                            }
                        } else {
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = palette.sheetBg,
                                border = BorderStroke(1.dp, palette.fieldBorder),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(vertical = 12.dp, horizontal = 14.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(2.dp)
                                ) {
                                    Text(
                                        text = "Verified by ${remoteSession?.requestedByName ?: "ISP Support"}",
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = palette.primaryText
                                    )
                                    Text(
                                        text = "Support technician can view your router settings until stopped.",
                                        fontSize = 11.sp,
                                        color = palette.mutedText,
                                        textAlign = TextAlign.Center
                                    )
                                }
                            }
                        }

                        HorizontalDivider(color = palette.fieldBorder)

                        // Dual Mini Telemetry Metric Pills
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Surface(
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.fieldBorder)
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(Icons.Rounded.Schedule, contentDescription = null, tint = palette.skyText, modifier = Modifier.size(16.dp))
                                    Column {
                                        Text("Time Left", fontSize = 10.sp, color = palette.mutedText)
                                        Text(
                                            text = String.format(Locale.US, "%02d:%02d", remMin, remS),
                                            fontSize = 13.sp,
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.Bold,
                                            color = palette.primaryText
                                        )
                                    }
                                }
                            }

                            Surface(
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.fieldBorder)
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(Icons.Rounded.SwapVert, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                                        Box(
                                            modifier = Modifier
                                                .align(Alignment.TopEnd)
                                                .size(6.dp)
                                                .background(
                                                    color = (if (tunnelState.wsConnected) palette.emeraldPrimary else Color(0xFFF59E0B)).copy(alpha = pulseAlpha),
                                                    shape = CircleShape
                                                )
                                        )
                                    }
                                    Column {
                                        Text(
                                            text = "Traffic \u00b7 $totalRequests req",
                                            fontSize = 10.sp,
                                            color = palette.mutedText,
                                            maxLines = 1
                                        )
                                        Text(
                                            text = dataText,
                                            fontSize = 13.sp,
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.Bold,
                                            color = palette.primaryText,
                                            maxLines = 1
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                Button(
                    onClick = { stopTunnel() },
                    enabled = !submitting,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = Color(0xFFE11D48),
                        contentColor = Color.White
                    ),
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(50.dp)
                ) {
                    Icon(Icons.Rounded.StopCircle, contentDescription = null, modifier = Modifier.size(19.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = if (submitting) "Stopping Tunnel..." else "Stop Remote Access",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
    }
}
