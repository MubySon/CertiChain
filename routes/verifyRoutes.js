const express = require('express');
const multer = require('multer');
const config = require('../config');
const { requireAuth, requireStaff } = require('../middleware/auth');
const certificateService = require('../services/certificateService');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

function getRequestBaseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return host ? `${proto}://${host}` : config.APP_BASE_URL;
}

// Verification module is restricted strictly to authorized NSUK Staff & Registrar
router.use(requireAuth, requireStaff);

router.post('/lookup', async (req, res, next) => {
  try {
    const query = req.body.query || req.body.certificateId || req.body.hash || '';
    const method = req.body.method === 'QR_SCAN' ? 'QR_SCAN' : 'ID_LOOKUP';
    const result = await certificateService.verifyByQuery(query, {
      method,
      baseUrl: getRequestBaseUrl(req),
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.get('/lookup/:query', async (req, res, next) => {
  try {
    const result = await certificateService.verifyByQuery(req.params.query, {
      method: 'ID_LOOKUP',
      baseUrl: getRequestBaseUrl(req),
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/pdf', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res
        .status(400)
        .json({ error: 'Please select or drop a PDF document to verify.' });
    }
    const result = await certificateService.verifyUploadedPdf(
      req.file.buffer,
      req.file.originalname,
      { baseUrl: getRequestBaseUrl(req) }
    );
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
