const db = require('../config/db');
const xlsx = require('xlsx');
const fs = require('fs');

const getAllBOQ = async (req, res) => {
  try {
    const [items] = await db.query(
      `SELECT b.*, 
              COALESCE(i.received_qty, 0) as received_qty,
              COALESCE(i.issued_qty, 0) as issued_qty,
              COALESCE(i.balance_qty, 0) as balance_qty,
              COALESCE(i.low_stock_threshold, 20) as low_stock_threshold,
              i.updated_at as inventory_updated_at
       FROM boq_items b
       LEFT JOIN inventory i ON b.id = i.boq_item_id
       ORDER BY b.created_at DESC`
    );
    return res.status(200).json({ success: true, data: items });
  } catch (err) {
    console.error('Get BOQ error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const createBOQ = async (req, res) => {
  try {
    const { item_code, name, description, category, unit, ordered_quantity, unit_rate } = req.body;

    if (!item_code || !name || !category || !unit) {
      return res.status(400).json({
        success: false,
        message: 'Item code, name, category and unit are required.'
      });
    }

    const [existing] = await db.query(
      'SELECT id FROM boq_items WHERE item_code = ?', [item_code]
    );
    if (existing.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Item code already exists.'
      });
    }

    const [result] = await db.query(
      `INSERT INTO boq_items (item_code, name, description, category, unit, ordered_quantity, unit_rate)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [item_code, name, description || null, category, unit, ordered_quantity || 0, unit_rate || 0]
    );

    await db.query(
      `INSERT INTO inventory (boq_item_id, received_qty, issued_qty, balance_qty)
       VALUES (?, 0, 0, 0)`,
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: 'BOQ item created successfully.',
      data: { id: result.insertId }
    });
  } catch (err) {
    console.error('Create BOQ error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const updateBOQ = async (req, res) => {
  try {
    const { name, description, category, unit, ordered_quantity, unit_rate } = req.body;
    await db.query(
      `UPDATE boq_items SET name=?, description=?, category=?, unit=?,
       ordered_quantity=?, unit_rate=? WHERE id=?`,
      [name, description || null, category, unit, ordered_quantity || 0, unit_rate || 0, req.params.id]
    );
    return res.status(200).json({ success: true, message: 'BOQ item updated successfully.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const receiveStock = async (req, res) => {
  const connection = await db.getConnection();

  try {
    const { boq_item_id, quantity, supplier_name, invoice_number } = req.body;

    if (!boq_item_id || !quantity || quantity <= 0) {
      return res.status(400).json({
        success: false,
        message: 'BOQ item and valid quantity are required.'
      });
    }

    await connection.beginTransaction();

    // 🔐 Role check (Admin override allowed)
    const isAdmin = req.user?.role === 'admin';

    // 1️⃣ Get ordered quantity
    const [boq] = await connection.query(
      'SELECT ordered_quantity FROM boq_items WHERE id = ?',
      [boq_item_id]
    );

    const orderedQty = boq.length > 0 ? parseFloat(boq[0].ordered_quantity) : 0;

    // 2️⃣ Lock inventory row
    const [inv] = await connection.query(
      'SELECT * FROM inventory WHERE boq_item_id = ? FOR UPDATE',
      [boq_item_id]
    );

    const currentReceived = inv.length > 0 ? parseFloat(inv[0].received_qty) : 0;

    // 🚨 Prevent over receiving (except Admin)
    if (!isAdmin && orderedQty > 0 && (currentReceived + quantity) > orderedQty) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Cannot receive more than ordered quantity (${orderedQty}). Contact Admin.`
      });
    }

    // 3️⃣ Insert Goods Receipt (Audit trail)
    await connection.query(
      `INSERT INTO goods_receipts 
       (boq_item_id, quantity, supplier_name, invoice_number, received_by)
       VALUES (?, ?, ?, ?, ?)`,
      [boq_item_id, quantity, supplier_name || null, invoice_number || null, req.user?.id || null]
    );

    // 4️⃣ Update inventory
    if (inv.length > 0) {
      await connection.query(
        `UPDATE inventory 
         SET received_qty = received_qty + ?, 
             balance_qty = balance_qty + ?
         WHERE boq_item_id = ?`,
        [quantity, quantity, boq_item_id]
      );
    } else {
      await connection.query(
        `INSERT INTO inventory 
         (boq_item_id, received_qty, issued_qty, balance_qty)
         VALUES (?, ?, 0, ?)`,
        [boq_item_id, quantity, quantity]
      );
    }

    await connection.commit();

    return res.status(200).json({
      success: true,
      message: `Stock received successfully. ${quantity} units added.`
    });

  } catch (err) {
    await connection.rollback();
    console.error('Receive stock error:', err);

    return res.status(500).json({
      success: false,
      message: err.sqlMessage || err.message || 'Server error.'
    });

  } finally {
    connection.release();
  }
};
const adjustStock = async (req, res) => {
  try {
    const { boq_item_id, received_qty, issued_qty } = req.body;

    if (req.user?.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Only admin can adjust stock.'
      });
    }

    const balance = received_qty - issued_qty;

    await db.query(
      `UPDATE inventory 
       SET received_qty=?, issued_qty=?, balance_qty=? 
       WHERE boq_item_id=?`,
      [received_qty, issued_qty, balance < 0 ? 0 : balance, boq_item_id]
    );

    return res.json({
      success: true,
      message: "Stock adjusted successfully by admin"
    });

  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message
    });
  }
};
const getMaterialRequests = async (req, res) => {
  try {
    const [requests] = await db.query(
      `SELECT mr.*, j.name as junction_name, j.junction_code,
              u.full_name as requested_by_name,
              a.full_name as approved_by_name
       FROM material_requests mr
       LEFT JOIN junctions j ON mr.junction_id = j.id
       LEFT JOIN users u ON mr.requested_by = u.id
       LEFT JOIN users a ON mr.approved_by = a.id
       ORDER BY mr.created_at DESC`
    );

    for (let req_item of requests) {
      const [items] = await db.query(
        `SELECT mri.*, b.name as item_name, b.item_code, b.unit
         FROM material_request_items mri
         LEFT JOIN boq_items b ON mri.boq_item_id = b.id
         WHERE mri.request_id = ?`,
        [req_item.id]
      );
      req_item.items = items;
    }

    return res.status(200).json({ success: true, data: requests });
  } catch (err) {
    console.error('Get requests error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const createMaterialRequest = async (req, res) => {
  try {
    const { junction_id, items } = req.body;

    if (!junction_id || !items || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Junction and at least one item are required.'
      });
    }

    const [result] = await db.query(
      `INSERT INTO material_requests (junction_id, requested_by, status)
       VALUES (?, ?, 'pending')`,
      [junction_id, req.user.id]
    );

    for (const item of items) {
      await db.query(
        `INSERT INTO material_request_items (request_id, boq_item_id, requested_qty)
         VALUES (?, ?, ?)`,
        [result.insertId, item.boq_item_id, item.requested_qty]
      );
    }

    return res.status(201).json({
      success: true,
      message: 'Material request submitted successfully.',
      data: { id: result.insertId }
    });
  } catch (err) {
    console.error('Create request error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const approveMaterialRequest = async (req, res) => {
  try {
    const { createNotification, notifyAllAdmins } = require('./notificationController');
    const { action, rejection_comment } = req.body;
    const requestId = req.params.id;

    if (!['approved', 'rejected'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Action must be approved or rejected.' });
    }

    const [requests] = await db.query(
      'SELECT * FROM material_requests WHERE id = ?', [requestId]
    );
    if (requests.length === 0) {
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }

    await db.query(
      `UPDATE material_requests SET status=?, approved_by=?, approved_at=NOW(),
       rejection_comment=? WHERE id=?`,
      [action, req.user.id, rejection_comment || null, requestId]
    );

    if (action === 'approved') {
      const [items] = await db.query(
        'SELECT * FROM material_request_items WHERE request_id = ?', [requestId]
      );

      for (const item of items) {
        const [inv] = await db.query(
          'SELECT * FROM inventory WHERE boq_item_id = ?', [item.boq_item_id]
        );

        if (inv.length > 0) {
          const newIssued = parseFloat(inv[0].issued_qty) + parseFloat(item.requested_qty);
          const newBalance = parseFloat(inv[0].received_qty) - newIssued;

          await db.query(
            `UPDATE inventory SET issued_qty=?, balance_qty=? WHERE boq_item_id=?`,
            [newIssued, newBalance < 0 ? 0 : newBalance, item.boq_item_id]
          );

          await db.query(
            `UPDATE material_request_items SET issued_qty=? WHERE id=?`,
            [item.requested_qty, item.id]
          );
        }
      }

      await db.query(
        `UPDATE material_requests SET status='issued' WHERE id=?`,
        [requestId]
      );
    }

    await createNotification(
      requests[0].requested_by,
      `Material Request ${action === 'approved' ? 'Approved ✅' : 'Rejected ❌'}`,
      `Your material request #${requestId} has been ${action}.`,
      action === 'approved' ? 'success' : 'warning',
      requestId,
      'material_request'
    );

    return res.status(200).json({
      success: true,
      message: `Request ${action} successfully.`
    });
  } catch (err) {
    console.error('Approve request error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const getGoodsReceipts = async (req, res) => {
  try {
    const [receipts] = await db.query(
      `SELECT gr.*, b.name as item_name, b.item_code, b.unit,
              u.full_name as received_by_name
       FROM goods_receipts gr
       LEFT JOIN boq_items b ON gr.boq_item_id = b.id
       LEFT JOIN users u ON gr.received_by = u.id
       ORDER BY gr.received_at DESC`
    );
    return res.status(200).json({ success: true, data: receipts });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const uploadBOQExcel = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded.' });
    }

    const workbook = xlsx.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows = xlsx.utils.sheet_to_json(sheet);

    if (rows.length === 0) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ success: false, message: 'Excel file is empty.' });
    }

    let inserted = 0;
    let updated = 0;
    let errors = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 2;

      const item_code = row['Item Code'] || row['item_code'] || '';
      const name = row['Item Name'] || row['name'] || '';
      const description = row['Description'] || row['description'] || '';
      const category = row['Category'] || row['category'] || '';
      const unit = row['Unit'] || row['unit'] || '';
      const ordered_quantity = parseFloat(row['Ordered Quantity'] || row['ordered_quantity'] || 0);
      const unit_rate = parseFloat(row['Unit Rate'] || row['unit_rate'] || 0);

      if (!item_code || !name) {
        errors.push(`Row ${rowNum}: Item Code and Item Name are required.`);
        continue;
      }

      if (!['active', 'passive', 'Active', 'Passive'].includes(category)) {
        errors.push(`Row ${rowNum}: Category must be Active or Passive.`);
        continue;
      }

      const [existing] = await db.query(
        'SELECT id FROM boq_items WHERE item_code = ?', [item_code]
      );

      if (existing.length > 0) {
        await db.query(
          `UPDATE boq_items SET name=?, description=?, category=?, unit=?,
           ordered_quantity=?, unit_rate=? WHERE item_code=?`,
          [name, description, category.toLowerCase(), unit, ordered_quantity, unit_rate, item_code]
        );
        updated++;
      } else {
        const [result] = await db.query(
          `INSERT INTO boq_items (item_code, name, description, category, unit, ordered_quantity, unit_rate)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [item_code, name, description, category.toLowerCase(), unit, ordered_quantity, unit_rate]
        );

        await db.query(
          `INSERT INTO inventory (boq_item_id, received_qty, issued_qty, balance_qty)
           VALUES (?, 0, 0, 0)`,
          [result.insertId]
        );
        inserted++;
      }
    }

    fs.unlinkSync(req.file.path);

    return res.status(200).json({
      success: true,
      message: `Upload complete. ${inserted} inserted, ${updated} updated.`,
      data: { inserted, updated, errors, total: rows.length }
    });
  } catch (err) {
    console.error('BOQ Excel upload error:', err.message);
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    return res.status(500).json({ success: false, message: 'Failed to process Excel file.' });
  }
};

const downloadBOQTemplate = (req, res) => {
  try {
    const templateData = [
      {
        'Item Code': 'BOQ-001',
        'Item Name': 'Traffic Signal Controller',
        'Description': 'ATCS Compatible Signal Controller',
        'Category': 'Active',
        'Unit': 'Nos',
        'Ordered Quantity': 50,
        'Unit Rate': 125000
      },
      {
        'Item Code': 'BOQ-002',
        'Item Name': 'LED Signal Head 3 Aspect',
        'Description': '300mm LED Signal Head',
        'Category': 'Active',
        'Unit': 'Nos',
        'Ordered Quantity': 200,
        'Unit Rate': 18000
      },
      {
        'Item Code': 'BOQ-003',
        'Item Name': 'GI Pole 6 Meter',
        'Description': 'Galvanized Iron Pole',
        'Category': 'Passive',
        'Unit': 'Nos',
        'Ordered Quantity': 150,
        'Unit Rate': 12000
      },
      {
        'Item Code': 'BOQ-004',
        'Item Name': 'Armoured Cable 4 Core',
        'Description': '4 Core 2.5 Sqmm Armoured Cable',
        'Category': 'Passive',
        'Unit': 'Mtr',
        'Ordered Quantity': 5000,
        'Unit Rate': 185
      }
    ];

    const workbook = xlsx.utils.book_new();
    const worksheet = xlsx.utils.json_to_sheet(templateData);
    worksheet['!cols'] = [
      { wch: 12 }, { wch: 35 }, { wch: 35 },
      { wch: 12 }, { wch: 10 }, { wch: 18 }, { wch: 12 }
    ];
    xlsx.utils.book_append_sheet(workbook, worksheet, 'BOQ Items');

    const buffer = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', 'attachment; filename=boq_upload_template.xlsx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed to generate template.' });
  }
};

const getInventorySummary = async (req, res) => {
  try {
    const [summary] = await db.query(
      `SELECT 
        COUNT(b.id) as total_items,
        SUM(COALESCE(i.received_qty, 0)) as total_received,
        SUM(COALESCE(i.issued_qty, 0)) as total_issued,
        SUM(COALESCE(i.balance_qty, 0)) as total_balance,
        COUNT(CASE WHEN COALESCE(i.balance_qty, 0) <= COALESCE(i.low_stock_threshold, 20) THEN 1 END) as low_stock_count,
        SUM(b.ordered_quantity * b.unit_rate) as total_contract_value
       FROM boq_items b
       LEFT JOIN inventory i ON b.id = i.boq_item_id`
    );
    return res.status(200).json({ success: true, data: summary[0] });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

module.exports = {
  getAllBOQ, createBOQ, updateBOQ,
  receiveStock, getGoodsReceipts,
  getMaterialRequests, createMaterialRequest, approveMaterialRequest,
  uploadBOQExcel, downloadBOQTemplate,
  getInventorySummary
};