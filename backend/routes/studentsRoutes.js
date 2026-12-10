import { Router } from 'express';
import { verifyToken, requireRoles } from '../middleware/authMiddleware.js';
import multer from 'multer';
import path from 'path';
import fs from 'fs';

import {
  getStudents,
  getStudentById,
  createStudent,
  updateStudent,
  deleteStudent,
  bulkUpdateStudents,
  importStudentsCSV,
  submitGridPhotos,
  removeStudentPhoto
} from '../controllers/students/studentController.js';

import { changeSectionBatch, getSectionChangeLogs } from '../controllers/students/sectionChangeController.js';

import {
  previewPromotion,
  executePromotion,
  getPromotionReport,
} from '../controllers/students/promotionController.js';

import {
  getAcademicGroups,
  getAcademicGroupById,
  createAcademicGroup,
  updateAcademicGroup,
  deleteAcademicGroup,
  getSubjectMappingMatrix,
  saveSubjectMappings,
} from '../controllers/students/academicGroupsController.js';

import {
  issueTC,
  getTCList,
  getTCById,
} from '../controllers/students/tcController.js';

import {
  previewCredentials,
  generateCredentialsBatch,
} from '../controllers/students/credentialsController.js';

import {
  uploadStudentPhotoHandler,
  getStudentDocuments,
  uploadStudentDocumentHandler,
  deleteStudentDocumentHandler,
} from '../controllers/students/documentController.js';
import {
  uploadStudentPhoto,
  uploadStudentDocument,
} from '../middleware/uploadMiddleware.js';

const router = Router();

const STUDENT_READ_ROLES = ['super_admin', 'admin', 'principal', 'teacher', 'staff'];


const gridStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(process.cwd(), 'uploads', 'student-docs');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    cb(null, `grid-photo-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  },
});
const uploadGridPhotos = multer({
  storage: gridStorage,
  limits: { fileSize: 2 * 1024 * 1024 }, // 2MB limit
}).array('photos', 100); // Allow up to 100 files per batch



// Protect all student suite routes
router.use(verifyToken);

// --- Section Batch Change ---
router.post('/sections/batch-change', requireRoles('super_admin', 'admin', 'principal', 'teacher'), changeSectionBatch);
router.post('/section-change', requireRoles('super_admin', 'admin', 'principal', 'teacher'), changeSectionBatch);
router.get('/section-change/logs', requireRoles(...STUDENT_READ_ROLES), getSectionChangeLogs);
router.get('/section-change-log', requireRoles(...STUDENT_READ_ROLES), getSectionChangeLogs);

// --- Promotion Engine ---
router.get('/promotions/preview', requireRoles(...STUDENT_READ_ROLES), previewPromotion);
router.post('/promotions/preview', requireRoles(...STUDENT_READ_ROLES), previewPromotion);
router.post('/promotions/execute', requireRoles('super_admin', 'admin', 'principal'), executePromotion);
router.post('/promotion', requireRoles('super_admin', 'admin', 'principal'), executePromotion);
router.get('/promotions/report', requireRoles(...STUDENT_READ_ROLES), getPromotionReport);

// --- Academic Groups & Subject Allocation ---
router.get('/academic-groups', requireRoles(...STUDENT_READ_ROLES), getAcademicGroups);
router.post('/academic-groups', requireRoles('super_admin', 'admin', 'principal'), createAcademicGroup);
router.get('/academic-groups/:id', requireRoles(...STUDENT_READ_ROLES), getAcademicGroupById);
router.put('/academic-groups/:id', requireRoles('super_admin', 'admin', 'principal'), updateAcademicGroup);
router.delete('/academic-groups/:id', requireRoles('super_admin', 'admin', 'principal'), deleteAcademicGroup);

router.get('/subjects/matrix', requireRoles(...STUDENT_READ_ROLES), getSubjectMappingMatrix);
router.post('/subjects/save-mappings', requireRoles('super_admin', 'admin', 'principal', 'teacher'), saveSubjectMappings);
router.post('/subject-mappings', requireRoles('super_admin', 'admin', 'principal', 'teacher'), saveSubjectMappings);

// --- Transfer Certificate (TC) ---
router.post('/tc/issue', requireRoles('super_admin', 'admin', 'principal'), issueTC);
router.post('/tc', requireRoles('super_admin', 'admin', 'principal'), issueTC);
router.get('/tc/list', requireRoles(...STUDENT_READ_ROLES), getTCList);
router.get('/tc', requireRoles(...STUDENT_READ_ROLES), getTCList);
router.get('/tc/:id', requireRoles(...STUDENT_READ_ROLES), getTCById);

// --- Student Portal Credentials ---
router.post('/credentials/preview', requireRoles('super_admin', 'admin', 'principal'), previewCredentials);
router.post('/credentials/generate', requireRoles('super_admin', 'admin', 'principal'), generateCredentialsBatch);

// --- Student Photo & Documents Upload ---
router.post('/upload-photo', requireRoles(...STUDENT_READ_ROLES), uploadStudentPhoto.single('photo'), uploadStudentPhotoHandler);
router.post('/:id/photo', requireRoles(...STUDENT_READ_ROLES), uploadStudentPhoto.single('photo'), uploadStudentPhotoHandler);
router.get('/:id/documents', requireRoles(...STUDENT_READ_ROLES), getStudentDocuments);
router.post('/:id/documents', requireRoles(...STUDENT_READ_ROLES), uploadStudentDocument.single('file'), uploadStudentDocumentHandler);
router.delete('/:id/documents/:docId', requireRoles('super_admin', 'admin', 'principal'), deleteStudentDocumentHandler);

// --- Core Student Management ---
router.get('/', requireRoles(...STUDENT_READ_ROLES), getStudents);
router.post('/', requireRoles('super_admin', 'admin', 'principal'), createStudent);
router.post('/bulk-update', requireRoles('super_admin', 'admin', 'principal', 'teacher'), bulkUpdateStudents);
router.post('/import', requireRoles('super_admin', 'admin', 'principal'), importStudentsCSV);
router.post('/import-csv', requireRoles('super_admin', 'admin', 'principal'), importStudentsCSV);
router.get('/:id', requireRoles(...STUDENT_READ_ROLES), getStudentById);
router.put('/:id', requireRoles('super_admin', 'admin', 'principal'), updateStudent);
router.delete('/:id', requireRoles('super_admin', 'admin', 'principal'), deleteStudent);

router.post(
  '/bulk-photos-upload',
  requireRoles('super_admin', 'admin', 'principal', 'teacher'),
  uploadGridPhotos,
  submitGridPhotos
);

router.delete(
  '/:id/photo',
  requireRoles('super_admin', 'admin', 'principal', 'teacher'),
  removeStudentPhoto
);

export default router;
