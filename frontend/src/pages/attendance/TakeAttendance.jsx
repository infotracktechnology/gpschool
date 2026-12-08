import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Save,
  Users,
  AlertTriangle,
  AlertCircle,
  ArrowRight,
  RefreshCw,
  Search,
  Calendar,
  Check,
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/common/Modal';

const buildDefaultPresentMap = (studentList) => {
  const map = {};
  studentList.forEach((st) => {
    map[st.id] = 'present';
  });
  return map;
};

export const TakeAttendance = () => {
  const {
    user,
    selectedBranch: authSelectedBranch,
    selectedAcademicYear: authSelectedAY,
  } = useAuth();

  // Filters state
  const [branches, setBranches] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState([]);

  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [selectedDate, setSelectedDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );

  // Loaded attendance state
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  const [students, setStudents] = useState([]);
  const [studentStatuses, setStudentStatuses] = useState({}); // { [studentId]: 'present' | 'absent' }
  const [timingConfig, setTimingConfig] = useState(null);
  const [currentSession, setCurrentSession] = useState('session1'); // 'session1' | 'session2'
  const [sessionStatusMap, setSessionStatusMap] = useState({
    session1: false,
    session2: false,
  });
  const [isAlreadyMarked, setIsAlreadyMarked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [switchingSession, setSwitchingSession] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'present' | 'absent'

  // Toast & Modal state
  const [toastMessage, setToastMessage] = useState(null);
  const [unmarkedModalOpen, setUnmarkedModalOpen] = useState(false);

  // Auto-dismiss toast
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  // Load branches
  useEffect(() => {
    const fetchBranches = async () => {
      try {
        const res = await api
          .get('/branches')
          .catch(() => api.get('/settings/branches'));
        const list = (res.branches || res.data || (Array.isArray(res) ? res : [])).filter(
          (b) => b.id && b.id !== 'all'
        );
        setBranches(list);

        if (authSelectedBranch && authSelectedBranch.id !== 'all') {
          setSelectedBranchId(String(authSelectedBranch.id));
        } else if (list.length > 0) {
          setSelectedBranchId((prev) => {
            if (prev) return prev;
            const userBranch = list.find((b) => Number(b.id) === Number(user?.branch_id));
            return String(userBranch ? userBranch.id : list[0].id);
          });
        }
      } catch (err) {
        console.error('Failed to load branches:', err);
      }
    };
    fetchBranches();
  }, [authSelectedBranch, user]);

  // Load academic years
  useEffect(() => {
    const fetchAcademicYears = async () => {
      try {
        const res = await api
          .get('/settings/academic-years')
          .catch(() => api.get('/academic-years'));
        const list =
          res.academicYears ||
          res.academic_years ||
          res.data ||
          (Array.isArray(res) ? res : []);
        setAcademicYears(list);

        if (authSelectedAY) {
          setSelectedYearId(String(authSelectedAY.id));
        } else if (list.length > 0) {
          setSelectedYearId((prev) => {
            if (prev) return prev;
            const activeYear = list.find((y) => y.is_current) || list[0];
            return String(activeYear.id);
          });
        }
      } catch (err) {
        console.error('Failed to load academic years:', err);
      }
    };
    fetchAcademicYears();
  }, [authSelectedAY]);

  // Fetch classes when branch changes
  useEffect(() => {
    if (!selectedBranchId) {
      setClasses([]);
      setSelectedClassId('');
      setSections([]);
      setSelectedSectionId('');
      setAttendanceLoaded(false);
      setTimingConfig(null);
      return;
    }

    const fetchClasses = async () => {
      try {
        const res = await api
          .get(`/academics/classes?branch_id=${selectedBranchId}`)
          .catch(() => api.get(`/classes?branch_id=${selectedBranchId}`));
        const list = res.classes || res.data || (Array.isArray(res) ? res : []);
        setClasses(list);
        setSelectedClassId((prev) =>
          list.some((c) => String(c.id) === String(prev)) ? prev : ''
        );
        setAttendanceLoaded(false);
      } catch (err) {
        console.error('Failed to load classes:', err);
        setClasses([]);
      }
    };
    fetchClasses();
  }, [selectedBranchId]);

  // Fetch sections when class changes
  useEffect(() => {
    if (!selectedBranchId || !selectedClassId) {
      setSections([]);
      setSelectedSectionId('');
      setAttendanceLoaded(false);
      return;
    }

    const fetchSections = async () => {
      try {
        const res = await api
          .get(`/academics/sections?branch_id=${selectedBranchId}&class_id=${selectedClassId}`)
          .catch(() => api.get(`/sections?class_id=${selectedClassId}`));
        const list = res.sections || res.data || (Array.isArray(res) ? res : []);
        setSections(list);
        setSelectedSectionId((prev) =>
          list.some((s) => String(s.id) === String(prev)) ? prev : ''
        );
        setAttendanceLoaded(false);
      } catch (err) {
        console.error('Failed to load sections:', err);
        setSections([]);
      }
    };
    fetchSections();
  }, [selectedBranchId, selectedClassId]);

  // Check attendance for a given session
  const fetchSessionCheck = useCallback(
    async (sessionToInspect) => {
      const res = await api.get(
        `/attendance/check?branch_id=${selectedBranchId}&academic_year_id=${selectedYearId}&class_id=${selectedClassId}&section_id=${selectedSectionId}&attendance_date=${selectedDate}&session=${sessionToInspect}`
      );
      return res;
    },
    [selectedBranchId, selectedYearId, selectedClassId, selectedSectionId, selectedDate]
  );

  // Apply check response or default all to Present
  const applySessionCheckResult = (checkRes, studentList, sessionKey) => {
    const marked = Boolean(
      checkRes?.marked && Array.isArray(checkRes?.records) && checkRes.records.length > 0
    );

    setIsAlreadyMarked(marked);
    setSessionStatusMap((prev) => ({ ...prev, [sessionKey]: marked }));

    if (marked) {
      const map = buildDefaultPresentMap(studentList);
      checkRes.records.forEach((r) => {
        if (r.student_id && r.status) {
          map[r.student_id] = r.status === 'absent' ? 'absent' : 'present';
        }
      });
      setStudentStatuses(map);
    } else {
      setStudentStatuses(buildDefaultPresentMap(studentList));
    }
  };

  // Load Attendance Handler
  const handleLoadAttendance = async () => {
    if (
      !selectedBranchId ||
      !selectedYearId ||
      !selectedClassId ||
      !selectedSectionId ||
      !selectedDate
    ) {
      return;
    }

    setLoading(true);
    setSearchTerm('');
    setStatusFilter('all');
    try {
      // 1. Session Detection & Timing Configuration
      let detectedTiming = null;
      let targetSession = 'session1';

      try {
        const timingRes = await api.get(
          `/attendance/session-detect?branch_id=${selectedBranchId}&academic_year_id=${selectedYearId}`
        );
        detectedTiming = timingRes?.timing || null;
        targetSession = timingRes?.suggested_session || 'session1';
      } catch (timingErr) {
        console.warn('Session detection failed or not configured:', timingErr);
      }

      setTimingConfig(detectedTiming);
      setCurrentSession(targetSession);

      // 2. Fetch Students for the selected class and section
      const studentQuery = new URLSearchParams({
        branch_id: selectedBranchId,
        academic_year_id: selectedYearId,
        class_id: selectedClassId,
        section_id: selectedSectionId,
        status: 'active',
      });

      let studentList = [];
      try {
        const studentRes = await api.get(`/students?${studentQuery.toString()}`);
        studentList = Array.isArray(studentRes)
          ? studentRes
          : studentRes.students || studentRes.data || [];
      } catch (stErr) {
        const fallbackRes = await api
          .get(
            `/students?branch_id=${selectedBranchId}&academic_year_id=${selectedYearId}&class_id=${selectedClassId}&section_id=${selectedSectionId}`
          )
          .catch(() => []);
        studentList = Array.isArray(fallbackRes)
          ? fallbackRes
          : fallbackRes.students || fallbackRes.data || [];
      }

      // Sort students by roll_no
      studentList.sort((a, b) => {
        const rollA = parseInt(a.roll_no, 10);
        const rollB = parseInt(b.roll_no, 10);
        if (!isNaN(rollA) && !isNaN(rollB)) return rollA - rollB;
        if (a.roll_no && b.roll_no) return String(a.roll_no).localeCompare(String(b.roll_no));
        return String(a.student_name || '').localeCompare(String(b.student_name || ''));
      });

      setStudents(studentList);

      // 3. Check existing attendance for session1 (and session2 if enabled) for status badges
      const hasSession2 = Boolean(detectedTiming?.session2_enabled);
      const [s1Check, s2Check] = await Promise.all([
        fetchSessionCheck('session1').catch(() => ({ marked: false, records: [] })),
        hasSession2
          ? fetchSessionCheck('session2').catch(() => ({ marked: false, records: [] }))
          : Promise.resolve({ marked: false, records: [] }),
      ]);

      setSessionStatusMap({
        session1: Boolean(s1Check?.marked && s1Check?.records?.length > 0),
        session2: Boolean(s2Check?.marked && s2Check?.records?.length > 0),
      });

      const activeCheck = targetSession === 'session2' ? s2Check : s1Check;
      applySessionCheckResult(activeCheck, studentList, targetSession);

      setAttendanceLoaded(true);
    } catch (err) {
      console.error('Failed to load attendance:', err);
      alert(err.message || 'Error loading attendance roster.');
    } finally {
      setLoading(false);
    }
  };

  // Switch between Session 1 and Session 2
  const handleSwitchSession = async (newSession) => {
    if (newSession === currentSession || switchingSession) return;
    setCurrentSession(newSession);
    setStatusFilter('all');
    setSwitchingSession(true);
    try {
      const checkRes = await fetchSessionCheck(newSession);
      applySessionCheckResult(checkRes, students, newSession);
    } catch (err) {
      console.error('Failed to check session attendance:', err);
      setIsAlreadyMarked(false);
      setStudentStatuses(buildDefaultPresentMap(students));
    } finally {
      setSwitchingSession(false);
    }
  };

  // Single student status select (Present or Absent)
  const handleSetStatus = (studentId, status) => {
    setStudentStatuses((prev) => ({
      ...prev,
      [studentId]: status,
    }));
  };

  // Mark all students as Present or Absent
  const handleMarkAll = (targetStatus) => {
    const next = {};
    students.forEach((s) => {
      next[s.id] = targetStatus;
    });
    setStudentStatuses(next);
  };

  // Summary statistics
  const summary = useMemo(() => {
    let p = 0;
    let a = 0;
    students.forEach((st) => {
      const s = studentStatuses[st.id];
      if (s === 'present') p++;
      else if (s === 'absent') a++;
    });
    const markedCount = p + a;
    const unmarkedCount = students.length - markedCount;
    const percentage =
      students.length > 0 ? Math.round((p / students.length) * 100) : 0;

    return {
      p,
      a,
      markedCount,
      unmarkedCount,
      total: students.length,
      percentage,
    };
  }, [students, studentStatuses]);

  // Execute Save API Call
  const executeSave = async (statusesToSubmit) => {
    setSaving(true);
    try {
      const records = Object.entries(statusesToSubmit).map(([studentId, status]) => ({
        student_id: Number(studentId),
        status,
      }));

      if (records.length === 0) {
        alert('No attendance records to save.');
        setSaving(false);
        return;
      }

      const payload = {
        branch_id: Number(selectedBranchId),
        academic_year_id: Number(selectedYearId),
        class_id: Number(selectedClassId),
        section_id: Number(selectedSectionId),
        attendance_date: selectedDate,
        session: currentSession,
        timing_id: timingConfig?.id || null,
        records,
      };

      await api.post('/attendance/bulk-save', payload);

      const vals = Object.values(statusesToSubmit);
      const pCount = vals.filter((v) => v === 'present').length;
      const aCount = vals.filter((v) => v === 'absent').length;

      setToastMessage(`Attendance saved! ${pCount} Present · ${aCount} Absent`);
      setIsAlreadyMarked(true);
      setSessionStatusMap((prev) => ({ ...prev, [currentSession]: true }));
      setUnmarkedModalOpen(false);
    } catch (err) {
      console.error('Failed to save attendance:', err);
      alert(err.message || 'Failed to save attendance.');
    } finally {
      setSaving(false);
    }
  };

  // Click Save Attendance
  const handleSaveAttendance = () => {
    if (students.length === 0) return;

    if (summary.unmarkedCount > 0) {
      setUnmarkedModalOpen(true);
      return;
    }

    executeSave(studentStatuses);
  };

  // Confirm unmarked as Absent & Save
  const handleMarkUnmarkedAbsentAndSave = () => {
    const updated = { ...studentStatuses };
    students.forEach((st) => {
      if (!updated[st.id]) {
        updated[st.id] = 'absent';
      }
    });
    setStudentStatuses(updated);
    executeSave(updated);
  };

  // Helper format time
  const formatTime = (t) => {
    if (!t) return '';
    const parts = String(t).split(':');
    return `${parts[0]}:${parts[1]}`;
  };

  // Filter students by search & status pill
  const filteredStudents = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return students.filter((st) => {
      const status = studentStatuses[st.id];
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (!q) return true;
      return (
        (st.student_name && st.student_name.toLowerCase().includes(q)) ||
        (st.roll_no && String(st.roll_no).toLowerCase().includes(q)) ||
        (st.admission_no && String(st.admission_no).toLowerCase().includes(q))
      );
    });
  }, [students, searchTerm, statusFilter, studentStatuses]);

  const isFormComplete =
    Boolean(selectedBranchId) &&
    Boolean(selectedYearId) &&
    Boolean(selectedClassId) &&
    Boolean(selectedSectionId) &&
    Boolean(selectedDate);

  return (
    <div className="space-y-5 pb-24">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-brand-50 text-brand-600 border border-brand-100 shadow-xs">
            <Calendar className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Take Student Attendance
            </h1>
            <p className="text-sm text-slate-500">
              All students default to Present — simply mark absentees and save
            </p>
          </div>
        </div>
      </div>

      {/* Top Filter Bar (Sticky) */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
          {/* 1. Branch Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">
              Campus / Branch <span className="text-rose-500">*</span>
            </label>
            <select
              value={selectedBranchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value);
                setAttendanceLoaded(false);
                setTimingConfig(null);
              }}
              disabled={user?.role !== 'super_admin' && Boolean(user?.branch_id)}
              className="w-full text-xs rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50 disabled:text-slate-500"
            >
              <option value="">Select Branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Academic Year Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">
              Academic Year <span className="text-rose-500">*</span>
            </label>
            <select
              value={selectedYearId}
              onChange={(e) => {
                setSelectedYearId(e.target.value);
                setAttendanceLoaded(false);
                setTimingConfig(null);
              }}
              className="w-full text-xs rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-brand-500"
            >
              <option value="">Select Year</option>
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.year_name || ay.name || ay.label || ay.code}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Class Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">
              Class <span className="text-rose-500">*</span>
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setAttendanceLoaded(false);
              }}
              disabled={!selectedBranchId}
              className="w-full text-xs rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50 disabled:text-slate-400"
            >
              <option value="">Select Class</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.code ? `(${c.code})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* 4. Section Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">
              Section <span className="text-rose-500">*</span>
            </label>
            <select
              value={selectedSectionId}
              onChange={(e) => {
                setSelectedSectionId(e.target.value);
                setAttendanceLoaded(false);
              }}
              disabled={!selectedClassId}
              className="w-full text-xs rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50 disabled:text-slate-400"
            >
              <option value="">Select Section</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  Section {s.name}
                </option>
              ))}
            </select>
          </div>

          {/* 5. Date Picker */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">
              Date <span className="text-rose-500">*</span>
            </label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                setAttendanceLoaded(false);
              }}
              className="w-full text-xs rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          {/* 6. Load Attendance Button */}
          <div>
            <button
              type="button"
              onClick={handleLoadAttendance}
              disabled={!isFormComplete || loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-xs text-white bg-brand-600 hover:bg-brand-700 shadow-sm shadow-brand-600/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Loading...</span>
                </>
              ) : (
                <>
                  <Calendar className="w-4 h-4" />
                  <span>Load Attendance</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {attendanceLoaded && (
        <div className="space-y-4 animate-fade-in">
          {/* Missing Timings Warning Card */}
          {!timingConfig && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-900 shadow-xs">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-amber-900">
                    No active attendance timing configured for this branch and academic year.
                  </p>
                  <p className="text-xs text-amber-700">
                    Configure and activate a timing schedule to enable session tracking.
                  </p>
                </div>
              </div>
              <Link
                to="/attendance/timings"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 hover:text-amber-950 bg-amber-100/70 hover:bg-amber-100 px-3 py-1.5 rounded-xl border border-amber-200 transition-colors w-fit"
              >
                <span>Configure Timings</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}

          {/* Active Timing Info Banner (Single-Session Configured) */}
          {timingConfig && !Boolean(timingConfig.session2_enabled) && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-3 rounded-2xl bg-brand-50/60 border border-brand-200 text-slate-800 shadow-xs">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm">
                <Clock className="w-4 h-4 text-brand-600 shrink-0" />
                <span>
                  Timing: <strong className="text-slate-900">{timingConfig.timing_name}</strong>{' '}
                  {timingConfig.session1_start && timingConfig.session1_end && (
                    <span className="font-mono text-slate-600">
                      ({formatTime(timingConfig.session1_start)} –{' '}
                      {formatTime(timingConfig.session1_end)})
                    </span>
                  )}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    sessionStatusMap.session1
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {sessionStatusMap.session1 ? (
                    <>
                      <Check className="w-3 h-3" />
                      Marked
                    </>
                  ) : (
                    'Pending'
                  )}
                </span>
              </div>
              <Link
                to="/attendance/timings"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800 hover:underline w-fit"
              >
                <span>Manage Timings</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}

          {/* Session 1 / Session 2 Tabs with Marked ✓ / Pending Status Badges */}
          {timingConfig && Boolean(timingConfig.session2_enabled) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-1.5 bg-slate-100/90 rounded-2xl border border-slate-200 shadow-xs">
              {/* Session 1 Tab */}
              <button
                type="button"
                onClick={() => handleSwitchSession('session1')}
                disabled={switchingSession}
                className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all flex items-center justify-between gap-2 ${
                  currentSession === 'session1'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Clock className="w-4 h-4 text-brand-600 shrink-0" />
                  <span className="truncate">
                    Session 1: {timingConfig.timing_name || 'Morning'}
                  </span>
                  {timingConfig.session1_start && timingConfig.session1_end && (
                    <span className="font-mono text-xs text-slate-500 font-normal shrink-0">
                      ({formatTime(timingConfig.session1_start)} –{' '}
                      {formatTime(timingConfig.session1_end)})
                    </span>
                  )}
                </div>

                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                    sessionStatusMap.session1
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {sessionStatusMap.session1 ? (
                    <>
                      <Check className="w-3 h-3" />
                      Marked
                    </>
                  ) : (
                    'Pending'
                  )}
                </span>
              </button>

              {/* Session 2 Tab */}
              <button
                type="button"
                onClick={() => handleSwitchSession('session2')}
                disabled={switchingSession}
                className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all flex items-center justify-between gap-2 ${
                  currentSession === 'session2'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="truncate">
                    Session 2: {timingConfig.session2_name || 'Afternoon Session'}
                  </span>
                  {timingConfig.session2_start && timingConfig.session2_end && (
                    <span className="font-mono text-xs text-slate-500 font-normal shrink-0">
                      ({formatTime(timingConfig.session2_start)} –{' '}
                      {formatTime(timingConfig.session2_end)})
                    </span>
                  )}
                </div>

                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                    sessionStatusMap.session2
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {sessionStatusMap.session2 ? (
                    <>
                      <Check className="w-3 h-3" />
                      Marked
                    </>
                  ) : (
                    'Pending'
                  )}
                </span>
              </button>
            </div>
          )}

          {/* Existing Attendance Notice Banner */}
          {isAlreadyMarked && (
            <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm shadow-xs">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>Already Marked:</strong> You are viewing/editing saved attendance records for
                this session.
              </span>
            </div>
          )}

          {/* Compact Toolbar: Quick Filters + Live Counts + Search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-4 py-3 bg-white rounded-2xl border border-slate-200 shadow-xs">
            {/* Left: Filter Tabs */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border ${
                  statusFilter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                All ({summary.total})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('present')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border ${
                  statusFilter === 'present'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                Present ({summary.p})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('absent')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border ${
                  statusFilter === 'absent'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                }`}
              >
                Absent ({summary.a})
              </button>

              <span className="hidden sm:inline-block ml-2 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-mono font-semibold">
                {summary.percentage}% Present
              </span>
            </div>

            {/* Right: Search */}
            <div className="relative w-full lg:w-72">
              <input
                type="text"
                placeholder="Search by name, roll or adm no..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full text-xs rounded-xl border border-slate-200 pl-8 pr-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          {/* Compact Student Table */}
          {students.length === 0 ? (
            <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 shadow-xs">
              <Users className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-base font-semibold text-slate-700">No students found</p>
              <p className="text-xs text-slate-400 mt-1">
                There are no active enrolled students found in this section.
              </p>
            </div>
          ) : filteredStudents.length === 0 ? (
            <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-xs">
              <p className="text-sm font-medium text-slate-600">No matching students found</p>
              <p className="text-xs text-slate-400 mt-1">
                Try clearing your search or changing the status filter.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-4 w-24">Roll No</th>
                      <th className="py-2.5 px-4">Student</th>
                      <th className="py-2.5 px-4 hidden md:table-cell w-44">Admission No</th>
                      <th className="py-2.5 px-4 hidden sm:table-cell w-28">Gender</th>
                      <th className="py-2.5 px-4 text-right w-56">Attendance Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredStudents.map((st, idx) => {
                      const currentStatus = studentStatuses[st.id] || 'present';
                      const isAbsent = currentStatus === 'absent';

                      return (
                        <tr
                          key={st.id}
                          className={`transition-colors ${
                            isAbsent
                              ? 'bg-rose-50/70 hover:bg-rose-50'
                              : idx % 2 === 0
                              ? 'bg-white hover:bg-slate-50/80'
                              : 'bg-slate-50/30 hover:bg-slate-50/80'
                          }`}
                        >
                          {/* Roll No */}
                          <td
                            className={`py-2 px-4 border-l-4 ${
                              isAbsent ? 'border-l-rose-500' : 'border-l-emerald-500/70'
                            }`}
                          >
                            <span className="inline-flex items-center justify-center min-w-[2.25rem] px-2 py-0.5 text-xs font-bold rounded-md bg-slate-100 text-slate-700 font-mono">
                              {st.roll_no ? `#${st.roll_no}` : '—'}
                            </span>
                          </td>

                          {/* Student Name + Mobile fallback meta */}
                          <td className="py-2 px-4">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                  isAbsent
                                    ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                    : 'bg-brand-50 text-brand-700 border border-brand-100'
                                }`}
                              >
                                {st.student_name ? st.student_name.charAt(0).toUpperCase() : 'S'}
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 text-xs sm:text-sm truncate">
                                  {st.student_name}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono md:hidden">
                                  Adm: {st.admission_no || 'N/A'}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Admission No */}
                          <td className="py-2 px-4 hidden md:table-cell text-xs text-slate-500 font-mono">
                            {st.admission_no || 'N/A'}
                          </td>

                          {/* Gender */}
                          <td className="py-2 px-4 hidden sm:table-cell text-xs text-slate-500 capitalize">
                            {st.gender || '—'}
                          </td>

                          {/* Present / Absent Segmented Buttons */}
                          <td className="py-2 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSetStatus(st.id, 'present')}
                                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                                  currentStatus === 'present'
                                    ? 'bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-600/20'
                                    : 'border border-emerald-200 text-emerald-700 bg-white hover:bg-emerald-50'
                                }`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Present</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleSetStatus(st.id, 'absent')}
                                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                                  currentStatus === 'absent'
                                    ? 'bg-rose-600 text-white shadow-xs ring-2 ring-rose-600/20'
                                    : 'border border-rose-200 text-rose-700 bg-white hover:bg-rose-50'
                                }`}
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Absent</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Sticky Bottom Action Bar */}
          {students.length > 0 && (
            <div className="sticky bottom-0 z-30 -mx-4 sm:-mx-6 md:-mx-8 px-4 sm:px-6 md:px-8 py-3 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-3">
              {/* Bulk Actions */}
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => handleMarkAll('present')}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 font-semibold text-xs transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>All Present</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleMarkAll('absent')}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold text-xs transition-colors"
                >
                  <XCircle className="w-3.5 h-3.5 text-rose-600" />
                  <span>All Absent</span>
                </button>
              </div>

              {/* Headcount Live Summary */}
              <div className="flex items-center gap-2.5 px-4 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs sm:text-sm font-semibold text-slate-700 font-mono shadow-inner">
                <span className="text-emerald-700 font-bold">{summary.p} Present</span>
                <span className="text-slate-300">·</span>
                <span className="text-rose-700 font-bold">{summary.a} Absent</span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-600">
                  {summary.total} Total ({summary.percentage}%)
                </span>
              </div>

              {/* Save Attendance Button */}
              <button
                type="button"
                onClick={handleSaveAttendance}
                disabled={saving}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-semibold text-xs shadow-sm shadow-brand-600/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>{isAlreadyMarked ? 'Update Attendance' : 'Save Attendance'}</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Modal for Unmarked Students (Safety Fallback) */}
      <Modal
        isOpen={unmarkedModalOpen}
        onClose={() => setUnmarkedModalOpen(false)}
        title="Unmarked Students Warning"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-900 text-sm">
                {summary.unmarkedCount} student{summary.unmarkedCount === 1 ? '' : 's'} still unmarked
              </p>
              <p className="text-amber-700 mt-1 leading-relaxed">
                Some students in this section do not have an attendance status selected. How would
                you like to proceed?
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-2">
            <button
              type="button"
              onClick={handleMarkUnmarkedAbsentAndSave}
              disabled={saving}
              className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold transition-colors flex items-center justify-center gap-2 shadow-xs"
            >
              <XCircle className="w-4 h-4" />
              <span>Mark Unmarked as Absent & Save</span>
            </button>

            <button
              type="button"
              onClick={() => executeSave(studentStatuses)}
              disabled={saving}
              className="w-full py-2.5 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold transition-colors flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4 text-slate-500" />
              <span>Save Marked Only ({summary.markedCount} students)</span>
            </button>

            <button
              type="button"
              onClick={() => setUnmarkedModalOpen(false)}
              className="w-full py-2 px-4 rounded-xl text-slate-500 hover:text-slate-700 text-center transition-colors"
            >
              Cancel & Review Roster
            </button>
          </div>
        </div>
      </Modal>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 bg-slate-900 text-white rounded-xl shadow-xl animate-fade-in border border-slate-800">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}
    </div>
  );
};

export default TakeAttendance;