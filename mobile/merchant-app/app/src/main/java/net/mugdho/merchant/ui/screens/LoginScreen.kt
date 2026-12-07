package net.mugdho.merchant.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.NightsStay
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import net.mugdho.merchant.R
import net.mugdho.merchant.core.repository.ApiResult
import net.mugdho.merchant.core.repository.MerchantRepository
import net.mugdho.merchant.core.storage.TokenStore
import net.mugdho.merchant.ui.components.Emerald3DPushButton
import net.mugdho.merchant.ui.components.StudioCard
import net.mugdho.merchant.ui.components.WebPortalInputBox
import net.mugdho.merchant.ui.components.WebPortalPalette
import net.mugdho.merchant.ui.components.WebStudioBackdrop

@Composable
fun LoginScreen(
    repository: MerchantRepository,
    tokenStore: TokenStore,
    palette: WebPortalPalette,
    isDark: Boolean,
    onToggleTheme: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val scrollState = rememberScrollState()
    var login by remember { mutableStateOf(tokenStore.getSavedLogin()) }
    var password by remember { mutableStateOf(tokenStore.getSavedSecret()) }
    var rememberMe by remember { mutableStateOf(tokenStore.isRememberMe()) }
    var isLoading by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    fun submitLogin() {
        if (login.isBlank() || password.isBlank()) {
            errorMsg = "Please enter your username/email and password."
            return
        }
        errorMsg = null
        isLoading = true
        scope.launch {
            try {
                when (val res = repository.login(login, password, rememberMe)) {
                    is ApiResult.Success -> Unit
                    is ApiResult.Error -> errorMsg = res.message
                }
            } finally {
                isLoading = false
            }
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        WebStudioBackdrop(palette = palette)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .verticalScroll(scrollState)
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End
            ) {
                Surface(
                    shape = CircleShape,
                    color = palette.pillSurface,
                    border = BorderStroke(1.dp, palette.sheetBorder),
                    modifier = Modifier.size(38.dp)
                ) {
                    IconButton(onClick = onToggleTheme) {
                        Icon(
                            imageVector = if (isDark) Icons.Rounded.WbSunny else Icons.Rounded.NightsStay,
                            contentDescription = "Theme",
                            tint = palette.amberText,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(18.dp))

            Surface(
                shape = RoundedCornerShape(20.dp),
                color = palette.sheetBg,
                border = BorderStroke(1.dp, palette.sheetBorder),
                modifier = Modifier.size(64.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Image(
                        painter = painterResource(id = R.drawable.ic_mugdho_logo),
                        contentDescription = "Mugdho Merchant",
                        modifier = Modifier.size(40.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(14.dp))
            Text("Mugdho Merchant", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
            Text(
                "ISP Admin & Reseller MFS Auto-Topup",
                fontSize = 13.sp,
                color = palette.mutedText
            )

            Spacer(modifier = Modifier.height(22.dp))

            StudioCard(palette = palette) {
                Text("Sign In", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = palette.primaryText)
                Text(
                    "Use your Mugdho ISP Admin or permitted Reseller credentials",
                    fontSize = 12.sp,
                    color = palette.mutedText,
                    modifier = Modifier.padding(top = 2.dp, bottom = 14.dp)
                )

                if (!errorMsg.isNullOrBlank()) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = palette.roseText.copy(alpha = 0.12f),
                        border = BorderStroke(1.dp, palette.roseText.copy(alpha = 0.35f)),
                        modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp)
                    ) {
                        Text(
                            text = errorMsg!!,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = palette.roseText,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }

                Text("Username or Email", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText)
                Spacer(modifier = Modifier.height(6.dp))
                WebPortalInputBox(
                    value = login,
                    onValueChange = { login = it },
                    placeholder = "admin@yourisp.com",
                    leadingIcon = Icons.Rounded.Person,
                    palette = palette,
                    keyboardType = KeyboardType.Email,
                    imeAction = ImeAction.Next,
                )

                Spacer(modifier = Modifier.height(12.dp))
                Text("Password", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.labelText)
                Spacer(modifier = Modifier.height(6.dp))
                WebPortalInputBox(
                    value = password,
                    onValueChange = { password = it },
                    placeholder = "Enter password",
                    leadingIcon = Icons.Rounded.Lock,
                    palette = palette,
                    isPassword = true,
                    keyboardType = KeyboardType.Password,
                    imeAction = ImeAction.Done,
                    onDone = { submitLogin() }
                )

                Spacer(modifier = Modifier.height(8.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { rememberMe = !rememberMe },
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Checkbox(
                        checked = rememberMe,
                        onCheckedChange = { rememberMe = it },
                        colors = CheckboxDefaults.colors(checkedColor = palette.emeraldPrimary)
                    )
                    Text("Remember login on this device", fontSize = 12.sp, color = palette.labelText)
                }

                Spacer(modifier = Modifier.height(10.dp))
                Emerald3DPushButton(
                    text = "Sign In to Merchant Console",
                    loadingText = "Verifying",
                    isLoading = isLoading,
                    palette = palette,
                    onClick = { submitLogin() }
                )
            }

            Spacer(modifier = Modifier.height(18.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Icons.Rounded.Security, contentDescription = null, tint = palette.emeraldText, modifier = Modifier.size(14.dp))
                Text("Secure HTTPS Session", fontSize = 11.sp, color = palette.mutedText, fontWeight = FontWeight.Medium)
            }
        }
    }
}
