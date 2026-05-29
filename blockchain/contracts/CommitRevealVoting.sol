// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title CommitRevealVoting
 * @notice İki aşamalı (taahhüt + açıklama) gizlilik odaklı seçim sözleşmesi.
 *         Commit aşamasında seçmenler şifreli taahhüt gönderir,
 *         Reveal aşamasında taahhütlerini açarak oylarını saydırır.
 */
contract CommitRevealVoting {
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
    uint256 public commitEndTime;
    uint256 public revealEndTime;

    Candidate[] public candidates;

    mapping(address => bool) public isRegistered;
    mapping(address => bytes32) public commitments;
    mapping(address => bool) public hasCommitted;
    mapping(address => bool) public hasRevealed;

    uint256 public totalVoters;
    uint256 public totalCommits;
    uint256 public totalReveals;

    // ─── Olaylar (Events) ────────────────────────────────────────────

    event CandidateAdded(uint256 indexed id, string name);
    event VoterRegistered(address indexed voter);
    event VoteCommitted(address indexed voter, bytes32 commitment);
    event VoteRevealed(address indexed voter, uint256 indexed candidateId);

    // ─── Değiştiriciler (Modifiers) ──────────────────────────────────

    modifier onlyAdmin() {
        require(msg.sender == admin, "Yalnizca yonetici bu islemi yapabilir");
        _;
    }

    modifier onlyRegistered() {
        require(isRegistered[msg.sender], "Kayitli secmen degilsiniz");
        _;
    }

    modifier onlyDuringCommitPhase() {
        require(block.timestamp >= startTime, "Secim henuz baslamadi");
        require(block.timestamp <= commitEndTime, "Commit suresi doldu");
        _;
    }

    modifier onlyDuringRevealPhase() {
        require(block.timestamp > commitEndTime, "Reveal suresi henuz baslamadi");
        require(block.timestamp <= revealEndTime, "Reveal suresi doldu");
        _;
    }

    // ─── Constructor ─────────────────────────────────────────────────

    /**
     * @param _name Seçimin adı / başlığı
     * @param _commitDurationInSeconds Commit aşamasının süresi (saniye)
     * @param _revealDurationInSeconds Reveal aşamasının süresi (saniye)
     */
    constructor(
        string memory _name,
        uint256 _commitDurationInSeconds,
        uint256 _revealDurationInSeconds
    ) {
        require(_commitDurationInSeconds > 0, "Commit suresi sifirdan buyuk olmali");
        require(_revealDurationInSeconds > 0, "Reveal suresi sifirdan buyuk olmali");

        admin = msg.sender;
        electionName = _name;
        startTime = block.timestamp;
        commitEndTime = block.timestamp + _commitDurationInSeconds;
        revealEndTime = block.timestamp + _commitDurationInSeconds + _revealDurationInSeconds;
    }

    // ─── Yönetici Fonksiyonları ──────────────────────────────────────

    /**
     * @notice Yeni aday ekler.
     * @param _name Adayın ismi
     */
    function addCandidate(string memory _name) external onlyAdmin {
        require(bytes(_name).length > 0, "Aday ismi bos olamaz");
        uint256 candidateId = candidates.length;
        candidates.push(Candidate(candidateId, _name, 0));
        emit CandidateAdded(candidateId, _name);
    }

    /**
     * @notice Seçmen adresini whitelist'e ekler.
     * @param _voter Kaydedilecek seçmen adresi
     */
    function registerVoter(address _voter) external onlyAdmin {
        require(_voter != address(0), "Gecersiz adres");
        require(!isRegistered[_voter], "Secmen zaten kayitli");
        isRegistered[_voter] = true;
        totalVoters++;
        emit VoterRegistered(_voter);
    }

    // ─── Seçmen Fonksiyonları ────────────────────────────────────────

    /**
     * @notice Commit aşamasında şifreli oy taahhüdü gönderir.
     *         Taahhüt: keccak256(abi.encodePacked(candidateId, secret, msg.sender))
     * @param _commitment Oy taahhüdünün hash değeri
     */
    function commitVote(bytes32 _commitment) external onlyRegistered onlyDuringCommitPhase {
        require(!hasCommitted[msg.sender], "Zaten taahut gonderdiniz");
        require(_commitment != bytes32(0), "Gecersiz taahut");

        commitments[msg.sender] = _commitment;
        hasCommitted[msg.sender] = true;
        totalCommits++;

        emit VoteCommitted(msg.sender, _commitment);
    }

    /**
     * @notice Reveal aşamasında taahhüdü açar ve oyu sayar.
     * @param _candidateId Oy verilen adayın ID numarası
     * @param _secret Commit sırasında kullanılan gizli kelime
     */
    function revealVote(
        uint256 _candidateId,
        string memory _secret
    ) external onlyRegistered onlyDuringRevealPhase {
        require(hasCommitted[msg.sender], "Oncelikle commit yapmaniz gerekiyor");
        require(!hasRevealed[msg.sender], "Zaten oyunuzu acikladi");
        require(_candidateId < candidates.length, "Gecersiz aday ID");

        // Taahhüt doğrulama
        bytes32 computedHash = keccak256(
            abi.encodePacked(_candidateId, _secret, msg.sender)
        );
        require(
            computedHash == commitments[msg.sender],
            "Taahut dogrulamasi basarisiz: yanlis aday veya sifre"
        );

        hasRevealed[msg.sender] = true;
        candidates[_candidateId].voteCount++;
        totalReveals++;

        emit VoteRevealed(msg.sender, _candidateId);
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
     * @notice Mevcut seçim fazını döndürür.
     * @return 0 = başlamadı, 1 = commit aşaması, 2 = reveal aşaması, 3 = tamamlandı
     */
    function getCurrentPhase() external view returns (uint256) {
        if (block.timestamp < startTime) return 0;
        if (block.timestamp <= commitEndTime) return 1;
        if (block.timestamp <= revealEndTime) return 2;
        return 3;
    }

    /**
     * @notice Seçimin bitip bitmediğini kontrol eder.
     */
    function hasElectionEnded() external view returns (bool) {
        return block.timestamp > revealEndTime;
    }
}
