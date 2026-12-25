package net.mugdho.customer.core.network

import kotlinx.serialization.json.JsonObject
import net.mugdho.customer.core.model.ApiEnvelope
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
import net.mugdho.customer.core.model.RefreshRequest
import net.mugdho.customer.core.model.RefreshResponse
import net.mugdho.customer.core.model.RemoteRouterApproveRequest
import net.mugdho.customer.core.model.RemoteRouterStatusResponse
import net.mugdho.customer.core.model.SessionLogResponse
import net.mugdho.customer.core.model.SimpleActionResponse
import net.mugdho.customer.core.model.UpdateProfileRequest
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Query

interface MugdhoApiService {

    @POST("auth/customer-login")
    suspend fun customerLogin(@Body body: CustomerLoginRequest): CustomerLoginResponse

    @POST("auth/refresh")
    suspend fun refreshToken(@Body body: RefreshRequest): RefreshResponse

    @POST("auth/logout")
    suspend fun logout(@Body body: LogoutRequest): SimpleActionResponse

    @GET("customer/dashboard")
    suspend fun getDashboard(): ApiEnvelope<CustomerDashboardData>

    @GET("customer/notifications")
    suspend fun getNotifications(): CustomerNotificationsResponse

    @POST("customer/notifications/read")
    suspend fun markNotificationsRead(@Body body: MarkNoticeReadRequest): SimpleActionResponse

    @GET("customer/live-traffic")
    suspend fun getLiveTraffic(): ApiEnvelope<LiveTrafficData>

    @GET("customer/session-log")
    suspend fun getSessionLog(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 30,
        @Query("preset") preset: String = "this_month",
        @Query("start_date") startDate: String? = null,
        @Query("end_date") endDate: String? = null,
    ): SessionLogResponse

    @GET("customer/invoices")
    suspend fun getInvoices(): ApiEnvelope<List<InvoiceItem>>

    @GET("customer/payment-history")
    suspend fun getPaymentHistory(): ApiEnvelope<List<PaymentHistoryItem>>

    @GET("customer/packages")
    suspend fun getPackages(): ApiEnvelope<List<PackageItem>>

    @GET("customer/payment-methods")
    suspend fun getPaymentMethods(): List<PaymentMethodItem>

    @POST("customer/initiate-payment")
    suspend fun initiatePayment(@Body body: InitiatePaymentRequest): InitiatePaymentResponse

    @POST("customer/initiate-renew-payment")
    suspend fun initiateRenewPayment(@Body body: InitiateRenewRequest): InitiatePaymentResponse

    @POST("customer/confirm-payment")
    suspend fun confirmPayment(@Body body: ConfirmPaymentRequest): ConfirmPaymentResponse

    @GET("customer/tickets")
    suspend fun getTickets(): ApiEnvelope<List<CustomerTicket>>

    @POST("customer/tickets")
    suspend fun createTicket(@Body body: CreateTicketRequest): ApiEnvelope<CustomerTicket>

    @POST("customer/update-profile")
    suspend fun updateProfile(@Body body: UpdateProfileRequest): ApiEnvelope<CustomerProfile>

    // Public Quick Pay (Unauthenticated)
    @GET("public/topup/tenants")
    suspend fun getPublicTenants(): List<PublicTenantItem>

    @GET("public/topup/lookup")
    suspend fun lookupPublicTopup(
        @Query("q") query: String,
        @Query("tenant_id") tenantId: String? = null,
    ): PublicLookupResult

    @GET("public/topup/payment-methods")
    suspend fun getPublicPaymentMethods(
        @Query("tenant_id") tenantId: String,
    ): List<PublicPaymentMethod>

    @POST("public/topup/initiate")
    suspend fun initiatePublicTopup(@Body body: PublicTopupInitiateRequest): PublicTopupInitiateResponse

    @GET("public/topup/tenants")
    suspend fun pingHealth(): List<JsonObject>

    @GET("public/app-config")
    suspend fun getAppConfig(
        @Query("app_key") appKey: String = "customer_app",
        @Query("version_code") versionCode: Int,
        @Query("version_name") versionName: String,
        @Query("device_id") deviceId: String,
    ): AppConfigResponse

    @GET("customer/remote-router/pending")
    suspend fun getRemoteRouterPending(): RemoteRouterStatusResponse

    @POST("customer/remote-router/approve")
    suspend fun approveRemoteRouter(@Body body: RemoteRouterApproveRequest): RemoteRouterStatusResponse

    @POST("customer/remote-router/stop")
    suspend fun stopRemoteRouter(): RemoteRouterStatusResponse
}
