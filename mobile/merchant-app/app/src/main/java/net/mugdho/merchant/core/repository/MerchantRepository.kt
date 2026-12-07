package net.mugdho.merchant.core.repository

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import net.mugdho.merchant.BuildConfig
import net.mugdho.merchant.core.model.AdminLoginRequest
import net.mugdho.merchant.core.model.AdminLoginResponse
import net.mugdho.merchant.core.model.AppConfigResponse
import net.mugdho.merchant.core.model.AssignRequest
import net.mugdho.merchant.core.model.CustomerSearchItem
import net.mugdho.merchant.core.model.IgnoreRequest
import net.mugdho.merchant.core.model.LogoutRequest
import net.mugdho.merchant.core.model.MatchedEventItem
import net.mugdho.merchant.core.model.MerchantDashboardData
import net.mugdho.merchant.core.model.MfsIngestRequest
import net.mugdho.merchant.core.model.MfsIngestResponse
import net.mugdho.merchant.core.model.UnmatchedEventItem
import net.mugdho.merchant.core.network.NetworkModule
import net.mugdho.merchant.core.storage.PendingMfsPayload
import net.mugdho.merchant.core.storage.TokenStore
import retrofit2.HttpException
import java.io.IOException

sealed class ApiResult<out T> {
    data class Success<T>(val data: T) : ApiResult<T>()
    data class Error(val message: String, val code: Int? = null, val isNetworkError: Boolean = false) : ApiResult<Nothing>()
}

class MerchantRepository(
    private val network: NetworkModule,
    private val tokenStore: TokenStore,
) {
    private suspend fun <T> safeCall(block: suspend () -> T): ApiResult<T> {
        return try {
            ApiResult.Success(block())
        } catch (e: HttpException) {
            val raw = runCatching { e.response()?.errorBody()?.string() }.getOrNull().orEmpty()
            val extracted = extractSafeMessage(raw)
            val fallback = when (e.code()) {
                401 -> "Session expired. Please sign in again."
                403 -> "Merchant App access is not enabled for your account."
                404 -> "Requested item was not found."
                429 -> "Too many requests. Please wait a moment."
                in 500..599 -> "Service temporarily unavailable. Please try again later."
                else -> "Unable to complete request. Please try again."
            }
            ApiResult.Error(extracted ?: fallback, e.code(), isNetworkError = false)
        } catch (_: IOException) {
            ApiResult.Error("No internet connection. Saved offline if applicable.", isNetworkError = true)
        } catch (_: Exception) {
            ApiResult.Error("Service temporarily unavailable. Please try again later.")
        }
    }

    /**
     * Strictly strip any internal DB/SQL/stack/API-route strings before showing to UI.
     */
    private fun extractSafeMessage(raw: String): String? {
        if (raw.isBlank()) return null
        val parsed = runCatching { network.json.decodeFromString(JsonObject.serializer(), raw) }.getOrNull()
            ?: return null
        val msg = parsed["message"]?.jsonPrimitive?.contentOrNull
            ?: parsed["error"]?.jsonPrimitive?.contentOrNull
            ?: return null
        val lowered = msg.lowercase()
        val blocked = listOf(
            "sqlstate", "pdo", "mysql", "mariadb", "select ", "insert ", "update ", "delete ",
            "table ", "column ", "stack trace", "syntax error", "exception", "uncaught", "php ",
            "/api/", "http://", "https://", "jwt", "bearer"
        )
        if (blocked.any { lowered.contains(it) }) {
            return "Service temporarily unavailable. Please try again later."
        }
        return msg
    }

    suspend fun login(login: String, secret: String, rememberMe: Boolean): ApiResult<AdminLoginResponse> {
        val result = safeCall {
            network.service().login(AdminLoginRequest(login = login.trim(), password = secret, returnTokens = true))
        }
        if (result is ApiResult.Success) {
            val body = result.data
            if (!body.authenticated) {
                return ApiResult.Error(body.message ?: "Invalid login credentials")
            }
            val u = body.user
            if (u == null || u.userType == "customer" || u.roleCode.lowercase() == "customer") {
                return ApiResult.Error("Please sign in using an ISP Admin or authorized Reseller account.")
            }
            val role = u.roleCode.lowercase()
            val isLevel0 = u.userType == "saas" || role in setOf("admin", "isp_admin", "manager", "tenant_admin", "saas_admin", "super_admin")
            val hasPerm = isLevel0 || (u.permissions["can_use_merchant_app"] == true)
            if (!hasPerm) {
                return ApiResult.Error("Merchant App permission is not enabled for your account. Contact your ISP Admin.")
            }

            if (!body.accessToken.isNullOrBlank()) {
                tokenStore.saveTokens(body.accessToken, body.refreshToken)
            } else {
                tokenStore.markCookieAuthenticated()
            }
            tokenStore.saveRememberedCredentials(rememberMe, login.trim(), secret)
        }
        return result
    }

    suspend fun logout() {
        runCatching {
            network.service().logout(LogoutRequest(tokenStore.getRefreshToken()))
        }
        tokenStore.clearSession()
    }

    suspend fun checkAppConfig(): ApiResult<AppConfigResponse> = safeCall {
        network.service().getAppConfig(
            appKey = "merchant_app",
            versionCode = BuildConfig.VERSION_CODE,
            versionName = BuildConfig.VERSION_NAME,
            deviceId = tokenStore.getOrCreateDeviceId(),
        )
    }

    suspend fun getDashboard(): ApiResult<MerchantDashboardData> = safeCall {
        network.service().getDashboard().data ?: MerchantDashboardData()
    }

    suspend fun getUnmatched(): ApiResult<List<UnmatchedEventItem>> = safeCall {
        network.service().getUnmatched().data ?: emptyList()
    }

    suspend fun getHistory(gateway: String? = null, search: String? = null): ApiResult<List<MatchedEventItem>> = safeCall {
        network.service().getHistory(gateway = gateway, search = search).data ?: emptyList()
    }

    suspend fun searchCustomers(query: String): ApiResult<List<CustomerSearchItem>> = safeCall {
        network.service().searchCustomers(query).data ?: emptyList()
    }

    suspend fun assignUnmatched(eventId: Long?, transactionId: Long?, customerId: String, months: Int): ApiResult<String> = safeCall {
        network.service().assignUnmatched(
            AssignRequest(eventId = eventId, transactionId = transactionId, customerId = customerId, months = months)
        ).message ?: "Payment assigned and service activated."
    }

    suspend fun ignoreUnmatched(eventId: Long?, transactionId: Long?): ApiResult<String> = safeCall {
        network.service().ignoreUnmatched(
            IgnoreRequest(eventId = eventId, transactionId = transactionId)
        ).message ?: "Marked as ignored."
    }

    suspend fun ingestOrQueue(payload: PendingMfsPayload): ApiResult<MfsIngestResponse> {
        val res = safeCall {
            network.service().ingestMfsPayment(
                MfsIngestRequest(
                    gateway = payload.gateway,
                    paymentChannel = payload.paymentChannel,
                    sourceType = payload.sourceType,
                    amount = payload.amount,
                    trxId = payload.trxId,
                    senderPhone = payload.senderPhone,
                    reference = payload.reference,
                    allowPhoneMatch = payload.allowPhoneMatch,
                )
            )
        }
        if (res is ApiResult.Error && (res.isNetworkError || res.code == null || res.code >= 500)) {
            tokenStore.enqueuePending(payload)
        }
        return res
    }

    suspend fun flushPendingQueue(): Int {
        val pending = tokenStore.getPendingQueue()
        if (pending.isEmpty() || !tokenStore.hasActiveSession()) return 0
        val remaining = mutableListOf<PendingMfsPayload>()
        var synced = 0
        for (item in pending) {
            val res = safeCall {
                network.service().ingestMfsPayment(
                    MfsIngestRequest(
                        gateway = item.gateway,
                        paymentChannel = item.paymentChannel,
                        sourceType = item.sourceType,
                        amount = item.amount,
                        trxId = item.trxId,
                        senderPhone = item.senderPhone,
                        reference = item.reference,
                        allowPhoneMatch = item.allowPhoneMatch,
                    )
                )
            }
            when (res) {
                is ApiResult.Success -> synced++
                is ApiResult.Error -> {
                    if (res.isNetworkError || (res.code != null && res.code >= 500)) {
                        remaining.add(item)
                    }
                    // Permanent 4xx errors (e.g. forbidden/invalid) are dropped cleanly so queue doesn't jam
                }
            }
        }
        tokenStore.savePendingQueue(remaining)
        return synced
    }
}
