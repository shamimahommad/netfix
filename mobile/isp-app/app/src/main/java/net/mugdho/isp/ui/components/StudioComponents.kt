package net.mugdho.isp.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.NightsStay
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import net.mugdho.isp.R
import net.mugdho.isp.ui.theme.InterFontFamily
import net.mugdho.isp.ui.theme.LocalIsDarkMode
import java.text.NumberFormat
import java.util.Locale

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
    val emeraldPrimary: Color,
    val emeraldLip: Color,
    val emeraldText: Color,
    val skyText: Color,
    val roseText: Color,
    val amberText: Color,
    val violetText: Color,
    val pillSurface: Color,
    val btnEmeraldBg: Color,
    val btnEmeraldLip: Color,
    val btnEmeraldBorder: Color,
    val btnEmeraldText: Color,
    val btnSkyBg: Color,
    val btnSkyBorder: Color,
    val btnSkyText: Color,
    val btnRoseBg: Color,
    val btnRoseBorder: Color,
    val btnRoseText: Color,
    val btnAmberBg: Color,
    val btnAmberBorder: Color,
    val btnAmberText: Color,
)

fun webPortalPalette(isDark: Boolean) = WebPortalPalette(
    isDark = isDark,
    canvasBg = if (isDark) Color(0xFF0B0F17) else Color(0xFFEEF2F7),
    sheetBg = if (isDark) Color(0xFF141A24) else Color.White,
    sheetBorder = if (isDark) Color.White.copy(alpha = 0.11f) else Color(0xFFE2E8F0),
    fieldBg = if (isDark) Color(0xFF0D121A) else Color(0xFFF4F7FB),
    fieldFocusBg = if (isDark) Color(0xFF111722) else Color.White,
    fieldBorder = if (isDark) Color.White.copy(alpha = 0.12f) else Color(0xFFCBD5E1),
    wellBg = if (isDark) Color(0xFF1C2536) else Color(0xFFF1F5F9),
    primaryText = if (isDark) Color.White else Color(0xFF0F172A),
    labelText = if (isDark) Color(0xFFCBD5E1) else Color(0xFF334155),
    mutedText = if (isDark) Color(0xFF94A3B8) else Color(0xFF64748B),
    emeraldPrimary = if (isDark) Color(0xFF10B981) else Color(0xFF059669),
    emeraldLip = if (isDark) Color(0xFF059669) else Color(0xFF047857),
    emeraldText = if (isDark) Color(0xFF34D399) else Color(0xFF059669),
    skyText = if (isDark) Color(0xFF38BDF8) else Color(0xFF2563EB),
    roseText = if (isDark) Color(0xFFFB7185) else Color(0xFFE11D48),
    amberText = if (isDark) Color(0xFFFBBF24) else Color(0xFFD97706),
    violetText = if (isDark) Color(0xFFA78BFA) else Color(0xFF7C3AED),
    pillSurface = if (isDark) Color(0xFF161E2B) else Color.White,
    btnEmeraldBg = if (isDark) Color(0xFF064E3B) else Color(0xFF059669),
    btnEmeraldLip = if (isDark) Color(0xFF03382B) else Color(0xFF047857),
    btnEmeraldBorder = if (isDark) Color(0xFF34D399).copy(alpha = 0.55f) else Color(0xFF047857),
    btnEmeraldText = if (isDark) Color(0xFFD1FAE5) else Color.White,
    btnSkyBg = if (isDark) Color(0xFF1E3A8A) else Color(0xFF2563EB),
    btnSkyBorder = if (isDark) Color(0xFF38BDF8).copy(alpha = 0.55f) else Color(0xFF1D4ED8),
    btnSkyText = if (isDark) Color(0xFFE0F2FE) else Color.White,
    btnRoseBg = if (isDark) Color(0xFF881337) else Color(0xFFE11D48),
    btnRoseBorder = if (isDark) Color(0xFFFB7185).copy(alpha = 0.55f) else Color(0xFFBE123C),
    btnRoseText = if (isDark) Color(0xFFFFE4E6) else Color.White,
    btnAmberBg = if (isDark) Color(0xFF78350F) else Color(0xFFD97706),
    btnAmberBorder = if (isDark) Color(0xFFFBBF24).copy(alpha = 0.55f) else Color(0xFFB45309),
    btnAmberText = if (isDark) Color(0xFFFEF3C7) else Color.White,
)

fun formatBdt(amount: Double): String {
    val nf = NumberFormat.getNumberInstance(Locale.US).apply {
        maximumFractionDigits = 0
        minimumFractionDigits = 0
    }
    return "৳${nf.format(amount)}"
}

fun formatDateTimeCompact(raw: String?): String {
    if (raw.isNullOrBlank()) return "—"
    return raw.replace("T", " ").take(16)
}

fun formatBytesCompact(bytes: Long): String {
    if (bytes <= 0L) return "0 MB"
    val kb = bytes / 1024.0
    val mb = kb / 1024.0
    val gb = mb / 1024.0
    return when {
        gb >= 1.0 -> String.format(Locale.US, "%.2f GB", gb)
        mb >= 1.0 -> String.format(Locale.US, "%.1f MB", mb)
        else -> String.format(Locale.US, "%.0f KB", kb)
    }
}

fun formatUptimeCompact(seconds: Long): String {
    if (seconds <= 0L) return "—"
    val d = seconds / 86400
    val h = (seconds % 86400) / 3600
    val m = (seconds % 3600) / 60
    return when {
        d > 0 -> "${d}d ${h}h"
        h > 0 -> "${h}h ${m}m"
        else -> "${m}m"
    }
}

/**
 * Lightweight cached gradient backdrop — zero Canvas overdraw during scrolling.
 */
@Composable
fun WebStudioBackdrop(
    palette: WebPortalPalette,
    modifier: Modifier = Modifier,
) {
    val bgBrush = remember(palette.isDark) {
        if (palette.isDark) {
            Brush.verticalGradient(
                colors = listOf(Color(0xFF0A1416), Color(0xFF0B0F17), Color(0xFF0B1220))
            )
        } else {
            Brush.verticalGradient(
                colors = listOf(Color(0xFFEAF4F1), Color(0xFFEEF2F7), Color(0xFFEBF1FA))
            )
        }
    }
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(bgBrush)
    )
}

/**
 * Crisp 1px-bordered surface card with zero expensive software shadow layer in LazyColumns.
 */
@Composable
fun StudioCard(
    palette: WebPortalPalette,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    val cardMod = if (onClick != null) {
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .clickable { onClick() }
    } else {
        modifier.fillMaxWidth()
    }
    Surface(
        modifier = cardMod,
        shape = RoundedCornerShape(18.dp),
        color = palette.sheetBg,
        border = BorderStroke(1.dp, palette.sheetBorder),
    ) {
        Column(modifier = Modifier.padding(14.dp), content = content)
    }
}

@Composable
fun UniformIconBadge(
    icon: ImageVector,
    accent: Color,
    size: Dp = 36.dp,
    iconSize: Dp = 18.dp,
) {
    Box(
        modifier = Modifier
            .size(size)
            .clip(RoundedCornerShape(10.dp))
            .background(accent.copy(alpha = 0.14f)),
        contentAlignment = Alignment.Center
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = accent,
            modifier = Modifier.size(iconSize)
        )
    }
}

@Composable
fun CompactSolidButton(
    text: String,
    icon: ImageVector? = null,
    containerColor: Color,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    val isDark = LocalIsDarkMode.current
    val pal = webPortalPalette(isDark)
    val (bg, border, fg) = when (containerColor) {
        pal.emeraldPrimary, Color(0xFF10B981), Color(0xFF059669) -> Triple(pal.btnEmeraldBg, pal.btnEmeraldBorder, pal.btnEmeraldText)
        pal.skyText, Color(0xFF38BDF8), Color(0xFF2563EB) -> Triple(pal.btnSkyBg, pal.btnSkyBorder, pal.btnSkyText)
        pal.roseText, Color(0xFFFB7185), Color(0xFFE11D48) -> Triple(pal.btnRoseBg, pal.btnRoseBorder, pal.btnRoseText)
        pal.amberText, Color(0xFFFBBF24), Color(0xFFD97706) -> Triple(pal.btnAmberBg, pal.btnAmberBorder, pal.btnAmberText)
        else -> Triple(containerColor, containerColor, Color.White)
    }

    Button(
        onClick = onClick,
        enabled = enabled,
        border = if (isDark) BorderStroke(1.dp, border) else null,
        colors = ButtonDefaults.buttonColors(
            containerColor = bg,
            contentColor = fg,
            disabledContainerColor = bg.copy(alpha = 0.45f),
            disabledContentColor = fg.copy(alpha = 0.6f),
        ),
        shape = RoundedCornerShape(12.dp),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
        modifier = modifier.height(40.dp)
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
        }
        Text(text, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun CompactOutlinedButton(
    text: String,
    icon: ImageVector? = null,
    contentColor: Color,
    borderColor: Color,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        border = BorderStroke(1.dp, borderColor),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = contentColor.copy(alpha = 0.10f),
            contentColor = contentColor
        ),
        shape = RoundedCornerShape(12.dp),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
        modifier = modifier.height(40.dp)
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
        }
        Text(text, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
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
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Next,
    onDone: (() -> Unit)? = null,
) {
    var passwordVisible by remember { mutableStateOf(false) }
    var focused by remember { mutableStateOf(false) }

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = if (focused) palette.fieldFocusBg else palette.fieldBg,
        border = BorderStroke(1.dp, if (focused) palette.emeraldPrimary else palette.fieldBorder),
        modifier = Modifier
            .fillMaxWidth()
            .height(46.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = leadingIcon,
                contentDescription = null,
                tint = if (focused) palette.emeraldText else palette.mutedText,
                modifier = Modifier.size(18.dp)
            )
            Spacer(modifier = Modifier.width(10.dp))
            Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                if (value.isEmpty()) {
                    Text(placeholder, fontSize = 13.sp, color = palette.mutedText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    singleLine = true,
                    textStyle = TextStyle(
                        fontFamily = InterFontFamily,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        color = palette.primaryText
                    ),
                    cursorBrush = SolidColor(palette.emeraldPrimary),
                    visualTransformation = if (isPassword && !passwordVisible) PasswordVisualTransformation() else VisualTransformation.None,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = if (isPassword && keyboardType == KeyboardType.Text) KeyboardType.Password else keyboardType,
                        imeAction = imeAction,
                        autoCorrectEnabled = !isPassword && keyboardType != KeyboardType.Email,
                    ),
                    keyboardActions = KeyboardActions(onDone = { onDone?.invoke() }, onSearch = { onDone?.invoke() }),
                    modifier = Modifier
                        .fillMaxWidth()
                        .onFocusChanged { focused = it.isFocused }
                )
            }
            if (isPassword) {
                IconButton(onClick = { passwordVisible = !passwordVisible }, modifier = Modifier.size(30.dp)) {
                    Icon(
                        imageVector = if (passwordVisible) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                        contentDescription = null,
                        tint = palette.mutedText,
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
    isLoading: Boolean,
    palette: WebPortalPalette,
    loadingText: String = "Processing",
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    val active = enabled && !isLoading
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = palette.btnEmeraldLip,
        border = if (palette.isDark) BorderStroke(1.dp, palette.btnEmeraldBorder) else null,
        modifier = Modifier
            .fillMaxWidth()
            .height(48.dp)
            .clip(RoundedCornerShape(14.dp))
            .clickable(enabled = active) { onClick() }
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(bottom = 3.dp)
                .clip(RoundedCornerShape(13.dp))
                .background(if (active) palette.btnEmeraldBg else palette.btnEmeraldBg.copy(alpha = 0.55f)),
            contentAlignment = Alignment.Center
        ) {
            if (isLoading) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = palette.btnEmeraldText)
                    Text(loadingText, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.btnEmeraldText)
                }
            } else {
                Text(text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.btnEmeraldText)
            }
        }
    }
}

@Composable
fun StudioFab(
    palette: WebPortalPalette,
    icon: ImageVector,
    contentDescription: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = palette.btnEmeraldBg,
        contentColor = palette.btnEmeraldText,
        border = BorderStroke(1.dp, palette.btnEmeraldBorder),
        shadowElevation = 6.dp,
        modifier = modifier
            .size(56.dp)
            .clip(RoundedCornerShape(16.dp))
            .clickable { onClick() }
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = contentDescription, tint = palette.btnEmeraldText, modifier = Modifier.size(24.dp))
        }
    }
}

@Composable
fun StatusPill(
    text: String,
    color: Color,
    modifier: Modifier = Modifier,
) {
    Surface(
        shape = RoundedCornerShape(999.dp),
        color = color.copy(alpha = 0.13f),
        border = BorderStroke(1.dp, color.copy(alpha = 0.30f)),
        modifier = modifier
    ) {
        Text(
            text = text,
            fontSize = 10.sp,
            fontWeight = FontWeight.SemiBold,
            color = color,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
        )
    }
}

@Composable
fun CircleIconButton(
    icon: ImageVector,
    contentDescription: String?,
    tint: Color,
    palette: WebPortalPalette,
    modifier: Modifier = Modifier,
    size: Dp = 38.dp,
    iconSize: Dp = 18.dp,
    isLoading: Boolean = false,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    Surface(
        shape = CircleShape,
        color = palette.wellBg,
        border = BorderStroke(1.dp, palette.fieldBorder),
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .clickable(enabled = enabled && !isLoading) { onClick() }
    ) {
        Box(contentAlignment = Alignment.Center) {
            if (isLoading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(iconSize - 2.dp),
                    strokeWidth = 2.dp,
                    color = tint
                )
            } else {
                Icon(
                    imageVector = icon,
                    contentDescription = contentDescription,
                    tint = tint,
                    modifier = Modifier.size(iconSize)
                )
            }
        }
    }
}

@Composable
fun PageTopBar(
    title: String,
    subtitle: String? = null,
    palette: WebPortalPalette,
    onBack: () -> Unit,
    trailingAction: (@Composable () -> Unit)? = null,
) {
    Surface(
        color = palette.sheetBg,
        border = BorderStroke(1.dp, palette.sheetBorder),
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
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                CircleIconButton(
                    icon = Icons.AutoMirrored.Rounded.ArrowBack,
                    contentDescription = "Back",
                    tint = palette.primaryText,
                    palette = palette,
                    onClick = onBack
                )
                Spacer(modifier = Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = title,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = palette.primaryText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (!subtitle.isNullOrBlank()) {
                        Text(
                            text = subtitle,
                            fontSize = 11.sp,
                            color = palette.mutedText,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
            if (trailingAction != null) {
                Spacer(modifier = Modifier.width(10.dp))
                trailingAction()
            }
        }
    }
}

@Composable
fun StudioTopBar(
    ispName: String,
    roleLabel: String,
    palette: WebPortalPalette,
    isDark: Boolean,
    isRefreshing: Boolean,
    showTicketButton: Boolean = true,
    ticketBadgeCount: Int = 0,
    onToggleTheme: () -> Unit,
    onRefresh: () -> Unit,
    onOpenTickets: (() -> Unit)? = null,
    onSignOut: () -> Unit,
) {
    Surface(
        color = palette.sheetBg,
        border = BorderStroke(1.dp, palette.sheetBorder),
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
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = palette.wellBg,
                    border = BorderStroke(1.dp, palette.fieldBorder),
                    modifier = Modifier.size(38.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Image(
                            painter = painterResource(id = R.drawable.ic_mugdho_logo),
                            contentDescription = "Logo",
                            modifier = Modifier.size(22.dp)
                        )
                    }
                }
                Spacer(modifier = Modifier.width(10.dp))
                Column {
                    Text(
                        text = ispName,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = palette.primaryText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "ISP Operations · $roleLabel",
                        fontSize = 11.sp,
                        color = palette.mutedText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Spacer(modifier = Modifier.width(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                CircleIconButton(
                    icon = if (isDark) Icons.Rounded.WbSunny else Icons.Rounded.NightsStay,
                    contentDescription = "Theme",
                    tint = palette.amberText,
                    palette = palette,
                    size = 36.dp,
                    iconSize = 17.dp,
                    onClick = onToggleTheme
                )
                CircleIconButton(
                    icon = Icons.Rounded.Refresh,
                    contentDescription = "Refresh",
                    tint = palette.primaryText,
                    palette = palette,
                    size = 36.dp,
                    iconSize = 17.dp,
                    isLoading = isRefreshing,
                    onClick = onRefresh
                )
                if (showTicketButton && onOpenTickets != null) {
                    Box(contentAlignment = Alignment.TopEnd) {
                        CircleIconButton(
                            icon = Icons.Rounded.ConfirmationNumber,
                            contentDescription = "Tickets",
                            tint = palette.skyText,
                            palette = palette,
                            size = 36.dp,
                            iconSize = 17.dp,
                            onClick = onOpenTickets
                        )
                        if (ticketBadgeCount > 0) {
                            val badgeText = if (ticketBadgeCount > 9) "9+" else ticketBadgeCount.toString()
                            Surface(
                                shape = CircleShape,
                                color = Color(0xFFEF4444),
                                border = BorderStroke(1.5.dp, palette.sheetBg),
                                modifier = Modifier.offset(x = 3.dp, y = (-3).dp)
                            ) {
                                Text(
                                    text = badgeText,
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    color = Color.White,
                                    modifier = Modifier.padding(horizontal = 4.dp, vertical = 1.dp)
                                )
                            }
                        }
                    }
                }
                CircleIconButton(
                    icon = Icons.AutoMirrored.Rounded.Logout,
                    contentDescription = "Sign Out",
                    tint = palette.roseText,
                    palette = palette,
                    size = 36.dp,
                    iconSize = 17.dp,
                    onClick = onSignOut
                )
            }
        }
    }
}

data class SelectOption(
    val id: String,
    val title: String,
    val subtitle: String? = null,
    val badge: String? = null,
)

@Composable
fun ReadOnlyFieldBox(
    label: String,
    value: String,
    leadingIcon: ImageVector,
    palette: WebPortalPalette,
    trailingBadge: String? = null,
) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = palette.wellBg,
        border = BorderStroke(1.dp, palette.fieldBorder),
        modifier = Modifier
            .fillMaxWidth()
            .height(50.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(leadingIcon, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(10.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(label, fontSize = 10.sp, fontWeight = FontWeight.Medium, color = palette.mutedText)
                Text(
                    text = value.ifBlank { "Auto-generating..." },
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = palette.primaryText,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            if (!trailingBadge.isNullOrBlank()) {
                StatusPill(text = trailingBadge, color = palette.emeraldText)
            }
        }
    }
}

@Composable
fun SearchableSelectField(
    label: String,
    selectedTitle: String,
    placeholder: String,
    leadingIcon: ImageVector,
    options: List<SelectOption>,
    selectedId: String?,
    palette: WebPortalPalette,
    modifier: Modifier = Modifier.fillMaxWidth(),
    compact: Boolean = false,
    enabled: Boolean = true,
    isLoading: Boolean = false,
    emptyMessage: String = "No options available",
    onSelect: (SelectOption) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }

    Surface(
        shape = RoundedCornerShape(if (compact) 11.dp else 14.dp),
        color = if (enabled) palette.fieldBg else palette.wellBg,
        border = BorderStroke(1.dp, palette.fieldBorder),
        modifier = modifier
            .height(if (compact) 42.dp else 50.dp)
            .clip(RoundedCornerShape(if (compact) 11.dp else 14.dp))
            .clickable(enabled = enabled && !isLoading) {
                query = ""
                open = true
            }
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = if (compact) 10.dp else 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = leadingIcon,
                contentDescription = null,
                tint = if (selectedTitle.isNotBlank()) palette.emeraldText else palette.mutedText,
                modifier = Modifier.size(if (compact) 15.dp else 18.dp)
            )
            Spacer(modifier = Modifier.width(if (compact) 6.dp else 10.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(label, fontSize = if (compact) 9.sp else 10.sp, fontWeight = FontWeight.Medium, color = palette.mutedText, maxLines = 1)
                Text(
                    text = if (isLoading) "Loading..." else selectedTitle.ifBlank { placeholder },
                    fontSize = if (compact) 11.sp else 13.sp,
                    fontWeight = if (selectedTitle.isNotBlank()) FontWeight.SemiBold else FontWeight.Normal,
                    color = if (selectedTitle.isNotBlank()) palette.primaryText else palette.mutedText,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            if (isLoading) {
                CircularProgressIndicator(modifier = Modifier.size(if (compact) 14.dp else 16.dp), strokeWidth = 2.dp, color = palette.emeraldPrimary)
            } else {
                Icon(
                    imageVector = Icons.Rounded.KeyboardArrowDown,
                    contentDescription = "Select",
                    tint = palette.mutedText,
                    modifier = Modifier.size(if (compact) 16.dp else 20.dp)
                )
            }
        }
    }

    if (open) {
        val filtered = remember(options, query) {
            val q = query.trim()
            if (q.isEmpty()) options
            else options.filter {
                it.title.contains(q, ignoreCase = true) ||
                    (it.subtitle?.contains(q, ignoreCase = true) == true)
            }
        }

        Dialog(onDismissRequest = { open = false }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Surface(
                shape = RoundedCornerShape(22.dp),
                color = palette.sheetBg,
                border = BorderStroke(1.dp, palette.sheetBorder),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp)
                    .heightIn(max = 600.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(label, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                        CircleIconButton(Icons.Rounded.Close, "Close", palette.mutedText, palette, size = 32.dp, iconSize = 16.dp) {
                            open = false
                        }
                    }

                    WebPortalInputBox(
                        value = query,
                        onValueChange = { query = it },
                        placeholder = "Search ${label.lowercase()}...",
                        leadingIcon = Icons.Rounded.Search,
                        palette = palette,
                        imeAction = ImeAction.Search
                    )

                    if (filtered.isEmpty()) {
                        Box(modifier = Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                            Text(emptyMessage, fontSize = 13.sp, color = palette.mutedText)
                        }
                    } else {
                        LazyColumn(
                            modifier = Modifier.weight(1f, fill = false),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            items(filtered, key = { it.id }) { opt ->
                                val isSelected = opt.id == selectedId
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = if (isSelected) palette.emeraldPrimary.copy(alpha = 0.12f) else palette.wellBg,
                                    border = BorderStroke(1.dp, if (isSelected) palette.emeraldPrimary else palette.fieldBorder),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable {
                                            onSelect(opt)
                                            open = false
                                        }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = opt.title,
                                                fontSize = 13.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = if (isSelected) palette.emeraldText else palette.primaryText,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            if (!opt.subtitle.isNullOrBlank()) {
                                                Text(
                                                    text = opt.subtitle,
                                                    fontSize = 11.sp,
                                                    color = palette.mutedText,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                        }
                                        if (!opt.badge.isNullOrBlank()) {
                                            Spacer(modifier = Modifier.width(8.dp))
                                            StatusPill(text = opt.badge, color = palette.emeraldText)
                                        }
                                        if (isSelected) {
                                            Spacer(modifier = Modifier.width(8.dp))
                                            Icon(Icons.Rounded.Check, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(18.dp))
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
}
