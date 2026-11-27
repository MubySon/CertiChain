const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { getDb } = require('../database/db');

const STAFF_ROLES = ['registrar', 'result_admin', 'academic_secretary'];

function getPhotoDataUrl(photoFilename) {
  if (!photoFilename) return null;
  const fullPath = path.join(config.AVATARS_DIR, path.basename(photoFilename));
  if (!fs.existsSync(fullPath)) return null;
  const ext = path.extname(fullPath).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
  const base64 = fs.readFileSync(fullPath).toString('base64');
  return `data:${mime};base64,${base64}`;
}

function serializeUser(userRow) {
  if (!userRow) return null;
  return {
    id: userRow.id,
    fullName: userRow.full_name,
    email: userRow.email,
    role: userRow.role,
    matricNumber: userRow.matric_number,
    department: userRow.department || '',
    faculty: userRow.faculty || '',
    phone: userRow.phone || '',
    address: userRow.address || '',
    isActive: Boolean(userRow.is_active),
    photoDataUrl: getPhotoDataUrl(userRow.photo_filename),
    createdAt: userRow.created_at,
  };
}

function extractBearerToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.query && req.query.token) {
    return String(req.query.token).trim();
  }
  return null;
}

function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({
      error: 'Authentication required. Please sign in to access your portal.',
    });
  }

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    const db = getDb();
    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(decoded.id);

    if (!userRow) {
      return res.status(401).json({ error: 'Account no longer exists. Please sign in again.' });
    }
    if (!userRow.is_active) {
      return res.status(403).json({
        error: 'Your portal account has been suspended by the University Registrar.',
      });
    }

    req.userRow = userRow;
    req.user = serializeUser(userRow);
    return next();
  } catch {
    return res.status(401).json({
      error: 'Session expired or invalid token. Please sign in again.',
    });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Access denied. You do not have permission for this university module.',
      });
    }
    return next();
  };
}

const requireStaff = requireRole(...STAFF_ROLES);

module.exports = {
  STAFF_ROLES,
  getPhotoDataUrl,
  serializeUser,
  requireAuth,
  requireRole,
  requireStaff,
};
