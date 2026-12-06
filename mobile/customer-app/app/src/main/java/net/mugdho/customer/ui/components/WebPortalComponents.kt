package net.mugdho.customer.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.ManageAccounts
import androidx.compose.material.icons.rounded.NightsStay
import androidx.compose.material.icons.rounded.NotificationsNone
import androidx.compose.material.icons.rounded.PersonOutline
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.mugdho.customer.ui.theme.InterFontFamily

data class WebPortalPalette(
    val isDark: Boolean,
    val canvasBg: Color,
    val sheetBg: Color,
    val sheetBorder: Color,
    val fieldBg: Color,
    val fieldFocusBg: Color,
    val fieldBorder: Color,
    val wellBg: Color,
    val primaryText: Color,
    val labelText: Color,
    val mutedText: Color,
    val subtleText: Color,
    val iconMuted: Color,
    val emeraldPrimary: Color,
    val emeraldLip: Color,
    val emeraldText: Color,
    val skyText: Color,
    val roseText: Color,
    val amberText: Color,
    val pillSurface: Color,
)

fun webPortalPalette(isDark: Boolean) = WebPortalPalette(
    isDark = isDark,
    canvasBg = if (isDark) Color(0xFF0B0F17) else Color(0xFFEEF2F7),
    sheetBg = if (isDark) Color(0xFF141A24) else Color.White,
    sheetBorder = if (isDark) Color.White.copy(alpha = 0.09f) else Color(0xFFE2E8F0),
    fieldBg = if (isDark) Color(0xFF0D121A) else Color(0xFFF4F7FB),
    fieldFocusBg = if (isDark) Color(0xFF111722) else Color.White,
    fieldBorder = if (isDark) Color.White.copy(alpha = 0.08f) else Color(0xFFE2E8F0),
    wellBg = if (isDark) Color(0xFF1A2230) else Color(0xFFF4F7FB),
    primaryText = if (isDark) Color.White else Color(0xFF0F172A),
    labelText = if (isDark) Color(0xFFCBD5E1) else Color(0xFF334155),
    mutedText = if (isDark) Color(0xFF94A3B8) else Color(0xFF64748B),
    subtleText = if (isDark) Color(0xFF64748B) else Color(0xFF94A3B8),
    iconMuted = if (isDark) Color(0xFF64748B) else Color(0xFF94A3B8),
    emeraldPrimary = if (isDark) Color(0xFF10B981) else Color(0xFF059669),
    emeraldLip = if (isDark) Color(0xFF059669) else Color(0xFF047857),
    emeraldText = if (isDark) Color(0xFF34D399) else Color(0xFF059669),
    skyText = if (isDark) Color(0xFF38BDF8) else Color(0xFF0284C7),
    roseText = if (isDark) Color(0xFFFB7185) else Color(0xFFE11D48),
    amberText = if (isDark) Color(0xFFFBBF24) else Color(0xFFD97706),
    pillSurface = if (isDark) Color(0xFF161E2B) else Color.White,
)

@Composable
fun StudioCard(
    palette: WebPortalPalette,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier
            .fillMaxWidth()
            .shadow(
                elevation = if (palette.isDark) 10.dp else 6.dp,
                shape = RoundedCornerShape(24.dp),
                ambientColor = Color.Black.copy(alpha = if (palette.isDark) 0.55f else 0.10f),
                spotColor = Color.Black.copy(alpha = if (palette.isDark) 0.55f else 0.10f)
            ),
        shape = RoundedCornerShape(24.dp),
        color = palette.sheetBg,
        border = BorderStroke(1.dp, palette.sheetBorder),
        content = { Column(content = content) }
    )
}

@Composable
fun StudioStatusBadge(
    text: String,
    tone: PillTone,
    palette: WebPortalPalette,
    showDot: Boolean = false,
) {
    val (bg, border, fg, dot) = when (tone) {
        PillTone.SUCCESS -> Quadruple(
            Color(0xFF10B981).copy(alpha = 0.12f),
            Color(0xFF10B981).copy(alpha = 0.25f),
            palette.emeraldText,
            Color(0xFF10B981)
        )
        PillTone.WARNING -> Quadruple(
            Color(0xFFF59E0B).copy(alpha = 0.12f),
            Color(0xFFF59E0B).copy(alpha = 0.25f),
            palette.amberText,
            Color(0xFFF59E0B)
        )
        PillTone.DANGER -> Quadruple(
            Color(0xFFF43F5E).copy(alpha = 0.12f),
            Color(0xFFF43F5E).copy(alpha = 0.25f),
            palette.roseText,
            Color(0xFFF43F5E)
        )
        PillTone.INFO -> Quadruple(
            Color(0xFF0EA5E9).copy(alpha = 0.12f),
            Color(0xFF0EA5E9).copy(alpha = 0.25f),
            palette.skyText,
            Color(0xFF0EA5E9)
        )
        PillTone.NEUTRAL -> Quadruple(
            palette.wellBg,
            palette.fieldBorder,
            palette.mutedText,
            palette.subtleText
        )
    }

    Surface(
        shape = CircleShape,
        color = bg,
        border = BorderStroke(1.dp, border)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            if (showDot) {
                Box(
                    modifier = Modifier
                        .size(6.dp)
                        .clip(CircleShape)
                        .background(dot)
                )
            }
            Text(
                text = text,
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium,
                color = fg,
                maxLines = 1
            )
        }
    }
}

private data class Quadruple<A, B, C, D>(val a: A, val b: B, val c: C, val d: D)

@Composable
fun StudioPortalTopBar(
    companyName: String,
    logoUrl: String?,
    isOnline: Boolean,
    isDark: Boolean,
    palette: WebPortalPalette,
    unreadNoticeCount: Int = 0,
    onToggleTheme: () -> Unit,
    onOpenNotifications: () -> Unit = {},
    onOpenProfileMenu: () -> Unit,
) {
    Surface(
        color = palette.canvasBg.copy(alpha = 0.92f),
        border = BorderStroke(0.5.dp, palette.sheetBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            // Left Brand Tile
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.weight(1f)
            ) {
                Surface(
                    modifier = Modifier
                        .size(38.dp)
                        .shadow(
                            elevation = if (isDark) 8.dp else 4.dp,
                            shape = RoundedCornerShape(13.dp)
                        ),
                    shape = RoundedCornerShape(13.dp),
                    color = if (isDark) Color(0xFF171F2E) else Color.White,
                    border = BorderStroke(1.dp, palette.sheetBorder)
                ) {
                    IspBrandLogo(logoUrl = logoUrl, companyName = companyName, size = 38.dp)
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = companyName,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = palette.primaryText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "Customer Self-Care",
                        fontSize = 10.sp,
                        color = palette.mutedText,
                        maxLines = 1
                    )
                }
            }

            // Right Controls: Notification Bell + 3D Sun/Moon Toggle + Profile Pill
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Box {
                    Surface(
                        modifier = Modifier
                            .size(36.dp)
                            .clickable(onClick = onOpenNotifications),
                        shape = CircleShape,
                        color = palette.pillSurface,
                        border = BorderStroke(1.dp, palette.sheetBorder)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                Icons.Rounded.NotificationsNone,
                                contentDescription = "Notifications",
                                tint = palette.primaryText,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                    if (unreadNoticeCount > 0) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .size(if (unreadNoticeCount > 9) 17.dp else 16.dp)
                                .clip(CircleShape)
                                .background(Color(0xFFF43F5E)),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = if (unreadNoticeCount > 9) "9+" else unreadNoticeCount.toString(),
                                color = Color.White,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1
                            )
                        }
                    }
                }

                Theme3DSwitch(isDark = isDark, onToggle = onToggleTheme)

                Surface(
                    modifier = Modifier
                        .height(36.dp)
                        .clickable(onClick = onOpenProfileMenu),
                    shape = CircleShape,
                    color = palette.pillSurface,
                    border = BorderStroke(1.dp, palette.sheetBorder)
                ) {
                    Row(
                        modifier = Modifier.padding(start = 6.dp, end = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Box(modifier = Modifier.size(24.dp)) {
                            Surface(
                                modifier = Modifier.fillMaxSize(),
                                shape = CircleShape,
                                color = Color(0xFF10B981).copy(alpha = 0.15f)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        Icons.Rounded.PersonOutline,
                                        contentDescription = "Profile",
                                        tint = palette.emeraldText,
                                        modifier = Modifier.size(14.dp)
                                    )
                                }
                            }
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .align(Alignment.BottomEnd)
                                    .clip(CircleShape)
                                    .background(if (isOnline) Color(0xFF10B981) else Color(0xFF94A3B8))
                            )
                        }
                        Icon(
                            Icons.Rounded.KeyboardArrowDown,
                            contentDescription = "Menu",
                            tint = palette.iconMuted,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StudioProfileMenuSheet(
    fullName: String,
    isOnline: Boolean,
    customerCode: String,
    pppoeUsername: String,
    pppoePassword: String?,
    email: String?,
    phone: String?,
    address: String?,
    protocol: String,
    palette: WebPortalPalette,
    onCopy: (text: String, label: String) -> Unit,
    onOpenEditProfile: () -> Unit,
    onSignOut: () -> Unit,
    onDismiss: () -> Unit,
) {
    var showPppoePass by remember { mutableStateOf(false) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = palette.sheetBg
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 26.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Identity header (matches ProfileDropdown)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Box(modifier = Modifier.size(46.dp)) {
                    Surface(
                        modifier = Modifier.fillMaxSize(),
                        shape = RoundedCornerShape(16.dp),
                        color = palette.wellBg,
                        border = BorderStroke(1.dp, palette.fieldBorder)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                Icons.Rounded.PersonOutline,
                                contentDescription = null,
                                tint = palette.emeraldText,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                    }
                    Box(
                        modifier = Modifier
                            .size(10.dp)
                            .align(Alignment.BottomEnd)
                            .clip(CircleShape)
                            .background(if (isOnline) Color(0xFF10B981) else Color(0xFF94A3B8))
                    )
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = fullName.ifBlank { "Customer" },
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = palette.primaryText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = if (isOnline) Icons.Rounded.Wifi else Icons.Rounded.WifiOff,
                            contentDescription = null,
                            tint = if (isOnline) palette.emeraldText else palette.mutedText,
                            modifier = Modifier.size(13.dp)
                        )
                        Text(
                            text = if (isOnline) "Online" else "Offline",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = if (isOnline) palette.emeraldText else palette.mutedText
                        )
                    }
                }
            }

            if (!email.isNullOrBlank()) {
                Text(
                    text = email,
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                    color = palette.mutedText
                )
            }

            // Account & Router PPPoE Setup Details (for router reset recovery, read-only)
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                color = palette.fieldBg,
                border = BorderStroke(1.dp, palette.fieldBorder)
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("ID", fontSize = 12.sp, color = palette.mutedText)
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text(
                                text = customerCode.ifBlank { "—" },
                                fontSize = 12.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.primaryText
                            )
                            Icon(
                                Icons.Rounded.ContentCopy,
                                contentDescription = "Copy ID",
                                tint = palette.iconMuted,
                                modifier = Modifier
                                    .size(14.dp)
                                    .clickable { onCopy(customerCode, "Customer ID copied") }
                            )
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("Mobile", fontSize = 12.sp, color = palette.mutedText)
                        Text(
                            text = phone?.ifBlank { "—" } ?: "—",
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.SemiBold,
                            color = palette.primaryText
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("Address", fontSize = 12.sp, color = palette.mutedText)
                        Spacer(modifier = Modifier.width(12.dp))
                        Text(
                            text = address?.ifBlank { "Not specified" } ?: "Not specified",
                            fontSize = 12.sp,
                            color = palette.labelText,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    HorizontalDivider(color = palette.fieldBorder)

                    Text(
                        text = "Router PPPoE Credentials (Setup Only)",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = palette.emeraldText
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Type", fontSize = 12.sp, color = palette.mutedText)
                        Text(protocol, fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = palette.primaryText)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("PPPoE User", fontSize = 12.sp, color = palette.mutedText)
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text(
                                text = pppoeUsername.ifBlank { "—" },
                                fontSize = 12.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.primaryText
                            )
                            if (pppoeUsername.isNotBlank()) {
                                Icon(
                                    Icons.Rounded.ContentCopy,
                                    contentDescription = "Copy PPPoE username",
                                    tint = palette.iconMuted,
                                    modifier = Modifier
                                        .size(14.dp)
                                        .clickable { onCopy(pppoeUsername, "PPPoE username copied") }
                                )
                            }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("PPPoE Pass", fontSize = 12.sp, color = palette.mutedText)
                        if (pppoePassword.isNullOrBlank()) {
                            Text("Contact ISP support", fontSize = 11.sp, color = palette.mutedText)
                        } else {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    text = if (showPppoePass) pppoePassword else "••••••••",
                                    fontSize = 12.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = palette.primaryText
                                )
                                Icon(
                                    imageVector = if (showPppoePass) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                    contentDescription = "Show/Hide PPPoE password",
                                    tint = palette.iconMuted,
                                    modifier = Modifier
                                        .size(16.dp)
                                        .clickable { showPppoePass = !showPppoePass }
                                )
                                Icon(
                                    Icons.Rounded.ContentCopy,
                                    contentDescription = "Copy PPPoE password",
                                    tint = palette.iconMuted,
                                    modifier = Modifier
                                        .size(14.dp)
                                        .clickable { onCopy(pppoePassword, "PPPoE password copied") }
                                )
                            }
                        }
                    }
                }
            }

            // Edit Profile button (matches ProfileDropdown.tsx)
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(44.dp)
                    .clickable(onClick = onOpenEditProfile),
                shape = RoundedCornerShape(14.dp),
                color = palette.wellBg,
                border = BorderStroke(1.dp, palette.fieldBorder)
            ) {
                Row(
                    modifier = Modifier.fillMaxSize(),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        Icons.Rounded.ManageAccounts,
                        contentDescription = null,
                        tint = palette.emeraldText,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "Edit Profile",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = palette.primaryText
                    )
                }
            }

            HorizontalDivider(color = palette.fieldBorder)

            // Sign Out button (matches ProfileDropdown.tsx)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(onClick = onSignOut)
                    .padding(horizontal = 10.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(
                    Icons.AutoMirrored.Rounded.Logout,
                    contentDescription = null,
                    tint = palette.roseText,
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = "Sign Out",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = palette.roseText
                )
            }
        }
    }
}

@Composable
fun WebStudioBackdrop(isDark: Boolean) {
    Canvas(modifier = Modifier.fillMaxSize()) {
        val dotColor = if (isDark) Color.White.copy(alpha = 0.06f) else Color(0xFF0F172A).copy(alpha = 0.07f)
        val step = 26.dp.toPx()
        var y = step
        while (y < size.height * 0.72f) {
            var x = step
            while (x < size.width) {
                drawCircle(color = dotColor, radius = 1.dp.toPx(), center = Offset(x, y))
                x += step
            }
            y += step
        }

        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(
                    Color(0xFF10B981).copy(alpha = if (isDark) 0.12f else 0.16f),
                    Color.Transparent
                ),
                center = Offset(size.width * 0.1f, size.height * 0.08f),
                radius = size.width * 0.75f
            ),
            center = Offset(size.width * 0.1f, size.height * 0.08f),
            radius = size.width * 0.75f
        )

        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(
                    Color(0xFF06B6D4).copy(alpha = if (isDark) 0.10f else 0.15f),
                    Color.Transparent
                ),
                center = Offset(size.width * 0.92f, size.height * 0.55f),
                radius = size.width * 0.7f
            ),
            center = Offset(size.width * 0.92f, size.height * 0.55f),
            radius = size.width * 0.7f
        )
    }
}

@Composable
fun Theme3DSwitch(
    isDark: Boolean,
    onToggle: () -> Unit,
) {
    val thumbOffset by animateDpAsState(
        targetValue = if (isDark) 28.dp else 0.dp,
        animationSpec = tween(durationMillis = 200),
        label = "theme_switch"
    )
    Surface(
        modifier = Modifier
            .width(64.dp)
            .height(36.dp)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onToggle
            ),
        shape = CircleShape,
        color = if (isDark) Color(0xFF161E2B) else Color(0xFFE2E8F0).copy(alpha = 0.85f),
        border = BorderStroke(
            1.dp,
            if (isDark) Color.White.copy(alpha = 0.1f) else Color(0xFFCBD5E1)
        )
    ) {
        Box(modifier = Modifier.padding(4.dp)) {
            Box(
                modifier = Modifier
                    .offset(x = thumbOffset)
                    .size(28.dp)
                    .shadow(2.dp, CircleShape)
                    .clip(CircleShape)
                    .background(if (isDark) Color(0xFF243044) else Color.White)
            )
            Row(
                modifier = Modifier.fillMaxSize(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Box(modifier = Modifier.size(28.dp), contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.Rounded.WbSunny,
                        contentDescription = "Light mode",
                        tint = Color(0xFFF59E0B),
                        modifier = Modifier.size(14.dp)
                    )
                }
                Box(modifier = Modifier.size(28.dp), contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.Rounded.NightsStay,
                        contentDescription = "Dark mode",
                        tint = Color(0xFF38BDF8),
                        modifier = Modifier.size(14.dp)
                    )
                }
            }
        }
    }
}

@Composable
fun WebAlertBanner(
    errorMsg: String?,
    isDark: Boolean,
    onDismiss: () -> Unit,
) {
    AnimatedVisibility(visible = !errorMsg.isNullOrBlank()) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 14.dp),
            shape = RoundedCornerShape(16.dp),
            color = if (isDark) Color(0xFF450A0A).copy(alpha = 0.45f) else Color(0xFFFEF2F2),
            border = BorderStroke(
                1.dp,
                if (isDark) Color(0xFFEF4444).copy(alpha = 0.3f) else Color(0xFFFECACA)
            )
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(
                    Icons.Rounded.ErrorOutline,
                    contentDescription = null,
                    tint = Color(0xFFEF4444),
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = errorMsg.orEmpty(),
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium,
                    color = if (isDark) Color(0xFFFCA5A5) else Color(0xFFB91C1C),
                    modifier = Modifier.weight(1f)
                )
                Icon(
                    Icons.Rounded.Close,
                    contentDescription = "Dismiss error",
                    tint = if (isDark) Color(0xFFFCA5A5) else Color(0xFFF87171),
                    modifier = Modifier
                        .size(18.dp)
                        .clickable(onClick = onDismiss)
                )
            }
        }
    }
}

@Composable
fun WebPortalInputBox(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    leadingIcon: ImageVector,
    palette: WebPortalPalette,
    isPassword: Boolean = false,
    passwordVisible: Boolean = true,
    onTogglePassword: (() -> Unit)? = null,
    showClearButton: Boolean = false,
    useMonoFont: Boolean = false,
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Next,
    onDone: (() -> Unit)? = null,
) {
    var focused by remember { mutableStateOf(false) }
    val activeBorder = if (focused) Color(0xFF10B981) else palette.fieldBorder
    val containerBg = if (focused) palette.fieldFocusBg else palette.fieldBg

    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 50.dp),
        shape = RoundedCornerShape(16.dp),
        color = containerBg,
        border = BorderStroke(if (focused) 1.5.dp else 1.dp, activeBorder)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 14.dp, end = if (isPassword || (showClearButton && value.isNotEmpty())) 4.dp else 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = leadingIcon,
                contentDescription = null,
                tint = palette.iconMuted,
                modifier = Modifier.size(18.dp)
            )
            Spacer(modifier = Modifier.width(12.dp))
            Box(
                modifier = Modifier
                    .weight(1f)
                    .padding(vertical = 14.dp),
                contentAlignment = Alignment.CenterStart
            ) {
                if (value.isEmpty()) {
                    Text(
                        text = placeholder,
                        fontSize = 14.sp,
                        fontFamily = if (useMonoFont) FontFamily.Monospace else InterFontFamily,
                        color = palette.iconMuted
                    )
                }
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    singleLine = true,
                    textStyle = TextStyle(
                        color = palette.primaryText,
                        fontSize = 14.sp,
                        fontFamily = if (useMonoFont) FontFamily.Monospace else InterFontFamily
                    ),
                    cursorBrush = SolidColor(Color(0xFF10B981)),
                    visualTransformation = if (isPassword && !passwordVisible) PasswordVisualTransformation() else VisualTransformation.None,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = keyboardType,
                        imeAction = imeAction
                    ),
                    keyboardActions = KeyboardActions(onDone = { onDone?.invoke() }),
                    modifier = Modifier
                        .fillMaxWidth()
                        .onFocusChanged { focused = it.isFocused }
                )
            }
            if (isPassword && onTogglePassword != null) {
                IconButton(onClick = onTogglePassword) {
                    Icon(
                        imageVector = if (passwordVisible) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                        contentDescription = if (passwordVisible) "Hide input" else "Show input",
                        tint = palette.iconMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }
            } else if (showClearButton && value.isNotEmpty()) {
                IconButton(onClick = { onValueChange("") }) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = "Clear input",
                        tint = palette.iconMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }
    }
}

@Composable
fun Emerald3DPushButton(
    text: String,
    loadingText: String,
    isLoading: Boolean,
    palette: WebPortalPalette,
    leadingIcon: ImageVector? = null,
    trailingIcon: ImageVector? = null,
    onClick: () -> Unit,
) {
    val contentColor = if (palette.isDark) Color(0xFF020617) else Color.White
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(52.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(palette.emeraldLip)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp)
                .clickable(enabled = !isLoading, onClick = onClick),
            shape = RoundedCornerShape(16.dp),
            color = palette.emeraldPrimary
        ) {
            Row(
                modifier = Modifier.fillMaxSize(),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (isLoading) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp,
                        color = contentColor
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = loadingText,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = contentColor
                    )
                } else {
                    if (leadingIcon != null) {
                        Icon(
                            leadingIcon,
                            contentDescription = null,
                            tint = contentColor,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                    }
                    Text(
                        text = text,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = contentColor
                    )
                    if (trailingIcon != null) {
                        Spacer(modifier = Modifier.width(8.dp))
                        Icon(
                            trailingIcon,
                            contentDescription = null,
                            tint = contentColor,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }
        }
    }
}
