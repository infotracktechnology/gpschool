import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  BedDouble,
  CalendarDays,
  Check,
  CircleDollarSign,
  DoorOpen,
  Moon,
  RefreshCw,
  Send,
} from 'lucide-react';
import { api } from '../../api/client';
import {
  btnPrimary,
  cardCls,
  EmptyState,
  Field,
  fmtMoney,
  inputCls,
  PageHeader,
  StatusBadge,
} from '../inventory/_shared';

const datetimeValue = (value) => (value ? String(value).replace(' ', 'T').slice(0, 16) : '—');
const fmtDate = (value) => (value ? String(value).slice(0, 10) : '—');

export default function StudentHostel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pass, setPass] = useState({ pass_type: 'day_outing', reason: '', departure_at: '', expected_return_at: '' });
  const [complaint, setComplaint] = useState({ category: 'electrical', subject: '', description: '' });
  const [transfer, setTransfer] = useState({ request_type: 'transfer', target_bed_id: '', reason: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api.get('/hostel/student/me'));
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Your Hostel details are unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const submit = async (event, endpoint, payload, reset, successMsg) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const requestPayload = endpoint.includes('gate-passes')
        ? {
            ...payload,
            departure_at: payload.departure_at.replace('T', ' '),
            expected_return_at: payload.expected_return_at.replace('T', ' '),
          }
        : payload;
      await api.post(endpoint, requestPayload);
      reset();
      setNotice(successMsg);
      await load();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to submit your request.');
    } finally {
      setSaving(false);
    }
  };

  const handleParentConsent = async (passId) => {
    setError('');
    try {
      await api.post(`/hostel/gate-passes/${passId}/parent-consent`, { consent: 'approved' });
      setNotice('Parent consent confirmed on outpass request.');
      await load();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to update consent.');
    }
  };

  const allocation = data?.allocation;
  const fees = data?.fees || [];
  const totalBalance = fees.reduce((sum, fee) => sum + Math.max(0, Number(fee.balance) || 0), 0);

  return (
    <div className="p-5 md:p-6 max-w-6xl mx-auto space-y-5">
      <PageHeader
        badge="Student & Parent Portal"
        title="My Hostel & Mess"
        subtitle="Read-only hostel dossier, mess menu, night roll-call logs, fees, gate passes, and room requests."
        actions={
          <button type="button" onClick={load} className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold flex items-center gap-2">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error && (
        <div role="alert" className="flex items-start gap-2 p-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      {loading ? (
        <div className={`${cardCls} p-12 text-center text-slate-500`}>
          <RefreshCw className="w-5 h-5 animate-spin inline mr-2" />
          Loading your Hostel details…
        </div>
      ) : (
        <>
          <section className={`${cardCls} p-5`}>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <BedDouble className="w-5 h-5 text-sky-600" />
                Room & Bed Allocation
              </div>
              {allocation && <StatusBadge status={allocation.allocation_status} />}
            </div>
            {allocation ? (
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                {[
                  ['Hostel', allocation.hostel_name],
                  ['Block / Floor', `${allocation.block_name || '—'} · ${allocation.floor_name || '—'}`],
                  ['Room / Bed', `Room ${allocation.room_number} · Bed ${allocation.bed_number}`],
                  ['Academic Term', allocation.academic_term || 'Current Term'],
                  ['Start Date', fmtDate(allocation.start_date)],
                  ['Dietary Plan', `${allocation.dietary_preference || 'veg'}${allocation.mess_subscribed ? ' (Mess Active)' : ''}`],
                  ['Allergies', allocation.allergies || 'None recorded'],
                  ['Room Assets', allocation.asset_checklist || 'Standard hostel furniture'],
                ].map(([label, value]) => (
                  <div key={label}>
                    <p className="text-xs text-slate-500">{label}</p>
                    <p className="font-semibold text-slate-800 mt-1">{value || '—'}</p>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={BedDouble} message="No active hostel room allocation is linked to your account." />
            )}
          </section>

          <section className={`${cardCls} p-5`}>
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="flex items-center gap-2 font-bold text-slate-900">
                <CircleDollarSign className="w-5 h-5 text-emerald-600" />
                Hostel & Mess Fees
              </h2>
              <span className="text-sm font-bold text-rose-700">Outstanding: {fmtMoney(totalBalance)}</span>
            </div>
            {fees.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Fee</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Due date</th>
                      <th className="px-3 py-2">Billed</th>
                      <th className="px-3 py-2">Paid</th>
                      <th className="px-3 py-2">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {fees.map((fee) => (
                      <tr key={fee.id}>
                        <td className="px-3 py-2 font-semibold">{fee.fee_name}</td>
                        <td className="px-3 py-2 capitalize text-xs">{String(fee.fee_category || 'room_rent').replace('_', ' ')}</td>
                        <td className="px-3 py-2">{fmtDate(fee.due_date)}</td>
                        <td className="px-3 py-2">{fmtMoney(fee.amount)}</td>
                        <td className="px-3 py-2">{fmtMoney(fee.paid)}</td>
                        <td className="px-3 py-2 font-semibold">{fmtMoney(fee.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState message="No Hostel fees are currently assigned." />
            )}
          </section>

          <section className={`${cardCls} p-5`}>
            <h2 className="flex items-center gap-2 font-bold text-slate-900 mb-3">
              <CalendarDays className="w-5 h-5 text-indigo-600" />
              Upcoming Mess Menu
            </h2>
            {data?.mess?.length ? (
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {data.mess.map((meal, index) => (
                  <article key={`${meal.menu_date}-${meal.meal_type}-${index}`} className="rounded-xl border border-slate-200 p-3">
                    <p className="text-xs text-slate-500">{fmtDate(meal.menu_date)}</p>
                    <p className="text-sm font-bold capitalize mt-1">{meal.meal_type}</p>
                    <p className="text-sm text-slate-700 mt-1.5 whitespace-pre-wrap">{meal.menu}</p>
                    {meal.dietary_tags && <p className="text-[11px] text-emerald-700 mt-1.5 font-semibold">{meal.dietary_tags}</p>}
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState message="No upcoming mess menu is available." />
            )}
          </section>

          <section className="grid lg:grid-cols-2 gap-5">
            <div className={`${cardCls} p-5`}>
              <h2 className="flex items-center gap-2 font-bold text-slate-900 mb-3">
                <DoorOpen className="w-5 h-5 text-amber-600" />
                Request Digital Gate Pass (Outpass)
              </h2>
              <form
                onSubmit={(event) =>
                  submit(
                    event,
                    '/hostel/student/gate-passes',
                    pass,
                    () => setPass({ pass_type: 'day_outing', reason: '', departure_at: '', expected_return_at: '' }),
                    'Gate pass request submitted for approval.'
                  )
                }
                className="space-y-3"
              >
                <Field label="Pass Type" required>
                  <select className={inputCls} value={pass.pass_type} onChange={(e) => setPass({ ...pass, pass_type: e.target.value })}>
                    <option value="day_outing">Day Outing</option>
                    <option value="weekend_home_visit">Weekend Home Visit</option>
                    <option value="medical">Medical</option>
                    <option value="emergency">Emergency</option>
                  </select>
                </Field>
                <Field label="Reason" required>
                  <input required value={pass.reason} onChange={(event) => setPass((prev) => ({ ...prev, reason: event.target.value }))} className={inputCls} />
                </Field>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Departure" required>
                    <input type="datetime-local" required value={pass.departure_at} onChange={(event) => setPass((prev) => ({ ...prev, departure_at: event.target.value }))} className={inputCls} />
                  </Field>
                  <Field label="Expected return" required>
                    <input type="datetime-local" required value={pass.expected_return_at} onChange={(event) => setPass((prev) => ({ ...prev, expected_return_at: event.target.value }))} className={inputCls} />
                  </Field>
                </div>
                <button type="submit" disabled={saving || !allocation} className={btnPrimary}>
                  <Send className="w-4 h-4" />
                  Submit Gate Pass Request
                </button>
              </form>
              <div className="mt-4 space-y-2">
                {(data?.gate_passes || []).slice(0, 6).map((item) => (
                  <div key={item.id} className="flex justify-between items-center gap-3 border-t border-slate-100 pt-2 text-xs">
                    <div>
                      <p className="font-bold capitalize">{String(item.pass_type || 'outing').replace(/_/g, ' ')} — {item.reason}</p>
                      <p className="text-slate-500">{datetimeValue(item.departure_at)} → {datetimeValue(item.expected_return_at)} · Consent: {item.parent_consent_status}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.status === 'pending' && item.parent_consent_status === 'pending' && (
                        <button type="button" onClick={() => handleParentConsent(item.id)} className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold">
                          Confirm Consent
                        </button>
                      )}
                      <StatusBadge status={item.status} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className={`${cardCls} p-5 space-y-5`}>
              <div>
                <h2 className="flex items-center gap-2 font-bold text-slate-900 mb-3">
                  <ArrowLeftRight className="w-5 h-5 text-indigo-600" />
                  Room Transfer / Vacate Request
                </h2>
                <form
                  onSubmit={(event) =>
                    submit(
                      event,
                      '/hostel/transfers',
                      { ...transfer, target_bed_id: transfer.request_type === 'vacate' ? null : Number(transfer.target_bed_id) },
                      () => setTransfer({ request_type: 'transfer', target_bed_id: '', reason: '' }),
                      'Room transfer / vacate request submitted.'
                    )
                  }
                  className="space-y-2.5"
                >
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <Field label="Request Type">
                      <select className={inputCls} value={transfer.request_type} onChange={(e) => setTransfer({ ...transfer, request_type: e.target.value })}>
                        <option value="transfer">Room Transfer</option>
                        <option value="exchange">Bed Exchange</option>
                        <option value="vacate">Vacate Hostel</option>
                      </select>
                    </Field>
                    {transfer.request_type !== 'vacate' && (
                      <Field label="Preferred Available Bed" required>
                        <select required className={inputCls} value={transfer.target_bed_id} onChange={(e) => setTransfer({ ...transfer, target_bed_id: e.target.value })}>
                          <option value="">-- Select Bed --</option>
                          {(data?.available_beds || []).map((b) => (
                            <option key={b.id} value={b.id}>{b.hostel_name} · Rm {b.room_number} · {b.bed_number}</option>
                          ))}
                        </select>
                      </Field>
                    )}
                  </div>
                  <Field label="Reason"><input className={inputCls} value={transfer.reason} onChange={(e) => setTransfer({ ...transfer, reason: e.target.value })} placeholder="Reason for change / vacating..." /></Field>
                  <button type="submit" disabled={saving || !allocation} className={btnPrimary}>
                    <Check className="w-4 h-4" /> Submit Transfer Request
                  </button>
                </form>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <h2 className="font-bold text-slate-900 mb-3">Submit Facility Complaint</h2>
                <form
                  onSubmit={(event) =>
                    submit(
                      event,
                      '/hostel/student/complaints',
                      complaint,
                      () => setComplaint({ category: 'electrical', subject: '', description: '' }),
                      'Hostel complaint submitted.'
                    )
                  }
                  className="space-y-2.5"
                >
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <Field label="Category" required>
                      <select className={inputCls} value={complaint.category} onChange={(e) => setComplaint({ ...complaint, category: e.target.value })}>
                        <option value="electrical">Electrical</option>
                        <option value="plumbing">Plumbing</option>
                        <option value="furniture">Furniture</option>
                        <option value="mess">Mess / Food</option>
                        <option value="cleaning">Cleaning</option>
                      </select>
                    </Field>
                    <Field label="Subject" required>
                      <input required value={complaint.subject} onChange={(e) => setComplaint({ ...complaint, subject: e.target.value })} className={inputCls} />
                    </Field>
                  </div>
                  <Field label="Details" required>
                    <textarea required rows={2} value={complaint.description} onChange={(e) => setComplaint({ ...complaint, description: e.target.value })} className={inputCls} />
                  </Field>
                  <button type="submit" disabled={saving || !allocation} className={btnPrimary}>
                    <Send className="w-4 h-4" /> Submit Complaint
                  </button>
                </form>
              </div>
            </div>
          </section>

          <div className="grid lg:grid-cols-2 gap-5">
            <section className={`${cardCls} p-5`}>
              <h2 className="font-bold text-slate-900 mb-3 flex items-center gap-2">
                <Moon className="w-4 h-4 text-indigo-600" />
                Night Roll-Call Attendance
              </h2>
              {data?.roll_calls?.length ? (
                <div className="space-y-2">
                  {data.roll_calls.map((rc, i) => (
                    <div key={i} className="flex justify-between gap-3 border-b border-slate-100 pb-2 text-xs">
                      <span className="font-mono font-bold">{fmtDate(rc.roll_date)}</span>
                      <StatusBadge status={rc.status === 'absent' ? 'cancelled' : 'active'} label={rc.status.replace('_', ' ')} />
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState message="No night roll-call logs yet." />
              )}
            </section>

            <section className={`${cardCls} p-5`}>
              <h2 className="font-bold text-slate-900 mb-3">Recent Gate In / Out Activity</h2>
              {data?.attendance?.length ? (
                <div className="space-y-2">
                  {data.attendance.map((item, index) => (
                    <div key={`${item.movement_time}-${index}`} className="flex justify-between gap-3 border-b border-slate-100 pb-2 text-xs">
                      <span>{String(item.movement_time || '').replace('T', ' ').slice(0, 19)}</span>
                      <StatusBadge status={item.movement === 'in' ? 'active' : 'pending'} label={item.movement === 'in' ? 'Checked In' : 'Checked Out'} />
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState message="No hostel movement records found." />
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
