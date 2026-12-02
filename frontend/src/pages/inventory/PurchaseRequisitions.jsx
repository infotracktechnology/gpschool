import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardList, Plus, CheckCircle, XCircle, ArrowRight, Trash2 } from 'lucide-react';
import { inventoryService } from '../../services/inventoryService';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, StatusBadge, EmptyState, Field, inputCls, btnPrimary, btnSecondary, cardCls, fmtMoney, fmtDate } from './_shared';

export const PurchaseRequisitions = () => {
  const navigate = useNavigate();
  const { branches, selectedBranch, user } = useAuth();
  const branchId = selectedBranch?.id && selectedBranch.id !== 'all' ? selectedBranch.id : '';
  const [prs, setPrs] = useState([]);
  const [items, setItems] = useState([]);
  const [stores, setStores] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [convertPr, setConvertPr] = useState(null);
  const [convertSupplierId, setConvertSupplierId] = useState('');
  const [form, setForm] = useState({
    branch_id: branchId || '',
    store_id: '',
    department_name: '',
    required_by_date: '',
    priority: 'normal',
    justification: '',
  });
  const [lines, setLines] = useState([{ item_id: '', quantity: 1, estimated_unit_price: 0, notes: '' }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const canApprove = ['super_admin', 'admin', 'principal'].includes(user?.role);
  const canConvert = ['super_admin', 'admin', 'principal', 'store_manager', 'procurement_officer'].includes(user?.role);

  const load = async () => {
    try {
      setLoading(true);
      const q = { ...(branchId ? { branch_id: branchId } : {}), ...(statusFilter ? { status: statusFilter } : {}) };
      const [prRes, itRes, stRes, supRes] = await Promise.all([
        inventoryService.getPRs(q),
        inventoryService.getItems({ status: 'active' }),
        inventoryService.getStores(branchId ? { branch_id: branchId } : {}),
        inventoryService.getSuppliers({ status: 'active' }),
      ]);
      if (prRes.success) setPrs(prRes.purchase_requisitions || []);
      if (itRes.success) setItems(itRes.items || []);
      if (stRes.success) setStores(stRes.stores || []);
      if (supRes.success) setSuppliers(supRes.suppliers || []);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [branchId, statusFilter]);

  const setLine = (i, k, v) => {
    const next = [...lines];
    next[i] = { ...next[i], [k]: v };
    if (k === 'item_id') {
      const it = items.find((x) => String(x.id) === String(v));
      if (it) next[i].estimated_unit_price = Number(it.unit_cost) || 0;
    }
    setLines(next);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    const validLines = lines.filter((l) => l.item_id && Number(l.quantity) > 0);
    if (validLines.length === 0) return setError('Add at least one item line.');
    setSaving(true);
    try {
      await inventoryService.createPR({
        ...form,
        branch_id: Number(form.branch_id || branchId || branches?.[0]?.id),
        store_id: form.store_id ? Number(form.store_id) : null,
        items: validLines.map((l) => ({
          item_id: Number(l.item_id),
          quantity: Number(l.quantity),
          estimated_unit_price: Number(l.estimated_unit_price) || 0,
          notes: l.notes || null,
        })),
      });
      setShowCreate(false);
      setLines([{ item_id: '', quantity: 1, estimated_unit_price: 0, notes: '' }]);
      load();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  const handleApprove = async (pr) => {
    if (!window.confirm(`Approve ${pr.pr_number}?`)) return;
    try { await inventoryService.approvePR(pr.id); load(); }
    catch (err) { alert(err.message); }
  };

  const handleReject = async (pr) => {
    const reason = window.prompt(`Reason for rejecting ${pr.pr_number}:`, 'Budget / stock check');
    if (reason === null) return;
    try { await inventoryService.rejectPR(pr.id, reason); load(); }
    catch (err) { alert(err.message); }
  };

  const handleConvert = async (e) => {
    e.preventDefault();
    if (!convertSupplierId) return;
    try {
      const res = await inventoryService.convertPRToPO(convertPr.id, { supplier_id: Number(convertSupplierId) });
      setConvertPr(null);
      setConvertSupplierId('');
      load();
      if (res.id) navigate(`/inventory/purchase-orders/${res.id}/view`);
    } catch (err) { alert(err.message); }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <PageHeader
        badge="Procurement"
        title="Purchase Requisitions (PR)"
        subtitle="Department & Store Keeper requisitions with Admin/Principal approval and 1-click conversion to PO."
        actions={
          <button onClick={() => { setForm({ ...form, branch_id: branchId || branches?.[0]?.id || '' }); setShowCreate((v) => !v); }} className={btnPrimary}>
            <Plus className="w-4 h-4" /> New Requisition
          </button>
        }
      />

      {showCreate && (
        <form onSubmit={handleCreate} className={`${cardCls} p-5 space-y-4`}>
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-slate-800">Raise Purchase Requisition</h3>
            <button type="button" onClick={() => setShowCreate(false)} className="text-xs text-slate-500">Close</button>
          </div>
          {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field label="Branch" required>
              <select className={inputCls} value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })} required>
                <option value="">— Select —</option>
                {(branches || []).filter((b) => b.id !== 'all').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Target Store">
              <select className={inputCls} value={form.store_id} onChange={(e) => setForm({ ...form, store_id: e.target.value })}>
                <option value="">— Default Store —</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Department">
              <input className={inputCls} value={form.department_name} onChange={(e) => setForm({ ...form, department_name: e.target.value })} placeholder="e.g. Science Lab / IT" />
            </Field>
            <Field label="Required By Date">
              <input type="date" className={inputCls} value={form.required_by_date} onChange={(e) => setForm({ ...form, required_by_date: e.target.value })} />
            </Field>
            <Field label="Priority">
              <select className={inputCls} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </Field>
            <Field label="Justification">
              <input className={inputCls} value={form.justification} onChange={(e) => setForm({ ...form, justification: e.target.value })} placeholder="Purpose of requirement" />
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <p className="text-xs font-bold text-slate-700 uppercase">Requested Items</p>
              <button type="button" onClick={() => setLines([...lines, { item_id: '', quantity: 1, estimated_unit_price: 0, notes: '' }])} className={btnSecondary}>
                <Plus className="w-3.5 h-3.5" /> Add Row
              </button>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5">
                  <select className={inputCls} value={l.item_id} onChange={(e) => setLine(idx, 'item_id', e.target.value)} required>
                    <option value="">— Select Item —</option>
                    {items.map((it) => <option key={it.id} value={it.id}>{it.item_code} — {it.name}</option>)}
                  </select>
                </div>
                <div className="col-span-2">
                  <input type="number" min="1" step="0.01" className={inputCls} value={l.quantity} onChange={(e) => setLine(idx, 'quantity', e.target.value)} placeholder="Qty" required />
                </div>
                <div className="col-span-2">
                  <input type="number" min="0" step="0.01" className={inputCls} value={l.estimated_unit_price} onChange={(e) => setLine(idx, 'estimated_unit_price', e.target.value)} placeholder="Est Cost" />
                </div>
                <div className="col-span-2">
                  <input className={inputCls} value={l.notes} onChange={(e) => setLine(idx, 'notes', e.target.value)} placeholder="Notes" />
                </div>
                <div className="col-span-1 text-right">
                  {lines.length > 1 && (
                    <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== idx))} className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Submitting...' : 'Submit for Approval'}</button>
          </div>
        </form>
      )}

      {convertPr && (
        <form onSubmit={handleConvert} className={`${cardCls} p-5 border-2 border-brand-300 bg-brand-50/30 space-y-4`}>
          <h3 className="text-sm font-bold text-slate-900">Convert {convertPr.pr_number} to Purchase Order</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <Field label="Select Supplier" required>
              <select className={inputCls} value={convertSupplierId} onChange={(e) => setConvertSupplierId(e.target.value)} required>
                <option value="">— Select Supplier —</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.supplier_code})</option>)}
              </select>
            </Field>
            <div className="flex gap-2">
              <button type="submit" className={btnPrimary}>Create PO & Open</button>
              <button type="button" onClick={() => setConvertPr(null)} className={btnSecondary}>Cancel</button>
            </div>
          </div>
        </form>
      )}

      <div className={`${cardCls} p-4`}>
        <div className="flex justify-end mb-4">
          <select className={`${inputCls} w-48`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Status</option>
            <option value="pending_approval">Pending Approval</option>
            <option value="approved">Approved</option>
            <option value="converted_to_po">Converted to PO</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        {loading ? <p className="text-sm text-slate-400 text-center py-8">Loading...</p> : prs.length === 0 ? (
          <EmptyState icon={ClipboardList} message="No purchase requisitions found" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                  <th className="pb-2 font-semibold">PR No</th>
                  <th className="pb-2 font-semibold">Department / Store</th>
                  <th className="pb-2 font-semibold">Requested By</th>
                  <th className="pb-2 font-semibold">Date / Needed</th>
                  <th className="pb-2 font-semibold">Priority</th>
                  <th className="pb-2 font-semibold text-right">Est. Value</th>
                  <th className="pb-2 font-semibold">Status</th>
                  <th className="pb-2 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {prs.map((pr) => (
                  <tr key={pr.id} className="border-b border-slate-50">
                    <td className="py-2.5 font-mono text-xs font-bold text-brand-700">{pr.pr_number}</td>
                    <td className="py-2.5">
                      <p className="font-medium text-slate-800">{pr.department_name || 'General'}</p>
                      <p className="text-[11px] text-slate-400">{pr.store_name || pr.branch_name}</p>
                    </td>
                    <td className="py-2.5 text-xs text-slate-600">{pr.requested_by_name || '—'}</td>
                    <td className="py-2.5 text-xs text-slate-500">{fmtDate(pr.request_date)} {pr.required_by_date ? `→ ${fmtDate(pr.required_by_date)}` : ''}</td>
                    <td className="py-2.5 text-xs capitalize font-semibold">{pr.priority}</td>
                    <td className="py-2.5 text-right font-semibold">{fmtMoney(pr.estimated_total)}</td>
                    <td className="py-2.5"><StatusBadge status={pr.status} /></td>
                    <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                      {canApprove && ['draft', 'pending_approval'].includes(pr.status) && (
                        <>
                          <button onClick={() => handleApprove(pr)} className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-semibold inline-flex items-center gap-1">
                            <CheckCircle className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button onClick={() => handleReject(pr)} className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-semibold inline-flex items-center gap-1">
                            <XCircle className="w-3.5 h-3.5" /> Reject
                          </button>
                        </>
                      )}
                      {canConvert && pr.status === 'approved' && (
                        <button onClick={() => setConvertPr(pr)} className="px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1">
                          Convert to PO <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {pr.converted_po_id && (
                        <button onClick={() => navigate(`/inventory/purchase-orders/${pr.converted_po_id}/view`)} className="text-xs font-mono text-brand-700 hover:underline">
                          {pr.converted_po_number}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
