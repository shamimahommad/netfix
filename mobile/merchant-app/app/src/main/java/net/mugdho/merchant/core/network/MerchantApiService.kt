package net.mugdho.merchant.core.network

import net.mugdho.merchant.core.model.AdminLoginRequest
import net.mugdho.merchant.core.model.AdminLoginResponse
import net.mugdho.merchant.core.model.ApiEnvelope
import net.mugdho.merchant.core.model.AppConfigResponse
import net.mugdho.merchant.core.model.AssignRequest
import net.mugdho.merchant.core.model.CustomerSearchItem
import net.mugdho.merchant.core.model.IgnoreRequest
import net.mugdho.merchant.core.model.LogoutRequest
import net.mugdho.merchant.core.model.MatchedEventItem
import net.mugdho.merchant.core.model.MerchantDashboardData
import net.mugdho.merchant.core.model.MfsIngestRequest
import net.mugdho.merchant.core.model.MfsIngestResponse
import net.mugdho.merchant.core.model.RefreshRequest
import net.mugdho.merchant.core.model.RefreshResponse
import net.mugdho.merchant.core.model.SimpleResponse
import net.mugdho.merchant.core.model.UnmatchedEventItem
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Query

interface MerchantApiService {

    @POST("auth/login")
    suspend fun login(@Body body: AdminLoginRequest): AdminLoginResponse

    @POST("auth/refresh")
    suspend fun refreshToken(@Body body: RefreshRequest): RefreshResponse

    @POST("auth/logout")
    suspend fun logout(@Body body: LogoutRequest): SimpleResponse

    @GET("public/app-config")
    suspend fun getAppConfig(
        @Query("app_key") appKey: String = "merchant_app",
        @Query("version_code") versionCode: Int,
        @Query("version_name") versionName: String,
        @Query("device_id") deviceId: String,
    ): AppConfigResponse

    @GET("merchant-app/dashboard")
    suspend fun getDashboard(): ApiEnvelope<MerchantDashboardData>

    @POST("merchant-app/ingest")
    suspend fun ingestMfsPayment(@Body body: MfsIngestRequest): MfsIngestResponse

    @GET("merchant-app/unmatched")
    suspend fun getUnmatched(): ApiEnvelope<List<UnmatchedEventItem>>

    @GET("merchant-app/history")
    suspend fun getHistory(
        @Query("gateway") gateway: String? = null,
        @Query("search") search: String? = null,
    ): ApiEnvelope<List<MatchedEventItem>>

    @GET("merchant-app/customers/search")
    suspend fun searchCustomers(@Query("q") query: String): ApiEnvelope<List<CustomerSearchItem>>

    @POST("merchant-app/assign")
    suspend fun assignUnmatched(@Body body: AssignRequest): SimpleResponse

    @POST("merchant-app/ignore")
    suspend fun ignoreUnmatched(@Body body: IgnoreRequest): SimpleResponse
}
