package net.mugdho.merchant.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import net.mugdho.merchant.MerchantApplication
import net.mugdho.merchant.service.MerchantKeepAliveService

class BootAndKeepAliveReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (
            action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED ||
            action == ACTION_RESTART_SERVICE
        ) {
            val app = context.applicationContext as? MerchantApplication ?: return
            if (app.tokenStore.hasActiveSession() && app.tokenStore.isKeepAliveEnabled()) {
                MerchantKeepAliveService.start(context)
            }
        }
    }

    companion object {
        const val ACTION_RESTART_SERVICE = "net.mugdho.merchant.RESTART_SERVICE"
    }
}
