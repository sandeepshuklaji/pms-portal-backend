const db = require('../config/db');

const getAll = async (req, res) => {
  try {
    const [notifications] = await db.query(
      `SELECT * FROM notifications 
       WHERE user_id = ? 
       ORDER BY created_at DESC 
       LIMIT 50`,
      [req.user.id]
    );
    return res.status(200).json({ success: true, data: notifications });
  } catch (err) {
    console.error('Get notifications error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const getUnreadCount = async (req, res) => {
  try {
    const [result] = await db.query(
      `SELECT COUNT(*) as count FROM notifications 
       WHERE user_id = ? AND is_read = FALSE`,
      [req.user.id]
    );
    return res.status(200).json({
      success: true,
      data: { count: result[0].count }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const markAsRead = async (req, res) => {
  try {
    await db.query(
      `UPDATE notifications SET is_read = TRUE 
       WHERE id = ? AND user_id = ?`,
      [req.params.id, req.user.id]
    );
    return res.status(200).json({
      success: true,
      message: 'Notification marked as read.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const markAllAsRead = async (req, res) => {
  try {
    await db.query(
      `UPDATE notifications SET is_read = TRUE 
       WHERE user_id = ?`,
      [req.user.id]
    );
    return res.status(200).json({
      success: true,
      message: 'All notifications marked as read.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const deleteNotification = async (req, res) => {
  try {
    await db.query(
      `DELETE FROM notifications WHERE id = ? AND user_id = ?`,
      [req.params.id, req.user.id]
    );
    return res.status(200).json({
      success: true,
      message: 'Notification deleted.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const clearAll = async (req, res) => {
  try {
    await db.query(
      `DELETE FROM notifications WHERE user_id = ?`,
      [req.user.id]
    );
    return res.status(200).json({
      success: true,
      message: 'All notifications cleared.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const createNotification = async (user_id, title, message, type, reference_id, reference_module) => {
  try {
    await db.query(
      `INSERT INTO notifications 
       (user_id, title, message, type, reference_id, reference_module, is_read)
       VALUES (?, ?, ?, ?, ?, ?, FALSE)`,
      [user_id, title, message, type, reference_id || null, reference_module || null]
    );
  } catch (err) {
    console.error('Create notification error:', err.message);
  }
};

const notifyAllAdmins = async (title, message, type, reference_id, reference_module) => {
  try {
    const [admins] = await db.query(
      `SELECT u.id FROM users u 
       JOIN roles r ON u.role_id = r.id 
       WHERE r.name IN ('Admin', 'Project Director', 'Senior PM', 'Project Manager')
       AND u.status = 'active'`
    );
    for (const admin of admins) {
      await createNotification(admin.id, title, message, type, reference_id, reference_module);
    }
  } catch (err) {
    console.error('Notify admins error:', err.message);
  }
};

const sendTestNotification = async (req, res) => {
  try {
    await createNotification(
      req.user.id,
      'Test Notification',
      'This is a test notification from PMS Portal.',
      'info',
      null,
      null
    );
    return res.status(200).json({
      success: true,
      message: 'Test notification sent.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

module.exports = {
  getAll,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  clearAll,
  createNotification,
  notifyAllAdmins,
  sendTestNotification
};