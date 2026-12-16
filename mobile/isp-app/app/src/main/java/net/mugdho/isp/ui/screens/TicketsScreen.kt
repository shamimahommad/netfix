package net.mugdho.isp.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.mugdho.isp.core.model.CustomerListItem
import net.mugdho.isp.core.repository.ApiResult
import net.mugdho.isp.core.repository.IspRepository
import net.mugdho.isp.core.state.IspStore
import net.mugdho.isp.ui.components.CircleIconButton
import net.mugdho.isp.ui.components.CompactOutlinedButton
import net.mugdho.isp.ui.components.Emerald3DPushButton
import net.mugdho.isp.ui.components.PageTopBar
import net.mugdho.isp.ui.components.StatusPill
import net.mugdho.isp.ui.components.StudioCard
import net.mugdho.isp.ui.components.StudioFab
import net.mugdho.isp.ui.components.WebPortalInputBox
import net.mugdho.isp.ui.components.WebPortalPalette
import net.mugdho.isp.ui.components.formatDateTimeCompact

private val TICKET_FILTERS = listOf(
    "all" to "All",
    "open" to "Open",
    "in_progress" to "In Progress",
    "resolved" to "Resolved",
    "closed" to "Closed",
)

@Composable
fun TicketsScreen(
    store: IspStore,
    repository: IspRepository,
    palette: WebPortalPalette,
    onBack: (() -> Unit)? = null,
    onOpenCustomer: (CustomerListItem) -> Unit,
    onShowMessage: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    val tickets by store.tickets.collectAsState()
    val metrics by store.ticketMetrics.collectAsState()
    val ticketsLoaded by store.ticketsLoaded.collectAsState()

    var filter by rememberSaveable { mutableStateOf("all") }
    var search by rememberSaveable { mutableStateOf("") }
    var loading by remember { mutableStateOf(!ticketsLoaded) }
    var busyTicketId by remember { mutableStateOf<String?>(null) }
    var showCreateDialog by remember { mutableStateOf(false) }

    fun loadTickets(forceSpinner: Boolean = false) {
        if (forceSpinner || !ticketsLoaded) loading = true
        scope.launch {
            when (val res = repository.getTickets(status = filter, search = search.ifBlank { null })) {
                is ApiResult.Success -> store.setTickets(res.data.tickets, res.data.metrics)
                is ApiResult.Error -> onShowMessage(res.message)
            }
            loading = false
        }
    }

    LaunchedEffect(filter) {
        loadTickets(forceSpinner = filter != "all" || !ticketsLoaded)
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize()) {
            if (onBack != null) {
                PageTopBar(
                    title = "Support Tickets",
                    subtitle = "Open, assign & resolve client tickets",
                    palette = palette,
                    onBack = onBack
                )
            }
            Surface(
                color = palette.sheetBg,
                border = BorderStroke(1.dp, palette.sheetBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TicketMetricChip("Open", metrics.open, palette.roseText, palette, Modifier.weight(1f))
                        TicketMetricChip("Working", metrics.inProgress, palette.amberText, palette, Modifier.weight(1f))
                        TicketMetricChip("Solved", metrics.resolved + metrics.closed, palette.emeraldText, palette, Modifier.weight(1f))
                    }
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(modifier = Modifier.weight(1f)) {
                            WebPortalInputBox(
                                value = search,
                                onValueChange = { search = it },
                                placeholder = "Search tickets or client...",
                                leadingIcon = Icons.Rounded.Search,
                                palette = palette,
                                imeAction = ImeAction.Search,
                                onDone = { loadTickets(true) }
                            )
                        }
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = palette.btnEmeraldBg,
                            border = if (palette.isDark) BorderStroke(1.dp, palette.btnEmeraldBorder) else null,
                            modifier = Modifier
                                .height(46.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable { loadTickets(true) }
                        ) {
                            Box(modifier = Modifier.padding(horizontal = 14.dp), contentAlignment = Alignment.Center) {
                                Text("Go", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.btnEmeraldText)
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        TICKET_FILTERS.forEach { (key, label) ->
                            val sel = filter == key
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                                border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                                modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable { filter = key }
                            ) {
                                Text(
                                    label,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (sel) palette.btnEmeraldText else palette.labelText,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }
                }
            }

            if (loading && tickets.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = palette.emeraldPrimary)
                }
            } else if (tickets.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                    StudioCard(palette = palette) {
                        Text("No support tickets", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text("All caught up! Tap + to log a field complaint or ticket.", fontSize = 12.sp, color = palette.mutedText)
                    }
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 84.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(tickets, key = { it.ticketId }) { ticket ->
                        val statusColor = when (ticket.status.lowercase()) {
                            "open" -> palette.roseText
                            "in_progress" -> palette.amberText
                            else -> palette.emeraldText
                        }
                        val priorityColor = when (ticket.priority.lowercase()) {
                            "critical", "high" -> palette.roseText
                            "medium" -> palette.amberText
                            else -> palette.skyText
                        }

                        StudioCard(
                            palette = palette,
                            onClick = if (ticket.customerId.isNotBlank()) {
                                {
                                    onOpenCustomer(
                                        CustomerListItem(
                                            customerId = ticket.customerId,
                                            customerCode = ticket.customerCode ?: "",
                                            fullName = ticket.customerName ?: "Client",
                                            phone = ticket.customerPhone,
                                        )
                                    )
                                }
                            } else null
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = ticket.title,
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = palette.primaryText,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "${ticket.customerName ?: "Client"} (#${ticket.customerCode ?: ticket.customerId})",
                                        fontSize = 11.sp,
                                        color = palette.mutedText
                                    )
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    StatusPill(text = ticket.priority.uppercase(), color = priorityColor)
                                    StatusPill(text = ticket.status.replace("_", " ").replaceFirstChar { it.uppercase() }, color = statusColor)
                                }
                            }

                            if (ticket.description.isNotBlank()) {
                                Spacer(modifier = Modifier.height(8.dp))
                                Text(
                                    text = ticket.description,
                                    fontSize = 12.sp,
                                    color = palette.labelText,
                                    maxLines = 3,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }

                            if (!ticket.installationAddress.isNullOrBlank()) {
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(text = "Location: ${ticket.installationAddress}", fontSize = 11.sp, color = palette.mutedText)
                            }

                            Spacer(modifier = Modifier.height(10.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(text = formatDateTimeCompact(ticket.createdAt), fontSize = 10.sp, color = palette.mutedText)

                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    if (!ticket.customerPhone.isNullOrBlank()) {
                                        CircleIconButton(
                                            icon = Icons.Rounded.Call,
                                            contentDescription = "Call",
                                            tint = palette.skyText,
                                            palette = palette,
                                            size = 34.dp,
                                            iconSize = 16.dp,
                                            onClick = {
                                                runCatching {
                                                    context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${ticket.customerPhone}")))
                                                }
                                            }
                                        )
                                    }

                                    if (ticket.status.equals("open", true)) {
                                        CompactOutlinedButton(
                                            text = "Start",
                                            icon = Icons.Rounded.PlayArrow,
                                            contentColor = palette.amberText,
                                            borderColor = palette.fieldBorder,
                                            enabled = busyTicketId == null,
                                            onClick = {
                                                busyTicketId = ticket.ticketId
                                                scope.launch {
                                                    when (val r = repository.updateTicketStatus(ticket.ticketId, "in_progress")) {
                                                        is ApiResult.Success -> {
                                                            onShowMessage(r.data)
                                                            loadTickets(false)
                                                        }
                                                        is ApiResult.Error -> onShowMessage(r.message)
                                                    }
                                                    busyTicketId = null
                                                }
                                            }
                                        )
                                    }

                                    if (ticket.status.equals("open", true) || ticket.status.equals("in_progress", true)) {
                                        CompactOutlinedButton(
                                            text = "Resolve",
                                            icon = Icons.Rounded.CheckCircle,
                                            contentColor = palette.emeraldText,
                                            borderColor = palette.fieldBorder,
                                            enabled = busyTicketId == null,
                                            onClick = {
                                                busyTicketId = ticket.ticketId
                                                scope.launch {
                                                    when (val r = repository.updateTicketStatus(ticket.ticketId, "resolved")) {
                                                        is ApiResult.Success -> {
                                                            onShowMessage(r.data)
                                                            loadTickets(false)
                                                        }
                                                        is ApiResult.Error -> onShowMessage(r.message)
                                                    }
                                                    busyTicketId = null
                                                }
                                            }
                                        )
                                    } else if (ticket.status.equals("resolved", true)) {
                                        CompactOutlinedButton(
                                            text = "Close",
                                            icon = Icons.Rounded.Close,
                                            contentColor = palette.labelText,
                                            borderColor = palette.fieldBorder,
                                            enabled = busyTicketId == null,
                                            onClick = {
                                                busyTicketId = ticket.ticketId
                                                scope.launch {
                                                    when (val r = repository.updateTicketStatus(ticket.ticketId, "closed")) {
                                                        is ApiResult.Success -> {
                                                            onShowMessage(r.data)
                                                            loadTickets(false)
                                                        }
                                                        is ApiResult.Error -> onShowMessage(r.message)
                                                    }
                                                    busyTicketId = null
                                                }
                                            }
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        StudioFab(
            palette = palette,
            icon = Icons.Rounded.Add,
            contentDescription = "Create Ticket",
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(16.dp),
            onClick = { showCreateDialog = true }
        )
    }

    if (showCreateDialog) {
        CreateTicketDialog(
            repository = repository,
            palette = palette,
            onDismiss = { showCreateDialog = false },
            onShowMessage = onShowMessage,
            onCreated = {
                showCreateDialog = false
                loadTickets(false)
            }
        )
    }
}

@Composable
private fun TicketMetricChip(
    label: String,
    count: Int,
    color: Color,
    palette: WebPortalPalette,
    modifier: Modifier = Modifier,
) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = palette.wellBg,
        border = BorderStroke(1.dp, palette.fieldBorder),
        modifier = modifier
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(label, fontSize = 11.sp, color = palette.mutedText)
            Text(count.toString(), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = color)
        }
    }
}

@Composable
private fun CreateTicketDialog(
    repository: IspRepository,
    palette: WebPortalPalette,
    onDismiss: () -> Unit,
    onShowMessage: (String) -> Unit,
    onCreated: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var customerQuery by remember { mutableStateOf("") }
    var searchResults by remember { mutableStateOf<List<CustomerListItem>>(emptyList()) }
    var selectedCustomer by remember { mutableStateOf<CustomerListItem?>(null) }
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var priority by remember { mutableStateOf("medium") }
    var submitting by remember { mutableStateOf(false) }

    LaunchedEffect(customerQuery) {
        if (customerQuery.isNotBlank()) delay(300)
        val res = repository.getCustomers(limit = 15, search = customerQuery.ifBlank { null })
        if (res is ApiResult.Success) searchResults = res.data
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = palette.sheetBg,
            border = BorderStroke(1.dp, palette.sheetBorder),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 24.dp)
                .heightIn(max = 650.dp)
        ) {
            Column(modifier = Modifier.padding(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("New Support Ticket", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                    CircleIconButton(Icons.Rounded.Close, "Close", palette.mutedText, palette, size = 34.dp, iconSize = 16.dp) {
                        onDismiss()
                    }
                }

                Column(
                    modifier = Modifier
                        .weight(1f, fill = false)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    WebPortalInputBox(
                        value = customerQuery,
                        onValueChange = { customerQuery = it },
                        placeholder = "Find client by name or code...",
                        leadingIcon = Icons.Rounded.Search,
                        palette = palette,
                        imeAction = ImeAction.Next
                    )

                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        searchResults.take(8).forEach { c ->
                            val sel = selectedCustomer?.customerId == c.customerId
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (sel) palette.btnEmeraldBg else palette.wellBg,
                                border = BorderStroke(1.dp, if (sel) palette.btnEmeraldBorder else palette.fieldBorder),
                                modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable { selectedCustomer = c }
                            ) {
                                Text(
                                    "${c.fullName} (#${c.customerCode})",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (sel) palette.btnEmeraldText else palette.primaryText,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }

                    WebPortalInputBox(
                        value = title,
                        onValueChange = { title = it },
                        placeholder = "Issue title (e.g. Red LOS / Slow Speed)",
                        leadingIcon = Icons.Rounded.ConfirmationNumber,
                        palette = palette
                    )
                    WebPortalInputBox(
                        value = description,
                        onValueChange = { description = it },
                        placeholder = "Details for technician...",
                        leadingIcon = Icons.Rounded.Description,
                        palette = palette,
                        imeAction = ImeAction.Done
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("low", "medium", "high", "critical").forEach { p ->
                            val sel = priority == p
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (sel) palette.btnAmberBg else palette.wellBg,
                                border = BorderStroke(1.dp, if (sel) palette.btnAmberBorder else palette.fieldBorder),
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(10.dp))
                                    .clickable { priority = p }
                            ) {
                                Box(modifier = Modifier.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                                    Text(
                                        p.replaceFirstChar { it.uppercase() },
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = if (sel) palette.btnAmberText else palette.primaryText
                                    )
                                }
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(6.dp))
                    Emerald3DPushButton(
                        text = "Create Ticket",
                        isLoading = submitting,
                        palette = palette,
                        onClick = {
                            val cid = selectedCustomer?.customerId
                            if (cid.isNullOrBlank() || title.isBlank()) {
                                onShowMessage("Select a client and enter a ticket title.")
                                return@Emerald3DPushButton
                            }
                            submitting = true
                            scope.launch {
                                when (val r = repository.createTicket(cid, title.trim(), description.trim(), priority)) {
                                    is ApiResult.Success -> {
                                        onShowMessage(r.data)
                                        onCreated()
                                    }
                                    is ApiResult.Error -> onShowMessage(r.message)
                                }
                                submitting = false
                            }
                        }
                    )
                }
            }
        }
    }
}
