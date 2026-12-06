package net.mugdho.customer.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.HelpOutline
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.PersonOutline
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository
import net.mugdho.customer.core.storage.TokenStore
import net.mugdho.customer.ui.components.Emerald3DPushButton
import net.mugdho.customer.ui.components.IspBrandLogo
import net.mugdho.customer.ui.components.Theme3DSwitch
import net.mugdho.customer.ui.components.WebAlertBanner
import net.mugdho.customer.ui.components.WebPortalInputBox
import net.mugdho.customer.ui.components.WebStudioBackdrop
import net.mugdho.customer.ui.components.webPortalPalette

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LoginScreen(
    repository: MugdhoRepository,
    tokenStore: TokenStore,
    onLoginSuccess: () -> Unit,
    onOpenQuickPay: () -> Unit,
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

    var loginInput by remember { mutableStateOf(tokenStore.getSavedLogin()) }
    var secretInput by remember { mutableStateOf(tokenStore.getSavedSecret()) }
    var rememberMe by remember { mutableStateOf(tokenStore.isRememberMe()) }
    var showSecret by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var showHelpSheet by remember { mutableStateOf(false) }

    val cachedCompanyName = remember { tokenStore.getCompanyName() }
    val cachedLogoUrl = remember { tokenStore.resolveAssetUrl(tokenStore.getCompanyLogoUrl()) }

    fun submitLogin() {
        if (loginInput.isBlank() || secretInput.isBlank()) {
            errorMsg = "Please enter your Customer ID / PPPoE username and mobile number or password."
            return
        }
        loading = true
        errorMsg = null
        scope.launch {
            when (val res = repository.login(loginInput, secretInput, rememberMe)) {
                is ApiResult.Success -> {
                    loading = false
                    onLoginSuccess()
                }
                is ApiResult.Error -> {
                    loading = false
                    errorMsg = res.message
                }
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.canvasBg)
            .imePadding()
    ) {
        WebStudioBackdrop(isDark = isDark)

        BoxWithConstraints(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = maxHeight)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                // Top App Bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Surface(
                            modifier = Modifier
                                .size(40.dp)
                                .shadow(
                                    elevation = if (isDark) 10.dp else 6.dp,
                                    shape = RoundedCornerShape(14.dp),
                                    ambientColor = Color.Black.copy(alpha = 0.18f),
                                    spotColor = Color.Black.copy(alpha = 0.18f)
                                ),
                            shape = RoundedCornerShape(14.dp),
                            color = if (isDark) Color(0xFF171F2E) else Color.White,
                            border = BorderStroke(1.dp, palette.sheetBorder)
                        ) {
                            IspBrandLogo(
                                logoUrl = cachedLogoUrl,
                                companyName = cachedCompanyName,
                                size = 40.dp
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = cachedCompanyName,
                                fontSize = 17.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.primaryText,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "Customer Self-Care",
                                fontSize = 11.sp,
                                color = palette.mutedText
                            )
                        }
                    }

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Theme3DSwitch(
                            isDark = isDark,
                            onToggle = {
                                tokenStore.setThemeMode(if (isDark) "light" else "dark")
                            }
                        )

                        Surface(
                            modifier = Modifier
                                .size(36.dp)
                                .clickable { showHelpSheet = true },
                            shape = CircleShape,
                            color = palette.pillSurface,
                            border = BorderStroke(1.dp, palette.sheetBorder)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    Icons.AutoMirrored.Rounded.HelpOutline,
                                    contentDescription = "Customer access guide",
                                    tint = palette.labelText,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                }

                // Mobile Hero Badge Stage
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp, vertical = 14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Surface(
                        modifier = Modifier
                            .size(66.dp)
                            .shadow(
                                elevation = if (isDark) 16.dp else 12.dp,
                                shape = RoundedCornerShape(20.dp),
                                ambientColor = Color.Black.copy(alpha = 0.22f),
                                spotColor = Color.Black.copy(alpha = 0.22f)
                            ),
                        shape = RoundedCornerShape(20.dp),
                        color = if (isDark) Color(0xFF171F2E) else Color.White,
                        border = BorderStroke(1.dp, palette.sheetBorder)
                    ) {
                        Box(modifier = Modifier.padding(6.dp)) {
                            IspBrandLogo(
                                logoUrl = cachedLogoUrl,
                                companyName = cachedCompanyName,
                                size = 54.dp
                            )
                        }
                    }
                    Spacer(modifier = Modifier.height(14.dp))
                    Text(
                        text = "Customer Sign in",
                        fontSize = 22.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = palette.primaryText
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Use your Customer ID and registered mobile number",
                        fontSize = 13.sp,
                        color = palette.mutedText,
                        textAlign = TextAlign.Center
                    )
                }

                // Bottom Sheet Style Login Card
                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .shadow(
                            elevation = 16.dp,
                            shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp),
                            ambientColor = Color.Black.copy(alpha = if (isDark) 0.6f else 0.14f)
                        ),
                    shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp),
                    color = palette.sheetBg,
                    border = BorderStroke(1.dp, palette.sheetBorder)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(horizontal = 20.dp, vertical = 14.dp)
                    ) {
                        Box(
                            modifier = Modifier.fillMaxWidth(),
                            contentAlignment = Alignment.Center
                        ) {
                            Box(
                                modifier = Modifier
                                    .width(40.dp)
                                    .height(4.dp)
                                    .clip(CircleShape)
                                    .background(
                                        if (isDark) Color.White.copy(alpha = 0.18f) else Color(0xFFCBD5E1)
                                    )
                            )
                        }

                        Spacer(modifier = Modifier.height(18.dp))

                        WebAlertBanner(
                            errorMsg = errorMsg,
                            isDark = isDark,
                            onDismiss = { errorMsg = null }
                        )

                        Text(
                            text = "Customer ID, username, or email",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = palette.labelText
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        WebPortalInputBox(
                            value = loginInput,
                            onValueChange = { loginInput = it; errorMsg = null },
                            placeholder = "e.g. 100001 or username",
                            leadingIcon = Icons.Rounded.PersonOutline,
                            palette = palette,
                            imeAction = ImeAction.Next
                        )

                        Spacer(modifier = Modifier.height(14.dp))

                        Text(
                            text = "Registered mobile or password",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = palette.labelText
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        WebPortalInputBox(
                            value = secretInput,
                            onValueChange = { secretInput = it; errorMsg = null },
                            placeholder = "017xxxxxxxx",
                            leadingIcon = Icons.Rounded.Phone,
                            palette = palette,
                            isPassword = true,
                            passwordVisible = showSecret,
                            onTogglePassword = { showSecret = !showSecret },
                            useMonoFont = true,
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Done,
                            onDone = { submitLogin() }
                        )

                        Spacer(modifier = Modifier.height(12.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { rememberMe = !rememberMe }
                                    .padding(vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(9.dp)
                            ) {
                                Surface(
                                    modifier = Modifier.size(20.dp),
                                    shape = RoundedCornerShape(6.dp),
                                    color = if (rememberMe) palette.emeraldPrimary else palette.fieldBg,
                                    border = BorderStroke(
                                        1.dp,
                                        if (rememberMe) palette.emeraldPrimary else if (isDark) Color.White.copy(alpha = 0.16f) else Color(0xFFCBD5E1)
                                    )
                                ) {
                                    if (rememberMe) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(
                                                Icons.Rounded.Check,
                                                contentDescription = null,
                                                tint = if (isDark) Color(0xFF020617) else Color.White,
                                                modifier = Modifier.size(14.dp)
                                            )
                                        }
                                    }
                                }
                                Text(
                                    text = "Remember ID",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = palette.mutedText
                                )
                            }

                            Text(
                                text = "Need help?",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                                color = palette.emeraldText,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { showHelpSheet = true }
                                    .padding(vertical = 4.dp, horizontal = 4.dp)
                            )
                        }

                        Spacer(modifier = Modifier.height(14.dp))

                        Emerald3DPushButton(
                            text = "Sign in",
                            loadingText = "Signing in",
                            isLoading = loading,
                            palette = palette,
                            trailingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                            onClick = { submitLogin() }
                        )

                        Spacer(modifier = Modifier.height(16.dp))
                        HorizontalDivider(color = palette.fieldBorder)
                        Spacer(modifier = Modifier.height(14.dp))

                        Surface(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(46.dp)
                                .clickable { onOpenQuickPay() },
                            shape = RoundedCornerShape(16.dp),
                            color = palette.wellBg,
                            border = BorderStroke(1.dp, palette.fieldBorder)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(horizontal = 14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Icon(
                                        Icons.Rounded.CreditCard,
                                        contentDescription = null,
                                        tint = palette.emeraldText,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Text(
                                        text = "Pay bill without logging in",
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = palette.labelText
                                    )
                                }
                                Icon(
                                    Icons.AutoMirrored.Rounded.ArrowForward,
                                    contentDescription = null,
                                    tint = palette.iconMuted,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(16.dp))
                        HorizontalDivider(
                            color = if (isDark) Color.White.copy(alpha = 0.06f) else Color(0xFFF1F5F9)
                        )
                        Spacer(modifier = Modifier.height(12.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(
                                    Icons.Rounded.Shield,
                                    contentDescription = null,
                                    tint = Color(0xFF10B981),
                                    modifier = Modifier.size(15.dp)
                                )
                                Text(
                                    text = "Encrypted session",
                                    fontSize = 12.sp,
                                    color = palette.subtleText
                                )
                            }
                            Text(
                                text = if (cachedCompanyName == "Mugdho") "Mugdho Self-Care" else cachedCompanyName,
                                fontSize = 12.sp,
                                color = palette.subtleText
                            )
                        }
                    }
                }
            }
        }
    }

    if (showHelpSheet) {
        ModalBottomSheet(
            onDismissRequest = { showHelpSheet = false },
            containerColor = palette.sheetBg
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 26.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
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
                        Icon(
                            Icons.AutoMirrored.Rounded.HelpOutline,
                            contentDescription = null,
                            tint = palette.emeraldText,
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = "Customer access guide",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = palette.primaryText
                        )
                    }
                    IconButton(onClick = { showHelpSheet = false }) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close", tint = palette.mutedText)
                    }
                }

                HorizontalDivider(color = palette.fieldBorder)

                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = "Customer ID & mobile number",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = palette.primaryText
                    )
                    Text(
                        text = "Sign in using your ISP Customer ID (or PPPoE username) and the mobile number registered on your internet account.",
                        fontSize = 13.sp,
                        color = palette.mutedText,
                        lineHeight = 19.sp
                    )
                }

                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            showHelpSheet = false
                            onOpenQuickPay()
                        },
                    shape = RoundedCornerShape(16.dp),
                    color = palette.wellBg,
                    border = BorderStroke(1.dp, palette.fieldBorder)
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Prefer paying right away? Open Quick Pay without signing in.",
                            fontSize = 12.sp,
                            color = palette.labelText,
                            modifier = Modifier.weight(1f)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "Open",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = palette.emeraldText
                        )
                    }
                }

                Button(
                    onClick = { showHelpSheet = false },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(46.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (isDark) Color.White.copy(alpha = 0.08f) else Color(0xFF0F172A),
                        contentColor = Color.White
                    )
                ) {
                    Text("Done", fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}
