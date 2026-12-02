import React, { useState, useEffect } from 'react';
import { ClipboardCheck, Plus, CheckCircle, XCircle, Eye, Save } from 'lucide-react';
import { inventoryService } from '../../services/inventoryService';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, StatusBadge, EmptyState, Field, inputCls, btnPrimary, btnSecondary, cardCls, fmtMoney, fmtDate } from './_shared';

export const StockAudits = () => {
  const { branches, selectedBranch, user } = useAuth();
  const branchId = selectedBranch?.id && selectedBranch.id !== 'all' ? selectedBranch.id : '';
  const [audits, setAudits] = useState([]);
  const [stores, setStores] = useState([]);
  const [activeAudit, setActiveAudit] = useState(null);
  const [auditLines, setAuditLines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ branch_id: branchId || '', store_id: '', audit_type: 'combined', notes: '' });
  const [saving, setSaving] = useState(false);

  const canConduct = ['super_admin', 'admin', 'principal', 'store_manager', 'auditor'].includes(user?.role);
  const canApprove = ['super_admin', 'admin', 'principal'].includes(user?.role);

  const load = async () => {
    try {
      setLoading(true);
      const [aRes, sRes] = await Promise.all([
        inventoryService.getStockAudits(branchId ? { branch_id: branchId } : {}),
        inventoryService.getStores(branchId ? { branch_id: branchId } : {}),
      ]);
      if (aRes.success) setAudits(aRes.audits || []);
      if (sRes.success) setStores(sRes.stores || []);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [branchId]);

  const openAudit = async (auditId) => {
    const res = await inventoryService.getStockAudit(auditId);
    if (res.success) {
      setActiveAudit(res.audit);
      setAuditLines(res.items || []);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await inventoryService.createStockAudit({
        ...form,
        branch_id: Number(form.branch_id || branchId || branches?.[0]?.id),
        store_id: form.store_id ? Number(form.store_id) : null,
      });
      setShowCreate(false);
      await load();
      if (res.id) await openAudit(res.id);
    } catch (err) { alert(err.message); }
    finally { setSaving(false); }
  };

  const setLineField = (idx, k, v) => {
    const next = [...auditLines];
    next[idx] = { ...next[idx], [k]: v };
    if (k === 'physical_qty') {
      const diff = Number(v || 0) - Number(next[idx].system_qty || 0);
      next[idx].variance_qty = diff;
      next[idx].variance_type = diff === 0 ? 'match' : diff > 0 ? 'excess' : 'missing';
      next[idx].variance_value = diff * Number(next[idx].unit_cost || 0);
    }
    setAuditLines(next);
  };

  const saveCounts = async (submit = false) => {
    setSaving(true);
    try {
      await inventoryService.updateStockAuditCounts(activeAudit.id, {
        submit,
        items: auditLines.map((l) => ({
          id: l.id,
          physical_qty: Number(l.physical_qty ?? l.system_qty),
          variance_type: l.variance_type,
          remarks: l.remarks || '',
        })),
      });
      await openAudit(activeAudit.id);
      await load();
    } catch (err) { alert(err.message); }
    finally { setSaving(false); }
  };

  const decideAudit = async (auditId, decision) => {
    if (!window.confirm(`${decision === 'approved' ? 'Approve audit & commit stock ledger adjustments?' : 'Reject audit?'}`)) return;
    try {
      await inventoryService.decideStockAudit(auditId, decision);
      await load();
      if (activeAudit?.id === auditId) await openAudit(auditId);
    } catch (err) { alert(err.message); }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <PageHeader
        badge="Verification"
        title="Physical Stock Verification & Audits"
        subtitle="Compare system stock & fixed assets against physical counts, capture variances, and require Admin approval to post ledger adjustments."
        actions={canConduct && (
          <button onClick={() => { setForm({ ...form, branch_id: branchId || branches?.[0]?.id || '' }); setShowCreate((v) => !v); }} className={btnPrimary}>
            <Plus className="w-4 h-4" /> Start Stock Audit
          </button>
        )}
      />

      {showCreate && (
        <form onSubmit={handleCreate} className={`${cardCls} p-5 space-y-4`}>
          <h3 className="text-sm font-bold text-slate-800">Start Physical Verification Session</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field label="Branch" required>
              <select className={inputCls} value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })} required>
                <option value="">— Select —</option>
                {(branches || []).filter((b) => b.id !== 'all').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Store / Warehouse">
              <select className={inputCls} value={form.store_id} onChange={(e) => setForm({ ...form, store_id: e.target.value })}>
                <option value="">All Branch Stores</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Audit Scope">
              <select className={inputCls} value={form.audit_type} onChange={(e) => setForm({ ...form, audit_type: e.target.value })}>
                <option value="combined">Combined (Consumables + Fixed Assets)</option>
                <option value="consumable">Consumables Only</option>
                <option value="fixed_asset">Fixed Assets Only</option>
              </select>
            </Field>
          </div>
          <Field label="Notes"><input className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Annual audit / Quarterly verification" /></Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Creating...' : 'Create Audit Snapshot'}</button>
          </div>
        </form>
      )}

      {activeAudit && (
        <div className={`${cardCls} p-5 border-2 border-brand-200 space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-brand-700">{activeAudit.audit_number}</span>
                <StatusBadge status={activeAudit.status} />
              </div>
              <p className="text-xs text-slate-500 mt-1">{activeAudit.store_name || activeAudit.branch_name} • {fmtDate(activeAudit.audit_date)} • Net Variance Value: <strong className="text-slate-900">{fmtMoney(activeAudit.total_variance_value)}</strong></p>
            </div>
            <div className="flex items-center gap-2">
              {canConduct && ['in_progress', 'submitted'].includes(activeAudit.status) && (
                <>
                  <button onClick={() => saveCounts(false)} disabled={saving} className={btnSecondary}><Save className="w-4 h-4" /> Save Counts</button>
                  <button onClick={() => saveCounts(true)} disabled={saving} className={btnPrimary}>Submit for Approval</button>
                </>
              )}
              {canApprove && ['in_progress', 'submitted'].includes(activeAudit.status) && (
                <>
                  <button onClick={() => decideAudit(activeAudit.id, 'approved')} className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4" /> Approve & Adjust Ledger
                  </button>
                  <button onClick={() => decideAudit(activeAudit.id, 'rejected')} className="px-3 py-2 bg-rose-50 text-rose-700 text-sm font-semibold rounded-xl flex items-center gap-1.5">
                    <XCircle className="w-4 h-4" /> Reject
                  </button>
                </>
              )}
              <button onClick={() => setActiveAudit(null)} className="text-xs text-slate-500 px-2">Close</button>
            </div>
          </div>

          {auditLines.length === 0 ? <p className="text-sm text-slate-400">No items/assets in this snapshot scope.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                    <th className="pb-2 font-semibold">Item / Asset Tag</th>
                    <th className="pb-2 font-semibold text-right">System Qty</th>
                    <th className="pb-2 font-semibold w-28">Physical Count</th>
                    <th className="pb-2 font-semibold text-right">Variance</th>
                    <th className="pb-2 font-semibold w-32">Classification</th>
                    <th className="pb-2 font-semibold text-right">Variance ₹</th>
                    <th className="pb-2 font-semibold">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLines.map((l, idx) => (
                    <tr key={l.id} className="border-b border-slate-50">
                      <td className="py-2">
                        <p className="font-medium text-slate-800">{l.item_name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{l.asset_tag ? `${l.asset_tag} (${l.location_room || '—'})` : l.item_code}</p>
                      </td>
                      <td className="py-2 text-right font-semibold">{Number(l.system_qty)} {l.unit_symbol || ''}</td>
                      <td className="py-2 px-1">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className={inputCls}
                          disabled={!canConduct || !['in_progress', 'submitted'].includes(activeAudit.status)}
                          value={l.physical_qty ?? l.system_qty}
                          onChange={(e) => setLineField(idx, 'physical_qty', e.target.value)}
                        />
                      </td>
                      <td className={`py-2 text-right font-bold ${Number(l.variance_qty) < 0 ? 'text-rose-600' : Number(l.variance_qty) > 0 ? 'text-teal-600' : 'text-slate-500'}`}>
                        {Number(l.variance_qty) > 0 ? `+${Number(l.variance_qty)}` : Number(l.variance_qty)}
                      </td>
                      <td className="py-2 px-1">
                        <select
                          className={inputCls}
                          disabled={!canConduct || !['in_progress', 'submitted'].includes(activeAudit.status)}
                          value={l.variance_type}
                          onChange={(e) => setLineField(idx, 'variance_type', e.target.value)}
                        >
                          <option value="match">Match</option>
                          <option value="excess">Excess</option>
                          <option value="missing">Missing</option>
                          <option value="damaged">Damaged</option>
                        </select>
                      </td>
                      <td className="py-2 text-right font-semibold">{fmtMoney(l.variance_value)}</td>
                      <td className="py-2 px-1">
                        <input
                          className={inputCls}
                          disabled={!canConduct || !['in_progress', 'submitted'].includes(activeAudit.status)}
                          value={l.remarks || ''}
                          onChange={(e) => setLineField(idx, 'remarks', e.target.value)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className={`${cardCls} p-4`}>
        {loading ? <p className="text-sm text-slate-400 py-8 text-center">Loading...</p> : audits.length === 0 ? (
          <EmptyState icon={ClipboardCheck} message="No stock audits conducted yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                  <th className="pb-2 font-semibold">Audit No</th>
                  <th className="pb-2 font-semibold">Scope / Store</th>
                  <th className="pb-2 font-semibold">Date</th>
                  <th className="pb-2 font-semibold">Lines / Variances</th>
                  <th className="pb-2 font-semibold text-right">Variance Value</th>
                  <th className="pb-2 font-semibold">Status</th>
                  <th className="pb-2 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {audits.map((a) => (
                  <tr key={a.id} className="border-b border-slate-50">
                    <td className="py-2.5 font-mono text-xs font-bold text-brand-700">{a.audit_number}</td>
                    <td className="py-2.5 text-xs"><span className="capitalize font-semibold">{a.audit_type.replace(/_/g, ' ')}</span> • {a.store_name || a.branch_name}</td>
                    <td className="py-2.5 text-xs text-slate-500">{fmtDate(a.audit_date)}</td>
                    <td className="py-2.5 text-xs">{a.total_lines} items (<span className={a.variance_lines > 0 ? 'text-rose-600 font-bold' : 'text-emerald-600'}>{a.variance_lines} var</span>)</td>
                    <td className="py-2.5 text-right font-semibold">{fmtMoney(a.total_variance_value)}</td>
                    <td className="py-2.5"><StatusBadge status={a.status} /></td>
                    <td className="py-2.5 text-right">
                      <button onClick={() => openAudit(a.id)} className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5" /> Open
                      </button>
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
