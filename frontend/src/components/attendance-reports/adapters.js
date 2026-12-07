/**
 * Standalone adapters, HTTP client, and field-mapping utilities
 * for the portable AttendanceReports component.
 *
 * Zero dependencies on any specific backend, auth, routing, or database schema.
 */

export const DEFAULT_FIELD_MAP = {
  // Class & Section options
  classId: 'id',
  className: 'name',
  sectionId: 'id',
  sectionName: 'name',

  // Student dropdown & common student fields
  studentId: 'student_id',
  rollNumber: 'roll_number',
  admissionNumber: 'admission_number',
  firstName: 'first_name',
  lastName: 'last_name',
  studentName: 'student_name',
  classLabel: 'class_name',
  sectionLabel: 'section_name',

  // Daily report summary & rows
  totalStudents: 'total_students',
  presentCount: 'present_count',
  absentCount: 'absent_count',
  leaveCount: 'leave_count',
  lateCount: 'late_count',
  attendancePercentage: 'attendance_percentage',
  dailyClasses: 'classes',
  totalEnrolled: 'total_enrolled',
  isCompleted: 'is_completed',

  // Individual student ledger
  studentObj: 'student',
  summaryObj: 'summary',
  recordsList: 'records',
  totalDays: 'total_days',
  presentSummary: 'present',
  absentSummary: 'absent',
  leaveSummary: 'leave',
  lateSummary: 'late',
  attendanceDate: 'attendance_date',
  status: 'status',
  remarks: 'remarks',
  customRemark: 'custom_remark',
  submittedBy: 'submitted_by',

  // List reports (student-wise, consecutive, frequent, late, low attendance)
  presentDays: 'present_days',
  absentDays: 'absent_days',
  workingDays: 'working_days',
  lateDays: 'late_days',
  latestLateDate: 'latest_late_date',
  fromDate: 'from_date',
  toDate: 'to_date',
  consecutiveDays: 'consecutive_days',
  parentName: 'parent_name',
  fatherName: 'father_name',
  fatherMobile: 'father_mobile',
  parentContact: 'parent_contact',
};

/**
 * Resolve a field from a raw object using fieldMap (supports string key or extractor fn).
 */
export function resolveField(obj, fieldMap, key, fallback = undefined) {
  if (!obj) return fallback;
  const mapping = fieldMap?.[key] ?? DEFAULT_FIELD_MAP[key];
  if (typeof mapping === 'function') {
    const val = mapping(obj);
    return val !== undefined && val !== null ? val : fallback;
  }
  if (typeof mapping === 'string' && obj[mapping] !== undefined && obj[mapping] !== null) {
    return obj[mapping];
  }
  if (obj[key] !== undefined && obj[key] !== null) {
    return obj[key];
  }
  return fallback;
}

export function getFullName(obj, fieldMap) {
  const direct = resolveField(obj, fieldMap, 'studentName', '');
  if (direct) return String(direct).trim();
  const first = resolveField(obj, fieldMap, 'firstName', '');
  const last = resolveField(obj, fieldMap, 'lastName', '');
  return `${first} ${last}`.trim();
}

export function normalizeArray(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.data)) return res.data;
  if (res && Array.isArray(res.items)) return res.items;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

export function normalizeClassItem(raw, fieldMap) {
  return {
    ...raw,
    id: resolveField(raw, fieldMap, 'classId'),
    name: resolveField(raw, fieldMap, 'className', ''),
  };
}

export function normalizeSectionItem(raw, fieldMap) {
  return {
    ...raw,
    id: resolveField(raw, fieldMap, 'sectionId'),
    name: resolveField(raw, fieldMap, 'sectionName', ''),
  };
}

export function normalizeStudentOption(raw, fieldMap) {
  return {
    ...raw,
    student_id: resolveField(raw, fieldMap, 'studentId', raw?.id),
    roll_number: resolveField(raw, fieldMap, 'rollNumber', ''),
    admission_number: resolveField(raw, fieldMap, 'admissionNumber', ''),
    first_name: resolveField(raw, fieldMap, 'firstName', ''),
    last_name: resolveField(raw, fieldMap, 'lastName', ''),
    student_name: getFullName(raw, fieldMap),
  };
}

export function normalizeDailyReport(raw, fieldMap) {
  if (!raw) return null;
  const rawClasses = resolveField(raw, fieldMap, 'dailyClasses', []);
  return {
    ...raw,
    total_students: resolveField(raw, fieldMap, 'totalStudents', 0),
    present_count: resolveField(raw, fieldMap, 'presentCount', 0),
    absent_count: resolveField(raw, fieldMap, 'absentCount', 0),
    leave_count: resolveField(raw, fieldMap, 'leaveCount', 0),
    late_count: resolveField(raw, fieldMap, 'lateCount', 0),
    attendance_percentage: resolveField(raw, fieldMap, 'attendancePercentage', 0),
    classes: (Array.isArray(rawClasses) ? rawClasses : []).map((c) => ({
      ...c,
      class_name: resolveField(c, fieldMap, 'classLabel', ''),
      section_name: resolveField(c, fieldMap, 'sectionLabel', ''),
      total_enrolled: resolveField(c, fieldMap, 'totalEnrolled', 0),
      present_count: resolveField(c, fieldMap, 'presentCount', 0),
      absent_count: resolveField(c, fieldMap, 'absentCount', 0),
      leave_count: resolveField(c, fieldMap, 'leaveCount', 0),
      late_count: resolveField(c, fieldMap, 'lateCount', 0),
      attendance_percentage: resolveField(c, fieldMap, 'attendancePercentage', 0),
      is_completed: Boolean(resolveField(c, fieldMap, 'isCompleted', false)),
    })),
  };
}

export function normalizeStudentIndividualReport(raw, fieldMap) {
  if (!raw) return null;
  const studentRaw = resolveField(raw, fieldMap, 'studentObj', {}) || {};
  const summaryRaw = resolveField(raw, fieldMap, 'summaryObj', {}) || {};
  const recordsRaw = resolveField(raw, fieldMap, 'recordsList', []) || [];

  return {
    ...raw,
    student: {
      ...studentRaw,
      first_name: resolveField(studentRaw, fieldMap, 'firstName', ''),
      last_name: resolveField(studentRaw, fieldMap, 'lastName', ''),
      admission_number: resolveField(studentRaw, fieldMap, 'admissionNumber', ''),
      class_name: resolveField(studentRaw, fieldMap, 'classLabel', ''),
      section_name: resolveField(studentRaw, fieldMap, 'sectionLabel', ''),
      roll_number: resolveField(studentRaw, fieldMap, 'rollNumber', ''),
    },
    summary: {
      ...summaryRaw,
      total_days: resolveField(summaryRaw, fieldMap, 'totalDays', 0),
      present: resolveField(summaryRaw, fieldMap, 'presentSummary', 0),
      absent: resolveField(summaryRaw, fieldMap, 'absentSummary', 0),
      leave: resolveField(summaryRaw, fieldMap, 'leaveSummary', 0),
      late: resolveField(summaryRaw, fieldMap, 'lateSummary', 0),
      attendance_percentage: resolveField(summaryRaw, fieldMap, 'attendancePercentage', 0),
    },
    records: (Array.isArray(recordsRaw) ? recordsRaw : []).map((r) => ({
      ...r,
      attendance_date: resolveField(r, fieldMap, 'attendanceDate', ''),
      status: resolveField(r, fieldMap, 'status', ''),
      remarks: resolveField(r, fieldMap, 'remarks', ''),
      custom_remark: resolveField(r, fieldMap, 'customRemark', ''),
      submitted_by: resolveField(r, fieldMap, 'submittedBy', ''),
    })),
  };
}

export function normalizeReportRow(raw, fieldMap) {
  const fullName = getFullName(raw, fieldMap);
  const first = resolveField(raw, fieldMap, 'firstName', '');
  const last = resolveField(raw, fieldMap, 'lastName', '');
  const splitParts = fullName ? fullName.split(' ') : [];

  return {
    ...raw,
    student_id: resolveField(raw, fieldMap, 'studentId', raw?.id),
    roll_number: resolveField(raw, fieldMap, 'rollNumber', ''),
    admission_number: resolveField(raw, fieldMap, 'admissionNumber', ''),
    first_name: first || splitParts[0] || '',
    last_name: last || splitParts.slice(1).join(' ') || '',
    student_name: fullName,
    class_name: resolveField(raw, fieldMap, 'classLabel', ''),
    section_name: resolveField(raw, fieldMap, 'sectionLabel', ''),
    present_days: resolveField(raw, fieldMap, 'presentDays', 0),
    absent_days: resolveField(raw, fieldMap, 'absentDays', 0),
    working_days: resolveField(raw, fieldMap, 'workingDays', 0),
    late_days: resolveField(raw, fieldMap, 'lateDays', 0),
    latest_late_date: resolveField(raw, fieldMap, 'latestLateDate', ''),
    from_date: resolveField(raw, fieldMap, 'fromDate', ''),
    to_date: resolveField(raw, fieldMap, 'toDate', ''),
    consecutive_days: resolveField(raw, fieldMap, 'consecutiveDays', 0),
    attendance_percentage: resolveField(raw, fieldMap, 'attendancePercentage', 0),
    parent_name: resolveField(raw, fieldMap, 'parentName', ''),
    father_name: resolveField(raw, fieldMap, 'fatherName', ''),
    father_mobile: resolveField(raw, fieldMap, 'fatherMobile', ''),
    parent_contact: resolveField(raw, fieldMap, 'parentContact', ''),
  };
}

/**
 * Build a lightweight HTTP client from `endpoints` + `requestConfig`.
 */
export function createHttpClient(endpoints = {}, requestConfig = {}) {
  const {
    baseUrl = '',
    headers = {},
    fetchImpl = typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null,
    responseParser,
  } = requestConfig;

  const buildUrl = (endpointDef, params = {}) => {
    const rawTarget = typeof endpointDef === 'function' ? endpointDef(params) : endpointDef;
    if (!rawTarget) return null;

    const isAbsolute = /^https?:\/\//i.test(rawTarget);
    const normalizedBase = baseUrl ? baseUrl.replace(/\/+$/, '') : '';
    const normalizedPath = rawTarget.startsWith('/') || isAbsolute ? rawTarget : `/${rawTarget}`;
    const fullPath = isAbsolute ? rawTarget : `${normalizedBase}${normalizedPath}`;

    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        searchParams.append(k, String(v));
      }
    });
    const qs = searchParams.toString();
    if (!qs) return fullPath;
    return fullPath.includes('?') ? `${fullPath}&${qs}` : `${fullPath}?${qs}`;
  };

  const request = async (endpointKey, params = {}) => {
    const endpointDef = endpoints[endpointKey];
    if (!endpointDef) {
      throw new Error(`Missing endpoint configuration for "${endpointKey}"`);
    }
    if (!fetchImpl) {
      throw new Error('No fetch implementation available.');
    }

    const url = buildUrl(endpointDef, params);
    const resolvedHeaders = typeof headers === 'function' ? await headers() : headers;
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...resolvedHeaders,
      },
    });

    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const errBody = await res.json();
        msg = errBody?.error || errBody?.message || msg;
      } catch {
        // ignore JSON parse error on error response
      }
      throw new Error(msg);
    }

    const json = await res.json();
    return responseParser ? responseParser(json, endpointKey) : json;
  };

  return { request, hasEndpoint: (key) => Boolean(endpoints[key]) };
}
