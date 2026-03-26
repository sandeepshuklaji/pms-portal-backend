const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/auth');
const upload = require('../middleware/uploadMiddleware');
const {
  getAll,
  getOne,
  upload: uploadDoc,
  update,
  deleteDoc,
  download,
  getDocTypes,
  getStats
} = require('../controllers/documentController');

router.use(verifyToken);

router.get('/stats', getStats);
router.get('/types', getDocTypes);
router.get('/', getAll);
router.get('/:id', getOne);
router.post('/', upload.single('file'), uploadDoc);
router.put('/:id', update);
router.delete('/:id', deleteDoc);
router.get('/:id/download', download);

module.exports = router;