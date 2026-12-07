package net.mugdho.merchant.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import kotlinx.coroutines.launch
import net.mugdho.merchant.MerchantApplication
import net.mugdho.merchant.core.parser.MfsMessageParser

class MfsSmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val app = context.applicationContext as? MerchantApplication ?: return
        if (!app.tokenStore.hasActiveSession() || !app.tokenStore.isSmsListenerEnabled()) return

        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
        val groupedBySender = linkedMapOf<String, StringBuilder>()
        for (sms in messages) {
            val sender = sms.originatingAddress.orEmpty()
            val body = sms.messageBody.orEmpty()
            if (body.isBlank()) continue
            groupedBySender.getOrPut(sender) { StringBuilder() }.append(body)
        }

        if (groupedBySender.isEmpty()) return

        val pendingResult = goAsync()
        app.appScope.launch {
            try {
                for ((sender, builder) in groupedBySender) {
                    if (!MfsMessageParser.isAllowedSmsSender(sender)) continue
                    val gwHint = MfsMessageParser.detectGatewayFromSender(sender)
                    val parsed = MfsMessageParser.parse(builder.toString(), gatewayHint = gwHint)
                    if (parsed == null) {
                        app.tokenStore.setLastDiagnostic("SMS from '$sender' ignored (non-credit or unrecognized format)")
                        continue
                    }
                    app.handleIncomingParsedPayment(parsed, sourceType = "sms")
                }
            } finally {
                pendingResult.finish()
            }
        }
    }
}
