package net.mugdho.customer.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.mugdho.customer.core.model.CustomerTicket
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository
import net.mugdho.customer.core.storage.TokenStore
import net.mugdho.customer.core.util.Formatters
import net.mugdho.customer.ui.components.Emerald3DPushButton
import net.mugdho.customer.ui.components.PillTone
import net.mugdho.customer.ui.components.StudioCard
import net.mugdho.customer.ui.components.StudioStatusBadge
import net.mugdho.customer.ui.components.WebAlertBanner
import net.mugdho.customer.ui.components.WebPortalInputBox
import net.mugdho.customer.ui.components.webPortalPalette

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun SupportScreen(
    repository: MugdhoRepository,
    tokenStore: TokenStore,
    supportPhone: String?,
    onCallSupport: (String) -> Unit,
    onOpenRemoteRouter: () -> Unit = {},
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

    var tickets by remember { mutableStateOf<List<CustomerTicket>>(emptyList()) }
    var initialLoading by remember { mutableStateOf(false) }
    var isPullRefreshing by remember { mutableStateOf(false) }
    val pullState = rememberPullToRefreshState()
    var showCreateSheet by remember { mutableStateOf(false) }
    var issueTitle by remember { mutableStateOf("") }
    var issueDescription by remember { mutableStateOf("") }
    var createError by remember { mutableStateOf<String?>(null) }
    var submitting by remember { mutableStateOf(false) }

    val quickTopics = listOf(
        "No Internet / Red LOS Light",
        "Slow Speed / High Ping",
        "Router / Wi-Fi Password Help",
        "Billing Inquiry"
    )

    fun loadTickets(fromPull: Boolean = false) {
        if (fromPull) isPullRefreshing = true else initialLoading = true
        scope.launch {
            try {
                when (val res = repository.getTickets()) {
                    is ApiResult.Success -> tickets = res.data
                    is ApiResult.Error -> onShowMessage(res.message)
                }
            } finally {
                initialLoading = false
                isPullRefreshing = false
            }
        }
    }

    LaunchedEffect(Unit) { loadTickets(fromPull = false) }

    fun submitTicket() {
        if (issueTitle.trim().length < 3) {
            createError = "Subject / Title must be at least 3 characters."
            return
        }
        submitting = true
        createError = null
        scope.launch {
            val res = repository.createTicket(issueTitle, issueDescription)
            submitting = false
            when (res) {
                is ApiResult.Success -> {
                    showCreateSheet = false
                    issueTitle = ""
                    issueDescription = ""
                    onShowMessage("Support ticket submitted successfully.")
                    loadTickets()
                }
                is ApiResult.Error -> createError = res.message
            }
        }
    }

    PullToRefreshBox(
        isRefreshing = isPullRefreshing,
        onRefresh = { loadTickets(fromPull = true) },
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
            // Header Card (CustomerTicketPage.tsx)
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
                            Icon(Icons.Rounded.ConfirmationNumber, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(20.dp))
                            Text("Support Tickets & Inquiries", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        }
                        Text(
                            text = "Submit connection or billing requests directly to your ISP support desk",
                            fontSize = 12.sp,
                            color = palette.mutedText
                        )

                        Emerald3DPushButton(
                            text = "Open Ticket",
                            loadingText = "",
                            isLoading = false,
                            palette = palette,
                            leadingIcon = Icons.Rounded.Add,
                            onClick = {
                                createError = null
                                showCreateSheet = true
                            }
                        )

                        if (!supportPhone.isNullOrBlank()) {
                            Surface(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(42.dp)
                                    .clickable { onCallSupport(supportPhone) },
                                shape = RoundedCornerShape(14.dp),
                                color = palette.wellBg,
                                border = BorderStroke(1.dp, palette.fieldBorder)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxSize(),
                                    horizontalArrangement = Arrangement.Center,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(Icons.Rounded.Call, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.size(6.dp))
                                    Text("Call Support Desk ($supportPhone)", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText)
                                }
                            }
                        }

                        Surface(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(42.dp)
                                .clickable { onOpenRemoteRouter() },
                            shape = RoundedCornerShape(14.dp),
                            color = palette.emeraldPrimary.copy(alpha = 0.10f),
                            border = BorderStroke(1.dp, palette.emeraldPrimary.copy(alpha = 0.35f))
                        ) {
                            Row(
                                modifier = Modifier.fillMaxSize(),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Rounded.Router, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.size(6.dp))
                                Text("Router Remote Support (6-Digit Code)", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.emeraldText)
                            }
                        }
                    }
                }
            }

            if (tickets.isEmpty() && !initialLoading) {
                item {
                    StudioCard(palette = palette) {
                        Text(
                            text = "No active technical tickets logged.",
                            fontSize = 13.sp,
                            color = palette.mutedText,
                            modifier = Modifier.padding(20.dp)
                        )
                    }
                }
            }

            items(tickets, key = { it.ticketId }) { ticket ->
                val tone = when (ticket.status.lowercase()) {
                    "resolved", "closed" -> PillTone.SUCCESS
                    "in_progress" -> PillTone.INFO
                    else -> PillTone.WARNING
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
                            Text(ticket.ticketNumber, fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.emeraldText)
                            StudioStatusBadge(
                                text = ticket.status.replace('_', ' '),
                                tone = tone,
                                palette = palette,
                                showDot = true
                            )
                        }
                        Text(ticket.title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                        if (ticket.description.isNotBlank()) {
                            Text(ticket.description, fontSize = 12.sp, color = palette.mutedText)
                        }
                        HorizontalDivider(color = palette.fieldBorder)
                        Text("Created ${Formatters.dateTime(ticket.createdAt)}", fontSize = 11.sp, color = palette.subtleText)
                    }
                }
            }
        }
        }
    }

    if (showCreateSheet) {
        ModalBottomSheet(
            onDismissRequest = { if (!submitting) showCreateSheet = false },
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
                    Text("Open Support Ticket", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                    IconButton(onClick = { if (!submitting) showCreateSheet = false }) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close", tint = palette.mutedText)
                    }
                }

                WebAlertBanner(errorMsg = createError, isDark = isDark, onDismiss = { createError = null })

                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    quickTopics.forEach { topic ->
                        val selected = issueTitle == topic
                        Surface(
                            modifier = Modifier.clickable { issueTitle = topic; createError = null },
                            shape = RoundedCornerShape(50),
                            color = if (selected) palette.emeraldPrimary.copy(alpha = 0.14f) else palette.wellBg,
                            border = BorderStroke(1.dp, if (selected) palette.emeraldPrimary else palette.fieldBorder)
                        ) {
                            Text(
                                text = topic,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                                color = if (selected) palette.emeraldText else palette.labelText,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                }

                Text("Subject / Issue Title", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = palette.labelText)
                WebPortalInputBox(
                    value = issueTitle,
                    onValueChange = { issueTitle = it; createError = null },
                    placeholder = "e.g. Red LOS light on ONU",
                    leadingIcon = Icons.Rounded.ConfirmationNumber,
                    palette = palette
                )

                Text("Details (optional)", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = palette.labelText)
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = palette.fieldBg,
                    border = BorderStroke(1.dp, palette.fieldBorder),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(104.dp)
                ) {
                    Box(modifier = Modifier.padding(14.dp)) {
                        if (issueDescription.isEmpty()) {
                            Text("Describe router status, red light, slow speed times...", fontSize = 13.sp, color = palette.iconMuted)
                        }
                        BasicTextField(
                            value = issueDescription,
                            onValueChange = { issueDescription = it },
                            textStyle = TextStyle(color = palette.primaryText, fontSize = 14.sp),
                            cursorBrush = SolidColor(palette.emeraldPrimary),
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }

                Emerald3DPushButton(
                    text = "Submit Ticket",
                    loadingText = "Submitting",
                    isLoading = submitting,
                    palette = palette,
                    onClick = { submitTicket() }
                )
            }
        }
    }
}
