import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  BookOpen,
  Users,
  Search,
  Check,
  X,
  Save,
  AlertCircle,
  CheckCircle,
  Sparkles,
  Filter,
  CheckSquare,
  Square,
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';

export const SubjectMapping = () => {
  const { user, selectedBranch, branches, selectedAcademicYear, academicYears } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';

  // Stabilize arrays
  const safeBranches = useMemo(() => branches || [], [branches]);
  const safeAcademicYears = useMemo(() => academicYears || [], [academicYears]);

  // Filters
  const [localBranches, setLocalBranches] = useState([]);
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');

  // Data
  const [availableSubjects, setAvailableSubjects] = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  // Student search
  const [studentSearch, setStudentSearch] = useState('');

  // Mappings state: { [studentId]: { subjectIds: number[], academicGroupId: number|null } }
  const [studentMappings, setStudentMappings] = useState({});
  const [initialMappings, setInitialMappings] = useState({});

  // ── Helper: Identify Compulsory subject ──
  const isCompulsorySubject = useCallback((s) => {
    const req = (s?.requirement || '').toLowerCase();
    return req === 'compulsory' || req === 'mandatory';
  }, []);

  // 1. Branch sync
  useEffect(() => {
    if (safeBranches.length > 0) {
      setLocalBranches(safeBranches);
    } else {
      api
        .get('/branches')
        .then((res) => setLocalBranches(res.branches || res.data || []))
        .catch(() => {});
    }
  }, [safeBranches]);

  const activeBranches = safeBranches.length > 0 ? safeBranches : localBranches;

  useEffect(() => {
    if (selectedBranch && selectedBranch.id !== 'all') {
      setSelectedBranchId(String(selectedBranch.id));
    } else if (activeBranches.length > 0 && !selectedBranchId) {
      setSelectedBranchId(String(activeBranches[0].id));
    }
  }, [selectedBranch, activeBranches, selectedBranchId]);

  // 2. Academic Year sync
  useEffect(() => {
    if (selectedAcademicYear?.id) {
      setSelectedYearId(String(selectedAcademicYear.id));
    } else if (safeAcademicYears.length > 0 && !selectedYearId) {
      const current = safeAcademicYears.find((y) => y.is_current) || safeAcademicYears[0];
      if (current) setSelectedYearId(String(current.id));
    }
  }, [selectedAcademicYear, safeAcademicYears, selectedYearId]);

  // 3. Fetch classes
  useEffect(() => {
    if (!selectedBranchId) return;
    const fetchClasses = async () => {
      try {
        const url =
          selectedBranchId === 'all'
            ? '/academics/classes'
            : `/academics/classes?branch_id=${selectedBranchId}`;
        const res = await api.get(url);
        const list = res.classes || res.data || [];
        setClasses(list);
        if (list.length > 0) {
          setSelectedClassId((prev) =>
            list.some((c) => String(c.id) === String(prev)) ? prev : String(list[0].id)
          );
        } else {
          setSelectedClassId('');
        }
      } catch (err) {
        console.error('Failed to load classes:', err);
        setClasses([]);
      }
    };
    fetchClasses();
  }, [selectedBranchId]);

  // 4. Fetch sections
  useEffect(() => {
    if (!selectedClassId) {
      setSections([]);
      setSelectedSectionId('');
      return;
    }
    const fetchSections = async () => {
      try {
        let url = `/academics/sections?class_id=${selectedClassId}`;
        if (selectedBranchId && selectedBranchId !== 'all') {
          url += `&branch_id=${selectedBranchId}`;
        }
        const res = await api.get(url);
        const list = res.sections || res.data || [];
        setSections(list);
        if (list.length > 0) {
          setSelectedSectionId((prev) =>
            list.some((s) => String(s.id) === String(prev)) ? prev : String(list[0].id)
          );
        } else {
          setSelectedSectionId('');
        }
      } catch (err) {
        console.error('Failed to load sections:', err);
        setSections([]);
      }
    };
    fetchSections();
  }, [selectedClassId, selectedBranchId]);

  // 5. Fetch Subjects (Only Electives/Options needed for mapping)
  useEffect(() => {
    if (!selectedClassId) {
      setAvailableSubjects([]);
      return;
    }
    const fetchSubjects = async () => {
      try {
        const subRes = await api
          .get(`/academics/subjects?class_id=${selectedClassId}&status=active`)
          .catch(() => null);
        let list = subRes?.subjects || subRes?.data || [];
        if (!list || list.length === 0) {
          const allSubs = await api
            .get('/academics/subjects?status=active')
            .catch(() => ({ subjects: [] }));
          list = allSubs.subjects || allSubs.data || [];
        }
        setAvailableSubjects(list || []);
      } catch (err) {
        console.error('Failed to load subjects:', err);
      }
    };
    fetchSubjects();
  }, [selectedClassId]);

  // 6. Fetch Students & Mappings
  const fetchStudentsAndMappings = useCallback(async () => {
    if (!selectedClassId || !selectedSectionId) {
      setStudents([]);
      setStudentMappings({});
      setInitialMappings({});
      return;
    }
    setLoading(true);
    try {
      let studentUrl = `/students?class_id=${selectedClassId}&section_id=${selectedSectionId}`;
      if (selectedBranchId && selectedBranchId !== 'all') {
        studentUrl += `&branch_id=${selectedBranchId}`;
      }
      if (selectedYearId) {
        studentUrl += `&academic_year_id=${selectedYearId}`;
      }
      const res = await api.get(studentUrl).catch(() => null);
      const studentList = res?.students || res?.data || [];
      setStudents(studentList);

      const initialMap = {};
      studentList.forEach((st) => {
        const subIds = st.mapped_subject_ids || (st.subjects ? st.subjects.map((s) => s.id) : []);
        initialMap[st.id] = {
          subjectIds: [...subIds],
          academicGroupId: st.academic_group_id || null,
        };
      });

      setStudentMappings(JSON.parse(JSON.stringify(initialMap)));
      setInitialMappings(JSON.parse(JSON.stringify(initialMap)));
    } catch (err) {
      console.error('Failed to load students:', err);
      setStudents([]);
    } finally {
      setLoading(false);
    }
  }, [selectedClassId, selectedSectionId, selectedBranchId, selectedYearId]);

  useEffect(() => {
    fetchStudentsAndMappings();
  }, [fetchStudentsAndMappings]);

  // Filter subjects for Matrix (Exclude Compulsory / Mandatory)
  const displayedSubjects = useMemo(() => {
    return availableSubjects.filter((s) => !isCompulsorySubject(s));
  }, [availableSubjects, isCompulsorySubject]);

  // Filter students by search
  const filteredStudents = useMemo(() => {
    return students.filter((st) => {
      if (studentSearch.trim()) {
        const term = studentSearch.toLowerCase();
        const matchesName = st.student_name?.toLowerCase().includes(term);
        const matchesAdm = st.admission_no?.toLowerCase().includes(term);
        const matchesRoll = String(st.roll_no || '').toLowerCase().includes(term);
        if (!matchesName && !matchesAdm && !matchesRoll) return false;
      }
      return true;
    });
  }, [students, studentSearch]);

  // ── ACTION HANDLERS ──

  const handleToggleStudentSubject = (studentId, subjectId) => {
    if (!subjectId) return;
    setStudentMappings((prev) => {
      const current = prev[studentId] || { subjectIds: [], academicGroupId: null };
      const exists = current.subjectIds.includes(subjectId);
      const newSubjectIds = exists
        ? current.subjectIds.filter((id) => id !== subjectId)
        : [...current.subjectIds, subjectId];
      return {
        ...prev,
        [studentId]: { ...current, subjectIds: newSubjectIds },
      };
    });
  };

  const handleCheckColumn = (subjectId, checkState) => {
    setStudentMappings((prev) => {
      const updated = { ...prev };
      filteredStudents.forEach((st) => {
        const current = updated[st.id] || { subjectIds: [], academicGroupId: null };
        const exists = current.subjectIds.includes(subjectId);
        if (checkState && !exists) {
          updated[st.id] = { ...current, subjectIds: [...current.subjectIds, subjectId] };
        } else if (!checkState && exists) {
          updated[st.id] = {
            ...current,
            subjectIds: current.subjectIds.filter((id) => id !== subjectId),
          };
        }
      });
      return updated;
    });
  };

  const handleSaveMappings = async () => {
    setSaving(true);
    setMessage(null);

    const payloadMappings = Object.keys(studentMappings).map((studentId) => {
      const st = studentMappings[studentId];
      return {
        student_id: Number(studentId),
        academic_group_id: st.academicGroupId,
        // Preserve any compulsory subjects already there by not explicitly removing them
        // The backend usually handles core/compulsory merge on its side or if provided.
        // We send whatever is in state.
        subject_ids: st.subjectIds || [],
      };
    });

    const payload = {
      branch_id: selectedBranchId !== 'all' ? selectedBranchId : 1,
      academic_year_id: selectedYearId,
      class_id: selectedClassId,
      section_id: selectedSectionId,
      mappings: payloadMappings,
    };

    try {
      await api.post('/students/subject-mappings', payload);
      setInitialMappings(JSON.parse(JSON.stringify(studentMappings)));
      setMessage({
        type: 'success',
        text: `Successfully saved subject mappings for ${payloadMappings.length} student(s)!`,
      });
    } catch (err) {
      console.error('Failed to save subject mappings:', err);
      setMessage({ type: 'error', text: err.message || 'Failed to save subject mappings.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-brand-600 to-indigo-600 text-white flex items-center justify-center shadow-md">
            <BookOpen className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-heading">Student Subject Mapping</h1>
            <p className="text-xs text-muted mt-0.5">
              Compulsory subjects are auto-assigned. Map only Electives and Options below.
            </p>
          </div>
        </div>
        
        <button
          onClick={handleSaveMappings}
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-brand-600 hover:bg-brand-700 shadow-sm disabled:opacity-50 transition-all w-fit"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Mappings'}
        </button>
      </div>

      {/* Message Banner */}
      {message && (
        <div
          className={`p-4 rounded-xl flex items-center justify-between gap-3 text-sm animate-fade-in shadow-xs ${
            message.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {message.type === 'success' ? (
              <CheckCircle className="w-5 h-5 text-emerald-500 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />
            )}
            <span className="font-medium text-xs sm:text-sm">{message.text}</span>
          </div>
          <button
            onClick={() => setMessage(null)}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filters Bar */}
      <div className="bg-surface p-4 rounded-2xl border border-border shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Branch */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Campus / Branch
            </label>
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              disabled={!isSuperAdmin && Boolean(user?.branch_id)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-white text-heading focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-medium"
            >
              {isSuperAdmin && <option value="all">All Campuses</option>}
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {/* Year */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Academic Year
            </label>
            <select
              value={selectedYearId}
              onChange={(e) => setSelectedYearId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-white text-heading focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-medium"
            >
              {safeAcademicYears.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name} {y.is_current ? '(Current)' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Class */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Class <span className="text-rose-500">*</span>
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-white text-heading focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-medium"
            >
              <option value="">Select Class...</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Section */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Section <span className="text-rose-500">*</span>
            </label>
            <select
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-white text-heading focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-medium"
            >
              <option value="">Select Section...</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  Section {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Matrix Grid Area */}
      {loading ? (
        <div className="p-16 text-center text-muted bg-surface rounded-2xl border border-border shadow-xs">
          <div className="animate-spin w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full mx-auto mb-3" />
          <p className="text-xs font-medium">Loading students and subject mappings...</p>
        </div>
      ) : !selectedClassId || !selectedSectionId ? (
        <div className="p-16 text-center text-muted bg-surface rounded-2xl border border-border shadow-xs">
          <Filter className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-heading">Please Select Class and Section</p>
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="p-16 text-center text-muted bg-surface rounded-2xl border border-border shadow-xs">
          <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-heading">No Students Found</p>
        </div>
      ) : (
        <div className="bg-surface rounded-2xl border border-border shadow-xs overflow-hidden">
          {/* Table Toolbar (Search) */}
          <div className="p-3.5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
            <h2 className="text-xs font-bold text-heading flex items-center gap-2">
              <span>Class Overview Matrix</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                {filteredStudents.length} Students
              </span>
            </h2>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                placeholder="Search student, roll..."
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs bg-white rounded-xl border border-border focus:outline-none focus:ring-2 focus:ring-brand-500/20 w-52 transition-all"
              />
            </div>
          </div>

          {/* Table Content */}
          <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-20 bg-slate-100/95 backdrop-blur-xs shadow-xs border-b border-border">
                <tr>
                  <th className="py-3 px-3 font-bold text-slate-700 w-16 text-center sticky left-0 z-30 bg-slate-100 border-r border-border">
                    Roll
                  </th>
                  <th className="py-3 px-3 font-bold text-slate-700 min-w-[180px] sticky left-16 z-30 bg-slate-100 border-r border-border">
                    Student Name
                  </th>
                  <th className="py-3 px-3 font-bold text-slate-700 w-24 text-center">
                    Class
                  </th>
                  <th className="py-3 px-3 font-bold text-slate-700 w-24 text-center">
                    Section
                  </th>
                  <th className="py-3 px-3 font-bold text-slate-700 w-20 text-center border-r border-border">
                    Gender
                  </th>

                  {/* Dynamic Elective/Option Subject Columns */}
                  {displayedSubjects.map((sub) => (
                    <th
                      key={sub.id}
                      className="py-2 px-2.5 font-semibold text-slate-700 text-center border-l border-border/80 min-w-[105px] bg-purple-50/30"
                    >
                      <div className="flex flex-col items-center justify-between gap-1">
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-purple-100 text-purple-800">
                          {sub.code}
                        </span>
                        <span className="truncate max-w-[100px] text-[11px] font-medium" title={sub.name}>
                          {sub.name}
                        </span>
                        <div className="flex items-center gap-1 mt-0.5">
                          <button
                            type="button"
                            onClick={() => handleCheckColumn(sub.id, true)}
                            title={`Check ${sub.code} for all`}
                            className="text-[9px] px-1.5 py-0.2 rounded bg-white hover:bg-brand-50 text-brand-700 border border-slate-200 font-bold transition-all"
                          >
                            All
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCheckColumn(sub.id, false)}
                            title={`Uncheck ${sub.code} for all`}
                            className="text-[9px] px-1.5 py-0.2 rounded bg-white hover:bg-slate-100 text-slate-500 border border-slate-200 font-bold transition-all"
                          >
                            None
                          </button>
                        </div>
                      </div>
                    </th>
                  ))}

                  <th className="py-3 px-3 font-bold text-slate-700 text-center w-20 border-l border-border">
                    Total
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border bg-white">
                {filteredStudents.map((st) => {
                  const mapping = studentMappings[st.id] || { subjectIds: [], academicGroupId: null };
                  const studentSubIds = mapping.subjectIds || [];
                  
                  // Extract class name from the classes array
                  const clsName = classes.find(c => String(c.id) === String(st.class_id))?.name || '-';
                  // Extract section name from the sections array
                  const secName = sections.find(s => String(s.id) === String(st.section_id))?.name || '-';

                  return (
                    <tr key={st.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-600 text-xs sticky left-0 z-10 bg-inherit border-r border-border">
                        {st.roll_no || '-'}
                      </td>
                      <td className="py-2.5 px-3 sticky left-16 z-10 bg-inherit border-r border-border">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-heading text-xs truncate max-w-[160px]">
                            {st.student_name}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-400 block">
                          {st.admission_no}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-700 font-medium">
                        {clsName}
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-700 font-medium">
                        {secName}
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-700 font-medium capitalize border-r border-border">
                        {st.gender || '-'}
                      </td>

                      {/* Checkbox Columns for Electives */}
                      {displayedSubjects.map((sub) => {
                        const isChecked = studentSubIds.includes(sub.id);
                        return (
                          <td
                            key={sub.id}
                            className={`py-2 px-2 text-center border-l border-border/60 transition-colors ${
                              isChecked ? 'bg-brand-50/30' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleStudentSubject(st.id, sub.id)}
                              className={`w-6 h-6 rounded-lg mx-auto flex items-center justify-center transition-all ${
                                isChecked
                                  ? 'bg-brand-600 text-white shadow-xs hover:bg-brand-700 scale-105'
                                  : 'border border-slate-300 hover:border-brand-400 hover:bg-slate-100 text-transparent'
                              }`}
                              title={`${isChecked ? 'Unassign' : 'Assign'} ${sub.name} to ${st.student_name}`}
                            >
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </button>
                          </td>
                        );
                      })}

                      <td className="py-2.5 px-3 text-center border-l border-border">
                        <span
                          className={`font-mono font-bold text-[11px] px-2 py-0.5 rounded-full ${
                            studentSubIds.length >= 5
                              ? 'bg-emerald-100 text-emerald-800'
                              : studentSubIds.length > 0
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {studentSubIds.length}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};