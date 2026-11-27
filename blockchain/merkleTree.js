const { sha256Hex } = require('./cryptoUtils');

/**
 * Binary SHA-256 Merkle Tree for anchoring single or batched academic certificate transactions.
 */
class MerkleTree {
  /**
   * @param {string[]} leafHashes Array of 64-char hex transaction hashes
   */
  constructor(leafHashes = []) {
    this.leaves = leafHashes.map((h) => String(h).replace(/^0x/i, '').toLowerCase());
    this.layers = [];
    this._buildTree();
  }

  static hashPair(leftHex, rightHex) {
    return sha256Hex(`${leftHex}:${rightHex}`);
  }

  _buildTree() {
    if (this.leaves.length === 0) {
      const emptyRoot = sha256Hex('CERTICHAIN_EMPTY_MERKLE_TREE');
      this.layers = [[emptyRoot]];
      return;
    }

    let currentLayer = [...this.leaves];
    this.layers = [currentLayer];

    while (currentLayer.length > 1) {
      const nextLayer = [];
      for (let i = 0; i < currentLayer.length; i += 2) {
        const left = currentLayer[i];
        const right = i + 1 < currentLayer.length ? currentLayer[i + 1] : currentLayer[i];
        nextLayer.push(MerkleTree.hashPair(left, right));
      }
      this.layers.push(nextLayer);
      currentLayer = nextLayer;
    }
  }

  getRoot() {
    return this.layers[this.layers.length - 1][0];
  }

  getLayers() {
    return this.layers;
  }

  /**
   * Generates a Merkle inclusion proof for a given leaf transaction hash.
   * Each step specifies `{ position: 'left' | 'right', hash }`.
   */
  getProof(targetLeafHash) {
    const cleanTarget = String(targetLeafHash).replace(/^0x/i, '').toLowerCase();
    let idx = this.leaves.indexOf(cleanTarget);
    if (idx === -1) return null;

    const proof = [];
    for (let level = 0; level < this.layers.length - 1; level++) {
      const layer = this.layers[level];
      const isRightNode = idx % 2 === 1;
      const siblingIndex = isRightNode ? idx - 1 : idx + 1;
      const siblingHash =
        siblingIndex < layer.length ? layer[siblingIndex] : layer[idx];

      proof.push({
        position: isRightNode ? 'left' : 'right',
        hash: siblingHash,
      });

      idx = Math.floor(idx / 2);
    }

    return proof;
  }

  /**
   * Cryptographically verifies a Merkle inclusion proof against an expected Merkle root.
   */
  static verifyProof(leafHash, proof, expectedRoot) {
    if (!leafHash || !Array.isArray(proof) || !expectedRoot) return false;
    let computed = String(leafHash).replace(/^0x/i, '').toLowerCase();
    const targetRoot = String(expectedRoot).replace(/^0x/i, '').toLowerCase();

    for (const step of proof) {
      if (!step || !step.hash || (step.position !== 'left' && step.position !== 'right')) {
        return false;
      }
      const sibling = String(step.hash).replace(/^0x/i, '').toLowerCase();
      computed =
        step.position === 'left'
          ? MerkleTree.hashPair(sibling, computed)
          : MerkleTree.hashPair(computed, sibling);
    }

    return computed === targetRoot;
  }
}

module.exports = MerkleTree;
