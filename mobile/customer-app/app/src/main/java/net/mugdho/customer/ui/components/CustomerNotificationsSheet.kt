package net.mugdho.customer.ui.components

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Build
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.DoneAll
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.NotificationsNone
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.mugdho.customer.core.CustomerNotificationHelper
import net.mugdho.customer.core.model.CustomerNoticeItem

@Composable
fun RequestNotificationPermissionOnLogin(isLoggedIn: Boolean) {
    val context = LocalContext.current
    var asked by remember { mutableStateOf(false) }
    val launcher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
        onResult = {},
    )

    LaunchedEffect(isLoggedIn) {
        if (isLoggedIn && !asked && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            asked = true
            CustomerNotificationHelper.ensureChannel(context)
            if (!CustomerNotificationHelper.hasPermission(context)) {
                runCatching { launcher.launch(Manifest.permission.POST_NOTIFICATIONS) }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CustomerNotificationsSheet(
    notices: List<CustomerNoticeItem>,
    unreadCount: Int,
    palette: WebPortalPalette,
    onMarkRead: (Long?) -> Unit,
    onDismiss: () -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = palette.sheetBg,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column {
                    Text(
                        text = "Notifications",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        color = palette.primaryText,
                    )
                    Text(
                        text = if (unreadCount > 0) "$unreadCount unread notice${if (unreadCount > 1) "s" else ""}" else "All caught up",
                        fontSize = 12.sp,
                        color = palette.mutedText,
                    )
                }

                if (unreadCount > 0) {
                    TextButton(onClick = { onMarkRead(null) }) {
                        Icon(
                            Icons.Rounded.DoneAll,
                            contentDescription = null,
                            tint = palette.emeraldText,
                            modifier = Modifier.size(16.dp),
                        )
                        Text(
                            text = " Mark all read",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = palette.emeraldText,
                        )
                    }
                }
            }

            HorizontalDivider(color = palette.sheetBorder)

            if (notices.isEmpty()) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 36.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        Icons.Rounded.NotificationsNone,
                        contentDescription = null,
                        tint = palette.mutedText,
                        modifier = Modifier.size(36.dp),
                    )
                    Text(
                        text = "No notifications right now",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Medium,
                        color = palette.mutedText,
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 420.dp),
                    contentPadding = PaddingValues(bottom = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    items(notices, key = { it.id }) { notice ->
                        val (icon, tintColor) = when (notice.noticeType) {
                            "billing" -> Icons.Rounded.CreditCard to palette.emeraldText
                            "maintenance" -> Icons.Rounded.Build to palette.amberText
                            "offer" -> Icons.Rounded.AutoAwesome to Color(0xFF8B5CF6)
                            else -> Icons.Rounded.Info to palette.skyText
                        }

                        Surface(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    if (!notice.isRead) onMarkRead(notice.id)
                                },
                            shape = RoundedCornerShape(16.dp),
                            color = if (notice.isRead) palette.wellBg else palette.emeraldPrimary.copy(alpha = 0.08f),
                            border = BorderStroke(
                                1.dp,
                                if (notice.isRead) palette.sheetBorder else palette.emeraldPrimary.copy(alpha = 0.3f),
                            ),
                        ) {
                            Row(
                                modifier = Modifier.padding(14.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.Top,
                            ) {
                                Surface(
                                    modifier = Modifier.size(36.dp),
                                    shape = RoundedCornerShape(12.dp),
                                    color = tintColor.copy(alpha = 0.14f),
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            icon,
                                            contentDescription = null,
                                            tint = tintColor,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                }

                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = notice.title,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = palette.primaryText,
                                            modifier = Modifier.weight(1f),
                                        )
                                        if (!notice.isRead) {
                                            Box(
                                                modifier = Modifier
                                                    .size(8.dp)
                                                    .clip(CircleShape)
                                                    .background(palette.emeraldPrimary),
                                            )
                                        }
                                    }
                                    Text(
                                        text = notice.message,
                                        fontSize = 13.sp,
                                        color = palette.labelText,
                                        lineHeight = 18.sp,
                                    )
                                    if (notice.createdAt.isNotBlank()) {
                                        Text(
                                            text = notice.createdAt,
                                            fontSize = 11.sp,
                                            color = palette.mutedText,
                                        )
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
