import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CircleDollarSign, RefreshCw, Save, Search, Zap } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, EmptyState, Field, StatusBadge, inputCls, btnPrimary, btnSecondary, cardCls } from '../inventory/_shared';
import { transportService } from '../../services/transportService';
import { canManageTransport, formatDateVal, rowsFrom, scopeParams } from './_shared';

export function Fees() {
  const { user, selectedBranch, selectedAcademicYear } = useAuth();
  const writable = canManageTransport(user);
  const scope = scopeParams(selectedBranch, selectedAcademicYear);

  const [feeRecords, setFeeRecords] = useState([]);
  const [collections, setCollections] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');

  // Quick Collect Payment form
  const [collectForm, setCollectForm] = useState({
    fee_id: '',
    amount: '',
    payment_date: new Date().toISOString().slice(0, 10),
    payment_method: 'UPI',
    receipt_number: '',
    notes: '',
  });

  // Quick Generate Fee form
  const [genForm, setGenForm] = useState({
    allocation_id: '',
    frequency: 'monthly',
    due_date: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
    amount: '',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [feeRes, colRes, allocRes] = await Promise.all([
        transportService.getFeeRecords(scope),
        transportService.getFees(scope),
        transportService.getAllocations({ ...scope, status: 'active' }),
      ]);
      setFeeRecords(rowsFrom(feeRes, 'fees'));
      setCollections(rowsFrom(colRes, 'collections'));
      setAllocations(rowsFrom(allocRes, 'allocations'));
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to load transport fees and collections.');
    } finally {
      setLoading(false);
    }
  }, [scope.branch_id, scope.academic_year_id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const unpaidFees = useMemo(
    () => feeRecords.filter((f) => Number(f.balance || 0) > 0),
    [feeRecords]
  );

  const handleSelectFee = (feeId) => {
    const match = feeRecords.find((f) => String(f.id) === String(feeId));
    setCollectForm((prev) => ({
      ...prev,
      fee_id: feeId,
      amount: match ? String(Number(match.balance || match.amount)) : '',
    }));
  };

  const handleGenerateFee = async (e) => {
    e.preventDefault();
    if (!genForm.allocation_id) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await transportService.generateFee({
        allocation_id: Number(genForm.allocation_id),
        frequency: genForm.frequency,
        due_date: genForm.due_date || null,
        amount: genForm.amount ? Number(genForm.amount) : null,
      });
      setNotice(`Generated fee: ${res.fee?.fee_name} (₹${res.fee?.amount}).`);
      setGenForm((p) => ({ ...p, allocation_id: '', amount: '' }));
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to generate fee from stop slab.');
    } finally {
      setSaving(false);
    }
  };

  const handleCollectSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await transportService.collectFee({
        ...collectForm,
        ...scope,
        fee_id: Number(collectForm.fee_id),
        amount: Number(collectForm.amount),
      });
      setNotice(`Payment collected! Receipt: ${res.receipt_number || 'Saved'} · Remaining balance: ₹${Number(res.outstanding || 0).toFixed(2)}.`);
      setCollectForm({
        fee_id: '',
        amount: '',
        payment_date: new Date().toISOString().slice(0, 10),
        payment_method: 'UPI',
        receipt_number: '',
        notes: '',
      });
      await loadAll();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to record fee payment.');
    } finally {
      setSaving(false);
    }
  };

  const filteredCollections = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return collections;
    return collections.filter((c) =>
      [c.student_name, c.admission_number, c.receipt_number, c.fee_name, c.payment_method]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [collections, search]);

  return (
    <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        badge="Transport"
        title="Transport Fees & Collections"
        subtitle="Generate fees linked to Stop/Zone fee slabs and record auditable transport collections."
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
        <div className="grid lg:grid-cols-2 gap-5">
          {/* Card 1: Generate Fee from Stop Slab */}
          <form onSubmit={handleGenerateFee} className={`${cardCls} p-5 space-y-4`}>
            <div>
              <h2 className="font-bold text-slate-800 flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500" />
                Generate Fee from Stop Slab
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">Bills an active student allocation using their stop slab amount.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Field label="Active Student Allocation" required>
                  <select required className={inputCls} value={genForm.allocation_id} onChange={(e) => setGenForm({ ...genForm, allocation_id: e.target.value })}>
                    <option value="">-- Select Student Allocation --</option>
                    {allocations.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.student_name} ({a.admission_number}) — {a.route_name} / {a.stop_name || 'No Stop'} [Slab ₹{a.stop_fee_slab || 0}]
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Frequency">
                <select className={inputCls} value={genForm.frequency} onChange={(e) => setGenForm({ ...genForm, frequency: e.target.value })}>
                  <option value="monthly">Monthly</option>
                  <option value="term">Term</option>
                  <option value="annual">Annual</option>
                  <option value="one_time">One Time</option>
                </select>
              </Field>
              <Field label="Due Date">
                <input type="date" className={inputCls} value={genForm.due_date} onChange={(e) => setGenForm({ ...genForm, due_date: e.target.value })} />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Custom Amount Override (₹)" hint="Leave empty to auto-calculate from stop slab & mode">
                  <input type="number" min="1" step="0.01" className={inputCls} value={genForm.amount} onChange={(e) => setGenForm({ ...genForm, amount: e.target.value })} placeholder="Auto-computed from stop slab" />
                </Field>
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={saving} className={btnSecondary}>
                <Zap className="w-4 h-4 text-amber-600" />
                Generate Transport Fee
              </button>
            </div>
          </form>

          {/* Card 2: Collect Fee Payment */}
          <form onSubmit={handleCollectSubmit} className={`${cardCls} p-5 space-y-4`}>
            <div>
              <h2 className="font-bold text-slate-800 flex items-center gap-2">
                <CircleDollarSign className="w-4 h-4 text-emerald-600" />
                Collect Transport Fee Payment
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">Select an open fee invoice below to post an auditable receipt.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Field label="Pending Fee Invoice" required>
                  <select required className={inputCls} value={collectForm.fee_id} onChange={(e) => handleSelectFee(e.target.value)}>
                    <option value="">-- Select Open Fee ({unpaidFees.length} due) --</option>
                    {unpaidFees.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.student_name} ({f.admission_number}) · {f.fee_name} — Balance ₹{Number(f.balance || 0).toLocaleString('en-IN')}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Collection Amount (₹)" required>
                <input required type="number" min="0.01" step="0.01" className={inputCls} value={collectForm.amount} onChange={(e) => setCollectForm({ ...collectForm, amount: e.target.value })} />
              </Field>
              <Field label="Payment Date" required>
                <input required type="date" className={inputCls} value={collectForm.payment_date} onChange={(e) => setCollectForm({ ...collectForm, payment_date: e.target.value })} />
              </Field>
              <Field label="Payment Method" required>
                <select className={inputCls} value={collectForm.payment_method} onChange={(e) => setCollectForm({ ...collectForm, payment_method: e.target.value })}>
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Card">Card</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </Field>
              <Field label="Receipt Number (Auto if blank)">
                <input className={inputCls} value={collectForm.receipt_number} onChange={(e) => setCollectForm({ ...collectForm, receipt_number: e.target.value })} placeholder="Auto-generated if blank" />
              </Field>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={saving} className={btnPrimary}>
                <Save className="w-4 h-4" />
                {saving ? 'Posting…' : 'Record Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Billed Fees Ledger */}
      <section className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-slate-100">
          <h2 className="font-bold text-slate-800">Billed Transport Fees ({feeRecords.length})</h2>
        </div>
        {feeRecords.length === 0 ? (
          <EmptyState message="No transport fees billed yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Fee Description</th>
                  <th className="px-4 py-3 font-semibold">Route / Stop</th>
                  <th className="px-4 py-3 font-semibold">Billed</th>
                  <th className="px-4 py-3 font-semibold">Paid</th>
                  <th className="px-4 py-3 font-semibold">Balance</th>
                  <th className="px-4 py-3 font-semibold">Due Date</th>
                  {writable && <th className="px-4 py-3 text-right font-semibold">Quick Pay</th>}
                </tr>
              </thead>
              <tbody>
                {feeRecords.map((f) => (
                  <tr key={f.id} className="border-b border-slate-50 hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900 block">{f.student_name}</span>
                      <span className="text-xs font-mono text-slate-500">{f.admission_number}</span>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-800">{f.fee_name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{f.route_name || '—'} · {f.stop_name || '—'}</td>
                    <td className="px-4 py-3 font-mono text-xs">₹{Number(f.amount || 0).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 font-mono text-xs text-emerald-700">₹{Number(f.paid || 0).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-rose-600">₹{Number(f.balance || 0).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-xs">{formatDateVal(f.due_date)}</td>
                    {writable && (
                      <td className="px-4 py-3 text-right">
                        {Number(f.balance || 0) > 0 ? (
                          <button type="button" onClick={() => handleSelectFee(String(f.id))} className="text-xs font-bold text-brand-700 hover:underline">
                            Collect
                          </button>
                        ) : (
                          <StatusBadge status="active" label="Paid" />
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

      {/* Collections Receipt History */}
      <section className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-bold text-slate-800">Collection Receipts ({filteredCollections.length})</h2>
          <label className="relative block sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputCls} pl-9`} placeholder="Search receipt or student..." />
          </label>
        </div>
        {filteredCollections.length === 0 ? (
          <EmptyState message="No transport fee collections recorded yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                  <th className="px-4 py-3 font-semibold">Receipt #</th>
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Fee</th>
                  <th className="px-4 py-3 font-semibold">Collected</th>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Method</th>
                </tr>
              </thead>
              <tbody>
                {filteredCollections.map((c) => (
                  <tr key={c.id} className="border-b border-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-slate-700">{c.receipt_number || `#${c.id}`}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{c.student_name} <span className="text-xs text-slate-400">({c.admission_number})</span></td>
                    <td className="px-4 py-3 text-xs">{c.fee_name}</td>
                    <td className="px-4 py-3 font-mono font-bold text-emerald-700">₹{Number(c.amount || 0).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-xs">{formatDateVal(c.payment_date)}</td>
                    <td className="px-4 py-3 text-xs">{c.payment_method || '—'}</td>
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
