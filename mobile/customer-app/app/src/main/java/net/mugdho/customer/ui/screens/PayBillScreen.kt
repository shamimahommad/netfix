package net.mugdho.customer.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CheckCircleOutline
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.Inventory2
import androidx.compose.material.icons.rounded.Receipt
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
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
import net.mugdho.customer.core.model.CustomerDashboardData
import net.mugdho.customer.core.model.InvoiceItem
import net.mugdho.customer.core.model.PaymentMethodItem
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository
import net.mugdho.customer.core.storage.TokenStore
import net.mugdho.customer.core.util.Formatters
import net.mugdho.customer.ui.components.StudioCard
import net.mugdho.customer.ui.components.WebAlertBanner
import net.mugdho.customer.ui.components.WebPortalInputBox
import net.mugdho.customer.ui.components.WebPortalPalette
import net.mugdho.customer.ui.components.webPortalPalette
import kotlin.math.abs
import kotlin.math.roundToInt

private enum class PayBillMode { RENEW, INVOICE, CUSTOM }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PayBillScreen(
    repository: MugdhoRepository,
    tokenStore: TokenStore,
    dashboard: CustomerDashboardData?,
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

    var mode by remember { mutableStateOf(PayBillMode.RENEW) }
    var months by remember { mutableIntStateOf(1) }
    var customAmount by remember { mutableStateOf("") }
    var invoices by remember { mutableStateOf<List<InvoiceItem>>(emptyList()) }
    var selectedInvoice by remember { mutableStateOf<InvoiceItem?>(null) }
    var methods by remember { mutableStateOf<List<PaymentMethodItem>>(emptyList()) }
    var initialLoading by remember { mutableStateOf(false) }
    var isPullRefreshing by remember { mutableStateOf(false) }
    var payingGateway by remember { mutableStateOf<String?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    val pullState = rememberPullToRefreshState()

    fun loadData(fromPull: Boolean = false) {
        if (fromPull) isPullRefreshing = true else initialLoading = true
        scope.launch {
            try {
                when (val invRes = repository.getInvoices()) {
                    is ApiResult.Success -> invoices = invRes.data
                    is ApiResult.Error -> Unit
                }
                when (val mRes = repository.getPaymentMethods()) {
                    is ApiResult.Success -> methods = mRes.data.filter { it.isEnabled }
                    is ApiResult.Error -> Unit
                }
            } finally {
                initialLoading = false
                isPullRefreshing = false
            }
        }
    }

    LaunchedEffect(Unit) { loadData(fromPull = false) }

    val planPrice = dashboard?.planPrice ?: 0.0
    val rawBalance = dashboard?.balance ?: 0.0
    val dueBalance = if (rawBalance > 0) rawBalance.roundToInt() else 0
    val outstandingInvoices = invoices.filter { it.balanceDue > 0 }

    val totalAmount: Int = when (mode) {
        PayBillMode.INVOICE -> (selectedInvoice?.balanceDue ?: 0.0).roundToInt()
        PayBillMode.CUSTOM -> (customAmount.toDoubleOrNull() ?: 0.0).roundToInt()
        PayBillMode.RENEW -> (planPrice * months).roundToInt() + dueBalance
    }

    fun startPay(gateway: String) {
        if (totalAmount < 1) return
        payingGateway = gateway
        errorMsg = null
        scope.launch {
            val res = if (mode == PayBillMode.RENEW) {
                repository.initiateRenewPayment(months = months, gateway = gateway)
            } else {
                repository.initiatePayment(
                    amount = totalAmount.toDouble(),
                    invoiceId = selectedInvoice?.invoiceId,
                    gateway = gateway
                )
            }
            payingGateway = null
            when (res) {
                is ApiResult.Success -> {
                    val url = res.data.paymentUrl ?: res.data.redirectURL
                    if (url.isNullOrBlank()) {
                        errorMsg = res.data.message ?: "Could not initiate online payment gateway. Please try again."
                    } else {
                        onOpenCheckout(
                            url,
                            res.data.paymentID ?: res.data.transactionRef,
                            if (mode == PayBillMode.RENEW) "Pay & Renew ($months mo)" else "Pay Bill"
                        )
                    }
                }
                is ApiResult.Error -> errorMsg = res.message
            }
        }
    }

    PullToRefreshBox(
        isRefreshing = isPullRefreshing,
        onRefresh = { loadData(fromPull = true) },
        state = pullState,
        modifier = Modifier.fillMaxSize()
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            if (initialLoading) {
                LinearProgressIndicator(
                    modifier = Modifier.fillMaxWidth().height(2.dp),
                    color = palette.emeraldPrimary
                )
            }
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
            // Header Card (CustomerPayBillPage.tsx)
            item {
                StudioCard(palette = palette) {
                    Column(
                        modifier = Modifier.padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(Icons.Rounded.CreditCard, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(20.dp))
                            Text("Pay Bill & Renew Plan", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        }
                        Text(
                            text = "Pay open invoices or extend your subscription instantaneously",
                            fontSize = 12.sp,
                            color = palette.mutedText
                        )
                        Surface(
                            shape = RoundedCornerShape(50),
                            color = palette.wellBg,
                            border = BorderStroke(1.dp, palette.fieldBorder)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(Icons.Rounded.Shield, contentDescription = null, tint = Color(0xFF10B981), modifier = Modifier.size(14.dp))
                                Text("256-bit SSL Checkout", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = palette.labelText)
                            }
                        }
                    }
                }
            }

            // 3 Summary Cards (Balance Due, Current Plan, Expiry)
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        SummaryTileCard(
                            modifier = Modifier.weight(1f),
                            icon = Icons.Rounded.AccountBalanceWallet,
                            iconColor = if (rawBalance > 0) palette.amberText else palette.emeraldText,
                            label = if (rawBalance > 0) "Balance Due" else "Account Balance",
                            value = "৳${abs(rawBalance).roundToInt()}",
                            valueColor = if (rawBalance > 0) palette.amberText else palette.emeraldText,
                            palette = palette
                        )
                        SummaryTileCard(
                            modifier = Modifier.weight(1f),
                            icon = Icons.Rounded.Inventory2,
                            iconColor = palette.emeraldText,
                            label = "Current Plan",
                            value = dashboard?.packageName ?: "—",
                            sub = if (planPrice > 0) "৳${planPrice.roundToInt()} / mo" else null,
                            palette = palette
                        )
                    }
                    StudioCard(palette = palette) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Surface(
                                modifier = Modifier.size(40.dp),
                                shape = RoundedCornerShape(12.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.fieldBorder)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Rounded.CalendarMonth, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(18.dp))
                                }
                            }
                            Column {
                                Text("Expiry Date", fontSize = 11.sp, color = palette.mutedText)
                                Text(Formatters.shortDate(dashboard?.expiryDate), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                Text("Auto-renews on payment", fontSize = 11.sp, color = palette.subtleText)
                            }
                        }
                    }
                }
            }

            // Select Recharge Option
            item {
                StudioCard(palette = palette) {
                    Column(
                        modifier = Modifier.padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(Icons.Rounded.Receipt, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                            Text("Select Recharge Option", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            ModeTile(
                                modifier = Modifier.weight(1f),
                                title = "Renew Plan",
                                sub = "By months",
                                selected = mode == PayBillMode.RENEW,
                                palette = palette
                            ) {
                                mode = PayBillMode.RENEW
                                selectedInvoice = null
                                customAmount = ""
                            }
                            ModeTile(
                                modifier = Modifier.weight(1f),
                                title = "Invoices",
                                sub = "${outstandingInvoices.size} due",
                                selected = mode == PayBillMode.INVOICE,
                                palette = palette
                            ) {
                                mode = PayBillMode.INVOICE
                                customAmount = ""
                            }
                            ModeTile(
                                modifier = Modifier.weight(1f),
                                title = "Custom",
                                sub = "Any amount",
                                selected = mode == PayBillMode.CUSTOM,
                                palette = palette
                            ) {
                                mode = PayBillMode.CUSTOM
                                selectedInvoice = null
                            }
                        }

                        when (mode) {
                            PayBillMode.RENEW -> {
                                Surface(
                                    shape = RoundedCornerShape(16.dp),
                                    color = palette.fieldBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(
                                        modifier = Modifier.padding(14.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text("Months to Extend", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = palette.labelText)
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                                            ) {
                                                Surface(
                                                    modifier = Modifier
                                                        .size(34.dp)
                                                        .clickable { months = (months - 1).coerceAtLeast(1) },
                                                    shape = RoundedCornerShape(10.dp),
                                                    color = palette.wellBg,
                                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                                ) {
                                                    Box(contentAlignment = Alignment.Center) {
                                                        Icon(Icons.Rounded.Remove, contentDescription = "Decrease", tint = palette.primaryText, modifier = Modifier.size(16.dp))
                                                    }
                                                }
                                                Text(
                                                    text = months.toString(),
                                                    fontSize = 16.sp,
                                                    fontFamily = FontFamily.Monospace,
                                                    fontWeight = FontWeight.SemiBold,
                                                    color = palette.primaryText
                                                )
                                                Surface(
                                                    modifier = Modifier
                                                        .size(34.dp)
                                                        .clickable { months += 1 },
                                                    shape = RoundedCornerShape(10.dp),
                                                    color = palette.wellBg,
                                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                                ) {
                                                    Box(contentAlignment = Alignment.Center) {
                                                        Icon(Icons.Rounded.Add, contentDescription = "Increase", tint = palette.primaryText, modifier = Modifier.size(16.dp))
                                                    }
                                                }
                                            }
                                        }
                                        val breakdown = buildString {
                                            append("$months month${if (months > 1) "s" else ""} × ৳${planPrice.roundToInt()}")
                                            if (dueBalance > 0) append(" + Due ৳$dueBalance")
                                        }
                                        Text(breakdown, fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = palette.mutedText)
                                    }
                                }
                            }
                            PayBillMode.INVOICE -> {
                                if (outstandingInvoices.isEmpty()) {
                                    Surface(
                                        shape = RoundedCornerShape(16.dp),
                                        color = palette.fieldBg,
                                        border = BorderStroke(1.dp, palette.fieldBorder),
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text(
                                            text = "No unpaid invoices found. All statements are settled.",
                                            fontSize = 12.sp,
                                            color = palette.mutedText,
                                            textAlign = TextAlign.Center,
                                            modifier = Modifier.padding(16.dp)
                                        )
                                    }
                                } else {
                                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        outstandingInvoices.forEach { inv ->
                                            val isSelected = selectedInvoice?.invoiceId == inv.invoiceId
                                            Surface(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .clickable { selectedInvoice = if (isSelected) null else inv },
                                                shape = RoundedCornerShape(16.dp),
                                                color = if (isSelected) Color(0xFF10B981).copy(alpha = 0.1f) else palette.wellBg,
                                                border = BorderStroke(
                                                    1.dp,
                                                    if (isSelected) Color(0xFF10B981).copy(alpha = 0.6f) else palette.fieldBorder
                                                )
                                            ) {
                                                Row(
                                                    modifier = Modifier.padding(14.dp),
                                                    horizontalArrangement = Arrangement.SpaceBetween,
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Row(
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                                    ) {
                                                        if (isSelected) {
                                                            Icon(Icons.Rounded.CheckCircleOutline, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                                                        }
                                                        Text("#${inv.invoiceNumber}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                                    }
                                                    Text("৳${inv.balanceDue.roundToInt()}", fontSize = 14.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.amberText)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            PayBillMode.CUSTOM -> {
                                Text("Enter Amount (BDT ৳)", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = palette.labelText)
                                WebPortalInputBox(
                                    value = customAmount,
                                    onValueChange = { customAmount = it.filter { ch -> ch.isDigit() || ch == '.' } },
                                    placeholder = "e.g. 500",
                                    leadingIcon = Icons.Rounded.AccountBalanceWallet,
                                    palette = palette,
                                    useMonoFont = true,
                                    keyboardType = KeyboardType.Number,
                                    imeAction = ImeAction.Done
                                )
                            }
                        }

                        HorizontalDivider(color = palette.fieldBorder)

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text("Total Payable", fontSize = 12.sp, color = palette.mutedText)
                                Text(
                                    text = "৳$totalAmount",
                                    fontSize = 24.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText
                                )
                            }
                            Text(
                                text = if (totalAmount > 0) "Ready for gateway" else "Select amount",
                                fontSize = 12.sp,
                                fontFamily = FontFamily.Monospace,
                                color = palette.emeraldText
                            )
                        }
                    }
                }
            }

            // Select Payment Method
            item {
                StudioCard(palette = palette) {
                    Column(
                        modifier = Modifier.padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Text("Select Payment Method", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)

                        WebAlertBanner(errorMsg = errorMsg, isDark = isDark, onDismiss = { errorMsg = null })

                        if (methods.isEmpty()) {
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = palette.fieldBg,
                                border = BorderStroke(1.dp, palette.fieldBorder),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "No online payment gateways configured. Please contact support.",
                                    fontSize = 12.sp,
                                    color = palette.mutedText,
                                    textAlign = TextAlign.Center,
                                    modifier = Modifier.padding(18.dp)
                                )
                            }
                        } else {
                            methods.forEach { method ->
                                val isBkash = method.gateway.equals("bkash", ignoreCase = true)
                                val isPayingThis = payingGateway == method.gateway
                                val canPay = totalAmount > 0 && payingGateway == null

                                Surface(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable(enabled = canPay) { startPay(method.gateway) },
                                    shape = RoundedCornerShape(16.dp),
                                    color = palette.wellBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                ) {
                                    Row(
                                        modifier = Modifier.padding(14.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Surface(
                                                modifier = Modifier.size(40.dp),
                                                shape = RoundedCornerShape(12.dp),
                                                color = if (isBkash) Color(0xFFDB2777) else Color(0xFF059669)
                                            ) {
                                                Box(contentAlignment = Alignment.Center) {
                                                    Icon(
                                                        imageVector = if (isBkash) Icons.Rounded.AccountBalanceWallet else Icons.Rounded.CreditCard,
                                                        contentDescription = null,
                                                        tint = Color.White,
                                                        modifier = Modifier.size(20.dp)
                                                    )
                                                }
                                            }
                                            Column(modifier = Modifier.weight(1f)) {
                                                Text(method.label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                                Text(method.description.ifBlank { "Instant verification" }, fontSize = 11.sp, color = palette.mutedText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            }
                                        }
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Surface(
                                            shape = RoundedCornerShape(12.dp),
                                            color = Color(0xFF059669)
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                                            ) {
                                                if (isPayingThis) {
                                                    CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = Color.White)
                                                } else {
                                                    Text("৳$totalAmount", fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = Color.White)
                                                    Icon(Icons.AutoMirrored.Rounded.ArrowForward, contentDescription = null, tint = Color.White, modifier = Modifier.size(14.dp))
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
        }
    }
}

@Composable
private fun SummaryTileCard(
    modifier: Modifier = Modifier,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    iconColor: Color,
    label: String,
    value: String,
    sub: String? = null,
    valueColor: Color? = null,
    palette: WebPortalPalette,
) {
    StudioCard(palette = palette, modifier = modifier) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Surface(
                modifier = Modifier.size(36.dp),
                shape = RoundedCornerShape(11.dp),
                color = palette.wellBg,
                border = BorderStroke(1.dp, palette.fieldBorder)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = null, tint = iconColor, modifier = Modifier.size(18.dp))
                }
            }
            Text(label, fontSize = 11.sp, color = palette.mutedText, maxLines = 1)
            Text(
                text = value,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                color = valueColor ?: palette.primaryText,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (sub != null) {
                Text(sub, fontSize = 11.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.emeraldText)
            }
        }
    }
}

@Composable
private fun ModeTile(
    modifier: Modifier = Modifier,
    title: String,
    sub: String,
    selected: Boolean,
    palette: WebPortalPalette,
    onClick: () -> Unit,
) {
    Surface(
        modifier = modifier.clickable(onClick = onClick),
        shape = RoundedCornerShape(16.dp),
        color = if (selected) Color(0xFF10B981).copy(alpha = if (palette.isDark) 0.12f else 0.08f) else palette.wellBg,
        border = BorderStroke(
            1.dp,
            if (selected) Color(0xFF10B981).copy(alpha = 0.6f) else palette.fieldBorder
        )
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(title, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText, maxLines = 1)
            Text(sub, fontSize = 10.sp, color = palette.mutedText, maxLines = 1)
        }
    }
}
