package net.mugdho.merchant

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.PendingActions
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogProperties
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.launch
import net.mugdho.merchant.core.model.AppConfigResponse
import net.mugdho.merchant.core.model.MatchedEventItem
import net.mugdho.merchant.core.model.MerchantDashboardData
import net.mugdho.merchant.core.model.UnmatchedEventItem
import net.mugdho.merchant.core.repository.ApiResult
import net.mugdho.merchant.core.update.InAppUpdater
import net.mugdho.merchant.service.MerchantKeepAliveService
import net.mugdho.merchant.ui.components.StudioTopBar
import net.mugdho.merchant.ui.components.WebStudioBackdrop
import net.mugdho.merchant.ui.components.webPortalPalette
import net.mugdho.merchant.ui.screens.DashboardScreen
import net.mugdho.merchant.ui.screens.HistoryScreen
import net.mugdho.merchant.ui.screens.LoginScreen
import net.mugdho.merchant.ui.screens.SettingsScreen
import net.mugdho.merchant.ui.screens.UnmatchedScreen
import net.mugdho.merchant.ui.theme.MugdhoMerchantTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val app = application as MerchantApplication
        setContent {
            val themeMode by app.tokenStore.themeMode.collectAsState()
            MugdhoMerchantTheme(themePreference = themeMode) {
                MugdhoMerchantRoot(app = app)
            }
        }
    }
}

private enum class MerchantTab(val label: String, val icon: ImageVector) {
    HOME("Home", Icons.Rounded.Dashboard),
    UNMATCHED("Unmatched", Icons.Rounded.PendingActions),
    HISTORY("History", Icons.Rounded.History),
    SETTINGS("Settings", Icons.Rounded.Settings),
}

@Composable
private fun MugdhoMerchantRoot(app: MerchantApplication) {
    val repository = app.repository
    val tokenStore = app.tokenStore
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

    val isLoggedIn by tokenStore.isLoggedIn.collectAsState()
    val themePref by tokenStore.themeMode.collectAsState()
    val pendingOfflineCount by tokenStore.pendingCount.collectAsState()
    val lastDiagnostic by tokenStore.lastDiagnostic.collectAsState()
    val isXiaomiDevice = remember {
        Build.MANUFACTURER.equals("xiaomi", ignoreCase = true) ||
            Build.BRAND.equals("redmi", ignoreCase = true) ||
            Build.BRAND.equals("poco", ignoreCase = true)
    }
    val systemDark = isSystemInDarkTheme()
    val isDark = when (themePref) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }
    val palette = webPortalPalette(isDark)

    var activeTab by remember { mutableStateOf(MerchantTab.HOME) }
    var dashboard by remember { mutableStateOf(MerchantDashboardData()) }
    var unmatchedList by remember { mutableStateOf<List<UnmatchedEventItem>>(emptyList()) }
    var historyList by remember { mutableStateOf<List<MatchedEventItem>>(emptyList()) }
    var loadingAll by remember { mutableStateOf(false) }

    var appConfigState by remember { mutableStateOf<AppConfigResponse?>(null) }
    var optionalUpdateDismissed by remember { mutableStateOf(false) }
    var downloadState by remember { mutableStateOf<InAppUpdater.DownloadState>(InAppUpdater.DownloadState.Idle) }
    var awaitingInstallPerm by remember { mutableStateOf(false) }
    var isForeground by remember { mutableStateOf(true) }

    fun hasSmsPerm(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED

    fun hasNotifPerm(): Boolean =
        NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

    fun hasBatteryExempt(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    var smsGranted by remember { mutableStateOf(hasSmsPerm()) }
    var notifGranted by remember { mutableStateOf(hasNotifPerm()) }
    var batteryExempt by remember { mutableStateOf(hasBatteryExempt()) }

    fun openAppDetailsSettings() {
        runCatching {
            context.startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:${context.packageName}")
                }
            )
        }
    }

    fun openMiuiAutostart() {
        val candidates = listOf(
            Intent().setComponent(ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")),
            Intent("miui.intent.action.OP_AUTO_START").addCategory(Intent.CATEGORY_DEFAULT),
        )
        for (i in candidates) {
            if (runCatching { context.startActivity(i) }.isSuccess) return
        }
        openAppDetailsSettings()
    }

    fun openMiuiPermissions() {
        val candidates = listOf(
            Intent("miui.intent.action.APP_PERM_EDITOR").apply {
                setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity")
                putExtra("extra_pkgname", context.packageName)
            },
            Intent("miui.intent.action.APP_PERM_EDITOR").apply {
                setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.AppPermissionsEditorActivity")
                putExtra("extra_pkgname", context.packageName)
            },
            Intent("miui.intent.action.APP_PERM_EDITOR").apply {
                putExtra("extra_pkgname", context.packageName)
            },
        )
        for (i in candidates) {
            if (runCatching { context.startActivity(i) }.isSuccess) return
        }
        openAppDetailsSettings()
    }

    fun requestBatteryExemption() {
        if (isXiaomiDevice) {
            val miuiBattery = Intent().apply {
                component = ComponentName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity")
                putExtra("package_name", context.packageName)
                putExtra("package_label", "Mugdho Merchant")
            }
            if (runCatching { context.startActivity(miuiBattery) }.isSuccess) return
        }
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val i = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:${context.packageName}")
                }
                context.startActivity(i)
            }
        }.onFailure {
            openAppDetailsSettings()
        }
    }

    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                isForeground = true
                smsGranted = hasSmsPerm()
                notifGranted = hasNotifPerm()
                batteryExempt = hasBatteryExempt()
                val readyState = downloadState as? InAppUpdater.DownloadState.Ready
                if (awaitingInstallPerm && readyState != null && !InAppUpdater.needsInstallPermission(context)) {
                    awaitingInstallPerm = false
                    InAppUpdater.launchInstaller(context, readyState.apkFile)
                }
            } else if (event == Lifecycle.Event.ON_PAUSE || event == Lifecycle.Event.ON_STOP) {
                isForeground = false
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
        if (!tokenStore.hasActiveSession()) return
        loadingAll = true
        scope.launch {
            try {
                app.syncPendingAndInbox()
                val dashRes = repository.getDashboard()
                if (dashRes is ApiResult.Success) dashboard = dashRes.data
                val unmRes = repository.getUnmatched()
                if (unmRes is ApiResult.Success) unmatchedList = unmRes.data
                val histRes = repository.getHistory()
                if (histRes is ApiResult.Success) historyList = histRes.data
            } finally {
                loadingAll = false
            }
        }
    }

    val permsLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) {
        smsGranted = hasSmsPerm()
        if (isLoggedIn) {
            if (tokenStore.isKeepAliveEnabled()) {
                MerchantKeepAliveService.start(context)
            }
            refreshAll()
        }
    }

    fun requestSmsAndNotifPermissions() {
        val perms = buildList {
            add(Manifest.permission.RECEIVE_SMS)
            add(Manifest.permission.READ_SMS)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                add(Manifest.permission.POST_NOTIFICATIONS)
            }
        }.toTypedArray()
        permsLauncher.launch(perms)
    }

    LaunchedEffect(isLoggedIn) {
        if (isLoggedIn) {
            if (tokenStore.isKeepAliveEnabled()) {
                MerchantKeepAliveService.start(context)
            }
            if (!hasSmsPerm() || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)) {
                requestSmsAndNotifPermissions()
            }
        } else {
            MerchantKeepAliveService.stop(context)
            dashboard = MerchantDashboardData()
            unmatchedList = emptyList()
            historyList = emptyList()
            activeTab = MerchantTab.HOME
        }
    }

    LaunchedEffect(Unit) {
        app.liveEvents.collect { msg ->
            showMessage(msg)
            refreshAll()
        }
    }

    LaunchedEffect(isLoggedIn, isForeground) {
        if (!isForeground) return@LaunchedEffect
        val cfgRes = repository.checkAppConfig()
        if (cfgRes is ApiResult.Success) {
            appConfigState = cfgRes.data
        }
        if (isLoggedIn) {
            refreshAll()
        }
    }

    if (!isLoggedIn) {
        LoginScreen(
            repository = repository,
            tokenStore = tokenStore,
            palette = palette,
            isDark = isDark,
            onToggleTheme = { tokenStore.setThemeMode(if (isDark) "light" else "dark") }
        )
    } else {
        Scaffold(
            snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
            containerColor = Color.Transparent,
            topBar = {
                StudioTopBar(
                    ispName = dashboard.ispName,
                    roleLabel = if (dashboard.isAdmin) "ISP Admin" else "Reseller",
                    palette = palette,
                    isDark = isDark,
                    isRefreshing = loadingAll,
                    onToggleTheme = { tokenStore.setThemeMode(if (isDark) "light" else "dark") },
                    onRefresh = { refreshAll() },
                    onSignOut = {
                        scope.launch { repository.logout() }
                    }
                )
            },
            bottomBar = {
                Surface(
                    color = palette.sheetBg,
                    border = BorderStroke(1.dp, palette.sheetBorder),
                ) {
                    NavigationBar(containerColor = palette.sheetBg) {
                        MerchantTab.entries.forEach { tab ->
                            val selected = activeTab == tab
                            NavigationBarItem(
                                selected = selected,
                                onClick = { activeTab = tab },
                                icon = {
                                    if (tab == MerchantTab.UNMATCHED && dashboard.unmatchedCount > 0) {
                                        BadgedBox(badge = { Badge { Text("${dashboard.unmatchedCount}") } }) {
                                            Icon(tab.icon, contentDescription = tab.label)
                                        }
                                    } else {
                                        Icon(tab.icon, contentDescription = tab.label)
                                    }
                                },
                                label = { Text(tab.label, fontSize = 11.sp, fontWeight = FontWeight.SemiBold) },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = palette.emeraldText,
                                    selectedTextColor = palette.emeraldText,
                                    indicatorColor = palette.emeraldPrimary.copy(alpha = 0.14f),
                                    unselectedIconColor = palette.mutedText,
                                    unselectedTextColor = palette.mutedText,
                                )
                            )
                        }
                    }
                }
            }
        ) { innerPadding ->
            Box(modifier = Modifier.fillMaxSize()) {
                WebStudioBackdrop(palette = palette)
                Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
                    when (activeTab) {
                        MerchantTab.HOME -> DashboardScreen(
                            data = dashboard,
                            pendingOfflineCount = pendingOfflineCount,
                            lastDiagnostic = lastDiagnostic,
                            isXiaomiDevice = isXiaomiDevice,
                            smsPermissionGranted = smsGranted,
                            notifPermissionGranted = notifGranted,
                            batteryOptimizationIgnored = batteryExempt,
                            repository = repository,
                            tokenStore = tokenStore,
                            palette = palette,
                            onRequestSmsPermission = { requestSmsAndNotifPermissions() },
                            onOpenNotificationSettings = {
                                context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                            },
                            onRequestBatteryOptimization = { requestBatteryExemption() },
                            onOpenMiuiAutostart = { openMiuiAutostart() },
                            onOpenMiuiPermissions = { openMiuiPermissions() },
                            onScanInboxNow = {
                                scope.launch {
                                    loadingAll = true
                                    try {
                                        app.syncPendingAndInbox()
                                        val dashRes = repository.getDashboard()
                                        if (dashRes is ApiResult.Success) dashboard = dashRes.data
                                        val unmRes = repository.getUnmatched()
                                        if (unmRes is ApiResult.Success) unmatchedList = unmRes.data
                                        val histRes = repository.getHistory()
                                        if (histRes is ApiResult.Success) historyList = histRes.data
                                        showMessage(tokenStore.lastDiagnostic.value.ifBlank { "SMS scan complete." })
                                    } finally {
                                        loadingAll = false
                                    }
                                }
                            },
                            onNavigateToUnmatched = { activeTab = MerchantTab.UNMATCHED },
                            onRefreshAll = { refreshAll() },
                            onShowMessage = { showMessage(it) },
                        )
                        MerchantTab.UNMATCHED -> UnmatchedScreen(
                            items = unmatchedList,
                            isLoading = loadingAll,
                            repository = repository,
                            palette = palette,
                            onRefresh = { refreshAll() },
                            onShowMessage = { showMessage(it) },
                        )
                        MerchantTab.HISTORY -> HistoryScreen(
                            items = historyList,
                            isLoading = loadingAll,
                            palette = palette,
                        )
                        MerchantTab.SETTINGS -> SettingsScreen(
                            tokenStore = tokenStore,
                            themePreference = themePref,
                            smsPermissionGranted = smsGranted,
                            notifPermissionGranted = notifGranted,
                            batteryOptimizationIgnored = batteryExempt,
                            palette = palette,
                            onRequestSmsPermission = { requestSmsAndNotifPermissions() },
                            onOpenNotificationSettings = {
                                context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                            },
                            onToggleKeepAlive = { enabled ->
                                if (enabled) MerchantKeepAliveService.start(context) else MerchantKeepAliveService.stop(context)
                            },
                            onRequestBatteryOptimization = { requestBatteryExemption() },
                            onOpenAppSettings = { openAppDetailsSettings() },
                            onOpenMiuiAutostart = { openMiuiAutostart() },
                            onOpenMiuiPermissions = { openMiuiPermissions() },
                            onCheckUpdate = {
                                scope.launch {
                                    when (val r = repository.checkAppConfig()) {
                                        is ApiResult.Success -> {
                                            appConfigState = r.data
                                            downloadState = InAppUpdater.DownloadState.Idle
                                            if (r.data.updateAvailable || r.data.forceUpdate) {
                                                optionalUpdateDismissed = false
                                            } else {
                                                showMessage("You are already on the latest version (v${BuildConfig.VERSION_NAME}).")
                                            }
                                        }
                                        is ApiResult.Error -> showMessage(r.message)
                                    }
                                }
                            },
                            onSignOut = {
                                MerchantKeepAliveService.stop(context)
                                scope.launch { repository.logout() }
                            },
                        )
                    }
                }
            }
        }
    }

    val cfg = appConfigState
    if (cfg != null && cfg.maintenanceMode) {
        AlertDialog(
            onDismissRequest = {},
            properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false),
            containerColor = palette.sheetBg,
            titleContentColor = palette.primaryText,
            textContentColor = palette.labelText,
            title = { Text("Scheduled Maintenance", fontSize = 18.sp, fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    cfg.maintenanceMessage.ifBlank { "The app is temporarily unavailable during maintenance." },
                    fontSize = 14.sp
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val r = repository.checkAppConfig()
                            if (r is ApiResult.Success) appConfigState = r.data
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = palette.emeraldPrimary, contentColor = Color.White)
                ) { Text("Check Again") }
            }
        )
    } else if (cfg != null && (cfg.forceUpdate || (cfg.updateAvailable && !optionalUpdateDismissed))) {
        val isForced = cfg.forceUpdate
        val dlState = downloadState
        val isDownloading = dlState is InAppUpdater.DownloadState.Downloading
        val url = cfg.downloadUrl.ifBlank { "${tokenStore.getApiBaseUrl()}apps/download/merchant_app" }

        fun installReadyApk(file: java.io.File) {
            if (InAppUpdater.needsInstallPermission(context)) {
                awaitingInstallPerm = true
                showMessage("Allow 'Install unknown apps' for Mugdho Merchant to complete update.")
                InAppUpdater.openInstallPermissionSettings(context)
            } else if (!InAppUpdater.launchInstaller(context, file)) {
                downloadState = InAppUpdater.DownloadState.Failed("Unable to launch Android package installer.")
            }
        }

        AlertDialog(
            onDismissRequest = { if (!isForced && !isDownloading) optionalUpdateDismissed = true },
            properties = DialogProperties(dismissOnBackPress = !isForced && !isDownloading, dismissOnClickOutside = !isForced && !isDownloading),
            containerColor = palette.sheetBg,
            titleContentColor = palette.primaryText,
            textContentColor = palette.labelText,
            title = {
                Text(
                    cfg.updateTitle.ifBlank { if (isForced) "Update Required" else "Update Available" },
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        cfg.updateMessage.ifBlank {
                            if (isForced) "Please update the Merchant App to the latest version to continue."
                            else "A new version of the Merchant App is available."
                        },
                        fontSize = 14.sp
                    )
                    Text(
                        "Current: v${BuildConfig.VERSION_NAME} (#${BuildConfig.VERSION_CODE}) -> Latest: v${cfg.latestVersionName} (#${cfg.latestVersionCode})",
                        fontSize = 12.sp,
                        color = palette.mutedText
                    )
                    when (dlState) {
                        is InAppUpdater.DownloadState.Downloading -> {
                            Spacer(modifier = Modifier.height(4.dp))
                            if (dlState.percent > 0) {
                                LinearProgressIndicator(
                                    progress = { dlState.percent / 100f },
                                    color = palette.emeraldPrimary,
                                    trackColor = palette.wellBg,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Text(
                                    "Downloading update inside app... ${dlState.percent}%",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.emeraldText
                                )
                            } else {
                                LinearProgressIndicator(
                                    color = palette.emeraldPrimary,
                                    trackColor = palette.wellBg,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Text(
                                    "Connecting and downloading update...",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.emeraldText
                                )
                            }
                        }
                        is InAppUpdater.DownloadState.Ready -> {
                            Text(
                                "Update package ready. Tap Install Update to apply.",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.emeraldText
                            )
                        }
                        is InAppUpdater.DownloadState.Failed -> {
                            Text(
                                dlState.message,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                color = palette.roseText
                            )
                        }
                        InAppUpdater.DownloadState.Idle -> Unit
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !isDownloading,
                    onClick = {
                        if (dlState is InAppUpdater.DownloadState.Ready) {
                            installReadyApk(dlState.apkFile)
                        } else {
                            downloadState = InAppUpdater.DownloadState.Downloading(0)
                            scope.launch {
                                val res = InAppUpdater.downloadApk(
                                    context = context,
                                    client = app.networkModule.downloadClient(),
                                    url = url,
                                    onProgress = { pct ->
                                        downloadState = InAppUpdater.DownloadState.Downloading(pct)
                                    }
                                )
                                res.onSuccess { apkFile ->
                                    downloadState = InAppUpdater.DownloadState.Ready(apkFile)
                                    installReadyApk(apkFile)
                                }.onFailure { err ->
                                    downloadState = InAppUpdater.DownloadState.Failed(
                                        err.message ?: "Unable to download update."
                                    )
                                }
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = palette.emeraldPrimary, contentColor = Color.White)
                ) {
                    Text(
                        when (dlState) {
                            is InAppUpdater.DownloadState.Downloading -> "Downloading..."
                            is InAppUpdater.DownloadState.Ready -> "Install Update"
                            is InAppUpdater.DownloadState.Failed -> "Retry Update"
                            InAppUpdater.DownloadState.Idle -> "Update Now"
                        }
                    )
                }
            },
            dismissButton = {
                if (!isForced && !isDownloading) {
                    TextButton(onClick = { optionalUpdateDismissed = true }) {
                        Text("Later", color = palette.mutedText)
                    }
                }
            }
        )
    }
}
