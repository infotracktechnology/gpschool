import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bus,
  CalendarClock,
  Check,
  CircleDollarSign,
  ClipboardList,
  MapPin,
  Navigation,
  RefreshCw,
  Send,
} from 'lucide-react';
import { PageHeader, EmptyState, Field, StatusBadge, inputCls, btnPrimary, cardCls } from '../inventory/_shared';
import { transportService } from '../../services/transportService';

const asArray = (value) => (Array.isArray(value) ? value : []);
const fmtDate = (val) => (val ? String(val).slice(0, 10) : '—');

export default function StudentTransport() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [reqForm, setReqForm] = useState({
    request_type: 'availing',
    requested_route_id: '',
    requested_stop_id: '',
    allocation_mode: 'both',
    effective_date: new Date().toISOString().slice(0, 10),
    reason: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await transportService.getStudentTransport();
      setData(res);
      if (res?.allocation) {
        setReqForm((prev) => ({
          ...prev,
          request_type: prev.request_type === 'availing' ? 'route_change' : prev.request_type,
        }));
      }
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Transport details are temporarily unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const allocation = data?.allocation || null;
  const route = data?.route || null;
  const vehicle = data?.vehicle || null;
  const driver = data?.driver || null;
  const attendant = data?.attendant || null;
  const trips = asArray(data?.trips);
  const fees = data?.fees || null;
  const notifications = asArray(data?.notifications);
  const requests = asArray(data?.requests);
  const availableRoutes = asArray(data?.available_routes);

  const selectedReqRoute = useMemo(
    () => availableRoutes.find((r) => String(r.id) === String(reqForm.requested_route_id)) || null,
    [availableRoutes, reqForm.requested_route_id]
  );

  const submitRequest = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      await transportService.createRequest({
        ...reqForm,
        requested_route_id: reqForm.request_type === 'withdrawal' ? null : Number(reqForm.requested_route_id),
        requested_stop_id: reqForm.request_type === 'withdrawal' || !reqForm.requested_stop_id ? null : Number(reqForm.requested_stop_id),
      });
      setNotice('Transport request submitted for administrator review.');
      setReqForm((prev) => ({ ...prev, reason: '' }));
      await load();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to submit transport request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-5 md:p-6 max-w-5xl mx-auto space-y-5">
      <PageHeader
        badge="Student & Parent Portal"
        title="My Transport"
        subtitle="Read-only transport dossier, live bus GPS location, boarding status, fees, and service requests."
        actions={
          <button onClick={load} className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold flex items-center gap-2">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error && (
        <div role="alert" className="flex gap-2 p-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <p role="status" className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-700">
          {notice}
        </p>
      )}

      {loading ? (
        <div className={`${cardCls} p-12 text-center text-slate-500`}>
          <RefreshCw className="w-5 h-5 animate-spin inline mr-2" />
          Loading your transport details…
        </div>
      ) : (
        <>
          {!allocation ? (
            <section className={cardCls}>
              <EmptyState icon={Bus} message="No active transport allocation is currently linked to your account. Submit a request below to avail school transport." />
            </section>
          ) : (
            <>
              <section className={`${cardCls} p-5 space-y-4`}>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h2 className="flex items-center gap-2 font-bold text-slate-900">
                    <Bus className="w-5 h-5 text-sky-600" />
                    Assigned Transport Service
                  </h2>
                  <StatusBadge status={allocation.status} />
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Route</p>
                    <p className="font-semibold">
                      {route?.name || allocation.route_name || '—'}
                      {route?.route_code ? ` (${route.route_code})` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Service Mode</p>
                    <p className="font-semibold capitalize">{allocation.allocation_mode || allocation.mode || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Vehicle</p>
                    <p className="font-semibold">{vehicle?.registration_number || allocation.vehicle_registration || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Driver</p>
                    <p className="font-semibold">
                      {driver?.full_name || allocation.driver_name || '—'}
                      {(driver?.phone || allocation.driver_phone) ? ` · ${driver?.phone || allocation.driver_phone}` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Attendant</p>
                    <p className="font-semibold">
                      {attendant?.full_name || allocation.attendant_name || '—'}
                      {(attendant?.phone || allocation.attendant_phone) ? ` · ${attendant?.phone || allocation.attendant_phone}` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Live Vehicle Telemetry</p>
                    <p className="font-semibold flex items-center gap-1 text-xs mt-0.5">
                      <Navigation className="w-3.5 h-3.5 text-emerald-600" />
                      {vehicle?.latest_lat && vehicle?.latest_lng
                        ? `${Number(vehicle.latest_lat).toFixed(4)}, ${Number(vehicle.latest_lng).toFixed(4)} (${vehicle.latest_speed || 0} km/h)`
                        : 'Waiting for trip GPS ping'}
                    </p>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  {allocation.allocation_mode !== 'drop' && (
                    <div className="rounded-xl bg-sky-50 border border-sky-100 p-3">
                      <p className="text-xs font-semibold text-sky-700 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        Morning Pickup Stop
                      </p>
                      <p className="font-semibold text-sm mt-1">{allocation.stop_name || allocation.pickup_stop_name || 'Not specified'}</p>
                      <p className="text-xs text-slate-500">Time: {allocation.pickup_time || 'Not listed'}</p>
                    </div>
                  )}
                  {allocation.allocation_mode !== 'pickup' && (
                    <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-3">
                      <p className="text-xs font-semibold text-indigo-700 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        Afternoon Drop Stop
                      </p>
                      <p className="font-semibold text-sm mt-1">{allocation.stop_name || allocation.drop_stop_name || 'Not specified'}</p>
                      <p className="text-xs text-slate-500">Time: {allocation.drop_time || 'Not listed'}</p>
                    </div>
                  )}
                </div>
              </section>

              <div className="grid lg:grid-cols-2 gap-5">
                <section className={`${cardCls} p-4`}>
                  <h2 className="flex items-center gap-2 font-bold text-slate-800 mb-3">
                    <CalendarClock className="w-4 h-4 text-sky-600" />
                    Recent Trips & Boarding Status
                  </h2>
                  {trips.length ? (
                    <div className="space-y-2">
                      {trips.slice(0, 8).map((trip) => (
                        <div key={trip.id} className="flex justify-between items-center gap-3 border-b border-slate-100 py-2 text-sm">
                          <div>
                            <span className="font-semibold text-slate-800">{fmtDate(trip.trip_date)}</span> ·{' '}
                            <span className="capitalize text-xs text-slate-500">{trip.direction || trip.trip_type || 'trip'}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {trip.student_boarding_status && (
                              <StatusBadge status={trip.student_boarding_status === 'not_boarded' ? 'cancelled' : 'active'} label={trip.student_boarding_status.replace('_', ' ')} />
                            )}
                            <span className="text-xs font-semibold capitalize text-slate-600">{trip.status || '—'}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState message="No recent trip updates" />
                  )}
                </section>

                <section className={`${cardCls} p-4`}>
                  <h2 className="flex items-center gap-2 font-bold text-slate-800 mb-3">
                    <CircleDollarSign className="w-4 h-4 text-emerald-600" />
                    Transport Fee Status
                  </h2>
                  {fees ? (
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      {[
                        ['Total Billed', `₹${Number(fees.total_due || 0).toLocaleString('en-IN')}`],
                        ['Paid', `₹${Number(fees.paid || 0).toLocaleString('en-IN')}`],
                        ['Balance Due', `₹${Number(fees.balance || 0).toLocaleString('en-IN')}`],
                        ['Status', String(fees.status || '').toUpperCase()],
                      ].map(([label, value]) => (
                        <div key={label} className="rounded-xl bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">{label}</p>
                          <p className="font-bold mt-1">{value}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState message="No transport fees billed yet" />
                  )}
                </section>
              </div>
            </>
          )}

          {/* Submit Transport Request (Availing / Route Change / Withdrawal) */}
          <div className="grid lg:grid-cols-2 gap-5">
            <form onSubmit={submitRequest} className={`${cardCls} p-4 space-y-3`}>
              <h2 className="flex items-center gap-2 font-bold text-slate-800">
                <Send className="w-4 h-4 text-brand-600" />
                Submit Transport Request
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Request Type" required>
                  <select className={inputCls} value={reqForm.request_type} onChange={(e) => setReqForm({ ...reqForm, request_type: e.target.value })}>
                    {!allocation && <option value="availing">Avail School Transport</option>}
                    {allocation && <option value="route_change">Change Route / Stop</option>}
                    {allocation && <option value="withdrawal">Withdraw Transport</option>}
                  </select>
                </Field>
                <Field label="Effective Date" required>
                  <input required type="date" className={inputCls} value={reqForm.effective_date} onChange={(e) => setReqForm({ ...reqForm, effective_date: e.target.value })} />
                </Field>
                {reqForm.request_type !== 'withdrawal' && (
                  <>
                    <Field label="Preferred Route" required>
                      <select required className={inputCls} value={reqForm.requested_route_id} onChange={(e) => setReqForm({ ...reqForm, requested_route_id: e.target.value, requested_stop_id: '' })}>
                        <option value="">-- Select Route --</option>
                        {availableRoutes.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name} ({r.route_code}) {r.capacity > 0 ? `[${r.occupied_seats}/${r.capacity} seats]` : ''}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Preferred Stop">
                      <select className={inputCls} value={reqForm.requested_stop_id} onChange={(e) => setReqForm({ ...reqForm, requested_stop_id: e.target.value })} disabled={!reqForm.requested_route_id}>
                        <option value="">-- Select Stop --</option>
                        {(selectedReqRoute?.stops || []).map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name} (Pickup {st.pickup_time || '--:--'} · ₹{st.fee_slab || 0})
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Mode">
                      <select className={inputCls} value={reqForm.allocation_mode} onChange={(e) => setReqForm({ ...reqForm, allocation_mode: e.target.value })}>
                        <option value="both">Both Ways</option>
                        <option value="pickup">Pickup Only</option>
                        <option value="drop">Drop Only</option>
                      </select>
                    </Field>
                  </>
                )}
                <div className="sm:col-span-2">
                  <Field label="Reason / Address Notes">
                    <textarea rows={2} className={inputCls} value={reqForm.reason} onChange={(e) => setReqForm({ ...reqForm, reason: e.target.value })} placeholder="Mention landmark or reason..." />
                  </Field>
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={submitting} className={btnPrimary}>
                  <Check className="w-4 h-4" />
                  {submitting ? 'Submitting…' : 'Submit Request'}
                </button>
              </div>
            </form>

            <section className={`${cardCls} p-4`}>
              <h2 className="flex items-center gap-2 font-bold text-slate-800 mb-3">
                <ClipboardList className="w-4 h-4 text-indigo-600" />
                My Transport Requests ({requests.length})
              </h2>
              {requests.length === 0 ? (
                <EmptyState message="No transport requests submitted." />
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {requests.map((r) => (
                    <div key={r.id} className="rounded-xl border border-slate-100 p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold capitalize text-slate-900">{String(r.request_type).replace('_', ' ')}</span>
                        <StatusBadge status={r.status} />
                      </div>
                      <p className="text-slate-600">
                        {r.requested_route_name ? `${r.requested_route_name} · ${r.requested_stop_name || 'Any Stop'}` : 'Withdrawal'} (Effective: {fmtDate(r.effective_date)})
                      </p>
                      {r.review_notes && <p className="text-slate-500 italic">Admin Note: {r.review_notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className={`${cardCls} p-4`}>
            <h2 className="flex items-center gap-2 font-bold text-slate-800 mb-3">
              <Bell className="w-4 h-4 text-amber-600" />
              Transport Notifications & Alerts
            </h2>
            {notifications.length ? (
              <div className="space-y-2">
                {notifications.map((n) => (
                  <article key={n.id} className="rounded-xl border border-slate-100 p-3">
                    <div className="flex justify-between gap-3">
                      <h3 className="font-semibold text-sm">{n.title || 'Transport update'}</h3>
                      <time className="text-xs text-slate-400">{fmtDate(n.sent_at || n.created_at)}</time>
                    </div>
                    <p className="text-sm text-slate-600 mt-1">{n.message || n.body || ''}</p>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState message="No transport notifications" />
            )}
          </section>
        </>
      )}
    </div>
  );
}
