import React, { useState, useEffect, useCallback } from 'react';
import { Percent, Plus, Search, Edit, Trash2, X, Check } from 'lucide-react';
import { financeService } from '../../services/financeService';
import { getAcademicYears } from '../../services/api';
import {
  FinanceHeader,
  InlineAlert,
  StatusBadge,
  btnPrimary,
  btnSecondary,
  cardCls,
  inputCls,
} from './_shared';

const EMPTY_CONCESSION = {
  academic_year_id: '',
  concession_name: '',
  type: 'percentage',
  value_amount: '',
  status: 'active',
};

export const FinanceConcessions = () => {
  const [concessions, setConcessions] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterYear, setFilterYear] = useState('all');
  const [filterType, setFilterType] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_CONCESSION);
  const [submitting, setSubmitting] = useState(false);
  const [alert, setAlert] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [concRes, ayRes] = await Promise.all([
        financeService.getConcessions(),
        getAcademicYears(),
      ]);
      setConcessions(concRes.concessions || []);
      const ayList = Array.isArray(ayRes) ? ayRes : ayRes?.data || [];
      setAcademicYears(ayList);
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to load concessions.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const defaultAcademicYearId = () => {
    const current = academicYears.find((y) => y.is_current);
    return current ? String(current.id) : academicYears[0] ? String(academicYears[0].id) : '';
  };

  const handleOpenNew = () => {
    setEditing(null);
    setForm({
      ...EMPTY_CONCESSION,
      academic_year_id: defaultAcademicYearId(),
    });
    setShowForm((prev) => (editing ? true : !prev));
    setAlert(null);
  };

  const handleEdit = (item) => {
    setEditing(item);
    setForm({
      academic_year_id: item.academic_year_id ? String(item.academic_year_id) : '',
      concession_name: item.concession_name || '',
      type: item.type || 'percentage',
      value_amount: item.value_amount ?? '',
      status: item.status || 'active',
    });
    setShowForm(true);
    setAlert(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelForm = () => {
    setShowForm(false);
    setEditing(null);
    setForm(EMPTY_CONCESSION);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setAlert(null);

    if (!form.academic_year_id || !form.concession_name.trim() || !form.type || form.value_amount === '') {
      setAlert({
        type: 'error',
        text: 'Academic Year, Concession Name, Type, and Value Amount are required.',
      });
      return;
    }

    const numVal = Number(form.value_amount);
    if (!Number.isFinite(numVal) || numVal < 0) {
      setAlert({ type: 'error', text: 'Value Amount must be a valid non-negative number.' });
      return;
    }
    if (form.type === 'percentage' && numVal > 100) {
      setAlert({ type: 'error', text: 'Percentage concession cannot exceed 100%.' });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        academic_year_id: Number(form.academic_year_id),
        concession_name: form.concession_name.trim(),
        type: form.type,
        value_amount: numVal,
        status: form.status,
      };
      if (editing) {
        await financeService.updateConcession(editing.id, payload);
        setAlert({ type: 'success', text: 'Concession updated successfully.' });
      } else {
        await financeService.createConcession(payload);
        setAlert({ type: 'success', text: 'Concession created successfully.' });
      }
      handleCancelForm();
      await loadData();
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to save concession.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    setAlert(null);
    try {
      await financeService.deleteConcession(id);
      setConfirmDeleteId(null);
      setAlert({ type: 'success', text: 'Concession deleted successfully.' });
      await loadData();
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to delete concession.' });
    }
  };

  const filtered = concessions.filter((c) => {
    if (filterYear !== 'all' && String(c.academic_year_id) !== String(filterYear)) return false;
    if (filterType && c.type !== filterType) return false;
    if (filterStatus && c.status !== filterStatus) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.concession_name?.toLowerCase().includes(q) ||
      c.academic_year_name?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <FinanceHeader
        title="Concessions"
        subtitle="Configure academic-year-wise percentage or fixed fee concessions."
        actions={
          <button type="button" onClick={handleOpenNew} className={btnPrimary}>
            {showForm && !editing ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showForm && !editing ? 'Close Form' : 'New Concession'}
          </button>
        }
      />

      <InlineAlert alert={alert} onDismiss={() => setAlert(null)} />

      {/* Inline Modal-Free Create / Edit Form */}
      {showForm && (
        <form onSubmit={handleSave} className={`${cardCls} p-5 space-y-4`}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-800">
              {editing ? `Edit Concession — ${editing.concession_name}` : 'Add New Concession'}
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
                Academic Year <span className="text-rose-500">*</span>
              </label>
              <select
                className={inputCls}
                value={form.academic_year_id}
                onChange={(e) => setForm({ ...form, academic_year_id: e.target.value })}
                required
              >
                <option value="">Select Academic Year</option>
                {academicYears.map((ay) => (
                  <option key={ay.id} value={ay.id}>
                    {ay.name} {ay.is_current ? '(Current)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Concession Name <span className="text-rose-500">*</span>
              </label>
              <input
                className={inputCls}
                value={form.concession_name}
                onChange={(e) => setForm({ ...form, concession_name: e.target.value })}
                placeholder="e.g., Sibling Discount / Merit Scholarship"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Type <span className="text-rose-500">*</span>
              </label>
              <select
                className={inputCls}
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                required
              >
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed Amount (₹)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Value ({form.type === 'percentage' ? '%' : '₹'}){' '}
                <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                max={form.type === 'percentage' ? '100' : undefined}
                className={inputCls}
                value={form.value_amount}
                onChange={(e) => setForm({ ...form, value_amount: e.target.value })}
                placeholder={form.type === 'percentage' ? 'e.g., 15' : 'e.g., 5000'}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Status <span className="text-rose-500">*</span>
              </label>
              <select
                className={inputCls}
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                required
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={handleCancelForm} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={submitting} className={btnPrimary}>
              {submitting ? 'Saving...' : editing ? 'Update Concession' : 'Save Concession'}
            </button>
          </div>
        </form>
      )}

      {/* Filters & Table */}
      <div className={`${cardCls} overflow-hidden`}>
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search concession..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              />
            </div>

            <select
              value={filterYear}
              onChange={(e) => setFilterYear(e.target.value)}
              className="px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
            >
              <option value="all">All Academic Years</option>
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.name}
                </option>
              ))}
            </select>

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
            >
              <option value="">All Types</option>
              <option value="percentage">Percentage</option>
              <option value="fixed">Fixed</option>
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
            >
              <option value="">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          <span className="text-xs font-medium text-slate-500">
            {filtered.length} {filtered.length === 1 ? 'concession' : 'concessions'}
          </span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading concessions...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Percent className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No concessions found</p>
            <p className="text-xs text-slate-500">
              Click &quot;New Concession&quot; above to add a fee concession.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Concession Name</th>
                  <th className="px-4 py-3">Academic Year</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Value Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {item.concession_name}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {item.academic_year_name || `Year #${item.academic_year_id}`}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                          item.type === 'percentage'
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {item.type === 'percentage' ? 'Percentage' : 'Fixed'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-800">
                      {item.type === 'percentage'
                        ? `${Number(item.value_amount).toFixed(2)}%`
                        : `₹${Number(item.value_amount).toLocaleString('en-IN', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}`}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {confirmDeleteId === item.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span className="text-xs text-rose-600 font-medium">Delete?</span>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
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
                            onClick={() => handleEdit(item)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-brand-50"
                            title="Edit"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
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
