const MerkleTree = require('./merkleTree');
const { canonicalize, sha256Hex, signDigest, verifySignature } = require('./cryptoUtils');

/**
 * Computes deterministic SHA-256 hash of a transaction's core unsigned fields.
 */
function computeTransactionHash(tx) {
  const unsignedPayload = {
    txType: tx.txType,
    timestamp: tx.timestamp,
    issuerAddress: String(tx.issuerAddress || '').toLowerCase(),
    certificateId: tx.certificateId || null,
    payload: tx.payload || {},
  };
  return sha256Hex(canonicalize(unsignedPayload));
}

class Block {
  constructor({
    index,
    timestamp,
    transactions = [],
    previousHash = '0'.repeat(64),
    difficulty = 2,
    nonce = 0,
    merkleRoot = null,
    validatorAddress = '',
    validatorSignature = '',
    hash = '',
  }) {
    this.index = Number(index);
    this.timestamp = String(timestamp);
    this.transactions = transactions;
    this.previousHash = String(previousHash);
    this.difficulty = Number(difficulty);
    this.nonce = Number(nonce);
    this.merkleRoot = merkleRoot || this.computeMerkleRoot();
    this.validatorAddress = validatorAddress;
    this.validatorSignature = validatorSignature;
    this.hash = hash || this.computeHash();
  }

  computeMerkleRoot() {
    const txHashes = this.transactions.map((tx) => tx.txHash || computeTransactionHash(tx));
    const tree = new MerkleTree(txHashes);
    return tree.getRoot();
  }

  getMerkleTree() {
    const txHashes = this.transactions.map((tx) => tx.txHash || computeTransactionHash(tx));
    return new MerkleTree(txHashes);
  }

  computeHash() {
    const header = {
      index: this.index,
      timestamp: this.timestamp,
      previousHash: this.previousHash,
      merkleRoot: this.merkleRoot,
      nonce: this.nonce,
      difficulty: this.difficulty,
      validatorAddress: String(this.validatorAddress || '').toLowerCase(),
    };
    return sha256Hex(canonicalize(header));
  }

  /**
   * Performs Proof-of-Work nonce search + Proof-of-Authority ECDSA signing over the mined block hash.
   */
  mineAndSign(privateKey, validatorAddress) {
    this.validatorAddress = validatorAddress;
    this.merkleRoot = this.computeMerkleRoot();
    const targetPrefix = '0'.repeat(Math.max(this.difficulty, 0));

    this.nonce = 0;
    this.hash = this.computeHash();
    while (!this.hash.startsWith(targetPrefix)) {
      this.nonce += 1;
      this.hash = this.computeHash();
    }

    const signed = signDigest(this.hash, privateKey);
    this.validatorAddress = signed.signerAddress;
    this.validatorSignature = signed.signature;
    return this;
  }

  /**
   * Cryptographically validates an entire block (links, PoW target, Merkle root, validator ECDSA, and all TX signatures).
   */
  static verifyBlock(blockLike, expectedPreviousHash = null) {
    const issues = [];
    const block = blockLike instanceof Block ? blockLike : new Block(blockLike);

    if (expectedPreviousHash !== null && block.previousHash !== expectedPreviousHash) {
      issues.push(
        `Broken previousHash link: expected ${expectedPreviousHash.slice(0, 14)}..., found ${block.previousHash.slice(0, 14)}...`
      );
    }

    // 1. Verify each transaction hash and ECDSA signature
    for (let i = 0; i < block.transactions.length; i++) {
      const tx = block.transactions[i];
      const expectedTxHash = computeTransactionHash(tx);
      if (tx.txHash !== expectedTxHash) {
        issues.push(
          `Transaction #${i} (${tx.certificateId || tx.txType}) hash mismatch: payload was altered after signing.`
        );
      }
      if (tx.txType !== 'GENESIS') {
        const sigValid = verifySignature(expectedTxHash, tx.signature, tx.issuerAddress);
        if (!sigValid) {
          issues.push(
            `Transaction #${i} (${tx.certificateId || tx.txType}) failed ECDSA signature verification.`
          );
        }
      }
    }

    // 2. Verify Merkle root computed from transaction hashes
    const recomputedMerkle = block.computeMerkleRoot();
    if (block.merkleRoot !== recomputedMerkle) {
      issues.push(
        `Merkle root mismatch: stored ${block.merkleRoot.slice(0, 14)}..., computed ${recomputedMerkle.slice(0, 14)}...`
      );
    }

    // 3. Verify Block header SHA-256 hash & Proof-of-Work target
    const recomputedHash = block.computeHash();
    if (block.hash !== recomputedHash) {
      issues.push(
        `Block #${block.index} header hash mismatch: stored ${block.hash.slice(0, 14)}..., computed ${recomputedHash.slice(0, 14)}...`
      );
    }

    const targetPrefix = '0'.repeat(Math.max(block.difficulty, 0));
    if (!block.hash.startsWith(targetPrefix)) {
      issues.push(
        `Block #${block.index} does not satisfy Proof-of-Work difficulty (${block.difficulty} leading zeros).`
      );
    }

    // 4. Verify Institutional Validator ECDSA signature on block hash
    const blockSigValid = verifySignature(
      recomputedHash,
      block.validatorSignature,
      block.validatorAddress
    );
    if (!blockSigValid) {
      issues.push(`Block #${block.index} failed institutional validator ECDSA signature check.`);
    }

    return {
      valid: issues.length === 0,
      blockIndex: block.index,
      storedHash: block.hash,
      recomputedHash,
      storedMerkleRoot: block.merkleRoot,
      recomputedMerkleRoot: recomputedMerkle,
      issues,
    };
  }
}

module.exports = {
  Block,
  computeTransactionHash,
};
