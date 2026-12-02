import React, { useState, useEffect, useCallback } from 'react';
import { CalendarCheck, CalendarDays, Banknote, ShieldCheck, Wallet, Printer, RefreshCw } from 'lucide-react';
import { hrPayrollService } from '../../services/hrPayrollService';

const cardCls = 'bg-white rounded-2xl border border-slate-200/80 shadow-xs';
const inputCls = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20';
const btnPrimary = 'px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl flex items-center gap-2 transition';
const fmtMoney = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (d) => (d ? String(d).slice(0, 10) : '—');

export const StaffEssHub = () => {
  const [tab, setTab] = useState('payslips');
  const [data, setData] = useState(null);
  const [attData, setAttData] = useState(null);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [slipModal, setSlipModal] = useState(null);
  const [msg, setMsg] = useState('');

  const [leaveForm, setLeaveForm] = useState({ leave_type_id: '', from_date: new Date().toISOString().slice(0, 10), to_date: new Date().toISOString().slice(0, 10), day_type: 'FULL', reason: '' });
  const [regForm, setRegForm] = useState({ attendance_date: new Date().toISOString().slice(0, 10), requested_status: 'present', check_in: '08:15', check_out: '16:15', reason: '' });
  const [taxForm, setTaxForm] = useState({ financial_year: '2026-27', regime: 'NEW', section_80c: 0, section_80d: 0, hra_rent: 0, home_loan_interest: 0 });
  const [claimForm, setClaimForm] = useState({ category: 'TRAVEL', claim_date: new Date().toISOString().slice(0, 10), amount: '', description: '' });

  const load = useCallback(async () => {
    try {
      const [ov, att, lt] = await Promise.all([
        hrPayrollService.getEssOverview(),
        hrPayrollService.getEssAttendance(),
        hrPayrollService.getLeaveTypes(),
      ]);
      if (ov.success) {
        setData(ov);
        if (ov.tax_declaration) {
          setTaxForm({
            financial_year: ov.tax_declaration.financial_year || '2026-27',
            regime: ov.tax_declaration.regime || 'NEW',
            section_80c: (ov.tax_declaration.section_80c_paise || 0) / 100,
            section_80d: (ov.tax_declaration.section_80d_paise || 0) / 100,
            hra_rent: (ov.tax_declaration.hra_rent_paise || 0) / 100,
            home_loan_interest: (ov.tax_declaration.home_loan_interest_paise || 0) / 100,
          });
        }
      }
      if (att.success) setAttData(att);
      if (lt.success) setLeaveTypes(lt.leave_types || []);
    } catch (e) { setMsg(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const tabs = [
    { key: 'payslips', label: 'My Payslips', icon: Banknote },
    { key: 'attendance', label: 'Attendance & Regularize', icon: CalendarCheck },
    { key: 'leaves', label: 'Leave Balances & Apply', icon: CalendarDays },
    { key: 'tax', label: 'Tax Regime & Claims', icon: ShieldCheck },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className={`${cardCls} p-5 flex flex-wrap justify-between items-center gap-4`}>
        <div>
          <span className="px-2.5 py-1 rounded-md text-[11px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">Employee Self-Service (ESS)</span>
          <h1 className="text-xl font-bold text-slate-900 mt-1">{data?.profile?.first_name} {data?.profile?.last_name} <span className="text-xs font-mono text-slate-400">({data?.profile?.emp_no})</span></h1>
          <p className="text-xs text-slate-500">{data?.profile?.designation} • {data?.profile?.department} • Shift: {data?.profile?.shift_name || 'Standard'}</p>
        </div>
        <button onClick={load} className="px-3 py-2 bg-slate-100 rounded-xl text-xs font-semibold flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{msg}</div>}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.key} onClick={() => setTab(t.key)} className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${tab === t.key ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'payslips' && (
        <div className="space-y-4">
          {slipModal && (
            <div className={`${cardCls} p-6 border-2 border-emerald-300 space-y-4`}>
              <div className="flex justify-between items-center">
                <h3 className="text-base font-bold text-slate-900">Payslip — {slipModal.pay_month}/{slipModal.pay_year}</h3>
                <div className="flex gap-2"><button onClick={() => window.print()} className="px-3 py-1.5 bg-slate-100 rounded-lg text-xs font-semibold flex items-center gap-1"><Printer className="w-3.5 h-3.5" /> Print PDF</button><button onClick={() => setSlipModal(null)} className="text-xs text-slate-500">Close</button></div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded-xl">
                <div><strong>Paid Days:</strong> {slipModal.paid_days} / {slipModal.total_days_in_month}</div>
                <div><strong>LOP Days:</strong> {slipModal.lop_days}</div>
                <div><strong>Gross Earned:</strong> {fmtMoney(slipModal.gross_earned)}</div>
                <div className="text-emerald-700 font-bold"><strong>Net Pay:</strong> {fmtMoney(slipModal.net_salary)}</div>
                <div><strong>EPF:</strong> {fmtMoney(slipModal.pf_amount)}</div>
                <div><strong>ESIC:</strong> {fmtMoney(slipModal.esi_amount)}</div>
                <div><strong>PT:</strong> {fmtMoney(slipModal.pt_amount)}</div>
                <div><strong>TDS:</strong> {fmtMoney(slipModal.tds_amount)}</div>
              </div>
            </div>
          )}
          <div className={`${cardCls} p-4`}>
            {(data?.payslips || []).length === 0 ? <p className="text-sm text-slate-400 py-8 text-center">No payslips generated yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-[11px] uppercase text-slate-400 border-b border-slate-100"><th className="pb-2">Period</th><th className="pb-2 text-right">Paid Days</th><th className="pb-2 text-right">Gross</th><th className="pb-2 text-right">Deductions</th><th className="pb-2 text-right">Net Pay</th><th className="pb-2">Status</th><th className="pb-2 text-right">Slip</th></tr></thead>
                  <tbody>
                    {(data?.payslips || []).map((p) => (
                      <tr key={p.id} className="border-b border-slate-50">
                        <td className="py-2.5 font-semibold">{p.pay_month}/{p.pay_year}</td>
                        <td className="py-2.5 text-right">{p.paid_days}/{p.total_days_in_month}</td>
                        <td className="py-2.5 text-right">{fmtMoney(p.gross_earned)}</td>
                        <td className="py-2.5 text-right text-rose-600">{fmtMoney(p.total_deductions)}</td>
                        <td className="py-2.5 text-right font-bold text-emerald-700">{fmtMoney(p.net_salary)}</td>
                        <td className="py-2.5 text-xs capitalize">{p.payment_status}</td>
                        <td className="py-2.5 text-right"><button onClick={() => setSlipModal(p)} className="px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-lg text-xs font-semibold">View / Print</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'attendance' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`${cardCls} p-5 space-y-3`}>
            <h3 className="text-sm font-bold text-slate-900">Recent Daily & Biometric Logs</h3>
            {(attData?.attendance_logs || []).length === 0 ? <p className="text-xs text-slate-400">No logs this month.</p> : attData.attendance_logs.map((l) => (
              <div key={l.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span>{fmtDate(l.attendance_date)} • In: {l.check_in || '—'} • Out: {l.check_out || '—'}</span>
                <span className="font-bold capitalize">{l.status}</span>
              </div>
            ))}
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); await hrPayrollService.submitEssRegularization(regForm); setMsg('Regularization request submitted.'); load(); }} className={`${cardCls} p-5 space-y-3`}>
            <h3 className="text-sm font-bold text-slate-900">Request Attendance Regularization</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <input type="date" className={inputCls} value={regForm.attendance_date} onChange={(e) => setRegForm({ ...regForm, attendance_date: e.target.value })} required />
              <select className={inputCls} value={regForm.requested_status} onChange={(e) => setRegForm({ ...regForm, requested_status: e.target.value })}>
                <option value="present">Present</option><option value="on_duty">On Duty</option><option value="half_day">Half-Day</option>
              </select>
              <input type="time" className={inputCls} value={regForm.check_in} onChange={(e) => setRegForm({ ...regForm, check_in: e.target.value })} />
              <input type="time" className={inputCls} value={regForm.check_out} onChange={(e) => setRegForm({ ...regForm, check_out: e.target.value })} />
            </div>
            <input className={inputCls} placeholder="Reason for missed punch / duty..." value={regForm.reason} onChange={(e) => setRegForm({ ...regForm, reason: e.target.value })} required />
            <button type="submit" className={btnPrimary}>Submit Regularization</button>
          </form>
        </div>
      )}

      {tab === 'leaves' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {(data?.leave_balances || []).map((b) => (
              <div key={b.id} className={`${cardCls} p-4`}>
                <p className="text-xs font-bold text-slate-600">{b.leave_type_name} ({b.leave_type_code})</p>
                <p className="text-2xl font-bold text-emerald-700 mt-1">{b.available_balance}</p>
                <p className="text-[11px] text-slate-400">Used: {b.used_days} • Pending: {b.pending_days}</p>
              </div>
            ))}
          </div>
          <form onSubmit={async (e) => { e.preventDefault(); await hrPayrollService.submitEssLeave({ ...leaveForm, is_half_day: leaveForm.day_type !== 'FULL' }); setMsg('Leave submitted for HOD/Principal approval.'); load(); }} className={`${cardCls} p-5 space-y-3`}>
            <h3 className="text-sm font-bold text-slate-900">Apply for Leave</h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <select className={inputCls} value={leaveForm.leave_type_id} onChange={(e) => setLeaveForm({ ...leaveForm, leave_type_id: e.target.value })} required>
                <option value="">— Leave Type —</option>
                {leaveTypes.map((lt) => <option key={lt.id} value={lt.id}>{lt.name} ({lt.code})</option>)}
              </select>
              <input type="date" className={inputCls} value={leaveForm.from_date} onChange={(e) => setLeaveForm({ ...leaveForm, from_date: e.target.value })} required />
              <input type="date" className={inputCls} value={leaveForm.to_date} onChange={(e) => setLeaveForm({ ...leaveForm, to_date: e.target.value })} required />
              <select className={inputCls} value={leaveForm.day_type} onChange={(e) => setLeaveForm({ ...leaveForm, day_type: e.target.value })}>
                <option value="FULL">Full Day</option><option value="FIRST_HALF">First Half</option><option value="SECOND_HALF">Second Half</option>
              </select>
            </div>
            <input className={inputCls} placeholder="Reason..." value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} required />
            <button type="submit" className={btnPrimary}>Apply Leave</button>
          </form>
        </div>
      )}

      {tab === 'tax' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={async (e) => { e.preventDefault(); await hrPayrollService.submitEssTaxDeclaration(taxForm); setMsg('Tax regime & investment declaration saved.'); load(); }} className={`${cardCls} p-5 space-y-3`}>
            <h3 className="text-sm font-bold text-slate-900">Income Tax Regime & Investment Declaration (FY {taxForm.financial_year})</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><label className="font-semibold">Regime</label>
                <select className={inputCls} value={taxForm.regime} onChange={(e) => setTaxForm({ ...taxForm, regime: e.target.value })}>
                  <option value="NEW">New Tax Regime (Default)</option><option value="OLD">Old Tax Regime (With 80C/HRA)</option>
                </select>
              </div>
              <div><label className="font-semibold">Sec 80C (₹)</label><input type="number" className={inputCls} value={taxForm.section_80c} onChange={(e) => setTaxForm({ ...taxForm, section_80c: e.target.value })} /></div>
              <div><label className="font-semibold">Sec 80D Medical (₹)</label><input type="number" className={inputCls} value={taxForm.section_80d} onChange={(e) => setTaxForm({ ...taxForm, section_80d: e.target.value })} /></div>
              <div><label className="font-semibold">Annual HRA Rent (₹)</label><input type="number" className={inputCls} value={taxForm.hra_rent} onChange={(e) => setTaxForm({ ...taxForm, hra_rent: e.target.value })} /></div>
            </div>
            <button type="submit" className={btnPrimary}>Submit Tax Declaration</button>
          </form>

          <form onSubmit={async (e) => { e.preventDefault(); await hrPayrollService.submitEssClaim(claimForm); setMsg('Expense claim submitted.'); setClaimForm({ category: 'TRAVEL', claim_date: new Date().toISOString().slice(0, 10), amount: '', description: '' }); load(); }} className={`${cardCls} p-5 space-y-3`}>
            <h3 className="text-sm font-bold text-slate-900">Submit Expense Reimbursement Claim</h3>
            <div className="grid grid-cols-3 gap-2">
              <select className={inputCls} value={claimForm.category} onChange={(e) => setClaimForm({ ...claimForm, category: e.target.value })}>
                <option value="TRAVEL">Travel</option><option value="TEACHING_AIDS">Teaching Aids</option><option value="EVENT">Event</option><option value="MEDICAL">Medical</option>
              </select>
              <input type="date" className={inputCls} value={claimForm.claim_date} onChange={(e) => setClaimForm({ ...claimForm, claim_date: e.target.value })} />
              <input type="number" className={inputCls} placeholder="Amount ₹" value={claimForm.amount} onChange={(e) => setClaimForm({ ...claimForm, amount: e.target.value })} required />
            </div>
            <input className={inputCls} placeholder="Expense description..." value={claimForm.description} onChange={(e) => setClaimForm({ ...claimForm, description: e.target.value })} required />
            <button type="submit" className={btnPrimary}>Submit Claim</button>
          </form>
        </div>
      )}
    </div>
  );
};
