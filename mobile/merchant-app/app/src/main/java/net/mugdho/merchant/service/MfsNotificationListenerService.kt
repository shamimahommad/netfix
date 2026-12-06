package net.mugdho.merchant.service

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import kotlinx.coroutines.launch
import net.mugdho.merchant.MerchantApplication
import net.mugdho.merchant.core.parser.MfsMessageParser

class MfsNotificationListenerService : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val app = applicationContext as? MerchantApplication ?: return
        if (!app.tokenStore.hasActiveSession() || !app.tokenStore.isNotificationListenerEnabled()) return

        val gatewayHint = MfsMessageParser.detectGatewayFromPackage(sbn.packageName) ?: return
        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString().orEmpty()

        val combined = listOf(title, bigText.ifBlank { text })
            .filter { it.isNotBlank() }
            .joinToString(" ")
        if (combined.isBlank()) return

        val parsed = MfsMessageParser.parse(combined, gatewayHint = gatewayHint) ?: return
        app.appScope.launch {
            app.handleIncomingParsedPayment(parsed, sourceType = "notification")
        }
    }
}
