const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const config = require('../config');
const abi = require('../contracts/abi.json');

const soliditySourcePath = path.join(
  __dirname,
  '..',
  'contracts',
  'AcademicCertificateRegistry.sol'
);

class EvmBridge {
  isConfigured() {
    return Boolean(config.EVM.rpcUrl && config.EVM.contractAddress);
  }

  getContractArtifacts() {
    const sourceCode = fs.readFileSync(soliditySourcePath, 'utf8');
    return {
      contractName: 'AcademicCertificateRegistry',
      solidityVersion: '^0.8.20',
      license: 'MIT',
      configured: this.isConfigured(),
      rpcUrl: config.EVM.rpcUrl ? '(configured)' : null,
      contractAddress: config.EVM.contractAddress || null,
      issuerAddress: config.INSTITUTION.address,
      abi,
      sourceCode,
    };
  }

  _getContract(writeMode = false) {
    if (!this.isConfigured()) return null;
    const provider = new ethers.JsonRpcProvider(config.EVM.rpcUrl);
    if (!writeMode) {
      return new ethers.Contract(config.EVM.contractAddress, abi, provider);
    }
    const signer = new ethers.Wallet(config.INSTITUTION.privateKey, provider);
    return new ethers.Contract(config.EVM.contractAddress, abi, signer);
  }

  async anchorSingleIfConfigured({ certificateId, credentialHash, documentHash, matricNumber }) {
    if (!this.isConfigured()) return null;
    try {
      const contract = this._getContract(true);
      const credBytes32 = `0x${String(credentialHash).replace(/^0x/i, '')}`;
      const docBytes32 = `0x${String(documentHash).replace(/^0x/i, '')}`;
      const studentIdBytes32 = ethers.keccak256(ethers.toUtf8Bytes(String(matricNumber)));
      const tx = await contract.issueCertificate(
        certificateId,
        credBytes32,
        docBytes32,
        studentIdBytes32
      );
      const receipt = await tx.wait();
      return receipt.hash;
    } catch (err) {
      console.warn('[EVM Bridge] Optional EVM anchoring skipped:', err.message);
      return null;
    }
  }

  async revokeIfConfigured({ certificateId, reason }) {
    if (!this.isConfigured()) return null;
    try {
      const contract = this._getContract(true);
      const tx = await contract.revokeCertificate(certificateId, reason);
      const receipt = await tx.wait();
      return receipt.hash;
    } catch (err) {
      console.warn('[EVM Bridge] Optional EVM revocation skipped:', err.message);
      return null;
    }
  }
}

module.exports = new EvmBridge();
