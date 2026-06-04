// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/**
 * @title MerkleVoting
 * @notice Merkle Tree tabanlı seçmen eligibility doğrulaması kullanan seçim sözleşmesi.
 *
 * @dev Geleneksel whitelist yaklaşımına (mapping tabanlı) karşı Merkle Tree yaklaşımı:
 *
 *  ┌─────────────────────────────────────────────────────────────┐
 *  │  Geleneksel Whitelist          Merkle Tree Yaklaşımı        │
 *  │  ─────────────────────         ───────────────────────────  │
 *  │  N seçmen için N tx            Sadece 1 tx (root saklama)   │
 *  │  Her adres on-chain            Sadece 32-byte root on-chain │
 *  │  Yüksek gas maliyeti           Sabit düşük gas maliyeti     │
 *  │  Adres listesi herkese açık    Adresler off-chain kalır     │
 *  └─────────────────────────────────────────────────────────────┘
 *
 * Nasıl çalışır:
 *  1. Admin, seçmen adreslerinden off-chain bir Merkle Tree oluşturur.
 *  2. Yalnızca Merkle root (bytes32) on-chain saklanır.
 *  3. Oy kullanırken seçmen kendi Merkle proof'unu gönderir.
 *  4. Sözleşme proof'u doğrular; geçerliyse oy kabul edilir.
 *
 * Bu tasarım; Section 3.6.2 (Merkle Tree-Based Eligibility Verification)
 * bölümünde açıklanan yaklaşımı tam olarak implement eder.
 */
contract MerkleVoting {
    // ─── Veri Yapıları ────────────────────────────────────────────────

    struct Candidate {
        uint256 id;
        string name;
        uint256 voteCount;
    }

    // ─── Durum Değişkenleri ───────────────────────────────────────────

    address public admin;
    string public electionName;
    uint256 public startTime;
    uint256 public endTime;

    /**
     * @notice Seçmen whitelist'inin Merkle kökü.
     *         Tüm yetkili seçmenlerin adreslerinden hesaplanır.
     *         Sadece bu 32-byte değer on-chain saklanır.
     */
    bytes32 public merkleRoot;

    Candidate[] public candidates;

    mapping(address => bool) public hasVoted;

    uint256 public totalVotes;
    bool public candidatesLocked;

    // ─── Olaylar (Events) ────────────────────────────────────────────

    event CandidatesLocked();
    event CandidateAdded(uint256 indexed id, string name);
    event VoteCasted(address indexed voter, uint256 indexed candidateId);
    event ElectionFinalized(uint256 indexed winnerId, string winnerName, uint256 winnerVotes);

    // ─── Değiştiriciler (Modifiers) ──────────────────────────────────

    modifier onlyAdmin() {
        require(msg.sender == admin, "Yalnizca yonetici bu islemi yapabilir");
        _;
    }

    modifier onlyDuringVoting() {
        require(block.timestamp >= startTime, "Secim henuz baslamadi");
        require(block.timestamp <= endTime, "Secim suresi doldu");
        _;
    }

    // ─── Constructor ─────────────────────────────────────────────────

    /**
     * @param _name               Seçimin adı / başlığı
     * @param _durationInSeconds  Oylama süresi (saniye)
     * @param _merkleRoot         Seçmen whitelist'inin Merkle kökü
     */
    constructor(
        string memory _name,
        uint256 _durationInSeconds,
        bytes32 _merkleRoot
    ) {
        require(_durationInSeconds > 0, "Sure sifirdan buyuk olmali");
        require(_merkleRoot != bytes32(0), "Gecersiz Merkle koku");

        admin = msg.sender;
        electionName = _name;
        startTime = block.timestamp;
        endTime = block.timestamp + _durationInSeconds;
        merkleRoot = _merkleRoot;
    }

    // ─── Yönetici Fonksiyonları ──────────────────────────────────────

    /**
     * @notice Yeni aday ekler. lockCandidates() çağrıldıktan sonra eklenemez.
     * @param _name Adayın ismi
     */
    function addCandidate(string memory _name) external onlyAdmin {
        require(!candidatesLocked, "Adaylar kilitlendi, artik aday eklenemez");
        require(bytes(_name).length > 0, "Aday ismi bos olamaz");
        uint256 candidateId = candidates.length;
        candidates.push(Candidate(candidateId, _name, 0));
        emit CandidateAdded(candidateId, _name);
    }

    /**
     * @notice Aday listesini kilitler. Seçim başlamadan önce admin çağırır.
     */
    function lockCandidates() external onlyAdmin {
        require(!candidatesLocked, "Adaylar zaten kilitli");
        require(candidates.length > 0, "Kilitleme icin en az bir aday gerekli");
        candidatesLocked = true;
        emit CandidatesLocked();
    }

    // ─── Seçmen Fonksiyonları ────────────────────────────────────────

    /**
     * @notice Merkle proof ile eligibility kanıtlayarak oy kullanır.
     *         registerVoter işlemi yoktur; seçmen eligibility'sini
     *         Merkle proof göndererek kanıtlar.
     *
     * @param _candidateId  Oy verilecek adayın ID numarası
     * @param _merkleProof  Seçmenin Merkle proof'u (off-chain hesaplanır)
     *
     * @dev Yaprak (leaf) hesaplaması: keccak256(keccak256(abi.encodePacked(msg.sender)))
     *      Double-hashing: OpenZeppelin StandardMerkleTree standardına uyum.
     */
    function vote(
        uint256 _candidateId,
        bytes32[] calldata _merkleProof
    ) external onlyDuringVoting {
        // Merkle proof doğrulama
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encodePacked(msg.sender))));
        require(
            MerkleProof.verify(_merkleProof, merkleRoot, leaf),
            "Gecersiz Merkle kaniti: secmen listesinde degilsiniz"
        );

        require(!hasVoted[msg.sender], "Zaten oy kullandiniz");
        require(_candidateId < candidates.length, "Gecersiz aday ID");

        hasVoted[msg.sender] = true;
        candidates[_candidateId].voteCount++;
        totalVotes++;

        emit VoteCasted(msg.sender, _candidateId);
    }

    // ─── Görüntüleme Fonksiyonları ───────────────────────────────────

    /**
     * @notice Tüm adayların bilgilerini ve oy sayılarını döndürür.
     */
    function getResults() external view returns (Candidate[] memory) {
        return candidates;
    }

    /**
     * @notice Toplam aday sayısını döndürür.
     */
    function getCandidateCount() external view returns (uint256) {
        return candidates.length;
    }

    /**
     * @notice Seçimin bitip bitmediğini kontrol eder.
     */
    function hasElectionEnded() external view returns (bool) {
        return block.timestamp > endTime;
    }

    /**
     * @notice Verilen adresin Merkle proof'unun geçerli olup olmadığını kontrol eder.
     *         Seçmenin eligibility'sini oy kullanmadan önce doğrulamak için kullanılabilir.
     * @param _voter      Kontrol edilecek seçmen adresi
     * @param _merkleProof Kontrol edilecek Merkle proof
     */
    function isEligible(
        address _voter,
        bytes32[] calldata _merkleProof
    ) external view returns (bool) {
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encodePacked(_voter))));
        return MerkleProof.verify(_merkleProof, merkleRoot, leaf);
    }

    /**
     * @notice En fazla oy alan adayı (kazananı) döndürür.
     *         Beraberlik durumunda en düşük ID'li aday kazanır.
     * @return winnerId   Kazanan adayın ID'si
     * @return winnerName Kazanan adayın ismi
     * @return winnerVotes Kazananın oy sayısı
     */
    function getWinner()
        external
        view
        returns (
            uint256 winnerId,
            string memory winnerName,
            uint256 winnerVotes
        )
    {
        require(candidates.length > 0, "Aday listesi bos");
        uint256 maxVotes = 0;
        uint256 leaderId = 0;
        for (uint256 i = 0; i < candidates.length; i++) {
            if (candidates[i].voteCount > maxVotes) {
                maxVotes = candidates[i].voteCount;
                leaderId = i;
            }
        }
        return (leaderId, candidates[leaderId].name, candidates[leaderId].voteCount);
    }

    /**
     * @notice Seçimi sonuçlandırarak kazananı zincire kaydeder.
     *         Seçim bittikten sonra admin tarafından çağrılır.
     *         ElectionFinalized event yayınlar → kalıcı audit kaydı.
     */
    function finalizeElection() external onlyAdmin {
        require(block.timestamp > endTime, "Secim henuz bitmedi");
        require(candidates.length > 0, "Aday listesi bos");

        uint256 maxVotes = 0;
        uint256 leaderId = 0;
        for (uint256 i = 0; i < candidates.length; i++) {
            if (candidates[i].voteCount > maxVotes) {
                maxVotes = candidates[i].voteCount;
                leaderId = i;
            }
        }
        emit ElectionFinalized(leaderId, candidates[leaderId].name, candidates[leaderId].voteCount);
    }
}
