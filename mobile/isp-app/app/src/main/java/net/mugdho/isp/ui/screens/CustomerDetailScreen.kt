package net.mugdho.isp.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Autorenew
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.LinkOff
import androidx.compose.material.icons.rounded.NetworkPing
import androidx.compose.material.icons.rounded.PauseCircle
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.PersonOff
import androidx.compose.material.icons.rounded.PlayCircle
import androidx.compose.material.icons.rounded.PowerOff
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Sensors
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import net.mugdho.isp.core.model.CustomerDetailPayload
import net.mugdho.isp.core.model.CustomerListItem
import net.mugdho.isp.core.model.CustomerSessionLogItem
import net.mugdho.isp.core.model.CustomerTaskLogItem
import net.mugdho.isp.core.model.InvoiceItem
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.StaffRemoteRouterSessionDto
import net.mugdho.isp.core.model.perm
import net.mugdho.isp.core.repository.ApiResult
import net.mugdho.isp.core.repository.IspRepository
import net.mugdho.isp.ui.components.CircleIconButton
import net.mugdho.isp.ui.components.CompactOutlinedButton
import net.mugdho.isp.ui.components.CompactSolidButton
import net.mugdho.isp.ui.components.Emerald3DPushButton
import net.mugdho.isp.ui.components.PageTopBar
import net.mugdho.isp.ui.components.StatusPill
import net.mugdho.isp.ui.components.StudioCard
import net.mugdho.isp.ui.components.UniformIconBadge
import net.mugdho.isp.ui.components.WebPortalInputBox
import net.mugdho.isp.ui.components.WebPortalPalette
import net.mugdho.isp.ui.components.formatBdt
import net.mugdho.isp.ui.components.formatBytesCompact
import net.mugdho.isp.ui.components.formatDateTimeCompact
import net.mugdho.isp.ui.components.formatUptimeCompact

private enum class DetailTab(val label: String) {
    OVERVIEW("Overview"),
    INVOICES("Invoices"),
    LOGS("Logs"),
}

@Composable
fun CustomerDetailScreen(
    customerSummary: CustomerListItem,
    me: MeResponse?,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onOpenEdit: (CustomerDetailPayload) -> Unit,
    onShowMessage: (String) -> Unit,
    onDataChanged: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var detail by remember { mutableStateOf<CustomerDetailPayload?>(null) }
    var invoices by remember { mutableStateOf<List<InvoiceItem>>(emptyList()) }
    var sessionLogs by remember { mutableStateOf<List<CustomerSessionLogItem>>(emptyList()) }
    var taskLogs by remember { mutableStateOf<List<CustomerTaskLogItem>>(emptyList()) }
    var logsLoaded by remember { mutableStateOf(false) }
    var loadingLogs by remember { mutableStateOf(false) }

    var loading by remember { mutableStateOf(true) }
    var liveSyncing by remember { mutableStateOf(false) }
    var actionBusy by remember { mutableStateOf(false) }
    var activeTab by remember { mutableStateOf(DetailTab.OVERVIEW) }

    var showRenewBox by remember { mutableStateOf(false) }
    var renewMonths by remember { mutableIntStateOf(1) }
    var renewCreditDue by remember { mutableStateOf(false) }

    var showPayBox by remember { mutableStateOf(false) }
    var payAmount by remember { mutableStateOf("") }

    var showSmsBox by remember { mutableStateOf(false) }
    var smsBody by remember { mutableStateOf("") }

    var showTicketBox by remember { mutableStateOf(false) }
    var ticketTitle by remember { mutableStateOf("") }
    var ticketDesc by remember { mutableStateOf("") }
    var ticketPriority by remember { mutableStateOf("medium") }

    var showRemoteRouterDialog by remember { mutableStateOf(false) }
    var remoteSession by remember { mutableStateOf<StaffRemoteRouterSessionDto?>(null) }
    var remoteCodeInput by remember { mutableStateOf("") }
    var remoteBusy by remember { mutableStateOf(false) }

    var invoiceToCancel by remember { mutableStateOf<InvoiceItem?>(null) }

    fun loadLogs() {
        loadingLogs = true
        scope.launch {
            val sDef = async { repository.getCustomerSessionLogs(customerSummary.customerId) }
            val tDef = async { repository.getCustomerTaskLogs(customerSummary.customerId) }
            val sRes = sDef.await()
            if (sRes is ApiResult.Success) sessionLogs = sRes.data
            val tRes = tDef.await()
            if (tRes is ApiResult.Success) taskLogs = tRes.data
            logsLoaded = true
            loadingLogs = false
        }
    }

    fun loadAll(liveCheck: Boolean = false) {
        scope.launch {
            if (detail == null) loading = true
            if (liveCheck) liveSyncing = true
            val dDef = async { repository.getCustomerDetail(customerSummary.customerId, liveCheck = liveCheck) }
            val iDef = async { repository.getCustomerInvoices(customerSummary.customerId) }

            when (val res = dDef.await()) {
                is ApiResult.Success -> {
                    detail = res.data
                    val due = res.data.billing.balanceDue
                    payAmount = if (due > 0) due.toInt().toString() else res.data.service.price.toInt().toString()
                }
                is ApiResult.Error -> onShowMessage(res.message)
            }
            when (val iRes = iDef.await()) {
                is ApiResult.Success -> invoices = iRes.data
                is ApiResult.Error -> Unit
            }
            loading = false
            liveSyncing = false
        }
    }

    LaunchedEffect(customerSummary.customerId) {
        loadAll(liveCheck = false)
    }

    LaunchedEffect(activeTab) {
        if (activeTab == DetailTab.LOGS && !logsLoaded) {
            loadLogs()
        }
    }

    val d = detail
    val displayName = d?.customer?.fullName?.ifBlank { customerSummary.fullName } ?: customerSummary.fullName
    val displayCode = d?.customer?.customerCode?.ifBlank { customerSummary.customerCode } ?: customerSummary.customerCode
    val isOnline = d?.network?.onlineStatus ?: customerSummary.onlineStatus
    val billingStatus = d?.billing?.billingStatus?.ifBlank { customerSummary.billingStatus } ?: customerSummary.billingStatus

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar(
            title = displayName,
            subtitle = "#$displayCode · ${d?.customer?.area ?: customerSummary.areaName ?: "Client"}",
            palette = palette,
            onBack = onBack,
            trailingAction = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (d != null && (me.perm("can_edit_customer") || me.perm("pppoe_change_username"))) {
                        CircleIconButton(
                            icon = Icons.Rounded.Edit,
                            contentDescription = "Edit",
                            tint = palette.skyText,
                            palette = palette,
                            onClick = { onOpenEdit(d) }
                        )
                    }
                    CircleIconButton(
                        icon = Icons.Rounded.Refresh,
                        contentDescription = "Live Sync",
                        tint = palette.emeraldText,
                        palette = palette,
                        isLoading = liveSyncing,
                        onClick = { loadAll(liveCheck = true) }
                    )
                }
            }
        )

        // Sub-Tab Selector (Overview / Invoices)
        Surface(
            color = palette.sheetBg,
            border = BorderStroke(1.dp, palette.sheetBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                DetailTab.entries.forEach { tab ->
                    val sel = activeTab == tab
                    val label = if (tab == DetailTab.INVOICES) "Invoices (${invoices.size})" else tab.label
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                        border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(999.dp))
                            .clickable { activeTab = tab }
                    ) {
                        Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                            Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.labelText)
                        }
                    }
                }
            }
        }

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else if (activeTab == DetailTab.INVOICES) {
            if (invoices.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                    StudioCard(palette = palette) {
                        Text("No invoices recorded", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text("Invoices appear here after service activation or renewal.", fontSize = 12.sp, color = palette.mutedText)
                    }
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(invoices, key = { it.invoiceId }) { inv ->
                        val isPaid = inv.status.equals("paid", true) || inv.balanceDue <= 0.0
                        val isCancelled = inv.status.equals("cancelled", true)
                        StudioCard(palette = palette) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("INV #${inv.invoiceNumber}", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    Text("${inv.packageName ?: "Service"} · ${formatDateTimeCompact(inv.invoiceDate ?: inv.createdAt)}", fontSize = 11.sp, color = palette.mutedText)
                                }
                                StatusPill(
                                    text = inv.status.replaceFirstChar { it.uppercase() },
                                    color = when {
                                        isCancelled -> palette.roseText
                                        isPaid -> palette.emeraldText
                                        else -> palette.amberText
                                    }
                                )
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Total: ${formatBdt(inv.totalAmount)}", fontSize = 12.sp, color = palette.labelText)
                                Text(
                                    text = if (inv.balanceDue > 0 && !isCancelled) "Due: ${formatBdt(inv.balanceDue)}" else "Paid: ${formatBdt(inv.paidAmount)}",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (inv.balanceDue > 0 && !isCancelled) palette.roseText else palette.emeraldText
                                )
                            }
                            if (!isPaid && !isCancelled) {
                                Spacer(modifier = Modifier.height(10.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (me.perm("can_collect_payment")) {
                                        CompactSolidButton(
                                            text = "Collect ${formatBdt(inv.balanceDue)}",
                                            icon = Icons.Rounded.Payments,
                                            containerColor = palette.emeraldPrimary,
                                            enabled = !actionBusy,
                                            modifier = Modifier.weight(1f),
                                            onClick = {
                                                actionBusy = true
                                                scope.launch {
                                                    when (val r = repository.recordPayment(customerSummary.customerId, inv.balanceDue, "cash", "Collected INV #${inv.invoiceNumber}")) {
                                                        is ApiResult.Success -> {
                                                            onShowMessage(r.data)
                                                            loadAll(liveCheck = false)
                                                            onDataChanged()
                                                        }
                                                        is ApiResult.Error -> onShowMessage(r.message)
                                                    }
                                                    actionBusy = false
                                                }
                                            }
                                        )
                                    }
                                    if (me?.isLevel0 == true && me.hasPerm("can_edit_invoice")) {
                                        CompactOutlinedButton(
                                            text = "Cancel",
                                            contentColor = palette.roseText,
                                            borderColor = palette.roseText.copy(alpha = 0.4f),
                                            enabled = !actionBusy,
                                            onClick = { invoiceToCancel = inv }
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else if (activeTab == DetailTab.LOGS) {
            if (loadingLogs && !logsLoaded) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = palette.emeraldPrimary)
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        Text("Recent Task & Billing Logs", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.labelText)
                    }
                    if (taskLogs.isEmpty()) {
                        item {
                            StudioCard(palette = palette) {
                                Text("No task logs recorded yet", fontSize = 13.sp, color = palette.mutedText)
                            }
                        }
                    } else {
                        items(taskLogs, key = { it.logId }) { t ->
                            StudioCard(palette = palette) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    UniformIconBadge(icon = Icons.Rounded.History, accent = palette.skyText, size = 32.dp, iconSize = 16.dp)
                                    Spacer(modifier = Modifier.width(10.dp))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(t.actionTitle.ifBlank { "Activity" }, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                        if (t.actionDetails.isNotBlank()) {
                                            Text(t.actionDetails, fontSize = 11.sp, color = palette.labelText, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                        }
                                        Text("${t.performedByName} · ${formatDateTimeCompact(t.createdAt)}", fontSize = 10.sp, color = palette.mutedText)
                                    }
                                }
                            }
                        }
                    }

                    item {
                        Spacer(modifier = Modifier.height(4.dp))
                        Text("Recent PPPoE Sessions", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.labelText)
                    }
                    if (sessionLogs.isEmpty()) {
                        item {
                            StudioCard(palette = palette) {
                                Text("No session history recorded yet", fontSize = 13.sp, color = palette.mutedText)
                            }
                        }
                    } else {
                        items(sessionLogs.take(25)) { s ->
                            StudioCard(palette = palette) {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${s.start} → ${s.end}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                        Text("IP: ${s.ip} · MAC: ${s.mac}", fontSize = 11.sp, color = palette.mutedText)
                                        if (s.reason.isNotBlank()) {
                                            Text(s.reason, fontSize = 10.sp, color = palette.mutedText)
                                        }
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        StatusPill(text = s.duration, color = if (s.isOngoing) palette.emeraldText else palette.skyText)
                                        Spacer(modifier = Modifier.height(3.dp))
                                        Text(s.total, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else {
            val payload = d ?: CustomerDetailPayload()
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                // 1. Hero Status & Quick Call
                item {
                    StudioCard(palette = palette) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(
                                    modifier = Modifier
                                        .size(10.dp)
                                        .clip(CircleShape)
                                        .background(if (isOnline) palette.emeraldPrimary else palette.mutedText.copy(alpha = 0.5f))
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(
                                    text = if (isOnline) "Online Session Active" else "Currently Offline",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isOnline) palette.emeraldText else palette.mutedText
                                )
                            }
                            val statusColor = when (billingStatus.lowercase()) {
                                "paid" -> palette.emeraldText
                                "due", "pending" -> palette.amberText
                                else -> palette.roseText
                            }
                            StatusPill(text = billingStatus, color = statusColor)
                        }

                        val heroOlt = payload.onu.olt?.takeIf { it.isNotBlank() } ?: customerSummary.oltName
                        val heroPon = payload.onu.ponId?.takeIf { it.isNotBlank() } ?: customerSummary.ponId
                        val heroRx = payload.onu.rxPower ?: customerSummary.rxPower
                        val heroOnuStatus = payload.onu.status ?: customerSummary.onuStatus ?: "unknown"
                        if (!heroOlt.isNullOrBlank() || heroRx != null) {
                            val isOnuOnline = heroOnuStatus.equals("online", ignoreCase = true)
                            val rxVal = heroRx ?: 0.0
                            val signalColor = when {
                                !isOnuOnline && heroOnuStatus != "unknown" -> palette.roseText
                                rxVal == 0.0 -> palette.mutedText
                                rxVal < -27.5 -> palette.roseText
                                rxVal < -24.5 -> palette.amberText
                                else -> palette.emeraldText
                            }
                            val rxLabel = when {
                                !isOnuOnline && heroOnuStatus != "unknown" -> "ONU Offline"
                                rxVal == 0.0 -> "No Signal"
                                rxVal < -27.5 -> "Critical"
                                rxVal < -24.5 -> "Weak"
                                else -> "Good"
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = signalColor.copy(alpha = 0.10f),
                                border = BorderStroke(1.dp, signalColor.copy(alpha = 0.35f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                        Icon(
                                            Icons.Rounded.Sensors,
                                            contentDescription = "Optical Signal",
                                            tint = signalColor,
                                            modifier = Modifier.size(18.dp)
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Column {
                                            Text(
                                                text = listOfNotNull(heroOlt, heroPon).joinToString(" · ").ifBlank { "Optical ONU" },
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = palette.primaryText,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Text(
                                                text = "Laser Optical Rx · $rxLabel",
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.Medium,
                                                color = signalColor
                                            )
                                        }
                                    }
                                    StatusPill(
                                        text = if (heroRx != null && heroRx != 0.0) "${String.format(java.util.Locale.US, "%.2f", heroRx)} dBm" else (payload.onu.power ?: "—"),
                                        color = signalColor
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(10.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (!payload.customer.phone.isNullOrBlank()) {
                                CompactOutlinedButton(
                                    text = "Call",
                                    icon = Icons.Rounded.Call,
                                    contentColor = palette.skyText,
                                    borderColor = palette.fieldBorder,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        runCatching {
                                            context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${payload.customer.phone}")))
                                        }
                                    }
                                )
                            }
                            if (me != null && !me.isResellerAgent && me.featureFlags?.smsEnabled == true && me.perm("can_send_sms") && !payload.customer.phone.isNullOrBlank()) {
                                CompactOutlinedButton(
                                    text = "SMS",
                                    icon = Icons.Rounded.Sms,
                                    contentColor = palette.emeraldText,
                                    borderColor = palette.fieldBorder,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        showSmsBox = !showSmsBox
                                        showTicketBox = false
                                        showRenewBox = false
                                        showPayBox = false
                                    }
                                )
                            }
                            if (me != null && me.featureFlags?.supportTicketsEnabled == true) {
                                CompactOutlinedButton(
                                    text = "Ticket",
                                    icon = Icons.Rounded.ConfirmationNumber,
                                    contentColor = palette.amberText,
                                    borderColor = palette.fieldBorder,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        showTicketBox = !showTicketBox
                                        showSmsBox = false
                                        showRenewBox = false
                                        showPayBox = false
                                    }
                                )
                            }
                        }

                        if (showTicketBox) {
                            Spacer(modifier = Modifier.height(12.dp))
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.amberText.copy(alpha = 0.35f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Log Support Ticket", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    WebPortalInputBox(ticketTitle, { ticketTitle = it }, "Issue title (e.g. Red LOS / Slow speed)", Icons.Rounded.ConfirmationNumber, palette)
                                    WebPortalInputBox(ticketDesc, { ticketDesc = it }, "Technician notes...", Icons.Rounded.Description, palette, imeAction = ImeAction.Done)
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        listOf("low", "medium", "high", "critical").forEach { p ->
                                            val sel = ticketPriority == p
                                            Surface(
                                                shape = RoundedCornerShape(8.dp),
                                                color = if (sel) palette.btnAmberBg else palette.sheetBg,
                                                border = BorderStroke(1.dp, if (sel) palette.btnAmberBorder else palette.fieldBorder),
                                                modifier = Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable { ticketPriority = p }
                                            ) {
                                                Box(modifier = Modifier.padding(vertical = 6.dp), contentAlignment = Alignment.Center) {
                                                    Text(p.replaceFirstChar { it.uppercase() }, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnAmberText else palette.primaryText)
                                                }
                                            }
                                        }
                                    }
                                    Emerald3DPushButton(
                                        text = "Create Ticket",
                                        isLoading = actionBusy,
                                        palette = palette,
                                        onClick = {
                                            if (ticketTitle.isBlank()) {
                                                onShowMessage("Enter an issue title.")
                                                return@Emerald3DPushButton
                                            }
                                            actionBusy = true
                                            scope.launch {
                                                when (val r = repository.createTicket(customerSummary.customerId, ticketTitle.trim(), ticketDesc.trim(), ticketPriority)) {
                                                    is ApiResult.Success -> {
                                                        onShowMessage(r.data)
                                                        ticketTitle = ""
                                                        ticketDesc = ""
                                                        showTicketBox = false
                                                    }
                                                    is ApiResult.Error -> onShowMessage(r.message)
                                                }
                                                actionBusy = false
                                            }
                                        }
                                    )
                                }
                            }
                        }

                        if (showSmsBox && !payload.customer.phone.isNullOrBlank()) {
                            Spacer(modifier = Modifier.height(12.dp))
                            WebPortalInputBox(
                                value = smsBody,
                                onValueChange = { smsBody = it },
                                placeholder = "Type SMS to ${payload.customer.phone}...",
                                leadingIcon = Icons.Rounded.Sms,
                                palette = palette,
                                imeAction = ImeAction.Done
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            Emerald3DPushButton(
                                text = "Send SMS",
                                isLoading = actionBusy,
                                palette = palette,
                                onClick = {
                                    if (smsBody.isBlank()) {
                                        onShowMessage("Enter an SMS message.")
                                        return@Emerald3DPushButton
                                    }
                                    actionBusy = true
                                    scope.launch {
                                        when (val r = repository.sendSms(payload.customer.phone, smsBody.trim())) {
                                            is ApiResult.Success -> {
                                                onShowMessage(r.data)
                                                smsBody = ""
                                                showSmsBox = false
                                            }
                                            is ApiResult.Error -> onShowMessage(r.message)
                                        }
                                        actionBusy = false
                                    }
                                }
                            )
                        }
                    }
                }

                // 2. Billing & Actions Card
                item {
                    StudioCard(palette = palette) {
                        Text("Service & Billing", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        Spacer(modifier = Modifier.height(10.dp))
                        InfoPairRow("Package", "${payload.service.packageName} · ${formatBdt(payload.service.price)}", palette)
                        InfoPairRow("Expiry Date", formatDateTimeCompact(payload.service.expiryDate), palette)
                        InfoPairRow("Due Balance", formatBdt(payload.billing.balanceDue), palette, highlight = payload.billing.balanceDue > 0)
                        InfoPairRow("Connected By", payload.billing.connectedBy ?: "Admin", palette)
                        InfoPairRow("Last Payment", formatDateTimeCompact(payload.billing.lastPaymentDate), palette)

                        Spacer(modifier = Modifier.height(12.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (me.perm("can_recharge")) {
                                CompactSolidButton(
                                    text = "Renew Service",
                                    icon = Icons.Rounded.Autorenew,
                                    containerColor = palette.emeraldPrimary,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        showRenewBox = !showRenewBox
                                        showPayBox = false
                                        showSmsBox = false
                                    }
                                )
                            }
                            if (me.perm("can_collect_payment")) {
                                CompactSolidButton(
                                    text = "Collect Cash",
                                    icon = Icons.Rounded.Payments,
                                    containerColor = palette.skyText,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        showPayBox = !showPayBox
                                        showRenewBox = false
                                        showSmsBox = false
                                    }
                                )
                            }
                        }

                        if (showRenewBox) {
                            Spacer(modifier = Modifier.height(12.dp))
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.35f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(12.dp)) {
                                    Text("Select Renewal Duration", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    Spacer(modifier = Modifier.height(8.dp))
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        listOf(1, 2, 3, 6, 12).forEach { m ->
                                            val sel = renewMonths == m
                                            Surface(
                                                shape = RoundedCornerShape(10.dp),
                                                color = if (sel) palette.btnEmeraldBg else palette.sheetBg,
                                                border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                                                modifier = Modifier
                                                    .weight(1f)
                                                    .clip(RoundedCornerShape(10.dp))
                                                    .clickable { renewMonths = m }
                                            ) {
                                                Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                                                    Text("${m}M", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (sel) palette.btnEmeraldText else palette.primaryText)
                                                }
                                            }
                                        }
                                    }
                                    Spacer(modifier = Modifier.height(8.dp))
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text("Record as Credit Due (Unpaid)", fontSize = 12.sp, color = palette.labelText)
                                        Switch(checked = renewCreditDue, onCheckedChange = { renewCreditDue = it })
                                    }
                                    Spacer(modifier = Modifier.height(8.dp))
                                    Emerald3DPushButton(
                                        text = "Confirm Renew (${formatBdt(payload.service.price * renewMonths)})",
                                        isLoading = actionBusy,
                                        palette = palette,
                                        onClick = {
                                            actionBusy = true
                                            scope.launch {
                                                when (val r = repository.renewCustomer(customerSummary.customerId, renewMonths, renewCreditDue)) {
                                                    is ApiResult.Success -> {
                                                        onShowMessage(r.data)
                                                        showRenewBox = false
                                                        loadAll(liveCheck = false)
                                                        onDataChanged()
                                                    }
                                                    is ApiResult.Error -> onShowMessage(r.message)
                                                }
                                                actionBusy = false
                                            }
                                        }
                                    )
                                }
                            }
                        }

                        if (showPayBox) {
                            Spacer(modifier = Modifier.height(12.dp))
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.skyText.copy(alpha = 0.35f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Collect Cash Payment", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    WebPortalInputBox(
                                        value = payAmount,
                                        onValueChange = { payAmount = it },
                                        placeholder = "Amount in BDT",
                                        leadingIcon = Icons.Rounded.Payments,
                                        palette = palette,
                                        keyboardType = KeyboardType.Number,
                                        imeAction = ImeAction.Done
                                    )
                                    Emerald3DPushButton(
                                        text = "Confirm Payment",
                                        isLoading = actionBusy,
                                        palette = palette,
                                        onClick = {
                                            val amt = payAmount.toDoubleOrNull() ?: 0.0
                                            if (amt <= 0) {
                                                onShowMessage("Enter a valid positive amount.")
                                                return@Emerald3DPushButton
                                            }
                                            actionBusy = true
                                            scope.launch {
                                                when (val r = repository.recordPayment(customerSummary.customerId, amt, "cash", "Collected via ISP App")) {
                                                    is ApiResult.Success -> {
                                                        onShowMessage(r.data)
                                                        showPayBox = false
                                                        loadAll(liveCheck = false)
                                                        onDataChanged()
                                                    }
                                                    is ApiResult.Error -> onShowMessage(r.message)
                                                }
                                                actionBusy = false
                                            }
                                        }
                                    )
                                }
                            }
                        }
                    }
                }

                // 3. Network & Optical Card
                item {
                    StudioCard(palette = palette) {
                        Text("Network & Optical Info", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        Spacer(modifier = Modifier.height(10.dp))

                        val onuOlt = payload.onu.olt?.takeIf { it.isNotBlank() } ?: customerSummary.oltName
                        val onuPon = payload.onu.ponId?.takeIf { it.isNotBlank() } ?: customerSummary.ponId
                        val onuRx = payload.onu.rxPower ?: customerSummary.rxPower
                        val onuState = payload.onu.status ?: customerSummary.onuStatus
                        if (!onuOlt.isNullOrBlank() || onuRx != null) {
                            val isOnuOn = onuState.equals("online", ignoreCase = true)
                            val rxNum = onuRx ?: 0.0
                            val opticalColor = when {
                                onuState != null && !isOnuOn -> palette.roseText
                                rxNum == 0.0 -> palette.mutedText
                                rxNum < -27.5 -> palette.roseText
                                rxNum < -24.5 -> palette.amberText
                                else -> palette.emeraldText
                            }
                            val qualityTag = when {
                                onuState != null && !isOnuOn -> "Offline"
                                rxNum == 0.0 -> "Unknown"
                                rxNum < -27.5 -> "Critical Low"
                                rxNum < -24.5 -> "Weak"
                                else -> "Healthy"
                            }
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = opticalColor.copy(alpha = 0.09f),
                                border = BorderStroke(1.dp, opticalColor.copy(alpha = 0.35f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            UniformIconBadge(icon = Icons.Rounded.Sensors, accent = opticalColor, size = 32.dp, iconSize = 17.dp)
                                            Spacer(modifier = Modifier.width(8.dp))
                                            Column {
                                                Text("OLT / PON & Optical Rx", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                                Text(
                                                    text = listOfNotNull(onuOlt, onuPon).joinToString(" · ").ifBlank { "ONU Signal" },
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                    color = palette.labelText
                                                )
                                            }
                                        }
                                        Column(horizontalAlignment = Alignment.End) {
                                            Text(
                                                text = if (onuRx != null && onuRx != 0.0) "${String.format(java.util.Locale.US, "%.2f", onuRx)} dBm" else (payload.onu.power ?: "—"),
                                                fontSize = 16.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = opticalColor
                                            )
                                            StatusPill(text = qualityTag, color = opticalColor)
                                        }
                                    }
                                    if (!payload.onu.onuMac.isNullOrBlank() || !payload.onu.vlan.isNullOrBlank()) {
                                        Text(
                                            text = listOfNotNull(
                                                payload.onu.onuMac?.takeIf { it.isNotBlank() }?.let { "ONU MAC: $it" },
                                                payload.onu.vlan?.takeIf { it.isNotBlank() && it != "—" }?.let { "VLAN $it" }
                                            ).joinToString(" · "),
                                            fontSize = 10.sp,
                                            color = palette.mutedText
                                        )
                                    }
                                }
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth().clickable(enabled = payload.network.username.isNotBlank()) {
                                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                cm?.setPrimaryClip(ClipData.newPlainText("PPPoE", payload.network.username))
                                onShowMessage("Copied PPPoE username: ${payload.network.username}")
                            },
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(modifier = Modifier.weight(1f)) {
                                InfoPairRow("PPPoE User", payload.network.username.ifBlank { "—" }, palette)
                            }
                            if (payload.network.username.isNotBlank()) {
                                Icon(Icons.Rounded.ContentCopy, contentDescription = "Copy", tint = palette.mutedText, modifier = Modifier.size(14.dp))
                            }
                        }
                        InfoPairRow("Gateway Router", payload.network.serverName ?: "—", palette)
                        InfoPairRow("Active IP", payload.network.ipAddress ?: "—", palette)
                        InfoPairRow("MAC Address", payload.network.macAddress ?: "—", palette)
                        InfoPairRow("Router Vendor", payload.network.deviceVendor ?: "—", palette)
                        InfoPairRow("Session Uptime", formatUptimeCompact(payload.network.uptime), palette)
                        InfoPairRow("Data Usage", formatBytesCompact((payload.network.uploadBytes + payload.network.downloadBytes).toLong()), palette)
                        if (!payload.network.lastDisconnectReason.isNullOrBlank()) {
                            InfoPairRow("Last Disconnect", payload.network.lastDisconnectReason, palette)
                        }

                        Spacer(modifier = Modifier.height(12.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (me?.isLevel0 == true || me.perm("pppoe_manage")) {
                            CompactOutlinedButton(
                                text = "Ping",
                                icon = Icons.Rounded.NetworkPing,
                                contentColor = palette.primaryText,
                                borderColor = palette.fieldBorder,
                                enabled = !actionBusy,
                                modifier = Modifier.weight(1f),
                                onClick = {
                                    actionBusy = true
                                    scope.launch {
                                        when (val r = repository.pingCustomer(customerSummary.customerId)) {
                                            is ApiResult.Success -> {
                                                val msg = r.data.message ?: if (r.data.reachable == true) "Reachable (${r.data.latencyMs ?: 0} ms)" else "Host unreachable"
                                                onShowMessage(msg)
                                            }
                                            is ApiResult.Error -> onShowMessage(r.message)
                                        }
                                        actionBusy = false
                                    }
                                }
                            )
                            }
                            if (me.perm("pppoe_disconnect")) {
                                CompactOutlinedButton(
                                    text = "Kick PPPoE",
                                    icon = Icons.Rounded.PowerOff,
                                    contentColor = palette.amberText,
                                    borderColor = palette.fieldBorder,
                                    enabled = !actionBusy,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        actionBusy = true
                                        scope.launch {
                                            when (val r = repository.disconnectPppoe(customerSummary.customerId)) {
                                                is ApiResult.Success -> {
                                                    onShowMessage(r.data.message ?: "Session disconnected")
                                                    loadAll(liveCheck = false)
                                                }
                                                is ApiResult.Error -> onShowMessage(r.message)
                                            }
                                            actionBusy = false
                                        }
                                    }
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (me.perm("can_edit_customer")) {
                                CompactOutlinedButton(
                                    text = if (payload.network.isSuspended) "Restore" else "Suspend",
                                    icon = if (payload.network.isSuspended) Icons.Rounded.PlayCircle else Icons.Rounded.PauseCircle,
                                    contentColor = if (payload.network.isSuspended) palette.emeraldText else palette.roseText,
                                    borderColor = palette.fieldBorder,
                                    enabled = !actionBusy,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        actionBusy = true
                                        scope.launch {
                                            when (val r = repository.toggleSuspend(customerSummary.customerId)) {
                                                is ApiResult.Success -> {
                                                    onShowMessage(r.data.message ?: "Account status updated")
                                                    loadAll(liveCheck = false)
                                                    onDataChanged()
                                                }
                                                is ApiResult.Error -> onShowMessage(r.message)
                                            }
                                            actionBusy = false
                                        }
                                    }
                                )
                            }
                            if (me != null && me.featureFlags?.oltEnabled == true && (me.isLevel0 || me.perm("pppoe_manage"))) {
                                CompactOutlinedButton(
                                    text = "ONU Refresh",
                                    icon = Icons.Rounded.Sensors,
                                    contentColor = palette.skyText,
                                    borderColor = palette.fieldBorder,
                                    enabled = !actionBusy,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        actionBusy = true
                                        scope.launch {
                                            when (val r = repository.refreshCustomerOnu(customerSummary.customerId)) {
                                                is ApiResult.Success -> {
                                                    onShowMessage(r.data.message ?: "ONU signal refreshed")
                                                    loadAll(liveCheck = false)
                                                }
                                                is ApiResult.Error -> onShowMessage(r.message)
                                            }
                                            actionBusy = false
                                        }
                                    }
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (me.perm("pppoe_bind_mac")) {
                                CompactOutlinedButton(
                                    text = if (payload.network.macAddress.isNullOrBlank()) "Bind MAC" else "Unbind MAC",
                                    icon = Icons.Rounded.LinkOff,
                                    contentColor = palette.labelText,
                                    borderColor = palette.fieldBorder,
                                    enabled = !actionBusy,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        actionBusy = true
                                        scope.launch {
                                            val macToBind = if (payload.network.macAddress.isNullOrBlank()) null else ""
                                            when (val r = repository.bindCustomerMac(customerSummary.customerId, macToBind)) {
                                                is ApiResult.Success -> {
                                                    onShowMessage(r.data.message ?: "MAC binding updated")
                                                    loadAll(liveCheck = false)
                                                }
                                                is ApiResult.Error -> onShowMessage(r.message)
                                            }
                                            actionBusy = false
                                        }
                                    }
                                )
                            }
                            if (me.perm("can_delete_customer")) {
                                val isCancelled = payload.customer.status.equals("cancelled", true)
                                CompactOutlinedButton(
                                    text = if (isCancelled) "Activate" else "Mark Left",
                                    icon = Icons.Rounded.PersonOff,
                                    contentColor = if (isCancelled) palette.emeraldText else palette.roseText,
                                    borderColor = palette.fieldBorder,
                                    enabled = !actionBusy,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        actionBusy = true
                                        scope.launch {
                                            val res = if (isCancelled) {
                                                repository.activateCustomerLeft(customerSummary.customerId)
                                            } else {
                                                repository.markCustomerLeft(customerSummary.customerId)
                                            }
                                            when (res) {
                                                is ApiResult.Success -> {
                                                    onShowMessage(res.data)
                                                    loadAll(liveCheck = false)
                                                    onDataChanged()
                                                }
                                                is ApiResult.Error -> onShowMessage(res.message)
                                            }
                                            actionBusy = false
                                        }
                                    }
                                )
                            }
                        }

                        if (me.perm("pppoe_remote_router")) {
                            Spacer(modifier = Modifier.height(8.dp))
                            CompactOutlinedButton(
                                text = "Remote Router (6-Digit Code)",
                                icon = Icons.Rounded.Router,
                                contentColor = palette.emeraldText,
                                borderColor = palette.emeraldPrimary.copy(alpha = 0.45f),
                                enabled = !actionBusy,
                                modifier = Modifier.fillMaxWidth(),
                                onClick = {
                                    showRemoteRouterDialog = true
                                    scope.launch {
                                        when (val rr = repository.getRemoteRouterStatus(customerSummary.customerId)) {
                                            is ApiResult.Success -> remoteSession = if (rr.data.active) rr.data.session else null
                                            is ApiResult.Error -> Unit
                                        }
                                    }
                                }
                            )
                        }
                    }
                }

                // 4. Address & Contact Info Card
                item {
                    StudioCard(palette = palette) {
                        Text("Contact & Location", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        Spacer(modifier = Modifier.height(10.dp))
                        InfoPairRow("Mobile", payload.customer.phone ?: "—", palette)
                        if (!payload.customer.alternatePhone.isNullOrBlank()) {
                            InfoPairRow("Alt Phone", payload.customer.alternatePhone, palette)
                        }
                        if (!payload.customer.email.isNullOrBlank()) {
                            InfoPairRow("Email", payload.customer.email, palette)
                        }
                        InfoPairRow("Address", payload.customer.installationAddress ?: "—", palette)
                        InfoPairRow("Zone / Area", listOfNotNull(payload.customer.area, payload.customer.subArea).joinToString(" · ").ifBlank { "—" }, palette)
                        InfoPairRow("Joined", formatDateTimeCompact(payload.customer.connectionDate), palette)
                        if (!payload.customer.internalNotes.isNullOrBlank()) {
                            InfoPairRow("Notes", payload.customer.internalNotes, palette)
                        }
                    }
                }
            }
        }
    }

    invoiceToCancel?.let { inv ->
        AlertDialog(
            onDismissRequest = { invoiceToCancel = null },
            title = { Text("Cancel Invoice #${inv.invoiceNumber}?", fontWeight = FontWeight.Bold) },
            text = { Text("This reverses the invoice and restores any linked wallet or expiry changes. Continue?") },
            confirmButton = {
                TextButton(
                    enabled = !actionBusy,
                    onClick = {
                        actionBusy = true
                        scope.launch {
                            when (val r = repository.cancelInvoice(inv.invoiceId)) {
                                is ApiResult.Success -> {
                                    onShowMessage(r.data)
                                    invoiceToCancel = null
                                    loadAll(liveCheck = false)
                                    onDataChanged()
                                }
                                is ApiResult.Error -> onShowMessage(r.message)
                            }
                            actionBusy = false
                        }
                    }
                ) { Text("Cancel Invoice", color = palette.roseText) }
            },
            dismissButton = {
                TextButton(onClick = { invoiceToCancel = null }) { Text("Keep") }
            }
        )
    }

    if (showRemoteRouterDialog && me.perm("pppoe_remote_router")) {
        LaunchedEffect(showRemoteRouterDialog) {
            while (showRemoteRouterDialog) {
                when (val rr = repository.getRemoteRouterStatus(customerSummary.customerId)) {
                    is ApiResult.Success -> remoteSession = if (rr.data.active) rr.data.session else null
                    is ApiResult.Error -> Unit
                }
                kotlinx.coroutines.delay(3000L)
            }
        }

        fun openRelayBrowser(relayPath: String) {
            val baseRoot = net.mugdho.isp.BuildConfig.API_BASE_URL.trim().trimEnd('/')
                .replace(Regex("/api(?:/v1)?$"), "")
                .replace("10.0.2.2:4000", "10.0.2.2:4001")
                .replace("127.0.0.1:4000", "127.0.0.1:4001")
                .replace("localhost:4000", "localhost:4001")
            val fullUrl = if (relayPath.startsWith("http")) relayPath else "$baseRoot$relayPath"
            runCatching {
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(fullUrl)))
            }.onFailure {
                onShowMessage("Could not launch browser for router session.")
            }
        }

        AlertDialog(
            onDismissRequest = { if (!remoteBusy) showRemoteRouterDialog = false },
            containerColor = palette.sheetBg,
            title = {
                Text(
                    text = "Client Remote Router",
                    fontWeight = FontWeight.Bold,
                    color = palette.primaryText
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = "Send an access request to the client's Mobile App while connected to Home Wi-Fi, then enter the 6-digit code shown in their app.",
                        fontSize = 12.sp,
                        color = palette.mutedText
                    )
                    val s = remoteSession
                    if (s?.status != "verified") {
                        if (s == null) {
                            Emerald3DPushButton(
                                text = "Request Remote Access",
                                isLoading = remoteBusy,
                                palette = palette,
                                onClick = {
                                    remoteBusy = true
                                    scope.launch {
                                        when (val r = repository.requestRemoteRouter(customerSummary.customerId)) {
                                            is ApiResult.Success -> {
                                                remoteSession = if (r.data.active) r.data.session else null
                                                remoteCodeInput = ""
                                                onShowMessage("Request sent to client Mobile App.")
                                            }
                                            is ApiResult.Error -> onShowMessage(r.message)
                                        }
                                        remoteBusy = false
                                    }
                                }
                            )
                        } else if (s.status == "requested") {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.amberText.copy(alpha = 0.4f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "Waiting for client approval on Home Wi-Fi...",
                                    fontSize = 12.sp,
                                    color = palette.amberText,
                                    modifier = Modifier.padding(10.dp)
                                )
                            }
                        } else if (s.status == "approved" || s.status == "connected") {
                            Text(
                                text = "LAN Router: ${s.routerIp ?: "Detected"} • ${s.remainingSeconds / 60}m left",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.skyText
                            )
                        }

                        WebPortalInputBox(
                            value = remoteCodeInput,
                            onValueChange = { input -> remoteCodeInput = input.filter { it.isDigit() }.take(6) },
                            placeholder = "Or enter 6-digit code",
                            leadingIcon = Icons.Rounded.Router,
                            palette = palette,
                            keyboardType = KeyboardType.Number,
                            imeAction = ImeAction.Done
                        )
                        Emerald3DPushButton(
                            text = "Verify & Open Router",
                            isLoading = remoteBusy,
                            palette = palette,
                            onClick = {
                                if (remoteCodeInput.length != 6) {
                                    onShowMessage("Enter the 6-digit verification code.")
                                    return@Emerald3DPushButton
                                }
                                remoteBusy = true
                                scope.launch {
                                    when (val r = repository.verifyRemoteRouter(customerSummary.customerId, remoteCodeInput)) {
                                        is ApiResult.Success -> {
                                            remoteSession = if (r.data.active) r.data.session else null
                                            val relay = r.data.session?.relayUrl
                                            if (!relay.isNullOrBlank()) {
                                                openRelayBrowser(relay)
                                            }
                                            onShowMessage("6-digit code verified.")
                                        }
                                        is ApiResult.Error -> onShowMessage(r.message)
                                    }
                                    remoteBusy = false
                                }
                            }
                        )
                    } else {
                        val totalBytes = s.bytesIn + s.bytesOut
                        val dataText = if (totalBytes >= 1024L * 1024L) {
                            String.format(java.util.Locale.US, "%.2f MB", totalBytes / (1024.0 * 1024.0))
                        } else {
                            String.format(java.util.Locale.US, "%.1f KB", totalBytes / 1024.0)
                        }
                        val pulseTransition = rememberInfiniteTransition(label = "ispTunnelPulse")
                        val dotAlpha = if (s.tunnelConnected) {
                            pulseTransition.animateFloat(
                                initialValue = 0.35f,
                                targetValue = 1f,
                                animationSpec = infiniteRepeatable(
                                    animation = tween(900),
                                    repeatMode = RepeatMode.Reverse
                                ),
                                label = "ispPulseAlpha"
                            ).value
                        } else {
                            1f
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .background(
                                        color = (if (s.tunnelConnected) palette.emeraldText else Color(0xFFF59E0B)).copy(alpha = dotAlpha),
                                        shape = CircleShape
                                    )
                            )
                            Text(
                                text = "Router ${s.routerIp ?: ""} (${if (s.tunnelConnected) "Live" else "Reconnecting"}) · ${s.requestsCount} req · $dataText",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.emeraldText
                            )
                        }
                        if (!s.relayUrl.isNullOrBlank()) {
                            Emerald3DPushButton(
                                text = "Open Client Router",
                                isLoading = false,
                                palette = palette,
                                onClick = { openRelayBrowser(s.relayUrl) }
                            )
                        }
                    }

                    if (s != null) {
                        Button(
                            onClick = {
                                remoteBusy = true
                                scope.launch {
                                    repository.closeRemoteRouter(customerSummary.customerId)
                                    remoteSession = null
                                    remoteCodeInput = ""
                                    onShowMessage("Remote router session ended.")
                                    remoteBusy = false
                                }
                            },
                            enabled = !remoteBusy,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = palette.roseText,
                                contentColor = androidx.compose.ui.graphics.Color.White
                            ),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("End Session", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { if (!remoteBusy) showRemoteRouterDialog = false }) {
                    Text("Close", color = palette.primaryText)
                }
            }
        )
    }
}

@Composable
private fun InfoPairRow(
    label: String,
    value: String,
    palette: WebPortalPalette,
    highlight: Boolean = false,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Top
    ) {
        Text(label, fontSize = 12.sp, color = palette.mutedText, modifier = Modifier.width(115.dp))
        Text(
            text = value,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (highlight) palette.roseText else palette.primaryText,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f)
        )
    }
}
