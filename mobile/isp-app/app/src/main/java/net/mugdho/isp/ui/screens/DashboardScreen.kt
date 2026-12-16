package net.mugdho.isp.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.automirrored.rounded.ReceiptLong
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.Autorenew
import androidx.compose.material.icons.rounded.Campaign
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.mugdho.isp.core.model.DashboardChartsResponse
import net.mugdho.isp.core.model.DashboardStats
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.perm
import net.mugdho.isp.ui.components.StatusPill
import net.mugdho.isp.ui.components.StudioCard
import net.mugdho.isp.ui.components.UniformIconBadge
import net.mugdho.isp.ui.components.WebPortalPalette
import net.mugdho.isp.ui.components.formatBdt

@Composable
fun DashboardScreen(
    me: MeResponse?,
    stats: DashboardStats,
    charts: DashboardChartsResponse,
    palette: WebPortalPalette,
    onOpenCustomersFilter: (type: String?, status: String?) -> Unit,
    onOpenAddClient: () -> Unit,
    onOpenNetwork: () -> Unit,
    onOpenTickets: () -> Unit,
    onOpenDueInvoices: () -> Unit,
    onOpenExpiringAccounts: () -> Unit,
    onOpenSms: () -> Unit,
    onOpenOutages: () -> Unit,
) {
    val onlineCount = charts.onlineUsers
    val totalNet = charts.activeUsers.coerceAtLeast(stats.totalActive)
    val onlineRatio = if (totalNet > 0) (onlineCount.toFloat() / totalNet.toFloat()).coerceIn(0f, 1f) else 0f

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Operator & Live Network Ratio Hero Card
        item {
            StudioCard(palette = palette) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Welcome back, ${me?.fullName ?: "Operator"}",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold,
                            color = palette.primaryText,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = me?.tenantName ?: "Broadband Operations",
                            fontSize = 12.sp,
                            color = palette.mutedText,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    StatusPill(text = me?.roleLabel ?: "Operator", color = palette.emeraldText)
                }

                if (me?.isResellerRole == true && !me.perm("hide_dashboard_balance")) {
                    Spacer(modifier = Modifier.height(10.dp))
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = palette.emeraldPrimary.copy(alpha = 0.10f),
                        border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.25f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(
                                    Icons.Rounded.AccountBalanceWallet,
                                    contentDescription = null,
                                    tint = palette.emeraldText,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Wallet Balance", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText)
                            }
                            Text(formatBdt(me.balance), fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                        }
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(palette.emeraldPrimary)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Live Online Sessions", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText)
                    }
                    Text("$onlineCount / $totalNet", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                }
                Spacer(modifier = Modifier.height(8.dp))
                LinearProgressIndicator(
                    progress = { onlineRatio },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(7.dp)
                        .clip(RoundedCornerShape(999.dp)),
                    color = palette.emeraldPrimary,
                    trackColor = palette.wellBg,
                    strokeCap = StrokeCap.Round
                )
            }
        }

        // 2. Subscriber Metrics Grid
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    KpiMiniCard(
                        title = "Total Clients",
                        value = stats.totalCustomers.toString(),
                        subtitle = "+${stats.thisMonthJoin} this month",
                        accent = palette.skyText,
                        palette = palette,
                        modifier = Modifier.weight(1f),
                        onClick = { onOpenCustomersFilter(null, null) }
                    )
                    KpiMiniCard(
                        title = "Active Paid",
                        value = stats.totalActive.toString(),
                        subtitle = "$onlineCount online now",
                        accent = palette.emeraldText,
                        palette = palette,
                        modifier = Modifier.weight(1f),
                        onClick = { onOpenCustomersFilter(null, "active") }
                    )
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    KpiMiniCard(
                        title = "Due / Unpaid",
                        value = stats.dueCustomers.toString(),
                        subtitle = if (me == null || stats.isSalesHidden || me.perm("hide_dashboard_sales")) "Tap to view" else formatBdt(stats.totalDueAmount),
                        accent = palette.amberText,
                        palette = palette,
                        modifier = Modifier.weight(1f),
                        onClick = { onOpenCustomersFilter(null, "Due") }
                    )
                    KpiMiniCard(
                        title = "Expired",
                        value = stats.expiredCustomers.toString(),
                        subtitle = "${stats.suspendedCustomers} suspended",
                        accent = palette.roseText,
                        palette = palette,
                        modifier = Modifier.weight(1f),
                        onClick = { onOpenCustomersFilter("expired", null) }
                    )
                }
            }
        }

        // 3. Collections Summary
        if (me != null && !stats.isSalesHidden && !me.perm("hide_dashboard_sales")) {
            item {
                StudioCard(palette = palette) {
                    Text("Collections Overview", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = palette.wellBg,
                            border = BorderStroke(1.dp, palette.fieldBorder),
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(modifier = Modifier.padding(12.dp)) {
                                Text("Today", fontSize = 11.sp, color = palette.mutedText)
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(formatBdt(stats.todayCollection), fontSize = 17.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                                Text("Online: ${formatBdt(stats.onlinePaymentToday)}", fontSize = 10.sp, color = palette.mutedText)
                            }
                        }
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = palette.wellBg,
                            border = BorderStroke(1.dp, palette.fieldBorder),
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(modifier = Modifier.padding(12.dp)) {
                                Text("This Month", fontSize = 11.sp, color = palette.mutedText)
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(formatBdt(stats.thisMonthCollection), fontSize = 17.sp, fontWeight = FontWeight.Bold, color = palette.skyText)
                                Text("Online: ${formatBdt(stats.onlinePaymentThisMonth)}", fontSize = 10.sp, color = palette.mutedText)
                            }
                        }
                    }
                }
            }
        }

        // 4. Quick Operations Grid (Uniform 34dp icon badges + 17dp icons)
        item {
            StudioCard(palette = palette) {
                Text("Quick Operations", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                Spacer(modifier = Modifier.height(10.dp))
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (me.perm("can_create_customer")) {
                            QuickOpButton(
                                label = "New Client",
                                icon = Icons.Rounded.PersonAdd,
                                accent = palette.emeraldText,
                                palette = palette,
                                modifier = Modifier.weight(1f),
                                onClick = onOpenAddClient
                            )
                        } else {
                            QuickOpButton(
                                label = "All Clients",
                                icon = Icons.Rounded.Group,
                                accent = palette.emeraldText,
                                palette = palette,
                                modifier = Modifier.weight(1f),
                                onClick = { onOpenCustomersFilter(null, null) }
                            )
                        }
                        if (me.perm("can_view_invoice")) {
                            QuickOpButton(
                                label = "Due Invoices",
                                icon = Icons.AutoMirrored.Rounded.ReceiptLong,
                                accent = palette.amberText,
                                palette = palette,
                                modifier = Modifier.weight(1f),
                                onClick = onOpenDueInvoices
                            )
                        }
                    }

                    if (me?.isLevel0 == true || me.perm("can_recharge") || me.perm("pppoe_manage")) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (me?.isLevel0 == true || me.perm("can_recharge")) {
                                QuickOpButton(
                                    label = "Expiring / Bulk",
                                    icon = Icons.Rounded.Schedule,
                                    accent = palette.roseText,
                                    palette = palette,
                                    modifier = Modifier.weight(1f),
                                    onClick = onOpenExpiringAccounts
                                )
                            }
                            if (me?.isLevel0 == true || me.perm("pppoe_manage")) {
                                QuickOpButton(
                                    label = "Network & OLT",
                                    icon = Icons.Rounded.Router,
                                    accent = palette.skyText,
                                    palette = palette,
                                    modifier = Modifier.weight(1f),
                                    onClick = onOpenNetwork
                                )
                            }
                        }
                    }

                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (me != null && me.featureFlags?.supportTicketsEnabled == true) {
                            QuickOpButton(
                                label = "Tickets (${charts.ticketPending})",
                                icon = Icons.Rounded.ConfirmationNumber,
                                accent = palette.amberText,
                                palette = palette,
                                modifier = Modifier.weight(1f),
                                onClick = onOpenTickets
                            )
                        }
                        if (me != null && !me.isResellerAgent && me.featureFlags?.smsEnabled == true && me.perm("can_send_sms")) {
                            QuickOpButton(
                                label = "Send SMS",
                                icon = Icons.Rounded.Sms,
                                accent = palette.emeraldText,
                                palette = palette,
                                modifier = Modifier.weight(1f),
                                onClick = onOpenSms
                            )
                        } else {
                            QuickOpButton(
                                label = "Online Clients",
                                icon = Icons.Rounded.Wifi,
                                accent = palette.emeraldText,
                                palette = palette,
                                modifier = Modifier.weight(1f),
                                onClick = { onOpenCustomersFilter("online", null) }
                            )
                        }
                    }

                    if (me?.isLevel0 == true) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            QuickOpButton(
                                label = "Outage Alert",
                                icon = Icons.Rounded.Campaign,
                                accent = palette.violetText,
                                palette = palette,
                                modifier = Modifier.weight(1f),
                                onClick = onOpenOutages
                            )
                            QuickOpButton(
                                label = "Online ($onlineCount)",
                                icon = Icons.Rounded.Autorenew,
                                accent = palette.skyText,
                                palette = palette,
                                modifier = Modifier.weight(1f),
                                onClick = { onOpenCustomersFilter("online", null) }
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun KpiMiniCard(
    title: String,
    value: String,
    subtitle: String,
    accent: Color,
    palette: WebPortalPalette,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = palette.sheetBg,
        border = BorderStroke(1.dp, palette.sheetBorder),
        modifier = modifier
            .clip(RoundedCornerShape(16.dp))
            .clickable { onClick() }
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Text(title, fontSize = 11.sp, fontWeight = FontWeight.Medium, color = palette.mutedText)
            Spacer(modifier = Modifier.height(4.dp))
            Text(value, fontSize = 21.sp, fontWeight = FontWeight.Bold, color = accent)
            Spacer(modifier = Modifier.height(2.dp))
            Text(subtitle, fontSize = 10.sp, color = palette.mutedText, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun QuickOpButton(
    label: String,
    icon: ImageVector,
    accent: Color,
    palette: WebPortalPalette,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = palette.wellBg,
        border = BorderStroke(1.dp, palette.fieldBorder),
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable { onClick() }
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            UniformIconBadge(icon = icon, accent = accent, size = 32.dp, iconSize = 17.dp)
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = label,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = palette.primaryText,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}
