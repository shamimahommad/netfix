package net.mugdho.merchant.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import net.mugdho.merchant.MerchantApplication
import net.mugdho.merchant.service.MerchantKeepAliveService

class InternalKeepAliveReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_RESTART_SERVICE) return
        val app = context.applicationContext as? MerchantApplication ?: return
        if (app.tokenStore.hasActiveSession() && app.tokenStore.isKeepAliveEnabled()) {
            MerchantKeepAliveService.start(context)
        }
    }

    companion object {
        const val ACTION_RESTART_SERVICE = "net.mugdho.merchant.RESTART_SERVICE"
    }
}
