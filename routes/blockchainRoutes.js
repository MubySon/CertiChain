const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const ledger = require('../blockchain/ledger');

const router = express.Router();

// Ledger audit module restricted to University Registrar & Academic Secretary
router.use(requireAuth, requireRole('registrar', 'academic_secretary'));

router.get('/blocks', (_req, res) => {
  const blocks = ledger.getAllBlocks().map((b) => ({
    index: b.index,
    timestamp: b.timestamp,
    previousHash: b.previousHash,
    merkleRoot: b.merkleRoot,
    nonce: b.nonce,
    difficulty: b.difficulty,
    validatorAddress: b.validatorAddress,
    hash: b.hash,
    txCount: b.transactions.length,
    transactions: b.transactions.map((t) => ({
      txHash: t.txHash,
      txType: t.txType,
      certificateId: t.certificateId,
      timestamp: t.timestamp,
      issuerAddress: t.issuerAddress,
    })),
  }));

  res.json({
    height: blocks.length,
    blocks,
  });
});

router.get('/blocks/:index', (req, res) => {
  const block = ledger.getBlockByIndex(Number(req.params.index));
  if (!block) {
    return res.status(404).json({ error: 'Block not found.' });
  }
  const tree = block.getMerkleTree();
  return res.json({
    block: {
      index: block.index,
      timestamp: block.timestamp,
      previousHash: block.previousHash,
      merkleRoot: block.merkleRoot,
      nonce: block.nonce,
      difficulty: block.difficulty,
      validatorAddress: block.validatorAddress,
      validatorSignature: block.validatorSignature,
      hash: block.hash,
      merkleLayers: tree.getLayers(),
      transactions: block.transactions,
    },
  });
});

router.get('/audit', (_req, res) => {
  return res.json(ledger.auditChain());
});

module.exports = router;
