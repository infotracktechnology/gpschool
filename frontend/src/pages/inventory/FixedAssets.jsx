import React, { useState, useEffect } from 'react';
import { Cpu, Plus, Search, ArrowRightLeft, LogOut, LogIn, Wrench, Trash2, QrCode, TrendingDown } from 'lucide-react';
import { inventoryService } from '../../services/inventoryService';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, StatusBadge, EmptyState, Field, inputCls, btnPrimary, btnSecondary, cardCls, fmtMoney, fmtDate } from './_shared';

export const FixedAssets = () => {
  const { branches, selectedBranch, user } = useAuth();
  const branchId = selectedBranch?.id && selectedBranch.id !== 'all' ? selectedBranch.id : '';
  const [tab, setTab] = useState('registry'); // 'registry' | 'checkouts' | 'maintenance' | 'depreciation' | 'disposals'
  const [assets, setAssets] = useState([]);
  const [checkouts, setCheckouts] = useState([]);
  const [maintenanceLogs, setMaintenanceLogs] = useState([]);
  const [depReport, setDepReport] = useState(null);
  const [disposals, setDisposals] = useState([]);
  const [items, setItems] = useState([]);
  const [stores, setStores] = useState([]);
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [activePanel, setActivePanel] = useState(null); // { type: 'create' | 'transfer' | 'checkout' | 'maintenance' | 'dispose' | 'qr', asset }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [createForm, setCreateForm] = useState({
    item_id: '', branch_id: branchId || '', store_id: '', serial_number: '', purchase_date: new Date().toISOString().slice(0, 10),
    purchase_value: '', salvage_value: 0, useful_life_months: 60, depreciation_method: 'straight_line', depreciation_rate: 15,
    warranty_expiry: '', amc_expiry: '', location_building: '', location_room: '', department_name: '', custodian_staff_id: '',
  });
  const [actionForm, setActionForm] = useState({});

  const canWrite = ['super_admin', 'admin', 'principal', 'store_manager', 'procurement_officer'].includes(user?.role);
  const canApprove = ['super_admin', 'admin', 'principal'].includes(user?.role);

  const load = async () => {
    try {
      setLoading(true);
      const q = { ...(branchId ? { branch_id: branchId } : {}), ...(search ? { search } : {}), ...(statusFilter ? { status: statusFilter } : {}) };
      const [aRes, coRes, mRes, depRes, dRes, itRes, lkRes] = await Promise.all([
        inventoryService.getAssets(q),
        inventoryService.getAssetCheckouts(branchId ? { branch_id: branchId } : {}),
        inventoryService.getAssetMaintenance(branchId ? { branch_id: branchId } : {}),
        inventoryService.getDepreciationReport(branchId ? { branch_id: branchId } : {}),
        inventoryService.getAssetDisposals(branchId ? { branch_id: branchId } : {}),
        inventoryService.getItems({ status: 'active' }),
        inventoryService.getLookups(branchId),
      ]);
      if (aRes.success) setAssets(aRes.assets || []);
      if (coRes.success) setCheckouts(coRes.checkouts || []);
      if (mRes.success) setMaintenanceLogs(mRes.maintenance_logs || []);
      if (depRes.success) setDepReport(depRes);
      if (dRes.success) setDisposals(dRes.disposals || []);
      if (itRes.success) setItems(itRes.items || []);
      if (lkRes.success) {
        setStores(lkRes.stores || []);
        setStaff(lkRes.staff || []);
      }
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [branchId, search, statusFilter]);

  const handleCreateAsset = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      await inventoryService.createAsset({
        ...createForm,
        branch_id: Number(createForm.branch_id || branchId || branches?.[0]?.id),
        item_id: Number(createForm.item_id),
        store_id: createForm.store_id ? Number(createForm.store_id) : null,
        custodian_staff_id: createForm.custodian_staff_id ? Number(createForm.custodian_staff_id) : null,
      });
      setActivePanel(null);
      load();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  const handleActionSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const { type, asset } = activePanel;
      if (type === 'transfer') await inventoryService.transferAsset(asset.id, actionForm);
      else if (type === 'checkout') await inventoryService.checkoutAsset(asset.id, actionForm);
      else if (type === 'maintenance') await inventoryService.logAssetMaintenance(asset.id, actionForm);
      else if (type === 'dispose') await inventoryService.requestAssetDisposal(asset.id, actionForm);
      setActivePanel(null);
      setActionForm({});
      load();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  const handleCheckin = async (assetId) => {
    const cond = window.prompt('Condition on return (new/good/fair/poor/damaged):', 'good');
    if (cond === null) return;
    try { await inventoryService.checkinAsset(assetId, { condition_in: cond }); load(); }
    catch (err) { alert(err.message); }
  };

  const handleDisposalDecision = async (disposalId, decision) => {
    if (!window.confirm(`${decision === 'approved' ? 'Approve disposal (asset will be retired)' : 'Reject disposal'}?`)) return;
    try { await inventoryService.approveAssetDisposal(disposalId, { decision }); load(); }
    catch (err) { alert(err.message); }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <PageHeader
        badge="Fixed Assets"
        title="Fixed Asset Lifecycle"
        subtitle="Asset tagging (QR/Barcode), custodian assignment, room transfers, check-out/in, AMC/maintenance, depreciation & disposal."
        actions={canWrite && (
          <button onClick={() => { setError(''); setActivePanel({ type: 'create' }); }} className={btnPrimary}>
            <Plus className="w-4 h-4" /> Register Asset
          </button>
        )}
      />

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { key: 'registry', label: `Asset Registry (${assets.length})` },
          { key: 'checkouts', label: `Check-Out / In (${checkouts.filter((c) => c.status === 'checked_out').length} out)` },
          { key: 'maintenance', label: `Maintenance & AMC (${maintenanceLogs.length})` },
          { key: 'depreciation', label: 'Depreciation Schedule' },
          { key: 'disposals', label: `Disposals (${disposals.filter((d) => d.status === 'pending_approval').length} pending)` },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${tab === t.key ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activePanel?.type === 'create' && (
        <form onSubmit={handleCreateAsset} className={`${cardCls} p-5 space-y-4`}>
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-slate-800">Register Individual Fixed Asset</h3>
            <button type="button" onClick={() => setActivePanel(null)} className="text-xs text-slate-500">Close</button>
          </div>
          {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field label="Catalog Item" required>
              <select className={inputCls} value={createForm.item_id} onChange={(e) => {
                const it = items.find((x) => String(x.id) === e.target.value);
                setCreateForm({
                  ...createForm,
                  item_id: e.target.value,
                  purchase_value: it?.unit_cost || '',
                  depreciation_method: it?.depreciation_method && it.depreciation_method !== 'none' ? it.depreciation_method : 'straight_line',
                  useful_life_months: it?.useful_life_months || 60,
                });
              }} required>
                <option value="">— Select Item —</option>
                {items.map((it) => <option key={it.id} value={it.id}>{it.item_code} — {it.name} ({it.tracking_mode})</option>)}
              </select>
            </Field>
            <Field label="Store">
              <select className={inputCls} value={createForm.store_id} onChange={(e) => setCreateForm({ ...createForm, store_id: e.target.value })}>
                <option value="">— Default Store —</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Serial Number"><input className={inputCls} value={createForm.serial_number} onChange={(e) => setCreateForm({ ...createForm, serial_number: e.target.value })} /></Field>
            <Field label="Purchase Date"><input type="date" className={inputCls} value={createForm.purchase_date} onChange={(e) => setCreateForm({ ...createForm, purchase_date: e.target.value })} /></Field>
            <Field label="Purchase Value (₹)" required><input type="number" step="0.01" className={inputCls} value={createForm.purchase_value} onChange={(e) => setCreateForm({ ...createForm, purchase_value: e.target.value })} required /></Field>
            <Field label="Depreciation Method">
              <select className={inputCls} value={createForm.depreciation_method} onChange={(e) => setCreateForm({ ...createForm, depreciation_method: e.target.value })}>
                <option value="straight_line">Straight-Line</option>
                <option value="wdv">WDV (Written-Down Value)</option>
                <option value="none">None</option>
              </select>
            </Field>
            <Field label="Useful Life (Months)"><input type="number" className={inputCls} value={createForm.useful_life_months} onChange={(e) => setCreateForm({ ...createForm, useful_life_months: e.target.value })} /></Field>
            <Field label="Building"><input className={inputCls} value={createForm.location_building} onChange={(e) => setCreateForm({ ...createForm, location_building: e.target.value })} placeholder="Main Block" /></Field>
            <Field label="Room / Lab"><input className={inputCls} value={createForm.location_room} onChange={(e) => setCreateForm({ ...createForm, location_room: e.target.value })} placeholder="Room 204 / IT Lab" /></Field>
            <Field label="Department"><input className={inputCls} value={createForm.department_name} onChange={(e) => setCreateForm({ ...createForm, department_name: e.target.value })} /></Field>
            <Field label="Custodian (In-Charge)">
              <select className={inputCls} value={createForm.custodian_staff_id} onChange={(e) => setCreateForm({ ...createForm, custodian_staff_id: e.target.value })}>
                <option value="">— Unassigned —</option>
                {staff.map((sp) => <option key={sp.id} value={sp.id}>{sp.name} ({sp.emp_no})</option>)}
              </select>
            </Field>
            <Field label="Warranty Expiry"><input type="date" className={inputCls} value={createForm.warranty_expiry} onChange={(e) => setCreateForm({ ...createForm, warranty_expiry: e.target.value })} /></Field>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setActivePanel(null)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Saving...' : 'Register Asset'}</button>
          </div>
        </form>
      )}

      {activePanel && activePanel.type !== 'create' && activePanel.type !== 'qr' && (
        <form onSubmit={handleActionSubmit} className={`${cardCls} p-5 border-2 border-brand-200 space-y-4`}>
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-slate-900 uppercase">
              {activePanel.type} — {activePanel.asset.asset_tag} ({activePanel.asset.item_name})
            </h3>
            <button type="button" onClick={() => setActivePanel(null)} className="text-xs text-slate-500">Close</button>
          </div>
          {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm">{error}</div>}

          {activePanel.type === 'transfer' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field label="New Building"><input className={inputCls} value={actionForm.location_building || ''} onChange={(e) => setActionForm({ ...actionForm, location_building: e.target.value })} /></Field>
              <Field label="New Room"><input className={inputCls} value={actionForm.location_room || ''} onChange={(e) => setActionForm({ ...actionForm, location_room: e.target.value })} required /></Field>
              <Field label="New Custodian">
                <select className={inputCls} value={actionForm.to_custodian_id || ''} onChange={(e) => setActionForm({ ...actionForm, to_custodian_id: e.target.value })}>
                  <option value="">— Keep / Unassigned —</option>
                  {staff.map((sp) => <option key={sp.id} value={sp.id}>{sp.name}</option>)}
                </select>
              </Field>
              <Field label="Transfer Reason"><input className={inputCls} value={actionForm.reason || ''} onChange={(e) => setActionForm({ ...actionForm, reason: e.target.value })} /></Field>
            </div>
          )}

          {activePanel.type === 'checkout' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field label="Borrower Type">
                <select className={inputCls} value={actionForm.borrower_type || 'staff'} onChange={(e) => setActionForm({ ...actionForm, borrower_type: e.target.value })}>
                  <option value="staff">Staff</option>
                  <option value="student">Student</option>
                  <option value="department">Department</option>
                </select>
              </Field>
              <Field label="Borrower Name" required>
                <input className={inputCls} value={actionForm.borrower_name || ''} onChange={(e) => setActionForm({ ...actionForm, borrower_name: e.target.value })} placeholder="Name of borrower" required />
              </Field>
              <Field label="Expected Return Date"><input type="date" className={inputCls} value={actionForm.expected_return_date || ''} onChange={(e) => setActionForm({ ...actionForm, expected_return_date: e.target.value })} /></Field>
              <Field label="Purpose"><input className={inputCls} value={actionForm.purpose || ''} onChange={(e) => setActionForm({ ...actionForm, purpose: e.target.value })} placeholder="Event / Classroom session" /></Field>
            </div>
          )}

          {activePanel.type === 'maintenance' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field label="Maintenance Type">
                <select className={inputCls} value={actionForm.maintenance_type || 'repair'} onChange={(e) => setActionForm({ ...actionForm, maintenance_type: e.target.value })}>
                  <option value="repair">Repair</option>
                  <option value="preventive">Preventive</option>
                  <option value="amc_service">AMC Service</option>
                  <option value="calibration">Calibration</option>
                </select>
              </Field>
              <Field label="Service Date"><input type="date" className={inputCls} value={actionForm.service_date || new Date().toISOString().slice(0, 10)} onChange={(e) => setActionForm({ ...actionForm, service_date: e.target.value })} /></Field>
              <Field label="Cost (₹)"><input type="number" step="0.01" className={inputCls} value={actionForm.cost || ''} onChange={(e) => setActionForm({ ...actionForm, cost: e.target.value })} /></Field>
              <Field label="Vendor / Technician"><input className={inputCls} value={actionForm.vendor_name || ''} onChange={(e) => setActionForm({ ...actionForm, vendor_name: e.target.value })} /></Field>
              <Field label="Description"><input className={inputCls} value={actionForm.description || ''} onChange={(e) => setActionForm({ ...actionForm, description: e.target.value })} /></Field>
            </div>
          )}

          {activePanel.type === 'dispose' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field label="Disposal Type">
                <select className={inputCls} value={actionForm.disposal_type || 'scrap'} onChange={(e) => setActionForm({ ...actionForm, disposal_type: e.target.value })}>
                  <option value="scrap">Scrap</option>
                  <option value="sale">Sale</option>
                  <option value="write_off">Write-Off</option>
                  <option value="donation">Donation</option>
                </select>
              </Field>
              <Field label="Salvage / Sale Value (₹)"><input type="number" step="0.01" className={inputCls} value={actionForm.salvage_realized || 0} onChange={(e) => setActionForm({ ...actionForm, salvage_realized: e.target.value })} /></Field>
              <Field label="Reason" required><input className={inputCls} value={actionForm.reason || ''} onChange={(e) => setActionForm({ ...actionForm, reason: e.target.value })} required /></Field>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setActivePanel(null)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Saving...' : 'Confirm'}</button>
          </div>
        </form>
      )}

      {activePanel?.type === 'qr' && (
        <div className={`${cardCls} p-6 max-w-md mx-auto text-center space-y-3 border-2 border-slate-300`}>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">QR / Barcode Ready Asset Label</p>
          <div className="p-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl font-mono text-lg font-bold tracking-wider text-slate-900">
            *{activePanel.asset.barcode_value || activePanel.asset.asset_tag}*
          </div>
          <p className="font-bold text-slate-800">{activePanel.asset.item_name}</p>
          <p className="text-xs text-slate-500">Serial: {activePanel.asset.serial_number || 'N/A'} • {activePanel.asset.location_room || activePanel.asset.store_name || 'Unassigned'}</p>
          <div className="flex justify-center gap-2 pt-2">
            <button onClick={() => window.print()} className={btnSecondary}>Print Tag</button>
            <button onClick={() => setActivePanel(null)} className={btnPrimary}>Close</button>
          </div>
        </div>
      )}

      {tab === 'registry' && (
        <div className={`${cardCls} p-4`}>
          <div className="flex flex-col md:flex-row gap-3 mb-4">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input className={`${inputCls} pl-9`} placeholder="Search asset tag, serial, item or room..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className={`${inputCls} md:w-44`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Status</option>
              <option value="available">Available</option>
              <option value="assigned">Assigned</option>
              <option value="checked_out">Checked Out</option>
              <option value="maintenance">Maintenance</option>
              <option value="pending_disposal">Pending Disposal</option>
              <option value="disposed">Disposed</option>
            </select>
          </div>
          {loading ? <p className="text-sm text-slate-400 py-8 text-center">Loading...</p> : assets.length === 0 ? (
            <EmptyState icon={Cpu} message="No fixed assets registered yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                    <th className="pb-2 font-semibold">Asset Tag / Serial</th>
                    <th className="pb-2 font-semibold">Asset Name</th>
                    <th className="pb-2 font-semibold">Location / Room</th>
                    <th className="pb-2 font-semibold">Custodian</th>
                    <th className="pb-2 font-semibold text-right">Purchase</th>
                    <th className="pb-2 font-semibold text-right">Book Value</th>
                    <th className="pb-2 font-semibold">Status</th>
                    <th className="pb-2 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map((a) => (
                    <tr key={a.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                      <td className="py-2.5">
                        <p className="font-mono text-xs font-bold text-brand-700">{a.asset_tag}</p>
                        <p className="text-[11px] text-slate-400">{a.serial_number || 'No S/N'}</p>
                      </td>
                      <td className="py-2.5">
                        <p className="font-medium text-slate-800">{a.item_name}</p>
                        <p className="text-[11px] text-slate-400">{a.store_name || a.branch_name}</p>
                      </td>
                      <td className="py-2.5 text-xs text-slate-600">{[a.location_building, a.location_room, a.department_name].filter(Boolean).join(' • ') || '—'}</td>
                      <td className="py-2.5 text-xs text-slate-600">{a.custodian_name?.trim() || '—'}</td>
                      <td className="py-2.5 text-right text-slate-600">{fmtMoney(a.purchase_value)}</td>
                      <td className="py-2.5 text-right font-semibold text-slate-900">{fmtMoney(a.depreciation?.current_book_value ?? a.purchase_value)}</td>
                      <td className="py-2.5"><StatusBadge status={a.status} /></td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <button onClick={() => setActivePanel({ type: 'qr', asset: a })} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="QR/Barcode Label"><QrCode className="w-4 h-4" /></button>
                        {canWrite && a.status !== 'disposed' && (
                          <>
                            <button onClick={() => { setError(''); setActionForm({}); setActivePanel({ type: 'transfer', asset: a }); }} className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-600" title="Transfer"><ArrowRightLeft className="w-4 h-4" /></button>
                            {a.status !== 'checked_out' ? (
                              <button onClick={() => { setError(''); setActionForm({ borrower_type: 'staff' }); setActivePanel({ type: 'checkout', asset: a }); }} className="p-1.5 rounded-lg hover:bg-purple-50 text-purple-600" title="Check Out"><LogOut className="w-4 h-4" /></button>
                            ) : (
                              <button onClick={() => handleCheckin(a.id)} className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-600" title="Check In"><LogIn className="w-4 h-4" /></button>
                            )}
                            <button onClick={() => { setError(''); setActionForm({ maintenance_type: 'repair' }); setActivePanel({ type: 'maintenance', asset: a }); }} className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-600" title="Log Maintenance"><Wrench className="w-4 h-4" /></button>
                            <button onClick={() => { setError(''); setActionForm({ disposal_type: 'scrap' }); setActivePanel({ type: 'dispose', asset: a }); }} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600" title="Request Disposal"><Trash2 className="w-4 h-4" /></button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'checkouts' && (
        <div className={`${cardCls} p-4`}>
          {checkouts.length === 0 ? <EmptyState icon={LogOut} message="No asset check-outs recorded" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                    <th className="pb-2 font-semibold">Asset</th>
                    <th className="pb-2 font-semibold">Borrower</th>
                    <th className="pb-2 font-semibold">Purpose</th>
                    <th className="pb-2 font-semibold">Out / Due</th>
                    <th className="pb-2 font-semibold">Status</th>
                    <th className="pb-2 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {checkouts.map((c) => (
                    <tr key={c.id} className="border-b border-slate-50">
                      <td className="py-2.5"><p className="font-mono text-xs font-bold text-brand-700">{c.asset_tag}</p><p className="text-xs text-slate-600">{c.item_name}</p></td>
                      <td className="py-2.5 text-xs"><span className="capitalize font-semibold">{c.borrower_type}:</span> {c.borrower_name}</td>
                      <td className="py-2.5 text-xs text-slate-500">{c.purpose || '—'}</td>
                      <td className="py-2.5 text-xs text-slate-500">{fmtDate(c.checkout_date)} {c.expected_return_date ? `→ ${fmtDate(c.expected_return_date)}` : ''}</td>
                      <td className="py-2.5"><StatusBadge status={c.status} /></td>
                      <td className="py-2.5 text-right">
                        {c.status === 'checked_out' && canWrite && (
                          <button onClick={() => handleCheckin(c.asset_id)} className="px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-lg text-xs font-semibold">Check In</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'maintenance' && (
        <div className={`${cardCls} p-4`}>
          {maintenanceLogs.length === 0 ? <EmptyState icon={Wrench} message="No maintenance/AMC logs recorded" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                    <th className="pb-2 font-semibold">Asset</th>
                    <th className="pb-2 font-semibold">Type</th>
                    <th className="pb-2 font-semibold">Service Date</th>
                    <th className="pb-2 font-semibold">Vendor</th>
                    <th className="pb-2 font-semibold">Description</th>
                    <th className="pb-2 font-semibold text-right">Cost</th>
                    <th className="pb-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {maintenanceLogs.map((m) => (
                    <tr key={m.id} className="border-b border-slate-50">
                      <td className="py-2.5"><p className="font-mono text-xs font-bold text-brand-700">{m.asset_tag}</p><p className="text-xs text-slate-600">{m.item_name}</p></td>
                      <td className="py-2.5 text-xs capitalize">{m.maintenance_type.replace(/_/g, ' ')}</td>
                      <td className="py-2.5 text-xs text-slate-500">{fmtDate(m.service_date)}</td>
                      <td className="py-2.5 text-xs text-slate-600">{m.vendor_name || m.linked_vendor_name || '—'}</td>
                      <td className="py-2.5 text-xs text-slate-500">{m.description || '—'}</td>
                      <td className="py-2.5 text-right font-semibold">{fmtMoney(m.cost)}</td>
                      <td className="py-2.5"><StatusBadge status={m.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'depreciation' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className={`${cardCls} p-4`}><p className="text-[11px] uppercase text-slate-400 font-semibold">Active Assets</p><p className="text-xl font-bold mt-1">{depReport?.summary?.asset_count || 0}</p></div>
            <div className={`${cardCls} p-4`}><p className="text-[11px] uppercase text-slate-400 font-semibold">Purchase Cost</p><p className="text-xl font-bold mt-1">{fmtMoney(depReport?.summary?.total_purchase_cost)}</p></div>
            <div className={`${cardCls} p-4`}><p className="text-[11px] uppercase text-slate-400 font-semibold">Accum. Depreciation</p><p className="text-xl font-bold mt-1 text-amber-700">{fmtMoney(depReport?.summary?.total_accumulated_depreciation)}</p></div>
            <div className={`${cardCls} p-4`}><p className="text-[11px] uppercase text-slate-400 font-semibold">Current Book Value</p><p className="text-xl font-bold mt-1 text-emerald-700">{fmtMoney(depReport?.summary?.total_current_book_value)}</p></div>
          </div>
          <div className={`${cardCls} p-4`}>
            {(depReport?.schedule || []).length === 0 ? <EmptyState icon={TrendingDown} message="No depreciable assets found" /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                      <th className="pb-2 font-semibold">Asset Tag</th>
                      <th className="pb-2 font-semibold">Item</th>
                      <th className="pb-2 font-semibold">Method</th>
                      <th className="pb-2 font-semibold text-right">Purchase Cost</th>
                      <th className="pb-2 font-semibold text-right">Accum. Dep.</th>
                      <th className="pb-2 font-semibold text-right">Annual Dep.</th>
                      <th className="pb-2 font-semibold text-right">Book Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(depReport?.schedule || []).map((r) => (
                      <tr key={r.id} className="border-b border-slate-50">
                        <td className="py-2 font-mono text-xs font-bold text-brand-700">{r.asset_tag}</td>
                        <td className="py-2 font-medium text-slate-800">{r.item_name}</td>
                        <td className="py-2 text-xs capitalize">{r.depreciation_method.replace(/_/g, ' ')}</td>
                        <td className="py-2 text-right">{fmtMoney(r.cost)}</td>
                        <td className="py-2 text-right text-amber-700">{fmtMoney(r.accumulated_depreciation)}</td>
                        <td className="py-2 text-right text-slate-500">{fmtMoney(r.annual_depreciation)}</td>
                        <td className="py-2 text-right font-bold text-emerald-700">{fmtMoney(r.current_book_value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'disposals' && (
        <div className={`${cardCls} p-4`}>
          {disposals.length === 0 ? <EmptyState icon={Trash2} message="No disposal/scrap requests" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                    <th className="pb-2 font-semibold">Disposal No</th>
                    <th className="pb-2 font-semibold">Asset</th>
                    <th className="pb-2 font-semibold">Type</th>
                    <th className="pb-2 font-semibold text-right">Book Value</th>
                    <th className="pb-2 font-semibold text-right">Salvage</th>
                    <th className="pb-2 font-semibold">Status</th>
                    <th className="pb-2 font-semibold text-right">Approval</th>
                  </tr>
                </thead>
                <tbody>
                  {disposals.map((d) => (
                    <tr key={d.id} className="border-b border-slate-50">
                      <td className="py-2.5 font-mono text-xs font-bold text-rose-700">{d.disposal_number}</td>
                      <td className="py-2.5"><p className="font-mono text-xs font-semibold">{d.asset_tag}</p><p className="text-xs text-slate-600">{d.item_name}</p></td>
                      <td className="py-2.5 text-xs capitalize">{d.disposal_type.replace(/_/g, ' ')}</td>
                      <td className="py-2.5 text-right">{fmtMoney(d.book_value)}</td>
                      <td className="py-2.5 text-right">{fmtMoney(d.salvage_realized)}</td>
                      <td className="py-2.5"><StatusBadge status={d.status} /></td>
                      <td className="py-2.5 text-right space-x-1">
                        {canApprove && d.status === 'pending_approval' && (
                          <>
                            <button onClick={() => handleDisposalDecision(d.id, 'approved')} className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-xs font-semibold">Approve</button>
                            <button onClick={() => handleDisposalDecision(d.id, 'rejected')} className="px-2.5 py-1 bg-rose-50 text-rose-700 rounded-lg text-xs font-semibold">Reject</button>
                          </>
                        )}
                      </td>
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
