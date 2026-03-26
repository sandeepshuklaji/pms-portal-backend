const db = require('../config/db');

const auditLog = (action, module) => {
  return async (req, res, next) => {
    const originalJson = res.json.bind(res);

    res.json = async (data) => {
      if (data.success && req.user) {
        try {
          await db.query(
            `INSERT INTO audit_logs 
             (user_id, action, module, record_id, ip_address) 
             VALUES (?, ?, ?, ?, ?)`,
            [
              req.user.id,
              action,
              module,
              data.data ? data.data.id || null : null,
              req.ip
            ]
          );
        } catch (err) {
          console.error('Audit log error:', err.message);
        }
      }
      originalJson(data);
    };
    next();
  };
};

module.exports = auditLog;