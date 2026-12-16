package net.mugdho.isp

import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Assessment
import androidx.compose.material.icons.rounded.Campaign
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.mugdho.isp.core.model.AppConfigResponse
import net.mugdho.isp.core.model.CustomerDetailPayload
import net.mugdho.isp.core.model.CustomerListItem
import net.mugdho.isp.core.model.perm
import net.mugdho.isp.core.repository.ApiResult
import net.mugdho.isp.core.update.InAppUpdater
import net.mugdho.isp.ui.components.CircleIconButton
import net.mugdho.isp.ui.components.StudioTopBar
import net.mugdho.isp.ui.components.WebStudioBackdrop
import net.mugdho.isp.ui.components.webPortalPalette
import net.mugdho.isp.ui.screens.AccountSettingsScreen
import net.mugdho.isp.ui.screens.CustomerDetailScreen
import net.mugdho.isp.ui.screens.CustomerEditScreen
import net.mugdho.isp.ui.screens.CustomerOnboardScreen
import net.mugdho.isp.ui.screens.CustomersScreen
import net.mugdho.isp.ui.screens.DashboardScreen
import net.mugdho.isp.ui.screens.ExpiringAccountsScreen
import net.mugdho.isp.ui.screens.FinanceReportsScreen
import net.mugdho.isp.ui.screens.InvoicesSection
import net.mugdho.isp.ui.screens.LoginScreen
import net.mugdho.isp.ui.screens.MoreScreen
import net.mugdho.isp.ui.screens.MoreSection
import net.mugdho.isp.ui.screens.NetworkScreen
import net.mugdho.isp.ui.screens.OutageSection
import net.mugdho.isp.ui.screens.PackagesScreen
import net.mugdho.isp.ui.screens.ResellersSection
import net.mugdho.isp.ui.screens.SaasNoticesScreen
import net.mugdho.isp.ui.screens.ServiceAreasScreen
import net.mugdho.isp.ui.screens.SmsScreen
import net.mugdho.isp.ui.screens.TicketsScreen
import net.mugdho.isp.ui.theme.MugdhoIspTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val app = application as IspApplication
        setContent {
            val themeMode by app.tokenStore.themeMode.collectAsState()
            val systemDark = isSystemInDarkTheme()
            val isDark = when (themeMode) {
                "dark" -> true
                "light" -> false
                else -> systemDark
            }
            SideEffect {
                enableEdgeToEdge(
                    statusBarStyle = if (isDark) {
                        SystemBarStyle.dark(AndroidColor.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                    },
                    navigationBarStyle = if (isDark) {
                        SystemBarStyle.dark(AndroidColor.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                    }
                )
            }
            MugdhoIspTheme(themePreference = themeMode) {
                MugdhoIspRoot(app = app)
            }
        }
    }
}

private enum class IspTab(val label: String, val icon: ImageVector) {
    HOME("Home", Icons.Rounded.Dashboard),
    CLIENTS("Clients", Icons.Rounded.Group),
    NETWORK("Network", Icons.Rounded.Router),
    REPORTS("Reports", Icons.Rounded.Assessment),
    MORE("More", Icons.Rounded.GridView),
}

private sealed interface FullPageRoute {
    data class CustomerDetail(val customer: CustomerListItem) : FullPageRoute
    data class CustomerEdit(val detail: CustomerDetailPayload, val summary: CustomerListItem) : FullPageRoute
    data object CustomerOnboard : FullPageRoute
    data object Tickets : FullPageRoute
    data class MoreSub(val section: MoreSection) : FullPageRoute
}

@Composable
private fun MugdhoIspRoot(app: IspApplication) {
    val repository = app.repository
    val tokenStore = app.tokenStore
    val store = app.store
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

    val isLoggedIn by tokenStore.isLoggedIn.collectAsState()
    val themePref by tokenStore.themeMode.collectAsState()
    val systemDark = isSystemInDarkTheme()
    val isDark = when (themePref) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }
    val palette = webPortalPalette(isDark)

    val me by store.me.collectAsState()
    val company by store.company.collectAsState()
    val stats by store.stats.collectAsState()
    val charts by store.charts.collectAsState()
    val storeTickets by store.tickets.collectAsState()
    val ticketsLoaded by store.ticketsLoaded.collectAsState()

    val openTicketCount = remember(charts.ticketPending, storeTickets, ticketsLoaded) {
        if (ticketsLoaded) {
            storeTickets.count { it.status.lowercase() in setOf("open", "in_progress", "pending") }
        } else {
            charts.ticketPending
        }
    }

    val visibleTabs = remember(me) {
        buildList {
            add(IspTab.HOME)
            add(IspTab.CLIENTS)
            if (me?.isLevel0 == true || me.perm("pppoe_manage")) {
                add(IspTab.NETWORK)
            }
            if (me?.isLevel0 == true || me.perm("can_view_invoice") || me.perm("can_recharge")) {
                add(IspTab.REPORTS)
            }
            add(IspTab.MORE)
        }
    }

    var activeTab by remember { mutableStateOf(IspTab.HOME) }
    LaunchedEffect(visibleTabs) {
        if (activeTab !in visibleTabs) {
            activeTab = IspTab.HOME
        }
    }
    var customersFilterKey by remember { mutableStateOf("all") }
    var customersAreaId by remember { mutableStateOf<String?>(null) }
    var customersNavToken by remember { mutableStateOf(0) }
    val pageStack = remember { mutableStateListOf<FullPageRoute>() }
    var loadingAll by remember { mutableStateOf(false) }
    val stateHolder = rememberSaveableStateHolder()

    var appConfigState by remember { mutableStateOf<AppConfigResponse?>(null) }
    var optionalUpdateDismissed by remember { mutableStateOf(false) }
    var dismissedGlobalNotice by remember { mutableStateOf<String?>(null) }
    var downloadState by remember { mutableStateOf<InAppUpdater.DownloadState>(InAppUpdater.DownloadState.Idle) }
    var awaitingInstallPerm by remember { mutableStateOf(false) }

    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                val readyState = downloadState as? InAppUpdater.DownloadState.Ready
                if (awaitingInstallPerm && readyState != null && !InAppUpdater.needsInstallPermission(context)) {
                    awaitingInstallPerm = false
                    InAppUpdater.launchInstaller(context, readyState.apkFile)
                }
                scope.launch {
                    val hb = repository.sendHeartbeat()
                    if (hb is ApiResult.Success) {
                        appConfigState = hb.data
                    }
                }
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    fun showMessage(msg: String) {
        scope.launch {
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(msg)
        }
    }

    fun refreshAll() {
        if (!isLoggedIn) return
        scope.launch {
            loadingAll = true
            try {
                val meJob = launch {
                    val meRes = repository.getMe()
                    if (meRes is ApiResult.Success) store.setMe(meRes.data)
                    else if (meRes is ApiResult.Error && meRes.code == 401) {
                        store.clearAll()
                        tokenStore.clearSession()
                    }
                }
                val statsJob = launch {
                    val r = repository.getDashboardStats()
                    if (r is ApiResult.Success) store.setStats(r.data)
                }
                val chartsJob = launch {
                    val r = repository.getDashboardCharts()
                    if (r is ApiResult.Success) store.setCharts(r.data)
                }
                val compJob = launch {
                    val r = repository.getCompanyProfile()
                    if (r is ApiResult.Success) store.setCompany(r.data)
                }
                meJob.join()
                statsJob.join()
                chartsJob.join()
                compJob.join()
            } finally {
                loadingAll = false
            }
        }
    }

    fun checkUpdates(showToastIfLatest: Boolean = false) {
        scope.launch {
            when (val cfg = repository.checkAppConfig()) {
                is ApiResult.Success -> {
                    appConfigState = cfg.data
                    if (showToastIfLatest && !cfg.data.updateAvailable) {
                        showMessage("You are on the latest version (v${BuildConfig.VERSION_NAME}).")
                    } else if (cfg.data.updateAvailable) {
                        optionalUpdateDismissed = false
                    }
                }
                is ApiResult.Error -> {
                    if (showToastIfLatest) showMessage(cfg.message)
                }
            }
        }
    }

    LaunchedEffect(isLoggedIn) {
        checkUpdates(false)
        if (isLoggedIn) {
            if (store.me.value == null) {
                repository.getCachedMe()?.let { store.setMe(it) }
            }
            refreshAll()
        } else {
            store.clearAll()
            pageStack.clear()
        }
    }

    // Periodic heartbeat for active-user telemetry, live force-update & SaaS global notices
    LaunchedEffect(isLoggedIn, appConfigState?.checkIntervalMinutes) {
        val intervalMs = (appConfigState?.checkIntervalMinutes ?: 5).coerceIn(1, 15) * 60_000L
        while (true) {
            delay(intervalMs)
            val hb = repository.sendHeartbeat()
            if (hb is ApiResult.Success) {
                appConfigState = hb.data
                if (hb.data.updateAvailable) {
                    optionalUpdateDismissed = false
                }
            }
        }
    }

    fun toggleTheme() {
        val next = if (isDark) "light" else "dark"
        tokenStore.setThemeMode(next)
    }

    val activeCfg = appConfigState
    if (activeCfg?.maintenanceMode == true) {
        AlertDialog(
            onDismissRequest = {},
            properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false),
            title = { Text("Scheduled Maintenance", fontWeight = FontWeight.Bold) },
            text = { Text(activeCfg.maintenanceMessage.ifBlank { "Service is under maintenance. Please try again shortly." }) },
            confirmButton = {
                TextButton(onClick = { checkUpdates(false) }) { Text("Retry") }
            }
        )
    } else if (activeCfg != null && (activeCfg.forceUpdate || (activeCfg.updateAvailable && !optionalUpdateDismissed))) {
        val isForced = activeCfg.forceUpdate
        AlertDialog(
            onDismissRequest = { if (!isForced) optionalUpdateDismissed = true },
            properties = DialogProperties(dismissOnBackPress = !isForced, dismissOnClickOutside = !isForced),
            title = { Text(activeCfg.updateTitle.ifBlank { "App Update Available" }, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        activeCfg.updateMessage.ifBlank { "A newer version (v${activeCfg.latestVersionName}) is available." },
                        fontSize = 13.sp
                    )
                    when (val ds = downloadState) {
                        is InAppUpdater.DownloadState.Downloading -> {
                            Spacer(modifier = Modifier.height(6.dp))
                            LinearProgressIndicator(progress = { ds.percent / 100f }, modifier = Modifier.fillMaxWidth())
                            Text("Downloading... ${ds.percent}%", fontSize = 11.sp)
                        }
                        is InAppUpdater.DownloadState.Failed -> Text(ds.message, color = palette.roseText, fontSize = 12.sp)
                        else -> Unit
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = downloadState !is InAppUpdater.DownloadState.Downloading,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = palette.btnEmeraldBg,
                        contentColor = palette.btnEmeraldText
                    ),
                    onClick = {
                        val url = activeCfg.downloadUrl
                        if (url.isBlank()) {
                            showMessage("Update download is not published yet.")
                            return@Button
                        }
                        scope.launch {
                            downloadState = InAppUpdater.DownloadState.Downloading(0)
                            val dl = InAppUpdater.downloadApk(context, app.networkModule.rawClient(), url) { pct ->
                                downloadState = InAppUpdater.DownloadState.Downloading(pct)
                            }
                            dl.onSuccess { file ->
                                downloadState = InAppUpdater.DownloadState.Ready(file)
                                if (InAppUpdater.needsInstallPermission(context)) {
                                    awaitingInstallPerm = true
                                    InAppUpdater.openInstallPermissionSettings(context)
                                } else {
                                    InAppUpdater.launchInstaller(context, file)
                                }
                            }.onFailure { err ->
                                downloadState = InAppUpdater.DownloadState.Failed(err.message ?: "Download failed.")
                            }
                        }
                    }
                ) {
                    Text("Update Now")
                }
            },
            dismissButton = if (!isForced) {
                { TextButton(onClick = { optionalUpdateDismissed = true }) { Text("Later") } }
            } else null
        )
    }

    if (!isLoggedIn) {
        Box(modifier = Modifier.fillMaxSize()) {
            LoginScreen(
                repository = repository,
                tokenStore = tokenStore,
                palette = palette,
                isDark = isDark,
                onToggleTheme = ::toggleTheme,
            )
            SnackbarHost(hostState = snackbarHostState)
        }
        return
    }

    BackHandler(enabled = pageStack.isNotEmpty()) {
        if (pageStack.isNotEmpty()) {
            pageStack.removeAt(pageStack.lastIndex)
        }
    }

    val popPage: () -> Unit = {
        if (pageStack.isNotEmpty()) pageStack.removeAt(pageStack.lastIndex)
    }
    val topFullPage = pageStack.lastOrNull()
    val isModalDetailOrForm = topFullPage is FullPageRoute.CustomerDetail ||
        topFullPage is FullPageRoute.CustomerEdit ||
        topFullPage is FullPageRoute.CustomerOnboard

    if (isModalDetailOrForm && topFullPage != null) {
        Scaffold(
            containerColor = Color.Transparent,
            snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
        ) { innerPadding ->
            Box(modifier = Modifier.fillMaxSize()) {
                WebStudioBackdrop(palette = palette)
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(bottom = innerPadding.calculateBottomPadding())
                ) {
                    when (topFullPage) {
                        is FullPageRoute.CustomerDetail -> CustomerDetailScreen(
                            customerSummary = topFullPage.customer,
                            me = me,
                            repository = repository,
                            palette = palette,
                            onBack = popPage,
                            onOpenEdit = { detail ->
                                pageStack.add(FullPageRoute.CustomerEdit(detail, topFullPage.customer))
                            },
                            onShowMessage = ::showMessage,
                            onDataChanged = {
                                refreshAll()
                                scope.launch {
                                    val r = repository.getCustomersPaged(limit = 60)
                                    if (r is ApiResult.Success) store.setCustomers(r.data.data, r.data.meta.total, "all|all|all|")
                                }
                            }
                        )
                        is FullPageRoute.CustomerEdit -> CustomerEditScreen(
                            detail = topFullPage.detail,
                            me = me,
                            repository = repository,
                            palette = palette,
                            onBack = popPage,
                            onShowMessage = ::showMessage,
                            onUpdated = {
                                popPage()
                                refreshAll()
                                scope.launch {
                                    val r = repository.getCustomersPaged(limit = 60)
                                    if (r is ApiResult.Success) store.setCustomers(r.data.data, r.data.meta.total, "all|all|all|")
                                }
                            }
                        )
                        FullPageRoute.CustomerOnboard -> CustomerOnboardScreen(
                            me = me,
                            repository = repository,
                            palette = palette,
                            onBack = popPage,
                            onShowMessage = ::showMessage,
                            onCreated = {
                                pageStack.clear()
                                activeTab = IspTab.CLIENTS
                                refreshAll()
                                scope.launch {
                                    val r = repository.getCustomersPaged(limit = 60)
                                    if (r is ApiResult.Success) store.setCustomers(r.data.data, r.data.meta.total, "all|all|all|")
                                }
                            }
                        )
                        else -> Unit
                    }
                }
            }
        }
        return
    }

    Scaffold(
        containerColor = Color.Transparent,
        snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
        topBar = {
            if (topFullPage == null) {
                val currentMe = me
                StudioTopBar(
                    ispName = company?.companyName?.ifBlank { currentMe?.tenantName ?: "Mugdho ISP" } ?: (currentMe?.tenantName ?: "Mugdho ISP"),
                    roleLabel = currentMe?.roleLabel ?: "Operator",
                    palette = palette,
                    isDark = isDark,
                    isRefreshing = loadingAll,
                    showTicketButton = (currentMe != null && currentMe.featureFlags?.supportTicketsEnabled != false),
                    ticketBadgeCount = openTicketCount,
                    onToggleTheme = ::toggleTheme,
                    onRefresh = ::refreshAll,
                    onOpenTickets = { pageStack.add(FullPageRoute.Tickets) },
                    onSignOut = {
                        scope.launch {
                            repository.logout()
                            store.clearAll()
                        }
                    }
                )
            }
        },
        bottomBar = {
            Surface(
                color = palette.sheetBg,
                border = BorderStroke(1.dp, palette.sheetBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                NavigationBar(containerColor = Color.Transparent) {
                    visibleTabs.forEach { tab ->
                        val selected = topFullPage == null && activeTab == tab
                        NavigationBarItem(
                            selected = selected,
                            onClick = {
                                pageStack.clear()
                                activeTab = tab
                            },
                            icon = { Icon(tab.icon, contentDescription = tab.label, modifier = Modifier.size(22.dp)) },
                            label = { Text(tab.label, fontSize = 11.sp, fontWeight = FontWeight.SemiBold) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = palette.emeraldText,
                                selectedTextColor = palette.emeraldText,
                                unselectedIconColor = palette.mutedText,
                                unselectedTextColor = palette.mutedText,
                                indicatorColor = palette.emeraldPrimary.copy(alpha = 0.14f)
                            )
                        )
                    }
                }
            }
        }
    ) { innerPadding ->
        Box(modifier = Modifier.fillMaxSize()) {
            WebStudioBackdrop(palette = palette)
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .then(
                        if (topFullPage == null) Modifier.padding(innerPadding)
                        else Modifier.padding(bottom = innerPadding.calculateBottomPadding())
                    )
            ) {
                val noticeText = activeCfg?.globalNotice?.trim().orEmpty()
                if (topFullPage == null && noticeText.isNotEmpty() && dismissedGlobalNotice != noticeText) {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = palette.skyText.copy(alpha = if (palette.isDark) 0.14f else 0.09f),
                        border = BorderStroke(1.dp, palette.skyText.copy(alpha = 0.35f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 14.dp, end = 14.dp, top = 10.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .clickable { pageStack.add(FullPageRoute.MoreSub(MoreSection.SAAS_NOTICES)) }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Campaign,
                                contentDescription = "Platform Notice",
                                tint = palette.skyText,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Text(
                                text = noticeText,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.primaryText,
                                modifier = Modifier.weight(1f)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            CircleIconButton(
                                icon = Icons.Rounded.Close,
                                contentDescription = "Dismiss",
                                tint = palette.mutedText,
                                palette = palette,
                                size = 28.dp,
                                iconSize = 14.dp,
                                onClick = { dismissedGlobalNotice = noticeText }
                            )
                        }
                    }
                }

                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    when (topFullPage) {
                        FullPageRoute.Tickets -> TicketsScreen(
                            store = store,
                            repository = repository,
                            palette = palette,
                            onBack = popPage,
                            onOpenCustomer = { cust -> pageStack.add(FullPageRoute.CustomerDetail(cust)) },
                            onShowMessage = ::showMessage
                        )
                        is FullPageRoute.MoreSub -> when (topFullPage.section) {
                            MoreSection.INVOICES -> InvoicesSection(
                                me = me,
                                store = store,
                                repository = repository,
                                palette = palette,
                                onBack = popPage,
                                onOpenCustomer = { cust -> pageStack.add(FullPageRoute.CustomerDetail(cust)) },
                                onShowMessage = ::showMessage,
                                onDataChanged = ::refreshAll
                            )
                            MoreSection.EXPIRING -> ExpiringAccountsScreen(
                                me = me,
                                store = store,
                                repository = repository,
                                palette = palette,
                                onBack = popPage,
                                onOpenCustomer = { cust -> pageStack.add(FullPageRoute.CustomerDetail(cust)) },
                                onShowMessage = ::showMessage,
                                onDataChanged = ::refreshAll
                            )
                            MoreSection.RESELLERS -> ResellersSection(
                                me = me,
                                store = store,
                                repository = repository,
                                palette = palette,
                                onBack = popPage,
                                onShowMessage = ::showMessage
                            )
                            MoreSection.PACKAGES -> PackagesScreen(
                                me = me,
                                store = store,
                                repository = repository,
                                palette = palette,
                                onBack = popPage,
                                onShowMessage = ::showMessage
                            )
                            MoreSection.AREAS -> ServiceAreasScreen(
                                me = me,
                                store = store,
                                repository = repository,
                                palette = palette,
                                onBack = popPage,
                                onOpenAreaCustomers = { area ->
                                    pageStack.clear()
                                    customersFilterKey = "all"
                                    customersAreaId = area.id
                                    customersNavToken++
                                    activeTab = IspTab.CLIENTS
                                },
                                onShowMessage = ::showMessage
                            )
                            MoreSection.SMS -> SmsScreen(
                                store = store,
                                repository = repository,
                                palette = palette,
                                onBack = popPage,
                                onShowMessage = ::showMessage
                            )
                            MoreSection.REPORTS -> FinanceReportsScreen(
                                me = me,
                                store = store,
                                repository = repository,
                                palette = palette,
                                showTopBar = true,
                                onBack = popPage,
                                onShowMessage = ::showMessage
                            )
                            MoreSection.SAAS_NOTICES -> SaasNoticesScreen(
                                store = store,
                                repository = repository,
                                palette = palette,
                                fallbackActiveNotice = activeCfg?.globalNotice ?: "",
                                onBack = popPage,
                                onShowMessage = ::showMessage
                            )
                            MoreSection.OUTAGES -> OutageSection(
                                store = store,
                                repository = repository,
                                palette = palette,
                                onBack = popPage,
                                onShowMessage = ::showMessage
                            )
                            MoreSection.SETTINGS -> AccountSettingsScreen(
                                me = me,
                                company = company,
                                repository = repository,
                                palette = palette,
                                onBack = popPage,
                                onShowMessage = ::showMessage,
                                onDataChanged = ::refreshAll
                            )
                            MoreSection.MENU -> popPage()
                        }
                        else -> stateHolder.SaveableStateProvider(activeTab.name) {
                    when (activeTab) {
                        IspTab.HOME -> DashboardScreen(
                            me = me,
                            stats = stats,
                            charts = charts,
                            palette = palette,
                            onOpenCustomersFilter = { type, status ->
                                customersFilterKey = when {
                                    type == "online" -> "online"
                                    type == "expired" -> "expired"
                                    status == "active" -> "active"
                                    status == "Due" -> "due"
                                    else -> "all"
                                }
                                customersAreaId = null
                                customersNavToken++
                                activeTab = IspTab.CLIENTS
                            },
                            onOpenAddClient = { pageStack.add(FullPageRoute.CustomerOnboard) },
                            onOpenNetwork = { activeTab = IspTab.NETWORK },
                            onOpenTickets = { pageStack.add(FullPageRoute.Tickets) },
                            onOpenDueInvoices = { pageStack.add(FullPageRoute.MoreSub(MoreSection.INVOICES)) },
                            onOpenExpiringAccounts = { pageStack.add(FullPageRoute.MoreSub(MoreSection.EXPIRING)) },
                            onOpenSms = { pageStack.add(FullPageRoute.MoreSub(MoreSection.SMS)) },
                            onOpenOutages = { pageStack.add(FullPageRoute.MoreSub(MoreSection.OUTAGES)) }
                        )
                        IspTab.CLIENTS -> CustomersScreen(
                            me = me,
                            store = store,
                            repository = repository,
                            palette = palette,
                            initialFilterKey = customersFilterKey,
                            initialAreaId = customersAreaId,
                            navToken = customersNavToken,
                            onOpenCustomerDetail = { cust -> pageStack.add(FullPageRoute.CustomerDetail(cust)) },
                            onOpenAddClient = { pageStack.add(FullPageRoute.CustomerOnboard) },
                            onShowMessage = ::showMessage
                        )
                        IspTab.NETWORK -> NetworkScreen(
                            me = me,
                            store = store,
                            repository = repository,
                            palette = palette,
                            onOpenCustomer = { cust -> pageStack.add(FullPageRoute.CustomerDetail(cust)) },
                            onShowMessage = ::showMessage
                        )
                        IspTab.REPORTS -> FinanceReportsScreen(
                            me = me,
                            store = store,
                            repository = repository,
                            palette = palette,
                            showTopBar = false,
                            onBack = {},
                            onShowMessage = ::showMessage
                        )
                        IspTab.MORE -> MoreScreen(
                            me = me,
                            company = company,
                            palette = palette,
                            themePreference = themePref,
                            activeSaasNotice = activeCfg?.globalNotice ?: "",
                            onOpenSection = { sec -> pageStack.add(FullPageRoute.MoreSub(sec)) },
                            onSetTheme = { tokenStore.setThemeMode(it) },
                            onCheckUpdates = { checkUpdates(true) }
                        )
                        }
                    }
                    }
                }
            }
        }
    }
}
