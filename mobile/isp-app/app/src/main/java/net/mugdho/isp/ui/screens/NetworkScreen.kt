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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Cable
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.NetworkPing
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sensors
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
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
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.launch
import net.mugdho.isp.core.model.CreateFtthBoxRequest
import net.mugdho.isp.core.model.CreateNetworkDeviceRequest
import net.mugdho.isp.core.model.CustomerListItem
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.perm
import net.mugdho.isp.core.repository.ApiResult
import net.mugdho.isp.core.repository.IspRepository
import net.mugdho.isp.core.state.IspStore
import net.mugdho.isp.ui.components.CircleIconButton
import net.mugdho.isp.ui.components.CompactOutlinedButton
import net.mugdho.isp.ui.components.CompactSolidButton
import net.mugdho.isp.ui.components.Emerald3DPushButton
import net.mugdho.isp.ui.components.SearchableSelectField
import net.mugdho.isp.ui.components.SelectOption
import net.mugdho.isp.ui.components.StatusPill
import net.mugdho.isp.ui.components.StudioCard
import net.mugdho.isp.ui.components.UniformIconBadge
import net.mugdho.isp.ui.components.WebPortalInputBox
import net.mugdho.isp.ui.components.WebPortalPalette
import net.mugdho.isp.ui.components.formatBytesCompact
import net.mugdho.isp.ui.components.formatDateTimeCompact
import net.mugdho.isp.ui.components.formatUptimeCompact

private enum class NetworkSubTab(val label: String) {
    DEVICES("Routers & OLTs"),
    SESSIONS("Active PPPoE"),
    OLT("OLT & ONUs"),
    LOGS("PPPoE Logs"),
    FTTH("FTTH Boxes"),
}

@Composable
fun NetworkScreen(
    me: MeResponse?,
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    onOpenCustomer: (CustomerListItem) -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val devices by store.devices.collectAsState()
    val devicesLoaded by store.devicesLoaded.collectAsState()
    val sessions by store.sessions.collectAsState()
    val sessionsLoaded by store.sessionsLoaded.collectAsState()
    val onuData by store.onus.collectAsState()
    val pppoeLogs by store.pppoeLogs.collectAsState()
    val logMetrics by store.pppoeLogMetrics.collectAsState()
    val logRouters by store.pppoeLogRouters.collectAsState()
    val ftthBoxes by store.ftthBoxes.collectAsState()
    val areas by store.areas.collectAsState()

    val visibleTabs = remember(me) {
        buildList {
            if (me?.isLevel0 == true) {
                add(NetworkSubTab.DEVICES)
                add(NetworkSubTab.SESSIONS)
                if (me.featureFlags?.oltEnabled != false) add(NetworkSubTab.OLT)
                add(NetworkSubTab.LOGS)
                add(NetworkSubTab.FTTH)
            } else if (me.perm("pppoe_manage")) {
                add(NetworkSubTab.SESSIONS)
                add(NetworkSubTab.LOGS)
            }
        }
    }

    var subTab by rememberSaveable {
        mutableStateOf(if (me?.isLevel0 == true) NetworkSubTab.DEVICES else NetworkSubTab.SESSIONS)
    }
    LaunchedEffect(visibleTabs) {
        if (visibleTabs.isNotEmpty() && subTab !in visibleTabs) {
            subTab = visibleTabs.first()
        }
    }
    var selectedOltId by rememberSaveable { mutableStateOf<String?>(null) }
    var selectedRouterId by rememberSaveable { mutableStateOf<String?>(null) }
    var sessionQuery by rememberSaveable { mutableStateOf("") }
    var onuQuery by rememberSaveable { mutableStateOf("") }
    var onuStatusFilter by rememberSaveable { mutableStateOf("all") }
    var selectedPonPort by rememberSaveable { mutableStateOf<Int?>(null) }
    var logQuery by rememberSaveable { mutableStateOf("") }
    var logRouterId by rememberSaveable { mutableStateOf("all") }
    var logEventFilter by rememberSaveable { mutableStateOf("all") }

    var loading by remember { mutableStateOf(!devicesLoaded) }
    var busyDeviceId by remember { mutableStateOf<String?>(null) }
    var showAddDeviceDialog by remember { mutableStateOf(false) }
    var showAddBoxDialog by remember { mutableStateOf(false) }

    val oltDevices = remember(devices) {
        devices.filter {
            it.resolvedType.equals("olt", ignoreCase = true) ||
                it.vendor.lowercase() in setOf("olt", "vsol", "bdcom", "huawei", "zte", "cdata", "btpon", "syrotech")
        }
    }
    val routerDevices = remember(devices) {
        devices.filter { !it.resolvedType.equals("olt", ignoreCase = true) }
    }

    fun loadDevices(showSpinner: Boolean = false) {
        if (showSpinner || !devicesLoaded) loading = true
        scope.launch {
            when (val res = repository.getNetworkDevices()) {
                is ApiResult.Success -> {
                    store.setDevices(res.data)
                    if (selectedOltId == null) {
                        selectedOltId = res.data.firstOrNull {
                            it.resolvedType.equals("olt", ignoreCase = true) ||
                                it.vendor.lowercase() in setOf("olt", "vsol", "bdcom", "huawei", "zte", "cdata", "btpon", "syrotech")
                        }?.id
                    }
                }
                is ApiResult.Error -> onShowMessage(res.message)
            }
            loading = false
        }
    }

    fun loadSessions(serverId: String? = selectedRouterId) {
        loading = !sessionsLoaded && sessions.isEmpty()
        scope.launch {
            when (val res = repository.getActiveSessions(serverId)) {
                is ApiResult.Success -> store.setSessions(res.data)
                is ApiResult.Error -> onShowMessage(res.message)
            }
            loading = false
        }
    }

    fun loadOnus(oltId: String?, pon: Int? = selectedPonPort) {
        if (oltId.isNullOrBlank()) {
            loading = false
            return
        }
        loading = onuData.onus.isEmpty()
        scope.launch {
            when (val res = repository.getOltOnus(oltId, pon)) {
                is ApiResult.Success -> {
                    val oltName = oltDevices.firstOrNull { it.id == oltId }?.displayName
                    store.setOnus(res.data, oltName)
                }
                is ApiResult.Error -> onShowMessage(res.message)
            }
            loading = false
        }
    }

    fun loadLogs(force: Boolean = false) {
        loading = pppoeLogs.isEmpty() || force
        scope.launch {
            when (val res = repository.getPppoeLogs(
                routerId = logRouterId,
                eventType = logEventFilter,
                search = logQuery.ifBlank { null },
                limit = 100,
                force = if (force) 1 else null,
            )) {
                is ApiResult.Success -> store.setPppoeLogsData(res.data)
                is ApiResult.Error -> onShowMessage(res.message)
            }
            loading = false
        }
    }

    fun loadBoxes() {
        loading = ftthBoxes.isEmpty()
        scope.launch {
            if (areas.isEmpty()) {
                val aRes = repository.getServiceAreas()
                if (aRes is ApiResult.Success) store.setAreas(aRes.data)
            }
            when (val res = repository.getFtthBoxes()) {
                is ApiResult.Success -> store.setFtthBoxes(res.data)
                is ApiResult.Error -> onShowMessage(res.message)
            }
            loading = false
        }
    }

    LaunchedEffect(subTab) {
        when (subTab) {
            NetworkSubTab.DEVICES -> loadDevices(false)
            NetworkSubTab.SESSIONS -> loadSessions(selectedRouterId)
            NetworkSubTab.OLT -> {
                if (devices.isEmpty()) loadDevices(false)
                val targetOlt = selectedOltId ?: oltDevices.firstOrNull()?.id
                selectedOltId = targetOlt
                loadOnus(targetOlt, selectedPonPort)
            }
            NetworkSubTab.LOGS -> loadLogs()
            NetworkSubTab.FTTH -> loadBoxes()
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Surface(
            color = palette.sheetBg,
            border = BorderStroke(1.dp, palette.sheetBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                visibleTabs.forEach { tab ->
                    val selected = subTab == tab
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = if (selected) palette.btnEmeraldBg else palette.wellBg,
                        border = BorderStroke(1.dp, if (selected) palette.btnEmeraldBorder else palette.fieldBorder),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable { subTab = tab }
                    ) {
                        Text(
                            text = tab.label,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (selected) palette.btnEmeraldText else palette.labelText,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp)
                        )
                    }
                }
            }
        }

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else {
            when (subTab) {
                NetworkSubTab.DEVICES -> {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        if (me?.isLevel0 == true) {
                            item {
                                CompactSolidButton(
                                    text = "Add MikroTik Router or OLT",
                                    icon = Icons.Rounded.Add,
                                    containerColor = palette.emeraldPrimary,
                                    modifier = Modifier.fillMaxWidth(),
                                    onClick = { showAddDeviceDialog = true }
                                )
                            }
                        }
                        if (devices.isEmpty()) {
                            item {
                                StudioCard(palette = palette) {
                                    Text("No network devices available", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text("Tap above to add a MikroTik router or OLT.", fontSize = 12.sp, color = palette.mutedText)
                                }
                            }
                        } else {
                            items(devices, key = { it.id }) { dev ->
                                val isOnline = dev.pingStatus.equals("online", ignoreCase = true) || dev.status.equals("active", ignoreCase = true)
                                StudioCard(palette = palette) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                            UniformIconBadge(
                                                icon = if (dev.resolvedType.equals("olt", true)) Icons.Rounded.Sensors else Icons.Rounded.Router,
                                                accent = if (isOnline) palette.emeraldText else palette.roseText,
                                            )
                                            Spacer(modifier = Modifier.width(10.dp))
                                            Column {
                                                Text(dev.displayName, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                                Text("${dev.vendor.uppercase()} · ${dev.resolvedType.uppercase()} · #${dev.deviceCode}", fontSize = 11.sp, color = palette.mutedText)
                                            }
                                        }
                                        StatusPill(
                                            text = if (isOnline) "Online" else dev.pingStatus.replaceFirstChar { it.uppercase() },
                                            color = if (isOnline) palette.emeraldText else palette.roseText
                                        )
                                    }

                                    Spacer(modifier = Modifier.height(10.dp))
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text("Sync: ${formatDateTimeCompact(dev.lastSyncAt)}", fontSize = 11.sp, color = palette.mutedText)
                                        CompactOutlinedButton(
                                            text = if (busyDeviceId == dev.id) "Pinging..." else "Ping Now",
                                            icon = Icons.Rounded.NetworkPing,
                                            contentColor = palette.primaryText,
                                            borderColor = palette.fieldBorder,
                                            enabled = busyDeviceId == null,
                                            onClick = {
                                                busyDeviceId = dev.id
                                                scope.launch {
                                                    when (val r = repository.pingNetworkDevice(dev.id)) {
                                                        is ApiResult.Success -> {
                                                            val st = r.data.data?.status ?: "offline"
                                                            val ms = r.data.data?.latencyMs
                                                            val msg = if (st == "online") "Online (${ms ?: 0} ms)" else (r.data.errorMessage ?: "Device unreachable")
                                                            onShowMessage("${dev.displayName}: $msg")
                                                            loadDevices(false)
                                                        }
                                                        is ApiResult.Error -> onShowMessage(r.message)
                                                    }
                                                    busyDeviceId = null
                                                }
                                            }
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                NetworkSubTab.SESSIONS -> {
                    val filteredSessions = remember(sessions, sessionQuery) {
                        val q = sessionQuery.trim()
                        if (q.isEmpty()) sessions
                        else sessions.filter {
                            it.username.contains(q, ignoreCase = true) ||
                                it.ip.contains(q, ignoreCase = true) ||
                                it.callerId.contains(q, ignoreCase = true)
                        }
                    }
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        item {
                            StudioCard(palette = palette) {
                                WebPortalInputBox(
                                    value = sessionQuery,
                                    onValueChange = { sessionQuery = it },
                                    placeholder = "Filter PPPoE username, IP or MAC...",
                                    leadingIcon = Icons.Rounded.Search,
                                    palette = palette,
                                    imeAction = ImeAction.Done
                                )
                                if (routerDevices.size > 1) {
                                    Spacer(modifier = Modifier.height(8.dp))
                                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        val allSel = selectedRouterId == null
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = if (allSel) palette.btnEmeraldBg else palette.wellBg,
                                            border = BorderStroke(1.dp, if (allSel) palette.btnEmeraldBorder else palette.fieldBorder),
                                            modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable {
                                                selectedRouterId = null
                                                loadSessions(null)
                                            }
                                        ) {
                                            Text("All (${sessions.size})", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (allSel) palette.btnEmeraldText else palette.primaryText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                                        }
                                        routerDevices.forEach { rt ->
                                            val sel = selectedRouterId == rt.id
                                            Surface(
                                                shape = RoundedCornerShape(10.dp),
                                                color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                                                border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                                                modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable {
                                                    selectedRouterId = rt.id
                                                    loadSessions(rt.id)
                                                }
                                            ) {
                                                Text(rt.displayName, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.primaryText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        if (filteredSessions.isEmpty()) {
                            item {
                                StudioCard(palette = palette) {
                                    Text("No matching PPPoE sessions", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text("Active router sessions appear here when online.", fontSize = 12.sp, color = palette.mutedText)
                                }
                            }
                        } else {
                            items(filteredSessions) { s ->
                                StudioCard(
                                    palette = palette,
                                    onClick = {
                                        scope.launch {
                                            val res = repository.getCustomers(limit = 5, search = s.username)
                                            if (res is ApiResult.Success) {
                                                val match = res.data.firstOrNull { it.username.equals(s.username, ignoreCase = true) } ?: res.data.firstOrNull()
                                                if (match != null) onOpenCustomer(match)
                                                else onShowMessage("No client profile matched '${s.username}'")
                                            }
                                        }
                                    }
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                            UniformIconBadge(icon = Icons.Rounded.Wifi, accent = palette.emeraldText)
                                            Spacer(modifier = Modifier.width(10.dp))
                                            Column {
                                                Text(s.username, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                                Text("MAC: ${s.callerId.ifBlank { "—" }}", fontSize = 11.sp, color = palette.mutedText)
                                            }
                                        }
                                        Column(horizontalAlignment = Alignment.End) {
                                            StatusPill(text = s.uptime.ifBlank { "Live" }, color = palette.emeraldText)
                                            if (s.ip.isNotBlank()) {
                                                Spacer(modifier = Modifier.height(4.dp))
                                                Text(s.ip, fontSize = 11.sp, color = palette.mutedText)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                NetworkSubTab.OLT -> {
                    val filteredOnus = remember(onuData.onus, onuQuery, onuStatusFilter, selectedPonPort) {
                        val q = onuQuery.trim()
                        onuData.onus.filter { onu ->
                            val isOn = onu.status.equals("online", ignoreCase = true)
                            val statusOk = when (onuStatusFilter) {
                                "online" -> isOn
                                "offline" -> !isOn
                                "low_rx" -> isOn && onu.rxPowerDbm < -26.0
                                else -> true
                            }
                            val ponOk = selectedPonPort == null || onu.ponPort == selectedPonPort
                            val queryOk = q.isEmpty() ||
                                (onu.customer?.customerName?.contains(q, true) == true) ||
                                (onu.pppoe?.contains(q, true) == true) ||
                                onu.macAddress.contains(q, true)
                            statusOk && ponOk && queryOk
                        }
                    }
                    val activeOlt = oltDevices.firstOrNull { it.id == selectedOltId }
                    val ponCount = (activeOlt?.totalPonPorts ?: 8).coerceIn(1, 16)

                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        item {
                            StudioCard(palette = palette) {
                                if (oltDevices.isEmpty()) {
                                    Text("No OLT devices configured", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                } else {
                                    val oltOptions = remember(oltDevices) {
                                        oltDevices.map {
                                            SelectOption(
                                                id = it.id,
                                                title = it.displayName,
                                                subtitle = "${it.managementIp ?: "OLT"} · ${it.vendor.uppercase()} (${it.totalPonPorts} PON)"
                                            )
                                        }
                                    }
                                    val selectedOltObj = oltDevices.firstOrNull { it.id == selectedOltId }

                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        SearchableSelectField(
                                            label = "OLT Device",
                                            selectedTitle = selectedOltObj?.displayName ?: "",
                                            placeholder = "Select OLT",
                                            leadingIcon = Icons.Rounded.Sensors,
                                            options = oltOptions,
                                            selectedId = selectedOltId,
                                            palette = palette,
                                            modifier = Modifier.weight(1f),
                                            compact = true,
                                            emptyMessage = "No OLTs found",
                                            onSelect = { opt ->
                                                selectedOltId = opt.id
                                                selectedPonPort = null
                                                loadOnus(opt.id, null)
                                            }
                                        )
                                        CompactOutlinedButton(
                                            text = "Sync",
                                            icon = Icons.Rounded.Sync,
                                            contentColor = palette.emeraldText,
                                            borderColor = palette.fieldBorder,
                                            enabled = selectedOltId != null && busyDeviceId == null,
                                            onClick = {
                                                val oid = selectedOltId ?: return@CompactOutlinedButton
                                                busyDeviceId = oid
                                                scope.launch {
                                                    when (val r = repository.syncOlt(oid)) {
                                                        is ApiResult.Success -> {
                                                            onShowMessage(r.data)
                                                            loadOnus(oid, selectedPonPort)
                                                        }
                                                        is ApiResult.Error -> onShowMessage(r.message)
                                                    }
                                                    busyDeviceId = null
                                                }
                                            }
                                        )
                                    }

                                    Spacer(modifier = Modifier.height(10.dp))
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text("Total: ${onuData.total}", fontSize = 12.sp, color = palette.labelText)
                                        Text("Online: ${onuData.online}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                                        Text("Offline: ${onuData.offline}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.roseText)
                                    }

                                    Spacer(modifier = Modifier.height(10.dp))
                                    WebPortalInputBox(
                                        value = onuQuery,
                                        onValueChange = { onuQuery = it },
                                        placeholder = "Search ONU MAC, PPPoE or client...",
                                        leadingIcon = Icons.Rounded.Search,
                                        palette = palette,
                                        imeAction = ImeAction.Done
                                    )
                                    Spacer(modifier = Modifier.height(8.dp))
                                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        listOf("all" to "All", "online" to "Online", "offline" to "Offline", "low_rx" to "Weak Rx").forEach { (k, lbl) ->
                                            val sel = onuStatusFilter == k
                                            Surface(
                                                shape = RoundedCornerShape(999.dp),
                                                color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                                                border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                                                modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable { onuStatusFilter = k }
                                            ) {
                                                Text(lbl, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.labelText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp))
                                            }
                                        }
                                    }
                                    Spacer(modifier = Modifier.height(6.dp))
                                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        val allPon = selectedPonPort == null
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = if (allPon) palette.btnSkyBg else palette.wellBg,
                                            border = BorderStroke(1.dp, if (allPon) palette.btnSkyBorder else palette.fieldBorder),
                                            modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { selectedPonPort = null }
                                        ) {
                                            Text("All PON", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (allPon) palette.btnSkyText else palette.labelText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
                                        }
                                        (1..ponCount).forEach { pon ->
                                            val sel = selectedPonPort == pon
                                            Surface(
                                                shape = RoundedCornerShape(8.dp),
                                                color = if (sel) palette.btnSkyBg else palette.wellBg,
                                                border = BorderStroke(1.dp, if (sel) palette.btnSkyBorder else palette.fieldBorder),
                                                modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { selectedPonPort = pon }
                                            ) {
                                                Text("PON $pon", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnSkyText else palette.labelText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        items(filteredOnus, key = { it.onuRecordId }) { onu ->
                            val isOn = onu.status.equals("online", ignoreCase = true)
                            val rxColor = when {
                                !isOn -> palette.roseText
                                onu.rxPowerDbm < -27.5 -> palette.roseText
                                onu.rxPowerDbm < -24.5 -> palette.amberText
                                else -> palette.emeraldText
                            }
                            StudioCard(
                                palette = palette,
                                onClick = onu.customer?.let { cust ->
                                    {
                                        onOpenCustomer(
                                            CustomerListItem(
                                                customerId = cust.customerId,
                                                customerCode = cust.customerCode,
                                                fullName = cust.customerName,
                                                username = cust.username,
                                                onlineStatus = isOn,
                                            )
                                        )
                                    }
                                }
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = onu.customer?.customerName ?: onu.pppoe ?: onu.macAddress,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = palette.primaryText,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            text = "PON ${onu.ponPort} · ONU ${onu.onuId} · ${onu.macAddress}",
                                            fontSize = 11.sp,
                                            color = palette.mutedText
                                        )
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        StatusPill(text = "${onu.rxPowerDbm} dBm", color = rxColor)
                                        Spacer(modifier = Modifier.height(4.dp))
                                        Text(
                                            text = if (isOn) "Online" else "Offline",
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = if (isOn) palette.emeraldText else palette.roseText
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                NetworkSubTab.LOGS -> {
                    val routerFilterOptions = remember(logRouters, routerDevices) {
                        val list = if (logRouters.isNotEmpty()) {
                            logRouters.map {
                                SelectOption(
                                    id = it.networkDeviceId,
                                    title = it.deviceName,
                                    subtitle = it.managementIp
                                )
                            }
                        } else {
                            routerDevices.map {
                                SelectOption(
                                    id = it.id,
                                    title = it.displayName,
                                    subtitle = it.managementIp ?: it.vendor
                                )
                            }
                        }
                        listOf(SelectOption("all", "All Routers", "Combined logs from all MikroTik servers")) + list
                    }
                    val selectedLogRouterTitle = routerFilterOptions.firstOrNull { it.id == logRouterId }?.title ?: "All Routers"

                    val filteredLogs = remember(pppoeLogs, logQuery, logEventFilter, logRouterId) {
                        val q = logQuery.trim()
                        pppoeLogs.filter { item ->
                            val ev = item.resolvedEvent
                            val matchEvent = when (logEventFilter) {
                                "connected" -> ev in setOf("connected", "login", "authenticated")
                                "disconnected" -> ev in setOf("disconnected", "logout")
                                "auth_failed" -> ev in setOf("auth_failed", "failed")
                                else -> true
                            }
                            val matchRouter = logRouterId == "all" || item.routerId == logRouterId
                            val matchQuery = q.isEmpty() ||
                                (item.username?.contains(q, true) == true) ||
                                (item.customer?.fullName?.contains(q, true) == true) ||
                                (item.customer?.customerCode?.contains(q, true) == true) ||
                                (item.resolvedIp?.contains(q, true) == true) ||
                                (item.resolvedMac?.contains(q, true) == true) ||
                                (item.message?.contains(q, true) == true)
                            matchEvent && matchRouter && matchQuery
                        }
                    }

                    val metricConn = logMetrics.connected.takeIf { it > 0 }
                        ?: pppoeLogs.count { it.resolvedEvent in setOf("connected", "login", "authenticated") }
                    val metricDisc = logMetrics.disconnected.takeIf { it > 0 }
                        ?: pppoeLogs.count { it.resolvedEvent in setOf("disconnected", "logout") }
                    val metricFail = logMetrics.authFailed.takeIf { it > 0 }
                        ?: pppoeLogs.count { it.resolvedEvent in setOf("auth_failed", "failed") }

                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        item {
                            StudioCard(palette = palette) {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = palette.emeraldPrimary.copy(alpha = 0.12f),
                                        border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.3f)),
                                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).clickable { logEventFilter = "connected" }
                                    ) {
                                        Column(modifier = Modifier.padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                            Text(metricConn.toString(), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                                            Text("Connected", fontSize = 10.sp, color = palette.mutedText)
                                        }
                                    }
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = palette.amberText.copy(alpha = 0.12f),
                                        border = BorderStroke(1.dp, palette.amberText.copy(alpha = 0.3f)),
                                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).clickable { logEventFilter = "disconnected" }
                                    ) {
                                        Column(modifier = Modifier.padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                            Text(metricDisc.toString(), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.amberText)
                                            Text("Disconnected", fontSize = 10.sp, color = palette.mutedText)
                                        }
                                    }
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = palette.roseText.copy(alpha = 0.12f),
                                        border = BorderStroke(1.dp, palette.roseText.copy(alpha = 0.3f)),
                                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).clickable { logEventFilter = "auth_failed" }
                                    ) {
                                        Column(modifier = Modifier.padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                            Text(metricFail.toString(), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.roseText)
                                            Text("Auth Failed", fontSize = 10.sp, color = palette.mutedText)
                                        }
                                    }
                                }

                                Spacer(modifier = Modifier.height(10.dp))
                                if (routerFilterOptions.size > 1) {
                                    SearchableSelectField(
                                        label = "Router",
                                        selectedTitle = selectedLogRouterTitle,
                                        placeholder = "All Routers",
                                        leadingIcon = Icons.Rounded.Router,
                                        options = routerFilterOptions,
                                        selectedId = logRouterId,
                                        palette = palette,
                                        compact = true,
                                        onSelect = { opt ->
                                            logRouterId = opt.id
                                            loadLogs(force = true)
                                        }
                                    )
                                    Spacer(modifier = Modifier.height(8.dp))
                                }

                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Box(modifier = Modifier.weight(1f)) {
                                        WebPortalInputBox(
                                            value = logQuery,
                                            onValueChange = { logQuery = it },
                                            placeholder = "Search client, PPPoE, IP, MAC...",
                                            leadingIcon = Icons.Rounded.Search,
                                            palette = palette,
                                            imeAction = ImeAction.Search,
                                            onDone = { loadLogs(force = true) }
                                        )
                                    }
                                    CircleIconButton(
                                        icon = Icons.Rounded.Refresh,
                                        contentDescription = "Refresh Logs",
                                        tint = palette.emeraldText,
                                        palette = palette,
                                        size = 42.dp,
                                        iconSize = 18.dp,
                                        onClick = { loadLogs(force = true) }
                                    )
                                }

                                Spacer(modifier = Modifier.height(8.dp))
                                Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    listOf(
                                        "all" to "All Events",
                                        "connected" to "Connected",
                                        "disconnected" to "Disconnected",
                                        "auth_failed" to "Auth Failed",
                                    ).forEach { (k, lbl) ->
                                        val sel = logEventFilter == k
                                        Surface(
                                            shape = RoundedCornerShape(999.dp),
                                            color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                                            border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable { logEventFilter = k }
                                        ) {
                                            Text(lbl, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.labelText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp))
                                        }
                                    }
                                }
                            }
                        }

                        if (filteredLogs.isEmpty()) {
                            item {
                                StudioCard(palette = palette) {
                                    Text("No matching PPPoE logs", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text("Try clearing search or picking another router/event filter.", fontSize = 12.sp, color = palette.mutedText)
                                }
                            }
                        } else {
                            items(filteredLogs, key = { "${it.id}_${it.resolvedTime}_${it.username.orEmpty()}" }) { log ->
                                val ev = log.resolvedEvent
                                val isUp = ev in setOf("connected", "login", "authenticated")
                                val isFail = ev in setOf("auth_failed", "failed")
                                val eventColor = when {
                                    isUp -> palette.emeraldText
                                    isFail -> palette.roseText
                                    else -> palette.amberText
                                }
                                val eventLabel = when {
                                    isUp -> "Connected"
                                    isFail -> "Auth Failed"
                                    ev in setOf("disconnected", "logout") -> "Disconnected"
                                    else -> ev.replaceFirstChar { it.uppercase() }.ifBlank { "Event" }
                                }
                                val macMismatch = !log.registeredMac.isNullOrBlank() &&
                                    !log.detectedMac.isNullOrBlank() &&
                                    !log.registeredMac.equals(log.detectedMac, ignoreCase = true)

                                StudioCard(
                                    palette = palette,
                                    onClick = log.customer?.let { cust ->
                                        {
                                            onOpenCustomer(
                                                CustomerListItem(
                                                    customerId = cust.customerId,
                                                    customerCode = cust.customerCode,
                                                    fullName = cust.fullName,
                                                    phone = cust.phone,
                                                    username = log.username,
                                                    billingStatus = cust.billingStatus ?: "Paid",
                                                    packageName = log.packageInfo ?: "Standard",
                                                    areaName = log.zone,
                                                    serverName = log.resolvedRouter,
                                                    onlineStatus = isUp,
                                                )
                                            )
                                        }
                                    }
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.Top
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                            UniformIconBadge(
                                                icon = if (isFail) Icons.Rounded.Warning else Icons.Rounded.History,
                                                accent = eventColor
                                            )
                                            Spacer(modifier = Modifier.width(10.dp))
                                            Column {
                                                Text(
                                                    text = log.customer?.fullName?.ifBlank { log.username ?: "Unknown" } ?: (log.username ?: "PPPoE Event"),
                                                    fontSize = 13.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = palette.primaryText,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                                Text(
                                                    text = listOfNotNull(
                                                        log.customer?.customerCode?.takeIf { it.isNotBlank() }?.let { "#$it" },
                                                        log.username?.takeIf { it.isNotBlank() },
                                                        log.packageInfo?.takeIf { it.isNotBlank() }
                                                    ).joinToString(" · ").ifBlank { "Unregistered user" },
                                                    fontSize = 11.sp,
                                                    color = palette.mutedText,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                        }
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Column(horizontalAlignment = Alignment.End) {
                                            StatusPill(text = eventLabel, color = eventColor)
                                            if (!log.remarks.isNullOrBlank()) {
                                                Spacer(modifier = Modifier.height(3.dp))
                                                val remarkColor = when {
                                                    log.isExpired -> palette.roseText
                                                    log.remarks.contains("fail", true) -> palette.roseText
                                                    log.remarks.equals("ok", true) -> palette.emeraldText
                                                    else -> palette.amberText
                                                }
                                                StatusPill(text = log.remarks, color = remarkColor)
                                            }
                                        }
                                    }

                                    Spacer(modifier = Modifier.height(8.dp))
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = "IP: ${log.resolvedIp ?: "—"}",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = palette.labelText
                                        )
                                        Text(
                                            text = "MAC: ${log.resolvedMac ?: "—"}",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = if (macMismatch) palette.amberText else palette.labelText
                                        )
                                    }

                                    Spacer(modifier = Modifier.height(4.dp))
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = listOfNotNull(
                                                log.resolvedRouter?.let { "Router: $it" },
                                                log.zone?.takeIf { it.isNotBlank() }?.let { "Area: $it" }
                                            ).joinToString(" · ").ifBlank { "Router: —" },
                                            fontSize = 10.sp,
                                            color = palette.mutedText,
                                            modifier = Modifier.weight(1f),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text(
                                            text = log.resolvedTime,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = palette.mutedText
                                        )
                                    }

                                    if (!log.customer?.ownerName.isNullOrBlank() || macMismatch || (log.sessionTimeSeconds ?: 0L) > 0L) {
                                        Spacer(modifier = Modifier.height(4.dp))
                                        val extras = buildList {
                                            log.customer?.ownerName?.takeIf { it.isNotBlank() }?.let { add("Owner: $it") }
                                            if (macMismatch) add("Reg MAC: ${log.registeredMac}")
                                            log.sessionTimeSeconds?.takeIf { it > 0L }?.let { add("Session: ${formatUptimeCompact(it)}") }
                                            val totalBytes = (log.bytesUploaded ?: 0L) + (log.bytesDownloaded ?: 0L)
                                            if (totalBytes > 0L) add("Traffic: ${formatBytesCompact(totalBytes)}")
                                        }.joinToString(" · ")
                                        Text(extras, fontSize = 10.sp, color = if (macMismatch) palette.amberText else palette.mutedText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }

                                    val reasonOrMsg = log.disconnectReason?.takeIf { it.isNotBlank() }
                                        ?: log.message?.takeIf { it.isNotBlank() }
                                    if (!reasonOrMsg.isNullOrBlank()) {
                                        Spacer(modifier = Modifier.height(5.dp))
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = palette.wellBg,
                                            border = BorderStroke(1.dp, palette.fieldBorder),
                                            modifier = Modifier.fillMaxWidth()
                                        ) {
                                            Text(
                                                text = reasonOrMsg,
                                                fontSize = 10.sp,
                                                color = palette.labelText,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                                maxLines = 2,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                NetworkSubTab.FTTH -> {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        item {
                            CompactSolidButton(
                                text = "Add FTTH Splitter / TJ Box",
                                icon = Icons.Rounded.Add,
                                containerColor = palette.emeraldPrimary,
                                modifier = Modifier.fillMaxWidth(),
                                onClick = { showAddBoxDialog = true }
                            )
                        }
                        if (ftthBoxes.isEmpty()) {
                            item {
                                StudioCard(palette = palette) {
                                    Text("No FTTH boxes registered", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text("Track splitter ports, TJ boxes & locations here.", fontSize = 12.sp, color = palette.mutedText)
                                }
                            }
                        } else {
                            items(ftthBoxes, key = { it.boxId }) { box ->
                                StudioCard(palette = palette) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                            UniformIconBadge(icon = Icons.Rounded.Cable, accent = palette.skyText)
                                            Spacer(modifier = Modifier.width(10.dp))
                                            Column {
                                                Text(box.name, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                                                Text("${box.boxType.uppercase()} · ${box.areaName ?: box.address ?: "General"}", fontSize = 11.sp, color = palette.mutedText)
                                            }
                                        }
                                        StatusPill(text = "${box.usedPorts}/${box.capacity} ports", color = palette.emeraldText)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showAddDeviceDialog) {
        var devName by remember { mutableStateOf("") }
        var devType by remember { mutableStateOf("router") }
        var vendor by remember { mutableStateOf("mikrotik") }
        var mgmtIp by remember { mutableStateOf("") }
        var mgmtPort by remember { mutableStateOf("8728") }
        var apiUser by remember { mutableStateOf("admin") }
        var apiPass by remember { mutableStateOf("") }
        var ponPorts by remember { mutableStateOf("8") }
        var busy by remember { mutableStateOf(false) }

        Dialog(onDismissRequest = { showAddDeviceDialog = false }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Surface(
                shape = RoundedCornerShape(22.dp),
                color = palette.sheetBg,
                border = BorderStroke(1.dp, palette.sheetBorder),
                modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(max = 650.dp)
            ) {
                Column(modifier = Modifier.padding(18.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Add Network Device", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        CircleIconButton(Icons.Rounded.Close, "Close", palette.mutedText, palette, size = 34.dp, iconSize = 16.dp) {
                            showAddDeviceDialog = false
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("router" to "MikroTik Router", "olt" to "EPON / GPON OLT").forEach { (k, lbl) ->
                            val sel = devType == k
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                                border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                                modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).clickable {
                                    devType = k
                                    vendor = if (k == "olt") "vsol" else "mikrotik"
                                    mgmtPort = if (k == "olt") "23" else "8728"
                                }
                            ) {
                                Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                                    Text(lbl, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnEmeraldText else palette.primaryText)
                                }
                            }
                        }
                    }
                    if (devType == "olt") {
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("vsol", "bdcom", "cdata", "btpon", "syrotech", "huawei", "zte").forEach { v ->
                                val sel = vendor == v
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = if (sel) palette.btnSkyBg else palette.wellBg,
                                    border = BorderStroke(1.dp, if (sel) palette.btnSkyBorder else palette.fieldBorder),
                                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { vendor = v }
                                ) {
                                    Text(v.uppercase(), fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnSkyText else palette.primaryText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                                }
                            }
                        }
                    }
                    WebPortalInputBox(devName, { devName = it }, "Device Name (e.g. Core-CCR)", Icons.Rounded.Router, palette)
                    WebPortalInputBox(mgmtIp, { mgmtIp = it }, "Management IP / Host", Icons.Rounded.NetworkPing, palette)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(modifier = Modifier.weight(1f)) {
                            WebPortalInputBox(mgmtPort, { mgmtPort = it }, if (devType == "olt") "Telnet Port" else "API Port", Icons.Rounded.Sensors, palette, keyboardType = KeyboardType.Number)
                        }
                        if (devType == "olt") {
                            Box(modifier = Modifier.weight(1f)) {
                                WebPortalInputBox(ponPorts, { ponPorts = it }, "PON Ports", Icons.Rounded.Cable, palette, keyboardType = KeyboardType.Number)
                            }
                        }
                    }
                    WebPortalInputBox(apiUser, { apiUser = it }, "API / Telnet Username", Icons.Rounded.Person, palette)
                    WebPortalInputBox(apiPass, { apiPass = it }, "API / Telnet Password", Icons.Rounded.Lock, palette, isPassword = true, imeAction = ImeAction.Done)

                    Emerald3DPushButton(
                        text = if (devType == "olt") "Add OLT Device" else "Add MikroTik Router",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            if (devName.isBlank() || mgmtIp.isBlank()) {
                                onShowMessage("Device name and management IP are required.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                val req = CreateNetworkDeviceRequest(
                                    deviceName = devName.trim(),
                                    deviceType = devType,
                                    vendor = vendor,
                                    managementIp = mgmtIp.trim(),
                                    managementPort = mgmtPort.toIntOrNull() ?: if (devType == "olt") 23 else 8728,
                                    apiUsername = apiUser.trim(),
                                    apiPassword = apiPass,
                                    totalPonPorts = ponPorts.toIntOrNull() ?: 8
                                )
                                when (val r = repository.createNetworkDevice(req)) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        showAddDeviceDialog = false
                                        loadDevices(true)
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

    if (showAddBoxDialog) {
        var boxName by remember { mutableStateOf("") }
        var boxCapacity by remember { mutableStateOf("8") }
        var boxAddress by remember { mutableStateOf("") }
        var selectedAreaId by remember { mutableStateOf(areas.firstOrNull { !it.isUnassigned }?.id) }
        var busy by remember { mutableStateOf(false) }

        Dialog(onDismissRequest = { showAddBoxDialog = false }) {
            Surface(shape = RoundedCornerShape(20.dp), color = palette.sheetBg, border = BorderStroke(1.dp, palette.sheetBorder)) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("New FTTH Box / Splitter", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    WebPortalInputBox(boxName, { boxName = it }, "Box Name (e.g. TJ-Box-12)", Icons.Rounded.Cable, palette)
                    WebPortalInputBox(boxCapacity, { boxCapacity = it }, "Port Capacity (e.g. 8, 16)", Icons.Rounded.Sensors, palette, keyboardType = KeyboardType.Number)
                    WebPortalInputBox(boxAddress, { boxAddress = it }, "Pole / Landmark Address", Icons.Rounded.Router, palette, imeAction = ImeAction.Done)
                    if (areas.any { !it.isUnassigned }) {
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            areas.filter { !it.isUnassigned }.forEach { a ->
                                val sel = selectedAreaId == a.id
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = if (sel) palette.btnSkyBg else palette.wellBg,
                                    border = BorderStroke(1.dp, if (sel) palette.btnSkyBorder else palette.fieldBorder),
                                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { selectedAreaId = a.id }
                                ) {
                                    Text(a.name, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = if (sel) palette.btnSkyText else palette.primaryText, modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp))
                                }
                            }
                        }
                    }
                    Emerald3DPushButton(
                        text = "Save Box",
                        isLoading = busy,
                        palette = palette,
                        onClick = {
                            if (boxName.isBlank()) {
                                onShowMessage("Box name is required.")
                                return@Emerald3DPushButton
                            }
                            busy = true
                            scope.launch {
                                val req = CreateFtthBoxRequest(
                                    name = boxName.trim(),
                                    capacity = boxCapacity.toIntOrNull() ?: 8,
                                    address = boxAddress.trim(),
                                    serviceAreaId = selectedAreaId
                                )
                                when (val r = repository.createFtthBox(req)) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        showAddBoxDialog = false
                                        loadBoxes()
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
