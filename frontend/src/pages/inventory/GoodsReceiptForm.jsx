import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Save, Loader2 } from 'lucide-react';
import { inventoryService } from '../../services/inventoryService';
import { PageHeader, Field, inputCls, btnPrimary, btnSecondary, cardCls } from './_shared';

export const GoodsReceiptForm = () => {
  const { poId } = useParams();
  const navigate = useNavigate();
  const [selectedPoId, setSelectedPoId] = useState(poId || '');
  const [openPOs, setOpenPOs] = useState([]);
  const [stores, setStores] = useState([]);
  const [po, setPo] = useState(null);
  const [form, setForm] = useState({
    store_id: '',
    receipt_date: new Date().toISOString().slice(0, 10),
    received_by_name: '', invoice_number: '', invoice_date: '', delivery_challan_number: '',
    delivery_challan_date: '', remarks: '', notes: '', auto_accept: true,
  });
  const [lines, setLines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    inventoryService.getPOs({}).then((r) => {
      if (r.success) {
        const eligible = (r.purchase_orders || []).filter((p) => ['approved', 'sent', 'partial_received'].includes(p.status));
        setOpenPOs(eligible);
        if (!selectedPoId && eligible[0]) setSelectedPoId(String(eligible[0].id));
      }
    });
  }, []);

  useEffect(() => {
    if (!selectedPoId) { setLoading(false); return; }
    (async () => {
      setLoading(true);
      try {
        const res = await inventoryService.getPO(selectedPoId);
        if (!res.success || !res.purchase_order) throw new Error('PO not found');
        setPo(res.purchase_order);
        const stRes = await inventoryService.getStores({ branch_id: res.purchase_order.branch_id });
        if (stRes.success) setStores(stRes.stores || []);
        setForm((f) => ({ ...f, store_id: res.purchase_order.store_id || stRes.stores?.[0]?.id || '' }));
        setLines((res.items || []).map((it) => {
          const remaining = Math.max(0, Number(it.quantity) - Number(it.received_qty || 0));
          return {
            po_item_id: it.id, item_id: it.item_id,
            item_code: it.item_code, item_name: it.item_name, tracking_mode: it.tracking_mode,
            unit_symbol: it.unit_symbol, ordered_qty: Number(it.quantity),
            received_qty: remaining, quantity_rejected: 0, quantity_damaged: 0,
            unit_price: Number(it.unit_price), tax_rate: Number(it.tax_rate),
            batch_number: '', expiry_date: '', serial_numbers: '',
            quality_status: 'accepted', inspection_notes: '',
          };
        }));
      } catch (e) { setError(e.message); }
      finally { setLoading(false); }
    })();
  }, [selectedPoId]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const setLine = (i, k, v) => {
    const next = [...lines];
    next[i] = { ...next[i], [k]: v };
    setLines(next);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const validLines = lines.filter((l) => Number(l.received_qty) > 0);
    if (validLines.length === 0) return setError('Enter received quantity for at least one item.');
    setSaving(true);
    try {
      const res = await inventoryService.createGRN({
        po_id: Number(selectedPoId),
        branch_id: po.branch_id,
        store_id: form.store_id ? Number(form.store_id) : null,
        ...form,
        receipt_date: form.receipt_date || new Date().toISOString().slice(0, 10),
        items: validLines.map((l) => {
          const rec = Number(l.received_qty);
          const rej = Number(l.quantity_rejected) || 0;
          const dmg = Number(l.quantity_damaged) || 0;
          const acc = Math.max(0, rec - rej - dmg);
          return {
            po_item_id: l.po_item_id, item_id: l.item_id,
            quantity_received: rec, quantity_accepted: acc, quantity_rejected: rej, quantity_damaged: dmg,
            unit_price: Number(l.unit_price), tax_rate: Number(l.tax_rate) || 0,
            batch_no: l.batch_number || null, expiry_date: l.expiry_date || null,
            serial_numbers: l.serial_numbers || null,
            quality_status: l.quality_status, inspection_notes: l.inspection_notes || null,
          };
        }),
      });
      if (res.id) navigate(`/inventory/goods-receipt/${res.id}/view`);
      else navigate('/inventory/goods-receipt');
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="p-6 text-sm text-slate-400">Loading PO...</div>;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <PageHeader
        badge={po?.po_number || 'New GRN'}
        title={po ? `Goods Receipt — ${po.supplier_name}` : 'Create Goods Receipt Note'}
        subtitle={po ? `${po.branch_name || ''} • ${po.item_count} items ordered` : 'Select an approved or sent Purchase Order'}
        onBack="/inventory/goods-receipt"
      />

      {!poId && openPOs.length > 0 && (
        <div className={`${cardCls} p-4`}>
          <Field label="Select Purchase Order">
            <select className={inputCls} value={selectedPoId} onChange={(e) => setSelectedPoId(e.target.value)}>
              {openPOs.map((p) => <option key={p.id} value={p.id}>{p.po_number} — {p.supplier_name} ({p.status})</option>)}
            </select>
          </Field>
        </div>
      )}

      {!po ? (
        <div className="p-6 text-sm text-rose-600">{error || 'No open Purchase Orders available to receive.'}</div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}

          <div className={`${cardCls} p-5`}>
            <h3 className="text-sm font-bold text-slate-800 mb-4">Receipt Details</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field label="Receiving Store">
                <select className={inputCls} value={form.store_id} onChange={set('store_id')}>
                  <option value="">— Default Store —</option>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Receipt Date" required><input type="date" className={inputCls} value={form.receipt_date} onChange={set('receipt_date')} required /></Field>
              <Field label="Received By"><input className={inputCls} value={form.received_by_name} onChange={set('received_by_name')} placeholder="Receiver name" /></Field>
              <Field label="Invoice Number"><input className={inputCls} value={form.invoice_number} onChange={set('invoice_number')} /></Field>
              <Field label="Invoice Date"><input type="date" className={inputCls} value={form.invoice_date} onChange={set('invoice_date')} /></Field>
              <Field label="Delivery Challan No"><input className={inputCls} value={form.delivery_challan_number} onChange={set('delivery_challan_number')} /></Field>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 items-end">
              <Field label="Remarks"><input className={inputCls} value={form.remarks} onChange={set('remarks')} /></Field>
              <label className="flex items-center gap-2 px-3 py-2 border border-emerald-200 rounded-xl bg-emerald-50/40 text-sm text-emerald-900 font-medium">
                <input type="checkbox" checked={form.auto_accept} onChange={set('auto_accept')} className="rounded" />
                Auto-Accept & Post Stock Ledger / Generate Fixed Asset Tags immediately
              </label>
            </div>
          </div>

          <div className={`${cardCls} p-5`}>
            <h3 className="text-sm font-bold text-slate-800 mb-4">Received vs Damaged/Rejected Quantities</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                    <th className="pb-2 font-semibold">Item</th>
                    <th className="pb-2 font-semibold text-right">Ordered</th>
                    <th className="pb-2 font-semibold w-24">Received</th>
                    <th className="pb-2 font-semibold w-24">Rejected</th>
                    <th className="pb-2 font-semibold w-24">Damaged</th>
                    <th className="pb-2 font-semibold w-32">Batch / Serials</th>
                    <th className="pb-2 font-semibold w-32">Expiry</th>
                    <th className="pb-2 font-semibold">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className="border-b border-slate-50 align-top">
                      <td className="py-2 pr-2">
                        <p className="font-medium text-slate-800">{l.item_name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{l.item_code} • {l.tracking_mode === 'FIXED_ASSET' ? 'Fixed Asset' : (l.unit_symbol || 'Unit')}</p>
                      </td>
                      <td className="py-2 text-right text-slate-500">{l.ordered_qty}</td>
                      <td className="py-2 px-1"><input type="number" min="0" step="0.01" className={inputCls} value={l.received_qty} onChange={(e) => setLine(i, 'received_qty', e.target.value)} /></td>
                      <td className="py-2 px-1"><input type="number" min="0" step="0.01" className={inputCls} value={l.quantity_rejected} onChange={(e) => setLine(i, 'quantity_rejected', e.target.value)} /></td>
                      <td className="py-2 px-1"><input type="number" min="0" step="0.01" className={inputCls} value={l.quantity_damaged} onChange={(e) => setLine(i, 'quantity_damaged', e.target.value)} /></td>
                      <td className="py-2 px-1">
                        {l.tracking_mode === 'FIXED_ASSET' ? (
                          <input className={inputCls} value={l.serial_numbers} onChange={(e) => setLine(i, 'serial_numbers', e.target.value)} placeholder="SN1, SN2..." />
                        ) : (
                          <input className={inputCls} value={l.batch_number} onChange={(e) => setLine(i, 'batch_number', e.target.value)} placeholder="Batch No" />
                        )}
                      </td>
                      <td className="py-2 px-1"><input type="date" className={inputCls} value={l.expiry_date} onChange={(e) => setLine(i, 'expiry_date', e.target.value)} /></td>
                      <td className="py-2 px-1"><input className={inputCls} value={l.inspection_notes} onChange={(e) => setLine(i, 'inspection_notes', e.target.value)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => navigate('/inventory/goods-receipt')} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Confirm Receipt
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
