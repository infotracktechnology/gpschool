import React, { useState, useEffect, useMemo } from 'react';
import { Calendar, RefreshCw, BookOpen } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../ui/card';
import { Button } from '../ui/button';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import { timetableService } from '../../services/timetableService';
import { SearchableSubjectSelect } from './SearchableSubjectSelect';

export const TimetableSlotAllocationView = ({ showToast }) => {
  const { user, branches = [], selectedBranch, academicYears = [], selectedAcademicYear } = useAuth() || {};
  const isSuperAdmin = user?.role === 'super_admin';
  const assignedBranchId = user?.branch_id;

  const validBranches = useMemo(() => branches.filter((b) => b.id && b.id !== 'all'), [branches]);
  const defaultBranch = useMemo(() => {
    if (!isSuperAdmin && assignedBranchId) return String(assignedBranchId);
    if (selectedBranch?.id && selectedBranch.id !== 'all') return String(selectedBranch.id);
    return String(validBranches[0]?.id || '1');
  }, [isSuperAdmin, assignedBranchId, selectedBranch, validBranches]);

  const defaultYear = useMemo(() => {
    if (selectedAcademicYear?.id && selectedAcademicYear.id !== 'all') return String(selectedAcademicYear.id);
    const cur = academicYears.find((y) => y.is_current || y.status === 'active') || academicYears[0];
    return String(cur?.id || '1');
  }, [selectedAcademicYear, academicYears]);

  const [branchId, setBranchId] = useState(defaultBranch);
  const [academicYearId, setAcademicYearId] = useState(defaultYear);

  useEffect(() => {
    setBranchId(defaultBranch);
  }, [defaultBranch]);

  useEffect(() => {
    setAcademicYearId(defaultYear);
  }, [defaultYear]);

  const [classesList, setClassesList] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSection, setSelectedSection] = useState('all');
  const [sectionsList, setSectionsList] = useState([]);

  const [structure, setStructure] = useState(null);
  const [periods, setPeriods] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [subjectMappings, setSubjectMappings] = useState([]);
  const [slots, setSlots] = useState([]);

  const [isLoading, setIsLoading] = useState(false);
  const [editingSlot, setEditingSlot] = useState(null);
  const [isSavingSlot, setIsSavingSlot] = useState(false);

  useEffect(() => {
    api
      .get(`/classes?branch_id=${branchId}&status=active`)
      .then((res) => {
        const list = res?.classes || res?.data || (Array.isArray(res) ? res : []);
        setClassesList(list);
        if (list.length > 0 && !selectedClassId) {
          setSelectedClassId(String(list[0].id));
        }
      })
      .catch(() => setClassesList([]));
  }, [branchId, academicYearId]);

  useEffect(() => {
    if (!selectedClassId) return;
    api
      .get(`/sections?class_id=${selectedClassId}&branch_id=${branchId}`)
      .then((res) => {
        const list = res?.sections || res?.data || (Array.isArray(res) ? res : []);
        if (list.length > 0) {
          setSectionsList(list);
          setSelectedSection((prev) => {
            const exists = list.some((s) => String(s.id) === String(prev));
            return exists ? prev : String(list[0].id);
          });
        } else {
          setSectionsList([]);
          setSelectedSection('all');
        }
      })
      .catch(() => {
        setSectionsList([]);
        setSelectedSection('all');
      });
  }, [selectedClassId, branchId]);

  const loadGrid = async () => {
    if (!selectedClassId) return;
    setIsLoading(true);
    try {
      const res = await timetableService.getWeeklyTimetable({
        branch_id: branchId,
        academic_year_id: academicYearId,
        class_id: selectedClassId,
        section_id: selectedSection,
      });

      if (res.success && res.data) {
        setStructure(res.data.structure);
        setPeriods(res.data.periods || []);
        setSubjects(res.data.subjects || []);
        setSubjectMappings(res.data.subjectMappings || []);
        setSlots(res.data.slots || []);
      }
    } catch {
      if (showToast) showToast('Failed to load weekly timetable', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadGrid();
  }, [selectedClassId, selectedSection, branchId, academicYearId]);

  const handleSubjectChangeInSlot = (newSubId) => {
    const mapping = subjectMappings.find((m) => String(m.subject_id) === String(newSubId));
    setEditingSlot((prev) => ({
      ...prev,
      subject_id: newSubId,
      teacher_id: mapping?.teacher_id ? String(mapping.teacher_id) : prev.teacher_id,
      room_name: mapping?.preferred_room ? mapping.preferred_room : prev.room_name,
    }));
  };

  const handleSaveSlot = async (e) => {
    e.preventDefault();
    if (!editingSlot) return;

    const mapping = subjectMappings.find((m) => String(m.subject_id) === String(editingSlot.subject_id));
    const teacherIdToSave = editingSlot.teacher_id || mapping?.teacher_id || null;
    const roomToSave = editingSlot.room_name || mapping?.preferred_room || null;

    setIsSavingSlot(true);
    try {
      const res = await timetableService.saveSlot({
        branch_id: Number(branchId),
        academic_year_id: Number(academicYearId),
        class_id: Number(selectedClassId),
        section_id: selectedSection === 'all' ? null : selectedSection,
        period_id: editingSlot.period_id,
        day_of_week: editingSlot.day_of_week,
        subject_id: editingSlot.subject_id ? Number(editingSlot.subject_id) : null,
        teacher_id: teacherIdToSave ? Number(teacherIdToSave) : null,
        room_name: roomToSave || null,
      });

      if (res.success) {
        if (showToast) showToast('Timetable slot saved successfully!', 'success');
        setEditingSlot(null);
        loadGrid();
      } else {
        throw new Error(res.message || 'Failed to save slot');
      }
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    } finally {
      setIsSavingSlot(false);
    }
  };

  const handleClearSlot = async () => {
    if (!editingSlot) return;
    setIsSavingSlot(true);
    try {
      const res = await timetableService.clearSlot({
        class_id: Number(selectedClassId),
        section_id: selectedSection === 'all' ? null : selectedSection,
        period_id: editingSlot.period_id,
        day_of_week: editingSlot.day_of_week,
      });
      if (res.success) {
        if (showToast) showToast('Slot cleared', 'info');
        setEditingSlot(null);
        loadGrid();
      }
    } catch {
      if (showToast) showToast('Failed to clear slot', 'error');
    } finally {
      setIsSavingSlot(false);
    }
  };

  const handleQuickSubjectChange = async (period, day, subjectId) => {
    if (!subjectId) {
      try {
        const res = await timetableService.clearSlot({
          class_id: Number(selectedClassId),
          section_id: selectedSection === 'all' ? null : selectedSection,
          period_id: period.id,
          day_of_week: day,
        });
        if (res.success) {
          if (showToast) showToast('Slot cleared', 'info');
          loadGrid();
        }
      } catch {
        if (showToast) showToast('Failed to clear slot', 'error');
      }
      return;
    }

    const mapping = subjectMappings.find((m) => String(m.subject_id) === String(subjectId));
    try {
      const res = await timetableService.saveSlot({
        branch_id: Number(branchId),
        academic_year_id: Number(academicYearId),
        class_id: Number(selectedClassId),
        section_id: selectedSection === 'all' ? null : selectedSection,
        period_id: period.id,
        day_of_week: day,
        subject_id: Number(subjectId),
        teacher_id: mapping?.teacher_id || null,
        room_name: mapping?.preferred_room || null,
      });

      if (res.success) {
        if (showToast) showToast('Subject mapped successfully!', 'success');
        loadGrid();
      } else {
        if (showToast) showToast(res.message || 'Failed to save slot', 'error');
      }
    } catch (err) {
      if (showToast) showToast(err.message, 'error');
    }
  };

  const workingDays = structure?.working_days || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-zinc-200">
        <div>
          <div className="inline-flex items-center space-x-1.5 text-xs font-semibold text-zinc-500 mb-1">
            <BookOpen className="w-3.5 h-3.5 text-zinc-700" />
            <span>Step 3: Subject & Teacher Weekly Allocation</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950">Subject & Teacher Timetable Grid</h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Assign subjects and faculty to individual period slots with automated teacher clash & conflict prevention.
          </p>
        </div>
      </div>

      <Card>
        <CardContent className="pt-5 pb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1">Campus / Branch</label>
              <select
                disabled={!isSuperAdmin && !!assignedBranchId}
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-zinc-200 bg-zinc-50/50 px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-950"
              >
                {validBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name || b.branch_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1">Select Class</label>
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-zinc-200 bg-zinc-50/50 px-3 py-1 text-sm font-semibold text-zinc-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-950"
              >
                {classesList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || c.class_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1">Section</label>
              <select
                value={selectedSection}
                onChange={(e) => setSelectedSection(e.target.value)}
                className="flex h-9 w-full rounded-md border border-zinc-200 bg-zinc-50/50 px-3 py-1 text-sm font-semibold text-zinc-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-950"
              >
                <option value="all">All Sections / Unified</option>
                {sectionsList.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    Section {sec.section_name || sec.name || sec.id}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-end">
              <div className="text-[11px] font-medium text-zinc-500 bg-zinc-50 p-2 rounded-lg border border-zinc-200/80">
                <span>
                  Structure: <strong>{structure?.name || 'Not mapped yet'}</strong>
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3 border-b border-zinc-100 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Weekly Class Timetable</CardTitle>
            <CardDescription className="text-xs">
              Click any period slot to assign or update the subject, teacher, and room.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={loadGrid} className="space-x-1.5 text-xs">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </Button>
        </CardHeader>

        <CardContent className="pt-4 p-0">
          {isLoading ? (
            <div className="p-16 text-center">
              <RefreshCw className="w-6 h-6 animate-spin text-zinc-600 mx-auto mb-2" />
              <p className="text-xs text-zinc-500 font-medium">Loading weekly schedule...</p>
            </div>
          ) : !structure || periods.length === 0 ? (
            <div className="p-16 text-center space-y-2">
              <Calendar className="w-10 h-10 text-zinc-300 mx-auto" />
              <h4 className="text-sm font-bold text-zinc-800">No Timetable Structure Mapped</h4>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                Please assign a Timetable Structure to this class in <strong>Step 2 (Class Mapping)</strong> first.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto min-h-[420px] pb-32">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-zinc-50/80 border-b border-zinc-200 text-zinc-700 font-bold uppercase text-[10px]">
                    <th className="py-3 px-4 w-28 border-r border-zinc-200">Day / Period</th>
                    {periods.map((p) => {
                      const isBreak = p.period_type === 'break';
                      const isAssembly = p.period_type === 'assembly';
                      return (
                        <th
                          key={p.id}
                          className={`py-2 px-3 text-center border-r border-zinc-200 min-w-[120px] ${
                            isBreak ? 'bg-amber-50/70 text-amber-900' : isAssembly ? 'bg-blue-50/70 text-blue-900' : ''
                          }`}
                        >
                          <div className="font-extrabold">{p.period_name}</div>
                          <div className="text-[9px] font-normal text-zinc-500">
                            {p.start_time} - {p.end_time}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/80">
                  {workingDays.map((day) => (
                    <tr key={day} className="hover:bg-zinc-50/40 transition-colors">
                      <td className="py-3 px-4 font-bold text-zinc-900 bg-zinc-50/60 border-r border-zinc-200">{day}</td>

                      {periods.map((period) => {
                        const isBreak = period.period_type === 'break';
                        const isAssembly = period.period_type === 'assembly';

                        if (isBreak || isAssembly) {
                          return (
                            <td key={period.id} className="py-3 px-2 text-center border-r border-zinc-100 bg-zinc-50/50">
                              <span className="text-[10px] font-bold uppercase text-zinc-400">
                                {isBreak ? '☕ Recess' : '🔔 Assembly'}
                              </span>
                            </td>
                          );
                        }

                        const slot = slots.find((s) => s.period_id === period.id && s.day_of_week === day);

                        return (
                          <td key={period.id} className="py-1.5 px-1.5 text-center border-r border-zinc-100 min-w-[140px]">
                            <SearchableSubjectSelect
                              subjects={subjects}
                              value={slot?.subject_id ? String(slot.subject_id) : ''}
                              onChange={(subId) => handleQuickSubjectChange(period, day, subId)}
                              placeholder="+ Select Subject"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {editingSlot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          onClick={() => setEditingSlot(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 border border-slate-200 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">Assign Slot: {editingSlot.period_name}</h3>
              <p className="text-[11px] text-slate-500">
                {editingSlot.day_of_week} ({editingSlot.start_time} - {editingSlot.end_time})
              </p>
            </div>

            <form onSubmit={handleSaveSlot} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Subject <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={editingSlot.subject_id}
                  onChange={(e) => handleSubjectChangeInSlot(e.target.value)}
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm font-semibold text-slate-900 shadow-xs outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer"
                >
                  <option value="">-- Choose Subject --</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.subject_name} {s.subject_code ? `(${s.subject_code})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <Button type="button" variant="destructive" size="sm" onClick={handleClearSlot} disabled={isSavingSlot}>
                  Clear Slot
                </Button>

                <div className="flex items-center space-x-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setEditingSlot(null)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" className="bg-sky-600 hover:bg-sky-700 text-white" disabled={isSavingSlot}>
                    {isSavingSlot ? 'Saving...' : 'Save Slot'}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
