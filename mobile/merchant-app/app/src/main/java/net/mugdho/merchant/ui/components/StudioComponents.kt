package net.mugdho.merchant.ui.components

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
import androidx.compose.material.icons.rounded.NightsStay
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.mugdho.merchant.R
import net.mugdho.merchant.ui.theme.InterFontFamily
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
    emeraldPrimary = if (isDark) Color(0xFF10B981) else Color(0xFF059669),
    emeraldLip = if (isDark) Color(0xFF059669) else Color(0xFF047857),
    emeraldText = if (isDark) Color(0xFF34D399) else Color(0xFF059669),
    skyText = if (isDark) Color(0xFF38BDF8) else Color(0xFF0284C7),
    roseText = if (isDark) Color(0xFFFB7185) else Color(0xFFE11D48),
    amberText = if (isDark) Color(0xFFFBBF24) else Color(0xFFD97706),
    pillSurface = if (isDark) Color(0xFF161E2B) else Color.White,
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

@Composable
fun WebStudioBackdrop(
    palette: WebPortalPalette,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(palette.canvasBg)
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(
                        Color(0xFF10B981).copy(alpha = if (palette.isDark) 0.14f else 0.18f),
                        Color.Transparent
                    ),
                    center = Offset(size.width * 0.12f, size.height * 0.1f),
                    radius = size.width * 0.72f
                ),
                center = Offset(size.width * 0.12f, size.height * 0.1f),
                radius = size.width * 0.72f
            )
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(
                        Color(0xFF38BDF8).copy(alpha = if (palette.isDark) 0.10f else 0.16f),
                        Color.Transparent
                    ),
                    center = Offset(size.width * 0.9f, size.height * 0.88f),
                    radius = size.width * 0.7f
                ),
                center = Offset(size.width * 0.9f, size.height * 0.88f),
                radius = size.width * 0.7f
            )
        }
    }
}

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
                shape = RoundedCornerShape(22.dp),
                ambientColor = Color.Black.copy(alpha = if (palette.isDark) 0.55f else 0.10f),
                spotColor = Color.Black.copy(alpha = if (palette.isDark) 0.55f else 0.10f)
            ),
        shape = RoundedCornerShape(22.dp),
        color = palette.sheetBg,
        border = BorderStroke(1.dp, palette.sheetBorder),
    ) {
        Column(modifier = Modifier.padding(18.dp), content = content)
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
            .height(50.dp)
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
                    Text(placeholder, fontSize = 14.sp, color = palette.mutedText)
                }
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    singleLine = true,
                    textStyle = TextStyle(
                        fontFamily = InterFontFamily,
                        fontSize = 14.sp,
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
        shape = RoundedCornerShape(16.dp),
        color = palette.emeraldLip,
        modifier = Modifier
            .fillMaxWidth()
            .height(50.dp)
            .clip(RoundedCornerShape(16.dp))
            .clickable(enabled = active) { onClick() }
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(bottom = 3.dp)
                .clip(RoundedCornerShape(15.dp))
                .background(if (active) palette.emeraldPrimary else palette.emeraldPrimary.copy(alpha = 0.65f)),
            contentAlignment = Alignment.Center
        ) {
            if (isLoading) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = Color.White)
                    Text(loadingText, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                }
            } else {
                Text(text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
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
    onToggleTheme: () -> Unit,
    onRefresh: () -> Unit,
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
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = palette.wellBg,
                    border = BorderStroke(1.dp, palette.fieldBorder),
                    modifier = Modifier.size(38.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        androidx.compose.foundation.Image(
                            painter = painterResource(id = R.drawable.ic_mugdho_logo),
                            contentDescription = "Logo",
                            modifier = Modifier.size(26.dp)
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
                        text = "Merchant Console · $roleLabel",
                        fontSize = 11.sp,
                        color = palette.mutedText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                IconButton(
                    onClick = onToggleTheme,
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(palette.wellBg)
                ) {
                    Icon(
                        imageVector = if (isDark) Icons.Rounded.WbSunny else Icons.Rounded.NightsStay,
                        contentDescription = "Theme",
                        tint = palette.amberText,
                        modifier = Modifier.size(17.dp)
                    )
                }

                IconButton(
                    onClick = onRefresh,
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(palette.wellBg)
                ) {
                    if (isRefreshing) {
                        CircularProgressIndicator(modifier = Modifier.size(15.dp), strokeWidth = 2.dp, color = palette.emeraldPrimary)
                    } else {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = "Refresh",
                            tint = palette.primaryText,
                            modifier = Modifier.size(17.dp)
                        )
                    }
                }

                IconButton(
                    onClick = onSignOut,
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(palette.wellBg)
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.Logout,
                        contentDescription = "Sign Out",
                        tint = palette.roseText,
                        modifier = Modifier.size(17.dp)
                    )
                }
            }
        }
    }
}
