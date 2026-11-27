-- NSUK Academic Result & Certificate System Schema (SQLite WAL)

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('registrar', 'result_admin', 'academic_secretary', 'student')),
    matric_number TEXT UNIQUE,
    department TEXT,
    faculty TEXT,
    phone TEXT,
    address TEXT,
    photo_filename TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS blocks (
    block_index INTEGER PRIMARY KEY,
    timestamp TEXT NOT NULL,
    previous_hash TEXT NOT NULL,
    merkle_root TEXT NOT NULL,
    nonce INTEGER NOT NULL,
    difficulty INTEGER NOT NULL,
    validator_address TEXT NOT NULL,
    validator_signature TEXT NOT NULL,
    block_hash TEXT NOT NULL UNIQUE,
    tx_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS transactions (
    tx_hash TEXT PRIMARY KEY,
    block_index INTEGER NOT NULL,
    tx_order INTEGER NOT NULL,
    tx_type TEXT NOT NULL CHECK (tx_type IN ('GENESIS', 'ISSUE_CERTIFICATE', 'UPDATE_CERTIFICATE_DOC', 'REVOKE_CERTIFICATE')),
    certificate_id TEXT,
    issuer_address TEXT NOT NULL,
    signature TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    FOREIGN KEY (block_index) REFERENCES blocks(block_index)
);

CREATE TABLE IF NOT EXISTS certificates (
    certificate_id TEXT PRIMARY KEY,
    student_name TEXT NOT NULL,
    student_email TEXT,
    matric_number TEXT NOT NULL,
    degree_type TEXT NOT NULL,
    programme TEXT NOT NULL,
    faculty TEXT NOT NULL,
    honours_class TEXT NOT NULL,
    cgpa REAL,
    graduation_date TEXT NOT NULL,
    institution_name TEXT NOT NULL,
    institution_code TEXT NOT NULL,
    credential_hash TEXT NOT NULL UNIQUE,
    document_hash TEXT NOT NULL UNIQUE,
    issuer_address TEXT NOT NULL,
    issuer_signature TEXT NOT NULL,
    issue_tx_hash TEXT NOT NULL,
    issue_block_index INTEGER NOT NULL,
    pdf_filename TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
    revoked_at TEXT,
    revocation_reason TEXT,
    revoke_tx_hash TEXT,
    revoke_block_index INTEGER,
    issued_by_user_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (issued_by_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS verification_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    certificate_id TEXT,
    verification_method TEXT NOT NULL CHECK (verification_method IN ('ID_LOOKUP', 'PDF_UPLOAD', 'QR_SCAN', 'HASH_LOOKUP')),
    result_status TEXT NOT NULL CHECK (result_status IN ('VALID', 'REVOKED', 'TAMPERED', 'NOT_FOUND')),
    submitted_hash TEXT,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_matric ON users(matric_number);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_certificates_matric ON certificates(matric_number);
CREATE INDEX IF NOT EXISTS idx_certificates_student_email ON certificates(student_email);
CREATE INDEX IF NOT EXISTS idx_certificates_doc_hash ON certificates(document_hash);
CREATE INDEX IF NOT EXISTS idx_certificates_cred_hash ON certificates(credential_hash);
CREATE INDEX IF NOT EXISTS idx_certificates_status ON certificates(status);
CREATE INDEX IF NOT EXISTS idx_transactions_cert_id ON transactions(certificate_id);
CREATE INDEX IF NOT EXISTS idx_transactions_block ON transactions(block_index, tx_order);
CREATE INDEX IF NOT EXISTS idx_verification_logs_created ON verification_logs(created_at DESC);
