import api from '@/lib/api';
import { ImpersonateResponse, syncSwitchedUserStorage } from './auth.service';

export type ResellerRole =
  | 'admin'
  | 'isp_admin'
  | 'manager'
  | 'reseller'
  | 'sub_reseller'
  | 'dealer'
  | 'agent';

export interface HierarchyTreeNode {
  user_id: string | number;
  username: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  role: string;
  role_level: number;
  hierarchy_path: string;
  wallet_balance: number;
  parent_id: string | number | null;
  status: string;
  children?: HierarchyTreeNode[];
}

export interface HierarchyUserNode {
  user_id: string | number;
  username: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  role: string;
  role_level: number;
  parent_id: string | number | null;
  hierarchy_path: string;
  status: string;
  wallet_balance: number;
  direct_customers_count: number;
  direct_downlines_count: number;
}

export interface PricingMatrixPackage {
  package_id: number;
  package_name: string;
  retail_price: number;
  download_speed_kbps: number;
  upload_speed_kbps: number;
  parent_cost_floor: number;
  max_allowed_commission: number;
  child_cost_price: number;
  commission_rate: number;
  is_allowed: boolean;
}

export interface CreateDownlinePayload {
  username: string;
  password: string;
  first_name: string;
  last_name?: string;
  email?: string;
  phone?: string;
  role?: string;
  notes?: string;
}

export interface AssignPackagePayload {
  child_user_id: string | number;
  package_id: string | number;
  commission_rate?: number;
  cost_price?: number;
  is_allowed?: boolean;
}

export interface Reseller {
  userId: string;
  name: string;
  username: string;
  email?: string;
  role: string;
  balance: number;
  credit_limit: number | null;
  phone: string | null;
  status: string;
  serverId: string | null;
  parentId?: string | null;
  parentUsername?: string | null;
  parentName?: string | null;
}

export interface ListResellersParams {
  role?: ResellerRole;
  status?: 'active' | 'suspended';
  serverId?: string;
}

export interface PermissionItem {
  permission_id: number;
  permission_code: string;
  name: string;
  category: string;
  description: string;
  granted: boolean;
}

export interface UserPermissionsResponse {
  success: boolean;
  user: {
    userId: string;
    username: string;
    name: string;
    role: string;
  };
  permissions: PermissionItem[];
}

export interface CreateResellerPayload {
  name: string;
  username: string;
  password: string;
  phone?: string;
  serverId?: string;
  parentId?: string;
  role: ResellerRole;
  status?: 'active' | 'suspended';
  credit_limit?: number;
  opening_balance?: number;
}

export interface UpdateResellerPayload {
  name?: string;
  username?: string;
  password?: string;
  phone?: string;
  serverId?: string;
  role?: ResellerRole;
  status?: 'active' | 'suspended';
  credit_limit?: number;
}

export interface PopOption {
  userId: string;
  name: string;
  username: string;
}

export const resellerService = {
  async list(params?: ListResellersParams): Promise<{ data: Reseller[] }> {
    const res = await api.get<{ data: Reseller[] }>('/resellers', {
      params: params || {},
    });
    return res.data;
  },

  async listPops(): Promise<PopOption[]> {
    const res = await api.get<PopOption[]>('/resellers/pops');
    return Array.isArray(res.data) ? res.data : (res.data as any)?.data ?? [];
  },

  async getOne(id: string): Promise<Reseller> {
    const res = await api.get<Reseller>(`/resellers/${id}`);
    return res.data as Reseller;
  },

  async create(
    payload: CreateResellerPayload,
  ): Promise<{ success: boolean; data: { userId: string; username: string } }> {
    const res = await api.post<{ success: boolean; data: { userId: string; username: string } }>(
      '/resellers',
      payload,
    );
    return res.data;
  },

  async update(
    id: string,
    payload: UpdateResellerPayload,
  ): Promise<{ success: boolean; data: Reseller }> {
    const res = await api.patch<{ success: boolean; data: Reseller }>(
      `/resellers/${id}`,
      payload,
    );
    return res.data;
  },

  async resetPassword(
    id: string,
    password: string,
  ): Promise<{ success: boolean; message: string; username?: string }> {
    const res = await api.post<{ success: boolean; message: string; username?: string }>(
      `/resellers/${id}/reset-password`,
      { password },
    );
    return res.data;
  },

  async setStatus(
    id: string,
    status: 'active' | 'suspended',
  ): Promise<{ success: boolean; status: string }> {
    const res = await api.patch<{ success: boolean; status: string }>(
      `/resellers/${id}/status`,
      { status },
    );
    return res.data;
  },

  async delete(id: string): Promise<{ success: boolean }> {
    const res = await api.delete<{ success: boolean }>(`/resellers/${id}`);
    return res.data;
  },

  async loginAs(id: string): Promise<ImpersonateResponse> {
    const res = await api.post<ImpersonateResponse>(`/resellers/${id}/login-as`);
    syncSwitchedUserStorage(res.data?.user);
    return res.data;
  },

  async addBalance(
    userId: string,
    amount: number,
    notes?: string,
  ): Promise<{ success: boolean; balance: number }> {
    const res = await api.post<{ success: boolean; balance: number }>(
      '/resellers/add-balance',
      { userId, amount, notes },
    );
    return res.data;
  },

  async transferBalance(
    fromUserId: string,
    toUserId: string,
    amount: number,
  ): Promise<{ success: boolean; fromBalance: number; toBalance: number }> {
    const res = await api.post<{
      success: boolean;
      fromBalance: number;
      toBalance: number;
    }>('/resellers/transfer-balance', { fromUserId, toUserId, amount });
    return res.data;
  },

  async getMyPackages(params?: { page?: number; limit?: number; search?: string }): Promise<{
    data: Array<{
      id: string;
      server: string;
      protocol: string;
      name: string;
      mikrotik_profile: string;
      price: number;
      my_price: number;
      my_profit: number;
      count: number;
      validity: string;
      volume: string;
      status: string;
    }>;
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const res = await api.get<{
      data: Array<{
        id: string;
        server: string;
        protocol: string;
        name: string;
        mikrotik_profile: string;
        price: number;
        my_price: number;
        my_profit: number;
        count: number;
        validity: string;
        volume: string;
        status: string;
      }>;
      meta: { total: number; page: number; limit: number; totalPages: number };
    }>('/resellers/my-packages', { params: params || {} });
    return res.data;
  },

  async getPlanPermissions(userId: string): Promise<{
    items: Array<{
      packageId: string;
      sellPrice: number;
      popProfit: number;
      popProfitPercent: number;
      allowed: boolean;
    }>;
  }> {
    const res = await api.get<{
      items: Array<{
        packageId: string;
        sellPrice: number;
        popProfit: number;
        popProfitPercent: number;
        allowed: boolean;
      }>;
    }>(`/resellers/${userId}/plan-permissions`);
    return res.data;
  },

  async putPlanPermissions(
    userId: string,
    items: Array<{
      packageId: string;
      sellPrice: number;
      popProfit: number;
      popProfitPercent: number;
      allowed: boolean;
    }>,
  ): Promise<{ success: boolean }> {
    const res = await api.put<{ success: boolean }>(`/resellers/${userId}/plan-permissions`, { items });
    return res.data;
  },

  async getLoginLog(userId?: string): Promise<{
    items: Array<{
      id?: string | number;
      logTime: string;
      ip: string;
      browser: string;
      os: string;
      method: string;
      user_id?: string;
      userName?: string;
      username?: string;
      role?: string;
    }>;
  }> {
    const url = userId && userId !== 'all' ? `/resellers/${userId}/login-log` : `/resellers/login-log`;
    const res = await api.get<{
      items: Array<{
        id?: string | number;
        logTime: string;
        ip: string;
        browser: string;
        os: string;
        method: string;
        user_id?: string;
        userName?: string;
        username?: string;
        role?: string;
      }>;
    }>(url);
    return res.data;
  },

  /** Recharge history (reseller ledger) with filters and pagination */
  async getRechargeHistory(params: {
    userId?: string;
    createdBy?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
    search?: string;
  }): Promise<{
    data: Array<{
      sl: number;
      ref: string;
      initiator: string;
      popInCharge: string;
      debit: number;
      credit: number | null;
      balance: number;
      time: string;
      description: string;
    }>;
    total: number;
  }> {
    const page = params.page ?? 1;
    const limit = params.limit ?? 25;
    const res = await api.get<{
      total: number;
      data: Array<{
        sl: number;
        ref: string;
        initiator: string;
        popInCharge: string;
        debit: number;
        credit: number | null;
        balance: number;
        time: string;
        description: string;
      }>;
    }>('/resellers/ledger', {
      params: {
        userId: params.userId || undefined,
        createdBy: params.createdBy || undefined,
        dateFrom: params.dateFrom || undefined,
        dateTo: params.dateTo || undefined,
        page,
        limit,
        search: params.search || undefined,
      },
    });

    const list = Array.isArray(res.data?.data) ? res.data.data : [];
    return {
      total: res.data?.total ?? 0,
      data: list.map((r, i) => ({
        sl: r.sl ?? (page - 1) * limit + i + 1,
        ref: r.ref,
        initiator: r.initiator,
        popInCharge: r.popInCharge,
        debit: r.debit ?? 0,
        credit: r.credit ?? null,
        balance: r.balance ?? 0,
        time: r.time,
        description: r.description,
      })),
    };
  },

  async getHierarchy(): Promise<{
    tree: HierarchyTreeNode;
    downlines: HierarchyUserNode[];
    current_user: any;
    total_downlines: number;
  }> {
    const res = await api.get('/reseller/hierarchy');
    return res.data;
  },

  async createDownline(payload: CreateDownlinePayload): Promise<any> {
    const res = await api.post('/reseller/create_downline', payload);
    return res.data;
  },

  async getPricingMatrix(childUserId: string | number): Promise<{
    child_user: any;
    packages: PricingMatrixPackage[];
  }> {
    const res = await api.get('/reseller/pricing_matrix', {
      params: { child_user_id: childUserId },
    });
    return res.data;
  },

  async assignPackage(payload: AssignPackagePayload): Promise<any> {
    const res = await api.post('/reseller/assign_package', payload);
    return res.data;
  },

  async getPermissions(userId: string | number): Promise<UserPermissionsResponse> {
    const res = await api.get<UserPermissionsResponse>(`/resellers/${userId}/permissions`);
    return res.data;
  },

  async updatePermissions(
    userId: string | number,
    permissionIds: number[]
  ): Promise<{ success: boolean; message?: string }> {
    const res = await api.put<{ success: boolean; message?: string }>(
      `/resellers/${userId}/permissions`,
      { permission_ids: permissionIds }
    );
    return res.data;
  },

  async getZonePermissions(userId: string | number): Promise<{
    success: boolean;
    unrestricted: boolean;
    callerRestricted?: boolean;
    user: { userId: string; username: string; name: string };
    items: Array<{
      serviceAreaId: string;
      name: string;
      description?: string;
      subAreaCount: number;
      allowed: boolean;
    }>;
  }> {
    const res = await api.get(`/resellers/${userId}/zone-permissions`);
    return res.data;
  },

  async updateZonePermissions(
    userId: string | number,
    payload: { unrestricted: boolean; serviceAreaIds: number[] }
  ): Promise<{ success: boolean; message?: string }> {
    const res = await api.put<{ success: boolean; message?: string }>(
      `/resellers/${userId}/zone-permissions`,
      payload
    );
    return res.data;
  },
};

export default resellerService;
