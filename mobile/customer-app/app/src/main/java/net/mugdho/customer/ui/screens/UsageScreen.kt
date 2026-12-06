package net.mugdho.customer.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ShowChart
import androidx.compose.material.icons.rounded.AccessTime
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.FilterList
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.mugdho.customer.core.model.CustomerDashboardData
import net.mugdho.customer.core.model.LiveTrafficData
import net.mugdho.customer.core.model.SessionLogResponse
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository
import net.mugdho.customer.core.storage.TokenStore
import net.mugdho.customer.core.util.Formatters
import net.mugdho.customer.ui.components.PillTone
import net.mugdho.customer.ui.components.StudioCard
import net.mugdho.customer.ui.components.StudioStatusBadge
import net.mugdho.customer.ui.components.webPortalPalette
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UsageScreen(
    repository: MugdhoRepository,
    tokenStore: TokenStore,
    dashboard: CustomerDashboardData?,
    liveTraffic: LiveTrafficData?,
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

    var preset by remember { mutableStateOf("today") }
    var dropdownExpanded by remember { mutableStateOf(false) }
    var logData by remember { mutableStateOf<SessionLogResponse?>(null) }
    var initialLoading by remember { mutableStateOf(false) }
    var isPullRefreshing by remember { mutableStateOf(false) }
    val pullState = rememberPullToRefreshState()

    val presets = listOf(
        "today" to "Today",
        "yesterday" to "Yesterday",
        "this_week" to "This Week",
        "last_week" to "Last Week",
        "this_month" to "This Month",
        "last_month" to "Last Month",
        "all" to "All Time"
    )
    val selectedLabel = presets.firstOrNull { it.first == preset }?.second ?: "Today"

    fun loadLogs(selectedPreset: String = preset, fromPull: Boolean = false) {
        if (fromPull) isPullRefreshing = true else initialLoading = true
        scope.launch {
            try {
                when (val res = repository.getSessionLog(preset = selectedPreset)) {
                    is ApiResult.Success -> logData = res.data
                    is ApiResult.Error -> onShowMessage(res.message)
                }
            } finally {
                initialLoading = false
                isPullRefreshing = false
            }
        }
    }

    LaunchedEffect(preset) { loadLogs(preset, fromPull = false) }

    val isOnline = liveTraffic?.status?.let { it.equals("online", ignoreCase = true) }
        ?: dashboard?.network?.onlineStatus ?: false
    val pppoeUser = dashboard?.network?.username?.ifBlank { dashboard.customer.customerCode } ?: "—"
    val dlPair = Formatters.speedBps(if (isOnline) (liveTraffic?.effectiveDownloadBps ?: 0.0) else 0.0)
    val ulPair = Formatters.speedBps(if (isOnline) (liveTraffic?.effectiveUploadBps ?: 0.0) else 0.0)
    val totalMonthBytes = dashboard?.monthlyUsage?.totalBytes
        ?: ((dashboard?.monthlyUsage?.downloadBytes ?: 0L) + (dashboard?.monthlyUsage?.uploadBytes ?: 0L))
    val monthDownBytes = dashboard?.monthlyUsage?.downloadBytes ?: 0L
    val monthUpBytes = dashboard?.monthlyUsage?.uploadBytes ?: 0L
    val activeIp = liveTraffic?.ip?.takeIf { it.isNotBlank() }
        ?: liveTraffic?.currentIp?.takeIf { it.isNotBlank() && it != "—" }
        ?: dashboard?.router?.currentIp ?: "—"
    val activeUptime = liveTraffic?.uptime?.takeIf { it.isNotBlank() }
        ?: liveTraffic?.uptimeFormatted?.takeIf { it.isNotBlank() }
        ?: dashboard?.router?.uptimeFormatted ?: "0m"

    PullToRefreshBox(
        isRefreshing = isPullRefreshing,
        onRefresh = { loadLogs(preset, fromPull = true) },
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
            // 1. Header Card (CraftedCustomerReport.tsx)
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
                            Icon(Icons.AutoMirrored.Rounded.ShowChart, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(20.dp))
                            Text("Bandwidth & Session Report", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        }
                        Text("PPPoE Account: $pppoeUser", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = palette.mutedText)
                        Surface(
                            shape = CircleShape,
                            color = palette.wellBg,
                            border = BorderStroke(1.dp, palette.fieldBorder)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(7.dp)
                                        .clip(CircleShape)
                                        .background(if (isOnline) Color(0xFF10B981) else palette.subtleText)
                                )
                                Text("Live 3s telemetry", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = palette.labelText)
                            }
                        }
                    }
                }
            }

            // 2. 2x2 Live Telemetry Grid (CraftedCustomerReport.tsx — NO Router Node Name!)
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Icon(Icons.Rounded.ArrowDownward, contentDescription = null, tint = palette.skyText, modifier = Modifier.size(14.dp))
                                        Text("Live Download", fontSize = 11.sp, color = palette.mutedText)
                                    }
                                    Box(modifier = Modifier.size(6.dp).clip(CircleShape).background(palette.skyText))
                                }
                                Text(
                                    text = "${dlPair.first} ${dlPair.second}",
                                    fontSize = 19.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText
                                )
                                Text("Realtime downstream", fontSize = 10.sp, color = palette.subtleText)
                            }
                        }

                        StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Icon(Icons.Rounded.ArrowUpward, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(14.dp))
                                        Text("Live Upload", fontSize = 11.sp, color = palette.mutedText)
                                    }
                                    Box(modifier = Modifier.size(6.dp).clip(CircleShape).background(palette.emeraldText))
                                }
                                Text(
                                    text = "${ulPair.first} ${ulPair.second}",
                                    fontSize = 19.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText
                                )
                                Text("Realtime upstream", fontSize = 10.sp, color = palette.subtleText)
                            }
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Icon(Icons.Rounded.Router, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(14.dp))
                                        Text("Session", fontSize = 11.sp, color = palette.mutedText)
                                    }
                                    StudioStatusBadge(
                                        text = if (isOnline) "Active" else "Offline",
                                        tone = if (isOnline) PillTone.SUCCESS else PillTone.NEUTRAL,
                                        palette = palette
                                    )
                                }
                                Text(
                                    text = "IP: $activeIp",
                                    fontSize = 13.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text("Uptime: $activeUptime", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = palette.emeraldText)
                            }
                        }

                        StudioCard(palette = palette, modifier = Modifier.weight(1f)) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Icon(Icons.Rounded.BarChart, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(14.dp))
                                    Text("Month Total", fontSize = 11.sp, color = palette.mutedText)
                                }
                                Text(
                                    text = Formatters.bytes(totalMonthBytes),
                                    fontSize = 19.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText
                                )
                                Text(
                                    text = "↓ ${Formatters.bytes(monthDownBytes)} · ↑ ${Formatters.bytes(monthUpBytes)}",
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = palette.subtleText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
            }

            // 3. Date Range Filter Bar Dropdown (SessionDateRangeFilter.tsx — default Today!)
            item {
                StudioCard(palette = palette) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Icon(Icons.Rounded.FilterList, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(18.dp))
                                Text("Filter by Date:", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText)
                            }

                            Box {
                                Surface(
                                    modifier = Modifier.clickable { dropdownExpanded = true },
                                    shape = RoundedCornerShape(12.dp),
                                    color = palette.wellBg,
                                    border = BorderStroke(1.dp, palette.fieldBorder)
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Text(
                                            text = selectedLabel,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = palette.primaryText
                                        )
                                        Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "Select Date Range", tint = palette.mutedText, modifier = Modifier.size(16.dp))
                                    }
                                }
                                DropdownMenu(
                                    expanded = dropdownExpanded,
                                    onDismissRequest = { dropdownExpanded = false }
                                ) {
                                    presets.forEach { (key, label) ->
                                        DropdownMenuItem(
                                            text = {
                                                Text(
                                                    text = label,
                                                    fontWeight = if (key == preset) FontWeight.Bold else FontWeight.Normal,
                                                    color = if (key == preset) palette.emeraldText else palette.primaryText
                                                )
                                            },
                                            onClick = {
                                                preset = key
                                                dropdownExpanded = false
                                            }
                                        )
                                    }
                                }
                            }
                        }

                        logData?.summary?.let { summary ->
                            HorizontalDivider(color = palette.fieldBorder)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                SummaryChipBox(
                                    modifier = Modifier.weight(1f),
                                    label = "Used ($selectedLabel)",
                                    value = "${summary.totalUsageGb} GB",
                                    palette = palette
                                )
                                SummaryChipBox(
                                    modifier = Modifier.weight(1f),
                                    label = "Uptime",
                                    value = summary.totalUptimeFormatted,
                                    palette = palette
                                )
                                SummaryChipBox(
                                    modifier = Modifier.weight(1f),
                                    label = "Drops",
                                    value = "${summary.totalDisconnects}",
                                    palette = palette,
                                    valueColor = palette.roseText
                                )
                            }
                        }
                    }
                }
            }

            // Daily Usage Breakdown if non-empty
            val dailyList = logData?.summary?.dailyBreakdown.orEmpty()
            if (dailyList.isNotEmpty()) {
                item {
                    val maxGb = dailyList.maxOfOrNull { it.totalGb }?.coerceAtLeast(0.1) ?: 1.0
                    StudioCard(palette = palette) {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text("Daily Breakdown", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                            dailyList.take(10).forEach { day ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(Formatters.shortDate(day.date), fontSize = 11.sp, color = palette.labelText)
                                    Text(
                                        text = "${String.format(Locale.US, "%.2f", day.totalGb)} GB · ${day.uptimeFormatted}",
                                        fontSize = 11.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = palette.mutedText
                                    )
                                }
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(6.dp)
                                        .clip(CircleShape)
                                        .background(palette.fieldBg)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth((day.totalGb / maxGb).toFloat().coerceIn(0.03f, 1f))
                                            .height(6.dp)
                                            .clip(CircleShape)
                                            .background(palette.emeraldPrimary)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // 4. Connection & Disconnect Log Header + Mobile Rows
            item {
                StudioCard(palette = palette) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Rounded.AccessTime, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(17.dp))
                            Column {
                                Text("Connection & Disconnect Log", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                                Text("Active sessions, durations, and disconnect reasons", fontSize = 11.sp, color = palette.mutedText)
                            }
                        }
                    }
                }
            }

            val sessions = logData?.data.orEmpty()
            if (sessions.isEmpty() && !initialLoading) {
                item {
                    StudioCard(palette = palette) {
                        Text(
                            text = "No session logs found for $selectedLabel.",
                            fontSize = 12.sp,
                            color = palette.mutedText,
                            modifier = Modifier.padding(20.dp)
                        )
                    }
                }
            }

            items(sessions, key = { it.id }) { s ->
                val isActive = s.status.equals("active", ignoreCase = true)
                val reason = s.terminateCause?.takeIf { it.isNotBlank() } ?: if (isActive) "Online Now" else "Session Ended"
                StudioCard(palette = palette) {
                    Column(
                        modifier = Modifier.padding(15.dp),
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
                                Box(
                                    modifier = Modifier
                                        .size(7.dp)
                                        .clip(CircleShape)
                                        .background(if (isActive) Color(0xFF10B981) else palette.subtleText)
                                )
                                Text(
                                    text = if (isActive) "Active Session" else "Ended Session",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (isActive) palette.emeraldText else palette.mutedText
                                )
                            }
                            Surface(
                                shape = CircleShape,
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.fieldBorder)
                            ) {
                                Text(
                                    text = reason,
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = palette.labelText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                        }

                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Duration", fontSize = 12.sp, color = palette.mutedText)
                            Text(s.durationFormatted, fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Data", fontSize = 12.sp, color = palette.mutedText)
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("↓ ${Formatters.bytes(s.downloadBytes)}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = palette.skyText)
                                Text("/", fontSize = 12.sp, color = palette.subtleText)
                                Text("↑ ${Formatters.bytes(s.uploadBytes)}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = palette.emeraldText)
                            }
                        }
                        HorizontalDivider(color = palette.fieldBorder.copy(alpha = 0.6f))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("IP: ${s.framedIp ?: "—"}", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = palette.subtleText)
                            Text(Formatters.dateTime(s.connectedAt), fontSize = 11.sp, color = palette.subtleText)
                        }
                    }
                }
            }
        }
        }
    }
}

@Composable
private fun SummaryChipBox(
    modifier: Modifier = Modifier,
    label: String,
    value: String,
    palette: net.mugdho.customer.ui.components.WebPortalPalette,
    valueColor: Color? = null,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = palette.wellBg,
        border = BorderStroke(1.dp, palette.fieldBorder)
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text(label, fontSize = 10.sp, color = palette.mutedText, maxLines = 1)
            Text(
                text = value,
                fontSize = 13.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                color = valueColor ?: palette.primaryText,
                maxLines = 1
            )
        }
    }
}
