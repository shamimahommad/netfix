package net.mugdho.isp.ui.screens

import android.content.Intent
import android.net.Uri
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Autorenew
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.FilterList
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.PauseCircleOutline
import androidx.compose.material.icons.rounded.PersonOutline
import androidx.compose.material.icons.rounded.PlayCircleOutline
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sensors
import androidx.compose.material.icons.rounded.Style
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.mugdho.isp.core.model.CustomerListItem
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.ResellerItem
import net.mugdho.isp.core.model.ServiceAreaItem
import net.mugdho.isp.core.model.UpdateCustomerRequest
import net.mugdho.isp.core.model.perm
import net.mugdho.isp.core.repository.ApiResult
import net.mugdho.isp.core.repository.IspRepository
import net.mugdho.isp.core.state.IspStore
import net.mugdho.isp.core.state.OnuQuickRef
import net.mugdho.isp.ui.components.CircleIconButton
import net.mugdho.isp.ui.components.CompactOutlinedButton
import net.mugdho.isp.ui.components.CompactSolidButton
import net.mugdho.isp.ui.components.SearchableSelectField
import net.mugdho.isp.ui.components.SelectOption
import net.mugdho.isp.ui.components.StatusPill
import net.mugdho.isp.ui.components.StudioCard
import net.mugdho.isp.ui.components.StudioFab
import net.mugdho.isp.ui.components.WebPortalInputBox
import net.mugdho.isp.ui.components.WebPortalPalette
import net.mugdho.isp.ui.components.formatBdt
import net.mugdho.isp.ui.components.formatDateTimeCompact

data class CustomerFilterChip(
    val key: String,
    val label: String,
    val typeParam: String? = null,
    val statusParam: String? = null,
)

private val CLIENT_FILTERS = listOf(
    CustomerFilterChip("all", "All"),
    CustomerFilterChip("online", "Online", typeParam = "online"),
    CustomerFilterChip("offline", "Offline", typeParam = "offline"),
    CustomerFilterChip("active", "Active", statusParam = "active"),
    CustomerFilterChip("due", "Due", statusParam = "Due"),
    CustomerFilterChip("expired", "Expired", typeParam = "expired"),
    CustomerFilterChip("suspended", "Suspended", typeParam = "suspended"),
    CustomerFilterChip("left", "Left", statusParam = "Left"),
)

private enum class BulkDialogType {
    RENEW,
    SMS,
    SUSPEND,
    RESTORE,
    TRANSFER,
    AREA,
    CATEGORY,
}

@Composable
fun CustomersScreen(
    me: MeResponse?,
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    initialFilterKey: String,
    initialAreaId: String? = null,
    navToken: Int = 0,
    onOpenCustomerDetail: (CustomerListItem) -> Unit,
    onOpenAddClient: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    val cachedCustomers by store.customers.collectAsState()
    val totalCustomers by store.customersTotal.collectAsState()
    val customersLoaded by store.customersLoaded.collectAsState()
    val cachedKey by store.customersFilterCacheKey.collectAsState()
    val areas by store.areas.collectAsState()
    val devices by store.devices.collectAsState()
    val resellers by store.resellers.collectAsState()
    val onuIndex by store.onuIndex.collectAsState()
    val onuHydrated by store.onuHydrated.collectAsState()

    var selectedFilterKey by rememberSaveable(initialFilterKey, navToken) { mutableStateOf(initialFilterKey) }
    var selectedAreaId by rememberSaveable(initialAreaId, navToken) { mutableStateOf(initialAreaId ?: "all") }
    var selectedRouterId by rememberSaveable(navToken) { mutableStateOf("all") }
    var selectedResellerId by rememberSaveable(navToken) { mutableStateOf("all") }
    var showFacetBar by rememberSaveable(initialAreaId, navToken) { mutableStateOf(true) }
    var search by rememberSaveable { mutableStateOf("") }
    var page by rememberSaveable { mutableIntStateOf(1) }
    var loading by remember { mutableStateOf(false) }
    var loadingMore by remember { mutableStateOf(false) }

    var selectedIds by remember { mutableStateOf(setOf<String>()) }
    var activeBulkDialog by remember { mutableStateOf<BulkDialogType?>(null) }
    var bulkBusy by remember { mutableStateOf(false) }

    val currentFilterSig = "$selectedFilterKey|$selectedAreaId|$selectedRouterId|$selectedResellerId|${search.trim()}"

    fun loadList(resetPage: Boolean = true) {
        val chip = CLIENT_FILTERS.firstOrNull { it.key == selectedFilterKey } ?: CLIENT_FILTERS.first()
        val targetPage = if (resetPage) 1 else page + 1
        if (resetPage) loading = true else loadingMore = true

        scope.launch {
            when (val res = repository.getCustomersPaged(
                page = targetPage,
                limit = 60,
                type = chip.typeParam,
                status = chip.statusParam,
                search = search.ifBlank { null },
                area = selectedAreaId.takeIf { it != "all" },
                serverId = selectedRouterId.takeIf { it != "all" },
                ownerId = selectedResellerId.takeIf { it != "all" },
            )) {
                is ApiResult.Success -> {
                    page = targetPage
                    if (resetPage) {
                        store.setCustomers(res.data.data, res.data.meta.total, currentFilterSig)
                    } else {
                        store.appendCustomers(res.data.data, res.data.meta.total)
                    }
                }
                is ApiResult.Error -> onShowMessage(res.message)
            }
            loading = false
            loadingMore = false
        }
    }

    LaunchedEffect(Unit) {
        if (areas.isEmpty()) {
            val aRes = repository.getServiceAreas()
            if (aRes is ApiResult.Success) store.setAreas(aRes.data)
        }
        var currentDevices = devices
        if (currentDevices.isEmpty() && me?.isLevel0 == true) {
            val dRes = repository.getNetworkDevices()
            if (dRes is ApiResult.Success) {
                store.setDevices(dRes.data)
                currentDevices = dRes.data
            }
        }
        if (resellers.isEmpty() && me?.featureFlags?.resellerEnabled != false && me?.isLevel0 == true) {
            val rRes = repository.getResellers()
            if (rRes is ApiResult.Success) store.setResellers(rRes.data)
        }
        if (!onuHydrated && me?.featureFlags?.oltEnabled != false) {
            val olts = currentDevices.filter {
                it.resolvedType.equals("olt", ignoreCase = true) ||
                    it.vendor.lowercase() in setOf("olt", "vsol", "bdcom", "huawei", "zte", "cdata", "btpon", "syrotech")
            }
            if (olts.isEmpty()) {
                store.markOnuHydrated()
            } else {
                olts.forEach { olt ->
                    val oRes = repository.getOltOnus(olt.id, null)
                    if (oRes is ApiResult.Success) {
                        store.indexOltOnus(olt.displayName, oRes.data.onus)
                    }
                }
                store.markOnuHydrated()
            }
        }
    }

    LaunchedEffect(selectedFilterKey, selectedAreaId, selectedRouterId, selectedResellerId) {
        selectedIds = emptySet()
        if (!customersLoaded || cachedKey != currentFilterSig) {
            loadList(resetPage = true)
        }
    }

    LaunchedEffect(search) {
        if (search.isBlank() && cachedKey == currentFilterSig && customersLoaded) return@LaunchedEffect
        delay(350)
        selectedIds = emptySet()
        loadList(resetPage = true)
    }

    val routers = remember(devices) {
        devices.filter { !it.resolvedType.equals("olt", ignoreCase = true) }
    }

    val areaOptions = remember(areas) {
        listOf(SelectOption("all", "All Areas", "Show clients across all areas")) +
            areas.filter { !it.isUnassigned }.map {
                SelectOption(
                    id = it.id,
                    title = it.name,
                    subtitle = "${it.totalUsers} clients"
                )
            }
    }
    val selectedAreaLabel = remember(selectedAreaId, areas) {
        if (selectedAreaId == "all") "All Areas"
        else areas.firstOrNull { it.id == selectedAreaId }?.name ?: "All Areas"
    }

    val routerOptions = remember(routers) {
        listOf(SelectOption("all", "All Routers", "Show clients on all gateway routers")) +
            routers.map {
                SelectOption(
                    id = it.id,
                    title = it.displayName,
                    subtitle = "${it.managementIp ?: "Router"} · ${it.vendor}"
                )
            }
    }
    val selectedRouterLabel = remember(selectedRouterId, routers) {
        if (selectedRouterId == "all") "All Routers"
        else routers.firstOrNull { it.id == selectedRouterId }?.displayName ?: "All Routers"
    }

    val showRouterFilter = me?.isLevel0 == true || routers.isNotEmpty()
    val showResellerFilter = me?.featureFlags?.resellerEnabled != false && (me?.isLevel0 == true || resellers.isNotEmpty())

    val resellerOptions = remember(resellers) {
        listOf(SelectOption("all", "All Resellers", "ISP admin & all reseller accounts")) +
            resellers.map {
                SelectOption(
                    id = it.userId,
                    title = it.name.ifBlank { it.username },
                    subtitle = "@${it.username} · ${it.role}"
                )
            }
    }
    val selectedResellerLabel = remember(selectedResellerId, resellers) {
        if (selectedResellerId == "all") "All Resellers"
        else resellers.firstOrNull { it.userId == selectedResellerId }?.let { it.name.ifBlank { it.username } } ?: "All Resellers"
    }

    val hasActiveFacet = selectedAreaId != "all" || selectedRouterId != "all" || selectedResellerId != "all"
    val selectedClients = remember(cachedCustomers, selectedIds) {
        cachedCustomers.filter { it.customerId in selectedIds }
    }
    val allVisibleSelected = cachedCustomers.isNotEmpty() && selectedIds.size >= cachedCustomers.size

    Box(modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize()) {
            Surface(
                color = palette.sheetBg,
                border = BorderStroke(1.dp, palette.sheetBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(modifier = Modifier.weight(1f)) {
                            WebPortalInputBox(
                                value = search,
                                onValueChange = { search = it },
                                placeholder = "Search name, code, mobile or PPPoE...",
                                leadingIcon = Icons.Rounded.Search,
                                palette = palette,
                                imeAction = ImeAction.Search,
                                onDone = { loadList(true) }
                            )
                        }
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (hasActiveFacet) palette.btnSkyBg else if (showFacetBar) palette.btnEmeraldBg.copy(alpha = if (palette.isDark) 0.55f else 0.14f) else palette.wellBg,
                            border = BorderStroke(1.dp, if (hasActiveFacet) palette.btnSkyBorder else if (showFacetBar) palette.btnEmeraldBorder else palette.fieldBorder),
                            modifier = Modifier
                                .height(46.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable { showFacetBar = !showFacetBar }
                        ) {
                            Box(modifier = Modifier.padding(horizontal = 12.dp), contentAlignment = Alignment.Center) {
                                Icon(
                                    Icons.Rounded.FilterList,
                                    contentDescription = "Filters",
                                    tint = if (hasActiveFacet) palette.btnSkyText else if (showFacetBar) palette.emeraldText else palette.primaryText,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = palette.btnEmeraldBg,
                            border = if (palette.isDark) BorderStroke(1.dp, palette.btnEmeraldBorder) else null,
                            modifier = Modifier
                                .height(46.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable { loadList(true) }
                        ) {
                            Box(modifier = Modifier.padding(horizontal = 14.dp), contentAlignment = Alignment.Center) {
                                Text("Go", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.btnEmeraldText)
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        CLIENT_FILTERS.forEach { chip ->
                            val selected = selectedFilterKey == chip.key
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = if (selected) palette.btnEmeraldBg else palette.wellBg,
                                border = BorderStroke(1.dp, if (selected) palette.btnEmeraldBorder else palette.fieldBorder),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .clickable { selectedFilterKey = chip.key }
                            ) {
                                Text(
                                    text = chip.label,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (selected) palette.btnEmeraldText else palette.labelText,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }

                    if (showFacetBar) {
                        Spacer(modifier = Modifier.height(9.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            SearchableSelectField(
                                label = "Area",
                                selectedTitle = selectedAreaLabel,
                                placeholder = "All Areas",
                                leadingIcon = Icons.Rounded.LocationOn,
                                options = areaOptions,
                                selectedId = selectedAreaId,
                                palette = palette,
                                modifier = Modifier.weight(1f),
                                compact = true,
                                emptyMessage = "No areas found",
                                onSelect = { selectedAreaId = it.id }
                            )
                            if (showRouterFilter) {
                                SearchableSelectField(
                                    label = "Router",
                                    selectedTitle = selectedRouterLabel,
                                    placeholder = "All Routers",
                                    leadingIcon = Icons.Rounded.Router,
                                    options = routerOptions,
                                    selectedId = selectedRouterId,
                                    palette = palette,
                                    modifier = Modifier.weight(1f),
                                    compact = true,
                                    emptyMessage = "No routers found",
                                    onSelect = { selectedRouterId = it.id }
                                )
                            }
                            if (showResellerFilter) {
                                SearchableSelectField(
                                    label = "Reseller",
                                    selectedTitle = selectedResellerLabel,
                                    placeholder = "All Resellers",
                                    leadingIcon = Icons.Rounded.PersonOutline,
                                    options = resellerOptions,
                                    selectedId = selectedResellerId,
                                    palette = palette,
                                    modifier = Modifier.weight(1f),
                                    compact = true,
                                    emptyMessage = "No resellers found",
                                    onSelect = { selectedResellerId = it.id }
                                )
                            }
                        }
                        if (hasActiveFacet) {
                            Spacer(modifier = Modifier.height(6.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.End
                            ) {
                                Text(
                                    text = "Reset Area / Router / Reseller",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.skyText,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            selectedAreaId = "all"
                                            selectedRouterId = "all"
                                            selectedResellerId = "all"
                                        }
                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }
            }

            if (loading && cachedCustomers.isNotEmpty()) {
                LinearProgressIndicator(
                    modifier = Modifier.fillMaxWidth().height(2.dp),
                    color = palette.emeraldPrimary,
                    trackColor = palette.wellBg
                )
            }

            if (loading && cachedCustomers.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = palette.emeraldPrimary)
                }
            } else if (cachedCustomers.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                    StudioCard(palette = palette) {
                        Text("No clients found", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text("Try clearing the search query or adjusting the dropdown filters.", fontSize = 12.sp, color = palette.mutedText)
                    }
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(
                        start = 14.dp,
                        end = 14.dp,
                        top = 10.dp,
                        bottom = if (selectedIds.isNotEmpty()) 128.dp else 92.dp
                    ),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = if (selectedIds.isNotEmpty()) {
                                    "${selectedIds.size} of ${cachedCustomers.size} loaded clients selected"
                                } else {
                                    "Showing ${cachedCustomers.size} of ${totalCustomers.coerceAtLeast(cachedCustomers.size)} clients"
                                },
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (selectedIds.isNotEmpty()) palette.emeraldText else palette.mutedText
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Surface(
                                    shape = RoundedCornerShape(999.dp),
                                    color = if (allVisibleSelected) palette.emeraldPrimary.copy(alpha = 0.14f) else palette.wellBg,
                                    border = BorderStroke(1.dp, if (allVisibleSelected) palette.emeraldPrimary else palette.fieldBorder),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(999.dp))
                                        .clickable {
                                            selectedIds = if (allVisibleSelected) emptySet()
                                            else cachedCustomers.map { it.customerId }.toSet()
                                        }
                                ) {
                                    Text(
                                        text = if (allVisibleSelected) "Deselect All" else "Select All",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = if (allVisibleSelected) palette.emeraldText else palette.labelText,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                    )
                                }
                                if (selectedIds.isNotEmpty()) {
                                    Surface(
                                        shape = RoundedCornerShape(999.dp),
                                        color = palette.roseText.copy(alpha = 0.1f),
                                        border = BorderStroke(1.dp, palette.roseText.copy(alpha = 0.35f)),
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(999.dp))
                                            .clickable { selectedIds = emptySet() }
                                    ) {
                                        Text(
                                            text = "Clear",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = palette.roseText,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                    items(cachedCustomers, key = { it.customerId }) { item ->
                        val onuRef = remember(item, onuIndex) { store.findOnuRef(item) }
                        val isSelected = item.customerId in selectedIds
                        CustomerListCard(
                            item = item,
                            onuRef = onuRef,
                            selected = isSelected,
                            selectionMode = selectedIds.isNotEmpty(),
                            palette = palette,
                            onToggleSelect = {
                                selectedIds = if (isSelected) selectedIds - item.customerId else selectedIds + item.customerId
                            },
                            onCall = { phone ->
                                runCatching {
                                    context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phone")))
                                }
                            },
                            onClick = {
                                if (selectedIds.isNotEmpty()) {
                                    selectedIds = if (isSelected) selectedIds - item.customerId else selectedIds + item.customerId
                                } else {
                                    val enriched = if (item.rxPower == null && onuRef != null) {
                                        item.copy(
                                            oltName = onuRef.oltName,
                                            ponId = onuRef.ponLabel,
                                            rxPower = onuRef.rxPowerDbm,
                                            onuStatus = onuRef.status
                                        )
                                    } else item
                                    onOpenCustomerDetail(enriched)
                                }
                            }
                        )
                    }
                    if (cachedCustomers.size < totalCustomers) {
                        item {
                            CompactOutlinedButton(
                                text = if (loadingMore) "Loading..." else "Load More Clients",
                                contentColor = palette.emeraldText,
                                borderColor = palette.emeraldPrimary.copy(alpha = 0.4f),
                                enabled = !loadingMore,
                                modifier = Modifier.fillMaxWidth(),
                                onClick = { loadList(resetPage = false) }
                            )
                        }
                    }
                }
            }
        }

        if (selectedIds.isNotEmpty()) {
            val canRenew = me.perm("can_recharge")
            val canSms = me != null && !me.isResellerAgent && me.featureFlags?.smsEnabled == true && me.perm("can_send_sms")
            val canEdit = me.perm("can_edit_customer")
            val canChangeZone = me.perm("can_change_zone") && areas.any { !it.isUnassigned }
            val canTransfer = me?.isLevel0 == true && resellers.isNotEmpty()

            Surface(
                shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp),
                color = palette.sheetBg,
                border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.45f)),
                shadowElevation = 8.dp,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatusPill(text = "${selectedIds.size} Selected", color = palette.emeraldText)
                            Text(
                                text = "Bulk Client Actions",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = palette.primaryText
                            )
                        }
                        CircleIconButton(
                            icon = Icons.Rounded.Close,
                            contentDescription = "Clear Selection",
                            tint = palette.mutedText,
                            palette = palette,
                            size = 30.dp,
                            iconSize = 16.dp,
                            onClick = { selectedIds = emptySet() }
                        )
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        if (canRenew) {
                            BulkActionPill(
                                label = "Renew",
                                icon = Icons.Rounded.Autorenew,
                                tint = palette.emeraldText,
                                palette = palette,
                                onClick = { activeBulkDialog = BulkDialogType.RENEW }
                            )
                        }
                        if (canSms) {
                            BulkActionPill(
                                label = "SMS",
                                icon = Icons.AutoMirrored.Rounded.Send,
                                tint = palette.skyText,
                                palette = palette,
                                onClick = { activeBulkDialog = BulkDialogType.SMS }
                            )
                        }
                        if (canEdit) {
                            BulkActionPill(
                                label = "Suspend",
                                icon = Icons.Rounded.PauseCircleOutline,
                                tint = palette.roseText,
                                palette = palette,
                                onClick = { activeBulkDialog = BulkDialogType.SUSPEND }
                            )
                            BulkActionPill(
                                label = "Restore",
                                icon = Icons.Rounded.PlayCircleOutline,
                                tint = palette.emeraldText,
                                palette = palette,
                                onClick = { activeBulkDialog = BulkDialogType.RESTORE }
                            )
                        }
                        if (canTransfer) {
                            BulkActionPill(
                                label = "Transfer",
                                icon = Icons.Rounded.SwapHoriz,
                                tint = palette.skyText,
                                palette = palette,
                                onClick = { activeBulkDialog = BulkDialogType.TRANSFER }
                            )
                        }
                        if (canChangeZone) {
                            BulkActionPill(
                                label = "Area",
                                icon = Icons.Rounded.LocationOn,
                                tint = palette.skyText,
                                palette = palette,
                                onClick = { activeBulkDialog = BulkDialogType.AREA }
                            )
                        }
                        if (canEdit) {
                            BulkActionPill(
                                label = "Category",
                                icon = Icons.Rounded.Style,
                                tint = palette.amberText,
                                palette = palette,
                                onClick = { activeBulkDialog = BulkDialogType.CATEGORY }
                            )
                        }
                    }
                }
            }
        } else if (me.perm("can_create_customer")) {
            StudioFab(
                palette = palette,
                icon = Icons.Rounded.Add,
                contentDescription = "Add Client",
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(16.dp),
                onClick = onOpenAddClient
            )
        }
    }

    when (activeBulkDialog) {
        BulkDialogType.RENEW -> BulkRenewClientsDialog(
            count = selectedClients.size,
            busy = bulkBusy,
            palette = palette,
            onDismiss = { if (!bulkBusy) activeBulkDialog = null },
            onConfirm = { months, isCreditDue ->
                bulkBusy = true
                scope.launch {
                    when (val res = repository.bulkRenew(selectedClients.map { it.customerId }, months, isCreditDue)) {
                        is ApiResult.Success -> {
                            onShowMessage(res.data)
                            selectedIds = emptySet()
                            activeBulkDialog = null
                            loadList(true)
                        }
                        is ApiResult.Error -> onShowMessage(res.message)
                    }
                    bulkBusy = false
                }
            }
        )

        BulkDialogType.SMS -> BulkSmsClientsDialog(
            clients = selectedClients,
            busy = bulkBusy,
            palette = palette,
            onDismiss = { if (!bulkBusy) activeBulkDialog = null },
            onConfirm = { message ->
                bulkBusy = true
                scope.launch {
                    val recipients = selectedClients.mapNotNull { it.phone?.trim()?.takeIf { p -> p.isNotBlank() } }.distinct()
                    var sent = 0
                    var failed = 0
                    for (phone in recipients) {
                        when (repository.sendSms(phone, message)) {
                            is ApiResult.Success -> sent++
                            is ApiResult.Error -> failed++
                        }
                    }
                    onShowMessage(if (failed == 0) "Sent $sent SMS messages" else "Sent $sent SMS, $failed failed")
                    selectedIds = emptySet()
                    activeBulkDialog = null
                    bulkBusy = false
                }
            }
        )

        BulkDialogType.SUSPEND -> {
            val targets = selectedClients.filter {
                it.status.lowercase() != "suspended" && it.billingStatus.lowercase() != "suspended"
            }
            AlertDialog(
                onDismissRequest = { if (!bulkBusy) activeBulkDialog = null },
                containerColor = palette.sheetBg,
                title = { Text("Suspend Selected Clients", color = palette.primaryText, fontWeight = FontWeight.Bold) },
                text = {
                    Text(
                        text = if (targets.isEmpty()) "All selected clients are already suspended."
                        else "Suspend ${targets.size} active client(s) now? Their PPPoE sessions will be paused.",
                        color = palette.labelText,
                        fontSize = 13.sp
                    )
                },
                confirmButton = {
                    TextButton(
                        enabled = !bulkBusy && targets.isNotEmpty(),
                        onClick = {
                            bulkBusy = true
                            scope.launch {
                                var ok = 0
                                var fail = 0
                                for (c in targets) {
                                    when (repository.toggleSuspend(c.customerId)) {
                                        is ApiResult.Success -> ok++
                                        is ApiResult.Error -> fail++
                                    }
                                }
                                onShowMessage(if (fail == 0) "Suspended $ok clients" else "Suspended $ok clients, $fail failed")
                                selectedIds = emptySet()
                                activeBulkDialog = null
                                bulkBusy = false
                                loadList(true)
                            }
                        }
                    ) {
                        Text(if (bulkBusy) "Working..." else "Suspend (${targets.size})", color = palette.roseText, fontWeight = FontWeight.Bold)
                    }
                },
                dismissButton = {
                    TextButton(enabled = !bulkBusy, onClick = { activeBulkDialog = null }) {
                        Text("Cancel", color = palette.mutedText)
                    }
                }
            )
        }

        BulkDialogType.RESTORE -> {
            val targets = selectedClients.filter {
                it.status.lowercase() == "suspended" || it.billingStatus.lowercase() == "suspended"
            }
            AlertDialog(
                onDismissRequest = { if (!bulkBusy) activeBulkDialog = null },
                containerColor = palette.sheetBg,
                title = { Text("Restore Selected Clients", color = palette.primaryText, fontWeight = FontWeight.Bold) },
                text = {
                    Text(
                        text = if (targets.isEmpty()) "None of the selected clients are currently suspended."
                        else "Restore ${targets.size} suspended client(s) back to active service?",
                        color = palette.labelText,
                        fontSize = 13.sp
                    )
                },
                confirmButton = {
                    TextButton(
                        enabled = !bulkBusy && targets.isNotEmpty(),
                        onClick = {
                            bulkBusy = true
                            scope.launch {
                                var ok = 0
                                var fail = 0
                                for (c in targets) {
                                    when (repository.toggleSuspend(c.customerId)) {
                                        is ApiResult.Success -> ok++
                                        is ApiResult.Error -> fail++
                                    }
                                }
                                onShowMessage(if (fail == 0) "Restored $ok clients" else "Restored $ok clients, $fail failed")
                                selectedIds = emptySet()
                                activeBulkDialog = null
                                bulkBusy = false
                                loadList(true)
                            }
                        }
                    ) {
                        Text(if (bulkBusy) "Working..." else "Restore (${targets.size})", color = palette.emeraldText, fontWeight = FontWeight.Bold)
                    }
                },
                dismissButton = {
                    TextButton(enabled = !bulkBusy, onClick = { activeBulkDialog = null }) {
                        Text("Cancel", color = palette.mutedText)
                    }
                }
            )
        }

        BulkDialogType.TRANSFER -> BulkTransferClientsDialog(
            count = selectedClients.size,
            resellers = resellers,
            busy = bulkBusy,
            palette = palette,
            onDismiss = { if (!bulkBusy) activeBulkDialog = null },
            onConfirm = { targetReseller ->
                val oid = targetReseller.userId.toLongOrNull()
                if (oid == null) {
                    onShowMessage("Invalid reseller account selected")
                    return@BulkTransferClientsDialog
                }
                bulkBusy = true
                scope.launch {
                    var ok = 0
                    var fail = 0
                    for (c in selectedClients) {
                        when (repository.updateCustomer(c.customerId, UpdateCustomerRequest(ownerId = oid))) {
                            is ApiResult.Success -> ok++
                            is ApiResult.Error -> fail++
                        }
                    }
                    onShowMessage(if (fail == 0) "Transferred $ok clients to ${targetReseller.name.ifBlank { targetReseller.username }}" else "Transferred $ok clients, $fail failed")
                    selectedIds = emptySet()
                    activeBulkDialog = null
                    bulkBusy = false
                    loadList(true)
                }
            }
        )

        BulkDialogType.AREA -> BulkAreaClientsDialog(
            count = selectedClients.size,
            areas = areas.filter { !it.isUnassigned },
            busy = bulkBusy,
            palette = palette,
            onDismiss = { if (!bulkBusy) activeBulkDialog = null },
            onConfirm = { area ->
                bulkBusy = true
                scope.launch {
                    var ok = 0
                    var fail = 0
                    for (c in selectedClients) {
                        when (repository.updateCustomer(c.customerId, UpdateCustomerRequest(area = area.name, serviceAreaId = area.id))) {
                            is ApiResult.Success -> ok++
                            is ApiResult.Error -> fail++
                        }
                    }
                    onShowMessage(if (fail == 0) "Updated area for $ok clients" else "Updated $ok clients, $fail failed")
                    selectedIds = emptySet()
                    activeBulkDialog = null
                    bulkBusy = false
                    loadList(true)
                }
            }
        )

        BulkDialogType.CATEGORY -> BulkCategoryClientsDialog(
            count = selectedClients.size,
            busy = bulkBusy,
            palette = palette,
            onDismiss = { if (!bulkBusy) activeBulkDialog = null },
            onConfirm = { category ->
                bulkBusy = true
                scope.launch {
                    var ok = 0
                    var fail = 0
                    for (c in selectedClients) {
                        when (repository.updateCustomer(c.customerId, UpdateCustomerRequest(clientCategory = category))) {
                            is ApiResult.Success -> ok++
                            is ApiResult.Error -> fail++
                        }
                    }
                    onShowMessage(if (fail == 0) "Updated category for $ok clients" else "Updated $ok clients, $fail failed")
                    selectedIds = emptySet()
                    activeBulkDialog = null
                    bulkBusy = false
                    loadList(true)
                }
            }
        )

        null -> Unit
    }
}

@Composable
private fun BulkActionPill(
    label: String,
    icon: ImageVector,
    tint: Color,
    palette: WebPortalPalette,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = tint.copy(alpha = 0.12f),
        border = BorderStroke(1.dp, tint.copy(alpha = 0.32f)),
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            Icon(icon, contentDescription = label, tint = tint, modifier = Modifier.size(15.dp))
            Text(label, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = tint)
        }
    }
}

@Composable
private fun BulkRenewClientsDialog(
    count: Int,
    busy: Boolean,
    palette: WebPortalPalette,
    onDismiss: () -> Unit,
    onConfirm: (months: Int, isCreditDue: Boolean) -> Unit,
) {
    var months by remember { mutableIntStateOf(1) }
    var isCreditDue by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = palette.sheetBg,
        title = { Text("Bulk Renew ($count Clients)", color = palette.primaryText, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Select renewal duration and billing settlement mode:", fontSize = 12.sp, color = palette.mutedText)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(1, 2, 3).forEach { m ->
                        val active = months == m
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (active) palette.btnEmeraldBg else palette.wellBg,
                            border = BorderStroke(1.dp, if (active) palette.btnEmeraldBorder else palette.fieldBorder),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { months = m }
                        ) {
                            Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                                Text("${m}M", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (active) palette.btnEmeraldText else palette.primaryText)
                            }
                        }
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Credit / Mark Due", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        Text("Extend expiry now & keep balance due", fontSize = 11.sp, color = palette.mutedText)
                    }
                    Switch(checked = isCreditDue, onCheckedChange = { isCreditDue = it })
                }
            }
        },
        confirmButton = {
            CompactSolidButton(
                text = if (busy) "Renewing..." else "Renew $count Clients",
                enabled = !busy,
                containerColor = palette.emeraldPrimary,
                onClick = { onConfirm(months, isCreditDue) }
            )
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onDismiss) {
                Text("Cancel", color = palette.mutedText)
            }
        }
    )
}

@Composable
private fun BulkSmsClientsDialog(
    clients: List<CustomerListItem>,
    busy: Boolean,
    palette: WebPortalPalette,
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit,
) {
    val withPhone = remember(clients) { clients.count { !it.phone.isNullOrBlank() } }
    var message by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = palette.sheetBg,
        title = { Text("Bulk SMS ($withPhone / ${clients.size} Clients)", color = palette.primaryText, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "$withPhone selected clients have phone numbers.",
                    fontSize = 12.sp,
                    color = palette.mutedText
                )
                OutlinedTextField(
                    value = message,
                    onValueChange = { message = it },
                    placeholder = { Text("Write SMS message...", color = palette.mutedText) },
                    minLines = 3,
                    maxLines = 5,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = palette.emeraldPrimary,
                        unfocusedBorderColor = palette.fieldBorder,
                        focusedTextColor = palette.primaryText,
                        unfocusedTextColor = palette.primaryText
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            CompactSolidButton(
                text = if (busy) "Sending..." else "Send SMS",
                enabled = !busy && withPhone > 0 && message.isNotBlank(),
                containerColor = palette.emeraldPrimary,
                onClick = { onConfirm(message.trim()) }
            )
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onDismiss) {
                Text("Cancel", color = palette.mutedText)
            }
        }
    )
}

@Composable
private fun BulkTransferClientsDialog(
    count: Int,
    resellers: List<ResellerItem>,
    busy: Boolean,
    palette: WebPortalPalette,
    onDismiss: () -> Unit,
    onConfirm: (ResellerItem) -> Unit,
) {
    var selectedResellerId by remember { mutableStateOf("") }
    val selected = resellers.firstOrNull { it.userId == selectedResellerId }
    val options = remember(resellers) {
        resellers.map {
            SelectOption(
                id = it.userId,
                title = it.name.ifBlank { it.username },
                subtitle = "@${it.username} · ${it.role}"
            )
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = palette.sheetBg,
        title = { Text("Transfer $count Clients", color = palette.primaryText, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Choose target reseller owner for selected clients:", fontSize = 12.sp, color = palette.mutedText)
                SearchableSelectField(
                    label = "Target Reseller",
                    selectedTitle = selected?.let { it.name.ifBlank { it.username } } ?: "",
                    placeholder = "Select Reseller",
                    leadingIcon = Icons.Rounded.PersonOutline,
                    options = options,
                    selectedId = selectedResellerId,
                    palette = palette,
                    onSelect = { selectedResellerId = it.id }
                )
            }
        },
        confirmButton = {
            CompactSolidButton(
                text = if (busy) "Transferring..." else "Transfer",
                enabled = !busy && selected != null,
                containerColor = palette.emeraldPrimary,
                onClick = { selected?.let(onConfirm) }
            )
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onDismiss) {
                Text("Cancel", color = palette.mutedText)
            }
        }
    )
}

@Composable
private fun BulkAreaClientsDialog(
    count: Int,
    areas: List<ServiceAreaItem>,
    busy: Boolean,
    palette: WebPortalPalette,
    onDismiss: () -> Unit,
    onConfirm: (ServiceAreaItem) -> Unit,
) {
    var selectedAreaId by remember { mutableStateOf("") }
    val selected = areas.firstOrNull { it.id == selectedAreaId }
    val options = remember(areas) {
        areas.map { SelectOption(it.id, it.name, "${it.totalUsers} clients") }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = palette.sheetBg,
        title = { Text("Change Area ($count Clients)", color = palette.primaryText, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Assign selected clients to a service area:", fontSize = 12.sp, color = palette.mutedText)
                SearchableSelectField(
                    label = "Service Area",
                    selectedTitle = selected?.name ?: "",
                    placeholder = "Select Service Area",
                    leadingIcon = Icons.Rounded.LocationOn,
                    options = options,
                    selectedId = selectedAreaId,
                    palette = palette,
                    onSelect = { selectedAreaId = it.id }
                )
            }
        },
        confirmButton = {
            CompactSolidButton(
                text = if (busy) "Updating..." else "Update Area",
                enabled = !busy && selected != null,
                containerColor = palette.emeraldPrimary,
                onClick = { selected?.let(onConfirm) }
            )
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onDismiss) {
                Text("Cancel", color = palette.mutedText)
            }
        }
    )
}

@Composable
private fun BulkCategoryClientsDialog(
    count: Int,
    busy: Boolean,
    palette: WebPortalPalette,
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit,
) {
    var selectedCat by remember { mutableStateOf("prepaid") }
    val options = listOf(
        "prepaid" to "Regular (Prepaid)",
        "postpaid" to "Postpaid",
        "vip" to "VIP",
        "free" to "Free",
    )

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = palette.sheetBg,
        title = { Text("Client Category ($count Clients)", color = palette.primaryText, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                options.forEach { (key, label) ->
                    val active = selectedCat == key
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = if (active) palette.emeraldPrimary.copy(alpha = 0.14f) else palette.wellBg,
                        border = BorderStroke(1.dp, if (active) palette.emeraldPrimary else palette.fieldBorder),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { selectedCat = key }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                            if (active) Icon(Icons.Rounded.Check, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
        },
        confirmButton = {
            CompactSolidButton(
                text = if (busy) "Saving..." else "Apply Category",
                enabled = !busy,
                containerColor = palette.emeraldPrimary,
                onClick = { onConfirm(selectedCat) }
            )
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onDismiss) {
                Text("Cancel", color = palette.mutedText)
            }
        }
    )
}

@Composable
private fun CustomerListCard(
    item: CustomerListItem,
    onuRef: OnuQuickRef?,
    selected: Boolean,
    selectionMode: Boolean,
    palette: WebPortalPalette,
    onToggleSelect: () -> Unit,
    onCall: (String) -> Unit,
    onClick: () -> Unit,
) {
    val badgeColor = when (item.billingStatus.lowercase()) {
        "paid" -> palette.emeraldText
        "due", "pending" -> palette.amberText
        "expired", "suspended", "left" -> palette.roseText
        else -> palette.skyText
    }

    StudioCard(palette = palette, onClick = onClick) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Box(
                    modifier = Modifier
                        .size(28.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { onToggleSelect() },
                    contentAlignment = Alignment.Center
                ) {
                    Box(
                        modifier = Modifier
                            .size(20.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .background(if (selected) palette.emeraldPrimary else palette.wellBg)
                            .border(
                                width = 1.5.dp,
                                color = if (selected) palette.emeraldPrimary else if (selectionMode) palette.labelText.copy(alpha = 0.55f) else palette.fieldBorder,
                                shape = RoundedCornerShape(6.dp)
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        if (selected) {
                            Icon(Icons.Rounded.Check, contentDescription = "Selected", tint = Color.White, modifier = Modifier.size(13.dp))
                        }
                    }
                }
                Spacer(modifier = Modifier.width(6.dp))
                Box(
                    modifier = Modifier
                        .size(9.dp)
                        .clip(CircleShape)
                        .background(if (item.onlineStatus) palette.emeraldPrimary else palette.mutedText.copy(alpha = 0.45f))
                )
                Spacer(modifier = Modifier.width(8.dp))
                Column {
                    Text(
                        text = item.fullName.ifBlank { item.username ?: item.customerCode },
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = palette.primaryText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "#${item.customerCode} · ${item.username ?: "No PPPoE"}",
                        fontSize = 11.sp,
                        color = palette.mutedText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                StatusPill(text = item.billingStatus, color = badgeColor)
                if (!item.phone.isNullOrBlank()) {
                    CircleIconButton(
                        icon = Icons.Rounded.Call,
                        contentDescription = "Call",
                        tint = palette.skyText,
                        palette = palette,
                        size = 32.dp,
                        iconSize = 15.dp,
                        onClick = { onCall(item.phone) }
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "${item.packageName} · ${formatBdt(item.packagePrice)}",
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = palette.labelText
            )
            if (item.balanceDue > 0) {
                Text(
                    text = "Due ${formatBdt(item.balanceDue)}",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = palette.roseText
                )
            } else {
                Text(
                    text = "Exp: ${formatDateTimeCompact(item.expiryDate).take(10)}",
                    fontSize = 11.sp,
                    color = palette.mutedText
                )
            }
        }

        if (onuRef != null) {
            val isOnuOn = onuRef.status.equals("online", ignoreCase = true)
            val rx = onuRef.rxPowerDbm
            val laserColor = when {
                !isOnuOn && onuRef.status != "unknown" -> palette.roseText
                rx == 0.0 -> palette.mutedText
                rx < -27.5 -> palette.roseText
                rx < -24.5 -> palette.amberText
                else -> palette.emeraldText
            }
            val laserText = if (rx != 0.0) "${String.format(java.util.Locale.US, "%.2f", rx)} dBm" else onuRef.status.replaceFirstChar { it.uppercase() }

            Spacer(modifier = Modifier.height(7.dp))
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = laserColor.copy(alpha = 0.08f),
                border = BorderStroke(1.dp, laserColor.copy(alpha = 0.25f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        Icon(
                            Icons.Rounded.Sensors,
                            contentDescription = "Laser",
                            tint = laserColor,
                            modifier = Modifier.size(14.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "${onuRef.oltName} · ${onuRef.ponLabel}",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = palette.labelText,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "Laser: $laserText",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = laserColor
                    )
                }
            }
        }
    }
}
