package net.mugdho.merchant.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import net.mugdho.merchant.BuildConfig
import net.mugdho.merchant.core.storage.TokenStore
import net.mugdho.merchant.ui.components.StudioCard
import net.mugdho.merchant.ui.components.WebPortalPalette

@Composable
fun SettingsScreen(
    tokenStore: TokenStore,
    themePreference: String,
    smsPermissionGranted: Boolean,
    notifPermissionGranted: Boolean,
    batteryOptimizationIgnored: Boolean,
    palette: WebPortalPalette,
    onRequestSmsPermission: () -> Unit,
    onOpenNotificationSettings: () -> Unit,
    onToggleKeepAlive: (Boolean) -> Unit,
    onRequestBatteryOptimization: () -> Unit,
    onOpenAppSettings: () -> Unit,
    onOpenMiuiAutostart: () -> Unit,
    onOpenMiuiPermissions: () -> Unit,
    onCheckUpdate: () -> Unit,
    onSignOut: () -> Unit,
) {
    var smsEnabled by remember { mutableStateOf(tokenStore.isSmsListenerEnabled()) }
    var notifEnabled by remember { mutableStateOf(tokenStore.isNotificationListenerEnabled()) }
    var keepAliveEnabled by remember { mutableStateOf(tokenStore.isKeepAliveEnabled()) }
    var merchantPayEnabled by remember { mutableStateOf(tokenStore.isMerchantPaymentEnabled()) }
    var sendMoneyEnabled by remember { mutableStateOf(tokenStore.isSendMoneyEnabled()) }
    var matchByPhone by remember { mutableStateOf(tokenStore.isMatchByPhoneEnabled()) }

    var bkashEnabled by remember { mutableStateOf(tokenStore.isProviderEnabled("bkash")) }
    var nagadEnabled by remember { mutableStateOf(tokenStore.isProviderEnabled("nagad")) }
    var rocketEnabled by remember { mutableStateOf(tokenStore.isProviderEnabled("rocket")) }
    var upayEnabled by remember { mutableStateOf(tokenStore.isProviderEnabled("upay")) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        StudioCard(palette = palette) {
            Text("Payment Capture Sources", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
            Text(
                "Only official bKash, Nagad, Rocket and Upay incoming payment alerts are read. Personal SMS & OTPs are ignored.",
                fontSize = 11.sp,
                color = palette.mutedText,
                modifier = Modifier.padding(top = 2.dp, bottom = 10.dp)
            )

            SettingSwitchRow(
                title = "SMS Payment Listener",
                subtitle = if (smsPermissionGranted) "Permission granted" else "Tap to allow SMS read access",
                checked = smsEnabled,
                palette = palette,
                onCheckedChange = {
                    smsEnabled = it
                    tokenStore.setSmsListenerEnabled(it)
                    if (it && !smsPermissionGranted) onRequestSmsPermission()
                }
            )
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 8.dp))
            SettingSwitchRow(
                title = "Wallet Notification Listener",
                subtitle = if (notifPermissionGranted) "Notification listener active" else "Tap to open Notification Access settings",
                checked = notifEnabled,
                palette = palette,
                onCheckedChange = {
                    notifEnabled = it
                    tokenStore.setNotificationListenerEnabled(it)
                    if (it && !notifPermissionGranted) onOpenNotificationSettings()
                }
            )
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 8.dp))
            SettingSwitchRow(
                title = "Keep Background Service Active",
                subtitle = "Prevents capture from stopping when swiped from Recents",
                checked = keepAliveEnabled,
                palette = palette,
                onCheckedChange = {
                    keepAliveEnabled = it
                    tokenStore.setKeepAliveEnabled(it)
                    onToggleKeepAlive(it)
                }
            )
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 8.dp))
            Row(
                modifier = Modifier.fillMaxWidth().clickable { onRequestBatteryOptimization() },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                    Text("Unrestricted Battery Access", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                    Text(
                        if (batteryOptimizationIgnored) "Enabled — background sync runs unrestricted" else "Tap to disable battery restriction",
                        fontSize = 11.sp,
                        color = if (batteryOptimizationIgnored) palette.emeraldText else palette.amberText
                    )
                }
                Text(
                    if (batteryOptimizationIgnored) "OK" else "Enable",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = palette.emeraldText
                )
            }
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 8.dp))
            Row(
                modifier = Modifier.fillMaxWidth().clickable { onOpenMiuiAutostart() },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                    Text("MIUI / Redmi Autostart", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                    Text("Allow Mugdho Merchant to auto-start in background on Xiaomi/Redmi", fontSize = 11.sp, color = palette.mutedText)
                }
                Text("Open", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.skyText)
            }
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 8.dp))
            Row(
                modifier = Modifier.fillMaxWidth().clickable { onOpenMiuiPermissions() },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                    Text("MIUI Service SMS & Other Permissions", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                    Text("Enable 'Service SMS' & 'Start in background' so 16247 / bKash / Nagad SMS are readable", fontSize = 11.sp, color = palette.mutedText)
                }
                Text("Allow", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
            }
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 8.dp))
            Row(
                modifier = Modifier.fillMaxWidth().clickable { onOpenAppSettings() },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                    Text("App Info & Battery Saver", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                    Text("Set Battery Saver to 'No restrictions' and Lock app in Recents", fontSize = 11.sp, color = palette.mutedText)
                }
                Text("Open", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.skyText)
            }
        }

        StudioCard(palette = palette) {
            Text("Supported Payment Channels", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
            Spacer(modifier = Modifier.height(10.dp))

            SettingSwitchRow(
                title = "Merchant Payment",
                subtitle = "Accept official Merchant account payments",
                checked = merchantPayEnabled,
                palette = palette,
                onCheckedChange = {
                    merchantPayEnabled = it
                    tokenStore.setMerchantPaymentEnabled(it)
                }
            )
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 8.dp))
            SettingSwitchRow(
                title = "Personal Send Money",
                subtitle = "Accept Personal Send Money & Cash-In credits with Ref",
                checked = sendMoneyEnabled,
                palette = palette,
                onCheckedChange = {
                    sendMoneyEnabled = it
                    tokenStore.setSendMoneyEnabled(it)
                }
            )
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 8.dp))
            SettingSwitchRow(
                title = "Match by Sender Mobile",
                subtitle = "Match customer phone number automatically when Ref is empty",
                checked = matchByPhone,
                palette = palette,
                onCheckedChange = {
                    matchByPhone = it
                    tokenStore.setMatchByPhoneEnabled(it)
                }
            )
        }

        StudioCard(palette = palette) {
            Text("MFS Providers", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
            Spacer(modifier = Modifier.height(10.dp))

            SettingSwitchRow("bKash", "Official bKash payments", bkashEnabled, palette) {
                bkashEnabled = it; tokenStore.setProviderEnabled("bkash", it)
            }
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 6.dp))
            SettingSwitchRow("Nagad", "Official Nagad payments", nagadEnabled, palette) {
                nagadEnabled = it; tokenStore.setProviderEnabled("nagad", it)
            }
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 6.dp))
            SettingSwitchRow("Rocket (DBBL)", "Official Rocket payments", rocketEnabled, palette) {
                rocketEnabled = it; tokenStore.setProviderEnabled("rocket", it)
            }
            HorizontalDivider(color = palette.fieldBorder, modifier = Modifier.padding(vertical = 6.dp))
            SettingSwitchRow("Upay", "Official Upay payments", upayEnabled, palette) {
                upayEnabled = it; tokenStore.setProviderEnabled("upay", it)
            }
        }

        StudioCard(palette = palette) {
            Text("Appearance & App Info", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
            Spacer(modifier = Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                listOf("system" to "System", "light" to "Light", "dark" to "Dark").forEach { (mode, label) ->
                    val selected = themePreference == mode
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = if (selected) palette.emeraldPrimary else palette.wellBg,
                        border = BorderStroke(1.dp, if (selected) palette.emeraldPrimary else palette.fieldBorder),
                        modifier = Modifier.weight(1f).clickable { tokenStore.setThemeMode(mode) }
                    ) {
                        Text(
                            label,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (selected) Color.White else palette.primaryText,
                            modifier = Modifier.padding(vertical = 10.dp, horizontal = 8.dp)
                        )
                    }
                }
            }
            Spacer(modifier = Modifier.height(12.dp))
            Row(
                modifier = Modifier.fillMaxWidth().clickable { onCheckUpdate() },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column {
                    Text("App Version", fontSize = 12.sp, color = palette.mutedText)
                    Text("v${BuildConfig.VERSION_NAME} (Build ${BuildConfig.VERSION_CODE})", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                }
                Text("Check Update", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = palette.emeraldText)
            }
            Spacer(modifier = Modifier.height(14.dp))
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = palette.roseText.copy(alpha = 0.12f),
                border = BorderStroke(1.dp, palette.roseText.copy(alpha = 0.35f)),
                modifier = Modifier.fillMaxWidth().clickable { onSignOut() }
            ) {
                Row(modifier = Modifier.padding(vertical = 12.dp), horizontalArrangement = Arrangement.Center) {
                    Text("Sign Out", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = palette.roseText)
                }
            }
        }
    }
}

@Composable
private fun SettingSwitchRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    palette: WebPortalPalette,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
            Text(subtitle, fontSize = 11.sp, color = palette.mutedText)
        }
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = palette.emeraldPrimary)
        )
    }
}
