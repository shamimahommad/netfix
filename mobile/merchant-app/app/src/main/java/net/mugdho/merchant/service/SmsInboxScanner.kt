package net.mugdho.merchant.service

import android.Manifest
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.core.content.ContextCompat
import kotlinx.coroutines.sync.Mutex
import net.mugdho.merchant.MerchantApplication
import net.mugdho.merchant.core.parser.MfsMessageParser

object SmsInboxScanner {
    private val scanMutex = Mutex()

    suspend fun scanRecentInbox(app: MerchantApplication, lookbackHours: Int = 24): Int {
        if (!app.tokenStore.hasActiveSession() || !app.tokenStore.isSmsListenerEnabled()) return 0
        if (!scanMutex.tryLock()) return 0
        try {
            return scanRecentInboxLocked(app, lookbackHours)
        } finally {
            scanMutex.unlock()
        }
    }

    private suspend fun scanRecentInboxLocked(app: MerchantApplication, lookbackHours: Int = 24): Int {
        val hasReadSms = ContextCompat.checkSelfPermission(
            app.applicationContext,
            Manifest.permission.READ_SMS,
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasReadSms) {
            app.tokenStore.setLastDiagnostic("SMS Read permission not granted yet")
            return 0
        }

        val lookbackCutoff = System.currentTimeMillis() - (lookbackHours.coerceIn(1, 72) * 3_600_000L)
        val captureStartMs = app.tokenStore.getOrInitCaptureStartMs()
        val cutoffMs = maxOf(lookbackCutoff, captureStartMs)
        val candidates = mutableListOf<Pair<String, String>>()
        val seenRaw = hashSetOf<String>()
        var totalRowsRead = 0
        var lastSenderMatched = ""

        val queries = listOf(
            Triple(
                Telephony.Sms.Inbox.CONTENT_URI,
                "${Telephony.Sms.DATE} >= ?",
                arrayOf(cutoffMs.toString()),
            ),
            Triple(
                Telephony.Sms.CONTENT_URI,
                "${Telephony.Sms.TYPE} = ? AND ${Telephony.Sms.DATE} >= ?",
                arrayOf(Telephony.Sms.MESSAGE_TYPE_INBOX.toString(), cutoffMs.toString()),
            ),
        )

        for ((uri, sel, args) in queries) {
            runCatching {
                app.contentResolver.query(
                    uri,
                    arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
                    sel,
                    args,
                    "${Telephony.Sms.DATE} DESC",
                )?.use { cursor ->
                    val idxAddr = cursor.getColumnIndex(Telephony.Sms.ADDRESS)
                    val idxBody = cursor.getColumnIndex(Telephony.Sms.BODY)
                    var count = 0
                    while (cursor.moveToNext() && count < 60) {
                        count++
                        totalRowsRead++
                        val addr = if (idxAddr >= 0) cursor.getString(idxAddr).orEmpty() else ""
                        val body = if (idxBody >= 0) cursor.getString(idxBody).orEmpty() else ""
                        if (addr.isNotBlank() && body.isNotBlank() && MfsMessageParser.isAllowedSmsSender(addr)) {
                            lastSenderMatched = addr
                            val dedup = "$addr::$body"
                            if (seenRaw.add(dedup)) {
                                candidates.add(addr to body)
                            }
                        }
                    }
                }
            }
            if (totalRowsRead > 0) break
        }

        var newlySubmitted = 0
        var parsedCredits = 0
        // Process oldest -> newest so dashboard totals update chronologically
        for ((addr, body) in candidates.asReversed()) {
            val gwHint = MfsMessageParser.detectGatewayFromSender(addr)
            val parsed = MfsMessageParser.parse(body, gatewayHint = gwHint) ?: continue
            parsedCredits++
            if (app.tokenStore.hasProcessedTrx(parsed.gateway, parsed.trxId)) continue
            newlySubmitted++
            app.handleIncomingParsedPayment(parsed, sourceType = "sms")
        }

        if (newlySubmitted == 0) {
            val statusMsg = when {
                totalRowsRead == 0 ->
                    "0 new SMS since activation (pre-login SMS are safely ignored)"
                candidates.isEmpty() ->
                    "Scanned $totalRowsRead new SMS since activation • 0 from bKash/Nagad/Rocket/Upay"
                parsedCredits == 0 ->
                    "Found ${candidates.size} new SMS from '$lastSenderMatched' • 0 matched incoming payment format"
                else ->
                    "Scanned $totalRowsRead new SMS • $parsedCredits MFS credit(s) already synced"
            }
            // Only overwrite if we don't already have an active sync/error message from this run
            if (totalRowsRead == 0 || !app.tokenStore.lastDiagnostic.value.contains("Sync error")) {
                app.tokenStore.setLastDiagnostic(statusMsg)
            }
        }
        return newlySubmitted
    }
}
