import multer from 'multer';
import path from 'path';
import fs from 'fs';

// ─── 2MB hard limit per file ─────────────────────────────────
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(process.cwd(), 'uploads', 'students', 'photos');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    cb(null, unique);
  },
});

const fileFilter = (req, file, cb) => {
  const allowedExt = ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (!allowedExt.includes(ext)) {
    return cb(new Error(`Invalid type "${ext}". Allowed: jpg, jpeg, png, webp`));
  }
  cb(null, true);
};

// Single POST receives 3 field groups; filenames are <AdmissionNo>.jpg
export const uploadBulkStudentPhotos = multer({
  storage,
  limits: { fileSize: MAX_PHOTO_BYTES },
  fileFilter,
}).fields([
  { name: 'student_photo', maxCount: 300 },
  { name: 'father_photo',  maxCount: 300 },
  { name: 'mother_photo',  maxCount: 300 },
]);

// Friendly multer error handler (used after the upload middleware)
export const handleBulkPhotoMulterError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res
        .status(400)
        .json({ message: 'One or more files exceed the 2MB limit. Please compress and retry.' });
    }
    return res.status(400).json({ message: err.message });
  }
  if (err) return res.status(400).json({ message: err.message });
  next();
};