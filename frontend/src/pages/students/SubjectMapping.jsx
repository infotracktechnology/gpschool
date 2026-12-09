import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  BookOpen,
  Users,
  Search,
  Check,
  X,
  Save,
  RotateCcw,
  CheckSquare,
  Square,
  AlertCircle,
  CheckCircle,
  Sparkles,
  Filter,
  Copy,
  Grid,
  ListChecks,
  Zap,
  Bookmark,
  CheckCheck,
  UserX,
} from 'lucide-react';
import { api } from '../../api/client';
import { Badge } from '../../components/common/Badge';
import { useAuth } from '../../context/AuthContext';

export const SubjectMapping = () => {
  const { user, selectedBranch, branches, selectedAcademicYear, academicYears } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';

  // Stabilize arrays from AuthContext so hooks don't re-run on every render
  const safeBranches = useMemo(() => branches || [], [branches]);
  const safeAcademicYears = useMemo(() => academicYears || [], [academicYears]);

  // Filters state
  const [localBranches, setLocalBranches] = useState([]);
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedYearId, setSelectedYearId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');

  // UX View Mode: 'subject-wise' (Fast Allocator) vs 'matrix' (Overview Table)
  const [viewMode, setViewMode] = useState('subject-wise');

  // Loaded metadata
  const [academicGroups, setAcademicGroups] = useState([]);
  const [availableSubjects, setAvailableSubjects] = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  // Active Subject for 'subject-wise' mode
  const [activeSubjectId, setActiveSubjectId] = useState(null);
  const [subjectWiseFilter, setSubjectWiseFilter] = useState('all'); // 'all' | 'assigned' | 'unassigned'

  // Student search & filter
  const [studentSearch, setStudentSearch] = useState('');
  const [studentStatusFilter, setStudentStatusFilter] = useState('all'); // 'all' | 'unmapped' | 'partial'
  const [filterElectivesOnly, setFilterElectivesOnly] = useState(false);

  // Selection & Mapping State
  const [selectedStudentIds, setSelectedStudentIds] = useState(new Set());

  // Copy Section Modal State
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [copySourceSectionId, setCopySourceSectionId] = useState('');
  const [copyStrategy, setCopyStrategy] = useState('common'); // 'common' | 'roll_match'
  const [copying, setCopying] = useState(false);

  // Bulk Group Preset Toolbar State
  const [bulkGroupId, setBulkGroupId] = useState('');

  // studentMappings: { [studentId]: { subjectIds: number[], academicGroupId: number|null } }
  const [studentMappings, setStudentMappings] = useState({});
  const [initialMappings, setInitialMappings] = useState({});

  // Helper: identify Core Academic subjects
  const isCoreAcademicSubject = useCallback((s) => {
    const cat = (s?.category || '').trim().toLowerCase();
    return cat === 'core academic' || cat === 'core';
  }, []);

  // 1. Sync branches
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

  // Sync academic year
  useEffect(() => {
    if (selectedAcademicYear?.id) {
      setSelectedYearId(String(selectedAcademicYear.id));
    } else if (safeAcademicYears.length > 0 && !selectedYearId) {
      const current = safeAcademicYears.find((y) => y.is_current) || safeAcademicYears[0];
      if (current) setSelectedYearId(String(current.id));
    }
  }, [selectedAcademicYear, safeAcademicYears, selectedYearId]);

  // 2. Fetch classes when branch changes (wait until branch is resolved)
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

  // 3. Fetch sections when class changes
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

  // 4. Fetch Academic Groups & Subjects for the selected class
  useEffect(() => {
    if (!selectedClassId) {
      setAcademicGroups([]);
      setAvailableSubjects([]);
      setActiveSubjectId(null);
      return;
    }

    const fetchClassAcademics = async () => {
      try {
        // Fetch academic groups
        let grpUrl = `/students/academic-groups?class_id=${selectedClassId}`;
        if (selectedBranchId && selectedBranchId !== 'all') {
          grpUrl += `&branch_id=${selectedBranchId}`;
        }
        const grpRes = await api.get(grpUrl).catch(() => null);
        if (grpRes && (grpRes.groups || grpRes.data)) {
          setAcademicGroups(grpRes.groups || grpRes.data);
        } else {
          setAcademicGroups([
            { id: 1, name: 'Science (Bio-Maths)', code: 'SCI-BM', subject_ids: [101, 102, 103, 104] },
            { id: 2, name: 'Science (Computer Science)', code: 'SCI-CS', subject_ids: [101, 102, 104, 106] },
            { id: 3, name: 'Commerce (Maths)', code: 'COMM-M', subject_ids: [107, 108, 109, 104] },
            { id: 4, name: 'Humanities & Arts', code: 'HUM-ARTS', subject_ids: [110, 111, 112, 113] },
          ]);
        }

        // Fetch active subjects for this class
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

        // Default activeSubjectId to the first non-Core Academic subject
        const nonCoreList = (list || []).filter((s) => !isCoreAcademicSubject(s));
        if (nonCoreList.length > 0) {
          const firstElective = nonCoreList.find(
            (s) => s.requirement === 'elective' || s.requirement === 'optional' || s.type === 'elective'
          );
          setActiveSubjectId(firstElective ? firstElective.id : nonCoreList[0].id);
        } else {
          setActiveSubjectId(null);
        }
      } catch (err) {
        console.error('Failed to load class subjects & groups:', err);
      }
    };

    fetchClassAcademics();
  }, [selectedClassId, selectedBranchId, isCoreAcademicSubject]);

  // 5. Fetch students & their current subject mappings for this Class & Section
  const fetchStudentsAndMappings = useCallback(async () => {
    if (!selectedClassId || !selectedSectionId) {
      setStudents([]);
      setStudentMappings({});
      setInitialMappings({});
      return;
    }

    setLoading(true);
    setSelectedStudentIds(new Set());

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

      // Build mapping state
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
      console.error('Failed to load students and subject mappings:', err);
      setStudents([]);
      setStudentMappings({});
      setInitialMappings({});
    } finally {
      setLoading(false);
    }
  }, [selectedClassId, selectedSectionId, selectedBranchId, selectedYearId]);

  useEffect(() => {
    fetchStudentsAndMappings();
  }, [fetchStudentsAndMappings]);

  // Separate Core Academic subjects (auto-assigned) vs Other subjects (shown on Mapping page)
  const coreSubjects = useMemo(() => {
    return availableSubjects.filter(isCoreAcademicSubject);
  }, [availableSubjects, isCoreAcademicSubject]);

  const mappableSubjects = useMemo(() => {
    return availableSubjects.filter((s) => !isCoreAcademicSubject(s));
  }, [availableSubjects, isCoreAcademicSubject]);

  const mappableIdSet = useMemo(
    () => new Set(mappableSubjects.map((s) => s.id)),
    [mappableSubjects]
  );

  // 6. Auto-assign all 'Core Academic' subjects to every student automatically
  useEffect(() => {
    if (coreSubjects.length === 0 || students.length === 0) return;

    const coreIds = coreSubjects.map((s) => s.id);

    setStudentMappings((prev) => {
      let changed = false;
      const next = { ...prev };

      students.forEach((st) => {
        const current = next[st.id] || { subjectIds: [], academicGroupId: null };
        const missingCore = coreIds.filter((cid) => !current.subjectIds.includes(cid));
        if (missingCore.length > 0) {
          changed = true;
          next[st.id] = {
            ...current,
            subjectIds: Array.from(new Set([...current.subjectIds, ...coreIds])),
          };
        }
      });

      return changed ? next : prev;
    });
  }, [coreSubjects, students]);

  // Active Subject Object (from mappableSubjects only)
  const currentActiveSubject = useMemo(() => {
    return mappableSubjects.find((s) => s.id === activeSubjectId) || mappableSubjects[0] || null;
  }, [mappableSubjects, activeSubjectId]);

  // Filtered subjects for Matrix (excludes Core Academic)
  const displayedSubjects = useMemo(() => {
    if (!filterElectivesOnly) return mappableSubjects;
    return mappableSubjects.filter(
      (s) =>
        s.requirement === 'elective' ||
        s.requirement === 'optional' ||
        s.category === 'elective' ||
        s.type === 'elective'
    );
  }, [mappableSubjects, filterElectivesOnly]);

  // Filter students shown
  const filteredStudents = useMemo(() => {
    return students.filter((st) => {
      const mapping = studentMappings[st.id] || { subjectIds: [] };
      const otherSubCount = (mapping.subjectIds || []).filter((id) => mappableIdSet.has(id)).length;

      // Status Filter (based on non-Core mappable subjects)
      if (studentStatusFilter === 'unmapped' && otherSubCount > 0) return false;
      if (studentStatusFilter === 'partial' && (otherSubCount === 0 || otherSubCount >= 5)) {
        return false;
      }

      // Text search
      if (studentSearch.trim()) {
        const term = studentSearch.toLowerCase();
        const matchesName = st.student_name?.toLowerCase().includes(term);
        const matchesAdm = st.admission_no?.toLowerCase().includes(term);
        const matchesRoll = String(st.roll_no || '').toLowerCase().includes(term);
        if (!matchesName && !matchesAdm && !matchesRoll) return false;
      }

      // Subject-wise specific filter ('assigned' vs 'unassigned' to active subject)
      if (viewMode === 'subject-wise' && currentActiveSubject?.id) {
        const isAssigned = (mapping.subjectIds || []).includes(currentActiveSubject.id);
        if (subjectWiseFilter === 'assigned' && !isAssigned) return false;
        if (subjectWiseFilter === 'unassigned' && isAssigned) return false;
      }

      return true;
    });
  }, [
    students,
    studentMappings,
    mappableIdSet,
    studentStatusFilter,
    studentSearch,
    viewMode,
    currentActiveSubject,
    subjectWiseFilter,
  ]);

  // Stats Counters (Unmapped = 0 non-Core subjects assigned)
  const unmappedCount = useMemo(() => {
    return students.filter((st) => {
      const mapping = studentMappings[st.id];
      const otherCount = (mapping?.subjectIds || []).filter((id) => mappableIdSet.has(id)).length;
      return otherCount === 0;
    }).length;
  }, [students, studentMappings, mappableIdSet]);

  const activeSubjectEnrolledCount = useMemo(() => {
    if (!currentActiveSubject?.id) return 0;
    return students.filter((st) =>
      studentMappings[st.id]?.subjectIds?.includes(currentActiveSubject.id)
    ).length;
  }, [students, studentMappings, currentActiveSubject]);

  // Dirty count
  const dirtyCount = useMemo(() => {
    let count = 0;
    Object.keys(studentMappings).forEach((stId) => {
      const current = studentMappings[stId];
      const initial = initialMappings[stId];
      if (!initial) {
        count++;
        return;
      }
      const isGroupDiff = current.academicGroupId !== initial.academicGroupId;
      const currentSubs = [...(current.subjectIds || [])].sort();
      const initialSubs = [...(initial.subjectIds || [])].sort();
      const isSubsDiff = JSON.stringify(currentSubs) !== JSON.stringify(initialSubs);
      if (isGroupDiff || isSubsDiff) count++;
    });
    return count;
  }, [studentMappings, initialMappings]);

  const isStudentModified = useCallback(
    (studentId) => {
      const current = studentMappings[studentId];
      const initial = initialMappings[studentId];
      if (!current || !initial) return false;
      if (current.academicGroupId !== initial.academicGroupId) return true;
      const cur = [...(current.subjectIds || [])].sort();
      const ini = [...(initial.subjectIds || [])].sort();
      return JSON.stringify(cur) !== JSON.stringify(ini);
    },
    [studentMappings, initialMappings]
  );

  // -------------------------------------------------------------
  // ACTION HANDLERS
  // -------------------------------------------------------------

  // 1. Toggle subject for a single student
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
        [studentId]: {
          ...current,
          subjectIds: newSubjectIds,
        },
      };
    });
  };

  // 2. 1-Click "Assign All Core Academic" to ALL students in section
  const handleAssignAllCoreToAll = () => {
    if (coreSubjects.length === 0) {
      setMessage({ type: 'info', text: 'No Core Academic subjects defined for this class.' });
      return;
    }

    const coreIds = coreSubjects.map((s) => s.id);

    setStudentMappings((prev) => {
      const updated = { ...prev };
      students.forEach((st) => {
        const current = updated[st.id] || { subjectIds: [], academicGroupId: null };
        updated[st.id] = {
          ...current,
          subjectIds: Array.from(new Set([...current.subjectIds, ...coreIds])),
        };
      });
      return updated;
    });

    setMessage({
      type: 'success',
      text: `Verified & assigned all ${coreSubjects.length} Core Academic subject(s) (${coreSubjects
        .map((s) => s.code)
        .join(', ')}) to ${students.length} students.`,
    });
  };

  // 3. Subject-Wise Quick Bulk Actions
  const handleSubjectWiseAssignAll = () => {
    if (!currentActiveSubject?.id) return;
    const targetId = currentActiveSubject.id;

    setStudentMappings((prev) => {
      const updated = { ...prev };
      filteredStudents.forEach((st) => {
        const current = updated[st.id] || { subjectIds: [], academicGroupId: null };
        if (!current.subjectIds.includes(targetId)) {
          updated[st.id] = {
            ...current,
            subjectIds: [...current.subjectIds, targetId],
          };
        }
      });
      return updated;
    });

    setMessage({
      type: 'success',
      text: `Assigned "${currentActiveSubject.name}" to all ${filteredStudents.length} visible student(s).`,
    });
  };

  const handleSubjectWiseRemoveAll = () => {
    if (!currentActiveSubject?.id) return;
    const targetId = currentActiveSubject.id;

    setStudentMappings((prev) => {
      const updated = { ...prev };
      filteredStudents.forEach((st) => {
        const current = updated[st.id] || { subjectIds: [], academicGroupId: null };
        if (current.subjectIds.includes(targetId)) {
          updated[st.id] = {
            ...current,
            subjectIds: current.subjectIds.filter((id) => id !== targetId),
          };
        }
      });
      return updated;
    });

    setMessage({
      type: 'info',
      text: `Removed "${currentActiveSubject.name}" from all ${filteredStudents.length} visible student(s).`,
    });
  };

  const handleSubjectWiseInvert = () => {
    if (!currentActiveSubject?.id) return;
    const targetId = currentActiveSubject.id;

    setStudentMappings((prev) => {
      const updated = { ...prev };
      filteredStudents.forEach((st) => {
        const current = updated[st.id] || { subjectIds: [], academicGroupId: null };
        const exists = current.subjectIds.includes(targetId);
        updated[st.id] = {
          ...current,
          subjectIds: exists
            ? current.subjectIds.filter((id) => id !== targetId)
            : [...current.subjectIds, targetId],
        };
      });
      return updated;
    });
  };

  // 4. Matrix Column Action (Check / Uncheck All visible)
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

  // 5. Change Academic Group Preset for a student
  const handleStudentGroupChange = (studentId, groupId) => {
    const numericGroupId = groupId ? Number(groupId) : null;
    const group = academicGroups.find((g) => Number(g.id) === numericGroupId);

    setStudentMappings((prev) => {
      const current = prev[studentId] || { subjectIds: [], academicGroupId: null };
      let newSubjectIds = [...current.subjectIds];

      if (group) {
        const groupSubjectIds =
          group.subject_ids || (group.subjects ? group.subjects.map((s) => s.id) : []);
        newSubjectIds = Array.from(new Set([...newSubjectIds, ...groupSubjectIds]));
      }

      return {
        ...prev,
        [studentId]: {
          ...current,
          academicGroupId: numericGroupId,
          subjectIds: newSubjectIds,
        },
      };
    });

    if (group) {
      setMessage({
        type: 'success',
        text: `Applied stream "${group.name}" to student and auto-assigned its subjects.`,
      });
    }
  };

  // 6. Bulk Apply Academic Group
  const handleBulkApplyGroup = (groupId) => {
    if (!groupId || selectedStudentIds.size === 0) return;
    const group = academicGroups.find((g) => String(g.id) === String(groupId));
    if (!group) return;

    const groupSubjectIds =
      group.subject_ids || (group.subjects ? group.subjects.map((s) => s.id) : []);

    setStudentMappings((prev) => {
      const updated = { ...prev };
      selectedStudentIds.forEach((stId) => {
        const current = updated[stId] || { subjectIds: [], academicGroupId: null };
        const combined = Array.from(new Set([...current.subjectIds, ...groupSubjectIds]));
        updated[stId] = {
          ...current,
          academicGroupId: group.id,
          subjectIds: combined,
        };
      });
      return updated;
    });

    setMessage({
      type: 'success',
      text: `Applied "${group.name}" preset to ${selectedStudentIds.size} student(s).`,
    });
    setSelectedStudentIds(new Set());
    setBulkGroupId('');
  };

  // 7. Copy Mappings from another Section
  const handleExecuteCopySection = async () => {
    if (!copySourceSectionId) return;
    setCopying(true);

    try {
      let url = `/students?class_id=${selectedClassId}&section_id=${copySourceSectionId}`;
      if (selectedBranchId && selectedBranchId !== 'all') {
        url += `&branch_id=${selectedBranchId}`;
      }
      if (selectedYearId) {
        url += `&academic_year_id=${selectedYearId}`;
      }

      const res = await api.get(url).catch(() => null);
      const sourceStudents = res?.students || res?.data || [];

      if (!sourceStudents || sourceStudents.length === 0) {
        setMessage({
          type: 'error',
          text: 'Source section has no students or subject records to copy.',
        });
        setCopying(false);
        return;
      }

      const allSourceSubjectIds = new Set();
      const sourceRollMap = {};

      sourceStudents.forEach((st) => {
        const subs = st.mapped_subject_ids || (st.subjects ? st.subjects.map((s) => s.id) : []);
        subs.forEach((sid) => allSourceSubjectIds.add(sid));
        if (st.roll_no) {
          sourceRollMap[String(st.roll_no).trim()] = subs;
        }
      });

      const commonSubs = Array.from(allSourceSubjectIds);

      setStudentMappings((prev) => {
        const updated = { ...prev };
        students.forEach((targetSt) => {
          const current = updated[targetSt.id] || { subjectIds: [], academicGroupId: null };
          let copiedSubs = [];

          if (
            copyStrategy === 'roll_match' &&
            targetSt.roll_no &&
            sourceRollMap[String(targetSt.roll_no).trim()]
          ) {
            copiedSubs = sourceRollMap[String(targetSt.roll_no).trim()];
          } else {
            copiedSubs = commonSubs;
          }

          const combined = Array.from(new Set([...current.subjectIds, ...copiedSubs]));
          updated[targetSt.id] = {
            ...current,
            subjectIds: combined,
          };
        });
        return updated;
      });

      setShowCopyModal(false);
      setMessage({
        type: 'success',
        text: `Successfully copied subject mappings from source section to all ${students.length} students! Review and click Save.`,
      });
    } catch (err) {
      console.error('Failed to copy section mappings:', err);
      setMessage({ type: 'error', text: 'Failed to copy section mappings.' });
    } finally {
      setCopying(false);
    }
  };

  // 8. Reset changes (always preserves auto-assigned Core Academic subjects)
  const handleResetChanges = () => {
    const coreIds = coreSubjects.map((s) => s.id);
    const resetMap = JSON.parse(JSON.stringify(initialMappings));
    students.forEach((st) => {
      const current = resetMap[st.id] || { subjectIds: [], academicGroupId: null };
      resetMap[st.id] = {
        ...current,
        subjectIds: Array.from(new Set([...(current.subjectIds || []), ...coreIds])),
      };
    });
    setStudentMappings(resetMap);
    setSelectedStudentIds(new Set());
    setMessage({
      type: 'info',
      text: 'All unsaved subject changes have been reset (Core Academic subjects remain auto-assigned).',
    });
  };

  // 9. Save Subject Mappings (saves Core Academic + selected other subjects)
  const handleSaveMappings = useCallback(async () => {
    setSaving(true);
    setMessage(null);

    const coreIds = coreSubjects.map((s) => s.id);
    const payloadMappings = Object.keys(studentMappings).map((studentId) => {
      const st = studentMappings[studentId];
      return {
        student_id: Number(studentId),
        academic_group_id: st.academicGroupId,
        subject_ids: Array.from(new Set([...(st.subjectIds || []), ...coreIds])),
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
  }, [
    studentMappings,
    coreSubjects,
    selectedBranchId,
    selectedYearId,
    selectedClassId,
    selectedSectionId,
  ]);

  // Keyboard shortcut: Ctrl+S to save
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        if (dirtyCount > 0 && !saving) {
          handleSaveMappings();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dirtyCount, saving, handleSaveMappings]);

  // Multi-select toggle
  const handleToggleSelectStudent = (studentId) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    if (selectedStudentIds.size === filteredStudents.length && filteredStudents.length > 0) {
      setSelectedStudentIds(new Set());
    } else {
      setSelectedStudentIds(new Set(filteredStudents.map((s) => s.id)));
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
              Core Academic subjects are auto-assigned; map Languages, Electives & other subjects below.
            </p>
          </div>
        </div>

        {/* Action Header */}
        <div className="flex items-center flex-wrap gap-2.5">
          {/* Copy from Section Button */}
          <button
            onClick={() => setShowCopyModal(true)}
            disabled={!selectedClassId || !selectedSectionId}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-border hover:bg-slate-50 hover:border-slate-300 rounded-xl transition-all shadow-xs disabled:opacity-40"
          >
            <Copy className="w-3.5 h-3.5 text-slate-500" />
            Copy from Section
          </button>

          {/* 1-Click Verify / Assign All Core Academic Button */}
          <button
            onClick={handleAssignAllCoreToAll}
            disabled={!selectedClassId || !selectedSectionId || students.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl transition-all shadow-xs disabled:opacity-40"
            title="Auto-assign all Core Academic subjects to 100% of students"
          >
            <Zap className="w-3.5 h-3.5 text-amber-600 fill-amber-500" />
            Core Academic ({coreSubjects.length})
          </button>

          {/* Direct Save Button */}
          <button
            onClick={handleSaveMappings}
            disabled={saving || dirtyCount === 0}
            className={`inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold shadow-sm transition-all ${
              dirtyCount > 0
                ? 'bg-brand-600 hover:bg-brand-700 text-white animate-pulse'
                : 'bg-slate-100 text-slate-400 cursor-not-allowed border border-border'
            }`}
          >
            {saving ? (
              <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            Save Mappings {dirtyCount > 0 && `(${dirtyCount})`}
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {message && (
        <div
          className={`p-4 rounded-xl flex items-center justify-between gap-3 text-sm animate-fade-in shadow-xs ${
            message.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : message.type === 'info'
              ? 'bg-blue-50 text-blue-800 border border-blue-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {message.type === 'success' ? (
              <CheckCircle className="w-5 h-5 text-emerald-500 shrink-0" />
            ) : message.type === 'info' ? (
              <Sparkles className="w-5 h-5 text-blue-500 shrink-0" />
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

      {/* Top Filter & Academic Target Bar */}
      <div className="bg-surface p-4 rounded-2xl border border-border shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Campus */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Campus / Branch
            </label>
            <select
              value={selectedBranchId}
              onChange={(e) => {
                setMessage(null);
                setSelectedBranchId(e.target.value);
              }}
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

          {/* Academic Year */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Academic Year
            </label>
            <select
              value={selectedYearId}
              onChange={(e) => {
                setMessage(null);
                setSelectedYearId(e.target.value);
              }}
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
              onChange={(e) => {
                setMessage(null);
                setSelectedClassId(e.target.value);
              }}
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
              onChange={(e) => {
                setMessage(null);
                setSelectedSectionId(e.target.value);
              }}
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

      {/* Auto-Assigned Core Academic Subjects Info Banner */}
      {selectedClassId && selectedSectionId && coreSubjects.length > 0 && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-blue-900">
              <Zap className="w-3.5 h-3.5 text-blue-600 fill-blue-500" />
              Auto-Assigned Core Academic ({coreSubjects.length}):
            </span>
            {coreSubjects.map((cs) => (
              <span
                key={cs.id}
                className="px-2 py-0.5 rounded-lg bg-white border border-blue-200 text-blue-800 font-semibold text-[11px]"
              >
                {cs.name} ({cs.code})
              </span>
            ))}
          </div>
          <span className="text-[11px] text-blue-700 font-medium">
            Automatically included for all students • Map remaining subjects below
          </span>
        </div>
      )}

      {/* Mode Switcher & Filter Ribbon */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-3 rounded-2xl border border-border shadow-xs">
        {/* Dual Mode Switcher */}
        <div className="flex items-center p-1 bg-slate-100 rounded-xl w-fit">
          <button
            onClick={() => setViewMode('subject-wise')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all ${
              viewMode === 'subject-wise'
                ? 'bg-white text-brand-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ListChecks className="w-4 h-4" />
            Subject-Wise Allocator
            <span className="text-[10px] px-1.5 py-0.2 bg-brand-100 text-brand-700 rounded-full font-bold">
              Fastest
            </span>
          </button>

          <button
            onClick={() => setViewMode('matrix')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all ${
              viewMode === 'matrix'
                ? 'bg-white text-brand-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Grid className="w-4 h-4" />
            Matrix Overview Grid
          </button>
        </div>

        {/* Search & Student Filter Tabs */}
        <div className="flex items-center flex-wrap gap-2.5">
          {/* Status Tabs */}
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-xs font-medium">
            <button
              onClick={() => setStudentStatusFilter('all')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                studentStatusFilter === 'all'
                  ? 'bg-white text-heading font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({students.length})
            </button>
            <button
              onClick={() => setStudentStatusFilter('unmapped')}
              className={`px-2.5 py-1 rounded-md transition-colors flex items-center gap-1.5 ${
                studentStatusFilter === 'unmapped'
                  ? 'bg-white text-rose-700 font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Unmapped</span>
              {unmappedCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center font-bold">
                  {unmappedCount}
                </span>
              )}
            </button>
          </div>

          {/* Search Input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Search student or roll..."
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 hover:bg-white focus:bg-white rounded-xl border border-border focus:outline-none focus:ring-2 focus:ring-brand-500/20 w-44 sm:w-52 transition-all"
            />
          </div>
        </div>
      </div>

      {/* Bulk Stream Preset Toolbar (if students selected) */}
      {selectedStudentIds.size > 0 && (
        <div className="bg-gradient-to-r from-indigo-50 to-brand-50 border border-indigo-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 animate-fade-in shadow-xs">
          <div className="flex items-center gap-2">
            <Bookmark className="w-4 h-4 text-indigo-600" />
            <span className="text-xs font-bold text-indigo-950">
              {selectedStudentIds.size} student(s) selected
            </span>
            <span className="text-xs text-indigo-600">• Apply stream bundle or clear:</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={bulkGroupId}
              onChange={(e) => setBulkGroupId(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-xl border border-indigo-200 bg-white text-heading font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="">-- Pick Academic Stream Preset --</option>
              {academicGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.subject_ids?.length || 0} subjects)
                </option>
              ))}
            </select>

            <button
              onClick={() => handleBulkApplyGroup(bulkGroupId)}
              disabled={!bulkGroupId}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition-all shadow-xs"
            >
              Apply Stream
            </button>

            <button
              onClick={() => setSelectedStudentIds(new Set())}
              className="px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Loading & Empty Guards */}
      {loading ? (
        <div className="p-16 text-center text-muted bg-surface rounded-2xl border border-border shadow-xs">
          <div className="animate-spin w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full mx-auto mb-3" />
          <p className="text-xs font-medium">Loading students and subject mappings...</p>
        </div>
      ) : !selectedClassId || !selectedSectionId ? (
        <div className="p-16 text-center text-muted bg-surface rounded-2xl border border-border shadow-xs">
          <Filter className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-heading">Please Select Class and Section</p>
          <p className="text-xs text-muted mt-1 max-w-sm mx-auto">
            Choose a Class and Section in the filter above to begin assigning subjects and stream presets.
          </p>
        </div>
      ) : mappableSubjects.length === 0 ? (
        <div className="p-16 text-center text-muted bg-surface rounded-2xl border border-border shadow-xs">
          <CheckCircle className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-heading">All Subjects Auto-Assigned</p>
          <p className="text-xs text-muted mt-1 max-w-md mx-auto">
            Every active subject in this class has Category <strong>Core Academic</strong> and is
            automatically assigned to all students. Add Languages or Elective subjects to map them here.
          </p>
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="p-16 text-center text-muted bg-surface rounded-2xl border border-border shadow-xs">
          <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-heading">No Students Found</p>
          <p className="text-xs text-muted mt-1">
            No students match your filter or search query in this section.
          </p>
        </div>
      ) : viewMode === 'subject-wise' ? (
        /* ============================================================== */
        /* MODE 1: SUBJECT-WISE ALLOCATOR (OTHER / NON-CORE SUBJECTS)     */
        /* ============================================================== */
        <div className="space-y-4">
          {/* Horizontal Subject Carousel / Tabs */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Select Subject to Assign (Languages, Electives & Other Categories):
              </span>
              <span className="text-xs text-slate-500">
                {mappableSubjects.length} mappable subject(s)
              </span>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-thin">
              {mappableSubjects.map((sub) => {
                const isActive = sub.id === currentActiveSubject?.id;
                const isCompulsory =
                  sub.requirement === 'mandatory' || sub.requirement === 'compulsory';
                const enrolled = students.filter((st) =>
                  studentMappings[st.id]?.subjectIds?.includes(sub.id)
                ).length;

                return (
                  <button
                    key={sub.id}
                    onClick={() => setActiveSubjectId(sub.id)}
                    className={`shrink-0 text-left p-3 rounded-2xl border transition-all text-xs flex flex-col justify-between min-w-[170px] ${
                      isActive
                        ? 'bg-brand-600 text-white border-brand-700 shadow-md scale-102 ring-2 ring-brand-400/30'
                        : 'bg-white hover:bg-slate-50 border-border text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full mb-1.5">
                      <span
                        className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : isCompulsory
                            ? 'bg-blue-50 text-blue-700'
                            : 'bg-purple-50 text-purple-700'
                        }`}
                      >
                        {sub.code || 'SUB'}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                          isActive
                            ? 'bg-white/25 text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {enrolled}/{students.length}
                      </span>
                    </div>

                    <div className="font-semibold text-xs truncate max-w-[150px] mb-1">
                      {sub.name}
                    </div>

                    <div className="flex items-center justify-between text-[10px]">
                      <span className={isActive ? 'text-white/80' : 'text-slate-400'}>
                        {sub.category || (isCompulsory ? 'Compulsory' : 'Elective')}
                      </span>
                      {isActive && <Check className="w-3.5 h-3.5 text-white" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Subject Control Bar */}
          {currentActiveSubject && (
            <div className="bg-gradient-to-r from-brand-50 via-indigo-50/50 to-white border border-brand-200 rounded-2xl p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-600 text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-xs">
                  {currentActiveSubject.code || 'SUB'}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-heading flex items-center gap-2">
                    <span>{currentActiveSubject.name}</span>
                    <Badge
                      variant={
                        currentActiveSubject.requirement === 'compulsory' ||
                        currentActiveSubject.requirement === 'mandatory'
                          ? 'primary'
                          : 'purple'
                      }
                      size="sm"
                    >
                      {currentActiveSubject.requirement === 'compulsory' ||
                      currentActiveSubject.requirement === 'mandatory'
                        ? 'Compulsory'
                        : 'Elective'}
                    </Badge>
                    {currentActiveSubject.category && (
                      <span className="text-[11px] font-medium text-slate-500">
                        • {currentActiveSubject.category}
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    <strong className="text-brand-700">{activeSubjectEnrolledCount}</strong> of{' '}
                    <strong>{students.length}</strong> students enrolled in this section (
                    {Math.round((activeSubjectEnrolledCount / (students.length || 1)) * 100)}%).
                  </p>
                </div>
              </div>

              {/* Fast 1-Click Batch Controls for Active Subject */}
              <div className="flex items-center flex-wrap gap-2">
                <div className="flex items-center bg-white rounded-xl border border-brand-200 p-0.5 text-xs mr-2">
                  <button
                    onClick={() => setSubjectWiseFilter('all')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                      subjectWiseFilter === 'all' ? 'bg-brand-100 text-brand-800 font-bold' : 'text-slate-600'
                    }`}
                  >
                    All
                  </button>
                  <button
                    onClick={() => setSubjectWiseFilter('assigned')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                      subjectWiseFilter === 'assigned'
                        ? 'bg-emerald-100 text-emerald-800 font-bold'
                        : 'text-slate-600'
                    }`}
                  >
                    Assigned ({activeSubjectEnrolledCount})
                  </button>
                  <button
                    onClick={() => setSubjectWiseFilter('unassigned')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                      subjectWiseFilter === 'unassigned'
                        ? 'bg-rose-100 text-rose-800 font-bold'
                        : 'text-slate-600'
                    }`}
                  >
                    Not Assigned ({students.length - activeSubjectEnrolledCount})
                  </button>
                </div>

                <button
                  onClick={handleSubjectWiseAssignAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Assign All Visible
                </button>

                <button
                  onClick={handleSubjectWiseRemoveAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold transition-all active:scale-95"
                >
                  <UserX className="w-3.5 h-3.5" />
                  Remove All
                </button>

                <button
                  onClick={handleSubjectWiseInvert}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-xl text-xs font-medium transition-all"
                  title="Invert current assignments"
                >
                  Invert
                </button>
              </div>
            </div>
          )}

          {/* Student Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredStudents.map((st) => {
              const mapping = studentMappings[st.id] || { subjectIds: [], academicGroupId: null };
              const targetSubjectId = currentActiveSubject?.id;
              const isAssigned = targetSubjectId
                ? (mapping.subjectIds || []).includes(targetSubjectId)
                : false;
              const isModified = isStudentModified(st.id);

              return (
                <div
                  key={st.id}
                  onClick={() => handleToggleStudentSubject(st.id, targetSubjectId)}
                  className={`cursor-pointer rounded-2xl p-3.5 border transition-all relative flex flex-col justify-between select-none ${
                    isAssigned
                      ? 'bg-brand-50/60 border-brand-300 shadow-xs hover:border-brand-400'
                      : 'bg-white border-border hover:border-slate-300 hover:bg-slate-50/60'
                  } ${isModified ? 'ring-1 ring-amber-400' : ''}`}
                >
                  {/* Card Header: Avatar + Name + Roll */}
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                          isAssigned ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {st.roll_no || st.student_name?.slice(0, 1) || '?'}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-xs text-heading">
                            {st.student_name}
                          </span>
                          {isModified && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                              title="Unsaved changes"
                            />
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-muted block">
                          {st.admission_no} • Roll {st.roll_no || '-'}
                        </span>
                      </div>
                    </div>

                    {/* Interactive Check State Button */}
                    <div
                      className={`w-6 h-6 rounded-lg flex items-center justify-center transition-all ${
                        isAssigned
                          ? 'bg-brand-600 text-white shadow-xs scale-105'
                          : 'border border-slate-300 bg-white text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>
                  </div>

                  {/* Card Bottom: Stream Dropdown & Total Subjects Badge */}
                  <div
                    className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-1 text-[11px]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="relative">
                      <select
                        value={mapping.academicGroupId || ''}
                        onChange={(e) => handleStudentGroupChange(st.id, e.target.value)}
                        className="text-[10px] py-0.5 px-2 font-bold rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 focus:outline-none cursor-pointer max-w-[130px] truncate"
                        title="Click to apply Stream Preset"
                      >
                        <option value="">No Stream (General)</option>
                        {academicGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.code || g.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <span
                      className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        (mapping.subjectIds?.length || 0) >= 5
                          ? 'bg-emerald-100 text-emerald-800'
                          : (mapping.subjectIds?.length || 0) > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                      title={`${mapping.subjectIds?.length || 0} subjects currently assigned (including Core Academic)`}
                    >
                      {mapping.subjectIds?.length || 0} Subs
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* ============================================================== */
        /* MODE 2: COMPACT MATRIX OVERVIEW GRID (NON-CORE SUBJECTS)       */
        /* ============================================================== */
        <div className="bg-surface rounded-2xl border border-border shadow-xs overflow-hidden">
          <div className="p-3.5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
            <div className="flex items-center gap-3">
              <h2 className="text-xs font-bold text-heading flex items-center gap-2">
                <span>Class Overview Matrix</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                  {filteredStudents.length} Students
                </span>
              </h2>

              {dirtyCount > 0 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                  {dirtyCount} unsaved
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-2 cursor-pointer select-none text-slate-600 font-medium">
                <input
                  type="checkbox"
                  checked={filterElectivesOnly}
                  onChange={(e) => setFilterElectivesOnly(e.target.checked)}
                  className="rounded text-brand-600 focus:ring-brand-500/20 w-3.5 h-3.5"
                />
                <span>Show Electives Only</span>
              </label>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-20 bg-slate-100/95 backdrop-blur-xs shadow-xs border-b border-border">
                <tr>
                  <th className="py-3 px-3 w-10 text-center sticky left-0 z-30 bg-slate-100">
                    <button
                      type="button"
                      onClick={handleSelectAllVisible}
                      title="Select / Deselect All Visible"
                      className="p-1 rounded hover:bg-slate-200 text-slate-600 transition-colors"
                    >
                      {selectedStudentIds.size === filteredStudents.length &&
                      filteredStudents.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-brand-600" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400" />
                      )}
                    </button>
                  </th>

                  <th className="py-3 px-3 font-bold text-slate-700 w-16 text-center sticky left-10 z-30 bg-slate-100">
                    Roll
                  </th>

                  <th className="py-3 px-3 font-bold text-slate-700 min-w-[170px] sticky left-26 z-30 bg-slate-100 border-r border-border">
                    Student Name
                  </th>

                  <th className="py-3 px-3 font-bold text-slate-700 min-w-[140px] border-r border-border">
                    Academic Stream
                  </th>

                  {displayedSubjects.map((sub) => {
                    const isCompulsory =
                      sub.requirement === 'mandatory' || sub.requirement === 'compulsory';

                    return (
                      <th
                        key={sub.id}
                        className={`py-2 px-2.5 font-semibold text-slate-700 text-center border-l border-border/80 min-w-[105px] ${
                          isCompulsory ? 'bg-blue-50/40' : 'bg-purple-50/30'
                        }`}
                      >
                        <div className="flex flex-col items-center justify-between gap-1">
                          <span
                            className={`font-mono text-[10px] font-bold px-1.5 py-0.2 rounded ${
                              isCompulsory
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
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
                    );
                  })}

                  <th className="py-3 px-3 font-bold text-slate-700 text-center w-20 border-l border-border">
                    Total
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border bg-white">
                {filteredStudents.map((st) => {
                  const isSelected = selectedStudentIds.has(st.id);
                  const mapping = studentMappings[st.id] || { subjectIds: [], academicGroupId: null };
                  const studentSubIds = mapping.subjectIds || [];
                  const isModified = isStudentModified(st.id);

                  return (
                    <tr
                      key={st.id}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-brand-50/50 hover:bg-brand-50/70'
                          : isModified
                          ? 'bg-amber-50/30 hover:bg-amber-50/50'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-2.5 px-3 text-center sticky left-0 z-10 bg-inherit">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectStudent(st.id)}
                          className="rounded text-brand-600 focus:ring-brand-500/20 w-4 h-4 cursor-pointer"
                        />
                      </td>

                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-600 text-xs sticky left-10 z-10 bg-inherit">
                        {st.roll_no || '-'}
                      </td>

                      <td className="py-2.5 px-3 sticky left-26 z-10 bg-inherit border-r border-border">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-heading text-xs truncate max-w-[160px]">
                            {st.student_name}
                          </span>
                          {isModified && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                              title="Unsaved changes"
                            />
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-slate-400 block">
                          {st.admission_no}
                        </span>
                      </td>

                      <td className="py-2 px-3 border-r border-border">
                        <select
                          value={mapping.academicGroupId || ''}
                          onChange={(e) => handleStudentGroupChange(st.id, e.target.value)}
                          className="w-full text-[11px] py-1 px-2 rounded-lg bg-indigo-50/70 hover:bg-indigo-100/70 text-indigo-800 font-bold border border-indigo-200 focus:outline-none"
                        >
                          <option value="">General</option>
                          {academicGroups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.code || g.name}
                            </option>
                          ))}
                        </select>
                      </td>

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
                          title="Total subjects including auto-assigned Core Academic"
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

      {/* ============================================================== */}
      {/* COPY SECTION MODAL DIALOG                                      */}
      {/* ============================================================== */}
      {showCopyModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-border p-6 space-y-4 animate-scale-up">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
                  <Copy className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-heading">Copy Subject Mappings</h3>
                  <p className="text-xs text-muted">Clone subjects from another section</p>
                </div>
              </div>
              <button
                onClick={() => setShowCopyModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Source Section (to copy from):
                </label>
                <select
                  value={copySourceSectionId}
                  onChange={(e) => setCopySourceSectionId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-white text-heading font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                >
                  <option value="">-- Choose Source Section --</option>
                  {sections
                    .filter((s) => String(s.id) !== String(selectedSectionId))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        Section {s.name}
                      </option>
                    ))}
                </select>
                {sections.filter((s) => String(s.id) !== String(selectedSectionId)).length === 0 && (
                  <p className="text-[11px] text-amber-600 mt-1">
                    No other sections found for this class.
                  </p>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Copy Strategy:</label>
                <div className="space-y-2">
                  <label className="flex items-start gap-2 p-2.5 rounded-xl border border-slate-200 hover:border-brand-300 cursor-pointer">
                    <input
                      type="radio"
                      name="copy_strat"
                      checked={copyStrategy === 'common'}
                      onChange={() => setCopyStrategy('common')}
                      className="mt-0.5 text-brand-600 focus:ring-brand-500/20"
                    />
                    <div>
                      <span className="font-bold text-slate-800 block">
                        Common Section Profile (Recommended)
                      </span>
                      <span className="text-slate-500 text-[11px]">
                        Assigns all subjects configured in the source section to all students in this section.
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2 p-2.5 rounded-xl border border-slate-200 hover:border-brand-300 cursor-pointer">
                    <input
                      type="radio"
                      name="copy_strat"
                      checked={copyStrategy === 'roll_match'}
                      onChange={() => setCopyStrategy('roll_match')}
                      className="mt-0.5 text-brand-600 focus:ring-brand-500/20"
                    />
                    <div>
                      <span className="font-bold text-slate-800 block">
                        Roll-to-Roll Exact Match
                      </span>
                      <span className="text-slate-500 text-[11px]">
                        Matches students by Roll Number and copies their exact elective choices.
                      </span>
                    </div>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setShowCopyModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteCopySection}
                disabled={!copySourceSectionId || copying}
                className="px-4 py-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-xs"
              >
                {copying ? (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                Copy Mappings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* FLOATING STICKY SAVE BAR                                       */}
      {/* ============================================================== */}
      {dirtyCount > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 backdrop-blur-md text-white px-6 py-3.5 rounded-2xl shadow-2xl flex items-center gap-5 border border-slate-700 animate-slide-up">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
            <span className="text-xs font-bold">{dirtyCount} student mapping changes pending</span>
          </div>

          <div className="h-4 w-px bg-slate-700" />

          <div className="flex items-center gap-2.5">
            <button
              onClick={handleResetChanges}
              disabled={saving}
              className="px-3 py-1.5 text-xs text-slate-300 hover:text-white transition-colors flex items-center gap-1 font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Discard
            </button>
            <button
              onClick={handleSaveMappings}
              disabled={saving}
              className="px-5 py-2 bg-brand-500 hover:bg-brand-600 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2"
            >
              {saving ? (
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              Save All Mappings{' '}
              <span className="text-white/70 font-normal text-[10px] hidden sm:inline">(Ctrl+S)</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SubjectMapping;