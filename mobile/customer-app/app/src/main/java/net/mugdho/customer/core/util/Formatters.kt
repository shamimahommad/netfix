package net.mugdho.customer.core.util

import java.text.DecimalFormat
import java.text.SimpleDateFormat
import java.util.Locale

object Formatters {
    private val currencyFmt = DecimalFormat("#,##0.##")
    private val speedFmt = DecimalFormat("0.##")

    fun currency(amount: Double): String = "৳${currencyFmt.format(amount)}"

    fun speedBps(bps: Double): Pair<String, String> {
        val safe = bps.coerceAtLeast(0.0)
        return when {
            safe >= 1_000_000.0 -> Pair(String.format(Locale.US, "%.2f", safe / 1_000_000.0), "Mbps")
            safe >= 1_000.0 -> Pair(String.format(Locale.US, "%.1f", safe / 1_000.0), "Kbps")
            else -> Pair(Math.round(safe).toString(), "bps")
        }
    }

    fun bytes(bytes: Long): String {
        if (bytes <= 0) return "0 MB"
        val kb = bytes / 1024.0
        val mb = kb / 1024.0
        val gb = mb / 1024.0
        return when {
            gb >= 1.0 -> "${speedFmt.format(gb)} GB"
            mb >= 1.0 -> "${speedFmt.format(mb)} MB"
            else -> "${currencyFmt.format(kb.toInt())} KB"
        }
    }

    fun shortDate(raw: String?): String {
        if (raw.isNullOrBlank()) return "—"
        val patterns = listOf(
            "yyyy-MM-dd HH:mm:ss",
            "yyyy-MM-dd'T'HH:mm:ss",
            "yyyy-MM-dd",
        )
        for (pattern in patterns) {
            try {
                val parser = SimpleDateFormat(pattern, Locale.US)
                val date = parser.parse(raw.take(pattern.length.coerceAtMost(raw.length))) ?: continue
                return SimpleDateFormat("dd MMM yyyy", Locale.US).format(date)
            } catch (_: Exception) {
            }
        }
        return raw.take(10)
    }

    fun dateTime(raw: String?): String {
        if (raw.isNullOrBlank()) return "—"
        val patterns = listOf("yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ss")
        for (pattern in patterns) {
            try {
                val parser = SimpleDateFormat(pattern, Locale.US)
                val date = parser.parse(raw.take(19)) ?: continue
                return SimpleDateFormat("dd MMM, hh:mm a", Locale.US).format(date)
            } catch (_: Exception) {
            }
        }
        return raw
    }
}
