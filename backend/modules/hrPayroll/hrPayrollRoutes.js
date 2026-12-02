import { Router } from 'express';
import { verifyToken, requireRoles } from '../../middleware/authMiddleware.js';
import {
  getEmployees,
  getEmployeeById,
  updateEmployeeProfileHR,
  generateAppointmentLetter,
  getShifts,
  createShift,
  updateShift,
  ingestBiometricSync,
  getRegularizations,
  requestRegularization,
  decideRegularization,
} from './hrProfileAttendanceController.js';
import {
  getHrLeaveTypes,
  upsertHrLeaveType,
  accrueAnnualLeaves,
  applyHrLeave,
  getHrLeaveApplications,
  decideHrLeave,
  getSubstitutionHooks,
  assignSubstitutionHook,
  getSalaryComponents,
  saveSalaryComponent,
  getStatutoryRules,
  updateStatutoryRules,
  saveStaffSalaryStructure,
  reviseStaffSalary,
  getLoans,
  createLoan,
  decideLoan,
  getExpenseClaims,
  createExpenseClaim,
  decideExpenseClaim,
  saveTaxDeclaration,
  previewMonthlyPayrollRun,
  getPayrollRuns,
  getPayrollRunDetail,
  lockPayrollRun,
  exportBankNeftCsv,
} from './hrLeavePayrollController.js';
import {
  getSeparations,
  initiateSeparation,
  updateSeparationClearance,
  settleSeparationFnF,
  getEssOverview,
  getEssAttendance,
  getHrReports,
} from './hrOffboardingEssReportsController.js';

const router = Router();

// Role Groups (Strict RBAC)
const ESS_STAFF_ROLES = [
  'super_admin', 'admin', 'principal', 'hr_manager', 'payroll_officer',
  'hod', 'department_head', 'coordinator', 'teacher', 'staff',
];
const HR_READ_ROLES = ['super_admin', 'admin', 'principal', 'hr_manager', 'payroll_officer', 'hod', 'department_head'];
const HR_WRITE_ROLES = ['super_admin', 'admin', 'principal', 'hr_manager'];
const PAYROLL_WRITE_ROLES = ['super_admin', 'admin', 'principal', 'payroll_officer', 'hr_manager'];
const PAYROLL_LOCK_ROLES = ['super_admin', 'admin', 'principal'];
const LEAVE_APPROVE_ROLES = ['super_admin', 'admin', 'principal', 'hr_manager', 'hod', 'department_head', 'coordinator'];

router.use(verifyToken);

// ============ Employee Self-Service (ESS — strictly scoped to req.user.id) ============
router.get('/ess/overview', requireRoles(...ESS_STAFF_ROLES), getEssOverview);
router.get('/ess/attendance', requireRoles(...ESS_STAFF_ROLES), getEssAttendance);
router.post('/ess/regularizations', requireRoles(...ESS_STAFF_ROLES), requestRegularization);
router.post('/ess/leaves/apply', requireRoles(...ESS_STAFF_ROLES), applyHrLeave);
router.post('/ess/claims', requireRoles(...ESS_STAFF_ROLES), createExpenseClaim);
router.post('/ess/tax-declaration', requireRoles(...ESS_STAFF_ROLES), saveTaxDeclaration);

// ============ Employee Master, Compliance Vault & Appointment Letter ============
router.get('/employees', requireRoles(...HR_READ_ROLES), getEmployees);
router.get('/employees/:id', requireRoles(...ESS_STAFF_ROLES), getEmployeeById);
router.put('/employees/:id', requireRoles(...HR_WRITE_ROLES), updateEmployeeProfileHR);
router.post('/employees/:id/appointment-letter', requireRoles(...HR_WRITE_ROLES), generateAppointmentLetter);

// ============ Shifts, Attendance Regularization & Biometric Webhook ============
router.get('/shifts', requireRoles(...HR_READ_ROLES, ...ESS_STAFF_ROLES), getShifts);
router.post('/shifts', requireRoles(...HR_WRITE_ROLES), createShift);
router.put('/shifts/:id', requireRoles(...HR_WRITE_ROLES), updateShift);
router.post('/attendance/biometric-sync', requireRoles(...HR_WRITE_ROLES), ingestBiometricSync);
router.get('/attendance/regularizations', requireRoles(...HR_READ_ROLES), getRegularizations);
router.post('/attendance/regularizations', requireRoles(...ESS_STAFF_ROLES), requestRegularization);
router.put('/attendance/regularizations/:id/decide', requireRoles(...LEAVE_APPROVE_ROLES), decideRegularization);

// ============ Leave Config, Accrual, Multi-Level Approval & Substitution Hook ============
router.get('/leave-types', requireRoles(...ESS_STAFF_ROLES), getHrLeaveTypes);
router.post('/leave-types', requireRoles(...HR_WRITE_ROLES), upsertHrLeaveType);
router.put('/leave-types/:id', requireRoles(...HR_WRITE_ROLES), upsertHrLeaveType);
router.post('/leaves/accrue', requireRoles(...HR_WRITE_ROLES), accrueAnnualLeaves);
router.get('/leaves/applications', requireRoles(...HR_READ_ROLES), getHrLeaveApplications);
router.post('/leaves/apply', requireRoles(...ESS_STAFF_ROLES), applyHrLeave);
router.put('/leaves/applications/:id/decide', requireRoles(...LEAVE_APPROVE_ROLES), decideHrLeave);
router.get('/leaves/substitution-hooks', requireRoles(...HR_READ_ROLES), getSubstitutionHooks);
router.put('/leaves/substitution-hooks/:id', requireRoles(...HR_WRITE_ROLES, 'coordinator'), assignSubstitutionHook);

// ============ Salary Components, Statutory Rules & Revisions ============
router.get('/salary-components', requireRoles(...HR_READ_ROLES), getSalaryComponents);
router.post('/salary-components', requireRoles(...PAYROLL_WRITE_ROLES), saveSalaryComponent);
router.put('/salary-components/:id', requireRoles(...PAYROLL_WRITE_ROLES), saveSalaryComponent);
router.get('/statutory-rules', requireRoles(...HR_READ_ROLES), getStatutoryRules);
router.put('/statutory-rules', requireRoles(...PAYROLL_WRITE_ROLES), updateStatutoryRules);
router.put('/employees/:staffId/salary-structure', requireRoles(...PAYROLL_WRITE_ROLES), saveStaffSalaryStructure);
router.post('/employees/:staffId/revise-salary', requireRoles(...PAYROLL_WRITE_ROLES), reviseStaffSalary);

// ============ Loans / Advances, Expense Claims & Tax Declarations ============
router.get('/loans', requireRoles(...HR_READ_ROLES), getLoans);
router.post('/loans', requireRoles(...PAYROLL_WRITE_ROLES), createLoan);
router.put('/loans/:id/decide', requireRoles(...PAYROLL_LOCK_ROLES), decideLoan);
router.get('/claims', requireRoles(...HR_READ_ROLES), getExpenseClaims);
router.post('/claims', requireRoles(...ESS_STAFF_ROLES), createExpenseClaim);
router.put('/claims/:id/decide', requireRoles(...HR_WRITE_ROLES, 'payroll_officer'), decideExpenseClaim);
router.post('/tax-declarations', requireRoles(...ESS_STAFF_ROLES), saveTaxDeclaration);

// ============ Monthly Payroll Runs, Locking & Exports ============
router.get('/payroll/runs', requireRoles(...HR_READ_ROLES), getPayrollRuns);
router.post('/payroll/runs/preview', requireRoles(...PAYROLL_WRITE_ROLES), previewMonthlyPayrollRun);
router.get('/payroll/runs/:id', requireRoles(...HR_READ_ROLES), getPayrollRunDetail);
router.post('/payroll/runs/:id/lock', requireRoles(...PAYROLL_LOCK_ROLES), lockPayrollRun);
router.get('/payroll/runs/:id/bank-neft-csv', requireRoles(...PAYROLL_WRITE_ROLES), exportBankNeftCsv);

// ============ Offboarding & F&F Settlement ============
router.get('/separations', requireRoles(...HR_READ_ROLES), getSeparations);
router.post('/separations', requireRoles(...HR_WRITE_ROLES), initiateSeparation);
router.put('/separations/:id/clearance', requireRoles(...HR_READ_ROLES), updateSeparationClearance);
router.post('/separations/:id/settle', requireRoles(...PAYROLL_LOCK_ROLES), settleSeparationFnF);

// ============ MIS Reports ============
router.get('/reports/overview', requireRoles(...HR_READ_ROLES), getHrReports);

export default router;
