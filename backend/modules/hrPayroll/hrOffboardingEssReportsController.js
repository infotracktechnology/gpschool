import { pool, query } from '../../config/database.js';
import { resolveBranchScope } from './hrProfileAttendanceController.js';
import {
  toPaise,
  fromPaise,
  computeGratuity,
  maskPan,
  maskAadhaar,
  maskAccountNo,
} from './payrollMathEngine.js';

const todayStr = () => new Date().toISOString().slice(0, 10);

const getSelfStaffProfile = async (req) => {
  const rows = await query(
    `SELECT sp.*, u.name AS user_name, u.role AS user_role, u.username, b.name AS branch_name, b.code AS branch_code, b.address AS branch_address,
            sh.name AS shift_name, sh.start_time, sh.end_time
     FROM staff_profiles sp
     LEFT JOIN users u ON sp.user_id = u.id
     LEFT JOIN branches b ON sp.branch_id = b.id
     LEFT JOIN hr_shifts sh ON sp.shift_id = sh.id
     WHERE sp.user_id = ? LIMIT 1`,
    [req.user.id]
  );
  return rows[0] || null;
};

// ============ 1. OFFBOARDING, CLEARANCE HOOK & F&F SETTLEMENT ============
export const getSeparations = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const { status } = req.query;
    let sql = `
      SELECT s.*, sp.emp_no, sp.staff_category, sp.employment_category, sp.department, sp.designation, sp.joining_date,
             TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name
      FROM hr_separations s
      JOIN staff_profiles sp ON s.staff_id = sp.id
      WHERE 1=1`;
    const params = [];
    if (branchId) { sql += ` AND s.branch_id = ?`; params.push(branchId); }
    if (status) { sql += ` AND s.status = ?`; params.push(status); }
    sql += ` ORDER BY s.created_at DESC`;
    const rows = await query(sql, params);
    res.json({
      success: true,
      separations: rows.map((r) => ({
        ...r,
        pending_recovery: fromPaise(r.pending_recovery_paise),
        leave_encash_amount: fromPaise(r.leave_encash_paise),
        gratuity_amount: fromPaise(r.gratuity_paise),
        pending_salary: fromPaise(r.pending_salary_paise),
        notice_recovery: fromPaise(r.notice_recovery_paise),
        fnf_net: fromPaise(r.fnf_net_paise),
      })),
    });
  } catch (e) { next(e); }
};

export const initiateSeparation = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const b = req.body;
    if (!b.staff_id || !b.resignation_date || !b.last_working_day) {
      conn.release();
      return res.status(400).json({ message: 'staff_id, resignation_date and last_working_day are required' });
    }

    const [stRows] = await conn.query(
      `SELECT sp.*, ps.basic_pay, ps.basic_salary, ps.gross_salary, ps.statutory_wage_base_paise
       FROM staff_profiles sp
       LEFT JOIN staff_payroll_structures ps ON sp.id = ps.staff_id
       WHERE sp.id = ? LIMIT 1`,
      [Number(b.staff_id)]
    );
    if (stRows.length === 0) { conn.release(); return res.status(404).json({ message: 'Employee not found' }); }
    const emp = stRows[0];

    const noticeReqDays = Number(b.notice_period_days ?? emp.notice_period_days ?? 30);
    const resigDate = new Date(b.resignation_date);
    const lwdDate = new Date(b.last_working_day);
    const actualNoticeDays = Math.max(0, Math.floor((lwdDate.getTime() - resigDate.getTime()) / 86400000));
    const shortfallDays = Math.max(0, noticeReqDays - actualNoticeDays);

    // Query encashable leave balance (EL)
    const [balRows] = await conn.query(
      `SELECT SUM(GREATEST(0, COALESCE(slb.total_allocated, slb.allocated, 0) - COALESCE(slb.used_days, slb.used, 0))) AS encash_days
       FROM staff_leave_balances slb
       JOIN staff_leave_types slt ON slb.leave_type_id = slt.id
       WHERE slb.staff_id = ? AND (slt.encashable = 1 OR slt.code = 'EL')`,
      [emp.id]
    );
    const encashDays = Number(b.leave_encash_days ?? balRows[0]?.encash_days ?? 0);

    const monthlyGrossPaise = toPaise(emp.gross_salary || 30000);
    const monthlyWagePaise = Number(emp.statutory_wage_base_paise || 0) || toPaise(emp.basic_pay || emp.basic_salary || 15000);
    const perDayGrossPaise = Math.round(monthlyGrossPaise / 30);
    const perDayBasicPaise = Math.round(monthlyWagePaise / 26);

    const leaveEncashPaise = Math.round(perDayBasicPaise * encashDays);
    const noticeRecoveryPaise = Math.round(perDayGrossPaise * shortfallDays);

    const [ruleRows] = await conn.query(`SELECT * FROM hr_statutory_rules WHERE is_active = 1 LIMIT 1`);
    const rule = ruleRows[0] || {};
    const grat = computeGratuity({
      lastDrawnWagePaise: monthlyWagePaise,
      joiningDate: emp.joining_date,
      separationDate: b.last_working_day,
      employmentCategory: emp.employment_category || 'PERMANENT',
      permMinYears: Number(rule.gratuity_perm_years || 5),
      fixedTermMinYears: Number(rule.gratuity_fixed_term_years || 1),
    });

    // Cross-module clearance auto-check against Inventory Fixed Assets & Active Loans
    let itClearance = 'cleared';
    const [assetCustody] = await conn.query(
      `SELECT COUNT(*) AS c FROM inventory_assets WHERE custodian_staff_id = ? AND status NOT IN ('disposed')`,
      [emp.id]
    ).catch(() => [[{ c: 0 }]]);
    const [activeLoans] = await conn.query(
      `SELECT COALESCE(SUM(outstanding_paise), 0) AS loan_due FROM hr_staff_loans WHERE staff_id = ? AND status = 'active'`,
      [emp.id]
    );
    if (Number(assetCustody[0]?.c || 0) > 0) itClearance = 'dues_pending';
    const loanDuePaise = Number(activeLoans[0]?.loan_due || 0);
    const finClearance = loanDuePaise > 0 ? 'dues_pending' : 'pending';

    const pendingSalaryPaise = toPaise(b.pending_salary || 0);
    const pendingRecoveryPaise = loanDuePaise + toPaise(b.pending_recovery || 0);
    const fnfNetPaise = Math.max(0, pendingSalaryPaise + leaveEncashPaise + grat.gratuityPaise - noticeRecoveryPaise - pendingRecoveryPaise);

    const sepNo = `SEP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;

    await conn.beginTransaction();
    const [ins] = await conn.query(
      `INSERT INTO hr_separations
       (branch_id, staff_id, separation_no, separation_type, resignation_date, notice_period_days, last_working_day,
        notice_shortfall_days, status, clearance_it_inventory, clearance_library, clearance_hostel_store, clearance_finance,
        pending_recovery_paise, leave_encash_days, leave_encash_paise, gratuity_eligible, gratuity_paise, pending_salary_paise,
        notice_recovery_paise, fnf_net_paise, remarks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'clearance_pending', ?, 'pending', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        emp.branch_id || 2, emp.id, sepNo, b.separation_type || 'RESIGNATION',
        b.resignation_date, noticeReqDays, b.last_working_day, shortfallDays,
        itClearance, finClearance, pendingRecoveryPaise,
        encashDays, leaveEncashPaise, grat.eligible ? 1 : 0, grat.gratuityPaise,
        pendingSalaryPaise, noticeRecoveryPaise, fnfNetPaise, b.remarks || null,
      ]
    );

    await conn.query(
      `UPDATE staff_profiles SET resignation_date = ?, last_working_day = ? WHERE id = ?`,
      [b.resignation_date, b.last_working_day, emp.id]
    );
    await conn.commit();
    conn.release();

    res.status(201).json({
      success: true,
      id: ins.insertId,
      separation_no: sepNo,
      notice_shortfall_days: shortfallDays,
      gratuity_eligible: grat.eligible,
      gratuity_amount: fromPaise(grat.gratuityPaise),
      leave_encash_amount: fromPaise(leaveEncashPaise),
      fnf_net: fromPaise(fnfNetPaise),
    });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

export const updateSeparationClearance = async (req, res, next) => {
  try {
    const b = req.body;
    const rows = await query(`SELECT * FROM hr_separations WHERE id = ?`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Separation record not found' });
    const s = rows[0];

    const itSt = b.clearance_it_inventory || s.clearance_it_inventory;
    const libSt = b.clearance_library || s.clearance_library;
    const hostSt = b.clearance_hostel_store || s.clearance_hostel_store;
    const finSt = b.clearance_finance || s.clearance_finance;
    const recovery = b.pending_recovery !== undefined ? toPaise(b.pending_recovery) : Number(s.pending_recovery_paise);
    const pendingSal = b.pending_salary !== undefined ? toPaise(b.pending_salary) : Number(s.pending_salary_paise);

    const allCleared = [itSt, libSt, hostSt, finSt].every((x) => x === 'cleared');
    const nextStatus = s.status === 'settled' ? 'settled' : (allCleared ? 'cleared' : 'clearance_pending');
    const fnfNet = Math.max(0, pendingSal + Number(s.leave_encash_paise) + Number(s.gratuity_paise) - Number(s.notice_recovery_paise) - recovery);

    await query(
      `UPDATE hr_separations SET
         clearance_it_inventory = ?, clearance_library = ?, clearance_hostel_store = ?, clearance_finance = ?,
         pending_recovery_paise = ?, pending_salary_paise = ?, fnf_net_paise = ?, status = ?, remarks = COALESCE(?, remarks)
       WHERE id = ?`,
      [itSt, libSt, hostSt, finSt, recovery, pendingSal, fnfNet, nextStatus, b.remarks || null, s.id]
    );
    res.json({ success: true, status: nextStatus, fnf_net: fromPaise(fnfNet) });
  } catch (e) { next(e); }
};

export const settleSeparationFnF = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const rows = await query(`SELECT * FROM hr_separations WHERE id = ?`, [req.params.id]);
    if (rows.length === 0) { conn.release(); return res.status(404).json({ message: 'Separation record not found' }); }
    const s = rows[0];
    if (s.status === 'settled') { conn.release(); return res.status(409).json({ message: 'F&F already settled' }); }

    const allCleared = [s.clearance_it_inventory, s.clearance_library, s.clearance_hostel_store, s.clearance_finance].every((x) => x === 'cleared');
    if (!allCleared) {
      conn.release();
      return res.status(400).json({ message: 'Cannot release F&F settlement until IT/Inventory, Library, Hostel/Store, and Finance clearances are marked cleared.' });
    }

    await conn.beginTransaction();
    await conn.query(
      `UPDATE hr_separations SET status = 'settled', approved_by = ?, settled_at = NOW() WHERE id = ?`,
      [req.user?.id || null, s.id]
    );
    await conn.query(
      `UPDATE staff_profiles SET status = ? WHERE id = ?`,
      [s.separation_type === 'TERMINATION' ? 'terminated' : 'resigned', s.staff_id]
    );
    await conn.query(
      `UPDATE hr_staff_loans SET status = 'completed', outstanding_paise = 0 WHERE staff_id = ? AND status = 'active'`,
      [s.staff_id]
    );
    await conn.commit();
    conn.release();
    res.json({ success: true, status: 'settled', fnf_net: fromPaise(s.fnf_net_paise) });
  } catch (e) { await conn.rollback(); conn.release(); next(e); }
};

// ============ 2. EMPLOYEE SELF-SERVICE (ESS) STRICTLY SCOPED TO SELF ============
export const getEssOverview = async (req, res, next) => {
  try {
    const staff = await getSelfStaffProfile(req);
    if (!staff) return res.status(404).json({ message: 'No linked staff profile found for user' });

    const [balances, leaves, regularizations, payslips, taxDecl, claims, loans] = await Promise.all([
      query(
        `SELECT slb.*, slt.code AS leave_type_code, slt.name AS leave_type_name,
                GREATEST(0, COALESCE(slb.total_allocated, slb.allocated, 0) - COALESCE(slb.used_days, slb.used, 0) - COALESCE(slb.pending_days, slb.pending, 0)) AS available_balance
         FROM staff_leave_balances slb
         JOIN staff_leave_types slt ON slb.leave_type_id = slt.id
         WHERE slb.staff_id = ? ORDER BY slt.id ASC`,
        [staff.id]
      ),
      query(
        `SELECT sla.*, slt.code AS leave_type_code, slt.name AS leave_type_name
         FROM staff_leave_applications sla JOIN staff_leave_types slt ON sla.leave_type_id = slt.id
         WHERE sla.staff_id = ? ORDER BY sla.created_at DESC LIMIT 30`,
        [staff.id]
      ),
      query(`SELECT * FROM hr_attendance_regularizations WHERE staff_id = ? ORDER BY created_at DESC LIMIT 20`, [staff.id]),
      query(`SELECT * FROM staff_payslips WHERE staff_id = ? ORDER BY pay_year DESC, pay_month DESC LIMIT 24`, [staff.id]),
      query(`SELECT * FROM hr_tax_declarations WHERE staff_id = ? ORDER BY updated_at DESC LIMIT 1`, [staff.id]),
      query(`SELECT * FROM hr_expense_claims WHERE staff_id = ? ORDER BY created_at DESC LIMIT 20`, [staff.id]),
      query(`SELECT * FROM hr_staff_loans WHERE staff_id = ? ORDER BY created_at DESC`, [staff.id]),
    ]);

    res.json({
      success: true,
      profile: {
        ...staff,
        pan_masked: maskPan(staff.pan_no),
        aadhaar_masked: maskAadhaar(staff.aadhaar_last4 || staff.aadhaar_no),
        account_masked: maskAccountNo(staff.account_no),
      },
      leave_balances: balances,
      leave_applications: leaves,
      regularizations,
      payslips,
      tax_declaration: taxDecl[0] || null,
      expense_claims: claims.map((c) => ({ ...c, amount: fromPaise(c.amount_paise) })),
      loans: loans.map((l) => ({ ...l, principal: fromPaise(l.principal_paise), outstanding: fromPaise(l.outstanding_paise), monthly_emi: fromPaise(l.monthly_emi_paise) })),
    });
  } catch (e) { next(e); }
};

export const getEssAttendance = async (req, res, next) => {
  try {
    const staff = await getSelfStaffProfile(req);
    if (!staff) return res.status(404).json({ message: 'No linked staff profile found' });
    const month = Number(req.query.month) || (new Date().getMonth() + 1);
    const year = Number(req.query.year) || new Date().getFullYear();

    const logs = await query(
      `SELECT * FROM staff_attendance WHERE staff_id = ? AND MONTH(attendance_date) = ? AND YEAR(attendance_date) = ? ORDER BY attendance_date DESC`,
      [staff.id, month, year]
    );
    const bioLogs = await query(
      `SELECT * FROM hr_biometric_logs WHERE staff_id = ? AND MONTH(punch_time) = ? AND YEAR(punch_time) = ? ORDER BY punch_time DESC LIMIT 100`,
      [staff.id, month, year]
    );
    res.json({ success: true, month, year, attendance_logs: logs, punch_logs: bioLogs });
  } catch (e) { next(e); }
};

// ============ 3. HR & PAYROLL MIS REPORTS ============
export const getHrReports = async (req, res, next) => {
  try {
    const branchId = resolveBranchScope(req);
    const month = Number(req.query.month) || (new Date().getMonth() + 1);
    const year = Number(req.query.year) || new Date().getFullYear();

    // 1. Monthly Payroll Register
    const payrollRegister = await query(
      `SELECT spay.*, sp.emp_no, sp.staff_category, sp.department, sp.designation,
              TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name,
              sp.pf_uan_no, sp.esi_no
       FROM staff_payslips spay
       JOIN staff_profiles sp ON spay.staff_id = sp.id
       WHERE spay.pay_month = ? AND spay.pay_year = ? ${branchId ? 'AND spay.branch_id = ?' : ''}
       ORDER BY sp.department ASC, sp.first_name ASC`,
      branchId ? [month, year, branchId] : [month, year]
    );

    // 2. Department Cost Summary
    const deptCostSummary = await query(
      `SELECT COALESCE(sp.department, 'Unassigned') AS department,
              COUNT(*) AS staff_count,
              SUM(spay.gross_earned) AS total_gross,
              SUM(spay.total_deductions) AS total_deductions,
              SUM(spay.net_salary) AS total_net,
              SUM(spay.employer_pf_paise + spay.employer_esi_paise + spay.gratuity_accrual_paise) / 100 AS total_employer_cost
       FROM staff_payslips spay
       JOIN staff_profiles sp ON spay.staff_id = sp.id
       WHERE spay.pay_month = ? AND spay.pay_year = ? ${branchId ? 'AND spay.branch_id = ?' : ''}
       GROUP BY COALESCE(sp.department, 'Unassigned') ORDER BY total_gross DESC`,
      branchId ? [month, year, branchId] : [month, year]
    );

    // 3. LOP & Overtime Report
    const lopOvertimeReport = await query(
      `SELECT sp.id AS staff_id, sp.emp_no, TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name, sp.department,
              SUM(CASE WHEN sa.status = 'absent' THEN 1 ELSE 0 END) AS absent_days,
              SUM(CASE WHEN sa.status = 'half_day' THEN 1 ELSE 0 END) AS half_days,
              SUM(CASE WHEN sa.status = 'late' THEN 1 ELSE 0 END) AS late_days,
              COALESCE(SUM(sa.overtime_hours), 0) AS overtime_hours
       FROM staff_profiles sp
       LEFT JOIN staff_attendance sa ON sa.staff_id = sp.id AND MONTH(sa.attendance_date) = ? AND YEAR(sa.attendance_date) = ?
       WHERE sp.status = 'active' ${branchId ? 'AND sp.branch_id = ?' : ''}
       GROUP BY sp.id
       HAVING absent_days > 0 OR half_days > 0 OR late_days > 0 OR overtime_hours > 0
       ORDER BY absent_days DESC`,
      branchId ? [month, year, branchId] : [month, year]
    );

    // 4. Expiring Background Checks & Teaching Certifications
    const complianceAlerts = await query(
      `SELECT sp.id, sp.emp_no, TRIM(CONCAT(sp.first_name,' ',COALESCE(sp.last_name,''))) AS staff_name,
              sp.staff_category, sp.department, sp.pocso_status, sp.police_verification_status,
              sp.teaching_cert_no, sp.teaching_cert_expiry, sp.contract_end_date
       FROM staff_profiles sp
       WHERE sp.status = 'active' ${branchId ? 'AND sp.branch_id = ?' : ''}
         AND (sp.pocso_status IN ('pending','flagged','expired')
           OR sp.police_verification_status IN ('pending','flagged','expired')
           OR (sp.teaching_cert_expiry IS NOT NULL AND sp.teaching_cert_expiry <= DATE_ADD(CURDATE(), INTERVAL 60 DAY))
           OR (sp.contract_end_date IS NOT NULL AND sp.contract_end_date <= DATE_ADD(CURDATE(), INTERVAL 45 DAY)))
       ORDER BY sp.first_name ASC`,
      branchId ? [branchId] : []
    );

    // 5. Statutory Challan Totals (PF ECR, ESIC, PT, TDS)
    const statutoryChallan = payrollRegister.reduce((acc, r) => ({
      employee_pf: acc.employee_pf + (Number(r.pf_amount) || 0),
      employer_pf: acc.employer_pf + fromPaise(r.employer_pf_paise || 0),
      employee_esi: acc.employee_esi + (Number(r.esi_amount) || 0),
      employer_esi: acc.employer_esi + fromPaise(r.employer_esi_paise || 0),
      pt_total: acc.pt_total + (Number(r.pt_amount) || 0),
      tds_total: acc.tds_total + (Number(r.tds_amount) || 0),
    }), { employee_pf: 0, employer_pf: 0, employee_esi: 0, employer_esi: 0, pt_total: 0, tds_total: 0 });

    res.json({
      success: true,
      month,
      year,
      payroll_register: payrollRegister,
      department_cost_summary: deptCostSummary,
      lop_overtime_report: lopOvertimeReport,
      compliance_alerts: complianceAlerts,
      statutory_challan: statutoryChallan,
    });
  } catch (e) { next(e); }
};
