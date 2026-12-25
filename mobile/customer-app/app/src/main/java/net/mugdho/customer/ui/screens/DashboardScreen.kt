package net.mugdho.customer.ui.screens

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.PersistableBundle
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.ManageAccounts
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Sensors
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.mugdho.customer.core.model.CustomerDashboardData
import net.mugdho.customer.core.model.CustomerTicket
import net.mugdho.customer.core.model.LiveTrafficData
import net.mugdho.customer.core.model.PaymentHistoryItem
import net.mugdho.customer.core.model.RemoteRouterSessionData
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository
import net.mugdho.customer.core.storage.TokenStore
import net.mugdho.customer.core.util.Formatters
import net.mugdho.customer.ui.components.Emerald3DPushButton
import net.mugdho.customer.ui.components.PillTone
import net.mugdho.customer.ui.components.StudioCard
import net.mugdho.customer.ui.components.StudioStatusBadge
import net.mugdho.customer.ui.components.WebPortalPalette
import net.mugdho.customer.ui.components.webPortalPalette
import java.util.Locale
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardScreen(
    repository: MugdhoRepository,
    tokenStore: TokenStore,
    dashboard: CustomerDashboardData?,
    liveTraffic: LiveTrafficData?,
    isInitialLoading: Boolean,
    isPullRefreshing: Boolean,
    errorMsg: String?,
    onRefresh: () -> Unit,
    onCallSupport: (String) -> Unit,
    onOpenEditProfile: () -> Unit,
    onGoToPayBill: () -> Unit,
    onGoToHistory: () -> Unit,
    onGoToTickets: () -> Unit,
    onGoToReport: () -> Unit,
    remoteRouterSession: RemoteRouterSessionData? = null,
    onOpenRemoteRouter: () -> Unit = {},
    onShowMessage: (String) -> Unit,
) {
    val clipboard = LocalClipboardManager.current
    val context = LocalContext.current
    val themePref by tokenStore.themeMode.collectAsState()
    val systemDark = isSystemInDarkTheme()
    val isDark = when (themePref) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }
    val palette = webPortalPalette(isDark)

    var recentPayments by remember { mutableStateOf<List<PaymentHistoryItem>>(emptyList()) }
    var recentTickets by remember { mutableStateOf<List<CustomerTicket>>(emptyList()) }
    var copiedId by remember { mutableStateOf(false) }
    var copiedMac by remember { mutableStateOf(false) }
    var showPppoePassword by remember { mutableStateOf(false) }
    val pullState = rememberPullToRefreshState()

    LaunchedEffect(dashboard) {
        if (dashboard != null) {
            when (val payRes = repository.getPaymentHistory()) {
                is ApiResult.Success -> recentPayments = payRes.data.take(4)
                is ApiResult.Error -> Unit
            }
            when (val tktRes = repository.getTickets()) {
                is ApiResult.Success -> recentTickets = tktRes.data.take(4)
                is ApiResult.Error -> Unit
            }
        }
    }

    if (dashboard == null && isInitialLoading) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = palette.emeraldPrimary)
        }
        return
    }

    PullToRefreshBox(
        isRefreshing = isPullRefreshing,
        onRefresh = onRefresh,
        state = pullState,
        modifier = Modifier.fillMaxSize()
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            if (!errorMsg.isNullOrBlank()) {
                item {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = if (isDark) Color(0xFF450A0A).copy(alpha = 0.45f) else Color(0xFFFEF2F2),
                        border = BorderStroke(1.dp, Color(0xFFEF4444).copy(alpha = 0.3f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = errorMsg,
                            fontSize = 13.sp,
                            color = palette.roseText,
                            modifier = Modifier.padding(14.dp)
                        )
                    }
                }
            }

            if (remoteRouterSession != null) {
                item {
                    val isRequested = remoteRouterSession.status == "requested"
                    val hasCode = !remoteRouterSession.pairingCode.isNullOrBlank() && !isRequested
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onOpenRemoteRouter() },
                        shape = RoundedCornerShape(16.dp),
                        color = if (isRequested) palette.emeraldPrimary.copy(alpha = 0.14f) else palette.wellBg,
                        border = BorderStroke(1.2.dp, palette.emeraldPrimary.copy(alpha = 0.45f)),
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                modifier = Modifier.weight(1f),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    Icons.Rounded.Router,
                                    contentDescription = null,
                                    tint = palette.emeraldText,
                                    modifier = Modifier.size(22.dp)
                                )
                                Column {
                                    Text(
                                        text = when {
                                            isRequested -> "Router Support Request"
                                            hasCode -> "Router Code: ${remoteRouterSession.pairingCode?.chunked(3)?.joinToString(" ")}"
                                            else -> "Router Support Tunnel Active"
                                        },
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = palette.primaryText
                                    )
                                    Text(
                                        text = if (isRequested) {
                                            "${remoteRouterSession.requestedByName ?: "ISP Staff"} wants to assist with your Wi-Fi router"
                                        } else {
                                            "Tap to view status or stop access anytime"
                                        },
                                        fontSize = 11.sp,
                                        color = palette.mutedText
                                    )
                                }
                            }
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = palette.emeraldPrimary
                            ) {
                                Text(
                                    text = if (isRequested) "Open" else "Manage",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }
                }
            }

            if (dashboard != null) {
                val isOnline = liveTraffic?.status?.let { it.equals("online", ignoreCase = true) }
                    ?: dashboard.network.onlineStatus
                val companyName = dashboard.company?.name ?: "Broadband ISP"
                val pppoeUser = dashboard.network.username.ifBlank { dashboard.customer.customerCode }
                val pppoePassword = dashboard.network.password
                val supportPhone = dashboard.company?.supportPhone

                val dlSpeedPair = Formatters.speedBps(if (isOnline) (liveTraffic?.effectiveDownloadBps ?: 0.0) else 0.0)
                val ulSpeedPair = Formatters.speedBps(if (isOnline) (liveTraffic?.effectiveUploadBps ?: 0.0) else 0.0)
                val liveDownText = "${dlSpeedPair.first} ${dlSpeedPair.second}"
                val liveUpText = "${ulSpeedPair.first} ${ulSpeedPair.second}"

                val currentIp = liveTraffic?.ip?.takeIf { it.isNotBlank() }
                    ?: liveTraffic?.currentIp?.takeIf { it.isNotBlank() && it != "—" }
                    ?: dashboard.router.currentIp
                val currentUptime = liveTraffic?.uptime?.takeIf { it.isNotBlank() }
                    ?: liveTraffic?.uptimeFormatted?.takeIf { it.isNotBlank() }
                    ?: dashboard.router.uptimeFormatted

                // 1. SUBSCRIBER STUDIO HEADER CARD (CraftedCustomerDashboard.tsx section 1)
                item {
                    StudioCard(palette = palette) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                StudioStatusBadge(
                                    text = companyName,
                                    tone = PillTone.NEUTRAL,
                                    palette = palette
                                )
                                StudioStatusBadge(
                                    text = if (isOnline) "PPPoE Online" else "PPPoE Offline",
                                    tone = if (isOnline) PillTone.SUCCESS else PillTone.NEUTRAL,
                                    palette = palette,
                                    showDot = true
                                )
                            }

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = dashboard.customer.fullName.ifBlank { "Subscriber" },
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Surface(
                                    modifier = Modifier.clickable(onClick = onOpenEditProfile),
                                    shape = RoundedCornerShape(12.dp),
                                    color = palette.wellBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                                    ) {
                                        Icon(
                                            Icons.Rounded.ManageAccounts,
                                            contentDescription = null,
                                            tint = palette.emeraldText,
                                            modifier = Modifier.size(14.dp)
                                        )
                                        Text(
                                            text = "Edit Profile",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = palette.labelText
                                        )
                                    }
                                }
                            }

                            // ID · PPPoE · Support Phone
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text("ID:", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = palette.mutedText)
                                    Text(
                                        text = dashboard.customer.customerCode,
                                        fontSize = 12.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.primaryText
                                    )
                                    Icon(
                                        imageVector = if (copiedId) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                                        contentDescription = "Copy Subscriber ID",
                                        tint = if (copiedId) palette.emeraldText else palette.iconMuted,
                                        modifier = Modifier
                                            .size(14.dp)
                                            .clickable {
                                                clipboard.setText(AnnotatedString(dashboard.customer.customerCode))
                                                copiedId = true
                                                onShowMessage("Subscriber ID copied.")
                                            }
                                    )
                                    Text("·", color = palette.mutedText, fontSize = 12.sp)
                                    Text("PPPoE:", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = palette.mutedText)
                                    Text(
                                        text = pppoeUser,
                                        fontSize = 12.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.primaryText,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                if (!supportPhone.isNullOrBlank()) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                                        modifier = Modifier.clickable { onCallSupport(supportPhone) }
                                    ) {
                                        Icon(
                                            Icons.Rounded.Call,
                                            contentDescription = null,
                                            tint = palette.emeraldText,
                                            modifier = Modifier.size(13.dp)
                                        )
                                        Text(
                                            text = supportPhone,
                                            fontSize = 12.sp,
                                            color = palette.labelText,
                                            fontWeight = FontWeight.Medium
                                        )
                                    }
                                }
                            }

                            HorizontalDivider(color = palette.fieldBorder)

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text(
                                        text = "Account Balance",
                                        fontSize = 11.sp,
                                        color = palette.mutedText
                                    )
                                    Text(
                                        text = if (dashboard.balance > 0) "Due ৳${dashboard.balance.roundToInt()}" else "৳0.00 Due",
                                        fontSize = 17.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.SemiBold,
                                        color = if (dashboard.balance > 0) palette.roseText else palette.emeraldText
                                    )
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(
                                        text = "Expires",
                                        fontSize = 11.sp,
                                        color = palette.mutedText
                                    )
                                    Text(
                                        text = Formatters.shortDate(dashboard.expiryDate),
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = palette.primaryText
                                    )
                                }
                            }

                            Emerald3DPushButton(
                                text = if (dashboard.balance > 0) "Pay Due Bill" else "Renew Plan",
                                loadingText = "",
                                isLoading = false,
                                palette = palette,
                                leadingIcon = Icons.Rounded.Bolt,
                                trailingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                                onClick = onGoToPayBill
                            )
                        }
                    }
                }

                // 2. CONNECTION & PPPoE SETUP CARD (Security-clean: NO Router Node name, includes PPPoE recovery!)
                item {
                    val router = dashboard.router
                    StudioCard(palette = palette) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(
                                        Icons.Rounded.Router,
                                        contentDescription = null,
                                        tint = palette.emeraldText,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Text(
                                        text = "Connection & PPPoE",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = palette.mutedText
                                    )
                                }
                                StudioStatusBadge(
                                    text = if (isOnline) "Online" else "Offline",
                                    tone = if (isOnline) PillTone.SUCCESS else PillTone.NEUTRAL,
                                    palette = palette
                                )
                            }

                            Text(
                                text = router.deviceVendor.ifBlank { "Wi-Fi Router" },
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.primaryText
                            )

                            HorizontalDivider(color = palette.fieldBorder)

                            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                                // PPPoE Username for router reset recovery
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("PPPoE User", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = palette.subtleText)
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Text(
                                            text = pppoeUser,
                                            fontSize = 12.sp,
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.Medium,
                                            color = palette.labelText
                                        )
                                        Icon(
                                            Icons.Rounded.ContentCopy,
                                            contentDescription = "Copy PPPoE user",
                                            tint = palette.iconMuted,
                                            modifier = Modifier
                                                .size(14.dp)
                                                .clickable {
                                                    clipboard.setText(AnnotatedString(pppoeUser))
                                                    onShowMessage("PPPoE username copied.")
                                                }
                                        )
                                    }
                                }

                                // PPPoE Password for router reset recovery (read-only)
                                if (!pppoePassword.isNullOrBlank()) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text("PPPoE Pass", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = palette.subtleText)
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            Text(
                                                text = if (showPppoePassword) pppoePassword else "••••••••",
                                                fontSize = 12.sp,
                                                fontFamily = FontFamily.Monospace,
                                                fontWeight = FontWeight.Medium,
                                                color = palette.labelText
                                            )
                                            Icon(
                                                imageVector = if (showPppoePassword) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                                contentDescription = "Reveal PPPoE password",
                                                tint = palette.iconMuted,
                                                modifier = Modifier
                                                    .size(15.dp)
                                                    .clickable { showPppoePassword = !showPppoePassword }
                                            )
                                            Icon(
                                                Icons.Rounded.ContentCopy,
                                                contentDescription = "Copy PPPoE password",
                                                tint = palette.iconMuted,
                                                modifier = Modifier
                                                    .size(14.dp)
                                                    .clickable {
                                                        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                                        val clip = ClipData.newPlainText("pppoe_password", pppoePassword).apply {
                                                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                                                description.extras = PersistableBundle().apply {
                                                                    putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
                                                                }
                                                            }
                                                        }
                                                        cm?.setPrimaryClip(clip)
                                                        onShowMessage("PPPoE password copied.")
                                                    }
                                            )
                                        }
                                    }
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("MAC", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = palette.subtleText)
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Text(router.macAddress, fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = palette.labelText)
                                        if (router.macAddress != "—") {
                                            Icon(
                                                imageVector = if (copiedMac) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                                                contentDescription = "Copy MAC",
                                                tint = if (copiedMac) palette.emeraldText else palette.iconMuted,
                                                modifier = Modifier
                                                    .size(13.dp)
                                                    .clickable {
                                                        clipboard.setText(AnnotatedString(router.macAddress))
                                                        copiedMac = true
                                                        onShowMessage("MAC address copied.")
                                                    }
                                            )
                                        }
                                    }
                                }

                                StudioMonoRow("IP", currentIp, palette)
                                StudioMonoRow("Uptime", currentUptime, palette, valueColor = palette.emeraldText)

                                HorizontalDivider(color = palette.fieldBorder.copy(alpha = 0.7f))

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("Live Speed", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = palette.subtleText)
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text(
                                            text = "↓ $liveDownText",
                                            fontSize = 12.sp,
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.SemiBold,
                                            color = palette.skyText
                                        )
                                        Text("·", fontSize = 12.sp, color = palette.subtleText)
                                        Text(
                                            text = "↑ $liveUpText",
                                            fontSize = 12.sp,
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.SemiBold,
                                            color = palette.emeraldText
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                // 3. OPTICAL RX CARD (Security-clean: NO OLT name, NO PON port!)
                item {
                    val onu = dashboard.onu
                    val rx = onu.rxPower
                    val hasOnuRecord = rx != null ||
                        !onu.onuMac.isNullOrBlank() ||
                        !onu.onuId.isNullOrBlank() ||
                        !onu.oltName.isNullOrBlank() ||
                        !onu.ponPort.isNullOrBlank()
                    val isOfflineRx = rx == null || onu.laserStatus.equals("offline", true) || rx > -8.0
                    val (laserLabel, laserTone, barColor, barPercent) = when {
                        !hasOnuRecord -> LaserSpec("Not Found", PillTone.NEUTRAL, palette.subtleText, 0f)
                        isOfflineRx -> LaserSpec("Offline", PillTone.NEUTRAL, palette.subtleText, 0f)
                        rx!! >= -24.0 -> LaserSpec(
                            "Optimal",
                            PillTone.SUCCESS,
                            Color(0xFF10B981),
                            (((rx.coerceIn(-32.0, -8.0) + 32.0) / 24.0)).toFloat()
                        )
                        rx >= -27.0 -> LaserSpec(
                            "Warning",
                            PillTone.WARNING,
                            Color(0xFFF59E0B),
                            (((rx.coerceIn(-32.0, -8.0) + 32.0) / 24.0)).toFloat()
                        )
                        else -> LaserSpec(
                            "High Loss",
                            PillTone.DANGER,
                            Color(0xFFF43F5E),
                            (((rx.coerceIn(-32.0, -8.0) + 32.0) / 24.0)).toFloat()
                        )
                    }

                    StudioCard(palette = palette) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(
                                        Icons.Rounded.Sensors,
                                        contentDescription = null,
                                        tint = palette.emeraldText,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Text("Optical Rx", fontSize = 12.sp, fontWeight = FontWeight.Medium, color = palette.mutedText)
                                }
                                StudioStatusBadge(text = laserLabel, tone = laserTone, palette = palette)
                            }

                            Text(
                                text = when {
                                    !hasOnuRecord -> "No OLT Found"
                                    rx != null -> String.format(Locale.US, "%.2f dBm", rx)
                                    else -> onu.power
                                },
                                fontSize = if (!hasOnuRecord) 20.sp else 24.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.SemiBold,
                                color = if (!hasOnuRecord) palette.mutedText else palette.primaryText
                            )

                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(7.dp)
                                    .clip(CircleShape)
                                    .background(palette.fieldBg)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth(barPercent.coerceIn(0f, 1f))
                                        .height(7.dp)
                                        .clip(CircleShape)
                                        .background(barColor)
                                )
                            }
                            Text(
                                text = if (!hasOnuRecord) "No optical link detected" else "Optimal -12 to -24 dBm",
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                color = palette.subtleText
                            )

                            HorizontalDivider(color = palette.fieldBorder)

                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                StudioMonoRow(
                                    "State",
                                    if (!hasOnuRecord) "Not Found" else onu.status.replaceFirstChar { it.uppercase() },
                                    palette,
                                    valueColor = when {
                                        !hasOnuRecord -> palette.mutedText
                                        onu.status.equals("online", true) -> palette.emeraldText
                                        else -> palette.mutedText
                                    }
                                )
                                onu.uptime?.takeIf { it.isNotBlank() }?.let {
                                    StudioMonoRow("ONU Uptime", it, palette)
                                }
                                onu.onuMac?.let {
                                    StudioMonoRow("ONU MAC", it, palette)
                                }
                            }
                        }
                    }
                }

                // 4. MONTHLY USAGE & PLAN VALIDITY SIDE-BY-SIDE CARDS
                item {
                    val usage = dashboard.monthlyUsage
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(Icons.Rounded.Storage, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                                    StudioStatusBadge(
                                        text = usage.monthName.ifBlank { "Month" }.take(8),
                                        tone = PillTone.NEUTRAL,
                                        palette = palette
                                    )
                                }
                                Text("Monthly Usage", fontSize = 12.sp, color = palette.mutedText)
                                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(
                                        text = String.format(Locale.US, "%.2f", usage.totalGB),
                                        fontSize = 20.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.primaryText
                                    )
                                    Text("GB", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = palette.subtleText)
                                }
                                HorizontalDivider(color = palette.fieldBorder)
                                StudioMonoRow("↓ Down", "${String.format(Locale.US, "%.2f", usage.downloadGB)} GB", palette, palette.skyText)
                                StudioMonoRow("↑ Up", "${String.format(Locale.US, "%.2f", usage.uploadGB)} GB", palette, palette.emeraldText)
                                StudioMonoRow("Drops", "${usage.disconnectCount}", palette)
                            }
                        }

                        val billTone = when (dashboard.billingStatus.lowercase()) {
                            "paid" -> PillTone.SUCCESS
                            "expired" -> PillTone.DANGER
                            else -> PillTone.WARNING
                        }
                        StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(Icons.Rounded.Bolt, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                                    StudioStatusBadge(text = dashboard.billingStatus, tone = billTone, palette = palette)
                                }
                                Text(
                                    text = dashboard.packageName,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "৳${dashboard.planPrice.roundToInt()} / month",
                                    fontSize = 12.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.emeraldText
                                )
                                HorizontalDivider(color = palette.fieldBorder)
                                StudioMonoRow("Expiry", Formatters.shortDate(dashboard.expiryDate), palette)
                                StudioMonoRow(
                                    "Due",
                                    "৳${dashboard.balance.roundToInt()}",
                                    palette,
                                    if (dashboard.balance > 0) palette.roseText else palette.emeraldText
                                )
                                Surface(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(34.dp)
                                        .clickable(onClick = onGoToPayBill),
                                    shape = RoundedCornerShape(10.dp),
                                    color = palette.wellBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Text(
                                            text = "Renew Plan →",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = palette.labelText
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                // 5. MONTHLY TRAFFIC HORIZONTAL BAR CARD (CraftedCustomerDashboard.tsx section 3)
                item {
                    val downGb = dashboard.monthlyUsage.downloadGB
                    val upGb = dashboard.monthlyUsage.uploadGB
                    val maxBar = maxOf(downGb, upGb, 0.1)

                    StudioCard(palette = palette) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(Icons.Rounded.BarChart, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                                    Text("Monthly Traffic", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                }
                                Text(
                                    text = "Speed Report ↗",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.emeraldText,
                                    modifier = Modifier.clickable(onClick = onGoToReport)
                                )
                            }

                            TrafficBarLine(
                                label = "Download",
                                valueText = "${String.format(Locale.US, "%.2f", downGb)} GB",
                                fraction = (downGb / maxBar).toFloat(),
                                color = Color(0xFF0EA5E9),
                                palette = palette
                            )
                            TrafficBarLine(
                                label = "Upload",
                                valueText = "${String.format(Locale.US, "%.2f", upGb)} GB",
                                fraction = (upGb / maxBar).toFloat(),
                                color = Color(0xFF10B981),
                                palette = palette
                            )
                        }
                    }
                }

                // 6. RECENT PAYMENTS CARD (CraftedCustomerDashboard.tsx)
                item {
                    StudioCard(palette = palette) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(Icons.Rounded.Description, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                                    Text("Recent Payments", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                }
                                Text(
                                    text = "Full History ↗",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.emeraldText,
                                    modifier = Modifier.clickable(onClick = onGoToHistory)
                                )
                            }

                            if (recentPayments.isEmpty()) {
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = palette.fieldBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(
                                        text = "No payment statements found.",
                                        fontSize = 12.sp,
                                        color = palette.mutedText,
                                        modifier = Modifier.padding(16.dp)
                                    )
                                }
                            } else {
                                recentPayments.forEach { pay ->
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(vertical = 4.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column {
                                            Text(
                                                text = pay.gateway.uppercase(),
                                                fontSize = 12.sp,
                                                fontFamily = FontFamily.Monospace,
                                                fontWeight = FontWeight.SemiBold,
                                                color = palette.primaryText
                                            )
                                            Text(
                                                text = Formatters.shortDate(pay.paidAt),
                                                fontSize = 11.sp,
                                                color = palette.mutedText
                                            )
                                        }
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            Text(
                                                text = "৳${pay.amount.roundToInt()}",
                                                fontSize = 13.sp,
                                                fontFamily = FontFamily.Monospace,
                                                fontWeight = FontWeight.SemiBold,
                                                color = palette.emeraldText
                                            )
                                            StudioStatusBadge(
                                                text = pay.status,
                                                tone = PillTone.SUCCESS,
                                                palette = palette
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // 7. SUPPORT DESK CARD
                item {
                    StudioCard(palette = palette) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(Icons.Rounded.ConfirmationNumber, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                                    Text("Support Desk", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                }
                                Surface(
                                    modifier = Modifier.clickable(onClick = onGoToTickets),
                                    shape = RoundedCornerShape(10.dp),
                                    color = palette.wellBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                ) {
                                    Text(
                                        text = "+ Open Ticket",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.labelText,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                    )
                                }
                            }

                            if (recentTickets.isEmpty()) {
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = palette.fieldBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(
                                        text = "No active technical tickets logged.",
                                        fontSize = 12.sp,
                                        color = palette.mutedText,
                                        modifier = Modifier.padding(16.dp)
                                    )
                                }
                            } else {
                                recentTickets.forEach { tkt ->
                                    val tone = when (tkt.status.lowercase()) {
                                        "resolved", "closed" -> PillTone.SUCCESS
                                        "in_progress" -> PillTone.INFO
                                        else -> PillTone.WARNING
                                    }
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(vertical = 4.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = tkt.title,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Medium,
                                                color = palette.primaryText,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Text(
                                                text = "${tkt.ticketNumber} · ${Formatters.shortDate(tkt.createdAt)}",
                                                fontSize = 11.sp,
                                                fontFamily = FontFamily.Monospace,
                                                color = palette.mutedText
                                            )
                                        }
                                        Spacer(modifier = Modifier.width(8.dp))
                                        StudioStatusBadge(
                                            text = tkt.status.replace('_', ' '),
                                            tone = tone,
                                            palette = palette
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private data class LaserSpec(val label: String, val tone: PillTone, val barColor: Color, val fraction: Float)

@Composable
private fun StudioMonoRow(
    label: String,
    value: String,
    palette: WebPortalPalette,
    valueColor: Color? = null,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            fontSize = 11.sp,
            fontFamily = FontFamily.Monospace,
            color = palette.subtleText
        )
        Text(
            text = value,
            fontSize = 12.sp,
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.Medium,
            color = valueColor ?: palette.labelText,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun TrafficBarLine(
    label: String,
    valueText: String,
    fraction: Float,
    color: Color,
    palette: WebPortalPalette,
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(label, fontSize = 12.sp, color = palette.mutedText)
            Text(
                text = valueText,
                fontSize = 12.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                color = palette.primaryText
            )
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(10.dp)
                .clip(RoundedCornerShape(6.dp))
                .background(palette.fieldBg)
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(fraction.coerceIn(0.03f, 1f))
                    .height(10.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(color)
            )
        }
    }
}
