const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const {
  getAll, getOne, create, update,
  uploadExcel, downloadTemplate
} = require('../controllers/junctionController');
const { verifyToken } = require('../middleware/auth');

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    cb(null, `junction_${Date.now()}${path.extname(file.originalname)}`);
  }
});

const fileFilter = (req, file, cb) => {
  const allowed = [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel'
  ];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only Excel files are allowed.'), false);
  }
};

const upload = multer({ storage, fileFilter });

router.get('/', verifyToken, getAll);
router.get('/template', verifyToken, downloadTemplate);
router.get('/:id', verifyToken, getOne);
router.post('/', verifyToken, create);
router.put('/:id', verifyToken, update);
router.post('/upload/excel', verifyToken, upload.single('file'), uploadExcel);

module.exports = router;