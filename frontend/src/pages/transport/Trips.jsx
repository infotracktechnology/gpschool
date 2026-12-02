import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Bus, Check, MapPin, Navigation, Play, RefreshCw, Save, Users, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, EmptyState, Field, StatusBadge, inputCls, btnPrimary, btnSecondary, cardCls } from '../inventory/_shared';
import { transportService } from '../../services/transportService';
import { formatDateVal, rowsFrom, scopeParams } from './_shared';

export function Trips() {
  const { selectedBranch, selectedAcademicYear } = useAuth();
  const scope = scopeParams(selectedBranch, selectedAcademicYear);

  const [trips, setTrips] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Selected trip for Daily Attendance Drawer
  const [activeTrip, setActiveTrip] = useState(null);
  const [tripRoster, setTripRoster] = useState([]);
  const [loadingRoster, setLoadingRoster] = useState(false);

  // New trip form
  const [form, setForm] = useState({
    route_id: '',
    vehicle_id: '',
    driver_id: '',
    trip_date: new Date().toISOString().slice(0, 10),
    trip_type: 'pickup',
    status: 'scheduled',
    notes: '',
  });

  // GPS Telemetry Simulator Form
  const [gpsForm, setGpsForm] = useState({
    vehicle_id: '',
    latitude: '11.6643',
    longitude: '78.1460',
    speed: '38',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [tRes, rRes, vRes, dRes] = await Promise.all([
        transportService.getTrips(scope),
        transportService.getRoutes(scope),
        transportService.getVehicles(scope),
        transportService.getDrivers(scope),
      ]);
      setTrips(rowsFrom(tRes, 'trips'));
      setRoutes(rowsFrom(rRes, 'routes'));
      setVehicles(rowsFrom(vRes, 'vehicles'));
      setDrivers(rowsFrom(dRes, 'drivers'));
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to load trips.');
    } finally {
      setLoading(false);
    }
  }, [scope.branch_id, scope.academic_year_id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const handleSelectRoute = (routeId) => {
    const r = routes.find((x) => String(x.id) === String(routeId));
    setForm((prev) => ({
      ...prev,
      route_id: routeId,
      vehicle_id: r?.vehicle_id ? String(r.vehicle_id) : prev.vehicle_id,
      driver_id: r?.driver_id ? String(r.driver_id) : prev.driver_id,
    }));
  };

  const handleCreateTrip = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await transportService.createTrip({
        ...form,
        ...scope,
        route_id: Number(form.route_id),
        vehicle_id: form.vehicle_id ? Number(form.vehicle_id) : null,
        driver_id: form.driver_id ? Number(form.driver_id) : null,
      });
      setNotice('Trip logged successfully.');
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Failed to log trip.');
    } finally {
      setSaving(false);
    }
  };

  const handleTransitionStatus = async (trip, nextStatus) => {
    setError('');
    setNotice('');
    try {
      await transportService.updateTrip(trip.id, { status: nextStatus });
      setNotice(
        nextStatus === 'in_progress'
          ? `Trip started! Parent start notification triggered for ${trip.route_name}.`
          : `Trip status updated to ${nextStatus}.`
      );
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to transition trip status.');
    }
  };

  const openAttendancePanel = async (trip) => {
    setActiveTrip(trip);
    setLoadingRoster(true);
    try {
      const res = await transportService.getTripAttendance(trip.id);
      setTripRoster(res.students || []);
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to load trip roster.');
    } finally {
      setLoadingRoster(false);
    }
  };

  const markStudent = async (student, status) => {
    if (!activeTrip) return;
    setError('');
    try {
      await transportService.markTripAttendance(activeTrip.id, {
        student_id: student.student_id,
        stop_id: student.stop_id,
        status,
        notify_parents: true,
      });
      setTripRoster((prev) =>
        prev.map((s) => (s.student_id === student.student_id ? { ...s, attendance_status: status } : s))
      );
      setNotice(`Marked ${student.student_name} as "${status.replace('_', ' ')}"${status !== 'not_boarded' ? ' & triggered parent notification!' : '.'}`);
      loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to record attendance.');
    }
  };

  const handleGpsPing = async (e) => {
    e.preventDefault();
    if (!gpsForm.vehicle_id) return;
    setError('');
    try {
      const res = await transportService.pingGps({
        vehicle_id: Number(gpsForm.vehicle_id),
        latitude: Number(gpsForm.latitude),
        longitude: Number(gpsForm.longitude),
        speed: Number(gpsForm.speed),
      });
      setNotice(`GPS Telemetry Ping stored for ${res.registration_number}: ${res.latitude}, ${res.longitude} @ ${res.speed} km/h.`);
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Failed to record GPS ping.');
    }
  };

  return (
    <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        badge="Transport"
        title="Daily Trips, Boarding Attendance & GPS Telemetry"
        subtitle="Start/complete trips, record daily student boarding/drop status with automatic parent alerts, and test live GPS pings."
        actions={
          <button type="button" onClick={loadAll} className={btnSecondary}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </p>
      )}

      <div className="grid lg:grid-cols-3 gap-5">
        {/* Schedule / Log Trip */}
        <form onSubmit={handleCreateTrip} className={`${cardCls} p-5 space-y-3 lg:col-span-2`}>
          <h2 className="font-bold text-slate-800">Schedule / Start Trip</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Route" required>
              <select required className={inputCls} value={form.route_id} onChange={(e) => handleSelectRoute(e.target.value)}>
                <option value="">-- Select Route --</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>{r.name} ({r.route_code})</option>
                ))}
              </select>
            </Field>
            <Field label="Vehicle" required>
              <select required className={inputCls} value={form.vehicle_id} onChange={(e) => setForm({ ...form, vehicle_id: e.target.value })}>
                <option value="">-- Select Vehicle --</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>{v.registration_number}</option>
                ))}
              </select>
            </Field>
            <Field label="Driver">
              <select className={inputCls} value={form.driver_id} onChange={(e) => setForm({ ...form, driver_id: e.target.value })}>
                <option value="">-- Select Driver --</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Trip Date" required>
              <input required type="date" className={inputCls} value={form.trip_date} onChange={(e) => setForm({ ...form, trip_date: e.target.value })} />
            </Field>
            <Field label="Direction" required>
              <select className={inputCls} value={form.trip_type} onChange={(e) => setForm({ ...form, trip_type: e.target.value })}>
                <option value="pickup">Morning Pickup</option>
                <option value="drop">Afternoon Drop</option>
              </select>
            </Field>
            <Field label="Initial Status">
              <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="scheduled">Scheduled</option>
                <option value="in_progress">In Progress (Start Now & Alert Parents)</option>
              </select>
            </Field>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={saving} className={btnPrimary}>
              <Save className="w-4 h-4" />
              {saving ? 'Creating…' : 'Create Trip'}
            </button>
          </div>
        </form>

        {/* GPS Webhook Ping Utility */}
        <form onSubmit={handleGpsPing} className={`${cardCls} p-5 space-y-3`}>
          <h2 className="font-bold text-slate-800 flex items-center gap-2">
            <Navigation className="w-4 h-4 text-sky-600" />
            GPS Telemetry Ping
          </h2>
          <p className="text-xs text-slate-500">Webhook endpoint: <code className="text-slate-700 font-mono">POST /api/transport/gps/ping</code></p>
          <Field label="Vehicle" required>
            <select required className={inputCls} value={gpsForm.vehicle_id} onChange={(e) => setGpsForm({ ...gpsForm, vehicle_id: e.target.value })}>
              <option value="">-- Select Vehicle --</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{v.registration_number}</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Lat">
              <input required className={inputCls} value={gpsForm.latitude} onChange={(e) => setGpsForm({ ...gpsForm, latitude: e.target.value })} />
            </Field>
            <Field label="Lng">
              <input required className={inputCls} value={gpsForm.longitude} onChange={(e) => setGpsForm({ ...gpsForm, longitude: e.target.value })} />
            </Field>
            <Field label="Speed">
              <input type="number" className={inputCls} value={gpsForm.speed} onChange={(e) => setGpsForm({ ...gpsForm, speed: e.target.value })} />
            </Field>
          </div>
          <button type="submit" className={`${btnSecondary} w-full justify-center`}>
            <MapPin className="w-4 h-4 text-sky-600" />
            Send GPS Ping
          </button>
        </form>
      </div>

      {/* Daily Trip Attendance Panel */}
      {activeTrip && (
        <section className={`${cardCls} p-5 border-2 border-brand-200 space-y-4`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-brand-600" />
                Trip Boarding & Drop Attendance — {activeTrip.route_name} ({activeTrip.trip_type.toUpperCase()} · {formatDateVal(activeTrip.trip_date)})
              </h2>
              <p className="text-xs text-slate-500">Marking Boarded or Dropped automatically sends a parent notification alert.</p>
            </div>
            <button type="button" onClick={() => setActiveTrip(null)} className={btnSecondary}>
              <X className="w-4 h-4" /> Close
            </button>
          </div>

          {loadingRoster ? (
            <p className="py-6 text-center text-sm text-slate-500">Loading route student roster…</p>
          ) : tripRoster.length === 0 ? (
            <EmptyState message="No active student allocations match this route & trip direction." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b">
                    <th className="py-2 px-3">Stop</th>
                    <th className="py-2 px-3">Student</th>
                    <th className="py-2 px-3">Mode</th>
                    <th className="py-2 px-3">Current Status</th>
                    <th className="py-2 px-3 text-right">Mark Attendance</th>
                  </tr>
                </thead>
                <tbody>
                  {tripRoster.map((st) => (
                    <tr key={st.student_id} className="border-b border-slate-50">
                      <td className="py-2.5 px-3 text-xs font-semibold text-slate-700">{st.stop_name || '—'}</td>
                      <td className="py-2.5 px-3">
                        <span className="font-bold text-slate-900 block">{st.student_name}</span>
                        <span className="text-xs font-mono text-slate-400">{st.admission_no}</span>
                      </td>
                      <td className="py-2.5 px-3 text-xs capitalize">{st.allocation_mode}</td>
                      <td className="py-2.5 px-3">
                        {st.attendance_status ? (
                          <StatusBadge status={st.attendance_status === 'not_boarded' ? 'cancelled' : 'active'} label={st.attendance_status.replace('_', ' ')} />
                        ) : (
                          <span className="text-xs text-slate-400">Pending</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => markStudent(st, 'boarded')}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold ${st.attendance_status === 'boarded' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}
                        >
                          Boarded
                        </button>
                        <button
                          type="button"
                          onClick={() => markStudent(st, 'dropped')}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold ${st.attendance_status === 'dropped' ? 'bg-sky-600 text-white' : 'bg-sky-50 text-sky-700 hover:bg-sky-100'}`}
                        >
                          Dropped
                        </button>
                        <button
                          type="button"
                          onClick={() => markStudent(st, 'not_boarded')}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold ${st.attendance_status === 'not_boarded' ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700 hover:bg-rose-100'}`}
                        >
                          Not Boarded
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Trips Log */}
      <section className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-slate-100">
          <h2 className="font-bold text-slate-800">Trip Runs ({trips.length})</h2>
        </div>
        {loading ? (
          <div className="p-12 text-center text-sm text-slate-500">Loading trips…</div>
        ) : trips.length === 0 ? (
          <EmptyState icon={Bus} message="No transport trips scheduled or logged yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Route & Direction</th>
                  <th className="px-4 py-3 font-semibold">Vehicle & Driver</th>
                  <th className="px-4 py-3 font-semibold">Attendance</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Operations</th>
                </tr>
              </thead>
              <tbody>
                {trips.map((trip) => (
                  <tr key={trip.id} className="border-b border-slate-50 hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs font-mono">{formatDateVal(trip.trip_date)}</td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900 block">{trip.route_name || `Route #${trip.route_id}`}</span>
                      <span className="text-xs text-slate-500 capitalize">{trip.trip_type}</span>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="block font-semibold text-slate-800">{trip.vehicle_registration || '—'}</span>
                      <span className="text-slate-400">{trip.driver_name || 'No driver'}</span>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-semibold text-emerald-700">{trip.boarded_count || 0} boarded</span> ·{' '}
                      <span className="text-sky-700">{trip.dropped_count || 0} dropped</span>
                      <span className="block text-slate-400">{trip.expected_students || 0} expected</span>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={trip.status} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => openAttendancePanel(trip)}
                        className="px-2.5 py-1 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-bold"
                      >
                        Attendance
                      </button>
                      {trip.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() => handleTransitionStatus(trip, 'in_progress')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Play className="w-3 h-3" /> Start
                        </button>
                      )}
                      {trip.status === 'in_progress' && (
                        <button
                          type="button"
                          onClick={() => handleTransitionStatus(trip, 'completed')}
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" /> Complete
                        </button>
                      )}
                    </td>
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
