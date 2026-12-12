import React, { useState, useEffect, useCallback } from 'react';
import { Landmark, Plus, Search, Edit, Trash2, X, Check } from 'lucide-react';
import { financeService } from '../../services/financeService';
import { FinanceHeader, InlineAlert, btnPrimary, btnSecondary, cardCls, inputCls } from './_shared';

const EMPTY_BANK = {
  bank_name: '',
  bank_branch_name: '',
  ifsc_code: '',
  micr_code: '',
  account_holder_name: '',
  account_number: '',
  gst_no: '',
  address: '',
};

export const FinanceBanks = () => {
  const [banks, setBanks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_BANK);
  const [submitting, setSubmitting] = useState(false);
  const [alert, setAlert] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadBanks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeService.getBanks();
      setBanks(res.banks || []);
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to load banks.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBanks();
  }, [loadBanks]);

  const handleOpenNew = () => {
    setEditing(null);
    setForm(EMPTY_BANK);
    setShowForm((prev) => (editing ? true : !prev));
    setAlert(null);
  };

  const handleEdit = (bank) => {
    setEditing(bank);
    setForm({
      bank_name: bank.bank_name || '',
      bank_branch_name: bank.bank_branch_name || '',
      ifsc_code: bank.ifsc_code || '',
      micr_code: bank.micr_code || '',
      account_holder_name: bank.account_holder_name || '',
      account_number: bank.account_number || '',
      gst_no: bank.gst_no || '',
      address: bank.address || '',
    });
    setShowForm(true);
    setAlert(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelForm = () => {
    setShowForm(false);
    setEditing(null);
    setForm(EMPTY_BANK);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setAlert(null);

    if (!form.bank_name.trim() || !form.bank_branch_name.trim() || !form.ifsc_code.trim()) {
      setAlert({ type: 'error', text: 'Bank Name, Bank Branch Name, and IFSC Code are required.' });
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        await financeService.updateBank(editing.id, form);
        setAlert({ type: 'success', text: 'Bank updated successfully.' });
      } else {
        await financeService.createBank(form);
        setAlert({ type: 'success', text: 'Bank created successfully.' });
      }
      handleCancelForm();
      await loadBanks();
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to save bank.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    setAlert(null);
    try {
      await financeService.deleteBank(id);
      setConfirmDeleteId(null);
      setAlert({ type: 'success', text: 'Bank deleted successfully.' });
      await loadBanks();
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to delete bank.' });
    }
  };

  const filtered = banks.filter((b) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      b.bank_name?.toLowerCase().includes(q) ||
      b.bank_branch_name?.toLowerCase().includes(q) ||
      b.ifsc_code?.toLowerCase().includes(q) ||
      b.account_holder_name?.toLowerCase().includes(q) ||
      b.account_number?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <FinanceHeader
        title="Bank Master"
        subtitle="Manage school bank accounts, IFSC/MICR details, and GST billing information."
        actions={
          <button type="button" onClick={handleOpenNew} className={btnPrimary}>
            {showForm && !editing ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showForm && !editing ? 'Close Form' : 'New Bank'}
          </button>
        }
      />

      <InlineAlert alert={alert} onDismiss={() => setAlert(null)} />

      {/* Inline Modal-Free Create / Edit Form */}
      {showForm && (
        <form onSubmit={handleSave} className={`${cardCls} p-5 space-y-4`}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-800">
              {editing ? `Edit Bank — ${editing.bank_name}` : 'Add New Bank'}
            </h2>
            <button
              type="button"
              onClick={handleCancelForm}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Bank Name <span className="text-rose-500">*</span>
              </label>
              <input
                className={inputCls}
                value={form.bank_name}
                onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                placeholder="e.g., State Bank of India"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Bank Branch Name <span className="text-rose-500">*</span>
              </label>
              <input
                className={inputCls}
                value={form.bank_branch_name}
                onChange={(e) => setForm({ ...form, bank_branch_name: e.target.value })}
                placeholder="e.g., Anna Nagar Main"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                IFSC Code <span className="text-rose-500">*</span>
              </label>
              <input
                className={`${inputCls} uppercase`}
                value={form.ifsc_code}
                onChange={(e) => setForm({ ...form, ifsc_code: e.target.value.toUpperCase() })}
                placeholder="e.g., SBIN0001234"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">MICR Code</label>
              <input
                className={inputCls}
                value={form.micr_code}
                onChange={(e) => setForm({ ...form, micr_code: e.target.value })}
                placeholder="e.g., 600002025"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Account Holder Name
              </label>
              <input
                className={inputCls}
                value={form.account_holder_name}
                onChange={(e) => setForm({ ...form, account_holder_name: e.target.value })}
                placeholder="e.g., GP Public School Trust"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Account Number
              </label>
              <input
                className={inputCls}
                value={form.account_number}
                onChange={(e) => setForm({ ...form, account_number: e.target.value })}
                placeholder="e.g., 304592019482"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">GST No</label>
              <input
                className={`${inputCls} uppercase`}
                value={form.gst_no}
                onChange={(e) => setForm({ ...form, gst_no: e.target.value.toUpperCase() })}
                placeholder="e.g., 33AABCU9603R1ZM"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Address</label>
              <textarea
                rows={2}
                className={inputCls}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Bank branch full address..."
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={handleCancelForm} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={submitting} className={btnPrimary}>
              {submitting ? 'Saving...' : editing ? 'Update Bank' : 'Save Bank'}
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
              placeholder="Search bank, branch, IFSC, account..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
          </div>
          <span className="text-xs font-medium text-slate-500">
            {filtered.length} {filtered.length === 1 ? 'bank' : 'banks'}
          </span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading banks...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Landmark className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No bank records found</p>
            <p className="text-xs text-slate-500">
              Click &quot;New Bank&quot; above to add your first bank account.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Bank &amp; Branch</th>
                  <th className="px-4 py-3">IFSC / MICR</th>
                  <th className="px-4 py-3">Account Details</th>
                  <th className="px-4 py-3">GST &amp; Address</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((bank) => (
                  <tr key={bank.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{bank.bank_name}</p>
                      <p className="text-xs text-slate-500">{bank.bank_branch_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold text-slate-700">
                        {bank.ifsc_code}
                      </p>
                      {bank.micr_code && (
                        <p className="text-xs text-slate-500">MICR: {bank.micr_code}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-700 font-medium">
                        {bank.account_holder_name || '—'}
                      </p>
                      <p className="text-xs font-mono text-slate-500">
                        {bank.account_number || '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      {bank.gst_no && (
                        <p className="text-xs font-mono font-semibold text-slate-700">
                          GST: {bank.gst_no}
                        </p>
                      )}
                      <p className="text-xs text-slate-500 truncate">{bank.address || '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {confirmDeleteId === bank.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span className="text-xs text-rose-600 font-medium">Delete?</span>
                          <button
                            type="button"
                            onClick={() => handleDelete(bank.id)}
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
                            onClick={() => handleEdit(bank)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-brand-50"
                            title="Edit"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(bank.id)}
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
