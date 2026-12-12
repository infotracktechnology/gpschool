import React, { useState, useEffect, useCallback } from 'react';
import { Layers, Plus, Search, Edit, Trash2, X, Check } from 'lucide-react';
import { financeService } from '../../services/financeService';
import { getBranches } from '../../services/api';
import {
  FinanceHeader,
  InlineAlert,
  StatusBadge,
  btnPrimary,
  btnSecondary,
  cardCls,
  inputCls,
} from './_shared';

const EMPTY_SEGMENT = {
  segment_name: '',
  branch_id: '',
  status: 'active',
};

export const FinanceSegments = () => {
  const [segments, setSegments] = useState([]);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterBranch, setFilterBranch] = useState('all');
  const [filterStatus, setFilterStatus] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_SEGMENT);
  const [submitting, setSubmitting] = useState(false);
  const [alert, setAlert] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [segRes, branchList] = await Promise.all([
        financeService.getSegments(),
        getBranches(),
      ]);
      setSegments(segRes.segments || []);
      setBranches(branchList || []);
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to load segments.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleOpenNew = () => {
    setEditing(null);
    setForm({
      ...EMPTY_SEGMENT,
      branch_id: branches.length === 1 ? String(branches[0].id) : '',
    });
    setShowForm((prev) => (editing ? true : !prev));
    setAlert(null);
  };

  const handleEdit = (seg) => {
    setEditing(seg);
    setForm({
      segment_name: seg.segment_name || '',
      branch_id: seg.branch_id ? String(seg.branch_id) : '',
      status: seg.status || 'active',
    });
    setShowForm(true);
    setAlert(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelForm = () => {
    setShowForm(false);
    setEditing(null);
    setForm(EMPTY_SEGMENT);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setAlert(null);

    if (!form.segment_name.trim() || !form.branch_id) {
      setAlert({ type: 'error', text: 'Segment Name and Branch are required.' });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        segment_name: form.segment_name.trim(),
        branch_id: Number(form.branch_id),
        status: form.status,
      };
      if (editing) {
        await financeService.updateSegment(editing.id, payload);
        setAlert({ type: 'success', text: 'Segment updated successfully.' });
      } else {
        await financeService.createSegment(payload);
        setAlert({ type: 'success', text: 'Segment created successfully.' });
      }
      handleCancelForm();
      await loadData();
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to save segment.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    setAlert(null);
    try {
      await financeService.deleteSegment(id);
      setConfirmDeleteId(null);
      setAlert({ type: 'success', text: 'Segment deleted successfully.' });
      await loadData();
    } catch (err) {
      setAlert({ type: 'error', text: err.message || 'Failed to delete segment.' });
    }
  };

  const filtered = segments.filter((s) => {
    if (filterBranch !== 'all' && String(s.branch_id) !== String(filterBranch)) return false;
    if (filterStatus && s.status !== filterStatus) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      s.segment_name?.toLowerCase().includes(q) ||
      s.branch_name?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <FinanceHeader
        title="Fee Segments"
        subtitle="Define branch-wise finance segments (e.g., Tuition, Transport, Hostel, Misc)."
        actions={
          <button type="button" onClick={handleOpenNew} className={btnPrimary}>
            {showForm && !editing ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showForm && !editing ? 'Close Form' : 'New Segment'}
          </button>
        }
      />

      <InlineAlert alert={alert} onDismiss={() => setAlert(null)} />

      {/* Inline Modal-Free Create / Edit Form */}
      {showForm && (
        <form onSubmit={handleSave} className={`${cardCls} p-5 space-y-4`}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-800">
              {editing ? `Edit Segment — ${editing.segment_name}` : 'Add New Segment'}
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
                Segment Name <span className="text-rose-500">*</span>
              </label>
              <input
                className={inputCls}
                value={form.segment_name}
                onChange={(e) => setForm({ ...form, segment_name: e.target.value })}
                placeholder="e.g., Primary Tuition"
                required
              />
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
                <option value="">Select Branch</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} {b.code ? `(${b.code})` : ''}
                  </option>
                ))}
              </select>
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
              {submitting ? 'Saving...' : editing ? 'Update Segment' : 'Save Segment'}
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
                placeholder="Search segment..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              />
            </div>

            <select
              value={filterBranch}
              onChange={(e) => setFilterBranch(e.target.value)}
              className="px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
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
            {filtered.length} {filtered.length === 1 ? 'segment' : 'segments'}
          </span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading segments...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Layers className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No segments found</p>
            <p className="text-xs text-slate-500">
              Click &quot;New Segment&quot; above to create a finance segment.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Segment Name</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((seg) => (
                  <tr key={seg.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="px-4 py-3 font-semibold text-slate-800">{seg.segment_name}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {seg.branch_name || `Branch #${seg.branch_id}`}
                      {seg.branch_code ? (
                        <span className="ml-1.5 text-xs text-slate-400">({seg.branch_code})</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={seg.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {confirmDeleteId === seg.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span className="text-xs text-rose-600 font-medium">Delete?</span>
                          <button
                            type="button"
                            onClick={() => handleDelete(seg.id)}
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
                            onClick={() => handleEdit(seg)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-brand-50"
                            title="Edit"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(seg.id)}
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
