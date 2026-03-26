const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/auth');
const {
  getSummaryStats,
  getJunctionProgressReport,
  getStepWiseReport,
  getZoneWiseReport,
  getInventoryReport,
  getActivityLog
} = require('../controllers/reportsController');

router.use(verifyToken);

router.get('/summary', getSummaryStats);
router.get('/junctions', getJunctionProgressReport);
router.get('/steps', getStepWiseReport);
router.get('/zones', getZoneWiseReport);
router.get('/inventory', getInventoryReport);
router.get('/activity', getActivityLog);

module.exports = router;