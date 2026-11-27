const express = require('express');
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const config = require('../config');
const { requireAuth, requireRole, requireStaff } = require('../middleware/auth');
const certificateService = require('../services/certificateService');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function getRequestBaseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return host ? `${proto}://${host}` : config.APP_BASE_URL;
}

router.get(
  '/sample-csv',
  requireAuth,
  requireRole('registrar', 'result_admin'),
  (_req, res) => {
    const csvLines = [
      'studentName,studentEmail,matricNumber,degreeType,programme,faculty,honoursClass,cgpa,graduationDate',
      'Zainab Fatima Abdullahi,zainab.abdullahi@student.nsuk.edu.ng,FT22ACMP0310,B.Sc.,Computer Science,Faculty of Natural and Applied Sciences,First Class Honours,4.79,2026-07-18',
      'Emmanuel Oche Agbo,emmanuel.agbo@student.nsuk.edu.ng,FT22AIFT0148,B.Sc.,Information Technology,Faculty of Natural and Applied Sciences,Second Class Honours (Upper Division),4.24,2026-07-18',
      'Halima Sadiya Mohammed,halima.mohammed@student.nsuk.edu.ng,FT22AECO0204,B.Sc.,Economics,Faculty of Social Sciences,Second Class Honours (Upper Division),4.41,2026-07-18',
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="nsuk_senate_result_batch_template.csv"'
    );
    return res.send(csvLines);
  }
);

router.get('/analytics', requireAuth, requireStaff, (_req, res) => {
  return res.json(certificateService.getDashboardAnalytics());
});

/**
 * GET /api/certificates/my
 * Strictly returns ONLY the logged-in student's own academic result(s) with QR Code
 * and zero cryptographic proof/hash details.
 */
router.get('/my', requireAuth, async (req, res, next) => {
  try {
    const results = await certificateService.getStudentOwnResults(
      {
        matricNumber: req.user.matricNumber,
        email: req.user.email,
      },
      getRequestBaseUrl(req)
    );
    return res.json({ certificates: results });
  } catch (err) {
    return next(err);
  }
});

router.get('/', requireAuth, requireStaff, (req, res) => {
  const { search = '', status = '', department = '', limit = 100 } = req.query;
  const list = certificateService.listCertificates({
    search,
    status,
    department,
    limit,
  });
  return res.json({ count: list.length, certificates: list });
});

router.post(
  '/issue',
  requireAuth,
  requireRole('registrar', 'result_admin'),
  async (req, res, next) => {
    try {
      const issued = await certificateService.issueSingleCertificate(req.body, {
        issuedByUserId: req.user.id,
        baseUrl: getRequestBaseUrl(req),
      });
      return res.status(201).json({
        message: `Official result ${issued.certificateId} issued for ${issued.studentName}.`,
        certificate: issued,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/batch-csv',
  requireAuth,
  requireRole('registrar', 'result_admin'),
  upload.single('file'),
  async (req, res, next) => {
    try {
      let records = [];
      if (req.file && req.file.buffer) {
        const csvText = req.file.buffer.toString('utf8');
        records = parse(csvText, {
          columns: true,
          skip_empty_lines: true,
          trim: true,
        });
      } else if (Array.isArray(req.body.records)) {
        records = req.body.records;
      } else {
        return res.status(400).json({
          error: 'Please upload a valid .csv file containing student result rows.',
        });
      }

      const result = await certificateService.batchIssueCertificates(records, {
        issuedByUserId: req.user.id,
        baseUrl: getRequestBaseUrl(req),
      });
      return res.status(201).json({
        message: `Issued ${result.issuedCount} official NSUK results.`,
        ...result,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/:id/revoke',
  requireAuth,
  requireRole('registrar'),
  async (req, res, next) => {
    try {
      const updated = await certificateService.revokeCertificate(
        req.params.id,
        req.body.reason
      );
      return res.json({
        message: `Certificate ${updated.certificateId} has been revoked.`,
        certificate: updated,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * GET /api/certificates/:id/pdf
 * Authenticated PDF access: Staff/Registrar can inspect any PDF; Students can ONLY access their own.
 */
router.get('/:id/pdf', requireAuth, (req, res) => {
  const pdfInfo = certificateService.getCertificatePdfPath(req.params.id);
  if (!pdfInfo) {
    return res.status(404).json({ error: 'Result PDF not found.' });
  }

  if (req.user.role === 'student') {
    const ownsByMatric =
      req.user.matricNumber &&
      pdfInfo.matricNumber &&
      req.user.matricNumber.toUpperCase() === pdfInfo.matricNumber.toUpperCase();
    const ownsByEmail =
      req.user.email &&
      pdfInfo.studentEmail &&
      req.user.email.toLowerCase() === pdfInfo.studentEmail.toLowerCase();

    if (!ownsByMatric && !ownsByEmail) {
      return res.status(403).json({
        error: 'Access denied. Students can only access their own academic result.',
      });
    }
  }

  res.setHeader('Content-Type', 'application/pdf');
  const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${pdfInfo.filename}"`
  );
  return res.sendFile(pdfInfo.fullPath);
});

router.get('/:id', requireAuth, requireStaff, async (req, res, next) => {
  try {
    const details = await certificateService.getCertificateDetails(
      req.params.id,
      getRequestBaseUrl(req)
    );
    if (!details) {
      return res.status(404).json({ error: 'Certificate not found.' });
    }
    return res.json({ certificate: details });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
