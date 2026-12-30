package net.mugdho.customer

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PersistableBundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.PersonOutline
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.ui.window.DialogProperties
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import net.mugdho.customer.BuildConfig
import net.mugdho.customer.core.model.AppConfigResponse
import net.mugdho.customer.core.model.CustomerDashboardData
import net.mugdho.customer.core.model.LiveTrafficData
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository
import net.mugdho.customer.core.storage.TokenStore
import net.mugdho.customer.ui.components.Emerald3DPushButton
import net.mugdho.customer.ui.components.StudioPortalTopBar
import net.mugdho.customer.ui.components.StudioProfileMenuSheet
import net.mugdho.customer.ui.components.WebPortalInputBox
import net.mugdho.customer.ui.components.WebPortalPalette
import net.mugdho.customer.ui.components.WebStudioBackdrop
import net.mugdho.customer.ui.components.webPortalPalette
import net.mugdho.customer.ui.screens.DashboardScreen
import net.mugdho.customer.ui.screens.HistoryScreen
import net.mugdho.customer.ui.screens.LoginScreen
import net.mugdho.customer.ui.screens.PayBillScreen
import net.mugdho.customer.ui.screens.PaymentWebViewScreen
import net.mugdho.customer.ui.screens.QuickPayResultState
import net.mugdho.customer.ui.screens.QuickPayScreen
import net.mugdho.customer.ui.screens.SupportScreen
import net.mugdho.customer.ui.screens.UsageScreen
import net.mugdho.customer.ui.theme.MugdhoCustomerTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val app = application as CustomerApplication
        setContent {
            val themeMode by app.tokenStore.themeMode.collectAsState()
            MugdhoCustomerTheme(themePreference = themeMode) {
                MugdhoCustomerApp(
                    repository = app.repository,
                    tokenStore = app.tokenStore,
                    onDialNumber = { phone ->
                        val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phone"))
                        startActivity(intent)
                    }
                )
            }
        }
    }
}

private enum class PortalTab(val label: String, val icon: ImageVector) {
    HOME("Home", Icons.Rounded.Dashboard),
    PAY_BILL("Pay Bill", Icons.Rounded.CreditCard),
    HISTORY("History", Icons.Rounded.Description),
    TICKET("Ticket", Icons.Rounded.ConfirmationNumber),
    REPORT("Report", Icons.Rounded.BarChart),
}

private data class CheckoutPayload(
    val url: String,
    val paymentId: String?,
    val title: String,
    val isAuthenticatedFlow: Boolean,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MugdhoCustomerApp(
    repository: MugdhoRepository,
    tokenStore: TokenStore,
    onDialNumber: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val snackbarHostState = remember { SnackbarHostState() }
    val isLoggedIn by tokenStore.isLoggedIn.collectAsState()
    var appConfigState by remember { mutableStateOf<AppConfigResponse?>(null) }
    var optionalUpdateDismissed by remember { mutableStateOf(false) }
    val themePref by tokenStore.themeMode.collectAsState()
    val systemDark = isSystemInDarkTheme()
    val isDark = when (themePref) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }
    val palette = webPortalPalette(isDark)

    var showQuickPay by remember { mutableStateOf(false) }
    var quickPayResult by remember { mutableStateOf<QuickPayResultState?>(null) }
    var checkoutPayload by remember { mutableStateOf<CheckoutPayload?>(null) }
    var activeTab by remember { mutableStateOf(PortalTab.HOME) }

    var dashboard by remember { mutableStateOf<CustomerDashboardData?>(null) }
    var liveTraffic by remember { mutableStateOf<LiveTrafficData?>(null) }
    var dashboardRefreshing by remember { mutableStateOf(false) }
    var dashboardPullRefreshing by remember { mutableStateOf(false) }
    var dashboardError by remember { mutableStateOf<String?>(null) }

    var showProfileMenu by remember { mutableStateOf(false) }
    var showEditProfileSheet by remember { mutableStateOf(false) }
    var editFullName by remember { mutableStateOf("") }
    var editPhone by remember { mutableStateOf("") }
    var editEmail by remember { mutableStateOf("") }
    var editAddress by remember { mutableStateOf("") }
    var savingProfile by remember { mutableStateOf(false) }

    var isForeground by remember { mutableStateOf(true) }
    val lifecycleOwner = LocalLifecycleOwner.current

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) isForeground = true
            else if (event == Lifecycle.Event.ON_PAUSE || event == Lifecycle.Event.ON_STOP) isForeground = false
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

    fun loadDashboard(fromPull: Boolean = false) {
        if (fromPull) dashboardPullRefreshing = true else dashboardRefreshing = true
        dashboardError = null
        scope.launch {
            try {
                when (val res = repository.getDashboard()) {
                    is ApiResult.Success -> {
                        dashboard = res.data
                        dashboardError = null
                    }
                    is ApiResult.Error -> {
                        dashboardError = res.message
                    }
                }
            } finally {
                dashboardRefreshing = false
                dashboardPullRefreshing = false
            }
        }
    }

    LaunchedEffect(isLoggedIn, isForeground) {
        if (!isForeground) return@LaunchedEffect
        val res = repository.checkAppConfig()
        if (res is ApiResult.Success) {
            appConfigState = res.data
        }
    }

    var customerNotices by remember { mutableStateOf<List<net.mugdho.customer.core.model.CustomerNoticeItem>>(emptyList()) }
    var unreadNoticeCount by remember { mutableStateOf(0) }
    var showNotificationsSheet by remember { mutableStateOf(false) }
    var remoteRouterSession by remember { mutableStateOf<net.mugdho.customer.core.model.RemoteRouterSessionData?>(null) }
    var showRemoteRouterSheet by remember { mutableStateOf(false) }
    var lastPromptedRemoteUid by remember { mutableStateOf<String?>(null) }
    val noticeScope = rememberCoroutineScope()

    net.mugdho.customer.ui.components.RequestNotificationPermissionOnLogin(isLoggedIn = isLoggedIn)

    fun refreshNotifications(notifyDevice: Boolean = true) {
        noticeScope.launch {
            when (val res = repository.getNotifications()) {
                is ApiResult.Success -> {
                    val items = res.data.data
                    customerNotices = items
                    unreadNoticeCount = res.data.unreadCount
                    if (notifyDevice) {
                        val lastSeenId = tokenStore.getLastSeenNoticeId()
                        val newestUnread = items.firstOrNull { !it.isRead && it.id > lastSeenId }
                        if (newestUnread != null) {
                            tokenStore.setLastSeenNoticeId(newestUnread.id)
                            net.mugdho.customer.core.CustomerNotificationHelper.showLocalNotification(context, newestUnread)
                        } else {
                            val newestAny = items.maxOfOrNull { it.id } ?: 0L
                            if (newestAny > lastSeenId) {
                                tokenStore.setLastSeenNoticeId(newestAny)
                            }
                        }
                    }
                }
                is ApiResult.Error -> Unit
            }
        }
    }

    fun markNotificationsRead(noticeId: Long?) {
        customerNotices = customerNotices.map {
            if (noticeId == null || it.id == noticeId) it.copy(isRead = true) else it
        }
        unreadNoticeCount = customerNotices.count { !it.isRead }
        noticeScope.launch {
            repository.markNotificationsRead(noticeId)
        }
    }

    LaunchedEffect(isLoggedIn) {
        if (isLoggedIn) {
            showQuickPay = false
            loadDashboard(fromPull = false)
            refreshNotifications(notifyDevice = true)
        } else {
            dashboard = null
            liveTraffic = null
            customerNotices = emptyList()
            unreadNoticeCount = 0
            showNotificationsSheet = false
            remoteRouterSession = null
            showRemoteRouterSheet = false
            net.mugdho.customer.core.remote.RemoteRouterTunnelService.stop(context)
            activeTab = PortalTab.HOME
        }
    }

    LaunchedEffect(isLoggedIn, isForeground) {
        while (isActive && isLoggedIn && isForeground) {
            delay(45_000L)
            refreshNotifications(notifyDevice = true)
        }
    }

    // Immediate parallel 3s live bandwidth polling across the entire authenticated portal (matches Web)
    LaunchedEffect(isLoggedIn, isForeground) {
        while (isActive && isLoggedIn && isForeground) {
            when (val res = repository.getLiveTraffic()) {
                is ApiResult.Success -> liveTraffic = res.data
                is ApiResult.Error -> Unit
            }
            delay(3000L)
        }
    }

    // Remote router support polling every 5s when foregrounded & logged in
    LaunchedEffect(isLoggedIn, isForeground) {
        while (isActive && isLoggedIn && isForeground) {
            when (val res = repository.getPendingRemoteRouter()) {
                is ApiResult.Success -> {
                    val s = if (res.data.active) res.data.session else null
                    remoteRouterSession = s
                    if (s == null && net.mugdho.customer.core.remote.RemoteRouterTunnelService.runtimeState.value.isRunning) {
                        net.mugdho.customer.core.remote.RemoteRouterTunnelService.stop(context)
                    } else if (s != null && s.status == "requested" && s.sessionUid != lastPromptedRemoteUid) {
                        lastPromptedRemoteUid = s.sessionUid
                        showRemoteRouterSheet = true
                    }
                }
                is ApiResult.Error -> Unit
            }
            delay(5000L)
        }
    }

    AppUpdateAndMaintenanceDialog(
        cfg = appConfigState,
        optionalUpdateDismissed = optionalUpdateDismissed,
        palette = palette,
        tokenStore = tokenStore,
        onRefreshConfig = {
            scope.launch {
                val refreshed = repository.checkAppConfig()
                if (refreshed is ApiResult.Success) {
                    appConfigState = refreshed.data
                }
            }
        },
        onDismissOptional = { optionalUpdateDismissed = true },
        onShowMessage = ::showMessage,
    )

    val activeCheckout = checkoutPayload
    if (activeCheckout != null) {
        PaymentWebViewScreen(
            url = activeCheckout.url,
            initialPaymentId = activeCheckout.paymentId,
            title = activeCheckout.title,
            isAuthenticatedCustomerFlow = activeCheckout.isAuthenticatedFlow,
            repository = repository,
            onCompleted = { msg, isSuccess, txnId, amount, gateway ->
                checkoutPayload = null
                if (activeCheckout.isAuthenticatedFlow && isLoggedIn) {
                    loadDashboard()
                    showMessage(msg)
                } else {
                    quickPayResult = QuickPayResultState(
                        isSuccess = isSuccess,
                        txnId = txnId,
                        amount = amount,
                        gateway = gateway
                    )
                }
            },
            onClose = { checkoutPayload = null }
        )
        return
    }

    if (!isLoggedIn) {
        Scaffold(snackbarHost = { SnackbarHost(snackbarHostState) }) { padding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding)
            ) {
                if (showQuickPay) {
                    QuickPayScreen(
                        repository = repository,
                        tokenStore = tokenStore,
                        paymentResult = quickPayResult,
                        onClearResult = { quickPayResult = null },
                        onBackToPortal = {
                            quickPayResult = null
                            showQuickPay = false
                        },
                        onOpenCheckout = { url, pid, title ->
                            checkoutPayload = CheckoutPayload(
                                url = url,
                                paymentId = pid,
                                title = title,
                                isAuthenticatedFlow = false
                            )
                        }
                    )
                } else {
                    LoginScreen(
                        repository = repository,
                        tokenStore = tokenStore,
                        onLoginSuccess = { activeTab = PortalTab.HOME },
                        onOpenQuickPay = { showQuickPay = true }
                    )
                }
            }
        }
        return
    }

    val companyName = dashboard?.company?.name ?: tokenStore.getCompanyName()
    val companyLogoUrl = tokenStore.resolveAssetUrl(dashboard?.company?.logoUrl ?: tokenStore.getCompanyLogoUrl())
    val isOnline = liveTraffic?.status?.let { it.equals("online", ignoreCase = true) }
        ?: dashboard?.network?.onlineStatus ?: false

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.canvasBg)
    ) {
        WebStudioBackdrop(isDark = isDark)

        Scaffold(
            containerColor = Color.Transparent,
            snackbarHost = { SnackbarHost(snackbarHostState) },
            topBar = {
                StudioPortalTopBar(
                    companyName = companyName,
                    logoUrl = companyLogoUrl,
                    isOnline = isOnline,
                    isDark = isDark,
                    palette = palette,
                    unreadNoticeCount = unreadNoticeCount,
                    onToggleTheme = { tokenStore.setThemeMode(if (isDark) "light" else "dark") },
                    onOpenNotifications = {
                        showNotificationsSheet = true
                        refreshNotifications(notifyDevice = false)
                    },
                    onOpenProfileMenu = { showProfileMenu = true }
                )
            },
            bottomBar = {
                Surface(
                    color = palette.sheetBg.copy(alpha = 0.96f),
                    border = BorderStroke(0.5.dp, palette.sheetBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(horizontal = 6.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceAround,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        PortalTab.entries.forEach { tab ->
                            val selected = activeTab == tab
                            val tint = if (selected) palette.emeraldText else palette.subtleText
                            Column(
                                modifier = Modifier
                                    .clickable { activeTab = tab }
                                    .padding(horizontal = 10.dp, vertical = 4.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(3.dp)
                            ) {
                                Box(contentAlignment = Alignment.TopCenter) {
                                    Icon(
                                        imageVector = tab.icon,
                                        contentDescription = tab.label,
                                        tint = tint,
                                        modifier = Modifier.size(22.dp)
                                    )
                                    if (selected) {
                                        Box(
                                            modifier = Modifier
                                                .size(4.dp)
                                                .clip(CircleShape)
                                                .background(Color(0xFF10B981))
                                        )
                                    }
                                }
                                Text(
                                    text = tab.label,
                                    fontSize = 10.sp,
                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                    color = tint,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }
            }
        ) { padding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding)
            ) {
                when (activeTab) {
                    PortalTab.HOME -> DashboardScreen(
                        repository = repository,
                        tokenStore = tokenStore,
                        dashboard = dashboard,
                        liveTraffic = liveTraffic,
                        isInitialLoading = dashboardRefreshing,
                        isPullRefreshing = dashboardPullRefreshing,
                        errorMsg = dashboardError,
                        onRefresh = { loadDashboard(fromPull = true) },
                        onCallSupport = onDialNumber,
                        onOpenEditProfile = {
                            dashboard?.customer?.let { c ->
                                editFullName = c.fullName
                                editPhone = c.phone.orEmpty()
                                editEmail = c.email.orEmpty()
                                editAddress = c.address.orEmpty()
                            }
                            showEditProfileSheet = true
                        },
                        onGoToPayBill = { activeTab = PortalTab.PAY_BILL },
                        onGoToHistory = { activeTab = PortalTab.HISTORY },
                        onGoToTickets = { activeTab = PortalTab.TICKET },
                        onGoToReport = { activeTab = PortalTab.REPORT },
                        remoteRouterSession = remoteRouterSession,
                        onOpenRemoteRouter = { showRemoteRouterSheet = true },
                        onShowMessage = ::showMessage
                    )
                    PortalTab.PAY_BILL -> PayBillScreen(
                        repository = repository,
                        tokenStore = tokenStore,
                        dashboard = dashboard,
                        onOpenCheckout = { url, pid, title ->
                            checkoutPayload = CheckoutPayload(
                                url = url,
                                paymentId = pid,
                                title = title,
                                isAuthenticatedFlow = true
                            )
                        }
                    )
                    PortalTab.HISTORY -> HistoryScreen(
                        repository = repository,
                        tokenStore = tokenStore,
                        onShowMessage = ::showMessage
                    )
                    PortalTab.TICKET -> SupportScreen(
                        repository = repository,
                        tokenStore = tokenStore,
                        supportPhone = dashboard?.company?.supportPhone ?: tokenStore.getSupportPhone(),
                        onCallSupport = onDialNumber,
                        onOpenRemoteRouter = { showRemoteRouterSheet = true },
                        onShowMessage = ::showMessage
                    )
                    PortalTab.REPORT -> UsageScreen(
                        repository = repository,
                        tokenStore = tokenStore,
                        dashboard = dashboard,
                        liveTraffic = liveTraffic,
                        onShowMessage = ::showMessage
                    )
                }
            }
        }
    }

    if (showNotificationsSheet) {
        net.mugdho.customer.ui.components.CustomerNotificationsSheet(
            notices = customerNotices,
            unreadCount = unreadNoticeCount,
            palette = palette,
            onMarkRead = ::markNotificationsRead,
            onDismiss = { showNotificationsSheet = false },
        )
    }

    if (showRemoteRouterSheet) {
        net.mugdho.customer.ui.components.RemoteRouterSupportSheet(
            repository = repository,
            remoteSession = remoteRouterSession,
            onSessionUpdated = { remoteRouterSession = it },
            onDismiss = { showRemoteRouterSheet = false },
            onShowMessage = ::showMessage,
            palette = palette,
        )
    }

    // Top-right Profile Popover Sheet (matches ProfileDropdown in CustomerPortalLayout.tsx)
    if (showProfileMenu) {
        val c = dashboard?.customer
        StudioProfileMenuSheet(
            fullName = c?.fullName ?: "Customer",
            isOnline = isOnline,
            customerCode = c?.customerCode.orEmpty(),
            pppoeUsername = dashboard?.network?.username?.ifBlank { c?.customerCode.orEmpty() }.orEmpty(),
            pppoePassword = dashboard?.network?.password,
            email = c?.email,
            phone = c?.phone,
            address = c?.address,
            protocol = dashboard?.router?.protocol ?: "PPPOE",
            palette = palette,
            onCopy = { value, label ->
                val isSensitive = label.contains("password", ignoreCase = true)
                if (isSensitive) {
                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    val clip = ClipData.newPlainText("secret", value).apply {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            description.extras = PersistableBundle().apply {
                                putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
                            }
                        }
                    }
                    cm?.setPrimaryClip(clip)
                } else {
                    clipboard.setText(AnnotatedString(value))
                }
                showMessage(label)
            },
            onOpenEditProfile = {
                showProfileMenu = false
                c?.let {
                    editFullName = it.fullName
                    editPhone = it.phone.orEmpty()
                    editEmail = it.email.orEmpty()
                    editAddress = it.address.orEmpty()
                }
                showEditProfileSheet = true
            },
            onSignOut = {
                showProfileMenu = false
                scope.launch {
                    repository.logout()
                    dashboard = null
                    liveTraffic = null
                }
            },
            onDismiss = { showProfileMenu = false }
        )
    }

    // Edit Profile Modal Sheet (matches CustomerProfileModal.tsx — NO password fields!)
    if (showEditProfileSheet) {
        ModalBottomSheet(
            onDismissRequest = { if (!savingProfile) showEditProfileSheet = false },
            containerColor = palette.sheetBg
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Edit Personal Profile", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                    IconButton(onClick = { if (!savingProfile) showEditProfileSheet = false }) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close", tint = palette.mutedText)
                    }
                }
                HorizontalDivider(color = palette.fieldBorder)

                Text("Full Name", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = palette.labelText)
                WebPortalInputBox(
                    value = editFullName,
                    onValueChange = { editFullName = it },
                    placeholder = "Your full name",
                    leadingIcon = Icons.Rounded.PersonOutline,
                    palette = palette
                )

                Text("Mobile Number", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = palette.labelText)
                WebPortalInputBox(
                    value = editPhone,
                    onValueChange = { editPhone = it },
                    placeholder = "017xxxxxxxx",
                    leadingIcon = Icons.Rounded.Phone,
                    palette = palette
                )

                Text("Email Address", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = palette.labelText)
                WebPortalInputBox(
                    value = editEmail,
                    onValueChange = { editEmail = it },
                    placeholder = "email@example.com",
                    leadingIcon = Icons.Rounded.Email,
                    palette = palette
                )

                Text("Installation Address", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = palette.labelText)
                WebPortalInputBox(
                    value = editAddress,
                    onValueChange = { editAddress = it },
                    placeholder = "Flat, House, Road, Area",
                    leadingIcon = Icons.Rounded.Home,
                    palette = palette
                )

                Spacer(modifier = Modifier.height(4.dp))
                Emerald3DPushButton(
                    text = "Save Changes",
                    loadingText = "Saving",
                    isLoading = savingProfile,
                    palette = palette,
                    onClick = {
                        savingProfile = true
                        scope.launch {
                            val res = repository.updateProfile(editFullName, editPhone, editAddress, editEmail)
                            savingProfile = false
                            when (res) {
                                is ApiResult.Success -> {
                                    showEditProfileSheet = false
                                    loadDashboard()
                                    showMessage("Profile updated successfully.")
                                }
                                is ApiResult.Error -> showMessage(res.message)
                            }
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun AppUpdateAndMaintenanceDialog(
    cfg: AppConfigResponse?,
    optionalUpdateDismissed: Boolean,
    palette: WebPortalPalette,
    tokenStore: TokenStore,
    onRefreshConfig: () -> Unit,
    onDismissOptional: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val context = LocalContext.current
    if (cfg != null && cfg.maintenanceMode) {
        AlertDialog(
            onDismissRequest = {},
            properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false),
            containerColor = palette.sheetBg,
            titleContentColor = palette.primaryText,
            textContentColor = palette.labelText,
            title = {
                Text(
                    text = "Scheduled Maintenance",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                )
            },
            text = {
                Text(
                    text = cfg.maintenanceMessage.ifBlank { "The app is temporarily unavailable while we perform system maintenance. Please try again shortly." },
                    fontSize = 14.sp,
                )
            },
            confirmButton = {
                Button(
                    onClick = onRefreshConfig,
                    colors = ButtonDefaults.buttonColors(containerColor = palette.emeraldPrimary, contentColor = Color.White),
                ) {
                    Text("Check Again")
                }
            },
        )
    } else if (cfg != null && (cfg.forceUpdate || (cfg.updateAvailable && !optionalUpdateDismissed))) {
        val isForced = cfg.forceUpdate
        AlertDialog(
            onDismissRequest = {
                if (!isForced) onDismissOptional()
            },
            properties = DialogProperties(dismissOnBackPress = !isForced, dismissOnClickOutside = !isForced),
            containerColor = palette.sheetBg,
            titleContentColor = palette.primaryText,
            textContentColor = palette.labelText,
            title = {
                Text(
                    text = cfg.updateTitle.ifBlank { if (isForced) "Update Required" else "Update Available" },
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = cfg.updateMessage.ifBlank {
                            if (isForced) {
                                "Please update the app to the latest version to continue."
                            } else {
                                "A new version of the app is ready to download."
                            }
                        },
                        fontSize = 14.sp,
                    )
                    Text(
                        text = "Current: v${BuildConfig.VERSION_NAME} (#${BuildConfig.VERSION_CODE})  →  Latest: v${cfg.latestVersionName} (#${cfg.latestVersionCode})",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = palette.mutedText,
                    )
                }
            },
            confirmButton = {
                val targetUrl = cfg.downloadUrl.ifBlank { "${tokenStore.getApiOrigin()}/downloads/mugdho-customer.apk" }
                Button(
                    onClick = {
                        runCatching {
                            val parsed = Uri.parse(targetUrl)
                            require(parsed.scheme.equals("https", ignoreCase = true)) { "Invalid update URL scheme" }
                            val intent = Intent(Intent.ACTION_VIEW, parsed).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            context.startActivity(intent)
                        }.onFailure {
                            onShowMessage("Unable to open update link.")
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = palette.emeraldPrimary, contentColor = Color.White),
                ) {
                    Text("Update Now")
                }
            },
            dismissButton = {
                if (!isForced) {
                    TextButton(onClick = onDismissOptional) {
                        Text("Later", color = palette.mutedText)
                    }
                }
            },
        )
    }
}
