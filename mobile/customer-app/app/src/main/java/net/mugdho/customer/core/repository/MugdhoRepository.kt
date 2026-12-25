package net.mugdho.customer.core.repository

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import net.mugdho.customer.BuildConfig
import net.mugdho.customer.core.model.AppConfigResponse
import net.mugdho.customer.core.model.ConfirmPaymentRequest
import net.mugdho.customer.core.model.ConfirmPaymentResponse
import net.mugdho.customer.core.model.CreateTicketRequest
import net.mugdho.customer.core.model.CustomerDashboardData
import net.mugdho.customer.core.model.CustomerLoginRequest
import net.mugdho.customer.core.model.CustomerLoginResponse
import net.mugdho.customer.core.model.CustomerNotificationsResponse
import net.mugdho.customer.core.model.CustomerProfile
import net.mugdho.customer.core.model.CustomerTicket
import net.mugdho.customer.core.model.InitiatePaymentRequest
import net.mugdho.customer.core.model.InitiatePaymentResponse
import net.mugdho.customer.core.model.InitiateRenewRequest
import net.mugdho.customer.core.model.InvoiceItem
import net.mugdho.customer.core.model.LiveTrafficData
import net.mugdho.customer.core.model.LogoutRequest
import net.mugdho.customer.core.model.MarkNoticeReadRequest
import net.mugdho.customer.core.model.PackageItem
import net.mugdho.customer.core.model.PaymentHistoryItem
import net.mugdho.customer.core.model.PaymentMethodItem
import net.mugdho.customer.core.model.PublicLookupResult
import net.mugdho.customer.core.model.PublicPaymentMethod
import net.mugdho.customer.core.model.PublicTenantItem
import net.mugdho.customer.core.model.PublicTopupInitiateRequest
import net.mugdho.customer.core.model.PublicTopupInitiateResponse
import net.mugdho.customer.core.model.RemoteRouterApproveRequest
import net.mugdho.customer.core.model.RemoteRouterStatusResponse
import net.mugdho.customer.core.model.SessionLogResponse
import net.mugdho.customer.core.model.UpdateProfileRequest
import net.mugdho.customer.core.network.NetworkModule
import net.mugdho.customer.core.storage.TokenStore
import retrofit2.HttpException
import java.io.IOException

sealed class ApiResult<out T> {
    data class Success<T>(val data: T) : ApiResult<T>()
    data class Error(val message: String, val code: Int? = null) : ApiResult<Nothing>()
}

class MugdhoRepository(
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
                403 -> "This service is unavailable for your account."
                404 -> "Requested record was not found."
                429 -> "Too many attempts. Please wait a moment and try again."
                in 500..599 -> "Service temporarily unavailable. Please try again later."
                else -> "Request could not be completed. Please try again."
            }
            ApiResult.Error(extracted ?: fallback, e.code())
        } catch (_: IOException) {
            ApiResult.Error("Unable to reach server. Please check your internet connection.")
        } catch (_: Exception) {
            ApiResult.Error("Unexpected response received. Please try again.")
        }
    }

    private fun extractSafeMessage(raw: String): String? {
        if (raw.isBlank()) return null
        val parsed = runCatching { network.json.decodeFromString(JsonObject.serializer(), raw) }.getOrNull()
            ?: return null
        val msg = parsed["message"]?.jsonPrimitive?.contentOrNull
            ?: parsed["error"]?.jsonPrimitive?.contentOrNull
            ?: return null
        val lowered = msg.lowercase()
        // Never surface internal database, SQL, or exception traces to UI
        val blocked = listOf(
            "sqlstate", "pdo", "mysql", "mariadb", "select ", "insert ", "update ", "delete ",
            "table ", "column ", "stack trace", "syntax error", "exception", "uncaught", "php "
        )
        if (blocked.any { lowered.contains(it) }) {
            return "Service temporarily unavailable. Please try again later."
        }
        return msg
    }

    suspend fun login(login: String, secret: String, rememberMe: Boolean): ApiResult<CustomerLoginResponse> {
        val result = safeCall {
            network.service().customerLogin(CustomerLoginRequest(login = login.trim(), phone = secret.trim(), returnTokens = true))
        }
        if (result is ApiResult.Success) {
            val body = result.data
            if (!body.authenticated) {
                return ApiResult.Error(body.message ?: "Invalid credentials")
            }
            if (!body.accessToken.isNullOrBlank()) {
                tokenStore.saveTokens(body.accessToken, body.refreshToken)
            } else {
                tokenStore.markCookieAuthenticated()
            }
            val company = body.company ?: body.user?.company
            if (company != null) {
                tokenStore.saveCompanyBranding(company.name, company.logoUrl, company.supportPhone)
            }
            tokenStore.saveRememberedCredentials(rememberMe, login.trim(), secret.trim())
        }
        return result
    }

    suspend fun logout() {
        runCatching {
            network.service().logout(LogoutRequest(refreshToken = tokenStore.getRefreshToken()))
        }
        tokenStore.clearSession()
    }

    suspend fun getNotifications(): ApiResult<CustomerNotificationsResponse> =
        safeCall { network.service().getNotifications() }

    suspend fun markNotificationsRead(id: Long? = null): ApiResult<Boolean> =
        safeCall {
            network.service().markNotificationsRead(MarkNoticeReadRequest(id = id))
            true
        }

    suspend fun getDashboard(): ApiResult<CustomerDashboardData> {
        val res = safeCall {
            val env = network.service().getDashboard()
            env.data ?: throw IllegalStateException("Empty dashboard")
        }
        if (res is ApiResult.Success) {
            res.data.company?.let {
                tokenStore.saveCompanyBranding(it.name, it.logoUrl, it.supportPhone)
            }
        }
        return res
    }

    suspend fun getLiveTraffic(): ApiResult<LiveTrafficData> = safeCall {
        network.service().getLiveTraffic().data ?: LiveTrafficData()
    }

    suspend fun getSessionLog(
        preset: String,
        startDate: String? = null,
        endDate: String? = null,
        page: Int = 1,
    ): ApiResult<SessionLogResponse> = safeCall {
        network.service().getSessionLog(page = page, limit = 30, preset = preset, startDate = startDate, endDate = endDate)
    }

    suspend fun getInvoices(): ApiResult<List<InvoiceItem>> = safeCall {
        network.service().getInvoices().data ?: emptyList()
    }

    suspend fun getPaymentHistory(): ApiResult<List<PaymentHistoryItem>> = safeCall {
        network.service().getPaymentHistory().data ?: emptyList()
    }

    suspend fun getPackages(): ApiResult<List<PackageItem>> = safeCall {
        network.service().getPackages().data ?: emptyList()
    }

    suspend fun getPaymentMethods(): ApiResult<List<PaymentMethodItem>> = safeCall {
        network.service().getPaymentMethods()
    }

    suspend fun initiatePayment(amount: Double?, invoiceId: String?, gateway: String): ApiResult<InitiatePaymentResponse> =
        safeCall {
            network.service().initiatePayment(
                InitiatePaymentRequest(amount = amount, invoiceId = invoiceId, gateway = gateway)
            )
        }

    suspend fun initiateRenewPayment(months: Int, gateway: String): ApiResult<InitiatePaymentResponse> =
        safeCall {
            network.service().initiateRenewPayment(InitiateRenewRequest(months = months, gateway = gateway))
        }

    suspend fun confirmPayment(paymentId: String, status: String? = null): ApiResult<ConfirmPaymentResponse> =
        safeCall {
            network.service().confirmPayment(ConfirmPaymentRequest(paymentID = paymentId, status = status))
        }

    suspend fun getTickets(): ApiResult<List<CustomerTicket>> = safeCall {
        network.service().getTickets().data ?: emptyList()
    }

    suspend fun createTicket(title: String, description: String): ApiResult<CustomerTicket> = safeCall {
        network.service().createTicket(CreateTicketRequest(title = title.trim(), description = description.trim())).data
            ?: throw IllegalStateException("Ticket error")
    }

    suspend fun updateProfile(fullName: String, phone: String, address: String, email: String): ApiResult<CustomerProfile> =
        safeCall {
            network.service().updateProfile(
                UpdateProfileRequest(fullName = fullName.trim(), phone = phone.trim(), address = address.trim(), email = email.trim())
            ).data ?: throw IllegalStateException("Profile error")
        }

    // Public Quick Pay
    suspend fun getPublicTenants(): ApiResult<List<PublicTenantItem>> = safeCall {
        network.service().getPublicTenants()
    }

    suspend fun lookupPublicTopup(query: String, tenantId: String?): ApiResult<PublicLookupResult> = safeCall {
        network.service().lookupPublicTopup(query = query.trim(), tenantId = tenantId)
    }

    suspend fun getPublicPaymentMethods(tenantId: String): ApiResult<List<PublicPaymentMethod>> = safeCall {
        network.service().getPublicPaymentMethods(tenantId = tenantId)
    }

    suspend fun initiatePublicTopup(
        tenantId: String,
        type: String,
        customerId: String?,
        userId: String?,
        amount: Double,
        gateway: String,
    ): ApiResult<PublicTopupInitiateResponse> = safeCall {
        network.service().initiatePublicTopup(
            PublicTopupInitiateRequest(
                tenantId = tenantId,
                type = type,
                customerId = customerId,
                userId = userId,
                amount = amount,
                gateway = gateway,
            )
        )
    }

    suspend fun checkAppConfig(): ApiResult<AppConfigResponse> = safeCall {
        network.service().getAppConfig(
            appKey = "customer_app",
            versionCode = BuildConfig.VERSION_CODE,
            versionName = BuildConfig.VERSION_NAME,
            deviceId = tokenStore.getOrCreateDeviceId(),
        )
    }

    suspend fun getPendingRemoteRouter(): ApiResult<RemoteRouterStatusResponse> = safeCall {
        network.service().getRemoteRouterPending()
    }

    suspend fun approveRemoteRouter(
        sessionUid: String?,
        routerIp: String,
        routerPort: Int,
        routerScheme: String,
        wifiSsid: String?,
    ): ApiResult<RemoteRouterStatusResponse> = safeCall {
        network.service().approveRemoteRouter(
            RemoteRouterApproveRequest(
                sessionUid = sessionUid,
                routerIp = routerIp,
                routerPort = routerPort,
                routerScheme = routerScheme,
                wifiSsid = wifiSsid,
                deviceName = android.os.Build.MODEL,
            )
        )
    }

    suspend fun stopRemoteRouter(): ApiResult<RemoteRouterStatusResponse> = safeCall {
        network.service().stopRemoteRouter()
    }
}
