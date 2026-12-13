import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin, RefreshCw } from 'lucide-react';
import { customersService } from '@/services/customers.service';

export type MapCustomerStatus = 'online' | 'offline' | 'expired' | 'suspended';

const DEFAULT_CENTER: [number, number] = [23.8103, 90.4125]; // Dhaka, Bangladesh
const DEFAULT_ZOOM = 11;

const STATUS_COLORS: Record<MapCustomerStatus, string> = {
  online: '#10b981',   // emerald
  offline: '#64748b',  // slate
  expired: '#ef4444',  // red
  suspended: '#f97316', // orange
};

/** Create a pin-style marker icon colored by status (sky/teal style for online, gray/red/orange for others) */
function createStatusIcon(status: MapCustomerStatus): L.DivIcon {
  const color = STATUS_COLORS[status];
  const html = `
    <div style="
      position: relative;
      width: 28px;
      height: 36px;
      margin-left: -14px;
      margin-top: -36px;
    ">
      <div style="
        width: 24px;
        height: 24px;
        margin: 0 auto 2px;
        background: ${color};
        border: 2px solid #fff;
        border-radius: 50% 50% 50% 0;
        transform: rotate(-45deg);
        box-shadow: 0 2px 6px rgba(0,0,0,0.3);
      "></div>
      <div style="
        position: absolute;
        left: 50%;
        bottom: 0;
        width: 4px;
        height: 8px;
        margin-left: -2px;
        background: ${color};
        border-radius: 0 0 2px 2px;
        box-shadow: 0 1px 3px rgba(0,0,0,0.3);
      "></div>
    </div>
  `;
  return L.divIcon({
    html,
    className: 'map-status-marker',
    iconSize: [28, 36],
    iconAnchor: [14, 36],
  });
}

function MapResizeHandler() {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 100);
    return () => clearTimeout(t);
  }, [map]);
  return null;
}

function formatExpDate(expDate: string | null): string {
  if (!expDate) return '—';
  try {
    const d = new Date(expDate);
    return d.toLocaleDateString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return expDate;
  }
}

/** ID always 6 digits (e.g. 101010) */
function formatCustomerId(customerId: string): string {
  const num = String(customerId).replace(/\D/g, '') || '0';
  return num.slice(-6).padStart(6, '0');
}

export default function MapPage() {
  const navigate = useNavigate();
  const [customers, setCustomers] = useState<
    {
      customerId: string;
      fullName: string;
      phone: string | null;
      username: string | null;
      expDate: string | null;
      status: MapCustomerStatus;
      latitude: number;
      longitude: number;
    }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<MapCustomerStatus | 'all'>('all');

  const fetchMapCustomers = useCallback(() => {
    setLoading(true);
    setError(null);
    return customersService
      .getCustomersForMap()
      .then((data) => {
        setCustomers(data);
      })
      .catch((err) => {
        setError(err?.response?.data?.message ?? err?.message ?? 'Failed to load map data.');
        setCustomers([]);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    fetchMapCustomers();
  }, [fetchMapCustomers]);

  const statusCounts = useMemo(() => {
    const counts = { online: 0, offline: 0, expired: 0, suspended: 0 };
    for (const c of customers) {
      if (c.status in counts) counts[c.status]++;
    }
    return counts;
  }, [customers]);

  const visibleCustomers = useMemo(
    () => (statusFilter === 'all' ? customers : customers.filter((c) => c.status === statusFilter)),
    [customers, statusFilter]
  );

  return (
    <div className="flex flex-col h-[calc(100dvh-4.2rem)] min-h-[440px] bg-slate-100 dark:bg-slate-900 overflow-x-hidden">
      {/* Header */}
      <div className="flex-shrink-0 px-3 py-2.5 sm:px-5 sm:py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 shadow-xs space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          {/* Left: Icon + Full Title + Pin Count */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/50 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <h1 className="text-base sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                Customer Map
              </h1>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 whitespace-nowrap shrink-0">
                {loading ? 'Loading…' : `${visibleCustomers.length} ${visibleCustomers.length === 1 ? 'Pin' : 'Pins'}`}
              </span>
            </div>
          </div>

          {/* Right: Refresh Button */}
          <button
            type="button"
            onClick={() => fetchMapCustomers()}
            disabled={loading}
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors flex items-center justify-center shrink-0 disabled:opacity-50 cursor-pointer"
            title="Refresh map"
            aria-label="Refresh map"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600 dark:text-blue-400' : ''}`} />
          </button>
        </div>

        {/* Interactive Status Filter Pills (All pills visible without cutoff) */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs font-semibold">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              statusFilter === 'all'
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <span>All ({customers.length})</span>
          </button>

          {(['online', 'offline', 'expired', 'suspended'] as MapCustomerStatus[]).map((key) => {
            const active = statusFilter === key;
            const label = key.charAt(0).toUpperCase() + key.slice(1);
            return (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter((prev) => (prev === key ? 'all' : key))}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: STATUS_COLORS[key] }} />
                <span>{label}</span>
                <span className="text-[10px] opacity-75 font-mono">({statusCounts[key]})</span>
              </button>
            );
          })}
        </div>

        {error && (
          <p className="text-xs sm:text-sm text-rose-600 dark:text-rose-400 break-words">{error}</p>
        )}
      </div>

      {/* Map */}
      <div className="flex-1 min-h-[320px] sm:min-h-0 relative">
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-200/50 dark:bg-slate-800/50 z-10">
            <div className="flex flex-col items-center gap-2">
              <div className="w-10 h-10 rounded-full border-2 border-sky-500 border-t-transparent animate-spin" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-400">Loading map…</p>
            </div>
          </div>
        ) : (
          <MapContainer
            center={DEFAULT_CENTER}
            zoom={DEFAULT_ZOOM}
            style={{ height: '100%', width: '100%' }}
            className="z-0"
            scrollWheelZoom={true}
          >
            <MapResizeHandler />
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {visibleCustomers.map((c) => (
              <Marker
                key={c.customerId}
                position={[c.latitude, c.longitude]}
                icon={createStatusIcon(c.status)}
              >
                <Popup>
                  <div className="w-[240px] max-w-[75vw] text-left rounded-xl overflow-hidden border border-sky-200/80 dark:border-sky-600/50 shadow-lg bg-gradient-to-br from-white to-sky-50/50 dark:from-slate-800 dark:to-sky-950/30">
                    <div className="p-3">
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
                        <dt className="text-sky-600 dark:text-teal-400 font-semibold text-left">ID:</dt>
                        <dd className="font-mono font-bold text-slate-900 dark:text-slate-100 min-w-0">{formatCustomerId(c.customerId)}</dd>
                        <dt className="text-sky-600 dark:text-teal-400 font-semibold text-left">Name:</dt>
                        <dd className="text-slate-800 dark:text-slate-200 min-w-0 truncate" title={c.fullName}>{c.fullName}</dd>
                        <dt className="text-sky-600 dark:text-teal-400 font-semibold text-left">Phone:</dt>
                        <dd className="text-slate-800 dark:text-slate-200 min-w-0 break-all">{c.phone ?? '—'}</dd>
                        <dt className="text-sky-600 dark:text-teal-400 font-semibold text-left">Username:</dt>
                        <dd className="font-mono text-slate-800 dark:text-slate-200 min-w-0 truncate" title={c.username ?? ''}>{c.username ?? '—'}</dd>
                        <dt className="text-sky-600 dark:text-teal-400 font-semibold text-left">Exp.Date:</dt>
                        <dd className="text-slate-800 dark:text-slate-200 min-w-0">{formatExpDate(c.expDate)}</dd>
                      </dl>
                    </div>
                    <div className="px-3 pb-3 pt-2 flex items-center justify-between gap-3 border-t border-sky-100 dark:border-sky-800/50">
                      <span
                        className={`shrink-0 px-2 py-1 rounded-md text-xs font-semibold ${
                          c.status === 'online'
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : c.status === 'offline'
                              ? 'bg-slate-400/20 text-slate-700 dark:text-slate-300'
                              : c.status === 'expired'
                                ? 'bg-red-500/20 text-red-700 dark:text-red-300'
                                : 'bg-orange-500/20 text-orange-700 dark:text-orange-300'
                        }`}
                      >
                        {c.status.charAt(0).toUpperCase() + c.status.slice(1)}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/customers/view/${c.customerId}`)}
                        className="shrink-0 min-h-[32px] py-1 px-3 rounded-lg bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold shadow-sm cursor-pointer"
                      >
                        View
                      </button>
                    </div>
                  </div>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
        )}
      </div>
    </div>
  );
}
