import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, ClipboardList, RefreshCw, Save, Search, Users, X, Zap } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, EmptyState, Field, StatusBadge, inputCls, btnPrimary, btnSecondary, cardCls } from '../inventory/_shared';
import { transportService } from '../../services/transportService';
import { canManageTransport, formatDateVal, rowsFrom, scopeParams, toInputDate } from './_shared';

export function Allocations() {
  const { user, selectedBranch, selectedAcademicYear } = useAuth();
  const writable = canManageTransport(user);
  const scope = scopeParams(selectedBranch, selectedAcademicYear);

  const [tab, setTab] = useState('allocations'); // 'allocations' | 'requests'
  const [allocations, setAllocations] = useState([]);
  const [requests, setRequests] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [editingId, setEditingId] = useState(null);

  const [form, setForm] = useState({
    student_id: '',
    route_id: '',
    stop_id: '',
    allocation_mode: 'both',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: '',
    status: 'active',
    auto_generate_fee: true,
    fee_frequency: 'monthly',
    notes: '',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [allocRes, reqRes, routeRes, stuRes] = await Promise.all([
        transportService.getAllocations(scope),
        transportService.getRequests(scope),
        transportService.getRoutes(scope),
        transportService.getStudentsList(scope).catch(() => ({ students: [] })),
      ]);
      setAllocations(rowsFrom(allocRes, 'allocations'));
      setRequests(rowsFrom(reqRes, 'requests'));
      setRoutes(rowsFrom(routeRes, 'routes'));
      setStudents(stuRes?.students || stuRes?.data || []);
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to load student transport allocations.');
    } finally {
      setLoading(false);
    }
  }, [scope.branch_id, scope.academic_year_id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const selectedRoute = useMemo(
    () => routes.find((r) => String(r.id) === String(form.route_id)) || null,
    [routes, form.route_id]
  );

  const availableStops = useMemo(() => selectedRoute?.stops || [], [selectedRoute]);
  const selectedStop = useMemo(
    () => availableStops.find((s) => String(s.id) === String(form.stop_id)) || null,
    [availableStops, form.stop_id]
  );

  const filteredStudentsPicker = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return students.slice(0, 200);
    return students.filter(
      (s) => s.student_name?.toLowerCase().includes(q) || s.admission_no?.toLowerCase().includes(q)
    );
  }, [students, studentQuery]);

  const visibleAllocations = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allocations;
    return allocations.filter((a) =>
      [a.student_name, a.admission_number, a.route_name, a.stop_name, a.vehicle_registration]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [allocations, search]);

  const pendingReqCount = requests.filter((r) => r.status === 'pending').length;

  const resetForm = () => {
    setEditingId(null);
    setForm({
      student_id: '',
      route_id: '',
      stop_id: '',
      allocation_mode: 'both',
      start_date: new Date().toISOString().slice(0, 10),
      end_date: '',
      status: 'active',
      auto_generate_fee: true,
      fee_frequency: 'monthly',
      notes: '',
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        ...form,
        ...scope,
        student_id: Number(form.student_id),
        route_id: Number(form.route_id),
        stop_id: form.stop_id ? Number(form.stop_id) : null,
      };
      if (editingId) {
        await transportService.updateAllocation(editingId, payload);
        setNotice('Student transport allocation updated.');
      } else {
        const res = await transportService.createAllocation(payload);
        setNotice(
          res?.generated_fee
            ? `Student allocated & transport fee generated (${res.generated_fee.fee_name}: ₹${res.generated_fee.amount}).`
            : 'Student allocated successfully.'
        );
      }
      resetForm();
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to save allocation.');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (row) => {
    setEditingId(row.id);
    setForm({
      student_id: String(row.student_id),
      route_id: String(row.route_id),
      stop_id: row.stop_id ? String(row.stop_id) : '',
      allocation_mode: row.allocation_mode || 'both',
      start_date: toInputDate(row.start_date),
      end_date: toInputDate(row.end_date),
      status: row.status || 'active',
      auto_generate_fee: false,
      fee_frequency: 'monthly',
      notes: row.notes || '',
    });
    setTab('allocations');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleReviewRequest = async (reqRow, decision) => {
    const notes = decision === 'rejected'
      ? window.prompt('Reason for rejecting this transport request:', 'Vehicle full / outside service zone')
      : window.prompt('Optional approval note:', 'Approved');
    if (notes === null) return;
    setError('');
    setNotice('');
    try {
      await transportService.reviewRequest(reqRow.id, { status: decision, review_notes: notes, auto_generate_fee: true });
      setNotice(`Request #${reqRow.id} (${reqRow.request_type.replace('_', ' ')}) marked ${decision}.`);
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || `Unable to ${decision} request.`);
    }
  };

  const handleGenerateFeeQuick = async (alloc) => {
    setError('');
    try {
      const res = await transportService.generateFee({ allocation_id: alloc.id, frequency: 'monthly' });
      setNotice(`Generated transport fee: ${res.fee?.fee_name} (₹${res.fee?.amount}).`);
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Failed to generate fee from stop slab.');
    }
  };

  return (
    <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        badge="Transport"
        title="Student Allocations & Transport Requests"
        subtitle="Map students to Routes & Stops with vehicle capacity checks, stop-slab fee linkage, and request approvals."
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

      {/* Mode Tabs */}
      <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 w-fit">
        <button
          type="button"
          onClick={() => setTab('allocations')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
            tab === 'allocations' ? 'bg-brand-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          Active Allocations ({allocations.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('requests')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
            tab === 'requests' ? 'bg-brand-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          Transport Requests ({requests.length})
          {pendingReqCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold">
              {pendingReqCount} pending
            </span>
          )}
        </button>
      </div>

      {tab === 'allocations' ? (
        <>
          {writable && (
            <form onSubmit={handleSubmit} className={`${cardCls} p-5 space-y-4`}>
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-slate-800">{editingId ? 'Edit Student Allocation' : 'Allocate Student to Route & Stop'}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Vehicle seat capacity is strictly enforced upon save.</p>
                </div>
                {editingId && (
                  <button type="button" onClick={resetForm} className={btnSecondary}>
                    <X className="w-4 h-4" />
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <Field label="Student" required hint="Search name or admission no. below to filter">
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        placeholder="Quick filter student..."
                        value={studentQuery}
                        onChange={(e) => setStudentQuery(e.target.value)}
                        className={inputCls}
                      />
                      <select
                        required
                        className={inputCls}
                        value={form.student_id}
                        onChange={(e) => setForm({ ...form, student_id: e.target.value })}
                      >
                        <option value="">-- Select Student --</option>
                        {filteredStudentsPicker.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.student_name} ({s.admission_no}){s.class_name ? ` · ${s.class_name}-${s.section_name}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </Field>
                </div>

                <Field label="Route & Vehicle Occupancy" required>
                  <select
                    required
                    className={inputCls}
                    value={form.route_id}
                    onChange={(e) => setForm({ ...form, route_id: e.target.value, stop_id: '' })}
                  >
                    <option value="">-- Select Route --</option>
                    {routes.map((r) => {
                      const cap = Number(r.vehicle_capacity || 0);
                      const occ = Number(r.occupied_seats || 0);
                      const vac = cap > 0 ? Math.max(cap - occ, 0) : null;
                      return (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.route_code}) {r.vehicle_registration ? `· ${r.vehicle_registration}` : ''} {cap > 0 ? `[${occ}/${cap} · ${vac} free]` : ''}
                        </option>
                      );
                    })}
                  </select>
                </Field>

                <Field label="Stop / Stage & Fee Slab" required>
                  <select
                    required
                    className={inputCls}
                    value={form.stop_id}
                    onChange={(e) => setForm({ ...form, stop_id: e.target.value })}
                    disabled={!form.route_id}
                  >
                    <option value="">{form.route_id ? '-- Select Stop --' : 'Select route first'}</option>
                    {availableStops.map((s) => (
                      <option key={s.id} value={s.id}>
                        #{s.sequence_no} {s.name} {s.zone ? `(${s.zone})` : ''} — ₹{s.fee_slab || 0}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Service Mode" required>
                  <select className={inputCls} value={form.allocation_mode} onChange={(e) => setForm({ ...form, allocation_mode: e.target.value })}>
                    <option value="both">Both Ways (Pickup & Drop)</option>
                    <option value="pickup">Pickup Only</option>
                    <option value="drop">Drop Only</option>
                  </select>
                </Field>

                <Field label="Effective From" required>
                  <input required type="date" className={inputCls} value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
                </Field>

                <Field label="Effective To (Optional)">
                  <input type="date" className={inputCls} value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
                </Field>

                <Field label="Status">
                  <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </Field>

                {!editingId && (
                  <div className="sm:col-span-2 flex items-center gap-3 pt-4">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.auto_generate_fee}
                        onChange={(e) => setForm({ ...form, auto_generate_fee: e.target.checked })}
                        className="rounded text-brand-600"
                      />
                      <span>
                        Auto-generate Transport Fee from Stop Slab
                        {selectedStop ? ` (₹${selectedStop.fee_slab || 0})` : ''}
                      </span>
                    </label>
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button type="submit" disabled={saving} className={btnPrimary}>
                  {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {saving ? 'Saving…' : editingId ? 'Update Allocation' : 'Allocate Student'}
                </button>
              </div>
            </form>
          )}

          {/* Allocations List */}
          <section className={`${cardCls} overflow-hidden`}>
            <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-slate-800">Student Transport Allocations</h2>
                <p className="text-xs text-slate-500">{visibleAllocations.length} allocation(s) in current campus & year</p>
              </div>
              <label className="relative block sm:w-72">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputCls} pl-9`} placeholder="Search student, route, stop..." />
              </label>
            </div>

            {loading ? (
              <div className="p-12 text-center text-sm text-slate-500">Loading allocations…</div>
            ) : visibleAllocations.length === 0 ? (
              <EmptyState icon={Users} message="No student transport allocations recorded yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                      <th className="px-4 py-3 font-semibold">Student</th>
                      <th className="px-4 py-3 font-semibold">Route & Vehicle</th>
                      <th className="px-4 py-3 font-semibold">Stop & Slab</th>
                      <th className="px-4 py-3 font-semibold">Mode</th>
                      <th className="px-4 py-3 font-semibold">Effective Dates</th>
                      <th className="px-4 py-3 font-semibold">Fee Billed / Paid</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      {writable && <th className="px-4 py-3 text-right font-semibold">Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleAllocations.map((row) => (
                      <tr key={row.id} className="border-b border-slate-50 hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <span className="font-bold text-slate-900 block">{row.student_name || `Student #${row.student_id}`}</span>
                          <span className="text-xs font-mono text-slate-500">{row.admission_number || '—'}</span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className="font-semibold text-slate-800 block">{row.route_name || '—'}</span>
                          <span className="text-slate-400">{row.vehicle_registration || 'No vehicle'}</span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className="font-semibold text-slate-800 block">{row.stop_name || '—'}</span>
                          {Number(row.stop_fee_slab) > 0 && <span className="text-emerald-700 font-semibold">₹{row.stop_fee_slab} slab</span>}
                        </td>
                        <td className="px-4 py-3 text-xs capitalize font-semibold">{row.allocation_mode}</td>
                        <td className="px-4 py-3 text-xs">
                          {formatDateVal(row.start_date)} {row.end_date ? `→ ${formatDateVal(row.end_date)}` : ''}
                        </td>
                        <td className="px-4 py-3 text-xs font-mono">
                          ₹{Number(row.total_billed || 0).toLocaleString('en-IN')} / <span className="text-emerald-700">₹{Number(row.total_paid || 0).toLocaleString('en-IN')}</span>
                        </td>
                        <td className="px-4 py-3"><StatusBadge status={row.status} /></td>
                        {writable && (
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                            {row.status === 'active' && (
                              <button
                                type="button"
                                onClick={() => handleGenerateFeeQuick(row)}
                                className="text-xs font-semibold text-emerald-700 hover:underline inline-flex items-center gap-0.5"
                                title="Generate monthly fee from stop slab"
                              >
                                <Zap className="w-3 h-3" /> Bill
                              </button>
                            )}
                            <button type="button" onClick={() => handleEdit(row)} className="text-xs font-semibold text-brand-700 hover:underline">
                              Edit
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        /* TAB 2: REQUEST WORKFLOW */
        <section className={`${cardCls} overflow-hidden`}>
          <div className="p-4 border-b border-slate-100">
            <h2 className="font-bold text-slate-800">Student Transport Requests (Availing / Route Change / Withdrawal)</h2>
            <p className="text-xs text-slate-500 mt-0.5">Approving a request automatically enforces seat capacity and updates allocations.</p>
          </div>
          {loading ? (
            <div className="p-12 text-center text-sm text-slate-500">Loading requests…</div>
          ) : requests.length === 0 ? (
            <EmptyState icon={ClipboardList} message="No student transport requests found." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                    <th className="px-4 py-3 font-semibold">Student</th>
                    <th className="px-4 py-3 font-semibold">Request Type</th>
                    <th className="px-4 py-3 font-semibold">Target Route & Stop</th>
                    <th className="px-4 py-3 font-semibold">Effective Date</th>
                    <th className="px-4 py-3 font-semibold">Reason</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    {writable && <th className="px-4 py-3 text-right font-semibold">Review</th>}
                  </tr>
                </thead>
                <tbody>
                  {requests.map((r) => (
                    <tr key={r.id} className="border-b border-slate-50 hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <span className="font-bold text-slate-900 block">{r.student_name}</span>
                        <span className="text-xs font-mono text-slate-500">{r.admission_no}</span>
                      </td>
                      <td className="px-4 py-3 text-xs font-bold capitalize">{String(r.request_type).replace('_', ' ')}</td>
                      <td className="px-4 py-3 text-xs">
                        {r.requested_route_name ? `${r.requested_route_name} · ${r.requested_stop_name || 'Any Stop'}` : 'N/A (Withdrawal)'}
                        <span className="block text-slate-400 capitalize">{r.allocation_mode}</span>
                      </td>
                      <td className="px-4 py-3 text-xs">{formatDateVal(r.effective_date)}</td>
                      <td className="px-4 py-3 text-xs max-w-xs truncate" title={r.reason}>{r.reason || '—'}</td>
                      <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                      {writable && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {r.status === 'pending' ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleReviewRequest(r, 'approved')}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                              >
                                <Check className="w-3.5 h-3.5" /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReviewRequest(r, 'rejected')}
                                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1"
                              >
                                <X className="w-3.5 h-3.5" /> Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">{r.review_notes || 'Reviewed'}</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
