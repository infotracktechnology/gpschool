import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save, Loader2 } from 'lucide-react';
import { inventoryService } from '../../services/inventoryService';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, Field, inputCls, btnPrimary, btnSecondary, cardCls } from './_shared';

export const AllocationForm = () => {
  const navigate = useNavigate();
  const { branches, selectedBranch } = useAuth();
  const [lookups, setLookups] = useState({ items: [], stores: [], departments: [], classes: [], staff: [], students: [] });
  const [form, setForm] = useState({
    branch_id: selectedBranch?.id && selectedBranch.id !== 'all' ? selectedBranch.id : '',
    store_id: '',
    item_id: '', allocated_to_type: 'department', allocated_to_id: '',
    allocated_date: new Date().toISOString().slice(0, 10),
    expected_return_date: '',
    quantity: '', unit_cost: '', batch_number: '', expiry_date: '', purpose: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const [itemsRes, lkRes] = await Promise.all([
        inventoryService.getItems({ status: 'active' }),
        inventoryService.getLookups(form.branch_id),
      ]);
      setLookups({
        items: itemsRes.items || [],
        stores: lkRes.stores || [],
        departments: lkRes.departments || [],
        classes: lkRes.classes || [],
        staff: lkRes.staff || [],
        students: lkRes.students || [],
      });
    })();
  }, [form.branch_id]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const targets = form.allocated_to_type === 'department' ? lookups.departments
    : form.allocated_to_type === 'class' ? lookups.classes
    : form.allocated_to_type === 'staff' ? lookups.staff
    : form.allocated_to_type === 'student' ? lookups.students
    : [];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.branch_id || !form.item_id) return setError('Branch and item are required.');
    if (form.allocated_to_type !== 'event' && !form.allocated_to_id) return setError('Select recipient.');
    setSaving(true);
    try {
      await inventoryService.createAllocation({
        ...form,
        branch_id: Number(form.branch_id),
        store_id: form.store_id ? Number(form.store_id) : null,
        item_id: Number(form.item_id),
        allocated_to_id: form.allocated_to_type === 'event' ? 0 : Number(form.allocated_to_id),
        quantity: Number(form.quantity),
        unit_cost: Number(form.unit_cost) || 0,
        batch_number: form.batch_number || null,
        expiry_date: form.expiry_date || null,
      });
      navigate('/inventory/allocations');
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <PageHeader
        badge="Stock Issue"
        title="New Stock Issue / Allocation"
        subtitle="Issue or reserve consumables for departments, classrooms, staff or students."
        onBack="/inventory/allocations"
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}

        <div className={`${cardCls} p-5 space-y-4`}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Branch" required>
              <select className={inputCls} value={form.branch_id} onChange={set('branch_id')} required>
                <option value="">— Select Branch —</option>
                {(branches || []).filter((b) => b.id !== 'all').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Issuing Store">
              <select className={inputCls} value={form.store_id} onChange={set('store_id')}>
                <option value="">— Default Store —</option>
                {lookups.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Item" required>
              <select className={inputCls} value={form.item_id} onChange={(e) => {
                const it = lookups.items.find((x) => String(x.id) === e.target.value);
                setForm({ ...form, item_id: e.target.value, unit_cost: it?.unit_cost || '' });
              }} required>
                <option value="">— Select Item —</option>
                {lookups.items.map((it) => (
                  <option key={it.id} value={it.id}>{it.item_code} — {it.name} (Avail: {Number(it.available_qty || 0)})</option>
                ))}
              </select>
            </Field>
            <Field label="Recipient Type" required>
              <select className={inputCls} value={form.allocated_to_type} onChange={(e) => setForm({ ...form, allocated_to_type: e.target.value, allocated_to_id: '' })} required>
                <option value="department">Department</option>
                <option value="class">Classroom / Class</option>
                <option value="staff">Staff Member</option>
                <option value="student">Student (Uniform / Kit / Lab)</option>
                <option value="event">Event / General Purpose</option>
              </select>
            </Field>
            {form.allocated_to_type === 'event' ? (
              <Field label="Event / Purpose Name" required><input className={inputCls} value={form.purpose} onChange={set('purpose')} placeholder="e.g. Annual Science Fair" required /></Field>
            ) : (
              <Field label={`Select ${form.allocated_to_type}`} required>
                <select className={inputCls} value={form.allocated_to_id} onChange={set('allocated_to_id')} required>
                  <option value="">— Select —</option>
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}{t.admission_no ? ` (${t.admission_no})` : t.emp_no ? ` (${t.emp_no})` : ''}</option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Issue Date" required><input type="date" className={inputCls} value={form.allocated_date} onChange={set('allocated_date')} required /></Field>
            <Field label="Quantity" required><input type="number" step="0.01" min="0.01" className={inputCls} value={form.quantity} onChange={set('quantity')} required /></Field>
            <Field label="Unit Cost"><input type="number" step="0.01" className={inputCls} value={form.unit_cost} onChange={set('unit_cost')} /></Field>
            <Field label="Batch Number"><input className={inputCls} value={form.batch_number} onChange={set('batch_number')} /></Field>
            <Field label="Expected Return Date"><input type="date" className={inputCls} value={form.expected_return_date} onChange={set('expected_return_date')} /></Field>
            {form.allocated_to_type !== 'event' && (
              <Field label="Purpose / Remarks"><input className={inputCls} value={form.purpose} onChange={set('purpose')} placeholder="e.g. Lab Session / Uniform Issue" /></Field>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-3">
          <button type="button" onClick={() => navigate('/inventory/allocations')} className={btnSecondary}>Cancel</button>
          <button type="submit" disabled={saving} className={btnPrimary}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Issue / Reserve Stock
          </button>
        </div>
      </form>
    </div>
  );
};
