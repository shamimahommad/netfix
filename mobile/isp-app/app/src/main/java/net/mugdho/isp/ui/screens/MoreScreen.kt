package net.mugdho.isp.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.ReceiptLong
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Assessment
import androidx.compose.material.icons.rounded.Business
import androidx.compose.material.icons.rounded.Campaign
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Map
import androidx.compose.material.icons.rounded.NightsStay
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PersonOutline
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Storefront
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.launch
import net.mugdho.isp.BuildConfig
import net.mugdho.isp.core.model.CompanyProfileDto
import net.mugdho.isp.core.model.CreateOutageRequest
import net.mugdho.isp.core.model.CustomerListItem
import net.mugdho.isp.core.model.InvoiceItem
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.OutagePreviewCustomer
import net.mugdho.isp.core.model.ResellerCreateRequest
import net.mugdho.isp.core.model.ResellerItem
import net.mugdho.isp.core.model.ResellerLedgerItem
import net.mugdho.isp.core.model.perm
import net.mugdho.isp.core.repository.ApiResult
import net.mugdho.isp.core.repository.IspRepository
import net.mugdho.isp.core.state.IspStore
import net.mugdho.isp.ui.components.CircleIconButton
import net.mugdho.isp.ui.components.CompactOutlinedButton
import net.mugdho.isp.ui.components.CompactSolidButton
import net.mugdho.isp.ui.components.Emerald3DPushButton
import net.mugdho.isp.ui.components.PageTopBar
import net.mugdho.isp.ui.components.SearchableSelectField
import net.mugdho.isp.ui.components.SelectOption
import net.mugdho.isp.ui.components.StatusPill
import net.mugdho.isp.ui.components.StudioCard
import net.mugdho.isp.ui.components.UniformIconBadge
import net.mugdho.isp.ui.components.WebPortalInputBox
import net.mugdho.isp.ui.components.WebPortalPalette
import net.mugdho.isp.ui.components.formatBdt
import net.mugdho.isp.ui.components.formatDateTimeCompact

enum class MoreSection {
    MENU,
    INVOICES,
    EXPIRING,
    RESELLERS,
    PACKAGES,
    AREAS,
    SMS,
    REPORTS,
    OUTAGES,
    SAAS_NOTICES,
    SETTINGS,
}

@Composable
fun MoreScreen(
    me: MeResponse?,
    company: CompanyProfileDto?,
    palette: WebPortalPalette,
    themePreference: String,
    activeSaasNotice: String = "",
    onOpenSection: (MoreSection) -> Unit,
    onSetTheme: (String) -> Unit,
    onCheckUpdates: () -> Unit,
) {
    val canViewInvoices = me.perm("can_view_invoice")
    val canExpiring = me?.isLevel0 == true || me.perm("can_recharge")
    val canResellers = me != null && !me.isResellerAgent && me.featureFlags?.resellerEnabled == true && me.perm("can_manage_sub_tier")
    val canReports = me?.isLevel0 == true || canViewInvoices || me.perm("can_recharge")
    val canPackages = me?.isLevel0 == true || me.perm("can_assign_package")
    val canSms = me != null && !me.isResellerAgent && me.featureFlags?.smsEnabled == true && me.perm("can_send_sms")

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            StudioCard(palette = palette) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    UniformIconBadge(icon = Icons.Rounded.Business, accent = palette.emeraldText, size = 44.dp, iconSize = 22.dp)
                    Spacer(modifier = Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = company?.companyName?.ifBlank { me?.tenantName ?: "Mugdho ISP" } ?: (me?.tenantName ?: "Mugdho ISP"),
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold,
                            color = palette.primaryText
                        )
                        Text("${me?.fullName ?: "Operator"} · ${me?.roleLabel ?: "Staff"}", fontSize = 12.sp, color = palette.mutedText)
                        if (!company?.supportPhone.isNullOrBlank()) {
                            Text("Helpline: ${company?.supportPhone}", fontSize = 11.sp, color = palette.mutedText)
                        }
                    }
                }
            }
        }

        if (canViewInvoices || canExpiring || canResellers || canReports) {
            item {
                StudioCard(palette = palette) {
                    Text("Billing & Finance", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(8.dp))
                    if (canViewInvoices) {
                        MoreMenuRow(Icons.AutoMirrored.Rounded.ReceiptLong, "Billing & Due Invoices", "View pending invoices, collect & cancel", palette.amberText, palette) {
                            onOpenSection(MoreSection.INVOICES)
                        }
                    }
                    if (canExpiring) {
                        MoreMenuRow(Icons.Rounded.Schedule, "Expiring & Bulk Renew", "3-day / 7-day expiry & multi-select renew", palette.roseText, palette) {
                            onOpenSection(MoreSection.EXPIRING)
                        }
                    }
                    if (canResellers) {
                        MoreMenuRow(Icons.Rounded.Storefront, "Resellers & Wallets", "Add reseller, top-up, ledger & reset pass", palette.skyText, palette) {
                            onOpenSection(MoreSection.RESELLERS)
                        }
                    }
                    if (canReports) {
                        MoreMenuRow(Icons.Rounded.Assessment, "Transactions & Audit Logs", "Online pay, wallet history & activity", palette.emeraldText, palette) {
                            onOpenSection(MoreSection.REPORTS)
                        }
                    }
                }
            }
        }

        item {
            StudioCard(palette = palette) {
                Text("Network, Plans & Communications", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                Spacer(modifier = Modifier.height(8.dp))
                if (canPackages) {
                    MoreMenuRow(Icons.Rounded.Speed, "Bandwidth Packages", if (me?.isLevel0 == true) "View, create & edit PPPoE speed plans" else "View assigned speed plans", palette.skyText, palette) {
                        onOpenSection(MoreSection.PACKAGES)
                    }
                }
                if (me != null) {
                    MoreMenuRow(Icons.Rounded.Map, "Service Areas & Zones", "Browse areas, sub-areas & clients", palette.emeraldText, palette) {
                        onOpenSection(MoreSection.AREAS)
                    }
                }
                if (canSms) {
                    MoreMenuRow(Icons.Rounded.Sms, "SMS Gateway & Logs", "Check balance, send SMS & view logs", palette.amberText, palette) {
                        onOpenSection(MoreSection.SMS)
                    }
                }
                if (me?.isLevel0 == true) {
                    MoreMenuRow(Icons.Rounded.Campaign, "Outage & Maintenance Alerts", "Broadcast service alerts to area or router", palette.violetText, palette) {
                        onOpenSection(MoreSection.OUTAGES)
                    }
                }
                MoreMenuRow(
                    icon = Icons.Rounded.NotificationsActive,
                    title = "Platform Notices",
                    subtitle = activeSaasNotice.ifBlank { "View announcements & alerts from SaaS Admin" },
                    accent = palette.skyText,
                    palette = palette
                ) {
                    onOpenSection(MoreSection.SAAS_NOTICES)
                }
            }
        }

        item {
            StudioCard(palette = palette) {
                Text("Settings & Appearance", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                Spacer(modifier = Modifier.height(8.dp))
                MoreMenuRow(
                    icon = Icons.Rounded.Settings,
                    title = if (me?.isLevel0 == true) "Company, Auto-Cutoff & Password" else "Account Password",
                    subtitle = if (me?.isLevel0 == true) "Edit helpline, run cutoff, push alerts" else "Change your login password",
                    accent = palette.skyText,
                    palette = palette
                ) {
                    onOpenSection(MoreSection.SETTINGS)
                }

                Spacer(modifier = Modifier.height(10.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("system" to "System", "light" to "Light", "dark" to "Dark").forEach { (key, label) ->
                        val sel = themePreference == key
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                            border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onSetTheme(key) }
                        ) {
                            Row(
                                modifier = Modifier.padding(vertical = 10.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                if (key == "dark") {
                                    Icon(Icons.Rounded.NightsStay, contentDescription = null, tint = if (sel) palette.btnEmeraldText else palette.amberText, modifier = Modifier.size(15.dp))
                                    Spacer(modifier = Modifier.width(5.dp))
                                } else if (key == "light") {
                                    Icon(Icons.Rounded.WbSunny, contentDescription = null, tint = if (sel) palette.btnEmeraldText else palette.amberText, modifier = Modifier.size(15.dp))
                                    Spacer(modifier = Modifier.width(5.dp))
                                }
                                Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.primaryText)
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))
                MoreMenuRow(Icons.Rounded.SystemUpdate, "Check for App Updates", "Installed version v${BuildConfig.VERSION_NAME}", palette.emeraldText, palette) {
                    onCheckUpdates()
                }
            }
        }
    }
}

@Composable
private fun MoreMenuRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    accent: Color,
    palette: WebPortalPalette,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = palette.wellBg,
        border = BorderStroke(1.dp, palette.fieldBorder),
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp)
            .clip(RoundedCornerShape(12.dp))
            .clickable { onClick() }
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            UniformIconBadge(icon = icon, accent = accent, size = 36.dp, iconSize = 18.dp)
            Spacer(modifier = Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(title, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                Text(subtitle, fontSize = 11.sp, color = palette.mutedText, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = palette.mutedText, modifier = Modifier.size(20.dp))
        }
    }
}

@Composable
fun InvoicesSection(
    me: MeResponse?,
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onOpenCustomer: (CustomerListItem) -> Unit,
    onShowMessage: (String) -> Unit,
    onDataChanged: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val cachedInvoices by store.invoices.collectAsState()
    var filter by remember { mutableStateOf("pending") }
    var search by remember { mutableStateOf("") }
    var invoices by remember { mutableStateOf(cachedInvoices) }
    var loading by remember { mutableStateOf(cachedInvoices.isEmpty()) }
    var collectingInv by remember { mutableStateOf<InvoiceItem?>(null) }
    var invoiceToCancel by remember { mutableStateOf<InvoiceItem?>(null) }
    var collectAmt by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    fun load(showSpinner: Boolean = invoices.isEmpty()) {
        if (showSpinner) loading = true
        scope.launch {
            when (val r = repository.getInvoices(status = filter, search = search.ifBlank { null })) {
                is ApiResult.Success -> {
                    invoices = r.data
                    if (filter == "pending" && search.isBlank()) {
                        store.setInvoices(r.data)
                    }
                }
                is ApiResult.Error -> onShowMessage(r.message)
            }
            loading = false
        }
    }

    LaunchedEffect(filter) { load(invoices.isEmpty()) }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar("Billing & Invoices", "Due & paid invoices", palette, onBack)

        Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(modifier = Modifier.weight(1f)) {
                    WebPortalInputBox(
                        value = search,
                        onValueChange = { search = it },
                        placeholder = "Search invoice # or client...",
                        leadingIcon = Icons.Rounded.Search,
                        palette = palette,
                        imeAction = ImeAction.Search,
                        onDone = { load(true) }
                    )
                }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = palette.btnEmeraldBg,
                    border = BorderStroke(1.dp, palette.btnEmeraldBorder),
                    modifier = Modifier.height(46.dp).clip(RoundedCornerShape(12.dp)).clickable { load(true) }
                ) {
                    Box(modifier = Modifier.padding(horizontal = 14.dp), contentAlignment = Alignment.Center) {
                        Text("Go", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.btnEmeraldText)
                    }
                }
            }
            Spacer(modifier = Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("pending" to "Due / Pending", "paid" to "Paid", "all" to "All").forEach { (k, lbl) ->
                    val sel = filter == k
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                        border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                        modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable { filter = k }
                    ) {
                        Text(lbl, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.labelText, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                    }
                }
            }
        }

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else if (invoices.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                StudioCard(palette = palette) {
                    Text("No invoices found", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(4.dp))
                    Text("Try switching between Due / Pending, Paid or All.", fontSize = 12.sp, color = palette.mutedText)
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
                    StudioCard(
                        palette = palette,
                        onClick = if (inv.customerId.isNotBlank()) {
                            {
                                onOpenCustomer(
                                    CustomerListItem(
                                        customerId = inv.customerId,
                                        customerCode = inv.customerCode ?: "",
                                        fullName = inv.customerName ?: "Client",
                                        phone = inv.customerPhone,
                                        username = inv.username,
                                    )
                                )
                            }
                        } else null
                    ) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(inv.customerName ?: "Client", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                Text("INV #${inv.invoiceNumber} · ${inv.packageName ?: ""}", fontSize = 11.sp, color = palette.mutedText)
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
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                "Total ${formatBdt(inv.totalAmount)} · Due ${formatBdt(inv.balanceDue)}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (inv.balanceDue > 0 && !isCancelled) palette.roseText else palette.emeraldText
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                if (!isPaid && !isCancelled && me?.isLevel0 == true && me.hasPerm("can_edit_invoice")) {
                                    CompactOutlinedButton(
                                        text = "Cancel",
                                        contentColor = palette.roseText,
                                        borderColor = palette.roseText.copy(alpha = 0.4f),
                                        onClick = { invoiceToCancel = inv }
                                    )
                                }
                                if (!isPaid && !isCancelled && me.perm("can_collect_payment")) {
                                    CompactSolidButton(
                                        text = "Collect",
                                        icon = Icons.Rounded.Payments,
                                        containerColor = palette.emeraldPrimary,
                                        onClick = {
                                            collectingInv = inv
                                            collectAmt = inv.balanceDue.toInt().toString()
                                        }
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    collectingInv?.let { inv ->
        Dialog(onDismissRequest = { collectingInv = null }) {
            Surface(shape = RoundedCornerShape(20.dp), color = palette.sheetBg, border = BorderStroke(1.dp, palette.sheetBorder)) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Collect Cash Payment", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Text("${inv.customerName ?: "Client"} · INV #${inv.invoiceNumber}", fontSize = 12.sp, color = palette.mutedText)
                    WebPortalInputBox(
                        value = collectAmt,
                        onValueChange = { collectAmt = it },
                        placeholder = "Amount",
                        leadingIcon = Icons.Rounded.Payments,
                        palette = palette,
                        keyboardType = KeyboardType.Number,
                        imeAction = ImeAction.Done
                    )
                    Emerald3DPushButton(
                        text = "Confirm Collection",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            val amt = collectAmt.toDoubleOrNull() ?: 0.0
                            if (amt <= 0) {
                                onShowMessage("Enter a valid positive amount.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                when (val r = repository.recordPayment(inv.customerId, amt, "cash", "Collected INV #${inv.invoiceNumber}")) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        collectingInv = null
                                        load(false)
                                        onDataChanged()
                                    }
                                    is ApiResult.Error -> onShowMessage(r.message)
                                }
                                busy = false
                            }
                        }
                    )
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
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            when (val r = repository.cancelInvoice(inv.invoiceId)) {
                                is ApiResult.Success -> {
                                    onShowMessage(r.data)
                                    invoiceToCancel = null
                                    load(false)
                                    onDataChanged()
                                }
                                is ApiResult.Error -> onShowMessage(r.message)
                            }
                            busy = false
                        }
                    }
                ) { Text("Cancel Invoice", color = palette.roseText) }
            },
            dismissButton = {
                TextButton(onClick = { invoiceToCancel = null }) { Text("Keep") }
            }
        )
    }
}

@Composable
fun ResellersSection(
    me: MeResponse?,
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val resellers by store.resellers.collectAsState()
    var loading by remember { mutableStateOf(resellers.isEmpty()) }
    var targetReseller by remember { mutableStateOf<ResellerItem?>(null) }
    var ledgerReseller by remember { mutableStateOf<ResellerItem?>(null) }
    var ledgerItems by remember { mutableStateOf<List<ResellerLedgerItem>>(emptyList()) }
    var loadingLedger by remember { mutableStateOf(false) }
    var showCreateDialog by remember { mutableStateOf(false) }
    var amount by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    fun load(showSpinner: Boolean = resellers.isEmpty()) {
        if (showSpinner) loading = true
        scope.launch {
            when (val r = repository.getResellers()) {
                is ApiResult.Success -> store.setResellers(r.data)
                is ApiResult.Error -> onShowMessage(r.message)
            }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar("Resellers & Wallets", "${resellers.size} accounts", palette, onBack)
        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (me.perm("can_manage_sub_tier")) {
                    item {
                        CompactSolidButton(
                            text = "Add Downline Reseller / Agent",
                            icon = Icons.Rounded.Add,
                            containerColor = palette.emeraldPrimary,
                            modifier = Modifier.fillMaxWidth(),
                            onClick = { showCreateDialog = true }
                        )
                    }
                }
                if (resellers.isEmpty()) {
                    item {
                        StudioCard(palette = palette) {
                            Text("No downline resellers found", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        }
                    }
                } else {
                    items(resellers, key = { it.userId }) { res ->
                        StudioCard(palette = palette) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(res.name.ifBlank { res.username }, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    Text("@${res.username} · ${res.role.replace("_", " ")}", fontSize = 11.sp, color = palette.mutedText)
                                }
                                Text(formatBdt(res.balance), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (me.perm("can_transfer_balance")) {
                                    CompactOutlinedButton(
                                        text = "Top-Up",
                                        icon = Icons.Rounded.AccountBalanceWallet,
                                        contentColor = palette.skyText,
                                        borderColor = palette.fieldBorder,
                                        modifier = Modifier.weight(1f),
                                        onClick = {
                                            targetReseller = res
                                            amount = "2000"
                                        }
                                    )
                                }
                                CompactOutlinedButton(
                                    text = "Ledger",
                                    icon = Icons.Rounded.History,
                                    contentColor = palette.emeraldText,
                                    borderColor = palette.fieldBorder,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        ledgerReseller = res
                                        ledgerItems = emptyList()
                                        loadingLedger = true
                                        scope.launch {
                                            when (val lr = repository.getResellerLedger(res.userId)) {
                                                is ApiResult.Success -> ledgerItems = lr.data
                                                is ApiResult.Error -> onShowMessage(lr.message)
                                            }
                                            loadingLedger = false
                                        }
                                    }
                                )
                                if (me?.isLevel0 == true) {
                                    CompactOutlinedButton(
                                        text = "Reset",
                                        icon = Icons.Rounded.Key,
                                        contentColor = palette.amberText,
                                        borderColor = palette.fieldBorder,
                                        enabled = !busy,
                                        onClick = {
                                            busy = true
                                            scope.launch {
                                                when (val rr = repository.resetResellerPassword(res.userId)) {
                                                    is ApiResult.Success -> onShowMessage(rr.data)
                                                    is ApiResult.Error -> onShowMessage(rr.message)
                                                }
                                                busy = false
                                            }
                                        }
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    targetReseller?.let { res ->
        Dialog(onDismissRequest = { targetReseller = null }) {
            Surface(shape = RoundedCornerShape(20.dp), color = palette.sheetBg, border = BorderStroke(1.dp, palette.sheetBorder)) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Wallet Top-Up", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Text("${res.name.ifBlank { res.username }} · Current ${formatBdt(res.balance)}", fontSize = 12.sp, color = palette.mutedText)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("1000", "2000", "5000", "10000").forEach { preset ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.fieldBorder),
                                modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).clickable { amount = preset }
                            ) {
                                Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                                    Text("৳$preset", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                }
                            }
                        }
                    }
                    WebPortalInputBox(
                        value = amount,
                        onValueChange = { amount = it },
                        placeholder = "Amount in BDT",
                        leadingIcon = Icons.Rounded.Payments,
                        palette = palette,
                        keyboardType = KeyboardType.Number,
                        imeAction = ImeAction.Done
                    )
                    Emerald3DPushButton(
                        text = "Confirm Transfer",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            val amt = amount.toDoubleOrNull() ?: 0.0
                            if (amt <= 0) {
                                onShowMessage("Enter a valid positive amount.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                when (val r = repository.topupReseller(res.userId, amt, "Top-up via ISP App")) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        targetReseller = null
                                        load(false)
                                    }
                                    is ApiResult.Error -> onShowMessage(r.message)
                                }
                                busy = false
                            }
                        }
                    )
                }
            }
        }
    }

    ledgerReseller?.let { res ->
        Dialog(onDismissRequest = { ledgerReseller = null }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Surface(
                shape = RoundedCornerShape(22.dp),
                color = palette.sheetBg,
                border = BorderStroke(1.dp, palette.sheetBorder),
                modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(max = 600.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("${res.name.ifBlank { res.username }} Ledger", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                            Text("Wallet Balance: ${formatBdt(res.balance)}", fontSize = 12.sp, color = palette.emeraldText)
                        }
                        CircleIconButton(Icons.Rounded.Close, "Close", palette.mutedText, palette, size = 34.dp, iconSize = 16.dp) {
                            ledgerReseller = null
                        }
                    }
                    Spacer(modifier = Modifier.height(10.dp))
                    if (loadingLedger) {
                        Box(modifier = Modifier.fillMaxWidth().padding(30.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = palette.emeraldPrimary)
                        }
                    } else if (ledgerItems.isEmpty()) {
                        Text("No ledger transactions recorded yet.", fontSize = 13.sp, color = palette.mutedText, modifier = Modifier.padding(12.dp))
                    } else {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(ledgerItems, key = { it.ledgerId }) { item ->
                                val isCredit = item.credit > 0
                                StudioCard(palette = palette) {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(item.notes?.ifBlank { item.referenceType ?: "Wallet Entry" } ?: "Wallet Entry", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                            Text(formatDateTimeCompact(item.createdAt), fontSize = 10.sp, color = palette.mutedText)
                                        }
                                        Text(
                                            text = if (isCredit) "+${formatBdt(item.credit)}" else "-${formatBdt(item.debit)}",
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = if (isCredit) palette.emeraldText else palette.roseText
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

    if (showCreateDialog) {
        var rName by remember { mutableStateOf("") }
        var rUser by remember { mutableStateOf("") }
        var rPhone by remember { mutableStateOf("") }
        var rPass by remember { mutableStateOf("") }
        var rRole by remember { mutableStateOf("reseller") }

        Dialog(onDismissRequest = { showCreateDialog = false }) {
            Surface(shape = RoundedCornerShape(20.dp), color = palette.sheetBg, border = BorderStroke(1.dp, palette.sheetBorder)) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Add Reseller / Agent", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    WebPortalInputBox(rName, { rName = it }, "Full Name", Icons.Rounded.Person, palette)
                    WebPortalInputBox(rUser, { rUser = it }, "Login Username", Icons.Rounded.Storefront, palette)
                    WebPortalInputBox(rPhone, { rPhone = it }, "Phone (optional)", Icons.Rounded.Phone, palette, keyboardType = KeyboardType.Phone)
                    WebPortalInputBox(rPass, { rPass = it }, "Password (min 8 chars)", Icons.Rounded.Lock, palette, isPassword = true, imeAction = ImeAction.Done)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("reseller" to "Reseller", "sub_reseller" to "Sub-Res", "agent" to "Agent").forEach { (k, lbl) ->
                            val sel = rRole == k
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                                border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                                modifier = Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable { rRole = k }
                            ) {
                                Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                                    Text(lbl, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.primaryText)
                                }
                            }
                        }
                    }
                    Emerald3DPushButton(
                        text = "Create Account",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            if (rName.isBlank() || rUser.isBlank() || rPass.length < 8) {
                                onShowMessage("Name, username and 8+ character password are required.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                val req = ResellerCreateRequest(
                                    name = rName.trim(),
                                    username = rUser.trim(),
                                    password = rPass,
                                    role = rRole,
                                    phone = rPhone.trim().ifBlank { null },
                                )
                                when (val r = repository.createReseller(req)) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        showCreateDialog = false
                                        load(false)
                                    }
                                    is ApiResult.Error -> onShowMessage(r.message)
                                }
                                busy = false
                            }
                        }
                    )
                }
            }
        }
    }
}

@Composable
fun OutageSection(
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val overview by store.outageOverview.collectAsState()
    var loading by remember { mutableStateOf(overview.broadcasts.isEmpty() && overview.areas.isEmpty()) }
    var showComposer by remember { mutableStateOf(false) }

    var title by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var severity by remember { mutableStateOf("maintenance") }
    var selectedResellerId by remember { mutableStateOf("all") }
    var selectedAreaId by remember { mutableStateOf("all") }
    var selectedSubAreaId by remember { mutableStateOf("all") }
    var selectedRouterId by remember { mutableStateOf("all") }
    var sendBanner by remember { mutableStateOf(true) }
    var sendSms by remember { mutableStateOf(false) }
    var sendWhatsapp by remember { mutableStateOf(false) }

    var previewCustomers by remember { mutableStateOf<List<OutagePreviewCustomer>>(emptyList()) }
    var validPhoneCount by remember { mutableStateOf(0) }
    var previewLoading by remember { mutableStateOf(false) }
    var excludedIds by remember { mutableStateOf(setOf<String>()) }
    var clientSearch by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    fun load(showSpinner: Boolean = overview.broadcasts.isEmpty()) {
        if (showSpinner) loading = true
        scope.launch {
            when (val r = repository.getOutageBroadcasts()) {
                is ApiResult.Success -> store.setOutageOverview(r.data)
                is ApiResult.Error -> onShowMessage(r.message)
            }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }

    LaunchedEffect(showComposer, selectedResellerId, selectedAreaId, selectedSubAreaId, selectedRouterId) {
        if (!showComposer) return@LaunchedEffect
        previewLoading = true
        excludedIds = emptySet()
        when (val res = repository.getOutagePreview(
            areaId = selectedAreaId,
            subAreaId = selectedSubAreaId,
            deviceId = selectedRouterId,
            resellerId = selectedResellerId,
        )) {
            is ApiResult.Success -> {
                if (res.data.customers.isNotEmpty()) {
                    previewCustomers = res.data.customers
                    validPhoneCount = res.data.validPhoneCount
                } else {
                    val custRes = repository.getCustomersPaged(
                        page = 1,
                        limit = 120,
                        area = selectedAreaId.takeIf { it != "all" },
                        serverId = selectedRouterId.takeIf { it != "all" },
                        ownerId = selectedResellerId.takeIf { it != "all" },
                    )
                    if (custRes is ApiResult.Success) {
                        val targetSubName = if (selectedSubAreaId != "all") {
                            overview.subAreas.firstOrNull { it.id == selectedSubAreaId }?.name
                        } else null
                        val mapped = custRes.data.data
                            .filter { targetSubName == null || it.subAreaName.equals(targetSubName, ignoreCase = true) }
                            .map { c ->
                                OutagePreviewCustomer(
                                    customerId = c.customerId,
                                    customerCode = c.customerCode,
                                    fullName = c.fullName,
                                    username = c.username ?: "",
                                    phone = c.phone ?: "",
                                    areaName = c.areaName ?: "",
                                    subAreaName = c.subAreaName ?: "",
                                )
                            }
                        previewCustomers = mapped
                        validPhoneCount = res.data.validPhoneCount.takeIf { it > 0 }
                            ?: mapped.count { it.phone.isNotBlank() }
                    } else {
                        previewCustomers = emptyList()
                        validPhoneCount = res.data.validPhoneCount
                    }
                }
            }
            is ApiResult.Error -> {
                val custRes = repository.getCustomersPaged(
                    page = 1,
                    limit = 120,
                    area = selectedAreaId.takeIf { it != "all" },
                    serverId = selectedRouterId.takeIf { it != "all" },
                    ownerId = selectedResellerId.takeIf { it != "all" },
                )
                if (custRes is ApiResult.Success) {
                    previewCustomers = custRes.data.data.map { c ->
                        OutagePreviewCustomer(
                            customerId = c.customerId,
                            customerCode = c.customerCode,
                            fullName = c.fullName,
                            username = c.username ?: "",
                            phone = c.phone ?: "",
                            areaName = c.areaName ?: "",
                            subAreaName = c.subAreaName ?: "",
                        )
                    }
                    validPhoneCount = previewCustomers.count { it.phone.isNotBlank() }
                } else {
                    previewCustomers = emptyList()
                    validPhoneCount = 0
                }
            }
        }
        previewLoading = false
    }

    val filteredSubAreas = remember(overview.subAreas, selectedAreaId) {
        if (selectedAreaId == "all") overview.subAreas
        else overview.subAreas.filter { it.areaId == selectedAreaId }
    }

    val resellerOptions = remember(overview.resellers) {
        listOf(SelectOption("all", "All Resellers", "Include ISP & all reseller clients")) +
            overview.resellers.map { SelectOption(it.id, it.name, "@${it.username} · ${it.role}") }
    }
    val areaOptions = remember(overview.areas) {
        listOf(SelectOption("all", "All Areas", "Match clients across all areas")) +
            overview.areas.map { SelectOption(it.id, it.name) }
    }
    val subAreaOptions = remember(filteredSubAreas) {
        listOf(SelectOption("all", "All Sub-Areas", "Match all sub-areas")) +
            filteredSubAreas.map { SelectOption(it.id, it.name) }
    }
    val routerOptions = remember(overview.devices) {
        listOf(SelectOption("all", "All Routers", "Match all MikroTik / OLT devices")) +
            overview.devices.map { SelectOption(it.id, it.name, "${it.deviceType} · ${it.status}") }
    }

    val filteredPreviewCustomers = remember(previewCustomers, clientSearch) {
        val q = clientSearch.trim()
        if (q.isEmpty()) previewCustomers
        else previewCustomers.filter {
            it.fullName.contains(q, true) ||
                it.customerCode.contains(q, true) ||
                it.username.contains(q, true) ||
                it.phone.contains(q, true)
        }
    }
    val keptCount = (previewCustomers.size - excludedIds.size).coerceAtLeast(0)

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar("Outage & Maintenance", "Area, Reseller, Router & Sub-Area alerts", palette, onBack)

        if (loading) {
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
                    Emerald3DPushButton(
                        text = "New Outage / Maintenance Alert",
                        isLoading = false,
                        palette = palette,
                        onClick = { showComposer = true }
                    )
                }

                items(overview.broadcasts, key = { it.id }) { b ->
                    StudioCard(palette = palette) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(b.title, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText, modifier = Modifier.weight(1f))
                            StatusPill(
                                text = if (b.isActive) "Active" else "Resolved",
                                color = if (b.isActive) palette.roseText else palette.emeraldText
                            )
                        }
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(b.message, fontSize = 12.sp, color = palette.labelText)
                        Spacer(modifier = Modifier.height(8.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${b.targetLabel} · ${b.recipientsCount} clients · ${formatDateTimeCompact(b.createdAt)}", fontSize = 10.sp, color = palette.mutedText, modifier = Modifier.weight(1f))
                            if (b.isActive) {
                                Spacer(modifier = Modifier.width(8.dp))
                                CompactOutlinedButton(
                                    text = "Resolve",
                                    contentColor = palette.emeraldText,
                                    borderColor = palette.fieldBorder,
                                    enabled = !busy,
                                    onClick = {
                                        busy = true
                                        scope.launch {
                                            when (val r = repository.resolveOutageBroadcast(b.id)) {
                                                is ApiResult.Success -> {
                                                    onShowMessage(r.data)
                                                    load(false)
                                                }
                                                is ApiResult.Error -> onShowMessage(r.message)
                                            }
                                            busy = false
                                        }
                                    }
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showComposer) {
        Dialog(onDismissRequest = { if (!busy) showComposer = false }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Surface(
                shape = RoundedCornerShape(22.dp),
                color = palette.sheetBg,
                border = BorderStroke(1.dp, palette.sheetBorder),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(12.dp)
                    .heightIn(max = 680.dp)
            ) {
                Column(
                    modifier = Modifier
                        .padding(16.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column {
                            Text("Broadcast Outage Alert", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                            Text("Filter targets & uncheck any excluded clients", fontSize = 11.sp, color = palette.mutedText)
                        }
                        CircleIconButton(Icons.Rounded.Close, "Close", palette.mutedText, palette, size = 34.dp, iconSize = 16.dp) {
                            if (!busy) showComposer = false
                        }
                    }

                    WebPortalInputBox(title, { title = it }, "Alert Title", Icons.Rounded.Campaign, palette)
                    WebPortalInputBox(message, { message = it }, "Message for clients...", Icons.Rounded.Description, palette, imeAction = ImeAction.Done)

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("maintenance" to "Maintenance", "outage" to "Outage").forEach { (k, lbl) ->
                            val sel = severity == k
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (sel) palette.btnRoseBg else palette.wellBg,
                                border = BorderStroke(1.dp, if (sel) palette.btnRoseBorder else palette.fieldBorder),
                                modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).clickable { severity = k }
                            ) {
                                Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                                    Text(lbl, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnRoseText else palette.primaryText)
                                }
                            }
                        }
                    }

                    Text("Target Client Filters", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.labelText)
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SearchableSelectField(
                            label = "Reseller",
                            selectedTitle = resellerOptions.firstOrNull { it.id == selectedResellerId }?.title ?: "All Resellers",
                            placeholder = "All Resellers",
                            leadingIcon = Icons.Rounded.PersonOutline,
                            options = resellerOptions,
                            selectedId = selectedResellerId,
                            palette = palette,
                            modifier = Modifier.weight(1f),
                            compact = true,
                            onSelect = { selectedResellerId = it.id }
                        )
                        SearchableSelectField(
                            label = "Area",
                            selectedTitle = areaOptions.firstOrNull { it.id == selectedAreaId }?.title ?: "All Areas",
                            placeholder = "All Areas",
                            leadingIcon = Icons.Rounded.LocationOn,
                            options = areaOptions,
                            selectedId = selectedAreaId,
                            palette = palette,
                            modifier = Modifier.weight(1f),
                            compact = true,
                            onSelect = {
                                selectedAreaId = it.id
                                selectedSubAreaId = "all"
                            }
                        )
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SearchableSelectField(
                            label = "Sub-Area",
                            selectedTitle = subAreaOptions.firstOrNull { it.id == selectedSubAreaId }?.title ?: "All Sub-Areas",
                            placeholder = "All Sub-Areas",
                            leadingIcon = Icons.Rounded.Layers,
                            options = subAreaOptions,
                            selectedId = selectedSubAreaId,
                            palette = palette,
                            modifier = Modifier.weight(1f),
                            compact = true,
                            onSelect = { selectedSubAreaId = it.id }
                        )
                        SearchableSelectField(
                            label = "Router",
                            selectedTitle = routerOptions.firstOrNull { it.id == selectedRouterId }?.title ?: "All Routers",
                            placeholder = "All Routers",
                            leadingIcon = Icons.Rounded.Router,
                            options = routerOptions,
                            selectedId = selectedRouterId,
                            palette = palette,
                            modifier = Modifier.weight(1f),
                            compact = true,
                            onSelect = { selectedRouterId = it.id }
                        )
                    }

                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = palette.wellBg,
                        border = BorderStroke(1.dp, palette.fieldBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = if (previewLoading) "Matching clients..." else "Recipients: $keptCount of ${previewCustomers.size} (Valid Phones: $validPhoneCount)",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = palette.emeraldText
                                )
                                if (excludedIds.isNotEmpty()) {
                                    Text(
                                        text = "Include All",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = palette.skyText,
                                        modifier = Modifier.clickable { excludedIds = emptySet() }
                                    )
                                }
                            }
                            WebPortalInputBox(
                                value = clientSearch,
                                onValueChange = { clientSearch = it },
                                placeholder = "Search client to exclude...",
                                leadingIcon = Icons.Rounded.Search,
                                palette = palette
                            )
                            if (previewLoading) {
                                Box(modifier = Modifier.fillMaxWidth().height(90.dp), contentAlignment = Alignment.Center) {
                                    CircularProgressIndicator(modifier = Modifier.size(22.dp), color = palette.emeraldPrimary)
                                }
                            } else if (filteredPreviewCustomers.isEmpty()) {
                                Box(modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp), contentAlignment = Alignment.Center) {
                                    Text("No matching clients found for selected filters.", fontSize = 11.sp, color = palette.mutedText)
                                }
                            } else {
                                LazyColumn(
                                    modifier = Modifier.fillMaxWidth().height(190.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    items(filteredPreviewCustomers, key = { it.customerId }) { c ->
                                        val isKept = c.customerId !in excludedIds
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = if (isKept) palette.sheetBg else palette.sheetBg.copy(alpha = 0.55f),
                                            border = BorderStroke(1.dp, if (isKept) palette.emeraldPrimary.copy(alpha = 0.35f) else palette.fieldBorder),
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clip(RoundedCornerShape(10.dp))
                                                .clickable {
                                                    excludedIds = if (isKept) excludedIds + c.customerId else excludedIds - c.customerId
                                                }
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(18.dp)
                                                        .clip(RoundedCornerShape(5.dp))
                                                        .background(if (isKept) palette.emeraldPrimary else palette.wellBg)
                                                        .border(1.dp, if (isKept) palette.emeraldPrimary else palette.fieldBorder, RoundedCornerShape(5.dp)),
                                                    contentAlignment = Alignment.Center
                                                ) {
                                                    if (isKept) Icon(Icons.Rounded.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(12.dp))
                                                }
                                                Spacer(modifier = Modifier.width(8.dp))
                                                Column(modifier = Modifier.weight(1f)) {
                                                    Text(
                                                        text = c.fullName.ifBlank { c.username },
                                                        fontSize = 12.sp,
                                                        fontWeight = FontWeight.Bold,
                                                        color = if (isKept) palette.primaryText else palette.mutedText,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis
                                                    )
                                                    Text(
                                                        text = "#${c.customerCode} · ${c.phone.ifBlank { "No mobile" }}${c.areaName.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""}",
                                                        fontSize = 10.sp,
                                                        color = palette.mutedText,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis
                                                    )
                                                }
                                                StatusPill(
                                                    text = if (isKept) "Included" else "Excluded",
                                                    color = if (isKept) palette.emeraldText else palette.roseText
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Client Portal Banner", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        Switch(checked = sendBanner, onCheckedChange = { sendBanner = it })
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Send SMS Alert", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        Switch(checked = sendSms, onCheckedChange = { sendSms = it })
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Send WhatsApp Alert", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        Switch(checked = sendWhatsapp, onCheckedChange = { sendWhatsapp = it })
                    }

                    Emerald3DPushButton(
                        text = if (busy) "Publishing..." else "Send Alert ($keptCount Clients)",
                        isLoading = busy,
                        enabled = keptCount > 0 && (sendBanner || sendSms || sendWhatsapp),
                        palette = palette,
                        onClick = {
                            if (title.isBlank() || message.isBlank()) {
                                onShowMessage("Title and message are required.")
                                return@Emerald3DPushButton
                            }
                            if (keptCount <= 0) {
                                onShowMessage("Keep at least 1 client selected to notify.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                val hasReseller = selectedResellerId != "all"
                                val hasArea = selectedAreaId != "all"
                                val hasSub = selectedSubAreaId != "all"
                                val hasRouter = selectedRouterId != "all"
                                val activeFilterCount = listOf(hasReseller, hasArea, hasSub, hasRouter).count { it }
                                val resolvedScope = when {
                                    excludedIds.isNotEmpty() -> "filtered"
                                    hasReseller || activeFilterCount > 1 -> "filtered"
                                    hasSub -> "sub_area"
                                    hasArea -> "area"
                                    hasRouter -> "router"
                                    else -> "all"
                                }
                                val req = CreateOutageRequest(
                                    title = title.trim(),
                                    message = message.trim(),
                                    severity = severity,
                                    targetScope = resolvedScope,
                                    targetAreaId = selectedAreaId.takeIf { it != "all" },
                                    targetSubAreaId = selectedSubAreaId.takeIf { it != "all" },
                                    targetDeviceId = selectedRouterId.takeIf { it != "all" },
                                    targetResellerId = selectedResellerId.takeIf { it != "all" },
                                    excludedCustomerIds = excludedIds.toList(),
                                    sendSms = sendSms,
                                    sendWhatsapp = sendWhatsapp,
                                    showBanner = sendBanner,
                                )
                                when (val r = repository.createOutageBroadcast(req)) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        title = ""
                                        message = ""
                                        excludedIds = emptySet()
                                        showComposer = false
                                        load(false)
                                    }
                                    is ApiResult.Error -> onShowMessage(r.message)
                                }
                                busy = false
                            }
                        }
                    )
                }
            }
        }
    }
}
