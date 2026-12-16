package net.mugdho.isp.core.state

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import net.mugdho.isp.core.model.ActiveSessionItem
import net.mugdho.isp.core.model.ActivityLogItem
import net.mugdho.isp.core.model.BillingAccountItem
import net.mugdho.isp.core.model.CompanyProfileDto
import net.mugdho.isp.core.model.CustomerListItem
import net.mugdho.isp.core.model.DashboardChartsResponse
import net.mugdho.isp.core.model.DashboardStats
import net.mugdho.isp.core.model.FtthBoxItem
import net.mugdho.isp.core.model.InvoiceItem
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.NetworkDeviceItem
import net.mugdho.isp.core.model.OltOnuItem
import net.mugdho.isp.core.model.OltOnusData
import net.mugdho.isp.core.model.OnlineTransactionItem
import net.mugdho.isp.core.model.OutageOverviewData
import net.mugdho.isp.core.model.PackagePlanItem
import net.mugdho.isp.core.model.PppoeLogItem
import net.mugdho.isp.core.model.PppoeLogMetricsDto
import net.mugdho.isp.core.model.PppoeLogRouterOption
import net.mugdho.isp.core.model.PppoeLogsResponse
import net.mugdho.isp.core.model.RechargeHistoryItem
import net.mugdho.isp.core.model.ResellerItem
import net.mugdho.isp.core.model.SaasNoticeItem
import net.mugdho.isp.core.model.ServiceAreaItem
import net.mugdho.isp.core.model.SmsLogItem
import net.mugdho.isp.core.model.SubAreaItem
import net.mugdho.isp.core.model.TicketItem
import net.mugdho.isp.core.model.TicketMetrics

data class OnuQuickRef(
    val oltName: String,
    val ponLabel: String,
    val rxPowerDbm: Double,
    val status: String,
)

/**
 * In-memory reactive store that survives tab and full-page navigation so screens render
 * instantaneously from cache (0ms) and refresh silently in the background.
 */
class IspStore {
    private val _me = MutableStateFlow<MeResponse?>(null)
    val me: StateFlow<MeResponse?> = _me.asStateFlow()

    private val _company = MutableStateFlow<CompanyProfileDto?>(null)
    val company: StateFlow<CompanyProfileDto?> = _company.asStateFlow()

    private val _stats = MutableStateFlow(DashboardStats())
    val stats: StateFlow<DashboardStats> = _stats.asStateFlow()

    private val _charts = MutableStateFlow(DashboardChartsResponse())
    val charts: StateFlow<DashboardChartsResponse> = _charts.asStateFlow()

    private val _customers = MutableStateFlow<List<CustomerListItem>>(emptyList())
    val customers: StateFlow<List<CustomerListItem>> = _customers.asStateFlow()
    private val _customersTotal = MutableStateFlow(0)
    val customersTotal: StateFlow<Int> = _customersTotal.asStateFlow()
    private val _customersFilterCacheKey = MutableStateFlow("")
    val customersFilterCacheKey: StateFlow<String> = _customersFilterCacheKey.asStateFlow()
    private val _customersLoaded = MutableStateFlow(false)
    val customersLoaded: StateFlow<Boolean> = _customersLoaded.asStateFlow()

    private val _devices = MutableStateFlow<List<NetworkDeviceItem>>(emptyList())
    val devices: StateFlow<List<NetworkDeviceItem>> = _devices.asStateFlow()
    private val _devicesLoaded = MutableStateFlow(false)
    val devicesLoaded: StateFlow<Boolean> = _devicesLoaded.asStateFlow()

    private val _sessions = MutableStateFlow<List<ActiveSessionItem>>(emptyList())
    val sessions: StateFlow<List<ActiveSessionItem>> = _sessions.asStateFlow()
    private val _sessionsLoaded = MutableStateFlow(false)
    val sessionsLoaded: StateFlow<Boolean> = _sessionsLoaded.asStateFlow()

    private val _onus = MutableStateFlow(OltOnusData())
    val onus: StateFlow<OltOnusData> = _onus.asStateFlow()

    private val _onuIndex = MutableStateFlow<Map<String, OnuQuickRef>>(emptyMap())
    val onuIndex: StateFlow<Map<String, OnuQuickRef>> = _onuIndex.asStateFlow()
    private val _onuHydrated = MutableStateFlow(false)
    val onuHydrated: StateFlow<Boolean> = _onuHydrated.asStateFlow()

    private val _pppoeLogs = MutableStateFlow<List<PppoeLogItem>>(emptyList())
    val pppoeLogs: StateFlow<List<PppoeLogItem>> = _pppoeLogs.asStateFlow()
    private val _pppoeLogMetrics = MutableStateFlow(PppoeLogMetricsDto())
    val pppoeLogMetrics: StateFlow<PppoeLogMetricsDto> = _pppoeLogMetrics.asStateFlow()
    private val _pppoeLogRouters = MutableStateFlow<List<PppoeLogRouterOption>>(emptyList())
    val pppoeLogRouters: StateFlow<List<PppoeLogRouterOption>> = _pppoeLogRouters.asStateFlow()

    private val _ftthBoxes = MutableStateFlow<List<FtthBoxItem>>(emptyList())
    val ftthBoxes: StateFlow<List<FtthBoxItem>> = _ftthBoxes.asStateFlow()

    private val _tickets = MutableStateFlow<List<TicketItem>>(emptyList())
    val tickets: StateFlow<List<TicketItem>> = _tickets.asStateFlow()
    private val _ticketMetrics = MutableStateFlow(TicketMetrics())
    val ticketMetrics: StateFlow<TicketMetrics> = _ticketMetrics.asStateFlow()
    private val _ticketsLoaded = MutableStateFlow(false)
    val ticketsLoaded: StateFlow<Boolean> = _ticketsLoaded.asStateFlow()

    private val _invoices = MutableStateFlow<List<InvoiceItem>>(emptyList())
    val invoices: StateFlow<List<InvoiceItem>> = _invoices.asStateFlow()

    private val _expiringAccounts = MutableStateFlow<List<BillingAccountItem>>(emptyList())
    val expiringAccounts: StateFlow<List<BillingAccountItem>> = _expiringAccounts.asStateFlow()

    private val _packages = MutableStateFlow<List<PackagePlanItem>>(emptyList())
    val packages: StateFlow<List<PackagePlanItem>> = _packages.asStateFlow()

    private val _areas = MutableStateFlow<List<ServiceAreaItem>>(emptyList())
    val areas: StateFlow<List<ServiceAreaItem>> = _areas.asStateFlow()

    private val _subAreas = MutableStateFlow<List<SubAreaItem>>(emptyList())
    val subAreas: StateFlow<List<SubAreaItem>> = _subAreas.asStateFlow()

    private val _resellers = MutableStateFlow<List<ResellerItem>>(emptyList())
    val resellers: StateFlow<List<ResellerItem>> = _resellers.asStateFlow()

    private val _smsBalance = MutableStateFlow(0.0)
    val smsBalance: StateFlow<Double> = _smsBalance.asStateFlow()

    private val _smsLogs = MutableStateFlow<List<SmsLogItem>>(emptyList())
    val smsLogs: StateFlow<List<SmsLogItem>> = _smsLogs.asStateFlow()

    private val _onlineTransactions = MutableStateFlow<List<OnlineTransactionItem>>(emptyList())
    val onlineTransactions: StateFlow<List<OnlineTransactionItem>> = _onlineTransactions.asStateFlow()

    private val _rechargeHistory = MutableStateFlow<List<RechargeHistoryItem>>(emptyList())
    val rechargeHistory: StateFlow<List<RechargeHistoryItem>> = _rechargeHistory.asStateFlow()

    private val _activityLogs = MutableStateFlow<List<ActivityLogItem>>(emptyList())
    val activityLogs: StateFlow<List<ActivityLogItem>> = _activityLogs.asStateFlow()

    private val _saasNotices = MutableStateFlow<List<SaasNoticeItem>>(emptyList())
    val saasNotices: StateFlow<List<SaasNoticeItem>> = _saasNotices.asStateFlow()
    private val _saasActiveNotice = MutableStateFlow("")
    val saasActiveNotice: StateFlow<String> = _saasActiveNotice.asStateFlow()

    private val _outageOverview = MutableStateFlow(OutageOverviewData())
    val outageOverview: StateFlow<OutageOverviewData> = _outageOverview.asStateFlow()

    fun setMe(v: MeResponse) { _me.value = v }
    fun setCompany(v: CompanyProfileDto) { _company.value = v }
    fun setStats(v: DashboardStats) { _stats.value = v }
    fun setCharts(v: DashboardChartsResponse) { _charts.value = v }

    fun setCustomers(v: List<CustomerListItem>, total: Int = v.size, cacheKey: String = _customersFilterCacheKey.value) {
        _customers.value = v
        _customersTotal.value = total
        _customersFilterCacheKey.value = cacheKey
        _customersLoaded.value = true
    }

    fun appendCustomers(more: List<CustomerListItem>, total: Int) {
        val existingIds = _customers.value.mapTo(HashSet()) { it.customerId }
        val merged = _customers.value + more.filter { it.customerId !in existingIds }
        _customers.value = merged
        _customersTotal.value = total
    }

    fun setDevices(v: List<NetworkDeviceItem>) {
        _devices.value = v
        _devicesLoaded.value = true
    }

    fun setSessions(v: List<ActiveSessionItem>) {
        _sessions.value = v
        _sessionsLoaded.value = true
    }

    fun setOnus(v: OltOnusData, oltName: String? = null) {
        _onus.value = v
        if (!oltName.isNullOrBlank()) {
            indexOltOnus(oltName, v.onus)
        }
    }

    fun indexOltOnus(oltName: String, items: List<OltOnuItem>) {
        val next = _onuIndex.value.toMutableMap()
        items.forEach { onu ->
            val shortOnu = if (onu.onuId.contains(":")) onu.onuId.substringAfter(":") else onu.onuId
            val ponBase = onu.ponPortName?.takeIf { it.isNotBlank() } ?: "PON ${onu.ponPort}"
            val ponLabel = if (shortOnu.isNotBlank()) "$ponBase (#$shortOnu)" else ponBase
            val ref = OnuQuickRef(
                oltName = oltName,
                ponLabel = ponLabel,
                rxPowerDbm = onu.rxPowerDbm,
                status = onu.status,
            )
            onu.customer?.customerId?.takeIf { it.isNotBlank() }?.let { next["cid:$it"] = ref }
            onu.pppoe?.trim()?.lowercase()?.takeIf { it.isNotBlank() }?.let { next["user:$it"] = ref }
            onu.macAddress.trim().uppercase().takeIf { it.isNotBlank() }?.let { next["mac:$it"] = ref }
            onu.routerMac?.trim()?.uppercase()?.takeIf { it.isNotBlank() }?.let { next["mac:$it"] = ref }
        }
        _onuIndex.value = next
        _onuHydrated.value = true
    }

    fun markOnuHydrated() { _onuHydrated.value = true }

    fun findOnuRef(item: CustomerListItem): OnuQuickRef? {
        if (item.rxPower != null || !item.oltName.isNullOrBlank()) {
            return OnuQuickRef(
                oltName = item.oltName ?: "OLT",
                ponLabel = item.ponId ?: (item.ponPort?.let { "PON $it" } ?: "PON"),
                rxPowerDbm = item.rxPower ?: 0.0,
                status = item.onuStatus ?: "unknown",
            )
        }
        val map = _onuIndex.value
        if (map.isEmpty()) return null
        map["cid:${item.customerId}"]?.let { return it }
        item.username?.trim()?.lowercase()?.takeIf { it.isNotBlank() }?.let { map["user:$it"]?.let { r -> return r } }
        item.macAddress?.trim()?.uppercase()?.takeIf { it.isNotBlank() }?.let { map["mac:$it"]?.let { r -> return r } }
        return null
    }
    fun setPppoeLogs(v: List<PppoeLogItem>) { _pppoeLogs.value = v }
    fun setPppoeLogsData(resp: PppoeLogsResponse) {
        _pppoeLogs.value = resp.items
        _pppoeLogMetrics.value = resp.metrics
        if (resp.routers.isNotEmpty()) _pppoeLogRouters.value = resp.routers
    }
    fun setFtthBoxes(v: List<FtthBoxItem>) { _ftthBoxes.value = v }

    fun setTickets(list: List<TicketItem>, metrics: TicketMetrics) {
        _tickets.value = list
        _ticketMetrics.value = metrics
        _ticketsLoaded.value = true
    }

    fun setInvoices(v: List<InvoiceItem>) { _invoices.value = v }
    fun setExpiringAccounts(v: List<BillingAccountItem>) { _expiringAccounts.value = v }
    fun setPackages(v: List<PackagePlanItem>) { _packages.value = v }
    fun setAreas(v: List<ServiceAreaItem>) { _areas.value = v }
    fun setSubAreas(v: List<SubAreaItem>) { _subAreas.value = v }
    fun setResellers(v: List<ResellerItem>) { _resellers.value = v }
    fun setSmsData(balance: Double, logs: List<SmsLogItem>) {
        _smsBalance.value = balance
        _smsLogs.value = logs
    }
    fun setOnlineTransactions(v: List<OnlineTransactionItem>) { _onlineTransactions.value = v }
    fun setRechargeHistory(v: List<RechargeHistoryItem>) { _rechargeHistory.value = v }
    fun setActivityLogs(v: List<ActivityLogItem>) { _activityLogs.value = v }
    fun setOutageOverview(v: OutageOverviewData) { _outageOverview.value = v }
    fun setSaasNotices(active: String, list: List<SaasNoticeItem>) {
        _saasActiveNotice.value = active
        _saasNotices.value = list
    }

    fun clearAll() {
        _me.value = null
        _company.value = null
        _stats.value = DashboardStats()
        _charts.value = DashboardChartsResponse()
        _customers.value = emptyList()
        _customersTotal.value = 0
        _customersFilterCacheKey.value = ""
        _customersLoaded.value = false
        _devices.value = emptyList()
        _devicesLoaded.value = false
        _sessions.value = emptyList()
        _sessionsLoaded.value = false
        _onus.value = OltOnusData()
        _onuIndex.value = emptyMap()
        _onuHydrated.value = false
        _pppoeLogs.value = emptyList()
        _pppoeLogMetrics.value = PppoeLogMetricsDto()
        _pppoeLogRouters.value = emptyList()
        _ftthBoxes.value = emptyList()
        _tickets.value = emptyList()
        _ticketMetrics.value = TicketMetrics()
        _ticketsLoaded.value = false
        _invoices.value = emptyList()
        _expiringAccounts.value = emptyList()
        _packages.value = emptyList()
        _areas.value = emptyList()
        _subAreas.value = emptyList()
        _resellers.value = emptyList()
        _smsBalance.value = 0.0
        _smsLogs.value = emptyList()
        _onlineTransactions.value = emptyList()
        _rechargeHistory.value = emptyList()
        _activityLogs.value = emptyList()
        _outageOverview.value = OutageOverviewData()
        _saasNotices.value = emptyList()
        _saasActiveNotice.value = ""
    }
}
