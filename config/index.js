const path = require('path');
const fs = require('fs');
const { ethers } = require('ethers');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.CERTICHAIN_DATA_DIR
  ? path.resolve(process.env.CERTICHAIN_DATA_DIR)
  : path.join(ROOT_DIR, 'storage');

const CERTIFICATES_DIR = path.join(DATA_DIR, 'certificates');
const AVATARS_DIR = path.join(DATA_DIR, 'avatars');
const DB_PATH = process.env.CERTICHAIN_DB_PATH
  ? path.resolve(process.env.CERTICHAIN_DB_PATH)
  : path.join(DATA_DIR, 'certichain.db');

fs.mkdirSync(CERTIFICATES_DIR, { recursive: true });
fs.mkdirSync(AVATARS_DIR, { recursive: true });
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const DEFAULT_ISSUER_PRIVATE_KEY =
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

const issuerPrivateKey = process.env.ISSUER_PRIVATE_KEY || DEFAULT_ISSUER_PRIVATE_KEY;
const issuerWallet = new ethers.Wallet(issuerPrivateKey);
const port = Number(process.env.PORT || 3000);

module.exports = {
  APP_NAME: 'NSUK Academic Result & Certificate Portal',
  APP_SUBTITLE:
    'Nasarawa State University, Keffi — Official Result & Certificate System',
  VERSION: '2.0.0',
  PORT: port,
  HOST: process.env.HOST || '0.0.0.0',
  APP_BASE_URL: process.env.APP_BASE_URL || `http://localhost:${port}`,
  JWT_SECRET: process.env.JWT_SECRET || 'nsuk-certichain-institutional-jwt-secret-2026',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '12h',

  ROOT_DIR,
  DATA_DIR,
  CERTIFICATES_DIR,
  AVATARS_DIR,
  DB_PATH,

  MINING_DIFFICULTY: Math.min(Math.max(Number(process.env.MINING_DIFFICULTY || 2), 1), 4),

  INSTITUTION: {
    name: process.env.INSTITUTION_NAME || 'Nasarawa State University, Keffi',
    code: process.env.INSTITUTION_CODE || 'NSUK',
    motto: process.env.INSTITUTION_MOTTO || 'Knowledge for Development',
    location: process.env.INSTITUTION_LOCATION || 'Keffi, Nasarawa State, Nigeria',
    registrarTitle: 'Office of the Registrar — Academic Affairs Division, NSUK',
    address: issuerWallet.address,
    publicKey: issuerWallet.signingKey.publicKey,
    privateKey: issuerPrivateKey,
  },
};
