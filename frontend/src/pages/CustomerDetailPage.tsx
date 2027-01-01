import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Clock,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Router,
  Save,
  ShieldCheck,
  Smartphone,
  User as LucideUser,
  Wifi,
  X,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { escapeHtml } from '@/lib/swal';
import { customersService } from '@/services/customers.service';
import { CustomerDetailResponse } from '@/types/customer.types';
import { serviceAreaService } from '@/services/service-area.service';
import { ServiceArea } from '@/types/service-area.types';
import { useToastContext } from '@/contexts/ToastContext';
import { smsService } from '@/services/sms.service';
import { billingService } from '@/services/billing.service';
import { billingCronService } from '@/services/billingCron.service';
import { networkPackagesService } from '@/services/network-packages.service';
import { NetworkPackage } from '@/types/network.types';
import { paymentsService } from '@/services/payments.service';
import { usersService, ReceivedByOption } from '@/services/users.service';
import { formatCustomerIdDisplay } from '@/lib/formatCustomerId';
import { isLifetimeExpiry } from '@/lib/formatExpiry';
import { getPayPortalUrl } from '@/lib/domainRouting';
import { navigateBack } from '@/lib/navigation';
import { useAuthStore } from '@/stores/authStore';
import { usePermissions } from '@/hooks/usePermissions';
import { useFeatureAvailability } from '@/hooks/useTenantSettings';
import ClassicCustomerView, { CustomerViewProps } from '@/components/customer-detail/ClassicCustomerView';
import ModernCustomerView from '@/components/customer-detail/ModernCustomerView';
import RouterStickerModal from '@/components/customers/RouterStickerModal';
import { getCustomerViewTemplate, setCustomerViewTemplate, CustomerViewTemplate } from '@/lib/customerViewTemplate';

// Icon Components (matching project pattern)
function UserIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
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

function EnvelopeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
    </svg>
  );
}

function CalendarIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
  );
}

function MapPinIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  );
}

function CreditCardIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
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

function WifiIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0" />
    </svg>
  );
}

function ClockIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function ChartBarIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
    </svg>
  );
}

function DevicePhoneMobileIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />
    </svg>
  );
}

function DocumentTextIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  );
}

function XMarkIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}

function CopyIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />
    </svg>
  );
}

function CheckIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
    </svg>
  );
}

function ArrowLeftIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
    </svg>
  );
}

function PlusIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
    </svg>
  );
}

function KeyIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
    </svg>
  );
}

function CurrencyDollarIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function RouterIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
    </svg>
  );
}

function SignalIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
    </svg>
  );
}

function ArrowPathIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
    </svg>
  );
}

function BanknotesIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2h-2m-4-2V9a2 2 0 012-2h2a2 2 0 012 2v6m-6 10a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2" />
    </svg>
  );
}

function ExclamationTriangleIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
    </svg>
  );
}

// Status color helper
const getAccountStatusBadgeClass = (status: 'active' | 'suspended' | 'expired' | 'free' | null): string => {
  const classes: Record<string, string> = {
    active: 'bg-gradient-to-r from-green-100 to-emerald-100 text-green-800 border-green-400 dark:from-green-900/40 dark:to-emerald-900/40 dark:text-green-300 dark:border-green-600',
    suspended: 'bg-gradient-to-r from-orange-100 to-amber-100 text-orange-800 border-orange-400 dark:from-orange-900/40 dark:to-amber-900/40 dark:text-orange-300 dark:border-orange-600',
    expired: 'bg-gradient-to-r from-red-100 to-rose-100 text-red-800 border-red-400 dark:from-red-900/40 dark:to-rose-900/40 dark:text-red-300 dark:border-red-600',
    free: 'bg-gradient-to-r from-blue-100 to-indigo-100 text-blue-800 border-blue-400 dark:from-blue-900/40 dark:to-indigo-900/40 dark:text-blue-300 dark:border-blue-600',
  };
  return classes[status || ''] || 'bg-gradient-to-r from-gray-100 to-slate-100 text-gray-800 border-gray-400 dark:from-gray-900/40 dark:to-slate-900/40 dark:text-gray-300 dark:border-gray-600';
};

const getBillingStatusBadgeClass = (status: 'Paid' | 'Due' | 'Expired' | 'Left' | 'Suspended' | 'Pending' | null): string => {
  const classes: Record<string, string> = {
    Paid: 'bg-gradient-to-r from-green-100 to-emerald-100 text-green-800 border-green-400 dark:from-green-900/40 dark:to-emerald-900/40 dark:text-green-300 dark:border-green-600',
    Due: 'bg-gradient-to-r from-orange-100 to-amber-100 text-orange-800 border-orange-400 dark:from-orange-900/40 dark:to-amber-900/40 dark:text-orange-300 dark:border-orange-600',
    Expired: 'bg-gradient-to-r from-red-100 to-rose-100 text-red-800 border-red-400 dark:from-red-900/40 dark:to-rose-900/40 dark:text-red-300 dark:border-red-600',
    Left: 'bg-gradient-to-r from-amber-100 to-yellow-100 text-amber-800 border-amber-400 dark:from-amber-900/40 dark:to-yellow-900/40 dark:text-amber-300 dark:border-amber-600 font-bold',
    Suspended: 'bg-gradient-to-r from-red-200 to-red-300 text-red-900 border-red-600 dark:from-red-900/60 dark:to-red-800/60 dark:text-red-100 dark:border-red-500 font-semibold',
    Pending: 'bg-gradient-to-r from-slate-100 to-gray-200 text-slate-800 border-slate-400 dark:from-slate-800/50 dark:to-gray-800/50 dark:text-slate-200 dark:border-slate-600 font-semibold',
  };
  return classes[status || ''] || 'bg-gradient-to-r from-gray-100 to-slate-100 text-gray-800 border-gray-400 dark:from-gray-900/40 dark:to-slate-900/40 dark:text-gray-300 dark:border-gray-600';
};

// Format helpers
const formatCurrencyBDT = (amount: number | null): string => {
  if (amount === null || amount === undefined) return '';
  return '৳' + new Intl.NumberFormat('en-BD', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount);
};

const formatDate = (dateString: string | null): string => {
  if (!dateString) return '';
  const date = new Date(dateString);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear()).slice(-2);
  return `${day}/${month}/${year}`;
};

const formatDateTime = (dateString: string | null | undefined): string => {
  if (!dateString) return '—';
  const cleanStr = String(dateString).trim();
  if (cleanStr.startsWith('1970') || cleanStr.startsWith('jan/01/1970') || cleanStr.startsWith('0000') || cleanStr === '—' || cleanStr.toLowerCase() === 'never') {
    return 'Never';
  }
  let date = new Date(cleanStr.replace(' ', 'T'));
  if (isNaN(date.getTime())) {
    // Handle RouterOS date string format like 'nov/06/2026 18:38:50'
    date = new Date(cleanStr.replace(/\//g, ' '));
  }
  if (isNaN(date.getTime())) {
    // Return raw date string if parsing fails
    return cleanStr;
  }
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear()).slice(-2);
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  return `${day}-${month}-${year} ${String(displayHours).padStart(2, '0')}:${minutes} ${ampm}`;
};

const formatUptime = (seconds: number | string | null | undefined): string => {
  if (seconds === null || seconds === undefined || seconds === '') return '—';
  if (typeof seconds === 'string') {
    if (isNaN(Number(seconds))) {
      return seconds;
    }
    seconds = Number(seconds);
  }
  if (seconds <= 0) return '—';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  if (minutes > 0 || hours > 0 || days > 0) parts.push(`${minutes}m`);
  parts.push(`${secs}s`);
  return parts.join(' ');
};

const formatTraffic = (bytes: number | string | null | undefined): string => {
  if (bytes === null || bytes === undefined) return '0 GB';
  const num = Number(bytes);
  if (isNaN(num) || num <= 0) return '0 GB';
  const gb = num / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toFixed(2)} GB`;
  }
  if (gb >= 0.01) {
    return `${gb.toFixed(2)} GB`;
  }
  const mb = num / (1024 * 1024);
  if (mb >= 1) {
    return `${mb.toFixed(1)} MB`;
  }
  return `${(num / (1024 * 1024 * 1024)).toFixed(3)} GB`;
};


const DETAIL_PREFETCH_TTL_MS = 30_000;
let cachedExpiryMode: { val: '30_days' | 'calendar_month'; at: number } | null = null;
let inFlightExpiryModePromise: Promise<'30_days' | 'calendar_month'> | null = null;
let cachedAreasEntry: { data: ServiceArea[]; at: number } | null = null;
let inFlightAreasPromise: Promise<ServiceArea[]> | null = null;
const inFlightDetailSkipLiveMap = new Map<string, Promise<any>>();

export default function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToastContext();
  const { user } = useAuthStore();
  const {
    canCreateCustomer,
    canEditCustomer,
    canDeleteCustomer,
    canExtendDate,
    canChangePackage,
    canChangeZone,
    canRecharge,
    canPartialRenew,
    allowedPartialDays,
    canCollectPayment,
    canViewInvoice,
    canSendSms,
    pppoeCreate,
    pppoeDisconnect,
    pppoeBindMac,
    pppoeChangeUsername,
    pppoeRemoteRouter,
    hideCustomerPassword,
  } = usePermissions();
  const { isSmsEnabled } = useFeatureAvailability();
  const [customerData, setCustomerData] = useState<CustomerDetailResponse['data'] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [areas, setAreas] = useState<ServiceArea[]>([]);
  const [isAddAreaModalOpen, setIsAddAreaModalOpen] = useState(false);
  const [newAreaName, setNewAreaName] = useState('');
  const [isCreatingArea, setIsCreatingArea] = useState(false);
  const [isRouterModalOpen, setIsRouterModalOpen] = useState(false);
  const [routerData, setRouterData] = useState({
    routerIp: '',
    routerModel: '',
    routerPort: '80',
    routerUsername: '',
    routerPassword: '',
  });
  const [isSavingRouter, setIsSavingRouter] = useState(false);
  const [showRouterPassword, setShowRouterPassword] = useState(false);
  const [remoteRouterState, setRemoteRouterState] = useState<{
    active: boolean;
    session: any | null;
  }>({ active: false, session: null });
  const [remoteCodeInput, setRemoteCodeInput] = useState('');
  const [isRemoteLoading, setIsRemoteLoading] = useState(false);
  const [isRemoteVerifying, setIsRemoteVerifying] = useState(false);
  const [macBindingStatus, setMacBindingStatus] = useState<{ hasCallerId: boolean; callerId: string | null } | null>(null);
  const macStatusFetchedForRef = useRef<string | null>(null);
  const liveBgCheckedForRef = useRef<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRefreshingOnu, setIsRefreshingOnu] = useState(false);
  const autoOnuCheckedRef = useRef<string | null>(null);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [isDisconnectModalOpen, setIsDisconnectModalOpen] = useState(false);
  const [isStickerModalOpen, setIsStickerModalOpen] = useState(false);
  const [isRenewModalOpen, setIsRenewModalOpen] = useState(false);
  const [isCashReceivedModalOpen, setIsCashReceivedModalOpen] = useState(false);
  const [cashReceivedForm, setCashReceivedForm] = useState({
    amount: '',
    notes: '',
    receivedByUserId: '',
    receivedByRole: '',
    sendSms: true,
  });
  const [receivedByOptions, setReceivedByOptions] = useState<ReceivedByOption[]>([]);
  const [isLoadingReceivedBy, setIsLoadingReceivedBy] = useState(false);
  const [isSubmittingCashReceived, setIsSubmittingCashReceived] = useState(false);
  const [isWalletTopupModalOpen, setIsWalletTopupModalOpen] = useState(false);
  const [walletTopupForm, setWalletTopupForm] = useState({ amount: '', notes: '' });
  const [isSubmittingWalletTopup, setIsSubmittingWalletTopup] = useState(false);
  const [isTogglingAutoRenew, setIsTogglingAutoRenew] = useState(false);
  const [packages, setPackages] = useState<NetworkPackage[]>([]);
  const [isLoadingPackages, setIsLoadingPackages] = useState(false);
  const [isRenewing, setIsRenewing] = useState(false);
  const [isSuspending, setIsSuspending] = useState(false);
  const [isSuspended, setIsSuspended] = useState(false);
  const [isMarkingLeft, setIsMarkingLeft] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [expiryMode, setExpiryMode] = useState<'30_days' | 'calendar_month'>('30_days');

  useEffect(() => {
    if (cachedExpiryMode && Date.now() - cachedExpiryMode.at < DETAIL_PREFETCH_TTL_MS) {
      setExpiryMode(cachedExpiryMode.val);
      return;
    }
    if (!inFlightExpiryModePromise) {
      inFlightExpiryModePromise = billingCronService
        .getStatus()
        .then((res) => {
          const mode: '30_days' | 'calendar_month' =
            res?.settings?.expiryMode === 'calendar_month' ? 'calendar_month' : '30_days';
          cachedExpiryMode = { val: mode, at: Date.now() };
          return mode;
        })
        .catch(() => '30_days' as const)
        .finally(() => {
          inFlightExpiryModePromise = null;
        });
    }
    inFlightExpiryModePromise.then((mode) => setExpiryMode(mode));
  }, []);
  const [renewForm, setRenewForm] = useState({
    billing_cycle: 'Monthly' as 'Monthly' | 'Day-based',
    no_of_month: 1,
    selected_days: 30,
    plan_id: '',
    plan_price: 0,
    send_sms: false,
    renew_as_reseller: false,
    pay_from_customer_balance: false,
    is_credit_due: false,
  });
  const [isChangePackageModalOpen, setIsChangePackageModalOpen] = useState(false);
  const [changePackageForm, setChangePackageForm] = useState({ plan_id: '', plan_price: 0 });
  const [isChangingPackage, setIsChangingPackage] = useState(false);
  const [changePackagePackages, setChangePackagePackages] = useState<NetworkPackage[]>([]);
  const [isLoadingChangePackagePackages, setIsLoadingChangePackagePackages] = useState(false);
  const [isPingModalOpen, setIsPingModalOpen] = useState(false);
  const [pingResult, setPingResult] = useState<{ success: boolean; address?: string; uptime?: string; lines: string[]; bandwidthLines: string[]; error?: string } | null>(null);
  const [isPingLoading, setIsPingLoading] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncResult, setSyncResult] = useState<{ username?: string; mikrotikDetailLines?: string[]; message?: string; error?: string; secretExists?: boolean } | null>(null);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);
  const [copiedMac, setCopiedMac] = useState<string | null>(null);
  const [isSmsModalOpen, setIsSmsModalOpen] = useState(false);
  const [smsPhone, setSmsPhone] = useState('');
  const [smsMessage, setSmsMessage] = useState('');
  const [isSendingSms, setIsSendingSms] = useState(false);
  const [currentTemplate, setCurrentTemplate] = useState<CustomerViewTemplate>(() => {
    const tid = (useAuthStore.getState().user?.tenant_id) || null;
    return getCustomerViewTemplate(tid);
  });

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.template) {
        setCurrentTemplate(e.detail.template);
      }
    };
    window.addEventListener('mugdho:customer-view-template-changed', handler);
    return () => window.removeEventListener('mugdho:customer-view-template-changed', handler);
  }, []);

  const handleCopy = (text: string) => {
    if (!text || text === '—') return;
    navigator.clipboard.writeText(text);
    setCopiedMac(text);
    setTimeout(() => setCopiedMac(null), 2000);
  };

  useEffect(() => {
    if (id) {
      liveBgCheckedForRef.current = null;
      macStatusFetchedForRef.current = null;
      void loadCustomerDetail(true);
      void loadAreas();
    }
  }, [id]);

  // Show "taking longer" message after 2.5s to set expectations on slow networks (e.g. mobile)
  useEffect(() => {
    if (!isLoading || !id) return;
    const t = setTimeout(() => setSlowLoad(true), 2500);
    return () => clearTimeout(t);
  }, [isLoading, id]);
  useEffect(() => {
    if (!isLoading) setSlowLoad(false);
  }, [isLoading]);

  // After instant DB-first paint, run ONE silent live MikroTik check in background
  // (also populates MAC binding status from the single MikroTik login, avoiding a 2nd login).
  useEffect(() => {
    if (!id || !customerData || liveBgCheckedForRef.current === id) return;
    liveBgCheckedForRef.current = id;
    if (customerData.network?.protocolType !== 'pppoe') return;

    let cancelled = false;
    customersService
      .getCustomerDetail(id, { skipLiveCheck: false })
      .then((data) => {
        if (cancelled) return;
        const detail =
          data && typeof data === 'object' && 'customer' in data
            ? data
            : (data as { data?: { customer?: unknown } })?.data;
        if (detail && typeof detail === 'object' && (detail as any).customer) {
          const typedDetail = detail as CustomerDetailResponse['data'];
          setCustomerData(typedDetail);
          setIsSuspended(typedDetail.network?.isSuspended ?? false);
          const mb = (typedDetail.network as any)?.macBinding;
          if (mb && typeof mb === 'object') {
            macStatusFetchedForRef.current = id;
            setMacBindingStatus({
              hasCallerId: Boolean(mb.hasCallerId),
              callerId: mb.callerId || null,
            });
          } else if (macStatusFetchedForRef.current !== id) {
            macStatusFetchedForRef.current = id;
            void loadMacStatus();
          }
        }
      })
      .catch(() => {
        if (!cancelled && macStatusFetchedForRef.current !== id) {
          macStatusFetchedForRef.current = id;
          void loadMacStatus();
        }
      });

    return () => {
      cancelled = true;
      liveBgCheckedForRef.current = null;
    };
  }, [id, customerData?.customer?.customerId]);

  // Open renew or recharge modal when navigated from customer list with state.openRenew / state.openRecharge
  useEffect(() => {
    const navState = location.state as { openRenew?: boolean; openRecharge?: boolean; openSticker?: boolean } | null;
    if (customerData && navState?.openRenew) {
      setIsRenewModalOpen(true);
      navigate(location.pathname, { replace: true, state: {} });
    } else if (customerData && navState?.openRecharge) {
      setIsCashReceivedModalOpen(true);
      navigate(location.pathname, { replace: true, state: {} });
    } else if (customerData && navState?.openSticker) {
      setIsStickerModalOpen(true);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [customerData, location.state, location.pathname, navigate]);

  const loadMacStatus = async () => {
    if (!id) return;
    try {
      const response = await customersService.getMacStatus(id);
      const d = response?.data || response;
      setMacBindingStatus({
        hasCallerId: Boolean(d?.hasCallerId),
        callerId: d?.callerId || null,
      });
    } catch (err) {
      // Fallback to stored bound MAC if live router check fails
      const fallbackMac = customerData?.network?.macAddress || null;
      setMacBindingStatus({ hasCallerId: Boolean(fallbackMac), callerId: fallbackMac });
    }
  };

  useEffect(() => {
    if (isCashReceivedModalOpen) {
      loadReceivedByOptions();
    }
  }, [isCashReceivedModalOpen]);

  useEffect(() => {
    if (isRenewModalOpen && customerData) {
      // Initialize form with current customer data
      if (customerData.service && customerData.billing) {
        const initialCycle = (!canPartialRenew || customerData.service.billingCycle === 'monthly') ? 'Monthly' : 'Day-based';
        const defaultPartialDay = allowedPartialDays[0] ?? 1;
        setRenewForm({
          billing_cycle: initialCycle,
          no_of_month: 1,
          selected_days: initialCycle === 'Day-based' ? defaultPartialDay : 30,
          plan_id: '', // Will be set when packages load
          plan_price: customerData.billing.planPrice || 0,
          send_sms: false,
          renew_as_reseller: false,
          pay_from_customer_balance: false,
          is_credit_due: false,
        });
      }
      // Load packages after form initialization
      loadPackagesForRenew();
    }
  }, [isRenewModalOpen, customerData]);

  useEffect(() => {
    if (isChangePackageModalOpen && customerData) {
      setChangePackageForm({
        plan_id: '',
        plan_price: customerData.billing.planPrice || 0,
      });
      loadPackagesForChangePackage();
    }
  }, [isChangePackageModalOpen, customerData]);

  const loadPackagesForChangePackage = async () => {
    if (!customerData) return;
    setIsLoadingChangePackagePackages(true);
    try {
      let allPackages: NetworkPackage[] = [];
      let page = 1;
      let hasMore = true;
      const maxPages = 50;
      while (hasMore && page <= maxPages) {
        const response = await networkPackagesService.list({ page, limit: 100 });
        if (!response?.data) break;
        const pagePackages = response.data || [];
        allPackages = [...allPackages, ...pagePackages];
        const totalPages = response.meta?.totalPages || 1;
        hasMore = pagePackages.length === 100 && page < totalPages;
        page++;
      }
      const validPackages = allPackages.filter((pkg) => pkg.id);
      setChangePackagePackages(validPackages);
      const currentPkgId = (customerData.service as any).packageId ? String((customerData.service as any).packageId) : null;
      const customerSrvId = customerData.network?.serverId ? String(customerData.network.serverId) : null;
      let activePackage: NetworkPackage | null = null;
      if (currentPkgId && validPackages.length > 0) {
        activePackage = validPackages.find((pkg) => String(pkg.id) === currentPkgId) || null;
      }
      if (!activePackage && customerData.service.packageName && validPackages.length > 0) {
        activePackage =
          (customerSrvId
            ? validPackages.find(
                (pkg) => pkg.name === customerData.service.packageName && String(pkg.serverId || '') === customerSrvId
              )
            : null) ||
          validPackages.find((pkg) => pkg.name === customerData.service.packageName) ||
          null;
        if (!activePackage && customerData.billing.planPrice) {
          activePackage = validPackages.find((pkg) => pkg.price === customerData.billing.planPrice) || null;
        }
      }
      if (activePackage?.id) {
        setChangePackageForm((prev) => ({
          ...prev,
          plan_id: activePackage!.id,
          plan_price: activePackage!.price || 0,
        }));
      }
    } catch (err) {
      console.error('Failed to load packages for migration:', err);
      setChangePackagePackages([]);
    } finally {
      setIsLoadingChangePackagePackages(false);
    }
  };

  const handleChangePackage = async () => {
    if (!id || !customerData) return;
    if (!changePackageForm.plan_id) {
      toast.error('Please select a package');
      return;
    }
    const selectedPackage = changePackagePackages.find((pkg) => pkg.id === changePackageForm.plan_id);
    const currentPkgId = (customerData.service as any).packageId ? String((customerData.service as any).packageId) : null;
    const isSamePlan = currentPkgId
      ? String(selectedPackage?.id) === currentPkgId
      : selectedPackage?.name === customerData.service.packageName;
    if (isSamePlan) {
      toast.error('Selected package is already the current package');
      return;
    }
    setIsChangingPackage(true);
    try {
      const result = await billingService.changePackage({
        customer_id: id,
        plan_id: changePackageForm.plan_id,
        plan_price: changePackageForm.plan_price,
      });
      if (result.success) {
        toast.success(result.message || 'Migration successful');
        setIsChangePackageModalOpen(false);
        loadCustomerDetail();
      } else {
        toast.error(result.message || 'Failed to migrate');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to migrate');
    } finally {
      setIsChangingPackage(false);
    }
  };

  const loadPackagesForRenew = async () => {
    if (!customerData) return;
    setIsLoadingPackages(true);
    try {
      // Load all packages - fetch multiple pages if needed
      let allPackages: NetworkPackage[] = [];
      let page = 1;
      let hasMore = true;
      const maxPages = 50; // Safety limit to prevent infinite loops
      
      while (hasMore && page <= maxPages) {
        const response = await networkPackagesService.list({
          page,
          limit: 100,
        });
        
        if (!response || !response.data) {
          break;
        }
        
        const pagePackages = response.data || [];
        allPackages = [...allPackages, ...pagePackages];
        
        // Check if there are more pages
        const totalPages = response.meta?.totalPages || 1;
        hasMore = pagePackages.length === 100 && page < totalPages;
        page++;
      }
      
      // Filter out packages with invalid IDs before setting
      const validPackages = allPackages.filter((pkg) => pkg.id);
      setPackages(validPackages);
      
      // Find and auto-select current/active package (prefer exact packageId or matching router)
      const currentPkgId = (customerData.service as any).packageId ? String((customerData.service as any).packageId) : null;
      const customerSrvId = customerData.network?.serverId ? String(customerData.network.serverId) : null;
      let activePackage: NetworkPackage | null = null;
      if (currentPkgId && validPackages.length > 0) {
        activePackage = validPackages.find((pkg) => String(pkg.id) === currentPkgId) || null;
      }
      if (!activePackage && customerData.service.packageName && validPackages.length > 0) {
        activePackage =
          (customerSrvId
            ? validPackages.find(
                (pkg) => pkg.name === customerData.service.packageName && String(pkg.serverId || '') === customerSrvId
              )
            : null) ||
          validPackages.find(
            (pkg) => pkg.name === customerData.service.packageName
          ) ||
          null;
        
        // If exact match not found, try to match by price
        if (!activePackage && customerData.billing.planPrice) {
          activePackage = validPackages.find(
            (pkg) => pkg.price === customerData.billing.planPrice
          ) || null;
        }
      }
      
      // Auto-select active package if found
      if (activePackage && activePackage.id) {
        setRenewForm((prev) => ({
          ...prev,
          plan_id: activePackage!.id,
          plan_price: activePackage!.price || 0,
        }));
      }
    } catch (err: any) {
      console.error('Failed to load packages:', err);
      // Silently handle package loading errors - showError will be called if needed
      console.error('Failed to load packages:', err);
      setPackages([]); // Set empty array on error
    } finally {
      setIsLoadingPackages(false);
    }
  };

  // Get the active/running plan ID for highlighting
  const getActivePlanId = (list: NetworkPackage[] = packages): string | null => {
    if (!customerData) return null;
    const currentPkgId = (customerData.service as any).packageId ? String((customerData.service as any).packageId) : null;
    if (currentPkgId) {
      const byId = list.find((pkg) => String(pkg.id) === currentPkgId);
      if (byId) return String(byId.id);
    }
    if (!customerData.service.packageName) return null;
    const customerSrvId = customerData.network?.serverId ? String(customerData.network.serverId) : null;
    const activePackage =
      (customerSrvId
        ? list.find((pkg) => pkg.name === customerData.service.packageName && String(pkg.serverId || '') === customerSrvId)
        : null) ||
      list.find((pkg) => pkg.name === customerData.service.packageName);
    return activePackage?.id ? String(activePackage.id) : null;
  };

  const getBaseExpiryDate = (): Date => {
    const now = new Date();
    if (!customerData?.billing?.expiryDate) return now;
    const oldExpireDate = new Date(customerData.billing.expiryDate);
    return oldExpireDate.getTime() > now.getTime() ? oldExpireDate : now;
  };

  // Calculate new expiry date based on form inputs and tenant's expiryMode
  const calculateNewExpiryDate = (): string | null => {
    if (!customerData || !customerData.billing.expiryDate) return null;

    const baseDate = getBaseExpiryDate();
    let newExpireDate: Date;

    if (renewForm.billing_cycle === 'Monthly') {
      if (!renewForm.no_of_month || renewForm.no_of_month < 1) return null;
      newExpireDate = new Date(baseDate);
      if (expiryMode === 'calendar_month') {
        const origDay = baseDate.getDate();
        newExpireDate.setDate(1);
        newExpireDate.setMonth(newExpireDate.getMonth() + renewForm.no_of_month);
        const maxDay = new Date(newExpireDate.getFullYear(), newExpireDate.getMonth() + 1, 0).getDate();
        newExpireDate.setDate(Math.min(origDay, maxDay));
      } else {
        newExpireDate.setDate(newExpireDate.getDate() + renewForm.no_of_month * 30);
      }
    } else {
      // Day-based
      if (!renewForm.selected_days || renewForm.selected_days < 1) return null;
      newExpireDate = new Date(baseDate);
      newExpireDate.setDate(newExpireDate.getDate() + renewForm.selected_days);
    }

    return newExpireDate.toISOString();
  };

  // Check if customer belongs to a reseller/agent panel (and is not directly an admin's customer)
  const isResellerCustomer = Boolean(
    customerData?.customer?.isResellerCustomer ??
    customerData?.billing?.isResellerCustomer ??
    (
      customerData?.customer?.resellerId ||
      (['reseller', 'agent', 'dealer', 'sub_reseller'].includes(String(customerData?.billing?.connectedByRole || '').toLowerCase())) ||
      (['reseller', 'agent', 'dealer', 'sub_reseller'].includes(String(customerData?.customer?.ownerRole || '').toLowerCase()))
    )
  );

  const isCallerReseller = Boolean(
    ['reseller', 'agent', 'dealer', 'sub_reseller'].includes(String(user?.role_code || (user as any)?.role || '').toLowerCase())
  );

  const showRenewAsReseller = isResellerCustomer && !isCallerReseller;

  const connectedResellerName =
    customerData?.customer?.resellerName ||
    (customerData?.billing?.connectedByRole && ['reseller', 'agent', 'dealer', 'sub_reseller'].includes(String(customerData.billing.connectedByRole).toLowerCase()) ? customerData.billing.connectedBy : null) ||
    (customerData?.customer?.ownerRole && ['reseller', 'agent', 'dealer', 'sub_reseller'].includes(String(customerData.customer.ownerRole).toLowerCase()) ? customerData.customer.ownerName : null) ||
    'Reseller';

  const renewDaysInMonth = (() => {
    if (expiryMode !== 'calendar_month') return 30;
    const base = getBaseExpiryDate();
    return new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  })();

  const renewBillAmount =
    renewForm.billing_cycle === 'Monthly' && renewForm.no_of_month
      ? Math.round(renewForm.plan_price * renewForm.no_of_month)
      : renewForm.billing_cycle === 'Day-based' && renewForm.selected_days
      ? Math.round((renewForm.plan_price / renewDaysInMonth) * renewForm.selected_days)
      : 0;

  const handleRenew = async () => {
    if (!id || !customerData) return;

    // Validate form
    if (!renewForm.plan_id) {
      toast.error('Please select a plan');
      return;
    }

    if (renewForm.billing_cycle === 'Day-based' && !canPartialRenew) {
      toast.error('Partial (day-based) renewal is not permitted for your account. Please select Monthly renewal.');
      return;
    }

    if (renewForm.billing_cycle === 'Monthly' && (!renewForm.no_of_month || renewForm.no_of_month < 1)) {
      toast.error('Please enter number of months');
      return;
    }

    if (renewForm.billing_cycle === 'Day-based' && (!renewForm.selected_days || renewForm.selected_days < 1 || !allowedPartialDays.includes(renewForm.selected_days))) {
      toast.error('Please select an allowed day-based duration');
      return;
    }

    // Calculate values for success message
    const billAmount = String(renewBillAmount);
    
    const newExpiryDate = calculateNewExpiryDate();
    const formattedNewExpiry = newExpiryDate 
      ? new Date(newExpiryDate).toLocaleString('en-US', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        }).replace(',', '')
      : 'N/A';

    setIsRenewing(true);

    try {
      const hasCustomerBalance = (customerData.billing.balance ?? 0) !== 0;
      const payload = {
        customer_id: id,
        old_expire_date: customerData.billing.expiryDate || new Date().toISOString(),
        billing_cycle: renewForm.billing_cycle,
        no_of_month: renewForm.billing_cycle === 'Monthly' ? renewForm.no_of_month : undefined,
        selected_days: renewForm.billing_cycle === 'Day-based' ? renewForm.selected_days : undefined,
        plan_id: renewForm.plan_id,
        plan_price: renewForm.plan_price,
        bill_amount: Number(billAmount),
        send_sms: renewForm.send_sms,
        renew_as_reseller: showRenewAsReseller ? renewForm.renew_as_reseller : false,
        pay_from_customer_balance: hasCustomerBalance ? renewForm.pay_from_customer_balance : false,
        is_credit_due: renewForm.is_credit_due,
      };

      const response = await billingService.renewService(payload);
      
      if (response.success) {
        const creditNote = renewForm.is_credit_due ? ' [Credit Due]' : '';
        toast.success(`Service renewed successfully!${creditNote} New Expiry: ${formattedNewExpiry}, Bill: ৳${Number(billAmount).toLocaleString('en-BD', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`);
        setIsRenewModalOpen(false);
        // Reload customer data to show updated expiry
        loadCustomerDetail();
      }
    } catch (err: any) {
      console.error('Renewal failed:', err);
      console.error('Error details:', {
        message: err.message,
        response: err.response?.data,
        status: err.response?.status,
      });
      
      // Extract detailed error message
      let errorMessage = 'Failed to renew service. Please try again.';
      if (err.response?.data?.message) {
        errorMessage = err.response.data.message;
      } else if (err.message) {
        errorMessage = err.message;
      }
      
      toast.error(errorMessage);
    } finally {
      setIsRenewing(false);
    }
  };

  const loadReceivedByOptions = async () => {
    setIsLoadingReceivedBy(true);
    try {
      const list = await usersService.getReceivedByOptions();
      setReceivedByOptions(list);
      const currentUser = useAuthStore.getState().user;
      const defaultOpt = list.find((o) => String(o.userId) === String(currentUser?.user_id)) || list[0];
      if (defaultOpt && !cashReceivedForm.receivedByUserId) {
        setCashReceivedForm((prev) => ({
          ...prev,
          receivedByUserId: defaultOpt.userId,
          receivedByRole: defaultOpt.roleCode,
        }));
      }
    } catch {
      setReceivedByOptions([]);
    } finally {
      setIsLoadingReceivedBy(false);
    }
  };

  const handleRecordCashReceived = async () => {
    if (!id) return;
    const amount = parseFloat(cashReceivedForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }
    if (!cashReceivedForm.receivedByUserId?.trim()) {
      toast.error('Please select Received By');
      return;
    }
    setIsSubmittingCashReceived(true);
    try {
      await paymentsService.recordPayment({
        customerId: id,
        amount,
        paymentMethod: 'Cash',
        notes: cashReceivedForm.notes.trim() || undefined,
        receivedByUserId: cashReceivedForm.receivedByUserId,
        receivedByRole: cashReceivedForm.receivedByRole || undefined,
        sendSms: cashReceivedForm.sendSms,
      });
      toast.success(`Cash received: ৳${amount} recorded successfully`);
      setIsCashReceivedModalOpen(false);
      setCashReceivedForm({ amount: '', notes: '', receivedByUserId: '', receivedByRole: '', sendSms: true });
      loadCustomerDetail();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Failed to record cash received';
      toast.error(msg);
    } finally {
      setIsSubmittingCashReceived(false);
    }
  };

  const handleWalletTopupSubmit = async () => {
    if (!id) return;
    const amount = parseFloat(walletTopupForm.amount);
    if (!Number.isFinite(amount) || amount < 1) {
      toast.error('Please enter a valid top-up amount (min ৳1)');
      return;
    }
    setIsSubmittingWalletTopup(true);
    try {
      const res = await customersService.walletTopup(id, amount, walletTopupForm.notes.trim() || undefined);
      toast.success(res.message || `Customer wallet credited with ৳${amount}`);
      setIsWalletTopupModalOpen(false);
      setWalletTopupForm({ amount: '', notes: '' });
      loadCustomerDetail();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to add wallet balance';
      toast.error(msg);
    } finally {
      setIsSubmittingWalletTopup(false);
    }
  };

  const handleToggleCustomerAutoRenew = async () => {
    if (!id || !customerData) return;
    const current = customerData.billing.autoRenew !== false;
    setIsTogglingAutoRenew(true);
    try {
      const res = await customersService.toggleAutoRenew(id, !current);
      toast.success(res.message || (!current ? 'Auto-renew enabled' : 'Auto-renew disabled'));
      loadCustomerDetail();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to update auto-renew preference';
      toast.error(msg);
    } finally {
      setIsTogglingAutoRenew(false);
    }
  };

  const isLeft = customerData?.billing?.billingStatus === 'Left' || customerData?.customer?.status === 'terminated' || customerData?.customer?.status === 'cancelled';

  const handleMarkLeft = async () => {
    if (!id) return;
    if (isLeft) {
      toast.info('Customer is already marked as Left.');
      return;
    }
    const result = await Swal.fire({
      title: 'Mark as Left?',
      html: 'This will set <strong>Customer Status</strong> to Left, <strong>Billing Status</strong> to Left, show Expiry Date in yellow, and delete the PPPoE secret from MikroTik (if PPPoE).',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Yes, Mark Left',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#d97706',
      cancelButtonColor: '#64748b',
    });
    if (!result.isConfirmed) return;
    setIsMarkingLeft(true);
    try {
      await customersService.markLeft(id);
      toast.success('Customer marked as Left. PPPoE secret removed from MikroTik if applicable.');
      loadCustomerDetail();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Failed to mark customer as Left';
      toast.error(msg);
    } finally {
      setIsMarkingLeft(false);
    }
  };

  const handleActivate = async () => {
    if (!id) return;
    if (!isLeft) {
      toast.info('Customer is not Left.');
      return;
    }
    const swalResult = await Swal.fire({
      title: 'Activate Customer?',
      html: 'PPPoE secret will be re-created on MikroTik.<br/><strong>Expired billing</strong> → Expired_Profile<br/><strong>Active billing</strong> → package profile',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Yes, Activate',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#0d9488',
      cancelButtonColor: '#64748b',
    });
    if (!swalResult.isConfirmed) return;
    setIsActivating(true);
    try {
      const result = await customersService.activateFromLeft(id);
      toast.success(result.message);
      loadCustomerDetail();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Failed to activate customer';
      toast.error(msg);
    } finally {
      setIsActivating(false);
    }
  };

  const handlePing = async () => {
    if (!id) return;
    setIsPingModalOpen(true);
    setPingResult(null);
    setIsPingLoading(true);
    try {
      const result = await customersService.pingCustomer(id);
      setPingResult(result);
      if (!result.success && result.error) {
        toast.error(result.error);
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Ping failed';
      toast.error(msg);
      setPingResult({ success: false, lines: [], bandwidthLines: [], error: msg });
    } finally {
      setIsPingLoading(false);
    }
  };

  const loadRouterData = async () => {
    if (!id || !customerData) return;
    try {
      const response = await customersService.getCustomerRouter(id);
      if (response.data) {
        setRouterData({
          routerIp: response.data.routerIp || customerData?.network.ipAddress || '',
          routerModel: response.data.routerModel || '',
          routerPort: response.data.routerPort || '80',
          routerUsername: response.data.routerUsername || '',
          routerPassword: response.data.routerPassword || '',
        });
      } else {
        // Initialize with customer IP if no saved data
        setRouterData({
          routerIp: customerData?.network.ipAddress || '',
          routerModel: '',
          routerPort: '80',
          routerUsername: '',
          routerPassword: '',
        });
      }
    } catch (err: any) {
      // If API fails (e.g., table doesn't exist yet or network error), initialize with customer IP
      console.warn('Failed to load router data:', err);
      setRouterData({
        routerIp: customerData?.network.ipAddress || '',
        routerModel: '',
        routerPort: '80',
        routerUsername: '',
        routerPassword: '',
      });
    }
  };

  const loadAreas = async () => {
    try {
      if (cachedAreasEntry && Date.now() - cachedAreasEntry.at < DETAIL_PREFETCH_TTL_MS) {
        setAreas(cachedAreasEntry.data);
        return;
      }
      if (!inFlightAreasPromise) {
        inFlightAreasPromise = serviceAreaService
          .listAreas()
          .then((res) => {
            const list = res.data || [];
            cachedAreasEntry = { data: list, at: Date.now() };
            return list;
          })
          .finally(() => {
            inFlightAreasPromise = null;
          });
      }
      const list = await inFlightAreasPromise;
      setAreas(list);
    } catch (err) {
      console.error('Failed to load areas:', err);
    }
  };

  const loadCustomerDetail = async (skipLiveCheck = false) => {
    if (!id) return;
    setIsLoading(true);
    setError(null);

    try {
      let data: any;
      if (skipLiveCheck) {
        let inflight = inFlightDetailSkipLiveMap.get(id);
        if (!inflight) {
          inflight = customersService.getCustomerDetail(id, { skipLiveCheck: true }).finally(() => {
            inFlightDetailSkipLiveMap.delete(id);
          });
          inFlightDetailSkipLiveMap.set(id, inflight);
        }
        data = await inflight;
      } else {
        data = await customersService.getCustomerDetail(id, { skipLiveCheck: false });
      }
      // API may return { customer, service, network, billing, onu } or { success, data: { ... } }
      const detail =
        data && typeof data === 'object' && 'customer' in data
          ? data
          : (data as { data?: { customer?: unknown } })?.data;
      if (detail && typeof detail === 'object' && detail.customer) {
        setCustomerData(detail as CustomerDetailResponse['data']);
        setIsSuspended((detail as { network?: { isSuspended?: boolean } })?.network?.isSuspended ?? false);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load customer details.');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchRemoteRouterStatus = async (silent = true) => {
    if (!id || !pppoeRemoteRouter) return;
    try {
      const res = await customersService.getRemoteRouterStatus(id);
      setRemoteRouterState({
        active: Boolean(res?.active && res?.session),
        session: res?.session || null,
      });
    } catch (err: any) {
      if (!silent) {
        toast.error(err?.response?.data?.message || 'Unable to check remote router session.');
      }
    }
  };

  useEffect(() => {
    if (!isRouterModalOpen || !id || !pppoeRemoteRouter) return;
    void fetchRemoteRouterStatus(true);
    const intervalId = window.setInterval(() => {
      void fetchRemoteRouterStatus(true);
    }, 3000);
    return () => window.clearInterval(intervalId);
  }, [isRouterModalOpen, id, pppoeRemoteRouter]);

  const handleRequestRemoteRouter = async () => {
    if (!id || !pppoeRemoteRouter) return;
    setIsRemoteLoading(true);
    try {
      const res = await customersService.requestRemoteRouter(id);
      setRemoteRouterState({
        active: Boolean(res?.active && res?.session),
        session: res?.session || null,
      });
      setRemoteCodeInput('');
      toast.success('Request sent to customer Mobile App.');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to send remote router request.');
    } finally {
      setIsRemoteLoading(false);
    }
  };

  const handleVerifyRemoteRouter = async () => {
    if (!id || !pppoeRemoteRouter) return;
    const clean = remoteCodeInput.replace(/\D/g, '');
    if (clean.length !== 6) {
      toast.error('Please enter the 6-digit code from the customer app.');
      return;
    }
    setIsRemoteVerifying(true);
    try {
      const res = await customersService.verifyRemoteRouter(id, clean);
      setRemoteRouterState({
        active: Boolean(res?.active && res?.session),
        session: res?.session || null,
      });
      const relayUrl = res?.session?.relayUrl;
      if (relayUrl) {
        window.open(relayUrl, '_blank', 'noopener,noreferrer');
      }
      toast.success('6-digit code verified. Opening customer router...');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Verification failed.');
      void fetchRemoteRouterStatus(true);
    } finally {
      setIsRemoteVerifying(false);
    }
  };

  const handleCloseRemoteRouter = async () => {
    if (!id || !pppoeRemoteRouter) return;
    setIsRemoteLoading(true);
    try {
      await customersService.closeRemoteRouter(id);
      setRemoteRouterState({ active: false, session: null });
      setRemoteCodeInput('');
      toast.success('Remote router session ended.');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to close session.');
    } finally {
      setIsRemoteLoading(false);
    }
  };

  const handleSaveRouter = async () => {
    if (!canEditCustomer) {
      toast.error('Permission denied: You do not have permission to edit router settings');
      return;
    }
    if (!id || !routerData.routerIp) {
      toast.error('Router IP address is required');
      return;
    }
    setIsSavingRouter(true);
    try {
      await customersService.saveCustomerRouter(id, routerData);
      toast.success('Router details saved successfully.');
      setIsRouterModalOpen(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save router details.');
    } finally {
      setIsSavingRouter(false);
    }
  };

  const handleRouterLogin = () => {
    const rawHost = routerData.routerIp.trim();
    if (!rawHost) {
      toast.error('Please enter Router IP first.');
      return;
    }
    if (!/^[a-zA-Z0-9.-]+$/.test(rawHost)) {
      toast.error('Invalid Router host or IP address.');
      return;
    }
    const portNum = Number((routerData.routerPort || '80').trim());
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      toast.error('Invalid Router port.');
      return;
    }
    const url = portNum === 80 ? `http://${rawHost}` : `http://${rawHost}:${portNum}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleSendQuickSms = async () => {
    const targetPhone = smsPhone.trim() || customerData?.customer.mobileNumber || customerData?.customer.phone;
    if (!targetPhone) {
      toast.error('Recipient phone number is required');
      return;
    }
    if (!smsMessage.trim()) {
      toast.error('Please enter SMS message body');
      return;
    }

    setIsSendingSms(true);
    try {
      await smsService.send({
        toNumbers: [targetPhone],
        message: smsMessage.trim(),
      });
      toast.success(`SMS successfully dispatched to ${targetPhone}`);
      setIsSmsModalOpen(false);
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || 'Failed to send SMS');
    } finally {
      setIsSendingSms(false);
    }
  };

  const handleBindMac = async () => {
    if (!pppoeBindMac) {
      toast.error('Permission denied: You do not have permission to bind or unbind MAC addresses');
      return;
    }
    if (!id || !customerData) return;

    const hasCallerId = macBindingStatus
      ? macBindingStatus.hasCallerId
      : Boolean(customerData.network.macAddress);
    const isOnline = customerData.network.onlineStatus;

    if (hasCallerId) {
      // Unbind MAC
      const macAddr = macBindingStatus?.callerId || customerData.network.macAddress || '';
      const result = await Swal.fire({
        title: 'Unbind MAC?',
        html: `Are you sure you want to unbind the MAC address <strong>${escapeHtml(macAddr)}</strong>? This will remove the caller-id from the PPPoE secret.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#0d9488',
        cancelButtonColor: '#64748b',
        confirmButtonText: 'Yes, unbind',
      });
      if (!result.isConfirmed) return;
      try {
        const res: any = await customersService.bindMac(id);
        if (res && res.success === false) {
          throw new Error(res.message || 'Failed to unbind MAC address.');
        }
        setMacBindingStatus({ hasCallerId: false, callerId: null });
        await Swal.fire({ title: 'Done', text: 'MAC address unbound successfully from PPPoE secret.', icon: 'success', timer: 1000, showConfirmButton: false });
        void loadCustomerDetail(true);
      } catch (err: any) {
        const msg = err?.response?.data?.message ?? err?.message ?? 'Failed to unbind MAC address.';
        await Swal.fire({ title: 'Error', text: msg, icon: 'error' });
      }
    } else {
      // Bind MAC from active session
      if (!isOnline) {
        await Swal.fire({
          title: 'Customer offline',
          text: 'Customer must be online to bind MAC address. Please wait for the customer to connect.',
          icon: 'info',
        });
        return;
      }

      const activeMac = customerData.network.activeMacAddress;
      if (!activeMac || activeMac.trim() === '') {
        await Swal.fire({
          title: 'No active MAC',
          text: 'No active MAC address found. Customer must be online with an active session to bind MAC.',
          icon: 'info',
        });
        return;
      }

      const result = await Swal.fire({
        title: 'Bind MAC?',
        html: `Bind MAC address <strong>${escapeHtml(activeMac)}</strong> from active PPPoE session to this customer's secret?`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonColor: '#0d9488',
        cancelButtonColor: '#64748b',
        confirmButtonText: 'Yes, bind',
      });
      if (!result.isConfirmed) return;
      try {
        const res: any = await customersService.bindMac(id);
        if (res && res.success === false) {
          throw new Error(res.message || 'Failed to bind MAC address.');
        }
        setMacBindingStatus({ hasCallerId: true, callerId: activeMac });
        await Swal.fire({ title: 'Done', text: `MAC address "${activeMac}" bound successfully to PPPoE secret.`, icon: 'success', timer: 1000, showConfirmButton: false });
        void loadCustomerDetail(true);
      } catch (err: any) {
        const msg = err?.response?.data?.message ?? err?.message ?? 'Failed to bind MAC address.';
        await Swal.fire({ title: 'Error', text: msg, icon: 'error' });
      }
    }
  };

  const handleSync = async () => {
    if (!id || !customerData) return;

    setIsSyncing(true);
    try {
      const response = await customersService.syncSession(id);
      if (response.success) {
        const d = response.data;
        if (d) {
          setSyncResult({
            username: d.username,
            mikrotikDetailLines: d.mikrotikDetailLines,
            message: d.message,
            secretExists: d.secretExists,
          });
          if (d.macBindingStatus) {
            setMacBindingStatus({
              hasCallerId: Boolean(d.macBindingStatus.hasCallerId),
              callerId: d.macBindingStatus.callerId || null,
            });
          }
        }
        await loadCustomerDetail(true);
      } else {
        setSyncResult({ error: response.message || 'Sync failed.' });
      }
    } catch (err: any) {
      setSyncResult({ error: err?.message || 'Failed to sync session data.' });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRefreshOnu = async (silent = false) => {
    if (!id || isRefreshingOnu) return;
    setIsRefreshingOnu(true);
    try {
      const response = await customersService.refreshOnu(id);
      if (response.success && response.onu) {
        setCustomerData((prev) => (prev ? { ...prev, onu: response.onu } : prev));
        if (!silent) {
          toast.success(response.message || 'Live optical terminal status updated');
        }
      } else if (!silent) {
        toast.error(response.message || 'Unable to refresh optical terminal status');
      }
    } catch (err: any) {
      if (!silent) {
        toast.error(err?.response?.data?.message || err?.message || 'Unable to refresh optical terminal status');
      }
    } finally {
      setIsRefreshingOnu(false);
    }
  };

  // Auto-reconcile stale OFFLINE ONU cache once when customer PPPoE session is already online
  useEffect(() => {
    if (!id || !customerData) return;
    const isOnlineSession = Boolean(customerData.network?.onlineStatus);
    const onuStatus = (customerData.onu?.status || '').toLowerCase();
    if (isOnlineSession && onuStatus === 'offline' && customerData.onu?.olt && autoOnuCheckedRef.current !== id) {
      autoOnuCheckedRef.current = id;
      void handleRefreshOnu(true);
    }
  }, [id, customerData?.network?.onlineStatus, customerData?.onu?.status, customerData?.onu?.olt]);

  const handleProvisionToRouter = async () => {
    if (!id || !customerData) return;
    if (!pppoeCreate) {
      toast.error('Permission denied: You do not have permission to create PPPoE secrets');
      return;
    }
    setIsProvisioning(true);
    try {
      const response = await customersService.provisionToMikrotik(id);
      if (response.success) {
        toast.success(response.message || 'Secret provisioned successfully to MikroTik router');
        const d = response.data;
        if (d) {
          setSyncResult({
            username: d.username,
            mikrotikDetailLines: d.mikrotikDetailLines,
            message: response.message,
            secretExists: d.secretExists,
          });
          if (d.macBindingStatus) {
            setMacBindingStatus({
              hasCallerId: Boolean(d.macBindingStatus.hasCallerId),
              callerId: d.macBindingStatus.callerId || null,
            });
          }
        }
        await loadCustomerDetail(true);
      } else {
        toast.error(response.message || 'Failed to provision secret to router');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Provisioning failed');
    } finally {
      setIsProvisioning(false);
    }
  };

  const confirmDisconnectSession = async () => {
    if (!pppoeDisconnect) {
      toast.error('Permission denied: You do not have permission to disconnect active sessions');
      return;
    }
    if (!id || !customerData) return;

    setIsDisconnecting(true);
    try {
      const response = await customersService.disconnectSession(id);
      if (response.success) {
        toast.success(response.message || 'Session disconnected successfully.');
        setIsDisconnectModalOpen(false);
        // Reload customer data to show updated status (router already updated by disconnect)
        await loadCustomerDetail(true);
      } else {
        toast.error(response.message || 'Failed to disconnect session.');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to disconnect session.');
    } finally {
      setIsDisconnecting(false);
    }
  };

  const handleSuspendRestore = async () => {
    if (!id || !customerData) return;

    if (customerData.network.protocolType !== 'pppoe') {
      toast.error('Suspend/Restore is only available for PPPoE customers.');
      return;
    }

    setIsSuspending(true);
    try {
      const response = await customersService.toggleSuspendRestore(id);
      if (response.success) {
        toast.success(response.message);
        const suspended = response.action === 'suspended';
        // Update suspended state and button text (Restore / Suspend)
        setIsSuspended(suspended);
        // Optimistically update billing status and account status so UI shows "Suspended" and badge immediately
        setCustomerData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            billing: {
              ...prev.billing,
              billingStatus: suspended ? 'Suspended' : 'Paid',
              accountStatus: suspended ? 'suspended' : 'active',
            },
            network: {
              ...prev.network,
              isSuspended: suspended,
            },
          };
        });
        // Reload customer data to stay in sync with server (router already updated by toggle)
        await loadCustomerDetail(true);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || 'Failed to suspend/restore customer.');
    } finally {
      setIsSuspending(false);
    }
  };


  const handleAddArea = async () => {
    if (!newAreaName.trim()) return;
    setIsCreatingArea(true);
    try {
      await serviceAreaService.createArea({ name: newAreaName.trim() });
      setNewAreaName('');
      setIsAddAreaModalOpen(false);
      await loadAreas();
      toast.success('Service area created successfully.');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to create area.');
    } finally {
      setIsCreatingArea(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-br from-sky-50 via-teal-50/30 to-cyan-50 dark:from-slate-900 dark:via-sky-950/30 dark:to-slate-900 p-2 sm:p-4">
        <div className="w-full max-w-7xl mx-auto space-y-3 sm:space-y-4">
          {/* Skeleton header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-lg bg-slate-200 dark:bg-slate-700 animate-pulse" />
              <div className="h-5 w-48 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
            </div>
            <div className="h-8 w-20 rounded-lg bg-slate-200 dark:bg-slate-700 animate-pulse" />
          </div>
          {/* Skeleton cards - match real layout */}
          <div className="grid grid-cols-12 gap-3 sm:gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="col-span-12 md:col-span-6 lg:col-span-4 rounded-xl sm:rounded-2xl bg-white/80 dark:bg-slate-800/80 border border-sky-200/60 dark:border-slate-600/80 p-3 sm:p-5">
                <div className="h-5 w-32 rounded bg-slate-200 dark:bg-slate-700 animate-pulse mb-4" />
                <div className="space-y-3">
                  {[1, 2, 3, 4, 5].map((j) => (
                    <div key={j} className="flex justify-between gap-2">
                      <div className="h-4 flex-1 max-w-[40%] rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                      <div className="h-4 flex-1 max-w-[50%] rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                    </div>
                  ))}
                </div>
                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-600 grid grid-cols-3 gap-1 sm:gap-2">
                  {[1, 2, 3].map((k) => (
                    <div key={k} className="h-9 rounded-lg bg-slate-200 dark:bg-slate-700 animate-pulse" />
                  ))}
                </div>
              </div>
            ))}
          </div>
          {/* Spinner + status message */}
          <div className="flex flex-col items-center justify-center gap-3 py-4">
            <div
              className="w-10 h-10 rounded-full border-2 border-sky-200 dark:border-slate-600 border-t-sky-600 dark:border-t-teal-400 animate-spin"
              aria-hidden
            />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-400">Loading customer details…</p>
            {slowLoad && (
              <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">Taking longer than usual. Please wait…</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (error || !customerData || !customerData.customer) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-br from-sky-50 via-teal-50/30 to-cyan-50 dark:from-slate-900 dark:via-sky-950/30 dark:to-slate-900 p-4">
        <div className="w-full max-w-7xl mx-auto space-y-4">
          <button
            onClick={() => navigateBack(navigate, '/dashboard/customers')}
            className="flex items-center gap-2 px-4 py-2.5 text-slate-700 dark:text-slate-300 hover:text-sky-600 dark:hover:text-teal-400 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm rounded-xl border border-sky-200/60 dark:border-slate-600 shadow-sm hover:shadow-lg hover:scale-[1.02] transition-all duration-300 font-medium"
          >
            <ArrowLeftIcon className="w-5 h-5" />
            Back
          </button>
          <div className="rounded-2xl bg-red-50/80 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-4 shadow-sm">
            <p className="text-sm font-semibold text-red-800 dark:text-red-300">{error || 'Customer not found'}</p>
          </div>
        </div>
      </div>
    );
  }

  const customer = customerData?.customer || ({} as any);
  const service = customerData?.service || ({} as any);
  const network = customerData?.network || ({} as any);
  const billing = customerData?.billing || ({} as any);
  const onu = customerData?.onu || ({} as any);
  const displayId = formatCustomerIdDisplay(customer?.customerCode ?? '');
  const tenantId = (customer as any)?.tenantId || (useAuthStore.getState().user?.tenant_id) || null;

  const sharedViewProps: CustomerViewProps = {
    id: id || '',
    customerData,
    displayId,
    isSuspended,
    isLeft,
    isSuspending,
    isMarkingLeft,
    isActivating,
    isPingLoading,
    isSyncing,
    isRefreshingOnu,
    isDisconnecting,
    copiedMac,
    macBindingStatus,
    currentTemplate,
    onTemplateChange: (tpl) => {
      setCurrentTemplate(tpl);
      setCustomerViewTemplate(tpl, tenantId);
      toast.success(`Switched to ${tpl === 'modern' ? 'Modern Pro' : 'Classic'} design layout`);
    },
    onBack: () => navigateBack(navigate, '/dashboard/customers'),
    onEdit: () => {
      if (!canEditCustomer && !pppoeChangeUsername) {
        toast.error('Permission denied: You do not have permission to edit customer details');
        return;
      }
      navigate(`/dashboard/customers/edit/${id}`);
    },
    onSms: () => {
      if (!isSmsEnabled) {
        toast.error('SMS module is disabled for this ISP');
        return;
      }
      if (!canSendSms) {
        toast.error('Permission denied: You do not have permission to send SMS');
        return;
      }
      const phone = customerData?.customer.phone || customerData?.customer.mobileNumber || '';
      setSmsPhone(phone);
      if (!smsMessage) {
        setSmsMessage(`Dear ${customerData?.customer.fullName || 'Customer'}, your monthly internet bill is due. Please pay to ensure continuous high-speed service. Thank you, Mugdho.`);
      }
      setIsSmsModalOpen(true);
    },
    onLogs: (tab?: string) => navigate(`/dashboard/customers/logs/${id}${tab ? `?tab=${tab}` : ''}`),
    onCash: () => {
      if (!canCollectPayment) {
        toast.error('Permission denied: You do not have permission to collect payments');
        return;
      }
      setCashReceivedForm({ amount: '', notes: '', receivedByUserId: '', receivedByRole: '', sendSms: true });
      setIsCashReceivedModalOpen(true);
    },
    onRenew: () => {
      if (!canRecharge) {
        toast.error('Permission denied: You do not have permission to recharge customer subscriptions');
        return;
      }
      setIsRenewModalOpen(true);
    },
    onWalletTopup: () => {
      if (!canCollectPayment && !canRecharge) {
        toast.error('Permission denied: You do not have permission to top up customer wallet');
        return;
      }
      setWalletTopupForm({ amount: '', notes: '' });
      setIsWalletTopupModalOpen(true);
    },
    onToggleAutoRenew: handleToggleCustomerAutoRenew,
    isTogglingAutoRenew,
    onMigrate: () => {
      if (!canChangePackage) {
        toast.error('Permission denied: You do not have permission to change customer package');
        return;
      }
      setIsChangePackageModalOpen(true);
    },
    onSuspendRestore: handleSuspendRestore,
    onMarkLeftActivate: () => {
      if (!canDeleteCustomer) {
        toast.error('Permission denied: You do not have permission to cancel or mark customer left');
        return;
      }
      isLeft ? handleActivate() : handleMarkLeft();
    },
    onInvoices: () => {
      if (!canViewInvoice) {
        toast.error('Permission denied: You do not have permission to view invoices');
        return;
      }
      navigate(`/dashboard/customers/view/${id}/invoices`);
    },
    onPrintSticker: () => setIsStickerModalOpen(true),
    onCopyPaymentLink: () => {
      const code = customerData?.customer?.customerCode || displayId || id || '';
      const payUrl = getPayPortalUrl(`/?q=${encodeURIComponent(code)}`);
      navigator.clipboard.writeText(payUrl);
      toast.success('Payment link copied to clipboard!');
    },
    onLiveTraffic: () => {
      if (customerData && customerData.network.username && customerData.network.serverName) {
        const sId = (customerData.network as any).serverId || (customerData.network as any).networkDeviceId || '';
        navigate(`/dashboard/network/monitoring/live-traffic?username=${encodeURIComponent(customerData.network.username)}&serverName=${encodeURIComponent(customerData.network.serverName)}&serverId=${encodeURIComponent(sId)}&user_id=${id}`);
      } else {
        toast.error('User traffic monitoring requires username and server information');
      }
    },
    onBindMac: handleBindMac,
    onRouterLoginOpen: () => {
      setRouterData((prev) => ({ ...prev, routerIp: customerData?.network?.ipAddress ?? prev.routerIp ?? '' }));
      setIsRouterModalOpen(true);
      void loadRouterData();
    },
    onPing: handlePing,
    onSync: (e?: any) => {
      if (e?.preventDefault) e.preventDefault();
      setIsSyncModalOpen(true);
      setSyncResult(null);
      handleSync();
    },
    onRefreshOnu: () => {
      void handleRefreshOnu(false);
    },
    onDisconnectOpen: () => {
      if (!pppoeDisconnect) {
        toast.error('Permission denied: You do not have permission to disconnect active sessions');
        return;
      }
      setIsDisconnectModalOpen(true);
    },
    onCopy: handleCopy,
    formatCurrencyBDT,
    formatDate,
    formatDateTime,
    formatUptime,
    formatTraffic,
    getAccountStatusBadgeClass,
    getBillingStatusBadgeClass,
    hideCustomerPassword,
    canCollectPayment,
    canRecharge,
    canChangePackage,
    canDeleteCustomer,
    canViewInvoice,
    canSendSms: canSendSms && isSmsEnabled,
    pppoeDisconnect,
    pppoeBindMac,
    pppoeRemoteRouter,
  };

  return (
    <>
      {currentTemplate === 'classic' ? (
        <ClassicCustomerView {...sharedViewProps} />
      ) : (
        <ModernCustomerView {...sharedViewProps} />
      )}

      {/* Router Login & Remote Access Modal */}
      {isRouterModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[100] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6"
          onClick={() => !isSavingRouter && setIsRouterModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[94dvh] sm:max-h-[92dvh] overflow-hidden min-w-0"
          >
            {/* Clean Flat Header */}
            <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-4 sm:px-5 py-2.5 sm:py-3.5 flex items-center justify-between gap-2 z-10 rounded-t-3xl sm:rounded-t-2xl">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg shrink-0">
                  <Router className="w-5 h-5" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                  Customer Router Details
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsRouterModalOpen(false)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors p-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Compact Body */}
            <div className="flex-1 min-h-0 min-w-0 overflow-y-auto p-3 sm:p-4 space-y-2.5 sm:space-y-3 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              {/* 1. Compact Customer App Remote Access Card */}
              {pppoeRemoteRouter && (
                <div className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 sm:p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 min-w-0 truncate">
                      <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">Via Customer App (6-Digit Code)</span>
                    </span>
                    {(() => {
                      const s = remoteRouterState.session;
                      if (!remoteRouterState.active || !s) {
                        return (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300 shrink-0">
                            Ready
                          </span>
                        );
                      }
                      if (s.status === 'verified') {
                        return (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                            {s.tunnelConnected ? 'Live' : 'Verified'}
                          </span>
                        );
                      }
                      if (s.status === 'approved' || s.status === 'connected') {
                        return (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-300 shrink-0">
                            Connected
                          </span>
                        );
                      }
                      return (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                          Waiting
                        </span>
                      );
                    })()}
                  </div>

                  {(!remoteRouterState.active || remoteRouterState.session?.status !== 'verified') && (
                    <div className="space-y-2">
                      {(!remoteRouterState.active || !remoteRouterState.session) && (
                        <button
                          type="button"
                          onClick={handleRequestRemoteRouter}
                          disabled={isRemoteLoading}
                          className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
                        >
                          <Wifi className="w-3.5 h-3.5" />
                          <span>{isRemoteLoading ? 'Sending...' : 'Request Remote Access'}</span>
                        </button>
                      )}

                      {remoteRouterState.active && remoteRouterState.session?.status === 'requested' && (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/40 text-[11px] text-amber-800 dark:text-amber-200">
                          <span className="truncate">Waiting customer approval in App...</span>
                          <button
                            type="button"
                            onClick={handleCloseRemoteRouter}
                            disabled={isRemoteLoading}
                            className="text-rose-600 dark:text-rose-400 font-semibold hover:underline shrink-0"
                          >
                            Cancel
                          </button>
                        </div>
                      )}

                      {remoteRouterState.active &&
                        (remoteRouterState.session?.status === 'approved' ||
                          remoteRouterState.session?.status === 'connected') && (
                          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/40 text-[11px] text-blue-800 dark:text-blue-200">
                            <span className="font-mono truncate">
                              Gateway: {remoteRouterState.session.routerIp || 'Detected'}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Clock className="w-3 h-3" />
                                {Math.floor((remoteRouterState.session.remainingSeconds || 0) / 60)}m
                              </span>
                              <button
                                type="button"
                                onClick={handleCloseRemoteRouter}
                                className="text-rose-600 dark:text-rose-400 font-semibold hover:underline"
                              >
                                End
                              </button>
                            </div>
                          </div>
                        )}

                      {/* Compact Manual 6-Digit PIN Row */}
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={remoteCodeInput}
                          onChange={(e) => setRemoteCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && remoteCodeInput.length === 6 && !isRemoteVerifying) {
                              e.preventDefault();
                              void handleVerifyRemoteRouter();
                            }
                          }}
                          placeholder="6-digit code"
                          className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm font-mono font-bold tracking-[0.2em] text-center text-slate-900 dark:text-slate-100 placeholder:text-xs placeholder:tracking-normal placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                        <button
                          type="button"
                          onClick={handleVerifyRemoteRouter}
                          disabled={isRemoteVerifying || remoteCodeInput.length !== 6}
                          className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 shrink-0"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{isRemoteVerifying ? 'Checking...' : 'Connect'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {remoteRouterState.active && remoteRouterState.session?.status === 'verified' && (() => {
                    const sess = remoteRouterState.session;
                    const totalBytes = (sess.bytesIn || 0) + (sess.bytesOut || 0);
                    const dataText =
                      totalBytes >= 1024 * 1024
                        ? `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`
                        : `${(totalBytes / 1024).toFixed(1)} KB`;
                    const reqs = sess.requestsCount || 0;
                    return (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-300 flex-1 min-w-0 truncate">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              sess.tunnelConnected
                                ? 'bg-emerald-500 animate-pulse'
                                : 'bg-amber-500'
                            }`}
                          />
                          <span className="truncate">
                            {sess.routerIp || ''} · {reqs} req · {dataText} ({Math.floor((sess.remainingSeconds || 0) / 60)}m left)
                          </span>
                        </span>
                        {sess.relayUrl && (
                          <button
                            type="button"
                            onClick={() => window.open(sess.relayUrl, '_blank', 'noopener,noreferrer')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Open Router</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleCloseRemoteRouter}
                          disabled={isRemoteLoading}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                        >
                          End
                        </button>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* 2. Compact Saved Router Details / Direct WAN Card */}
              <div className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 sm:p-3 space-y-2">
                <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-slate-700/80 pb-1.5">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Saved Router / Direct WAN</span>
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="min-w-0">
                    <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Router IP
                    </label>
                    <input
                      type="text"
                      value={routerData.routerIp}
                      readOnly
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 cursor-not-allowed font-mono text-base sm:text-xs"
                      placeholder="Auto IP"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Port
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={routerData.routerPort}
                      onChange={(e) => setRouterData({ ...routerData, routerPort: e.target.value })}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 text-base sm:text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      placeholder="80"
                    />
                  </div>

                  <div className="col-span-2 min-w-0">
                    <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Router Model
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
                        <Cpu className="w-3.5 h-3.5" />
                      </span>
                      <input
                        type="text"
                        value={routerData.routerModel}
                        onChange={(e) => setRouterData({ ...routerData, routerModel: e.target.value })}
                        className="w-full min-h-[38px] pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        placeholder="TP-Link / Tenda / MikroTik"
                      />
                    </div>
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Username
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
                        <LucideUser className="w-3.5 h-3.5" />
                      </span>
                      <input
                        type="text"
                        value={routerData.routerUsername}
                        onChange={(e) => setRouterData({ ...routerData, routerUsername: e.target.value })}
                        className="w-full min-h-[38px] pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        placeholder="admin"
                      />
                    </div>
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
                        <KeyRound className="w-3.5 h-3.5" />
                      </span>
                      <input
                        type={showRouterPassword ? 'text' : 'password'}
                        value={routerData.routerPassword}
                        onChange={(e) => setRouterData({ ...routerData, routerPassword: e.target.value })}
                        className="w-full min-h-[38px] pl-8 pr-8 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        placeholder="••••••"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRouterPassword((prev) => !prev)}
                        aria-label={showRouterPassword ? 'Hide router password' : 'Show router password'}
                        className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showRouterPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className={`shrink-0 grid ${canEditCustomer ? 'grid-cols-3' : 'grid-cols-2'} sm:flex sm:flex-row sm:justify-end gap-2 px-3 sm:px-5 py-2.5 sm:py-3.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800`}>
              <button
                type="button"
                onClick={() => setIsRouterModalOpen(false)}
                disabled={isSavingRouter}
                className="min-h-[40px] px-2.5 sm:px-4 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 text-xs sm:text-sm whitespace-nowrap"
              >
                Close
              </button>

              <button
                type="button"
                onClick={handleRouterLogin}
                disabled={isSavingRouter || !routerData.routerIp || !routerData.routerPort}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>WAN Login</span>
              </button>

              {canEditCustomer && (
                <button
                  type="button"
                  onClick={handleSaveRouter}
                  disabled={isSavingRouter || !routerData.routerIp}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {isSavingRouter ? (
                    <>
                      <span className="w-3.5 h-3.5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5 shrink-0" />
                      <span>Save</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Add Area Modal */}
      {isAddAreaModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="rounded-2xl bg-white dark:bg-slate-800 shadow-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto border border-sky-200/80 dark:border-slate-600">
            <div className="p-4 border-b border-sky-200/60 dark:border-slate-600 flex justify-between items-center bg-sky-50/80 dark:bg-sky-900/20 rounded-t-2xl">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-sky-100 dark:bg-sky-900/40">
                  <MapPinIcon className="w-5 h-5 text-sky-600 dark:text-teal-400" />
                </span>
                Add Area
              </h3>
              <button
                onClick={() => {
                  setIsAddAreaModalOpen(false);
                  setNewAreaName('');
                }}
                className="p-2 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
              >
                <XMarkIcon className="w-5 h-5 text-gray-600 dark:text-gray-400" />
              </button>
            </div>
            
            <div className="p-6">
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Area Name:</label>
                <input
                  type="text"
                  value={newAreaName}
                  onChange={(e) => setNewAreaName(e.target.value)}
                  onKeyPress={(e) => {
                    if (e.key === 'Enter' && newAreaName.trim()) {
                      handleAddArea();
                    }
                  }}
                  className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-sky-500 focus:border-sky-500 dark:focus:border-teal-500 transition-all"
                  placeholder="Enter area name"
                  autoFocus
                />
              </div>
              
              <div className="mb-4">
                <p className="text-xs text-sky-600 dark:text-teal-400">
                  To edit or delete area,{' '}
                  <a 
                    href="/dashboard/service-area/areas" 
                    className="text-sky-600 dark:text-teal-400 hover:underline font-medium"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/dashboard/service-area/areas');
                    }}
                  >
                    click here
                  </a>
                </p>
              </div>
            </div>

            <div className="p-4 border-t border-sky-200/60 dark:border-slate-600 flex justify-end gap-3 bg-slate-50/80 dark:bg-slate-900/50 rounded-b-2xl">
              <button
                onClick={() => {
                  setIsAddAreaModalOpen(false);
                  setNewAreaName('');
                }}
                className="px-4 py-2.5 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-600 transition-all font-medium"
                disabled={isCreatingArea}
              >
                Close
              </button>
              <button
                onClick={handleAddArea}
                disabled={isCreatingArea || !newAreaName.trim()}
                className="px-4 py-2.5 bg-sky-500 hover:bg-sky-600 dark:bg-teal-600 dark:hover:bg-teal-500 text-white rounded-xl font-semibold transition-all duration-300 hover:scale-105 hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isCreatingArea ? 'Adding...' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ping Modal - sky/teal modern UI */}
      {isPingModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="rounded-2xl bg-white/95 dark:bg-slate-800/95 backdrop-blur-lg shadow-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto border border-sky-200/80 dark:border-slate-600">
            <div className="bg-gradient-to-r from-sky-500 to-teal-600 dark:from-sky-600 dark:to-teal-700 px-5 py-4 flex justify-between items-center">
              <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                <span className="p-1.5 bg-white/20 rounded-lg">
                  <SignalIcon className="w-5 h-5 text-white" />
                </span>
                Ping from MikroTik
              </h3>
              <button
                onClick={() => { setIsPingModalOpen(false); setPingResult(null); }}
                disabled={isPingLoading}
                className="p-2 hover:bg-white/20 rounded-lg transition-all disabled:opacity-50"
              >
                <XMarkIcon className="w-5 h-5 text-white" />
              </button>
            </div>
            <div className="p-5 sm:p-6 min-h-[200px]">
              {isPingLoading ? (
                <div className="flex flex-col items-center justify-center py-12 gap-4">
                  <div className="w-10 h-10 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
                  <p className="text-sky-600 dark:text-teal-400 font-medium">Pinging from router...</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">This may take a few seconds</p>
                </div>
              ) : pingResult ? (
                <div className="space-y-4">
                  {!pingResult.success && pingResult.error && (
                    <div className="rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
                      {pingResult.error}
                    </div>
                  )}
                  {pingResult.lines.length > 0 && (
                    <div className="rounded-xl bg-sky-50 dark:bg-sky-900/20 border border-sky-200/60 dark:border-slate-600 p-4">
                      <div className="font-mono text-sm text-slate-800 dark:text-slate-200 space-y-1 break-all">
                        {pingResult.lines.map((line, i) => (
                          <div key={i} className="text-sky-800 dark:text-teal-200">{line}</div>
                        ))}
                      </div>
                    </div>
                  )}
                  {pingResult.bandwidthLines && pingResult.bandwidthLines.length > 0 && (
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-600 p-4">
                      <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Current BW Use (mbps)</h4>
                      <div className="font-mono text-sm text-slate-700 dark:text-slate-300 space-y-1">
                        {pingResult.bandwidthLines.map((line, i) => (
                          <div key={i}>{line}</div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-8 text-center text-slate-500 dark:text-slate-400 text-sm">No result yet.</div>
              )}
            </div>
            {!isPingLoading && pingResult && (
              <div className="px-5 py-3 border-t border-sky-200/60 dark:border-slate-600 bg-sky-50/50 dark:bg-slate-900/30 rounded-b-2xl flex justify-end">
                <button
                  onClick={() => { setIsPingModalOpen(false); setPingResult(null); }}
                  className="px-4 py-2.5 bg-sky-500 hover:bg-sky-600 dark:bg-teal-600 dark:hover:bg-teal-500 text-white rounded-xl font-semibold text-sm transition-all"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sync Modal - sky/teal */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="rounded-2xl bg-white/95 dark:bg-slate-800/95 backdrop-blur-lg shadow-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto border border-sky-200/80 dark:border-slate-600">
            <div className="bg-gradient-to-r from-sky-500 to-teal-600 dark:from-sky-600 dark:to-teal-700 px-5 py-4 flex justify-between items-center">
              <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                <span className="p-1.5 bg-white/20 rounded-lg">
                  <ArrowPathIcon className="w-5 h-5 text-white" />
                </span>
                Sync with MikroTik
              </h3>
              <button
                onClick={() => { setIsSyncModalOpen(false); setSyncResult(null); }}
                disabled={isSyncing}
                className="p-2 hover:bg-white/20 rounded-lg transition-all disabled:opacity-50"
              >
                <XMarkIcon className="w-5 h-5 text-white" />
              </button>
            </div>
            <div className="p-5 sm:p-6 min-h-[200px]">
              {isSyncing ? (
                <div className="flex flex-col items-center justify-center py-12 gap-4">
                  <div className="w-10 h-10 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
                  <p className="text-sky-600 dark:text-teal-400 font-medium">Syncing with router...</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Verifying PPPoE secret</p>
                </div>
              ) : syncResult?.error ? (
                <div className="rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
                  {syncResult.error}
                </div>
              ) : syncResult ? (
                <div className="space-y-4">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    User detail in MikroTik: <span className="font-mono text-sky-600 dark:text-teal-400">{syncResult.username ?? '—'}</span>
                  </p>
                  {syncResult.mikrotikDetailLines && syncResult.mikrotikDetailLines.length > 0 && (
                    <div className="rounded-xl bg-sky-50 dark:bg-sky-900/20 border border-sky-200/60 dark:border-slate-600 p-4">
                      <div className="font-mono text-sm text-slate-800 dark:text-slate-200 space-y-1">
                        {syncResult.mikrotikDetailLines.map((line, i) => (
                          <div key={i} className="text-sky-800 dark:text-teal-200">{line}</div>
                        ))}
                      </div>
                    </div>
                  )}
                  {syncResult.username && syncResult.message && (
                    <p className="font-mono text-sm text-emerald-600 dark:text-emerald-400 font-medium">
                      {syncResult.username}: {syncResult.message}
                    </p>
                  )}
                </div>
              ) : (
                <div className="py-8 text-center text-slate-500 dark:text-slate-400 text-sm">No result yet.</div>
              )}
            </div>
            {!isSyncing && syncResult && (
              <div className="px-5 py-3 border-t border-sky-200/60 dark:border-slate-600 bg-sky-50/50 dark:bg-slate-900/30 rounded-b-2xl flex justify-between items-center gap-2">
                {syncResult.secretExists === false && pppoeCreate ? (
                  <button
                    type="button"
                    onClick={handleProvisionToRouter}
                    disabled={isProvisioning}
                    className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-xs sm:text-sm shadow-md transition-all disabled:opacity-50"
                  >
                    {isProvisioning ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Provisioning to MikroTik...</span>
                      </>
                    ) : (
                      <>
                        <PlusIcon className="w-4 h-4" />
                        <span>Provision to MikroTik</span>
                      </>
                    )}
                  </button>
                ) : (
                  <div />
                )}
                <button
                  type="button"
                  onClick={() => { setIsSyncModalOpen(false); setSyncResult(null); }}
                  className="px-4 py-2 bg-sky-500 hover:bg-sky-600 dark:bg-teal-600 dark:hover:bg-teal-500 text-white rounded-xl font-semibold text-xs sm:text-sm transition-all"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Disconnect PPPoE Session Modal */}
      {isDisconnectModalOpen && customerData && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="rounded-2xl bg-white/95 dark:bg-slate-800/95 backdrop-blur-lg shadow-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto border border-red-200/80 dark:border-red-900/50">
            <div className="bg-gradient-to-r from-red-600 to-rose-600 px-5 py-4 flex justify-between items-center text-white">
              <h3 className="text-lg font-bold flex items-center gap-2">
                <span className="p-1.5 bg-white/20 rounded-lg">
                  <XMarkIcon className="w-5 h-5 text-white" />
                </span>
                Disconnect PPPoE Session
              </h3>
              <button
                type="button"
                onClick={() => setIsDisconnectModalOpen(false)}
                disabled={isDisconnecting}
                className="p-1.5 hover:bg-white/20 rounded-lg transition-all disabled:opacity-50"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 p-3.5 text-xs sm:text-sm text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                <ExclamationTriangleIcon className="w-5 h-5 flex-shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                <div>
                  <p className="font-semibold text-sm">Force Disconnect from MikroTik</p>
                  <p className="mt-1 text-amber-700 dark:text-amber-300/90 leading-relaxed text-xs sm:text-sm">
                    This will forcibly terminate the active PPPoE session directly on MikroTik router <strong>{customerData.network.serverName || 'Core Router'}</strong>. The client router will drop offline immediately.
                  </p>
                </div>
              </div>

              {/* Session Overview Table */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700/80 p-3.5 space-y-2 text-xs sm:text-sm">
                <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Customer:</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{customerData.customer.fullName} ({customerData.customer.customerCode})</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">PPPoE User:</span>
                  <span className="font-mono font-semibold text-sky-600 dark:text-teal-400">{customerData.network.username}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">IP Address:</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">{customerData.network.ipAddress || '—'}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">MAC Address:</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">{customerData.network.activeMacAddress || customerData.network.macAddress || '—'}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Active Uptime:</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">{formatUptime(customerData.network.uptime)}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500 dark:text-slate-400">Current Status:</span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    Online (Active Session)
                  </span>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsDisconnectModalOpen(false)}
                disabled={isDisconnecting}
                className="px-4 py-2 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 rounded-xl font-medium text-xs sm:text-sm hover:bg-slate-100 dark:hover:bg-slate-800 transition-all disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDisconnectSession}
                disabled={isDisconnecting}
                className="flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl font-semibold text-xs sm:text-sm shadow-md transition-all disabled:opacity-50"
              >
                {isDisconnecting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Disconnecting...</span>
                  </>
                ) : (
                  <>
                    <XMarkIcon className="w-4 h-4" />
                    <span>Disconnect Now</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Renew Modal */}
      {isRenewModalOpen && customerData && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-[100] p-0 sm:p-4 md:p-6">
          <div className="bg-white dark:bg-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl max-w-2xl w-full max-h-[94dvh] sm:max-h-[92dvh] overflow-hidden flex flex-col border border-slate-200 dark:border-slate-700 min-w-0">
            {/* Header */}
            <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-4 sm:px-5 py-2.5 sm:py-3.5 flex items-center justify-between z-10 rounded-t-3xl sm:rounded-t-2xl">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg shrink-0">
                  <CalendarIcon className="w-5 h-5" />
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">Renew Service</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsRenewModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors p-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg shrink-0"
                aria-label="Close renew modal"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 sm:p-4 space-y-2 sm:space-y-3 overflow-y-auto flex-1 min-h-0 min-w-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              {/* Expiry Dates */}
              <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700">
                <div className="grid grid-cols-2 gap-2.5 sm:gap-4 p-2.5 sm:p-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <div className="p-1 sm:p-1.5 bg-red-100 dark:bg-red-900/20 rounded-lg shrink-0">
                      <ClockIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-red-600 dark:text-red-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 leading-tight mb-0.5">Old Expire</p>
                      <p className="text-[11px] sm:text-sm font-semibold text-slate-800 dark:text-slate-200 break-words tabular-nums leading-snug">
                        {isLifetimeExpiry(customerData.billing.expiryDate, Boolean(customerData.customer.isFree || (customerData.customer as any).clientCategory === 'free' || (customerData.customer as any).customerCategory === 'free' || customerData.service?.billingType === 'Free'))
                          ? 'Lifetime / Free'
                          : (customerData.billing.expiryDate
                            ? new Date(customerData.billing.expiryDate).toLocaleString('en-US', {
                                year: 'numeric',
                                month: '2-digit',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                                hour12: false
                              }).replace(',', '')
                            : '—')}
                      </p>
                    </div>
                  </div>
                  {calculateNewExpiryDate() && (
                    <div className="flex items-start gap-2 min-w-0">
                      <div className="p-1 sm:p-1.5 bg-emerald-100 dark:bg-emerald-900/20 rounded-lg shrink-0">
                        <CalendarIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 dark:text-emerald-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 leading-tight mb-0.5">New Expire</p>
                        <p className="text-[11px] sm:text-sm font-semibold text-emerald-600 dark:text-emerald-400 break-words tabular-nums leading-snug">
                          {new Date(calculateNewExpiryDate()!).toLocaleString('en-US', {
                            year: 'numeric',
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                            hour12: false
                          }).replace(',', '')}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Billing Cycle & Months/Days */}
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                <div className="min-w-0">
                  <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    <CreditCardIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="truncate">Billing Cycle</span> <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <select
                      value={renewForm.billing_cycle}
                      onChange={(e) => {
                        const nextCycle = e.target.value as 'Monthly' | 'Day-based';
                        setRenewForm((prev) => ({
                          ...prev,
                          billing_cycle: nextCycle,
                          selected_days:
                            nextCycle === 'Day-based' && !allowedPartialDays.includes(prev.selected_days)
                              ? (allowedPartialDays[0] ?? prev.selected_days)
                              : prev.selected_days,
                        }));
                      }}
                      className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 pl-8 sm:pl-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 appearance-none bg-[url('data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%232563eb%22%20stroke-width%3D%222%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22/%3E%3C/svg%3E')] bg-no-repeat bg-[position:right_0.6rem_center] bg-[length:16px_16px] pr-7 transition-all text-base sm:text-sm"
                    >
                      <option value="Monthly">Monthly</option>
                      {canPartialRenew ? (
                        <option value="Day-based">Day-based</option>
                      ) : (
                        <option value="Day-based" disabled>
                          Day-based (Disabled)
                        </option>
                      )}
                    </select>
                    <CreditCardIcon className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-600 dark:text-blue-400 pointer-events-none" />
                  </div>
                </div>

                {renewForm.billing_cycle === 'Monthly' ? (
                  <div className="min-w-0">
                    <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      <CalendarIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="truncate">Months</span> <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        value={renewForm.no_of_month}
                        onChange={(e) => setRenewForm((prev) => ({ ...prev, no_of_month: parseInt(e.target.value) || 1 }))}
                        className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 pl-8 sm:pl-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-base sm:text-sm"
                      />
                      <CalendarIcon className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-600 dark:text-blue-400 pointer-events-none" />
                    </div>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      <ClockIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="truncate">Select Days</span> <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <select
                        value={renewForm.selected_days}
                        onChange={(e) => setRenewForm((prev) => ({ ...prev, selected_days: parseInt(e.target.value, 10) || 1 }))}
                        className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 pl-8 sm:pl-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 appearance-none bg-[url('data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%232563eb%22%20stroke-width%3D%222%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22/%3E%3C/svg%3E')] bg-no-repeat bg-[position:right_0.6rem_center] bg-[length:16px_16px] pr-7 transition-all text-base sm:text-sm"
                      >
                        {[20, 15, 10, 7, 5, 3, 1]
                          .filter((days) => allowedPartialDays.includes(days))
                          .map((days) => (
                            <option key={days} value={days}>
                              {days} {days === 1 ? 'Day' : 'Days'}
                            </option>
                          ))}
                      </select>
                      <ClockIcon className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-600 dark:text-blue-400 pointer-events-none" />
                    </div>
                  </div>
                )}
              </div>

              {/* Plan, Balance, Price, Remark Grid */}
              <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 p-2.5 sm:p-3.5">
                  <div className="min-w-0">
                    <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      <WifiIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      Plan: <span className="text-red-500">*</span>
                    </label>
                    {isLoadingPackages ? (
                      <div className="flex items-center gap-2 text-sm text-slate-500 py-1.5">
                        <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                        Loading packages...
                      </div>
                    ) : (
                      <div className="flex gap-2 min-w-0">
                        <div className="relative flex-1 min-w-0">
                          <select
                            value={renewForm.plan_id}
                            onChange={(e) => {
                              const selectedPackage = packages.find((pkg) => pkg.id === e.target.value);
                              setRenewForm((prev) => ({
                                ...prev,
                                plan_id: e.target.value,
                                plan_price: selectedPackage?.price || 0,
                              }));
                            }}
                            className="w-full min-w-0 min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 pl-8 sm:pl-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-base sm:text-sm appearance-none bg-[url('data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%232563eb%22%20stroke-width%3D%222%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22/%3E%3C/svg%3E')] bg-no-repeat bg-[position:right_0.6rem_center] bg-[length:16px_16px] pr-7 transition-all truncate"
                          >
                            <option key="select-placeholder" value="">Select Package</option>
                            {packages.length === 0 ? (
                              <option key="no-packages" value="" disabled>No packages available</option>
                            ) : (
                              packages
                                .filter((pkg) => pkg.id)
                                .map((pkg) => {
                                  const isActive = getActivePlanId() === pkg.id;
                                  return (
                                    <option 
                                      key={pkg.id} 
                                      value={pkg.id}
                                      style={isActive ? { backgroundColor: '#dbeafe', fontWeight: 'bold' } : {}}
                                    >
                                      {pkg.name}{pkg.serverName ? ` (${pkg.serverName})` : ''}{isActive ? ' (Active / Running Plan)' : ''}
                                    </option>
                                  );
                                })
                            )}
                          </select>
                          <WifiIcon className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-600 dark:text-blue-400 pointer-events-none" />
                        </div>
                        {renewForm.plan_price > 0 && (
                          <div className="px-2.5 sm:px-3 py-1.5 bg-blue-600 text-white rounded-xl text-xs sm:text-sm font-bold shrink-0 text-center tabular-nums flex items-center justify-center">
                            ৳{renewForm.plan_price}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-1 gap-2.5 sm:gap-0 min-w-0">
                    <div className="min-w-0">
                      <label className="flex items-center gap-1.5 text-[11px] sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1 truncate">
                        <CreditCardIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="sm:hidden truncate">Customer Bal:</span>
                        <span className="hidden sm:inline">Customer Current Balance:</span>
                      </label>
                      <div
                        className={`px-2.5 sm:px-3 py-1.5 min-h-[38px] sm:min-h-[40px] flex items-center bg-white dark:bg-slate-900/40 border rounded-xl text-xs sm:text-sm font-semibold tabular-nums ${
                          (customerData.billing.balance ?? 0) < 0
                            ? 'border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 font-bold'
                            : 'border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        ৳{(customerData.billing.balance ?? 0).toLocaleString('en-BD')}
                      </div>
                    </div>
                    <div className="sm:hidden min-w-0">
                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1 truncate">
                        <ChartBarIcon className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        My Price:
                      </label>
                      <div className="px-2.5 py-1.5 min-h-[38px] flex items-center bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                        ৳{renewBillAmount.toLocaleString('en-BD')}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 px-2.5 pb-2.5 pt-2 sm:px-3.5 sm:pb-3.5 sm:pt-2.5 border-t border-slate-200 dark:border-slate-700">
                  <div className="hidden sm:block min-w-0">
                    <label className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      <ChartBarIcon className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      My Price:
                    </label>
                    <div className="px-3 py-2 min-h-[40px] flex items-center bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl text-xs sm:text-sm font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                      ৳{renewBillAmount.toLocaleString('en-BD')}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      <DocumentTextIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-600 dark:text-slate-400 shrink-0" />
                      Remark:
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Enter remark (optional)"
                        className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 pl-8 sm:pl-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-base sm:text-sm transition-all"
                      />
                      <DocumentTextIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Options */}
              <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700 p-2 sm:p-3">
                <div className="space-y-1">
                  {showRenewAsReseller && (
                    <div className="space-y-0.5">
                      <label className="flex items-center gap-2 cursor-pointer group px-2 py-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-800/60 transition-colors">
                        <input
                          type="checkbox"
                          checked={renewForm.renew_as_reseller}
                          onChange={(e) => setRenewForm((prev) => ({ ...prev, renew_as_reseller: e.target.checked }))}
                          className="w-4 h-4 text-blue-600 bg-white border border-slate-300 dark:border-slate-600 rounded focus:ring-2 focus:ring-blue-500/30 checked:bg-blue-600 checked:border-blue-600 dark:bg-slate-800 cursor-pointer shrink-0"
                        />
                        <div className="flex items-center gap-1.5 flex-1 min-w-0">
                          <UserIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                            Renew As Reseller {connectedResellerName ? `(${connectedResellerName})` : ''} ?
                          </span>
                        </div>
                      </label>
                      {renewForm.renew_as_reseller && (
                        <p className="text-[11px] sm:text-xs text-blue-600 dark:text-blue-400 pl-8 font-medium">
                          Bill amount will be deducted directly from {connectedResellerName}&apos;s account balance.
                        </p>
                      )}
                    </div>
                  )}
                  {(customerData.billing.balance ?? 0) !== 0 && (
                    <label className="flex items-center gap-2 cursor-pointer group px-2 py-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-800/60 transition-colors" title="Use customer balance first; shortfall will be deducted from your (logged-in) balance.">
                      <input
                        type="checkbox"
                        checked={renewForm.pay_from_customer_balance}
                        onChange={(e) => setRenewForm((prev) => ({ ...prev, pay_from_customer_balance: e.target.checked }))}
                        className="w-4 h-4 text-blue-600 bg-white border border-slate-300 dark:border-slate-600 rounded focus:ring-2 focus:ring-blue-500/30 checked:bg-blue-600 checked:border-blue-600 dark:bg-slate-800 cursor-pointer shrink-0"
                      />
                      <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        Pay from balance (customer + your balance for shortfall)
                      </span>
                    </label>
                  )}
                  {/* Credit / Due Renewal Option */}
                  <div className="space-y-0.5">
                    <label className={`flex items-center gap-2 cursor-pointer group px-2 py-1.5 rounded-lg border transition-colors ${
                      renewForm.is_credit_due
                        ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/60'
                        : 'border-transparent hover:bg-white dark:hover:bg-slate-800/60'
                    }`}>
                      <input
                        type="checkbox"
                        checked={renewForm.is_credit_due}
                        onChange={(e) => setRenewForm((prev) => ({ ...prev, is_credit_due: e.target.checked }))}
                        className="w-4 h-4 text-amber-600 bg-white border border-slate-300 dark:border-slate-600 rounded focus:ring-2 focus:ring-amber-500/30 checked:bg-amber-600 checked:border-amber-600 dark:bg-slate-800 cursor-pointer shrink-0"
                      />
                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                        <BanknotesIcon className={`w-4 h-4 shrink-0 ${renewForm.is_credit_due ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}`} />
                        <span className={`text-xs sm:text-sm font-semibold ${renewForm.is_credit_due ? 'text-amber-900 dark:text-amber-300' : 'text-slate-700 dark:text-slate-300'}`}>
                          Credit / Due Renewal
                        </span>
                        <span className="text-[10px] sm:text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                          Due
                        </span>
                      </div>
                    </label>
                    {renewForm.is_credit_due && (
                      <p className="text-[11px] sm:text-xs text-amber-700 dark:text-amber-400 pl-8 font-medium leading-snug tabular-nums">
                        The customer will pay this bill later. The due amount (-৳{renewBillAmount.toLocaleString('en-BD')}) will be added to the customer&apos;s balance, and the package cost will be deducted from your wallet as usual.
                      </p>
                    )}
                  </div>

                  {canSendSms && isSmsEnabled && (
                  <label className="flex items-center gap-2 cursor-pointer group px-2 py-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-800/60 transition-colors">
                    <input
                      type="checkbox"
                      checked={renewForm.send_sms}
                      onChange={(e) => setRenewForm((prev) => ({ ...prev, send_sms: e.target.checked }))}
                      className="w-4 h-4 text-blue-600 bg-white border border-slate-300 dark:border-slate-600 rounded focus:ring-2 focus:ring-blue-500/30 checked:bg-blue-600 checked:border-blue-600 dark:bg-slate-800 cursor-pointer shrink-0"
                    />
                    <div className="flex items-center gap-1.5 flex-1">
                      <DevicePhoneMobileIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">Send SMS ?</span>
                    </div>
                  </label>
                  )}
                </div>
              </div>

            </div>

            {/* Sticky Actions Footer */}
            <div className="shrink-0 grid grid-cols-2 sm:flex sm:flex-row gap-2.5 px-3 sm:px-5 py-2.5 sm:py-3.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setIsRenewModalOpen(false)}
                disabled={isRenewing}
                className="flex-1 min-h-[40px] px-4 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-xl font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 text-sm whitespace-nowrap"
              >
                <XMarkIcon className="w-4 h-4" />
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRenew}
                disabled={isRenewing || !renewForm.plan_id}
                className="flex-1 min-h-[40px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex items-center justify-center gap-2 text-sm whitespace-nowrap"
              >
                {isRenewing ? (
                  <>
                    <ArrowPathIcon className="w-4 h-4 animate-spin" />
                    Renewing...
                  </>
                ) : (
                  <>
                    <CalendarIcon className="w-4 h-4" />
                    Renew Service
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Migration Modal */}
      {isChangePackageModalOpen && customerData && id && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-[100] p-0 sm:p-4 md:p-6"
          onClick={() => !isChangingPackage && setIsChangePackageModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl max-w-md w-full max-h-[94dvh] sm:max-h-[92dvh] overflow-hidden flex flex-col border border-slate-200 dark:border-slate-700 min-w-0"
          >
            {/* Clean Flat Header */}
            <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-4 sm:px-5 py-2.5 sm:py-3.5 flex items-center justify-between z-10 rounded-t-3xl sm:rounded-t-2xl">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg shrink-0">
                  <DocumentTextIcon className="w-5 h-5" />
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">Migrate Plan</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsChangePackageModalOpen(false)}
                disabled={isChangingPackage}
                aria-label="Close migrate plan modal"
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors p-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg disabled:opacity-50 shrink-0"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-3 sm:p-4 space-y-2.5 sm:space-y-3 overflow-y-auto flex-1 min-h-0 min-w-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 sm:p-3 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">Current Package</span>
                <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 truncate">
                  {customerData.service.packageName || '—'}
                </span>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  <WifiIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  New Package <span className="text-red-500">*</span>
                </label>
                {isLoadingChangePackagePackages ? (
                  <div className="flex items-center gap-2 text-sm text-slate-500 py-1.5">
                    <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                    Loading packages...
                  </div>
                ) : (
                  <div className="flex gap-2 min-w-0">
                    <div className="relative flex-1 min-w-0">
                      <select
                        value={changePackageForm.plan_id}
                        onChange={(e) => {
                          const selectedPackage = changePackagePackages.find((pkg) => pkg.id === e.target.value);
                          setChangePackageForm((prev) => ({
                            ...prev,
                            plan_id: e.target.value,
                            plan_price: selectedPackage?.price ?? 0,
                          }));
                        }}
                        className="w-full min-w-0 min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 pl-8 sm:pl-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-base sm:text-sm appearance-none bg-[url('data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%232563eb%22%20stroke-width%3D%222%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22/%3E%3C/svg%3E')] bg-no-repeat bg-[position:right_0.6rem_center] bg-[length:16px_16px] pr-7 transition-all truncate"
                      >
                        <option value="">Select Package</option>
                        {changePackagePackages.length === 0 ? (
                          <option value="" disabled>No packages available</option>
                        ) : (
                          changePackagePackages
                            .filter((pkg) => pkg.id)
                            .map((pkg) => {
                              const isCurrentPkg = getActivePlanId(changePackagePackages) === String(pkg.id);
                              return (
                                <option key={pkg.id} value={pkg.id}>
                                  {pkg.name}{pkg.serverName ? ` (${pkg.serverName})` : ''} {isCurrentPkg ? '(Current)' : ''} — ৳{pkg.price ?? 0}
                                </option>
                              );
                            })
                        )}
                      </select>
                      <WifiIcon className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-600 dark:text-blue-400 pointer-events-none" />
                    </div>
                    {changePackageForm.plan_price > 0 && (
                      <div className="px-2.5 sm:px-3 py-1.5 bg-blue-600 text-white rounded-xl text-xs sm:text-sm font-bold shrink-0 text-center tabular-nums flex items-center justify-center">
                        ৳{changePackageForm.plan_price}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {(() => {
                const selectedPkg = changePackagePackages.find((pkg) => pkg.id === changePackageForm.plan_id);
                const oldPrice = Number(customerData.billing.planPrice || 0);
                const newPrice = Number(selectedPkg?.price ?? changePackageForm.plan_price ?? 0);
                const expiryStr = customerData.billing.expiryDate;
                const expTime = expiryStr ? new Date(expiryStr).getTime() : 0;
                const nowTime = Date.now();
                const isActive = expTime > nowTime && customerData.billing.billingStatus !== 'Left';
                const isCurrentPkg = selectedPkg ? getActivePlanId(changePackagePackages) === String(selectedPkg.id) : false;
                if (!selectedPkg || isCurrentPkg || !isActive) return null;
                const remDays = Math.max(1, Math.min(30, Math.ceil((expTime - nowTime) / 86400000)));
                const priceDiff = newPrice - oldPrice;
                const rawDiff = priceDiff > 0 ? (priceDiff / 30) * remDays : 0;
                const estCharge = rawDiff > 0 ? (rawDiff < 1 ? Math.max(1, Math.round(rawDiff * 100) / 100) : Math.round(rawDiff)) : 0;
                return (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 p-2.5 sm:p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2 font-semibold text-amber-900 dark:text-amber-300">
                      <span>Remaining Validity: {remDays} day(s)</span>
                      {estCharge > 0 ? (
                        <span className="font-bold text-amber-700 dark:text-amber-200 tabular-nums">Charge: ৳{estCharge.toLocaleString('en-BD')}</span>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-400">No extra charge (৳0)</span>
                      )}
                    </div>
                    <p className="text-[11px] sm:text-xs text-amber-700/90 dark:text-amber-300/80 leading-snug">
                      Expiry date stays unchanged and the router profile syncs immediately. Full ৳{newPrice.toLocaleString('en-BD')} applies from next renewal.
                    </p>
                  </div>
                );
              })()}
            </div>

            {/* Sticky Footer */}
            <div className="shrink-0 grid grid-cols-2 sm:flex sm:flex-row gap-2.5 px-3 sm:px-5 py-2.5 sm:py-3.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setIsChangePackageModalOpen(false)}
                disabled={isChangingPackage}
                className="flex-1 min-h-[40px] px-4 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-xl font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 text-sm whitespace-nowrap"
              >
                <XMarkIcon className="w-4 h-4" />
                Cancel
              </button>
              <button
                type="button"
                onClick={handleChangePackage}
                disabled={isChangingPackage || !changePackageForm.plan_id || isLoadingChangePackagePackages}
                className="flex-1 min-h-[40px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex items-center justify-center gap-2 text-sm whitespace-nowrap"
              >
                {isChangingPackage ? (
                  <>
                    <ArrowPathIcon className="w-4 h-4 animate-spin" />
                    Migrating...
                  </>
                ) : (
                  'Migrate Plan'
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Cash Received Modal */}
      {isCashReceivedModalOpen && id && customerData && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-[100] p-0 sm:p-4 md:p-6"
          onClick={() => {
            if (!isSubmittingCashReceived) {
              setIsCashReceivedModalOpen(false);
              setCashReceivedForm({ amount: '', notes: '', receivedByUserId: '', receivedByRole: '', sendSms: true });
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl max-w-lg w-full max-h-[94dvh] sm:max-h-[92dvh] overflow-hidden flex flex-col border border-slate-200 dark:border-slate-700 min-w-0"
          >
            {/* Clean Flat Header */}
            <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-4 sm:px-5 py-2.5 sm:py-3.5 flex items-center justify-between z-10 rounded-t-3xl sm:rounded-t-2xl">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg shrink-0">
                  <BanknotesIcon className="w-5 h-5" />
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">Collect Cash</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCashReceivedModalOpen(false);
                  setCashReceivedForm({ amount: '', notes: '', receivedByUserId: '', receivedByRole: '', sendSms: true });
                }}
                disabled={isSubmittingCashReceived}
                aria-label="Close collect cash modal"
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors p-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg disabled:opacity-50 shrink-0"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-3 sm:p-4 space-y-2.5 sm:space-y-3 overflow-y-auto flex-1 min-h-0 min-w-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              {/* Read-only Summary: Customer Name + Current Balance */}
              <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700 grid grid-cols-2 gap-2.5 sm:gap-4 p-2.5 sm:p-3">
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">Customer Name</p>
                  <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {customerData.customer.fullName || '—'}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">Current Balance</p>
                  <p
                    className={`text-xs sm:text-sm font-bold tabular-nums truncate ${
                      (customerData.billing.balance ?? 0) < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {formatCurrencyBDT(customerData.billing.balance ?? 0) || '৳0'}
                  </p>
                </div>
              </div>

              {/* Amount & Received By side by side */}
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                <div className="min-w-0">
                  <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    <CreditCardIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="truncate">Amount (৳)</span> <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="Enter amount"
                    value={cashReceivedForm.amount}
                    onChange={(e) => setCashReceivedForm((prev) => ({ ...prev, amount: e.target.value }))}
                    className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-base sm:text-sm tabular-nums"
                  />
                </div>

                <div className="min-w-0">
                  <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    <UserIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="truncate">Received By</span> <span className="text-red-500">*</span>
                  </label>
                  {isLoadingReceivedBy ? (
                    <div className="min-h-[38px] sm:min-h-[40px] px-2.5 flex items-center rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-500 text-xs sm:text-sm">Loading...</div>
                  ) : (
                    <select
                      value={cashReceivedForm.receivedByUserId}
                      onChange={(e) => {
                        const opt = receivedByOptions.find((o) => o.userId === e.target.value);
                        setCashReceivedForm((prev) => ({
                          ...prev,
                          receivedByUserId: e.target.value,
                          receivedByRole: opt?.roleCode ?? '',
                        }));
                      }}
                      required
                      className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-base sm:text-sm appearance-none bg-[url('data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%232563eb%22%20stroke-width%3D%222%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22/%3E%3C/svg%3E')] bg-no-repeat bg-[position:right_0.6rem_center] bg-[length:16px_16px] pr-7 truncate"
                    >
                      <option value="">Select collector...</option>
                      {receivedByOptions.map((opt) => (
                        <option key={opt.userId} value={opt.userId}>
                          {opt.fullName}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  <DocumentTextIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-500 shrink-0" />
                  Notes
                </label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="e.g. Monthly bill payment"
                    value={cashReceivedForm.notes}
                    onChange={(e) => setCashReceivedForm((prev) => ({ ...prev, notes: e.target.value }))}
                    className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 pl-8 sm:pl-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-base sm:text-sm"
                  />
                  <DocumentTextIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                </div>
              </div>

              {/* Send SMS checkbox */}
              {canSendSms && isSmsEnabled && (
                <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700 p-2 sm:p-2.5">
                  <label className="flex items-center gap-2 cursor-pointer px-1.5 py-1 rounded-lg hover:bg-white dark:hover:bg-slate-800/60 transition-colors">
                    <input
                      type="checkbox"
                      checked={cashReceivedForm.sendSms}
                      onChange={(e) => setCashReceivedForm((prev) => ({ ...prev, sendSms: e.target.checked }))}
                      className="w-4 h-4 text-blue-600 bg-white border border-slate-300 dark:border-slate-600 rounded focus:ring-2 focus:ring-blue-500/30 checked:bg-blue-600 checked:border-blue-600 dark:bg-slate-800 cursor-pointer shrink-0"
                    />
                    <DevicePhoneMobileIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">Send SMS notification</span>
                  </label>
                </div>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="shrink-0 grid grid-cols-2 sm:flex sm:flex-row gap-2.5 px-3 sm:px-5 py-2.5 sm:py-3.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsCashReceivedModalOpen(false);
                  setCashReceivedForm({ amount: '', notes: '', receivedByUserId: '', receivedByRole: '', sendSms: true });
                }}
                disabled={isSubmittingCashReceived}
                className="flex-1 min-h-[40px] px-4 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-xl font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 text-sm whitespace-nowrap"
              >
                <XMarkIcon className="w-4 h-4" />
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRecordCashReceived}
                disabled={
                  isSubmittingCashReceived ||
                  !cashReceivedForm.amount ||
                  parseFloat(cashReceivedForm.amount) <= 0 ||
                  !cashReceivedForm.receivedByUserId?.trim()
                }
                className="flex-1 min-h-[40px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex items-center justify-center gap-2 text-sm whitespace-nowrap"
              >
                {isSubmittingCashReceived ? (
                  <>
                    <ArrowPathIcon className="w-4 h-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <BanknotesIcon className="w-4 h-4" />
                    Record Cash
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Customer Prepaid Wallet Top-Up Modal */}
      {isWalletTopupModalOpen && id && customerData && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[100] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6"
          onClick={() => !isSubmittingWalletTopup && setIsWalletTopupModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl max-w-md w-full max-h-[94dvh] sm:max-h-[92dvh] overflow-hidden flex flex-col border border-slate-200 dark:border-slate-700 min-w-0"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Clean Flat Header */}
            <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-4 sm:px-5 py-2.5 sm:py-3.5 flex items-center justify-between gap-2 z-10 rounded-t-3xl sm:rounded-t-2xl">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg shrink-0">
                  <CreditCardIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">Customer Wallet Top-Up</h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isSubmittingWalletTopup && setIsWalletTopupModalOpen(false)}
                aria-label="Close wallet top-up modal"
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors p-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg shrink-0"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-3 sm:p-4 space-y-2.5 sm:space-y-3 overflow-y-auto flex-1 min-h-0 min-w-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-700 grid grid-cols-2 gap-2.5 sm:gap-3 p-2.5 sm:p-3">
                <div className="min-w-0">
                  <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 block mb-0.5">Prepaid Wallet</span>
                  <span className="text-sm sm:text-base font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                    {formatCurrencyBDT(customerData.billing.walletBalance ?? 0) || '৳0'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 block mb-0.5">Monthly Plan</span>
                  <span className="text-sm sm:text-base font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatCurrencyBDT(customerData.billing.planPrice ?? 0) || '—'}
                  </span>
                </div>
              </div>

              {!['admin', 'isp_admin', 'saas_admin', 'tenant_admin', 'manager'].includes((user?.role_code || '').toLowerCase()) && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] sm:text-xs text-amber-800 dark:text-amber-300 leading-snug">
                  The exact top-up amount will be deducted from your reseller wallet now. Your commission is credited automatically when the customer&apos;s plan auto-renews each month.
                </div>
              )}

              <div>
                <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  <CreditCardIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  Top-Up Amount (৳) <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  placeholder="e.g. 2000 for 4 months"
                  value={walletTopupForm.amount}
                  onChange={(e) => setWalletTopupForm((prev) => ({ ...prev, amount: e.target.value }))}
                  className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-base sm:text-sm text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  <DocumentTextIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-500 shrink-0" />
                  Notes
                </label>
                <input
                  type="text"
                  placeholder="e.g. 3 months advance wallet deposit"
                  value={walletTopupForm.notes}
                  onChange={(e) => setWalletTopupForm((prev) => ({ ...prev, notes: e.target.value }))}
                  className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="shrink-0 grid grid-cols-2 sm:flex sm:flex-row gap-2.5 px-3 sm:px-5 py-2.5 sm:py-3.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <button
                type="button"
                onClick={() => !isSubmittingWalletTopup && setIsWalletTopupModalOpen(false)}
                disabled={isSubmittingWalletTopup}
                className="flex-1 min-h-[40px] px-4 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-xl font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 text-sm whitespace-nowrap"
              >
                <XMarkIcon className="w-4 h-4" />
                Cancel
              </button>
              <button
                type="button"
                onClick={handleWalletTopupSubmit}
                disabled={isSubmittingWalletTopup || !walletTopupForm.amount || parseFloat(walletTopupForm.amount) < 1}
                className="flex-1 min-h-[40px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold shadow-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 text-sm whitespace-nowrap"
              >
                {isSubmittingWalletTopup ? 'Processing...' : 'Add to Wallet'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Quick SMS Notification Modal */}
      {isSmsModalOpen && customerData && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 sm:p-5 md:p-6 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-sky-200/80 dark:border-slate-700 max-w-lg w-full max-h-[90dvh] overflow-y-auto">
            <div className="bg-gradient-to-r from-teal-500 to-emerald-600 px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-white/20 rounded-xl backdrop-blur-sm">
                  <DevicePhoneMobileIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base">Send Quick SMS</h3>
                  <p className="text-xs text-teal-100">Direct instant notification via SMS gateway</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSmsModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/20 transition-colors text-white"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Recipient Phone */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                  Recipient Mobile Number
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <PhoneIcon className="w-4 h-4" />
                  </div>
                  <input
                    type="tel"
                    value={smsPhone}
                    onChange={(e) => setSmsPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/50 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-teal-500 font-mono"
                  />
                </div>
              </div>

              {/* Quick Template Chips */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                  Quick Message Templates
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const name = customerData.customer.fullName || 'Customer';
                      const due = customerData.billing.planPrice || 'bill';
                      setSmsMessage(`Dear ${name}, your monthly internet bill of BDT ${due} is due. Please pay promptly to avoid interruption. - Mugdho`);
                    }}
                    className="px-2.5 py-1 text-xs rounded-lg font-medium bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 transition-colors"
                  >
                    Bill Due
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const name = customerData.customer.fullName || 'Customer';
                      const amt = customerData.billing.planPrice || '';
                      setSmsMessage(`Dear ${name}, we have received your internet bill payment of BDT ${amt}. Thank you for staying with us! - Mugdho`);
                    }}
                    className="px-2.5 py-1 text-xs rounded-lg font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 transition-colors"
                  >
                    Payment Received
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const name = customerData.customer.fullName || 'Customer';
                      setSmsMessage(`Dear ${name}, scheduled fiber optic maintenance is in progress in your area. Service will resume shortly. We regret any inconvenience. - Mugdho`);
                    }}
                    className="px-2.5 py-1 text-xs rounded-lg font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 transition-colors"
                  >
                    Maintenance
                  </button>
                  {!hideCustomerPassword && (
                    <button
                      type="button"
                      onClick={() => {
                        const name = customerData.customer.fullName || 'Customer';
                        const user = customerData.network.username || '';
                        const pass = customerData.network.password || '';
                        setSmsMessage(`Dear ${name}, welcome to Mugdho! Your PPPoE Username: ${user}, Password: ${pass}. Helpline: 01800000000.`);
                      }}
                      className="px-2.5 py-1 text-xs rounded-lg font-medium bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 hover:bg-purple-100 transition-colors"
                    >
                      Credentials
                    </button>
                  )}
                </div>
              </div>

              {/* Message Content */}
              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Message Body
                  </label>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {smsMessage.length} chars ({(Math.ceil(smsMessage.length / 160) || 1)} SMS)
                  </span>
                </div>
                <textarea
                  rows={4}
                  value={smsMessage}
                  onChange={(e) => setSmsMessage(e.target.value)}
                  placeholder="Type your message here..."
                  className="w-full p-3 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-teal-500 resize-none shadow-inner"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setIsSmsModalOpen(false)}
                  disabled={isSendingSms}
                  className="px-4 py-2 text-sm font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSendQuickSms}
                  disabled={isSendingSms || !smsPhone.trim() || !smsMessage.trim()}
                  className="flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-xl bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-600 hover:to-emerald-700 text-white shadow-md hover:shadow-lg disabled:opacity-50 transition-all"
                >
                  {isSendingSms ? (
                    <>
                      <ArrowPathIcon className="w-4 h-4 animate-spin" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <DevicePhoneMobileIcon className="w-4 h-4" />
                      Send SMS
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {customerData && (
        <RouterStickerModal
          open={isStickerModalOpen}
          onClose={() => setIsStickerModalOpen(false)}
          hidePassword={hideCustomerPassword || Boolean((customerData.network as any)?.isPasswordHidden)}
          customers={[
            {
              customerId: String(customerData.customer.customerId || id || ''),
              customerCode: customerData.customer.customerCode || displayId || null,
              fullName: customerData.customer.fullName || 'Customer',
              username: customerData.network.username || null,
              password: (hideCustomerPassword || (customerData.network as any)?.isPasswordHidden) ? null : (customerData.network.password || null),
              packageName: (customerData as any).service?.packageName || (customerData.network as any)?.package || null,
              planPrice: customerData.billing.planPrice ?? null,
              phone: customerData.customer.phone || (customerData.customer as any).mobileNumber || null,
              tenantId: user?.tenant_id ? String(user.tenant_id) : null,
            },
          ]}
        />
      )}
    </>
  );
}

// Helper component for info rows
function InfoRow({ label, value, icon, actions }: { label: string; value: string | React.ReactNode; icon?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-1 sm:gap-2 min-w-0">
      <div className="flex gap-1 sm:gap-2 min-w-0 flex-1">
        <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 font-medium flex-shrink-0">
          {label}:
        </p>
        <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 min-w-0 break-words">{value || '—'}</p>
      </div>
      {actions}
    </div>
  );
}
