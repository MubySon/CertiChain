// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title AcademicCertificateRegistry
 * @notice Decentralized Academic Credential Anchor, Batch Issuance & Revocation Registry
 * @dev Stores privacy-preserving cryptographic SHA-256 / Keccak-256 credential hashes and PDF document
 *      fingerprints on-chain, preventing forgery while preserving student PII confidentiality.
 */
contract AcademicCertificateRegistry {
    struct CertificateRecord {
        string certificateId;
        bytes32 credentialHash;
        bytes32 documentHash;
        bytes32 studentIdHash;
        address issuer;
        uint64 issuedAt;
        bool exists;
        bool isRevoked;
        uint64 revokedAt;
        string revocationReason;
    }

    address public owner;
    string public institutionName;

    mapping(address => bool) public authorizedIssuers;
    mapping(bytes32 => CertificateRecord) private recordsByIdHash;
    mapping(bytes32 => bytes32) private documentHashToIdHash;
    bytes32[] private allCertificateKeys;

    event IssuerStatusUpdated(address indexed issuer, bool authorized, uint256 timestamp);
    event CertificateIssued(
        bytes32 indexed certKey,
        string certificateId,
        bytes32 credentialHash,
        bytes32 documentHash,
        address indexed issuer,
        uint64 issuedAt
    );
    event CertificateRevoked(
        bytes32 indexed certKey,
        string certificateId,
        address indexed revokedBy,
        string reason,
        uint64 revokedAt
    );

    modifier onlyOwner() {
        require(msg.sender == owner, "CertiChain: caller is not contract owner");
        _;
    }

    modifier onlyAuthorizedIssuer() {
        require(authorizedIssuers[msg.sender], "CertiChain: caller is not an authorized registrar");
        _;
    }

    constructor(string memory _institutionName) {
        owner = msg.sender;
        institutionName = _institutionName;
        authorizedIssuers[msg.sender] = true;
        emit IssuerStatusUpdated(msg.sender, true, block.timestamp);
    }

    function setAuthorizedIssuer(address issuer, bool status) external onlyOwner {
        require(issuer != address(0), "CertiChain: invalid zero address");
        authorizedIssuers[issuer] = status;
        emit IssuerStatusUpdated(issuer, status, block.timestamp);
    }

    function issueCertificate(
        string calldata certificateId,
        bytes32 credentialHash,
        bytes32 documentHash,
        bytes32 studentIdHash
    ) external onlyAuthorizedIssuer {
        _issueSingle(certificateId, credentialHash, documentHash, studentIdHash);
    }

    function batchIssueCertificates(
        string[] calldata certificateIds,
        bytes32[] calldata credentialHashes,
        bytes32[] calldata documentHashes,
        bytes32[] calldata studentIdHashes
    ) external onlyAuthorizedIssuer {
        uint256 count = certificateIds.length;
        require(
            count > 0 &&
                count == credentialHashes.length &&
                count == documentHashes.length &&
                count == studentIdHashes.length,
            "CertiChain: mismatched batch array lengths"
        );
        for (uint256 i = 0; i < count; i++) {
            _issueSingle(
                certificateIds[i],
                credentialHashes[i],
                documentHashes[i],
                studentIdHashes[i]
            );
        }
    }

    function _issueSingle(
        string calldata certificateId,
        bytes32 credentialHash,
        bytes32 documentHash,
        bytes32 studentIdHash
    ) internal {
        require(bytes(certificateId).length > 0, "CertiChain: empty certificate ID");
        require(credentialHash != bytes32(0), "CertiChain: empty credential hash");
        require(documentHash != bytes32(0), "CertiChain: empty document hash");

        bytes32 certKey = keccak256(abi.encodePacked(certificateId));
        require(!recordsByIdHash[certKey].exists, "CertiChain: certificate ID already anchored");
        require(documentHashToIdHash[documentHash] == bytes32(0), "CertiChain: document hash already anchored");

        uint64 nowTs = uint64(block.timestamp);
        recordsByIdHash[certKey] = CertificateRecord({
            certificateId: certificateId,
            credentialHash: credentialHash,
            documentHash: documentHash,
            studentIdHash: studentIdHash,
            issuer: msg.sender,
            issuedAt: nowTs,
            exists: true,
            isRevoked: false,
            revokedAt: 0,
            revocationReason: ""
        });

        documentHashToIdHash[documentHash] = certKey;
        allCertificateKeys.push(certKey);

        emit CertificateIssued(certKey, certificateId, credentialHash, documentHash, msg.sender, nowTs);
    }

    function revokeCertificate(string calldata certificateId, string calldata reason)
        external
        onlyAuthorizedIssuer
    {
        bytes32 certKey = keccak256(abi.encodePacked(certificateId));
        CertificateRecord storage rec = recordsByIdHash[certKey];
        require(rec.exists, "CertiChain: certificate not found");
        require(!rec.isRevoked, "CertiChain: certificate already revoked");
        require(bytes(reason).length > 0, "CertiChain: revocation reason required");

        uint64 nowTs = uint64(block.timestamp);
        rec.isRevoked = true;
        rec.revokedAt = nowTs;
        rec.revocationReason = reason;

        emit CertificateRevoked(certKey, certificateId, msg.sender, reason, nowTs);
    }

    function verifyByCertificateId(string calldata certificateId)
        external
        view
        returns (
            bool exists,
            bool validAndActive,
            bytes32 credentialHash,
            bytes32 documentHash,
            address issuer,
            uint64 issuedAt,
            bool isRevoked,
            uint64 revokedAt,
            string memory revocationReason
        )
    {
        bytes32 certKey = keccak256(abi.encodePacked(certificateId));
        CertificateRecord storage rec = recordsByIdHash[certKey];
        return (
            rec.exists,
            rec.exists && !rec.isRevoked,
            rec.credentialHash,
            rec.documentHash,
            rec.issuer,
            rec.issuedAt,
            rec.isRevoked,
            rec.revokedAt,
            rec.revocationReason
        );
    }

    function verifyByDocumentHash(bytes32 documentHash)
        external
        view
        returns (
            bool exists,
            bool validAndActive,
            string memory certificateId,
            bytes32 credentialHash,
            address issuer,
            uint64 issuedAt,
            bool isRevoked,
            string memory revocationReason
        )
    {
        bytes32 certKey = documentHashToIdHash[documentHash];
        if (certKey == bytes32(0)) {
            return (false, false, "", bytes32(0), address(0), 0, false, "");
        }
        CertificateRecord storage rec = recordsByIdHash[certKey];
        return (
            rec.exists,
            rec.exists && !rec.isRevoked,
            rec.certificateId,
            rec.credentialHash,
            rec.issuer,
            rec.issuedAt,
            rec.isRevoked,
            rec.revocationReason
        );
    }

    function totalAnchoredCertificates() external view returns (uint256) {
        return allCertificateKeys.length;
    }
}
