const crypto = require('crypto');
const { ethers } = require('ethers');

/**
 * Recursively sorts object keys to produce deterministic canonical JSON strings.
 */
function canonicalize(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const entries = keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`);
  return `{${entries.join(',')}}`;
}

/**
 * Computes lowercase 64-char SHA-256 hex digest over string or Buffer.
 */
function sha256Hex(input) {
  const hash = crypto.createHash('sha256');
  if (Buffer.isBuffer(input)) {
    hash.update(input);
  } else {
    hash.update(String(input), 'utf8');
  }
  return hash.digest('hex');
}

/**
 * Computes 0x-prefixed Ethereum Keccak-256 digest over UTF-8 text.
 */
function keccak256Hex(text) {
  return ethers.keccak256(ethers.toUtf8Bytes(String(text)));
}

/**
 * Builds the canonical academic credential payload and returns both its canonical JSON and SHA-256 hash.
 */
function computeCredentialHash(cert) {
  const canonicalPayload = {
    certificateId: String(cert.certificateId).trim(),
    studentName: String(cert.studentName).trim(),
    matricNumber: String(cert.matricNumber).trim().toUpperCase(),
    degreeType: String(cert.degreeType).trim(),
    programme: String(cert.programme).trim(),
    faculty: String(cert.faculty).trim(),
    honoursClass: String(cert.honoursClass).trim(),
    cgpa: cert.cgpa !== null && cert.cgpa !== undefined && cert.cgpa !== ''
      ? Number(cert.cgpa).toFixed(2)
      : '',
    graduationDate: String(cert.graduationDate).trim(),
    institutionCode: String(cert.institutionCode).trim().toUpperCase(),
  };
  const serialized = canonicalize(canonicalPayload);
  return {
    canonicalPayload,
    serialized,
    credentialHash: sha256Hex(serialized),
  };
}

/**
 * Signs a hex digest using Ethereum secp256k1 ECDSA (EIP-191 personal_sign over digest bytes).
 */
function signDigest(hexDigest, privateKey) {
  const cleanHex = String(hexDigest).replace(/^0x/i, '').toLowerCase();
  const wallet = new ethers.Wallet(privateKey);
  const signature = wallet.signMessageSync(ethers.getBytes(`0x${cleanHex}`));
  return {
    signerAddress: wallet.address,
    signature,
  };
}

/**
 * Verifies an ECDSA signature over a 64-char hex digest against an expected Ethereum address.
 */
function verifySignature(hexDigest, signature, expectedAddress) {
  try {
    if (!hexDigest || !signature || !expectedAddress) return false;
    const cleanHex = String(hexDigest).replace(/^0x/i, '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(cleanHex)) return false;
    const recovered = ethers.verifyMessage(ethers.getBytes(`0x${cleanHex}`), signature);
    return recovered.toLowerCase() === String(expectedAddress).toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Recovers the signer address from a hex digest and ECDSA signature (returns null if malformed).
 */
function recoverSigner(hexDigest, signature) {
  try {
    const cleanHex = String(hexDigest).replace(/^0x/i, '').toLowerCase();
    return ethers.verifyMessage(ethers.getBytes(`0x${cleanHex}`), signature);
  } catch {
    return null;
  }
}

module.exports = {
  canonicalize,
  sha256Hex,
  keccak256Hex,
  computeCredentialHash,
  signDigest,
  verifySignature,
  recoverSigner,
};
