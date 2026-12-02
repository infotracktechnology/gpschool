import React, { useState, useEffect } from 'react';
import { Warehouse, Plus, Edit, Trash2, AlertTriangle, Package, Search } from 'lucide-react';
import { inventoryService } from '../../services/inventoryService';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, StatusBadge, EmptyState, Field, inputCls, btnPrimary, btnSecondary, cardCls, fmtMoney, fmtDate } from './_shared';

const STORE_TYPES = [
  { value: 'main', label: 'Main Store' },
  { value: 'science_lab', label: 'Science Lab' },
  { value: 'it_store', label: 'IT Store' },
  { value: 'uniform_book', label: 'Uniform & Book Store' },
  { value: 'sports', label: 'Sports Store' },
  { value: 'maintenance', label: 'Maintenance Store' },
  { value: 'other', label: 'Other Store' },
];

export const InventoryStores = () => {
  const { branches, selectedBranch, user } = useAuth();
  const branchId = selectedBranch?.id && selectedBranch.id !== 'all' ? selectedBranch.id : '';
  const [stores, setStores] = useState([]);
  const [storeStock, setStoreStock] = useState([]);
  const [staff, setStaff] = useState([]);
  const [selectedStore, setSelectedStore] = useState(null);
  const [tab, setTab] = useState('stores'); // 'stores' | 'stock' | 'expiring'
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({
    branch_id: branchId || '',
    name: '',
    store_type: 'main',
    location: '',
    incharge_staff_id: '',
    description: '',
    status: 'active',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const canWrite = ['super_admin', 'admin', 'principal', 'store_manager', 'procurement_officer'].includes(user?.role);

  const load = async () => {
    try {
      setLoading(true);
      const q = { ...(branchId ? { branch_id: branchId } : {}), ...(search ? { search } : {}) };
      const [sRes, lRes, ssRes] = await Promise.all([
        inventoryService.getStores(q),
        inventoryService.getLookups(branchId),
        inventoryService.getStoreStock({ ...(branchId ? { branch_id: branchId } : {}), ...(tab === 'expiring' ? { expiring_within_days: 60 } : {}) }),
      ]);
      if (sRes.success) setStores(sRes.stores || []);
      if (lRes.success) setStaff(lRes.staff || []);
      if (ssRes.success) setStoreStock(ssRes.stock || []);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [branchId, search, tab]);

  const openNew = () => {
    setEditId(null);
    setForm({ branch_id: branchId || branches?.[0]?.id || '', name: '', store_type: 'science_lab', location: '', incharge_staff_id: '', description: '', status: 'active' });
    setShowForm(true);
    setError('');
  };

  const openEdit = (st) => {
    setEditId(st.id);
    setForm({
      branch_id: st.branch_id,
      name: st.name,
      store_type: st.store_type,
      location: st.location || '',
      incharge_staff_id: st.incharge_staff_id || '',
      description: st.description || '',
      status: st.status,
    });
    setShowForm(true);
    setError('');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, branch_id: Number(form.branch_id), incharge_staff_id: form.incharge_staff_id ? Number(form.incharge_staff_id) : null };
      if (editId) await inventoryService.updateStore(editId, payload);
      else await inventoryService.createStore(payload);
      setShowForm(false);
      load();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  const handleDelete = async (st) => {
    if (!window.confirm(`Delete store "${st.name}"?`)) return;
    try { await inventoryService.deleteStore(st.id); load(); }
    catch (err) { alert(err.message); }
  };

  const inspectStoreStock = async (st) => {
    setSelectedStore(st);
    setTab('stock');
    const res = await inventoryService.getStoreStock({ store_id: st.id });
    if (res.success) setStoreStock(res.stock || []);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <PageHeader
        badge="Warehouses"
        title="Stores & Locations"
        subtitle="Multi-store inventory across Main Store, Science Labs, IT Store, Uniform & Book Store."
        actions={canWrite && (
          <button onClick={openNew} className={btnPrimary}>
            <Plus className="w-4 h-4" /> New Store
          </button>
        )}
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        {[
          { key: 'stores', label: `Stores (${stores.length})` },
          { key: 'stock', label: selectedStore ? `Stock: ${selectedStore.name}` : 'Store & Batch Stock' },
          { key: 'expiring', label: 'Expiring Batches (60d)' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => { if (t.key !== 'stock') setSelectedStore(null); setTab(t.key); }}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${tab === t.key ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {showForm && (
        <form onSubmit={handleSave} className={`${cardCls} p-5 space-y-4`}>
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-slate-800">{editId ? 'Edit Store' : 'Create Store'}</h3>
            <button type="button" onClick={() => setShowForm(false)} className="text-xs text-slate-500 hover:underline">Close</button>
          </div>
          {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field label="Branch" required>
              <select className={inputCls} value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })} required disabled={Boolean(editId)}>
                <option value="">— Select Branch —</option>
                {(branches || []).filter((b) => b.id !== 'all').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Store Name" required>
              <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Chemistry Lab Store" required />
            </Field>
            <Field label="Store Type" required>
              <select className={inputCls} value={form.store_type} onChange={(e) => setForm({ ...form, store_type: e.target.value })}>
                {STORE_TYPES.map((st) => <option key={st.value} value={st.value}>{st.label}</option>)}
              </select>
            </Field>
            <Field label="Building / Room Location">
              <input className={inputCls} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="e.g. Block B, Ground Floor" />
            </Field>
            <Field label="Store In-Charge">
              <select className={inputCls} value={form.incharge_staff_id} onChange={(e) => setForm({ ...form, incharge_staff_id: e.target.value })}>
                <option value="">— Unassigned —</option>
                {staff.map((sp) => <option key={sp.id} value={sp.id}>{sp.name} ({sp.emp_no})</option>)}
              </select>
            </Field>
            <Field label="Status">
              <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </Field>
          </div>
          <Field label="Description">
            <input className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Saving...' : 'Save Store'}</button>
          </div>
        </form>
      )}

      {tab === 'stores' ? (
        <div className={`${cardCls} p-4`}>
          <div className="flex gap-3 mb-4">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input className={`${inputCls} pl-9`} placeholder="Search stores..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          {loading ? <p className="text-sm text-slate-400 py-8 text-center">Loading...</p> : stores.length === 0 ? (
            <EmptyState icon={Warehouse} message="No stores found" />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {stores.map((st) => (
                <div key={st.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/40 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-mono text-brand-700 font-bold">{st.store_code}</span>
                        <h3 className="text-base font-bold text-slate-900">{st.name}</h3>
                        <p className="text-xs text-slate-500 capitalize">{st.store_type.replace(/_/g, ' ')} • {st.branch_name}</p>
                      </div>
                      <StatusBadge status={st.status} />
                    </div>
                    {st.location && <p className="text-xs text-slate-600 mt-2">Location: {st.location}</p>}
                    {st.incharge_name && <p className="text-xs text-slate-600">In-Charge: {st.incharge_name}</p>}
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-200/70 text-center">
                    <div>
                      <p className="text-[10px] uppercase text-slate-400">Qty</p>
                      <p className="text-sm font-bold text-slate-800">{Number(st.total_stock_qty || 0)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase text-slate-400">Valuation</p>
                      <p className="text-sm font-bold text-brand-700">{fmtMoney(st.total_stock_value)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase text-slate-400">Assets</p>
                      <p className="text-sm font-bold text-slate-800">{st.asset_count || 0}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <button onClick={() => inspectStoreStock(st)} className="text-xs font-semibold text-brand-700 hover:underline flex items-center gap-1">
                      <Package className="w-3.5 h-3.5" /> View Stock
                    </button>
                    {canWrite && (
                      <div className="flex gap-1">
                        <button onClick={() => openEdit(st)} className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600"><Edit className="w-4 h-4" /></button>
                        <button onClick={() => handleDelete(st)} className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className={`${cardCls} p-4`}>
          {storeStock.length === 0 ? (
            <EmptyState icon={Package} message={tab === 'expiring' ? 'No batches expiring within 60 days' : 'No batch/store stock records found'} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                    <th className="pb-2 font-semibold">Item</th>
                    <th className="pb-2 font-semibold">Store</th>
                    <th className="pb-2 font-semibold">Batch No</th>
                    <th className="pb-2 font-semibold">Expiry Date</th>
                    <th className="pb-2 font-semibold text-right">Qty</th>
                    <th className="pb-2 font-semibold text-right">Available</th>
                    <th className="pb-2 font-semibold text-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {storeStock.map((s) => (
                    <tr key={s.id} className="border-b border-slate-50">
                      <td className="py-2.5"><p className="font-medium text-slate-800">{s.item_name}</p><p className="text-[11px] text-slate-400 font-mono">{s.item_code}</p></td>
                      <td className="py-2.5 text-xs text-slate-600">{s.store_name || '—'}</td>
                      <td className="py-2.5 font-mono text-xs">{s.batch_no || 'DEFAULT'}</td>
                      <td className="py-2.5 text-xs">
                        {s.expiry_date ? (
                          <span className={s.days_to_expiry <= 30 ? 'text-rose-600 font-semibold flex items-center gap-1' : 'text-slate-600'}>
                            {s.days_to_expiry <= 30 && <AlertTriangle className="w-3.5 h-3.5" />}
                            {fmtDate(s.expiry_date)} ({s.days_to_expiry}d)
                          </span>
                        ) : '—'}
                      </td>
                      <td className="py-2.5 text-right font-bold">{Number(s.quantity)} {s.unit_symbol || ''}</td>
                      <td className="py-2.5 text-right text-slate-600">{Number(s.available_qty)}</td>
                      <td className="py-2.5 text-right font-semibold">{fmtMoney(Number(s.quantity) * Number(s.unit_cost || 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
