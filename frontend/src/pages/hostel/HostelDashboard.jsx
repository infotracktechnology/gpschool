import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  BedDouble,
  Building2,
  CalendarCheck,
  ClipboardList,
  DoorOpen,
  Layers,
  Moon,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
  Utensils,
  Wrench,
} from 'lucide-react';
import { api } from '../../api/client';
import { EmptyState, PageHeader, cardCls } from '../inventory/_shared';
import { HOSTEL_REPORTS } from './hostelConfig';

const links = [
  { path: '/hostel/setup', title: 'Hostels & Wings', icon: Building2 },
  { path: '/hostel/room-types', title: 'Room Types & Slabs', icon: Layers },
  { path: '/hostel/wardens', title: 'Wardens', icon: ShieldCheck },
  { path: '/hostel/blocks', title: 'Blocks', icon: Building2 },
  { path: '/hostel/floors', title: 'Floors', icon: Layers },
  { path: '/hostel/rooms', title: 'Rooms & Assets', icon: Building2 },
  { path: '/hostel/beds', title: 'Individual Beds', icon: BedDouble },
  { path: '/hostel/allocations', title: 'Allocations, Transfers & Clearance', icon: ClipboardList },
  { path: '/hostel/roll-call', title: 'Daily Night Roll-Call', icon: Moon },
  { path: '/hostel/gate-passes', title: 'Digital Gate Passes', icon: ShieldCheck },
  { path: '/hostel/visitors', title: 'Hostel Visitor Register', icon: Users },
  { path: '/hostel/attendance', title: 'In / Out Activity', icon: DoorOpen },
  { path: '/hostel/mess', title: 'Mess Menu & Meal Attendance', icon: Utensils },
  { path: '/hostel/fees', title: 'Hostel & Mess Fees', icon: ClipboardList },
  { path: '/hostel/collections', title: 'Fee Collections', icon: ClipboardList },
  { path: '/hostel/complaints', title: 'Facility Complaints', icon: AlertCircle },
  { path: '/hostel/maintenance', title: 'Maintenance Tickets', icon: Wrench },
  { path: '/hostel/warden-notes', title: 'Warden Shift & Health Notes', icon: UserCheck },
];

export default function HostelDashboard() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [matrix, setMatrix] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dashRes, matRes] = await Promise.all([
        api.get('/hostel/dashboard'),
        api.get('/hostel/occupancy-matrix').catch(() => ({ matrix: [] })),
      ]);
      setData(dashRes.kpis || {});
      setMatrix(matRes.matrix || []);
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to load Hostel overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const kpis = [
    ['Active Hostels', data?.hostels ?? 0, Building2, 'bg-sky-50 text-sky-700'],
    ['Available / Total Beds', `${data?.available_beds ?? 0} / ${data?.beds ?? 0}`, BedDouble, 'bg-emerald-50 text-emerald-700'],
    ['Allocated Residents', data?.active_allocations ?? 0, Users, 'bg-indigo-50 text-indigo-700'],
    ['Outside Campus Now', data?.outside_campus ?? 0, DoorOpen, 'bg-amber-50 text-amber-700'],
    ['Pending Outpasses', data?.pending_gate_passes ?? 0, ShieldCheck, 'bg-blue-50 text-blue-700'],
    ['Unaccounted Absences', data?.unaccounted_absences_today ?? 0, AlertTriangle, 'bg-rose-50 text-rose-700'],
    ['Pending Visitors', data?.pending_visitors ?? 0, UserCheck, 'bg-purple-50 text-purple-700'],
    ['Open Complaints / Maint.', `${data?.open_complaints ?? 0} / ${data?.open_maintenance ?? 0}`, Wrench, 'bg-slate-100 text-slate-700'],
  ];

  return (
    <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        badge="Hostel & Mess Management"
        title="Hostel Command Center & Visual Bed Matrix"
        subtitle="Real-time bed-level occupancy, night roll-call alerts, outpass status, mess operations & compliance."
        actions={
          <button type="button" onClick={load} className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold flex items-center gap-2">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error && (
        <div role="alert" className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">
          {error}
        </div>
      )}

      <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {kpis.map(([label, value, Icon, tone]) => (
          <div key={label} className={`${cardCls} p-4 flex items-center gap-3`}>
            <span className={`w-10 h-10 rounded-xl flex items-center justify-center ${tone}`}>
              <Icon className="w-5 h-5" />
            </span>
            <div>
              <p className="text-xs font-semibold text-slate-500">{label}</p>
              <p className="text-2xl font-extrabold text-slate-900">{loading ? '—' : value}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Visual Block / Floor / Room / Bed Occupancy Matrix */}
      <section className={`${cardCls} p-5 space-y-4`}>
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="font-bold text-slate-900">Visual Bed-Level Occupancy Matrix</h2>
            <p className="text-xs text-slate-500">Live hierarchy across Hostels, Blocks, Floors, Rooms, and Individual Beds.</p>
          </div>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-500 inline-block" /> Available</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-sky-600 inline-block" /> Occupied</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-500 inline-block" /> Maintenance</span>
          </div>
        </div>

        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading occupancy matrix…</p>
        ) : matrix.length === 0 ? (
          <EmptyState icon={BedDouble} message="No hostel blocks, rooms, or beds configured yet." />
        ) : (
          <div className="space-y-4">
            {matrix.map((h) => (
              <div key={h.id} className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-slate-50/40">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-slate-900 flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-sky-600" />
                    {h.name}
                    <span className="text-[11px] uppercase px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold">
                      {h.hostel_type}
                    </span>
                  </h3>
                </div>

                {h.blocks.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No blocks configured under this hostel.</p>
                ) : (
                  <div className="space-y-3">
                    {h.blocks.map((bl) => (
                      <div key={bl.id} className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">Block: {bl.name}</h4>
                        {bl.floors.map((fl) => (
                          <div key={fl.id} className="space-y-2 pl-2 border-l-2 border-slate-200">
                            <p className="text-xs font-semibold text-slate-700">{fl.name} (Floor {fl.floor_number})</p>
                            <div className="grid sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                              {fl.rooms.map((rm) => (
                                <div key={rm.id} className="rounded-xl border border-slate-200 p-2.5 bg-slate-50/60 space-y-1.5">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-bold text-slate-900">Room {rm.room_number}</span>
                                    <span className="text-[10px] text-slate-500">{rm.room_type_name || rm.room_type || 'Standard'}</span>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {rm.beds.length === 0 ? (
                                      <span className="text-[11px] text-slate-400 italic">No beds</span>
                                    ) : (
                                      rm.beds.map((bd) => {
                                        const isOcc = bd.status === 'occupied';
                                        const isMaint = bd.status === 'maintenance';
                                        return (
                                          <div
                                            key={bd.id}
                                            title={isOcc ? `${bd.student_name} (${bd.admission_no})` : bd.status}
                                            className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                                              isOcc
                                                ? 'bg-sky-600 text-white border-sky-700'
                                                : isMaint
                                                ? 'bg-amber-100 text-amber-800 border-amber-300'
                                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                            }`}
                                          >
                                            {bd.bed_number}
                                            {isOcc && bd.student_name ? ` · ${bd.student_name.split(' ')[0]}` : ''}
                                          </div>
                                        );
                                      })
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={`${cardCls} p-4`}>
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="font-bold text-slate-900">Hostel & Mess Operations</h2>
            <p className="text-xs text-slate-500 mt-1">Infrastructure, allocations, daily roll-call, mess, gate pass & security.</p>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {links.map(({ path, title, icon: Icon }) => (
            <button
              key={path}
              type="button"
              onClick={() => navigate(path)}
              className="flex items-center gap-2.5 text-left p-3 rounded-xl border border-slate-200 hover:border-sky-300 hover:bg-sky-50/60 transition-colors"
            >
              <Icon className="w-4 h-4 text-sky-700 shrink-0" />
              <span className="text-xs font-bold text-slate-700">{title}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={`${cardCls} p-4`}>
        <h2 className="flex items-center gap-2 font-bold text-slate-900 mb-3">
          <BarChart3 className="w-4 h-4 text-sky-700" />
          Hostel & Mess Reports
        </h2>
        <div className="flex flex-wrap gap-2">
          {HOSTEL_REPORTS.map((report) => (
            <button
              key={report.type}
              type="button"
              onClick={() => navigate(`/hostel/reports/${report.type}`)}
              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
            >
              {report.title}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
