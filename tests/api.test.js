const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

// Isolated temporary storage directory BEFORE loading app modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nsuk-portal-test-'));
process.env.CERTICHAIN_DATA_DIR = tmpDir;
process.env.CERTICHAIN_DB_PATH = path.join(tmpDir, 'test_nsuk.db');

const { getDb, closeDb } = require('../database/db');
const { ensureInitialSeed } = require('../database/seed');
const createApp = require('../app');

let app;
let registrarToken;
let studentToken;

function binaryParser(res, cb) {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

test.before(async () => {
  getDb();
  await ensureInitialSeed('http://localhost:3000');
  app = createApp();

  // Staff / Registrar login via Staff ID
  const regLogin = await request(app)
    .post('/api/auth/login')
    .send({
      identifier: 'NSUK/STAFF/REG01',
      password: 'Registrar@2026',
      portalType: 'staff',
    })
    .expect(200);
  registrarToken = regLogin.body.token;
  assert.equal(regLogin.body.user.role, 'registrar');

  // Student login via Student ID FT22ACMP0818 (Amina Qasim Aruwa)
  const stuLogin = await request(app)
    .post('/api/auth/login')
    .send({
      identifier: 'FT22ACMP0818',
      password: 'Student@2026',
      portalType: 'student',
    })
    .expect(200);
  studentToken = stuLogin.body.token;
  assert.equal(stuLogin.body.user.fullName, 'Amina Qasim Aruwa');
  assert.equal(stuLogin.body.user.matricNumber, 'FT22ACMP0818');

  // Cross-portal login attempts must be rejected
  await request(app)
    .post('/api/auth/login')
    .send({
      identifier: 'FT22ACMP0818',
      password: 'Student@2026',
      portalType: 'staff',
    })
    .expect(403);

  await request(app)
    .post('/api/auth/login')
    .send({
      identifier: 'NSUK/STAFF/REG01',
      password: 'Registrar@2026',
      portalType: 'student',
    })
    .expect(403);
});

test.after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Strict student isolation: student sees ONLY own result + QR code with ZERO cryptographic details and cannot view others', async () => {
  const myRes = await request(app)
    .get('/api/certificates/my')
    .set('Authorization', `Bearer ${studentToken}`)
    .expect(200);

  assert.equal(myRes.body.certificates.length, 1);
  const myCert = myRes.body.certificates[0];
  assert.equal(myCert.certificateId, 'NSUK-2026-CSC-0001');
  assert.equal(myCert.studentName, 'Amina Qasim Aruwa');
  assert.equal(myCert.matricNumber, 'FT22ACMP0818');
  assert.ok(myCert.qrDataUrl.startsWith('data:image/png;base64,'));

  // Confirm ZERO cryptographic proof fields are exposed to students
  assert.equal(myCert.credentialHash, undefined);
  assert.equal(myCert.documentHash, undefined);
  assert.equal(myCert.issuerSignature, undefined);
  assert.equal(myCert.issueTxHash, undefined);
  assert.equal(myCert.issueBlockIndex, undefined);
  assert.equal(myCert.issuerAddress, undefined);

  // Confirm JSON proof export route is removed
  await request(app)
    .get('/api/certificates/NSUK-2026-CSC-0001/proof-bundle')
    .set('Authorization', `Bearer ${studentToken}`)
    .expect(404);

  // Confirm students cannot view master registry, analytics, verify module, ledger, staff settings, or another student's PDF
  await request(app)
    .get('/api/certificates')
    .set('Authorization', `Bearer ${studentToken}`)
    .expect(403);

  await request(app)
    .get('/api/certificates/analytics')
    .set('Authorization', `Bearer ${studentToken}`)
    .expect(403);

  await request(app)
    .post('/api/verify/lookup')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({ query: 'NSUK-2026-CYB-0002' })
    .expect(403);

  await request(app)
    .get('/api/blockchain/blocks')
    .set('Authorization', `Bearer ${studentToken}`)
    .expect(403);

  await request(app)
    .get('/api/staff')
    .set('Authorization', `Bearer ${studentToken}`)
    .expect(403);

  await request(app)
    .get('/api/certificates/NSUK-2026-CYB-0002/pdf')
    .set('Authorization', `Bearer ${studentToken}`)
    .expect(403);

  // Confirm official PDF has NO visible cryptographic hash strings
  const ownPdfRes = await request(app)
    .get('/api/certificates/NSUK-2026-CSC-0001/pdf')
    .set('Authorization', `Bearer ${studentToken}`)
    .buffer(true)
    .parse(binaryParser)
    .expect(200);

  const rawPdfText = ownPdfRes.body.toString('latin1');
  assert.equal(rawPdfText.includes('CREDENTIAL SHA-256'), false);
  assert.equal(rawPdfText.includes('ECDSA AUTHORITY'), false);
  assert.equal(rawPdfText.includes('REGISTRAR SIGNATURE'), false);
  assert.equal(rawPdfText.includes('FT22ACMP0818'), true);
});

test('Student profile settings & passport photograph upload embed into result and keep PDF verifiable', async () => {
  const profUpdate = await request(app)
    .put('/api/auth/profile')
    .set('Authorization', `Bearer ${studentToken}`)
    .send({
      phone: '+234 809 111 0818',
      address: 'High Court Road, Keffi',
    })
    .expect(200);
  assert.equal(profUpdate.body.user.phone, '+234 809 111 0818');

  // Upload real PNG image as student passport picture
  const samplePngBuffer = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'nsuk-logo.png')
  );
  const photoRes = await request(app)
    .post('/api/auth/profile/photo')
    .set('Authorization', `Bearer ${studentToken}`)
    .attach('photo', samplePngBuffer, 'passport.png')
    .expect(200);

  assert.ok(photoRes.body.user.photoDataUrl.startsWith('data:image/png;base64,'));

  // Confirm student's result now includes the uploaded passport photograph
  const myAfterPhoto = await request(app)
    .get('/api/certificates/my')
    .set('Authorization', `Bearer ${studentToken}`)
    .expect(200);
  assert.ok(
    myAfterPhoto.body.certificates[0].studentPhotoDataUrl.startsWith(
      'data:image/png;base64,'
    )
  );

  // Confirm Registrar verifying the updated photo-bearing PDF passes 100% VALID
  const updatedPdf = await request(app)
    .get('/api/certificates/NSUK-2026-CSC-0001/pdf')
    .set('Authorization', `Bearer ${registrarToken}`)
    .buffer(true)
    .parse(binaryParser)
    .expect(200);

  const verifyUpdatedPdf = await request(app)
    .post('/api/verify/pdf')
    .set('Authorization', `Bearer ${registrarToken}`)
    .attach('file', updatedPdf.body, 'NSUK-2026-CSC-0001.pdf')
    .expect(200);

  assert.equal(verifyUpdatedPdf.body.verified, true);
  assert.equal(verifyUpdatedPdf.body.status, 'VALID');
});

test('Registrar Staff & Role Management: add staff, assign/change role, and suspend staff access', async () => {
  const listInitial = await request(app)
    .get('/api/staff')
    .set('Authorization', `Bearer ${registrarToken}`)
    .expect(200);
  assert.ok(listInitial.body.staff.length >= 3);

  // Add new Result Admin staff member
  const addRes = await request(app)
    .post('/api/staff')
    .set('Authorization', `Bearer ${registrarToken}`)
    .send({
      fullName: 'Dr. Zainab O. Musa',
      staffId: 'NSUK/STAFF/EXM09',
      email: 'zainab.musa@nsuk.edu.ng',
      department: 'Examinations & Records',
      role: 'result_admin',
      password: 'StaffPassword1',
    })
    .expect(201);

  const newStaffId = addRes.body.staffMember.id;
  assert.equal(addRes.body.staffMember.role, 'result_admin');

  // Sign in as the newly created staff member
  const staffLogin = await request(app)
    .post('/api/auth/login')
    .send({
      identifier: 'NSUK/STAFF/EXM09',
      password: 'StaffPassword1',
      portalType: 'staff',
    })
    .expect(200);
  const newStaffToken = staffLogin.body.token;

  // Non-registrar staff cannot access /api/staff
  await request(app)
    .get('/api/staff')
    .set('Authorization', `Bearer ${newStaffToken}`)
    .expect(403);

  // Result Admin CAN issue a new student result (and auto-provision student login!)
  const issueRes = await request(app)
    .post('/api/certificates/issue')
    .set('Authorization', `Bearer ${newStaffToken}`)
    .send({
      studentName: 'Fatima Zahra Suleiman',
      studentEmail: 'fatima.suleiman@student.nsuk.edu.ng',
      matricNumber: 'FT22ACMP0512',
      degreeType: 'B.Sc.',
      programme: 'Computer Science',
      faculty: 'Faculty of Natural and Applied Sciences',
      honoursClass: 'First Class Honours',
      cgpa: 4.91,
      graduationDate: '2026-07-18',
    })
    .expect(201);
  assert.ok(issueRes.body.certificate.certificateId.startsWith('NSUK-2026-'));

  // Newly issued student FT22ACMP0512 can immediately log in to her own isolated portal
  const autoStuLogin = await request(app)
    .post('/api/auth/login')
    .send({
      identifier: 'FT22ACMP0512',
      password: 'Student@2026',
      portalType: 'student',
    })
    .expect(200);
  assert.equal(autoStuLogin.body.user.matricNumber, 'FT22ACMP0512');

  // Registrar updates staff member's role to academic_secretary
  const roleChange = await request(app)
    .put(`/api/staff/${newStaffId}/role`)
    .set('Authorization', `Bearer ${registrarToken}`)
    .send({ role: 'academic_secretary' })
    .expect(200);
  assert.equal(roleChange.body.staffMember.role, 'academic_secretary');

  // Academic Secretary cannot issue new results (403), but CAN audit ledger (200)
  await request(app)
    .post('/api/certificates/issue')
    .set('Authorization', `Bearer ${newStaffToken}`)
    .send({ studentName: 'Blocked Issue' })
    .expect(403);

  await request(app)
    .get('/api/blockchain/audit')
    .set('Authorization', `Bearer ${newStaffToken}`)
    .expect(200);

  // Registrar suspends staff member -> immediate 403 on next API call
  await request(app)
    .put(`/api/staff/${newStaffId}/status`)
    .set('Authorization', `Bearer ${registrarToken}`)
    .send({ isActive: false })
    .expect(200);

  await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${newStaffToken}`)
    .expect(403);
});

test('Batch CSV issuance, PDF alteration detection, Revocation, and Ledger Integrity Audit succeed', async () => {
  const csvSample = await request(app)
    .get('/api/certificates/sample-csv')
    .set('Authorization', `Bearer ${registrarToken}`)
    .expect(200);

  const batchRes = await request(app)
    .post('/api/certificates/batch-csv')
    .set('Authorization', `Bearer ${registrarToken}`)
    .attach('file', Buffer.from(csvSample.text, 'utf8'), 'nsuk_batch.csv')
    .expect(201);

  assert.equal(batchRes.body.issuedCount, 3);
  const firstBatchId = batchRes.body.certificates[0].certificateId;

  // Download genuine PDF and confirm modified bytes trigger TAMPERED for Registrar
  const pdfRes = await request(app)
    .get(`/api/certificates/${firstBatchId}/pdf`)
    .set('Authorization', `Bearer ${registrarToken}`)
    .buffer(true)
    .parse(binaryParser)
    .expect(200);

  const forgedPdf = Buffer.concat([pdfRes.body, Buffer.from('\n% ALTERED', 'utf8')]);
  const verifyForged = await request(app)
    .post('/api/verify/pdf')
    .set('Authorization', `Bearer ${registrarToken}`)
    .attach('file', forgedPdf, `${firstBatchId}.pdf`)
    .expect(200);
  assert.equal(verifyForged.body.status, 'TAMPERED');

  // Revoke certificate
  await request(app)
    .post(`/api/certificates/${firstBatchId}/revoke`)
    .set('Authorization', `Bearer ${registrarToken}`)
    .send({ reason: 'NSUK Senate credit audit withdrawal.' })
    .expect(200);

  const afterRevoke = await request(app)
    .get(`/api/verify/lookup/${firstBatchId}`)
    .set('Authorization', `Bearer ${registrarToken}`)
    .expect(200);
  assert.equal(afterRevoke.body.status, 'REVOKED');

  const audit = await request(app)
    .get('/api/blockchain/audit')
    .set('Authorization', `Bearer ${registrarToken}`)
    .expect(200);
  assert.equal(audit.body.valid, true);
});
