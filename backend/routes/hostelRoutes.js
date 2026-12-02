import { Router } from 'express';
import { requireRoles, verifyToken } from '../middleware/authMiddleware.js';
import {
  ADMIN_ROLES,
  WARDEN_ROLES,
  MESS_ROLES,
  SECURITY_ROLES,
  READ_ROLES,
  STUDENT_PARENT_ROLES,
  checkoutGatePass,
  collectHostelFee,
  completeGatePass,
  createHostelMovement,
  createHostelResource,
  createStudentComplaint,
  createStudentGatePass,
  createTransferRequest,
  exitHostelVisitor,
  generateFeeForAllocation,
  getHostelDashboard,
  getHostelReport,
  getMessAttendance,
  getNightRollCall,
  getOccupancyMatrix,
  getStudentComplaints,
  getStudentHostelDashboard,
  listHostelResource,
  listHostelStudents,
  listTransferRequests,
  markMessAttendance,
  markNightRollCall,
  recordParentConsent,
  reviewGatePass,
  reviewHostelVisitor,
  reviewTransferRequest,
  updateAllocation,
  updateHostelResource,
} from '../controllers/hostel/hostelController.js';

const router = Router();
const INFRA_WRITE_ROLES = WARDEN_ROLES; // Admin, Principal, Hostel Warden

router.use(verifyToken);

// Student & Parent scoped read-only + self-service endpoints
router.get('/student/me', requireRoles(...READ_ROLES, ...STUDENT_PARENT_ROLES), getStudentHostelDashboard);
router.post('/student/gate-passes', requireRoles(...STUDENT_PARENT_ROLES), createStudentGatePass);
router.get('/student/complaints', requireRoles(...READ_ROLES, ...STUDENT_PARENT_ROLES), getStudentComplaints);
router.post('/student/complaints', requireRoles(...STUDENT_PARENT_ROLES), createStudentComplaint);
router.post('/gate-passes/:id/parent-consent', requireRoles(...WARDEN_ROLES, ...STUDENT_PARENT_ROLES), recordParentConsent);
router.get('/transfers', requireRoles(...READ_ROLES, ...STUDENT_PARENT_ROLES), listTransferRequests);
router.post('/transfers', requireRoles(...WARDEN_ROLES, ...STUDENT_PARENT_ROLES), createTransferRequest);

// Internal ERP read access
router.use(requireRoles(...READ_ROLES));

router.get('/dashboard', getHostelDashboard);
router.get('/occupancy-matrix', getOccupancyMatrix);
router.get('/students', listHostelStudents);
router.get('/reports/:type', getHostelReport);

// Transfer / Vacate Approval (Warden / Admin)
router.post('/transfers/:id/review', requireRoles(...WARDEN_ROLES), reviewTransferRequest);

// Night Roll-Call (Warden / Admin)
router.get('/roll-call', requireRoles(...WARDEN_ROLES, 'teacher', 'staff', 'coordinator'), getNightRollCall);
router.post('/roll-call', requireRoles(...WARDEN_ROLES), markNightRollCall);

// Mess Menu & Daily Meal Attendance (Mess Manager / Warden / Admin)
router.get('/mess/attendance', requireRoles(...MESS_ROLES, 'teacher', 'staff'), getMessAttendance);
router.post('/mess/attendance', requireRoles(...MESS_ROLES), markMessAttendance);

// Gate Pass & Security Check-out / Check-in (Security Gatekeeper / Warden / Admin)
router.post('/gate-passes/:id/review', requireRoles(...WARDEN_ROLES), reviewGatePass);
router.post('/gate-passes/:id/checkout', requireRoles(...SECURITY_ROLES), checkoutGatePass);
router.post('/gate-passes/:id/return', requireRoles(...SECURITY_ROLES), completeGatePass);
router.post('/attendance/movement', requireRoles(...SECURITY_ROLES), createHostelMovement);

// Hostel Visitors Register (Security Gatekeeper / Warden / Admin)
router.post('/visitors/:id/review', requireRoles(...WARDEN_ROLES), reviewHostelVisitor);
router.post('/visitors/:id/exit', requireRoles(...SECURITY_ROLES), exitHostelVisitor);

// Allocations Checkout Clearance & Fee Linkage
router.put('/allocations/:id/end', requireRoles(...WARDEN_ROLES), updateAllocation);
router.post('/fees/generate', requireRoles(...WARDEN_ROLES, ...MESS_ROLES), generateFeeForAllocation);
router.get('/collections', listHostelResource('fee-collections'));
router.post('/collections', requireRoles(...ADMIN_ROLES, ...WARDEN_ROLES), collectHostelFee);

// Generic Scoped Resource Routes with Role Enforcement per Resource
const writeRolesFor = (resource) => {
  if (resource === 'mess') return MESS_ROLES;
  if (resource === 'visitors') return SECURITY_ROLES;
  if (resource === 'hostels' || resource === 'wardens' || resource === 'room-types') return [...ADMIN_ROLES, 'hostel_warden'];
  return INFRA_WRITE_ROLES;
};

router.get('/resources/:resource', (req, res, next) => listHostelResource(req.params.resource)(req, res, next));
router.post('/resources/:resource', (req, res, next) => {
  return requireRoles(...writeRolesFor(req.params.resource))(req, res, () =>
    createHostelResource(req.params.resource)(req, res, next)
  );
});
router.put('/resources/:resource/:id', (req, res, next) => {
  return requireRoles(...writeRolesFor(req.params.resource))(req, res, () =>
    updateHostelResource(req.params.resource)(req, res, next)
  );
});

export default router;
