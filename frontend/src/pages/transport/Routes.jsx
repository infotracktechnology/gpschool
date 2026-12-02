import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, Plus, RefreshCw, Save, Trash2, X, MapPin } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, EmptyState, Field, StatusBadge, inputCls, btnPrimary, btnSecondary, cardCls } from '../inventory/_shared';
import { transportService } from '../../services/transportService';
import { canManageTransport, rowsFrom, scopeParams } from './_shared';

const emptyStop = (seq = 1) => ({
  sequence_no: seq,
  name: '',
  pickup_time: '',
  drop_time: '',
  distance_km: '',
  zone: '',
  fee_slab: '',
});

const emptyRoute = {
  name: '',
  route_code: '',
  shift: 'both',
  vehicle_id: '',
  driver_id: '',
  attendant_id: '',
  start_time: '',
  end_time: '',
  description: '',
  status: 'active',
};

export function Routes() {
  const { user, selectedBranch, selectedAcademicYear } = useAuth();
  const writable = canManageTransport(user);
  const scope = scopeParams(selectedBranch, selectedAcademicYear);

  const [routes, setRoutes] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [attendants, setAttendants] = useState([]);
  const [form, setForm] = useState(emptyRoute);
  const [stops, setStops] = useState([emptyStop(1)]);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [rRes, vRes, dRes, aRes] = await Promise.all([
        transportService.getRoutes(scope),
        transportService.getVehicles(scope),
        transportService.getDrivers(scope),
        transportService.getAttendants(scope),
      ]);
      setRoutes(rowsFrom(rRes, 'routes'));
      setVehicles(rowsFrom(vRes, 'vehicles'));
      setDrivers(rowsFrom(dRes, 'drivers'));
      setAttendants(rowsFrom(aRes, 'attendants'));
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Failed to load routes & fleet masters.');
    } finally {
      setLoading(false);
    }
  }, [scope.branch_id, scope.academic_year_id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const resetForm = () => {
    setEditingId(null);
    setForm(emptyRoute);
    setStops([emptyStop(1)]);
  };

  const addStopRow = () => {
    setStops((prev) => [...prev, emptyStop(prev.length + 1)]);
  };

  const updateStopRow = (index, key, value) => {
    setStops((prev) => prev.map((row, idx) => (idx === index ? { ...row, [key]: value } : row)));
  };

  const removeStopRow = (index) => {
    setStops((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      return (next.length ? next : [emptyStop(1)]).map((s, i) => ({ ...s, sequence_no: i + 1 }));
    });
  };

  const moveStopRow = (index, dir) => {
    setStops((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy.map((s, i) => ({ ...s, sequence_no: i + 1 }));
    });
  };

  const handleEdit = (route) => {
    setEditingId(route.id);
    setForm({
      name: route.name || '',
      route_code: route.route_code || '',
      shift: route.shift || 'both',
      vehicle_id: route.vehicle_id ? String(route.vehicle_id) : '',
      driver_id: route.driver_id ? String(route.driver_id) : '',
      attendant_id: route.attendant_id ? String(route.attendant_id) : '',
      start_time: route.start_time ? String(route.start_time).slice(0, 5) : '',
      end_time: route.end_time ? String(route.end_time).slice(0, 5) : '',
      description: route.description || '',
      status: route.status || 'active',
    });
    const existingStops = Array.isArray(route.stops) && route.stops.length > 0
      ? route.stops.map((s, idx) => ({
          sequence_no: s.sequence_no || idx + 1,
          name: s.name || '',
          pickup_time: s.pickup_time ? String(s.pickup_time).slice(0, 5) : '',
          drop_time: s.drop_time ? String(s.drop_time).slice(0, 5) : '',
          distance_km: s.distance_km ?? '',
          zone: s.zone || '',
          fee_slab: s.fee_slab ?? '',
        }))
      : [emptyStop(1)];
    setStops(existingStops);
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const cleanStops = stops
        .filter((s) => s.name && s.name.trim())
        .map((s, idx) => ({
          sequence_no: idx + 1,
          name: s.name.trim(),
          pickup_time: s.pickup_time || null,
          drop_time: s.drop_time || null,
          distance_km: s.distance_km !== '' ? Number(s.distance_km) : null,
          zone: s.zone || null,
          fee_slab: s.fee_slab !== '' ? Number(s.fee_slab) : 0,
        }));

      const payload = {
        ...form,
        ...scope,
        vehicle_id: form.vehicle_id ? Number(form.vehicle_id) : null,
        driver_id: form.driver_id ? Number(form.driver_id) : null,
        attendant_id: form.attendant_id ? Number(form.attendant_id) : null,
        stops: cleanStops,
      };

      if (editingId) {
        await transportService.updateRoute(editingId, payload);
        setNotice('Route and ordered stops updated.');
      } else {
        await transportService.createRoute(payload);
        setNotice('Route and ordered stops saved.');
      }
      resetForm();
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to save route.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (route) => {
    if (!window.confirm(`Delete route "${route.name}"?`)) return;
    setError('');
    try {
      await transportService.deleteRoute(route.id);
      setNotice('Route deleted.');
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to delete route.');
    }
  };

  return (
    <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        badge="Transport"
        title="Routes & Ordered Stops (Stages)"
        subtitle="Configure route plans with assigned Vehicle, Driver, Attendant, Shift, and ordered Stops with Fee Slabs."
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

      {writable && (
        <form onSubmit={handleSubmit} className={`${cardCls} p-5 space-y-5`}>
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold text-slate-800">{editingId ? 'Edit Route & Stops' : 'Create Route & Ordered Stops'}</h2>
              <p className="text-xs text-slate-500 mt-0.5">Assign vehicle, crew, shift and zone/distance-based fee slabs per stop.</p>
            </div>
            {editingId && (
              <button type="button" onClick={resetForm} className={btnSecondary}>
                <X className="w-4 h-4" />
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label="Route Name" required>
              <input required className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. North Corridor Express" />
            </Field>
            <Field label="Route Code" required>
              <input required className={inputCls} value={form.route_code} onChange={(e) => setForm({ ...form, route_code: e.target.value })} placeholder="e.g. RT-01" />
            </Field>
            <Field label="Shift">
              <select className={inputCls} value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value })}>
                <option value="both">Both (Morning Pickup & Afternoon Drop)</option>
                <option value="morning_pickup">Morning Pickup Only</option>
                <option value="afternoon_drop">Afternoon Drop Only</option>
              </select>
            </Field>
            <Field label="Status">
              <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </Field>

            <Field label="Assigned Vehicle">
              <select className={inputCls} value={form.vehicle_id} onChange={(e) => setForm({ ...form, vehicle_id: e.target.value })}>
                <option value="">-- Select Vehicle --</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registration_number} ({v.capacity} seats · {v.status})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Assigned Driver">
              <select className={inputCls} value={form.driver_id} onChange={(e) => setForm({ ...form, driver_id: e.target.value })}>
                <option value="">-- Select Driver --</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.phone || 'No phone'})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Bus Attendant / Helper">
              <select className={inputCls} value={form.attendant_id} onChange={(e) => setForm({ ...form, attendant_id: e.target.value })}>
                <option value="">-- Select Attendant --</option>
                {attendants.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.phone || 'No phone'})
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Start Time">
                <input type="time" className={inputCls} value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
              </Field>
              <Field label="End Time">
                <input type="time" className={inputCls} value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
              </Field>
            </div>
          </div>

          {/* Ordered Stops Builder */}
          <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/50 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-brand-600" />
                Ordered Route Stops & Fee Slabs ({stops.length})
              </h3>
              <button type="button" onClick={addStopRow} className="px-3 py-1.5 rounded-xl bg-brand-50 text-brand-700 hover:bg-brand-100 text-xs font-bold flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" />
                Add Stop
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] text-slate-500 border-b border-slate-200">
                    <th className="py-2 pr-2 w-14">Seq</th>
                    <th className="py-2 px-2 min-w-[160px]">Stop / Stage Name *</th>
                    <th className="py-2 px-2">Pickup Time</th>
                    <th className="py-2 px-2">Drop Time</th>
                    <th className="py-2 px-2 w-24">Dist (km)</th>
                    <th className="py-2 px-2 w-28">Zone</th>
                    <th className="py-2 px-2 w-28">Fee Slab (₹)</th>
                    <th className="py-2 pl-2 text-right w-24">Order / Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {stops.map((st, idx) => (
                    <tr key={idx}>
                      <td className="py-2 pr-2 font-mono font-bold text-slate-600">#{idx + 1}</td>
                      <td className="py-2 px-2">
                        <input
                          className={inputCls}
                          value={st.name}
                          onChange={(e) => updateStopRow(idx, 'name', e.target.value)}
                          placeholder="e.g. Five Roads Junction"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input type="time" className={inputCls} value={st.pickup_time} onChange={(e) => updateStopRow(idx, 'pickup_time', e.target.value)} />
                      </td>
                      <td className="py-2 px-2">
                        <input type="time" className={inputCls} value={st.drop_time} onChange={(e) => updateStopRow(idx, 'drop_time', e.target.value)} />
                      </td>
                      <td className="py-2 px-2">
                        <input type="number" step="0.1" min="0" className={inputCls} value={st.distance_km} onChange={(e) => updateStopRow(idx, 'distance_km', e.target.value)} placeholder="5.5" />
                      </td>
                      <td className="py-2 px-2">
                        <input className={inputCls} value={st.zone} onChange={(e) => updateStopRow(idx, 'zone', e.target.value)} placeholder="Zone A" />
                      </td>
                      <td className="py-2 px-2">
                        <input type="number" min="0" step="1" className={inputCls} value={st.fee_slab} onChange={(e) => updateStopRow(idx, 'fee_slab', e.target.value)} placeholder="1500" />
                      </td>
                      <td className="py-2 pl-2 text-right whitespace-nowrap">
                        <button type="button" onClick={() => moveStopRow(idx, -1)} disabled={idx === 0} className="p-1 text-slate-500 hover:text-slate-800 disabled:opacity-30" title="Move Up">
                          <ArrowUp className="w-3.5 h-3.5 inline" />
                        </button>
                        <button type="button" onClick={() => moveStopRow(idx, 1)} disabled={idx === stops.length - 1} className="p-1 text-slate-500 hover:text-slate-800 disabled:opacity-30" title="Move Down">
                          <ArrowDown className="w-3.5 h-3.5 inline" />
                        </button>
                        <button type="button" onClick={() => removeStopRow(idx)} className="p-1 text-rose-500 hover:text-rose-700 ml-1" title="Remove Stop">
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {saving ? 'Saving…' : editingId ? 'Update Route & Stops' : 'Save Route & Stops'}
            </button>
          </div>
        </form>
      )}

      {/* Routes Directory Table */}
      <section className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-slate-800">Configured Routes</h2>
            <p className="text-xs text-slate-500 mt-0.5">{routes.length} active/configured routes</p>
          </div>
        </div>
        {loading ? (
          <div className="p-12 text-center text-sm text-slate-500">Loading routes…</div>
        ) : routes.length === 0 ? (
          <EmptyState icon={MapPin} message="No transport routes configured yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                  <th className="px-4 py-3 font-semibold">Code</th>
                  <th className="px-4 py-3 font-semibold">Route</th>
                  <th className="px-4 py-3 font-semibold">Shift</th>
                  <th className="px-4 py-3 font-semibold">Vehicle & Seats</th>
                  <th className="px-4 py-3 font-semibold">Crew (Driver / Helper)</th>
                  <th className="px-4 py-3 font-semibold">Stops & Fee Slabs</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {writable && <th className="px-4 py-3 text-right font-semibold">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {routes.map((r) => (
                  <tr key={r.id} className="border-b border-slate-50 hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-700">{r.route_code || '—'}</td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900 block">{r.name}</span>
                      <span className="text-xs text-slate-400">{r.start_time || '--:--'} – {r.end_time || '--:--'}</span>
                    </td>
                    <td className="px-4 py-3 text-xs capitalize">{String(r.shift || 'both').replace('_', ' ')}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-semibold text-slate-800 block">{r.vehicle_registration || 'Unassigned'}</span>
                      {r.vehicle_capacity > 0 && (
                        <span className="text-slate-500">{r.occupied_seats || 0}/{r.vehicle_capacity} occupied</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="block text-slate-800">{r.driver_name || 'No Driver'}</span>
                      <span className="block text-slate-400">{r.attendant_name || 'No Attendant'}</span>
                    </td>
                    <td className="px-4 py-3 text-xs max-w-xs">
                      {Array.isArray(r.stops) && r.stops.length > 0 ? (
                        <div className="space-y-0.5">
                          {r.stops.map((s) => (
                            <span key={s.id} className="inline-block mr-1.5 mb-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                              {s.sequence_no}. {s.name} {Number(s.fee_slab) > 0 ? `(₹${s.fee_slab})` : ''}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">No stops</span>
                      )}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                    {writable && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button type="button" onClick={() => handleEdit(r)} className="text-xs font-semibold text-brand-700 hover:underline mr-3">Edit</button>
                        <button type="button" onClick={() => handleDelete(r)} className="text-xs font-semibold text-rose-600 hover:underline">Delete</button>
                      </td>
                    )}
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
