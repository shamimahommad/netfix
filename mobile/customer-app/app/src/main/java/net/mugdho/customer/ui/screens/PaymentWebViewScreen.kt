package net.mugdho.customer.ui.screens

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.launch
import net.mugdho.customer.core.repository.ApiResult
import net.mugdho.customer.core.repository.MugdhoRepository

@SuppressLint("SetJavaScriptEnabled")
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PaymentWebViewScreen(
    url: String,
    initialPaymentId: String?,
    title: String,
    isAuthenticatedCustomerFlow: Boolean,
    repository: MugdhoRepository,
    onCompleted: (message: String, isSuccess: Boolean, txnId: String?, amount: String?, gateway: String?) -> Unit,
    onClose: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var pageLoading by remember { mutableStateOf(true) }
    var confirming by remember { mutableStateOf(false) }

    fun handleCallbackUri(uri: Uri) {
        if (confirming) return
        val statusParam = uri.getQueryParameter("status")?.lowercase().orEmpty()
        val resultParam = uri.getQueryParameter("result")?.lowercase().orEmpty()
        val txnId = uri.getQueryParameter("txn_id")
            ?: uri.getQueryParameter("transaction_ref")
            ?: uri.getQueryParameter("paymentID")
            ?: uri.getQueryParameter("payment_id")
            ?: uri.getQueryParameter("order_id")
            ?: uri.getQueryParameter("tran_id")
            ?: initialPaymentId
        val amountParam = uri.getQueryParameter("amount")
        val gatewayParam = uri.getQueryParameter("gateway")

        if (statusParam in listOf("cancel", "cancelled", "failure", "failed") || resultParam in listOf("failed", "failure", "cancel", "cancelled")) {
            onCompleted("Payment was cancelled or did not complete.", false, txnId, amountParam, gatewayParam)
            return
        }

        if (isAuthenticatedCustomerFlow && !txnId.isNullOrBlank()) {
            confirming = true
            scope.launch {
                when (val res = repository.confirmPayment(txnId, statusParam.ifBlank { null })) {
                    is ApiResult.Success -> {
                        confirming = false
                        onCompleted(
                            res.data.message ?: "Payment confirmed! Your connection is updated.",
                            res.data.success,
                            res.data.trxID ?: txnId,
                            amountParam,
                            gatewayParam
                        )
                    }
                    is ApiResult.Error -> {
                        confirming = false
                        onCompleted(res.message, false, txnId, amountParam, gatewayParam)
                    }
                }
            }
        } else {
            val isOk = resultParam == "success" || statusParam == "success" || uri.toString().contains("status=success", ignoreCase = true)
            onCompleted(
                if (isOk) "Payment completed successfully!" else "Checkout finished.",
                isOk,
                txnId,
                amountParam,
                gatewayParam
            )
        }
    }

    fun isCallbackUrl(target: Uri): Boolean {
        val raw = target.toString().lowercase()
        return raw.contains("/customer/payment-callback") ||
            raw.contains("/public/topup?") ||
            raw.contains("result=success") ||
            raw.contains("result=failed") ||
            (raw.contains("paymentid=") && raw.contains("status="))
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(title, fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close checkout")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            if (pageLoading || confirming) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            }

            if (confirming) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(36.dp))
                        Spacer(modifier = Modifier.height(12.dp))
                        Text("Verifying payment with server...", style = MaterialTheme.typography.bodyMedium)
                    }
                }
            } else {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { context ->
                        WebView(context).apply {
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.loadWithOverviewMode = true
                            settings.useWideViewPort = true
                            webViewClient = object : WebViewClient() {
                                override fun onPageStarted(view: WebView?, pageUrl: String?, favicon: Bitmap?) {
                                    pageLoading = true
                                    pageUrl?.let {
                                        val uri = Uri.parse(it)
                                        if (isCallbackUrl(uri)) {
                                            handleCallbackUri(uri)
                                        }
                                    }
                                }

                                override fun onPageFinished(view: WebView?, pageUrl: String?) {
                                    pageLoading = false
                                }

                                override fun shouldOverrideUrlLoading(
                                    view: WebView?,
                                    request: WebResourceRequest?
                                ): Boolean {
                                    val target = request?.url ?: return false
                                    if (isCallbackUrl(target)) {
                                        handleCallbackUri(target)
                                        return true
                                    }
                                    return false
                                }
                            }
                            loadUrl(url)
                        }
                    }
                )
            }
        }
    }
}
