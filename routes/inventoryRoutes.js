const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const {
  getAllBOQ, createBOQ, updateBOQ,
  receiveStock, getGoodsReceipts,
  getMaterialRequests, createMaterialRequest, approveMaterialRequest,
  uploadBOQExcel, downloadBOQTemplate,
  getInventorySummary
} = require('../controllers/inventoryController');
const { verifyToken } = require('../middleware/auth');

const storage = multer.diskStorage({
  destination: (req, file, cb) => { cb(null, 'uploads/'); },
  filename: (req, file, cb) => {
    cb(null, `boq_${Date.now()}${path.extname(file.originalname)}`);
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

router.get('/summary', verifyToken, getInventorySummary);
router.get('/boq', verifyToken, getAllBOQ);
router.get('/boq/template', verifyToken, downloadBOQTemplate);
router.post('/boq', verifyToken, createBOQ);
router.put('/boq/:id', verifyToken, updateBOQ);
router.post('/boq/upload/excel', verifyToken, upload.single('file'), uploadBOQExcel);
router.post('/receive', verifyToken, receiveStock);
router.get('/receipts', verifyToken, getGoodsReceipts);
router.get('/requests', verifyToken, getMaterialRequests);
router.post('/requests', verifyToken, createMaterialRequest);
router.patch('/requests/:id/action', verifyToken, approveMaterialRequest);

module.exports = router;