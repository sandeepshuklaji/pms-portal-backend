const db = require('../config/db');
const xlsx = require('xlsx');
const path = require('path');
const fs = require('fs');

const getAll = async (req, res) => {
  try {
    const [junctions] = await db.query(
      `SELECT j.*, z.name as zone_name, w.name as ward_name,
              u.full_name as expert_name
       FROM junctions j
       LEFT JOIN zones z ON j.zone_id = z.id
       LEFT JOIN wards w ON j.ward_id = w.id
       LEFT JOIN users u ON j.assigned_expert_id = u.id
       ORDER BY j.created_at DESC`
    );
    return res.status(200).json({ success: true, data: junctions });
  } catch (err) {
    console.error('Get junctions error:', err.message);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const getOne = async (req, res) => {
  try {
    const [junctions] = await db.query(
      `SELECT j.*, z.name as zone_name, w.name as ward_name
       FROM junctions j
       LEFT JOIN zones z ON j.zone_id = z.id
       LEFT JOIN wards w ON j.ward_id = w.id
       WHERE j.id = ?`,
      [req.params.id]
    );
    if (junctions.length === 0) {
      return res.status(404).json({ success: false, message: 'Junction not found.' });
    }
    return res.status(200).json({ success: true, data: junctions[0] });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const create = async (req, res) => {
  try {
    const { junction_code, name, type, zone_id, ward_id, latitude, longitude, priority, notes } = req.body;
    if (!junction_code || !name || !type) {
      return res.status(400).json({ success: false, message: 'Code, name and type are required.' });
    }
    const [result] = await db.query(
      `INSERT INTO junctions (junction_code, name, type, zone_id, ward_id, latitude, longitude, priority, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [junction_code, name, type, zone_id || null, ward_id || null, latitude || null, longitude || null, priority || 1, notes || null]
    );
    return res.status(201).json({ success: true, message: 'Junction created.', data: { id: result.insertId } });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ success: false, message: 'Junction code already exists.' });
    }
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const update = async (req, res) => {
  try {
    const { name, type, status, zone_id, ward_id, latitude, longitude, notes } = req.body;
    await db.query(
      `UPDATE junctions SET name=?, type=?, status=?, zone_id=?, ward_id=?,
       latitude=?, longitude=?, notes=?, status_updated_at=NOW()
       WHERE id=?`,
      [name, type, status, zone_id || null, ward_id || null, latitude || null, longitude || null, notes || null, req.params.id]
    );
    return res.status(200).json({ success: true, message: 'Junction updated.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

const uploadExcel = async (req, res) => {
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

      const junction_code = row['Junction Code'] || row['junction_code'] || row['Code'] || '';
      const name = row['Junction Name'] || row['name'] || row['Name'] || '';
      const type = row['Type'] || row['type'] || 'ATCS';
      const latitude = row['Latitude'] || row['latitude'] || null;
      const longitude = row['Longitude'] || row['longitude'] || null;
      const zone_name = row['Zone'] || row['zone'] || null;
      const ward_name = row['Ward'] || row['ward'] || null;
      const priority = row['Priority'] || row['priority'] || 1;
      const notes = row['Notes'] || row['notes'] || null;

      if (!junction_code || !name) {
        errors.push(`Row ${rowNum}: Junction Code and Name are required.`);
        continue;
      }

      if (!['ATCS', 'TES', 'BOTH'].includes(type.toString().toUpperCase())) {
        errors.push(`Row ${rowNum}: Type must be ATCS, TES or BOTH.`);
        continue;
      }

      let zone_id = null;
      let ward_id = null;

      if (zone_name) {
        const [zones] = await db.query('SELECT id FROM zones WHERE name = ?', [zone_name]);
        if (zones.length > 0) {
          zone_id = zones[0].id;
        } else {
          const [newZone] = await db.query('INSERT INTO zones (name) VALUES (?)', [zone_name]);
          zone_id = newZone.insertId;
        }
      }

      if (ward_name && zone_id) {
        const [wards] = await db.query('SELECT id FROM wards WHERE name = ? AND zone_id = ?', [ward_name, zone_id]);
        if (wards.length > 0) {
          ward_id = wards[0].id;
        } else {
          const [newWard] = await db.query('INSERT INTO wards (name, zone_id) VALUES (?, ?)', [ward_name, zone_id]);
          ward_id = newWard.insertId;
        }
      }

      const [existing] = await db.query(
        'SELECT id FROM junctions WHERE junction_code = ?',
        [junction_code]
      );

      if (existing.length > 0) {
        await db.query(
          `UPDATE junctions SET name=?, type=?, latitude=?, longitude=?,
           zone_id=?, ward_id=?, priority=?, notes=?
           WHERE junction_code=?`,
          [name, type.toUpperCase(), latitude, longitude, zone_id, ward_id, priority, notes, junction_code]
        );
        updated++;
      } else {
        await db.query(
          `INSERT INTO junctions (junction_code, name, type, latitude, longitude, zone_id, ward_id, priority, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [junction_code, name, type.toUpperCase(), latitude, longitude, zone_id, ward_id, priority, notes]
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
    console.error('Excel upload error:', err.message);
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    return res.status(500).json({ success: false, message: 'Failed to process Excel file.' });
  }
};

const downloadTemplate = (req, res) => {
  try {
    const templateData = [
      {
        'Junction Code': 'JN-001',
        'Junction Name': 'Kalawad Road Junction',
        'Type': 'ATCS',
        'Zone': 'North Zone',
        'Ward': 'Ward 1',
        'Latitude': '22.3039',
        'Longitude': '70.8022',
        'Priority': 1,
        'Notes': 'Main junction near highway'
      },
      {
        'Junction Code': 'JN-002',
        'Junction Name': 'Bhaktinagar Circle',
        'Type': 'TES',
        'Zone': 'South Zone',
        'Ward': 'Ward 5',
        'Latitude': '22.2960',
        'Longitude': '70.7984',
        'Priority': 2,
        'Notes': 'High traffic junction'
      },
      {
        'Junction Code': 'JN-003',
        'Junction Name': '150 Feet Ring Road',
        'Type': 'BOTH',
        'Zone': 'East Zone',
        'Ward': 'Ward 8',
        'Latitude': '22.3100',
        'Longitude': '70.8100',
        'Priority': 1,
        'Notes': ''
      }
    ];

    const workbook = xlsx.utils.book_new();
    const worksheet = xlsx.utils.json_to_sheet(templateData);

    worksheet['!cols'] = [
      { wch: 15 },
      { wch: 30 },
      { wch: 10 },
      { wch: 15 },
      { wch: 15 },
      { wch: 12 },
      { wch: 12 },
      { wch: 10 },
      { wch: 30 }
    ];

    xlsx.utils.book_append_sheet(workbook, worksheet, 'Junctions');

    const buffer = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Disposition', 'attachment; filename=junction_upload_template.xlsx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);

  } catch (err) {
    console.error('Template download error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to generate template.' });
  }
};

module.exports = { getAll, getOne, create, update, uploadExcel, downloadTemplate };