import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Users, ShieldCheck, Clock, CalendarDays, Banknote, Lock, Unlock,
  FileSpreadsheet, FileText, Plus, CheckCircle2, XCircle, AlertTriangle,
  Fingerprint, Wallet, UserMinus, BarChart3, Printer, Download, RefreshCw, Search,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { hrPayrollService } from '../../services/hrPayrollService';
import { useAuth } from '../../context/AuthContext';

const cardCls = 'bg-white rounded-2xl border border-slate-200/80 shadow-xs';
const inputCls = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500';
const btnPrimary = 'px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold rounded-xl flex items-center gap-2 transition disabled:opacity-50';
const btnSecondary = 'px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold rounded-xl flex items-center gap-2 transition';

const fmtMoney = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (d) => (d ? String(d).slice(0, 10) : '—');

const StatusPill = ({ status }) => {
  const s = String(status || '').toLowerCase();
  const tone = ['verified', 'approved', 'cleared', 'settled', 'locked', 'active', 'assigned', 'reimbursed'].includes(s)
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : ['rejected', 'flagged', 'expired', 'dues_pending', 'cancelled'].includes(s)
    ? 'bg-rose-50 text-rose-700 border-rose-200'
    : 'bg-amber-50 text-amber-700 border-amber-200';
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${tone}`}>
      {String(status || '').replace(/_/g, ' ')}
    </span>
  );
};

export const HrPayrollWorkspace = () => {
  const { section } = useParams();
  const navigate = useNavigate();
  const { user, selectedBranch } = useAuth();
  const branchId = selectedBranch?.id && selectedBranch.id !== 'all' ? selectedBranch.id : '';
  const tab = section || 'employees';

  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  // Domain States
  const [employees, setEmployees] = useState([]);
  const [empFilter, setEmpFilter] = useState({ staff_category: '', employment_category: '', compliance_alert: false, search: '' });
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [empEdit, setEmpEdit] = useState({});
  const [letterModal, setLetterModal] = useState(null);

  const [shifts, setShifts] = useState([]);
  const [newShift, setNewShift] = useState({ name: '', start_time: '08:00', end_time: '16:00', grace_minutes: 15, half_day_hours: 4, is_split_shift: false, is_night_shift: false });
  const [bioCsv, setBioCsv] = useState('biometric_id,punch_time,device_id\nBIO-001,2026-12-01 08:10:00,GATE-1');
  const [regularizations, setRegularizations] = useState([]);

  const [leaveTypes, setLeaveTypes] = useState([]);
  const [leaveApps, setLeaveApps] = useState([]);
  const [subHooks, setSubHooks] = useState([]);
  const [newLeaveType, setNewLeaveType] = useState({ code: '', name: '', annual_quota: 12, carry_forward: false, max_carry_forward: 0, sandwich_rule: false, accrual_cycle: 'ACADEMIC_YEAR' });

  const [components, setComponents] = useState([]);
  const [statutoryRule, setStatutoryRule] = useState(null);
  const [salaryStaffId, setSalaryStaffId] = useState('');
  const [salLines, setSalLines] = useState([
    { code: 'BASIC', name: 'Basic Salary', amount: 15000, is_wage_component: true },
    { code: 'DA', name: 'Dearness Allowance', amount: 2000, is_wage_component: true },
    { code: 'HRA', name: 'HRA', amount: 8000, is_wage_component: false },
    { code: 'SPECIAL', name: 'Special Allowance', amount: 5000, is_wage_component: false },
  ]);
  const [reviseFrom, setReviseFrom] = useState('');
  const [reviseReason, setReviseReason] = useState('Annual Appraisal');

  const [runs, setRuns] = useState([]);
  const [activeRunDetail, setActiveRunDetail] = useState(null);
  const [loans, setLoans] = useState([]);
  const [claims, setClaims] = useState([]);
  const [newLoan, setNewLoan] = useState({ staff_id: '', loan_type: 'SALARY_ADVANCE', principal: '', total_installments: 6, reason: '' });

  const [separations, setSeparations] = useState([]);
  const [newSep, setNewSep] = useState({ staff_id: '', separation_type: 'RESIGNATION', resignation_date: new Date().toISOString().slice(0, 10), last_working_day: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), notice_period_days: 30, pending_salary: 0 });
  const [reports, setReports] = useState(null);

  const notify = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const canWriteHR = ['super_admin', 'admin', 'principal', 'hr_manager'].includes(user?.role);
  const canLockPayroll = ['super_admin', 'admin', 'principal'].includes(user?.role);

  const loadTab = useCallback(async () => {
    setLoading(true);
    try {
      const bq = branchId ? { branch_id: branchId } : {};
      if (tab === 'employees') {
        const [eRes, sRes] = await Promise.all([
          hrPayrollService.getEmployees({ ...bq, ...empFilter, compliance_alert: empFilter.compliance_alert ? 'true' : '' }),
          hrPayrollService.getShifts(bq),
        ]);
        if (eRes.success) setEmployees(eRes.employees || []);
        if (sRes.success) setShifts(sRes.shifts || []);
      } else if (tab === 'shifts') {
        const [sRes, rRes] = await Promise.all([hrPayrollService.getShifts(bq), hrPayrollService.getRegularizations(bq)]);
        if (sRes.success) setShifts(sRes.shifts || []);
        if (rRes.success) setRegularizations(rRes.regularizations || []);
      } else if (tab === 'leaves') {
        const [ltRes, laRes, subRes, eRes] = await Promise.all([
          hrPayrollService.getLeaveTypes(), hrPayrollService.getLeaveApplications(bq),
          hrPayrollService.getSubstitutionHooks(bq), hrPayrollService.getEmployees(bq),
        ]);
        if (ltRes.success) setLeaveTypes(ltRes.leave_types || []);
        if (laRes.success) setLeaveApps(laRes.applications || []);
        if (subRes.success) setSubHooks(subRes.events || []);
        if (eRes.success) setEmployees(eRes.employees || []);
      } else if (tab === 'salary-engine') {
        const [cRes, rRes, eRes] = await Promise.all([
          hrPayrollService.getSalaryComponents(), hrPayrollService.getStatutoryRules(bq), hrPayrollService.getEmployees(bq),
        ]);
        if (cRes.success) setComponents(cRes.components || []);
        if (rRes.success) setStatutoryRule(rRes.rule || {});
        if (eRes.success) setEmployees(eRes.employees || []);
      } else if (tab === 'payroll-runs') {
        const [prRes, lnRes, clmRes, eRes] = await Promise.all([
          hrPayrollService.getPayrollRuns(bq), hrPayrollService.getLoans(bq),
          hrPayrollService.getClaims(bq), hrPayrollService.getEmployees(bq),
        ]);
        if (prRes.success) setRuns(prRes.runs || []);
        if (lnRes.success) setLoans(lnRes.loans || []);
        if (clmRes.success) setClaims(clmRes.claims || []);
        if (eRes.success) setEmployees(eRes.employees || []);
      } else if (tab === 'offboarding') {
        const [sepRes, eRes] = await Promise.all([hrPayrollService.getSeparations(bq), hrPayrollService.getEmployees(bq)]);
        if (sepRes.success) setSeparations(sepRes.separations || []);
        if (eRes.success) setEmployees(eRes.employees || []);
      } else if (tab === 'reports') {
        const repRes = await hrPayrollService.getHrReports({ ...bq, month, year });
        if (repRes.success) setReports(repRes);
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally { setLoading(false); }
  }, [tab, branchId, month, year, empFilter]);

  useEffect(() => { loadTab(); }, [loadTab]);

  // Live 50% Wage Rule Preview on Salary Builder
  const totalSal = salLines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const wageSal = salLines.filter((l) => l.is_wage_component).reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const wagePct = totalSal > 0 ? Math.round((wageSal / totalSal) * 100) : 100;
  const wageRuleWarning = totalSal > 0 && wagePct < 50;

  const navTabs = [
    { key: 'employees', label: 'Employees & Compliance', icon: Users },
    { key: 'shifts', label: 'Shifts & Biometric', icon: Clock },
    { key: 'leaves', label: 'Leaves & Substitutions', icon: CalendarDays },
    { key: 'salary-engine', label: 'Salary & 50% Wage Engine', icon: ShieldCheck },
    { key: 'payroll-runs', label: 'Payroll Runs & Loans', icon: Banknote },
    { key: 'offboarding', label: 'Offboarding & F&F', icon: UserMinus },
    { key: 'reports', label: 'HR & Statutory MIS', icon: BarChart3 },
  ];

  const openEmpEditor = async (emp) => {
    setSelectedEmp(emp);
    setEmpEdit({
      staff_category: emp.staff_category || 'TEACHING',
      employment_category: emp.employment_category || 'PERMANENT',
      department: emp.department || '',
      designation: emp.designation || '',
      reporting_manager_id: emp.reporting_manager_id || '',
      shift_id: emp.shift_id || '',
      pocso_status: emp.pocso_status || 'pending',
      police_verification_status: emp.police_verification_status || 'pending',
      teaching_cert_no: emp.teaching_cert_no || '',
      teaching_cert_expiry: emp.teaching_cert_expiry ? emp.teaching_cert_expiry.slice(0, 10) : '',
      epf_wage_ceiling_opt: emp.epf_wage_ceiling_opt !== 0,
      esic_applicable: emp.esic_applicable !== 0,
      tax_regime: emp.tax_regime || 'NEW',
    });
  };

  const saveEmpCompliance = async (e) => {
    e.preventDefault();
    try {
      await hrPayrollService.updateEmployeeHR(selectedEmp.id, empEdit);
      notify('Employee HR & Compliance profile updated.');
      setSelectedEmp(null);
      loadTab();
    } catch (err) { notify(err.message, 'error'); }
  };

  const handleIssueLetter = async (empId) => {
    try {
      const res = await hrPayrollService.generateAppointmentLetter(empId);
      if (res.success) setLetterModal(res.letter);
    } catch (err) { notify(err.message, 'error'); }
  };

  const handleDownloadNeft = async (runId) => {
    try {
      const res = await hrPayrollService.exportBankNeftCsv(runId);
      const blob = new Blob([res.csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = res.filename; a.click();
      URL.revokeObjectURL(url);
      notify(`NEFT Payout CSV generated (${res.count} beneficiaries).`);
    } catch (err) { notify(err.message, 'error'); }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <span className="px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider bg-brand-50 text-brand-700 border border-brand-200/60">
            HR & Payroll Suite (India Labour Code Ready)
          </span>
          <h1 className="text-xl font-bold text-slate-900 mt-1">HR, Statutory Payroll & Compliance Workspace</h1>
          <p className="text-xs text-slate-500 mt-0.5">50% Wage Rule, Shifts/Biometrics, Multi-Level Leave & Substitutions, Immutable Payroll Locking, Loans & F&F Settlement.</p>
        </div>
        <div className="flex items-center gap-2">
          <select className={`${inputCls} w-28`} value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>{new Date(2026, m - 1, 1).toLocaleString('en', { month: 'short' })}</option>
            ))}
          </select>
          <input type="number" className={`${inputCls} w-24`} value={year} onChange={(e) => setYear(Number(e.target.value))} />
          <button onClick={loadTab} className={btnSecondary}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>

      {toast && (
        <div className={`p-3 rounded-xl border text-sm font-medium ${toast.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
          {toast.msg}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {navTabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => navigate(`/hr/${t.key}`)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${active ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: EMPLOYEES & COMPLIANCE VAULT */}
      {tab === 'employees' && (
        <div className="space-y-4">
          {letterModal && (
            <div className={`${cardCls} p-6 border-2 border-brand-300 space-y-3`}>
              <div className="flex justify-between items-center">
                <span className="font-mono text-xs font-bold text-brand-700">DIGITAL APPOINTMENT LETTER • {letterModal.letter_no}</span>
                <div className="flex gap-2">
                  <button onClick={() => window.print()} className={btnSecondary}><Printer className="w-4 h-4" /> Print</button>
                  <button onClick={() => setLetterModal(null)} className="text-xs text-slate-500 px-2">Close</button>
                </div>
              </div>
              <h2 className="text-lg font-bold text-slate-900">{letterModal.branch_name || 'School Campus'}</h2>
              <p className="text-xs text-slate-500">Issued: {fmtDate(letterModal.issued_date)}</p>
              <p className="text-sm text-slate-700 leading-relaxed">
                Dear <strong>{letterModal.employee_name}</strong> ({letterModal.emp_no}), we are pleased to confirm your appointment as <strong>{letterModal.designation}</strong> in the <strong>{letterModal.department}</strong> department ({letterModal.staff_category} • {letterModal.employment_category}), effective <strong>{fmtDate(letterModal.joining_date)}</strong> with a monthly gross remuneration of <strong>{fmtMoney(letterModal.gross_monthly_salary)}</strong> and {letterModal.notice_period_days}-day notice period.
              </p>
            </div>
          )}

          {selectedEmp && (
            <form onSubmit={saveEmpCompliance} className={`${cardCls} p-5 border-2 border-brand-200 space-y-4`}>
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-bold text-slate-900">HR & Compliance Vault — {selectedEmp.full_name} ({selectedEmp.emp_no})</h3>
                <button type="button" onClick={() => setSelectedEmp(null)} className="text-xs text-slate-500">Close</button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <div><label className="font-semibold text-slate-600">Staff Category</label>
                  <select className={inputCls} value={empEdit.staff_category} onChange={(e) => setEmpEdit({ ...empEdit, staff_category: e.target.value })}>
                    <option value="TEACHING">Teaching</option><option value="NON_TEACHING">Non-Teaching</option>
                    <option value="ADMIN">Admin</option><option value="SUPPORT">Support</option><option value="CONTRACT_VISITING">Contract / Visiting</option>
                  </select>
                </div>
                <div><label className="font-semibold text-slate-600">Employment Type</label>
                  <select className={inputCls} value={empEdit.employment_category} onChange={(e) => setEmpEdit({ ...empEdit, employment_category: e.target.value })}>
                    <option value="PERMANENT">Permanent (5-Yr Gratuity)</option><option value="PROBATION">Probation</option>
                    <option value="FIXED_TERM">Fixed-Term (1-Yr Gratuity)</option><option value="VISITING">Visiting Faculty</option>
                  </select>
                </div>
                <div><label className="font-semibold text-slate-600">Assigned Shift</label>
                  <select className={inputCls} value={empEdit.shift_id} onChange={(e) => setEmpEdit({ ...empEdit, shift_id: e.target.value })}>
                    <option value="">— Default Shift —</option>
                    {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div><label className="font-semibold text-slate-600">Reporting Manager / HOD</label>
                  <select className={inputCls} value={empEdit.reporting_manager_id} onChange={(e) => setEmpEdit({ ...empEdit, reporting_manager_id: e.target.value })}>
                    <option value="">— Direct Principal/HR —</option>
                    {employees.filter((x) => x.id !== selectedEmp.id).map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
                  </select>
                </div>
                <div><label className="font-semibold text-slate-600">POCSO Verification</label>
                  <select className={inputCls} value={empEdit.pocso_status} onChange={(e) => setEmpEdit({ ...empEdit, pocso_status: e.target.value })}>
                    <option value="pending">Pending</option><option value="verified">Verified</option><option value="flagged">Flagged</option><option value="expired">Expired</option>
                  </select>
                </div>
                <div><label className="font-semibold text-slate-600">Police Verification</label>
                  <select className={inputCls} value={empEdit.police_verification_status} onChange={(e) => setEmpEdit({ ...empEdit, police_verification_status: e.target.value })}>
                    <option value="pending">Pending</option><option value="verified">Verified</option><option value="flagged">Flagged</option><option value="expired">Expired</option>
                  </select>
                </div>
                <div><label className="font-semibold text-slate-600">B.Ed / Teaching Cert No</label>
                  <input className={inputCls} value={empEdit.teaching_cert_no} onChange={(e) => setEmpEdit({ ...empEdit, teaching_cert_no: e.target.value })} />
                </div>
                <div><label className="font-semibold text-slate-600">Cert Expiry Date</label>
                  <input type="date" className={inputCls} value={empEdit.teaching_cert_expiry} onChange={(e) => setEmpEdit({ ...empEdit, teaching_cert_expiry: e.target.value })} />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 items-center text-xs">
                <label className="flex items-center gap-2"><input type="checkbox" checked={empEdit.epf_wage_ceiling_opt} onChange={(e) => setEmpEdit({ ...empEdit, epf_wage_ceiling_opt: e.target.checked })} /> Cap EPF at ₹15,000 Wage Ceiling</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={empEdit.esic_applicable} onChange={(e) => setEmpEdit({ ...empEdit, esic_applicable: e.target.checked })} /> ESIC Applicable</label>
                <select className={`${inputCls} w-40`} value={empEdit.tax_regime} onChange={(e) => setEmpEdit({ ...empEdit, tax_regime: e.target.value })}>
                  <option value="NEW">New Tax Regime</option><option value="OLD">Old Tax Regime</option>
                </select>
                <button type="submit" className={btnPrimary}>Save Compliance Profile</button>
              </div>
            </form>
          )}

          <div className={`${cardCls} p-4`}>
            <div className="flex flex-wrap gap-3 mb-4">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input className={`${inputCls} pl-9`} placeholder="Search emp no, name, department..." value={empFilter.search} onChange={(e) => setEmpFilter({ ...empFilter, search: e.target.value })} />
              </div>
              <select className={`${inputCls} w-44`} value={empFilter.staff_category} onChange={(e) => setEmpFilter({ ...empFilter, staff_category: e.target.value })}>
                <option value="">All Staff Categories</option>
                <option value="TEACHING">Teaching</option><option value="NON_TEACHING">Non-Teaching</option>
                <option value="ADMIN">Admin</option><option value="SUPPORT">Support</option><option value="CONTRACT_VISITING">Contract/Visiting</option>
              </select>
              <label className="flex items-center gap-2 px-3 py-2 text-xs bg-amber-50 border border-amber-200 rounded-xl font-semibold text-amber-800 cursor-pointer">
                <input type="checkbox" checked={empFilter.compliance_alert} onChange={(e) => setEmpFilter({ ...empFilter, compliance_alert: e.target.checked })} />
                Compliance / Cert Alerts
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                    <th className="pb-2">Employee</th><th className="pb-2">Category / Shift</th><th className="pb-2">Masked KYC & Bank</th>
                    <th className="pb-2">POCSO / Police</th><th className="pb-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.map((e) => (
                    <tr key={e.id} className="border-b border-slate-50">
                      <td className="py-2.5">
                        <p className="font-semibold text-slate-800">{e.full_name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{e.emp_no} • {e.designation || e.department}</p>
                      </td>
                      <td className="py-2.5 text-xs">
                        <p className="font-semibold">{e.staff_category} • {e.employment_category}</p>
                        <p className="text-slate-400">{e.shift_name || 'Default Shift'}</p>
                      </td>
                      <td className="py-2.5 text-[11px] font-mono text-slate-600">
                        PAN: {e.pan_no || '—'} • UID: {e.aadhaar_no || '—'}<br />Bank: {e.account_no || '—'}
                      </td>
                      <td className="py-2.5 space-x-1"><StatusPill status={e.pocso_status} /><StatusPill status={e.police_verification_status} /></td>
                      <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                        {canWriteHR && (
                          <>
                            <button onClick={() => openEmpEditor(e)} className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-semibold">Edit HR</button>
                            <button onClick={() => handleIssueLetter(e.id)} className="px-2.5 py-1 bg-brand-50 text-brand-700 rounded-lg text-xs font-semibold">Offer Letter</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                  {employees.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-slate-400 text-sm">No employee profiles found.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SHIFTS, BIOMETRIC HOOK & REGULARIZATION */}
      {tab === 'shifts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`${cardCls} p-5 space-y-4`}>
            <h3 className="text-sm font-bold text-slate-900">Shift Templates</h3>
            <div className="space-y-2">
              {shifts.map((s) => (
                <div key={s.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                  <div>
                    <p className="font-bold text-slate-800">{s.name} <span className="font-mono text-slate-400">({s.shift_code})</span></p>
                    <p className="text-slate-500">{s.start_time} – {s.end_time} • Grace {s.grace_minutes}m • Half-day &lt;{s.half_day_hours}h</p>
                  </div>
                  <StatusPill status={s.is_night_shift ? 'night_shift' : s.is_split_shift ? 'split_shift' : 'active'} />
                </div>
              ))}
            </div>
            {canWriteHR && (
              <form onSubmit={async (e) => { e.preventDefault(); await hrPayrollService.createShift(newShift); notify('Shift created'); setNewShift({ name: '', start_time: '08:00', end_time: '16:00', grace_minutes: 15, half_day_hours: 4, is_split_shift: false, is_night_shift: false }); loadTab(); }} className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-xs font-bold text-slate-700">Add Shift Template</p>
                <div className="grid grid-cols-3 gap-2">
                  <input className={inputCls} placeholder="Shift Name" value={newShift.name} onChange={(e) => setNewShift({ ...newShift, name: e.target.value })} required />
                  <input type="time" className={inputCls} value={newShift.start_time} onChange={(e) => setNewShift({ ...newShift, start_time: e.target.value })} required />
                  <input type="time" className={inputCls} value={newShift.end_time} onChange={(e) => setNewShift({ ...newShift, end_time: e.target.value })} required />
                </div>
                <button type="submit" className={btnPrimary}><Plus className="w-4 h-4" /> Add Shift</button>
              </form>
            )}
          </div>

          <div className="space-y-6">
            <div className={`${cardCls} p-5 space-y-3`}>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Fingerprint className="w-4 h-4 text-brand-600" /> Biometric / RFID Batch CSV Sync</h3>
              <textarea className={`${inputCls} font-mono text-xs min-h-[90px]`} value={bioCsv} onChange={(e) => setBioCsv(e.target.value)} />
              {canWriteHR && (
                <button onClick={async () => { const r = await hrPayrollService.syncBiometric({ csv: bioCsv, source: 'csv' }); notify(`Synced ${r.ingested_punches} punches (${r.updated_attendance_days} attendance days updated)`); }} className={btnPrimary}>
                  Sync Biometric Punches
                </button>
              )}
            </div>

            <div className={`${cardCls} p-5 space-y-3`}>
              <h3 className="text-sm font-bold text-slate-900">Attendance Regularization Requests</h3>
              {regularizations.length === 0 ? <p className="text-xs text-slate-400">No regularization requests.</p> : regularizations.map((r) => (
                <div key={r.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                  <div>
                    <p className="font-bold text-slate-800">{r.staff_name} ({r.emp_no})</p>
                    <p className="text-slate-500">{fmtDate(r.attendance_date)} → {r.requested_status} • {r.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill status={r.status} />
                    {r.status === 'pending' && (
                      <>
                        <button onClick={async () => { await hrPayrollService.decideRegularization(r.id, { decision: 'approved' }); loadTab(); }} className="px-2 py-1 bg-emerald-600 text-white rounded-lg font-semibold">Approve</button>
                        <button onClick={async () => { await hrPayrollService.decideRegularization(r.id, { decision: 'rejected' }); loadTab(); }} className="px-2 py-1 bg-rose-50 text-rose-700 rounded-lg font-semibold">Reject</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LEAVE RULES, MULTI-LEVEL APPROVAL & TIMETABLE SUBSTITUTION HOOK */}
      {tab === 'leaves' && (
        <div className="space-y-6">
          <div className={`${cardCls} p-5 space-y-4`}>
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-slate-900">Leave Types & Accrual Policies</h3>
              {canWriteHR && <button onClick={async () => { const r = await hrPayrollService.accrueLeaves({}); notify(`Accrued/carried forward ${r.balances_processed} leave balances.`); }} className={btnPrimary}>Run Year-End Accrual</button>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              {leaveTypes.map((lt) => (
                <div key={lt.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 text-xs">
                  <p className="font-bold text-slate-900">{lt.name} ({lt.code})</p>
                  <p className="text-slate-500 mt-1">Quota: {lt.annual_quota}/yr • {lt.accrual_cycle}</p>
                  <p className="text-slate-500">Carry-Fwd: {lt.carry_forward ? `Yes (${lt.max_carry_forward})` : 'No'} • Sandwich: {lt.sandwich_rule ? 'On' : 'Off'}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className={`${cardCls} p-5 space-y-3`}>
              <h3 className="text-sm font-bold text-slate-900">Multi-Level Leave Approvals (HOD → Principal/HR)</h3>
              {leaveApps.map((a) => (
                <div key={a.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-2 text-xs">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="font-bold text-slate-800">{a.staff_name} ({a.emp_no}) — {a.leave_type_code}</p>
                      <p className="text-slate-500">{fmtDate(a.from_date)} to {fmtDate(a.to_date)} ({a.effective_days || a.days}d) • {a.reason}</p>
                    </div>
                    <StatusPill status={a.approval_stage || a.status} />
                  </div>
                  {a.status === 'pending' && (
                    <div className="flex gap-2">
                      <button onClick={async () => { await hrPayrollService.decideLeave(a.id, { decision: 'approved' }); loadTab(); }} className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg font-semibold">Approve Stage</button>
                      <button onClick={async () => { await hrPayrollService.decideLeave(a.id, { decision: 'rejected' }); loadTab(); }} className="px-2.5 py-1 bg-rose-50 text-rose-700 rounded-lg font-semibold">Reject</button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className={`${cardCls} p-5 space-y-3`}>
              <h3 className="text-sm font-bold text-slate-900">Timetable Substitution Hooks (Teaching Leaves)</h3>
              {subHooks.length === 0 ? <p className="text-xs text-slate-400">No pending teaching substitutions.</p> : subHooks.map((ev) => (
                <div key={ev.id} className="p-3 rounded-xl bg-indigo-50/40 border border-indigo-100 flex justify-between items-center text-xs">
                  <div>
                    <p className="font-bold text-indigo-950">{ev.teacher_name} ({ev.department})</p>
                    <p className="text-slate-600">{fmtDate(ev.from_date)} → {fmtDate(ev.to_date)} • Sub: {ev.substitute_name || 'Unassigned'}</p>
                  </div>
                  <StatusPill status={ev.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SALARY ENGINE, 50% WAGE RULE & STATUTORY SLABS */}
      {tab === 'salary-engine' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`${cardCls} p-5 space-y-4`}>
            <h3 className="text-sm font-bold text-slate-900">Configurable Salary Builder & 50% Wage Rule Check</h3>
            <select className={inputCls} value={salaryStaffId} onChange={(e) => setSalaryStaffId(e.target.value)}>
              <option value="">— Select Employee —</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.emp_no})</option>)}
            </select>
            {wageRuleWarning && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                <span><strong>50% Wage Rule Alert:</strong> Wage components ({wagePct}%) are below 50% of Gross ({fmtMoney(totalSal)}). Statutory PF/Gratuity base will auto-bump to {fmtMoney(totalSal * 0.5)}.</span>
              </div>
            )}
            <div className="space-y-2">
              {salLines.map((l, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <input className={`${inputCls} col-span-4`} value={l.name} onChange={(e) => { const next = [...salLines]; next[idx].name = e.target.value; setSalLines(next); }} />
                  <input type="number" className={`${inputCls} col-span-4`} value={l.amount} onChange={(e) => { const next = [...salLines]; next[idx].amount = Number(e.target.value); setSalLines(next); }} />
                  <label className="col-span-4 flex items-center gap-1.5 font-medium">
                    <input type="checkbox" checked={l.is_wage_component} onChange={(e) => { const next = [...salLines]; next[idx].is_wage_component = e.target.checked; setSalLines(next); }} />
                    50% Wage Base
                  </label>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 items-center pt-2">
              <button onClick={async () => { if (!salaryStaffId) return notify('Select employee', 'error'); const r = await hrPayrollService.saveSalaryStructure(salaryStaffId, { components: salLines }); notify(`Saved! Statutory Wage Base: ${fmtMoney(r.statutory_wage_base)}`); }} className={btnPrimary}>Save Salary Structure</button>
              <input type="date" className={`${inputCls} w-40`} value={reviseFrom} onChange={(e) => setReviseFrom(e.target.value)} />
              <button onClick={async () => { if (!salaryStaffId || !reviseFrom) return notify('Select employee & effective date', 'error'); const r = await hrPayrollService.reviseSalary(salaryStaffId, { effective_from: reviseFrom, reason: reviseReason, components: salLines }); notify(`Revision applied! Arrears: ${fmtMoney(r.arrears_amount)}`); }} className={btnSecondary}>Revise & Calc Arrears</button>
            </div>
          </div>

          <div className={`${cardCls} p-5 space-y-4`}>
            <h3 className="text-sm font-bold text-slate-900">Configurable Statutory Engine (India Labour Code)</h3>
            {statutoryRule && (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div><label className="font-semibold text-slate-600">State (PT Slabs)</label><input className={inputCls} value={statutoryRule.state_name || 'Tamil Nadu'} onChange={(e) => setStatutoryRule({ ...statutoryRule, state_name: e.target.value })} /></div>
                <div><label className="font-semibold text-slate-600">Financial Year</label><input className={inputCls} value={statutoryRule.financial_year || '2026-27'} onChange={(e) => setStatutoryRule({ ...statutoryRule, financial_year: e.target.value })} /></div>
                <div><label className="font-semibold text-slate-600">EPF Employee %</label><input type="number" step="0.01" className={inputCls} value={statutoryRule.epf_employee_pct} onChange={(e) => setStatutoryRule({ ...statutoryRule, epf_employee_pct: e.target.value })} /></div>
                <div><label className="font-semibold text-slate-600">EPF Wage Ceiling (₹)</label><input type="number" className={inputCls} value={(statutoryRule.epf_wage_ceiling_paise || 1500000) / 100} onChange={(e) => setStatutoryRule({ ...statutoryRule, epf_wage_ceiling_paise: Number(e.target.value) * 100 })} /></div>
                <div><label className="font-semibold text-slate-600">ESIC Emp % / Empr %</label><input className={inputCls} disabled value={`${statutoryRule.esi_employee_pct}% / ${statutoryRule.esi_employer_pct}% (<= ₹${(statutoryRule.esi_wage_threshold_paise || 2100000) / 100})`} /></div>
                <div><label className="font-semibold text-slate-600">Gratuity Min Years (Perm / FT)</label><input className={inputCls} disabled value={`${statutoryRule.gratuity_perm_years} yrs / ${statutoryRule.gratuity_fixed_term_years} yr (Fixed-Term)`} /></div>
              </div>
            )}
            <button onClick={async () => { await hrPayrollService.updateStatutoryRules(statutoryRule); notify('Statutory rules updated.'); }} className={btnPrimary}>Save Statutory Slabs</button>
          </div>
        </div>
      )}

      {/* TAB 5: MONTHLY PAYROLL RUNS, LOCKING, LOANS & CLAIMS */}
      {tab === 'payroll-runs' && (
        <div className="space-y-6">
          <div className={`${cardCls} p-5 flex flex-wrap items-center justify-between gap-4`}>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Monthly Payroll Processor ({month}/{year})</h3>
              <p className="text-xs text-slate-500">Pulls Attendance/LOP, Approved Reimbursements, Arrears, Loan EMIs & Statutory Slabs into a DRAFT run before Admin LOCK.</p>
            </div>
            <button onClick={async () => { const r = await hrPayrollService.previewMonthlyPayrollRun ? null : null; const res = await hrPayrollService.previewPayrollRun({ branch_id: branchId || undefined, month, year }); notify(`Generated DRAFT payroll for ${res.staff_count} staff (Net ${fmtMoney(res.total_net)})`); loadTab(); }} className={btnPrimary}>
              Generate / Refresh DRAFT Payroll ({month}/{year})
            </button>
          </div>

          <div className={`${cardCls} p-4`}>
            <h3 className="text-sm font-bold text-slate-900 mb-3">Payroll Runs History</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase text-slate-400 border-b border-slate-100">
                    <th className="pb-2">Run Code</th><th className="pb-2">Period</th><th className="pb-2 text-right">Staff</th>
                    <th className="pb-2 text-right">Gross</th><th className="pb-2 text-right">Net Payout</th><th className="pb-2">Status</th><th className="pb-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id} className="border-b border-slate-50">
                      <td className="py-2.5 font-mono text-xs font-bold text-brand-700">{r.run_code}</td>
                      <td className="py-2.5 text-xs">{r.pay_month}/{r.pay_year}</td>
                      <td className="py-2.5 text-right">{r.staff_count}</td>
                      <td className="py-2.5 text-right font-semibold">{fmtMoney(r.total_gross)}</td>
                      <td className="py-2.5 text-right font-bold text-emerald-700">{fmtMoney(r.total_net)}</td>
                      <td className="py-2.5"><StatusPill status={r.status} /></td>
                      <td className="py-2.5 text-right space-x-1">
                        <button onClick={async () => { const d = await hrPayrollService.getPayrollRunDetail(r.id); setActiveRunDetail(d); }} className="px-2.5 py-1 bg-slate-100 rounded-lg text-xs font-semibold">Inspect</button>
                        <button onClick={() => handleDownloadNeft(r.id)} className="px-2.5 py-1 bg-blue-50 text-blue-700 rounded-lg text-xs font-semibold">NEFT CSV</button>
                        {canLockPayroll && r.status === 'DRAFT' && (
                          <button onClick={async () => { if (!window.confirm('LOCK payroll? This makes payslips immutable and deducts loan EMIs.')) return; await hrPayrollService.lockPayrollRun(r.id); notify('Payroll LOCKED immutably.'); loadTab(); }} className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1"><Lock className="w-3 h-3" /> Lock</button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {runs.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-xs text-slate-400">No payroll runs yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className={`${cardCls} p-5 space-y-3`}>
              <h3 className="text-sm font-bold text-slate-900">Staff Loans & Advances (Auto-EMI)</h3>
              <form onSubmit={async (e) => { e.preventDefault(); await hrPayrollService.createLoan(newLoan); notify('Loan request created.'); setNewLoan({ staff_id: '', loan_type: 'SALARY_ADVANCE', principal: '', total_installments: 6, reason: '' }); loadTab(); }} className="grid grid-cols-2 gap-2 text-xs">
                <select className={inputCls} value={newLoan.staff_id} onChange={(e) => setNewLoan({ ...newLoan, staff_id: e.target.value })} required>
                  <option value="">— Select Staff —</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                </select>
                <input type="number" className={inputCls} placeholder="Principal ₹" value={newLoan.principal} onChange={(e) => setNewLoan({ ...newLoan, principal: e.target.value })} required />
                <input type="number" className={inputCls} placeholder="EMIs (Months)" value={newLoan.total_installments} onChange={(e) => setNewLoan({ ...newLoan, total_installments: e.target.value })} required />
                <button type="submit" className={btnPrimary}>Issue Advance</button>
              </form>
              {loans.map((l) => (
                <div key={l.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                  <div><p className="font-bold">{l.staff_name} • {l.loan_no}</p><p className="text-slate-500">Outstanding: {fmtMoney(l.outstanding)} (EMI {fmtMoney(l.monthly_emi)})</p></div>
                  <div className="flex items-center gap-2">
                    <StatusPill status={l.status} />
                    {canLockPayroll && l.status === 'pending_approval' && (
                      <button onClick={async () => { await hrPayrollService.decideLoan(l.id, 'active'); loadTab(); }} className="px-2 py-1 bg-emerald-600 text-white rounded-lg">Approve</button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className={`${cardCls} p-5 space-y-3`}>
              <h3 className="text-sm font-bold text-slate-900">Expense Reimbursements</h3>
              {claims.length === 0 ? <p className="text-xs text-slate-400">No expense claims.</p> : claims.map((c) => (
                <div key={c.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                  <div><p className="font-bold">{c.staff_name} • {fmtMoney(c.amount)}</p><p className="text-slate-500">{c.category}: {c.description}</p></div>
                  <div className="flex items-center gap-2">
                    <StatusPill status={c.status} />
                    {canWriteHR && c.status === 'pending' && (
                      <button onClick={async () => { await hrPayrollService.decideClaim(c.id, { decision: 'approved' }); loadTab(); }} className="px-2 py-1 bg-emerald-600 text-white rounded-lg">Approve</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: OFFBOARDING, CLEARANCE HOOK & F&F SETTLEMENT */}
      {tab === 'offboarding' && (
        <div className="space-y-6">
          <form onSubmit={async (e) => { e.preventDefault(); const r = await hrPayrollService.initiateSeparation(newSep); notify(`Separation ${r.separation_no} initiated. Est F&F Net: ${fmtMoney(r.fnf_net)}`); loadTab(); }} className={`${cardCls} p-5 space-y-4`}>
            <h3 className="text-sm font-bold text-slate-900">Initiate Resignation / Offboarding & Auto-Compute Gratuity / Encashment</h3>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
              <select className={inputCls} value={newSep.staff_id} onChange={(e) => setNewSep({ ...newSep, staff_id: e.target.value })} required>
                <option value="">— Select Staff —</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
              </select>
              <select className={inputCls} value={newSep.separation_type} onChange={(e) => setNewSep({ ...newSep, separation_type: e.target.value })}>
                <option value="RESIGNATION">Resignation</option><option value="CONTRACT_END">Contract End</option><option value="RETIREMENT">Retirement</option><option value="TERMINATION">Termination</option>
              </select>
              <input type="date" className={inputCls} value={newSep.resignation_date} onChange={(e) => setNewSep({ ...newSep, resignation_date: e.target.value })} required />
              <input type="date" className={inputCls} value={newSep.last_working_day} onChange={(e) => setNewSep({ ...newSep, last_working_day: e.target.value })} required />
              <button type="submit" className={btnPrimary}>Initiate Exit & Calc F&F</button>
            </div>
          </form>

          <div className={`${cardCls} p-4 space-y-3`}>
            <h3 className="text-sm font-bold text-slate-900">Clearance Checklist & F&F Settlements</h3>
            {separations.map((s) => (
              <div key={s.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2 text-xs">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <p className="font-bold text-sm text-slate-900">{s.staff_name} ({s.emp_no}) • {s.separation_no}</p>
                    <p className="text-slate-500">LWD: {fmtDate(s.last_working_day)} • Leave Encash: {fmtMoney(s.leave_encash_amount)} • Gratuity: {fmtMoney(s.gratuity_amount)} • Notice Recovery: {fmtMoney(s.notice_recovery)} • <strong>F&F Net: {fmtMoney(s.fnf_net)}</strong></p>
                  </div>
                  <StatusPill status={s.status} />
                </div>
                <div className="flex flex-wrap gap-2 items-center pt-1">
                  {['clearance_it_inventory', 'clearance_library', 'clearance_hostel_store', 'clearance_finance'].map((ck) => (
                    <button
                      key={ck}
                      disabled={s.status === 'settled'}
                      onClick={async () => { await hrPayrollService.updateClearance(s.id, { [ck]: 'cleared' }); loadTab(); }}
                      className={`px-2.5 py-1 rounded-lg border font-semibold ${s[ck] === 'cleared' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-50 border-amber-200 text-amber-800'}`}
                    >
                      {ck.replace('clearance_', '').replace(/_/g, ' ')}: {s[ck]}
                    </button>
                  ))}
                  {canLockPayroll && s.status !== 'settled' && (
                    <button onClick={async () => { try { await hrPayrollService.settleSeparationFnF(s.id); notify('F&F Settlement released.'); loadTab(); } catch (err) { notify(err.message, 'error'); } }} className={btnPrimary}>Release F&F Settlement</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 7: MIS & STATUTORY REPORTS */}
      {tab === 'reports' && reports && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <div className={`${cardCls} p-4`}><p className="text-[11px] text-slate-400 uppercase font-bold">Employee EPF</p><p className="text-lg font-bold mt-1">{fmtMoney(reports.statutory_challan?.employee_pf)}</p></div>
            <div className={`${cardCls} p-4`}><p className="text-[11px] text-slate-400 uppercase font-bold">Employer EPF</p><p className="text-lg font-bold mt-1">{fmtMoney(reports.statutory_challan?.employer_pf)}</p></div>
            <div className={`${cardCls} p-4`}><p className="text-[11px] text-slate-400 uppercase font-bold">Employee ESIC</p><p className="text-lg font-bold mt-1">{fmtMoney(reports.statutory_challan?.employee_esi)}</p></div>
            <div className={`${cardCls} p-4`}><p className="text-[11px] text-slate-400 uppercase font-bold">Employer ESIC</p><p className="text-lg font-bold mt-1">{fmtMoney(reports.statutory_challan?.employer_esi)}</p></div>
            <div className={`${cardCls} p-4`}><p className="text-[11px] text-slate-400 uppercase font-bold">PT Total</p><p className="text-lg font-bold mt-1">{fmtMoney(reports.statutory_challan?.pt_total)}</p></div>
            <div className={`${cardCls} p-4`}><p className="text-[11px] text-slate-400 uppercase font-bold">TDS Deducted</p><p className="text-lg font-bold mt-1">{fmtMoney(reports.statutory_challan?.tds_total)}</p></div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className={`${cardCls} p-5`}>
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-sm font-bold text-slate-900">Department Cost Summary</h3>
                <button onClick={() => { const ws = XLSX.utils.json_to_sheet(reports.payroll_register || []); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Payroll'); XLSX.writeFile(wb, `payroll_register_${month}_${year}.xlsx`); }} className={btnSecondary}>
                  <FileSpreadsheet className="w-4 h-4" /> Export Register
                </button>
              </div>
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-400 border-b border-slate-100"><th className="pb-2">Department</th><th className="pb-2 text-right">Staff</th><th className="pb-2 text-right">Gross</th><th className="pb-2 text-right">Net Pay</th></tr></thead>
                <tbody>
                  {(reports.department_cost_summary || []).map((d, idx) => (
                    <tr key={idx} className="border-b border-slate-50"><td className="py-2 font-semibold">{d.department}</td><td className="py-2 text-right">{d.staff_count}</td><td className="py-2 text-right">{fmtMoney(d.total_gross)}</td><td className="py-2 text-right font-bold">{fmtMoney(d.total_net)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={`${cardCls} p-5`}>
              <h3 className="text-sm font-bold text-slate-900 mb-3">Expiring Background Checks & Certifications</h3>
              {(reports.compliance_alerts || []).length === 0 ? <p className="text-xs text-slate-400">All compliance records valid.</p> : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {reports.compliance_alerts.map((c) => (
                    <div key={c.id} className="p-2.5 rounded-xl bg-amber-50/50 border border-amber-100 flex justify-between items-center text-xs">
                      <div><p className="font-bold text-slate-800">{c.staff_name} ({c.emp_no})</p><p className="text-slate-500">POCSO: {c.pocso_status} • Police: {c.police_verification_status}</p></div>
                      {c.teaching_cert_expiry && <span className="font-mono text-rose-700 font-semibold">Cert Exp: {fmtDate(c.teaching_cert_expiry)}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
