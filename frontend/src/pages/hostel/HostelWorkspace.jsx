import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Check, Edit3, RefreshCw, X } from 'lucide-react';
import { api } from '../../api/client';
import {
  btnPrimary,
  btnSecondary,
  cardCls,
  EmptyState,
  Field,
  inputCls,
  PageHeader,
  StatusBadge,
} from '../inventory/_shared';
import { HOSTEL_SECTIONS } from './hostelConfig';
import {
  HostelAllocationsView,
  HostelGatePassesView,
  HostelMessView,
  HostelRollCallView,
  HostelVisitorsView,
} from './HostelSpecializedViews';

const normaliseValue = (value, type) => {
  if (value === null || value === undefined) return '';
  let result = String(value);
  if (type === 'datetime-local') result = result.replace(' ', 'T').slice(0, 16);
  if (type === 'date') result = result.slice(0, 10);
  return result;
};

const makePayload = (fields, values) => Object.fromEntries(fields.map((field) => {
  const raw = values[field.name];
  if (raw === '' || raw === undefined) return [field.name, null];
  if (field.type === 'number') return [field.name, Number(raw)];
  if (field.type === 'datetime-local') return [field.name, raw.replace('T', ' ')];
  return [field.name, raw];
}));

const mapStudentOptions = (students) => students.map((row) => ({
  ...row,
  full_name: row.student_name || row.admission_no || `Student ${row.id}`,
}));

const labelsForOptions = (field, options) => {
  const rows = options[field.source] || [];
  if (field.source === 'beds' && field.name === 'bed_id') {
    return rows.filter((row) => row.status === 'available');
  }
  return rows;
};

export default function HostelWorkspace() {
  const navigate = useNavigate();
  const { section } = useParams();
  const config = HOSTEL_SECTIONS[section];
  const [records, setRecords] = useState([]);
  const [options, setOptions] = useState({});
  const [values, setValues] = useState({});
  const [studentSearch, setStudentSearch] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const resourcePath = config?.resource;
  const optionSources = useMemo(
    () => (config?.customView ? [] : [...new Set((config?.fields || []).map((field) => field.source).filter(Boolean))]),
    [config]
  );

  const load = useCallback(async () => {
    if (!config || config.customView) return;
    setLoading(true);
    setError('');
    try {
      const results = await Promise.all([
        api.get(`/hostel/resources/${resourcePath}`),
        ...optionSources.map((source) => (source === 'students'
          ? api.get('/hostel/students')
          : api.get(`/hostel/resources/${source}`))),
      ]);
      setRecords(results[0].records || []);
      const nextOptions = {};
      optionSources.forEach((source, index) => {
        const response = results[index + 1];
        const rows = source === 'students' ? (response.students || []) : (response.records || []);
        nextOptions[source] = source === 'students' ? mapStudentOptions(rows) : rows;
      });
      setOptions(nextOptions);
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to load Hostel records.');
    } finally {
      setLoading(false);
    }
  }, [config, optionSources, resourcePath]);

  useEffect(() => {
    setValues({});
    setEditing(null);
    setStudentSearch('');
    setStudentQuery('');
    setError('');
    setNotice('');
    load();
  }, [load, section]);

  useEffect(() => {
    const timer = setTimeout(() => setStudentQuery(studentSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [studentSearch]);

  useEffect(() => {
    if (!optionSources.includes('students')) return undefined;
    let active = true;
    api.get(`/hostel/students?search=${encodeURIComponent(studentQuery)}`)
      .then((response) => {
        if (active) setOptions((prev) => ({ ...prev, students: mapStudentOptions(response.students || []) }));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [optionSources, studentQuery]);

  if (!config) {
    return (
      <div className="p-6">
        <PageHeader title="Hostel section not found" onBack="/hostel" />
        <button type="button" onClick={() => navigate('/hostel')} className={`${btnSecondary} mt-4`}>
          Return to Hostel overview
        </button>
      </div>
    );
  }

  // Render specialized interactive workflow views when configured
  if (config.customView) {
    const viewProps = { onError: setError, onNotice: setNotice };
    return (
      <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
        <PageHeader
          badge="Hostel & Mess Management"
          title={config.title}
          subtitle="Scoped strictly to the active campus and academic year."
          onBack="/hostel"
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
        {config.customView === 'allocations' && <HostelAllocationsView {...viewProps} />}
        {config.customView === 'roll-call' && <HostelRollCallView {...viewProps} />}
        {config.customView === 'mess' && <HostelMessView {...viewProps} />}
        {config.customView === 'gate-passes' && <HostelGatePassesView {...viewProps} />}
        {config.customView === 'visitors' && <HostelVisitorsView {...viewProps} />}
      </div>
    );
  }

  const resetForm = () => {
    setValues({});
    setEditing(null);
    setStudentSearch('');
    setError('');
  };

  const canEdit = !['attendance', 'collections'].includes(section);
  const tableFields = config.tableFields || config.fields;
  const formFields = section === 'complaints' && !editing
    ? config.fields.filter((field) => field.name !== 'status' && field.name !== 'resolution')
    : config.fields;

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = makePayload(formFields, values);
      if (section === 'attendance') {
        await api.post('/hostel/attendance/movement', payload);
      } else if (section === 'collections') {
        await api.post('/hostel/collections', payload);
      } else if (editing) {
        await api.put(`/hostel/resources/${resourcePath}/${editing.id}`, payload);
      } else {
        await api.post(`/hostel/resources/${resourcePath}`, payload);
      }
      setNotice(editing ? 'Record updated.' : 'Record saved.');
      resetForm();
      await load();
    } catch (err) {
      setError(err?.data?.message || err?.message || 'Unable to save Hostel record.');
    } finally {
      setSaving(false);
    }
  };

  const beginEdit = (record) => {
    setEditing(record);
    if (record.student_id) setStudentSearch(String(record.student_id));
    setValues(Object.fromEntries(config.fields.map((field) => [field.name, normaliseValue(record[field.name], field.type)])));
    setError('');
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="p-5 md:p-6 max-w-7xl mx-auto space-y-5">
      <PageHeader
        badge="Hostel & Mess Management"
        title={config.title}
        subtitle="Records are filtered by the selected branch and academic year."
        onBack="/hostel"
        actions={
          <button type="button" onClick={load} className={btnSecondary}>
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

      <section className={`${cardCls} p-4`}>
        <h2 className="font-bold text-slate-900 mb-3">
          {editing ? `Edit ${config.title.toLowerCase()}` : `Add ${config.title.toLowerCase()}`}
        </h2>
        <form onSubmit={submit} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {formFields.map((field) => (
            <Field key={field.name} label={field.label} required={field.required}>
              {field.type === 'select' ? (
                <div className="space-y-2">
                  {field.source === 'students' && (
                    <input
                      type="search"
                      value={studentSearch}
                      onChange={(event) => setStudentSearch(event.target.value)}
                      placeholder="Search by name, admission no. or student ID"
                      className={inputCls}
                      aria-label="Search students"
                    />
                  )}
                  <select
                    required={field.required}
                    value={values[field.name] ?? ''}
                    onChange={(event) => setValues((prev) => ({ ...prev, [field.name]: event.target.value }))}
                    className={inputCls}
                  >
                    <option value="">Select {field.label.toLowerCase()}</option>
                    {(field.options || labelsForOptions(field, options)).map((option) => {
                      if (typeof option === 'string') {
                        return <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>;
                      }
                      const value = option[field.valueKey || 'id'];
                      const label = option[field.labelKey || 'name'] || `${field.label} ${value}`;
                      return (
                        <option key={value} value={value}>
                          {label}
                          {option.admission_no ? ` · ${option.admission_no}` : ''}
                          {option.room_number && field.labelKey !== 'room_number' ? ` · Rm ${option.room_number}` : ''}
                          {option.student_name && field.source === 'fees' ? ` · ${option.student_name} (Bal ₹${option.balance})` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : (
                <input
                  type={field.type}
                  required={field.required}
                  placeholder={field.placeholder}
                  min={field.type === 'number' ? (field.name === 'capacity' ? '1' : '0') : undefined}
                  step={field.step}
                  value={values[field.name] ?? ''}
                  onChange={(event) => setValues((prev) => ({ ...prev, [field.name]: event.target.value }))}
                  className={inputCls}
                />
              )}
            </Field>
          ))}
          <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-2 pt-1">
            <button type="submit" disabled={saving} className={btnPrimary}>
              <Check className="w-4 h-4" />
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Save record'}
            </button>
            {editing && (
              <button type="button" onClick={resetForm} className={btnSecondary}>
                <X className="w-4 h-4" />
                Cancel edit
              </button>
            )}
          </div>
        </form>
      </section>

      <section className={`${cardCls} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-slate-100 flex justify-between items-center">
          <h2 className="font-bold text-slate-900">Records</h2>
          <span className="text-xs text-slate-500">{records.length} shown</span>
        </div>
        {loading ? (
          <div className="p-12 text-center text-slate-500">
            <RefreshCw className="w-5 h-5 animate-spin inline mr-2" />
            Loading records…
          </div>
        ) : records.length === 0 ? (
          <EmptyState message="No Hostel records found for this scope." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  {tableFields.map((field) => (
                    <th key={field.name} className="px-4 py-3">{field.label}</th>
                  ))}
                  {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((record) => (
                  <tr key={record.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{record.id}</td>
                    {tableFields.map((field) => (
                      <td key={field.name} className="px-4 py-3 text-slate-700 text-xs">
                        {field.name === 'status' ? (
                          <StatusBadge status={record[field.name]} />
                        ) : record[field.name] === null || record[field.name] === undefined || record[field.name] === '' ? (
                          '—'
                        ) : typeof record[field.name] === 'object' ? (
                          String(record[field.name]).slice(0, 16)
                        ) : (
                          String(record[field.name])
                        )}
                      </td>
                    ))}
                    {canEdit && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => beginEdit(record)}
                          className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                          title="Edit"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
