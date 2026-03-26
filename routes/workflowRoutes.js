const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/auth');
const {
  getJunctionWorkflow,
  initializeWorkflow,
  submitStep,
  reviewStep,
  getAllWorkflowSummary
} = require('../controllers/workflowController');

router.use(verifyToken);

router.get('/summary', getAllWorkflowSummary);
router.get('/:junctionId', getJunctionWorkflow);
router.post('/:junctionId/initialize', initializeWorkflow);
router.patch('/step/:workflowId/submit', submitStep);
router.patch('/step/:workflowId/review', reviewStep);

module.exports = router;