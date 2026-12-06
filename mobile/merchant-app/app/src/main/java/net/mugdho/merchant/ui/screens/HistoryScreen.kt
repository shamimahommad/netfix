package net.mugdho.merchant.ui.screens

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.mugdho.merchant.core.model.MatchedEventItem
import net.mugdho.merchant.ui.components.StudioCard
import net.mugdho.merchant.ui.components.WebPortalInputBox
import net.mugdho.merchant.ui.components.WebPortalPalette
import net.mugdho.merchant.ui.components.formatBdt
import net.mugdho.merchant.ui.components.formatDateTimeCompact

@Composable
fun HistoryScreen(
    items: List<MatchedEventItem>,
    isLoading: Boolean,
    palette: WebPortalPalette,
) {
    var search by remember { mutableStateOf("") }
    var gatewayFilter by remember { mutableStateOf("all") }

    val filtered = remember(items, search, gatewayFilter) {
        val q = search.trim().lowercase()
        items.filter { item ->
            val gwOk = gatewayFilter == "all" || item.gateway.equals(gatewayFilter, ignoreCase = true)
            val qOk = q.isEmpty() ||
                item.trxId.lowercase().contains(q) ||
                item.customerName.lowercase().contains(q) ||
                item.customerCode.lowercase().contains(q) ||
                item.senderPhone.lowercase().contains(q)
            gwOk && qOk
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        WebPortalInputBox(
            value = search,
            onValueChange = { search = it },
            placeholder = "Search customer, ID, TrxID...",
            leadingIcon = Icons.Rounded.Search,
            palette = palette,
        )

        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            listOf("all" to "All", "bkash" to "bKash", "nagad" to "Nagad", "rocket" to "Rocket", "upay" to "Upay").forEach { (key, label) ->
                val selected = gatewayFilter == key
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = if (selected) palette.emeraldPrimary else palette.sheetBg,
                    border = BorderStroke(1.dp, if (selected) palette.emeraldPrimary else palette.sheetBorder),
                    modifier = Modifier.clickable { gatewayFilter = key }
                ) {
                    Text(
                        label,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (selected) Color.White else palette.labelText,
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp)
                    )
                }
            }
        }

        if (isLoading && items.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = palette.emeraldPrimary)
            }
        } else if (filtered.isEmpty()) {
            StudioCard(palette = palette) {
                Column(modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("No Matched Payments Found", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    Text("Matched MFS settlements will sync cleanly here.", fontSize = 12.sp, color = palette.mutedText)
                }
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(filtered, key = { it.eventId }) { item ->
                    StudioCard(palette = palette) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    "${item.customerName} (#${item.customerCode.ifBlank { "—" }})",
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = palette.primaryText
                                )
                                Text(
                                    "${item.gateway.uppercase()} · ${if (item.paymentChannel == "send_money") "Send Money" else "Merchant Pay"} · ${item.trxId}",
                                    fontSize = 11.sp,
                                    color = palette.mutedText,
                                    modifier = Modifier.padding(top = 2.dp)
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(formatBdt(item.amount), fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                                Text(formatDateTimeCompact(item.receivedAt), fontSize = 11.sp, color = palette.mutedText)
                            }
                        }
                        if (item.senderPhone.isNotBlank() || item.reference.isNotBlank()) {
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                "From ${item.senderPhone.ifBlank { "—" }} · Ref: ${item.reference.ifBlank { "Manual" }}",
                                fontSize = 11.sp,
                                color = palette.mutedText
                            )
                        }
                    }
                }
            }
        }
    }
}
