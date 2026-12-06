package net.mugdho.merchant.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.mugdho.merchant.core.model.CustomerSearchItem
import net.mugdho.merchant.core.model.UnmatchedEventItem
import net.mugdho.merchant.core.repository.ApiResult
import net.mugdho.merchant.core.repository.MerchantRepository
import net.mugdho.merchant.ui.components.Emerald3DPushButton
import net.mugdho.merchant.ui.components.StudioCard
import net.mugdho.merchant.ui.components.WebPortalInputBox
import net.mugdho.merchant.ui.components.WebPortalPalette
import net.mugdho.merchant.ui.components.formatBdt
import net.mugdho.merchant.ui.components.formatDateTimeCompact

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UnmatchedScreen(
    items: List<UnmatchedEventItem>,
    isLoading: Boolean,
    repository: MerchantRepository,
    palette: WebPortalPalette,
    onRefresh: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var searchFilter by remember { mutableStateOf("") }
    var assignTarget by remember { mutableStateOf<UnmatchedEventItem?>(null) }

    var customerQuery by remember { mutableStateOf("") }
    var customerResults by remember { mutableStateOf<List<CustomerSearchItem>>(emptyList()) }
    var searchingCustomers by remember { mutableStateOf(false) }
    var selectedCustomer by remember { mutableStateOf<CustomerSearchItem?>(null) }
    var assignMonths by remember { mutableIntStateOf(1) }
    var assigning by remember { mutableStateOf(false) }

    LaunchedEffect(assignTarget, customerQuery) {
        if (assignTarget == null) return@LaunchedEffect
        delay(220)
        searchingCustomers = true
        try {
            when (val res = repository.searchCustomers(customerQuery)) {
                is ApiResult.Success -> customerResults = res.data
                is ApiResult.Error -> customerResults = emptyList()
            }
        } finally {
            searchingCustomers = false
        }
    }

    val filtered = remember(items, searchFilter) {
        val q = searchFilter.trim().lowercase()
        if (q.isEmpty()) items
        else items.filter {
            it.trxId.lowercase().contains(q) ||
                it.senderPhone.lowercase().contains(q) ||
                it.reference.lowercase().contains(q) ||
                it.gateway.lowercase().contains(q)
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        WebPortalInputBox(
            value = searchFilter,
            onValueChange = { searchFilter = it },
            placeholder = "Search TrxID, sender mobile, reference...",
            leadingIcon = Icons.Rounded.Search,
            palette = palette,
        )

        if (isLoading && items.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else if (filtered.isEmpty()) {
            StudioCard(palette = palette) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(36.dp))
                    Text("No Unmatched Payments", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Text(
                        "Payments without a valid customer reference or awaiting balance will appear here.",
                        fontSize = 12.sp,
                        color = palette.mutedText
                    )
                }
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(filtered, key = { "${it.eventId}-${it.transactionId ?: 0}-${it.trxId}" }) { item ->
                    val reasonLabel = when (item.reason) {
                        "insufficient_reseller_balance" -> "Insufficient Balance"
                        "customer_not_found" -> "Customer Not Found"
                        else -> "No Reference"
                    }
                    StudioCard(palette = palette) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.Top
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        item.gateway.uppercase(),
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = palette.skyText
                                    )
                                    Text(
                                        if (item.paymentChannel == "send_money") "Send Money" else "Merchant Pay",
                                        fontSize = 11.sp,
                                        color = palette.mutedText
                                    )
                                }
                                Text(
                                    formatBdt(item.amount),
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = palette.primaryText,
                                    modifier = Modifier.padding(top = 2.dp)
                                )
                            }
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = palette.amberText.copy(alpha = 0.14f),
                                border = BorderStroke(1.dp, palette.amberText.copy(alpha = 0.35f))
                            ) {
                                Text(
                                    reasonLabel,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.amberText,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(10.dp))
                        HorizontalDivider(color = palette.fieldBorder)
                        Spacer(modifier = Modifier.height(10.dp))

                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("Txn ID: ${item.trxId}", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                Text(
                                    "Sender: ${item.senderPhone.ifBlank { "Unknown" }}",
                                    fontSize = 12.sp,
                                    color = palette.mutedText
                                )
                                Text(
                                    "Ref: ${item.reference.ifBlank { "None" }}",
                                    fontSize = 12.sp,
                                    color = palette.mutedText
                                )
                            }
                            Text(
                                formatDateTimeCompact(item.receivedAt),
                                fontSize = 11.sp,
                                color = palette.mutedText
                            )
                        }

                        Spacer(modifier = Modifier.height(12.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = palette.emeraldPrimary,
                                modifier = Modifier
                                    .weight(1f)
                                    .clickable {
                                        assignTarget = item
                                        customerQuery = item.reference.ifBlank { item.senderPhone }
                                        selectedCustomer = null
                                        assignMonths = 1
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(vertical = 10.dp),
                                    horizontalArrangement = Arrangement.Center,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(Icons.Rounded.Link, contentDescription = null, tint = androidx.compose.ui.graphics.Color.White, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Assign Customer", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = androidx.compose.ui.graphics.Color.White)
                                }
                            }

                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.fieldBorder),
                                modifier = Modifier.clickable {
                                    scope.launch {
                                        when (val res = repository.ignoreUnmatched(item.eventId.takeIf { it > 0 }, item.transactionId)) {
                                            is ApiResult.Success -> {
                                                onShowMessage(res.data)
                                                onRefresh()
                                            }
                                            is ApiResult.Error -> onShowMessage(res.message)
                                        }
                                    }
                                }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(Icons.Rounded.VisibilityOff, contentDescription = "Ignore", tint = palette.mutedText, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text("Ignore", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.mutedText)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    val currentTarget = assignTarget
    if (currentTarget != null) {
        ModalBottomSheet(
            onDismissRequest = { if (!assigning) assignTarget = null },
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
                    Column {
                        Text("Assign to Subscriber", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        Text(
                            "${currentTarget.gateway.uppercase()} · ${formatBdt(currentTarget.amount)} · ${currentTarget.trxId}",
                            fontSize = 12.sp,
                            color = palette.mutedText
                        )
                    }
                    IconButton(onClick = { if (!assigning) assignTarget = null }) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close", tint = palette.mutedText)
                    }
                }

                WebPortalInputBox(
                    value = customerQuery,
                    onValueChange = { customerQuery = it },
                    placeholder = "Search Name, ID, PPPoE or Phone",
                    leadingIcon = Icons.Rounded.Search,
                    palette = palette,
                )

                if (searchingCustomers) {
                    Box(modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp, color = palette.emeraldPrimary)
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxWidth().heightIn(max = 240.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        items(customerResults, key = { it.customerId }) { cust ->
                            val selected = selectedCustomer?.customerId == cust.customerId
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = if (selected) palette.emeraldPrimary.copy(alpha = 0.14f) else palette.wellBg,
                                border = BorderStroke(
                                    1.dp,
                                    if (selected) palette.emeraldPrimary else palette.fieldBorder
                                ),
                                modifier = Modifier.fillMaxWidth().clickable { selectedCustomer = cust }
                            ) {
                                Row(
                                    modifier = Modifier.padding(12.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            "${cust.fullName} (#${cust.customerCode})",
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = palette.primaryText,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            "PPPoE: ${cust.pppoeUsername.ifBlank { "—" }} · ${cust.phone}",
                                            fontSize = 11.sp,
                                            color = palette.mutedText
                                        )
                                    }
                                    if (cust.packagePrice > 0) {
                                        Text(
                                            formatBdt(cust.packagePrice),
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = palette.emeraldText
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("Renewal Validity", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(1, 2, 3, 6).forEach { m ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (assignMonths == m) palette.emeraldPrimary else palette.wellBg,
                                modifier = Modifier.clickable { assignMonths = m }
                            ) {
                                Text(
                                    "${m}M",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (assignMonths == m) androidx.compose.ui.graphics.Color.White else palette.primaryText,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }
                }

                Emerald3DPushButton(
                    text = "Assign & Activate Customer",
                    loadingText = "Activating",
                    isLoading = assigning,
                    enabled = selectedCustomer != null,
                    palette = palette,
                    onClick = {
                        val picked = selectedCustomer ?: return@Emerald3DPushButton
                        assigning = true
                        scope.launch {
                            try {
                                when (
                                    val res = repository.assignUnmatched(
                                        eventId = currentTarget.eventId.takeIf { it > 0 },
                                        transactionId = currentTarget.transactionId,
                                        customerId = picked.customerId,
                                        months = assignMonths
                                    )
                                ) {
                                    is ApiResult.Success -> {
                                        assignTarget = null
                                        onShowMessage(res.data)
                                        onRefresh()
                                    }
                                    is ApiResult.Error -> onShowMessage(res.message)
                                }
                            } finally {
                                assigning = false
                            }
                        }
                    }
                )
            }
        }
    }
}
