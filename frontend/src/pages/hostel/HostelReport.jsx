import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Download, RefreshCw } from 'lucide-react';
import { api } from '../../api/client';
import { btnSecondary, cardCls, EmptyState, PageHeader } from '../inventory/_shared';
import { HOSTEL_REPORTS } from './hostelConfig';

const displayValue = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return String(value);
  return String(value).replace(/_/g, ' ');
};

export default function HostelReport() {
  const { reportType } = useParams();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const report = HOSTEL_REPORTS.find((item) => item.type === reportType);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get(`/hostel/reports/${reportType}`);
      setRows(response.rows || []);
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to load Hostel report.');
    } finally {
      setLoading(false);
    }
  }, [reportType]);

  useEffect(() => { load(); }, [load]);

  const columns = rows.length ? Object.keys(rows[0]) : [];

  const exportCsv = () => {
    if (!rows.length) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [columns.join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hostel_${reportType}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        badge="Hostel & Mess Reports"
        title={report?.title || 'Hostel report'}
        subtitle="Report data follows the selected branch and academic year."
        onBack="/hostel"
        actions={
          <div className="flex items-center gap-2">
            <button type="button" onClick={exportCsv} disabled={!rows.length} className={btnSecondary}>
              <Download className="w-4 h-4" /> Export CSV
            </button>
            <button type="button" onClick={load} className={btnSecondary}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        }
      />

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {HOSTEL_REPORTS.map((r) => (
          <button
            key={r.type}
            type="button"
            onClick={() => navigate(`/hostel/reports/${r.type}`)}
            className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition-all ${
              r.type === reportType ? 'bg-brand-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {r.title}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 p-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      <section className={`${cardCls} overflow-hidden`}>
        {loading ? (
          <div className="p-12 text-center text-slate-500">
            <RefreshCw className="w-5 h-5 animate-spin inline mr-2" />
            Loading report…
          </div>
        ) : rows.length === 0 ? (
          <EmptyState message="No report data found for this scope." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {columns.map((column) => (
                    <th key={column} className="px-4 py-3 font-bold whitespace-nowrap">{column.replace(/_/g, ' ')}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row, index) => (
                  <tr key={row.id || `${index}`} className="hover:bg-slate-50">
                    {columns.map((column) => (
                      <td key={column} className="px-4 py-3 text-slate-700 text-xs whitespace-nowrap">{displayValue(row[column])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
