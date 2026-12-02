import React, { useCallback, useState } from 'react';
import { AlertCircle, Download, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, EmptyState, btnSecondary, cardCls } from '../inventory/_shared';
import { transportService } from '../../services/transportService';
import { scopeParams } from './_shared';

const reportTabs = [
  ['route_roster', 'Route-Wise Student Roster'],
  ['vehicle_occupancy', 'Vehicle Occupancy vs Vacancy'],
  ['expiring_documents', 'Expiring Documents (≤30d)'],
  ['maintenance_summary', 'Fuel & Maintenance Expenses'],
  ['fee_summary', 'Fee Billing & Collections'],
  ['trip_summary', 'Daily Trip Attendance Summary'],
];

export function TransportReports() {
  const { selectedBranch, selectedAcademicYear } = useAuth();
  const [report, setReport] = useState(null);
  const [activeKey, setActiveKey] = useState('route_roster');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setReport(await transportService.getReports(scopeParams(selectedBranch, selectedAcademicYear)));
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to load transport reports.');
    } finally {
      setLoading(false);
    }
  }, [selectedBranch?.id, selectedAcademicYear?.id]);

  useEffectHelper(load);

  const activeRows = Array.isArray(report?.[activeKey]) ? report[activeKey] : [];
  const cols = activeRows.length ? Object.keys(activeRows[0]).filter((c) => typeof activeRows[0][c] !== 'object') : [];

  const exportCsv = () => {
    if (!activeRows.length) return;
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.join(','), ...activeRows.map((row) => cols.map((c) => escape(row[c])).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transport_${activeKey}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        badge="Transport"
        title="Transport Reports & Analytics"
        subtitle="Route rosters, vehicle seat occupancy vs vacancy, expiring compliance documents, fuel/maintenance spend, and fees."
        actions={
          <div className="flex items-center gap-2">
            <button onClick={exportCsv} disabled={!activeRows.length} className={btnSecondary}>
              <Download className="w-4 h-4" /> Export CSV
            </button>
            <button onClick={load} className={btnSecondary}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        }
      />

      {error && (
        <div role="alert" className="flex gap-2 p-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {reportTabs.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setActiveKey(key)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold shrink-0 transition-all ${
              activeKey === key ? 'bg-brand-600 text-white shadow-xs' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {label} ({Array.isArray(report?.[key]) ? report[key].length : 0})
          </button>
        ))}
      </div>

      <section className={`${cardCls} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-bold text-slate-800">{reportTabs.find(([k]) => k === activeKey)?.[1]}</h2>
          <span className="text-xs text-slate-500">{activeRows.length} rows</span>
        </div>
        {loading ? (
          <p className="p-10 text-center text-sm text-slate-500">Loading report data…</p>
        ) : activeRows.length === 0 ? (
          <EmptyState message="No records available for this report in the selected scope." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase text-slate-400 border-b">
                  {cols.map((col) => (
                    <th className="px-4 py-2.5 font-semibold whitespace-nowrap" key={col}>
                      {col.replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeRows.map((row, idx) => (
                  <tr className="border-b border-slate-50 hover:bg-slate-50/70" key={row.id || idx}>
                    {cols.map((col) => (
                      <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap text-xs" key={col}>
                        {row[col] === null || row[col] === undefined || row[col] === '' ? '—' : String(row[col])}
                      </td>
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

function useEffectHelper(fn) {
  React.useEffect(() => { fn(); }, [fn]);
}
