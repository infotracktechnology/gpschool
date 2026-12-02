import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, Bus, CircleDollarSign, MapPin, RefreshCw, ShieldAlert, Users, ClipboardList } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, EmptyState, StatusBadge, cardCls } from '../inventory/_shared';
import { transportService } from '../../services/transportService';
import { formatDateVal, scopeParams, transportPaths } from './_shared';

const cards = [
  ['vehicles', 'Active Vehicles', Bus, 'text-sky-700 bg-sky-50'],
  ['active_allocations', 'Allocated Students', Users, 'text-emerald-700 bg-emerald-50'],
  ['vacant_seats', 'Vacant Seats', Bus, 'text-indigo-700 bg-indigo-50'],
  ['pending_requests', 'Pending Requests', ClipboardList, 'text-amber-700 bg-amber-50'],
  ['trips_today', 'Trips Today', Activity, 'text-blue-700 bg-blue-50'],
  ['outstanding_fees', 'Outstanding Fees', CircleDollarSign, 'text-rose-700 bg-rose-50', (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`],
  ['expiring_documents', 'Docs Expiring (≤30d)', AlertTriangle, 'text-orange-700 bg-orange-50'],
];

export function TransportDashboard() {
  const { selectedBranch, selectedAcademicYear } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await transportService.getDashboard(scopeParams(selectedBranch, selectedAcademicYear)));
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to load the transport overview.');
    } finally {
      setLoading(false);
    }
  }, [selectedBranch?.id, selectedAcademicYear?.id]);

  useEffect(() => { load(); }, [load]);

  const kpis = data?.kpis || data?.dashboard || {};
  const trips = data?.recent_trips || [];
  const occupancy = data?.vehicle_occupancy || [];
  const expiring = data?.expiring_alerts || [];

  return (
    <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        badge="Transport"
        title="Transport Command Center"
        subtitle={`Fleet capacity, live telemetry, routes, student allocations & compliance${selectedBranch?.name ? ` · ${selectedBranch.name}` : ''}`}
        actions={
          <button onClick={load} className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold flex items-center gap-2">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
        {cards.map(([key, label, Icon, tone, fmt]) => (
          <div key={key} className={`${cardCls} p-4 flex flex-col justify-between gap-2`}>
            <div className="flex items-center justify-between">
              <p className="text-[11px] uppercase tracking-wide text-slate-500 font-semibold">{label}</p>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${tone}`}>
                <Icon className="w-4 h-4" />
              </div>
            </div>
            <p className="text-xl font-bold text-slate-900">
              {loading ? '—' : (fmt ? fmt(kpis[key]) : (kpis[key] ?? 0))}
            </p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        {/* Vehicle Vacancy vs Occupancy + Live GPS */}
        <section className={`${cardCls} p-4 space-y-3`}>
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-800">Fleet Occupancy & Live GPS</h2>
            <Link to="/transport/vehicles" className="text-xs font-semibold text-brand-600 hover:underline">
              Manage Fleet →
            </Link>
          </div>
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading fleet telemetry…</p>
          ) : occupancy.length === 0 ? (
            <EmptyState icon={Bus} message="No active vehicles configured" />
          ) : (
            <div className="space-y-3">
              {occupancy.map((v) => {
                const cap = Number(v.capacity || 0);
                const occ = Number(v.occupied_seats || 0);
                const pct = cap > 0 ? Math.min(100, Math.round((occ / cap) * 100)) : 0;
                return (
                  <div key={v.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/50 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{v.registration_number}</span>
                        <StatusBadge status={v.status} />
                      </div>
                      <span className="font-semibold text-slate-700">
                        {occ} / {cap} seats ({v.vacant_seats} vacant)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-sky-600" />
                        {v.latest_lat && v.latest_lng
                          ? `${Number(v.latest_lat).toFixed(4)}, ${Number(v.latest_lng).toFixed(4)} · ${v.latest_speed || 0} km/h`
                          : 'No GPS ping yet'}
                      </span>
                      <span>{v.last_ping_at ? `Updated ${String(v.last_ping_at).slice(11, 16)}` : ''}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Expiring Documents Alert Panel */}
        <section className={`${cardCls} p-4 space-y-3`}>
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-800 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              Compliance Alerts (Next 30 Days)
            </h2>
            <Link to="/transport/documents" className="text-xs font-semibold text-brand-600 hover:underline">
              Documents Desk →
            </Link>
          </div>
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Checking compliance expiries…</p>
          ) : expiring.length === 0 ? (
            <EmptyState icon={ShieldAlert} message="All vehicle & driver documents are valid beyond 30 days." />
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {expiring.map((doc, idx) => (
                <div key={idx} className="p-2.5 rounded-xl border border-amber-200/70 bg-amber-50/40 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-bold text-slate-800 block">{doc.entity_name}</span>
                    <span className="text-slate-600">{doc.document_type} ({doc.document_number})</span>
                  </div>
                  <div className="text-right">
                    <span className={`font-mono font-bold block ${doc.status === 'expired' ? 'text-rose-600' : 'text-amber-700'}`}>
                      {doc.expiry_date}
                    </span>
                    <span className="text-[10px] uppercase font-bold text-slate-500">{doc.status.replace('_', ' ')}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className={`${cardCls} p-4`}>
        <h2 className="font-bold text-slate-800 mb-3">Transport Workspace</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {transportPaths.slice(1).map(([path, label]) => (
            <Link
              key={path}
              to={path}
              className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 flex items-center justify-between"
            >
              <span>{label}</span>
              <span className="text-sky-600">→</span>
            </Link>
          ))}
        </div>
      </section>

      <section className={`${cardCls} p-4`}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-bold text-slate-800">Recent Trips</h2>
          <Link to="/transport/trips" className="text-xs font-semibold text-brand-600 hover:underline">
            View All Trips →
          </Link>
        </div>
        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">
            <RefreshCw className="w-4 h-4 animate-spin inline mr-2" />
            Loading trip activity…
          </p>
        ) : trips.length === 0 ? (
          <EmptyState icon={Bus} message="No recent trip activity" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b">
                  <th className="py-2">Date</th>
                  <th>Route</th>
                  <th>Vehicle</th>
                  <th>Driver</th>
                  <th>Direction</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {trips.slice(0, 10).map((trip) => (
                  <tr key={trip.id} className="border-b border-slate-50">
                    <td className="py-2">{formatDateVal(trip.trip_date)}</td>
                    <td>{trip.route_name || '—'}</td>
                    <td>{trip.vehicle_registration || '—'}</td>
                    <td>{trip.driver_name || '—'}</td>
                    <td className="capitalize">{trip.trip_type || trip.direction || '—'}</td>
                    <td><StatusBadge status={trip.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
