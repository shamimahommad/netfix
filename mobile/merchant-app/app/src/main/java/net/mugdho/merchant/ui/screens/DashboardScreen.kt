package net.mugdho.merchant.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.AddCircle
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Payment
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.Tag
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.mugdho.merchant.core.model.MerchantDashboardData
import net.mugdho.merchant.core.repository.ApiResult
import net.mugdho.merchant.core.repository.MerchantRepository
import net.mugdho.merchant.core.storage.PendingMfsPayload
import net.mugdho.merchant.core.storage.TokenStore
import net.mugdho.merchant.ui.components.Emerald3DPushButton
import net.mugdho.merchant.ui.components.StudioCard
import net.mugdho.merchant.ui.components.WebPortalInputBox
import net.mugdho.merchant.ui.components.WebPortalPalette
import net.mugdho.merchant.ui.components.formatBdt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardScreen(
    data: MerchantDashboardData,
    pendingOfflineCount: Int,
    lastDiagnostic: String,
    isXiaomiDevice: Boolean,
    smsPermissionGranted: Boolean,
    notifPermissionGranted: Boolean,
    batteryOptimizationIgnored: Boolean,
    repository: MerchantRepository,
    tokenStore: TokenStore,
    palette: WebPortalPalette,
    onRequestSmsPermission: () -> Unit,
    onOpenNotificationSettings: () -> Unit,
    onRequestBatteryOptimization: () -> Unit,
    onOpenMiuiAutostart: () -> Unit,
    onOpenMiuiPermissions: () -> Unit,
    onScanInboxNow: () -> Unit,
    onNavigateToUnmatched: () -> Unit,
    onRefreshAll: () -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var showManualSheet by remember { mutableStateOf(false) }
    var manualGateway by remember { mutableStateOf("bkash") }
    var manualChannel by remember { mutableStateOf("merchant_payment") }
    var manualAmount by remember { mutableStateOf("") }
    var manualTrxId by remember { mutableStateOf("") }
    var manualSender by remember { mutableStateOf("") }
    var manualRef by remember { mutableStateOf("") }
    var submittingManual by remember { mutableStateOf(false) }

    val listenerReady = (tokenStore.isSmsListenerEnabled() && smsPermissionGranted) ||
        (tokenStore.isNotificationListenerEnabled() && notifPermissionGranted)

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Live MFS Capture Status Card
        StudioCard(palette = palette) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = if (listenerReady) palette.emeraldPrimary.copy(alpha = 0.14f) else palette.amberText.copy(alpha = 0.14f),
                        modifier = Modifier.size(42.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = if (listenerReady) Icons.Rounded.NotificationsActive else Icons.Rounded.Warning,
                                contentDescription = null,
                                tint = if (listenerReady) palette.emeraldText else palette.amberText,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                    }
                    Spacer(modifier = Modifier.width(12.dp))
                    Column {
                        Text(
                            text = if (listenerReady) "MFS Auto-Capture Active" else "Enable SMS or App Listener",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold,
                            color = palette.primaryText
                        )
                        Text(
                            text = if (listenerReady) {
                                "Listening for bKash, Nagad, Rocket & Upay credits"
                            } else {
                                "Grant SMS or Notification access to capture incoming MFS payments automatically"
                            },
                            fontSize = 12.sp,
                            color = palette.mutedText
                        )
                    }
                }
            }

            if (lastDiagnostic.isNotBlank()) {
                Spacer(modifier = Modifier.height(10.dp))
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = palette.wellBg,
                    border = BorderStroke(1.dp, palette.fieldBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = lastDiagnostic,
                        fontSize = 11.sp,
                        color = palette.labelText,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                    )
                }
            }

            if (isXiaomiDevice) {
                Spacer(modifier = Modifier.height(10.dp))
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = palette.amberText.copy(alpha = 0.09f),
                    border = BorderStroke(1.dp, palette.amberText.copy(alpha = 0.28f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.Security, contentDescription = null, tint = palette.amberText, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                "Xiaomi / Redmi Setup (Required for Background SMS)",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = palette.primaryText
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            Surface(
                                shape = RoundedCornerShape(9.dp),
                                color = palette.sheetBg,
                                border = BorderStroke(1.dp, palette.fieldBorder),
                                modifier = Modifier.weight(1f).clickable { onOpenMiuiAutostart() }
                            ) {
                                Text(
                                    "1. Autostart",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.skyText,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                                )
                            }
                            Surface(
                                shape = RoundedCornerShape(9.dp),
                                color = palette.sheetBg,
                                border = BorderStroke(1.dp, palette.fieldBorder),
                                modifier = Modifier.weight(1f).clickable { onOpenMiuiPermissions() }
                            ) {
                                Text(
                                    "2. Service SMS",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.emeraldText,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                                )
                            }
                        }
                    }
                }
            }

            if (!smsPermissionGranted || !notifPermissionGranted || !batteryOptimizationIgnored) {
                Spacer(modifier = Modifier.height(12.dp))
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (!smsPermissionGranted || !notifPermissionGranted) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (!smsPermissionGranted) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = palette.emeraldPrimary.copy(alpha = 0.14f),
                                    border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.35f)),
                                    modifier = Modifier.weight(1f).clickable { onRequestSmsPermission() }
                                ) {
                                    Text(
                                        "Allow SMS",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.emeraldText,
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                                    )
                                }
                            }
                            if (!notifPermissionGranted) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = palette.skyText.copy(alpha = 0.14f),
                                    border = BorderStroke(1.dp, palette.skyText.copy(alpha = 0.35f)),
                                    modifier = Modifier.weight(1f).clickable { onOpenNotificationSettings() }
                                ) {
                                    Text(
                                        "Allow Notifications",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = palette.skyText,
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                                    )
                                }
                            }
                        }
                    }
                    if (!batteryOptimizationIgnored) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = palette.amberText.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, palette.amberText.copy(alpha = 0.35f)),
                            modifier = Modifier.fillMaxWidth().clickable { onRequestBatteryOptimization() }
                        ) {
                            Text(
                                "Allow Unrestricted Background & Battery Access (Recommended)",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.amberText,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                            )
                        }
                    }
                }
            }
        }

        // Reseller Wallet Balance Notice Card
        if (!data.isAdmin) {
            StudioCard(palette = palette) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            Icons.Rounded.AccountBalanceWallet,
                            contentDescription = null,
                            tint = palette.emeraldText,
                            modifier = Modifier.size(22.dp)
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Column {
                            Text("Reseller Wallet Balance", fontSize = 12.sp, color = palette.mutedText)
                            Text(formatBdt(data.walletBalance), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        }
                    }
                    Text(
                        "Required for auto-renew",
                        fontSize = 11.sp,
                        color = palette.mutedText
                    )
                }
            }
        }

        // Metrics Grid
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                Text("Today Matched", fontSize = 11.sp, color = palette.mutedText, fontWeight = FontWeight.SemiBold)
                Spacer(modifier = Modifier.height(6.dp))
                Text(formatBdt(data.todayMatchedAmount), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
                Text("${data.todayMatchedCount} transaction(s)", fontSize = 11.sp, color = palette.mutedText, modifier = Modifier.padding(top = 2.dp))
            }

            StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                Text("This Month", fontSize = 11.sp, color = palette.mutedText, fontWeight = FontWeight.SemiBold)
                Spacer(modifier = Modifier.height(6.dp))
                Text(formatBdt(data.monthMatchedAmount), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                Text("Auto & Reconciled", fontSize = 11.sp, color = palette.mutedText, modifier = Modifier.padding(top = 2.dp))
            }
        }

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            StudioCard(
                palette = palette,
                modifier = Modifier
                    .weight(1f)
                    .clickable { onNavigateToUnmatched() }
            ) {
                Text("Unmatched Queue", fontSize = 11.sp, color = palette.mutedText, fontWeight = FontWeight.SemiBold)
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    "${data.unmatchedCount} Pending",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (data.unmatchedCount > 0) palette.roseText else palette.emeraldText
                )
                Text(
                    if (data.unmatchedCount > 0) "${formatBdt(data.unmatchedAmount)} tap to assign" else "All settled cleanly",
                    fontSize = 11.sp,
                    color = palette.mutedText,
                    modifier = Modifier.padding(top = 2.dp)
                )
            }

            StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                Text("Offline Queue", fontSize = 11.sp, color = palette.mutedText, fontWeight = FontWeight.SemiBold)
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    "$pendingOfflineCount Queued",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (pendingOfflineCount > 0) palette.amberText else palette.primaryText
                )
                Text("Auto-syncs on network", fontSize = 11.sp, color = palette.mutedText, modifier = Modifier.padding(top = 2.dp))
            }
        }

        // Action Card: Manual Record / Offline Sync
        StudioCard(palette = palette) {
            Text("Quick Actions", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
            Spacer(modifier = Modifier.height(10.dp))
            Emerald3DPushButton(
                text = "Record / Match MFS Payment",
                isLoading = false,
                palette = palette,
                onClick = { showManualSheet = true }
            )
            Spacer(modifier = Modifier.height(10.dp))
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = palette.wellBg,
                border = BorderStroke(1.dp, palette.fieldBorder),
                modifier = Modifier.fillMaxWidth().clickable { onScanInboxNow() }
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Scan SMS Inbox Now", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                }
            }
            if (pendingOfflineCount > 0) {
                Spacer(modifier = Modifier.height(10.dp))
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = palette.wellBg,
                    border = BorderStroke(1.dp, palette.fieldBorder),
                    modifier = Modifier.fillMaxWidth().clickable {
                        scope.launch {
                            val synced = repository.flushPendingQueue()
                            onShowMessage("Synced $synced queued payment(s).")
                            onRefreshAll()
                        }
                    }
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Rounded.CloudUpload, contentDescription = null, tint = palette.skyText, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Sync $pendingOfflineCount Offline Payment(s) Now", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                    }
                }
            }
        }

        // Info note
        StudioCard(palette = palette) {
            Row(verticalAlignment = Alignment.Top) {
                Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = if (data.isAdmin) {
                        "Admin Mode: Customer payments matching by Ref automatically renew service, reactivate MikroTik, and split reseller/agent commission."
                    } else {
                        "Reseller Mode: Payments matching your downline customers verify your wallet balance before activating service."
                    },
                    fontSize = 12.sp,
                    color = palette.mutedText
                )
            }
        }
    }

    if (showManualSheet) {
        ModalBottomSheet(
            onDismissRequest = { if (!submittingManual) showManualSheet = false },
            containerColor = palette.sheetBg
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Record MFS Payment", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    IconButton(onClick = { if (!submittingManual) showManualSheet = false }) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close", tint = palette.mutedText)
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("bkash" to "bKash", "nagad" to "Nagad", "rocket" to "Rocket", "upay" to "Upay").forEach { (k, label) ->
                        FilterChip(
                            selected = manualGateway == k,
                            onClick = { manualGateway = k },
                            label = { Text(label, fontSize = 12.sp) }
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = manualChannel == "merchant_payment",
                        onClick = { manualChannel = "merchant_payment" },
                        label = { Text("Merchant Payment", fontSize = 12.sp) }
                    )
                    FilterChip(
                        selected = manualChannel == "send_money",
                        onClick = { manualChannel = "send_money" },
                        label = { Text("Send Money", fontSize = 12.sp) }
                    )
                }

                WebPortalInputBox(
                    value = manualAmount,
                    onValueChange = { manualAmount = it },
                    placeholder = "Amount (BDT)",
                    leadingIcon = Icons.Rounded.Payment,
                    palette = palette,
                    keyboardType = KeyboardType.Decimal,
                )

                WebPortalInputBox(
                    value = manualTrxId,
                    onValueChange = { manualTrxId = it },
                    placeholder = "Transaction ID (TrxID)",
                    leadingIcon = Icons.Rounded.ConfirmationNumber,
                    palette = palette,
                )

                WebPortalInputBox(
                    value = manualSender,
                    onValueChange = { manualSender = it },
                    placeholder = "Sender Mobile (optional)",
                    leadingIcon = Icons.Rounded.Phone,
                    palette = palette,
                    keyboardType = KeyboardType.Phone,
                )

                WebPortalInputBox(
                    value = manualRef,
                    onValueChange = { manualRef = it },
                    placeholder = "Customer Ref / ID / PPPoE (blank = Unmatched)",
                    leadingIcon = Icons.Rounded.Tag,
                    palette = palette,
                    imeAction = ImeAction.Done,
                )

                Spacer(modifier = Modifier.height(4.dp))
                Emerald3DPushButton(
                    text = "Submit & Auto-Match",
                    loadingText = "Processing",
                    isLoading = submittingManual,
                    palette = palette,
                    onClick = {
                        val amt = manualAmount.toDoubleOrNull() ?: 0.0
                        if (amt <= 0 || manualTrxId.isBlank()) {
                            onShowMessage("Enter a valid positive amount and Transaction ID.")
                            return@Emerald3DPushButton
                        }
                        submittingManual = true
                        scope.launch {
                            try {
                                val res = repository.ingestOrQueue(
                                    PendingMfsPayload(
                                        gateway = manualGateway,
                                        paymentChannel = manualChannel,
                                        sourceType = "manual",
                                        amount = amt,
                                        trxId = manualTrxId.trim().uppercase(),
                                        senderPhone = manualSender.trim(),
                                        reference = manualRef.trim(),
                                        allowPhoneMatch = tokenStore.isMatchByPhoneEnabled(),
                                    )
                                )
                                when (res) {
                                    is ApiResult.Success -> {
                                        showManualSheet = false
                                        manualAmount = ""
                                        manualTrxId = ""
                                        manualSender = ""
                                        manualRef = ""
                                        onShowMessage(res.data.message ?: "Recorded.")
                                        onRefreshAll()
                                    }
                                    is ApiResult.Error -> onShowMessage(res.message)
                                }
                            } finally {
                                submittingManual = false
                            }
                        }
                    }
                )
            }
        }
    }
}
