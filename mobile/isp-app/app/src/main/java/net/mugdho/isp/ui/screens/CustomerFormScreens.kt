package net.mugdho.isp.ui.screens

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Looper
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Notes
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Map
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.Wallet
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import net.mugdho.isp.core.model.CustomerDetailPayload
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.NetworkDeviceItem
import net.mugdho.isp.core.model.OnboardCustomerRequest
import net.mugdho.isp.core.model.PackageDropdownItem
import net.mugdho.isp.core.model.PackagePlanItem
import net.mugdho.isp.core.model.ServiceAreaItem
import net.mugdho.isp.core.model.SubAreaItem
import net.mugdho.isp.core.model.UpdateCustomerRequest
import net.mugdho.isp.core.model.perm
import net.mugdho.isp.core.repository.ApiResult
import net.mugdho.isp.core.repository.IspRepository
import net.mugdho.isp.ui.components.CompactOutlinedButton
import net.mugdho.isp.ui.components.Emerald3DPushButton
import net.mugdho.isp.ui.components.PageTopBar
import net.mugdho.isp.ui.components.ReadOnlyFieldBox
import net.mugdho.isp.ui.components.SearchableSelectField
import net.mugdho.isp.ui.components.SelectOption
import net.mugdho.isp.ui.components.StatusPill
import net.mugdho.isp.ui.components.StudioCard
import net.mugdho.isp.ui.components.WebPortalInputBox
import net.mugdho.isp.ui.components.WebPortalPalette
import net.mugdho.isp.ui.components.formatBdt
import java.util.Locale
import java.util.UUID
import kotlin.coroutines.resume

@SuppressLint("MissingPermission")
private suspend fun fetchCurrentLocation(context: Context): Location? {
    val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
    val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!hasFine && !hasCoarse) return null

    val providers = buildList {
        if (hasFine && lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) add(LocationManager.GPS_PROVIDER)
        if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) add(LocationManager.NETWORK_PROVIDER)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && lm.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
            add(LocationManager.FUSED_PROVIDER)
        }
    }

    val bestCached = providers.mapNotNull { p -> runCatching { lm.getLastKnownLocation(p) }.getOrNull() }
        .maxByOrNull { it.time }

    val activeProvider = providers.firstOrNull() ?: return bestCached

    val fresh = withTimeoutOrNull(4500L) {
        suspendCancellableCoroutine<Location?> { cont ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val signal = CancellationSignal()
                cont.invokeOnCancellation { signal.cancel() }
                runCatching {
                    lm.getCurrentLocation(activeProvider, signal, context.mainExecutor) { loc ->
                        if (cont.isActive) cont.resume(loc)
                    }
                }.onFailure {
                    if (cont.isActive) cont.resume(null)
                }
            } else {
                val listener = object : LocationListener {
                    override fun onLocationChanged(location: Location) {
                        lm.removeUpdates(this)
                        if (cont.isActive) cont.resume(location)
                    }
                    @Deprecated("Deprecated in Android")
                    override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) = Unit
                    override fun onProviderEnabled(provider: String) = Unit
                    override fun onProviderDisabled(provider: String) = Unit
                }
                cont.invokeOnCancellation { runCatching { lm.removeUpdates(listener) } }
                runCatching {
                    @Suppress("DEPRECATION")
                    lm.requestSingleUpdate(activeProvider, listener, Looper.getMainLooper())
                }.onFailure {
                    if (cont.isActive) cont.resume(null)
                }
            }
        }
    }
    return fresh ?: bestCached
}

private suspend fun reverseGeocodeAddress(context: Context, lat: Double, lng: Double): String? =
    withContext(Dispatchers.IO) {
        runCatching {
            if (!Geocoder.isPresent()) return@runCatching null
            val geocoder = Geocoder(context, Locale.getDefault())
            @Suppress("DEPRECATION")
            val results = geocoder.getFromLocation(lat, lng, 1)
            val addr = results?.firstOrNull() ?: return@runCatching null
            listOfNotNull(
                addr.subLocality?.takeIf { it.isNotBlank() },
                addr.thoroughfare?.takeIf { it.isNotBlank() },
                addr.locality?.takeIf { it.isNotBlank() },
                addr.subAdminArea?.takeIf { it.isNotBlank() },
            ).distinct().joinToString(", ").takeIf { it.isNotBlank() }
        }.getOrNull()
    }

@Composable
fun CustomerOnboardScreen(
    me: MeResponse?,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onShowMessage: (String) -> Unit,
    onCreated: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var reservedCode by remember { mutableStateOf("") }
    var leaseToken by remember { mutableStateOf("") }
    var createdDone by remember { mutableStateOf(false) }

    var fullName by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var clientCategory by remember { mutableStateOf("prepaid") }

    var latitude by remember { mutableStateOf<Double?>(null) }
    var longitude by remember { mutableStateOf<Double?>(null) }
    var gpsLoading by remember { mutableStateOf(false) }
    var gpsDenied by remember { mutableStateOf(false) }

    var routers by remember { mutableStateOf<List<NetworkDeviceItem>>(emptyList()) }
    var routerPackages by remember { mutableStateOf<List<PackagePlanItem>>(emptyList()) }
    var loadingPackages by remember { mutableStateOf(false) }
    var areas by remember { mutableStateOf<List<ServiceAreaItem>>(emptyList()) }
    var subAreas by remember { mutableStateOf<List<SubAreaItem>>(emptyList()) }

    var selectedRouterId by remember { mutableStateOf(me?.assignedServerId ?: "") }
    var selectedPkgId by remember { mutableStateOf("") }
    var selectedAreaId by remember { mutableStateOf("") }
    var selectedSubAreaId by remember { mutableStateOf("") }
    var loadingMeta by remember { mutableStateOf(true) }
    var submitting by remember { mutableStateOf(false) }

    fun captureGps() {
        scope.launch {
            gpsLoading = true
            val loc = fetchCurrentLocation(context)
            if (loc != null) {
                latitude = loc.latitude
                longitude = loc.longitude
                if (address.isBlank()) {
                    val geo = reverseGeocodeAddress(context, loc.latitude, loc.longitude)
                    if (!geo.isNullOrBlank() && address.isBlank()) {
                        address = geo
                    }
                }
            }
            gpsLoading = false
        }
    }

    val permLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val ok = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        gpsDenied = !ok
        if (ok) captureGps()
    }

    DisposableEffect(Unit) {
        onDispose {
            if (!createdDone && reservedCode.isNotBlank() && leaseToken.isNotBlank()) {
                val c = reservedCode
                val t = leaseToken
                @Suppress("OPT_IN_USAGE")
                GlobalScope.launch {
                    repository.releaseCustomerId(c, t)
                }
            }
        }
    }

    LaunchedEffect(Unit) {
        val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (hasFine || hasCoarse) {
            captureGps()
        } else {
            permLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
        }

        val sessionKey = UUID.randomUUID().toString()
        val resDef = async { repository.reserveCustomerId(sessionKey) }
        val rDef = async {
            if (me?.isLevel0 == true) repository.getNetworkDevicesDropdown()
            else ApiResult.Success(emptyList())
        }
        val aDef = async { repository.getServiceAreas() }
        val saDef = async { repository.getSubAreas() }

        when (val res = resDef.await()) {
            is ApiResult.Success -> {
                reservedCode = res.data.customerCode
                leaseToken = res.data.leaseToken
            }
            is ApiResult.Error -> {
                val fallback = repository.getNextCustomerCode()
                if (fallback is ApiResult.Success) reservedCode = fallback.data
            }
        }

        val devRes = rDef.await()
        if (devRes is ApiResult.Success) {
            routers = devRes.data.filter { !it.resolvedType.equals("olt", ignoreCase = true) }
            if (selectedRouterId.isBlank()) {
                selectedRouterId = routers.firstOrNull()?.id ?: ""
            }
        } else if (!me?.assignedServerId.isNullOrBlank()) {
            selectedRouterId = me?.assignedServerId.orEmpty()
        }

        val areaRes = aDef.await()
        if (areaRes is ApiResult.Success) {
            areas = areaRes.data.filter { !it.isUnassigned }
        }
        val subRes = saDef.await()
        if (subRes is ApiResult.Success) {
            subAreas = subRes.data
        }
        loadingMeta = false
    }

    LaunchedEffect(selectedRouterId) {
        if (selectedRouterId.isBlank()) {
            routerPackages = emptyList()
            selectedPkgId = ""
            return@LaunchedEffect
        }
        loadingPackages = true
        when (val pRes = repository.getPackages(serverId = selectedRouterId, protocol = "pppoe")) {
            is ApiResult.Success -> {
                routerPackages = pRes.data
                if (routerPackages.none { it.id == selectedPkgId }) {
                    selectedPkgId = routerPackages.firstOrNull()?.id ?: ""
                }
            }
            is ApiResult.Error -> {
                routerPackages = emptyList()
                selectedPkgId = ""
            }
        }
        loadingPackages = false
    }

    val routerOptions = remember(routers) {
        routers.map { r ->
            SelectOption(
                id = r.id,
                title = r.displayName,
                subtitle = "${r.vendor.uppercase()} · ${r.resolvedType.uppercase()}",
                badge = r.status.replaceFirstChar { it.uppercase() }
            )
        }
    }

    val packageOptions = remember(routerPackages) {
        routerPackages.map { pkg ->
            SelectOption(
                id = pkg.id,
                title = pkg.name,
                subtitle = "${pkg.downloadMbps}M/${pkg.uploadMbps}M · ${pkg.validityDays}d · ${pkg.serverName}",
                badge = formatBdt(pkg.price)
            )
        }
    }

    val areaOptions = remember(areas) {
        areas.map { a ->
            SelectOption(
                id = a.id,
                title = a.name,
                subtitle = "${a.totalUsers} clients · ${a.activeUsers} active",
            )
        }
    }

    val filteredSubAreas = remember(selectedAreaId, subAreas) {
        if (selectedAreaId.isBlank()) emptyList()
        else subAreas.filter { it.serviceAreaId == selectedAreaId }
    }

    val subAreaOptions = remember(filteredSubAreas) {
        filteredSubAreas.map { sa ->
            SelectOption(
                id = sa.id,
                title = sa.name,
                subtitle = "${sa.totalUsers} clients",
            )
        }
    }

    val selectedRouterTitle = remember(selectedRouterId, routers, me) {
        routers.firstOrNull { it.id == selectedRouterId }?.displayName
            ?: me?.assignedServerName
            ?: ""
    }
    val selectedPkgTitle = remember(selectedPkgId, routerPackages) {
        routerPackages.firstOrNull { it.id == selectedPkgId }?.let { "${it.name} (${formatBdt(it.price)})" } ?: ""
    }
    val selectedAreaObj = remember(selectedAreaId, areas) { areas.firstOrNull { it.id == selectedAreaId } }
    val selectedSubAreaObj = remember(selectedSubAreaId, filteredSubAreas) { filteredSubAreas.firstOrNull { it.id == selectedSubAreaId } }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar(
            title = "Onboard New Client",
            subtitle = "Create client profile & provision PPPoE",
            palette = palette,
            onBack = onBack
        )

        if (loadingMeta) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .imePadding()
                    .verticalScroll(rememberScrollState())
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                // 1. Server-Reserved Customer ID (Read-Only) + Subscriber Info
                StudioCard(palette = palette) {
                    Text("Client Identity & Contact", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(10.dp))
                    ReadOnlyFieldBox(
                        label = "Client ID (Auto-Reserved · Fixed)",
                        value = reservedCode.ifBlank { "Reserving ID..." },
                        leadingIcon = Icons.Rounded.Badge,
                        palette = palette,
                        trailingBadge = if (reservedCode.isNotBlank()) "Locked" else null
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(fullName, { fullName = it }, "Full Name", Icons.Rounded.Person, palette)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(phone, { phone = it }, "Mobile Number (017...)", Icons.Rounded.Phone, palette, keyboardType = KeyboardType.Phone)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(email, { email = it }, "Email (optional)", Icons.Rounded.Email, palette, keyboardType = KeyboardType.Email)
                }

                // 2. Service Area, Sub-Area Dropdowns + Auto Phone GPS Location
                StudioCard(palette = palette) {
                    Text("Zone & Installation Location", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(10.dp))
                    SearchableSelectField(
                        label = "Service Area",
                        selectedTitle = selectedAreaObj?.name ?: "",
                        placeholder = "Select service area (${areas.size})...",
                        leadingIcon = Icons.Rounded.Map,
                        options = areaOptions,
                        selectedId = selectedAreaId,
                        palette = palette,
                        emptyMessage = "No service areas found",
                        onSelect = { opt ->
                            selectedAreaId = opt.id
                            selectedSubAreaId = ""
                        }
                    )
                    if (selectedAreaId.isNotBlank() && filteredSubAreas.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(8.dp))
                        SearchableSelectField(
                            label = "Sub-Area / Zone",
                            selectedTitle = selectedSubAreaObj?.name ?: "",
                            placeholder = "Select sub-area (${filteredSubAreas.size})...",
                            leadingIcon = Icons.Rounded.Layers,
                            options = subAreaOptions,
                            selectedId = selectedSubAreaId,
                            palette = palette,
                            emptyMessage = "No sub-areas in this area",
                            onSelect = { opt -> selectedSubAreaId = opt.id }
                        )
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(address, { address = it }, "Installation Address", Icons.Rounded.Home, palette)
                    Spacer(modifier = Modifier.height(8.dp))
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = palette.wellBg,
                        border = BorderStroke(1.dp, if (latitude != null) palette.emeraldPrimary.copy(alpha = 0.35f) else palette.fieldBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Icon(
                                    Icons.Rounded.GpsFixed,
                                    contentDescription = "GPS",
                                    tint = if (latitude != null) palette.emeraldText else palette.amberText,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Column {
                                    Text(
                                        text = when {
                                            gpsLoading -> "Capturing phone GPS..."
                                            latitude != null && longitude != null ->
                                                "GPS: ${String.format(Locale.US, "%.5f", latitude)}, ${String.format(Locale.US, "%.5f", longitude)}"
                                            gpsDenied -> "Location permission denied"
                                            else -> "GPS coordinates not locked yet"
                                        },
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.primaryText
                                    )
                                    Text(
                                        text = if (latitude != null) "Auto-captured from device" else "Tap to fetch coordinates",
                                        fontSize = 10.sp,
                                        color = palette.mutedText
                                    )
                                }
                            }
                            CompactOutlinedButton(
                                text = if (gpsLoading) "Locating" else "GPS",
                                icon = Icons.Rounded.GpsFixed,
                                contentColor = palette.emeraldText,
                                borderColor = palette.fieldBorder,
                                enabled = !gpsLoading,
                                onClick = {
                                    val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                                    val hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                                    if (hasFine || hasCoarse) captureGps()
                                    else permLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                                }
                            )
                        }
                    }
                }

                // 3. Gateway Router -> Router-filtered Package -> PPPoE Credentials -> VIP/Free
                StudioCard(palette = palette) {
                    Text("Router, Package & PPPoE Access", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(10.dp))

                    if (me?.isLevel0 == true && routerOptions.isNotEmpty()) {
                        SearchableSelectField(
                            label = "Gateway Router",
                            selectedTitle = selectedRouterTitle,
                            placeholder = "Select gateway router...",
                            leadingIcon = Icons.Rounded.Router,
                            options = routerOptions,
                            selectedId = selectedRouterId,
                            palette = palette,
                            emptyMessage = "No routers found",
                            onSelect = { opt ->
                                if (selectedRouterId != opt.id) {
                                    selectedRouterId = opt.id
                                    selectedPkgId = ""
                                }
                            }
                        )
                    } else {
                        ReadOnlyFieldBox(
                            label = "Assigned Gateway Router",
                            value = selectedRouterTitle.ifBlank { "Default Gateway" },
                            leadingIcon = Icons.Rounded.Router,
                            palette = palette,
                            trailingBadge = "Assigned"
                        )
                    }

                    Spacer(modifier = Modifier.height(8.dp))
                    SearchableSelectField(
                        label = "Package Plan",
                        selectedTitle = selectedPkgTitle,
                        placeholder = if (selectedRouterId.isBlank()) "Select a router first" else "Select router package (${routerPackages.size})...",
                        leadingIcon = Icons.Rounded.Speed,
                        options = packageOptions,
                        selectedId = selectedPkgId,
                        palette = palette,
                        enabled = selectedRouterId.isNotBlank(),
                        isLoading = loadingPackages,
                        emptyMessage = "No packages configured for this router",
                        onSelect = { opt -> selectedPkgId = opt.id }
                    )

                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(username, { username = it }, "PPPoE Username (e.g. rahim@zone)", Icons.Rounded.Wifi, palette)
                    Spacer(modifier = Modifier.height(8.dp))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(modifier = Modifier.weight(1f)) {
                            WebPortalInputBox(password, { password = it }, "PPPoE Password", Icons.Rounded.Lock, palette, isPassword = true, imeAction = ImeAction.Done)
                        }
                        CompactOutlinedButton(
                            text = "Auto",
                            icon = Icons.Rounded.AutoFixHigh,
                            contentColor = palette.skyText,
                            borderColor = palette.fieldBorder,
                            onClick = {
                                val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
                                password = (1..8).map { chars.random() }.joinToString("")
                                onShowMessage("Generated strong PPPoE password.")
                            }
                        )
                    }

                    Spacer(modifier = Modifier.height(12.dp))
                    Text("Client Category", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(8.dp))
                    val categories = listOf(
                        Triple("prepaid", "Regular", Icons.Rounded.Wallet),
                        Triple("postpaid", "Postpaid", Icons.Rounded.Badge),
                        Triple("vip", "VIP", Icons.Rounded.Star),
                        Triple("free", "Free", Icons.Rounded.CardGiftcard),
                    )
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        categories.forEach { (catKey, catLabel, catIcon) ->
                            val sel = clientCategory == catKey
                            val (accent, btnBg, btnBorder, btnText) = when (catKey) {
                                "vip" -> listOf(palette.amberText, palette.btnAmberBg, palette.btnAmberBorder, palette.btnAmberText)
                                "free" -> listOf(palette.skyText, palette.btnSkyBg, palette.btnSkyBorder, palette.btnSkyText)
                                else -> listOf(palette.emeraldPrimary, palette.btnEmeraldBg, palette.btnEmeraldBorder, palette.btnEmeraldText)
                            }
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (sel) btnBg else palette.wellBg,
                                border = BorderStroke(1.dp, if (sel) btnBorder else palette.fieldBorder),
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable { clientCategory = catKey }
                            ) {
                                Column(
                                    modifier = Modifier.padding(vertical = 8.dp, horizontal = 4.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(3.dp)
                                ) {
                                    Icon(
                                        imageVector = catIcon,
                                        contentDescription = catLabel,
                                        tint = if (sel) btnText else accent,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Text(
                                        text = catLabel,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = if (sel) btnText else palette.primaryText,
                                        maxLines = 1
                                    )
                                }
                            }
                        }
                    }
                    if (clientCategory == "free" || clientCategory == "vip") {
                        Spacer(modifier = Modifier.height(6.dp))
                        StatusPill(
                            text = if (clientCategory == "free") "Free account: No billing expiry" else "VIP client: Priority support & tracking",
                            color = if (clientCategory == "free") palette.skyText else palette.amberText
                        )
                    }
                }

                Emerald3DPushButton(
                    text = "Create & Provision Client",
                    isLoading = submitting,
                    loadingText = "Provisioning...",
                    palette = palette,
                    onClick = {
                        if (fullName.isBlank() || phone.isBlank() || username.isBlank() || selectedRouterId.isBlank() || selectedPkgId.isBlank()) {
                            onShowMessage("Name, phone, router, package and PPPoE username are required.")
                            return@Emerald3DPushButton
                        }
                        val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
                        val effectivePassword = password.trim().ifBlank { (1..8).map { chars.random() }.joinToString("") }
                        submitting = true
                        scope.launch {
                            val req = OnboardCustomerRequest(
                                customerCode = reservedCode.ifBlank { null },
                                clientName = fullName.trim(),
                                mobileNo = phone.trim(),
                                address = address.trim().ifBlank { "Dhaka" },
                                username = username.trim(),
                                password = effectivePassword,
                                packageId = selectedPkgId,
                                serverId = selectedRouterId,
                                areaId = selectedAreaId.ifBlank { null },
                                area = selectedAreaObj?.name,
                                subAreaId = selectedSubAreaId.ifBlank { null },
                                subArea = selectedSubAreaObj?.name,
                                email = email.trim().ifBlank { null },
                                clientCategory = clientCategory,
                                billingType = if (clientCategory == "postpaid") "postpaid" else "prepaid",
                                latitude = latitude,
                                longitude = longitude,
                            )
                            when (val r = repository.onboardCustomer(req)) {
                                is ApiResult.Success -> {
                                    createdDone = true
                                    onShowMessage(r.data)
                                    onCreated()
                                }
                                is ApiResult.Error -> onShowMessage(r.message)
                            }
                            submitting = false
                        }
                    }
                )
            }
        }
    }
}

@Composable
fun CustomerEditScreen(
    detail: CustomerDetailPayload,
    me: MeResponse?,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    onShowMessage: (String) -> Unit,
    onUpdated: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val canEditGeneral = me.perm("can_edit_customer")
    val canChangePppoeUsername = me.perm("pppoe_change_username")
    var fullName by remember { mutableStateOf(detail.customer.fullName) }
    var phone by remember { mutableStateOf(detail.customer.phone ?: "") }
    var altPhone by remember { mutableStateOf(detail.customer.alternatePhone ?: "") }
    var email by remember { mutableStateOf(detail.customer.email ?: "") }
    var address by remember { mutableStateOf(detail.customer.installationAddress ?: "") }
    var notes by remember { mutableStateOf(detail.customer.internalNotes ?: "") }
    var pppoeUsername by remember { mutableStateOf(detail.network.username) }
    var newPppoePass by remember { mutableStateOf("") }
    var accountStatus by remember { mutableStateOf(detail.customer.status.ifBlank { "active" }) }

    var packages by remember { mutableStateOf<List<PackageDropdownItem>>(emptyList()) }
    var selectedPkgId by remember { mutableStateOf("") }
    var areas by remember { mutableStateOf<List<ServiceAreaItem>>(emptyList()) }
    var subAreas by remember { mutableStateOf<List<SubAreaItem>>(emptyList()) }
    var selectedAreaName by remember { mutableStateOf(detail.customer.area ?: "") }
    var selectedSubAreaName by remember { mutableStateOf(detail.customer.subArea ?: "") }
    var saving by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        val pkgDef = async { repository.getPackagesDropdown() }
        val areaDef = async { repository.getServiceAreas() }
        val subDef = async { repository.getSubAreas() }

        val pkgRes = pkgDef.await()
        if (pkgRes is ApiResult.Success) {
            packages = pkgRes.data
            selectedPkgId = packages.firstOrNull { it.name.equals(detail.service.packageName, true) }?.id ?: ""
        }
        val areaRes = areaDef.await()
        if (areaRes is ApiResult.Success) {
            areas = areaRes.data.filter { !it.isUnassigned }
        }
        val subRes = subDef.await()
        if (subRes is ApiResult.Success) {
            subAreas = subRes.data
        }
    }

    val selectedAreaObj = remember(selectedAreaName, areas) {
        areas.firstOrNull { it.name.equals(selectedAreaName, ignoreCase = true) }
    }
    val filteredSubAreas = remember(selectedAreaObj, subAreas) {
        if (selectedAreaObj == null) emptyList() else subAreas.filter { it.serviceAreaId == selectedAreaObj.id }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        PageTopBar(
            title = "Edit Client",
            subtitle = "#${detail.customer.customerCode} · ${detail.customer.fullName}",
            palette = palette,
            onBack = onBack
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            StudioCard(palette = palette) {
                Text("Profile Information", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                Spacer(modifier = Modifier.height(10.dp))
                if (canEditGeneral) {
                    WebPortalInputBox(fullName, { fullName = it }, "Full Name", Icons.Rounded.Person, palette)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(phone, { phone = it }, "Primary Mobile", Icons.Rounded.Phone, palette, keyboardType = KeyboardType.Phone)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(altPhone, { altPhone = it }, "Alternate Mobile (optional)", Icons.Rounded.Phone, palette, keyboardType = KeyboardType.Phone)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(email, { email = it }, "Email (optional)", Icons.Rounded.Email, palette, keyboardType = KeyboardType.Email)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(address, { address = it }, "Installation Address", Icons.Rounded.Home, palette)
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(notes, { notes = it }, "Internal Notes", Icons.AutoMirrored.Rounded.Notes, palette)
                }

                Spacer(modifier = Modifier.height(8.dp))
                if (canChangePppoeUsername) {
                    WebPortalInputBox(
                        pppoeUsername,
                        { pppoeUsername = it.replace(" ", "") },
                        "PPPoE Secret Username",
                        Icons.Rounded.Router,
                        palette
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        "Renames secret on router & disconnects active session (queued for cron if router is offline).",
                        fontSize = 11.sp,
                        color = palette.mutedText
                    )
                } else {
                    Text("PPPoE Secret Username", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText)
                    Spacer(modifier = Modifier.height(4.dp))
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = palette.wellBg,
                        border = BorderStroke(1.dp, palette.fieldBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(Icons.Rounded.Lock, contentDescription = null, tint = palette.mutedText, modifier = Modifier.size(16.dp))
                            Text(detail.network.username.ifBlank { "—" }, fontSize = 13.sp, color = palette.mutedText)
                        }
                    }
                    Spacer(modifier = Modifier.height(3.dp))
                    Text("Locked to preserve active session binding", fontSize = 11.sp, color = palette.mutedText)
                }

                if (canEditGeneral && me != null && !me.perm("hide_customer_password")) {
                    Spacer(modifier = Modifier.height(8.dp))
                    WebPortalInputBox(newPppoePass, { newPppoePass = it }, "New PPPoE Password (leave blank to keep)", Icons.Rounded.Lock, palette, isPassword = true, imeAction = ImeAction.Done)
                }

                if (canEditGeneral) {
                    Spacer(modifier = Modifier.height(12.dp))
                    Text("Account Status", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.labelText)
                    Spacer(modifier = Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("active" to "Active", "suspended" to "Suspended").forEach { (st, lbl) ->
                            val sel = accountStatus.equals(st, ignoreCase = true)
                            val btnBg = if (st == "active") palette.btnEmeraldBg else palette.btnRoseBg
                            val btnBorder = if (st == "active") palette.btnEmeraldBorder else palette.btnRoseBorder
                            val btnText = if (st == "active") palette.btnEmeraldText else palette.btnRoseText
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (sel) btnBg else palette.wellBg,
                                border = BorderStroke(1.dp, if (sel) btnBorder else palette.fieldBorder),
                                modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).clickable { accountStatus = st }
                            ) {
                                Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                                    Text(lbl, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (sel) btnText else palette.primaryText)
                                }
                            }
                        }
                    }
                }
            }

            if (areas.isNotEmpty() && me.perm("can_change_zone")) {
                StudioCard(palette = palette) {
                    Text("Service Area & Sub-Area", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(8.dp))
                    SearchableSelectField(
                        label = "Service Area",
                        selectedTitle = selectedAreaName,
                        placeholder = "Select service area...",
                        leadingIcon = Icons.Rounded.Map,
                        options = areas.map { SelectOption(it.id, it.name, "${it.totalUsers} clients") },
                        selectedId = selectedAreaObj?.id,
                        palette = palette,
                        onSelect = { opt ->
                            selectedAreaName = opt.title
                            selectedSubAreaName = ""
                        }
                    )
                    if (filteredSubAreas.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(8.dp))
                        SearchableSelectField(
                            label = "Sub-Area / Zone",
                            selectedTitle = selectedSubAreaName,
                            placeholder = "Select sub-area...",
                            leadingIcon = Icons.Rounded.Layers,
                            options = filteredSubAreas.map { SelectOption(it.id, it.name, "${it.totalUsers} clients") },
                            selectedId = filteredSubAreas.firstOrNull { it.name.equals(selectedSubAreaName, true) }?.id,
                            palette = palette,
                            onSelect = { opt -> selectedSubAreaName = opt.title }
                        )
                    }
                }
            }

            if (packages.isNotEmpty() && me.perm("can_change_package")) {
                StudioCard(palette = palette) {
                    Text("Change Bandwidth Package", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Spacer(modifier = Modifier.height(8.dp))
                    SearchableSelectField(
                        label = "Package Plan",
                        selectedTitle = packages.firstOrNull { it.id == selectedPkgId }?.let { "${it.name} (${formatBdt(it.price)})" } ?: "",
                        placeholder = "Select package plan...",
                        leadingIcon = Icons.Rounded.Speed,
                        options = packages.map { SelectOption(it.id, it.name, badge = formatBdt(it.price)) },
                        selectedId = selectedPkgId,
                        palette = palette,
                        onSelect = { opt -> selectedPkgId = opt.id }
                    )
                }
            }

            Emerald3DPushButton(
                text = "Save Client Changes",
                isLoading = saving,
                loadingText = "Saving...",
                palette = palette,
                onClick = {
                    if (canEditGeneral && (fullName.isBlank() || phone.isBlank())) {
                        onShowMessage("Name and mobile number are required.")
                        return@Emerald3DPushButton
                    }
                    val origUsername = detail.network.username.trim()
                    val cleanUsername = pppoeUsername.trim()
                    val usernameChanged = canChangePppoeUsername && cleanUsername != origUsername
                    if (usernameChanged && (cleanUsername.isBlank() || cleanUsername.any { it.isWhitespace() })) {
                        onShowMessage("PPPoE secret username cannot be empty or contain spaces.")
                        return@Emerald3DPushButton
                    }
                    saving = true
                    scope.launch {
                        val areaChanged = me.perm("can_change_zone") && selectedAreaName.isNotBlank() && !selectedAreaName.equals(detail.customer.area ?: "", ignoreCase = true)
                        val subChanged = me.perm("can_change_zone") && selectedSubAreaName != (detail.customer.subArea ?: "")
                        val req = UpdateCustomerRequest(
                            fullName = if (canEditGeneral) fullName.trim() else null,
                            phone = if (canEditGeneral) phone.trim() else null,
                            alternatePhone = if (canEditGeneral) altPhone.trim().ifBlank { null } else null,
                            email = if (canEditGeneral) email.trim().ifBlank { null } else null,
                            installationAddress = if (canEditGeneral) address.trim() else null,
                            internalNotes = if (canEditGeneral) notes.trim().ifBlank { null } else null,
                            username = if (usernameChanged) cleanUsername else null,
                            password = if (canEditGeneral && !me.perm("hide_customer_password")) newPppoePass.trim().ifBlank { null } else null,
                            area = if (areaChanged) selectedAreaName else null,
                            subArea = if (areaChanged || subChanged) selectedSubAreaName.ifBlank { null } else null,
                            serviceAreaId = if (areaChanged) selectedAreaObj?.id else null,
                            status = if (canEditGeneral && !accountStatus.equals(detail.customer.status, ignoreCase = true)) accountStatus else null,
                        )
                        val updRes = repository.updateCustomer(detail.customer.customerId, req)
                        val currentPkgId = packages.firstOrNull { it.name.equals(detail.service.packageName, true) }?.id
                        var pkgErr: String? = null
                        if (updRes is ApiResult.Success && me.perm("can_change_package") && selectedPkgId.isNotBlank() && selectedPkgId != currentPkgId) {
                            val pkgRes = repository.changeCustomerPackage(detail.customer.customerId, selectedPkgId)
                            if (pkgRes is ApiResult.Error) pkgErr = pkgRes.message
                        }
                        when (updRes) {
                            is ApiResult.Success -> {
                                onShowMessage(pkgErr ?: updRes.data)
                                onUpdated()
                            }
                            is ApiResult.Error -> onShowMessage(updRes.message)
                        }
                        saving = false
                    }
                }
            )
        }
    }
}
