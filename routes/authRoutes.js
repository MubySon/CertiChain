const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const config = require('../config');
const { getDb } = require('../database/db');
const { STAFF_ROLES, serializeUser, requireAuth } = require('../middleware/auth');
const certificateService = require('../services/certificateService');

const router = express.Router();

const uploadPhoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function getRequestBaseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return host ? `${proto}://${host}` : config.APP_BASE_URL;
}

function signUserToken(userRow) {
  const user = serializeUser(userRow);
  const token = jwt.sign(
    { id: userRow.id, role: userRow.role, email: userRow.email },
    config.JWT_SECRET,
    { expiresIn: config.JWT_EXPIRES_IN }
  );
  return { token, user };
}

function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return null;
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  return null;
}

/**
 * POST /api/auth/login
 * Supports Student ID (e.g. FT22ACMP0818), Staff ID (e.g. NSUK/STAFF/REG01), or Email.
 */
router.post('/login', (req, res) => {
  const rawIdentifier = String(
    req.body.identifier || req.body.username || req.body.email || ''
  ).trim();
  const password = String(req.body.password || '');
  const portalType = req.body.portalType ? String(req.body.portalType).toLowerCase() : '';

  if (!rawIdentifier || !password) {
    return res
      .status(400)
      .json({ error: 'Please enter your ID (or email) and password.' });
  }

  const db = getDb();
  const userRow = db
    .prepare(
      `SELECT * FROM users
       WHERE LOWER(email) = LOWER(?)
          OR UPPER(matric_number) = UPPER(?)`
    )
    .get(rawIdentifier, rawIdentifier);

  if (!userRow || !bcrypt.compareSync(password, userRow.password_hash)) {
    return res
      .status(401)
      .json({ error: 'Invalid ID, email address, or password.' });
  }

  if (!userRow.is_active) {
    return res.status(403).json({
      error: 'Your account has been suspended. Please contact the Office of the Registrar.',
    });
  }

  if (portalType === 'student' && userRow.role !== 'student') {
    return res.status(403).json({
      error: 'Staff accounts must sign in using the Staff portal tab.',
    });
  }
  if (portalType === 'staff' && !STAFF_ROLES.includes(userRow.role)) {
    return res.status(403).json({
      error: 'Student accounts must sign in using the Student portal tab.',
    });
  }

  return res.json(signUserToken(userRow));
});

/**
 * POST /api/auth/register-student
 */
router.post('/register-student', (req, res) => {
  const fullName = String(req.body.fullName || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const matricNumber = String(req.body.matricNumber || '').trim().toUpperCase();
  const department = String(req.body.department || '').trim();
  const faculty = String(req.body.faculty || '').trim();

  if (fullName.length < 3) {
    return res.status(400).json({ error: 'Full name must be at least 3 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Valid student email is required.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (matricNumber.length < 4) {
    return res.status(400).json({ error: 'NSUK Student ID / Matriculation Number is required.' });
  }

  const db = getDb();
  const existingByMatric = db
    .prepare('SELECT * FROM users WHERE UPPER(matric_number) = ?')
    .get(matricNumber);
  const existingByEmail = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
    .get(email);

  if (existingByMatric || existingByEmail) {
    return res.status(409).json({
      error: 'An account with this Student ID or email address already exists. Please sign in.',
    });
  }

  // Pull faculty/department from issued certificate if one already exists
  const certMatch = db
    .prepare('SELECT programme, faculty FROM certificates WHERE UPPER(matric_number) = ? LIMIT 1')
    .get(matricNumber);

  const passwordHash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      `INSERT INTO users (
        full_name, email, password_hash, role, matric_number, department, faculty, is_active
       ) VALUES (?, ?, ?, 'student', ?, ?, ?, 1)`
    )
    .run(
      fullName,
      email,
      passwordHash,
      matricNumber,
      department || (certMatch ? certMatch.programme : 'Computer Science'),
      faculty || (certMatch ? certMatch.faculty : 'Faculty of Natural and Applied Sciences')
    );

  const created = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(info.lastInsertRowid);
  return res.status(201).json(signUserToken(created));
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

/**
 * PUT /api/auth/profile
 * Updates personal contact & profile settings for the logged-in user.
 */
router.put('/profile', requireAuth, (req, res) => {
  const db = getDb();
  const phone = String(req.body.phone !== undefined ? req.body.phone : req.userRow.phone || '').trim();
  const address = String(
    req.body.address !== undefined ? req.body.address : req.userRow.address || ''
  ).trim();
  const email = req.body.email
    ? String(req.body.email).trim().toLowerCase()
    : req.userRow.email;
  const department = req.body.department
    ? String(req.body.department).trim()
    : req.userRow.department;
  const faculty = req.body.faculty
    ? String(req.body.faculty).trim()
    : req.userRow.faculty;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  const emailOwner = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?')
    .get(email, req.user.id);
  if (emailOwner) {
    return res.status(409).json({ error: 'That email address is already used by another account.' });
  }

  db.prepare(
    `UPDATE users
     SET email = ?, phone = ?, address = ?, department = ?, faculty = ?
     WHERE id = ?`
  ).run(email, phone, address, department, faculty, req.user.id);

  // If student updated email, keep their certificate email in sync
  if (req.user.role === 'student' && req.user.matricNumber) {
    db.prepare('UPDATE certificates SET student_email = ? WHERE UPPER(matric_number) = UPPER(?)').run(
      email,
      req.user.matricNumber
    );
  }

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  return res.json({
    message: 'Profile settings saved.',
    user: serializeUser(updated),
  });
});

/**
 * POST /api/auth/profile/photo
 * Uploads passport/profile picture (multipart file OR base64 data URL) and embeds it in the student's result.
 */
router.post('/profile/photo', requireAuth, uploadPhoto.single('photo'), async (req, res, next) => {
  try {
    let imgBuffer = null;

    if (req.file && req.file.buffer) {
      imgBuffer = req.file.buffer;
    } else if (req.body && req.body.imageDataUrl) {
      const match = String(req.body.imageDataUrl).match(
        /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/i
      );
      if (!match) {
        return res.status(400).json({ error: 'Please upload a valid PNG or JPG image.' });
      }
      imgBuffer = Buffer.from(match[2], 'base64');
    }

    const ext = detectImageType(imgBuffer);
    if (!ext) {
      return res
        .status(400)
        .json({ error: 'Unsupported image format. Please upload a JPG or PNG photograph.' });
    }

    const avatarsDir = process.env.CERTICHAIN_DATA_DIR
      ? path.join(path.resolve(process.env.CERTICHAIN_DATA_DIR), 'avatars')
      : config.AVATARS_DIR;
    fs.mkdirSync(avatarsDir, { recursive: true });

    // Remove previous photo file if extension changed
    if (req.userRow.photo_filename) {
      const oldPath = path.join(avatarsDir, path.basename(req.userRow.photo_filename));
      if (fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }
    }

    const filename = `user_${req.user.id}_${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(avatarsDir, filename), imgBuffer);

    const db = getDb();
    db.prepare('UPDATE users SET photo_filename = ? WHERE id = ?').run(filename, req.user.id);
    const updatedRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

    if (updatedRow.role === 'student') {
      await certificateService.refreshStudentCertificatesWithPhoto(
        updatedRow,
        getRequestBaseUrl(req)
      );
    }

    return res.json({
      message: 'Passport photograph uploaded and applied to your academic record.',
      user: serializeUser(updatedRow),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PUT /api/auth/password
 * Changes the logged-in user's password.
 */
router.put('/password', requireAuth, (req, res) => {
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');

  if (!currentPassword || !newPassword) {
    return res
      .status(400)
      .json({ error: 'Current password and new password are required.' });
  }
  if (newPassword.length < 6) {
    return res
      .status(400)
      .json({ error: 'New password must be at least 6 characters.' });
  }

  if (!bcrypt.compareSync(currentPassword, req.userRow.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  const db = getDb();
  const newHash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user.id);

  return res.json({ message: 'Password updated successfully.' });
});

module.exports = router;
