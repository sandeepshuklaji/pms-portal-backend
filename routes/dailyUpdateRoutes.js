const express = require('express');
const router = express.Router();

const dailyUpdateController = require('../controllers/dailyUpdateController');
const upload = require('../middleware/upload');
const { verifyToken } = require('../middleware/auth');

router.post(
  '/',
  verifyToken,
  upload.array('photos', 4),
  dailyUpdateController.createDailyUpdate
);

module.exports = router;