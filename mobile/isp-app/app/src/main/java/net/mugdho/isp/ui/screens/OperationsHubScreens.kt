package net.mugdho.isp.ui.screens

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Autorenew
import androidx.compose.material.icons.rounded.Business
import androidx.compose.material.icons.rounded.Campaign
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Map
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.NotificationsNone
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import net.mugdho.isp.core.model.CompanyProfileDto
import net.mugdho.isp.core.model.CreatePackageRequest
import net.mugdho.isp.core.model.CustomerListItem
import net.mugdho.isp.core.model.CutoffStatusResponse
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.NetworkDeviceItem
import net.mugdho.isp.core.model.PackagePlanItem
import net.mugdho.isp.core.model.ServiceAreaItem
import net.mugdho.isp.core.model.UpdateCompanyProfileRequest
import net.mugdho.isp.core.model.UpdatePackageRequest
import net.mugdho.isp.core.model.perm
import net.mugdho.isp.core.repository.ApiResult
import net.mugdho.isp.core.repository.IspRepository
import net.mugdho.isp.core.state.IspStore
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
import net.mugdho.isp.ui.components.formatDateTimeCompact

// =====================================================================
// 1. EXPIRING & BULK RENEW ACCOUNTS SCREEN
// =====================================================================
private val ACCOUNT_BUCKETS = listOf(
    "expire-3-days" to "3 Days",
    "expire-7-days" to "7 Days",
    "expired" to "Expired",
    "suspended" to "Suspended",
    "new-customers" to "New Today",
)

@Composable
fun ExpiringAccountsScreen(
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
    val cachedAccounts by store.expiringAccounts.collectAsState()
    var bucket by remember { mutableStateOf("expire-3-days") }
    var search by remember { mutableStateOf("") }
    var accounts by remember { mutableStateOf(cachedAccounts) }
    var selectedIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var renewMonths by remember { mutableIntStateOf(1) }
    var renewCreditDue by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(cachedAccounts.isEmpty()) }
    var renewing by remember { mutableStateOf(false) }

    fun load(showSpinner: Boolean = accounts.isEmpty()) {
        if (showSpinner) loading = true
        selectedIds = emptySet()
        scope.launch {
            when (val r = repository.getBillingAccounts(bucket, search.ifBlank { null })) {
                is ApiResult.Success -> {
                    accounts = r.data
                    if (bucket == "expire-3-days" && search.isBlank()) {
                        store.setExpiringAccounts(r.data)
                    }
                }
                is ApiResult.Error -> onShowMessage(r.message)
            }
            loading = false
        }
    }

    LaunchedEffect(bucket) { load(accounts.isEmpty()) }

    val visibleAccounts = remember(accounts, search) {
        val q = search.trim()
        if (q.isEmpty()) accounts
        else accounts.filter {
            it.fullName.contains(q, true) ||
                it.customerCode.contains(q, true) ||
                (it.username?.contains(q, true) == true) ||
                (it.phone?.contains(q, true) == true)
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar(
            title = "Expiring & Bulk Renew",
            subtitle = "Manage renewals & expiry buckets",
            palette = palette,
            onBack = onBack
        )

        Surface(
            color = palette.sheetBg,
            border = BorderStroke(1.dp, palette.sheetBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                WebPortalInputBox(
                    value = search,
                    onValueChange = { search = it },
                    placeholder = "Filter by name, code or PPPoE...",
                    leadingIcon = Icons.Rounded.Search,
                    palette = palette,
                    imeAction = ImeAction.Search,
                    onDone = { load(true) }
                )
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    ACCOUNT_BUCKETS.forEach { (k, lbl) ->
                        val sel = bucket == k
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                            border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable { bucket = k }
                        ) {
                            Text(lbl, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.labelText, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                        }
                    }
                }
            }
        }

        if (selectedIds.isNotEmpty() && me.perm("can_recharge")) {
            Surface(
                color = palette.emeraldPrimary.copy(alpha = 0.12f),
                border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.35f)),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("${selectedIds.size} selected", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf(1, 2, 3).forEach { m ->
                                val sel = renewMonths == m
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = if (sel) palette.btnEmeraldBg else palette.sheetBg,
                                    border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { renewMonths = m }
                                ) {
                                    Text("${m}M", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (sel) palette.btnEmeraldText else palette.primaryText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp))
                                }
                            }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Credit Due", fontSize = 12.sp, color = palette.labelText)
                            Spacer(modifier = Modifier.width(6.dp))
                            Switch(checked = renewCreditDue, onCheckedChange = { renewCreditDue = it })
                        }
                        CompactSolidButton(
                            text = if (renewing) "Renewing..." else "Bulk Renew (${renewMonths}M)",
                            icon = Icons.Rounded.Autorenew,
                            containerColor = palette.emeraldPrimary,
                            enabled = !renewing,
                            onClick = {
                                renewing = true
                                scope.launch {
                                    when (val r = repository.bulkRenew(selectedIds.toList(), renewMonths, renewCreditDue)) {
                                        is ApiResult.Success -> {
                                            onShowMessage(r.data)
                                            load(false)
                                            onDataChanged()
                                        }
                                        is ApiResult.Error -> onShowMessage(r.message)
                                    }
                                    renewing = false
                                }
                            }
                        )
                    }
                }
            }
        }

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else if (visibleAccounts.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                StudioCard(palette = palette) {
                    Text("No accounts in this bucket", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (me.perm("can_recharge")) {
                    item {
                        val allSelected = visibleAccounts.isNotEmpty() && visibleAccounts.all { it.customerId in selectedIds }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("${visibleAccounts.size} accounts", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = palette.mutedText)
                            Text(
                                text = if (allSelected) "Clear Selection" else "Select All (${visibleAccounts.size})",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = palette.emeraldText,
                                modifier = Modifier.clickable {
                                    selectedIds = if (allSelected) emptySet() else visibleAccounts.map { it.customerId }.toSet()
                                }
                            )
                        }
                    }
                }
                items(visibleAccounts, key = { it.customerId }) { acc ->
                    val checked = selectedIds.contains(acc.customerId)
                    StudioCard(
                        palette = palette,
                        onClick = {
                            onOpenCustomer(
                                CustomerListItem(
                                    customerId = acc.customerId,
                                    customerCode = acc.customerCode,
                                    fullName = acc.fullName,
                                    phone = acc.phone,
                                    username = acc.username,
                                    billingStatus = acc.billingStatus,
                                    balanceDue = acc.balanceDue,
                                    expiryDate = acc.expiryDate,
                                )
                            )
                        }
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                            Checkbox(
                                checked = checked,
                                onCheckedChange = {
                                    selectedIds = if (checked) selectedIds - acc.customerId else selectedIds + acc.customerId
                                },
                                colors = CheckboxDefaults.colors(checkedColor = palette.emeraldPrimary)
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(acc.fullName, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                Text("#${acc.customerCode} · ${acc.packageName ?: "Plan"} · Exp: ${formatDateTimeCompact(acc.expiryDate).take(10)}", fontSize = 11.sp, color = palette.mutedText)
                            }
                            Text(formatBdt(acc.packagePrice), fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                        }
                    }
                }
            }
        }
    }
}

// =====================================================================
// 2. PACKAGES & BANDWIDTH PLANS SCREEN
// =====================================================================
@Composable
fun PackagesScreen(
    me: MeResponse?,
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val packages by store.packages.collectAsState()
    var routers by remember { mutableStateOf<List<NetworkDeviceItem>>(emptyList()) }
    var loading by remember { mutableStateOf(packages.isEmpty()) }
    var showCreate by remember { mutableStateOf(false) }
    var editingPkg by remember { mutableStateOf<PackagePlanItem?>(null) }

    fun load(showSpinner: Boolean = packages.isEmpty()) {
        if (showSpinner) loading = true
        scope.launch {
            val pDef = async { repository.getPackages() }
            val rDef = async { if (me?.isLevel0 == true) repository.getNetworkDevicesDropdown() else ApiResult.Success(emptyList()) }
            when (val r = pDef.await()) {
                is ApiResult.Success -> store.setPackages(r.data)
                is ApiResult.Error -> onShowMessage(r.message)
            }
            val rr = rDef.await()
            if (rr is ApiResult.Success) routers = rr.data.filter { !it.resolvedType.equals("olt", ignoreCase = true) }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar(
            title = "Bandwidth Packages",
            subtitle = "${packages.size} internet plans",
            palette = palette,
            onBack = onBack
        )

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
                if (me?.isLevel0 == true) {
                    item {
                        CompactSolidButton(
                            text = "Add New Package Plan",
                            icon = Icons.Rounded.Add,
                            containerColor = palette.emeraldPrimary,
                            modifier = Modifier.fillMaxWidth(),
                            onClick = { showCreate = true }
                        )
                    }
                }
                items(packages, key = { it.id }) { pkg ->
                    StudioCard(
                        palette = palette,
                        onClick = if (me?.isLevel0 == true) {
                            { editingPkg = pkg }
                        } else null
                    ) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                UniformIconBadge(icon = Icons.Rounded.Speed, accent = palette.skyText)
                                Spacer(modifier = Modifier.width(10.dp))
                                Column {
                                    Text(pkg.name, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    Text("${pkg.downloadMbps}M/${pkg.uploadMbps}M · ${pkg.serverName} · ${pkg.validityDays}d", fontSize = 11.sp, color = palette.mutedText)
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(formatBdt(pkg.price), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                                    Text("${pkg.activeSubscribers} active", fontSize = 10.sp, color = palette.mutedText)
                                }
                                if (me?.isLevel0 == true) {
                                    Icon(Icons.Rounded.Edit, contentDescription = "Edit", tint = palette.mutedText, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCreate) {
        var name by remember { mutableStateOf("") }
        var price by remember { mutableStateOf("500") }
        var dlMbps by remember { mutableStateOf("20") }
        var ulMbps by remember { mutableStateOf("20") }
        var selectedRouterId by remember { mutableStateOf(routers.firstOrNull()?.id ?: "") }
        var busy by remember { mutableStateOf(false) }

        Dialog(onDismissRequest = { showCreate = false }) {
            Surface(shape = RoundedCornerShape(20.dp), color = palette.sheetBg, border = BorderStroke(1.dp, palette.sheetBorder)) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("New Bandwidth Plan", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    WebPortalInputBox(name, { name = it }, "Package Name (e.g. 20Mbps)", Icons.Rounded.Speed, palette)
                    WebPortalInputBox(price, { price = it }, "Monthly Price (BDT)", Icons.Rounded.Payments, palette, keyboardType = KeyboardType.Number)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(modifier = Modifier.weight(1f)) {
                            WebPortalInputBox(dlMbps, { dlMbps = it }, "Down Mbps", Icons.Rounded.Speed, palette, keyboardType = KeyboardType.Number)
                        }
                        Box(modifier = Modifier.weight(1f)) {
                            WebPortalInputBox(ulMbps, { ulMbps = it }, "Up Mbps", Icons.Rounded.Speed, palette, keyboardType = KeyboardType.Number, imeAction = ImeAction.Done)
                        }
                    }
                    if (routers.isNotEmpty()) {
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            routers.forEach { r ->
                                val sel = selectedRouterId == r.id
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = if (sel) palette.btnSkyBg else palette.wellBg,
                                    border = BorderStroke(1.dp, if (sel) palette.btnSkyBorder else palette.fieldBorder),
                                    modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable { selectedRouterId = r.id }
                                ) {
                                    Text(r.displayName, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnSkyText else palette.primaryText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                                }
                            }
                        }
                    }
                    Emerald3DPushButton(
                        text = "Create Package",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            if (name.isBlank()) {
                                onShowMessage("Package name is required.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                val req = CreatePackageRequest(
                                    name = name.trim(),
                                    price = price.toDoubleOrNull() ?: 500.0,
                                    downloadMbps = dlMbps.toIntOrNull() ?: 20,
                                    uploadMbps = ulMbps.toIntOrNull() ?: 20,
                                    serverId = selectedRouterId
                                )
                                when (val r = repository.createPackage(req)) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        showCreate = false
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

    editingPkg?.let { pkg ->
        var name by remember(pkg.id) { mutableStateOf(pkg.name) }
        var price by remember(pkg.id) { mutableStateOf(pkg.price.toInt().toString()) }
        var dlMbps by remember(pkg.id) { mutableStateOf(pkg.downloadMbps.toString()) }
        var ulMbps by remember(pkg.id) { mutableStateOf(pkg.uploadMbps.toString()) }
        var validity by remember(pkg.id) { mutableStateOf(pkg.validityDays.toString()) }
        var busy by remember { mutableStateOf(false) }

        Dialog(onDismissRequest = { editingPkg = null }) {
            Surface(shape = RoundedCornerShape(20.dp), color = palette.sheetBg, border = BorderStroke(1.dp, palette.sheetBorder)) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Edit Package Plan", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    WebPortalInputBox(name, { name = it }, "Package Name", Icons.Rounded.Speed, palette)
                    WebPortalInputBox(price, { price = it }, "Monthly Price (BDT)", Icons.Rounded.Payments, palette, keyboardType = KeyboardType.Number)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(modifier = Modifier.weight(1f)) {
                            WebPortalInputBox(dlMbps, { dlMbps = it }, "Down Mbps", Icons.Rounded.Speed, palette, keyboardType = KeyboardType.Number)
                        }
                        Box(modifier = Modifier.weight(1f)) {
                            WebPortalInputBox(ulMbps, { ulMbps = it }, "Up Mbps", Icons.Rounded.Speed, palette, keyboardType = KeyboardType.Number)
                        }
                    }
                    WebPortalInputBox(validity, { validity = it }, "Validity Days", Icons.Rounded.Speed, palette, keyboardType = KeyboardType.Number, imeAction = ImeAction.Done)
                    Emerald3DPushButton(
                        text = "Save Package Changes",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            if (name.isBlank()) {
                                onShowMessage("Package name is required.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                val req = UpdatePackageRequest(
                                    name = name.trim(),
                                    price = price.toDoubleOrNull() ?: pkg.price,
                                    downloadMbps = dlMbps.toIntOrNull() ?: pkg.downloadMbps,
                                    uploadMbps = ulMbps.toIntOrNull() ?: pkg.uploadMbps,
                                    validityDays = validity.toIntOrNull() ?: pkg.validityDays,
                                )
                                when (val r = repository.updatePackage(pkg.id, req)) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        editingPkg = null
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

// =====================================================================
// 3. SERVICE AREAS & SUB-AREAS SCREEN
// =====================================================================
@Composable
fun ServiceAreasScreen(
    me: MeResponse?,
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onOpenAreaCustomers: (ServiceAreaItem) -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val areas by store.areas.collectAsState()
    val subAreas by store.subAreas.collectAsState()
    var loading by remember { mutableStateOf(areas.isEmpty()) }
    var showAddArea by remember { mutableStateOf(false) }
    var addSubAreaTarget by remember { mutableStateOf<ServiceAreaItem?>(null) }

    fun load(showSpinner: Boolean = areas.isEmpty()) {
        if (showSpinner) loading = true
        scope.launch {
            val aDef = async { repository.getServiceAreas() }
            val sDef = async { repository.getSubAreas() }
            when (val r = aDef.await()) {
                is ApiResult.Success -> store.setAreas(r.data)
                is ApiResult.Error -> onShowMessage(r.message)
            }
            val sr = sDef.await()
            if (sr is ApiResult.Success) store.setSubAreas(sr.data)
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar(
            title = "Service Areas & Zones",
            subtitle = "${areas.size} zones · ${subAreas.size} sub-areas",
            palette = palette,
            onBack = onBack
        )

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
                if (me?.isLevel0 == true) {
                    item {
                        CompactSolidButton(
                            text = "Add Service Area",
                            icon = Icons.Rounded.Add,
                            containerColor = palette.emeraldPrimary,
                            modifier = Modifier.fillMaxWidth(),
                            onClick = { showAddArea = true }
                        )
                    }
                }
                items(areas, key = { it.id }) { area ->
                    val children = subAreas.filter { it.serviceAreaId == area.id }
                    StudioCard(
                        palette = palette,
                        onClick = if (!area.isUnassigned) {
                            { onOpenAreaCustomers(area) }
                        } else null
                    ) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                UniformIconBadge(icon = Icons.Rounded.Map, accent = palette.emeraldText)
                                Spacer(modifier = Modifier.width(10.dp))
                                Column {
                                    Text(area.name, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    Text("${area.totalUsers} clients · ${children.size} sub-areas", fontSize = 11.sp, color = palette.mutedText)
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                StatusPill(text = "${area.activeUsers} Active", color = palette.emeraldText)
                                if (area.expiredUsers > 0) {
                                    StatusPill(text = "${area.expiredUsers} Exp", color = palette.roseText)
                                }
                            }
                        }
                        if (children.isNotEmpty() || (!area.isUnassigned && me?.isLevel0 == true)) {
                            Spacer(modifier = Modifier.height(8.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                children.forEach { sa ->
                                    Surface(
                                        shape = RoundedCornerShape(8.dp),
                                        color = palette.wellBg,
                                        border = BorderStroke(1.dp, palette.fieldBorder)
                                    ) {
                                        Text("${sa.name} (${sa.totalUsers})", fontSize = 10.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
                                    }
                                }
                                if (!area.isUnassigned && me?.isLevel0 == true) {
                                    Surface(
                                        shape = RoundedCornerShape(8.dp),
                                        color = palette.skyText.copy(alpha = 0.12f),
                                        border = BorderStroke(1.dp, palette.skyText.copy(alpha = 0.35f)),
                                        modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { addSubAreaTarget = area }
                                    ) {
                                        Text("+ Sub-Area", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = palette.skyText, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showAddArea) {
        var areaName by remember { mutableStateOf("") }
        var areaDesc by remember { mutableStateOf("") }
        var busy by remember { mutableStateOf(false) }

        Dialog(onDismissRequest = { showAddArea = false }) {
            Surface(shape = RoundedCornerShape(20.dp), color = palette.sheetBg, border = BorderStroke(1.dp, palette.sheetBorder)) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("New Service Area", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    WebPortalInputBox(areaName, { areaName = it }, "Area / Zone Name", Icons.Rounded.Map, palette)
                    WebPortalInputBox(areaDesc, { areaDesc = it }, "Description (optional)", Icons.Rounded.Home, palette, imeAction = ImeAction.Done)
                    Emerald3DPushButton(
                        text = "Create Area",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            if (areaName.isBlank()) {
                                onShowMessage("Area name is required.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                when (val r = repository.createServiceArea(areaName.trim(), areaDesc.trim())) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        showAddArea = false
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

    addSubAreaTarget?.let { parentArea ->
        var subName by remember { mutableStateOf("") }
        var busy by remember { mutableStateOf(false) }

        Dialog(onDismissRequest = { addSubAreaTarget = null }) {
            Surface(shape = RoundedCornerShape(20.dp), color = palette.sheetBg, border = BorderStroke(1.dp, palette.sheetBorder)) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Add Sub-Area to ${parentArea.name}", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    WebPortalInputBox(subName, { subName = it }, "Sub-Area / Street Name", Icons.Rounded.Map, palette, imeAction = ImeAction.Done)
                    Emerald3DPushButton(
                        text = "Create Sub-Area",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            if (subName.isBlank()) {
                                onShowMessage("Sub-area name is required.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                when (val r = repository.createSubArea(parentArea.id, subName.trim())) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        addSubAreaTarget = null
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

// =====================================================================
// 4. SMS GATEWAY & LOGS SCREEN
// =====================================================================
@Composable
fun SmsScreen(
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val balance by store.smsBalance.collectAsState()
    val logs by store.smsLogs.collectAsState()
    var recipient by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(logs.isEmpty()) }
    var sending by remember { mutableStateOf(false) }

    fun load(showSpinner: Boolean = logs.isEmpty()) {
        if (showSpinner) loading = true
        scope.launch {
            val bDef = async { repository.getSmsBalance() }
            val lDef = async { repository.getSmsLogs() }
            val bRes = bDef.await()
            val balVal = if (bRes is ApiResult.Success) bRes.data.balance else balance
            when (val lRes = lDef.await()) {
                is ApiResult.Success -> store.setSmsData(balVal, lRes.data)
                is ApiResult.Error -> {
                    store.setSmsData(balVal, logs)
                    onShowMessage(lRes.message)
                }
            }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar(
            title = "SMS Center",
            subtitle = "Balance: ${formatBdt(balance)}",
            palette = palette,
            onBack = onBack
        )

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            item {
                StudioCard(palette = palette) {
                    Text("Send Quick SMS", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(10.dp))
                    WebPortalInputBox(recipient, { recipient = it }, "Mobile Number (017...)", Icons.Rounded.Phone, palette, keyboardType = KeyboardType.Phone)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(body, { body = it }, "Message body...", Icons.Rounded.Sms, palette, imeAction = ImeAction.Done)
                    Spacer(modifier = Modifier.height(10.dp))
                    Emerald3DPushButton(
                        text = "Send SMS",
                        isLoading = sending,
                        palette = palette,
                        onClick = {
                            if (recipient.isBlank() || body.isBlank()) {
                                onShowMessage("Enter mobile number and message.")
                                return@Emerald3DPushButton
                            }
                            sending = true
                            scope.launch {
                                when (val r = repository.sendSms(recipient.trim(), body.trim())) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        body = ""
                                        load(false)
                                    }
                                    is ApiResult.Error -> onShowMessage(r.message)
                                }
                                sending = false
                            }
                        }
                    )
                }
            }

            item {
                Text("Recent SMS Log", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.labelText, modifier = Modifier.padding(top = 4.dp))
            }

            if (loading && logs.isEmpty()) {
                item {
                    Box(modifier = Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = palette.emeraldPrimary)
                    }
                }
            } else {
                items(logs, key = { it.smsLogId }) { log ->
                    val ok = log.status.equals("sent", true) || log.status.equals("delivered", true) || log.status.equals("success", true)
                    StudioCard(palette = palette) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(log.toNumber, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                            StatusPill(text = log.status.replaceFirstChar { it.uppercase() }, color = if (ok) palette.emeraldText else palette.amberText)
                        }
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(log.message, fontSize = 12.sp, color = palette.labelText, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(formatDateTimeCompact(log.createdAt), fontSize = 10.sp, color = palette.mutedText)
                    }
                }
            }
        }
    }
}

// =====================================================================
// 5. FINANCE, TRANSACTIONS & AUDIT LOGS SCREEN
// =====================================================================
private enum class ReportTab(val label: String) {
    ONLINE("Online Pay"),
    RECHARGE("Wallet History"),
    AUDIT("Audit Logs"),
}

@Composable
fun FinanceReportsScreen(
    me: MeResponse?,
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    showTopBar: Boolean = true,
    onBack: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val visibleTabs = remember(me) {
        buildList {
            if (me?.isLevel0 == true && !me.perm("hide_dashboard_sales")) add(ReportTab.ONLINE)
            if (me != null && !me.perm("hide_dashboard_balance")) add(ReportTab.RECHARGE)
            add(ReportTab.AUDIT)
        }
    }
    var tab by remember { mutableStateOf(visibleTabs.firstOrNull() ?: ReportTab.AUDIT) }
    LaunchedEffect(visibleTabs) {
        if (visibleTabs.isNotEmpty() && tab !in visibleTabs) {
            tab = visibleTabs.first()
        }
    }
    val onlineList by store.onlineTransactions.collectAsState()
    val rechargeList by store.rechargeHistory.collectAsState()
    val auditList by store.activityLogs.collectAsState()
    var loading by remember { mutableStateOf(false) }

    LaunchedEffect(tab) {
        val cacheEmpty = when (tab) {
            ReportTab.ONLINE -> onlineList.isEmpty()
            ReportTab.RECHARGE -> rechargeList.isEmpty()
            ReportTab.AUDIT -> auditList.isEmpty()
        }
        if (cacheEmpty) loading = true
        when (tab) {
            ReportTab.ONLINE -> if (ReportTab.ONLINE in visibleTabs) when (val r = repository.getOnlineTransactions()) {
                is ApiResult.Success -> store.setOnlineTransactions(r.data)
                is ApiResult.Error -> onShowMessage(r.message)
            }
            ReportTab.RECHARGE -> if (ReportTab.RECHARGE in visibleTabs) when (val r = repository.getRechargeHistory()) {
                is ApiResult.Success -> store.setRechargeHistory(r.data)
                is ApiResult.Error -> onShowMessage(r.message)
            }
            ReportTab.AUDIT -> when (val r = repository.getActivityLogs()) {
                is ApiResult.Success -> store.setActivityLogs(r.data)
                is ApiResult.Error -> onShowMessage(r.message)
            }
        }
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize()) {
        if (showTopBar) {
            PageTopBar(
                title = "Reports & Audit Logs",
                subtitle = "Online payments, wallet & activity logs",
                palette = palette,
                onBack = onBack
            )
        }

        Surface(
            color = palette.sheetBg,
            border = BorderStroke(1.dp, palette.sheetBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                visibleTabs.forEach { t ->
                    val sel = tab == t
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                        border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(999.dp)).clickable { tab = t }
                    ) {
                        Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                            Text(t.label, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.labelText)
                        }
                    }
                }
            }
        }

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                when (tab) {
                    ReportTab.ONLINE -> {
                        if (onlineList.isEmpty()) {
                            item { EmptyReportCard("No online transactions found", palette) }
                        } else {
                            items(onlineList) { tx ->
                                val ok = tx.status.equals("completed", true) || tx.status.equals("success", true)
                                StudioCard(palette = palette) {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(tx.payeeName ?: "Client", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                            Text("${tx.payType} · ${tx.bankTxn ?: "—"}", fontSize = 11.sp, color = palette.mutedText)
                                        }
                                        Column(horizontalAlignment = Alignment.End) {
                                            Text(formatBdt(tx.amount), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = if (ok) palette.emeraldText else palette.amberText)
                                            StatusPill(text = tx.status.replaceFirstChar { it.uppercase() }, color = if (ok) palette.emeraldText else palette.amberText)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    ReportTab.RECHARGE -> {
                        if (rechargeList.isEmpty()) {
                            item { EmptyReportCard("No wallet recharge history", palette) }
                        } else {
                            items(rechargeList) { r ->
                                StudioCard(palette = palette) {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(r.popName ?: "Wallet", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                            Text(r.description, fontSize = 11.sp, color = palette.mutedText, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                        }
                                        Text(formatBdt(r.amount), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                                    }
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(formatDateTimeCompact(r.createdAt), fontSize = 10.sp, color = palette.mutedText)
                                }
                            }
                        }
                    }
                    ReportTab.AUDIT -> {
                        if (auditList.isEmpty()) {
                            item { EmptyReportCard("No activity logs yet", palette) }
                        } else {
                            items(auditList, key = { it.id }) { a ->
                                StudioCard(palette = palette) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        UniformIconBadge(icon = Icons.Rounded.History, accent = palette.skyText, size = 32.dp, iconSize = 16.dp)
                                        Spacer(modifier = Modifier.width(10.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(a.description, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                            Text("${a.user?.name ?: "System"} · ${formatDateTimeCompact(a.createdAt)}", fontSize = 10.sp, color = palette.mutedText)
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
}

@Composable
private fun EmptyReportCard(text: String, palette: WebPortalPalette) {
    StudioCard(palette = palette) {
        Text(text, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
    }
}

// =====================================================================
// 6. COMPANY, AUTO-CUTOFF, PUSH NOTICE & PASSWORD SCREEN
// =====================================================================
@Composable
fun AccountSettingsScreen(
    me: MeResponse?,
    company: CompanyProfileDto?,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onShowMessage: (String) -> Unit,
    onDataChanged: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var email by remember(company) { mutableStateOf(company?.companyEmail ?: "") }
    var ownerPhone by remember(company) { mutableStateOf(company?.ownerPhone ?: "") }
    var supportPhone by remember(company) { mutableStateOf(company?.supportPhone ?: "") }
    var address by remember(company) { mutableStateOf(company?.address ?: "") }

    var curPass by remember { mutableStateOf("") }
    var newPass by remember { mutableStateOf("") }

    var noticeTitle by remember { mutableStateOf("") }
    var noticeBody by remember { mutableStateOf("") }

    var cutoffStatus by remember { mutableStateOf<CutoffStatusResponse?>(null) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        if (me?.isLevel0 == true) {
            val r = repository.getCutoffStatus()
            if (r is ApiResult.Success) cutoffStatus = r.data
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar(
            title = if (me?.isLevel0 == true) "Company & Security" else "Account Security",
            subtitle = if (me?.isLevel0 == true) "Profile, auto-cutoff, app notices & password" else "Update your login password",
            palette = palette,
            onBack = onBack
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (me?.isLevel0 == true) {
                StudioCard(palette = palette) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        UniformIconBadge(icon = Icons.Rounded.Business, accent = palette.emeraldText)
                        Spacer(modifier = Modifier.width(10.dp))
                        Text("Company Profile", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    }
                    Spacer(modifier = Modifier.height(10.dp))
                    WebPortalInputBox(email, { email = it }, "Company Email", Icons.Rounded.Email, palette, keyboardType = KeyboardType.Email)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(ownerPhone, { ownerPhone = it }, "Owner Phone", Icons.Rounded.Phone, palette, keyboardType = KeyboardType.Phone)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(supportPhone, { supportPhone = it }, "Support Helpline", Icons.Rounded.Phone, palette, keyboardType = KeyboardType.Phone)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(address, { address = it }, "Office Address", Icons.Rounded.Home, palette, imeAction = ImeAction.Done)
                    Spacer(modifier = Modifier.height(10.dp))
                    Emerald3DPushButton(
                        text = "Save Company Info",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            busy = true
                            scope.launch {
                                val req = UpdateCompanyProfileRequest(email.trim(), ownerPhone.trim(), supportPhone.trim(), address.trim())
                                when (val r = repository.updateCompanyProfile(req)) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        onDataChanged()
                                    }
                                    is ApiResult.Error -> onShowMessage(r.message)
                                }
                                busy = false
                            }
                        }
                    )
                }

                StudioCard(palette = palette) {
                    Text("Auto-Cutoff & Expiry Engine", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        "Status: ${if (cutoffStatus?.enabled == true) "Active" else "Standby"} · Last run: ${formatDateTimeCompact(cutoffStatus?.lastRunAt)}",
                        fontSize = 12.sp,
                        color = palette.mutedText
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        CompactOutlinedButton(
                            text = "Run Cutoff",
                            icon = Icons.Rounded.CheckCircle,
                            contentColor = palette.roseText,
                            borderColor = palette.fieldBorder,
                            enabled = !busy,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                busy = true
                                scope.launch {
                                    when (val r = repository.runCutoff()) {
                                        is ApiResult.Success -> onShowMessage(r.data)
                                        is ApiResult.Error -> onShowMessage(r.message)
                                    }
                                    busy = false
                                }
                            }
                        )
                        CompactOutlinedButton(
                            text = "Send Reminders",
                            icon = Icons.Rounded.Sms,
                            contentColor = palette.emeraldText,
                            borderColor = palette.fieldBorder,
                            enabled = !busy,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                busy = true
                                scope.launch {
                                    when (val r = repository.runReminders()) {
                                        is ApiResult.Success -> onShowMessage(r.data)
                                        is ApiResult.Error -> onShowMessage(r.message)
                                    }
                                    busy = false
                                }
                            }
                        )
                    }
                }

                StudioCard(palette = palette) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        UniformIconBadge(icon = Icons.Rounded.NotificationsActive, accent = palette.skyText)
                        Spacer(modifier = Modifier.width(10.dp))
                        Text("Client App Notice", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    }
                    Spacer(modifier = Modifier.height(10.dp))
                    WebPortalInputBox(noticeTitle, { noticeTitle = it }, "Announcement Title", Icons.Rounded.NotificationsActive, palette)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(noticeBody, { noticeBody = it }, "Message for Client App...", Icons.Rounded.Sms, palette, imeAction = ImeAction.Done)
                    Spacer(modifier = Modifier.height(10.dp))
                    Emerald3DPushButton(
                        text = "Push Notice to Clients",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            if (noticeTitle.isBlank() || noticeBody.isBlank()) {
                                onShowMessage("Title and message are required.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                when (val r = repository.sendCustomerAppNotice(noticeTitle.trim(), noticeBody.trim(), "info")) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        noticeTitle = ""
                                        noticeBody = ""
                                    }
                                    is ApiResult.Error -> onShowMessage(r.message)
                                }
                                busy = false
                            }
                        }
                    )
                }
            }

            StudioCard(palette = palette) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    UniformIconBadge(icon = Icons.Rounded.Lock, accent = palette.amberText)
                    Spacer(modifier = Modifier.width(10.dp))
                    Text("Change Password", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                }
                Spacer(modifier = Modifier.height(10.dp))
                WebPortalInputBox(curPass, { curPass = it }, "Current Password", Icons.Rounded.Lock, palette, isPassword = true)
                Spacer(modifier = Modifier.height(8.dp))
                WebPortalInputBox(newPass, { newPass = it }, "New Password", Icons.Rounded.Lock, palette, isPassword = true, imeAction = ImeAction.Done)
                Spacer(modifier = Modifier.height(10.dp))
                Emerald3DPushButton(
                    text = "Update Password",
                    isLoading = busy,
                    palette = palette,
                    onClick = {
                        if (curPass.isBlank() || newPass.length < 6) {
                            onShowMessage("Enter current password and at least 6 characters for new password.")
                            return@Emerald3DPushButton
                        }
                        busy = true
                        scope.launch {
                            when (val r = repository.changePassword(curPass, newPass)) {
                                is ApiResult.Success -> {
                                    onShowMessage(r.data)
                                    curPass = ""
                                    newPass = ""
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

// =====================================================================
// 7. SAAS PLATFORM NOTICES SCREEN
// =====================================================================
@Composable
fun SaasNoticesScreen(
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    fallbackActiveNotice: String = "",
    onBack: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val activeNotice by store.saasActiveNotice.collectAsState()
    val notices by store.saasNotices.collectAsState()
    var loading by remember { mutableStateOf(notices.isEmpty() && fallbackActiveNotice.isBlank()) }

    LaunchedEffect(fallbackActiveNotice) {
        if (notices.isEmpty() && fallbackActiveNotice.isBlank()) loading = true
        when (val r = repository.getSaasNotices()) {
            is ApiResult.Success -> store.setSaasNotices(r.data.activeNotice.ifBlank { fallbackActiveNotice }, r.data.notices)
            is ApiResult.Error -> {
                if (fallbackActiveNotice.isNotBlank()) {
                    store.setSaasNotices(fallbackActiveNotice, notices)
                }
            }
        }
        loading = false
    }

    val effectiveActiveNotice = activeNotice.ifBlank { fallbackActiveNotice }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar(
            title = "Platform Notices",
            subtitle = "Announcements from SaaS Admin",
            palette = palette,
            onBack = onBack
        )

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else if (notices.isEmpty() && effectiveActiveNotice.isBlank()) {
            Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                StudioCard(palette = palette) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        UniformIconBadge(icon = Icons.Rounded.NotificationsNone, accent = palette.mutedText)
                        Spacer(modifier = Modifier.width(12.dp))
                        Column {
                            Text("No platform notices yet", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                            Spacer(modifier = Modifier.height(2.dp))
                            Text("Announcements posted by SaaS Admin will appear here.", fontSize = 12.sp, color = palette.mutedText)
                        }
                    }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (effectiveActiveNotice.isNotBlank()) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = palette.skyText.copy(alpha = if (palette.isDark) 0.14f else 0.09f),
                            border = BorderStroke(1.dp, palette.skyText.copy(alpha = 0.35f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    UniformIconBadge(icon = Icons.Rounded.Campaign, accent = palette.skyText, size = 32.dp, iconSize = 16.dp)
                                    Text("Active Notice", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.skyText)
                                }
                                Text(effectiveActiveNotice, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                            }
                        }
                    }
                }
                items(notices, key = { it.id }) { n ->
                    val accent = when (n.severity.lowercase()) {
                        "warning", "urgent" -> palette.amberText
                        "critical", "error" -> palette.roseText
                        else -> palette.emeraldText
                    }
                    StudioCard(palette = palette) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                UniformIconBadge(icon = Icons.Rounded.NotificationsActive, accent = accent, size = 34.dp, iconSize = 17.dp)
                                Spacer(modifier = Modifier.width(10.dp))
                                Text(n.title.ifBlank { "Platform Announcement" }, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                            }
                            StatusPill(text = n.severity.replaceFirstChar { it.uppercase() }, color = accent)
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(n.message, fontSize = 13.sp, color = palette.labelText)
                        if (!n.createdAt.isNullOrBlank()) {
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(formatDateTimeCompact(n.createdAt), fontSize = 10.sp, color = palette.mutedText)
                        }
                    }
                }
            }
        }
    }
}
