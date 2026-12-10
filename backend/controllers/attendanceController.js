import { query } from '../config/database.js';
import { ensureTimingClassColumn } from './attendanceTimingsController.js';

// ─────────────────────────────────────────────────────────────────────────────
// POST /attendance/bulk-save
// Body: { branch_id, academic_year_id, class_id, section_id,
//         attendance_date, session, timing_id, records:[{student_id,status}] }
// ─────────────────────────────────────────────────────────────────────────────
export const bulkSaveAttendance = async (req, res, next) => {
  try {
    const {
      branch_id,
      academic_year_id,
      class_id,
      section_id,
      attendance_date,
      session,
      timing_id,
      records,
    } = req.body;

    // Validate required top-level fields
    if (
      !branch_id ||
      !academic_year_id ||
      !class_id ||
      !section_id ||
      !attendance_date ||
      !session
    ) {
      return res.status(400).json({
        message:
          'branch_id, academic_year_id, class_id, section_id, attendance_date and session are required.',
      });
    }

    if (!Array.isArray(records) || records.length === 0) {
      return res
        .status(400)
        .json({ message: 'records array must be non-empty.' });
    }

    const marked_by = req.user.id;
    let saved = 0;

    for (const rec of records) {
      const { student_id, status } = rec;
      if (!student_id || !status) continue;

      await query(
        `INSERT INTO student_attendance
           (student_id, branch_id, academic_year_id, class_id, section_id,
            attendance_date, session, status, marked_by, timing_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           status     = VALUES(status),
           marked_by  = VALUES(marked_by),
           timing_id  = VALUES(timing_id),
           updated_at = NOW()`,
        [
          student_id,
          branch_id,
          academic_year_id,
          class_id,
          section_id,
          attendance_date,
          session,
          status,
          marked_by,
          timing_id || null,
        ]
      );
      saved++;
    }

    return res.json({
      message: 'Attendance saved successfully.',
      saved,
      date: attendance_date,
      session,
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance
// Query: branch_id, academic_year_id, class_id, section_id,
//        date_from, date_to, session  (all optional)
// ─────────────────────────────────────────────────────────────────────────────
export const getAttendance = async (req, res, next) => {
  try {
    const {
      branch_id,
      academic_year_id,
      class_id,
      section_id,
      date_from,
      date_to,
      session,
    } = req.query;

    let sql = `
      SELECT
        sa.id,
        sa.student_id,
        s.name           AS student_name,
        s.roll_no,
        sa.attendance_date,
        sa.session,
        sa.status,
        u.name           AS marked_by_name,
        at.timing_name
      FROM student_attendance sa
      JOIN students s           ON sa.student_id       = s.id
      LEFT JOIN users u         ON sa.marked_by        = u.id
      LEFT JOIN attendance_timings at ON sa.timing_id  = at.id
      WHERE 1=1
    `;
    const params = [];

    // Branch scoping
    if (req.user.role !== 'super_admin' && req.user.branch_id) {
      sql += ' AND sa.branch_id = ?';
      params.push(req.user.branch_id);
    } else if (branch_id) {
      sql += ' AND sa.branch_id = ?';
      params.push(branch_id);
    }

    if (academic_year_id) {
      sql += ' AND sa.academic_year_id = ?';
      params.push(academic_year_id);
    }
    if (class_id) {
      sql += ' AND sa.class_id = ?';
      params.push(class_id);
    }
    if (section_id) {
      sql += ' AND sa.section_id = ?';
      params.push(section_id);
    }
    if (date_from) {
      sql += ' AND sa.attendance_date >= ?';
      params.push(date_from);
    }
    if (date_to) {
      sql += ' AND sa.attendance_date <= ?';
      params.push(date_to);
    }
    if (session) {
      sql += ' AND sa.session = ?';
      params.push(session);
    }

    sql += ' ORDER BY sa.attendance_date DESC, s.roll_no ASC';

    const rows = await query(sql, params);
    return res.json(rows);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance/monthly-report
// Query: branch_id, academic_year_id, class_id, section_id, year, month
// ─────────────────────────────────────────────────────────────────────────────
export const getMonthlyReport = async (req, res, next) => {
  try {
    const { branch_id, academic_year_id, class_id, section_id, year, month } =
      req.query;

    if (!class_id || !section_id || !year || !month) {
      return res
        .status(400)
        .json({ message: 'class_id, section_id, year and month are required.' });
    }

    const yr = parseInt(year, 10);
    const mo = parseInt(month, 10);

    // All students in this class+section
    let studentSql = `
      SELECT id AS student_id, name AS student_name, roll_no
      FROM students
      WHERE class_id = ? AND section_id = ?
    `;
    const studentParams = [class_id, section_id];

    if (branch_id) {
      studentSql += ' AND branch_id = ?';
      studentParams.push(branch_id);
    }
    if (academic_year_id) {
      studentSql += ' AND academic_year_id = ?';
      studentParams.push(academic_year_id);
    }
    studentSql += ' ORDER BY roll_no ASC';

    const students = await query(studentSql, studentParams);

    // Total school days (distinct dates with any attendance for this class+section in month)
    let daysSql = `
      SELECT COUNT(DISTINCT attendance_date) AS total_days
      FROM student_attendance
      WHERE class_id = ? AND section_id = ?
        AND YEAR(attendance_date) = ? AND MONTH(attendance_date) = ?
    `;
    const daysParams = [class_id, section_id, yr, mo];

    if (branch_id) {
      daysSql += ' AND branch_id = ?';
      daysParams.push(branch_id);
    }
    if (academic_year_id) {
      daysSql += ' AND academic_year_id = ?';
      daysParams.push(academic_year_id);
    }

    const daysResult = await query(daysSql, daysParams);
    const total_days = daysResult[0]?.total_days ?? 0;

    // Per-student counts for the month
    let countSql = `
      SELECT
        student_id,
        SUM(status = 'present') AS present,
        SUM(status = 'absent')  AS absent,
        SUM(status = 'late')    AS late
      FROM student_attendance
      WHERE class_id = ? AND section_id = ?
        AND YEAR(attendance_date) = ? AND MONTH(attendance_date) = ?
    `;
    const countParams = [class_id, section_id, yr, mo];

    if (branch_id) {
      countSql += ' AND branch_id = ?';
      countParams.push(branch_id);
    }
    if (academic_year_id) {
      countSql += ' AND academic_year_id = ?';
      countParams.push(academic_year_id);
    }
    countSql += ' GROUP BY student_id';

    const counts = await query(countSql, countParams);
    const countMap = {};
    for (const row of counts) {
      countMap[row.student_id] = row;
    }

    // Build report rows
    let total_present = 0;
    let total_absent = 0;
    let total_late = 0;

    const data = students.map((st) => {
      const c = countMap[st.student_id] || { present: 0, absent: 0, late: 0 };
      const present = Number(c.present) || 0;
      const absent = Number(c.absent) || 0;
      const late = Number(c.late) || 0;
      const percentage =
        total_days > 0
          ? Math.round(((present + late) / total_days) * 1000) / 10
          : 0;

      total_present += present;
      total_absent += absent;
      total_late += late;

      return {
        student_id: st.student_id,
        student_name: st.student_name,
        roll_no: st.roll_no,
        present,
        absent,
        late,
        total_days,
        percentage,
      };
    });

    return res.json({
      data,
      summary: { total_present, total_absent, total_late, total_days },
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance/session-detect
// Query: branch_id, academic_year_id
// ─────────────────────────────────────────────────────────────────────────────
export const detectSession = async (req, res, next) => {
  try {
    const { branch_id, academic_year_id, class_id } = req.query;

    if (!branch_id || !academic_year_id) {
      return res
        .status(400)
        .json({ message: 'branch_id and academic_year_id are required.' });
    }

    await ensureTimingClassColumn();

    // Prefer class-specific active timing (via junction table or legacy class_id), fall back to branch-wide default
    let rows = [];
    if (class_id) {
      const targetCid = Number(class_id);
      rows = await query(
        `SELECT at.* FROM attendance_timings at
         LEFT JOIN attendance_timing_classes atc ON atc.timing_id = at.id AND atc.class_id = ?
         WHERE at.branch_id = ? AND at.academic_year_id = ? AND at.is_active = 1
           AND (atc.class_id IS NOT NULL OR at.class_id = ?)
         ORDER BY at.updated_at DESC, at.id DESC
         LIMIT 1`,
        [targetCid, branch_id, academic_year_id, targetCid]
      );
    }
    if (rows.length === 0) {
      rows = await query(
        `SELECT at.* FROM attendance_timings at
         WHERE at.branch_id = ? AND at.academic_year_id = ? AND at.class_id IS NULL AND at.is_active = 1
           AND NOT EXISTS (
             SELECT 1 FROM attendance_timing_classes atc WHERE atc.timing_id = at.id
           )
         ORDER BY at.updated_at DESC, at.id DESC
         LIMIT 1`,
        [branch_id, academic_year_id]
      );
    }

    if (rows.length === 0) {
      return res.json({ timing: null, suggested_session: 'session1' });
    }

    const timing = rows[0];

    // Compare current local time against session windows
    const now = new Date();
    const hhmm = (t) => {
      // t may be a TIME string "HH:MM:SS" or a number of seconds
      if (typeof t === 'string') {
        const [h, m] = t.split(':').map(Number);
        return h * 60 + m;
      }
      return Math.floor(t / 60); // seconds → minutes
    };

    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const s1Start = hhmm(timing.session1_start);
    const s1End = hhmm(timing.session1_end);

    let suggested_session = 'session1';

    if (
      timing.session2_enabled &&
      timing.session2_start &&
      timing.session2_end
    ) {
      const s2Start = hhmm(timing.session2_start);
      const s2End = hhmm(timing.session2_end);

      if (nowMinutes >= s2Start && nowMinutes <= s2End) {
        suggested_session = 'session2';
      } else if (nowMinutes >= s1Start && nowMinutes <= s1End) {
        suggested_session = 'session1';
      } else if (nowMinutes > s1End && nowMinutes < s2Start) {
        // Between sessions — suggest session2 (upcoming)
        suggested_session = 'session2';
      } else if (nowMinutes > s2End) {
        // After session2 — still report session2
        suggested_session = 'session2';
      }
    }

    return res.json({ timing, suggested_session });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance/check
// Query: branch_id, academic_year_id, class_id, section_id,
//        attendance_date, session
// ─────────────────────────────────────────────────────────────────────────────
export const checkAttendance = async (req, res, next) => {
  try {
    const {
      branch_id,
      academic_year_id,
      class_id,
      section_id,
      attendance_date,
      session,
    } = req.query;

    if (!class_id || !section_id || !attendance_date || !session) {
      return res.status(400).json({
        message:
          'class_id, section_id, attendance_date and session are required.',
      });
    }

    let sql = `
      SELECT student_id, status
      FROM student_attendance
      WHERE class_id = ? AND section_id = ?
        AND attendance_date = ? AND session = ?
    `;
    const params = [class_id, section_id, attendance_date, session];

    if (branch_id) {
      sql += ' AND branch_id = ?';
      params.push(branch_id);
    }
    if (academic_year_id) {
      sql += ' AND academic_year_id = ?';
      params.push(academic_year_id);
    }

    const records = await query(sql, params);

    return res.json({
      marked: records.length > 0,
      records,
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Helper: Build common enrollment/attendance scope filters
// ─────────────────────────────────────────────────────────────────────────────
const appendScopeFilters = (alias, { branch_id, academic_year_id, class_id, section_id, section_name }, secAlias = 'sec') => {
  let clause = '';
  const params = [];
  if (branch_id && branch_id !== 'all') {
    clause += ` AND ${alias}.branch_id = ?`;
    params.push(branch_id);
  }
  if (academic_year_id && academic_year_id !== 'all') {
    clause += ` AND ${alias}.academic_year_id = ?`;
    params.push(academic_year_id);
  }
  if (class_id) {
    clause += ` AND ${alias}.class_id = ?`;
    params.push(class_id);
  }
  if (section_id) {
    clause += ` AND ${alias}.section_id = ?`;
    params.push(section_id);
  } else if (section_name) {
    clause += ` AND ${secAlias}.name = ?`;
    params.push(section_name);
  }
  return { clause, params };
};

const formatStatusLabel = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'present') return 'Present';
  if (s === 'absent') return 'Absent';
  if (s === 'leave') return 'Leave';
  if (s === 'late') return 'Late';
  return status || '';
};

const splitStudentName = (fullName) => {
  const parts = String(fullName || '').trim().split(/\s+/);
  return {
    first_name: parts[0] || '',
    last_name: parts.slice(1).join(' ') || '',
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance/reports/daily
// ─────────────────────────────────────────────────────────────────────────────
export const getDailyReport = async (req, res, next) => {
  try {
    const { branch_id, academic_year_id, class_id, section_id, date } = req.query;
    const targetDate = date || new Date().toISOString().split('T')[0];

    const scope = appendScopeFilters('se', {
      branch_id,
      academic_year_id,
      class_id,
      section_id,
    });

    const sql = `
      SELECT
        c.id AS class_id,
        c.name AS class_name,
        sec.id AS section_id,
        sec.name AS section_name,
        COUNT(DISTINCT se.student_id) AS total_enrolled,
        COUNT(DISTINCT CASE WHEN LOWER(sa.status) = 'present' THEN sa.student_id END) AS present_count,
        COUNT(DISTINCT CASE WHEN LOWER(sa.status) = 'absent' THEN sa.student_id END) AS absent_count,
        COUNT(DISTINCT CASE WHEN LOWER(sa.status) = 'leave' THEN sa.student_id END) AS leave_count,
        COUNT(DISTINCT CASE WHEN LOWER(sa.status) = 'late' THEN sa.student_id END) AS late_count,
        COUNT(DISTINCT sa.id) AS marked_records
      FROM student_enrollments se
      JOIN classes c ON se.class_id = c.id
      JOIN branch_class_sections sec ON se.section_id = sec.id
      LEFT JOIN student_attendance sa
        ON sa.student_id = se.student_id
        AND sa.branch_id = se.branch_id
        AND sa.academic_year_id = se.academic_year_id
        AND sa.class_id = se.class_id
        AND sa.section_id = se.section_id
        AND sa.attendance_date = ?
      WHERE se.enrollment_status = 'current'
      ${scope.clause}
      GROUP BY c.id, c.name, sec.id, sec.name
      ORDER BY c.name ASC, sec.name ASC
    `;

    const rows = await query(sql, [targetDate, ...scope.params]);

    let total_students = 0;
    let present_count = 0;
    let absent_count = 0;
    let leave_count = 0;
    let late_count = 0;

    const classes = rows.map((r) => {
      const enrolled = Number(r.total_enrolled) || 0;
      const present = Number(r.present_count) || 0;
      const absent = Number(r.absent_count) || 0;
      const leave = Number(r.leave_count) || 0;
      const late = Number(r.late_count) || 0;

      const pct = enrolled > 0 ? Math.round(((present + late) / enrolled) * 1000) / 10 : 0;

      total_students += enrolled;
      present_count += present;
      absent_count += absent;
      leave_count += leave;
      late_count += late;

      return {
        class_id: r.class_id,
        section_id: r.section_id,
        class_name: r.class_name,
        section_name: r.section_name,
        total_enrolled: enrolled,
        present_count: present,
        absent_count: absent,
        leave_count: leave,
        late_count: late,
        attendance_percentage: pct,
        is_completed: Number(r.marked_records) > 0,
      };
    });

    const attendance_percentage =
      total_students > 0 ? Math.round(((present_count + late_count) / total_students) * 1000) / 10 : 0;

    return res.json({
      date: targetDate,
      class_id: class_id || null,
      section_id: section_id || null,
      total_students,
      present_count,
      absent_count,
      leave_count,
      late_count,
      attendance_percentage,
      classes,
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance/reports/student-individual
// ─────────────────────────────────────────────────────────────────────────────
export const getStudentIndividualReport = async (req, res, next) => {
  try {
    const { branch_id, academic_year_id, student_id, date_from, date_to } = req.query;
    if (!student_id) {
      return res.status(400).json({ message: 'student_id is required.' });
    }

    let stuSql = `
      SELECT
        s.id AS student_id,
        s.student_name,
        s.admission_no AS admission_number,
        se.roll_no AS roll_number,
        c.name AS class_name,
        sec.name AS section_name
      FROM students s
      LEFT JOIN student_enrollments se ON se.student_id = s.id AND se.enrollment_status = 'current'
      LEFT JOIN classes c ON se.class_id = c.id
      LEFT JOIN branch_class_sections sec ON se.section_id = sec.id
      WHERE s.id = ?
    `;
    const stuParams = [student_id];
    if (branch_id && branch_id !== 'all') {
      stuSql += ' AND se.branch_id = ?';
      stuParams.push(branch_id);
    }
    if (academic_year_id && academic_year_id !== 'all') {
      stuSql += ' AND se.academic_year_id = ?';
      stuParams.push(academic_year_id);
    }
    stuSql += ' LIMIT 1';

    const stuRows = await query(stuSql, stuParams);
    const stu = stuRows[0] || {
      student_id,
      student_name: '',
      admission_number: '',
      roll_number: '',
      class_name: '',
      section_name: '',
    };
    const { first_name, last_name } = splitStudentName(stu.student_name);

    let recSql = `
      SELECT
        DATE_FORMAT(sa.attendance_date, '%Y-%m-%d') AS attendance_date,
        sa.status,
        sa.session,
        u.name AS submitted_by
      FROM student_attendance sa
      LEFT JOIN users u ON sa.marked_by = u.id
      WHERE sa.student_id = ?
    `;
    const recParams = [student_id];
    if (branch_id && branch_id !== 'all') {
      recSql += ' AND sa.branch_id = ?';
      recParams.push(branch_id);
    }
    if (academic_year_id && academic_year_id !== 'all') {
      recSql += ' AND sa.academic_year_id = ?';
      recParams.push(academic_year_id);
    }
    if (date_from) {
      recSql += ' AND sa.attendance_date >= ?';
      recParams.push(date_from);
    }
    if (date_to) {
      recSql += ' AND sa.attendance_date <= ?';
      recParams.push(date_to);
    }
    recSql += ' ORDER BY sa.attendance_date DESC';

    const rawRecords = await query(recSql, recParams);
    let present = 0;
    let absent = 0;
    let leave = 0;
    let late = 0;

    const records = rawRecords.map((r) => {
      const st = String(r.status || '').toLowerCase();
      if (st === 'present') present++;
      else if (st === 'absent') absent++;
      else if (st === 'leave') leave++;
      else if (st === 'late') late++;
      return {
        attendance_date: r.attendance_date,
        status: formatStatusLabel(r.status),
        remarks: r.session ? `${r.session} session` : '-',
        submitted_by: r.submitted_by || 'Staff',
      };
    });

    const total_days = records.length;
    const attendance_percentage =
      total_days > 0 ? Math.round(((present + late) / total_days) * 1000) / 10 : 0;

    return res.json({
      student: { ...stu, first_name, last_name },
      summary: { total_days, present, absent, leave, late, attendance_percentage },
      records,
    });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance/reports/student-wise
// ─────────────────────────────────────────────────────────────────────────────
export const getStudentWiseReport = async (req, res, next) => {
  try {
    const { branch_id, academic_year_id, class_id, section_id, section_name, date_from, date_to } = req.query;
    const scope = appendScopeFilters('se', { branch_id, academic_year_id, class_id, section_id, section_name });

    let dateClause = '';
    const dateParams = [];
    if (date_from) {
      dateClause += ' AND sa.attendance_date >= ?';
      dateParams.push(date_from);
    }
    if (date_to) {
      dateClause += ' AND sa.attendance_date <= ?';
      dateParams.push(date_to);
    }

    const sql = `
      SELECT
        s.id AS student_id,
        s.student_name,
        s.admission_no AS admission_number,
        se.roll_no AS roll_number,
        c.name AS class_name,
        sec.name AS section_name,
        COUNT(DISTINCT sa.attendance_date) AS working_days,
        SUM(CASE WHEN LOWER(sa.status) = 'present' THEN 1 ELSE 0 END) AS present_days,
        SUM(CASE WHEN LOWER(sa.status) = 'absent' THEN 1 ELSE 0 END) AS absent_days,
        SUM(CASE WHEN LOWER(sa.status) = 'leave' THEN 1 ELSE 0 END) AS leave_days,
        SUM(CASE WHEN LOWER(sa.status) = 'late' THEN 1 ELSE 0 END) AS late_days
      FROM student_enrollments se
      JOIN students s ON se.student_id = s.id
      JOIN classes c ON se.class_id = c.id
      JOIN branch_class_sections sec ON se.section_id = sec.id
      LEFT JOIN student_attendance sa
        ON sa.student_id = se.student_id
        ${dateClause}
      WHERE se.enrollment_status = 'current'
      ${scope.clause}
      GROUP BY s.id, s.student_name, s.admission_no, se.roll_no, c.name, sec.name
      ORDER BY c.name ASC, sec.name ASC, se.roll_no ASC, s.student_name ASC
    `;

    const rows = await query(sql, [...dateParams, ...scope.params]);
    const result = rows.map((r) => {
      const working = Number(r.working_days) || 0;
      const present = Number(r.present_days) || 0;
      const absent = Number(r.absent_days) || 0;
      const late = Number(r.late_days) || 0;
      const totalMarked = present + absent + (Number(r.leave_days) || 0) + late;
      const pct = totalMarked > 0 ? Math.round(((present + late) / totalMarked) * 1000) / 10 : 0;
      const { first_name, last_name } = splitStudentName(r.student_name);
      return {
        ...r,
        first_name,
        last_name,
        working_days: working,
        present_days: present,
        absent_days: absent,
        attendance_percentage: pct,
      };
    });

    return res.json(result);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Helper: Compute consecutive status streaks in JS
// ─────────────────────────────────────────────────────────────────────────────
const fetchConsecutiveReport = async (req, res, next, targetStatus, defaultMinDays) => {
  try {
    const { branch_id, academic_year_id, class_id, section_id, section_name, min_days } = req.query;
    const minDays = Math.max(1, parseInt(min_days || defaultMinDays, 10) || defaultMinDays);
    const scope = appendScopeFilters('se', { branch_id, academic_year_id, class_id, section_id, section_name });

    const sql = `
      SELECT
        s.id AS student_id,
        s.student_name,
        s.admission_no AS admission_number,
        se.roll_no AS roll_number,
        c.name AS class_name,
        sec.name AS section_name,
        DATE_FORMAT(sa.attendance_date, '%Y-%m-%d') AS attendance_date,
        LOWER(sa.status) AS status
      FROM student_attendance sa
      JOIN student_enrollments se ON se.student_id = sa.student_id AND se.enrollment_status = 'current'
      JOIN students s ON se.student_id = s.id
      JOIN classes c ON se.class_id = c.id
      JOIN branch_class_sections sec ON se.section_id = sec.id
      WHERE 1=1
      ${scope.clause}
      ORDER BY sa.student_id ASC, sa.attendance_date ASC
    `;

    const rows = await query(sql, scope.params);
    const byStudent = new Map();

    for (const r of rows) {
      if (!byStudent.has(r.student_id)) {
        byStudent.set(r.student_id, { meta: r, days: new Map() });
      }
      const entry = byStudent.get(r.student_id);
      const prev = entry.days.get(r.attendance_date);
      if (!prev || r.status === targetStatus) {
        entry.days.set(r.attendance_date, r.status);
      }
    }

    const flagged = [];
    for (const { meta, days } of byStudent.values()) {
      const sortedDates = Array.from(days.keys()).sort();
      let maxStreak = 0;
      let maxFrom = '';
      let maxTo = '';
      let curStreak = 0;
      let curFrom = '';

      for (const d of sortedDates) {
        if (days.get(d) === targetStatus) {
          if (curStreak === 0) curFrom = d;
          curStreak++;
          if (curStreak >= maxStreak) {
            maxStreak = curStreak;
            maxFrom = curFrom;
            maxTo = d;
          }
        } else {
          curStreak = 0;
          curFrom = '';
        }
      }

      if (maxStreak >= minDays) {
        const { first_name, last_name } = splitStudentName(meta.student_name);
        flagged.push({
          student_id: meta.student_id,
          roll_number: meta.roll_number,
          admission_number: meta.admission_number,
          first_name,
          last_name,
          student_name: meta.student_name,
          class_name: meta.class_name,
          section_name: meta.section_name,
          from_date: maxFrom,
          to_date: maxTo,
          consecutive_days: maxStreak,
        });
      }
    }

    flagged.sort((a, b) => b.consecutive_days - a.consecutive_days);
    return res.json(flagged);
  } catch (err) {
    next(err);
  }
};

export const getConsecutiveAbsentReport = (req, res, next) =>
  fetchConsecutiveReport(req, res, next, 'absent', 3);

export const getConsecutiveLeaveReport = (req, res, next) =>
  fetchConsecutiveReport(req, res, next, 'leave', 2);

export const getConsecutiveLateReport = (req, res, next) =>
  fetchConsecutiveReport(req, res, next, 'late', 2);

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance/reports/frequent-absence
// ─────────────────────────────────────────────────────────────────────────────
export const getFrequentAbsenceReport = async (req, res, next) => {
  try {
    const { branch_id, academic_year_id, class_id, section_id, section_name, date_from, date_to, sort_by } = req.query;
    const scope = appendScopeFilters('se', { branch_id, academic_year_id, class_id, section_id, section_name });

    let dateClause = '';
    const dateParams = [];
    if (date_from) {
      dateClause += ' AND sa.attendance_date >= ?';
      dateParams.push(date_from);
    }
    if (date_to) {
      dateClause += ' AND sa.attendance_date <= ?';
      dateParams.push(date_to);
    }

    const sql = `
      SELECT
        s.id AS student_id,
        s.student_name,
        s.admission_no AS admission_number,
        se.roll_no AS roll_number,
        c.name AS class_name,
        sec.name AS section_name,
        COUNT(DISTINCT sa.attendance_date) AS working_days,
        SUM(CASE WHEN LOWER(sa.status) = 'present' THEN 1 ELSE 0 END) AS present_days,
        SUM(CASE WHEN LOWER(sa.status) = 'absent' THEN 1 ELSE 0 END) AS absent_days,
        SUM(CASE WHEN LOWER(sa.status) = 'late' THEN 1 ELSE 0 END) AS late_days
      FROM student_attendance sa
      JOIN student_enrollments se ON se.student_id = sa.student_id AND se.enrollment_status = 'current'
      JOIN students s ON se.student_id = s.id
      JOIN classes c ON se.class_id = c.id
      JOIN branch_class_sections sec ON se.section_id = sec.id
      WHERE 1=1
      ${dateClause}
      ${scope.clause}
      GROUP BY s.id, s.student_name, s.admission_no, se.roll_no, c.name, sec.name
      HAVING absent_days > 0
    `;

    const rows = await query(sql, [...dateParams, ...scope.params]);
    const formatted = rows.map((r) => {
      const working = Number(r.working_days) || 0;
      const present = Number(r.present_days) || 0;
      const absent = Number(r.absent_days) || 0;
      const late = Number(r.late_days) || 0;
      const pct = working > 0 ? Math.round(((present + late) / working) * 1000) / 10 : 0;
      const { first_name, last_name } = splitStudentName(r.student_name);
      return {
        student_id: r.student_id,
        roll_number: r.roll_number,
        admission_number: r.admission_number,
        first_name,
        last_name,
        student_name: r.student_name,
        class_name: r.class_name,
        section_name: r.section_name,
        working_days: working,
        absent_days: absent,
        attendance_percentage: pct,
      };
    });

    if (sort_by === 'lowest_attendance') {
      formatted.sort((a, b) => a.attendance_percentage - b.attendance_percentage);
    } else {
      formatted.sort((a, b) => b.absent_days - a.absent_days);
    }

    return res.json(formatted);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance/reports/late-students
// ─────────────────────────────────────────────────────────────────────────────
export const getLateStudentsReport = async (req, res, next) => {
  try {
    const { branch_id, academic_year_id, class_id, section_id, section_name, date_from, date_to } = req.query;
    const scope = appendScopeFilters('se', { branch_id, academic_year_id, class_id, section_id, section_name });

    let dateClause = '';
    const dateParams = [];
    if (date_from) {
      dateClause += ' AND sa.attendance_date >= ?';
      dateParams.push(date_from);
    }
    if (date_to) {
      dateClause += ' AND sa.attendance_date <= ?';
      dateParams.push(date_to);
    }

    const sql = `
      SELECT
        s.id AS student_id,
        s.student_name,
        s.admission_no AS admission_number,
        se.roll_no AS roll_number,
        c.name AS class_name,
        sec.name AS section_name,
        COUNT(DISTINCT sa.attendance_date) AS working_days,
        SUM(CASE WHEN LOWER(sa.status) = 'present' THEN 1 ELSE 0 END) AS present_days,
        SUM(CASE WHEN LOWER(sa.status) = 'late' THEN 1 ELSE 0 END) AS late_days,
        DATE_FORMAT(MAX(CASE WHEN LOWER(sa.status) = 'late' THEN sa.attendance_date END), '%Y-%m-%d') AS latest_late_date
      FROM student_attendance sa
      JOIN student_enrollments se ON se.student_id = sa.student_id AND se.enrollment_status = 'current'
      JOIN students s ON se.student_id = s.id
      JOIN classes c ON se.class_id = c.id
      JOIN branch_class_sections sec ON se.section_id = sec.id
      WHERE 1=1
      ${dateClause}
      ${scope.clause}
      GROUP BY s.id, s.student_name, s.admission_no, se.roll_no, c.name, sec.name
      HAVING late_days > 0
      ORDER BY late_days DESC, latest_late_date DESC
    `;

    const rows = await query(sql, [...dateParams, ...scope.params]);
    const result = rows.map((r) => {
      const working = Number(r.working_days) || 0;
      const present = Number(r.present_days) || 0;
      const late = Number(r.late_days) || 0;
      const pct = working > 0 ? Math.round(((present + late) / working) * 1000) / 10 : 0;
      const { first_name, last_name } = splitStudentName(r.student_name);
      return {
        student_id: r.student_id,
        roll_number: r.roll_number,
        admission_number: r.admission_number,
        first_name,
        last_name,
        student_name: r.student_name,
        class_name: r.class_name,
        section_name: r.section_name,
        working_days: working,
        late_days: late,
        latest_late_date: r.latest_late_date || '-',
        attendance_percentage: pct,
      };
    });

    return res.json(result);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /attendance/reports/low-attendance
// ─────────────────────────────────────────────────────────────────────────────
export const getLowAttendanceReport = async (req, res, next) => {
  try {
    const { branch_id, academic_year_id, class_id, section_id, section_name, threshold } = req.query;
    const cutoff = Number(threshold) > 0 ? Number(threshold) : 75;
    const scope = appendScopeFilters('se', { branch_id, academic_year_id, class_id, section_id, section_name });

    const sql = `
      SELECT
        s.id AS student_id,
        s.student_name,
        s.admission_no AS admission_number,
        s.father_name,
        COALESCE(s.father_phone, s.mother_phone, s.guardian_phone, '-') AS father_mobile,
        se.roll_no AS roll_number,
        c.name AS class_name,
        sec.name AS section_name,
        COUNT(DISTINCT sa.attendance_date) AS working_days,
        SUM(CASE WHEN LOWER(sa.status) = 'present' THEN 1 ELSE 0 END) AS present_days,
        SUM(CASE WHEN LOWER(sa.status) = 'absent' THEN 1 ELSE 0 END) AS absent_days,
        SUM(CASE WHEN LOWER(sa.status) = 'late' THEN 1 ELSE 0 END) AS late_days
      FROM student_attendance sa
      JOIN student_enrollments se ON se.student_id = sa.student_id AND se.enrollment_status = 'current'
      JOIN students s ON se.student_id = s.id
      JOIN classes c ON se.class_id = c.id
      JOIN branch_class_sections sec ON se.section_id = sec.id
      WHERE 1=1
      ${scope.clause}
      GROUP BY s.id, s.student_name, s.admission_no, s.father_name, father_mobile, se.roll_no, c.name, sec.name
    `;

    const rows = await query(sql, scope.params);
    const result = rows
      .map((r) => {
        const working = Number(r.working_days) || 0;
        const present = Number(r.present_days) || 0;
        const absent = Number(r.absent_days) || 0;
        const late = Number(r.late_days) || 0;
        const pct = working > 0 ? Math.round(((present + late) / working) * 1000) / 10 : 0;
        const { first_name, last_name } = splitStudentName(r.student_name);
        return {
          student_id: r.student_id,
          roll_number: r.roll_number,
          admission_number: r.admission_number,
          first_name,
          last_name,
          student_name: r.student_name,
          class_name: r.class_name,
          section_name: r.section_name,
          father_name: r.father_name || 'Parent',
          father_mobile: r.father_mobile || '-',
          absent_days: absent,
          attendance_percentage: pct,
        };
      })
      .filter((r) => r.attendance_percentage < cutoff)
      .sort((a, b) => a.attendance_percentage - b.attendance_percentage);

    return res.json(result);
  } catch (err) {
    next(err);
  }
};
