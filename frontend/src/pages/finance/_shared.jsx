import React from 'react';
import { NavLink } from 'react-router-dom';
import { Landmark, Layers, Percent,Receipt } from 'lucide-react';

export const cardCls = 'bg-white rounded-2xl border border-slate-200/80 shadow-xs';
export const inputCls =
  'w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500';
export const btnPrimary =
  'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700 transition-colors disabled:opacity-60';
export const btnSecondary =
  'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors';

const FINANCE_TABS = [
  { to: '/finance/banks', label: 'Banks', icon: Landmark },
  { to: '/finance/bill-types', label: 'Bill Types', icon: Receipt },
  { to: '/finance/segments', label: 'Segments', icon: Layers },
  { to: '/finance/concessions', label: 'Concessions', icon: Percent },
];

export const FinanceHeader = ({ badge = 'Finance Setup', title, subtitle, actions }) => (
  <div className="space-y-4">
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 mb-1.5">
          {badge}
        </span>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>

    <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
      {FINANCE_TABS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            `inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
              isActive
                ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
            }`
          }
        >
          <Icon className="w-3.5 h-3.5" />
          <span>{label}</span>
        </NavLink>
      ))}
    </div>
  </div>
);

export const StatusBadge = ({ status }) => {
  const isActive = status === 'active';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
        isActive
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-slate-100 text-slate-600 border-slate-200'
      }`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-slate-400'}`} />
      {isActive ? 'Active' : 'Inactive'}
    </span>
  );
};

export const InlineAlert = ({ alert, onDismiss }) => {
  if (!alert) return null;
  const isError = alert.type === 'error';
  return (
    <div
      className={`px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-3 ${
        isError
          ? 'bg-rose-50 border-rose-200 text-rose-700'
          : 'bg-emerald-50 border-emerald-200 text-emerald-700'
      }`}
    >
      <span>{alert.text}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-semibold underline opacity-80 hover:opacity-100"
        >
          Dismiss
        </button>
      )}
    </div>
  );
};
