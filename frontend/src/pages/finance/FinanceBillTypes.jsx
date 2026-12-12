import React, { useState, useEffect, useCallback } from 'react';
import { Receipt, Plus, Search, Edit, Trash2, X, Check } from 'lucide-react';
import { financeService } from '../../services/financeService';
import {
  FinanceHeader, InlineAlert, StatusBadge,
  btnPrimary, btnSecondary, cardCls, inputCls,
} from './_shared';

const EMPTY_BILL_TYPE = {
  bill_type_name: '',
  branch_id: '',
  bank_id: '',
  status: 'active',
};

export const FinanceBillTypes = () => {
  const [billTypes, setBillTypes] = useState([]);
  const [branches, setBranches] = useState([]);
  const [banks, setBanks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_BILL_TYPE);
  const [submitting, setSubmitting] = useState(false);
  const [alert, setAlert] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadBillTypes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeService.getBillTypes();
      setBillTypes(res.billTypes || []);
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to load bill types.' });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLookups = useCallback(async () => {
    try {
      const [bRes, bkRes] = await Promise.all([
        financeService.getBranches(),
        financeService.getBanks(),
      ]);
      setBranches(bRes.branches || []);
      setBanks(bkRes.banks || []);
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to load branches/banks.' });
    }
  }, []);

  useEffect(() => {
    loadBillTypes();
    loadLookups();
  }, [loadBillTypes, loadLookups]);

  const handleOpenNew = () => {
    setEditing(null);
    setForm(EMPTY_BILL_TYPE);
    setShowForm((prev) => !prev);
    setAlert(null);
  };

  const handleEdit = (bt) => {
    setEditing(bt);
    setForm({
      bill_type_name: bt.bill_type_name || '',
      branch_id: bt.branch_id ? String(bt.branch_id) : '',
      bank_id: bt.bank_id ? String(bt.bank_id) : '',
      status: bt.status || 'active',
    });
    setShowForm(true);
    setAlert(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelForm = () => {
    setShowForm(false);
    setEditing(null);
    setForm(EMPTY_BILL_TYPE);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setAlert(null);

    if (!form.bill_type_name.trim() || !form.branch_id || !form.bank_id) {
      setAlert({ type: 'error', text: 'Bill Type Name, Branch, and Bank are required.' });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        bill_type_name: form.bill_type_name.trim(),
        branch_id: Number(form.branch_id),
        bank_id: Number(form.bank_id),
        status: form.status,
      };
      if (editing) {
        await financeService.updateBillType(editing.id, payload);
        setAlert({ type: 'success', text: 'Bill Type updated successfully.' });
      } else {
        await financeService.createBillType(payload);
        setAlert({ type: 'success', text: 'Bill Type created successfully.' });
      }
      handleCancelForm();
      await loadBillTypes();
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to save bill type.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    setAlert(null);
    try {
      await financeService.deleteBillType(id);
      setConfirmDeleteId(null);
      setAlert({ type: 'success', text: 'Bill Type deleted successfully.' });
      await loadBillTypes();
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to delete bill type.' });
    }
  };

  const filtered = billTypes.filter((bt) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      bt.bill_type_name?.toLowerCase().includes(q) ||
      bt.branch_name?.toLowerCase().includes(q) ||
      bt.bank_name?.toLowerCase().includes(q) ||
      bt.ifsc_code?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <FinanceHeader
        title="Bill Type"
        subtitle="Define bill types linked to a branch and bank account."
        actions={
          <button type="button" onClick={handleOpenNew} className={btnPrimary}>
            {showForm && !editing ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showForm && !editing ? 'Close Form' : 'New Bill Type'}
          </button>
        }
      />

      <InlineAlert alert={alert} onDismiss={() => setAlert(null)} />

      {/* Inline Modal-Free Create / Edit Form */}
      {showForm && (
        <form onSubmit={handleSave} className={`${cardCls} p-5 space-y-4`}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-800">
              {editing ? `Edit Bill Type — ${editing.bill_type_name}` : 'Add New Bill Type'}
            </h2>
            <button
              type="button"
              onClick={handleCancelForm}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Bill Type Name <span className="text-rose-500">*</span>
              </label>
              <input
                className={inputCls}
                value={form.bill_type_name}
                onChange={(e) => setForm({ ...form, bill_type_name: e.target.value })}
                placeholder="e.g., Tuition Fee, Transport Fee"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Status
              </label>
              <select
                className={inputCls}
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Branch <span className="text-rose-500">*</span>
              </label>
              <select
                className={inputCls}
                value={form.branch_id}
                onChange={(e) => setForm({ ...form, branch_id: e.target.value })}
                required
              >
                <option value="">— Select Branch —</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}{b.code ? ` (${b.code})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Bank <span className="text-rose-500">*</span>
              </label>
              <select
                className={inputCls}
                value={form.bank_id}
                onChange={(e) => setForm({ ...form, bank_id: e.target.value })}
                required
              >
                <option value="">— Select Bank —</option>
                {banks.map((bk) => (
                  <option key={bk.id} value={bk.id}>
                    {bk.bank_name} — {bk.bank_branch_name} ({bk.ifsc_code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={handleCancelForm} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={submitting} className={btnPrimary}>
              {submitting ? 'Saving...' : editing ? 'Update Bill Type' : 'Save Bill Type'}
            </button>
          </div>
        </form>
      )}

      {/* Search & List */}
      <div className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bill type, branch, bank..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
          </div>
          <span className="text-xs font-medium text-slate-500">
            {filtered.length} {filtered.length === 1 ? 'bill type' : 'bill types'}
          </span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading bill types...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No bill types found</p>
            <p className="text-xs text-slate-500">
              Click &quot;New Bill Type&quot; above to add your first bill type.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Bill Type</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Bank</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((bt) => (
                  <tr key={bt.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {bt.bill_type_name}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-700">{bt.branch_name || '—'}</p>
                      {bt.branch_code && (
                        <p className="text-xs text-slate-500">{bt.branch_code}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-700">{bt.bank_name || '—'}</p>
                      <p className="text-xs text-slate-500">
                        {bt.bank_branch_name}
                        {bt.ifsc_code && ` • ${bt.ifsc_code}`}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={bt.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {confirmDeleteId === bt.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span className="text-xs text-rose-600 font-medium">Delete?</span>
                          <button
                            type="button"
                            onClick={() => handleDelete(bt.id)}
                            className="p-1.5 rounded-lg bg-rose-600 text-white hover:bg-rose-700"
                            title="Confirm Delete"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEdit(bt)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-brand-50"
                            title="Edit"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(bt.id)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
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