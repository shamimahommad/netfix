package net.mugdho.merchant.service

import android.Manifest
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.core.content.ContextCompat
import net.mugdho.merchant.MerchantApplication
import net.mugdho.merchant.core.parser.MfsMessageParser

object SmsInboxScanner {
    suspend fun scanRecentInbox(app: MerchantApplication, lookbackHours: Int = 12) {
        if (!app.tokenStore.hasActiveSession() || !app.tokenStore.isSmsListenerEnabled()) return
        val hasReadSms = ContextCompat.checkSelfPermission(
            app.applicationContext,
            Manifest.permission.READ_SMS,
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasReadSms) return

        val cutoffMs = System.currentTimeMillis() - (lookbackHours.coerceIn(1, 72) * 3_600_000L)
        val candidates = mutableListOf<Pair<String, String>>()

        runCatching {
            app.contentResolver.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
                "${Telephony.Sms.DATE} >= ?",
                arrayOf(cutoffMs.toString()),
                "${Telephony.Sms.DATE} DESC",
            )?.use { cursor ->
                val idxAddr = cursor.getColumnIndex(Telephony.Sms.ADDRESS)
                val idxBody = cursor.getColumnIndex(Telephony.Sms.BODY)
                var count = 0
                while (cursor.moveToNext() && count < 40) {
                    count++
                    val addr = if (idxAddr >= 0) cursor.getString(idxAddr).orEmpty() else ""
                    val body = if (idxBody >= 0) cursor.getString(idxBody).orEmpty() else ""
                    if (addr.isNotBlank() && body.isNotBlank() && MfsMessageParser.isAllowedSmsSender(addr)) {
                        candidates.add(addr to body)
                    }
                }
            }
        }

        // Process oldest -> newest so dashboard totals update chronologically
        for ((_, body) in candidates.asReversed()) {
            val parsed = MfsMessageParser.parse(body) ?: continue
            if (app.tokenStore.hasProcessedTrx(parsed.gateway, parsed.trxId)) continue
            app.handleIncomingParsedPayment(parsed, sourceType = "sms_inbox")
        }
    }
}
