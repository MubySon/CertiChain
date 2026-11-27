/**
 * EVM Smart Contract Deployment Helper for Hardhat / Ganache / Sepolia
 * Usage:
 *   1. Compile contracts/AcademicCertificateRegistry.sol with Hardhat, Foundry, or Remix
 *   2. Set EVM_RPC_URL and ISSUER_PRIVATE_KEY in .env
 *   3. Place compiled bytecode in contracts/bytecode.txt (or deploy via Remix / Hardhat)
 *   4. Run: npm run deploy:evm
 */
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const config = require('../config');
const abi = require('../contracts/abi.json');

(async () => {
  if (!config.EVM.rpcUrl) {
    console.log(
      '[CertiChain] Note: CertiChain runs out-of-the-box using its built-in Persistent Cryptographic Merkle + ECDSA Ledger.'
    );
    console.log(
      'To optionally mirror transactions to an external EVM node (Hardhat/Ganache/Sepolia), set EVM_RPC_URL in .env.'
    );
    process.exit(0);
  }

  const bytecodePath = path.join(__dirname, '..', 'contracts', 'bytecode.txt');
  if (!fs.existsSync(bytecodePath)) {
    console.error(
      'Missing contracts/bytecode.txt. Compile AcademicCertificateRegistry.sol with solc/Hardhat and save hex bytecode to contracts/bytecode.txt.'
    );
    process.exit(1);
  }

  const bytecode = fs.readFileSync(bytecodePath, 'utf8').trim();
  const provider = new ethers.JsonRpcProvider(config.EVM.rpcUrl);
  const wallet = new ethers.Wallet(config.INSTITUTION.privateKey, provider);
  console.log(`Deploying AcademicCertificateRegistry from ${wallet.address}...`);

  const factory = new ethers.ContractFactory(abi, bytecode, wallet);
  const contract = await factory.deploy(config.INSTITUTION.name);
  await contract.waitForDeployment();
  const address = await contract.getAddress();

  console.log(`Deployed AcademicCertificateRegistry at: ${address}`);
  console.log(`Add to .env: EVM_CONTRACT_ADDRESS=${address}`);
})();
