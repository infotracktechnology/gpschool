import { api } from '../api/client';

const qs = (params = {}) => {
  const clean = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') clean[k] = v;
  });
  const s = new URLSearchParams(clean).toString();
  return s ? `?${s}` : '';
};

export const hrPayrollService = {
  // Employees & Compliance Vault
  getEmployees: (params = {}) => api.get(`/hr/employees${qs(params)}`),
  getEmployee: (id) => api.get(`/hr/employees/${id}`),
  updateEmployeeHR: (id, data) => api.put(`/hr/employees/${id}`, data),
  generateAppointmentLetter: (id) => api.post(`/hr/employees/${id}/appointment-letter`),

  // Shifts, Attendance Regularization & Biometric Sync
  getShifts: (params = {}) => api.get(`/hr/shifts${qs(params)}`),
  createShift: (data) => api.post('/hr/shifts', data),
  updateShift: (id, data) => api.put(`/hr/shifts/${id}`, data),
  syncBiometric: (data) => api.post('/hr/attendance/biometric-sync', data),
  getRegularizations: (params = {}) => api.get(`/hr/attendance/regularizations${qs(params)}`),
  requestRegularization: (data) => api.post('/hr/attendance/regularizations', data),
  decideRegularization: (id, data) => api.put(`/hr/attendance/regularizations/${id}/decide`, data),

  // Leave Policy, Accrual, Multi-level Approval & Substitution Hooks
  getLeaveTypes: () => api.get('/hr/leave-types'),
  createLeaveType: (data) => api.post('/hr/leave-types', data),
  updateLeaveType: (id, data) => api.put(`/hr/leave-types/${id}`, data),
  accrueLeaves: (data = {}) => api.post('/hr/leaves/accrue', data),
  getLeaveApplications: (params = {}) => api.get(`/hr/leaves/applications${qs(params)}`),
  applyLeave: (data) => api.post('/hr/leaves/apply', data),
  decideLeave: (id, data) => api.put(`/hr/leaves/applications/${id}/decide`, data),
  getSubstitutionHooks: (params = {}) => api.get(`/hr/leaves/substitution-hooks${qs(params)}`),
  assignSubstitution: (id, data) => api.put(`/hr/leaves/substitution-hooks/${id}`, data),

  // Salary Components, Statutory Rules, Structures & Revisions
  getSalaryComponents: () => api.get('/hr/salary-components'),
  saveSalaryComponent: (data) => api.post('/hr/salary-components', data),
  updateSalaryComponent: (id, data) => api.put(`/hr/salary-components/${id}`, data),
  getStatutoryRules: (params = {}) => api.get(`/hr/statutory-rules${qs(params)}`),
  updateStatutoryRules: (data) => api.put('/hr/statutory-rules', data),
  saveSalaryStructure: (staffId, data) => api.put(`/hr/employees/${staffId}/salary-structure`, data),
  reviseSalary: (staffId, data) => api.post(`/hr/employees/${staffId}/revise-salary`, data),

  // Loans, Expense Claims & Tax Declarations
  getLoans: (params = {}) => api.get(`/hr/loans${qs(params)}`),
  createLoan: (data) => api.post('/hr/loans', data),
  decideLoan: (id, decision) => api.put(`/hr/loans/${id}/decide`, { decision }),
  getClaims: (params = {}) => api.get(`/hr/claims${qs(params)}`),
  createClaim: (data) => api.post('/hr/claims', data),
  decideClaim: (id, data) => api.put(`/hr/claims/${id}/decide`, data),
  saveTaxDeclaration: (data) => api.post('/hr/tax-declarations', data),

  // Payroll Runs, Locking & Bank/Challan Exports
  getPayrollRuns: (params = {}) => api.get(`/hr/payroll/runs${qs(params)}`),
  previewPayrollRun: (data) => api.post('/hr/payroll/runs/preview', data),
  getPayrollRunDetail: (id) => api.get(`/hr/payroll/runs/${id}`),
  lockPayrollRun: (id) => api.post(`/hr/payroll/runs/${id}/lock`),
  exportBankNeftCsv: (id) => api.get(`/hr/payroll/runs/${id}/bank-neft-csv`),

  // Offboarding & F&F Settlement
  getSeparations: (params = {}) => api.get(`/hr/separations${qs(params)}`),
  initiateSeparation: (data) => api.post('/hr/separations', data),
  updateClearance: (id, data) => api.put(`/hr/separations/${id}/clearance`, data),
  settleSeparationFnF: (id) => api.post(`/hr/separations/${id}/settle`),

  // Employee Self-Service (ESS)
  getEssOverview: () => api.get('/hr/ess/overview'),
  getEssAttendance: (params = {}) => api.get(`/hr/ess/attendance${qs(params)}`),
  submitEssRegularization: (data) => api.post('/hr/ess/regularizations', data),
  submitEssLeave: (data) => api.post('/hr/ess/leaves/apply', data),
  submitEssClaim: (data) => api.post('/hr/ess/claims', data),
  submitEssTaxDeclaration: (data) => api.post('/hr/ess/tax-declaration', data),

  // HR & Payroll Reports
  getHrReports: (params = {}) => api.get(`/hr/reports/overview${qs(params)}`),
};
