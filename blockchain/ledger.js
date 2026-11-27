const config = require('../config');
const { getDb } = require('../database/db');
const MerkleTree = require('./merkleTree');
const { Block, computeTransactionHash } = require('./block');
const { signDigest, verifySignature } = require('./cryptoUtils');

class CertiChainLedger {
  constructor() {
    this.difficulty = config.MINING_DIFFICULTY;
    this.issuerAddress = config.INSTITUTION.address;
    this.privateKey = config.INSTITUTION.privateKey;
  }

  ensureGenesisBlock() {
    const db = getDb();
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM blocks').get();
    if (countRow.cnt > 0) {
      return this.getBlockByIndex(0);
    }

    const genesisTimestamp = '2026-01-01T00:00:00.000Z';
    const genesisTx = {
      txType: 'GENESIS',
      timestamp: genesisTimestamp,
      issuerAddress: this.issuerAddress,
      certificateId: null,
      payload: {
        network: 'NSUK Academic Ledger',
        institution: config.INSTITUTION.name,
        institutionCode: config.INSTITUTION.code,
        authorityAddress: this.issuerAddress,
        authorityPublicKey: config.INSTITUTION.publicKey,
        consensus: 'Proof-of-Authority (ECDSA secp256k1) + Proof-of-Work Seal',
      },
    };
    genesisTx.txHash = computeTransactionHash(genesisTx);
    genesisTx.signature = signDigest(genesisTx.txHash, this.privateKey).signature;

    const genesisBlock = new Block({
      index: 0,
      timestamp: genesisTimestamp,
      transactions: [genesisTx],
      previousHash: '0'.repeat(64),
      difficulty: this.difficulty,
    });
    genesisBlock.mineAndSign(this.privateKey, this.issuerAddress);

    this._persistBlock(genesisBlock);
    return genesisBlock;
  }

  _persistBlock(block) {
    const db = getDb();
    const insertBlock = db.prepare(`
      INSERT INTO blocks (
        block_index, timestamp, previous_hash, merkle_root,
        nonce, difficulty, validator_address, validator_signature, block_hash, tx_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertTx = db.prepare(`
      INSERT INTO transactions (
        tx_hash, block_index, tx_order, tx_type,
        certificate_id, issuer_address, signature, payload_json, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const writeTx = db.transaction((blk) => {
      insertBlock.run(
        blk.index,
        blk.timestamp,
        blk.previousHash,
        blk.merkleRoot,
        blk.nonce,
        blk.difficulty,
        blk.validatorAddress,
        blk.validatorSignature,
        blk.hash,
        blk.transactions.length
      );

      blk.transactions.forEach((tx, idx) => {
        insertTx.run(
          tx.txHash,
          blk.index,
          idx,
          tx.txType,
          tx.certificateId || null,
          tx.issuerAddress,
          tx.signature,
          JSON.stringify(tx.payload || {}),
          tx.timestamp
        );
      });
    });

    writeTx(block);
  }

  _hydrateBlock(blockRow) {
    if (!blockRow) return null;
    const db = getDb();
    const txRows = db
      .prepare(
        `SELECT tx_hash, block_index, tx_order, tx_type, certificate_id,
                issuer_address, signature, payload_json, timestamp
         FROM transactions
         WHERE block_index = ?
         ORDER BY tx_order ASC`
      )
      .all(blockRow.block_index);

    const transactions = txRows.map((row) => ({
      txHash: row.tx_hash,
      blockIndex: row.block_index,
      txOrder: row.tx_order,
      txType: row.tx_type,
      certificateId: row.certificate_id,
      issuerAddress: row.issuer_address,
      signature: row.signature,
      payload: JSON.parse(row.payload_json),
      timestamp: row.timestamp,
    }));

    return new Block({
      index: blockRow.block_index,
      timestamp: blockRow.timestamp,
      transactions,
      previousHash: blockRow.previous_hash,
      difficulty: blockRow.difficulty,
      nonce: blockRow.nonce,
      merkleRoot: blockRow.merkle_root,
      validatorAddress: blockRow.validator_address,
      validatorSignature: blockRow.validator_signature,
      hash: blockRow.block_hash,
    });
  }

  getLatestBlock() {
    this.ensureGenesisBlock();
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM blocks ORDER BY block_index DESC LIMIT 1')
      .get();
    return this._hydrateBlock(row);
  }

  getAllBlocks() {
    this.ensureGenesisBlock();
    const db = getDb();
    const rows = db.prepare('SELECT * FROM blocks ORDER BY block_index ASC').all();
    return rows.map((r) => this._hydrateBlock(r));
  }

  getBlockByIndex(index) {
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM blocks WHERE block_index = ?')
      .get(Number(index));
    return this._hydrateBlock(row);
  }

  getTransactionByHash(txHash) {
    const db = getDb();
    const clean = String(txHash).trim().replace(/^0x/i, '');
    const row = db
      .prepare('SELECT * FROM transactions WHERE LOWER(tx_hash) = LOWER(?)')
      .get(clean);
    if (!row) return null;
    return {
      txHash: row.tx_hash,
      blockIndex: row.block_index,
      txOrder: row.tx_order,
      txType: row.tx_type,
      certificateId: row.certificate_id,
      issuerAddress: row.issuer_address,
      signature: row.signature,
      payload: JSON.parse(row.payload_json),
      timestamp: row.timestamp,
    };
  }

  getTransactionsForCertificate(certificateId) {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT * FROM transactions
         WHERE UPPER(certificate_id) = UPPER(?)
         ORDER BY block_index ASC, tx_order ASC`
      )
      .all(String(certificateId).trim());
    return rows.map((row) => ({
      txHash: row.tx_hash,
      blockIndex: row.block_index,
      txOrder: row.tx_order,
      txType: row.tx_type,
      certificateId: row.certificate_id,
      issuerAddress: row.issuer_address,
      signature: row.signature,
      payload: JSON.parse(row.payload_json),
      timestamp: row.timestamp,
    }));
  }

  createSignedTransaction({ txType, certificateId, payload, timestamp = null }) {
    const tx = {
      txType,
      timestamp: timestamp || new Date().toISOString(),
      issuerAddress: this.issuerAddress,
      certificateId: certificateId || null,
      payload: payload || {},
    };
    tx.txHash = computeTransactionHash(tx);
    tx.signature = signDigest(tx.txHash, this.privateKey).signature;
    return tx;
  }

  commitTransactions(txInputs) {
    if (!Array.isArray(txInputs) || txInputs.length === 0) {
      throw new Error('Cannot mine an empty transaction batch.');
    }

    const latest = this.getLatestBlock();
    const signedTxs = txInputs.map((tx) => {
      if (tx.txHash && tx.signature) return tx;
      return this.createSignedTransaction(tx);
    });

    const newBlock = new Block({
      index: latest.index + 1,
      timestamp: new Date().toISOString(),
      transactions: signedTxs,
      previousHash: latest.hash,
      difficulty: this.difficulty,
    });
    newBlock.mineAndSign(this.privateKey, this.issuerAddress);
    this._persistBlock(newBlock);
    return newBlock;
  }

  getMerkleProofForTransaction(txHash) {
    const tx = this.getTransactionByHash(txHash);
    if (!tx) return null;

    const block = this.getBlockByIndex(tx.blockIndex);
    if (!block) return null;

    const tree = block.getMerkleTree();
    const proof = tree.getProof(tx.txHash);
    const verified = MerkleTree.verifyProof(tx.txHash, proof, block.merkleRoot);

    return {
      txHash: tx.txHash,
      blockIndex: block.index,
      blockHash: block.hash,
      merkleRoot: block.merkleRoot,
      treeDepth: tree.getLayers().length,
      siblingsCount: proof ? proof.length : 0,
      proof: proof || [],
      layers: tree.getLayers(),
      verified,
    };
  }

  verifyCertificateOnChain(certificateId) {
    const txs = this.getTransactionsForCertificate(certificateId);
    const issueTx = txs.find((t) => t.txType === 'ISSUE_CERTIFICATE');
    if (!issueTx) {
      return { anchoredOnChain: false };
    }

    const docUpdateTxs = txs.filter((t) => t.txType === 'UPDATE_CERTIFICATE_DOC');
    const latestDocTx =
      docUpdateTxs.length > 0 ? docUpdateTxs[docUpdateTxs.length - 1] : issueTx;

    const revokeTx = txs.find((t) => t.txType === 'REVOKE_CERTIFICATE') || null;
    const issueBlock = this.getBlockByIndex(issueTx.blockIndex);
    const prevBlock =
      issueBlock.index > 0 ? this.getBlockByIndex(issueBlock.index - 1) : null;

    const expectedPrevHash = prevBlock ? prevBlock.hash : '0'.repeat(64);
    const blockAudit = Block.verifyBlock(issueBlock, expectedPrevHash);
    const merkleData = this.getMerkleProofForTransaction(issueTx.txHash);
    const txSignatureValid = verifySignature(
      issueTx.txHash,
      issueTx.signature,
      issueTx.issuerAddress
    );

    let revokeVerified = null;
    if (revokeTx) {
      const revBlock = this.getBlockByIndex(revokeTx.blockIndex);
      const revPrev = revBlock.index > 0 ? this.getBlockByIndex(revBlock.index - 1) : null;
      const revAudit = Block.verifyBlock(revBlock, revPrev ? revPrev.hash : '0'.repeat(64));
      revokeVerified = {
        txHash: revokeTx.txHash,
        blockIndex: revokeTx.blockIndex,
        timestamp: revokeTx.timestamp,
        reason: revokeTx.payload.reason,
        revokedBy: revokeTx.issuerAddress,
        signatureValid: verifySignature(
          revokeTx.txHash,
          revokeTx.signature,
          revokeTx.issuerAddress
        ),
        blockValid: revAudit.valid,
      };
    }

    return {
      anchoredOnChain: true,
      issueTx,
      latestDocumentHash: latestDocTx.payload.documentHash,
      issueBlock: {
        index: issueBlock.index,
        hash: issueBlock.hash,
        previousHash: issueBlock.previousHash,
        merkleRoot: issueBlock.merkleRoot,
        nonce: issueBlock.nonce,
        difficulty: issueBlock.difficulty,
        timestamp: issueBlock.timestamp,
        validatorAddress: issueBlock.validatorAddress,
      },
      checks: {
        transactionAnchored: true,
        blockIntegrityValid: blockAudit.valid,
        merkleInclusionValid: Boolean(merkleData && merkleData.verified),
        issuerSignatureValid: txSignatureValid,
        notRevoked: !revokeTx,
      },
      merkleProof: merkleData,
      revocation: revokeVerified,
    };
  }

  auditChain(blocksOverride = null) {
    const startMs = Date.now();
    const blocks = blocksOverride || this.getAllBlocks();
    const blockReports = [];
    let allValid = true;

    for (let i = 0; i < blocks.length; i++) {
      const blk = blocks[i];
      const expectedPrev = i === 0 ? '0'.repeat(64) : blocks[i - 1].hash;
      const verification = Block.verifyBlock(blk, expectedPrev);
      if (!verification.valid) {
        allValid = false;
      }
      blockReports.push({
        index: blk.index,
        timestamp: blk.timestamp,
        txCount: blk.transactions.length,
        hash: blk.hash,
        previousHash: blk.previousHash,
        expectedPreviousHash: expectedPrev,
        merkleRoot: blk.merkleRoot,
        recomputedMerkleRoot: verification.recomputedMerkleRoot,
        valid: verification.valid,
        issues: verification.issues,
      });
    }

    return {
      valid: allValid,
      totalBlocks: blocks.length,
      totalTransactions: blocks.reduce((acc, b) => acc + b.transactions.length, 0),
      authorityAddress: this.issuerAddress,
      auditedAt: new Date().toISOString(),
      durationMs: Date.now() - startMs,
      blocks: blockReports,
    };
  }
}

module.exports = new CertiChainLedger();
