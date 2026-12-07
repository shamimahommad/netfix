package net.mugdho.merchant.service

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import net.mugdho.merchant.MainActivity
import net.mugdho.merchant.MerchantApplication
import net.mugdho.merchant.R
import net.mugdho.merchant.receiver.BootAndKeepAliveReceiver

class MerchantKeepAliveService : Service() {
    private var monitorJob: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val app = applicationContext as? MerchantApplication
        if (app == null || !app.tokenStore.hasActiveSession() || !app.tokenStore.isKeepAliveEnabled()) {
            stopSelf()
            return START_NOT_STICKY
        }

        ensureChannel()
        val notification = buildNotification("Listening in background for bKash, Nagad, Rocket & Upay")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        requestListenerRebind()
        startMonitorLoop(app)
        return START_STICKY
    }

    private fun startMonitorLoop(app: MerchantApplication) {
        if (monitorJob?.isActive == true) return
        monitorJob = app.appScope.launch {
            while (isActive) {
                if (!app.tokenStore.hasActiveSession() || !app.tokenStore.isKeepAliveEnabled()) {
                    stopSelf()
                    break
                }
                runCatching {
                    app.repository.flushPendingQueue()
                    SmsInboxScanner.scanRecentInbox(app, lookbackHours = 12)
                }
                delay(25_000L)
            }
        }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val app = applicationContext as? MerchantApplication
        if (app != null && app.tokenStore.hasActiveSession() && app.tokenStore.isKeepAliveEnabled()) {
            scheduleRestart(applicationContext)
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        monitorJob?.cancel()
        monitorJob = null
        val app = applicationContext as? MerchantApplication
        if (app != null && app.tokenStore.hasActiveSession() && app.tokenStore.isKeepAliveEnabled()) {
            scheduleRestart(applicationContext)
        }
        super.onDestroy()
    }

    private fun requestListenerRebind() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            runCatching {
                NotificationListenerService.requestRebind(
                    ComponentName(this, MfsNotificationListenerService::class.java),
                )
            }
        }
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "MFS Background Capture",
                    NotificationManager.IMPORTANCE_LOW,
                ).apply {
                    description = "Keeps incoming bKash, Nagad, Rocket and Upay auto-sync active"
                    setShowBadge(false)
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    private fun buildNotification(text: String) =
        NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_mugdho_logo)
            .setContentTitle("Mugdho Merchant Active")
            .setContentText(text)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(
                PendingIntent.getActivity(
                    this,
                    1,
                    Intent(this, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    },
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                ),
            )
            .build()

    companion object {
        private const val CHANNEL_ID = "mfs_keep_alive"
        private const val NOTIFICATION_ID = 4102

        fun start(context: Context) {
            val app = context.applicationContext as? MerchantApplication ?: return
            if (!app.tokenStore.hasActiveSession() || !app.tokenStore.isKeepAliveEnabled()) return
            runCatching {
                ContextCompat.startForegroundService(
                    context.applicationContext,
                    Intent(context.applicationContext, MerchantKeepAliveService::class.java),
                )
            }
        }

        fun stop(context: Context) {
            runCatching {
                context.applicationContext.stopService(
                    Intent(context.applicationContext, MerchantKeepAliveService::class.java),
                )
            }
        }

        fun scheduleRestart(context: Context) {
            runCatching {
                val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
                val intent = Intent(context, BootAndKeepAliveReceiver::class.java).apply {
                    action = BootAndKeepAliveReceiver.ACTION_RESTART_SERVICE
                }
                val pi = PendingIntent.getBroadcast(
                    context,
                    4103,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                alarm.set(
                    AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + 2500L,
                    pi,
                )
            }
        }
    }
}
