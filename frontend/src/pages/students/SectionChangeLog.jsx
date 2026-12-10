import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  History,
  RefreshCw,
  Search,
  Building2,
  Calendar,
  GraduationCap,
  Layers,
  ArrowRight,
  Users,
  ChevronLeft,
  ChevronRight,
  Filter,
} from 'lucide-react';
import { api } from '../../api/client';
import { Badge } from '../../components/common/Badge';
import { useAuth } from '../../context/AuthContext';

const PAGE_SIZE = 50;

export const SectionChangeLog = () => {
  const { user, selectedBranch, branches = [], selectedAcademicYear, academicYears = [] } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';

  // Filters
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedYearId, setSelectedYearId] = useState('');
  const [classes, setClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [sections, setSections] = useState([]);
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');

  // Data
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  // Sync Branch from AuthContext
  useEffect(() => {
    if (selectedBranch && selectedBranch.id !== 'all') {
      setSelectedBranchId(String(selectedBranch.id));
    } else if (branches.length > 0 && !selectedBranchId) {
      setSelectedBranchId(String(branches[0].id));
    }
  }, [selectedBranch, branches]);

  // Sync Academic Year from AuthContext
  useEffect(() => {
    if (selectedAcademicYear) {
      setSelectedYearId(String(selectedAcademicYear.id));
    } else if (academicYears.length > 0 && !selectedYearId) {
      const currentYear = academicYears.find((y) => y.is_current) || academicYears[0];
      setSelectedYearId(String(currentYear.id));
    }
  }, [selectedAcademicYear, academicYears]);

  // Fetch Classes when Branch changes
  useEffect(() => {
    if (!selectedBranchId) {
      setClasses([]);
      setSelectedClassId('');
      return;
    }
    const fetchClasses = async () => {
      try {
        const res = await api.get(`/academics/classes?branch_id=${selectedBranchId}`);
        const classList = res.classes || res.data || [];
        setClasses(classList);
        setSelectedClassId((prev) =>
          prev && classList.some((c) => String(c.id) === String(prev))
            ? prev
            : classList.length > 0
            ? String(classList[0].id)
            : ''
        );
      } catch (err) {
        console.error('Failed to load classes:', err);
      }
    };
    fetchClasses();
  }, [selectedBranchId]);

  // Fetch Sections when Class changes
  useEffect(() => {
    if (!selectedBranchId || !selectedClassId) {
      setSections([]);
      setSelectedSectionId('');
      return;
    }
    const fetchSections = async () => {
      try {
        const res = await api.get(
          `/academics/sections?branch_id=${selectedBranchId}&class_id=${selectedClassId}`
        );
        setSections(res.sections || res.data || []);
      } catch (err) {
        console.error('Failed to load sections:', err);
      }
    };
    fetchSections();
  }, [selectedBranchId, selectedClassId]);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedBranchId) params.append('branch_id', selectedBranchId);
      if (selectedYearId) params.append('academic_year_id', selectedYearId);
      if (selectedClassId) params.append('class_id', selectedClassId);
      if (selectedSectionId) params.append('section_id', selectedSectionId);
      if (dateFrom) params.append('date_from', dateFrom);
      if (dateTo) params.append('date_to', dateTo);
      if (search) params.append('search', search);
      params.append('page', String(page));
      params.append('limit', String(PAGE_SIZE));

      const res = await api.get(`/students/section-change/logs?${params.toString()}`);
      setLogs(res.logs || []);
      setTotal(res.total || 0);
      setTotalPages(res.total_pages || 1);
    } catch (err) {
      console.error('Failed to load section change logs:', err);
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId, selectedYearId, selectedClassId, selectedSectionId, dateFrom, dateTo, search, page]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  // Reset to page 1 when filters change (except page itself)
  useEffect(() => {
    setPage(1);
  }, [selectedBranchId, selectedYearId, selectedClassId, selectedSectionId, dateFrom, dateTo, search]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setSearch(searchInput.trim());
  };

  const handleClearFilters = () => {
    setSelectedClassId('');
    setSelectedSectionId('');
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setSearchInput('');
  };

  const formatDateTime = (dt) => {
    if (!dt) return '—';
    const d = new Date(dt);
    return d.toLocaleString(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // Group consecutive rows sharing the same batch_id
  const groupedLogs = useMemo(() => {
    const groups = [];
    for (const log of logs) {
      const last = groups[groups.length - 1];
      if (last && last.batchId === log.batch_id) {
        last.items.push(log);
      } else {
        groups.push({ batchId: log.batch_id, items: [log] });
      }
    }
    return groups;
  }, [logs]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface p-6 rounded-2xl border border-border shadow-sm">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-brand-50 text-brand-600 rounded-xl">
            <History className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-heading">Section Change Log</h1>
            <p className="text-sm text-muted mt-1">
              Audit trail of student section transfers — who moved whom, when, and why
            </p>
          </div>
        </div>

        <button
          onClick={fetchLogs}
          className="flex items-center gap-2 px-4 py-2 border border-border rounded-xl text-sm font-medium hover:bg-slate-50 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-surface p-5 rounded-2xl border border-border shadow-sm space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Branch */}
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" /> Branch
            </label>
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              disabled={!isSuperAdmin && branches.length <= 1}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-sm font-medium focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 disabled:bg-slate-50 disabled:text-muted"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {/* Academic Year */}
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" /> Academic Year
            </label>
            <select
              value={selectedYearId}
              onChange={(e) => setSelectedYearId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-sm font-medium focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            >
              <option value="">All Years</option>
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.name} {ay.is_current ? '(Current)' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Class */}
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <GraduationCap className="w-3.5 h-3.5" /> Class
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setSelectedSectionId('');
              }}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-sm font-medium focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            >
              <option value="">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.code ? `(${c.code})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Section */}
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" /> Section
            </label>
            <select
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
              disabled={!selectedClassId}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-sm font-medium focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 disabled:bg-slate-50 disabled:text-muted"
            >
              <option value="">All Sections</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  Section {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          {/* Date From */}
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
              From Date
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-sm font-medium focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
          </div>

          {/* Date To */}
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
              To Date
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-sm font-medium focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
          </div>

          {/* Student Search */}
          <form onSubmit={handleSearchSubmit} className="lg:col-span-1">
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
              Student Search
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-muted" />
                <input
                  type="text"
                  placeholder="Name or admission no..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-border bg-white focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 transition-colors"
              >
                Go
              </button>
            </div>
          </form>

          {/* Clear Filters */}
          <div>
            <button
              type="button"
              onClick={handleClearFilters}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm font-medium hover:bg-slate-50 transition-colors"
            >
              <Filter className="w-4 h-4 text-muted" /> Clear Filters
            </button>
          </div>
        </div>
      </div>

      {/* Log Table */}
      <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="p-4 border-b border-border bg-slate-50/50 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-heading text-sm">Transfer History</h3>
            <p className="text-xs text-muted">
              {total} record{total === 1 ? '' : 's'} found
            </p>
          </div>
          {total > 0 && (
            <Badge variant="primary" className="text-xs font-semibold">
              {total} Entries
            </Badge>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse min-w-[900px]">
            <thead>
              <tr className="bg-slate-50/75 border-b border-border text-xs uppercase font-semibold text-slate-500">
                <th className="py-3 px-4">Date & Time</th>
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Class</th>
                <th className="py-3 px-4">Transfer Route</th>
                <th className="py-3 px-4">Roll No</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4">Done By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-muted">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" />
                    Loading section change log...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-muted">
                    <Users className="w-10 h-10 stroke-[1.5] mx-auto mb-2 opacity-40" />
                    <p className="text-sm font-medium text-heading">No transfer records found</p>
                    <p className="text-xs text-muted mt-1">
                      Section changes will appear here once students are moved between sections.
                    </p>
                  </td>
                </tr>
              ) : (
                groupedLogs.map((group) =>
                  group.items.map((log, idx) => (
                    <tr
                      key={log.id}
                      className={`hover:bg-slate-50/50 transition-colors ${
                        idx === 0 && group.items.length > 1 ? 'border-t-2 border-t-brand-100' : ''
                      }`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap text-xs text-muted font-mono">
                        {formatDateTime(log.created_at)}
                        {idx === 0 && group.items.length > 1 && (
                          <span className="block text-[10px] text-brand-600 font-sans font-semibold mt-0.5">
                            Batch of {group.items.length}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-heading">{log.student_name || '—'}</div>
                        <div className="text-xs text-muted font-mono">
                          {log.admission_no || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                        {log.class_name || '—'}
                        {log.academic_year_name && (
                          <span className="block text-[10px] text-muted font-normal">
                            {log.academic_year_name}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 text-xs whitespace-nowrap">
                          <span className="font-medium text-rose-700 bg-rose-50 px-2 py-0.5 rounded">
                            {log.source_class_name
                              ? `${log.source_class_name} Sec ${log.source_section_display || log.source_section_name || '—'}`
                              : log.source_section_display || log.source_section_name || '—'}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-muted shrink-0" />
                          <span className="font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                            {log.target_class_name || log.class_name || '—'} Sec{' '}
                            {log.target_section_display || log.target_section_name || '—'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono whitespace-nowrap">
                        <span className="text-slate-500">{log.source_roll_no || '—'}</span>
                        <span className="mx-1 text-muted">→</span>
                        <span className="font-semibold text-heading">
                          {log.auto_renumber && log.new_roll_no
                            ? log.new_roll_no
                            : log.source_roll_no || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-[220px]">
                        <span className="line-clamp-2">{log.reason || '—'}</span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-xs font-medium text-heading">
                          {log.performer_name || '—'}
                        </div>
                        {log.performer_role && (
                          <span className="text-[10px] text-muted uppercase">{log.performer_role}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-border flex items-center justify-between">
            <span className="text-xs text-muted">
              Page {page} of {totalPages} • Showing {logs.length} of {total} records
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-border hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-border hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Next <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SectionChangeLog;
