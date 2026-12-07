import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  BarChart3, Calendar, Download, RefreshCw, AlertTriangle, CheckCircle2, 
  TrendingDown, Search, Printer, FileSpreadsheet, Clock, UserX, 
  CalendarX2, UserCheck, Phone, Eye 
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';

// Query string helper
const toQueryString = (params = {}) => {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '') {
      sp.append(key, String(val));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
};

export const AttendanceReportsPage = () => {
  const auth = useAuth() || {};
  const {
    branches: authBranches = [],
    selectedBranch: authSelectedBranch,
    academicYears: authAcademicYears = [],
    selectedAcademicYear: authSelectedYear,
  } = auth;

  const [branches, setBranches] = useState(authBranches);
  const [academicYears, setAcademicYears] = useState(authAcademicYears);

  // Load Branches & Academic Years
  useEffect(() => {
    let active = true;
    if (authBranches.length > 0) {
      setBranches(authBranches);
    } else {
      api.get('/branches')
        .catch(() => api.get('/settings/branches'))
        .then((res) => {
          if (!active) return;
          const list = res?.branches || res?.data || (Array.isArray(res) ? res : []);
          setBranches(list);
        })
        .catch(() => {});
    }

    if (authAcademicYears.length > 0) {
      setAcademicYears(authAcademicYears);
    } else {
      api.get('/academic-years')
        .catch(() => api.get('/settings/academic-years'))
        .then((res) => {
          if (!active) return;
          const list = res?.academicYears || res?.data || (Array.isArray(res) ? res : []);
          setAcademicYears(list);
        })
        .catch(() => {});
    }

    return () => { active = false; };
  }, [authBranches, authAcademicYears]);

  const activeBranch = useMemo(() => {
    if (authSelectedBranch && authSelectedBranch.id && authSelectedBranch.id !== 'all') {
      return authSelectedBranch;
    }
    return branches.find((b) => b.id && b.id !== 'all') || null;
  }, [authSelectedBranch, branches]);

  const activeYear = useMemo(() => {
    if (authSelectedYear && authSelectedYear.id && authSelectedYear.id !== 'all') {
      return authSelectedYear;
    }
    return (
      academicYears.find((y) => y.is_current || y.status === 'active') ||
      academicYears[0] ||
      null
    );
  }, [authSelectedYear, academicYears]);

  const branchId = activeBranch?.id;
  const branchName = activeBranch?.name || activeBranch?.branch_name || 'Main Branch';
  const academicYearId = activeYear?.id;
  const academicYearName = activeYear?.name || activeYear?.year_name || 'Current Year';

  // UI & Report States
  const [activeReport, setActiveReport] = useState('daily');
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [notification, setNotification] = useState(null);

  const today = useMemo(() => new Date().toISOString().split('T')[0], []);
  const firstDay = useMemo(() => `${today.slice(0, 8)}01`, [today]);

  // Filters
  const [date, setDate] = useState(today);
  const [dateFrom, setDateFrom] = useState(firstDay);
  const [dateTo, setDateTo] = useState(today);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Thresholds & Sorting
  const [consecutiveDays, setConsecutiveDays] = useState(3);
  const [consecutiveLeaveDays, setConsecutiveLeaveDays] = useState(2);
  const [consecutiveLateDays, setConsecutiveLateDays] = useState(2);
  const [frequentSortBy, setFrequentSortBy] = useState('highest_absence');
  const [lowAttendanceThreshold, setLowAttendanceThreshold] = useState(75);

  // Student specific
  const [studentsList, setStudentsList] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [studentIndividualReport, setStudentIndividualReport] = useState(null);

  // Datasets
  const [dailyData, setDailyData] = useState(null);
  const [studentWiseData, setStudentWiseData] = useState([]);
  const [consecutiveAbsentData, setConsecutiveAbsentData] = useState([]);
  const [consecutiveLeaveData, setConsecutiveLeaveData] = useState([]);
  const [consecutiveLateData, setConsecutiveLateData] = useState([]);
  const [frequentAbsenceData, setFrequentAbsenceData] = useState([]);
  const [lateStudentsData, setLateStudentsData] = useState([]);
  const [lowAttendanceData, setLowAttendanceData] = useState([]);

  const showToast = (type, message) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), 3500);
  };

  // 1. Fetch Classes
  useEffect(() => {
    if (!branchId) return;
    const qs = toQueryString({ branch_id: branchId });
    api.get(`/classes${qs}`)
      .catch(() => api.get(`/academics/classes${qs}`))
      .then(res => {
        const cls = res?.classes || res?.data || (Array.isArray(res) ? res : []);
        setClasses(cls);
      })
      .catch(err => {
        console.error('Failed to load classes:', err);
        setClasses([]);
      });
  }, [branchId]);

  // 2. Fetch Sections
  useEffect(() => {
    if (!branchId) {
      setSections([]);
      setSelectedSectionId('');
      return;
    }
    const qs = toQueryString({ class_id: selectedClassId || undefined, branch_id: branchId });
    api.get(`/sections${qs}`)
      .catch(() => api.get(`/academics/sections${qs}`))
      .then(res => {
        const secs = res?.sections || res?.data || (Array.isArray(res) ? res : []);
        setSections(secs);
        setSelectedSectionId('');
      })
      .catch(err => {
        console.error('Failed to load sections:', err);
        setSections([]);
        setSelectedSectionId('');
      });
  }, [selectedClassId, branchId]);

  const availableSections = useMemo(() => {
    if (!selectedClassId) {
      const unique = new Map();
      (sections || []).forEach(s => {
        if (s && s.name && !unique.has(s.name)) {
          unique.set(s.name, { id: s.id || s.name, name: s.name });
        }
      });
      return Array.from(unique.values()).sort((a, b) => a.name.localeCompare(b.name));
    }
    return sections || [];
  }, [selectedClassId, sections]);

  // 3. Fetch Student Roster
  useEffect(() => {
    if (activeReport !== 'student_attendance' || !branchId || !selectedClassId || !selectedSectionId) {
      setStudentsList([]);
      return;
    }
    const qs = toQueryString({
      branch_id: branchId,
      academic_year_id: academicYearId,
      class_id: selectedClassId,
      section_id: selectedSectionId,
      status: 'active'
    });
    api.get(`/students${qs}`)
      .then(res => {
        const list = Array.isArray(res) ? res : res?.students || res?.data || [];
        const formatted = list.map(s => ({
          student_id: s.student_id || s.id,
          roll_number: s.roll_number || s.roll_no || '',
          admission_number: s.admission_number || s.admission_no || '',
          first_name: s.first_name || (s.student_name ? s.student_name.split(' ')[0] : ''),
          last_name: s.last_name || (s.student_name ? s.student_name.split(' ').slice(1).join(' ') : '')
        }));
        setStudentsList(formatted);
        if (formatted.length > 0 && !selectedStudentId) {
          setSelectedStudentId(formatted[0].student_id);
        }
      })
      .catch(() => setStudentsList([]));
  }, [activeReport, branchId, academicYearId, selectedClassId, selectedSectionId, selectedStudentId]);

  // 4. Primary Data Fetcher
  const loadReportData = useCallback(async () => {
    if (!branchId) return;
    setIsLoading(true);
    try {
      const commonParams = {
        branch_id: branchId,
        academic_year_id: academicYearId,
        class_id: selectedClassId || undefined,
        section_id: selectedSectionId || undefined
      };

      if (activeReport === 'daily') {
        const res = await api.get(`/attendance/reports/daily${toQueryString({ ...commonParams, date, academic_year: academicYearName })}`);
        setDailyData(res?.data || res);
      } else if (activeReport === 'student_attendance') {
        if (selectedStudentId) {
          const indRes = await api.get(`/attendance/reports/student-individual${toQueryString({ ...commonParams, student_id: selectedStudentId, from_date: dateFrom, to_date: dateTo, academic_year: academicYearName })}`);
          setStudentIndividualReport(indRes?.data || indRes);
        }
        const res = await api.get(`/attendance/reports/student-wise${toQueryString({ ...commonParams, from_date: dateFrom, to_date: dateTo, academic_year: academicYearName })}`);
        setStudentWiseData(res?.data || (Array.isArray(res) ? res : []));
      } else if (activeReport === 'consecutive_absent') {
        const res = await api.get(`/attendance/reports/consecutive-absent${toQueryString({ ...commonParams, consecutive_days: consecutiveDays })}`);
        setConsecutiveAbsentData(res?.data || (Array.isArray(res) ? res : []));
      } else if (activeReport === 'consecutive_leave') {
        const res = await api.get(`/attendance/reports/consecutive-leave${toQueryString({ ...commonParams, consecutive_days: consecutiveLeaveDays })}`);
        setConsecutiveLeaveData(res?.data || (Array.isArray(res) ? res : []));
      } else if (activeReport === 'consecutive_late') {
        const res = await api.get(`/attendance/reports/consecutive-late${toQueryString({ ...commonParams, consecutive_days: consecutiveLateDays })}`);
        setConsecutiveLateData(res?.data || (Array.isArray(res) ? res : []));
      } else if (activeReport === 'frequent_absence') {
        const res = await api.get(`/attendance/reports/frequent-absence${toQueryString({ ...commonParams, from_date: dateFrom, to_date: dateTo, sort_by: frequentSortBy })}`);
        setFrequentAbsenceData(res?.data || (Array.isArray(res) ? res : []));
      } else if (activeReport === 'late_students') {
        const res = await api.get(`/attendance/reports/late-students${toQueryString({ ...commonParams, from_date: dateFrom, to_date: dateTo })}`);
        setLateStudentsData(res?.data || (Array.isArray(res) ? res : []));
      } else if (activeReport === 'low_attendance') {
        const res = await api.get(`/attendance/reports/low-attendance${toQueryString({ branch_id: branchId, academic_year_id: academicYearId, threshold: lowAttendanceThreshold })}`);
        setLowAttendanceData(res?.data || (Array.isArray(res) ? res : []));
      }
    } catch (err) {
      console.error('Failed to load report:', err);
      showToast('error', err?.message || 'Could not load attendance report');
    } finally {
      setIsLoading(false);
    }
  }, [
    activeReport, branchId, academicYearId, date, dateFrom, dateTo,
    selectedClassId, selectedSectionId, selectedStudentId,
    consecutiveDays, consecutiveLeaveDays, consecutiveLateDays,
    frequentSortBy, lowAttendanceThreshold, academicYearName
  ]);

  useEffect(() => {
    loadReportData();
  }, [loadReportData]);

  // Export CSV & Excel
  const handleExport = (format) => {
    let headers = [];
    let rows = [];
    let title = activeReport;

    if (activeReport === 'daily') {
      title = `Day_Wise_Attendance_${date}`;
      headers = ['Class', 'Section', 'Total Students', 'Present', 'Absent', 'Leave', 'Late', 'Attendance %'];
      rows = (dailyData?.classes || []).map((c) => [
        `"${c.class_name}"`, `"${c.section_name}"`, c.total_enrolled, c.present_count, c.absent_count, c.leave_count, c.late_count, `${c.attendance_percentage}%`
      ]);
    } else if (activeReport === 'student_attendance') {
      if (selectedStudentId && studentIndividualReport) {
        title = `Student_${studentIndividualReport.student?.admission_number || 'Ledger'}_Attendance`;
        headers = ['Date', 'Status', 'Remarks', 'Marked By'];
        rows = (studentIndividualReport.records || []).map((r) => [
          r.attendance_date, r.status, `"${r.remarks || r.custom_remark || '-'}"`, `"${r.submitted_by || 'Staff'}"`
        ]);
      } else {
        title = `Student_Attendance_Roster`;
        headers = ['Roll No', 'Admission No', 'Student Name', 'Class', 'Section', 'Present Days', 'Absent Days', 'Attendance %'];
        rows = studentWiseData.map(s => [
          s.roll_number || '', s.admission_number, `"${s.first_name} ${s.last_name}"`, s.class_name, s.section_name, s.present_days, s.absent_days, `${s.attendance_percentage}%`
        ]);
      }
    } else if (activeReport === 'consecutive_absent') {
      title = `Consecutive_Absent_Report_${consecutiveDays}Days`;
      headers = ['Roll No', 'Admission No', 'Student Name', 'Class', 'Section', 'Absent From', 'Absent To', 'Consecutive Days'];
      rows = consecutiveAbsentData.map(s => [
        s.roll_number || '', s.admission_number, `"${s.student_name}"`, s.class_name, s.section_name, s.from_date, s.to_date, s.consecutive_days
      ]);
    } else if (activeReport === 'consecutive_leave') {
      title = `Consecutive_Leave_Report_${consecutiveLeaveDays}Days`;
      headers = ['Roll No', 'Admission No', 'Student Name', 'Class', 'Section', 'Leave From', 'Leave To', 'Consecutive Days'];
      rows = consecutiveLeaveData.map(s => [
        s.roll_number || '', s.admission_number, `"${s.student_name}"`, s.class_name, s.section_name, s.from_date, s.to_date, s.consecutive_days
      ]);
    } else if (activeReport === 'consecutive_late') {
      title = `Consecutive_Late_Report_${consecutiveLateDays}Days`;
      headers = ['Roll No', 'Admission No', 'Student Name', 'Class', 'Section', 'Late From', 'Late To', 'Consecutive Days'];
      rows = consecutiveLateData.map(s => [
        s.roll_number || '', s.admission_number, `"${s.student_name}"`, s.class_name, s.section_name, s.from_date, s.to_date, s.consecutive_days
      ]);
    } else if (activeReport === 'frequent_absence') {
      title = `Frequent_Absence_Report`;
      headers = ['Roll No', 'Admission No', 'Student Name', 'Class', 'Section', 'Working Days', 'Absent Days', 'Attendance %'];
      rows = frequentAbsenceData.map(s => [
        s.roll_number || '', s.admission_number, `"${s.student_name}"`, s.class_name, s.section_name, s.working_days, s.absent_days, `${s.attendance_percentage}%`
      ]);
    } else if (activeReport === 'late_students') {
      title = `Late_Student_Report`;
      headers = ['Roll No', 'Admission No', 'Student Name', 'Class', 'Section', 'Working Days', 'Late Occurrences', 'Latest Late Date', 'Overall %'];
      rows = lateStudentsData.map(s => [
        s.roll_number || '', s.admission_number, `"${s.student_name}"`, s.class_name, s.section_name, s.working_days, s.late_days, s.latest_late_date || '-', `${s.attendance_percentage}%`
      ]);
    } else if (activeReport === 'low_attendance') {
      title = `Low_Attendance_Below_${lowAttendanceThreshold}Pct`;
      headers = ['Roll No', 'Admission No', 'Student Name', 'Class', 'Section', 'Parent Name', 'Parent Contact', 'Absent Days', 'Attendance %'];
      rows = lowAttendanceData.map(s => [
        s.roll_number || '', s.admission_number, `"${s.first_name || ''} ${s.last_name || ''}"`, s.class_name, s.section_name, `"${s.parent_name || s.father_name || '-'}"`, s.father_mobile || s.parent_contact || '-', s.absent_days, `${s.attendance_percentage}%`
      ]);
    }

    if (rows.length === 0) {
      showToast('info', 'No records found to export for this selection.');
      return;
    }

    const csvContent = (format === 'excel' ? '\uFEFF' : '') + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${title}_${format === 'excel' ? 'excel.csv' : 'export.csv'}`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('success', `${title} exported successfully.`);
  };

  const handlePrint = () => {
    window.print();
  };

  const reportTabs = [
    { id: 'daily', label: '1. Day-wise Attendance', icon: Calendar },
    { id: 'student_attendance', label: '2. Student Attendance Report', icon: UserCheck },
    { id: 'consecutive_absent', label: '3. Consecutive Absent Report', icon: UserX },
    { id: 'consecutive_leave', label: '4. Consecutive Leave Report', icon: CalendarX2 },
    { id: 'consecutive_late', label: '5. Consecutive Late Report', icon: Clock },
    { id: 'frequent_absence', label: '6. Frequent Absence Report', icon: AlertTriangle },
    { id: 'late_students', label: '7. Late Student Report', icon: Clock },
    { id: 'low_attendance', label: '8. Low Attendance Report', icon: TrendingDown }
  ];

  return (
    <div className="space-y-5 p-4 sm:p-6 bg-[#F8FAFC] min-h-screen">
      {/* Toast Banner */}
      {notification && (
        <div className={`p-3 rounded-lg text-xs font-semibold flex items-center justify-between ${
          notification.type === 'error' ? 'bg-[#FFE4E6] text-[#BE123C] border border-[#FECDD3]' :
          notification.type === 'success' ? 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]' :
          'bg-slate-100 text-slate-800 border border-slate-200'
        }`}>
          <span>{notification.message}</span>
          <button onClick={() => setNotification(null)} className="text-slate-500 hover:text-slate-800">✕</button>
        </div>
      )}

      {/* 1. Header & Branch Scope */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center space-x-2 text-xs font-bold text-[#016543] uppercase tracking-wider mb-1">
            <BarChart3 className="w-4 h-4 text-[#016543]" />
            <span>Attendance Reports Engine</span>
            <span>•</span>
            <span className="font-extrabold">{branchName}</span>
            <span>•</span>
            <span>{academicYearName}</span>
          </div>
          <h2 className="text-xl font-black text-[#0F172A] tracking-tight">
            Comprehensive Attendance Reports
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time daily roll-call analytics, student ledgers, consecutive absence tracking, and low-attendance compliance.
          </p>
        </div>

        {/* Global Action Buttons */}
        <div className="flex items-center space-x-2">
          <button onClick={loadReportData} disabled={isLoading} className="p-2.5 border border-slate-200 rounded-xl hover:bg-slate-50 text-slate-600 transition-colors" title="Refresh">
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-[#016543]' : ''}`} />
          </button>
          <button onClick={() => handleExport('csv')} className="inline-flex items-center space-x-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors shadow-2xs">
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button onClick={() => handleExport('excel')} className="inline-flex items-center space-x-1.5 px-3 py-2 bg-[#016543] hover:bg-[#015236] text-white rounded-xl text-xs font-bold transition-colors shadow-2xs">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button onClick={handlePrint} className="inline-flex items-center space-x-1.5 px-3 py-2 bg-[#0F172A] hover:bg-black text-white rounded-xl text-xs font-bold transition-colors shadow-2xs">
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* 2. Primary 8 Report Selection Tabs - Matching Screenshot */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 p-1.5 bg-white rounded-2xl border border-slate-200 shadow-xs">
        {reportTabs.map(tab => {
          const Icon = tab.icon;
          const isActive = activeReport === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => { setActiveReport(tab.id); setSearchQuery(''); }}
              className={`flex flex-col items-center justify-center p-3 rounded-xl text-center transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#016543] text-white shadow-sm font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium'
              }`}
            >
              <Icon className={`w-4 h-4 mb-1.5 ${isActive ? 'text-white' : 'text-slate-400'}`} />
              <span className="text-[11px] leading-tight font-bold line-clamp-2">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 3. Filter Bar - Matching Screenshot */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Day-Wise: Date Picker */}
          {activeReport === 'daily' && (
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-700">Date:</span>
              <input 
                type="date" 
                value={date} 
                onChange={e => setDate(e.target.value)} 
                className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-semibold focus:outline-none focus:ring-1 focus:ring-[#016543]" 
              />
            </div>
          )}

          {/* Class & Section Selector */}
          {activeReport !== 'daily' && (
            <>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-slate-700">Class:</span>
                <select 
                  value={selectedClassId} 
                  onChange={e => { setSelectedClassId(e.target.value ? Number(e.target.value) : ''); setSelectedSectionId(''); }} 
                  className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-semibold focus:outline-none focus:ring-1 focus:ring-[#016543]"
                >
                  <option value="">All Classes</option>
                  {classes.map(c => (<option key={c.id} value={c.id}>{c.name || c.class_name}</option>))}
                </select>
              </div>

              {availableSections.length > 0 && (
                <div className="flex items-center space-x-2">
                  <span className="text-xs font-bold text-slate-700">Section:</span>
                  <select 
                    value={selectedSectionId} 
                    onChange={e => setSelectedSectionId(e.target.value)} 
                    className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-semibold focus:outline-none focus:ring-1 focus:ring-[#016543]"
                  >
                    <option value="">All Sections</option>
                    {availableSections.map(s => (<option key={s.id} value={String(s.id)}>{s.name || s.section_name}</option>))}
                  </select>
                </div>
              )}
            </>
          )}

          {/* Date Range for Student Attendance, Frequent Absence, Late Students */}
          {(activeReport === 'student_attendance' || activeReport === 'frequent_absence' || activeReport === 'late_students') && (
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-700">From:</span>
              <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-medium" />
              <span className="text-xs font-bold text-slate-700">To:</span>
              <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-medium" />
            </div>
          )}

          {/* Student Selector */}
          {activeReport === 'student_attendance' && studentsList.length > 0 && (
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-700">Student:</span>
              <select value={selectedStudentId || ''} onChange={e => setSelectedStudentId(Number(e.target.value))} className="text-xs px-3 py-1.5 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] font-bold">
                {studentsList.map(st => (
                  <option key={st.student_id} value={st.student_id}>
                    {st.roll_number ? `[Roll ${st.roll_number}] ` : ''}{st.first_name} {st.last_name} ({st.admission_number})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Thresholds */}
          {activeReport === 'consecutive_absent' && (
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-700">Min Streak:</span>
              <select value={consecutiveDays} onChange={e => setConsecutiveDays(Number(e.target.value))} className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-bold">
                <option value={2}>2+ Days</option>
                <option value={3}>3+ Days (Standard)</option>
                <option value={4}>4+ Days</option>
                <option value={5}>5+ Days</option>
              </select>
            </div>
          )}

          {activeReport === 'consecutive_leave' && (
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-700">Min Days:</span>
              <select value={consecutiveLeaveDays} onChange={e => setConsecutiveLeaveDays(Number(e.target.value))} className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-bold">
                <option value={2}>2+ Days</option>
                <option value={3}>3+ Days</option>
                <option value={4}>4+ Days</option>
              </select>
            </div>
          )}

          {activeReport === 'consecutive_late' && (
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-700">Min Days:</span>
              <select value={consecutiveLateDays} onChange={e => setConsecutiveLateDays(Number(e.target.value))} className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-bold">
                <option value={2}>2+ Days</option>
                <option value={3}>3+ Days</option>
              </select>
            </div>
          )}

          {activeReport === 'frequent_absence' && (
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-700">Sort By:</span>
              <select value={frequentSortBy} onChange={e => setFrequentSortBy(e.target.value)} className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-bold">
                <option value="highest_absence">Highest Absences First</option>
                <option value="lowest_attendance">Lowest Attendance % First</option>
              </select>
            </div>
          )}

          {activeReport === 'low_attendance' && (
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-700">Threshold:</span>
              <div className="relative">
                <input type="number" min={1} max={100} value={lowAttendanceThreshold} onChange={e => setLowAttendanceThreshold(Number(e.target.value))} className="text-xs w-20 px-2.5 py-1.5 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C] font-black" />
                <span className="absolute right-2 top-1.5 text-xs text-[#BE123C] font-bold">%</span>
              </div>
            </div>
          )}
        </div>

        {/* Quick Search Input */}
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
          <input 
            type="text" 
            placeholder="Search student or roll no..." 
            value={searchQuery} 
            onChange={e => setSearchQuery(e.target.value)} 
            className="w-full text-xs pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 placeholder-slate-400 font-medium focus:outline-none focus:ring-1 focus:ring-[#016543]" 
          />
        </div>
      </div>

      {/* 4. SUMMARY METRIC CARDS - Exact Screenshot Border & Color Styling */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {activeReport === 'daily' && (
          <>
            {/* ENROLLED STUDENTS CARD */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">ENROLLED STUDENTS</span>
              <p className="text-3xl font-black text-[#0F172A] mt-2 mb-1">{dailyData?.total_students || 0}</p>
              <span className="text-xs text-slate-400 font-medium">Branch active count</span>
            </div>

            {/* PRESENT TODAY CARD */}
            <div className="bg-white p-5 rounded-2xl border border-[#A7F3D0] shadow-xs flex flex-col justify-between">
              <span className="text-xs font-bold text-[#047857] uppercase tracking-wider">PRESENT TODAY</span>
              <p className="text-3xl font-black text-[#047857] mt-2 mb-1">{dailyData?.present_count || 0}</p>
              <span className="text-xs text-[#059669] font-semibold">{dailyData?.attendance_percentage || 0}% overall</span>
            </div>

            {/* ABSENT TODAY CARD */}
            <div className="bg-white p-5 rounded-2xl border border-[#FECDD3] shadow-xs flex flex-col justify-between">
              <span className="text-xs font-bold text-[#BE123C] uppercase tracking-wider">ABSENT TODAY</span>
              <p className="text-3xl font-black text-[#BE123C] mt-2 mb-1">{dailyData?.absent_count || 0}</p>
              <span className="text-xs text-[#E11D48] font-semibold">Immediate attention</span>
            </div>

            {/* LEAVE & LATE CARD */}
            <div className="bg-white p-5 rounded-2xl border border-[#FDE68A] shadow-xs flex flex-col justify-between">
              <span className="text-xs font-bold text-[#B45309] uppercase tracking-wider">LEAVE & LATE</span>
              <p className="text-3xl font-black text-[#D97706] mt-2 mb-1">{(dailyData?.leave_count || 0) + (dailyData?.late_count || 0)}</p>
              <span className="text-xs text-[#D97706] font-semibold">{dailyData?.leave_count || 0} Leave • {dailyData?.late_count || 0} Late</span>
            </div>
          </>
        )}

        {activeReport === 'student_attendance' && (
          <>
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">WORKING DAYS</span>
              <p className="text-3xl font-black text-[#0F172A] mt-2 mb-1">
                {studentIndividualReport?.summary?.total_days || studentWiseData.length}
              </p>
              <span className="text-xs text-slate-400 font-medium">Selected date range</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#A7F3D0] shadow-xs">
              <span className="text-xs font-bold text-[#047857] uppercase tracking-wider">PRESENT</span>
              <p className="text-3xl font-black text-[#047857] mt-2 mb-1">
                {studentIndividualReport?.summary?.present ?? '-'}
              </p>
              <span className="text-xs text-[#059669] font-semibold">
                {studentIndividualReport?.summary?.attendance_percentage ?? 0}% rate
              </span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#FECDD3] shadow-xs">
              <span className="text-xs font-bold text-[#BE123C] uppercase tracking-wider">ABSENT DAYS</span>
              <p className="text-3xl font-black text-[#BE123C] mt-2 mb-1">
                {studentIndividualReport?.summary?.absent ?? '-'}
              </p>
              <span className="text-xs text-[#E11D48] font-semibold">Absences logged</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#FDE68A] shadow-xs">
              <span className="text-xs font-bold text-[#B45309] uppercase tracking-wider">LEAVE / LATE</span>
              <p className="text-3xl font-black text-[#D97706] mt-2 mb-1">
                {(studentIndividualReport?.summary?.leave || 0) + (studentIndividualReport?.summary?.late || 0)}
              </p>
              <span className="text-xs text-[#D97706] font-semibold">
                {studentIndividualReport?.summary?.leave || 0} Leave • {studentIndividualReport?.summary?.late || 0} Late
              </span>
            </div>
          </>
        )}

        {activeReport === 'consecutive_absent' && (
          <>
            <div className="bg-white p-5 rounded-2xl border border-[#FECDD3] shadow-xs">
              <span className="text-xs font-bold text-[#BE123C] uppercase tracking-wider">FLAGGED STUDENTS</span>
              <p className="text-3xl font-black text-[#BE123C] mt-2 mb-1">{consecutiveAbsentData.length}</p>
              <span className="text-xs text-[#E11D48] font-medium">Exceeding {consecutiveDays}+ days</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">THRESHOLD</span>
              <p className="text-3xl font-black text-[#0F172A] mt-2 mb-1">{consecutiveDays} Days</p>
              <span className="text-xs text-slate-400 font-medium">Filter threshold</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#FDE68A] shadow-xs">
              <span className="text-xs font-bold text-[#B45309] uppercase tracking-wider">MAX STREAK</span>
              <p className="text-3xl font-black text-[#D97706] mt-2 mb-1">
                {consecutiveAbsentData.length > 0 ? Math.max(...consecutiveAbsentData.map(s => s.consecutive_days)) : 0} Days
              </p>
              <span className="text-xs text-[#D97706] font-semibold">Highest continuous absence</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">ACTION REQUIRED</span>
              <p className="text-3xl font-black text-[#0F172A] mt-2 mb-1">{consecutiveAbsentData.length}</p>
              <span className="text-xs text-slate-400 font-medium">Follow-up needed</span>
            </div>
          </>
        )}

        {(activeReport === 'consecutive_leave' || activeReport === 'consecutive_late' || activeReport === 'frequent_absence' || activeReport === 'late_students' || activeReport === 'low_attendance') && (
          <>
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">TOTAL RECORDS</span>
              <p className="text-3xl font-black text-[#0F172A] mt-2 mb-1">
                {activeReport === 'consecutive_leave' ? consecutiveLeaveData.length :
                 activeReport === 'consecutive_late' ? consecutiveLateData.length :
                 activeReport === 'frequent_absence' ? frequentAbsenceData.length :
                 activeReport === 'late_students' ? lateStudentsData.length : lowAttendanceData.length}
              </p>
              <span className="text-xs text-slate-400 font-medium">Matching filter criteria</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#A7F3D0] shadow-xs">
              <span className="text-xs font-bold text-[#047857] uppercase tracking-wider">BRANCH</span>
              <p className="text-xl font-black text-[#047857] mt-2 mb-1 truncate">{branchName}</p>
              <span className="text-xs text-[#059669] font-semibold">Active context</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#FDE68A] shadow-xs">
              <span className="text-xs font-bold text-[#B45309] uppercase tracking-wider">ACADEMIC YEAR</span>
              <p className="text-xl font-black text-[#D97706] mt-2 mb-1 truncate">{academicYearName}</p>
              <span className="text-xs text-[#D97706] font-semibold">Active session</span>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#FECDD3] shadow-xs">
              <span className="text-xs font-bold text-[#BE123C] uppercase tracking-wider">ATTENTION LIST</span>
              <p className="text-3xl font-black text-[#BE123C] mt-2 mb-1">
                {activeReport === 'low_attendance' ? lowAttendanceData.length :
                 activeReport === 'frequent_absence' ? frequentAbsenceData.filter(s => s.absent_days >= 3).length :
                 activeReport === 'late_students' ? lateStudentsData.filter(s => s.late_days >= 3).length : '-'}
              </p>
              <span className="text-xs text-[#E11D48] font-semibold">High priority</span>
            </div>
          </>
        )}
      </div>

      {/* 5. DATA TABLES - Exact Column Header Colors & Section Blue */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center">
            <RefreshCw className="w-8 h-8 mx-auto text-[#016543] animate-spin mb-3" />
            <p className="text-sm font-bold text-slate-800">Loading attendance report records...</p>
            <p className="text-xs text-slate-400 mt-1">Querying database records</p>
          </div>
        ) : (
          <>
            {/* 1: DAY-WISE ATTENDANCE */}
            {activeReport === 'daily' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-slate-200 font-bold uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="px-5 py-3.5 text-slate-600">CLASS</th>
                      <th className="px-5 py-3.5 text-slate-600">SECTION</th>
                      <th className="px-5 py-3.5 text-center text-slate-600">TOTAL STUDENTS</th>
                      <th className="px-5 py-3.5 text-center text-[#047857]">PRESENT</th>
                      <th className="px-5 py-3.5 text-center text-[#BE123C]">ABSENT</th>
                      <th className="px-5 py-3.5 text-center text-[#B45309]">LEAVE</th>
                      <th className="px-5 py-3.5 text-center text-[#C2410C]">LATE</th>
                      <th className="px-5 py-3.5 text-center text-slate-700">ATTENDANCE %</th>
                      <th className="px-5 py-3.5 text-right text-slate-600">SESSION STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(dailyData?.classes || []).length === 0 ? (
                      <tr><td colSpan={9} className="p-8 text-center text-slate-400 font-medium">No class attendance records found for {date}.</td></tr>
                    ) : (
                      (dailyData?.classes || [])
                        .filter(c => !searchQuery || c.class_name?.toLowerCase().includes(searchQuery.toLowerCase()) || c.section_name?.toLowerCase().includes(searchQuery.toLowerCase()))
                        .map((c, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/70 transition-colors">
                            <td className="px-5 py-3.5 font-bold text-[#0F172A]">{c.class_name}</td>
                            <td className="px-5 py-3.5 font-bold text-[#2563EB]">{c.section_name}</td>
                            <td className="px-5 py-3.5 text-center font-bold text-[#0F172A]">{c.total_enrolled}</td>
                            <td className="px-5 py-3.5 text-center font-black text-[#047857]">{c.present_count}</td>
                            <td className="px-5 py-3.5 text-center font-black text-[#BE123C]">{c.absent_count}</td>
                            <td className="px-5 py-3.5 text-center font-bold text-[#B45309]">{c.leave_count}</td>
                            <td className="px-5 py-3.5 text-center font-bold text-[#C2410C]">{c.late_count}</td>
                            <td className="px-5 py-3.5 text-center font-black text-[#DC2626]">
                              {c.attendance_percentage}%
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              {c.is_completed ? (
                                <span className="inline-flex items-center space-x-1 text-[11px] font-bold text-[#047857] bg-[#ECFDF5] px-3 py-1 rounded-full border border-[#A7F3D0]">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Completed</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center text-[11px] font-bold text-[#D97706] bg-[#FFFBEB] px-3.5 py-0.5 rounded-full border border-[#FDE68A]">
                                  <span>Pending</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* 2: STUDENT ATTENDANCE REPORT */}
            {activeReport === 'student_attendance' && (
              <div>
                {selectedStudentId && studentIndividualReport ? (
                  <div>
                    <div className="p-4 bg-[#ECFDF5]/50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center space-x-3">
                        <div className="w-10 h-10 rounded-full bg-[#016543] text-white flex items-center justify-center font-bold text-sm">
                          {studentIndividualReport.student?.first_name?.[0] || 'S'}
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-[#0F172A]">
                            {studentIndividualReport.student?.first_name} {studentIndividualReport.student?.last_name}
                          </h3>
                          <p className="text-xs text-slate-500">
                            Admission No: <span className="font-semibold text-slate-700">{studentIndividualReport.student?.admission_number}</span> • 
                            Class: <span className="font-bold text-[#2563EB]">{studentIndividualReport.student?.class_name} - {studentIndividualReport.student?.section_name}</span>
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[#047857] bg-white px-3 py-1 rounded-full border border-[#A7F3D0]">
                        Overall: {studentIndividualReport.summary?.attendance_percentage || 0}%
                      </span>
                    </div>

                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider">
                        <tr>
                          <th className="px-5 py-3">Date</th>
                          <th className="px-5 py-3 text-center">Status</th>
                          <th className="px-5 py-3">Remarks / Reason</th>
                          <th className="px-5 py-3 text-right">Marked By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(studentIndividualReport.records || []).map((r, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="px-5 py-3 font-bold text-[#0F172A]">{r.attendance_date}</td>
                            <td className="px-5 py-3 text-center">
                              <span className={`inline-flex px-3 py-0.5 rounded-full text-xs font-bold ${
                                r.status === 'Present' ? 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]' :
                                r.status === 'Absent' ? 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]' :
                                r.status === 'Leave' ? 'bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]' : 'bg-orange-50 text-orange-700 border border-orange-200'
                              }`}>
                                {r.status}
                              </span>
                            </td>
                            <td className="px-5 py-3 text-slate-600 italic">{r.remarks || r.custom_remark || '-'}</td>
                            <td className="px-5 py-3 text-right text-slate-500">{r.submitted_by || 'Staff'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider">
                      <tr>
                        <th className="px-5 py-3.5">Roll No</th>
                        <th className="px-5 py-3.5">Admission No</th>
                        <th className="px-5 py-3.5">Student Name</th>
                        <th className="px-5 py-3.5">Class & Section</th>
                        <th className="px-5 py-3.5 text-center text-[#047857]">Present</th>
                        <th className="px-5 py-3.5 text-center text-[#BE123C]">Absent</th>
                        <th className="px-5 py-3.5 text-center text-slate-700">Attendance %</th>
                        <th className="px-5 py-3.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {studentWiseData.length === 0 ? (
                        <tr><td colSpan={8} className="p-8 text-center text-slate-400 font-medium">Select a Class and Section to view records.</td></tr>
                      ) : (
                        studentWiseData
                          .filter(s => !searchQuery || `${s.first_name} ${s.last_name}`.toLowerCase().includes(searchQuery.toLowerCase()) || s.admission_number?.toLowerCase().includes(searchQuery.toLowerCase()))
                          .map((s, idx) => (
                            <tr key={idx} className="hover:bg-slate-50">
                              <td className="px-5 py-3.5 font-semibold text-slate-500">{s.roll_number || '-'}</td>
                              <td className="px-5 py-3.5 font-bold text-slate-700">{s.admission_number}</td>
                              <td className="px-5 py-3.5 font-bold text-[#0F172A]">{s.first_name} {s.last_name}</td>
                              <td className="px-5 py-3.5 font-bold text-[#2563EB]">{s.class_name} - {s.section_name}</td>
                              <td className="px-5 py-3.5 text-center font-bold text-[#047857]">{s.present_days}</td>
                              <td className="px-5 py-3.5 text-center font-bold text-[#BE123C]">{s.absent_days}</td>
                              <td className="px-5 py-3.5 text-center font-black">{s.attendance_percentage}%</td>
                              <td className="px-5 py-3.5 text-right">
                                <button onClick={() => setSelectedStudentId(s.student_id)} className="inline-flex items-center space-x-1 px-3 py-1 text-xs font-bold text-[#016543] bg-[#ECFDF5] hover:bg-[#D1FAE5] rounded-full transition-colors border border-[#A7F3D0]">
                                  <Eye className="w-3 h-3" />
                                  <span>View Ledger</span>
                                </button>
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* 3: CONSECUTIVE ABSENT */}
            {activeReport === 'consecutive_absent' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider">
                    <tr>
                      <th className="px-5 py-3.5">Roll No</th>
                      <th className="px-5 py-3.5">Admission No</th>
                      <th className="px-5 py-3.5">Student Name</th>
                      <th className="px-5 py-3.5">Class & Section</th>
                      <th className="px-5 py-3.5">Absent From</th>
                      <th className="px-5 py-3.5">Absent To</th>
                      <th className="px-5 py-3.5 text-center text-[#BE123C]">Consecutive Days</th>
                      <th className="px-5 py-3.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {consecutiveAbsentData.length === 0 ? (
                      <tr><td colSpan={8} className="p-8 text-center text-slate-400 font-medium">No students found with {consecutiveDays}+ consecutive absences.</td></tr>
                    ) : (
                      consecutiveAbsentData
                        .filter(s => !searchQuery || s.student_name?.toLowerCase().includes(searchQuery.toLowerCase()) || s.admission_number?.toLowerCase().includes(searchQuery.toLowerCase()))
                        .map((s, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="px-5 py-3.5 font-semibold text-slate-500">{s.roll_number || '-'}</td>
                            <td className="px-5 py-3.5 font-bold text-slate-700">{s.admission_number}</td>
                            <td className="px-5 py-3.5 font-bold text-[#0F172A]">{s.student_name}</td>
                            <td className="px-5 py-3.5 font-bold text-[#2563EB]">{s.class_name} - {s.section_name}</td>
                            <td className="px-5 py-3.5 text-slate-700">{s.from_date}</td>
                            <td className="px-5 py-3.5 text-slate-700">{s.to_date}</td>
                            <td className="px-5 py-3.5 text-center">
                              <span className="inline-flex px-3 py-0.5 rounded-full text-xs font-black bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]">
                                {s.consecutive_days} Days Streak
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right font-bold text-[#BE123C]">Flagged</td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* 4: CONSECUTIVE LEAVE */}
            {activeReport === 'consecutive_leave' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-600 font-bold uppercase">
                    <tr>
                      <th className="px-5 py-3.5">Roll No</th>
                      <th className="px-5 py-3.5">Admission No</th>
                      <th className="px-5 py-3.5">Student Name</th>
                      <th className="px-5 py-3.5">Class & Section</th>
                      <th className="px-5 py-3.5">Leave From</th>
                      <th className="px-5 py-3.5">Leave To</th>
                      <th className="px-5 py-3.5 text-center text-[#B45309]">Consecutive Days</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {consecutiveLeaveData.length === 0 ? (
                      <tr><td colSpan={7} className="p-8 text-center text-slate-400 font-medium">No consecutive leave records found.</td></tr>
                    ) : (
                      consecutiveLeaveData.map((s, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="px-5 py-3.5">{s.roll_number || '-'}</td>
                          <td className="px-5 py-3.5 font-bold text-slate-700">{s.admission_number}</td>
                          <td className="px-5 py-3.5 font-bold text-[#0F172A]">{s.student_name}</td>
                          <td className="px-5 py-3.5 font-bold text-[#2563EB]">{s.class_name} - {s.section_name}</td>
                          <td className="px-5 py-3.5 text-slate-700">{s.from_date}</td>
                          <td className="px-5 py-3.5 text-slate-700">{s.to_date}</td>
                          <td className="px-5 py-3.5 text-center">
                            <span className="inline-flex px-3 py-0.5 rounded-full text-xs font-black bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]">
                              {s.consecutive_days} Days
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* 5: CONSECUTIVE LATE */}
            {activeReport === 'consecutive_late' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-600 font-bold uppercase">
                    <tr>
                      <th className="px-5 py-3.5">Roll No</th>
                      <th className="px-5 py-3.5">Admission No</th>
                      <th className="px-5 py-3.5">Student Name</th>
                      <th className="px-5 py-3.5">Class & Section</th>
                      <th className="px-5 py-3.5">Late From</th>
                      <th className="px-5 py-3.5">Late To</th>
                      <th className="px-5 py-3.5 text-center text-[#C2410C]">Late Days</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {consecutiveLateData.length === 0 ? (
                      <tr><td colSpan={7} className="p-8 text-center text-slate-400 font-medium">No consecutive late arrivals found.</td></tr>
                    ) : (
                      consecutiveLateData.map((s, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="px-5 py-3.5">{s.roll_number || '-'}</td>
                          <td className="px-5 py-3.5 font-bold text-slate-700">{s.admission_number}</td>
                          <td className="px-5 py-3.5 font-bold text-[#0F172A]">{s.student_name}</td>
                          <td className="px-5 py-3.5 font-bold text-[#2563EB]">{s.class_name} - {s.section_name}</td>
                          <td className="px-5 py-3.5 text-slate-700">{s.from_date}</td>
                          <td className="px-5 py-3.5 text-slate-700">{s.to_date}</td>
                          <td className="px-5 py-3.5 text-center">
                            <span className="inline-flex px-3 py-0.5 rounded-full text-xs font-black bg-orange-50 text-[#C2410C] border border-orange-200">
                              {s.consecutive_days} Days
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* 6: FREQUENT ABSENCE */}
            {activeReport === 'frequent_absence' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-600 font-bold uppercase">
                    <tr>
                      <th className="px-5 py-3.5">Roll No</th>
                      <th className="px-5 py-3.5">Admission No</th>
                      <th className="px-5 py-3.5">Student Name</th>
                      <th className="px-5 py-3.5">Class & Section</th>
                      <th className="px-5 py-3.5 text-center">Working Days</th>
                      <th className="px-5 py-3.5 text-center text-[#BE123C]">Absent Days</th>
                      <th className="px-5 py-3.5 text-right text-slate-700">Attendance %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {frequentAbsenceData.length === 0 ? (
                      <tr><td colSpan={7} className="p-8 text-center text-slate-400 font-medium">No frequent absences detected.</td></tr>
                    ) : (
                      frequentAbsenceData.map((s, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="px-5 py-3.5">{s.roll_number || '-'}</td>
                          <td className="px-5 py-3.5 font-bold text-slate-700">{s.admission_number}</td>
                          <td className="px-5 py-3.5 font-bold text-[#0F172A]">{s.student_name}</td>
                          <td className="px-5 py-3.5 font-bold text-[#2563EB]">{s.class_name} - {s.section_name}</td>
                          <td className="px-5 py-3.5 text-center text-slate-700">{s.working_days}</td>
                          <td className="px-5 py-3.5 text-center font-black text-[#BE123C]">{s.absent_days}</td>
                          <td className="px-5 py-3.5 text-right font-black">{s.attendance_percentage}%</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* 7: LATE STUDENTS */}
            {activeReport === 'late_students' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-600 font-bold uppercase">
                    <tr>
                      <th className="px-5 py-3.5">Roll No</th>
                      <th className="px-5 py-3.5">Admission No</th>
                      <th className="px-5 py-3.5">Student Name</th>
                      <th className="px-5 py-3.5">Class & Section</th>
                      <th className="px-5 py-3.5 text-center text-[#C2410C]">Late Days Count</th>
                      <th className="px-5 py-3.5">Latest Late Date</th>
                      <th className="px-5 py-3.5 text-right">Attendance %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lateStudentsData.length === 0 ? (
                      <tr><td colSpan={7} className="p-8 text-center text-slate-400 font-medium">No late students recorded.</td></tr>
                    ) : (
                      lateStudentsData.map((s, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="px-5 py-3.5">{s.roll_number || '-'}</td>
                          <td className="px-5 py-3.5 font-bold text-slate-700">{s.admission_number}</td>
                          <td className="px-5 py-3.5 font-bold text-[#0F172A]">{s.student_name}</td>
                          <td className="px-5 py-3.5 font-bold text-[#2563EB]">{s.class_name} - {s.section_name}</td>
                          <td className="px-5 py-3.5 text-center font-black text-[#C2410C]">{s.late_days}</td>
                          <td className="px-5 py-3.5 text-slate-600">{s.latest_late_date || '-'}</td>
                          <td className="px-5 py-3.5 text-right font-black">{s.attendance_percentage}%</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* 8: LOW ATTENDANCE */}
            {activeReport === 'low_attendance' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-600 font-bold uppercase">
                    <tr>
                      <th className="px-5 py-3.5">Roll No</th>
                      <th className="px-5 py-3.5">Admission No</th>
                      <th className="px-5 py-3.5">Student Name</th>
                      <th className="px-5 py-3.5">Class & Section</th>
                      <th className="px-5 py-3.5">Parent Name & Contact</th>
                      <th className="px-5 py-3.5 text-center text-[#BE123C]">Absent Days</th>
                      <th className="px-5 py-3.5 text-right">Attendance %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lowAttendanceData.length === 0 ? (
                      <tr><td colSpan={7} className="p-8 text-center text-[#047857] font-bold">All students meet the {lowAttendanceThreshold}% attendance requirement.</td></tr>
                    ) : (
                      lowAttendanceData.map((s, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="px-5 py-3.5">{s.roll_number || '-'}</td>
                          <td className="px-5 py-3.5 font-bold text-slate-700">{s.admission_number}</td>
                          <td className="px-5 py-3.5 font-bold text-[#0F172A]">{s.first_name} {s.last_name}</td>
                          <td className="px-5 py-3.5 font-bold text-[#2563EB]">{s.class_name} - {s.section_name}</td>
                          <td className="px-5 py-3.5">
                            <div className="font-semibold text-slate-800">{s.parent_name || s.father_name || 'Parent'}</div>
                            <div className="text-[11px] text-slate-400 flex items-center space-x-1">
                              <Phone className="w-2.5 h-2.5" />
                              <span>{s.father_mobile || s.parent_contact || '-'}</span>
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-center font-bold text-[#BE123C]">{s.absent_days}</td>
                          <td className="px-5 py-3.5 text-right">
                            <span className="inline-flex px-3 py-0.5 rounded-full text-xs font-black bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]">
                              {s.attendance_percentage}%
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default AttendanceReportsPage;