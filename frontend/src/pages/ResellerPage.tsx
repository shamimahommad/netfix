import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { toSafeRedirectPath } from '@/lib/urlSafety';
import {
  ArrowLeft,
  Users,
  Filter,
  Plus,
  Download,
  Search,
  UserPlus,
  User,
  AtSign,
  Lock,
  Eye,
  EyeOff,
  Phone,
  Server,
  Shield,
  CreditCard,
  Wallet,
  Layers,
  X,
  CheckCircle2,
  RotateCw,
  LogIn,
  UserX,
  Play,
  FileText,
  MapPin,
  Monitor,
  Pencil,
  KeyRound,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  Hash,
  GitBranch,
} from 'lucide-react';
import { PageHeader } from '@/components/common';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import {
  resellerService,
  Reseller,
  CreateResellerPayload,
  UpdateResellerPayload,
  ResellerRole,
  ListResellersParams,
} from '@/services/reseller.service';
import { authService } from '@/services/auth.service';
import { useFeatureAvailability } from '@/hooks/useTenantSettings';
import { networkService } from '@/services/network.service';
import { useToastContext } from '@/contexts/ToastContext';
import { useAuthStore } from '@/stores/authStore';
import { usePermissions } from '@/hooks/usePermissions';
import { ResellerHierarchyTree } from '@/components/reseller/ResellerHierarchyTree';
import { ResellerPermissionModal } from '@/components/reseller/ResellerPermissionModal';
import { ResellerZonePermissionModal } from '@/components/reseller/ResellerZonePermissionModal';
import api from '@/lib/api';

const RESELLER_ROLE_LABELS: Record<string, string> = {
  admin: 'ISP Admin',
  isp_admin: 'ISP Admin',
  manager: 'Manager',
  reseller: 'Reseller',
  sub_reseller: 'Sub Reseller',
  dealer: 'Dealer',
  agent: 'Agent',
};

const ROLE_BADGE_CLASS: Record<string, string> = {
  admin: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300',
  isp_admin: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300',
  manager: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  reseller: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300',
  sub_reseller: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  dealer: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300',
  agent: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
};

const STATUS_BADGE_CLASS: Record<string, string> = {
  active: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  suspended: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  inactive: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300',
};

const formatCurrency = (n: number) =>
  `৳${Number(n).toLocaleString('en-BD', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

function PencilIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
    </svg>
  );
}
function PauseIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}
function PlayIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}
function TrashIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
    </svg>
  );
}
function LoginAsIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
    </svg>
  );
}
function DotsVerticalIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
    </svg>
  );
}

/* Add User Modal — colorful field icons */
function UserIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
    </svg>
  );
}
function AtSymbolIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 12a4 4 0 10-8 0 4 4 0 008 0zm0 0v1.5a2.5 2.5 0 005 0V12a9 9 0 10-9 9m4.5-1.206a8.959 8.959 0 01-4.5 1.207" />
    </svg>
  );
}
function LockIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
    </svg>
  );
}
function PhoneIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
    </svg>
  );
}
function ServerIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" />
    </svg>
  );
}
function BadgeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" />
    </svg>
  );
}
function CurrencyIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}
function WalletIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
    </svg>
  );
}
function StatusIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}
function XMarkIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}
function FilterIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
    </svg>
  );
}
function PlusIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
    </svg>
  );
}
function SortIcon({ active, dir }: { active: boolean; dir: 'asc' | 'desc' }) {
  if (!active) {
    return (
      <svg className="w-3.5 h-3.5 inline-block ml-1 text-gray-400 dark:text-gray-500 opacity-45 group-hover:opacity-100 transition-all duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
      </svg>
    );
  }
  return dir === 'asc' ? (
    <svg className="w-3.5 h-3.5 inline-block ml-1 text-blue-600 dark:text-blue-400 transition-all duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
    </svg>
  ) : (
    <svg className="w-3.5 h-3.5 inline-block ml-1 text-blue-600 dark:text-blue-400 transition-all duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
    </svg>
  );
}
function UserMinusIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M22 11h-6" />
    </svg>
  );
}
function RechargeIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}
function DotsHorizontalIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h.01M12 12h.01M19 12h.01M6 12a1 1 0 11-2 0 1 1 0 012 0zm7 0a1 1 0 11-2 0 1 1 0 012 0zm7 0a1 1 0 11-2 0 1 1 0 012 0z" />
    </svg>
  );
}
function DocumentIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  );
}
function MapPinIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  );
}
function MonitorIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
    </svg>
  );
}
function ExportIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
    </svg>
  );
}

function AvatarInitials({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase() || '?';
  return (
    <div className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 flex items-center justify-center text-sm font-medium shrink-0">
      {initials}
    </div>
  );
}

const TIER_HIERARCHY_LEVEL: Record<string, number> = {
  admin: 0,
  isp_admin: 0,
  manager: 0,
  tenant_admin: 0,
  saas_admin: 0,
  reseller: 1,
  sub_reseller: 2,
  dealer: 3,
  agent: 4,
};

/** Strict Tier Chain: Agent cannot add. Dealer adds Agent. Sub Reseller adds Dealer or Agent. Reseller adds Sub Reseller. Admin adds all tiers. */
function getAllowedAddRoles(roleCode: string | undefined): ResellerRole[] {
  const r = (roleCode ?? '').toLowerCase();
  if (r === 'agent') return [];
  if (r === 'dealer') return ['agent'];
  if (r === 'sub_reseller') return ['dealer', 'agent'];
  if (r === 'reseller') return ['sub_reseller'];
  return ['reseller', 'sub_reseller', 'dealer', 'agent'];
}

export default function ResellerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToastContext();
  const { user, balance: myBalance, refreshMe } = useAuthStore();
  const permissions = usePermissions();
  const isAdmin = user?.role_code === 'admin' || user?.role_code === 'isp_admin';
  const isCompanyAdmin = isAdmin || ['saas_admin', 'tenant_admin', 'manager'].includes(user?.role_code || '');
  const canShowDebit = isCompanyAdmin;
  const allowedAddRoles = getAllowedAddRoles(user?.role_code);
  const canShowAddUser = permissions.canManageSubTier && allowedAddRoles.length > 0;

  const pageTitle = isCompanyAdmin
    ? 'Reseller Management'
    : user?.role_code === 'sub_reseller'
    ? 'Agent Management'
    : 'Sub Reseller Management';

  const pageSubtitle = isCompanyAdmin
    ? 'Manage company resellers, sub-resellers, and agents. Roles, credit limits, and permissions.'
    : user?.role_code === 'sub_reseller'
    ? 'Manage your downline agents. Balances and permissions.'
    : 'Manage your downline sub-resellers and agents. Balances and permissions.';

  const addBtnLabel = isCompanyAdmin
    ? 'Add Reseller'
    : user?.role_code === 'sub_reseller'
    ? 'Add Agent'
    : 'Add Sub Reseller';

  const [viewMode, setViewMode] = useState<'table' | 'tree'>('table');
  const { isSmsEnabled } = useFeatureAvailability();
  const [list, setList] = useState<Reseller[]>([]);
  const [loading, setLoading] = useState(true);
  const [servers, setServers] = useState<Array<{ id: string; name: string }>>([]);
  const [addOpen, setAddOpen] = useState(searchParams.get('add') === '1');
  const [addForm, setAddForm] = useState<CreateResellerPayload>({
    name: '',
    username: '',
    password: '',
    phone: '',
    role: isCompanyAdmin ? 'reseller' : (allowedAddRoles[0] ?? 'agent'),
    serverId: '',
    parentId: '',
    status: 'active',
    credit_limit: 0,
    opening_balance: 0,
  });
  const [showAddPassword, setShowAddPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [resetPasswordUser, setResetPasswordUser] = useState<Reseller | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [userPanelUser, setUserPanelUser] = useState<Reseller | null>(null);
  const [permissionModalUser, setPermissionModalUser] = useState<Reseller | null>(null);
  const [zonePermissionModalUser, setZonePermissionModalUser] = useState<Reseller | null>(null);
  const [addBalanceUserId, setAddBalanceUserId] = useState<string | null>(null);
  const [addBalanceAmount, setAddBalanceAmount] = useState('');
  const [rechargeAction, setRechargeAction] = useState<'credit' | 'debit'>('credit');
  const [rechargeMethod, setRechargeMethod] = useState('cash');
  const [rechargeTransactionId, setRechargeTransactionId] = useState('');
  const [rechargeRemarks, setRechargeRemarks] = useState('');
  const [rechargeSendSms, setRechargeSendSms] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<UpdateResellerPayload & { name?: string; phone?: string }>({});

  const [filterRole, setFilterRole] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterServerId, setFilterServerId] = useState<string>('');
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchInputReady, setSearchInputReady] = useState(false);
  const [sortBy, setSortBy] = useState<string>('userId');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [canImpersonateMap, setCanImpersonateMap] = useState<Record<string, boolean>>({});
  const [impersonateConfirmTarget, setImpersonateConfirmTarget] = useState<Reseller | null>(null);
  const [impersonating, setImpersonating] = useState(false);
  const impersonated = useAuthStore((s) => s.impersonated);

  const loadList = async () => {
    setLoading(true);
    try {
      const params: ListResellersParams = {};
      if (filterRole) params.role = filterRole as ResellerRole;
      if (filterStatus) params.status = filterStatus as 'active' | 'suspended';
      if (filterServerId) params.serverId = filterServerId;
      const res = await resellerService.list(params);
      const data = res.data || [];
      setList(data);
      if (data.length > 0) {
        try {
          const allowed = await authService.canImpersonateBatch(data.map((r) => r.userId));
          setCanImpersonateMap(allowed);
        } catch {
          setCanImpersonateMap({});
        }
      } else {
        setCanImpersonateMap({});
      }
    } catch (e: any) {
      toast.error(e?.message || 'Failed to load resellers');
      setList([]);
      setCanImpersonateMap({});
    } finally {
      setLoading(false);
    }
  };

  const loadServers = async () => {
    try {
      const res = await networkService.getDevicesDropdown('router');
      setServers(Array.isArray(res?.data) ? res.data.filter((d: any) => d.type !== 'olt') : []);
    } catch {
      setServers([]);
    }
  };

  useEffect(() => {
    loadList();
  }, [filterRole, filterStatus, filterServerId]);

  useEffect(() => {
    loadServers();
  }, []);

  useEffect(() => {
    setAddOpen(searchParams.get('add') === '1');
  }, [searchParams]);

  useEffect(() => {
    if (addOpen) loadServers();
  }, [addOpen]);

  useEffect(() => {
    if (addOpen && allowedAddRoles.length > 0 && !allowedAddRoles.includes(addForm.role)) {
      setAddForm((f) => ({ ...f, role: allowedAddRoles[0] }));
    }
  }, [addOpen, allowedAddRoles, addForm.role]);

  useEffect(() => {
    if (!userPanelUser || permissionModalUser || zonePermissionModalUser || impersonateConfirmTarget) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        setUserPanelUser(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [userPanelUser, permissionModalUser, zonePermissionModalUser, impersonateConfirmTarget, submitting]);

  const handleCreate = async () => {
    const username = (addForm.username || '').trim();
    if (!addForm.name?.trim() || !username || !addForm.password) {
      toast.error('Name, username and password are required');
      return;
    }
    if (username.includes('@')) {
      toast.error('Username cannot contain @. Please enter a username, not an email.');
      return;
    }
    const selectedAddParent = addForm.parentId
      ? list.find((r) => String(r.userId) === String(addForm.parentId))
      : undefined;
    const effectiveServerId =
      addForm.role !== 'admin'
        ? isCompanyAdmin
          ? selectedAddParent?.serverId || addForm.serverId
          : user?.assigned_server_id || servers[0]?.id
        : undefined;
    if (isCompanyAdmin && addForm.role !== 'admin' && !effectiveServerId) {
      toast.error('Server is required for non-Admin roles');
      return;
    }
    setSubmitting(true);
    try {
      await resellerService.create({
        ...addForm,
        username,
        parentId: isCompanyAdmin && addForm.parentId ? addForm.parentId : undefined,
        serverId: effectiveServerId || undefined,
        credit_limit: isCompanyAdmin ? (addForm.credit_limit ? Number(addForm.credit_limit) : undefined) : 0,
        opening_balance: isCompanyAdmin ? (addForm.opening_balance ? Number(addForm.opening_balance) : undefined) : 0,
      });
      toast.success('User created');
      setAddOpen(false);
      setSearchParams({});
      setAddForm({
        name: '',
        username: '',
        password: '',
        phone: '',
        role: isCompanyAdmin ? 'reseller' : (allowedAddRoles[0] ?? 'agent'),
        serverId: '',
        parentId: '',
        status: 'active',
        credit_limit: 0,
        opening_balance: 0,
      });
      loadList();
    } catch (e: any) {
      toast.error(e?.message || 'Create failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdate = async () => {
    if (!editId) return;
    setSubmitting(true);
    try {
      const pwd = editForm.password ? editForm.password.trim() : undefined;
      await resellerService.update(editId, {
        name: editForm.name?.trim(),
        username: editForm.username?.trim(),
        password: pwd || undefined,
        phone: editForm.phone?.trim(),
        serverId: editForm.serverId,
        role: editForm.role,
        status: editForm.status as 'active' | 'suspended' | undefined,
        credit_limit: editForm.credit_limit,
      });
      toast.success(pwd ? 'User & password updated successfully' : 'User updated successfully');
      setEditId(null);
      setEditForm({});
      setShowEditPassword(false);
      setUserPanelUser(null);
      loadList();
    } catch (e: any) {
      toast.error(e?.message || 'Update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDirectResetPassword = async () => {
    if (!resetPasswordUser || !resetNewPassword.trim()) {
      toast.error('Please enter a new password');
      return;
    }
    if (resetNewPassword.trim().length < 4) {
      toast.error('Password must be at least 4 characters');
      return;
    }
    setIsResettingPassword(true);
    try {
      const res = await resellerService.resetPassword(resetPasswordUser.userId, resetNewPassword.trim());
      toast.success(res.message || `Password reset successfully for ${resetPasswordUser.username}`);
      setResetPasswordUser(null);
      setResetNewPassword('');
      setShowResetPassword(false);
      loadList();
    } catch (e: any) {
      toast.error(e?.message || 'Password reset failed');
    } finally {
      setIsResettingPassword(false);
    }
  };

  const handleStatus = async (id: string, currentStatus: string) => {
    const next = currentStatus === 'active' ? 'suspended' : 'active';
    try {
      await resellerService.setStatus(id, next);
      toast.success(next === 'active' ? 'User restored' : 'User suspended');
      setUserPanelUser((u) => (u && u.userId === id ? null : u));
      loadList();
    } catch (e: any) {
      toast.error(e?.message || 'Status update failed');
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Are you sure you want to permanently delete this user account?')) return;
    try {
      await resellerService.delete(id);
      toast.success('User deleted successfully');
      setUserPanelUser((u) => (u && u.userId === id ? null : u));
      loadList();
    } catch (e: any) {
      toast.error(e?.message || 'Delete failed');
    }
  };

  const handleLoginAsConfirm = async () => {
    const target = impersonateConfirmTarget;
    if (!target) return;
    setImpersonating(true);
    try {
      const data = await authService.impersonate(target.userId);
      const store = useAuthStore.getState();
      if (data.user) {
        store.setUser(data.user);
        store.setImpersonation(
          Boolean(data.user.impersonated),
          data.user.impersonated_by
            ? {
                user_id: data.user.impersonated_by,
                role_code: data.user.impersonated_by_role ?? '',
                email: data.user.impersonated_by_email ?? undefined,
              }
            : null,
        );
      } else {
        await store.refreshMe();
      }
      try {
        sessionStorage.setItem('impersonation_return_url', window.location.pathname + window.location.search);
      } catch {
        /* ignore storage errors */
      }
      toast.success('Switching account…');
      window.location.href = toSafeRedirectPath(data.redirect_url, '/dashboard');
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? e?.message ?? 'Impersonation failed');
      setImpersonating(false);
      setImpersonateConfirmTarget(null);
    }
  };

  const closeRechargeModal = () => {
    setAddBalanceUserId(null);
    setAddBalanceAmount('');
    setRechargeAction('credit');
    setRechargeMethod('cash');
    setRechargeTransactionId('');
    setRechargeRemarks('');
    setRechargeSendSms(false);
  };

  const handleRechargeConfirm = async () => {
    if (!addBalanceUserId) return;
    const amount = Number(addBalanceAmount);
    if (!addBalanceAmount || isNaN(amount) || amount <= 0) {
      toast.error('Enter a valid amount');
      return;
    }
    if (!rechargeRemarks.trim()) {
      toast.error('Transaction Remarks is required');
      return;
    }
    if (rechargeMethod !== 'cash' && !rechargeTransactionId.trim()) {
      toast.error('Transaction ID is required for this method');
      return;
    }
    setSubmitting(true);
    try {
      const refPart =
        rechargeMethod !== 'cash' && rechargeTransactionId.trim()
          ? ` Ref: ${rechargeTransactionId.trim()}`
          : '';
      const notes = `[${rechargeMethod}]${refPart} ${rechargeRemarks.trim()}`;

      if (rechargeAction === 'debit') {
        if (!canShowDebit) {
          toast.error('You do not have permission to perform direct balance debits.');
          return;
        }
        // Debit: admin-only manual debit; affects only reseller ledger, not admin balance
        await api.patch(`/resellers/${addBalanceUserId}/balance`, {
          amount,
          operation: 'debit',
          notes,
        });
        toast.success('Balance debited from reseller');
      } else {
        if (isCompanyAdmin) {
          // Admin credit: direct wallet topup
          await resellerService.addBalance(addBalanceUserId, amount, notes);
          toast.success('Balance recharged for reseller');
        } else {
          // Reseller / Sub-reseller: Fund Transfer from own balance to sub-reseller
          await api.post('/resellers/transfer-balance', {
            fromUserId: user?.user_id,
            toUserId: addBalanceUserId,
            amount,
            notes,
          });
          toast.success(`৳${amount} transferred from your wallet to sub-reseller`);
        }
      }
      closeRechargeModal();
      loadList();
      await refreshMe(); // update header balance when balance changes
    } catch (e: any) {
      toast.error(e?.message || 'Recharge failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExport = () => {
    toast.info('Export will download current filtered list (CSV). Placeholder.');
  };

  const toggleSort = (col: string) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const searchLower = searchQuery.trim().toLowerCase();
  const filteredBySearch = searchLower
    ? list.filter(
        (r) =>
          r.name.toLowerCase().includes(searchLower) ||
          (r.username || '').toLowerCase().includes(searchLower) ||
          (r.phone || '').includes(searchQuery.trim()),
      )
    : list;

  const sorted = [...filteredBySearch].sort((a, b) => {
    let va: string | number = (a as any)[sortBy] ?? '';
    let vb: string | number = (b as any)[sortBy] ?? '';
    if (sortBy === 'balance' || sortBy === 'credit_limit') {
      va = Number(va) || 0;
      vb = Number(vb) || 0;
      return sortDir === 'asc' ? va - vb : vb - va;
    }
    const sa = String(va);
    const sb = String(vb);
    const cmp = sa.localeCompare(sb, undefined, { numeric: true });
    return sortDir === 'asc' ? cmp : -cmp;
  });

  const pageStart = 0;
  const paginated = sorted.slice(pageStart, pageStart + rowsPerPage);

  return (
    <div className="w-full min-w-0 space-y-6">
      {/* Page Header */}
      <PageHeader
        icon={<Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title={pageTitle}
        subtitle={pageSubtitle}
        badge={`${list.length} Users`}
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {/* View Mode Toggle */}
            <div className="flex items-center rounded-xl p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm max-w-full">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Table View
              </button>
              <button
                type="button"
                onClick={() => setViewMode('tree')}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  viewMode === 'tree'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" /> Hierarchy Tree
              </button>
            </div>

            {viewMode === 'table' && (
              <button
                type="button"
                onClick={() => setFilterPanelOpen((o) => !o)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs sm:text-sm font-medium whitespace-nowrap transition-colors shadow-sm ${
                  filterPanelOpen
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                }`}
              >
                <FilterIcon /> Filters
              </button>
            )}

            {canShowAddUser && (
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs sm:text-sm whitespace-nowrap shadow-sm transition-all active:scale-95"
              >
                <UserPlus className="w-4 h-4 shrink-0" /> {addBtnLabel}
              </button>
            )}
          </div>
        }
      />

      {viewMode === 'tree' ? (
        <ResellerHierarchyTree />
      ) : (
        <>
          {/* Collapsible filter panel */}
      {filterPanelOpen && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5 uppercase tracking-wider">Role</label>
              <select
                value={filterRole}
                onChange={(e) => setFilterRole(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
              >
                <option value="">All Roles</option>
                {(Object.keys(RESELLER_ROLE_LABELS) as ResellerRole[]).map((r) => (
                  <option key={r} value={r}>{RESELLER_ROLE_LABELS[r]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5 uppercase tracking-wider">Status</label>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
              >
                <option value="">All Status</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5 uppercase tracking-wider">Server</label>
              <select
                value={filterServerId}
                onChange={(e) => setFilterServerId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
              >
                <option value="">All Servers</option>
                {servers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Main table card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-slate-50/80 dark:bg-slate-800/50">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={rowsPerPage}
              onChange={(e) => setRowsPerPage(Number(e.target.value))}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-3 py-2 text-xs font-medium focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            >
              <option value={10}>10 rows</option>
              <option value={20}>20 rows</option>
              <option value={50}>50 rows</option>
              <option value={100}>100 rows</option>
              <option value={500}>500 rows</option>
              <option value={1000}>1000 rows</option>
              <option value={100000}>Show All</option>
            </select>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-xs font-medium transition-colors"
            >
              <ExportIcon /> Export
            </button>
          </div>
          <div className="w-full sm:w-64 min-w-0">
            <div className="relative">
              <input
                id="reseller-search"
                name="reseller-filter-query"
                type="search"
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore="true"
                readOnly={!searchInputReady}
                onFocus={() => setSearchInputReady(true)}
                onBlur={() => setSearchInputReady(false)}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, username..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 pl-8 pr-3 py-2 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
              />
              <svg className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-16 flex flex-col items-center justify-center gap-4">
            <div className="w-10 h-10 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
            <p className="text-slate-500 dark:text-slate-400 text-sm font-medium">Loading resellers…</p>
          </div>
        ) : paginated.length === 0 ? (
          <div className="p-16 text-center text-slate-500 dark:text-slate-400 text-sm font-medium">No users match the filters.</div>
        ) : (
          <>
            {/* Mobile Card View (< md) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {paginated.map((r, idx) => (
                <div key={r.userId} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarInitials name={r.name} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {r.name}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">#{r.userId}</span>
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                          @{r.username}
                        </div>
                        {isCompanyAdmin && r.parentUsername && r.role !== 'reseller' && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                            <span>Under:</span>
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400 truncate">@{r.parentUsername}</span>
                          </div>
                        )}
                        {isCompanyAdmin && r.role === 'reseller' && (
                          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                            Direct Reseller
                          </div>
                        )}
                      </div>
                    </div>
                    <span
                      className={`inline-block shrink-0 px-2 py-0.5 rounded text-[11px] font-semibold ${
                        STATUS_BADGE_CLASS[r.status] || 'bg-gray-100'
                      }`}
                    >
                      {r.status === 'active' ? 'Active' : r.status === 'inactive' ? 'Inactive' : 'Suspended'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50/80 dark:bg-slate-800/40 rounded-xl p-2.5 border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Role</span>
                      <span
                        className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[11px] font-semibold ${
                          ROLE_BADGE_CLASS[r.role] || 'bg-gray-100 text-gray-800'
                        }`}
                      >
                        {RESELLER_ROLE_LABELS[r.role] || r.role}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Balance</span>
                      <span className={`font-bold font-mono text-sm ${(r.balance ?? 0) < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {formatCurrency(r.balance)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Credit Limit</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200 font-mono">
                        {r.credit_limit != null ? formatCurrency(r.credit_limit) : '৳0'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Phone (#{pageStart + idx + 1})</span>
                      <span className="font-mono text-slate-700 dark:text-slate-200 truncate block">
                        {r.phone || '—'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {permissions.canTransferBalance && (
                      <button
                        type="button"
                        onClick={() => {
                          setAddBalanceUserId(r.userId);
                          setAddBalanceAmount('');
                          setRechargeAction('credit');
                          setRechargeMethod('cash');
                          setRechargeTransactionId('');
                          setRechargeRemarks('');
                          setRechargeSendSms(false);
                        }}
                        className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-50 hover:bg-cyan-100 dark:bg-cyan-900/30 dark:hover:bg-cyan-800/40 text-cyan-700 dark:text-cyan-300 border border-cyan-200/80 dark:border-cyan-800/60 text-xs font-semibold"
                      >
                        <Wallet className="w-3.5 h-3.5" /> Recharge
                      </button>
                    )}
                    {canImpersonateMap[r.userId] && (
                      <button
                        type="button"
                        onClick={() => setImpersonateConfirmTarget(r)}
                        className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-900/30 dark:hover:bg-rose-800/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/60 text-xs font-semibold"
                      >
                        <LoginAsIcon /> Login As
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setUserPanelUser(r)}
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold"
                      aria-label="More actions"
                    >
                      <DotsHorizontalIcon /> Manage
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table View (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left min-w-[800px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/90 text-xs font-semibold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                  <th className="px-4 py-3 w-12">SL</th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => toggleSort('userId')} className="group inline-flex items-center hover:text-slate-900 dark:hover:text-white">ID <SortIcon active={sortBy === 'userId'} dir={sortDir} /></button>
                  </th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => toggleSort('name')} className="group inline-flex items-center hover:text-slate-900 dark:hover:text-white">User <SortIcon active={sortBy === 'name'} dir={sortDir} /></button>
                  </th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => toggleSort('username')} className="group inline-flex items-center hover:text-slate-900 dark:hover:text-white">Username <SortIcon active={sortBy === 'username'} dir={sortDir} /></button>
                  </th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => toggleSort('role')} className="group inline-flex items-center hover:text-slate-900 dark:hover:text-white">Role <SortIcon active={sortBy === 'role'} dir={sortDir} /></button>
                  </th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => toggleSort('balance')} className="group inline-flex items-center hover:text-slate-900 dark:hover:text-white">Balance <SortIcon active={sortBy === 'balance'} dir={sortDir} /></button>
                  </th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => toggleSort('credit_limit')} className="group inline-flex items-center hover:text-slate-900 dark:hover:text-white">Limit <SortIcon active={sortBy === 'credit_limit'} dir={sortDir} /></button>
                  </th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => toggleSort('phone')} className="group inline-flex items-center hover:text-slate-900 dark:hover:text-white">Phone <SortIcon active={sortBy === 'phone'} dir={sortDir} /></button>
                  </th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => toggleSort('status')} className="group inline-flex items-center hover:text-slate-900 dark:hover:text-white">Status <SortIcon active={sortBy === 'status'} dir={sortDir} /></button>
                  </th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {paginated.map((r, idx) => (
                  <tr
                    key={r.userId}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                  >
                      <td className="px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400">{pageStart + idx + 1}</td>
                      <td className="p-3 text-slate-600 dark:text-slate-400 text-sm">{r.userId}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <AvatarInitials name={r.name} />
                          <div>
                            <span className="text-slate-900 dark:text-slate-100 font-medium">{r.name}</span>
                            {isCompanyAdmin && r.parentUsername && r.role !== 'reseller' && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 font-normal">
                                <span>Under:</span>
                                <span className="font-semibold text-indigo-600 dark:text-indigo-400">@{r.parentUsername}</span>
                              </div>
                            )}
                            {isCompanyAdmin && r.role === 'reseller' && (
                              <div className="text-[11px] text-slate-400 dark:text-slate-500 font-normal">
                                Direct Reseller
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="p-3 text-slate-700 dark:text-slate-300">{r.username}</td>
                      <td className="p-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                            ROLE_BADGE_CLASS[r.role] || 'bg-gray-100 text-gray-800'
                          }`}
                        >
                          {RESELLER_ROLE_LABELS[r.role] || r.role}
                        </span>
                      </td>
                      <td className={`p-3 font-bold ${(r.balance ?? 0) < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>
                        {formatCurrency(r.balance)}
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-400 font-bold">
                        {r.credit_limit != null ? formatCurrency(r.credit_limit) : '৳0'}
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-400">{r.phone || '—'}</td>
                      <td className="p-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                            STATUS_BADGE_CLASS[r.status] || 'bg-gray-100'
                          }`}
                        >
                          {r.status === 'active' ? 'Active' : r.status === 'inactive' ? 'Inactive' : 'Suspended'}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1">
                          {permissions.canTransferBalance && (
                            <button
                              type="button"
                              onClick={() => {
                                setAddBalanceUserId(r.userId);
                                setAddBalanceAmount('');
                                setRechargeAction('credit');
                                setRechargeMethod('cash');
                                setRechargeTransactionId('');
                                setRechargeRemarks('');
                                setRechargeSendSms(false);
                              }}
                              className="p-2 rounded-lg bg-cyan-100 hover:bg-cyan-200 dark:bg-cyan-900/40 dark:hover:bg-cyan-800/50 text-cyan-700 dark:text-cyan-300"
                              title="Add Balance / Recharge"
                            >
                              <Wallet className="w-4 h-4" />
                            </button>
                          )}
                          {canImpersonateMap[r.userId] && (
                            <button
                              type="button"
                              onClick={() => setImpersonateConfirmTarget(r)}
                              className="p-2 rounded-lg bg-red-100 hover:bg-red-200 dark:bg-red-900/40 dark:hover:bg-red-800/50 text-red-700 dark:text-red-300"
                              title="Login as user"
                            >
                              <LoginAsIcon />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setUserPanelUser(r)}
                            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300"
                            aria-label="More actions"
                          >
                            <DotsHorizontalIcon />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* User Action Panel modal — Clean SaaS card grid, zero blur */}
      {userPanelUser && (() => {
        const targetIsAdmin = ['admin', 'isp_admin', 'saas_admin'].includes(userPanelUser.role?.toLowerCase() || '');
        const isRootAdmin = userPanelUser.role === 'admin' || userPanelUser.role === 'isp_admin';
        const isDeleteDisabled = impersonated || isRootAdmin;
        const deleteTitle = isRootAdmin
          ? 'Admin account cannot be deleted'
          : impersonated
          ? 'Disabled during impersonation'
          : undefined;
        const userHandle =
          userPanelUser.email && !String(userPanelUser.email).endsWith('@reseller.local')
            ? userPanelUser.email
            : (userPanelUser.username ? `@${userPanelUser.username}` : '—');
        const initials = userPanelUser.name
          .split(/\s+/)
          .filter(Boolean)
          .map((n) => n[0])
          .join('')
          .slice(0, 2)
          .toUpperCase() || 'U';

        return createPortal(
          <div
            className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150"
            onClick={() => !submitting && setUserPanelUser(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto flex flex-col border border-slate-200 dark:border-slate-800"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800 px-5 py-4 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center text-white text-base font-bold shrink-0">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-base leading-tight truncate">{userPanelUser.name}</h3>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          userPanelUser.status === 'active'
                            ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-300/30'
                            : 'bg-amber-400/20 text-amber-100 border border-amber-300/30'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            userPanelUser.status === 'active' ? 'bg-emerald-300' : 'bg-amber-300'
                          }`}
                        />
                        {userPanelUser.status === 'active' ? 'Active' : userPanelUser.status === 'inactive' ? 'Inactive' : 'Suspended'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-blue-100/90 mt-1 truncate">
                      <span className="truncate">{userHandle}</span>
                      {userPanelUser.phone && (
                        <>
                          <span className="text-blue-200/50">•</span>
                          <span className="font-mono shrink-0">{userPanelUser.phone}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setUserPanelUser(null)}
                  className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Financial Strip */}
              <div className="px-5 pt-4 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Wallet Balance</div>
                    <div
                      className={`text-sm font-bold font-mono mt-0.5 ${
                        (userPanelUser.balance ?? 0) < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {formatCurrency(userPanelUser.balance)}
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-emerald-100/80 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Wallet className="w-4 h-4" />
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Credit Limit</div>
                    <div className="text-sm font-bold font-mono text-slate-800 dark:text-slate-100 mt-0.5">
                      {userPanelUser.credit_limit != null ? formatCurrency(userPanelUser.credit_limit) : '৳0'}
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-blue-100/80 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <CreditCard className="w-4 h-4" />
                  </div>
                </div>
              </div>

              {/* Action Grid — fits cleanly without vertical scrolling */}
              <div className="p-5 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {permissions.canTransferBalance && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddBalanceUserId(userPanelUser.userId);
                        setAddBalanceAmount('');
                        setRechargeAction('credit');
                        setRechargeMethod('cash');
                        setRechargeTransactionId('');
                        setRechargeRemarks('');
                        setRechargeSendSms(false);
                        setUserPanelUser(null);
                      }}
                      className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-300 dark:hover:border-emerald-700 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30 text-left transition-all"
                    >
                      <span className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Wallet className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Recharge</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Transfer or adjust balance</div>
                      </div>
                    </button>
                  )}

                  {canImpersonateMap[userPanelUser.userId] && (
                    <button
                      type="button"
                      onClick={() => { setImpersonateConfirmTarget(userPanelUser); setUserPanelUser(null); }}
                      className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 text-left transition-all"
                    >
                      <span className="w-9 h-9 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <LogIn className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Login as User</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Switch to panel session</div>
                      </div>
                    </button>
                  )}

                  {permissions.canManagePermissions && (
                    <button
                      type="button"
                      onClick={() => {
                        setPermissionModalUser(userPanelUser);
                        setUserPanelUser(null);
                      }}
                      disabled={targetIsAdmin}
                      title={targetIsAdmin ? 'Root admin permissions cannot be altered' : undefined}
                      className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <span className="w-9 h-9 rounded-lg bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                        <Shield className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Edit Permission</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {targetIsAdmin ? 'Protected account' : 'Feature & access control'}
                        </div>
                      </div>
                    </button>
                  )}

                  {permissions.canAssignPackage && (
                    <button
                      type="button"
                      onClick={() => {
                        navigate(`/dashboard/reseller/plan-permission/${userPanelUser.userId}`);
                        setUserPanelUser(null);
                      }}
                      className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-all"
                    >
                      <span className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Plan Permission</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Package & tariff margins</div>
                      </div>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setEditId(userPanelUser.userId);
                      setEditForm({
                        name: userPanelUser.name,
                        username: userPanelUser.username,
                        phone: userPanelUser.phone ?? undefined,
                        serverId: userPanelUser.serverId ?? undefined,
                        role: userPanelUser.role as ResellerRole,
                        status: userPanelUser.status as 'active' | 'suspended',
                        credit_limit: userPanelUser.credit_limit ?? undefined,
                      });
                      setUserPanelUser(null);
                    }}
                    disabled={impersonated}
                    title={impersonated ? 'Disabled during impersonation' : undefined}
                    className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-teal-300 dark:hover:border-teal-700 hover:bg-teal-50/40 dark:hover:bg-teal-950/30 text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <span className="w-9 h-9 rounded-lg bg-teal-100 dark:bg-teal-900/40 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                      <Pencil className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Edit Information</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Profile, POP & limit</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setResetPasswordUser(userPanelUser);
                      setResetNewPassword('');
                      setShowResetPassword(false);
                      setUserPanelUser(null);
                    }}
                    disabled={impersonated}
                    title={impersonated ? 'Disabled during impersonation' : undefined}
                    className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-amber-300 dark:hover:border-amber-700 hover:bg-amber-50/40 dark:hover:bg-amber-950/30 text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <span className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Reset Password</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Set new login credential</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (isRootAdmin) return;
                      handleStatus(userPanelUser.userId, userPanelUser.status);
                      setUserPanelUser(null);
                    }}
                    disabled={isRootAdmin}
                    title={isRootAdmin ? 'Admin account status cannot be modified' : undefined}
                    className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-amber-300 dark:hover:border-amber-700 hover:bg-amber-50/40 dark:hover:bg-amber-950/30 text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <span className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                      {userPanelUser.status === 'active' ? <UserX className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        {userPanelUser.status === 'active' ? 'Suspend Account' : 'Restore Account'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {isRootAdmin ? 'Protected account' : userPanelUser.status === 'active' ? 'Disable panel access' : 'Re-enable panel access'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      navigate(`/dashboard/reseller/login-log/${userPanelUser.userId}`);
                      setUserPanelUser(null);
                    }}
                    className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-all"
                  >
                    <span className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Monitor className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Login Log</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Session & IP history</div>
                    </div>
                  </button>

                  {permissions.canManagePermissions && (
                    <button
                      type="button"
                      onClick={() => {
                        setZonePermissionModalUser(userPanelUser);
                        setUserPanelUser(null);
                      }}
                      disabled={targetIsAdmin}
                      title={targetIsAdmin ? 'Root admin zone access cannot be restricted' : undefined}
                      className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <span className="w-9 h-9 rounded-lg bg-blue-100/80 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Zone Permission</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {targetIsAdmin ? 'Protected account' : 'Area restriction access'}
                        </div>
                      </div>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (isRootAdmin) return;
                      handleDelete(userPanelUser.userId);
                      setUserPanelUser(null);
                    }}
                    disabled={isDeleteDisabled}
                    title={deleteTitle}
                    className="group flex items-center gap-3 p-2.5 rounded-xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 hover:border-rose-300 dark:hover:border-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <span className="w-9 h-9 rounded-lg bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <Trash2 className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-rose-700 dark:text-rose-300">Delete Account</div>
                      <div className="text-[11px] text-rose-500/80 dark:text-rose-400/80 truncate">
                        {isRootAdmin ? 'Protected account' : 'Permanently remove'}
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Footer */}
              <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setUserPanelUser(null)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* Reseller Permission Modal */}
      {permissionModalUser && (
        <ResellerPermissionModal
          user={permissionModalUser}
          onClose={() => setPermissionModalUser(null)}
          onSuccess={() => loadList()}
        />
      )}

      {/* Reseller Zone Permission Modal */}
      {zonePermissionModalUser && (
        <ResellerZonePermissionModal
          user={zonePermissionModalUser}
          onClose={() => setZonePermissionModalUser(null)}
          onSuccess={() => loadList()}
        />
      )}

      {/* Balance Recharge modal — Unified Blue/Indigo SaaS Design */}
      {addBalanceUserId && (() => {
        const target = list.find((r) => r.userId === addBalanceUserId);
        const userHandle = target?.email && !String(target.email).endsWith('@reseller.local')
          ? target.email
          : (target?.username ? `@${target.username}` : '—');
        const currentBalance = Number(target?.balance ?? 0);
        const parsedAmount = Number(addBalanceAmount);
        const hasValidAmount = !isNaN(parsedAmount) && parsedAmount > 0;
        const projectedBalance = hasValidAmount
          ? (rechargeAction === 'debit' ? currentBalance - parsedAmount : currentBalance + parsedAmount)
          : currentBalance;
        const isDebitMode = canShowDebit && rechargeAction === 'debit';

        return (
          <div
            className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150"
            onClick={() => !submitting && closeRechargeModal()}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto flex flex-col border border-slate-200 dark:border-slate-800"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800 px-5 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-white shrink-0">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold leading-tight">
                      {isDebitMode ? 'Debit Reseller Balance' : 'Balance Recharge'}
                    </h3>
                    <p className="text-xs text-blue-100/90 mt-0.5 truncate">
                      {target?.name || 'Reseller'} <span className="text-blue-200/80">({userHandle})</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !submitting && closeRechargeModal()}
                  className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 sm:p-6 space-y-4">
                {/* Balance & Projected Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Current Balance</div>
                      <div
                        className={`text-sm font-bold font-mono mt-0.5 ${
                          currentBalance < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {formatCurrency(currentBalance)}
                      </div>
                    </div>
                    <div className="w-8 h-8 rounded-lg bg-emerald-100/80 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Wallet className="w-4 h-4" />
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">New Balance</div>
                      <div
                        className={`text-sm font-bold font-mono mt-0.5 ${
                          projectedBalance < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : hasValidAmount
                            ? isDebitMode
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {formatCurrency(projectedBalance)}
                      </div>
                    </div>
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isDebitMode
                          ? 'bg-rose-100/80 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400'
                          : 'bg-blue-100/80 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {isDebitMode ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                    </div>
                  </div>
                </div>

                {/* Action Selector (Admin) or Wallet Transfer Notice (Reseller) */}
                {canShowDebit ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Transaction Type
                    </label>
                    <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70">
                      <button
                        type="button"
                        onClick={() => setRechargeAction('credit')}
                        className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                          rechargeAction === 'credit'
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>Credit (Add Funds)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRechargeAction('debit')}
                        className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                          rechargeAction === 'debit'
                            ? 'bg-rose-600 text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <ArrowDownLeft className="w-3.5 h-3.5" />
                        <span>Debit (Deduct)</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                      <span>Wallet Fund Transfer</span>
                    </div>
                    <p className="text-amber-700 dark:text-amber-300 leading-relaxed">
                      Amount will be deducted from your wallet (Available: <strong className="font-mono">{formatCurrency(myBalance ?? 0)}</strong>) and credited to this account.
                    </p>
                  </div>
                )}

                {/* Form Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Payment Method
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <CreditCard className="w-4 h-4" />
                      </span>
                      <select
                        value={rechargeMethod}
                        onChange={(e) => setRechargeMethod(e.target.value)}
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
                      >
                        <option value="cash">Cash</option>
                        <option value="bkash">Bkash</option>
                        <option value="bank">Bank</option>
                        <option value="card">Card</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Amount (BDT) <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500 font-bold text-sm">
                        ৳
                      </span>
                      <input
                        type="number"
                        min={0.01}
                        step={0.01}
                        value={addBalanceAmount}
                        onChange={(e) => setAddBalanceAmount(e.target.value)}
                        placeholder="0.00"
                        className="w-full pl-8 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-mono font-bold"
                      />
                    </div>
                  </div>
                </div>

                {rechargeMethod !== 'cash' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Transaction ID / Reference <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Hash className="w-4 h-4" />
                      </span>
                      <input
                        type="text"
                        value={rechargeTransactionId}
                        onChange={(e) => setRechargeTransactionId(e.target.value)}
                        placeholder="Enter transaction / reference ID"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-mono font-medium"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Transaction Remarks <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    value={rechargeRemarks}
                    onChange={(e) => setRechargeRemarks(e.target.value)}
                    placeholder="Enter remarks or payment note"
                    rows={2}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-none font-medium"
                  />
                </div>

                {isSmsEnabled && (
                  <div className="inline-flex items-center gap-2.5 select-none">
                    <ModernCheckbox
                      id="reseller-recharge-sms"
                      checked={rechargeSendSms}
                      onChange={setRechargeSendSms}
                    />
                    <label
                      htmlFor="reseller-recharge-sms"
                      className="text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Send SMS notification to reseller
                    </label>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeRechargeModal}
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRechargeConfirm}
                  disabled={submitting}
                  className={`inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50 ${
                    isDebitMode
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {submitting ? (
                    <>
                      <RotateCw className="w-4 h-4 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isDebitMode ? 'Confirm Debit' : 'Confirm Recharge'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Impersonation confirmation modal */}
      {impersonateConfirmTarget && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-sm w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 border border-amber-200 dark:border-amber-800">
            <p className="text-slate-700 dark:text-slate-200 font-medium mb-2">
              Login as this user?
            </p>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
              You will temporarily switch account. Your session will act as <strong>{impersonateConfirmTarget.name}</strong> until you exit impersonation.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                onClick={() => setImpersonateConfirmTarget(null)}
                disabled={impersonating}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 text-sm font-medium disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleLoginAsConfirm}
                disabled={impersonating}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-sm font-medium disabled:opacity-50 flex items-center gap-2"
              >
                {impersonating ? (
                  <>
                    <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Switching…
                  </>
                ) : (
                  'Confirm'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* Redesigned Add Reseller / User Modal */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50 animate-in fade-in duration-200"
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl max-w-2xl w-full max-h-[92vh] overflow-hidden flex flex-col border border-slate-200 dark:border-slate-800 ring-1 ring-slate-900/5 dark:ring-white/10"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 dark:from-blue-700 dark:via-indigo-700 dark:to-blue-800 text-white shrink-0 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-md flex items-center justify-center text-white shadow-inner">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold leading-tight">Add New Reseller / User</h2>
                  <p className="text-xs text-blue-100/90 mt-0.5">
                    Configure profile, access role, POP router and financial limit
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setAddOpen(false)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Scrollable Form Body */}
            <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1 min-h-0">
              
              {/* Section 1: Basic & Login Credentials */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Account Credentials</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Full Name */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Full Name <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <User className="w-4 h-4" />
                      </span>
                      <input
                        type="text"
                        value={addForm.name}
                        onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
                        className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all"
                        placeholder="e.g. Hasan Mahmud"
                      />
                    </div>
                  </div>

                  {/* Username */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Username <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <AtSign className="w-4 h-4" />
                      </span>
                      <input
                        type="text"
                        value={addForm.username}
                        onChange={(e) => setAddForm((f) => ({ ...f, username: e.target.value }))}
                        className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-mono"
                        placeholder="e.g. hasan_reseller"
                      />
                    </div>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 block">Unique system username (no @ allowed)</span>
                  </div>

                  {/* Password */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Password <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </span>
                      <input
                        type={showAddPassword ? 'text' : 'password'}
                        name="add_reseller_password"
                        autoComplete="new-password"
                        data-lpignore="true"
                        value={addForm.password}
                        onChange={(e) => setAddForm((f) => ({ ...f, password: e.target.value }))}
                        className="w-full pl-9 pr-10 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all"
                        placeholder="Login password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAddPassword((v) => !v)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                      >
                        {showAddPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Phone */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Phone Number <span className="text-slate-400 text-[11px] font-normal">(Optional)</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Phone className="w-4 h-4" />
                      </span>
                      <input
                        type="text"
                        value={addForm.phone ?? ''}
                        onChange={(e) => setAddForm((f) => ({ ...f, phone: e.target.value }))}
                        className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-mono"
                        placeholder="e.g. 01712345678"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 2: Role & System Assignment */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Role & Network Permissions</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Role Selector */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Role <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Shield className="w-4 h-4" />
                      </span>
                      <select
                        value={allowedAddRoles.includes(addForm.role) ? addForm.role : (allowedAddRoles[0] ?? 'agent')}
                        onChange={(e) => {
                          const nextRole = e.target.value as ResellerRole;
                          const nextLevel = TIER_HIERARCHY_LEVEL[nextRole] ?? 99;
                          setAddForm((f) => {
                            const currentParent = f.parentId ? list.find((u) => String(u.userId) === String(f.parentId)) : undefined;
                            const currentParentLevel = currentParent ? (TIER_HIERARCHY_LEVEL[(currentParent.role || '').toLowerCase()] ?? 99) : 0;
                            const keepParent = currentParent && currentParentLevel > 0 && currentParentLevel < nextLevel;
                            return {
                              ...f,
                              role: nextRole,
                              parentId: keepParent ? f.parentId : '',
                              serverId: keepParent && currentParent?.serverId ? currentParent.serverId : f.serverId,
                            };
                          });
                        }}
                        className="w-full pl-9 pr-8 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all capitalize"
                      >
                        {allowedAddRoles.map((r) => (
                          <option key={r} value={r}>
                            {RESELLER_ROLE_LABELS[r] || r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Status */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Initial Status <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <CheckCircle2 className="w-4 h-4" />
                      </span>
                      <select
                        value={addForm.status ?? 'active'}
                        onChange={(e) => setAddForm((f) => ({ ...f, status: e.target.value as 'active' | 'suspended' }))}
                        className="w-full pl-9 pr-8 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all"
                      >
                        <option value="active">Active (Access Granted)</option>
                        <option value="suspended">Suspended (Access Disabled)</option>
                      </select>
                    </div>
                  </div>

                  {/* Parent Reseller / Upline (Shown for Admin when creating Sub Reseller / Dealer / Agent) */}
                  {isCompanyAdmin && (TIER_HIERARCHY_LEVEL[addForm.role] ?? 1) > 1 && (() => {
                    const targetLevel = TIER_HIERARCHY_LEVEL[addForm.role] ?? 4;
                    const eligibleParents = list.filter((u) => {
                      const lvl = TIER_HIERARCHY_LEVEL[(u.role || '').toLowerCase()] ?? 99;
                      return lvl > 0 && lvl < targetLevel;
                    });
                    return (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Parent / Upline Reseller <span className="text-slate-400 text-[11px] font-normal">(Optional)</span>
                        </label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                            <GitBranch className="w-4 h-4" />
                          </span>
                          <select
                            value={addForm.parentId ?? ''}
                            onChange={(e) => {
                              const pid = e.target.value;
                              const parentObj = pid ? list.find((u) => String(u.userId) === pid) : undefined;
                              setAddForm((f) => ({
                                ...f,
                                parentId: pid,
                                serverId: parentObj?.serverId ? parentObj.serverId : f.serverId,
                              }));
                            }}
                            className="w-full pl-9 pr-8 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all"
                          >
                            <option value="">— Direct under Company (ISP Admin) —</option>
                            {eligibleParents.map((p) => (
                              <option key={p.userId} value={p.userId}>
                                {p.name} (@{p.username}) • {RESELLER_ROLE_LABELS[(p.role || '').toLowerCase() as ResellerRole] || p.role}
                              </option>
                            ))}
                          </select>
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                          Select a higher-tier reseller to place this {RESELLER_ROLE_LABELS[addForm.role] || addForm.role} directly under them without logging into their account.
                        </span>
                      </div>
                    );
                  })()}

                  {/* Server (POP) */}
                  {(() => {
                    const selectedParent = addForm.parentId
                      ? list.find((u) => String(u.userId) === String(addForm.parentId))
                      : undefined;
                    const parentLockedServerName = selectedParent?.serverId
                      ? (servers.find((s) => String(s.id) === String(selectedParent.serverId))?.name || `Server #${selectedParent.serverId}`)
                      : null;
                    return (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Server (POP Router) {isCompanyAdmin ? (addForm.role !== 'admin' && !parentLockedServerName ? <span className="text-rose-500">*</span> : <span className="text-slate-400 text-[11px] font-normal">(Inherited from Parent)</span>) : null}
                        </label>
                        {isCompanyAdmin && !parentLockedServerName ? (
                          <div className="relative">
                            <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                              <Server className="w-4 h-4" />
                            </span>
                            <select
                              value={addForm.serverId ?? ''}
                              onChange={(e) => setAddForm((f) => ({ ...f, serverId: e.target.value || undefined }))}
                              className="w-full pl-9 pr-8 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all"
                            >
                              <option value="">{addForm.role === 'admin' ? '— All Routers / Global Access —' : '— Select Assigned MikroTik / POP Router —'}</option>
                              {servers.map((s) => (
                                <option key={s.id} value={s.id}>{s.name}</option>
                              ))}
                            </select>
                            {addForm.role !== 'admin' && (
                              <span className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 block">
                                Assigned router controls customer creation & PPPoE authentication for this reseller.
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <div className="relative flex items-center">
                              <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-blue-600 dark:text-blue-400">
                                <Server className="w-4 h-4" />
                              </span>
                              <input
                                type="text"
                                readOnly
                                disabled
                                value={parentLockedServerName || user?.assigned_server_name || servers[0]?.name || 'Inherited Assigned Server'}
                                className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 cursor-not-allowed font-medium text-sm"
                              />
                              <span className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-amber-500">
                                <Lock className="w-4 h-4" />
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              <span>
                                {selectedParent
                                  ? `Automatically inherited from parent reseller (@${selectedParent.username}).`
                                  : "Server selection is locked to your parent reseller's assigned server. Downlines automatically operate under this server."}
                              </span>
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Section 3: Financial & Credit Settings (Admin only) */}
              {isCompanyAdmin && (
                <div className="pt-2">
                  <div className="bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div className="flex items-center gap-2 pb-1.5 border-b border-slate-200/60 dark:border-slate-700/60 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Financial & Wallet Allocation</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Credit Limit */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Postpaid Credit Limit (৳)
                        </label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                            <CreditCard className="w-4 h-4" />
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={addForm.credit_limit ?? ''}
                            onChange={(e) =>
                              setAddForm((f) => ({ ...f, credit_limit: e.target.value ? Number(e.target.value) : 0 }))
                            }
                            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-mono"
                            placeholder="0"
                          />
                        </div>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 block">Max negative balance allowed for customer recharge</span>
                      </div>

                      {/* Opening Balance */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Opening Balance (৳)
                        </label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                            <Wallet className="w-4 h-4" />
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={addForm.opening_balance ?? ''}
                            onChange={(e) =>
                              setAddForm((f) => ({ ...f, opening_balance: e.target.value ? Number(e.target.value) : 0 }))
                            }
                            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-mono"
                            placeholder="0"
                          />
                        </div>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 block">Initial wallet balance immediately credited</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

            </div>

            {/* Modal Footer */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-slate-400 dark:text-slate-500 hidden sm:flex items-center gap-1.5 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Passwords hashed with secure bcrypt
              </div>
              <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => !submitting && setAddOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCreate}
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm shadow-blue-500/20 active:scale-95 disabled:opacity-50 transition-all min-w-[130px]"
                >
                  {submitting ? (
                    <>
                      <RotateCw className="w-4 h-4 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      Create User
                    </>
                  )}
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Edit Modal — same sky/teal design as Action & Recharge modals */}
      {editId && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50"
          onClick={() => !submitting && (setEditId(null), setEditForm({}))}
        >
          <div
            className="bg-white dark:bg-slate-800/95 rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] overflow-hidden flex flex-col border border-white/20 dark:border-slate-600/50"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header — soft sky/teal gradient */}
            <div className="shrink-0 bg-gradient-to-r from-sky-50 to-teal-50/80 dark:from-sky-950/50 dark:to-teal-950/40 px-4 py-3 border-b border-sky-100/80 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-800 dark:text-white">Edit User</h3>
              <button
                type="button"
                onClick={() => !submitting && (setEditId(null), setEditForm({}))}
                className="p-2 rounded-xl text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors"
                aria-label="Close"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0 bg-slate-50/20 dark:bg-slate-900/20">
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Name</label>
                <input
                  value={editForm.name ?? ''}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-400/60 focus:border-sky-400 dark:focus:ring-sky-500/50 dark:focus:border-sky-500 transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Username</label>
                <input
                  value={editForm.username ?? ''}
                  onChange={(e) => setEditForm((f) => ({ ...f, username: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-400/60 focus:border-sky-400 dark:focus:ring-sky-500/50 dark:focus:border-sky-500 transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Password (leave blank to keep)</label>
                <div className="relative">
                  <input
                    type={showEditPassword ? 'text' : 'password'}
                    name="edit_reseller_password"
                    autoComplete="new-password"
                    data-lpignore="true"
                    value={editForm.password ?? ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, password: e.target.value }))}
                    placeholder="New password (leave blank to keep)"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 pl-4 pr-10 py-2.5 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-400/60 focus:border-sky-400 dark:focus:ring-sky-500/50 dark:focus:border-sky-500 transition-all placeholder-slate-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                  >
                    {showEditPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Phone</label>
                <input
                  value={editForm.phone ?? ''}
                  onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-400/60 focus:border-sky-400 dark:focus:ring-sky-500/50 dark:focus:border-sky-500 transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Server (POP)</label>
                {isCompanyAdmin ? (
                  <select
                    value={editForm.serverId ?? ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, serverId: e.target.value || undefined }))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-400/60 focus:border-sky-400 dark:focus:ring-sky-500/50 dark:focus:border-sky-500 transition-all"
                  >
                    <option value="">— None —</option>
                    {servers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                ) : (
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      readOnly
                      disabled
                      value={servers.find((s) => s.id === editForm.serverId)?.name || 'Assigned Server (Locked)'}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 px-4 py-2.5 text-slate-600 dark:text-slate-400 cursor-not-allowed text-sm font-medium pr-10"
                    />
                    <span className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-amber-500">
                      <Lock className="w-4 h-4" />
                    </span>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Role</label>
                <select
                  value={editForm.role ?? ''}
                  onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value as ResellerRole }))}
                  disabled={impersonated}
                  title={impersonated ? 'Role change disabled during impersonation' : undefined}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-400/60 focus:border-sky-400 dark:focus:ring-sky-500/50 dark:focus:border-sky-500 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {(Object.keys(RESELLER_ROLE_LABELS) as ResellerRole[]).map((r) => (
                    <option key={r} value={r}>{RESELLER_ROLE_LABELS[r]}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Credit limit</label>
                <input
                  type="number"
                  min={0}
                  value={editForm.credit_limit ?? ''}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, credit_limit: e.target.value ? Number(e.target.value) : undefined }))
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-400/60 focus:border-sky-400 dark:focus:ring-sky-500/50 dark:focus:border-sky-500 transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">Status</label>
                <select
                  value={editForm.status ?? 'active'}
                  onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value as 'active' | 'suspended' }))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-400/60 focus:border-sky-400 dark:focus:ring-sky-500/50 dark:focus:border-sky-500 transition-all"
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            </div>
            <div className="p-3 border-t border-slate-200 dark:border-slate-700 shrink-0 flex gap-2">
              <button
                type="button"
                onClick={() => { setEditId(null); setEditForm({}); }}
                className="flex-1 py-2.5 rounded-xl font-semibold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUpdate}
                disabled={submitting}
                className="flex-1 py-2.5 rounded-xl font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm hover:shadow active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                {submitting ? (
                  <span className="inline-flex items-center justify-center gap-2">
                    <svg className="animate-spin w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" /></svg>
                    Update
                  </span>
                ) : 'Update'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Reset Password Modal */}
      {resetPasswordUser && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50"
          onClick={() => !isResettingPassword && setResetPasswordUser(null)}
        >
          <div
            className="bg-white dark:bg-slate-800/95 rounded-2xl shadow-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto flex flex-col border border-white/20 dark:border-slate-600/50"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800 dark:text-white">Reset Password</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{resetPasswordUser.name} ({resetPasswordUser.username})</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isResettingPassword && setResetPasswordUser(null)}
                className="p-2 rounded-xl text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                handleDirectResetPassword();
              }}
            >
            <div className="p-5 space-y-4 bg-slate-50/20 dark:bg-slate-900/20">
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">Username (Login ID)</label>
                <input
                  type="text"
                  readOnly
                  tabIndex={-1}
                  name="reset_target_username"
                  autoComplete="username"
                  value={resetPasswordUser.username}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 font-mono text-sm text-slate-800 dark:text-slate-200 font-semibold cursor-default outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    New Password <span className="text-rose-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const gen = 'Mugdho@' + Math.floor(1000 + Math.random() * 9000);
                      setResetNewPassword(gen);
                      setShowResetPassword(true);
                    }}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    Generate Random
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    name="reset_new_password"
                    autoComplete="new-password"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="Enter new login password"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 pl-4 pr-10 py-2.5 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-400/60 focus:border-sky-400 dark:focus:ring-sky-500/50 dark:focus:border-sky-500 transition-all placeholder-slate-400 font-mono text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                  >
                    {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {resetNewPassword && (
                <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-900/20 border border-blue-200/60 dark:border-blue-800/40 flex items-center justify-between">
                  <div className="text-xs text-blue-800 dark:text-blue-200">
                    <span className="font-semibold">Credentials:</span> {resetPasswordUser.username} / {resetNewPassword}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(`Username: ${resetPasswordUser.username}\nPassword: ${resetNewPassword}`);
                      toast.success('Credentials copied to clipboard');
                    }}
                    className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
                  >
                    Copy
                  </button>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-700 shrink-0 flex gap-2">
              <button
                type="button"
                onClick={() => setResetPasswordUser(null)}
                disabled={isResettingPassword}
                className="flex-1 py-2.5 rounded-xl font-semibold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isResettingPassword || !resetNewPassword.trim()}
                className="flex-1 py-2.5 rounded-xl font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50 shadow-sm"
              >
                {isResettingPassword ? 'Saving...' : 'Save Password'}
              </button>
            </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
