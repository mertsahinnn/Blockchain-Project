const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  time,
  loadFixture,
} = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("DirectVoting", function () {
  // ─── Fixture ────────────────────────────────────────────────────────

  async function deployFixture() {
    const [admin, voter1, voter2, voter3, nonVoter] =
      await ethers.getSigners();

    const DURATION = 3600; // 1 saat
    const DirectVoting = await ethers.getContractFactory("DirectVoting");
    const voting = await DirectVoting.deploy("Test Secimi", DURATION);
    await voting.waitForDeployment();

    // Adaylar ekle
    await voting.addCandidate("Aday A");
    await voting.addCandidate("Aday B");
    await voting.addCandidate("Aday C");

    // Seçmen kaydı
    await voting.registerVoter(voter1.address);
    await voting.registerVoter(voter2.address);
    await voting.registerVoter(voter3.address);

    return { voting, admin, voter1, voter2, voter3, nonVoter, DURATION };
  }

  // ─── Kurulum & Yönetici Testleri ────────────────────────────────────

  describe("Kurulum ve Yönetici", function () {
    it("Admin doğru atanmalı", async function () {
      const { voting, admin } = await loadFixture(deployFixture);
      expect(await voting.admin()).to.equal(admin.address);
    });

    it("Seçim ismi doğru ayarlanmalı", async function () {
      const { voting } = await loadFixture(deployFixture);
      expect(await voting.electionName()).to.equal("Test Secimi");
    });

    it("Başlangıç ve bitiş süreleri doğru olmalı", async function () {
      const { voting } = await loadFixture(deployFixture);
      const start = await voting.startTime();
      const end = await voting.endTime();
      expect(end - start).to.equal(3600n);
    });

    it("Admin olmayan kullanıcı aday ekleyememeli", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      await expect(
        voting.connect(voter1).addCandidate("Sahte Aday")
      ).to.be.revertedWith("Yalnizca yonetici bu islemi yapabilir");
    });

    it("Admin olmayan kullanıcı seçmen kayıt edememeli", async function () {
      const { voting, voter1, nonVoter } = await loadFixture(deployFixture);
      await expect(
        voting.connect(voter1).registerVoter(nonVoter.address)
      ).to.be.revertedWith("Yalnizca yonetici bu islemi yapabilir");
    });

    it("Boş aday ismi reddedilmeli", async function () {
      const { voting } = await loadFixture(deployFixture);
      await expect(voting.addCandidate("")).to.be.revertedWith(
        "Aday ismi bos olamaz"
      );
    });

    it("Sıfır adresli seçmen kaydedilemememeli", async function () {
      const { voting } = await loadFixture(deployFixture);
      await expect(
        voting.registerVoter(ethers.ZeroAddress)
      ).to.be.revertedWith("Gecersiz adres");
    });

    it("Aynı seçmen iki kez kaydedilemememeli", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      await expect(
        voting.registerVoter(voter1.address)
      ).to.be.revertedWith("Secmen zaten kayitli");
    });
  });

  // ─── Seçmen Whitelist Testleri ──────────────────────────────────────

  describe("Seçmen Whitelist", function () {
    it("Kayıtlı seçmenler doğru şekilde işaretlenmeli", async function () {
      const { voting, voter1, nonVoter } = await loadFixture(deployFixture);
      expect(await voting.isRegistered(voter1.address)).to.be.true;
      expect(await voting.isRegistered(nonVoter.address)).to.be.false;
    });

    it("Toplam seçmen sayısı doğru olmalı", async function () {
      const { voting } = await loadFixture(deployFixture);
      expect(await voting.totalVoters()).to.equal(3n);
    });

    it("Seçmen kaydı event yayınlamalı", async function () {
      const { voting, nonVoter } = await loadFixture(deployFixture);
      await expect(voting.registerVoter(nonVoter.address))
        .to.emit(voting, "VoterRegistered")
        .withArgs(nonVoter.address);
    });
  });

  // ─── Oy Verme Testleri ─────────────────────────────────────────────

  describe("Oy Verme", function () {
    it("Kayıtlı seçmen geçerli adaya oy verebilmeli", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      await expect(voting.connect(voter1).vote(0))
        .to.emit(voting, "VoteCasted")
        .withArgs(voter1.address, 0);
    });

    it("Oy sonrası aday oy sayısı artmalı", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      await voting.connect(voter1).vote(1);
      const results = await voting.getResults();
      expect(results[1].voteCount).to.equal(1n);
    });

    it("Oy sonrası toplam oy sayısı artmalı", async function () {
      const { voting, voter1, voter2 } = await loadFixture(deployFixture);
      await voting.connect(voter1).vote(0);
      await voting.connect(voter2).vote(1);
      expect(await voting.totalVotes()).to.equal(2n);
    });

    it("Kayıtlı olmayan adres oy verememeli", async function () {
      const { voting, nonVoter } = await loadFixture(deployFixture);
      await expect(
        voting.connect(nonVoter).vote(0)
      ).to.be.revertedWith("Kayitli secmen degilsiniz");
    });

    it("Çift oy verme engellemeli (Double Voting)", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      await voting.connect(voter1).vote(0);
      await expect(
        voting.connect(voter1).vote(1)
      ).to.be.revertedWith("Zaten oy kullandiniz");
    });

    it("Geçersiz aday ID'sine oy verilememeli", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      await expect(
        voting.connect(voter1).vote(99)
      ).to.be.revertedWith("Gecersiz aday ID");
    });
  });

  // ─── Zaman Sınırı Testleri ─────────────────────────────────────────

  describe("Zaman Sınırları", function () {
    it("Seçim bittikten sonra oy verilememeli", async function () {
      const { voting, voter1, DURATION } = await loadFixture(deployFixture);
      // Zamanı seçim bitişinden sonraya ilerlet
      await time.increase(DURATION + 1);
      await expect(
        voting.connect(voter1).vote(0)
      ).to.be.revertedWith("Secim suresi doldu");
    });

    it("hasElectionEnded doğru değer döndürmeli", async function () {
      const { voting, DURATION } = await loadFixture(deployFixture);
      expect(await voting.hasElectionEnded()).to.be.false;
      await time.increase(DURATION + 1);
      expect(await voting.hasElectionEnded()).to.be.true;
    });
  });

  // ─── Sonuç Testleri ────────────────────────────────────────────────

  describe("Sonuçlar", function () {
    it("Aday sayısı doğru olmalı", async function () {
      const { voting } = await loadFixture(deployFixture);
      expect(await voting.getCandidateCount()).to.equal(3n);
    });

    it("Sonuçlar tüm oyları doğru yansıtmalı", async function () {
      const { voting, voter1, voter2, voter3 } = await loadFixture(
        deployFixture
      );
      await voting.connect(voter1).vote(0);
      await voting.connect(voter2).vote(0);
      await voting.connect(voter3).vote(2);

      const results = await voting.getResults();
      expect(results[0].voteCount).to.equal(2n);
      expect(results[1].voteCount).to.equal(0n);
      expect(results[2].voteCount).to.equal(1n);
    });
  });
});
