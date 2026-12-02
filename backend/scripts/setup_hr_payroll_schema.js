import 'dotenv/config';
import { pool } from '../config/database.js';
import {
  DEFAULT_PT_SLABS,
  DEFAULT_NEW_TDS_SLABS,
  DEFAULT_OLD_TDS_SLABS,
} from '../modules/hrPayroll/payrollMathEngine.js';

async function columnExists(table, col) {
  const [rows] = await pool.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [col]);
  return rows.length > 0;
}

async function addColIfMissing(table, col, defSql) {
  if (!(await columnExists(table, col))) {
    await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN ${col} ${defSql}`);
  }
}

export async function runHrPayrollMigration() {
  console.log('Starting HR & Payroll schema migration...');

  // 1. Extend users.role with hr_manager, payroll_officer, hod
  await pool.query(`
    ALTER TABLE users MODIFY COLUMN role ENUM(
      'super_admin','admin','principal','teacher','staff','student','parent','coordinator',
      'transport_manager','driver','attendant',
      'hostel_warden','mess_manager','security_gatekeeper',
      'store_manager','procurement_officer','department_head','auditor',
      'hr_manager','payroll_officer','hod'
    ) NOT NULL DEFAULT 'staff'
  `);

  // 2. Extend staff_profiles with categories, compliance vault, statutory toggles, manager & offboarding dates
  await addColIfMissing('staff_profiles', 'staff_category', `ENUM('TEACHING','NON_TEACHING','ADMIN','SUPPORT','CONTRACT_VISITING') NOT NULL DEFAULT 'TEACHING' AFTER staff_type`);
  await addColIfMissing('staff_profiles', 'employment_category', `ENUM('PERMANENT','PROBATION','FIXED_TERM','VISITING') NOT NULL DEFAULT 'PERMANENT' AFTER employment_type`);
  await addColIfMissing('staff_profiles', 'reporting_manager_id', `INT NULL AFTER department`);
  await addColIfMissing('staff_profiles', 'shift_id', `INT NULL AFTER reporting_manager_id`);
  await addColIfMissing('staff_profiles', 'confirmation_date', `DATE NULL AFTER joining_date`);
  await addColIfMissing('staff_profiles', 'contract_end_date', `DATE NULL AFTER confirmation_date`);
  await addColIfMissing('staff_profiles', 'resignation_date', `DATE NULL AFTER contract_end_date`);
  await addColIfMissing('staff_profiles', 'last_working_day', `DATE NULL AFTER resignation_date`);
  await addColIfMissing('staff_profiles', 'notice_period_days', `INT NOT NULL DEFAULT 30 AFTER last_working_day`);
  await addColIfMissing('staff_profiles', 'pocso_status', `ENUM('pending','verified','flagged','expired') NOT NULL DEFAULT 'pending'`);
  await addColIfMissing('staff_profiles', 'pocso_verified_date', `DATE NULL`);
  await addColIfMissing('staff_profiles', 'police_verification_status', `ENUM('pending','verified','flagged','expired') NOT NULL DEFAULT 'pending'`);
  await addColIfMissing('staff_profiles', 'police_verified_date', `DATE NULL`);
  await addColIfMissing('staff_profiles', 'teaching_cert_no', `VARCHAR(80) NULL`);
  await addColIfMissing('staff_profiles', 'teaching_cert_expiry', `DATE NULL`);
  await addColIfMissing('staff_profiles', 'aadhaar_encrypted_ref', `VARCHAR(120) NULL`);
  await addColIfMissing('staff_profiles', 'aadhaar_last4', `VARCHAR(4) NULL`);
  await addColIfMissing('staff_profiles', 'tax_regime', `ENUM('NEW','OLD') NOT NULL DEFAULT 'NEW'`);
  await addColIfMissing('staff_profiles', 'epf_wage_ceiling_opt', `TINYINT(1) NOT NULL DEFAULT 1`);
  await addColIfMissing('staff_profiles', 'esic_applicable', `TINYINT(1) NOT NULL DEFAULT 1`);
  await addColIfMissing('staff_profiles', 'appointment_letter_no', `VARCHAR(60) NULL`);
  await addColIfMissing('staff_profiles', 'appointment_issued_at', `DATE NULL`);

  // 3. Shifts & Attendance Regularization + Biometric Log Inbox
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_shifts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NULL,
      shift_code VARCHAR(30) NOT NULL UNIQUE,
      name VARCHAR(120) NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      grace_minutes INT NOT NULL DEFAULT 15,
      half_day_hours DECIMAL(4,2) NOT NULL DEFAULT 4.00,
      full_day_hours DECIMAL(4,2) NOT NULL DEFAULT 8.00,
      is_split_shift TINYINT(1) NOT NULL DEFAULT 0,
      split_start_time TIME NULL,
      split_end_time TIME NULL,
      is_night_shift TINYINT(1) NOT NULL DEFAULT 0,
      week_off_days VARCHAR(60) NOT NULL DEFAULT 'Sunday',
      status ENUM('active','inactive') NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  const shiftSeeds = [
    ['SHF-SCHOOL-DAY', 'School Day Shift', '08:00:00', '16:00:00', 15, 4.0, 8.0, 0, null, null, 0, 'Sunday'],
    ['SHF-ADMIN', 'Admin Office Shift', '09:00:00', '17:30:00', 15, 4.25, 8.5, 0, null, null, 0, 'Sunday'],
    ['SHF-TRANS-SPLIT', 'Transport Split Shift', '06:30:00', '09:30:00', 10, 3.0, 6.0, 1, '14:30:00', '17:30:00', 0, 'Sunday'],
    ['SHF-HOSTEL-NIGHT', 'Hostel Night Shift', '20:00:00', '06:00:00', 15, 5.0, 10.0, 0, null, null, 1, 'Sunday'],
  ];
  for (const s of shiftSeeds) {
    await pool.query(
      `INSERT IGNORE INTO hr_shifts (shift_code, name, start_time, end_time, grace_minutes, half_day_hours, full_day_hours, is_split_shift, split_start_time, split_end_time, is_night_shift, week_off_days)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      s
    );
  }

  await addColIfMissing('staff_attendance', 'shift_id', `INT NULL`);
  await addColIfMissing('staff_attendance', 'overtime_hours', `DECIMAL(5,2) NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_attendance', 'is_regularized', `TINYINT(1) NOT NULL DEFAULT 0`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_attendance_regularizations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      staff_id INT NOT NULL,
      attendance_date DATE NOT NULL,
      requested_status ENUM('present','late','half_day','on_duty') NOT NULL DEFAULT 'present',
      check_in TIME NULL,
      check_out TIME NULL,
      reason TEXT NOT NULL,
      status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
      reviewed_by INT NULL,
      reviewed_at DATETIME NULL,
      review_remarks TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_reg_staff (staff_id),
      INDEX idx_reg_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_biometric_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NULL,
      staff_id INT NULL,
      biometric_id VARCHAR(60) NOT NULL,
      punch_time DATETIME NOT NULL,
      device_id VARCHAR(60) NULL,
      source ENUM('webhook','csv','epush') NOT NULL DEFAULT 'webhook',
      raw_payload TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_bio_emp_time (biometric_id, punch_time)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 4. Leave Policy & Multi-level Approval + Timetable Substitution Event Hook
  await addColIfMissing('staff_leave_types', 'accrual_cycle', `ENUM('ACADEMIC_YEAR','CALENDAR_YEAR','MONTHLY') NOT NULL DEFAULT 'ACADEMIC_YEAR'`);
  await addColIfMissing('staff_leave_types', 'max_carry_forward', `DECIMAL(5,2) NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_leave_types', 'sandwich_rule', `TINYINT(1) NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_leave_types', 'is_paid', `TINYINT(1) NOT NULL DEFAULT 1`);
  await addColIfMissing('staff_leave_types', 'applicable_to_contract', `TINYINT(1) NOT NULL DEFAULT 1`);
  await addColIfMissing('staff_leave_types', 'encashable', `TINYINT(1) NOT NULL DEFAULT 0`);

  // Ensure standard leave types exist
  const extraLeaveTypes = [
    ['MAT', 'Maternity Leave', 180, 0, 'CALENDAR_YEAR', 0, 0, 1, 1, 0],
    ['PAT', 'Paternity Leave', 15, 0, 'CALENDAR_YEAR', 0, 0, 1, 1, 0],
    ['LOP', 'Loss of Pay Leave', 365, 0, 'ACADEMIC_YEAR', 0, 0, 0, 1, 0],
  ];
  for (const [code, name, quota, cf, cycle, maxCf, sandwich, paid, contractOk, encash] of extraLeaveTypes) {
    const [exists] = await pool.query(`SELECT id FROM staff_leave_types WHERE code = ? LIMIT 1`, [code]);
    if (exists.length === 0) {
      await pool.query(
        `INSERT INTO staff_leave_types (code, name, annual_quota, carry_forward, accrual_cycle, max_carry_forward, sandwich_rule, is_paid, applicable_to_contract, encashable)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [code, name, quota, cf, cycle, maxCf, sandwich, paid, contractOk, encash]
      );
    }
  }

  await addColIfMissing('staff_leave_applications', 'approval_stage', `ENUM('hod_pending','principal_pending','approved','rejected','cancelled') NOT NULL DEFAULT 'hod_pending'`);
  await addColIfMissing('staff_leave_applications', 'hod_approved_by', `INT NULL`);
  await addColIfMissing('staff_leave_applications', 'hod_approved_at', `DATETIME NULL`);
  await addColIfMissing('staff_leave_applications', 'hod_remarks', `TEXT NULL`);
  await addColIfMissing('staff_leave_applications', 'principal_approved_by', `INT NULL`);
  await addColIfMissing('staff_leave_applications', 'principal_approved_at', `DATETIME NULL`);
  await addColIfMissing('staff_leave_applications', 'principal_remarks', `TEXT NULL`);
  await addColIfMissing('staff_leave_applications', 'is_half_day', `TINYINT(1) NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_leave_applications', 'day_type', `ENUM('FULL','FIRST_HALF','SECOND_HALF') NOT NULL DEFAULT 'FULL'`);
  await addColIfMissing('staff_leave_applications', 'effective_days', `DECIMAL(5,2) NULL`);
  await addColIfMissing('staff_leave_applications', 'substitution_hook_status', `ENUM('not_required','pending_substitution','assigned') NOT NULL DEFAULT 'not_required'`);
  await addColIfMissing('staff_leave_applications', 'substitute_staff_id', `INT NULL`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_timetable_substitution_events (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      leave_application_id INT NOT NULL,
      teacher_staff_id INT NOT NULL,
      from_date DATE NOT NULL,
      to_date DATE NOT NULL,
      status ENUM('pending','acknowledged','assigned','cancelled') NOT NULL DEFAULT 'pending',
      suggested_substitute_id INT NULL,
      payload_json TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_sub_leave (leave_application_id),
      INDEX idx_sub_teacher (teacher_staff_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 5. Salary Components, Statutory Rules & Salary Revisions
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_salary_components (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NULL,
      code VARCHAR(40) NOT NULL UNIQUE,
      name VARCHAR(120) NOT NULL,
      component_type ENUM('EARNING','DEDUCTION','EMPLOYER_CONTRIBUTION') NOT NULL DEFAULT 'EARNING',
      calc_type ENUM('FIXED','PERCENT_OF_BASIC','PERCENT_OF_GROSS') NOT NULL DEFAULT 'FIXED',
      default_value DECIMAL(12,2) NOT NULL DEFAULT 0,
      is_wage_component TINYINT(1) NOT NULL DEFAULT 1,
      is_taxable TINYINT(1) NOT NULL DEFAULT 1,
      is_statutory TINYINT(1) NOT NULL DEFAULT 0,
      sort_order INT NOT NULL DEFAULT 10,
      status ENUM('active','inactive') NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  const compSeeds = [
    ['BASIC', 'Basic Salary', 'EARNING', 'PERCENT_OF_GROSS', 50, 1, 1, 0, 1],
    ['DA', 'Dearness Allowance (DA)', 'EARNING', 'PERCENT_OF_BASIC', 0, 1, 1, 0, 2],
    ['HRA', 'House Rent Allowance (HRA)', 'EARNING', 'PERCENT_OF_BASIC', 40, 0, 1, 0, 3],
    ['CONV', 'Conveyance Allowance', 'EARNING', 'FIXED', 1600, 0, 1, 0, 4],
    ['SPECIAL', 'Special / Teaching Allowance', 'EARNING', 'FIXED', 0, 0, 1, 0, 5],
    ['PF_EMP', 'Employee EPF (12%)', 'DEDUCTION', 'FIXED', 0, 0, 0, 1, 11],
    ['ESI_EMP', 'Employee ESIC (0.75%)', 'DEDUCTION', 'FIXED', 0, 0, 0, 1, 12],
    ['PT', 'Professional Tax (PT)', 'DEDUCTION', 'FIXED', 0, 0, 0, 1, 13],
    ['TDS', 'Income Tax (TDS)', 'DEDUCTION', 'FIXED', 0, 0, 0, 1, 14],
    ['PF_EMPR', 'Employer EPF Contribution (12%)', 'EMPLOYER_CONTRIBUTION', 'FIXED', 0, 0, 0, 1, 21],
    ['ESI_EMPR', 'Employer ESIC Contribution (3.25%)', 'EMPLOYER_CONTRIBUTION', 'FIXED', 0, 0, 0, 1, 22],
  ];
  for (const c of compSeeds) {
    await pool.query(
      `INSERT IGNORE INTO hr_salary_components (code, name, component_type, calc_type, default_value, is_wage_component, is_taxable, is_statutory, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      c
    );
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_statutory_rules (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NULL,
      state_name VARCHAR(80) NOT NULL DEFAULT 'Tamil Nadu',
      financial_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
      epf_employee_pct DECIMAL(5,2) NOT NULL DEFAULT 12.00,
      epf_employer_pct DECIMAL(5,2) NOT NULL DEFAULT 12.00,
      epf_wage_ceiling_paise BIGINT NOT NULL DEFAULT 1500000,
      enforce_epf_ceiling TINYINT(1) NOT NULL DEFAULT 1,
      esi_employee_pct DECIMAL(5,2) NOT NULL DEFAULT 0.75,
      esi_employer_pct DECIMAL(5,2) NOT NULL DEFAULT 3.25,
      esi_wage_threshold_paise BIGINT NOT NULL DEFAULT 2100000,
      pt_slabs_json TEXT NOT NULL,
      tds_new_regime_slabs_json TEXT NOT NULL,
      tds_old_regime_slabs_json TEXT NOT NULL,
      standard_deduction_new_paise BIGINT NOT NULL DEFAULT 7500000,
      standard_deduction_old_paise BIGINT NOT NULL DEFAULT 5000000,
      gratuity_perm_years INT NOT NULL DEFAULT 5,
      gratuity_fixed_term_years INT NOT NULL DEFAULT 1,
      wage_rule_min_pct DECIMAL(5,2) NOT NULL DEFAULT 50.00,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      updated_by INT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  const [ruleRows] = await pool.query(`SELECT id FROM hr_statutory_rules WHERE is_active = 1 LIMIT 1`);
  if (ruleRows.length === 0) {
    await pool.query(
      `INSERT INTO hr_statutory_rules (state_name, financial_year, pt_slabs_json, tds_new_regime_slabs_json, tds_old_regime_slabs_json)
       VALUES (?, ?, ?, ?, ?)`,
      [
        'Tamil Nadu',
        '2026-27',
        JSON.stringify(DEFAULT_PT_SLABS),
        JSON.stringify(DEFAULT_NEW_TDS_SLABS),
        JSON.stringify(DEFAULT_OLD_TDS_SLABS),
      ]
    );
  }

  await addColIfMissing('staff_payroll_structures', 'components_json', `LONGTEXT NULL`);
  await addColIfMissing('staff_payroll_structures', 'statutory_wage_base_paise', `BIGINT NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payroll_structures', 'wage_rule_adjusted', `TINYINT(1) NOT NULL DEFAULT 0`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_staff_salary_revisions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      staff_id INT NOT NULL,
      effective_from DATE NOT NULL,
      old_gross_paise BIGINT NOT NULL DEFAULT 0,
      new_gross_paise BIGINT NOT NULL DEFAULT 0,
      components_json LONGTEXT NULL,
      arrears_months INT NOT NULL DEFAULT 0,
      arrears_paise BIGINT NOT NULL DEFAULT 0,
      arrears_settled_run_id INT NULL,
      reason VARCHAR(255) NULL,
      approved_by INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_rev_staff (staff_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 6. Staff Loans, Expense Claims & Tax Declarations
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_staff_loans (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      staff_id INT NOT NULL,
      loan_no VARCHAR(50) NOT NULL UNIQUE,
      loan_type ENUM('SALARY_ADVANCE','EMERGENCY_LOAN','FESTIVAL_ADVANCE','OTHER') NOT NULL DEFAULT 'SALARY_ADVANCE',
      principal_paise BIGINT NOT NULL,
      monthly_emi_paise BIGINT NOT NULL,
      total_installments INT NOT NULL DEFAULT 1,
      paid_installments INT NOT NULL DEFAULT 0,
      outstanding_paise BIGINT NOT NULL,
      start_month INT NOT NULL,
      start_year INT NOT NULL,
      status ENUM('pending_approval','active','completed','cancelled') NOT NULL DEFAULT 'pending_approval',
      reason TEXT NULL,
      approved_by INT NULL,
      approved_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_loan_staff (staff_id),
      INDEX idx_loan_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_loan_repayments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      loan_id INT NOT NULL,
      payroll_run_id INT NOT NULL,
      payslip_id INT NOT NULL,
      installment_no INT NOT NULL,
      amount_paise BIGINT NOT NULL,
      pay_month INT NOT NULL,
      pay_year INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_lr_loan (loan_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_expense_claims (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      staff_id INT NOT NULL,
      claim_no VARCHAR(50) NOT NULL UNIQUE,
      category ENUM('TRAVEL','TEACHING_AIDS','EVENT','MEDICAL','OTHER') NOT NULL DEFAULT 'TRAVEL',
      claim_date DATE NOT NULL,
      amount_paise BIGINT NOT NULL,
      description TEXT NOT NULL,
      receipt_url VARCHAR(500) NULL,
      status ENUM('pending','approved','rejected','reimbursed') NOT NULL DEFAULT 'pending',
      approved_by INT NULL,
      approved_at DATETIME NULL,
      settled_payroll_run_id INT NULL,
      remarks TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_claim_staff (staff_id),
      INDEX idx_claim_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_tax_declarations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      staff_id INT NOT NULL,
      financial_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
      regime ENUM('NEW','OLD') NOT NULL DEFAULT 'NEW',
      section_80c_paise BIGINT NOT NULL DEFAULT 0,
      section_80d_paise BIGINT NOT NULL DEFAULT 0,
      hra_rent_paise BIGINT NOT NULL DEFAULT 0,
      home_loan_interest_paise BIGINT NOT NULL DEFAULT 0,
      other_exemptions_paise BIGINT NOT NULL DEFAULT 0,
      proofs_json LONGTEXT NULL,
      status ENUM('submitted','verified','rejected') NOT NULL DEFAULT 'submitted',
      verified_by INT NULL,
      remarks TEXT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uk_tax_staff_fy (staff_id, financial_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 7. Monthly Payroll Run & Locking + Enhanced Payslip Columns
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_payroll_runs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      run_code VARCHAR(50) NOT NULL UNIQUE,
      pay_month INT NOT NULL,
      pay_year INT NOT NULL,
      status ENUM('DRAFT','LOCKED') NOT NULL DEFAULT 'DRAFT',
      staff_count INT NOT NULL DEFAULT 0,
      total_gross_paise BIGINT NOT NULL DEFAULT 0,
      total_deductions_paise BIGINT NOT NULL DEFAULT 0,
      total_net_paise BIGINT NOT NULL DEFAULT 0,
      total_employer_contrib_paise BIGINT NOT NULL DEFAULT 0,
      total_pf_paise BIGINT NOT NULL DEFAULT 0,
      total_esi_paise BIGINT NOT NULL DEFAULT 0,
      total_pt_paise BIGINT NOT NULL DEFAULT 0,
      total_tds_paise BIGINT NOT NULL DEFAULT 0,
      generated_by INT NULL,
      locked_by INT NULL,
      locked_at DATETIME NULL,
      notes TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uk_run_branch_period (branch_id, pay_month, pay_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await addColIfMissing('staff_payslips', 'payroll_run_id', `INT NULL`);
  await addColIfMissing('staff_payslips', 'is_locked', `TINYINT(1) NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'statutory_wage_base_paise', `BIGINT NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'wage_rule_adjusted', `TINYINT(1) NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'arrears_paise', `BIGINT NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'reimbursement_paise', `BIGINT NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'loan_emi_paise', `BIGINT NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'employer_pf_paise', `BIGINT NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'employer_esi_paise', `BIGINT NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'gratuity_accrual_paise', `BIGINT NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'overtime_hours', `DECIMAL(5,2) NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'overtime_paise', `BIGINT NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'half_days', `DECIMAL(4,1) NOT NULL DEFAULT 0`);
  await addColIfMissing('staff_payslips', 'earnings_breakdown_json', `LONGTEXT NULL`);
  await addColIfMissing('staff_payslips', 'deductions_breakdown_json', `LONGTEXT NULL`);

  // 8. Offboarding & Full & Final (F&F) Settlement
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hr_separations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      branch_id INT NOT NULL,
      staff_id INT NOT NULL,
      separation_no VARCHAR(50) NOT NULL UNIQUE,
      separation_type ENUM('RESIGNATION','TERMINATION','CONTRACT_END','RETIREMENT') NOT NULL DEFAULT 'RESIGNATION',
      resignation_date DATE NOT NULL,
      notice_period_days INT NOT NULL DEFAULT 30,
      last_working_day DATE NOT NULL,
      notice_shortfall_days INT NOT NULL DEFAULT 0,
      status ENUM('initiated','clearance_pending','cleared','settled','cancelled') NOT NULL DEFAULT 'initiated',
      clearance_it_inventory ENUM('pending','cleared','dues_pending') NOT NULL DEFAULT 'pending',
      clearance_library ENUM('pending','cleared','dues_pending') NOT NULL DEFAULT 'pending',
      clearance_hostel_store ENUM('pending','cleared','dues_pending') NOT NULL DEFAULT 'pending',
      clearance_finance ENUM('pending','cleared','dues_pending') NOT NULL DEFAULT 'pending',
      pending_recovery_paise BIGINT NOT NULL DEFAULT 0,
      leave_encash_days DECIMAL(5,2) NOT NULL DEFAULT 0,
      leave_encash_paise BIGINT NOT NULL DEFAULT 0,
      gratuity_eligible TINYINT(1) NOT NULL DEFAULT 0,
      gratuity_paise BIGINT NOT NULL DEFAULT 0,
      pending_salary_paise BIGINT NOT NULL DEFAULT 0,
      notice_recovery_paise BIGINT NOT NULL DEFAULT 0,
      fnf_net_paise BIGINT NOT NULL DEFAULT 0,
      remarks TEXT NULL,
      approved_by INT NULL,
      settled_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_sep_staff (staff_id),
      INDEX idx_sep_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  console.log('HR & Payroll schema migration completed cleanly.');
}

// Allow running directly via CLI
if (process.argv[1] && process.argv[1].endsWith('setup_hr_payroll_schema.js')) {
  runHrPayrollMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('HR migration failed:', err);
      process.exit(1);
    });
}
