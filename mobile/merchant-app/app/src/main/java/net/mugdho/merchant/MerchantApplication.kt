package net.mugdho.merchant

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import net.mugdho.merchant.core.network.NetworkModule
import net.mugdho.merchant.core.parser.MfsMessageParser
import net.mugdho.merchant.core.repository.ApiResult
import net.mugdho.merchant.core.repository.MerchantRepository
import net.mugdho.merchant.core.storage.PendingMfsPayload
import net.mugdho.merchant.core.storage.TokenStore
import net.mugdho.merchant.service.MerchantKeepAliveService
import net.mugdho.merchant.service.SmsInboxScanner

class MerchantApplication : Application() {
    lateinit var tokenStore: TokenStore
        private set
    lateinit var networkModule: NetworkModule
        private set
    lateinit var repository: MerchantRepository
        private set

    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val ingestMutex = Mutex()
    private val inFlightKeys = mutableSetOf<String>()

    private val _liveEvents = MutableSharedFlow<String>(extraBufferCapacity = 16)
    val liveEvents = _liveEvents.asSharedFlow()

    override fun onCreate() {
        super.onCreate()
        tokenStore = TokenStore(applicationContext)
        networkModule = NetworkModule(tokenStore)
        repository = MerchantRepository(networkModule, tokenStore)
        if (tokenStore.hasActiveSession() && tokenStore.isKeepAliveEnabled()) {
            MerchantKeepAliveService.start(applicationContext)
        }
    }

    suspend fun syncPendingAndInbox() {
        if (!tokenStore.hasActiveSession()) return
        repository.flushPendingQueue()
        SmsInboxScanner.scanRecentInbox(this, lookbackHours = 24)
    }

    suspend fun handleIncomingParsedPayment(
        parsed: MfsMessageParser.ParsedMfsPayment,
        sourceType: String,
    ) {
        if (!tokenStore.hasActiveSession()) return
        if (!tokenStore.isProviderEnabled(parsed.gateway)) return

        val isMerchantChannel = parsed.paymentChannel == "merchant_payment"
        val isSendMoney = parsed.paymentChannel == "send_money" || parsed.paymentChannel == "cash_in"
        if (isMerchantChannel && !tokenStore.isMerchantPaymentEnabled()) return
        if (isSendMoney && !tokenStore.isSendMoneyEnabled()) return

        val dedupKey = "${parsed.gateway.lowercase()}:${parsed.trxId.uppercase()}"
        val acquired = ingestMutex.withLock {
            if (tokenStore.hasProcessedTrx(parsed.gateway, parsed.trxId)) {
                false
            } else {
                inFlightKeys.add(dedupKey)
            }
        }
        if (!acquired) return

        try {
            val payload = PendingMfsPayload(
                gateway = parsed.gateway,
                paymentChannel = parsed.paymentChannel,
                sourceType = sourceType,
                amount = parsed.amount,
                trxId = parsed.trxId,
                senderPhone = parsed.senderPhone,
                reference = parsed.reference,
                allowPhoneMatch = tokenStore.isMatchByPhoneEnabled(),
            )

            when (val res = repository.ingestOrQueue(payload)) {
                is ApiResult.Success -> {
                    tokenStore.markTrxProcessed(parsed.gateway, parsed.trxId)
                    val msg = res.data.message ?: "Payment synced: ${parsed.trxId}"
                    tokenStore.setLastDiagnostic("${parsed.gateway.uppercase()} ৳${parsed.amount} (${parsed.trxId}): $msg")
                    _liveEvents.tryEmit(msg)
                }
                is ApiResult.Error -> {
                    // Do not retry non-transient 4xx validation/permission rejections endlessly
                    if (!res.isNetworkError && res.code != null && res.code in 400..499 && res.code != 401 && res.code != 408 && res.code != 429) {
                        tokenStore.markTrxProcessed(parsed.gateway, parsed.trxId)
                    }
                    val msg = if (res.isNetworkError || res.code == null || res.code >= 500) {
                        "Offline/Queued ${parsed.trxId} (${parsed.gateway.uppercase()} ৳${parsed.amount}) for auto-sync"
                    } else {
                        "Sync error (${parsed.trxId}): ${res.message}"
                    }
                    tokenStore.setLastDiagnostic(msg)
                    _liveEvents.tryEmit(msg)
                }
            }
        } finally {
            ingestMutex.withLock {
                inFlightKeys.remove(dedupKey)
            }
        }
    }
}
