const bcrypt = require('bcryptjs');
const config = require('../config');
const { getDb } = require('./db');
const ledger = require('../blockchain/ledger');
const certificateService = require('../services/certificateService');

/**
 * Seeds initial NSUK University Registrar, Staff, Student accounts, and sample academic records
 * the first time the database is created. Idempotent across restarts.
 */
async function ensureInitialSeed(baseUrl = config.APP_BASE_URL) {
  const db = getDb();
  ledger.ensureGenesisBlock();

  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount > 0) {
    return { seeded: false };
  }

  const registrarHash = bcrypt.hashSync('Registrar@2026', 10);
  const staffHash = bcrypt.hashSync('Staff@2026', 10);
  const studentHash = bcrypt.hashSync('Student@2026', 10);

  const insertUser = db.prepare(`
    INSERT INTO users (
      full_name, email, password_hash, role, matric_number,
      department, faculty, phone, address, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const regInfo = insertUser.run(
    'Dr. Halima B. Ahmed',
    'registrar@nsuk.edu.ng',
    registrarHash,
    'registrar',
    'NSUK/STAFF/REG01',
    'Registry & Senate Affairs',
    'Central Administration',
    '+234 803 412 8801',
    'Senate Building, Main Campus, Keffi'
  );

  insertUser.run(
    'Mallam Musa K. Suleiman',
    'resultadmin@nsuk.edu.ng',
    staffHash,
    'result_admin',
    'NSUK/STAFF/ADM02',
    'Examinations & Records Unit',
    'Academic Affairs Division',
    '+234 806 219 4402',
    'Academic Office Block, NSUK Keffi'
  );

  insertUser.run(
    'Mrs. Grace O. Aku',
    'academicsec@nsuk.edu.ng',
    staffHash,
    'academic_secretary',
    'NSUK/STAFF/SEC03',
    'Academic Verification Unit',
    'Registry Division',
    '+234 805 710 3319',
    'Registry Annex, NSUK Keffi'
  );

  insertUser.run(
    'Amina Qasim Aruwa',
    'amina.aruwa@student.nsuk.edu.ng',
    studentHash,
    'student',
    'FT22ACMP0818',
    'Computer Science',
    'Faculty of Natural and Applied Sciences',
    '+234 814 520 0818',
    'Angwan Lambu, Keffi, Nasarawa State'
  );

  insertUser.run(
    'Aliyu Abdullahi Ibrahim',
    'aliyu.ibrahim@student.nsuk.edu.ng',
    studentHash,
    'student',
    'FT22ACYB0089',
    'Cyber Security',
    'Faculty of Natural and Applied Sciences',
    '+234 813 609 0089',
    'GRA Phase II, Keffi, Nasarawa State'
  );

  const registrarId = regInfo.lastInsertRowid;

  // Primary Honours Degree Record — Amina Qasim Aruwa (FT22ACMP0818)
  await certificateService.issueSingleCertificate(
    {
      certificateId: 'NSUK-2026-CSC-0001',
      studentName: 'Amina Qasim Aruwa',
      studentEmail: 'amina.aruwa@student.nsuk.edu.ng',
      matricNumber: 'FT22ACMP0818',
      degreeType: 'B.Sc.',
      programme: 'Computer Science',
      faculty: 'Faculty of Natural and Applied Sciences',
      honoursClass: 'First Class Honours',
      cgpa: 4.86,
      graduationDate: '2026-07-18',
    },
    { issuedByUserId: registrarId, baseUrl }
  );

  // Senate Batch Cohort
  await certificateService.batchIssueCertificates(
    [
      {
        certificateId: 'NSUK-2026-CYB-0002',
        studentName: 'Aliyu Abdullahi Ibrahim',
        studentEmail: 'aliyu.ibrahim@student.nsuk.edu.ng',
        matricNumber: 'FT22ACYB0089',
        degreeType: 'B.Sc.',
        programme: 'Cyber Security',
        faculty: 'Faculty of Natural and Applied Sciences',
        honoursClass: 'Second Class Honours (Upper Division)',
        cgpa: 4.42,
        graduationDate: '2026-07-18',
      },
      {
        certificateId: 'NSUK-2026-BCH-0003',
        studentName: 'Blessing Ene Ochoche',
        studentEmail: 'blessing.ochoche@student.nsuk.edu.ng',
        matricNumber: 'FT22ABCH0215',
        degreeType: 'B.Sc.',
        programme: 'Biochemistry',
        faculty: 'Faculty of Natural and Applied Sciences',
        honoursClass: 'First Class Honours',
        cgpa: 4.74,
        graduationDate: '2026-07-18',
      },
      {
        certificateId: 'NSUK-2026-ACC-0004',
        studentName: 'Yakubu Danladi Usman',
        studentEmail: 'yakubu.usman@student.nsuk.edu.ng',
        matricNumber: 'FT22AACC0174',
        degreeType: 'B.Sc.',
        programme: 'Accounting',
        faculty: 'Faculty of Administration',
        honoursClass: 'Second Class Honours (Upper Division)',
        cgpa: 4.18,
        graduationDate: '2026-07-18',
      },
      {
        certificateId: 'NSUK-2025-CSC-0005',
        studentName: 'Samson Terdoo Agber',
        studentEmail: 'samson.agber@student.nsuk.edu.ng',
        matricNumber: 'FT21ACMP0198',
        degreeType: 'B.Sc.',
        programme: 'Computer Science',
        faculty: 'Faculty of Natural and Applied Sciences',
        honoursClass: 'Second Class Honours (Lower Division)',
        cgpa: 3.22,
        graduationDate: '2025-11-15',
      },
    ],
    { issuedByUserId: registrarId, baseUrl }
  );

  await certificateService.revokeCertificate(
    'NSUK-2025-CSC-0005',
    'Withdrawn by Nasarawa State University Senate Resolution #NSUK-SEN-2026-14 following post-graduation credit audit.'
  );

  return { seeded: true };
}

module.exports = {
  ensureInitialSeed,
};
