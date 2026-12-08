import { pool, query } from '../../config/database.js';
import { resolveBranchScope } from './hrProfileAttendanceController.js';
import {
  toPaise,
  fromPaise,
  computeWageRule50Pct,
  calculatePayslipPaise,
  maskAccountNo,
} from './payrollMathEngine.js';

const todayStr = () => new Date().toISOString().slice(0, 10);

/** Compute requested leave days, applying optional Sandwich Rule (includes weekly-off/Sunday bridged between leave dates) */
export const computeLeaveEffectiveDays = ({ fromDate, toDate, isHalfDay = false, sandwichRule = false }) => {
  const start = new Date(fromDate);
  const end = new Date(toDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 0;
  if (isHalfDay && fromDate === toDate) return 0.5;

  let working = 0;
  let calendar = 0;
  const cur = new Date(start);
  while (cur <= end) {
    calendar += 1;
    if (cur.getDay() !== 0) working += 1; // Sunday treated as default weekly off
    cur.setDate(cur.getDate() + 1);
  }
  return sandwichRule ? calendar : Math.max(1, working || calendar);
};

// ============ 1. LEAVE TYPES, ACCRUAL, MULTI-LEVEL APPROVAL & SUBSTITUTION HOOK ============
export const getHrLeaveTypes = async (_req, res, next) => {
  try {
    const rows = await query(`SELECT * FROM staff_leave_types ORDER BY id ASC`);
    res.json({ success: true, leave_types: rows });
  } catch (e) { next(e); }
};

export const upsertHrLeaveType = async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.code || !b.name) return res.status(400).json({ message: 'Leave code and name are required' });
    if (req.params.id) {
      await query(
        `UPDATE staff_leave_types SET
           code = ?, name = ?, annual_quota = ?, carry_forward = ?, accrual_cycle = ?,
           max_carry_forward = ?, sandwich_rule = ?, is_paid = ?, applicable_to_contract = ?, encashable = ?
         WHERE id = ?`,
        [
          b.code.trim().toUpperCase(), b.name.trim(), Number(b.annual_quota || 12), b.carry_forward ? 1 : 0,
          b.accrual_cycle || 'ACADEMIC_YEAR', Number(b.max_carry_forward || 0), b.sandwich_rule ? 1 : 0,
          b.is_paid === false ? 0 : 1, b.applicable_to_contract === false ? 0 : 1, b.encashable ? 1 : 0, req.params.id,
        ]
      );
      return res.json({ success: true });
    }
    const r = await query(
      `INSERT INTO staff_leave_types (code, name, annual_quota, carry_forward, accrual_cycle, max_carry_forward, sandwich_rule, is_paid, applicable_to_contract, encashable)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        b.code.trim().toUpperCase(), b.name.trim(), Number(b.annual_quota || 12), b.carry_forward ? 1 : 0,
        b.accrual_cycle || 'ACADEMIC_YEAR', Number(b.max_carry_forward || 0), b.sandwich_rule ? 1 : 0,
        b.is_paid === false ? 0 : 1, b.applicable_to_contract === false ? 0 : 1, b.encashable ? 1 : 0,
      ]
    );
    res.status(201).json({ success: true, id: r.insertId });
  } catch (e) { next(e); }
};

/** Accrue / Carry-Forward annual leave balances inside an atomic DB transaction */
export const accrueAnnualLeaves = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const branchId = resolveBranchScope(req);
    const { academic_year_id } = req.body;
    let targetYearId = academic_year_id ? Number(academic_year_id) : null;
    if (!targetYearId) {
      const [ay] = await conn.query(`SELECT id FROM academic_years WHERE is_current = TRUE LIMIT 1`);
      targetYearId = ay[0]?.id || 1;
    }

    await conn.beginTransaction();
    const [staffList] = await conn.query(
      `SELECT id, branch_id, employment_category FROM staff_profiles WHERE status = 'active' ${branchId ? 'AND branch_id = ?' : ''}`,
      branchId ? [branchId] : []
    );
    const [leaveTypes] = await conn.query(`SELECT * FROM staff_leave_types`);

    let updated = 0;
    for (const st of staffList) {
      const isContract = ['FIXED_TERM', 'VISITING'].includes(st.employment_category);
      for (const lt of leaveTypes) {
        if (isContract && lt.applicable_to_contract === 0) continue;
        const [prevRows] = await conn.query(
          `SELECT * FROM staff_leave_balances WHERE staff_id = ? AND leave_type_id = ? AND academic_year_id != ? ORDER BY academic_year_id DESC LIMIT 1 FOR UPDATE`,
          [st.id, lt.id, targetYearId]
        );
        let cf = 0;
        if (lt.carry_forward && prevRows.length > 0) {
          const prevAvail = Math.max(0, Number(prevRows[0].total_allocated || 0) - Number(prevRows[0].used_days || 0));
          cf = Math.min(Number(lt.max_carry_forward || 0) || prevAvail, prevAvail);
        }
        const quota = Number(lt.annual_quota || 0);
        const totalAlloc = quota + cf;
        await conn.query(
          `INSERT INTO staff_leave_balances
           (academic_year_id, staff_id, leave_type_id, opening_balance, allocated, total_allocated, used, used_days, pending, pending_days)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0)
           ON DUPLICATE KEY UPDATE
             opening_balance = VALUES(opening_balance),
             allocated = VALUES(allocated),
             total_allocated = VALUES(total_allocated)`,
          [targetYearId, st.id, lt.id, cf, quota, totalAlloc]
        );
        updated++;
      }
    }
    await conn.commit();
    conn.release();
    res.json({ success: true, academic_year_id: targetYearId, balances_processed: updated });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

/** Concurrency-safe Leave Application with Row Lock & Sandwich Rule */
export const applyHrLeave = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    let staffId = b.staff_id;
    if (!staffId) {
      const [me] = await conn.query(`SELECT id FROM staff_profiles WHERE user_id = ? LIMIT 1`, [req.user.id]);
      staffId = me[0]?.id;
    }
    if (!staffId || !b.leave_type_id || !b.from_date || !b.to_date) {
      conn.release();
      return res.status(400).json({ message: 'staff_id, leave_type_id, from_date, and to_date are required' });
    }

    await conn.beginTransaction();
    const [stRows] = await conn.query(`SELECT * FROM staff_profiles WHERE id = ? LIMIT 1`, [Number(staffId)]);
    if (stRows.length === 0) { await conn.rollback(); conn.release(); return res.status(404).json({ message: 'Staff not found' }); }
    const staff = stRows[0];

    const [ltRows] = await conn.query(`SELECT * FROM staff_leave_types WHERE id = ? LIMIT 1`, [Number(b.leave_type_id)]);
    if (ltRows.length === 0) { await conn.rollback(); conn.release(); return res.status(404).json({ message: 'Leave type not found' }); }
    const leaveType = ltRows[0];

    const isHalfDay = Boolean(b.is_half_day || b.day_type === 'FIRST_HALF' || b.day_type === 'SECOND_HALF');
    const effDays = computeLeaveEffectiveDays({
      fromDate: b.from_date,
      toDate: b.to_date,
      isHalfDay,
      sandwichRule: Boolean(leaveType.sandwich_rule),
    });
    if (effDays <= 0) {
      await conn.rollback(); conn.release();
      return res.status(400).json({ message: 'Invalid date range' });
    }

    const [ayRows] = await conn.query(`SELECT id FROM academic_years WHERE is_current = TRUE LIMIT 1`);
    const yearId = ayRows[0]?.id || 1;

    // Row-level lock prevents concurrent race conditions double-spending balance
    if (leaveType.code !== 'LOP') {
      const [balRows] = await conn.query(
        `SELECT * FROM staff_leave_balances WHERE staff_id = ? AND leave_type_id = ? AND academic_year_id = ? FOR UPDATE`,
        [staff.id, leaveType.id, yearId]
      );
      if (balRows.length === 0) {
        const q = Number(leaveType.annual_quota || 0);
        await conn.query(
          `INSERT INTO staff_leave_balances (academic_year_id, staff_id, leave_type_id, opening_balance, allocated, total_allocated, used, used_days, pending, pending_days)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0)`,
          [yearId, staff.id, leaveType.id, q, q, q]
        );
      } else {
        const bal = balRows[0];
        const available = Math.max(0, Number(bal.total_allocated || bal.allocated || 0) - Number(bal.used_days || 0) - Number(bal.pending_days || 0));
        if (effDays > available) {
          await conn.rollback(); conn.release();
          return res.status(409).json({ message: `Insufficient ${leaveType.code} balance. Available: ${available} days, requested: ${effDays} days.` });
        }
      }

      await conn.query(
        `UPDATE staff_leave_balances SET pending_days = pending_days + ?, pending = pending + ? WHERE staff_id = ? AND leave_type_id = ? AND academic_year_id = ?`,
        [effDays, effDays, staff.id, leaveType.id, yearId]
      );
    }

    const initStage = staff.reporting_manager_id ? 'hod_pending' : 'principal_pending';
    const isTeaching = staff.staff_category === 'TEACHING' || staff.staff_type === 'teaching';

    const [ins] = await conn.query(
      `INSERT INTO staff_leave_applications
       (branch_id, staff_id, leave_type_id, from_date, to_date, total_days, days, effective_days, is_half_day, day_type, reason, status, approval_stage, substitution_hook_status, substitute_staff_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      [
        staff.branch_id || 2, staff.id, leaveType.id, b.from_date, b.to_date,
        effDays, effDays, effDays, isHalfDay ? 1 : 0, b.day_type || 'FULL',
        b.reason || 'Leave application', initStage,
        isTeaching ? 'pending_substitution' : 'not_required',
        b.substitute_staff_id ? Number(b.substitute_staff_id) : null,
      ]
    );

    await conn.commit();
    conn.release();
    res.status(201).json({
      success: true,
      id: ins.insertId,
      effective_days: effDays,
      approval_stage: initStage,
    });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const getHrLeaveApplications = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const { status, approval_stage, staff_id } = req.query;
    let sql = `
      SELECT sla.*, slt.code AS leave_type_code, slt.name AS leave_type_name, slt.is_paid,
             sp.emp_no, sp.staff_category, sp.department, sp.designation, sp.reporting_manager_id,
             TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name,
             TRIM(CONCAT(COALESCE(sub.first_name,''),' ',COALESCE(sub.last_name,''))) AS substitute_name
      FROM staff_leave_applications sla
      JOIN staff_profiles sp ON sla.staff_id = sp.id
      JOIN staff_leave_types slt ON sla.leave_type_id = slt.id
      LEFT JOIN staff_profiles sub ON sla.substitute_staff_id = sub.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND sla.branch_id = ?`; params.push(branchId); }
    if (status) { sql += ` AND sla.status = ?`; params.push(status); }
    if (approval_stage) { sql += ` AND sla.approval_stage = ?`; params.push(approval_stage); }
    if (staff_id) { sql += ` AND sla.staff_id = ?`; params.push(staff_id); }

    if (req.user?.role === 'hod' || req.user?.role === 'department_head') {
      const myProfile = await query(`SELECT id, department FROM staff_profiles WHERE user_id = ? LIMIT 1`, [req.user.id]);
      if (myProfile.length > 0) {
        sql += ` AND (sp.reporting_manager_id = ? OR sp.department = ? OR sla.staff_id = ?)`;
        params.push(myProfile[0].id, myProfile[0].department || '__none__', myProfile[0].id);
      }
    }

    sql += ` ORDER BY sla.created_at DESC LIMIT 200`;
    const rows = await query(sql, params);
    res.json({ success: true, applications: rows });
  } catch (e) { next(e); }
};

/** Multi-level Approval (HOD -> Principal/HR) + Atomic Leave Deduction + Teaching Substitution Hook */
export const decideHrLeave = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { decision, remarks, substitute_staff_id } = req.body; // 'approved' | 'rejected'
    if (!['approved', 'rejected'].includes(decision)) {
      conn.release();
      return res.status(400).json({ message: 'decision must be approved or rejected' });
    }

    await conn.beginTransaction();
    const [appRows] = await conn.query(
      `SELECT sla.*, sp.staff_category, sp.staff_type, sp.department, sp.first_name, sp.last_name, sp.emp_no, slt.code AS leave_code
       FROM staff_leave_applications sla
       JOIN staff_profiles sp ON sla.staff_id = sp.id
       JOIN staff_leave_types slt ON sla.leave_type_id = slt.id
       WHERE sla.id = ? FOR UPDATE`,
      [req.params.id]
    );
    if (appRows.length === 0) { await conn.rollback(); conn.release(); return res.status(404).json({ message: 'Leave application not found' }); }
    const app = appRows[0];
    if (app.status !== 'pending') {
      await conn.rollback(); conn.release();
      return res.status(400).json({ message: `Leave already ${app.status}` });
    }

    const role = req.user?.role;
    const isTopApprover = ['super_admin', 'admin', 'principal', 'hr_manager'].includes(role);
    const isHod = ['hod', 'department_head', 'coordinator'].includes(role);
    const effDays = Number(app.effective_days || app.total_days || app.days || 1);

    const [ayRows] = await conn.query(`SELECT id FROM academic_years WHERE is_current = TRUE LIMIT 1`);
    const yearId = ayRows[0]?.id || 1;

    if (decision === 'rejected') {
      await conn.query(
        `UPDATE staff_leave_applications SET status = 'rejected', approval_stage = 'rejected', reviewed_by = ?, reviewed_at = NOW(), review_remarks = ? WHERE id = ?`,
        [req.user.id, remarks || null, app.id]
      );
      if (app.leave_code !== 'LOP') {
        await conn.query(
          `UPDATE staff_leave_balances SET pending_days = GREATEST(0, pending_days - ?), pending = GREATEST(0, pending - ?) WHERE staff_id = ? AND leave_type_id = ? AND academic_year_id = ?`,
          [effDays, effDays, app.staff_id, app.leave_type_id, yearId]
        );
      }
      await conn.commit();
      conn.release();
      return res.json({ success: true, status: 'rejected', approval_stage: 'rejected' });
    }

    // HOD recommends -> moves to principal_pending; Principal/HR/Admin gives final approval
    if (isHod && !isTopApprover && app.approval_stage === 'hod_pending') {
      await conn.query(
        `UPDATE staff_leave_applications SET approval_stage = 'principal_pending', hod_approved_by = ?, hod_approved_at = NOW(), hod_remarks = ? WHERE id = ?`,
        [req.user.id, remarks || null, app.id]
      );
      await conn.commit();
      conn.release();
      return res.json({ success: true, status: 'pending', approval_stage: 'principal_pending' });
    }

    if (!isTopApprover) {
      await conn.rollback(); conn.release();
      return res.status(403).json({ message: 'Final leave approval requires Principal, HR Manager, or Admin role' });
    }

    // Final approval + atomic balance update
    if (app.leave_code !== 'LOP') {
      const [balRows] = await conn.query(
        `SELECT * FROM staff_leave_balances WHERE staff_id = ? AND leave_type_id = ? AND academic_year_id = ? FOR UPDATE`,
        [app.staff_id, app.leave_type_id, yearId]
      );
      if (balRows.length > 0) {
        await conn.query(
          `UPDATE staff_leave_balances
           SET used_days = used_days + ?, used = used + ?,
               pending_days = GREATEST(0, pending_days - ?), pending = GREATEST(0, pending - ?)
           WHERE id = ?`,
          [effDays, effDays, effDays, effDays, balRows[0].id]
        );
      }
    }

    const subId = substitute_staff_id ? Number(substitute_staff_id) : app.substitute_staff_id;
    const isTeaching = app.staff_category === 'TEACHING' || app.staff_type === 'teaching';
    const subStatus = isTeaching ? (subId ? 'assigned' : 'pending_substitution') : 'not_required';

    await conn.query(
      `UPDATE staff_leave_applications
       SET status = 'approved', approval_stage = 'approved',
           principal_approved_by = ?, principal_approved_at = NOW(), principal_remarks = ?,
           reviewed_by = ?, reviewed_at = NOW(), review_remarks = ?,
           substitution_hook_status = ?, substitute_staff_id = ?
       WHERE id = ?`,
      [req.user.id, remarks || null, req.user.id, remarks || null, subStatus, subId || null, app.id]
    );

    // Emit Timetable Substitution event whenever a Teaching staff leave is approved
    let substitutionEventId = null;
    if (isTeaching) {
      const [subEv] = await conn.query(
        `INSERT INTO hr_timetable_substitution_events
         (branch_id, leave_application_id, teacher_staff_id, from_date, to_date, status, suggested_substitute_id, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          app.branch_id, app.id, app.staff_id, app.from_date, app.to_date,
          subId ? 'assigned' : 'pending', subId || null,
          JSON.stringify({
            teacher_name: `${app.first_name || ''} ${app.last_name || ''}`.trim(),
            emp_no: app.emp_no,
            department: app.department,
            leave_code: app.leave_code,
            effective_days: effDays,
          }),
        ]
      );
      substitutionEventId = subEv.insertId;
    }

    await conn.commit();
    conn.release();
    res.json({
      success: true,
      status: 'approved',
      approval_stage: 'approved',
      substitution_hook_status: subStatus,
      substitution_event_id: substitutionEventId,
    });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const getSubstitutionHooks = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const rows = await query(
      `SELECT ev.*, sp.emp_no, TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS teacher_name,
              sp.department, TRIM(CONCAT(COALESCE(sub.first_name,''),' ',COALESCE(sub.last_name,''))) AS substitute_name
       FROM hr_timetable_substitution_events ev
       JOIN staff_profiles sp ON ev.teacher_staff_id = sp.id
       LEFT JOIN staff_profiles sub ON ev.suggested_substitute_id = sub.id
       WHERE 1=1 ${branchId ? 'AND ev.branch_id = ?' : ''}
       ORDER BY ev.created_at DESC LIMIT 100`,
      branchId ? [branchId] : []
    );
    res.json({ success: true, events: rows });
  } catch (e) { next(e); }
};

export const assignSubstitutionHook = async (req, res, next) => {
  try {
    const { substitute_staff_id, status } = req.body;
    await query(
      `UPDATE hr_timetable_substitution_events SET suggested_substitute_id = ?, status = ? WHERE id = ?`,
      [substitute_staff_id ? Number(substitute_staff_id) : null, status || 'assigned', req.params.id]
    );
    const [ev] = await query(`SELECT leave_application_id FROM hr_timetable_substitution_events WHERE id = ?`, [req.params.id]);
    if (ev?.leave_application_id) {
      await query(
        `UPDATE staff_leave_applications SET substitute_staff_id = ?, substitution_hook_status = 'assigned' WHERE id = ?`,
        [substitute_staff_id ? Number(substitute_staff_id) : null, ev.leave_application_id]
      );
    }
    res.json({ success: true });
  } catch (e) { next(e); }
};

// ============ 2. SALARY COMPONENTS, STATUTORY RULES & 50% WAGE RULE STRUCTURE ============
export const getSalaryComponents = async (_req, res, next) => {
  try {
    const rows = await query(`SELECT * FROM hr_salary_components ORDER BY sort_order ASC, id ASC`);
    res.json({ success: true, components: rows });
  } catch (e) { next(e); }
};

export const saveSalaryComponent = async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.code || !b.name || !b.component_type) {
      return res.status(400).json({ message: 'code, name, and component_type are required' });
    }
    if (req.params.id) {
      await query(
        `UPDATE hr_salary_components SET name = ?, component_type = ?, calc_type = ?, default_value = ?, is_wage_component = ?, is_taxable = ?, status = ? WHERE id = ?`,
        [b.name.trim(), b.component_type, b.calc_type || 'FIXED', Number(b.default_value || 0), b.is_wage_component ? 1 : 0, b.is_taxable ? 1 : 0, b.status || 'active', req.params.id]
      );
      return res.json({ success: true });
    }
    const r = await query(
      `INSERT INTO hr_salary_components (code, name, component_type, calc_type, default_value, is_wage_component, is_taxable, is_statutory, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [b.code.trim().toUpperCase(), b.name.trim(), b.component_type, b.calc_type || 'FIXED', Number(b.default_value || 0), b.is_wage_component ? 1 : 0, b.is_taxable ? 1 : 0, b.is_statutory ? 1 : 0, Number(b.sort_order || 10)]
    );
    res.status(201).json({ success: true, id: r.insertId });
  } catch (e) { next(e); }
};

export const getStatutoryRules = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const rows = await query(
      `SELECT * FROM hr_statutory_rules WHERE is_active = 1 AND (branch_id IS NULL ${branchId ? 'OR branch_id = ?' : ''}) ORDER BY (branch_id IS NOT NULL) DESC, id DESC LIMIT 1`,
      branchId ? [branchId] : []
    );
    res.json({ success: true, rule: rows[0] || null });
  } catch (e) { next(e); }
};

export const updateStatutoryRules = async (req, res, next) => {
  try {
    const b = req.body;
    const rows = await query(`SELECT id FROM hr_statutory_rules WHERE is_active = 1 ORDER BY id DESC LIMIT 1`);
    const ptJson = typeof b.pt_slabs_json === 'string' ? b.pt_slabs_json : JSON.stringify(b.pt_slabs || []);
    const newTdsJson = typeof b.tds_new_regime_slabs_json === 'string' ? b.tds_new_regime_slabs_json : JSON.stringify(b.tds_new_slabs || []);
    const oldTdsJson = typeof b.tds_old_regime_slabs_json === 'string' ? b.tds_old_regime_slabs_json : JSON.stringify(b.tds_old_slabs || []);

    if (rows.length === 0) {
      const r = await query(
        `INSERT INTO hr_statutory_rules (state_name, financial_year, epf_employee_pct, epf_employer_pct, epf_wage_ceiling_paise, enforce_epf_ceiling, esi_employee_pct, esi_employer_pct, esi_wage_threshold_paise, pt_slabs_json, tds_new_regime_slabs_json, tds_old_regime_slabs_json, gratuity_perm_years, gratuity_fixed_term_years, wage_rule_min_pct, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          b.state_name || 'Tamil Nadu', b.financial_year || '2026-27',
          Number(b.epf_employee_pct ?? 12), Number(b.epf_employer_pct ?? 12),
          toPaise(b.epf_wage_ceiling ?? 15000), b.enforce_epf_ceiling === false ? 0 : 1,
          Number(b.esi_employee_pct ?? 0.75), Number(b.esi_employer_pct ?? 3.25),
          toPaise(b.esi_wage_threshold ?? 21000),
          ptJson || '[]', newTdsJson || '[]', oldTdsJson || '[]',
          Number(b.gratuity_perm_years ?? 5), Number(b.gratuity_fixed_term_years ?? 1),
          Number(b.wage_rule_min_pct ?? 50), req.user?.id || null,
        ]
      );
      return res.status(201).json({ success: true, id: r.insertId });
    }

    await query(
      `UPDATE hr_statutory_rules SET
         state_name = COALESCE(?, state_name), financial_year = COALESCE(?, financial_year),
         epf_employee_pct = COALESCE(?, epf_employee_pct), epf_employer_pct = COALESCE(?, epf_employer_pct),
         epf_wage_ceiling_paise = COALESCE(?, epf_wage_ceiling_paise), enforce_epf_ceiling = COALESCE(?, enforce_epf_ceiling),
         esi_employee_pct = COALESCE(?, esi_employee_pct), esi_employer_pct = COALESCE(?, esi_employer_pct),
         esi_wage_threshold_paise = COALESCE(?, esi_wage_threshold_paise),
         pt_slabs_json = COALESCE(?, pt_slabs_json),
         tds_new_regime_slabs_json = COALESCE(?, tds_new_regime_slabs_json),
         tds_old_regime_slabs_json = COALESCE(?, tds_old_regime_slabs_json),
         gratuity_perm_years = COALESCE(?, gratuity_perm_years),
         gratuity_fixed_term_years = COALESCE(?, gratuity_fixed_term_years),
         wage_rule_min_pct = COALESCE(?, wage_rule_min_pct),
         updated_by = ?
       WHERE id = ?`,
      [
        b.state_name || null, b.financial_year || null,
        b.epf_employee_pct !== undefined ? Number(b.epf_employee_pct) : null,
        b.epf_employer_pct !== undefined ? Number(b.epf_employer_pct) : null,
        b.epf_wage_ceiling !== undefined ? toPaise(b.epf_wage_ceiling) : (b.epf_wage_ceiling_paise !== undefined ? Number(b.epf_wage_ceiling_paise) : null),
        b.enforce_epf_ceiling !== undefined ? (b.enforce_epf_ceiling ? 1 : 0) : null,
        b.esi_employee_pct !== undefined ? Number(b.esi_employee_pct) : null,
        b.esi_employer_pct !== undefined ? Number(b.esi_employer_pct) : null,
        b.esi_wage_threshold !== undefined ? toPaise(b.esi_wage_threshold) : (b.esi_wage_threshold_paise !== undefined ? Number(b.esi_wage_threshold_paise) : null),
        b.pt_slabs || b.pt_slabs_json ? ptJson : null,
        b.tds_new_slabs || b.tds_new_regime_slabs_json ? newTdsJson : null,
        b.tds_old_slabs || b.tds_old_regime_slabs_json ? oldTdsJson : null,
        b.gratuity_perm_years !== undefined ? Number(b.gratuity_perm_years) : null,
        b.gratuity_fixed_term_years !== undefined ? Number(b.gratuity_fixed_term_years) : null,
        b.wage_rule_min_pct !== undefined ? Number(b.wage_rule_min_pct) : null,
        req.user?.id || null, rows[0].id,
      ]
    );
    res.json({ success: true });
  } catch (e) { next(e); }
};

export const saveStaffSalaryStructure = async (req, res, next) => {
  try {
    const staffId = Number(req.params.staffId);
    const b = req.body;
    const components = Array.isArray(b.components) && b.components.length > 0
      ? b.components.map((c) => ({
          code: c.code,
          name: c.name,
          amount_paise: toPaise(c.amount),
          is_wage_component: Boolean(c.is_wage_component),
        }))
      : [
          { code: 'BASIC', name: 'Basic Salary', amount_paise: toPaise(b.basic_pay ?? b.basic_salary ?? 0), is_wage_component: true },
          { code: 'DA', name: 'Dearness Allowance', amount_paise: toPaise(b.da ?? 0), is_wage_component: true },
          { code: 'HRA', name: 'HRA', amount_paise: toPaise(b.hra ?? 0), is_wage_component: false },
          { code: 'CONV', name: 'Conveyance', amount_paise: toPaise(b.conveyance_allowance ?? 0), is_wage_component: false },
          { code: 'SPECIAL', name: 'Special Allowance', amount_paise: toPaise(b.special_allowance ?? 0), is_wage_component: false },
        ];

    const wageCheck = computeWageRule50Pct(components, 50);
    const getAmt = (code) => fromPaise(components.find((c) => c.code === code)?.amount_paise || 0);
    const gross = fromPaise(wageCheck.totalRemunerationPaise);

    await query(
      `INSERT INTO staff_payroll_structures
       (staff_id, basic_pay, basic_salary, hra, da, conveyance_allowance, special_allowance, gross_salary,
        pf_deduction_pct, esi_deduction_pct, pt_deduction, tds_deduction, components_json, statutory_wage_base_paise, wage_rule_adjusted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         basic_pay = VALUES(basic_pay), basic_salary = VALUES(basic_salary),
         hra = VALUES(hra), da = VALUES(da), conveyance_allowance = VALUES(conveyance_allowance),
         special_allowance = VALUES(special_allowance), gross_salary = VALUES(gross_salary),
         components_json = VALUES(components_json),
         statutory_wage_base_paise = VALUES(statutory_wage_base_paise),
         wage_rule_adjusted = VALUES(wage_rule_adjusted)`,
      [
        staffId, getAmt('BASIC'), getAmt('BASIC'), getAmt('HRA'), getAmt('DA'), getAmt('CONV'), getAmt('SPECIAL'), gross,
        Number(b.pf_deduction_pct ?? 12), Number(b.esi_deduction_pct ?? 0.75), Number(b.pt_deduction ?? 200), Number(b.tds_deduction ?? 0),
        JSON.stringify(components), wageCheck.statutoryWageBasePaise, wageCheck.wageRuleAdjusted ? 1 : 0,
      ]
    );
    res.json({
      success: true,
      gross_salary: gross,
      statutory_wage_base: fromPaise(wageCheck.statutoryWageBasePaise),
      wage_rule_adjusted: wageCheck.wageRuleAdjusted,
    });
  } catch (e) { next(e); }
};

/** Salary Revision with retrospective Effective-From Arrears Calculator */
export const reviseStaffSalary = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const staffId = Number(req.params.staffId);
    const b = req.body;
    if (!b.effective_from || !Array.isArray(b.components)) {
      conn.release();
      return res.status(400).json({ message: 'effective_from and components array are required' });
    }

    const [stRows] = await conn.query(`SELECT branch_id FROM staff_profiles WHERE id = ? LIMIT 1`, [staffId]);
    if (stRows.length === 0) { conn.release(); return res.status(404).json({ message: 'Staff not found' }); }
    const branchId = stRows[0].branch_id || 2;

    const [curRows] = await conn.query(`SELECT gross_salary FROM staff_payroll_structures WHERE staff_id = ? LIMIT 1`, [staffId]);
    const oldGrossPaise = toPaise(curRows[0]?.gross_salary || 0);

    const components = b.components.map((c) => ({
      code: c.code, name: c.name, amount_paise: toPaise(c.amount), is_wage_component: Boolean(c.is_wage_component),
    }));
    const wageCheck = computeWageRule50Pct(components, 50);
    const newGrossPaise = wageCheck.totalRemunerationPaise;

    // Count locked/paid months since effective_from for automatic arrears
    const eff = new Date(b.effective_from);
    const now = new Date();
    const monthsDiff = Math.max(0, (now.getFullYear() - eff.getFullYear()) * 12 + (now.getMonth() - eff.getMonth()));
    const arrearsPaise = monthsDiff > 0 && newGrossPaise > oldGrossPaise ? (newGrossPaise - oldGrossPaise) * monthsDiff : 0;

    await conn.beginTransaction();
    const [revRes] = await conn.query(
      `INSERT INTO hr_staff_salary_revisions
       (branch_id, staff_id, effective_from, old_gross_paise, new_gross_paise, components_json, arrears_months, arrears_paise, reason, approved_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [branchId, staffId, b.effective_from, oldGrossPaise, newGrossPaise, JSON.stringify(components), monthsDiff, arrearsPaise, b.reason || 'Annual Increment', req.user?.id || null]
    );

    const getAmt = (code) => fromPaise(components.find((c) => c.code === code)?.amount_paise || 0);
    await conn.query(
      `INSERT INTO staff_payroll_structures
       (staff_id, basic_pay, basic_salary, hra, da, conveyance_allowance, special_allowance, gross_salary, components_json, statutory_wage_base_paise, wage_rule_adjusted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         basic_pay = VALUES(basic_pay), basic_salary = VALUES(basic_salary),
         hra = VALUES(hra), da = VALUES(da), conveyance_allowance = VALUES(conveyance_allowance),
         special_allowance = VALUES(special_allowance), gross_salary = VALUES(gross_salary),
         components_json = VALUES(components_json),
         statutory_wage_base_paise = VALUES(statutory_wage_base_paise),
         wage_rule_adjusted = VALUES(wage_rule_adjusted)`,
      [
        staffId, getAmt('BASIC'), getAmt('BASIC'), getAmt('HRA'), getAmt('DA'), getAmt('CONV'), getAmt('SPECIAL'),
        fromPaise(newGrossPaise), JSON.stringify(components), wageCheck.statutoryWageBasePaise, wageCheck.wageRuleAdjusted ? 1 : 0,
      ]
    );
    await conn.commit();
    conn.release();
    res.status(201).json({
      success: true,
      id: revRes.insertId,
      old_gross: fromPaise(oldGrossPaise),
      new_gross: fromPaise(newGrossPaise),
      arrears_months: monthsDiff,
      arrears_amount: fromPaise(arrearsPaise),
    });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

// ============ 3. LOANS/ADVANCES, EXPENSE CLAIMS & TAX DECLARATIONS ============
export const getLoans = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const { staff_id, status } = req.query;
    let sql = `
      SELECT l.*, sp.emp_no, TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name, sp.department
      FROM hr_staff_loans l
      JOIN staff_profiles sp ON l.staff_id = sp.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND l.branch_id = ?`; params.push(branchId); }
    if (staff_id) { sql += ` AND l.staff_id = ?`; params.push(staff_id); }
    if (status) { sql += ` AND l.status = ?`; params.push(status); }
    sql += ` ORDER BY l.created_at DESC`;
    const rows = await query(sql, params);
    res.json({
      success: true,
      loans: rows.map((r) => ({
        ...r,
        principal: fromPaise(r.principal_paise),
        monthly_emi: fromPaise(r.monthly_emi_paise),
        outstanding: fromPaise(r.outstanding_paise),
      })),
    });
  } catch (e) { next(e); }
};

export const createLoan = async (req, res, next) => {
  try {
    const b = req.body;
    const staffId = Number(b.staff_id);
    if (!staffId || !b.principal || !b.total_installments) {
      return res.status(400).json({ message: 'staff_id, principal and total_installments are required' });
    }
    const stRows = await query(`SELECT branch_id FROM staff_profiles WHERE id = ?`, [staffId]);
    if (stRows.length === 0) return res.status(404).json({ message: 'Staff not found' });

    const principalPaise = toPaise(b.principal);
    const installments = Math.max(1, Number(b.total_installments));
    const emiPaise = b.monthly_emi ? toPaise(b.monthly_emi) : Math.ceil(principalPaise / installments);
    const loanNo = `LN-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;
    const now = new Date();

    const r = await query(
      `INSERT INTO hr_staff_loans (branch_id, staff_id, loan_no, loan_type, principal_paise, monthly_emi_paise, total_installments, outstanding_paise, start_month, start_year, status, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?)`,
      [
        stRows[0].branch_id || 2, staffId, loanNo, b.loan_type || 'SALARY_ADVANCE',
        principalPaise, emiPaise, installments, principalPaise,
        Number(b.start_month || (now.getMonth() + 1)), Number(b.start_year || now.getFullYear()),
        b.reason || null,
      ]
    );
    res.status(201).json({ success: true, id: r.insertId, loan_no: loanNo, monthly_emi: fromPaise(emiPaise) });
  } catch (e) { next(e); }
};

export const decideLoan = async (req, res, next) => {
  try {
    const { decision } = req.body; // 'active' | 'cancelled'
    const nextStatus = decision === 'cancelled' || decision === 'rejected' ? 'cancelled' : 'active';
    await query(
      `UPDATE hr_staff_loans SET status = ?, approved_by = ?, approved_at = NOW() WHERE id = ? AND status = 'pending_approval'`,
      [nextStatus, req.user?.id || null, req.params.id]
    );
    res.json({ success: true, status: nextStatus });
  } catch (e) { next(e); }
};

export const getExpenseClaims = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const { staff_id, status } = req.query;
    let sql = `
      SELECT c.*, sp.emp_no, TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name, sp.department
      FROM hr_expense_claims c
      JOIN staff_profiles sp ON c.staff_id = sp.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND c.branch_id = ?`; params.push(branchId); }
    if (staff_id) { sql += ` AND c.staff_id = ?`; params.push(staff_id); }
    if (status) { sql += ` AND c.status = ?`; params.push(status); }
    sql += ` ORDER BY c.created_at DESC`;
    const rows = await query(sql, params);
    res.json({ success: true, claims: rows.map((r) => ({ ...r, amount: fromPaise(r.amount_paise) })) });
  } catch (e) { next(e); }
};

export const createExpenseClaim = async (req, res, next) => {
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
    if (!b.amount || !b.description) return res.status(400).json({ message: 'amount and description are required' });
    const claimNo = `CLM-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;
    const r = await query(
      `INSERT INTO hr_expense_claims (branch_id, staff_id, claim_no, category, claim_date, amount_paise, description, receipt_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [branchId || 2, Number(staffId), claimNo, b.category || 'TRAVEL', b.claim_date || todayStr(), toPaise(b.amount), b.description.trim(), b.receipt_url || null]
    );
    res.status(201).json({ success: true, id: r.insertId, claim_no: claimNo });
  } catch (e) { next(e); }
};

export const decideExpenseClaim = async (req, res, next) => {
  try {
    const { decision, remarks } = req.body;
    const nextStatus = decision === 'rejected' ? 'rejected' : 'approved';
    await query(
      `UPDATE hr_expense_claims SET status = ?, approved_by = ?, approved_at = NOW(), remarks = ? WHERE id = ? AND status = 'pending'`,
      [nextStatus, req.user?.id || null, remarks || null, req.params.id]
    );
    res.json({ success: true, status: nextStatus });
  } catch (e) { next(e); }
};

export const saveTaxDeclaration = async (req, res, next) => {
  try {
    const b = req.body;
    let staffId = b.staff_id;
    let branchId = resolveBranchScope(req);
    if (!staffId || !['super_admin', 'admin', 'principal', 'hr_manager', 'payroll_officer'].includes(req.user?.role)) {
      const me = await query(`SELECT id, branch_id FROM staff_profiles WHERE user_id = ? LIMIT 1`, [req.user.id]);
      if (me.length === 0) return res.status(404).json({ message: 'Staff profile not found' });
      staffId = me[0].id;
      branchId = me[0].branch_id;
    }
    const fy = b.financial_year || '2026-27';
    const regime = b.regime === 'OLD' ? 'OLD' : 'NEW';
    await query(
      `INSERT INTO hr_tax_declarations
       (branch_id, staff_id, financial_year, regime, section_80c_paise, section_80d_paise, hra_rent_paise, home_loan_interest_paise, other_exemptions_paise, proofs_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted')
       ON DUPLICATE KEY UPDATE
         regime = VALUES(regime), section_80c_paise = VALUES(section_80c_paise), section_80d_paise = VALUES(section_80d_paise),
         hra_rent_paise = VALUES(hra_rent_paise), home_loan_interest_paise = VALUES(home_loan_interest_paise),
         other_exemptions_paise = VALUES(other_exemptions_paise), proofs_json = VALUES(proofs_json), status = 'submitted'`,
      [
        branchId || 2, Number(staffId), fy, regime,
        toPaise(b.section_80c || 0), toPaise(b.section_80d || 0), toPaise(b.hra_rent || 0),
        toPaise(b.home_loan_interest || 0), toPaise(b.other_exemptions || 0),
        b.proofs ? JSON.stringify(b.proofs) : null,
      ]
    );
    await query(`UPDATE staff_profiles SET tax_regime = ? WHERE id = ?`, [regime, Number(staffId)]);
    res.json({ success: true, regime, financial_year: fy });
  } catch (e) { next(e); }
};

// ============ 4. MONTHLY PAYROLL PREVIEW, IMMUTABLE LOCKING, NEFT CSV & CHALLAN ============
export const previewMonthlyPayrollRun = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const branchId = resolveBranchScope(req) || 2;
    const payMonth = Number(req.body.month);
    const payYear = Number(req.body.year);
    if (!payMonth || !payYear) { conn.release(); return res.status(400).json({ message: 'month and year are required' }); }

    // Check immutability: LOCKED runs cannot be regenerated or overwritten
    const [existingRun] = await conn.query(
      `SELECT * FROM hr_payroll_runs WHERE branch_id = ? AND pay_month = ? AND pay_year = ? LIMIT 1 FOR UPDATE`,
      [branchId, payMonth, payYear]
    );
    if (existingRun.length > 0 && existingRun[0].status === 'LOCKED') {
      conn.release();
      return res.status(409).json({ message: `Payroll run for ${payMonth}/${payYear} is LOCKED and immutable.` });
    }

    await conn.beginTransaction();
    const runCode = existingRun[0]?.run_code || `PAY-${payYear}${String(payMonth).padStart(2, '0')}-B${branchId}`;
    let runId = existingRun[0]?.id;
    if (!runId) {
      const [insRun] = await conn.query(
        `INSERT INTO hr_payroll_runs (branch_id, run_code, pay_month, pay_year, status, generated_by) VALUES (?, ?, ?, ?, 'DRAFT', ?)`,
        [branchId, runCode, payMonth, payYear, req.user?.id || null]
      );
      runId = insRun.insertId;
    }

    const [ruleRows] = await conn.query(`SELECT * FROM hr_statutory_rules WHERE is_active = 1 ORDER BY id DESC LIMIT 1`);
    const statutoryRule = ruleRows[0] || {};
    const daysInMonth = new Date(payYear, payMonth, 0).getDate();

    const [staffList] = await conn.query(
      `SELECT sp.*, ps.basic_pay, ps.basic_salary, ps.hra, ps.da, ps.conveyance_allowance, ps.special_allowance, ps.gross_salary, ps.components_json
       FROM staff_profiles sp
       LEFT JOIN staff_payroll_structures ps ON sp.id = ps.staff_id
       WHERE sp.branch_id = ? AND sp.status = 'active'`,
      [branchId]
    );

    let sumGross = 0, sumDed = 0, sumNet = 0, sumEmpContrib = 0, sumPf = 0, sumEsi = 0, sumPt = 0, sumTds = 0;

    for (const st of staffList) {
      let earnings = [];
      if (st.components_json) {
        try { earnings = JSON.parse(st.components_json); } catch {}
      }
      if (earnings.length === 0) {
        const g = Number(st.gross_salary || 0) || 30000;
        const basic = Number(st.basic_pay || st.basic_salary || 0) || Math.round(g * 0.5);
        const da = Number(st.da || 0);
        const hra = Number(st.hra || 0) || Math.round(g * 0.3);
        const conv = Number(st.conveyance_allowance || 0);
        const sp = Number(st.special_allowance || 0) || Math.max(0, g - basic - da - hra - conv);
        earnings = [
          { code: 'BASIC', name: 'Basic Salary', amount_paise: toPaise(basic), is_wage_component: true },
          ...(da > 0 ? [{ code: 'DA', name: 'DA', amount_paise: toPaise(da), is_wage_component: true }] : []),
          { code: 'HRA', name: 'HRA', amount_paise: toPaise(hra), is_wage_component: false },
          ...(conv > 0 ? [{ code: 'CONV', name: 'Conveyance', amount_paise: toPaise(conv), is_wage_component: false }] : []),
          ...(sp > 0 ? [{ code: 'SPECIAL', name: 'Special Allowance', amount_paise: toPaise(sp), is_wage_component: false }] : []),
        ];
      }

      // Attendance LOP & Half-days + Overtime
      const [attRows] = await conn.query(
        `SELECT status, overtime_hours FROM staff_attendance WHERE staff_id = ? AND MONTH(attendance_date) = ? AND YEAR(attendance_date) = ?`,
        [st.id, payMonth, payYear]
      );
      let absentDays = 0, halfDays = 0, otHours = 0;
      for (const a of attRows) {
        if (a.status === 'absent') absentDays += 1;
        else if (a.status === 'half_day') halfDays += 1;
        otHours += Number(a.overtime_hours || 0);
      }
      const lopDays = absentDays + (halfDays * 0.5);

      // Pending arrears from salary revisions
      const [revRows] = await conn.query(
        `SELECT COALESCE(SUM(arrears_paise), 0) AS arr FROM hr_staff_salary_revisions WHERE staff_id = ? AND arrears_settled_run_id IS NULL`,
        [st.id]
      );
      const arrearsPaise = Number(revRows[0]?.arr || 0);

      // Approved unsettled expense claims
      const [clmRows] = await conn.query(
        `SELECT COALESCE(SUM(amount_paise), 0) AS clm FROM hr_expense_claims WHERE staff_id = ? AND status = 'approved' AND settled_payroll_run_id IS NULL`,
        [st.id]
      );
      const reimbursementPaise = Number(clmRows[0]?.clm || 0);

      // Active loans EMI due for this period
      const [loanRows] = await conn.query(
        `SELECT * FROM hr_staff_loans WHERE staff_id = ? AND status = 'active' AND outstanding_paise > 0 AND (start_year < ? OR (start_year = ? AND start_month <= ?))`,
        [st.id, payYear, payYear, payMonth]
      );
      const loanEmiPaise = loanRows.reduce((s, l) => s + Math.min(Number(l.outstanding_paise), Number(l.monthly_emi_paise)), 0);

      // Tax declaration
      const [taxRows] = await conn.query(`SELECT * FROM hr_tax_declarations WHERE staff_id = ? ORDER BY updated_at DESC LIMIT 1`, [st.id]);

      const calc = calculatePayslipPaise({
        earnings,
        daysInMonth,
        lopDays,
        arrearsPaise,
        reimbursementPaise,
        loanEmiPaise,
        statutoryRule,
        employee: st,
        taxDeclaration: taxRows[0] || {},
      });

      const getEarnRupee = (code) => fromPaise(calc.proRatedEarnings.find((e) => e.code === code)?.amount_paise || 0);
      const allowancesRupee = fromPaise(
        calc.proRatedEarnings.filter((e) => !['BASIC', 'HRA'].includes(e.code)).reduce((s, e) => s + e.amount_paise, 0)
      );

      await conn.query(
        `INSERT INTO staff_payslips
         (payroll_run_id, branch_id, staff_id, pay_month, pay_year, total_days_in_month, paid_days, lop_days, half_days,
          lop_amount, basic_earned, hra_earned, allowances_total, gross_earned, pf_amount, esi_amount, pt_amount, tds_amount,
          total_deductions, net_salary, statutory_wage_base_paise, wage_rule_adjusted, arrears_paise, reimbursement_paise,
          loan_emi_paise, employer_pf_paise, employer_esi_paise, gratuity_accrual_paise, overtime_hours, overtime_paise,
          earnings_breakdown_json, deductions_breakdown_json, payment_status, is_locked)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0)
         ON DUPLICATE KEY UPDATE
           payroll_run_id = VALUES(payroll_run_id),
           total_days_in_month = VALUES(total_days_in_month), paid_days = VALUES(paid_days),
           lop_days = VALUES(lop_days), half_days = VALUES(half_days), lop_amount = VALUES(lop_amount),
           basic_earned = VALUES(basic_earned), hra_earned = VALUES(hra_earned),
           allowances_total = VALUES(allowances_total), gross_earned = VALUES(gross_earned),
           pf_amount = VALUES(pf_amount), esi_amount = VALUES(esi_amount),
           pt_amount = VALUES(pt_amount), tds_amount = VALUES(tds_amount),
           total_deductions = VALUES(total_deductions), net_salary = VALUES(net_salary),
           statutory_wage_base_paise = VALUES(statutory_wage_base_paise), wage_rule_adjusted = VALUES(wage_rule_adjusted),
           arrears_paise = VALUES(arrears_paise), reimbursement_paise = VALUES(reimbursement_paise),
           loan_emi_paise = VALUES(loan_emi_paise), employer_pf_paise = VALUES(employer_pf_paise),
           employer_esi_paise = VALUES(employer_esi_paise), gratuity_accrual_paise = VALUES(gratuity_accrual_paise),
           earnings_breakdown_json = VALUES(earnings_breakdown_json), deductions_breakdown_json = VALUES(deductions_breakdown_json)`,
        [
          runId, branchId, st.id, payMonth, payYear, daysInMonth, calc.paidDays, calc.lopDays, halfDays,
          fromPaise(calc.lopDeductionPaise), getEarnRupee('BASIC'), getEarnRupee('HRA'), allowancesRupee,
          fromPaise(calc.totalGrossPaise), fromPaise(calc.pfAmountPaise), fromPaise(calc.esiAmountPaise),
          fromPaise(calc.ptAmountPaise), fromPaise(calc.tdsAmountPaise),
          fromPaise(calc.totalDeductionsPaise), fromPaise(calc.netSalaryPaise),
          calc.earnedStatutoryWageBasePaise, calc.wageRuleAdjusted ? 1 : 0,
          arrearsPaise, reimbursementPaise, loanEmiPaise,
          calc.employerPfPaise, calc.employerEsiPaise, calc.gratuityAccrualPaise, otHours, 0,
          JSON.stringify(calc.proRatedEarnings),
          JSON.stringify({ pf: calc.pfAmountPaise, esi: calc.esiAmountPaise, pt: calc.ptAmountPaise, tds: calc.tdsAmountPaise, loan_emi: loanEmiPaise }),
        ]
      );

      sumGross += calc.totalGrossPaise;
      sumDed += calc.totalDeductionsPaise;
      sumNet += calc.netSalaryPaise;
      sumEmpContrib += calc.employerContribPaise;
      sumPf += calc.pfAmountPaise;
      sumEsi += calc.esiAmountPaise;
      sumPt += calc.ptAmountPaise;
      sumTds += calc.tdsAmountPaise;
    }

    await conn.query(
      `UPDATE hr_payroll_runs SET
         staff_count = ?, total_gross_paise = ?, total_deductions_paise = ?, total_net_paise = ?,
         total_employer_contrib_paise = ?, total_pf_paise = ?, total_esi_paise = ?, total_pt_paise = ?, total_tds_paise = ?
       WHERE id = ?`,
      [staffList.length, sumGross, sumDed, sumNet, sumEmpContrib, sumPf, sumEsi, sumPt, sumTds, runId]
    );

    await conn.commit();
    conn.release();
    res.json({
      success: true,
      run_id: runId,
      run_code: runCode,
      status: 'DRAFT',
      staff_count: staffList.length,
      total_gross: fromPaise(sumGross),
      total_deductions: fromPaise(sumDed),
      total_net: fromPaise(sumNet),
    });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const getPayrollRuns = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const rows = await query(
      `SELECT r.*, b.name AS branch_name, u1.name AS generated_by_name, u2.name AS locked_by_name
       FROM hr_payroll_runs r
       LEFT JOIN branches b ON r.branch_id = b.id
       LEFT JOIN users u1 ON r.generated_by = u1.id
       LEFT JOIN users u2 ON r.locked_by = u2.id
       WHERE 1=1 ${branchId ? 'AND r.branch_id = ?' : ''}
       ORDER BY r.pay_year DESC, r.pay_month DESC`,
      branchId ? [branchId] : []
    );
    res.json({
      success: true,
      runs: rows.map((r) => ({
        ...r,
        total_gross: fromPaise(r.total_gross_paise),
        total_deductions: fromPaise(r.total_deductions_paise),
        total_net: fromPaise(r.total_net_paise),
        total_pf: fromPaise(r.total_pf_paise),
        total_esi: fromPaise(r.total_esi_paise),
        total_pt: fromPaise(r.total_pt_paise),
        total_tds: fromPaise(r.total_tds_paise),
      })),
    });
  } catch (e) { next(e); }
};

export const getPayrollRunDetail = async (req, res, next) => {
  try {
    const [run] = await query(`SELECT r.*, b.name AS branch_name FROM hr_payroll_runs r LEFT JOIN branches b ON r.branch_id = b.id WHERE r.id = ?`, [req.params.id]);
    if (!run) return res.status(404).json({ message: 'Payroll run not found' });
    const slips = await query(
      `SELECT spay.*, sp.emp_no, sp.staff_category, sp.department, sp.designation, sp.bank_name, sp.account_no, sp.ifsc_code,
              TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name
       FROM staff_payslips spay
       JOIN staff_profiles sp ON spay.staff_id = sp.id
       WHERE spay.payroll_run_id = ?
       ORDER BY sp.first_name ASC`,
      [run.id]
    );
    res.json({
      success: true,
      run: { ...run, total_gross: fromPaise(run.total_gross_paise), total_net: fromPaise(run.total_net_paise) },
      payslips: slips.map((s) => ({ ...s, bank_account_masked: maskAccountNo(s.account_no) })),
    });
  } catch (e) { next(e); }
};

/** Immutable Payroll Lock inside transaction: locks payslips, deducts Loan EMIs, settles Claims & Arrears */
export const lockPayrollRun = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [runRows] = await conn.query(`SELECT * FROM hr_payroll_runs WHERE id = ? FOR UPDATE`, [req.params.id]);
    if (runRows.length === 0) { await conn.rollback(); conn.release(); return res.status(404).json({ message: 'Payroll run not found' }); }
    const run = runRows[0];
    if (run.status === 'LOCKED') {
      await conn.rollback(); conn.release();
      return res.status(409).json({ message: 'Payroll run is already LOCKED' });
    }

    const [slips] = await conn.query(`SELECT * FROM staff_payslips WHERE payroll_run_id = ? FOR UPDATE`, [run.id]);
    for (const slip of slips) {
      // 1. Deduct active loans atomically
      if (Number(slip.loan_emi_paise) > 0) {
        const [loans] = await conn.query(
          `SELECT * FROM hr_staff_loans WHERE staff_id = ? AND status = 'active' AND outstanding_paise > 0 AND (start_year < ? OR (start_year = ? AND start_month <= ?)) FOR UPDATE`,
          [slip.staff_id, run.pay_year, run.pay_year, run.pay_month]
        );
        for (const loan of loans) {
          const deduct = Math.min(Number(loan.outstanding_paise), Number(loan.monthly_emi_paise));
          if (deduct <= 0) continue;
          const nextOut = Math.max(0, Number(loan.outstanding_paise) - deduct);
          const nextPaidInst = Number(loan.paid_installments || 0) + 1;
          await conn.query(
            `UPDATE hr_staff_loans SET outstanding_paise = ?, paid_installments = ?, status = ? WHERE id = ?`,
            [nextOut, nextPaidInst, nextOut === 0 ? 'completed' : 'active', loan.id]
          );
          await conn.query(
            `INSERT INTO hr_loan_repayments (loan_id, payroll_run_id, payslip_id, installment_no, amount_paise, pay_month, pay_year)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [loan.id, run.id, slip.id, nextPaidInst, deduct, run.pay_month, run.pay_year]
          );
        }
      }

      // 2. Mark approved expense claims reimbursed & arrears settled
      await conn.query(
        `UPDATE hr_expense_claims SET status = 'reimbursed', settled_payroll_run_id = ? WHERE staff_id = ? AND status = 'approved' AND settled_payroll_run_id IS NULL`,
        [run.id, slip.staff_id]
      );
      await conn.query(
        `UPDATE hr_staff_salary_revisions SET arrears_settled_run_id = ? WHERE staff_id = ? AND arrears_settled_run_id IS NULL`,
        [run.id, slip.staff_id]
      );
    }

    await conn.query(
      `UPDATE staff_payslips SET is_locked = 1, payment_status = 'processed' WHERE payroll_run_id = ?`,
      [run.id]
    );
    await conn.query(
      `UPDATE hr_payroll_runs SET status = 'LOCKED', locked_by = ?, locked_at = NOW() WHERE id = ?`,
      [req.user?.id || null, run.id]
    );

    await conn.commit();
    conn.release();
    res.json({ success: true, status: 'LOCKED', run_id: run.id, locked_payslips: slips.length });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

/** Bank NEFT/RTGS Payout File (CSV export with full beneficiary account/IFSC only for Payroll/Admin) */
export const exportBankNeftCsv = async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT sp.emp_no, TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name,
              sp.bank_name, sp.account_no, sp.ifsc_code, spay.net_salary
       FROM staff_payslips spay
       JOIN staff_profiles sp ON spay.staff_id = sp.id
       WHERE spay.payroll_run_id = ? AND spay.net_salary > 0
       ORDER BY sp.emp_no ASC`,
      [req.params.id]
    );
    const header = 'EmpNo,BeneficiaryName,BankName,AccountNumber,IFSC,NetAmountINR,PaymentMode';
    const csvLines = rows.map((r) => [
      r.emp_no,
      `"${(r.staff_name || '').replace(/"/g, '""')}"`,
      `"${(r.bank_name || '').replace(/"/g, '""')}"`,
      r.account_no || '',
      r.ifsc_code || '',
      Number(r.net_salary || 0).toFixed(2),
      Number(r.net_salary) >= 200000 ? 'RTGS' : 'NEFT',
    ].join(','));
    res.json({ success: true, filename: `neft_payout_run_${req.params.id}.csv`, csv: [header, ...csvLines].join('\n'), count: rows.length });
  } catch (e) { next(e); }
};
