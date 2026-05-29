// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title DirectVoting
 * @notice Doğrudan oy verme mekanizması ile çalışan seçim sözleşmesi.
 *         Seçmenler, aktif seçim süresince aday ID'si ile doğrudan oy kullanır.
 */
contract DirectVoting {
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

    Candidate[] public candidates;

    mapping(address => bool) public isRegistered;
    mapping(address => bool) public hasVoted;

    uint256 public totalVoters;
    uint256 public totalVotes;

    // ─── Olaylar (Events) ────────────────────────────────────────────

    event CandidateAdded(uint256 indexed id, string name);
    event VoterRegistered(address indexed voter);
    event VoteCasted(address indexed voter, uint256 indexed candidateId);

    // ─── Değiştiriciler (Modifiers) ──────────────────────────────────

    modifier onlyAdmin() {
        require(msg.sender == admin, "Yalnizca yonetici bu islemi yapabilir");
        _;
    }

    modifier onlyRegistered() {
        require(isRegistered[msg.sender], "Kayitli secmen degilsiniz");
        _;
    }

    modifier onlyDuringVoting() {
        require(block.timestamp >= startTime, "Secim henuz baslamadi");
        require(block.timestamp <= endTime, "Secim suresi doldu");
        _;
    }

    // ─── Constructor ─────────────────────────────────────────────────

    /**
     * @param _name Seçimin adı / başlığı
     * @param _durationInSeconds Oylama süresi (saniye cinsinden)
     */
    constructor(string memory _name, uint256 _durationInSeconds) {
        require(_durationInSeconds > 0, "Sure sifirdan buyuk olmali");
        admin = msg.sender;
        electionName = _name;
        startTime = block.timestamp;
        endTime = block.timestamp + _durationInSeconds;
    }

    // ─── Yönetici Fonksiyonları ──────────────────────────────────────

    /**
     * @notice Seçim başlamadan önce veya sırasında yeni aday ekler.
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
     * @notice Kayıtlı seçmenin oy kullanması.
     * @param _candidateId Oy verilecek adayın ID numarası
     */
    function vote(uint256 _candidateId) external onlyRegistered onlyDuringVoting {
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
}
