import { Router } from 'express';
import { verifyToken, requireRoles } from '../middleware/authMiddleware.js';
import {
  getTimings,
  createTiming,
  updateTiming,
  deleteTiming,
  setActiveTiming,
  getActiveTiming,
} from '../controllers/attendanceTimingsController.js';
import {
  bulkSaveAttendance,
  checkAttendance,
  detectSession,
  getMonthlyReport,
  getAttendance,
  getDailyReport,
  getStudentIndividualReport,
  getStudentWiseReport,
  getConsecutiveAbsentReport,
  getConsecutiveLeaveReport,
  getConsecutiveLateReport,
  getFrequentAbsenceReport,
  getLateStudentsReport,
  getLowAttendanceReport,
} from '../controllers/attendanceController.js';

const router = Router();
router.use(verifyToken);

// Timings — admin/super_admin manage, teacher can read active
router.get('/timings/active', requireRoles('super_admin', 'admin', 'teacher'), getActiveTiming);
router.get('/timings', requireRoles('super_admin', 'admin'), getTimings);
router.post('/timings', requireRoles('super_admin', 'admin'), createTiming);
router.put('/timings/:id', requireRoles('super_admin', 'admin'), updateTiming);
router.delete('/timings/:id', requireRoles('super_admin', 'admin'), deleteTiming);
router.patch('/timings/:id/set-active', requireRoles('super_admin', 'admin'), setActiveTiming);

// Attendance data routes
router.post('/bulk-save', requireRoles('super_admin', 'admin', 'teacher'), bulkSaveAttendance);
router.get('/check', requireRoles('super_admin', 'admin', 'teacher'), checkAttendance);
router.get('/session-detect', requireRoles('super_admin', 'admin', 'teacher'), detectSession);
router.get('/monthly-report', requireRoles('super_admin', 'admin', 'teacher', 'student'), getMonthlyReport);
router.get('/reports/daily', requireRoles('super_admin', 'admin', 'teacher'), getDailyReport);
router.get('/reports/student-individual', requireRoles('super_admin', 'admin', 'teacher', 'student'), getStudentIndividualReport);
router.get('/reports/student-wise', requireRoles('super_admin', 'admin', 'teacher'), getStudentWiseReport);
router.get('/reports/consecutive-absent', requireRoles('super_admin', 'admin', 'teacher'), getConsecutiveAbsentReport);
router.get('/reports/consecutive-leave', requireRoles('super_admin', 'admin', 'teacher'), getConsecutiveLeaveReport);
router.get('/reports/consecutive-late', requireRoles('super_admin', 'admin', 'teacher'), getConsecutiveLateReport);
router.get('/reports/frequent-absence', requireRoles('super_admin', 'admin', 'teacher'), getFrequentAbsenceReport);
router.get('/reports/late-students', requireRoles('super_admin', 'admin', 'teacher'), getLateStudentsReport);
router.get('/reports/low-attendance', requireRoles('super_admin', 'admin', 'teacher'), getLowAttendanceReport);
router.get('/', requireRoles('super_admin', 'admin', 'teacher', 'student'), getAttendance);

export default router;
