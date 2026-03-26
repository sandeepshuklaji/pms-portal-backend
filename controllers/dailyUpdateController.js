const db = require('../config/db');

exports.createDailyUpdate = async (req, res) => {
  try {
    const {
      junction_id,
      work_type,
      approach_type,
      pole_type,
      status,
      work_done,
      progress_percent,
      issues,
      next_plan
    } = req.body;

    const user_id = req.user.id;

    const [result] = await db.execute(
      `INSERT INTO daily_updates 
      (junction_id, user_id, update_date, update_time, work_type, approach_type, pole_type, status, work_done, progress_percent, issues, next_plan)
      VALUES (?, ?, CURDATE(), CURTIME(), ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        junction_id,
        user_id,
        work_type,
        approach_type,
        pole_type,
        status,
        work_done,
        progress_percent,
        issues,
        next_plan
      ]
    );

    const update_id = result.insertId;

    // Save images
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        await db.execute(
          `INSERT INTO daily_update_images (update_id, file_path)
           VALUES (?, ?)`,
          [update_id, file.path]
        );
      }
    }

    res.json({ message: "Daily update saved successfully" });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Server Error" });
  }
};