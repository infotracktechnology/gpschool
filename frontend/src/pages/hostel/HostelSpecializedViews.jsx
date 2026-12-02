import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardList,
  DoorOpen,
  Moon,
  RefreshCw,
  Save,
  ShieldCheck,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { btnPrimary, btnSecondary, cardCls, EmptyState, Field, inputCls, StatusBadge } from '../inventory/_shared';

const fmtDT = (v) => (v ? String(v).replace('T', ' ').slice(0, 16) : '—');
const fmtDate = (v) => (v ? String(v).slice(0, 10) : '—');

// ==========================================
// 1. ALLOCATIONS + TRANSFERS + CHECKOUT CLEARANCE
// ==========================================
export function HostelAllocationsView({ onError, onNotice }) {
  const [tab, setTab] = useState('allocations');
  const [allocations, setAllocations] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [students, setStudents] = useState([]);
  const [beds, setBeds] = useState([]);
  const [studentQuery, setStudentQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    student_id: '',
    bed_id: '',
    academic_term: 'Term 1 (2026-27)',
    dietary_preference: 'veg',
    allergies: '',
    mess_subscribed: true,
    start_date: new Date().toISOString().slice(0, 10),
    auto_generate_fees: true,
    notes: '',
  });

  const [transferForm, setTransferForm] = useState({
    student_id: '',
    request_type: 'transfer',
    target_bed_id: '',
    reason: '',
  });

  const [clearanceTarget, setClearanceTarget] = useState(null);
  const [clearanceForm, setClearanceForm] = useState({
    asset_damage_check: 'All room furniture, mattress & keys verified intact',
    damage_charge: '0',
    dues_verified: true,
    require_zero_dues: false,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, trRes, bRes, sRes] = await Promise.all([
        api.get('/hostel/resources/allocations'),
        api.get('/hostel/transfers'),
        api.get('/hostel/resources/beds'),
        api.get('/hostel/students'),
      ]);
      setAllocations(aRes.records || []);
      setTransfers(trRes.records || []);
      setBeds(bRes.records || []);
      setStudents(sRes.students || []);
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to load hostel allocations.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const availableBeds = useMemo(() => beds.filter((b) => b.status === 'available'), [beds]);
  const filteredStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => s.student_name?.toLowerCase().includes(q) || s.admission_no?.toLowerCase().includes(q));
  }, [students, studentQuery]);

  const handleAllocate = async (e) => {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      const res = await api.post('/hostel/resources/allocations', {
        ...form,
        student_id: Number(form.student_id),
        bed_id: Number(form.bed_id),
        mess_subscribed: form.mess_subscribed ? 1 : 0,
      });
      const feeCount = res.generated_fees?.length || 0;
      onNotice(`Resident bed allocated successfully${feeCount ? ` (${feeCount} linked fee invoice(s) posted)` : ''}.`);
      setForm((p) => ({ ...p, student_id: '', bed_id: '', allergies: '', notes: '' }));
      await loadAll();
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to allocate bed.');
    } finally {
      setSaving(false);
    }
  };

  const handleTransferSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      await api.post('/hostel/transfers', {
        ...transferForm,
        student_id: Number(transferForm.student_id),
        target_bed_id: transferForm.request_type === 'vacate' ? null : Number(transferForm.target_bed_id),
      });
      onNotice('Room transfer / vacate request created.');
      setTransferForm({ student_id: '', request_type: 'transfer', target_bed_id: '', reason: '' });
      await loadAll();
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Failed to create transfer request.');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewTransfer = async (row, decision) => {
    onError('');
    try {
      await api.post(`/hostel/transfers/${row.id}/review`, { status: decision });
      onNotice(`Transfer request #${row.id} marked ${decision}.`);
      await loadAll();
    } catch (err) {
      onError(err?.data?.message || err?.message || `Failed to ${decision} transfer.`);
    }
  };

  const handleCompleteClearance = async (e) => {
    e.preventDefault();
    if (!clearanceTarget) return;
    setSaving(true);
    onError('');
    try {
      await api.put(`/hostel/allocations/${clearanceTarget.id}/end`, {
        status: 'completed',
        asset_damage_check: clearanceForm.asset_damage_check,
        damage_charge: Number(clearanceForm.damage_charge || 0),
        dues_verified: clearanceForm.dues_verified,
        require_zero_dues: clearanceForm.require_zero_dues,
      });
      onNotice(`Checkout clearance completed for ${clearanceTarget.student_name}; bed released back to inventory.`);
      setClearanceTarget(null);
      await loadAll();
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Checkout clearance failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 w-fit">
        <button type="button" onClick={() => setTab('allocations')} className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'allocations' ? 'bg-brand-600 text-white' : 'text-slate-600'}`}>
          Bed Allocations ({allocations.length})
        </button>
        <button type="button" onClick={() => setTab('transfers')} className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'transfers' ? 'bg-brand-600 text-white' : 'text-slate-600'}`}>
          Transfers & Vacate Queue ({transfers.length})
        </button>
      </div>

      {tab === 'allocations' ? (
        <>
          <form onSubmit={handleAllocate} className={`${cardCls} p-5 space-y-4`}>
            <h2 className="font-bold text-slate-800">Allocate Resident Student to Bed (Gender & Double-Book Protected)</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <Field label="Student" required>
                  <div className="space-y-1.5">
                    <input type="search" value={studentQuery} onChange={(e) => setStudentQuery(e.target.value)} placeholder="Search student name or adm no..." className={inputCls} />
                    <select required className={inputCls} value={form.student_id} onChange={(e) => setForm({ ...form, student_id: e.target.value })}>
                      <option value="">-- Select Student --</option>
                      {filteredStudents.map((s) => (
                        <option key={s.id} value={s.id}>{s.student_name} ({s.admission_no}) · {s.gender || 'N/A'}</option>
                      ))}
                    </select>
                  </div>
                </Field>
              </div>
              <Field label="Available Bed (Hostel / Room)" required>
                <select required className={inputCls} value={form.bed_id} onChange={(e) => setForm({ ...form, bed_id: e.target.value })}>
                  <option value="">-- Select Available Bed ({availableBeds.length} free) --</option>
                  {availableBeds.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.hostel_name} ({b.hostel_type}) · Rm {b.room_number} · Bed {b.bed_number}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Start Date" required>
                <input required type="date" className={inputCls} value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
              </Field>
              <Field label="Academic Term">
                <input className={inputCls} value={form.academic_term} onChange={(e) => setForm({ ...form, academic_term: e.target.value })} />
              </Field>
              <Field label="Dietary Preference">
                <select className={inputCls} value={form.dietary_preference} onChange={(e) => setForm({ ...form, dietary_preference: e.target.value })}>
                  <option value="veg">Vegetarian</option>
                  <option value="non-veg">Non-Vegetarian</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="jain">Jain</option>
                </select>
              </Field>
              <Field label="Food Allergies / Medical Notes">
                <input className={inputCls} value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} placeholder="e.g. Peanut allergy, lactose free" />
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-4 text-xs font-semibold text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.mess_subscribed} onChange={(e) => setForm({ ...form, mess_subscribed: e.target.checked })} />
                  <span>Subscribe to Mess Plan</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.auto_generate_fees} onChange={(e) => setForm({ ...form, auto_generate_fees: e.target.checked })} />
                  <span>Auto-post Room Rent, Caution Deposit & Mess Fees</span>
                </label>
              </div>
              <button type="submit" disabled={saving} className={btnPrimary}><Save className="w-4 h-4" />{saving ? 'Allocating…' : 'Allocate Bed'}</button>
            </div>
          </form>

          {clearanceTarget && (
            <form onSubmit={handleCompleteClearance} className={`${cardCls} p-5 border-2 border-amber-300 bg-amber-50/30 space-y-3`}>
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-900">Vacating & Checkout Clearance — {clearanceTarget.student_name} (Room {clearanceTarget.room_number} · Bed {clearanceTarget.bed_number})</h3>
                <button type="button" onClick={() => setClearanceTarget(null)} className={btnSecondary}><X className="w-4 h-4" /> Cancel</button>
              </div>
              <p className="text-xs text-slate-600">
                Total Billed: ₹{Number(clearanceTarget.total_billed || 0).toLocaleString('en-IN')} · Paid: ₹{Number(clearanceTarget.total_paid || 0).toLocaleString('en-IN')} ·{' '}
                <strong className="text-rose-700">Pending Dues: ₹{Math.max(Number(clearanceTarget.total_billed || 0) - Number(clearanceTarget.total_paid || 0), 0).toLocaleString('en-IN')}</strong>
              </p>
              <div className="grid sm:grid-cols-3 gap-3">
                <Field label="Asset / Furniture Damage Inspection" required>
                  <input required className={inputCls} value={clearanceForm.asset_damage_check} onChange={(e) => setClearanceForm({ ...clearanceForm, asset_damage_check: e.target.value })} />
                </Field>
                <Field label="Damage Recovery Charge (₹)">
                  <input type="number" min="0" step="0.01" className={inputCls} value={clearanceForm.damage_charge} onChange={(e) => setClearanceForm({ ...clearanceForm, damage_charge: e.target.value })} />
                </Field>
                <div className="flex flex-col justify-end gap-1.5 text-xs font-semibold text-slate-700 pb-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={clearanceForm.require_zero_dues} onChange={(e) => setClearanceForm({ ...clearanceForm, require_zero_dues: e.target.checked })} />
                    <span>Block checkout if dues pending</span>
                  </label>
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className={btnPrimary}><Check className="w-4 h-4" />Verify & Complete Checkout</button>
              </div>
            </form>
          )}

          <section className={`${cardCls} overflow-hidden`}>
            <div className="p-4 border-b border-slate-100"><h2 className="font-bold text-slate-800">Resident Bed Allocations ({allocations.length})</h2></div>
            {loading ? <div className="p-10 text-center text-sm text-slate-500">Loading…</div> : allocations.length === 0 ? <EmptyState message="No resident allocations found." /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Resident</th>
                      <th className="px-4 py-3">Hostel / Room / Bed</th>
                      <th className="px-4 py-3">Diet / Allergies</th>
                      <th className="px-4 py-3">Start Date</th>
                      <th className="px-4 py-3">Dues (Billed/Paid)</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Clearance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {allocations.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-3">
                          <span className="font-bold text-slate-900 block">{a.student_name}</span>
                          <span className="text-xs font-mono text-slate-500">{a.admission_no} · {a.gender || '—'}</span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className="font-semibold block">{a.hostel_name} · {a.block_name}</span>
                          <span className="text-slate-500">Rm {a.room_number} · Bed {a.bed_number}</span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className="capitalize font-semibold">{a.dietary_preference || 'veg'}</span>
                          {a.allergies && <span className="block text-rose-600 font-semibold">⚠ {a.allergies}</span>}
                        </td>
                        <td className="px-4 py-3 text-xs">{fmtDate(a.start_date)}</td>
                        <td className="px-4 py-3 text-xs font-mono">₹{Number(a.total_billed || 0)} / ₹{Number(a.total_paid || 0)}</td>
                        <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                        <td className="px-4 py-3 text-right">
                          {a.status === 'active' ? (
                            <button type="button" onClick={() => setClearanceTarget(a)} className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold">
                              Checkout Clearance
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">{a.checkout_status}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        <>
          <form onSubmit={handleTransferSubmit} className={`${cardCls} p-5 space-y-3`}>
            <h2 className="font-bold text-slate-800">Create Room Transfer / Exchange / Vacate Request</h2>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Resident Student" required>
                <select required className={inputCls} value={transferForm.student_id} onChange={(e) => setTransferForm({ ...transferForm, student_id: e.target.value })}>
                  <option value="">-- Select Active Resident --</option>
                  {allocations.filter((a) => a.status === 'active').map((a) => (
                    <option key={a.student_id} value={a.student_id}>{a.student_name} (Rm {a.room_number} Bed {a.bed_number})</option>
                  ))}
                </select>
              </Field>
              <Field label="Request Type" required>
                <select className={inputCls} value={transferForm.request_type} onChange={(e) => setTransferForm({ ...transferForm, request_type: e.target.value })}>
                  <option value="transfer">Room Transfer</option>
                  <option value="exchange">Bed Exchange</option>
                  <option value="vacate">Vacate Hostel</option>
                </select>
              </Field>
              {transferForm.request_type !== 'vacate' && (
                <Field label="Target Available Bed" required>
                  <select required className={inputCls} value={transferForm.target_bed_id} onChange={(e) => setTransferForm({ ...transferForm, target_bed_id: e.target.value })}>
                    <option value="">-- Select Target Bed --</option>
                    {availableBeds.map((b) => (
                      <option key={b.id} value={b.id}>{b.hostel_name} · Rm {b.room_number} · Bed {b.bed_number}</option>
                    ))}
                  </select>
                </Field>
              )}
              <div className="sm:col-span-3">
                <Field label="Reason">
                  <input className={inputCls} value={transferForm.reason} onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })} placeholder="Medical, roommate request, room upgrade..." />
                </Field>
              </div>
            </div>
            <div className="flex justify-end"><button type="submit" disabled={saving} className={btnPrimary}>Submit Request</button></div>
          </form>

          <section className={`${cardCls} overflow-hidden`}>
            <div className="p-4 border-b border-slate-100"><h2 className="font-bold text-slate-800">Transfer & Vacate Requests ({transfers.length})</h2></div>
            {transfers.length === 0 ? <EmptyState message="No transfer requests found." /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr><th className="px-4 py-3">Student</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Target Bed</th><th className="px-4 py-3">Reason</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transfers.map((tr) => (
                      <tr key={tr.id}>
                        <td className="px-4 py-3 font-bold">{tr.student_name} <span className="text-xs font-mono text-slate-400">({tr.admission_no})</span></td>
                        <td className="px-4 py-3 capitalize text-xs font-bold">{tr.request_type}</td>
                        <td className="px-4 py-3 text-xs">{tr.target_room_number ? `${tr.target_hostel_name} · Rm ${tr.target_room_number} · ${tr.target_bed_number}` : 'Vacate'}</td>
                        <td className="px-4 py-3 text-xs">{tr.reason || '—'}</td>
                        <td className="px-4 py-3"><StatusBadge status={tr.status} /></td>
                        <td className="px-4 py-3 text-right space-x-2">
                          {tr.status === 'pending' && <>
                            <button type="button" onClick={() => handleReviewTransfer(tr, 'approved')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold">Approve</button>
                            <button type="button" onClick={() => handleReviewTransfer(tr, 'rejected')} className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">Reject</button>
                          </>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

// ==========================================
// 2. NIGHT ROLL-CALL VIEW (BLOCK / FLOOR + UNACCOUNTED FLAG)
// ==========================================
export function HostelRollCallView({ onError, onNotice }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [hostelId, setHostelId] = useState('');
  const [blockId, setBlockId] = useState('');
  const [hostels, setHostels] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadFilters = useCallback(async () => {
    const [hRes, bRes] = await Promise.all([api.get('/hostel/resources/hostels'), api.get('/hostel/resources/blocks')]);
    setHostels(hRes.records || []);
    setBlocks(bRes.records || []);
  }, []);

  const loadRoster = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ date });
      if (hostelId) qs.set('hostel_id', hostelId);
      if (blockId) qs.set('block_id', blockId);
      const res = await api.get(`/hostel/roll-call?${qs.toString()}`);
      setStudents(res.students || []);
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to load roll-call roster.');
    } finally {
      setLoading(false);
    }
  }, [date, hostelId, blockId, onError]);

  useEffect(() => { loadFilters(); }, [loadFilters]);
  useEffect(() => { loadRoster(); }, [loadRoster]);

  const markStatus = async (student, status) => {
    onError('');
    try {
      const res = await api.post('/hostel/roll-call', {
        date,
        student_id: student.student_id,
        hostel_id: student.hostel_id,
        block_id: student.block_id,
        floor_id: student.floor_id,
        bed_id: student.bed_id,
        status,
      });
      if (res.unaccounted_count > 0) {
        onNotice(`⚠ Alert: ${student.student_name} marked ABSENT without an approved gate pass (flagged Unaccounted & alert triggered).`);
      } else {
        onNotice(`Marked ${student.student_name} as ${status.replace('_', ' ')}.`);
      }
      await loadRoster();
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to save roll-call status.');
    }
  };

  return (
    <div className="space-y-4">
      <div className={`${cardCls} p-4 grid sm:grid-cols-3 gap-3`}>
        <Field label="Roll-Call Date">
          <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Filter Hostel">
          <select className={inputCls} value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
            <option value="">All Hostels</option>
            {hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        </Field>
        <Field label="Filter Block">
          <select className={inputCls} value={blockId} onChange={(e) => setBlockId(e.target.value)}>
            <option value="">All Blocks</option>
            {blocks.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.hostel_name})</option>)}
          </select>
        </Field>
      </div>

      <section className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-bold text-slate-800 flex items-center gap-2"><Moon className="w-4 h-4 text-indigo-600" />Night Roll-Call Roster ({students.length} residents)</h2>
          <button type="button" onClick={loadRoster} className={btnSecondary}><RefreshCw className="w-4 h-4" /> Refresh</button>
        </div>
        {loading ? <div className="p-10 text-center text-sm text-slate-500">Loading residents…</div> : students.length === 0 ? <EmptyState message="No active hostel residents match the filter." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Resident Student</th>
                  <th className="px-4 py-3">Approved Outpass?</th>
                  <th className="px-4 py-3">Roll-Call Status</th>
                  <th className="px-4 py-3 text-right">Mark Roll-Call</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((st) => (
                  <tr key={st.student_id} className={st.is_unaccounted ? 'bg-rose-50/70' : ''}>
                    <td className="px-4 py-3 text-xs">{st.hostel_name} · {st.block_name} · Rm {st.room_number} ({st.bed_number})</td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900 block">{st.student_name}</span>
                      <span className="text-xs font-mono text-slate-400">{st.admission_no}</span>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {st.active_gate_pass_id ? <StatusBadge status="active" label={`${st.gate_pass_status} (${st.pass_type})`} /> : <span className="text-slate-400">None</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        {st.roll_status ? <StatusBadge status={st.roll_status === 'absent' ? 'cancelled' : 'active'} label={st.roll_status.replace('_', ' ')} /> : <span className="text-xs text-slate-400">Pending</span>}
                        {Boolean(st.is_unaccounted) && <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Unaccounted</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button type="button" onClick={() => markStatus(st, 'present')} className={`px-2.5 py-1 rounded-lg text-xs font-bold ${st.roll_status === 'present' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700'}`}>Present</button>
                      <button type="button" onClick={() => markStatus(st, 'on_outpass')} className={`px-2.5 py-1 rounded-lg text-xs font-bold ${st.roll_status === 'on_outpass' ? 'bg-sky-600 text-white' : 'bg-sky-50 text-sky-700'}`}>On Outpass</button>
                      <button type="button" onClick={() => markStatus(st, 'absent')} className={`px-2.5 py-1 rounded-lg text-xs font-bold ${st.roll_status === 'absent' ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700'}`}>Absent</button>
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

// ==========================================
// 3. MESS MENU + DAILY MEAL ATTENDANCE
// ==========================================
export function HostelMessView({ onError, onNotice }) {
  const [tab, setTab] = useState('menu');
  const [hostels, setHostels] = useState([]);
  const [menus, setMenus] = useState([]);
  const [mealStudents, setMealStudents] = useState([]);
  const [menuForm, setMenuForm] = useState({
    hostel_id: '',
    menu_date: new Date().toISOString().slice(0, 10),
    meal_type: 'breakfast',
    menu: '',
    dietary_tags: 'Veg, Gluten-Free option',
    notes: '',
  });
  const [attFilter, setAttFilter] = useState({
    date: new Date().toISOString().slice(0, 10),
    meal_type: 'breakfast',
    hostel_id: '',
  });

  const loadData = useCallback(async () => {
    try {
      const [hRes, mRes] = await Promise.all([api.get('/hostel/resources/hostels'), api.get('/hostel/resources/mess')]);
      setHostels(hRes.records || []);
      setMenus(mRes.records || []);
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to load mess menus.');
    }
  }, [onError]);

  const loadMealAttendance = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ date: attFilter.date, meal_type: attFilter.meal_type });
      if (attFilter.hostel_id) qs.set('hostel_id', attFilter.hostel_id);
      const res = await api.get(`/hostel/mess/attendance?${qs.toString()}`);
      setMealStudents(res.students || []);
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to load mess attendance.');
    }
  }, [attFilter, onError]);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => { if (tab === 'attendance') loadMealAttendance(); }, [tab, loadMealAttendance]);

  const saveMenu = async (e) => {
    e.preventDefault();
    onError('');
    try {
      await api.post('/hostel/resources/mess', { ...menuForm, hostel_id: Number(menuForm.hostel_id) });
      onNotice('Mess menu saved.');
      setMenuForm((p) => ({ ...p, menu: '', notes: '' }));
      await loadData();
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Failed to save mess menu.');
    }
  };

  const markMeal = async (st, status) => {
    onError('');
    try {
      await api.post('/hostel/mess/attendance', {
        date: attFilter.date,
        meal_type: attFilter.meal_type,
        student_id: st.student_id,
        hostel_id: st.hostel_id,
        status,
      });
      setMealStudents((prev) => prev.map((x) => (x.student_id === st.student_id ? { ...x, meal_status: status } : x)));
      onNotice(`Marked ${st.student_name} ${status} for ${attFilter.meal_type}.`);
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Failed to mark meal attendance.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 w-fit">
        <button type="button" onClick={() => setTab('menu')} className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'menu' ? 'bg-brand-600 text-white' : 'text-slate-600'}`}>Mess Menu Planner</button>
        <button type="button" onClick={() => setTab('attendance')} className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === 'attendance' ? 'bg-brand-600 text-white' : 'text-slate-600'}`}>Daily Meal Attendance</button>
      </div>

      {tab === 'menu' ? (
        <>
          <form onSubmit={saveMenu} className={`${cardCls} p-5 space-y-3`}>
            <h2 className="font-bold text-slate-800 flex items-center gap-2"><Utensils className="w-4 h-4 text-indigo-600" />Plan Daily / Weekly Mess Menu</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Field label="Hostel" required>
                <select required className={inputCls} value={menuForm.hostel_id} onChange={(e) => setMenuForm({ ...menuForm, hostel_id: e.target.value })}>
                  <option value="">-- Select Hostel --</option>
                  {hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                </select>
              </Field>
              <Field label="Date" required><input required type="date" className={inputCls} value={menuForm.menu_date} onChange={(e) => setMenuForm({ ...menuForm, menu_date: e.target.value })} /></Field>
              <Field label="Meal Type" required>
                <select className={inputCls} value={menuForm.meal_type} onChange={(e) => setMenuForm({ ...menuForm, meal_type: e.target.value })}>
                  <option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="snacks">Snacks</option><option value="dinner">Dinner</option>
                </select>
              </Field>
              <Field label="Dietary Tags"><input className={inputCls} value={menuForm.dietary_tags} onChange={(e) => setMenuForm({ ...menuForm, dietary_tags: e.target.value })} /></Field>
              <div className="sm:col-span-2 lg:col-span-4">
                <Field label="Menu Items" required><input required className={inputCls} value={menuForm.menu} onChange={(e) => setMenuForm({ ...menuForm, menu: e.target.value })} placeholder="Idli, Sambar, Coconut Chutney, Milk / Tea" /></Field>
              </div>
            </div>
            <div className="flex justify-end"><button type="submit" className={btnPrimary}>Save Meal Menu</button></div>
          </form>

          <section className={`${cardCls} overflow-hidden`}>
            <div className="p-4 border-b border-slate-100"><h2 className="font-bold text-slate-800">Scheduled Menus ({menus.length})</h2></div>
            {menus.length === 0 ? <EmptyState message="No mess menu items logged yet." /> : (
              <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Date</th><th className="px-4 py-3">Hostel</th><th className="px-4 py-3">Meal</th><th className="px-4 py-3">Menu</th><th className="px-4 py-3">Dietary Tags</th></tr></thead><tbody className="divide-y divide-slate-100">{menus.map((m) => <tr key={m.id}><td className="px-4 py-3 text-xs">{fmtDate(m.menu_date)}</td><td className="px-4 py-3 text-xs font-semibold">{m.hostel_name}</td><td className="px-4 py-3 capitalize font-bold text-xs">{m.meal_type}</td><td className="px-4 py-3 text-xs">{m.menu}</td><td className="px-4 py-3 text-xs text-emerald-700">{m.dietary_tags || '—'}</td></tr>)}</tbody></table></div>
            )}
          </section>
        </>
      ) : (
        <>
          <div className={`${cardCls} p-4 grid sm:grid-cols-3 gap-3`}>
            <Field label="Meal Date"><input type="date" className={inputCls} value={attFilter.date} onChange={(e) => setAttFilter({ ...attFilter, date: e.target.value })} /></Field>
            <Field label="Meal Session">
              <select className={inputCls} value={attFilter.meal_type} onChange={(e) => setAttFilter({ ...attFilter, meal_type: e.target.value })}>
                <option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="snacks">Snacks</option><option value="dinner">Dinner</option>
              </select>
            </Field>
            <Field label="Hostel">
              <select className={inputCls} value={attFilter.hostel_id} onChange={(e) => setAttFilter({ ...attFilter, hostel_id: e.target.value })}>
                <option value="">All Hostels</option>
                {hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </Field>
          </div>
          <section className={`${cardCls} overflow-hidden`}>
            <div className="p-4 border-b border-slate-100"><h2 className="font-bold text-slate-800">Mess Subscribers Roster ({mealStudents.length})</h2></div>
            {mealStudents.length === 0 ? <EmptyState message="No mess-subscribed residents found." /> : (
              <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Student</th><th className="px-4 py-3">Room</th><th className="px-4 py-3">Diet & Allergies</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Mark</th></tr></thead><tbody className="divide-y divide-slate-100">{mealStudents.map((st) => (
                <tr key={st.student_id}>
                  <td className="px-4 py-3 font-bold">{st.student_name} <span className="text-xs font-mono text-slate-400">({st.admission_no})</span></td>
                  <td className="px-4 py-3 text-xs">{st.hostel_name} · Rm {st.room_number}</td>
                  <td className="px-4 py-3 text-xs capitalize">{st.dietary_preference || 'veg'} {st.allergies ? <span className="text-rose-600 font-bold">· ⚠ {st.allergies}</span> : ''}</td>
                  <td className="px-4 py-3">{st.meal_status ? <StatusBadge status={st.meal_status === 'skipped' ? 'pending' : 'active'} label={st.meal_status} /> : <span className="text-xs text-slate-400">Unmarked</span>}</td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button type="button" onClick={() => markMeal(st, 'present')} className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-xs">Present</button>
                    <button type="button" onClick={() => markMeal(st, 'skipped')} className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 font-bold text-xs">Skipped</button>
                  </td>
                </tr>
              ))}</tbody></table></div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

// ==========================================
// 4. DIGITAL GATE PASS WORKFLOW (CONSENT -> WARDEN -> CHECKOUT -> CHECKIN)
// ==========================================
export function HostelGatePassesView({ onError, onNotice }) {
  const [passes, setPasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [form, setForm] = useState({
    student_id: '', pass_type: 'day_outing', reason: '', departure_at: '', expected_return_at: '', parent_consent_status: 'pending',
  });

  const loadAll = useCallback(async () => {
    try {
      const [gpRes, sRes] = await Promise.all([api.get('/hostel/resources/gate-passes'), api.get('/hostel/students')]);
      setPasses(gpRes.records || []);
      setStudents(sRes.students || []);
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to load gate passes.');
    }
  }, [onError]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    onError('');
    try {
      await api.post('/hostel/resources/gate-passes', {
        ...form,
        student_id: Number(form.student_id),
        departure_at: form.departure_at.replace('T', ' '),
        expected_return_at: form.expected_return_at.replace('T', ' '),
      });
      onNotice('Digital gate pass request created.');
      setForm({ student_id: '', pass_type: 'day_outing', reason: '', departure_at: '', expected_return_at: '', parent_consent_status: 'pending' });
      await loadAll();
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to create gate pass.');
    }
  };

  const act = async (endpoint, body, msg) => {
    onError('');
    try {
      await api.post(endpoint, body);
      onNotice(msg);
      await loadAll();
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Action failed.');
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className={`${cardCls} p-5 space-y-3`}>
        <h2 className="font-bold text-slate-800 flex items-center gap-2"><DoorOpen className="w-4 h-4 text-amber-600" />Issue / Request Digital Gate Pass</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <Field label="Resident Student" required>
            <select required className={inputCls} value={form.student_id} onChange={(e) => setForm({ ...form, student_id: e.target.value })}>
              <option value="">-- Select Student --</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.student_name} ({s.admission_no})</option>)}
            </select>
          </Field>
          <Field label="Outpass Type" required>
            <select className={inputCls} value={form.pass_type} onChange={(e) => setForm({ ...form, pass_type: e.target.value })}>
              <option value="day_outing">Day Outing</option>
              <option value="weekend_home_visit">Weekend Home Visit</option>
              <option value="medical">Medical Visit</option>
              <option value="emergency">Emergency</option>
            </select>
          </Field>
          <Field label="Parent Consent">
            <select className={inputCls} value={form.parent_consent_status} onChange={(e) => setForm({ ...form, parent_consent_status: e.target.value })}>
              <option value="pending">Pending Parent Consent</option>
              <option value="approved">Verified Parent Consent</option>
            </select>
          </Field>
          <Field label="Departure" required><input required type="datetime-local" className={inputCls} value={form.departure_at} onChange={(e) => setForm({ ...form, departure_at: e.target.value })} /></Field>
          <Field label="Expected Return" required><input required type="datetime-local" className={inputCls} value={form.expected_return_at} onChange={(e) => setForm({ ...form, expected_return_at: e.target.value })} /></Field>
          <Field label="Reason" required><input required className={inputCls} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Family function / Doctor visit..." /></Field>
        </div>
        <div className="flex justify-end"><button type="submit" className={btnPrimary}>Submit Gate Pass</button></div>
      </form>

      <section className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-slate-100"><h2 className="font-bold text-slate-800">Outpass Queue & Gate Movements ({passes.length})</h2></div>
        {passes.length === 0 ? <EmptyState message="No gate passes found." /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Student</th><th className="px-4 py-3">Type & Reason</th><th className="px-4 py-3">Planned / Actual Window</th><th className="px-4 py-3">Parent Consent</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Workflow Actions</th></tr></thead><tbody className="divide-y divide-slate-100">
            {passes.map((gp) => (
              <tr key={gp.id}>
                <td className="px-4 py-3 font-bold">{gp.student_name} <span className="text-xs font-mono text-slate-400">({gp.admission_no})</span></td>
                <td className="px-4 py-3 text-xs"><span className="capitalize font-bold block">{String(gp.pass_type || 'outing').replace(/_/g, ' ')}</span><span className="text-slate-600">{gp.reason}</span></td>
                <td className="px-4 py-3 text-xs">
                  <span>{fmtDT(gp.departure_at)} → {fmtDT(gp.expected_return_at)}</span>
                  {(gp.actual_departure_at || gp.actual_return_at) && <span className="block text-emerald-700">Actual: {fmtDT(gp.actual_departure_at)} / {fmtDT(gp.actual_return_at)}</span>}
                </td>
                <td className="px-4 py-3"><StatusBadge status={gp.parent_consent_status === 'approved' ? 'active' : 'pending'} label={gp.parent_consent_status} /></td>
                <td className="px-4 py-3"><StatusBadge status={gp.status} /></td>
                <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                  {gp.status === 'pending' && gp.parent_consent_status === 'pending' && (
                    <button type="button" onClick={() => act(`/hostel/gate-passes/${gp.id}/parent-consent`, { consent: 'approved' }, 'Parent consent recorded.')} className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">Parent Consent</button>
                  )}
                  {gp.status === 'pending' && <>
                    <button type="button" onClick={() => act(`/hostel/gate-passes/${gp.id}/review`, { status: 'approved' }, 'Warden approved outpass.')} className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold">Approve</button>
                    <button type="button" onClick={() => act(`/hostel/gate-passes/${gp.id}/review`, { status: 'rejected' }, 'Outpass rejected.')} className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">Reject</button>
                  </>}
                  {gp.status === 'approved' && (
                    <button type="button" onClick={() => act(`/hostel/gate-passes/${gp.id}/checkout`, {}, 'Security gate check-out recorded.')} className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-bold">Gate Check-Out</button>
                  )}
                  {gp.status === 'departed' && (
                    <button type="button" onClick={() => act(`/hostel/gate-passes/${gp.id}/return`, {}, 'Security gate check-in recorded.')} className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-xs font-bold">Gate Check-In</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </section>
    </div>
  );
}

// ==========================================
// 5. HOSTEL VISITOR REGISTER
// ==========================================
export function HostelVisitorsView({ onError, onNotice }) {
  const [visitors, setVisitors] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [students, setStudents] = useState([]);
  const [form, setForm] = useState({
    hostel_id: '', student_id: '', visitor_name: '', relationship: 'Parent', phone: '', id_proof_type: 'Aadhaar', id_proof_ref: '', purpose: '',
  });

  const loadAll = useCallback(async () => {
    try {
      const [vRes, hRes, sRes] = await Promise.all([
        api.get('/hostel/resources/visitors'),
        api.get('/hostel/resources/hostels'),
        api.get('/hostel/students'),
      ]);
      setVisitors(vRes.records || []);
      setHostels(hRes.records || []);
      setStudents(sRes.students || []);
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to load hostel visitors.');
    }
  }, [onError]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    onError('');
    try {
      await api.post('/hostel/resources/visitors', {
        ...form,
        hostel_id: form.hostel_id ? Number(form.hostel_id) : null,
        student_id: Number(form.student_id),
      });
      onNotice('Hostel visitor entry logged.');
      setForm({ hostel_id: '', student_id: '', visitor_name: '', relationship: 'Parent', phone: '', id_proof_type: 'Aadhaar', id_proof_ref: '', purpose: '' });
      await loadAll();
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Unable to log visitor.');
    }
  };

  const act = async (endpoint, body, msg) => {
    onError('');
    try {
      await api.post(endpoint, body);
      onNotice(msg);
      await loadAll();
    } catch (err) {
      onError(err?.data?.message || err?.message || 'Action failed.');
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className={`${cardCls} p-5 space-y-3`}>
        <h2 className="font-bold text-slate-800 flex items-center gap-2"><Users className="w-4 h-4 text-sky-600" />Register Hostel Visitor</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Hostel">
            <select className={inputCls} value={form.hostel_id} onChange={(e) => setForm({ ...form, hostel_id: e.target.value })}>
              <option value="">-- Optional --</option>
              {hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </Field>
          <Field label="Resident Student" required>
            <select required className={inputCls} value={form.student_id} onChange={(e) => setForm({ ...form, student_id: e.target.value })}>
              <option value="">-- Select Student --</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.student_name} ({s.admission_no})</option>)}
            </select>
          </Field>
          <Field label="Visitor Name" required><input required className={inputCls} value={form.visitor_name} onChange={(e) => setForm({ ...form, visitor_name: e.target.value })} /></Field>
          <Field label="Relationship" required><input required className={inputCls} value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })} /></Field>
          <Field label="Phone"><input className={inputCls} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="ID Proof Type"><input className={inputCls} value={form.id_proof_type} onChange={(e) => setForm({ ...form, id_proof_type: e.target.value })} /></Field>
          <Field label="ID Proof Number"><input className={inputCls} value={form.id_proof_ref} onChange={(e) => setForm({ ...form, id_proof_ref: e.target.value })} /></Field>
          <Field label="Purpose of Visit" required><input required className={inputCls} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} /></Field>
        </div>
        <div className="flex justify-end"><button type="submit" className={btnPrimary}>Log Visitor Entry</button></div>
      </form>

      <section className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-slate-100"><h2 className="font-bold text-slate-800">Hostel Visitor Log ({visitors.length})</h2></div>
        {visitors.length === 0 ? <EmptyState message="No hostel visitors logged yet." /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Visitor</th><th className="px-4 py-3">Resident Student</th><th className="px-4 py-3">ID Proof & Purpose</th><th className="px-4 py-3">Entry / Exit</th><th className="px-4 py-3">Warden Approval</th><th className="px-4 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">
            {visitors.map((v) => (
              <tr key={v.id}>
                <td className="px-4 py-3"><span className="font-bold block">{v.visitor_name}</span><span className="text-xs text-slate-500">{v.relationship} · {v.phone || 'No phone'}</span></td>
                <td className="px-4 py-3 font-semibold text-xs">{v.student_name} ({v.admission_no})</td>
                <td className="px-4 py-3 text-xs">{v.id_proof_type}: {v.id_proof_ref || '—'} · {v.purpose}</td>
                <td className="px-4 py-3 text-xs">{fmtDT(v.entry_time)} {v.exit_time ? `→ ${fmtDT(v.exit_time)}` : ''}</td>
                <td className="px-4 py-3"><StatusBadge status={v.warden_approval_status} /></td>
                <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                  {v.warden_approval_status === 'pending' && <>
                    <button type="button" onClick={() => act(`/hostel/visitors/${v.id}/review`, { status: 'approved' }, 'Visitor approved by Warden.')} className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold">Approve</button>
                    <button type="button" onClick={() => act(`/hostel/visitors/${v.id}/review`, { status: 'rejected' }, 'Visitor rejected.')} className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">Reject</button>
                  </>}
                  {!v.exit_time && (
                    <button type="button" onClick={() => act(`/hostel/visitors/${v.id}/exit`, {}, 'Visitor exit recorded.')} className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">Mark Exit</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </section>
    </div>
  );
}
