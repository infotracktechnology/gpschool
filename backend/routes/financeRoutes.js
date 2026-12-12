import { Router } from 'express';
import { verifyToken, requireRoles } from '../middleware/authMiddleware.js';
import {
  getBanks,
  createBank,
  updateBank,
  deleteBank,
  getSegments,
  createSegment,
  updateSegment,
  deleteSegment,
  getConcessions,
  createConcession,
  updateConcession,
  deleteConcession,
  getBillTypes, createBillType, updateBillType, deleteBillType,
} from '../controllers/financeController.js';

const router = Router();

router.use(verifyToken);

// Banks CRUD
router.get('/banks', getBanks);
router.post('/banks', requireRoles('super_admin', 'admin'), createBank);
router.put('/banks/:id', requireRoles('super_admin', 'admin'), updateBank);
router.delete('/banks/:id', requireRoles('super_admin', 'admin'), deleteBank);

// Segments CRUD
router.get('/segments', getSegments);
router.post('/segments', requireRoles('super_admin', 'admin'), createSegment);
router.put('/segments/:id', requireRoles('super_admin', 'admin'), updateSegment);
router.delete('/segments/:id', requireRoles('super_admin', 'admin'), deleteSegment);

// Concessions CRUD
router.get('/concessions', getConcessions);
router.post('/concessions', requireRoles('super_admin', 'admin'), createConcession);
router.put('/concessions/:id', requireRoles('super_admin', 'admin'), updateConcession);
router.delete('/concessions/:id', requireRoles('super_admin', 'admin'), deleteConcession);

router.get('/bill-types', getBillTypes);
router.post('/bill-types', requireRoles('super_admin', 'admin'), createBillType);
router.put('/bill-types/:id', requireRoles('super_admin', 'admin'), updateBillType);
router.delete('/bill-types/:id', requireRoles('super_admin', 'admin'), deleteBillType);

export default router;
