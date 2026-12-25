/**
 * Company Profile & Setup Types
 */

export interface CompanyProfile {
  tenant_id: string;
  tenant_code: string;
  company_name: string;
  company_email: string;
  owner_phone: string;
  support_phone: string;
  address: string;
  logo_url: string | null;
  logo_dark_url?: string | null;
  logo_invoice_url?: string | null;
  logo_hotspot_url?: string | null;
  can_edit_name: boolean;
}

export interface CompanyProfileUpdatePayload {
  company_name?: string;
  company_email?: string;
  owner_phone?: string;
  support_phone?: string;
  address?: string;
  logo?: File | null;
  logo_dark?: File | null;
  logo_invoice?: File | null;
  logo_hotspot?: File | null;
  logo_data?: string | null;
  remove_logo?: boolean;
  remove_logo_dark?: boolean;
  remove_logo_invoice?: boolean;
  remove_logo_hotspot?: boolean;
}

