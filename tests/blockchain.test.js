const test = require('node:test');
const assert = require('node:assert/strict');
const { ethers } = require('ethers');

const MerkleTree = require('../blockchain/merkleTree');
const { Block, computeTransactionHash } = require('../blockchain/block');
const {
  canonicalize,
  sha256Hex,
  computeCredentialHash,
  signDigest,
  verifySignature,
} = require('../blockchain/cryptoUtils');

test('Canonical credential hash is deterministic regardless of object key order', () => {
  const certA = {
    certificateId: 'NSUK-2026-CSC-0099',
    studentName: 'Amina Qasim Aruwa',
    matricNumber: 'nsuk/sci/22/0099',
    degreeType: 'B.Sc.',
    programme: 'Computer Science',
    faculty: 'Faculty of Natural and Applied Sciences',
    honoursClass: 'First Class Honours',
    cgpa: 4.9,
    graduationDate: '2026-07-18',
    institutionCode: 'nsuk',
  };

  const certB = {
    institutionCode: 'NSUK',
    graduationDate: '2026-07-18',
    cgpa: '4.90',
    honoursClass: 'First Class Honours',
    faculty: 'Faculty of Natural and Applied Sciences',
    programme: 'Computer Science',
    degreeType: 'B.Sc.',
    matricNumber: 'NSUK/SCI/22/0099',
    studentName: 'Amina Qasim Aruwa',
    certificateId: 'NSUK-2026-CSC-0099',
  };

  const resA = computeCredentialHash(certA);
  const resB = computeCredentialHash(certB);
  assert.equal(resA.credentialHash, resB.credentialHash);
  assert.equal(resA.credentialHash.length, 64);
});

test('ECDSA secp256k1 signature signs and verifies digest accurately and rejects tampering', () => {
  const wallet = ethers.Wallet.createRandom();
  const digest = sha256Hex(canonicalize({ id: 'CERT-1', cgpa: '4.85' }));
  const signed = signDigest(digest, wallet.privateKey);

  assert.equal(signed.signerAddress, wallet.address);
  assert.equal(verifySignature(digest, signed.signature, wallet.address), true);

  // Altered digest must fail verification
  const alteredDigest = sha256Hex(canonicalize({ id: 'CERT-1', cgpa: '5.00' }));
  assert.equal(verifySignature(alteredDigest, signed.signature, wallet.address), false);

  // Wrong authority address must fail verification
  const rogueWallet = ethers.Wallet.createRandom();
  assert.equal(verifySignature(digest, signed.signature, rogueWallet.address), false);
});

test('Binary Merkle Tree builds multi-leaf proofs and rejects forged leaves', () => {
  const leaves = ['tx-1', 'tx-2', 'tx-3', 'tx-4', 'tx-5'].map((x) => sha256Hex(x));
  const tree = new MerkleTree(leaves);
  const root = tree.getRoot();

  for (const leaf of leaves) {
    const proof = tree.getProof(leaf);
    assert.ok(Array.isArray(proof));
    assert.ok(proof.length >= 2);
    assert.equal(MerkleTree.verifyProof(leaf, proof, root), true);
  }

  const fakeLeaf = sha256Hex('forged-tx');
  const validProof = tree.getProof(leaves[2]);
  assert.equal(MerkleTree.verifyProof(fakeLeaf, validProof, root), false);
});

test('Block PoW + PoA mining validates cleanly and detects unauthorized field mutation', () => {
  const wallet = ethers.Wallet.createRandom();
  const tx = {
    txType: 'ISSUE_CERTIFICATE',
    timestamp: '2026-07-18T10:00:00.000Z',
    issuerAddress: wallet.address,
    certificateId: 'CERT-2026-CSC-0777',
    payload: {
      certificateId: 'CERT-2026-CSC-0777',
      honoursClass: 'Second Class Upper',
      credentialHash: sha256Hex('cred-777'),
    },
  };
  tx.txHash = computeTransactionHash(tx);
  tx.signature = signDigest(tx.txHash, wallet.privateKey).signature;

  const block = new Block({
    index: 1,
    timestamp: '2026-07-18T10:00:05.000Z',
    transactions: [tx],
    previousHash: sha256Hex('genesis'),
    difficulty: 2,
  });
  block.mineAndSign(wallet.privateKey, wallet.address);

  assert.equal(block.hash.startsWith('00'), true);
  const checkValid = Block.verifyBlock(block, sha256Hex('genesis'));
  assert.equal(checkValid.valid, true);

  // Tamper payload without private key
  block.transactions[0].payload.honoursClass = 'First Class Honours';
  const checkTampered = Block.verifyBlock(block, sha256Hex('genesis'));
  assert.equal(checkTampered.valid, false);
  assert.ok(checkTampered.issues.length >= 1);
});
