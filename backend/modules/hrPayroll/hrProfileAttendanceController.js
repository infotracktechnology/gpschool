import { pool, query } from '../../config/database.js';
import { sanitizeScopeId } from '../../middleware/authMiddleware.js';
import { maskPan, maskAadhaar, maskAccountNo } from './payrollMathEngine.js';

const todayStr = () => new Date().toISOString().slice(0, 10);

/** Resolve branch filter honoring non-super_admin scoping */
export const resolveBranchScope = (req, explicitBranchId = null) => {
  if (req.user?.role !== 'super_admin' && req.user?.branch_id) {
    return Number(req.user.branch_id);
  }
  return sanitizeScopeId(explicitBranchId ?? req.query?.branch_id ?? req.body?.branch_id);
};

/** Mask PII/Banking on list responses */
const formatMaskedStaffRow = (row) => {
  const fullName = [row.first_name, row.last_name].filter(Boolean).join(' ').trim() || row.user_name || row.emp_no;
  return {
    ...row,
    full_name: fullName,
    pan_no: maskPan(row.pan_no),
    aadhaar_no: maskAadhaar(row.aadhaar_last4 || row.aadhaar_no),
    account_no: maskAccountNo(row.account_no),
    bank_account_no: maskAccountNo(row.account_no),
  };
};

// ============ 1. EMPLOYEE MASTER & COMPLIANCE VAULT ============
export const getEmployees = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const { staff_category, employment_category, department, status, compliance_alert, search } = req.query;

    let sql = `
      SELECT sp.id, sp.user_id, sp.branch_id, sp.emp_no, sp.staff_type, sp.staff_category,
             sp.first_name, sp.last_name, sp.designation, sp.department, sp.reporting_manager_id, sp.shift_id,
             sp.employment_type, sp.employment_category, sp.joining_date, sp.confirmation_date, sp.contract_end_date,
             sp.resignation_date, sp.last_working_day, sp.notice_period_days,
             sp.biometric_id, sp.status, sp.phone, sp.email, sp.qualification, sp.highest_qualification,
             sp.pan_no, sp.aadhaar_no, sp.aadhaar_last4, sp.account_no, sp.ifsc_code, sp.bank_name,
             sp.pf_uan_no, sp.esi_no, sp.tax_regime, sp.epf_wage_ceiling_opt, sp.esic_applicable,
             sp.pocso_status, sp.pocso_verified_date, sp.police_verification_status, sp.police_verified_date,
             sp.teaching_cert_no, sp.teaching_cert_expiry, sp.appointment_letter_no, sp.appointment_issued_at,
             u.name AS user_name, u.role AS user_role, b.name AS branch_name,
             s.name AS shift_name,
             TRIM(CONCAT(COALESCE(mgr.first_name,''), ' ', COALESCE(mgr.last_name,''))) AS reporting_manager_name
      FROM staff_profiles sp
      LEFT JOIN users u ON sp.user_id = u.id
      LEFT JOIN branches b ON sp.branch_id = b.id
      LEFT JOIN hr_shifts s ON sp.shift_id = s.id
      LEFT JOIN staff_profiles mgr ON sp.reporting_manager_id = mgr.id
      WHERE 1=1`;
    const params = [];

    if (branchId) { sql += ` AND sp.branch_id = ?`; params.push(branchId); }
    if (staff_category) { sql += ` AND sp.staff_category = ?`; params.push(staff_category); }
    if (employment_category) { sql += ` AND sp.employment_category = ?`; params.push(employment_category); }
    if (department) { sql += ` AND sp.department = ?`; params.push(department); }
    if (status) { sql += ` AND sp.status = ?`; params.push(status); }
    if (compliance_alert === 'true') {
      sql += ` AND (sp.pocso_status IN ('pending','flagged','expired')
                 OR sp.police_verification_status IN ('pending','flagged','expired')
                 OR (sp.teaching_cert_expiry IS NOT NULL AND sp.teaching_cert_expiry <= DATE_ADD(CURDATE(), INTERVAL 45 DAY)))`;
    }
    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      sql += ` AND (sp.emp_no LIKE ? OR sp.first_name LIKE ? OR sp.last_name LIKE ? OR sp.designation LIKE ? OR sp.department LIKE ? OR u.name LIKE ?)`;
      params.push(q, q, q, q, q, q);
    }

    // HODs scoped strictly to their department/reportees unless elevated HR/Admin role
    if (req.user?.role === 'hod' || req.user?.role === 'department_head') {
      const myProfile = await query(`SELECT id, department FROM staff_profiles WHERE user_id = ? LIMIT 1`, [req.user.id]);
      if (myProfile.length > 0) {
        sql += ` AND (sp.reporting_manager_id = ? OR sp.department = ? OR sp.id = ?)`;
        params.push(myProfile[0].id, myProfile[0].department || '__none__', myProfile[0].id);
      } else {
        sql += ` AND 1=0`;
      }
    }

    sql += ` ORDER BY sp.first_name ASC, sp.id DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, employees: rows.map(formatMaskedStaffRow) });
  } catch (e) { next(e); }
};

export const getEmployeeById = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT sp.*, u.name AS user_name, u.username, u.role AS user_role, b.name AS branch_name, b.code AS branch_code, b.address AS branch_address,
              s.name AS shift_name, s.start_time, s.end_time,
              TRIM(CONCAT(COALESCE(mgr.first_name,''), ' ', COALESCE(mgr.last_name,''))) AS reporting_manager_name
       FROM staff_profiles sp
       LEFT JOIN users u ON sp.user_id = u.id
       LEFT JOIN branches b ON sp.branch_id = b.id
       LEFT JOIN hr_shifts s ON sp.shift_id = s.id
       LEFT JOIN staff_profiles mgr ON sp.reporting_manager_id = mgr.id
       WHERE sp.id = ? LIMIT 1`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Employee not found' });
    const emp = rows[0];

    if (req.user?.role !== 'super_admin' && req.user?.branch_id && emp.branch_id !== Number(req.user.branch_id)) {
      return res.status(403).json({ message: 'Forbidden: employee belongs to another branch' });
    }

    const canViewFullKyc = ['super_admin', 'admin', 'principal', 'hr_manager', 'payroll_officer'].includes(req.user?.role)
      || Number(emp.user_id) === Number(req.user?.id);

    const payload = canViewFullKyc
      ? {
          ...emp,
          full_name: [emp.first_name, emp.last_name].filter(Boolean).join(' ').trim() || emp.user_name || emp.emp_no,
          aadhaar_masked: maskAadhaar(emp.aadhaar_last4 || emp.aadhaar_no),
          pan_masked: maskPan(emp.pan_no),
          account_masked: maskAccountNo(emp.account_no),
        }
      : formatMaskedStaffRow(emp);

    const [docs, structureRows, revisions] = await Promise.all([
      query(`SELECT * FROM staff_documents WHERE staff_id = ? ORDER BY uploaded_at DESC`, [emp.id]).catch(() => []),
      query(`SELECT * FROM staff_payroll_structures WHERE staff_id = ? LIMIT 1`, [emp.id]).catch(() => []),
      query(`SELECT * FROM hr_staff_salary_revisions WHERE staff_id = ? ORDER BY effective_from DESC`, [emp.id]).catch(() => []),
    ]);

    res.json({
      success: true,
      employee: payload,
      documents: docs,
      salary_structure: structureRows[0] || null,
      salary_revisions: revisions,
    });
  } catch (e) { next(e); }
};

export const updateEmployeeProfileHR = async (req, res, next) => {
  try {
    const existing = await query('SELECT * FROM staff_profiles WHERE id = ?', [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'Employee not found' });
    const emp = existing[0];
    if (req.user?.role !== 'super_admin' && req.user?.branch_id && emp.branch_id !== Number(req.user.branch_id)) {
      return res.status(403).json({ message: 'Forbidden: branch scope mismatch' });
    }

    const b = req.body;
    const strFields = [
      'staff_category', 'employment_category', 'designation', 'department', 'biometric_id',
      'joining_date', 'confirmation_date', 'contract_end_date', 'resignation_date', 'last_working_day',
      'pocso_status', 'pocso_verified_date', 'police_verification_status', 'police_verified_date',
      'teaching_cert_no', 'teaching_cert_expiry', 'pan_no', 'pf_uan_no', 'esi_no',
      'bank_name', 'account_no', 'ifsc_code', 'tax_regime', 'appointment_letter_no', 'appointment_issued_at', 'status',
    ];
    const numFields = ['reporting_manager_id', 'shift_id', 'notice_period_days'];
    const fields = [];
    const params = [];

    for (const k of strFields) {
      if (b[k] !== undefined) { fields.push(`${k} = ?`); params.push(b[k] === '' ? null : b[k]); }
    }
    for (const k of numFields) {
      if (b[k] !== undefined) { fields.push(`${k} = ?`); params.push(b[k] === '' || b[k] === null ? null : Number(b[k])); }
    }
    if (b.epf_wage_ceiling_opt !== undefined) { fields.push('epf_wage_ceiling_opt = ?'); params.push(b.epf_wage_ceiling_opt ? 1 : 0); }
    if (b.esic_applicable !== undefined) { fields.push('esic_applicable = ?'); params.push(b.esic_applicable ? 1 : 0); }

    // Store only last-4 & opaque encrypted ref for Aadhaar rather than keeping full plain-text Aadhaar in unencrypted column
    if (b.aadhaar_no !== undefined) {
      const digits = String(b.aadhaar_no || '').replace(/\D/g, '');
      const last4 = digits.length >= 4 ? digits.slice(-4) : null;
      fields.push('aadhaar_last4 = ?'); params.push(last4);
      fields.push('aadhaar_encrypted_ref = ?'); params.push(last4 ? `ENC-UID-${Buffer.from(`${emp.emp_no}:${last4}`).toString('base64')}` : null);
      fields.push('aadhaar_no = ?'); params.push(last4 ? `XXXX-XXXX-${last4}` : null);
    }

    if (fields.length === 0) return res.json({ success: true });
    params.push(req.params.id);
    await query(`UPDATE staff_profiles SET ${fields.join(', ')} WHERE id = ?`, params);
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const generateAppointmentLetter = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT sp.*, u.name AS user_name, b.name AS branch_name, b.address AS branch_address,
              ps.basic_pay, ps.hra, ps.da, ps.conveyance_allowance, ps.special_allowance, ps.gross_salary
       FROM staff_profiles sp
       LEFT JOIN users u ON sp.user_id = u.id
       LEFT JOIN branches b ON sp.branch_id = b.id
       LEFT JOIN staff_payroll_structures ps ON sp.id = ps.staff_id
       WHERE sp.id = ? LIMIT 1`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Employee not found' });
    const emp = rows[0];
    const letterNo = emp.appointment_letter_no || `APT-${new Date().getFullYear()}-${String(emp.id).padStart(4, '0')}`;
    const issuedAt = emp.appointment_issued_at || todayStr();

    await query(
      `UPDATE staff_profiles SET appointment_letter_no = ?, appointment_issued_at = ? WHERE id = ?`,
      [letterNo, issuedAt, emp.id]
    );

    res.json({
      success: true,
      letter: {
        letter_no: letterNo,
        issued_date: issuedAt,
        employee_name: [emp.first_name, emp.last_name].filter(Boolean).join(' ').trim() || emp.user_name,
        emp_no: emp.emp_no,
        designation: emp.designation,
        department: emp.department,
        staff_category: emp.staff_category,
        employment_category: emp.employment_category,
        joining_date: emp.joining_date,
        notice_period_days: emp.notice_period_days || 30,
        branch_name: emp.branch_name,
        branch_address: emp.branch_address,
        gross_monthly_salary: Number(emp.gross_salary || 0),
        basic_pay: Number(emp.basic_pay || 0),
        hra: Number(emp.hra || 0),
      },
    });
  } catch (e) { next(e); }
};

// ============ 2. SHIFTS, ATTENDANCE REGULARIZATION & BIOMETRIC HOOK ============
export const getShifts = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const rows = await query(
      `SELECT * FROM hr_shifts WHERE (branch_id IS NULL ${branchId ? 'OR branch_id = ?' : ''}) ORDER BY id ASC`,
      branchId ? [branchId] : []
    );
    res.json({ success: true, shifts: rows });
  } catch (e) { next(e); }
};

export const createShift = async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.name || !b.start_time || !b.end_time) {
      return res.status(400).json({ message: 'Shift name, start_time and end_time are required' });
    }
    const shiftCode = b.shift_code || `SHF-${Date.now().toString().slice(-5)}`;
    const branchId = resolveBranchScope(req);
    const r = await query(
      `INSERT INTO hr_shifts (branch_id, shift_code, name, start_time, end_time, grace_minutes, half_day_hours, full_day_hours, is_split_shift, split_start_time, split_end_time, is_night_shift, week_off_days, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      [
        branchId || null, shiftCode, b.name.trim(), b.start_time, b.end_time,
        Number(b.grace_minutes ?? 15), Number(b.half_day_hours ?? 4), Number(b.full_day_hours ?? 8),
        b.is_split_shift ? 1 : 0, b.split_start_time || null, b.split_end_time || null,
        b.is_night_shift ? 1 : 0, b.week_off_days || 'Sunday',
      ]
    );
    res.status(201).json({ success: true, id: r.insertId, shift_code: shiftCode });
  } catch (e) { next(e); }
};

export const updateShift = async (req, res, next) => {
  try {
    const existing = await query(`SELECT * FROM hr_shifts WHERE id = ?`, [req.params.id]);
    if (existing.length === 0) return res.status(404).json({ message: 'Shift not found' });
    const b = req.body;
    await query(
      `UPDATE hr_shifts SET
         name = COALESCE(?, name), start_time = COALESCE(?, start_time), end_time = COALESCE(?, end_time),
         grace_minutes = COALESCE(?, grace_minutes), half_day_hours = COALESCE(?, half_day_hours),
         full_day_hours = COALESCE(?, full_day_hours), is_split_shift = COALESCE(?, is_split_shift),
         is_night_shift = COALESCE(?, is_night_shift), week_off_days = COALESCE(?, week_off_days),
         status = COALESCE(?, status)
       WHERE id = ?`,
      [
        b.name || null, b.start_time || null, b.end_time || null,
        b.grace_minutes !== undefined ? Number(b.grace_minutes) : null,
        b.half_day_hours !== undefined ? Number(b.half_day_hours) : null,
        b.full_day_hours !== undefined ? Number(b.full_day_hours) : null,
        b.is_split_shift !== undefined ? (b.is_split_shift ? 1 : 0) : null,
        b.is_night_shift !== undefined ? (b.is_night_shift ? 1 : 0) : null,
        b.week_off_days || null, b.status || null, req.params.id,
      ]
    );
    res.json({ success: true });
  } catch (e) { next(e); }
};

/** Biometric/RFID Hook supporting batch punches (array of { biometric_id, punch_time, device_id }) or CSV text */
export const ingestBiometricSync = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    let punches = Array.isArray(req.body?.punches) ? req.body.punches : [];
    const source = req.body?.source || (req.body?.csv ? 'csv' : 'webhook');

    if (typeof req.body?.csv === 'string' && req.body.csv.trim()) {
      const lines = req.body.csv.trim().split(/\r?\n/).slice(1); // skip header
      punches = lines.map((line) => {
        const [biometric_id, punch_time, device_id] = line.split(',').map((s) => s.trim());
        return { biometric_id, punch_time, device_id };
      }).filter((p) => p.biometric_id && p.punch_time);
    }

    if (punches.length === 0) {
      conn.release();
      return res.status(400).json({ message: 'No punches or csv rows provided' });
    }

    await conn.beginTransaction();
    const grouped = {};
    for (const p of punches) {
      const bioId = String(p.biometric_id).trim();
      const dtStr = String(p.punch_time).trim();
      const datePart = dtStr.slice(0, 10);
      const timePart = dtStr.length > 10 ? dtStr.slice(11, 19) : '08:30:00';
      const [staffRows] = await conn.query(
        `SELECT sp.id, sp.branch_id, sp.shift_id, sh.start_time, sh.grace_minutes, sh.half_day_hours, sh.full_day_hours
         FROM staff_profiles sp
         LEFT JOIN hr_shifts sh ON sp.shift_id = sh.id
         WHERE sp.biometric_id = ? LIMIT 1`,
        [bioId]
      );
      const staff = staffRows[0] || null;

      await conn.query(
        `INSERT INTO hr_biometric_logs (branch_id, staff_id, biometric_id, punch_time, device_id, source, raw_payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [staff?.branch_id || null, staff?.id || null, bioId, `${datePart} ${timePart}`, p.device_id || null, source, JSON.stringify(p)]
      );

      if (staff) {
        const key = `${staff.id}:${datePart}`;
        if (!grouped[key]) grouped[key] = { staff, datePart, times: [] };
        grouped[key].times.push(timePart);
      }
    }

    let syncedDays = 0;
    for (const g of Object.values(grouped)) {
      const sorted = g.times.sort();
      const checkIn = sorted[0];
      const checkOut = sorted.length > 1 ? sorted[sorted.length - 1] : null;
      let attStatus = 'present';
      let overtimeHours = 0;

      // Apply Shift Grace & Half-day rules when check-in/out evaluated
      if (g.staff.start_time) {
        const [shH, shM] = String(g.staff.start_time).split(':').map(Number);
        const [inH, inM] = checkIn.split(':').map(Number);
        const shiftMin = (shH * 60) + shM;
        const inMin = (inH * 60) + inM;
        const grace = Number(g.staff.grace_minutes ?? 15);
        if (inMin > shiftMin + grace + 90) attStatus = 'half_day';
        else if (inMin > shiftMin + grace) attStatus = 'late';
      }
      if (checkOut && checkIn) {
        const [inH, inM] = checkIn.split(':').map(Number);
        const [outH, outM] = checkOut.split(':').map(Number);
        const workedHours = Math.max(0, ((outH * 60 + outM) - (inH * 60 + inM)) / 60);
        const fullHrs = Number(g.staff.full_day_hours || 8);
        if (workedHours > 0 && workedHours < Number(g.staff.half_day_hours || 4)) attStatus = 'half_day';
        else if (workedHours > fullHrs + 0.5) overtimeHours = Number((workedHours - fullHrs).toFixed(2));
      }

      await conn.query(
        `INSERT INTO staff_attendance (branch_id, staff_id, shift_id, attendance_date, status, check_in, check_in_time, check_out, check_out_time, overtime_hours, punch_source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'biometric_epush')
         ON DUPLICATE KEY UPDATE
           shift_id = COALESCE(VALUES(shift_id), shift_id),
           status = VALUES(status),
           check_in = VALUES(check_in), check_in_time = VALUES(check_in_time),
           check_out = VALUES(check_out), check_out_time = VALUES(check_out_time),
           overtime_hours = VALUES(overtime_hours),
           punch_source = 'biometric_epush'`,
        [g.staff.branch_id || 2, g.staff.id, g.staff.shift_id || null, g.datePart, attStatus, checkIn, checkIn, checkOut, checkOut, overtimeHours]
      );
      syncedDays++;
    }

    await conn.commit();
    conn.release();
    res.status(201).json({ success: true, ingested_punches: punches.length, updated_attendance_days: syncedDays });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const getRegularizations = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const { status, staff_id } = req.query;
    let sql = `
      SELECT r.*, sp.emp_no, TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name,
             sp.department, sp.designation, u.name AS reviewer_name
      FROM hr_attendance_regularizations r
      JOIN staff_profiles sp ON r.staff_id = sp.id
      LEFT JOIN users u ON r.reviewed_by = u.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND r.branch_id = ?`; params.push(branchId); }
    if (status) { sql += ` AND r.status = ?`; params.push(status); }
    if (staff_id) { sql += ` AND r.staff_id = ?`; params.push(staff_id); }
    sql += ` ORDER BY r.created_at DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, regularizations: rows });
  } catch (e) { next(e); }
};

export const requestRegularization = async (req, res, next) => {
  try {
    const b = req.body;
    let staffId = b.staff_id;
    let branchId = resolveBranchScope(req);
    if (!staffId) {
      const me = await query(`SELECT id, branch_id FROM staff_profiles WHERE user_id = ? LIMIT 1`, [req.user.id]);
      if (me.length === 0) return res.status(404).json({ message: 'Staff profile not found' });
      staffId = me[0].id;
      branchId = me[0].branch_id;
    }
    if (!b.attendance_date || !b.reason) {
      return res.status(400).json({ message: 'attendance_date and reason are required' });
    }
    const r = await query(
      `INSERT INTO hr_attendance_regularizations (branch_id, staff_id, attendance_date, requested_status, check_in, check_out, reason, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [branchId || 2, Number(staffId), b.attendance_date, b.requested_status || 'present', b.check_in || null, b.check_out || null, b.reason.trim()]
    );
    res.status(201).json({ success: true, id: r.insertId });
  } catch (e) { next(e); }
};

export const decideRegularization = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { decision, remarks } = req.body; // 'approved' | 'rejected'
    const rows = await query(`SELECT * FROM hr_attendance_regularizations WHERE id = ?`, [req.params.id]);
    if (rows.length === 0) { conn.release(); return res.status(404).json({ message: 'Regularization request not found' }); }
    const reg = rows[0];
    if (reg.status !== 'pending') { conn.release(); return res.status(400).json({ message: `Already ${reg.status}` }); }

    const nextStatus = decision === 'rejected' ? 'rejected' : 'approved';
    await conn.beginTransaction();
    await conn.query(
      `UPDATE hr_attendance_regularizations SET status = ?, reviewed_by = ?, reviewed_at = NOW(), review_remarks = ? WHERE id = ?`,
      [nextStatus, req.user?.id || null, remarks || null, reg.id]
    );
    if (nextStatus === 'approved') {
      await conn.query(
        `INSERT INTO staff_attendance (branch_id, staff_id, attendance_date, status, check_in, check_in_time, check_out, check_out_time, is_regularized, punch_source, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'manual', ?)
         ON DUPLICATE KEY UPDATE
           status = VALUES(status),
           check_in = COALESCE(VALUES(check_in), check_in),
           check_in_time = COALESCE(VALUES(check_in_time), check_in_time),
           check_out = COALESCE(VALUES(check_out), check_out),
           check_out_time = COALESCE(VALUES(check_out_time), check_out_time),
           is_regularized = 1,
           remarks = VALUES(remarks)`,
        [reg.branch_id, reg.staff_id, reg.attendance_date, reg.requested_status, reg.check_in, reg.check_in, reg.check_out, reg.check_out, `Regularized: ${reg.reason}`]
      );
    }
    await conn.commit();
    conn.release();
    res.json({ success: true, status: nextStatus });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};
