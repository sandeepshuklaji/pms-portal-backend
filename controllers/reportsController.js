const db = require('../config/db');

// Dashboard Summary Stats
const getSummaryStats = async (req, res) => {
  try {
    const [junctionStats] = await db.query(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN status = 'golive' THEN 1 ELSE 0 END) as golive,
        SUM(CASE WHEN status = 'not_started' THEN 1 ELSE 0 END) as not_started,
        SUM(CASE WHEN status NOT IN ('golive','not_started') THEN 1 ELSE 0 END) as in_progress
      FROM junctions
    `);

    const [workflowStats] = await db.query(`
      SELECT
        COUNT(*) as total_steps,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) as pending_approval,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress
      FROM junction_workflow
    `);

    const [inventoryStats] = await db.query(`
      SELECT
        COUNT(*) as total_items,
        SUM(CASE WHEN balance_qty <= low_stock_threshold THEN 1 ELSE 0 END) as low_stock_items,
        SUM(balance_qty) as total_balance
      FROM inventory
    `);

    const [requestStats] = await db.query(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as approved
      FROM material_requests
    `);

    res.json({
      success: true,
      data: {
        junctions: junctionStats[0],
        workflow: workflowStats[0],
        inventory: inventoryStats[0],
        requests: requestStats[0]
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Junction-wise progress report
const getJunctionProgressReport = async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT
        j.id,
        j.junction_code,
        j.name,
        j.type,
        j.status,
        j.priority,
        z.name as zone_name,
        w.name as ward_name,
        u.full_name as assigned_expert,
        j.created_at,
        j.status_updated_at,
        COUNT(jw.id) as total_steps,
        SUM(CASE WHEN jw.status = 'approved' THEN 1 ELSE 0 END) as completed_steps,
        SUM(CASE WHEN jw.status = 'submitted' THEN 1 ELSE 0 END) as pending_steps,
        ROUND(
          SUM(CASE WHEN jw.status = 'approved' THEN 1 ELSE 0 END) * 100.0 / NULLIF(COUNT(jw.id), 0)
        , 1) as completion_pct
      FROM junctions j
      LEFT JOIN zones z ON j.zone_id = z.id
      LEFT JOIN wards w ON j.ward_id = w.id
      LEFT JOIN users u ON j.assigned_expert_id = u.id
      LEFT JOIN junction_workflow jw ON j.id = jw.junction_id
      GROUP BY j.id, j.junction_code, j.name, j.type, j.status, j.priority,
               z.name, w.name, u.full_name, j.created_at, j.status_updated_at
      ORDER BY j.junction_code
    `);

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Step-wise completion report
const getStepWiseReport = async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT
        ws.step_number,
        ws.name as step_name,
        r.name as responsible_role,
        COUNT(jw.id) as total,
        SUM(CASE WHEN jw.status = 'approved' THEN 1 ELSE 0 END) as approved,
        SUM(CASE WHEN jw.status = 'submitted' THEN 1 ELSE 0 END) as submitted,
        SUM(CASE WHEN jw.status = 'in_progress' THEN 1 ELSE 0 END) as in_progress,
        SUM(CASE WHEN jw.status = 'locked' THEN 1 ELSE 0 END) as locked,
        ROUND(
          SUM(CASE WHEN jw.status = 'approved' THEN 1 ELSE 0 END) * 100.0 / NULLIF(COUNT(jw.id), 0)
        , 1) as completion_pct
      FROM workflow_steps ws
      LEFT JOIN roles r ON ws.responsible_role_id = r.id
      LEFT JOIN junction_workflow jw ON ws.id = jw.step_id
      GROUP BY ws.id, ws.step_number, ws.name, r.name
      ORDER BY ws.step_number
    `);

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Zone-wise progress report
const getZoneWiseReport = async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT
        z.id,
        z.name as zone_name,
        COUNT(DISTINCT j.id) as total_junctions,
        SUM(CASE WHEN j.status = 'golive' THEN 1 ELSE 0 END) as golive,
        SUM(CASE WHEN j.status = 'not_started' THEN 1 ELSE 0 END) as not_started,
        SUM(CASE WHEN j.status NOT IN ('golive','not_started') THEN 1 ELSE 0 END) as in_progress,
        ROUND(
          SUM(CASE WHEN j.status = 'golive' THEN 1 ELSE 0 END) * 100.0 / NULLIF(COUNT(DISTINCT j.id), 0)
        , 1) as golive_pct
      FROM zones z
      LEFT JOIN junctions j ON z.id = j.zone_id
      GROUP BY z.id, z.name
      ORDER BY z.name
    `);

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Inventory status report
const getInventoryReport = async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT
        b.item_code,
        b.name,
        b.category,
        b.unit,
        b.ordered_quantity,
        i.received_qty,
        i.issued_qty,
        i.balance_qty,
        i.low_stock_threshold,
        b.unit_rate,
        ROUND(i.received_qty * b.unit_rate, 2) as received_value,
        CASE
          WHEN i.balance_qty <= 0 THEN 'Out of Stock'
          WHEN i.balance_qty <= i.low_stock_threshold THEN 'Low Stock'
          ELSE 'In Stock'
        END as stock_status
      FROM boq_items b
      LEFT JOIN inventory i ON b.id = i.boq_item_id
      ORDER BY b.category, b.name
    `);

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Recent activity log
const getActivityLog = async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const [rows] = await db.query(`
      SELECT
        al.id,
        al.action,
        al.module,
        al.record_id,
        al.ip_address,
        al.performed_at,
        u.full_name,
        u.email
      FROM audit_logs al
      LEFT JOIN users u ON al.user_id = u.id
      ORDER BY al.performed_at DESC
      LIMIT ?
    `, [limit]);

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = {
  getSummaryStats,
  getJunctionProgressReport,
  getStepWiseReport,
  getZoneWiseReport,
  getInventoryReport,
  getActivityLog
};