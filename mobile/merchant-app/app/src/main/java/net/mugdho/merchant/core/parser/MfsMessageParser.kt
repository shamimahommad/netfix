package net.mugdho.merchant.core.parser

/**
 * Privacy-first strict MFS transaction parser.
 * - Accepts ONLY known MFS SMS sender IDs / official wallet notification packages.
 * - Ignores OTPs, verification codes, promotional alerts, and outgoing debits.
 * - Never sends unrelated raw SMS content outside the device.
 */
object MfsMessageParser {
    data class ParsedMfsPayment(
        val gateway: String,
        val paymentChannel: String,
        val amount: Double,
        val trxId: String,
        val senderPhone: String,
        val reference: String,
    )

    private val allowedSmsSenders = setOf(
        "bkash", "16247",
        "nagad", "16167",
        "rocket", "16216", "dbbl", "nexus",
        "upay", "16268"
    )

    private val allowedNotificationPackages = mapOf(
        "com.bKash.customerapp" to "bkash",
        "com.bKash.businessapp" to "bkash",
        "com.bKash.merchantapp" to "bkash",
        "com.konasl.nagad" to "nagad",
        "com.konasl.nagad.uddokta" to "nagad",
        "com.dbbl.nexus.pay" to "rocket",
        "bd.com.upay.customer" to "upay",
        "bd.com.upay.merchant" to "upay",
    )

    private val smsNotificationPackages = setOf(
        "com.google.android.apps.messaging",
        "com.android.mms",
        "com.miui.mms",
        "com.samsung.android.messaging",
        "com.oneplus.mms",
        "com.coloros.mms",
        "com.oppo.mms",
        "com.vivo.message",
    )

    fun detectGatewayFromSender(sender: String?): String? {
        val clean = sender?.trim()?.lowercase()?.replace(Regex("[^a-z0-9]"), "") ?: return null
        if (clean.isEmpty()) return null
        return when {
            clean.contains("bkash") || clean.contains("16247") -> "bkash"
            clean.contains("nagad") || clean.contains("16167") -> "nagad"
            clean.contains("rocket") || clean.contains("16216") || clean.contains("dbbl") || clean.contains("nexus") -> "rocket"
            clean.contains("upay") || clean.contains("16268") -> "upay"
            else -> null
        }
    }

    fun isAllowedSmsSender(sender: String?): Boolean {
        val clean = sender?.trim()?.lowercase()?.replace(Regex("[^a-z0-9]"), "") ?: return false
        if (clean.isEmpty()) return false
        return allowedSmsSenders.any { clean == it || clean.contains(it) }
    }

    fun isSmsAppPackage(pkg: String?): Boolean {
        if (pkg.isNullOrBlank()) return false
        return smsNotificationPackages.any { pkg.equals(it, ignoreCase = true) } ||
            pkg.contains("messaging", ignoreCase = true) ||
            pkg.contains(".mms", ignoreCase = true)
    }

    fun detectGatewayFromPackage(pkg: String?): String? {
        if (pkg.isNullOrBlank()) return null
        return allowedNotificationPackages[pkg]
            ?: allowedNotificationPackages.entries.firstOrNull { pkg.contains(it.key, ignoreCase = true) }?.value
            ?: when {
                pkg.contains("bkash", ignoreCase = true) -> "bkash"
                pkg.contains("nagad", ignoreCase = true) -> "nagad"
                pkg.contains("rocket", ignoreCase = true) || pkg.contains("dbbl", ignoreCase = true) -> "rocket"
                pkg.contains("upay", ignoreCase = true) -> "upay"
                else -> null
            }
    }

    fun parse(body: String, gatewayHint: String? = null): ParsedMfsPayment? {
        val text = body.trim().replace(Regex("\\s+"), " ")
        if (text.isEmpty()) return null

        // Block OTP, verification, and outgoing payment messages
        val isOtpOrOutgoing = Regex(
            "\\b(otp|one[\\s-]?time|verification\\s+code|pin\\s+is|cash\\s+out|you\\s+have\\s+sent|you\\s+sent|send\\s+money\\s+to|payment\\s+of\\s+(?:tk|bdt)[\\s.,0-9]+\\s+to)\\b",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(text)
        val hasIncomingCredit = Regex(
            "(you\\s+(?:have\\s+)?received|you'?ve\\s+received|has\\s+received|received\\s+(?:a\\s+)?(?:payment|tk|bdt|৳|money|from)|payment\\s+received|money\\s+received|payment\\s+(?:of\\s+)?(?:tk|bdt|৳)?[\\s.,0-9]+\\s*(?:received|from)|cash[\\s-]*in\\s+(?:of\\s+)?(?:tk|bdt|৳)?[\\s.,0-9]+|credited)",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(text)

        if (!hasIncomingCredit || (isOtpOrOutgoing && !hasIncomingCredit)) {
            return null
        }

        val lower = text.lowercase()
        val gateway = when {
            !gatewayHint.isNullOrBlank() -> gatewayHint.lowercase()
            lower.contains("bkash") -> "bkash"
            lower.contains("nagad") -> "nagad"
            lower.contains("rocket") || lower.contains("dbbl") -> "rocket"
            lower.contains("upay") -> "upay"
            else -> return null
        }

        val paymentChannel = when {
            Regex("(received\\s+(?:a\\s+)?payment|payment\\s+received|customer\\s+payment|merchant|payment\\s+(?:of\\s+)?(?:tk|bdt|৳)[\\s.,0-9]+\\s*(?:received|from))", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "merchant_payment"
            Regex("cash[\\s-]*in", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "cash_in"
            else -> "send_money"
        }

        val amtPrefixMatch = Regex("(?:amount[:\\s]*)?(?:tk|bdt|৳)\\.?\\s*([0-9][0-9,]*(?:\\.\\d{1,2})?)", RegexOption.IGNORE_CASE).find(text)
        val amtSuffixMatch = Regex("(?:amount[:\\s]*)?([0-9][0-9,]*(?:\\.\\d{1,2})?)\\s*(?:tk|bdt|৳)\\b", RegexOption.IGNORE_CASE).find(text)
        val rawAmt = amtPrefixMatch?.groupValues?.getOrNull(1) ?: amtSuffixMatch?.groupValues?.getOrNull(1) ?: return null
        val amount = rawAmt.replace(",", "").toDoubleOrNull() ?: return null
        if (amount <= 0.0) return null

        val trxMatch = Regex("(?:trx\\s*id|txn\\s*id|txnid|trxid|trans(?:action)?\\s*id)\\s*[:.#=-]?\\s*([A-Z0-9]{5,32})", RegexOption.IGNORE_CASE)
            .find(text) ?: return null
        val trxId = trxMatch.groupValues[1].uppercase()

        val phoneMatch = Regex("(?:from|sender|customer|a/c)\\s*[:#]?\\s*(?:\\+?88)?(01[3-9]\\d{8})", RegexOption.IGNORE_CASE).find(text)
            ?: Regex("(?:\\+?88)?(01[3-9]\\d{8})").find(text)
        val senderPhone = phoneMatch?.groupValues?.lastOrNull().orEmpty()

        val refMatch = Regex("(?:ref(?:erence)?)\\s*[:.#=-]?\\s*([A-Za-z0-9_.\\-@]{1,64})", RegexOption.IGNORE_CASE).find(text)
        val rawRef = refMatch?.groupValues?.getOrNull(1)?.trim(' ', '.', ',', ';') ?: ""
        val cleanRef = if (rawRef.lowercase() in setOf("na", "n/a", "none", "fee", "balance")) "" else rawRef

        return ParsedMfsPayment(
            gateway = gateway,
            paymentChannel = paymentChannel,
            amount = amount,
            trxId = trxId,
            senderPhone = senderPhone,
            reference = cleanRef,
        )
    }
}
