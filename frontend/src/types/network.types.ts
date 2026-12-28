export interface NetworkDevice {
  networkDeviceId: string;
  deviceCode: string;
  deviceName: string;
  deviceType: 'router' | 'switch' | 'olt' | 'access_point' | 'firewall' | 'other';
  vendor: 'mikrotik' | 'olt' | 'vsol' | 'bdcom' | 'btpon' | 'focuscom' | 'atop' | 'huawei' | 'zte' | 'cdata' | 'cisco' | 'ubiquiti' | 'other' | string;
  status: 'active' | 'inactive' | 'maintenance' | 'offline' | 'decommissioned';
  connectionMode?: 'direct' | 'vpn_tunnel';
  parentRouterId?: string | null;
  parentRouterName?: string | null;
  targetLanIp?: string | null;
  targetLanPort?: number | null;
  managementIp: string | null;
  vpnIp?: string | null;
  vpnUsername?: string | null;
  dnsName: string | null;
  managementPort: number;
  winboxPort: number | null;
  remoteWinboxPort?: number | null;
  webPort: number | null;
  apiType?: 'api' | 'api-ssl' | 'rest' | string | null;
  useSsl?: boolean;
  apiUsername: string | null;
  apiPassword: string | null; // Masked as '******' from backend
  snmpCommunity?: string | null;
  snmpPort?: number | null;
  ponType?: 'gpon' | 'epon' | 'xgs-pon' | string | null;
  totalPonPorts?: number | null;
  isProduction: boolean;
  autoMacBind?: boolean;
  customPingInterval: number | null;
  pingStatus: 'online' | 'auth_failed' | 'offline' | null;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  offlineSince?: string | null;
  lastSyncAt?: string | null;
  tenantId?: string | null;
  tenantName?: string | null;
  tenantCode?: string | null;
  userAudit?: {
    routerTotal: number;
    inSoftware: number;
    missingCount: number;
    auditedAt: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateNetworkDevicePayload {
  deviceCode: string;
  deviceName: string;
  connectionMode?: 'direct' | 'vpn_tunnel';
  managementIp: string;
  dnsName?: string;
  managementPort?: number;
  winboxPort?: number;
  webPort?: number;
  apiType?: 'api' | 'api-ssl' | 'rest';
  useSsl?: boolean;
  apiUsername?: string;
  apiPassword?: string;
  vendor?: string;
  deviceType?: NetworkDevice['deviceType'];
  isProduction?: boolean;
  autoMacBind?: boolean;
  tenantId?: string;
}

export interface CreateOltDevicePayload {
  deviceCode: string;
  deviceName: string;
  connectionMode?: 'direct' | 'vpn_tunnel';
  parentRouterId?: string;
  targetLanIp?: string;
  targetLanPort?: number;
  managementIp: string;
  dnsName?: string;
  vendor?: string;
  ponType?: 'gpon' | 'epon' | 'xgs-pon' | string;
  totalPonPorts?: number;
  managementPort?: number;
  webPort?: number;
  snmpCommunity?: string;
  snmpPort?: number;
  apiUsername?: string;
  apiPassword?: string;
  isProduction?: boolean;
  autoMacBind?: boolean;
  tenantId?: string;
}

export interface UpdateNetworkDevicePayload {
  deviceName?: string;
  vendor?: string;
  connectionMode?: 'direct' | 'vpn_tunnel';
  parentRouterId?: string | null;
  targetLanIp?: string | null;
  targetLanPort?: number | null;
  managementIp?: string;
  dnsName?: string;
  managementPort?: number;
  winboxPort?: number;
  webPort?: number;
  apiType?: 'api' | 'api-ssl' | 'rest';
  useSsl?: boolean;
  snmpCommunity?: string;
  snmpPort?: number;
  ponType?: string;
  totalPonPorts?: number;
  apiUsername?: string;
  apiPassword?: string;
  isProduction?: boolean;
  autoMacBind?: boolean;
}

export interface UpdateDeviceStatusPayload {
  status: 'active' | 'inactive' | 'maintenance' | 'offline' | 'decommissioned';
}

export interface CreateNetworkDeviceResponse {
  success: boolean;
  message?: string;
  data: NetworkDevice & {
    deviceId?: string;
    vpnIp?: string | null;
    vpnUsername?: string | null;
    vpnPublicDomain?: string | null;
    vpnSstpPort?: number | null;
    vpnProvisioned?: boolean | null;
    vpnMessage?: string | null;
    vpnScript?: string | null;
    routerNatProvisioned?: boolean | null;
    routerNatMessage?: string | null;
  };
}

export interface NetworkDevicesResponse {
  success: boolean;
  data: NetworkDevice[];
}

export interface UpdateNetworkDeviceResponse {
  success: boolean;
  data: NetworkDevice;
}

export interface UpdateDeviceStatusResponse {
  success: boolean;
  data: NetworkDevice;
}

export enum MikroTikAction {
  RESTART = 'restart',
  DNS_FLUSH = 'dns_flush',
  CREATE_BACKUP = 'create_backup',
  SYNC_CLIENTS = 'sync_clients',
  PPP_SERVER_TROUBLESHOOT = 'ppp_server_troubleshoot',
  PPP_MAC_BIND_ALL = 'ppp_mac_bind_all',
  PPP_MAC_UNBIND_ALL = 'ppp_mac_unbind_all',
  HOTSPOT_TROUBLESHOOT = 'hotspot_troubleshoot',
  HS_DISABLE_DNS_REDIRECT = 'hs_disable_dns_redirect',
  HOTSPOT_ADDRESS_LIST = 'hotspot_address_list',
  HOTSPOT_UPDATE_CONFIG_JS = 'hotspot_update_config_js',
  BIND_API_IP = 'bind_api_ip',
  COPY_PACKAGES = 'copy_packages',
}

export interface DeviceActionPayload {
  action: MikroTikAction;
}

export interface DeviceActionResponse {
  success: boolean;
  action: MikroTikAction;
  deviceId: string;
  action_status: 'success' | 'failed' | 'timeout';
  isBackground?: boolean;
  execution_time: number;
  error_message: string | null;
  data?: any;
}

export interface ClientSyncProgress {
  deviceId: number | string;
  deviceName?: string;
  status: 'idle' | 'running' | 'completed' | 'failed';
  step?: string;
  totalClients?: number;
  processed?: number;
  createdCount?: number;
  updatedCount?: number;
  unchangedCount?: number;
  syncedCount?: number;
  onlineCount?: number;
  percentage?: number;
  currentUsername?: string | null;
  durationSeconds?: number;
  message?: string;
  error?: string;
  startedAt?: number;
  updatedAt?: number;
  finishedAt?: number;
}

export type NetworkProtocol = 'pppoe' | 'hotspot' | 'static' | 'ovpn' | 'pptp';
export type NetworkPackageStatus = 'enabled' | 'disabled';
export type NetworkPackagePrivacy = 'public' | 'private';

export interface NetworkPackage {
  id: string;
  serverId: string;
  serverName: string;
  protocol: NetworkProtocol;
  color: string;
  name: string;
  mikrotikProfileId?: string | null;
  mikrotikProfileName?: string | null;
  price: number;
  downloadSpeedKbps?: number;
  uploadSpeedKbps?: number;
  download_speed?: number;
  upload_speed?: number;
  validity: {
    days: number;
    hours: number;
  };
  volume: {
    type: 'unlimited' | 'gb';
    gb: number | null;
  };
  privacy: NetworkPackagePrivacy;
  status: NetworkPackageStatus;
  count: number;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkPackagesResponse {
  success: boolean;
  data: NetworkPackage[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface CreateNetworkPackagePayload {
  serverId: string;
  protocol: NetworkProtocol;
  name: string;
  code?: string;
  color?: string;
  price: number;
  download_speed?: number;
  upload_speed?: number;
  downloadSpeedKbps?: number;
  uploadSpeedKbps?: number;
  validityDays: number;
  validityHours?: number;
  volumeType: 'unlimited' | 'gb';
  volumeGb?: number;
  privacy: NetworkPackagePrivacy;
  status?: NetworkPackageStatus;
  mikrotik_profile_id?: string;
  mikrotik_profile_name?: string;
}

export interface UpdateNetworkPackagePayload extends Partial<CreateNetworkPackagePayload> {}