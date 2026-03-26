const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const {
  getFormData,
  updateActivity,
  updateMultipleActivities,
  uploadPhotos,
  getActivityHistory,
  getAllJunctionsProgress
} = require('../controllers/inspectionController');
const { verifyToken } = require('../middleware/auth');

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = 'uploads/photos';
    const fs = require('fs');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const unique = `photo_${Date.now()}_${Math.round(Math.random() * 1000)}`;
    cb(null, unique + path.extname(file.originalname));
  }
});

const fileFilter = (req, file, cb) => {
  const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only image files are allowed.'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }
});

router.get('/form/:junction_id/:module', verifyToken, getFormData);
router.put('/activity/:activity_id', verifyToken, updateActivity);
router.put('/activities/bulk', verifyToken, updateMultipleActivities);
router.post('/photos', verifyToken, upload.array('photos', 12), uploadPhotos);
router.get('/history/:junction_id/:module', verifyToken, getActivityHistory);
router.get('/progress/:module', verifyToken, getAllJunctionsProgress);

module.exports = router;