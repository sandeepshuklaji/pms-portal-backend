const express = require('express');
const router = express.Router();
const {
  getAll,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  clearAll,
  sendTestNotification
} = require('../controllers/notificationController');
const { verifyToken } = require('../middleware/auth');

router.get('/', verifyToken, getAll);
router.get('/unread-count', verifyToken, getUnreadCount);
router.patch('/:id/read', verifyToken, markAsRead);
router.patch('/mark-all-read', verifyToken, markAllAsRead);
router.delete('/clear-all', verifyToken, clearAll);
router.delete('/:id', verifyToken, deleteNotification);
router.post('/test', verifyToken, sendTestNotification);

module.exports = router;