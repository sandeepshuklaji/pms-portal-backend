const db = require('../config/db');
const path = require('path');
const fs = require('fs');

// Get all documents with filters
const getAll = async (req, res) => {
  try {
    const { category, doc_type, junction_id, search } = req.query;

    let query = `
      SELECT 
        d.id,
        d.title,
        d.doc_type,
        d.category,
        d.file_path,
        d.version,
        d.status,
        d.uploaded_at,
        d.junction_id,
        d.milestone_id,
        j.name as junction_name,
        j.junction_code,
        u.full_name as uploaded_by_name
      FROM documents d
      LEFT JOIN junctions j ON d.junction_id = j.id
      LEFT JOIN users u ON d.uploaded_by = u.id
      WHERE 1=1
    `;
    const params = [];

    if (category) { query += ' AND d.category = ?'; params.push(category); }
    if (doc_type) { query += ' AND d.doc_type = ?'; params.push(doc_type); }
    if (junction_id) { query += ' AND d.junction_id = ?'; params.push(junction_id); }
    if (search) {
      query += ' AND (d.title LIKE ? OR d.doc_type LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    query += ' ORDER BY d.uploaded_at DESC';

    const [rows] = await db.query(query, params);
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Get single document
const getOne = async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT d.*, j.name as junction_name, j.junction_code,
             u.full_name as uploaded_by_name
      FROM documents d
      LEFT JOIN junctions j ON d.junction_id = j.id
      LEFT JOIN users u ON d.uploaded_by = u.id
      WHERE d.id = ?
    `, [req.params.id]);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }
    res.json({ success: true, data: rows[0] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Upload new document
const upload = async (req, res) => {
  try {
    const { title, doc_type, category, junction_id, milestone_id, version, status } = req.body;

    if (!title || !doc_type || !category) {
      if (req.file) fs.unlinkSync(req.file.path);
      return res.status(400).json({ success: false, message: 'Title, doc type, and category are required' });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please upload a file' });
    }

    const file_path = req.file.filename;

    const [result] = await db.query(`
      INSERT INTO documents 
        (title, doc_type, category, junction_id, milestone_id, file_path, version, status, uploaded_by, uploaded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
    `, [
      title,
      doc_type,
      category,
      junction_id || null,
      milestone_id || null,
      file_path,
      version || '1.0',
      status || 'draft',
      req.user.id
    ]);

    res.status(201).json({ success: true, message: 'Document uploaded successfully', id: result.insertId });
  } catch (error) {
    console.error(error);
    if (req.file) fs.unlinkSync(req.file.path);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Update document metadata
const update = async (req, res) => {
  try {
    const { title, doc_type, category, junction_id, milestone_id, version, status } = req.body;
    const { id } = req.params;

    const [existing] = await db.query('SELECT id FROM documents WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    await db.query(`
      UPDATE documents SET
        title = ?, doc_type = ?, category = ?,
        junction_id = ?, milestone_id = ?,
        version = ?, status = ?
      WHERE id = ?
    `, [title, doc_type, category, junction_id || null, milestone_id || null, version, status, id]);

    res.json({ success: true, message: 'Document updated successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Delete document
const deleteDoc = async (req, res) => {
  try {
    const [rows] = await db.query('SELECT file_path FROM documents WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    // Delete file from disk
    const filePath = path.join(__dirname, '../uploads/documents', rows[0].file_path);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

    await db.query('DELETE FROM documents WHERE id = ?', [req.params.id]);
    res.json({ success: true, message: 'Document deleted successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Download / serve a document file
const download = async (req, res) => {
  try {
    const [rows] = await db.query('SELECT file_path, title FROM documents WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    const filePath = path.join(__dirname, '../uploads/documents', rows[0].file_path);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'File not found on server' });
    }

    res.download(filePath, rows[0].file_path);
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Get document type options (distinct values already in DB)
const getDocTypes = async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT DISTINCT doc_type FROM documents WHERE doc_type IS NOT NULL ORDER BY doc_type'
    );
    res.json({ success: true, data: rows.map(r => r.doc_type) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Get summary stats for documents dashboard
const getStats = async (req, res) => {
  try {
    const [stats] = await db.query(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN category = 'inward' THEN 1 ELSE 0 END) as inward,
        SUM(CASE WHEN category = 'outward' THEN 1 ELSE 0 END) as outward,
        SUM(CASE WHEN category = 'draft' THEN 1 ELSE 0 END) as draft,
        SUM(CASE WHEN category = 'approved' THEN 1 ELSE 0 END) as approved,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as status_approved
      FROM documents
    `);
    res.json({ success: true, data: stats[0] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = { getAll, getOne, upload, update, deleteDoc, download, getDocTypes, getStats };