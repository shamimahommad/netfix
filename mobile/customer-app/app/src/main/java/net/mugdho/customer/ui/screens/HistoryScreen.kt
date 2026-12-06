package net.mugdho.customer.ui.screens

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountBalance
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Receipt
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.mugdho.customer.core.model.PaymentHistoryItem
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository
import net.mugdho.customer.core.storage.TokenStore
import net.mugdho.customer.core.util.Formatters
import net.mugdho.customer.ui.components.PillTone
import net.mugdho.customer.ui.components.StudioCard
import net.mugdho.customer.ui.components.StudioStatusBadge
import net.mugdho.customer.ui.components.webPortalPalette
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HistoryScreen(
    repository: MugdhoRepository,
    tokenStore: TokenStore,
    onShowMessage: (String) -> Unit,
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

    var payments by remember { mutableStateOf<List<PaymentHistoryItem>>(emptyList()) }
    var initialLoading by remember { mutableStateOf(false) }
    var isPullRefreshing by remember { mutableStateOf(false) }
    val pullState = rememberPullToRefreshState()

    fun loadHistory(fromPull: Boolean = false) {
        if (fromPull) isPullRefreshing = true else initialLoading = true
        scope.launch {
            try {
                when (val res = repository.getPaymentHistory()) {
                    is ApiResult.Success -> payments = res.data
                    is ApiResult.Error -> onShowMessage(res.message)
                }
            } finally {
                initialLoading = false
                isPullRefreshing = false
            }
        }
    }

    LaunchedEffect(Unit) { loadHistory(fromPull = false) }

    val totalSettled = payments.sumOf { it.amount }.roundToInt()
    val paidCount = payments.count { it.status.equals("paid", ignoreCase = true) || it.status.equals("completed", ignoreCase = true) }

    PullToRefreshBox(
        isRefreshing = isPullRefreshing,
        onRefresh = { loadHistory(fromPull = true) },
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
            // Header Card (CustomerPaymentHistoryPage.tsx)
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
                            Icon(Icons.Rounded.Description, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(20.dp))
                            Text("Payment History & Receipts", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        }
                        Text("Verified subscriber transactions and billing records", fontSize = 12.sp, color = palette.mutedText)
                        Surface(
                            shape = RoundedCornerShape(50),
                            color = palette.wellBg,
                            border = BorderStroke(1.dp, palette.fieldBorder)
                        ) {
                            Text(
                                text = "Records: ${payments.size}",
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.labelText,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                            )
                        }
                    }
                }
            }

            // Summary Strip (Total Settled + Transactions)
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Surface(
                                modifier = Modifier.size(40.dp),
                                shape = RoundedCornerShape(12.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.fieldBorder)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Rounded.AccountBalance, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(18.dp))
                                }
                            }
                            Column {
                                Text("Total Settled", fontSize = 11.sp, color = palette.mutedText)
                                Text("৳$totalSettled", fontSize = 17.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.emeraldText)
                            }
                        }
                    }

                    StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Surface(
                                modifier = Modifier.size(40.dp),
                                shape = RoundedCornerShape(12.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.fieldBorder)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Rounded.Receipt, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(18.dp))
                                }
                            }
                            Column {
                                Text("Transactions", fontSize = 11.sp, color = palette.mutedText)
                                Text("${payments.size} ($paidCount paid)", fontSize = 15.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                            }
                        }
                    }
                }
            }

            if (payments.isEmpty() && !initialLoading) {
                item {
                    StudioCard(palette = palette) {
                        Text(
                            text = "No payment history found.",
                            fontSize = 13.sp,
                            color = palette.mutedText,
                            modifier = Modifier.padding(20.dp)
                        )
                    }
                }
            }

            items(payments, key = { it.paymentId }) { pay ->
                val tone = when (pay.status.lowercase()) {
                    "paid", "completed" -> PillTone.SUCCESS
                    "failed", "overdue", "expired" -> PillTone.DANGER
                    "pending", "partial" -> PillTone.WARNING
                    else -> PillTone.NEUTRAL
                }
                StudioCard(palette = palette) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(Icons.Rounded.CreditCard, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(15.dp))
                                Text(pay.tranId, fontSize = 13.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                            }
                            StudioStatusBadge(text = pay.status, tone = tone, palette = palette)
                        }
                        HorizontalDivider(color = palette.fieldBorder)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Amount", fontSize = 12.sp, color = palette.mutedText)
                            Text("৳${pay.amount.roundToInt()}", fontSize = 14.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.emeraldText)
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Method", fontSize = 12.sp, color = palette.mutedText)
                            Text(pay.gateway.uppercase(), fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = palette.labelText)
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Date", fontSize = 12.sp, color = palette.mutedText)
                            Text(Formatters.dateTime(pay.paidAt), fontSize = 12.sp, color = palette.labelText)
                        }
                        pay.remarks?.takeIf { it.isNotBlank() }?.let { note ->
                            Text(note, fontSize = 11.sp, color = palette.subtleText, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
        }
    }
}
