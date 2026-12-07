import { Router } from 'express';
import { verifyToken, requireRoles } from '../middleware/authMiddleware.js';
import {
  getStructures,
  createStructure,
  deleteStructure,
  saveClassMappings,
  unassignClass,
  getClassSubjectMappings,
  saveClassSubjectMappings,
  getWeeklyTimetable,
  saveSlot,
  clearSlot,
} from '../controllers/timetableController.js';

const router = Router();
router.use(verifyToken);

// 1. Structures Master
router.get('/structures', requireRoles('super_admin', 'admin', 'teacher'), getStructures);
router.post('/structures', requireRoles('super_admin', 'admin'), createStructure);
router.delete('/structures/:id', requireRoles('super_admin', 'admin'), deleteStructure);

// 2. Class & Section Mappings
router.post('/mappings', requireRoles('super_admin', 'admin'), saveClassMappings);
router.post('/mappings/unassign', requireRoles('super_admin', 'admin'), unassignClass);
router.get('/subject-mappings', requireRoles('super_admin', 'admin', 'teacher'), getClassSubjectMappings);
router.post('/subject-mappings', requireRoles('super_admin', 'admin'), saveClassSubjectMappings);

// 3. Weekly Grid & Slots Allocation (students can read their class weekly timetable)
router.get('/weekly', requireRoles('super_admin', 'admin', 'teacher', 'student'), getWeeklyTimetable);
router.post('/slot', requireRoles('super_admin', 'admin'), saveSlot);
router.post('/slot/clear', requireRoles('super_admin', 'admin'), clearSlot);

export default router;
