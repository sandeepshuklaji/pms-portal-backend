const db = require('../config/db');
const bcrypt = require('bcryptjs');

const getAll = async (req, res) => {
  try {
    const [users] = await db.query(
      `SELECT u.id, u.full_name, u.email, u.mobile, u.status,
              u.last_login, u.created_at, r.name as role_name, r.id as role_id
       FROM users u
       LEFT JOIN roles r ON u.role_id = r.id
       ORDER BY u.created_at DESC`
    );
    return res.status(200).json({ success: true, data: users });
  } catch (err) {
    console.error('Get users error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const getRoles = async (req, res) => {
  try {
    const [roles] = await db.query('SELECT * FROM roles ORDER BY id');
    return res.status(200).json({ success: true, data: roles });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const getOne = async (req, res) => {
  try {
    const [users] = await db.query(
      `SELECT u.id, u.full_name, u.email, u.mobile, u.status,
              u.last_login, u.created_at, r.name as role_name, r.id as role_id
       FROM users u
       LEFT JOIN roles r ON u.role_id = r.id
       WHERE u.id = ?`,
      [req.params.id]
    );
    if (users.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    return res.status(200).json({ success: true, data: users[0] });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const create = async (req, res) => {
  try {
    const { full_name, email, mobile, password, role_id } = req.body;

    if (!full_name || !email || !password || !role_id) {
      return res.status(400).json({
        success: false,
        message: 'Full name, email, password and role are required.'
      });
    }

    const [existing] = await db.query(
      'SELECT id FROM users WHERE email = ?', [email]
    );
    if (existing.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Email already exists.'
      });
    }

    const password_hash = await bcrypt.hash(password, 10);

    const [result] = await db.query(
      `INSERT INTO users (full_name, email, mobile, password_hash, role_id, status)
       VALUES (?, ?, ?, ?, ?, 'active')`,
      [full_name, email, mobile || null, password_hash, role_id]
    );

    return res.status(201).json({
      success: true,
      message: 'User created successfully.',
      data: { id: result.insertId }
    });
  } catch (err) {
    console.error('Create user error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const update = async (req, res) => {
  try {
    const { full_name, email, mobile, role_id, status, password } = req.body;

    if (!full_name || !email || !role_id) {
      return res.status(400).json({
        success: false,
        message: 'Full name, email and role are required.'
      });
    }

    const [existing] = await db.query(
      'SELECT id FROM users WHERE email = ? AND id != ?',
      [email, req.params.id]
    );
    if (existing.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Email already used by another user.'
      });
    }

    if (password && password.length >= 6) {
      const password_hash = await bcrypt.hash(password, 10);
      await db.query(
        `UPDATE users SET full_name=?, email=?, mobile=?,
         role_id=?, status=?, password_hash=? WHERE id=?`,
        [full_name, email, mobile || null, role_id, status, password_hash, req.params.id]
      );
    } else {
      await db.query(
        `UPDATE users SET full_name=?, email=?, mobile=?,
         role_id=?, status=? WHERE id=?`,
        [full_name, email, mobile || null, role_id, status, req.params.id]
      );
    }

    return res.status(200).json({
      success: true,
      message: 'User updated successfully.'
    });
  } catch (err) {
    console.error('Update user error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const toggleStatus = async (req, res) => {
  try {
    const [users] = await db.query(
      'SELECT status FROM users WHERE id = ?', [req.params.id]
    );
    if (users.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    const newStatus = users[0].status === 'active' ? 'inactive' : 'active';
    await db.query(
      'UPDATE users SET status = ? WHERE id = ?',
      [newStatus, req.params.id]
    );
    return res.status(200).json({
      success: true,
      message: `User ${newStatus === 'active' ? 'activated' : 'deactivated'} successfully.`,
      data: { status: newStatus }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

module.exports = { getAll, getOne, getRoles, create, update, toggleStatus };