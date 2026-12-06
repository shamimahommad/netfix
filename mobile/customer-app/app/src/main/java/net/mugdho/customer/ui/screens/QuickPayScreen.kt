package net.mugdho.customer.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.CheckCircleOutline
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.HighlightOff
import androidx.compose.material.icons.rounded.PersonOutline
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.mugdho.customer.core.model.PublicLookupResult
import net.mugdho.customer.core.model.PublicPaymentMethod
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository
import net.mugdho.customer.core.storage.TokenStore
import net.mugdho.customer.core.util.Formatters
import net.mugdho.customer.ui.components.Emerald3DPushButton
import net.mugdho.customer.ui.components.IspBrandLogo
import net.mugdho.customer.ui.components.Theme3DSwitch
import net.mugdho.customer.ui.components.WebAlertBanner
import net.mugdho.customer.ui.components.WebPortalInputBox
import net.mugdho.customer.ui.components.WebPortalPalette
import net.mugdho.customer.ui.components.WebStudioBackdrop
import net.mugdho.customer.ui.components.webPortalPalette
import net.mugdho.customer.ui.theme.InterFontFamily
import kotlin.math.roundToInt

data class QuickPayResultState(
    val isSuccess: Boolean,
    val txnId: String? = null,
    val amount: String? = null,
    val gateway: String? = null,
)

@Composable
fun QuickPayScreen(
    repository: MugdhoRepository,
    tokenStore: TokenStore,
    paymentResult: QuickPayResultState? = null,
    onClearResult: () -> Unit = {},
    onBackToPortal: () -> Unit,
    onOpenCheckout: (url: String, paymentId: String?, title: String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val themePref by tokenStore.themeMode.collectAsState()
    val systemDark = isSystemInDarkTheme()
    val isDark = when (themePref) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }
    val palette = webPortalPalette(isDark)

    var query by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var result by remember { mutableStateOf<PublicLookupResult?>(null) }
    var amountInput by remember { mutableStateOf("") }
    var methods by remember { mutableStateOf<List<PublicPaymentMethod>>(emptyList()) }
    var payingGateway by remember { mutableStateOf<String?>(null) }

    fun performLookup() {
        val q = query.trim()
        if (q.isEmpty()) {
            errorMsg = "Please enter your Customer ID, Mobile Number, or Username"
            return
        }
        errorMsg = null
        result = null
        loading = true
        scope.launch {
            when (val res = repository.lookupPublicTopup(q, tenantId = null)) {
                is ApiResult.Success -> {
                    val found = res.data
                    result = found
                    amountInput = if (found.type == "customer") {
                        (found.payableAmount ?: found.billAmount ?: 0.0).roundToInt().toString()
                    } else ""
                    when (val mRes = repository.getPublicPaymentMethods(found.tenantId)) {
                        is ApiResult.Success -> methods = mRes.data
                        is ApiResult.Error -> methods = emptyList()
                    }
                    loading = false
                }
                is ApiResult.Error -> {
                    loading = false
                    errorMsg = res.message
                }
            }
        }
    }

    fun getPayAmount(): Int {
        val target = result ?: return 0
        return if (target.type == "customer") {
            (target.payableAmount ?: target.billAmount ?: 0.0).roundToInt()
        } else {
            (amountInput.toDoubleOrNull() ?: 0.0).roundToInt()
        }
    }

    fun startGatewayPay(gateway: String) {
        val target = result ?: return
        val amt = getPayAmount()
        if (amt < 1) {
            errorMsg = if (target.type == "reseller") {
                "Please enter a valid top-up amount (min 10 Tk)"
            } else {
                "Invalid package amount"
            }
            return
        }
        errorMsg = null
        payingGateway = gateway
        val gw = if (gateway == "sslcommerz") "ssl" else gateway
        scope.launch {
            val res = repository.initiatePublicTopup(
                tenantId = target.tenantId,
                type = target.type,
                customerId = target.customerId,
                userId = target.userId,
                amount = amt.toDouble(),
                gateway = gw
            )
            payingGateway = null
            when (res) {
                is ApiResult.Success -> {
                    val url = res.data.paymentUrl
                    if (url.isNullOrBlank()) {
                        errorMsg = res.data.message ?: "Could not generate secure payment link. Please retry."
                    } else {
                        onOpenCheckout(url, res.data.transactionRef, "Instant Bill Pay")
                    }
                }
                is ApiResult.Error -> errorMsg = res.message
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.canvasBg)
            .imePadding()
    ) {
        WebStudioBackdrop(isDark = isDark)

        BoxWithConstraints(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = maxHeight)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                // Top Bar (matches PublicTopupPage.tsx)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier
                            .weight(1f)
                            .clickable {
                                result = null
                                errorMsg = null
                                onClearResult()
                            }
                    ) {
                        Surface(
                            modifier = Modifier
                                .size(40.dp)
                                .shadow(
                                    elevation = if (isDark) 10.dp else 6.dp,
                                    shape = RoundedCornerShape(14.dp)
                                ),
                            shape = RoundedCornerShape(14.dp),
                            color = if (isDark) Color(0xFF171F2E) else Color.White,
                            border = BorderStroke(1.dp, palette.sheetBorder)
                        ) {
                            IspBrandLogo(logoUrl = null, companyName = "Mugdho", size = 40.dp)
                        }
                        Column {
                            Text(
                                text = "Mugdho",
                                fontSize = 17.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.primaryText
                            )
                            Text(
                                text = "Instant Bill Pay",
                                fontSize = 11.sp,
                                color = palette.mutedText
                            )
                        }
                    }

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Surface(
                            modifier = Modifier
                                .height(36.dp)
                                .clickable(onClick = onBackToPortal),
                            shape = CircleShape,
                            color = palette.pillSurface,
                            border = BorderStroke(1.dp, palette.sheetBorder)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(
                                    Icons.Rounded.PersonOutline,
                                    contentDescription = null,
                                    tint = palette.emeraldText,
                                    modifier = Modifier.size(15.dp)
                                )
                                Text(
                                    text = "Customer Portal",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.labelText
                                )
                            }
                        }

                        Theme3DSwitch(
                            isDark = isDark,
                            onToggle = {
                                tokenStore.setThemeMode(if (isDark) "light" else "dark")
                            }
                        )
                    }
                }

                // VIEW 1: PAYMENT RESULT
                if (paymentResult != null) {
                    Spacer(modifier = Modifier.weight(1f))
                    BottomSheetFrame(palette = palette) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            if (paymentResult.isSuccess) {
                                Surface(
                                    modifier = Modifier.size(64.dp),
                                    shape = RoundedCornerShape(18.dp),
                                    color = Color(0xFF10B981).copy(alpha = 0.15f),
                                    border = BorderStroke(1.dp, Color(0xFF10B981).copy(alpha = 0.25f))
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            Icons.Rounded.CheckCircleOutline,
                                            contentDescription = null,
                                            tint = palette.emeraldText,
                                            modifier = Modifier.size(34.dp)
                                        )
                                    }
                                }
                                Spacer(modifier = Modifier.height(14.dp))
                                Text(
                                    text = "Payment Successful",
                                    fontSize = 21.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText
                                )
                                Text(
                                    text = "Your broadband account has been renewed immediately.",
                                    fontSize = 13.sp,
                                    color = palette.mutedText,
                                    textAlign = TextAlign.Center
                                )
                                Spacer(modifier = Modifier.height(18.dp))
                                Surface(
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(16.dp),
                                    color = palette.fieldBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                ) {
                                    Column(
                                        modifier = Modifier.padding(14.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        paymentResult.txnId?.takeIf { it.isNotBlank() }?.let { txn ->
                                            ResultRow("Transaction ID", txn, palette, mono = true)
                                            HorizontalDivider(color = palette.fieldBorder)
                                        }
                                        paymentResult.amount?.takeIf { it.isNotBlank() }?.let { amt ->
                                            ResultRow("Amount Paid", "৳$amt", palette, mono = true)
                                            HorizontalDivider(color = palette.fieldBorder)
                                        }
                                        paymentResult.gateway?.takeIf { it.isNotBlank() }?.let { gw ->
                                            ResultRow("Method", gw.uppercase(), palette)
                                            HorizontalDivider(color = palette.fieldBorder)
                                        }
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text("Status", fontSize = 12.sp, color = palette.mutedText)
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(7.dp)
                                                        .clip(CircleShape)
                                                        .background(Color(0xFF10B981))
                                                )
                                                Text(
                                                    text = "Active / Renewed",
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                    color = palette.emeraldText
                                                )
                                            }
                                        }
                                    }
                                }
                                Spacer(modifier = Modifier.height(16.dp))
                                Emerald3DPushButton(
                                    text = "Customer Portal",
                                    loadingText = "",
                                    isLoading = false,
                                    palette = palette,
                                    trailingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                                    onClick = {
                                        onClearResult()
                                        onBackToPortal()
                                    }
                                )
                                Spacer(modifier = Modifier.height(10.dp))
                                Surface(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(46.dp)
                                        .clickable {
                                            result = null
                                            onClearResult()
                                        },
                                    shape = RoundedCornerShape(16.dp),
                                    color = palette.wellBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Text(
                                            text = "Pay Another",
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = palette.labelText
                                        )
                                    }
                                }
                            } else {
                                Surface(
                                    modifier = Modifier.size(64.dp),
                                    shape = RoundedCornerShape(18.dp),
                                    color = Color(0xFFF43F5E).copy(alpha = 0.15f),
                                    border = BorderStroke(1.dp, Color(0xFFF43F5E).copy(alpha = 0.25f))
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            Icons.Rounded.HighlightOff,
                                            contentDescription = null,
                                            tint = Color(0xFFF43F5E),
                                            modifier = Modifier.size(34.dp)
                                        )
                                    }
                                }
                                Spacer(modifier = Modifier.height(14.dp))
                                Text(
                                    text = "Payment Not Completed",
                                    fontSize = 21.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText
                                )
                                Text(
                                    text = "No charge was applied. Verify your account ID and try again anytime.",
                                    fontSize = 13.sp,
                                    color = palette.mutedText,
                                    textAlign = TextAlign.Center
                                )
                                Spacer(modifier = Modifier.height(18.dp))
                                Emerald3DPushButton(
                                    text = "Try Again",
                                    loadingText = "",
                                    isLoading = false,
                                    palette = palette,
                                    leadingIcon = Icons.AutoMirrored.Rounded.ArrowBack,
                                    onClick = { onClearResult() }
                                )
                                Spacer(modifier = Modifier.height(10.dp))
                                Text(
                                    text = "Sign in to Customer Portal",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = palette.mutedText,
                                    modifier = Modifier
                                        .clickable {
                                            onClearResult()
                                            onBackToPortal()
                                        }
                                        .padding(vertical = 8.dp)
                                )
                            }
                        }
                    }
                } else if (result == null) {
                    // STEP 1: MOBILE HERO + SEARCH IDENTIFIER SHEET
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 24.dp, vertical = 14.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Surface(
                            modifier = Modifier
                                .size(66.dp)
                                .shadow(
                                    elevation = if (isDark) 16.dp else 12.dp,
                                    shape = RoundedCornerShape(20.dp)
                                ),
                            shape = RoundedCornerShape(20.dp),
                            color = if (isDark) Color(0xFF171F2E) else Color.White,
                            border = BorderStroke(1.dp, palette.sheetBorder)
                        ) {
                            Box(modifier = Modifier.padding(6.dp)) {
                                IspBrandLogo(logoUrl = null, companyName = "Mugdho", size = 54.dp)
                            }
                        }
                        Spacer(modifier = Modifier.height(14.dp))
                        Text(
                            text = "Pay Broadband Bill",
                            fontSize = 22.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = palette.primaryText
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Enter your Customer ID or mobile number",
                            fontSize = 13.sp,
                            color = palette.mutedText,
                            textAlign = TextAlign.Center
                        )
                    }

                    BottomSheetFrame(palette = palette) {
                        WebAlertBanner(
                            errorMsg = errorMsg,
                            isDark = isDark,
                            onDismiss = { errorMsg = null }
                        )

                        Text(
                            text = "Customer ID, mobile, or username",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = palette.labelText
                        )
                        Spacer(modifier = Modifier.height(6.dp))

                        WebPortalInputBox(
                            value = query,
                            onValueChange = { query = it; errorMsg = null },
                            placeholder = "e.g. 100001 or 017xxxxxxxx",
                            leadingIcon = Icons.Rounded.PersonOutline,
                            palette = palette,
                            showClearButton = true,
                            imeAction = ImeAction.Search,
                            onDone = { performLookup() }
                        )

                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = "No password needed — pay directly using your ISP subscriber ID.",
                            fontSize = 12.sp,
                            color = palette.mutedText
                        )

                        Spacer(modifier = Modifier.height(16.dp))

                        Emerald3DPushButton(
                            text = "Find Account & Pay",
                            loadingText = "Finding account",
                            isLoading = loading,
                            palette = palette,
                            leadingIcon = Icons.Rounded.Search,
                            onClick = { performLookup() }
                        )

                        Spacer(modifier = Modifier.height(18.dp))
                        HorizontalDivider(
                            color = if (isDark) Color.White.copy(alpha = 0.06f) else Color(0xFFF1F5F9)
                        )
                        Spacer(modifier = Modifier.height(12.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(
                                    Icons.Rounded.Shield,
                                    contentDescription = null,
                                    tint = Color(0xFF10B981),
                                    modifier = Modifier.size(15.dp)
                                )
                                Text(
                                    text = "Instant auto-reconnect",
                                    fontSize = 12.sp,
                                    color = palette.subtleText
                                )
                            }
                            Text(
                                text = "Zero extra fee",
                                fontSize = 12.sp,
                                color = palette.subtleText
                            )
                        }
                    }
                } else {
                    // STEP 2: ACCOUNT FOUND & GATEWAY SELECTION
                    val found = result!!
                    Spacer(modifier = Modifier.weight(1f))

                    Row(
                        modifier = Modifier
                            .padding(horizontal = 18.dp, vertical = 8.dp)
                            .clickable {
                                result = null
                                errorMsg = null
                            }
                            .padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            Icons.AutoMirrored.Rounded.ArrowBack,
                            contentDescription = null,
                            tint = palette.labelText,
                            modifier = Modifier.size(15.dp)
                        )
                        Text(
                            text = "Search a different account",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = palette.labelText
                        )
                    }

                    BottomSheetFrame(palette = palette) {
                        // Account Identity Header
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Surface(
                                modifier = Modifier.size(44.dp),
                                shape = RoundedCornerShape(14.dp),
                                color = Color(0xFF10B981).copy(alpha = 0.15f),
                                border = BorderStroke(1.dp, Color(0xFF10B981).copy(alpha = 0.25f))
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Text(
                                        text = found.name.firstOrNull()?.uppercase() ?: "U",
                                        fontSize = 17.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.emeraldText
                                    )
                                }
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(
                                        text = found.name,
                                        fontSize = 16.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.primaryText,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Surface(
                                        shape = CircleShape,
                                        color = Color(0xFF10B981).copy(alpha = 0.12f),
                                        border = BorderStroke(1.dp, Color(0xFF10B981).copy(alpha = 0.25f))
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .size(6.dp)
                                                    .clip(CircleShape)
                                                    .background(Color(0xFF10B981))
                                            )
                                            Text(
                                                text = "Verified",
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Medium,
                                                color = palette.emeraldText
                                            )
                                        }
                                    }
                                }
                                val idSummary = buildString {
                                    append("ID: ${found.userId ?: found.customerId ?: "—"}")
                                    if (found.type == "customer" && !found.username.isNullOrBlank() && found.username != found.userId) {
                                        append(" · ${found.username}")
                                    }
                                    if (found.tenantName.isNotBlank()) {
                                        append(" · ${found.tenantName}")
                                    }
                                }
                                Text(
                                    text = idSummary,
                                    fontSize = 12.sp,
                                    color = palette.mutedText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(14.dp))
                        HorizontalDivider(color = palette.fieldBorder)
                        Spacer(modifier = Modifier.height(14.dp))

                        // Customer 2x2 Info Grid OR Reseller Topup Input
                        if (found.type == "customer") {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                InfoTile(
                                    modifier = Modifier.weight(1f),
                                    label = "Plan",
                                    value = found.packageName ?: "Broadband",
                                    palette = palette
                                )
                                InfoTile(
                                    modifier = Modifier.weight(1f),
                                    label = "Monthly",
                                    value = "৳${(found.billAmount ?: 0.0).roundToInt()}",
                                    palette = palette,
                                    mono = true
                                )
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                InfoTile(
                                    modifier = Modifier.weight(1f),
                                    label = "Current Expiry",
                                    value = Formatters.shortDate(found.currentExpireDate),
                                    palette = palette,
                                    valueColor = if (isDark) Color(0xFFFB7185) else Color(0xFFE11D48)
                                )
                                Surface(
                                    modifier = Modifier.weight(1f),
                                    shape = RoundedCornerShape(16.dp),
                                    color = Color(0xFF10B981).copy(alpha = if (isDark) 0.1f else 0.08f),
                                    border = BorderStroke(1.dp, Color(0xFF10B981).copy(alpha = 0.25f))
                                ) {
                                    Column(modifier = Modifier.padding(12.dp)) {
                                        Text(
                                            text = "New Expiry",
                                            fontSize = 11.sp,
                                            color = palette.emeraldText
                                        )
                                        Spacer(modifier = Modifier.height(2.dp))
                                        Text(
                                            text = Formatters.shortDate(found.newExpireDate),
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = palette.emeraldText,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        } else {
                            Surface(
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(16.dp),
                                color = palette.fieldBg,
                                border = BorderStroke(1.dp, palette.fieldBorder)
                            ) {
                                Column(
                                    modifier = Modifier.padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text("Current Balance", fontSize = 12.sp, color = palette.mutedText)
                                        Text(
                                            text = "৳${(found.previousBalance ?: 0.0).roundToInt()}",
                                            fontSize = 12.sp,
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.SemiBold,
                                            color = palette.primaryText
                                        )
                                    }
                                    Text(
                                        text = "Top-up Amount (BDT)",
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = palette.labelText
                                    )
                                    WebPortalInputBox(
                                        value = amountInput,
                                        onValueChange = { amountInput = it; errorMsg = null },
                                        placeholder = "Enter amount to recharge",
                                        leadingIcon = Icons.Rounded.AccountBalanceWallet,
                                        palette = palette,
                                        useMonoFont = true,
                                        keyboardType = KeyboardType.Number,
                                        imeAction = ImeAction.Done
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(14.dp))

                        // Total Payable Summary Well
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(16.dp),
                            color = palette.fieldBg,
                            border = BorderStroke(1.dp, palette.fieldBorder)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text(
                                        text = "Total Payable",
                                        fontSize = 12.sp,
                                        color = palette.mutedText
                                    )
                                    Text(
                                        text = "৳${getPayAmount()}",
                                        fontSize = 26.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.primaryText
                                    )
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(
                                        text = if (found.type == "reseller") "Wallet Top-up" else "30 Days Renewal",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.emeraldText
                                    )
                                    Text(
                                        text = "Auto-activated after payment",
                                        fontSize = 11.sp,
                                        color = palette.mutedText
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(16.dp))

                        // Payment Methods Section
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(
                                Icons.Rounded.CreditCard,
                                contentDescription = null,
                                tint = palette.emeraldText,
                                modifier = Modifier.size(15.dp)
                            )
                            Text(
                                text = "Select Payment Method",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.labelText
                            )
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        if (methods.isNotEmpty()) {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                methods.forEach { method ->
                                    val gw = method.gateway.lowercase()
                                    val isSsl = gw == "ssl" || gw == "sslcommerz"
                                    val (accentColor, badgeLabel) = when (gw) {
                                        "bkash" -> Pair(
                                            if (isDark) Color(0xFFF472B6) else Color(0xFFDB2777),
                                            "bKash Direct"
                                        )
                                        "surjopay" -> Pair(
                                            if (isDark) Color(0xFFFBBF24) else Color(0xFFD97706),
                                            "SurjoPay"
                                        )
                                        "nagad" -> Pair(
                                            if (isDark) Color(0xFFFB923C) else Color(0xFFEA580C),
                                            "Nagad Pay"
                                        )
                                        "ssl", "sslcommerz" -> Pair(
                                            if (isDark) Color(0xFF60A5FA) else Color(0xFF2563EB),
                                            "Debit / Credit Card"
                                        )
                                        else -> Pair(palette.primaryText, method.label.ifBlank { "Card / Bank" })
                                    }
                                    val isPayingThis = payingGateway == method.gateway

                                    Surface(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable(enabled = payingGateway == null) {
                                                startGatewayPay(method.gateway)
                                            },
                                        shape = RoundedCornerShape(16.dp),
                                        color = palette.wellBg,
                                        border = BorderStroke(1.dp, palette.fieldBorder)
                                    ) {
                                        Column(
                                            modifier = Modifier.padding(14.dp),
                                            verticalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Text(
                                                    text = badgeLabel,
                                                    fontSize = 14.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                    color = accentColor
                                                )
                                                Surface(
                                                    modifier = Modifier.size(28.dp),
                                                    shape = RoundedCornerShape(10.dp),
                                                    color = palette.sheetBg,
                                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                                ) {
                                                    Box(contentAlignment = Alignment.Center) {
                                                        Icon(
                                                            imageVector = if (isSsl) Icons.Rounded.CreditCard else Icons.Rounded.AccountBalanceWallet,
                                                            contentDescription = null,
                                                            tint = accentColor,
                                                            modifier = Modifier.size(14.dp)
                                                        )
                                                    }
                                                }
                                            }
                                            if (isPayingThis) {
                                                Row(
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                                ) {
                                                    CircularProgressIndicator(
                                                        modifier = Modifier.size(12.dp),
                                                        strokeWidth = 2.dp,
                                                        color = palette.emeraldText
                                                    )
                                                    Text(
                                                        text = "Redirecting...",
                                                        fontSize = 11.sp,
                                                        fontWeight = FontWeight.SemiBold,
                                                        color = palette.emeraldText
                                                    )
                                                }
                                            } else {
                                                Text(
                                                    text = method.description,
                                                    fontSize = 11.sp,
                                                    color = palette.mutedText,
                                                    maxLines = 2,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        } else {
                            Emerald3DPushButton(
                                text = "Proceed to Payment",
                                loadingText = "Redirecting...",
                                isLoading = payingGateway != null,
                                palette = palette,
                                leadingIcon = Icons.Rounded.CreditCard,
                                onClick = { startGatewayPay("ssl") }
                            )
                        }

                        if (!errorMsg.isNullOrBlank()) {
                            Spacer(modifier = Modifier.height(14.dp))
                            WebAlertBanner(
                                errorMsg = errorMsg,
                                isDark = isDark,
                                onDismiss = { errorMsg = null }
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun BottomSheetFrame(
    palette: WebPortalPalette,
    content: @Composable () -> Unit,
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .shadow(
                elevation = 16.dp,
                shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp),
                ambientColor = Color.Black.copy(alpha = if (palette.isDark) 0.6f else 0.14f)
            ),
        shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp),
        color = palette.sheetBg,
        border = BorderStroke(1.dp, palette.sheetBorder)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 14.dp)
        ) {
            Box(
                modifier = Modifier.fillMaxWidth(),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .width(40.dp)
                        .height(4.dp)
                        .clip(CircleShape)
                        .background(
                            if (palette.isDark) Color.White.copy(alpha = 0.18f) else Color(0xFFCBD5E1)
                        )
                )
            }
            Spacer(modifier = Modifier.height(16.dp))
            content()
        }
    }
}

@Composable
private fun InfoTile(
    modifier: Modifier = Modifier,
    label: String,
    value: String,
    palette: WebPortalPalette,
    mono: Boolean = false,
    valueColor: Color? = null,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(16.dp),
        color = palette.wellBg,
        border = BorderStroke(1.dp, palette.fieldBorder)
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Text(
                text = label,
                fontSize = 11.sp,
                color = palette.mutedText
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = value,
                fontSize = 13.sp,
                fontFamily = if (mono) FontFamily.Monospace else InterFontFamily,
                fontWeight = FontWeight.SemiBold,
                color = valueColor ?: palette.primaryText,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun ResultRow(
    label: String,
    value: String,
    palette: WebPortalPalette,
    mono: Boolean = false,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, fontSize = 12.sp, color = palette.mutedText)
        Text(
            text = value,
            fontSize = 12.sp,
            fontFamily = if (mono) FontFamily.Monospace else InterFontFamily,
            fontWeight = FontWeight.SemiBold,
            color = palette.primaryText,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}
