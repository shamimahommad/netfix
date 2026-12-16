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
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Telephony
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
import net.mugdho.merchant.receiver.InternalKeepAliveReceiver

class MerchantKeepAliveService : Service() {
    private var monitorJob: Job? = null
    private var smsObserver: ContentObserver? = null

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
        registerSmsObserver(app)
        startMonitorLoop(app)
        scheduleHeartbeatAlarm(applicationContext)
        return START_STICKY
    }

    private fun registerSmsObserver(app: MerchantApplication) {
        if (smsObserver != null) return
        val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                super.onChange(selfChange)
                app.appScope.launch {
                    runWithWakeLock(app) {
                        app.repository.flushPendingQueue()
                        SmsInboxScanner.scanRecentInbox(app, lookbackHours = 24)
                    }
                }
            }
        }
        runCatching {
            contentResolver.registerContentObserver(Telephony.Sms.CONTENT_URI, true, observer)
            smsObserver = observer
        }
    }

    private suspend fun runWithWakeLock(app: MerchantApplication, block: suspend () -> Unit) {
        val pm = app.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val wl = runCatching {
            pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MugdhoMerchant::SmsSyncLock")
        }.getOrNull()
        runCatching { wl?.acquire(15_000L) }
        try {
            block()
        } finally {
            runCatching { if (wl?.isHeld == true) wl.release() }
        }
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
                    runWithWakeLock(app) {
                        app.repository.flushPendingQueue()
                        SmsInboxScanner.scanRecentInbox(app, lookbackHours = 24)
                    }
                }
                delay(20_000L)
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
        smsObserver?.let { obs ->
            runCatching { contentResolver.unregisterContentObserver(obs) }
        }
        smsObserver = null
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
            scheduleRestartWithDelay(context, 2500L, 4103)
        }

        fun scheduleHeartbeatAlarm(context: Context) {
            scheduleRestartWithDelay(context, 120_000L, 4104)
        }

        private fun scheduleRestartWithDelay(context: Context, delayMs: Long, reqCode: Int) {
            runCatching {
                val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
                val intent = Intent(context, InternalKeepAliveReceiver::class.java).apply {
                    action = InternalKeepAliveReceiver.ACTION_RESTART_SERVICE
                }
                val pi = PendingIntent.getBroadcast(
                    context,
                    reqCode,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                val triggerAt = SystemClock.elapsedRealtime() + delayMs
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    runCatching {
                        alarm.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
                    }.onFailure {
                        alarm.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
                    }
                } else {
                    alarm.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
                }
            }
        }
    }
}
