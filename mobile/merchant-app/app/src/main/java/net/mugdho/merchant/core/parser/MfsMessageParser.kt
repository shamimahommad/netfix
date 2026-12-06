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
        "rocket", "16216", "dbbl",
        "upay", "16268"
    )

    private val allowedNotificationPackages = mapOf(
        "com.bKash.customerapp" to "bkash",
        "com.bKash.businessapp" to "bkash",
        "com.konasl.nagad" to "nagad",
        "com.konasl.nagad.uddokta" to "nagad",
        "com.dbbl.nexus.pay" to "rocket",
        "bd.com.upay.customer" to "upay",
        "bd.com.upay.merchant" to "upay",
    )

    fun isAllowedSmsSender(sender: String?): Boolean {
        val clean = sender?.trim()?.lowercase()?.replace(Regex("[^a-z0-9]"), "") ?: return false
        if (clean.isEmpty()) return false
        return allowedSmsSenders.any { clean == it || clean.contains(it) }
    }

    fun detectGatewayFromPackage(pkg: String?): String? {
        if (pkg.isNullOrBlank()) return null
        return allowedNotificationPackages[pkg]
            ?: allowedNotificationPackages.entries.firstOrNull { pkg.contains(it.key, ignoreCase = true) }?.value
    }

    fun parse(body: String, gatewayHint: String? = null): ParsedMfsPayment? {
        val text = body.trim().replace(Regex("\\s+"), " ")
        if (text.isEmpty()) return null

        // Block OTP, verification, and outgoing payment messages
        val isOtpOrOutgoing = Regex(
            "\\b(otp|one[\\s-]?time|verification\\s+code|pin\\s+is|cash\\s+out|you\\s+have\\s+sent|payment\\s+of\\s+tk[\\s.,0-9]+\\s+to)\\b",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(text)
        val hasIncomingCredit = Regex(
            "(you\\s+have\\s+received|received\\s+payment|money\\s+received|payment\\s+received|credited)",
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
            Regex("(received\\s+payment|payment\\s+received|customer\\s+payment|merchant)", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "merchant_payment"
            Regex("cash\\s*in", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "cash_in"
            else -> "send_money"
        }

        val amtMatch = Regex("(?:amount[:\\s]*)?(?:tk|bdt|৳)\\.?\\s*([0-9][0-9,]*(?:\\.\\d{1,2})?)", RegexOption.IGNORE_CASE)
            .find(text) ?: return null
        val amount = amtMatch.groupValues[1].replace(",", "").toDoubleOrNull() ?: return null
        if (amount <= 0.0) return null

        val trxMatch = Regex("(?:trx\\s*id|txn\\s*id|txnid|trxid|trans(?:action)?\\s*id)\\s*[:.#-]?\\s*([A-Z0-9]{6,32})", RegexOption.IGNORE_CASE)
            .find(text) ?: return null
        val trxId = trxMatch.groupValues[1].uppercase()

        val phoneMatch = Regex("(?:from|sender|a/c)\\s*[:#]?\\s*(?:\\+?88)?(01[3-9]\\d{8})", RegexOption.IGNORE_CASE).find(text)
            ?: Regex("\\b(?:\\+?88)?(01[3-9]\\d{8})\\b").find(text)
        val senderPhone = phoneMatch?.groupValues?.lastOrNull().orEmpty()

        val refMatch = Regex("(?:ref(?:erence)?)\\s*[:.#-]?\\s*([A-Za-z0-9_.\\-@]{1,64})", RegexOption.IGNORE_CASE).find(text)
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
