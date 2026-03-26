const db = require('../config/db');

// Get full workflow status for a junction
const getJunctionWorkflow = async (req, res) => {
  try {
    const { junctionId } = req.params;

    // Get junction details
    const [junctions] = await db.query(
      `SELECT j.*, z.name as zone_name, w.name as ward_name 
       FROM junctions j
       LEFT JOIN zones z ON j.zone_id = z.id
       LEFT JOIN wards w ON j.ward_id = w.id
       WHERE j.id = ?`,
      [junctionId]
    );

    if (junctions.length === 0) {
      return res.status(404).json({ success: false, message: 'Junction not found' });
    }

    // Get workflow steps with their current status for this junction
    const [steps] = await db.query(
      `SELECT 
        ws.id as step_id,
        ws.step_number,
        ws.name as step_name,
        ws.description,
        ws.expected_duration_days,
        ws.is_mandatory,
        r.name as responsible_role,
        jw.id as workflow_id,
        jw.status,
        jw.started_at,
        jw.submitted_at,
        jw.approved_at,
        jw.rejection_comment,
        jw.due_date,
        u.full_name as approved_by_name
       FROM workflow_steps ws
       LEFT JOIN roles r ON ws.responsible_role_id = r.id
       LEFT JOIN junction_workflow jw ON ws.id = jw.step_id AND jw.junction_id = ?
       LEFT JOIN users u ON jw.approved_by = u.id
       ORDER BY ws.step_number`,
      [junctionId]
    );

    res.json({
      success: true,
      data: {
        junction: junctions[0],
        steps
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Initialize workflow for a junction (creates all 8 step records)
const initializeWorkflow = async (req, res) => {
  try {
    const { junctionId } = req.params;

    // Check junction exists
    const [junctions] = await db.query('SELECT id FROM junctions WHERE id = ?', [junctionId]);
    if (junctions.length === 0) {
      return res.status(404).json({ success: false, message: 'Junction not found' });
    }

    // Check if already initialized
    const [existing] = await db.query(
      'SELECT id FROM junction_workflow WHERE junction_id = ?',
      [junctionId]
    );
    if (existing.length > 0) {
      return res.status(400).json({ success: false, message: 'Workflow already initialized for this junction' });
    }

    // Get all workflow steps
    const [steps] = await db.query('SELECT id, step_number FROM workflow_steps ORDER BY step_number');

    // Insert workflow records — first step is in_progress, rest are locked
    for (let i = 0; i < steps.length; i++) {
      const status = i === 0 ? 'in_progress' : 'locked';
      const started_at = i === 0 ? new Date() : null;
      await db.query(
        'INSERT INTO junction_workflow (junction_id, step_id, status, started_at) VALUES (?, ?, ?, ?)',
        [junctionId, steps[i].id, status, started_at]
      );
    }

    // Update junction status to in_progress
    await db.query(
      "UPDATE junctions SET status = 'in_progress', status_updated_at = NOW() WHERE id = ?",
      [junctionId]
    );

    res.json({ success: true, message: 'Workflow initialized successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Submit a step (field user marks their step as done)
const submitStep = async (req, res) => {
  try {
    const { workflowId } = req.params;
    const { notes } = req.body;

    const [rows] = await db.query(
      'SELECT * FROM junction_workflow WHERE id = ?',
      [workflowId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Workflow step not found' });
    }

    if (rows[0].status !== 'in_progress') {
      return res.status(400).json({ success: false, message: 'Only in-progress steps can be submitted' });
    }

    await db.query(
      "UPDATE junction_workflow SET status = 'submitted', submitted_at = NOW() WHERE id = ?",
      [workflowId]
    );

    res.json({ success: true, message: 'Step submitted for approval' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Approve or reject a step (PM/Admin action)
const reviewStep = async (req, res) => {
  try {
    const { workflowId } = req.params;
    const { action, rejection_comment } = req.body; // action: 'approve' or 'reject'
    const approvedBy = req.user.id;

    if (!['approve', 'reject'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Action must be approve or reject' });
    }

    const [rows] = await db.query(
      'SELECT jw.*, ws.step_number FROM junction_workflow jw JOIN workflow_steps ws ON jw.step_id = ws.id WHERE jw.id = ?',
      [workflowId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Workflow step not found' });
    }

    const step = rows[0];

    if (step.status !== 'submitted') {
      return res.status(400).json({ success: false, message: 'Only submitted steps can be reviewed' });
    }

    if (action === 'reject') {
      if (!rejection_comment) {
        return res.status(400).json({ success: false, message: 'Rejection comment is required' });
      }
      await db.query(
        "UPDATE junction_workflow SET status = 'in_progress', rejection_comment = ?, approved_by = ?, approved_at = NOW() WHERE id = ?",
        [rejection_comment, approvedBy, workflowId]
      );
      return res.json({ success: true, message: 'Step rejected and sent back for rework' });
    }

    // Approve: mark this step approved, unlock next step
    await db.query(
      "UPDATE junction_workflow SET status = 'approved', approved_by = ?, approved_at = NOW(), rejection_comment = NULL WHERE id = ?",
      [approvedBy, workflowId]
    );

    // Find and unlock the next step
    const [nextStep] = await db.query(
      `SELECT jw.id FROM junction_workflow jw 
       JOIN workflow_steps ws ON jw.step_id = ws.id 
       WHERE jw.junction_id = ? AND ws.step_number = ?`,
      [step.junction_id, step.step_number + 1]
    );

    if (nextStep.length > 0) {
      await db.query(
        "UPDATE junction_workflow SET status = 'in_progress', started_at = NOW() WHERE id = ?",
        [nextStep[0].id]
      );
    } else {
      // No next step — all steps done, mark junction as golive
      await db.query(
        "UPDATE junctions SET status = 'golive', status_updated_at = NOW() WHERE id = ?",
        [step.junction_id]
      );
    }

    res.json({ success: true, message: 'Step approved successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Get all junctions with their workflow progress summary
const getAllWorkflowSummary = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT 
        j.id,
        j.junction_code,
        j.name,
        j.status,
        j.type,
        z.name as zone_name,
        COUNT(jw.id) as total_steps,
        SUM(CASE WHEN jw.status = 'approved' THEN 1 ELSE 0 END) as completed_steps,
        SUM(CASE WHEN jw.status = 'submitted' THEN 1 ELSE 0 END) as pending_approval,
        SUM(CASE WHEN jw.status = 'in_progress' THEN 1 ELSE 0 END) as in_progress_steps
       FROM junctions j
       LEFT JOIN zones z ON j.zone_id = z.id
       LEFT JOIN junction_workflow jw ON j.id = jw.junction_id
       GROUP BY j.id, j.junction_code, j.name, j.status, j.type, z.name
       ORDER BY j.junction_code`
    );

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = {
  getJunctionWorkflow,
  initializeWorkflow,
  submitStep,
  reviewStep,
  getAllWorkflowSummary
};