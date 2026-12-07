package net.mugdho.merchant.service

import android.app.Notification
import android.content.ComponentName
import android.os.Build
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

        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString().orEmpty()
        val textLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.mapNotNull { it?.toString() }
            ?.filter { it.isNotBlank() }
            ?.joinToString(" ")
            .orEmpty()

        val walletGateway = MfsMessageParser.detectGatewayFromPackage(sbn.packageName)
        val smsSenderCandidate = listOf(title, subText).firstOrNull { MfsMessageParser.isAllowedSmsSender(it) }
        val isSmsAppNotif = walletGateway == null &&
            MfsMessageParser.isSmsAppPackage(sbn.packageName) &&
            smsSenderCandidate != null

        if (walletGateway == null && !isSmsAppNotif) return

        val gwHint = walletGateway ?: MfsMessageParser.detectGatewayFromSender(smsSenderCandidate)
        val combined = listOf(title, bigText.ifBlank { textLines.ifBlank { text } })
            .filter { it.isNotBlank() }
            .joinToString(" ")
        if (combined.isBlank()) return

        val parsed = MfsMessageParser.parse(combined, gatewayHint = gwHint) ?: return
        app.appScope.launch {
            app.handleIncomingParsedPayment(
                parsed,
                sourceType = if (isSmsAppNotif) "sms_notification" else "notification",
            )
        }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            runCatching {
                requestRebind(ComponentName(this, MfsNotificationListenerService::class.java))
            }
        }
    }
}
