// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title DirectVoting
 * @notice Doğrudan oy verme mekanizması ile çalışan seçim sözleşmesi.
 *         Seçmenler, aktif seçim süresince aday ID'si ile doğrudan oy kullanır.
 *
 * Geliştirmeler (v2):
 *  - addCandidate: Seçim başladıktan sonra aday eklenemez.
 *  - batchRegisterVoters: Tek transaction ile toplu seçmen kaydı (gas optimizasyonu).
 *  - getWinner: Kazananı on-chain hesaplar.
 *  - ElectionFinalized event: Seçim sonucu zincire kaydedilir.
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
    bool public candidatesLocked;

    Candidate[] public candidates;

    mapping(address => bool) public isRegistered;
    mapping(address => bool) public hasVoted;

    uint256 public totalVoters;
    uint256 public totalVotes;

    // ─── Olaylar (Events) ────────────────────────────────────────────

    event CandidatesLocked();
    event CandidateAdded(uint256 indexed id, string name);
    event VoterRegistered(address indexed voter);
    event VotersBatchRegistered(uint256 count);
    event VoteCasted(address indexed voter, uint256 indexed candidateId);
    event ElectionFinalized(uint256 indexed winnerId, string winnerName, uint256 winnerVotes);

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

    modifier onlyBeforeElection() {
        require(!candidatesLocked, "Adaylar kilitlendi, artik aday eklenemez");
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
        candidatesLocked = false;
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
     *         Bu çağrıdan sonra addCandidate devre dışı kalır.
     *         Rapordaki Section 2.3.1: "these parameters should not be changed arbitrarily"
     */
    function lockCandidates() external onlyAdmin {
        require(!candidatesLocked, "Adaylar zaten kilitli");
        require(candidates.length > 0, "Kilitleme icin en az bir aday gerekli");
        candidatesLocked = true;
        emit CandidatesLocked();
    }

    /**
     * @notice Tek bir seçmen adresini whitelist'e ekler.
     * @param _voter Kaydedilecek seçmen adresi
     */
    function registerVoter(address _voter) external onlyAdmin {
        require(_voter != address(0), "Gecersiz adres");
        require(!isRegistered[_voter], "Secmen zaten kayitli");
        isRegistered[_voter] = true;
        totalVoters++;
        emit VoterRegistered(_voter);
    }

    /**
     * @notice Birden fazla seçmeni tek bir transaction ile whitelist'e ekler.
     *         Gas optimizasyonu: N ayrı transaction yerine tek transaction.
     * @param _voters Kaydedilecek seçmen adresleri dizisi
     */
    function batchRegisterVoters(address[] calldata _voters) external onlyAdmin {
        uint256 count = _voters.length;
        require(count > 0, "En az bir adres gerekli");
        for (uint256 i = 0; i < count; i++) {
            address voter = _voters[i];
            require(voter != address(0), "Gecersiz adres listede");
            if (!isRegistered[voter]) {
                isRegistered[voter] = true;
                totalVoters++;
                emit VoterRegistered(voter);
            }
        }
        emit VotersBatchRegistered(count);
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

    /**
     * @notice En fazla oy alan adayı (kazananı) döndürür.
     *         Beraberlik durumunda en düşük ID'li aday kazanır.
     *         Seçim bitmeden de çağrılabilir (anlık lider).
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
