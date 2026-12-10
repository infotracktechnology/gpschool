import React, { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Camera, User, Users, Upload, X, CheckCircle2, AlertCircle,
  ArrowLeft, RefreshCw, Trash2, GraduationCap, Layers,
  Loader2, Filter, Search, FileText
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';

const MAX_BYTES = 2 * 1024 * 1024; // 2MB limit

// ───────────────────────────────────────────────────────────────
// Custom File Input Cell (For Last 3 Columns)
// ───────────────────────────────────────────────────────────────
const FileInputCell = ({ studentId, photoType, currentPreview, savedUrl, onSelect, onClear, onRemoveSaved }) => {
  const inputRef = useRef(null);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!/\.(jpe?g|png|webp)$/i.test(file.name)) {
      alert('Invalid format. Only JPG, PNG, WEBP allowed.');
      return;
    }
    if (file.size > MAX_BYTES) {
      alert(`File ${file.name} exceeds 2MB.`);
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    onSelect(studentId, photoType, file, previewUrl);
  };

  return (
    <div className="flex flex-col items-center justify-center gap-1.5 min-h-[64px]">
      <input
        ref={inputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp"
        className="hidden"
        onChange={handleFile}
      />
      
      {currentPreview ? (
        // ─── Pending File Selected State ───
        <div className="flex flex-col items-center gap-1">
          <img
            src={currentPreview}
            alt={photoType}
            className="w-9 h-9 rounded-full object-cover border-2 border-violet-300 shadow-sm opacity-70"
          />
          <div className="flex items-center gap-1 bg-violet-50 border border-violet-200 rounded-md px-1.5 py-0.5">
            <FileText className="w-2.5 h-2.5 text-violet-600 shrink-0" />
            <span className="text-[9px] text-violet-800 font-semibold">Pending</span>
            <button
              type="button"
              onClick={() => onClear(studentId, photoType)}
              className="text-violet-500 hover:text-rose-600 transition-colors ml-0.5"
              title="Remove selected file"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>
      ) : savedUrl ? (
        // ─── Already Saved Photo State ───
        <div className="flex flex-col items-center gap-1">
          <img
            src={savedUrl}
            alt={photoType}
            className="w-9 h-9 rounded-full object-cover border-2 border-emerald-300 shadow-sm"
          />
          
          {/* Below-image buttons */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onRemoveSaved(studentId, photoType)}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-semibold hover:bg-rose-100 transition-colors"
              title="Remove saved photo"
            >
              <Trash2 className="w-2.5 h-2.5" /> Delete
            </button>
          </div>
        </div>
      ) : (
        // ─── Empty State ───
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full py-2 rounded-lg border border-slate-300 border-dashed bg-white hover:bg-slate-50 text-[10px] font-semibold text-slate-600 transition-colors flex items-center justify-center gap-1"
        >
          <Upload className="w-3 h-3" /> Choose
        </button>
      )}
    </div>
  );
};

// ───────────────────────────────────────────────────────────────
// Main Page Component
// ───────────────────────────────────────────────────────────────
export const StudentBulkPhotos = () => {
  const navigate = useNavigate();
  const {
    user, branches, selectedBranch, changeBranch,
    academicYears, selectedAcademicYear, changeAcademicYear,
    classes, selectedClassId, setSelectedClassId,
    sections, selectedSectionId, setSelectedSectionId,
  } = useAuth();

  const selectedBranchId = selectedBranch && selectedBranch.id !== 'all' ? String(selectedBranch.id) : '';
  const selectedAcademicYearId = selectedAcademicYear ? String(selectedAcademicYear.id) : '';

  const visibleSections = useMemo(() => {
    if (!selectedClassId) return sections;
    const withClass = sections.filter((s) => s.class_id != null);
    if (withClass.length === 0) return sections;
    return sections.filter((s) => String(s.class_id) === String(selectedClassId));
  }, [sections, selectedClassId]);

  // Main Data State
  const [students, setStudents] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [searchFilter, setSearchFilter] = useState('');
  const [message, setMessage] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // ─── Held Files State (For Last 3 Columns) ───
  // Format: { "studentId_photoType": { file: File, previewUrl: string } }
  // Example: { "101_student": { file: File, previewUrl: "blob:..." } }
  const [pendingFiles, setPendingFiles] = useState({});

  // ─── Load Students ───
  const fetchStudents = useCallback(async () => {
    if (!selectedClassId) {
      setStudents([]);
      return;
    }
    setLoadingStudents(true);
    setMessage(null);
    setPendingFiles({}); // clear pending files on filter change
    try {
      const params = new URLSearchParams();
      if (selectedBranchId) params.set('branch_id', selectedBranchId);
      if (selectedAcademicYearId) params.set('academic_year_id', selectedAcademicYearId);
      params.set('class_id', selectedClassId);
      if (selectedSectionId) params.set('section_id', selectedSectionId);
      params.set('limit', '500');

      const res = await api.get(`/students?${params.toString()}`);
      const list = Array.isArray(res) ? res : res.students || res.data || [];

      setStudents(list.map((s) => ({
        id: s.id,
        admission_no: s.admission_no,
        student_name: s.student_name,
        roll_no: s.roll_no || '',
        section_name: s.section_name || '',
        // These hold the SAVED URLs from database (for thumbnail preview)
        avatar_url: s.avatar_url || null,
        father_photo_url: s.father_photo_url || null,
        mother_photo_url: s.mother_photo_url || null,
      })));
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Failed to load students' });
      setStudents([]);
    } finally {
      setLoadingStudents(false);
    }
  }, [selectedBranchId, selectedAcademicYearId, selectedClassId, selectedSectionId]);

  useEffect(() => {
    fetchStudents();
  }, [fetchStudents]);

  const filteredStudents = useMemo(() => {
    if (!searchFilter.trim()) return students;
    const q = searchFilter.toLowerCase();
    return students.filter(
      (s) =>
        (s.student_name || '').toLowerCase().includes(q) ||
        (s.admission_no || '').toLowerCase().includes(q) ||
        String(s.roll_no || '').toLowerCase().includes(q)
    );
  }, [students, searchFilter]);

  // ─── Pending File Handlers ───
  const handleSelectFile = (studentId, photoType, file, previewUrl) => {
    setPendingFiles((prev) => ({
      ...prev,
      [`${studentId}_${photoType}`]: { file, previewUrl },
    }));
  };

  const handleClearFile = (studentId, photoType) => {
    setPendingFiles((prev) => {
      const copy = { ...prev };
      const key = `${studentId}_${photoType}`;
      if (copy[key]) {
        URL.revokeObjectURL(copy[key].previewUrl);
        delete copy[key];
      }
      return copy;
    });
  };

  const handleRemoveSaved = async (studentId, photoType) => {
    if (!window.confirm(`Remove the saved ${photoType} photo for this student?`)) return;

    try {
      await api.delete(`/students/${studentId}/photo?photo_type=${photoType}`);

      // Update the students state locally (set URL to null)
      const map = { student: 'avatar_url', father: 'father_photo_url', mother: 'mother_photo_url' };
      setStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, [map[photoType]]: null } : s))
      );

      setMessage({ type: 'success', text: `${photoType} photo removed. You can now upload a new one.` });
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Failed to remove photo.' });
    }
  };

  // ─── Form Submit (Upload All) ───
  const handleUploadAll = async () => {
    const keys = Object.keys(pendingFiles);
    if (keys.length === 0) {
      setMessage({ type: 'error', text: 'Please select at least one photo to upload.' });
      return;
    }

    setSubmitting(true);
    setMessage(null);

    const fd = new FormData();
    fd.append('branch_id', selectedBranchId);
    fd.append('academic_year_id', selectedAcademicYearId);
    if (selectedClassId) fd.append('class_id', selectedClassId);
    if (selectedSectionId) fd.append('section_id', selectedSectionId);

    // Extract metadata for our backend to map files to correct student
    const metadata = [];

    keys.forEach((key) => {
      const [studentId, photoType] = key.split('_');
      const { file } = pendingFiles[key];

      // Append the actual file (field name can be generic, e.g., 'photos')
      fd.append('photos', file);

      // Push mapping info (backend needs to know which file belongs to which student)
      metadata.push({
        student_id: studentId,
        photo_type: photoType,
      });
    });

    // Append the mapping array as a JSON string
    fd.append('mappings', JSON.stringify(metadata));

    try {
      const res = await api.post('/students/bulk-photos-upload', fd);
      setMessage({ type: 'success', text: res.message || 'Photos uploaded successfully!' });
      setPendingFiles({}); // clear pending

      // Re-fetch students to get the new saved URLs and show thumbnails
      fetchStudents();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Upload failed.' });
    } finally {
      setSubmitting(false);
    }
  };


  return (
    <div className="space-y-5 pb-20"> {/* pb-20 for sticky footer space */}

      {/* Header & Filters */}
      <div className="bg-white rounded-2xl border border-border p-5 shadow-xs">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/students')}
              className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="p-2.5 rounded-xl bg-violet-50 text-violet-700 border border-violet-200">
              <Camera className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Bulk Photo Upload</h1>
              <p className="text-xs text-slate-500">
                Select files in the grid, then click "Upload All". Saved photos will show as thumbnails.
              </p>
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4 pt-4 border-t border-slate-100 text-xs">
          {/* Branch */}
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Campus / Branch</label>
            <select
              value={selectedBranchId || (selectedBranch?.id === 'all' ? 'all' : '')}
              onChange={(e) => changeBranch(e.target.value)}
              disabled={user?.role !== 'super_admin' && Boolean(user?.branch_id)}
              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50"
            >
              {user?.role === 'super_admin' && <option value="all">All Campuses</option>}
              {branches.map((b) => (<option key={b.id} value={b.id}>{b.name}</option>))}
            </select>
          </div>
          {/* Academic Year */}
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Academic Year</label>
            <select
              value={selectedAcademicYearId}
              onChange={(e) => {
                const yr = academicYears.find((ay) => String(ay.id) === e.target.value);
                changeAcademicYear(yr || null);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
            >
              {academicYears.map((ay) => (<option key={ay.id} value={ay.id}>{ay.year_name || ay.name}</option>))}
            </select>
          </div>
          {/* Class */}
          <div>
            <label className="block font-semibold text-slate-600 mb-1 flex items-center gap-1">
              <GraduationCap className="w-3.5 h-3.5 text-slate-500" /> Class
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setSelectedSectionId('');
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
            >
              <option value="">Select Class</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name} {c.code ? `(${c.code})` : ''}</option>
              ))}
            </select>
          </div>
          {/* Section */}
          <div>
            <label className="block font-semibold text-slate-600 mb-1 flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-slate-500" /> Section
            </label>
            <select
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
              disabled={!selectedClassId}
              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50 disabled:text-slate-400"
            >
              <option value="">All Sections</option>
              {visibleSections.map((s) => (<option key={s.id} value={s.id}>Section {s.name}</option>))}
            </select>
          </div>
        </div>
      </div>

      {/* Message */}
      {message && (
        <div className={`flex items-center justify-between p-3.5 rounded-xl border ${message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}>
          <div className="flex items-center gap-2.5 text-xs font-semibold">
            {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-rose-600" />}
            <span>{message.text}</span>
          </div>
          <button onClick={() => setMessage(null)} className="p-1 rounded hover:bg-black/5">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ─── DATA GRID ─── */}
      <div className="bg-white rounded-2xl border border-border shadow-xs overflow-hidden">
        <div className="px-5 py-3 border-b border-border bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-500" />
            <span className="font-semibold text-slate-700">Rows:</span> <strong>{filteredStudents.length}</strong>
          </div>
          <div className="relative">
            <input
              type="text"
              placeholder="Search name / admission no..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 w-64"
            />
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          </div>
        </div>

        <div className="overflow-auto max-h-[600px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-100 text-slate-700 font-semibold sticky top-0 z-10 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 w-12 text-center border-r border-slate-200">#</th>
                <th className="py-2.5 px-3 w-28 border-r border-slate-200">Adm No</th>
                <th className="py-2.5 px-3 min-w-[200px] border-r border-slate-200">Student Name</th>
                <th className="py-2.5 px-3 w-28 border-r border-slate-200 text-center">Section</th>
                <th className="py-2.5 px-3 w-32 border-r border-slate-200 text-center bg-emerald-50 text-emerald-800">Student Photo</th>
                <th className="py-2.5 px-3 w-32 border-r border-slate-200 text-center bg-sky-50 text-sky-800">Father Photo</th>
                <th className="py-2.5 px-3 w-32 text-center bg-rose-50 text-rose-800">Mother Photo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loadingStudents ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin text-brand-600 mx-auto mb-2" /> Loading...
                  </td>
                </tr>
              ) : filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-slate-400">
                    Select a Class above to load students.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s, idx) => (
                  <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2 px-2 text-center text-slate-400 font-mono border-r border-slate-200">{idx + 1}</td>
                    <td className="py-2 px-3 border-r border-slate-200 font-mono text-slate-700">{s.admission_no}</td>
                    <td className="py-2 px-3 border-r border-slate-200 font-medium text-slate-800">{s.student_name}</td>
                    <td className="py-2 px-3 border-r border-slate-200 text-center text-slate-600">{s.section_name ? `Sec ${s.section_name}` : '—'}</td>

                    {/* ─── LAST 3 COLUMNS (File Inputs & Thumbnails) ─── */}
                    {['student', 'father', 'mother'].map((type) => {
                      const savedUrl = type === 'student' ? s.avatar_url : type === 'father' ? s.father_photo_url : s.mother_photo_url;
                      const pending = pendingFiles[`${s.id}_${type}`];

                      return (
                        <td key={type} className="py-2 px-2 border-r border-slate-200 text-center align-middle">
                          <FileInputCell
                            studentId={s.id}
                            photoType={type}
                            currentPreview={pending?.previewUrl || null}
                            savedUrl={savedUrl}
                            onSelect={handleSelectFile}
                            onClear={handleClearFile}
                            onRemoveSaved={handleRemoveSaved}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ─── STICKY FOOTER (UPLOAD BUTTON) ─── */}
      <div className="fixed bottom-0 left-0 right-0 lg:left-72 bg-white border-t border-slate-200 p-4 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] z-30 flex items-center justify-between">
        <div className="text-sm text-slate-600 font-medium">
          {Object.keys(pendingFiles).length > 0 ? (
            <span className="text-amber-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              {Object.keys(pendingFiles).length} file(s) selected but not saved.
            </span>
          ) : (
            <span className="text-slate-400">No changes to save.</span>
          )}
        </div>
        <button
          type="button"
          onClick={handleUploadAll}
          disabled={submitting || Object.keys(pendingFiles).length === 0}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 transition-colors shadow-sm"
        >
          {submitting ? (
            <><Loader2 className="w-4 h-4 animate-spin" /> Uploading...</>
          ) : (
            <><Upload className="w-4 h-4" /> Upload Selected Photos</>
          )}
        </button>
      </div>

    </div>
  );
};

export default StudentBulkPhotos;