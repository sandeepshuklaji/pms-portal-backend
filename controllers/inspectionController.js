const { notifyAllAdmins } = require('./notificationController');
const db = require('../config/db');
const fs = require('fs');
const path = require('path');

const ATCS_STRUCTURE = [
  {
    stage: 'Planning & Survey',
    stage_order: 1,
    activities: [
      'Site Survey Done',
      'Traffic Study Completed',
      'Drawing Approved',
      'Junction Layout Finalized',
      'Utility Identification'
    ]
  },
  {
    stage: 'Foundation Work - North',
    stage_order: 2,
    activities: [
      'Foundation Marking',
      'Excavation',
      'PCC',
      'Rebar & Shuttering',
      'Anchor Bolt Fixing',
      'Concrete Pouring',
      'Curing'
    ]
  },
  {
    stage: 'Foundation Work - South',
    stage_order: 3,
    activities: [
      'Foundation Marking',
      'Excavation',
      'PCC',
      'Rebar & Shuttering',
      'Anchor Bolt Fixing',
      'Concrete Pouring',
      'Curing'
    ]
  },
  {
    stage: 'Foundation Work - East',
    stage_order: 4,
    activities: [
      'Foundation Marking',
      'Excavation',
      'PCC',
      'Rebar & Shuttering',
      'Anchor Bolt Fixing',
      'Concrete Pouring',
      'Curing'
    ]
  },
  {
    stage: 'Foundation Work - West',
    stage_order: 5,
    activities: [
      'Foundation Marking',
      'Excavation',
      'PCC',
      'Rebar & Shuttering',
      'Anchor Bolt Fixing',
      'Concrete Pouring',
      'Curing'
    ]
  },
  {
    stage: 'Pole Work - Primary',
    stage_order: 6,
    activities: [
      'Pole Installation',
      'Vertical Alignment',
      'Grouting',
      'Arm Fixing',
      'Signal Head Mounting'
    ]
  },
  {
    stage: 'Pole Work - Secondary',
    stage_order: 7,
    activities: [
      'Pole Installation',
      'Vertical Alignment',
      'Grouting',
      'Arm Fixing',
      'Signal Head Mounting'
    ]
  },
  {
    stage: 'Ducting & Cabling',
    stage_order: 8,
    activities: [
      'Trenching',
      'Duct Laying',
      'Chamber Construction',
      'Cable Laying',
      'Cable Tagging',
      'Cable Testing'
    ]
  },
  {
    stage: 'Controller & Hardware',
    stage_order: 9,
    activities: [
      'Controller Foundation',
      'Controller Installation',
      'UPS Installation',
      'Cabinet Wiring',
      'Networking Setup'
    ]
  },
  {
    stage: 'Power & Network',
    stage_order: 10,
    activities: [
      'Power Connection',
      'Earthing',
      'OFC Connectivity',
      'Switch/Router Installation'
    ]
  },
  {
    stage: 'Integration',
    stage_order: 11,
    activities: [
      'ATCS Software Integration',
      'Signal Synchronization',
      'Communication with Command Center'
    ]
  },
  {
    stage: 'Testing & Commissioning',
    stage_order: 12,
    activities: [
      'Dry Run',
      'Field Testing',
      'Client Inspection',
      'OEM Approval'
    ]
  },
  {
    stage: 'Go-Live',
    stage_order: 13,
    activities: [
      'Go-Live Confirmation',
      'Final Status Completed'
    ]
  }
];

const TES_STRUCTURE = [
  {
    stage: 'Survey',
    stage_order: 1,
    activities: [
      'Camera Location Finalization',
      'Line of Sight Check'
    ]
  },
  {
    stage: 'Pole & Structure',
    stage_order: 2,
    activities: [
      'Pole Installation',
      'Gantry Installation'
    ]
  },
  {
    stage: 'Camera Installation',
    stage_order: 3,
    activities: [
      'RLVD Camera Installation',
      'ANPR Camera Installation',
      'Speed Detection Camera Installation'
    ]
  },
  {
    stage: 'Cabling & Connectivity',
    stage_order: 4,
    activities: [
      'Power Cabling',
      'Data Connectivity',
      'Network Integration'
    ]
  },
  {
    stage: 'Software & Integration',
    stage_order: 5,
    activities: [
      'Backend Integration',
      'Challan System Testing'
    ]
  },
  {
    stage: 'Testing',
    stage_order: 6,
    activities: [
      'Violation Detection Testing',
      'Accuracy Check'
    ]
  },
  {
    stage: 'Go-Live',
    stage_order: 7,
    activities: [
      'System Live Status'
    ]
  }
];

const initializeJunctionActivities = async (junction_id, module) => {
  const structure = module === 'ATCS' ? ATCS_STRUCTURE : TES_STRUCTURE;

  for (const stageObj of structure) {
    for (let i = 0; i < stageObj.activities.length; i++) {
      const activity = stageObj.activities[i];
      const [existing] = await db.query(
        `SELECT id FROM activities 
         WHERE junction_id = ? AND module = ? AND stage = ? AND activity = ?`,
        [junction_id, module, stageObj.stage, activity]
      );

      if (existing.length === 0) {
        await db.query(
          `INSERT INTO activities 
           (junction_id, module, stage, stage_order, activity, activity_order, status)
           VALUES (?, ?, ?, ?, ?, ?, 'not_started')`,
          [junction_id, module, stageObj.stage, stageObj.stage_order, activity, i + 1]
        );
      }
    }
  }
};

const getFormData = async (req, res) => {
  try {
    const { junction_id, module } = req.params;

    if (!['ATCS', 'TES'].includes(module)) {
      return res.status(400).json({
        success: false,
        message: 'Module must be ATCS or TES.'
      });
    }

    const [junctions] = await db.query(
      `SELECT j.*, z.name as zone_name FROM junctions j
       LEFT JOIN zones z ON j.zone_id = z.id
       WHERE j.id = ?`,
      [junction_id]
    );

    if (junctions.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Junction not found.'
      });
    }

    await initializeJunctionActivities(junction_id, module);

    const [activities] = await db.query(
      `SELECT a.*, u.full_name as updated_by_name
       FROM activities a
       LEFT JOIN users u ON a.updated_by = u.id
       WHERE a.junction_id = ? AND a.module = ?
       ORDER BY a.stage_order, a.activity_order`,
      [junction_id, module]
    );

    const [photos] = await db.query(
      `SELECT ap.*, u.full_name as uploaded_by_name
       FROM activity_photos ap
       LEFT JOIN users u ON ap.uploaded_by = u.id
       WHERE ap.junction_id = ? AND ap.module = ?
       ORDER BY ap.uploaded_at DESC`,
      [junction_id, module]
    );

    const stageMap = {};
    for (const activity of activities) {
      if (!stageMap[activity.stage]) {
        stageMap[activity.stage] = {
          stage: activity.stage,
          stage_order: activity.stage_order,
          activities: [],
          photos: photos.filter(p => p.stage === activity.stage)
        };
      }
      stageMap[activity.stage].activities.push(activity);
    }

    const stages = Object.values(stageMap).sort((a, b) => a.stage_order - b.stage_order);

    const totalActivities = activities.length;
    const completedActivities = activities.filter(a => a.status === 'completed').length;
    const inProgressActivities = activities.filter(a => a.status === 'in_progress').length;
    const progressPercent = totalActivities > 0
      ? Math.round((completedActivities / totalActivities) * 100)
      : 0;

    return res.status(200).json({
      success: true,
      data: {
        junction: junctions[0],
        module,
        stages,
        summary: {
          total: totalActivities,
          completed: completedActivities,
          in_progress: inProgressActivities,
          not_started: totalActivities - completedActivities - inProgressActivities,
          progress_percent: progressPercent
        }
      }
    });

  } catch (err) {
    console.error('Get form data error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const updateActivity = async (req, res) => {
  try {
    const { activity_id } = req.params;
    const { status, remarks } = req.body;

    if (!['not_started', 'in_progress', 'completed'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status must be not_started, in_progress, or completed.'
      });
    }

    const [existing] = await db.query(
      'SELECT * FROM activities WHERE id = ?',
      [activity_id]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Activity not found.'
      });
    }

    const current = existing[0];
    let start_time = current.start_time;
    let completed_time = current.completed_time;

    if (status === 'in_progress' && !start_time) {
      start_time = new Date();
    }
    if (status === 'completed') {
      completed_time = new Date();
      if (!start_time) start_time = new Date();
    }
    if (status === 'not_started') {
      start_time = null;
      completed_time = null;
    }

    await db.query(
      `UPDATE activities 
       SET status = ?, remarks = ?, start_time = ?, 
           completed_time = ?, updated_by = ?
       WHERE id = ?`,
      [status, remarks || null, start_time, completed_time, req.user.id, activity_id]
    );

    await db.query(
      `INSERT INTO activity_history 
       (activity_id, junction_id, module, stage, activity, old_status, new_status, remarks, changed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        activity_id,
        current.junction_id,
        current.module,
        current.stage,
        current.activity,
        current.status,
        status,
        remarks || null,
        req.user.id
      ]
    );

    return res.status(200).json({
      success: true,
      message: 'Activity updated successfully.',
      data: { status, start_time, completed_time }
    });

  } catch (err) {
    console.error('Update activity error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const updateMultipleActivities = async (req, res) => {
  try {
    const { junction_id, module, updates } = req.body;

    if (!updates || updates.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No updates provided.'
      });
    }

    for (const update of updates) {
      const { activity_id, status, remarks } = update;

      const [existing] = await db.query(
        'SELECT * FROM activities WHERE id = ? AND junction_id = ? AND module = ?',
        [activity_id, junction_id, module]
      );

      if (existing.length === 0) continue;

      const current = existing[0];
      if (current.status === status) continue;

      let start_time = current.start_time;
      let completed_time = current.completed_time;

      if (status === 'in_progress' && !start_time) {
        start_time = new Date();
      }
      if (status === 'completed') {
        completed_time = new Date();
        if (!start_time) start_time = new Date();
      }
      if (status === 'not_started') {
        start_time = null;
        completed_time = null;
      }

      await db.query(
        `UPDATE activities 
         SET status = ?, remarks = ?, start_time = ?,
             completed_time = ?, updated_by = ?
         WHERE id = ?`,
        [status, remarks || null, start_time, completed_time, req.user.id, activity_id]
      );

      await db.query(
        `INSERT INTO activity_history 
         (activity_id, junction_id, module, stage, activity, old_status, new_status, remarks, changed_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [activity_id, junction_id, module, current.stage, current.activity, current.status, status, remarks || null, req.user.id]
      );
    }
    
    await notifyAllAdmins(
      `Inspection Updated — Junction`,
      `${updates.length} activities updated for junction ID ${junction_id} (${module} module).`,
      'info',
      junction_id,
      'inspection'
    );
    
    return res.status(200).json({
      success: true,
      message: 'Activities updated successfully.'
    });

  } catch (err) {
    console.error('Bulk update error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const uploadPhotos = async (req, res) => {
  try {
    const { junction_id, module, stage, sub_category, gps_latitude, gps_longitude } = req.body;

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No photos uploaded.'
      });
    }

    if (!junction_id || !module || !stage) {
      for (const file of req.files) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      }
      return res.status(400).json({
        success: false,
        message: 'Junction, module and stage are required.'
      });
    }

    const uploaded = [];
    for (const file of req.files) {
      const [result] = await db.query(
        `INSERT INTO activity_photos 
         (junction_id, module, stage, sub_category, file_path, original_name, gps_latitude, gps_longitude, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          junction_id, module, stage,
          sub_category || null,
          file.path.replace(/\\/g, '/'),
          file.originalname,
          gps_latitude || null,
          gps_longitude || null,
          req.user.id
        ]
      );
      uploaded.push({ id: result.insertId, file_path: file.path.replace(/\\/g, '/'), original_name: file.originalname });
    }

    return res.status(200).json({
      success: true,
      message: `${uploaded.length} photo(s) uploaded successfully.`,
      data: uploaded
    });

  } catch (err) {
    console.error('Upload photos error:', err.message);
    if (req.files) {
      for (const file of req.files) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      }
    }
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const getActivityHistory = async (req, res) => {
  try {
    const { junction_id, module } = req.params;
    const [history] = await db.query(
      `SELECT ah.*, u.full_name as changed_by_name
       FROM activity_history ah
       LEFT JOIN users u ON ah.changed_by = u.id
       WHERE ah.junction_id = ? AND ah.module = ?
       ORDER BY ah.changed_at DESC
       LIMIT 100`,
      [junction_id, module]
    );
    return res.status(200).json({ success: true, data: history });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const getAllJunctionsProgress = async (req, res) => {
  try {
    const { module } = req.params;

    const [junctions] = await db.query(
      `SELECT j.id, j.junction_code, j.name, j.status, j.type,
              z.name as zone_name
       FROM junctions j
       LEFT JOIN zones z ON j.zone_id = z.id
       WHERE j.type = ? OR j.type = 'BOTH'
       ORDER BY j.junction_code`,
      [module]
    );

    const result = [];
    for (const junction of junctions) {
      const [activities] = await db.query(
        `SELECT status, COUNT(*) as count
         FROM activities
         WHERE junction_id = ? AND module = ?
         GROUP BY status`,
        [junction.id, module]
      );

      const total = activities.reduce((sum, a) => sum + a.count, 0);
      const completed = activities.find(a => a.status === 'completed')?.count || 0;
      const in_progress = activities.find(a => a.status === 'in_progress')?.count || 0;
      const progress_percent = total > 0 ? Math.round((completed / total) * 100) : 0;

      result.push({
        ...junction,
        module,
        total_activities: total,
        completed,
        in_progress,
        not_started: total - completed - in_progress,
        progress_percent,
        has_data: total > 0
      });
    }

    return res.status(200).json({ success: true, data: result });

  } catch (err) {
    console.error('Get progress error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

module.exports = {
  getFormData,
  updateActivity,
  updateMultipleActivities,
  uploadPhotos,
  getActivityHistory,
  getAllJunctionsProgress
};