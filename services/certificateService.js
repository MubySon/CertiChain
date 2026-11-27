const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const config = require('../config');
const { getDb } = require('../database/db');
const ledger = require('../blockchain/ledger');
const { getPhotoDataUrl } = require('../middleware/auth');
const {
  sha256Hex,
  computeCredentialHash,
  signDigest,
  verifySignature,
} = require('../blockchain/cryptoUtils');
const { generateCertificatePdfBuffer } = require('./pdfGenerator');

function getActiveAvatarsDir() {
  return process.env.CERTICHAIN_DATA_DIR
    ? path.join(path.resolve(process.env.CERTICHAIN_DATA_DIR), 'avatars')
    : config.AVATARS_DIR;
}

function getActiveCertificatesDir() {
  return process.env.CERTICHAIN_DATA_DIR
    ? path.join(path.resolve(process.env.CERTICHAIN_DATA_DIR), 'certificates')
    : config.CERTIFICATES_DIR;
}

function findStudentUserRow(db, matricNumber, studentEmail) {
  if (matricNumber) {
    const byMatric = db
      .prepare("SELECT * FROM users WHERE role = 'student' AND UPPER(matric_number) = UPPER(?)")
      .get(String(matricNumber).trim());
    if (byMatric) return byMatric;
  }
  if (studentEmail) {
    const byEmail = db
      .prepare("SELECT * FROM users WHERE role = 'student' AND LOWER(email) = LOWER(?)")
      .get(String(studentEmail).trim());
    if (byEmail) return byEmail;
  }
  return null;
}

function resolveStudentPhotoPath(db, matricNumber, studentEmail) {
  const stu = findStudentUserRow(db, matricNumber, studentEmail);
  if (!stu || !stu.photo_filename) return null;
  const fullPath = path.join(getActiveAvatarsDir(), path.basename(stu.photo_filename));
  return fs.existsSync(fullPath) ? fullPath : null;
}

function ensureStudentUserExists(db, cleaned) {
  const existing = findStudentUserRow(db, cleaned.matricNumber, cleaned.studentEmail);
  if (existing) {
    // Keep faculty/department synced if empty
    if (!existing.faculty && cleaned.faculty) {
      db.prepare('UPDATE users SET faculty = ?, department = COALESCE(department, ?) WHERE id = ?').run(
        cleaned.faculty,
        cleaned.programme,
        existing.id
      );
    }
    return existing;
  }

  const fallbackEmail =
    cleaned.studentEmail ||
    `${cleaned.matricNumber.toLowerCase().replace(/[^a-z0-9]/g, '.')}@student.nsuk.edu.ng`;

  // Avoid email collision with any staff user
  const emailTaken = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
    .get(fallbackEmail);
  if (emailTaken) return null;

  const defaultPasswordHash = bcrypt.hashSync('Student@2026', 10);
  db.prepare(
    `INSERT INTO users (full_name, email, password_hash, role, matric_number, department, faculty, is_active)
     VALUES (?, ?, ?, 'student', ?, ?, ?, 1)`
  ).run(
    cleaned.studentName,
    fallbackEmail,
    defaultPasswordHash,
    cleaned.matricNumber,
    cleaned.programme,
    cleaned.faculty
  );
  return findStudentUserRow(db, cleaned.matricNumber, fallbackEmail);
}

function deriveDeptCode(programme = '') {
  const words = String(programme)
    .replace(/[^a-zA-Z\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !['of', 'and', 'in', 'the', 'studies'].includes(w.toLowerCase()));

  if (words.length === 0) return 'GEN';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase().padEnd(3, 'X');
  return words
    .slice(0, 3)
    .map((w) => w[0].toUpperCase())
    .join('')
    .padEnd(3, 'C');
}

function generateUniqueCertificateId(db, graduationDate, programme, reservedSet = new Set()) {
  const yearMatch = String(graduationDate || '').match(/(20\d{2}|19\d{2})/);
  const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
  const code = deriveDeptCode(programme);

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM certificates').get();
  let seq = (countRow ? countRow.cnt : 0) + reservedSet.size + 1;

  const instPrefix = String(config.INSTITUTION.code || 'NSUK').toUpperCase();
  while (true) {
    const candidate = `${instPrefix}-${year}-${code}-${String(seq).padStart(4, '0')}`;
    if (!reservedSet.has(candidate)) {
      const existing = db
        .prepare('SELECT 1 FROM certificates WHERE certificate_id = ?')
        .get(candidate);
      if (!existing) {
        reservedSet.add(candidate);
        return candidate;
      }
    }
    seq += 1;
  }
}

function validateCertificateInput(input) {
  const errors = [];
  const studentName = String(input.studentName || '').trim();
  const studentEmail = String(input.studentEmail || '').trim().toLowerCase();
  const matricNumber = String(input.matricNumber || '').trim().toUpperCase();
  const degreeType = String(input.degreeType || '').trim();
  const programme = String(input.programme || '').trim();
  const faculty = String(input.faculty || '').trim();
  const honoursClass = String(input.honoursClass || '').trim();
  const graduationDate = String(input.graduationDate || '').trim();

  let cgpa = null;
  if (input.cgpa !== undefined && input.cgpa !== null && String(input.cgpa).trim() !== '') {
    cgpa = Number(input.cgpa);
    if (Number.isNaN(cgpa) || cgpa < 0 || cgpa > 5.0) {
      errors.push('CGPA must be a valid number between 0.00 and 5.00.');
    }
  }

  if (studentName.length < 3) errors.push('Student full name must be at least 3 characters.');
  if (matricNumber.length < 4) errors.push('Matriculation / Student ID is required.');
  if (!degreeType) errors.push('Degree type (e.g. B.Sc., B.A., M.Sc.) is required.');
  if (!programme) errors.push('Academic programme / department is required.');
  if (!faculty) errors.push('Faculty is required.');
  if (!honoursClass) errors.push('Class of degree / honours classification is required.');
  if (!graduationDate) errors.push('Conferment / approval date is required.');
  if (studentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(studentEmail)) {
    errors.push('Student email format is invalid.');
  }

  return {
    valid: errors.length === 0,
    errors,
    cleaned: {
      studentName,
      studentEmail: studentEmail || null,
      matricNumber,
      degreeType,
      programme,
      faculty,
      honoursClass,
      cgpa,
      graduationDate,
    },
  };
}

async function prepareCertificateArtifact(cleaned, certificateId, baseUrl = '') {
  const db = getDb();
  const issuedIsoTimestamp = new Date().toISOString();
  const institutionName = config.INSTITUTION.name;
  const institutionCode = config.INSTITUTION.code;
  const institutionMotto = config.INSTITUTION.motto;

  const { credentialHash, canonicalPayload } = computeCredentialHash({
    certificateId,
    ...cleaned,
    institutionCode,
  });

  const signedCred = signDigest(credentialHash, config.INSTITUTION.privateKey);
  const cleanBase = String(baseUrl || config.APP_BASE_URL || 'http://localhost:3000').replace(
    /\/+$/,
    ''
  );
  const verificationUrl = `${cleanBase}/?verify=${encodeURIComponent(certificateId)}`;
  const studentPhotoPath = resolveStudentPhotoPath(
    db,
    cleaned.matricNumber,
    cleaned.studentEmail
  );

  const pdfBuffer = await generateCertificatePdfBuffer({
    certificateId,
    ...cleaned,
    institutionName,
    institutionCode,
    institutionMotto,
    verificationUrl,
    studentPhotoPath,
    issuedIsoTimestamp,
  });

  const documentHash = sha256Hex(pdfBuffer);
  const pdfFilename = `${certificateId}.pdf`;
  const pdfDir = getActiveCertificatesDir();
  fs.mkdirSync(pdfDir, { recursive: true });
  fs.writeFileSync(path.join(pdfDir, pdfFilename), pdfBuffer);

  const txInput = ledger.createSignedTransaction({
    txType: 'ISSUE_CERTIFICATE',
    certificateId,
    timestamp: issuedIsoTimestamp,
    payload: {
      certificateId,
      credentialHash,
      documentHash,
      studentIdHash: sha256Hex(cleaned.matricNumber),
      degreeType: cleaned.degreeType,
      programme: cleaned.programme,
      faculty: cleaned.faculty,
      honoursClass: cleaned.honoursClass,
      graduationDate: cleaned.graduationDate,
      institutionCode,
      issuerSignature: signedCred.signature,
    },
  });

  return {
    certificateId,
    cleaned,
    canonicalPayload,
    credentialHash,
    documentHash,
    issuerAddress: signedCred.signerAddress,
    issuerSignature: signedCred.signature,
    pdfFilename,
    txInput,
    issuedIsoTimestamp,
  };
}

async function issueSingleCertificate(rawInput, { issuedByUserId = null, baseUrl = '' } = {}) {
  const db = getDb();
  const validation = validateCertificateInput(rawInput);
  if (!validation.valid) {
    const err = new Error(validation.errors.join(' '));
    err.statusCode = 400;
    throw err;
  }

  const { cleaned } = validation;
  const duplicateActive = db
    .prepare(
      `SELECT certificate_id FROM certificates
       WHERE matric_number = ? AND LOWER(degree_type) = LOWER(?)
         AND LOWER(programme) = LOWER(?) AND status = 'ACTIVE'`
    )
    .get(cleaned.matricNumber, cleaned.degreeType, cleaned.programme);

  if (duplicateActive) {
    const err = new Error(
      `An active result (${duplicateActive.certificate_id}) already exists for ${cleaned.matricNumber} in ${cleaned.degreeType} ${cleaned.programme}.`
    );
    err.statusCode = 409;
    throw err;
  }

  ensureStudentUserExists(db, cleaned);

  const certificateId =
    rawInput.certificateId && String(rawInput.certificateId).trim()
      ? String(rawInput.certificateId).trim().toUpperCase()
      : generateUniqueCertificateId(db, cleaned.graduationDate, cleaned.programme);

  const artifact = await prepareCertificateArtifact(cleaned, certificateId, baseUrl);
  const minedBlock = ledger.commitTransactions([artifact.txInput]);

  db.prepare(
    `INSERT INTO certificates (
      certificate_id, student_name, student_email, matric_number,
      degree_type, programme, faculty, honours_class, cgpa, graduation_date,
      institution_name, institution_code,
      credential_hash, document_hash, issuer_address, issuer_signature,
      issue_tx_hash, issue_block_index, pdf_filename, status, issued_by_user_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
  ).run(
    artifact.certificateId,
    cleaned.studentName,
    cleaned.studentEmail,
    cleaned.matricNumber,
    cleaned.degreeType,
    cleaned.programme,
    cleaned.faculty,
    cleaned.honoursClass,
    cleaned.cgpa,
    cleaned.graduationDate,
    config.INSTITUTION.name,
    config.INSTITUTION.code,
    artifact.credentialHash,
    artifact.documentHash,
    artifact.issuerAddress,
    artifact.issuerSignature,
    artifact.txInput.txHash,
    minedBlock.index,
    artifact.pdfFilename,
    issuedByUserId,
    artifact.issuedIsoTimestamp
  );

  return getCertificateDetails(artifact.certificateId, baseUrl);
}

async function batchIssueCertificates(rows, { issuedByUserId = null, baseUrl = '' } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    const err = new Error('Batch payload must contain at least one student record.');
    err.statusCode = 400;
    throw err;
  }
  if (rows.length > 100) {
    const err = new Error('Batch size cannot exceed 100 records per upload.');
    err.statusCode = 400;
    throw err;
  }

  const db = getDb();
  const reservedIds = new Set();
  const validatedItems = [];
  const rowErrors = [];

  rows.forEach((raw, idx) => {
    const v = validateCertificateInput(raw);
    if (!v.valid) {
      rowErrors.push(`Row ${idx + 1}: ${v.errors.join(' ')}`);
      return;
    }
    const dup = db
      .prepare(
        `SELECT certificate_id FROM certificates
         WHERE matric_number = ? AND LOWER(degree_type) = LOWER(?)
           AND LOWER(programme) = LOWER(?) AND status = 'ACTIVE'`
      )
      .get(v.cleaned.matricNumber, v.cleaned.degreeType, v.cleaned.programme);
    if (dup) {
      rowErrors.push(
        `Row ${idx + 1}: Active result ${dup.certificate_id} already exists for ${v.cleaned.matricNumber}.`
      );
      return;
    }
    const certId =
      raw.certificateId && String(raw.certificateId).trim()
        ? String(raw.certificateId).trim().toUpperCase()
        : generateUniqueCertificateId(
            db,
            v.cleaned.graduationDate,
            v.cleaned.programme,
            reservedIds
          );
    validatedItems.push({ cleaned: v.cleaned, certificateId: certId });
  });

  if (rowErrors.length > 0) {
    const err = new Error(rowErrors.join(' | '));
    err.statusCode = 400;
    throw err;
  }

  const artifacts = [];
  for (const item of validatedItems) {
    ensureStudentUserExists(db, item.cleaned);
    const art = await prepareCertificateArtifact(item.cleaned, item.certificateId, baseUrl);
    artifacts.push(art);
  }

  const minedBlock = ledger.commitTransactions(artifacts.map((a) => a.txInput));

  const insertStmt = db.prepare(
    `INSERT INTO certificates (
      certificate_id, student_name, student_email, matric_number,
      degree_type, programme, faculty, honours_class, cgpa, graduation_date,
      institution_name, institution_code,
      credential_hash, document_hash, issuer_address, issuer_signature,
      issue_tx_hash, issue_block_index, pdf_filename, status, issued_by_user_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
  );

  const saveAll = db.transaction((items) => {
    for (const art of items) {
      insertStmt.run(
        art.certificateId,
        art.cleaned.studentName,
        art.cleaned.studentEmail,
        art.cleaned.matricNumber,
        art.cleaned.degreeType,
        art.cleaned.programme,
        art.cleaned.faculty,
        art.cleaned.honoursClass,
        art.cleaned.cgpa,
        art.cleaned.graduationDate,
        config.INSTITUTION.name,
        config.INSTITUTION.code,
        art.credentialHash,
        art.documentHash,
        art.issuerAddress,
        art.issuerSignature,
        art.txInput.txHash,
        minedBlock.index,
        art.pdfFilename,
        issuedByUserId,
        art.issuedIsoTimestamp
      );
    }
  });
  saveAll(artifacts);

  return {
    issuedCount: artifacts.length,
    blockIndex: minedBlock.index,
    blockHash: minedBlock.hash,
    merkleRoot: minedBlock.merkleRoot,
    certificates: artifacts.map((a) => ({
      certificateId: a.certificateId,
      studentName: a.cleaned.studentName,
      matricNumber: a.cleaned.matricNumber,
      degreeType: a.cleaned.degreeType,
      programme: a.cleaned.programme,
      honoursClass: a.cleaned.honoursClass,
    })),
  };
}

/**
 * Re-renders a student's official PDF result(s) when they upload/change their passport picture
 * and anchors the updated PDF hash onto the ledger so verification remains 100% consistent.
 */
async function refreshStudentCertificatesWithPhoto(userRow, baseUrl = '') {
  if (!userRow) return;
  const db = getDb();
  const clauses = [];
  const params = [];
  if (userRow.matric_number) {
    clauses.push('UPPER(matric_number) = UPPER(?)');
    params.push(userRow.matric_number);
  }
  if (userRow.email) {
    clauses.push('LOWER(student_email) = LOWER(?)');
    params.push(userRow.email);
  }
  if (clauses.length === 0) return;

  const rows = db
    .prepare(`SELECT * FROM certificates WHERE ${clauses.join(' OR ')}`)
    .all(...params);
  if (rows.length === 0) return;

  const cleanBase = String(baseUrl || config.APP_BASE_URL || 'http://localhost:3000').replace(
    /\/+$/,
    ''
  );
  const studentPhotoPath = userRow.photo_filename
    ? path.join(getActiveAvatarsDir(), path.basename(userRow.photo_filename))
    : null;

  const txInputs = [];
  const updates = [];

  for (const row of rows) {
    const verificationUrl = `${cleanBase}/?verify=${encodeURIComponent(row.certificate_id)}`;
    const pdfBuffer = await generateCertificatePdfBuffer({
      certificateId: row.certificate_id,
      studentName: row.student_name,
      matricNumber: row.matric_number,
      degreeType: row.degree_type,
      programme: row.programme,
      faculty: row.faculty,
      honoursClass: row.honours_class,
      cgpa: row.cgpa,
      graduationDate: row.graduation_date,
      institutionName: row.institution_name,
      institutionCode: row.institution_code,
      institutionMotto: config.INSTITUTION.motto,
      verificationUrl,
      studentPhotoPath,
    });

    const newDocumentHash = sha256Hex(pdfBuffer);
    if (newDocumentHash === row.document_hash) continue;

    const pdfDir = getActiveCertificatesDir();
    fs.mkdirSync(pdfDir, { recursive: true });
    fs.writeFileSync(path.join(pdfDir, row.pdf_filename), pdfBuffer);

    txInputs.push(
      ledger.createSignedTransaction({
        txType: 'UPDATE_CERTIFICATE_DOC',
        certificateId: row.certificate_id,
        payload: {
          certificateId: row.certificate_id,
          credentialHash: row.credential_hash,
          documentHash: newDocumentHash,
          reason: 'Student passport photograph embedded in official result PDF',
        },
      })
    );
    updates.push({ certificateId: row.certificate_id, documentHash: newDocumentHash });
  }

  if (txInputs.length > 0) {
    ledger.commitTransactions(txInputs);
    const stmt = db.prepare(
      'UPDATE certificates SET document_hash = ? WHERE certificate_id = ?'
    );
    for (const u of updates) {
      stmt.run(u.documentHash, u.certificateId);
    }
  }
}

async function revokeCertificate(certificateId, reason) {
  const cleanId = String(certificateId || '').trim().toUpperCase();
  const cleanReason = String(reason || '').trim();
  if (!cleanReason || cleanReason.length < 5) {
    const err = new Error('A clear revocation reason (at least 5 characters) is required.');
    err.statusCode = 400;
    throw err;
  }

  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM certificates WHERE UPPER(certificate_id) = ?')
    .get(cleanId);

  if (!existing) {
    const err = new Error(`Certificate ${cleanId} not found.`);
    err.statusCode = 404;
    throw err;
  }
  if (existing.status === 'REVOKED') {
    const err = new Error(`Certificate ${cleanId} is already revoked.`);
    err.statusCode = 409;
    throw err;
  }

  const revokedAt = new Date().toISOString();
  const revokeTx = ledger.createSignedTransaction({
    txType: 'REVOKE_CERTIFICATE',
    certificateId: existing.certificate_id,
    timestamp: revokedAt,
    payload: {
      certificateId: existing.certificate_id,
      credentialHash: existing.credential_hash,
      reason: cleanReason,
      revokedAt,
    },
  });

  const revBlock = ledger.commitTransactions([revokeTx]);

  db.prepare(
    `UPDATE certificates
     SET status = 'REVOKED',
         revoked_at = ?,
         revocation_reason = ?,
         revoke_tx_hash = ?,
         revoke_block_index = ?
     WHERE certificate_id = ?`
  ).run(revokedAt, cleanReason, revokeTx.txHash, revBlock.index, existing.certificate_id);

  return getCertificateDetails(existing.certificate_id);
}

function mapCertificateRow(row) {
  if (!row) return null;
  const db = getDb();
  const stu = findStudentUserRow(db, row.matric_number, row.student_email);
  return {
    certificateId: row.certificate_id,
    studentName: row.student_name,
    studentEmail: row.student_email,
    matricNumber: row.matric_number,
    degreeType: row.degree_type,
    programme: row.programme,
    faculty: row.faculty,
    honoursClass: row.honours_class,
    cgpa: row.cgpa,
    graduationDate: row.graduation_date,
    institutionName: row.institution_name,
    institutionCode: row.institution_code,
    credentialHash: row.credential_hash,
    documentHash: row.document_hash,
    issuerAddress: row.issuer_address,
    issuerSignature: row.issuer_signature,
    issueTxHash: row.issue_tx_hash,
    issueBlockIndex: row.issue_block_index,
    pdfFilename: row.pdf_filename,
    status: row.status,
    revokedAt: row.revoked_at,
    revocationReason: row.revocation_reason,
    revokeTxHash: row.revoke_tx_hash,
    revokeBlockIndex: row.revoke_block_index,
    studentPhotoDataUrl: stu ? getPhotoDataUrl(stu.photo_filename) : null,
    createdAt: row.created_at,
  };
}

async function getCertificateDetails(certificateId, baseUrl = '') {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM certificates WHERE UPPER(certificate_id) = UPPER(?)')
    .get(String(certificateId || '').trim());
  if (!row) return null;

  const cert = mapCertificateRow(row);
  const onChain = ledger.verifyCertificateOnChain(cert.certificateId);
  const cleanBase = String(baseUrl || config.APP_BASE_URL || 'http://localhost:3000').replace(
    /\/+$/,
    ''
  );
  const verificationUrl = `${cleanBase}/?verify=${encodeURIComponent(cert.certificateId)}`;

  const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
    margin: 1,
    width: 220,
    color: { dark: '#014D36', light: '#FFFFFF' },
  });

  return {
    ...cert,
    verificationUrl,
    qrDataUrl,
    onChain,
  };
}

function getCertificatePdfPath(certificateId) {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT pdf_filename, certificate_id, matric_number, student_email FROM certificates WHERE UPPER(certificate_id) = UPPER(?)'
    )
    .get(String(certificateId || '').trim());
  if (!row) return null;

  const fullPath = path.join(getActiveCertificatesDir(), row.pdf_filename);
  if (!fs.existsSync(fullPath)) return null;
  return {
    fullPath,
    filename: row.pdf_filename,
    certificateId: row.certificate_id,
    matricNumber: row.matric_number,
    studentEmail: row.student_email,
  };
}

function logVerification({ certificateId, method, status, submittedHash, details }) {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO verification_logs (certificate_id, verification_method, result_status, submitted_hash, details)
       VALUES (?, ?, ?, ?, ?)`
    ).run(certificateId || null, method, status, submittedHash || null, details || null);
  } catch {
    // Non-fatal logging
  }
}

async function verifyByQuery(rawQuery, { method = 'ID_LOOKUP', baseUrl = '' } = {}) {
  const query = String(rawQuery || '').trim();
  if (!query) {
    const err = new Error('Please enter a Certificate ID, Credential Hash, or Transaction Hash.');
    err.statusCode = 400;
    throw err;
  }

  const db = getDb();
  const cleanHex = query.replace(/^0x/i, '').toLowerCase();

  const row = db
    .prepare(
      `SELECT * FROM certificates
       WHERE UPPER(certificate_id) = UPPER(?)
          OR LOWER(credential_hash) = ?
          OR LOWER(document_hash) = ?
          OR LOWER(issue_tx_hash) = ?
          OR LOWER(revoke_tx_hash) = ?`
    )
    .get(query, cleanHex, cleanHex, cleanHex, cleanHex);

  if (!row) {
    logVerification({
      certificateId: null,
      method,
      status: 'NOT_FOUND',
      submittedHash: cleanHex.length === 64 ? cleanHex : null,
      details: `No certificate matched query "${query.slice(0, 64)}"`,
    });
    return {
      verified: false,
      status: 'NOT_FOUND',
      message: 'No academic certificate matching this identifier exists in the NSUK registry.',
      query,
    };
  }

  const cert = mapCertificateRow(row);
  const onChain = ledger.verifyCertificateOnChain(cert.certificateId);

  if (!onChain.anchoredOnChain) {
    logVerification({
      certificateId: cert.certificateId,
      method,
      status: 'TAMPERED',
      submittedHash: cert.credentialHash,
      details: 'Database record has no matching ledger anchor.',
    });
    return {
      verified: false,
      status: 'TAMPERED',
      message: 'Unanchored record detected.',
      certificate: cert,
    };
  }

  const recomputed = computeCredentialHash({
    certificateId: cert.certificateId,
    studentName: cert.studentName,
    matricNumber: cert.matricNumber,
    degreeType: cert.degreeType,
    programme: cert.programme,
    faculty: cert.faculty,
    honoursClass: cert.honoursClass,
    cgpa: cert.cgpa,
    graduationDate: cert.graduationDate,
    institutionCode: cert.institutionCode,
  });

  const onChainCredHash = onChain.issueTx.payload.credentialHash;
  const credentialHashMatchesChain = recomputed.credentialHash === onChainCredHash;
  const credentialSigValid = verifySignature(
    onChainCredHash,
    onChain.issueTx.payload.issuerSignature,
    onChain.issueTx.issuerAddress
  );

  const cryptoChecks = {
    transactionAnchored: onChain.checks.transactionAnchored,
    blockIntegrityValid: onChain.checks.blockIntegrityValid,
    merkleInclusionValid: onChain.checks.merkleInclusionValid,
    issuerSignatureValid: onChain.checks.issuerSignatureValid && credentialSigValid,
    databaseMatchesChainHash: credentialHashMatchesChain,
    notRevoked: onChain.checks.notRevoked && cert.status === 'ACTIVE',
  };

  const cryptoAuthentic =
    cryptoChecks.transactionAnchored &&
    cryptoChecks.blockIntegrityValid &&
    cryptoChecks.merkleInclusionValid &&
    cryptoChecks.issuerSignatureValid &&
    cryptoChecks.databaseMatchesChainHash;

  let finalStatus = 'VALID';
  let message =
    'Authentic & Active NSUK Academic Record. All signatures and ledger proofs verified.';

  if (!cryptoAuthentic) {
    finalStatus = 'TAMPERED';
    message = 'Integrity check failed! Record metadata does not match the anchored signature.';
  } else if (!cryptoChecks.notRevoked) {
    finalStatus = 'REVOKED';
    message = `This result was issued in Block #${onChain.issueBlock.index}, but was officially REVOKED by the University Senate in Block #${onChain.revocation ? onChain.revocation.blockIndex : cert.revokeBlockIndex}.`;
  }

  logVerification({
    certificateId: cert.certificateId,
    method,
    status: finalStatus,
    submittedHash: onChainCredHash,
    details: message,
  });

  const cleanBase = String(baseUrl || config.APP_BASE_URL || 'http://localhost:3000').replace(
    /\/+$/,
    ''
  );
  const verificationUrl = `${cleanBase}/?verify=${encodeURIComponent(cert.certificateId)}`;
  const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
    margin: 1,
    width: 200,
    color: { dark: '#014D36', light: '#FFFFFF' },
  });

  return {
    verified: finalStatus === 'VALID',
    status: finalStatus,
    message,
    certificate: cert,
    verificationUrl,
    qrDataUrl,
    cryptographicProof: {
      recomputedCredentialHash: recomputed.credentialHash,
      onChainCredentialHash: onChainCredHash,
      onChainDocumentHash: onChain.latestDocumentHash,
      issuerAddress: onChain.issueTx.issuerAddress,
      txHash: onChain.issueTx.txHash,
      block: onChain.issueBlock,
      merkleProof: onChain.merkleProof,
      revocation: onChain.revocation,
      checks: cryptoChecks,
    },
  };
}

async function verifyUploadedPdf(fileBuffer, originalFilename = '', { baseUrl = '' } = {}) {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    const err = new Error('Uploaded file is empty or unreadable.');
    err.statusCode = 400;
    throw err;
  }

  const submittedDocumentHash = sha256Hex(fileBuffer);
  const db = getDb();

  const exactRow = db
    .prepare('SELECT * FROM certificates WHERE LOWER(document_hash) = ?')
    .get(submittedDocumentHash);

  if (exactRow) {
    const baseResult = await verifyByQuery(exactRow.certificate_id, {
      method: 'PDF_UPLOAD',
      baseUrl,
    });
    baseResult.documentCheck = {
      exactByteMatch: true,
      submittedDocumentHash,
      expectedDocumentHash: exactRow.document_hash,
      filename: originalFilename,
      fileSizeBytes: fileBuffer.length,
    };
    if (baseResult.status === 'VALID') {
      baseResult.message =
        'Exact Official Document Match! Uploaded PDF matches the NSUK Registrar record with zero alterations.';
    }
    return baseResult;
  }

  const rawText = fileBuffer.toString('latin1');
  const idRegex = /(?:NSUK|CERT)-\d{4}-[A-Z0-9]{2,6}-\d{3,6}/i;
  const idMatch = rawText.match(idRegex);

  if (idMatch) {
    const claimedId = idMatch[0].toUpperCase();
    const claimedRow = db
      .prepare('SELECT * FROM certificates WHERE UPPER(certificate_id) = ?')
      .get(claimedId);

    if (claimedRow) {
      const onChain = ledger.verifyCertificateOnChain(claimedRow.certificate_id);
      const expectedDocHash = onChain.anchoredOnChain
        ? onChain.latestDocumentHash
        : claimedRow.document_hash;

      logVerification({
        certificateId: claimedRow.certificate_id,
        method: 'PDF_UPLOAD',
        status: 'TAMPERED',
        submittedHash: submittedDocumentHash,
        details: `Document alteration detected for ${claimedRow.certificate_id}`,
      });

      return {
        verified: false,
        status: 'TAMPERED',
        message: `DOCUMENT ALTERATION DETECTED! This file references ${claimedRow.certificate_id}, but its contents were modified after official issuance.`,
        claimedCertificateId: claimedRow.certificate_id,
        certificate: mapCertificateRow(claimedRow),
        documentCheck: {
          exactByteMatch: false,
          submittedDocumentHash,
          expectedDocumentHash: expectedDocHash,
          filename: originalFilename,
          fileSizeBytes: fileBuffer.length,
        },
      };
    }
  }

  logVerification({
    certificateId: null,
    method: 'PDF_UPLOAD',
    status: 'NOT_FOUND',
    submittedHash: submittedDocumentHash,
    details: `Unrecognized uploaded document "${originalFilename}"`,
  });

  return {
    verified: false,
    status: 'NOT_FOUND',
    message: 'Unrecognized Document: This file does not match any official NSUK certificate.',
    documentCheck: {
      exactByteMatch: false,
      submittedDocumentHash,
      expectedDocumentHash: null,
      filename: originalFilename,
      fileSizeBytes: fileBuffer.length,
    },
  };
}

function listCertificates({ search = '', status = '', department = '', limit = 100 } = {}) {
  const db = getDb();
  const clauses = [];
  const params = [];

  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    clauses.push(
      `(certificate_id LIKE ? OR student_name LIKE ? OR matric_number LIKE ? OR programme LIKE ?)`
    );
    params.push(q, q, q, q);
  }
  if (status && ['ACTIVE', 'REVOKED'].includes(String(status).toUpperCase())) {
    clauses.push(`status = ?`);
    params.push(String(status).toUpperCase());
  }
  if (department && String(department).trim()) {
    clauses.push(`LOWER(programme) = LOWER(?)`);
    params.push(String(department).trim());
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT * FROM certificates ${whereSql} ORDER BY created_at DESC, certificate_id DESC LIMIT ?`
    )
    .all(...params, Math.min(Math.max(Number(limit) || 100, 1), 500));

  return rows.map(mapCertificateRow);
}

/**
 * Returns ONLY the logged-in student's own academic result(s) with QR Code & Passport Photo
 * and ZERO cryptographic proof/hash fields.
 */
async function getStudentOwnResults({ matricNumber, email }, baseUrl = '') {
  const db = getDb();
  const clauses = [];
  const params = [];
  if (matricNumber) {
    clauses.push('UPPER(matric_number) = UPPER(?)');
    params.push(String(matricNumber).trim());
  }
  if (email) {
    clauses.push('LOWER(student_email) = LOWER(?)');
    params.push(String(email).trim());
  }
  if (clauses.length === 0) return [];

  const rows = db
    .prepare(
      `SELECT * FROM certificates WHERE ${clauses.join(' OR ')} ORDER BY created_at DESC`
    )
    .all(...params);

  const cleanBase = String(baseUrl || config.APP_BASE_URL || 'http://localhost:3000').replace(
    /\/+$/,
    ''
  );

  const stu = findStudentUserRow(db, matricNumber, email);
  const photoDataUrl = stu ? getPhotoDataUrl(stu.photo_filename) : null;

  const results = [];
  for (const row of rows) {
    const verificationUrl = `${cleanBase}/?verify=${encodeURIComponent(row.certificate_id)}`;
    const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
      margin: 1,
      width: 220,
      color: { dark: '#014D36', light: '#FFFFFF' },
    });

    results.push({
      certificateId: row.certificate_id,
      studentName: row.student_name,
      studentEmail: row.student_email,
      matricNumber: row.matric_number,
      degreeType: row.degree_type,
      programme: row.programme,
      faculty: row.faculty,
      honoursClass: row.honours_class,
      cgpa: row.cgpa,
      graduationDate: row.graduation_date,
      institutionName: row.institution_name,
      institutionCode: row.institution_code,
      institutionMotto: config.INSTITUTION.motto,
      status: row.status,
      revokedAt: row.revoked_at,
      revocationReason: row.revocation_reason,
      qrDataUrl,
      studentPhotoDataUrl: photoDataUrl,
      createdAt: row.created_at,
    });
  }
  return results;
}

function getDashboardAnalytics() {
  const db = getDb();
  ledger.ensureGenesisBlock();

  const totalCerts = db.prepare('SELECT COUNT(*) AS cnt FROM certificates').get().cnt;
  const activeCerts = db
    .prepare("SELECT COUNT(*) AS cnt FROM certificates WHERE status = 'ACTIVE'")
    .get().cnt;
  const revokedCerts = db
    .prepare("SELECT COUNT(*) AS cnt FROM certificates WHERE status = 'REVOKED'")
    .get().cnt;
  const totalStudents = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student'")
    .get().cnt;
  const totalStaff = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role != 'student'")
    .get().cnt;
  const totalBlocks = db.prepare('SELECT COUNT(*) AS cnt FROM blocks').get().cnt;
  const totalVerifications = db
    .prepare('SELECT COUNT(*) AS cnt FROM verification_logs')
    .get().cnt;

  const byHonours = db
    .prepare(
      `SELECT honours_class AS label, COUNT(*) AS count
       FROM certificates
       GROUP BY honours_class
       ORDER BY count DESC`
    )
    .all();

  const byFaculty = db
    .prepare(
      `SELECT faculty AS label, COUNT(*) AS count
       FROM certificates
       GROUP BY faculty
       ORDER BY count DESC`
    )
    .all();

  const recentVerifications = db
    .prepare(
      `SELECT id, certificate_id AS certificateId, verification_method AS method,
              result_status AS status, details, created_at AS createdAt
       FROM verification_logs
       ORDER BY id DESC
       LIMIT 10`
    )
    .all();

  const audit = ledger.auditChain();

  return {
    institution: {
      name: config.INSTITUTION.name,
      code: config.INSTITUTION.code,
      motto: config.INSTITUTION.motto,
    },
    metrics: {
      totalCertificates: totalCerts,
      activeCertificates: activeCerts,
      revokedCertificates: revokedCerts,
      totalStudents,
      totalStaff,
      blockchainHeight: totalBlocks,
      totalVerifications,
      chainIntegrityValid: audit.valid,
    },
    distributions: {
      byHonours,
      byFaculty,
    },
    recentVerifications,
  };
}

module.exports = {
  validateCertificateInput,
  issueSingleCertificate,
  batchIssueCertificates,
  refreshStudentCertificatesWithPhoto,
  revokeCertificate,
  getCertificateDetails,
  getCertificatePdfPath,
  verifyByQuery,
  verifyUploadedPdf,
  listCertificates,
  getStudentOwnResults,
  getDashboardAnalytics,
};
