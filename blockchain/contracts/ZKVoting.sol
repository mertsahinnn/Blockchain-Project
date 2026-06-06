// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title IGroth16Verifier
 * @notice snarkjs tarafından otomatik üretilen Groth16 verifier arayüzü.
 *         Gerçek implementasyon `Groth16Verifier.sol` dosyasındadır.
 */
interface IGroth16Verifier {
    function verifyProof(
        uint[2] calldata pA,
        uint[2][2] calldata pB,
        uint[2] calldata pC,
        uint[3] calldata pubSignals
    ) external view returns (bool);
}

/**
 * @title ZKVoting
 * @notice Sıfır-Bilgi Kanıtı (Zero-Knowledge Proof) tabanlı anonim oylama sistemi.
 *
 * @dev Mimari (Semaphore / Tornado Cash ilham alınmıştır):
 *
 *  ┌─────────────────────────────────────────────────────────────────────┐
 *  │  Geleneksel Oylama          ZK-SNARK Oylama                        │
 *  │  ─────────────────          ─────────────────────────────────────   │
 *  │  Seçmen kimliği zincirde    Kimlik gizli, sadece nullifier zincirde │
 *  │  address → voted mapping    nullifierHash → used mapping            │
 *  │  Kimin ne oy verdiği belli  Kimin oy verdiği bilinmez               │
 *  │  Front-running mümkün       ZK proof = matematiği kandırılamaz      │
 *  └─────────────────────────────────────────────────────────────────────┘
 *
 * Oylama Akışı:
 *  1. Seçmen: secret = random BigInt üretir
 *  2. Seçmen: commitment = Poseidon(secret, 0) hesaplar
 *  3. Admin:  commitment'i on-chain Merkle ağacına ekler → merkleRoot güncellenir
 *  4. Seçmen: nullifierHash = Poseidon(secret, 1) hesaplar
 *  5. Seçmen: Merkle kanıt yolunu off-chain hesaplar
 *  6. Seçmen: snarkjs ile ZK kanıtı üretir (circuit: VoterEligibility.circom)
 *  7. Seçmen: voteWithProof(proof, [merkleRoot, nullifierHash, candidateId]) çağırır
 *  8. Sözleşme: Groth16Verifier.verifyProof() → kanıt geçerli mi?
 *  9. Sözleşme: nullifiers[nullifierHash] kullanılmış mı? → çift oy engeli
 * 10. Sözleşme: candidates[candidateId].voteCount++ → oy sayılır
 *
 * Public Signals dizisi: [merkleRoot, nullifierHash, candidateId]
 *  - pubSignals[0] = merkleRoot    (sözleşmedeki kökle eşleşmeli)
 *  - pubSignals[1] = nullifierHash (çift oy kontrolü)
 *  - pubSignals[2] = candidateId   (hangi adaya oy)
 *
 * Bu sözleşme Section 3.x (ZK-SNARK Extension) kapsamında implement edilmiştir.
 */
contract ZKVoting {

    // ─── Veri Yapıları ─────────────────────────────────────────────────────

    struct Candidate {
        uint256 id;
        string  name;
        uint256 voteCount;
    }

    // ─── Durum Değişkenleri ────────────────────────────────────────────────

    address public admin;
    string  public electionName;
    uint256 public startTime;
    uint256 public endTime;

    /**
     * @notice Groth16 kanıt doğrulayıcı — snarkjs tarafından üretilmiş sözleşme.
     *         Deploy sırasında verifier adresi immutable olarak kaydedilir.
     */
    IGroth16Verifier public immutable verifier;

    /**
     * @notice Poseidon Merkle ağacının kökü.
     *         Admin, her yeni seçmen eklendiğinde bu değeri günceller.
     *         Off-chain Merkle tree (snarkjs/circomlibjs) ile senkronize tutulur.
     */
    uint256 public merkleRoot;

    /**
     * @notice Kullanılmış nullifier'lar.
     *         nullifierHash = Poseidon(secret, 1)
     *         Bir kez kullanılırsa aynı secret ile tekrar oy kullanılamaz.
     *         (Çift oy engeli — kimlik açıklanmadan)
     */
    mapping(uint256 => bool) public nullifiers;

    /**
     * @notice On-chain kayıtlı commitment'lar.
     *         commitment = Poseidon(secret, 0)
     *         Admin tarafından seçmen kaydı sırasında eklenir.
     */
    mapping(uint256 => bool) public commitments;

    Candidate[] public candidates;

    uint256 public totalVotes;
    uint256 public totalCommitments;
    bool    public candidatesLocked;

    // ─── Olaylar ──────────────────────────────────────────────────────────

    event CandidateAdded(uint256 indexed id, string name);
    event CandidatesLocked();

    /// @notice Seçmen commitment'i (Poseidon hash) kaydedildi
    event VoterCommitmentAdded(uint256 indexed commitment);

    /// @notice Merkle kökü güncellendi (yeni seçmen eklendikten sonra)
    event MerkleRootUpdated(uint256 indexed newRoot);

    /// @notice Anonim oy kullanıldı — nullifier ile takip edilir, kimlik gizli
    event ZKVoteCasted(
        uint256 indexed nullifierHash,  // seçmeni takip eder, ama kimliği değil
        uint256 indexed candidateId
    );

    event ElectionFinalized(
        uint256 indexed winnerId,
        string  winnerName,
        uint256 winnerVotes
    );

    // ─── Değiştiriciler ────────────────────────────────────────────────────

    modifier onlyAdmin() {
        require(msg.sender == admin, "Yalnizca yonetici bu islemi yapabilir");
        _;
    }

    modifier onlyDuringVoting() {
        require(block.timestamp >= startTime, "Secim henuz baslamadi");
        require(block.timestamp <= endTime,   "Secim suresi doldu");
        _;
    }

    // ─── Constructor ───────────────────────────────────────────────────────

    /**
     * @param _name                 Seçimin adı
     * @param _durationInSeconds    Oylama süresi (saniye)
     * @param _verifierAddress      Groth16Verifier sözleşmesinin adresi
     * @param _initialMerkleRoot    Başlangıç Merkle kökü (boş ağaç kökü)
     *
     * @dev Boş Poseidon Merkle ağacının kökü (depth=10) için:
     *      Bu değer off-chain üretilip deploy script'ine verilir.
     *      Seçmen eklendikçe merkleRoot güncellenir.
     */
    constructor(
        string  memory _name,
        uint256        _durationInSeconds,
        address        _verifierAddress,
        uint256        _initialMerkleRoot
    ) {
        require(_durationInSeconds > 0,             "Sure sifirdan buyuk olmali");
        require(_verifierAddress != address(0),     "Gecersiz verifier adresi");

        admin        = msg.sender;
        electionName = _name;
        startTime    = block.timestamp;
        endTime      = block.timestamp + _durationInSeconds;
        verifier     = IGroth16Verifier(_verifierAddress);
        merkleRoot   = _initialMerkleRoot;
    }

    // ─── Yönetici Fonksiyonları ────────────────────────────────────────────

    /**
     * @notice Aday ekler. lockCandidates() sonrası çağrılamaz.
     */
    function addCandidate(string memory _name) external onlyAdmin {
        require(!candidatesLocked,        "Adaylar kilitlendi");
        require(bytes(_name).length > 0,  "Aday ismi bos olamaz");
        uint256 id = candidates.length;
        candidates.push(Candidate(id, _name, 0));
        emit CandidateAdded(id, _name);
    }

    /**
     * @notice Aday listesini kilitler.
     */
    function lockCandidates() external onlyAdmin {
        require(!candidatesLocked,          "Adaylar zaten kilitli");
        require(candidates.length > 0,      "En az bir aday gerekli");
        candidatesLocked = true;
        emit CandidatesLocked();
    }

    /**
     * @notice Seçmen commitment'ini (Poseidon(secret, 0)) on-chain kaydeder.
     *         Admin, seçmenin commitment'ini alır ve bu fonksiyonu çağırır.
     *         Seçmenin "secret"i admin ile paylaşılmaz — sadece commitment verilir.
     *
     * @param _commitment   Poseidon(secret, 0) — seçmen tarafından hesaplanır
     */
    function addVoterCommitment(uint256 _commitment) external onlyAdmin {
        require(_commitment != 0,               "Gecersiz commitment");
        require(!commitments[_commitment],       "Commitment zaten kayitli");
        commitments[_commitment] = true;
        totalCommitments++;
        emit VoterCommitmentAdded(_commitment);
    }

    /**
     * @notice Birden fazla commitment tek transaction'da ekler (gas optimizasyonu).
     * @param _commitments  Poseidon commitment dizisi
     */
    function batchAddCommitments(uint256[] calldata _commitments) external onlyAdmin {
        uint256 count = _commitments.length;
        require(count > 0, "En az bir commitment gerekli");
        for (uint256 i = 0; i < count; i++) {
            uint256 c = _commitments[i];
            require(c != 0, "Gecersiz commitment listede");
            if (!commitments[c]) {
                commitments[c] = true;
                totalCommitments++;
                emit VoterCommitmentAdded(c);
            }
        }
    }

    /**
     * @notice Yeni seçmen(ler) eklendikten sonra Merkle kökünü günceller.
     *         Admin, off-chain Merkle ağacını güncelleyip yeni kökü buraya yazar.
     *
     * @param _newRoot  Güncellenmiş Poseidon Merkle ağacının kökü
     *
     * @dev Güvenlik Notu: Admin yanlış bir kök girerse seçmenler oy kullanamaz.
     *      Merkle ağacı şeffaf şekilde off-chain hesaplanmalı ve doğrulanmalıdır.
     */
    function updateMerkleRoot(uint256 _newRoot) external onlyAdmin {
        require(_newRoot != 0, "Gecersiz Merkle koku");
        merkleRoot = _newRoot;
        emit MerkleRootUpdated(_newRoot);
    }

    // ─── Seçmen Fonksiyonları ──────────────────────────────────────────────

    /**
     * @notice ZK-SNARK kanıtı ile anonim oy kullanır.
     *
     * @param pA           Groth16 proof A noktası [2]
     * @param pB           Groth16 proof B noktası [2][2]
     * @param pC           Groth16 proof C noktası [2]
     * @param pubSignals   Açık sinyaller [merkleRoot, nullifierHash, candidateId]
     *
     * @dev pubSignals[0] = merkleRoot    — sözleşmedeki kökle eşleşmeli
     *      pubSignals[1] = nullifierHash — Poseidon(secret, 1), çift oy engeli
     *      pubSignals[2] = candidateId   — oy verilen adayın ID'si
     *
     * Gizlilik Garantisi:
     *  - msg.sender kimliği vote sonucuyla ilişkilendirilemez
     *  - Sadece nullifierHash zincire yazılır (secret değil)
     *  - Farklı seçmenler aynı nullifier üretemez (Poseidon pre-image resistance)
     */
    function voteWithProof(
        uint[2]    calldata pA,
        uint[2][2] calldata pB,
        uint[2]    calldata pC,
        uint[3]    calldata pubSignals
    ) external onlyDuringVoting {

        uint256 proofMerkleRoot   = pubSignals[0];
        uint256 nullifierHash     = pubSignals[1];
        uint256 candidateId       = pubSignals[2];

        // 1. Merkle kökü eşleşiyor mu?
        require(
            proofMerkleRoot == merkleRoot,
            "Yanlis Merkle koku: secmen listesi guncel degil"
        );

        // 2. Bu nullifier daha önce kullanılmış mı?
        require(
            !nullifiers[nullifierHash],
            "Bu nullifier zaten kullanildi: cift oy denemesi"
        );

        // 3. Geçerli aday mı?
        require(
            candidateId < candidates.length,
            "Gecersiz aday ID"
        );

        // 4. ZK kanıtı matematiksel olarak doğru mu?
        //    (Groth16Verifier — snarkjs tarafından üretilmiş)
        require(
            verifier.verifyProof(pA, pB, pC, pubSignals),
            "Gecersiz ZK kaniti: matematiksel dogrulama basarisiz"
        );

        // 5. Nullifier'ı kullanılmış olarak işaretle (çift oy engeli)
        nullifiers[nullifierHash] = true;

        // 6. Oyu say
        candidates[candidateId].voteCount++;
        totalVotes++;

        // Kimlik değil, nullifier emit edilir
        emit ZKVoteCasted(nullifierHash, candidateId);
    }

    // ─── Görüntüleme Fonksiyonları ─────────────────────────────────────────

    /**
     * @notice Tüm adayların sonuçlarını döndürür.
     */
    function getResults() external view returns (Candidate[] memory) {
        return candidates;
    }

    /**
     * @notice Toplam aday sayısı.
     */
    function getCandidateCount() external view returns (uint256) {
        return candidates.length;
    }

    /**
     * @notice Seçim bitti mi?
     */
    function hasElectionEnded() external view returns (bool) {
        return block.timestamp > endTime;
    }

    /**
     * @notice Bir nullifier kullanılmış mı? (Çift oy kontrolü — off-chain kullanım için)
     */
    function isNullifierUsed(uint256 _nullifierHash) external view returns (bool) {
        return nullifiers[_nullifierHash];
    }

    /**
     * @notice Kazananı döndürür. Seçim bitmeden çağrılırsa anlık lideri verir.
     */
    function getWinner()
        external
        view
        returns (
            uint256 winnerId,
            string  memory winnerName,
            uint256 winnerVotes
        )
    {
        require(candidates.length > 0, "Aday listesi bos");
        uint256 maxVotes  = 0;
        uint256 leaderId  = 0;
        for (uint256 i = 0; i < candidates.length; i++) {
            if (candidates[i].voteCount > maxVotes) {
                maxVotes = candidates[i].voteCount;
                leaderId = i;
            }
        }
        return (leaderId, candidates[leaderId].name, candidates[leaderId].voteCount);
    }

    /**
     * @notice Seçimi sonuçlandırır ve kazananı zincire kalıcı olarak kaydeder.
     *         ElectionFinalized event → değiştirilemez audit kaydı.
     */
    function finalizeElection() external onlyAdmin {
        require(block.timestamp > endTime, "Secim henuz bitmedi");
        require(candidates.length > 0,     "Aday listesi bos");

        uint256 maxVotes  = 0;
        uint256 leaderId  = 0;
        for (uint256 i = 0; i < candidates.length; i++) {
            if (candidates[i].voteCount > maxVotes) {
                maxVotes = candidates[i].voteCount;
                leaderId = i;
            }
        }
        emit ElectionFinalized(leaderId, candidates[leaderId].name, candidates[leaderId].voteCount);
    }
}
