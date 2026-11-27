const express = require('express');
const bcrypt = require('bcryptjs');
const { getDb } = require('../database/db');
const {
  STAFF_ROLES,
  serializeUser,
  requireAuth,
  requireRole,
} = require('../middleware/auth');

const router = express.Router();

// All Staff & Role Administration routes are strictly Registrar-only
router.use(requireAuth, requireRole('registrar'));

router.get('/', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM users
       WHERE role IN ('registrar', 'result_admin', 'academic_secretary')
       ORDER BY CASE role
         WHEN 'registrar' THEN 1
         WHEN 'result_admin' THEN 2
         ELSE 3
       END, id ASC`
    )
    .all();

  res.json({
    staff: rows.map(serializeUser),
    availableRoles: [
      {
        code: 'registrar',
        label: 'University Registrar (Full Admin)',
        description: 'Full access: Issue results, revoke records, audit ledger, and manage staff & roles.',
      },
      {
        code: 'result_admin',
        label: 'Result Admin / Exams Officer',
        description: 'Can issue single & batch CSV results, view registry, and verify certificates.',
      },
      {
        code: 'academic_secretary',
        label: 'Academic Secretary / Verification Officer',
        description: 'Can verify certificates, audit ledger, and view the certificate registry.',
      },
    ],
  });
});

router.post('/', (req, res) => {
  const fullName = String(req.body.fullName || '').trim();
  const staffId = String(req.body.staffId || '').trim().toUpperCase();
  const email = String(req.body.email || '').trim().toLowerCase();
  const department = String(req.body.department || '').trim();
  const faculty = String(req.body.faculty || 'Central Administration').trim();
  const phone = String(req.body.phone || '').trim();
  const password = String(req.body.password || '');
  const role = String(req.body.role || 'result_admin').trim();

  if (fullName.length < 3) {
    return res.status(400).json({ error: 'Staff full name must be at least 3 characters.' });
  }
  if (staffId.length < 4) {
    return res.status(400).json({ error: 'Staff ID (e.g. NSUK/STAFF/ADM04) is required.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Valid official email address is required.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Temporary password must be at least 6 characters.' });
  }
  if (!STAFF_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Invalid staff role selected.' });
  }

  const db = getDb();
  const conflict = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ? OR UPPER(matric_number) = ?')
    .get(email, staffId);

  if (conflict) {
    return res
      .status(409)
      .json({ error: 'A user with that Staff ID or email address already exists.' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      `INSERT INTO users (
        full_name, email, password_hash, role, matric_number,
        department, faculty, phone, is_active
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .run(
      fullName,
      email,
      passwordHash,
      role,
      staffId,
      department || 'Academic Affairs Division',
      faculty,
      phone
    );

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  return res.status(201).json({
    message: `Staff member ${fullName} (${staffId}) added with role "${role}".`,
    staffMember: serializeUser(created),
  });
});

router.put('/:id/role', (req, res) => {
  const targetId = Number(req.params.id);
  const newRole = String(req.body.role || '').trim();

  if (!STAFF_ROLES.includes(newRole)) {
    return res.status(400).json({ error: 'Invalid staff role.' });
  }

  const db = getDb();
  const target = db
    .prepare("SELECT * FROM users WHERE id = ? AND role != 'student'")
    .get(targetId);

  if (!target) {
    return res.status(404).json({ error: 'Staff member not found.' });
  }

  if (target.role === 'registrar' && newRole !== 'registrar') {
    const activeRegistrars = db
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'registrar' AND is_active = 1")
      .get().cnt;
    if (activeRegistrars <= 1) {
      return res.status(400).json({
        error: 'Cannot remove Registrar role from the only active University Registrar.',
      });
    }
  }

  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(newRole, targetId);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  return res.json({
    message: `Updated ${updated.full_name}'s role to ${newRole}.`,
    staffMember: serializeUser(updated),
  });
});

router.put('/:id/status', (req, res) => {
  const targetId = Number(req.params.id);
  const isActive = Boolean(req.body.isActive);

  if (targetId === req.user.id && !isActive) {
    return res.status(400).json({ error: 'You cannot suspend your own Registrar account.' });
  }

  const db = getDb();
  const target = db
    .prepare("SELECT * FROM users WHERE id = ? AND role != 'student'")
    .get(targetId);

  if (!target) {
    return res.status(404).json({ error: 'Staff member not found.' });
  }

  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, targetId);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  return res.json({
    message: `${updated.full_name} is now ${isActive ? 'Active' : 'Suspended'}.`,
    staffMember: serializeUser(updated),
  });
});

module.exports = router;
