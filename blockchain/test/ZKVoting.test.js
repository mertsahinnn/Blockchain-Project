/**
 * ZKVoting.test.js
 *
 * ZKVoting akıllı sözleşmesi için birim testleri.
 *
 * Test Stratejisi:
 *  - Gerçek ZK kanıtları üretmek test ortamında yavaş olduğundan,
 *    verifier'ı mock ederek tüm iş mantığı (business logic) test edilir.
 *  - ZK kanıt doğrulaması setup tamamlandıktan sonra integration testlerle yapılır.
 *
 * Testler:
 *  ✓ Deploy ve başlangıç durumu
 *  ✓ Aday yönetimi (ekleme, kilitleme)
 *  ✓ Commitment yönetimi (tekli + toplu)
 *  ✓ Merkle root güncelleme
 *  ✓ Geçerli ZK proof ile oy kullanma (mock verifier)
 *  ✓ Çift oy engeli (nullifier kontrolü)
 *  ✓ Geçersiz ZK proof reddi
 *  ✓ Yanlış Merkle root reddi
 *  ✓ Geçersiz aday ID reddi
 *  ✓ Seçim süresi dışı oy reddi
 *  ✓ Kazanan hesaplama
 *  ✓ Seçim sonlandırma (finalizeElection event)
 */

const { expect }  = require("chai");
const { ethers }  = require("hardhat");
const { time }    = require("@nomicfoundation/hardhat-network-helpers");

// ─── Mock Groth16 Verifier ─────────────────────────────────────────────────────
//
// Gerçek Groth16Verifier setup gerektirdiğinden test ortamında
// davranışı kontrol edilebilen mock bir verifier kullanılır.

const MockVerifierABI = [
  "function verifyProof(uint[2] pA, uint[2][2] pB, uint[2] pC, uint[3] pubSignals) external view returns (bool)"
];

// Mock verifier: her zaman true döner (geçerli senaryolar için)
const MOCK_VERIFIER_CODE_TRUE = `
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract MockVerifierTrue {
    function verifyProof(
        uint[2] calldata,
        uint[2][2] calldata,
        uint[2] calldata,
        uint[3] calldata
    ) external pure returns (bool) {
        return true;
    }
}
`;

// Mock verifier: her zaman false döner (geçersiz proof senaryosu için)
const MOCK_VERIFIER_CODE_FALSE = `
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract MockVerifierFalse {
    function verifyProof(
        uint[2] calldata,
        uint[2][2] calldata,
        uint[2] calldata,
        uint[3] calldata
    ) external pure returns (bool) {
        return false;
    }
}
`;

// ─── Sabitler ─────────────────────────────────────────────────────────────────

const ELECTION_DURATION = 3600; // 1 saat (saniye)
const MERKLE_ROOT_1     = 12345678901234567890n;
const MERKLE_ROOT_2     = 98765432109876543210n;
const COMMITMENT_1      = 111222333444555666777n;
const COMMITMENT_2      = 999888777666555444333n;
const NULLIFIER_1       = 100200300400500600700n;
const NULLIFIER_2       = 900800700600500400300n;

// Dummy proof (mock verifier her şeyi kabul eder)
const DUMMY_PA   = [0n, 0n];
const DUMMY_PB   = [[0n, 0n], [0n, 0n]];
const DUMMY_PC   = [0n, 0n];

// ─── Yardımcı: Inline contract deploy ────────────────────────────────────────

async function deployInlineContract(source, contractName) {
  // Hardhat'ta inline compile için önce temp dosya yazıyoruz
  // Basit çözüm: fixture contract kullan
  const factory = await ethers.getContractFactory(contractName);
  return factory.deploy();
}

// ─── Test Suite ───────────────────────────────────────────────────────────────

describe("ZKVoting", function () {
  let zkVoting;
  let mockVerifierTrue;
  let mockVerifierFalse;
  let admin, voter1, voter2, stranger;

  before(async function () {
    [admin, voter1, voter2, stranger] = await ethers.getSigners();

    // Mock verifier'ları deploy et
    const MockTrue  = await ethers.getContractFactory("MockVerifierTrue");
    const MockFalse = await ethers.getContractFactory("MockVerifierFalse");
    mockVerifierTrue  = await MockTrue.deploy();
    mockVerifierFalse = await MockFalse.deploy();
  });

  // Her testten önce taze ZKVoting deploy et
  beforeEach(async function () {
    const ZKVoting = await ethers.getContractFactory("ZKVoting");
    zkVoting = await ZKVoting.deploy(
      "Test Secimi",
      ELECTION_DURATION,
      await mockVerifierTrue.getAddress(),
      MERKLE_ROOT_1
    );
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 1. Deploy ve Başlangıç Durumu
  // ─────────────────────────────────────────────────────────────────────────
  describe("Deploy ve Başlangıç Durumu", function () {
    it("Admin doğru atanmış olmalı", async function () {
      expect(await zkVoting.admin()).to.equal(admin.address);
    });

    it("Seçim adı doğru olmalı", async function () {
      expect(await zkVoting.electionName()).to.equal("Test Secimi");
    });

    it("Başlangıç Merkle root doğru olmalı", async function () {
      expect(await zkVoting.merkleRoot()).to.equal(MERKLE_ROOT_1);
    });

    it("Başlangıçta aday olmamalı", async function () {
      expect(await zkVoting.getCandidateCount()).to.equal(0);
    });

    it("Başlangıçta toplam oy sıfır olmalı", async function () {
      expect(await zkVoting.totalVotes()).to.equal(0);
    });

    it("Seçim henüz bitmemiş olmalı", async function () {
      expect(await zkVoting.hasElectionEnded()).to.equal(false);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 2. Aday Yönetimi
  // ─────────────────────────────────────────────────────────────────────────
  describe("Aday Yönetimi", function () {
    it("Admin aday ekleyebilmeli", async function () {
      await expect(zkVoting.addCandidate("Aday A"))
        .to.emit(zkVoting, "CandidateAdded")
        .withArgs(0, "Aday A");
      expect(await zkVoting.getCandidateCount()).to.equal(1);
    });

    it("Admin olmayan aday ekleyememeli", async function () {
      await expect(
        zkVoting.connect(stranger).addCandidate("Aday B")
      ).to.be.revertedWith("Yalnizca yonetici bu islemi yapabilir");
    });

    it("Boş isimle aday eklenememeli", async function () {
      await expect(zkVoting.addCandidate("")).to.be.revertedWith("Aday ismi bos olamaz");
    });

    it("Aday listesi kilitlenebilmeli", async function () {
      await zkVoting.addCandidate("Aday A");
      await expect(zkVoting.lockCandidates())
        .to.emit(zkVoting, "CandidatesLocked");
    });

    it("Kilitlenmeden sonra aday eklenememeli", async function () {
      await zkVoting.addCandidate("Aday A");
      await zkVoting.lockCandidates();
      await expect(zkVoting.addCandidate("Aday B")).to.be.revertedWith("Adaylar kilitlendi");
    });

    it("Boş listeyken kilitlenemez", async function () {
      await expect(zkVoting.lockCandidates()).to.be.revertedWith("En az bir aday gerekli");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 3. Commitment Yönetimi
  // ─────────────────────────────────────────────────────────────────────────
  describe("Commitment Yönetimi", function () {
    it("Admin commitment ekleyebilmeli", async function () {
      await expect(zkVoting.addVoterCommitment(COMMITMENT_1))
        .to.emit(zkVoting, "VoterCommitmentAdded")
        .withArgs(COMMITMENT_1);
      expect(await zkVoting.commitments(COMMITMENT_1)).to.equal(true);
    });

    it("Aynı commitment iki kez eklenememeli", async function () {
      await zkVoting.addVoterCommitment(COMMITMENT_1);
      await expect(
        zkVoting.addVoterCommitment(COMMITMENT_1)
      ).to.be.revertedWith("Commitment zaten kayitli");
    });

    it("Sıfır commitment reddedilmeli", async function () {
      await expect(zkVoting.addVoterCommitment(0n)).to.be.revertedWith("Gecersiz commitment");
    });

    it("Toplu commitment eklenebilmeli", async function () {
      await zkVoting.batchAddCommitments([COMMITMENT_1, COMMITMENT_2]);
      expect(await zkVoting.commitments(COMMITMENT_1)).to.equal(true);
      expect(await zkVoting.commitments(COMMITMENT_2)).to.equal(true);
      expect(await zkVoting.totalCommitments()).to.equal(2);
    });

    it("Admin olmayan commitment ekleyememeli", async function () {
      await expect(
        zkVoting.connect(stranger).addVoterCommitment(COMMITMENT_1)
      ).to.be.revertedWith("Yalnizca yonetici bu islemi yapabilir");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 4. Merkle Root Güncelleme
  // ─────────────────────────────────────────────────────────────────────────
  describe("Merkle Root Güncelleme", function () {
    it("Admin Merkle root'u güncelleyebilmeli", async function () {
      await expect(zkVoting.updateMerkleRoot(MERKLE_ROOT_2))
        .to.emit(zkVoting, "MerkleRootUpdated")
        .withArgs(MERKLE_ROOT_2);
      expect(await zkVoting.merkleRoot()).to.equal(MERKLE_ROOT_2);
    });

    it("Admin olmayan Merkle root güncelleyememeli", async function () {
      await expect(
        zkVoting.connect(stranger).updateMerkleRoot(MERKLE_ROOT_2)
      ).to.be.revertedWith("Yalnizca yonetici bu islemi yapabilir");
    });

    it("Sıfır Merkle root reddedilmeli", async function () {
      await expect(zkVoting.updateMerkleRoot(0n)).to.be.revertedWith("Gecersiz Merkle koku");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 5. ZK Kanıt ile Oy Kullanma — Başarılı Senaryolar
  // ─────────────────────────────────────────────────────────────────────────
  describe("ZK Kanıt ile Oy Kullanma — Başarılı", function () {
    beforeEach(async function () {
      await zkVoting.addCandidate("Aday A");
      await zkVoting.addCandidate("Aday B");
      await zkVoting.lockCandidates();
    });

    it("Geçerli ZK kanıtı ile oy kullanılabilmeli", async function () {
      const pubSignals = [MERKLE_ROOT_1, NULLIFIER_1, 0n];
      await expect(
        zkVoting.connect(voter1).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pubSignals)
      )
        .to.emit(zkVoting, "ZKVoteCasted")
        .withArgs(NULLIFIER_1, 0n);
      expect(await zkVoting.totalVotes()).to.equal(1);
    });

    it("Farklı seçmenler farklı nullifier ile oy kullanabilmeli", async function () {
      const pub1 = [MERKLE_ROOT_1, NULLIFIER_1, 0n];
      const pub2 = [MERKLE_ROOT_1, NULLIFIER_2, 1n];
      await zkVoting.connect(voter1).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pub1);
      await zkVoting.connect(voter2).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pub2);
      expect(await zkVoting.totalVotes()).to.equal(2);

      const results = await zkVoting.getResults();
      expect(results[0].voteCount).to.equal(1);
      expect(results[1].voteCount).to.equal(1);
    });

    it("Oy verildikten sonra nullifier kullanılmış işaretlenmeli", async function () {
      const pubSignals = [MERKLE_ROOT_1, NULLIFIER_1, 0n];
      await zkVoting.connect(voter1).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pubSignals);
      expect(await zkVoting.isNullifierUsed(NULLIFIER_1)).to.equal(true);
    });

    it("Aynı adayın birden fazla oy alabilmesi", async function () {
      const pub1 = [MERKLE_ROOT_1, NULLIFIER_1, 0n];
      const pub2 = [MERKLE_ROOT_1, NULLIFIER_2, 0n];
      await zkVoting.connect(voter1).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pub1);
      await zkVoting.connect(voter2).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pub2);

      const results = await zkVoting.getResults();
      expect(results[0].voteCount).to.equal(2);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 6. ZK Kanıt ile Oy Kullanma — Hata Senaryoları
  // ─────────────────────────────────────────────────────────────────────────
  describe("ZK Kanıt ile Oy Kullanma — Hata Durumları", function () {
    beforeEach(async function () {
      await zkVoting.addCandidate("Aday A");
      await zkVoting.addCandidate("Aday B");
      await zkVoting.lockCandidates();
    });

    it("Çift oy (aynı nullifier) reddedilmeli", async function () {
      const pubSignals = [MERKLE_ROOT_1, NULLIFIER_1, 0n];
      await zkVoting.connect(voter1).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pubSignals);
      await expect(
        zkVoting.connect(voter2).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pubSignals)
      ).to.be.revertedWith("Bu nullifier zaten kullanildi: cift oy denemesi");
    });

    it("Yanlış Merkle root ile oy reddedilmeli", async function () {
      const pubSignals = [MERKLE_ROOT_2, NULLIFIER_1, 0n]; // Root yanlış
      await expect(
        zkVoting.connect(voter1).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pubSignals)
      ).to.be.revertedWith("Yanlis Merkle koku: secmen listesi guncel degil");
    });

    it("Geçersiz aday ID ile oy reddedilmeli", async function () {
      const pubSignals = [MERKLE_ROOT_1, NULLIFIER_1, 999n]; // ID yok
      await expect(
        zkVoting.connect(voter1).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pubSignals)
      ).to.be.revertedWith("Gecersiz aday ID");
    });

    it("Geçersiz ZK kanıtı reddedilmeli", async function () {
      // False verifier kullanan yeni ZKVoting deploy et
      const ZKVoting = await ethers.getContractFactory("ZKVoting");
      const zkVotingFalse = await ZKVoting.deploy(
        "Test",
        ELECTION_DURATION,
        await mockVerifierFalse.getAddress(),
        MERKLE_ROOT_1
      );
      await zkVotingFalse.addCandidate("Aday A");
      await zkVotingFalse.lockCandidates();

      const pubSignals = [MERKLE_ROOT_1, NULLIFIER_1, 0n];
      await expect(
        zkVotingFalse.connect(voter1).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pubSignals)
      ).to.be.revertedWith("Gecersiz ZK kaniti: matematiksel dogrulama basarisiz");
    });

    it("Seçim süresi dolunca oy kullanılamamalı", async function () {
      await time.increase(ELECTION_DURATION + 1);
      const pubSignals = [MERKLE_ROOT_1, NULLIFIER_1, 0n];
      await expect(
        zkVoting.connect(voter1).voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, pubSignals)
      ).to.be.revertedWith("Secim suresi doldu");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 7. Sonuçlar ve Kazanan
  // ─────────────────────────────────────────────────────────────────────────
  describe("Sonuçlar ve Kazanan", function () {
    beforeEach(async function () {
      await zkVoting.addCandidate("Aday A");
      await zkVoting.addCandidate("Aday B");
      await zkVoting.addCandidate("Aday C");
      await zkVoting.lockCandidates();
    });

    it("getWinner() kazananı doğru döndürmeli", async function () {
      // Aday B'ye 2 oy, diğerlerine 1'er oy
      await zkVoting.voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, [MERKLE_ROOT_1, NULLIFIER_1, 0n]);
      await zkVoting.voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, [MERKLE_ROOT_1, NULLIFIER_2, 1n]);
      await zkVoting.voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, [MERKLE_ROOT_1, 777n, 1n]);

      const [winnerId, winnerName, winnerVotes] = await zkVoting.getWinner();
      expect(winnerId).to.equal(1);
      expect(winnerName).to.equal("Aday B");
      expect(winnerVotes).to.equal(2);
    });

    it("finalizeElection() seçim bitince event yayınlamalı", async function () {
      await zkVoting.voteWithProof(DUMMY_PA, DUMMY_PB, DUMMY_PC, [MERKLE_ROOT_1, NULLIFIER_1, 2n]);
      await time.increase(ELECTION_DURATION + 1);

      await expect(zkVoting.finalizeElection())
        .to.emit(zkVoting, "ElectionFinalized")
        .withArgs(2, "Aday C", 1);
    });

    it("Seçim bitmeden finalizeElection() çağrılamaz", async function () {
      await expect(zkVoting.finalizeElection()).to.be.revertedWith("Secim henuz bitmedi");
    });
  });
});
