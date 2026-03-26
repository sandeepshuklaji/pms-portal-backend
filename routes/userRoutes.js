const express = require('express');
const router = express.Router();
const {
  getAll, getOne, getRoles,
  create, update, toggleStatus
} = require('../controllers/userController');
const { verifyToken } = require('../middleware/auth');

router.get('/', verifyToken, getAll);
router.get('/roles', verifyToken, getRoles);
router.get('/:id', verifyToken, getOne);
router.post('/', verifyToken, create);
router.put('/:id', verifyToken, update);
router.patch('/:id/toggle-status', verifyToken, toggleStatus);

module.exports = router;