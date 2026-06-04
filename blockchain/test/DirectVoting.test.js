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
    // Aday listesini kilitle (lockCandidates)
    await voting.lockCandidates();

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
      // Fixture'da adaylar kilitli olduğu için fresh bir kontrat kullanıyoruz
      const DirectVoting = await ethers.getContractFactory("DirectVoting");
      const fresh = await DirectVoting.deploy("Bos Aday Test", 3600);
      await fresh.waitForDeployment();
      await expect(fresh.addCandidate("")).to.be.revertedWith(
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

  // ─── Aday Kilitleme Testleri ────────────────────────────────────────────

  describe("Aday Kilitleme (lockCandidates)", function () {
    it("lockCandidates öncesi aday eklenebilmeli", async function () {
      const { voting } = await loadFixture(deployFixture);
      // Fixture'da zaten 3 aday eklendi ve kilitlendi
      expect(await voting.getCandidateCount()).to.equal(3n);
    });

    it("lockCandidates sonrası aday eklenememeli", async function () {
      const { voting } = await loadFixture(deployFixture);
      // candidatesLocked = true (fixture'da lockCandidates çağrıldı)
      await expect(
        voting.addCandidate("Gec Kalan Aday")
      ).to.be.revertedWith("Adaylar kilitlendi, artik aday eklenemez");
    });

    it("Boş liste ile lockCandidates reddedilmeli", async function () {
      const [admin] = await ethers.getSigners();
      const DirectVoting = await ethers.getContractFactory("DirectVoting");
      const fresh = await DirectVoting.deploy("Lock Test", 3600);
      await fresh.waitForDeployment();
      await expect(fresh.lockCandidates()).to.be.revertedWith(
        "Kilitleme icin en az bir aday gerekli"
      );
    });

    it("lockCandidates CandidatesLocked event yayınlamalı", async function () {
      const [admin] = await ethers.getSigners();
      const DirectVoting = await ethers.getContractFactory("DirectVoting");
      const fresh = await DirectVoting.deploy("Lock Event Test", 3600);
      await fresh.waitForDeployment();
      await fresh.addCandidate("Test Aday");
      await expect(fresh.lockCandidates()).to.emit(fresh, "CandidatesLocked");
    });

    it("lockCandidates iki kez çağırılamaz", async function () {
      const { voting } = await loadFixture(deployFixture);
      await expect(voting.lockCandidates()).to.be.revertedWith(
        "Adaylar zaten kilitli"
      );
    });
  });

  // ─── Toplu Seçmen Kaydı Testleri ──────────────────────────────────

  describe("Toplu Seçmen Kaydı (batchRegisterVoters)", function () {
    async function freshDeploy() {
      const [admin, v1, v2, v3, v4, nonVoter] = await ethers.getSigners();
      const DirectVoting = await ethers.getContractFactory("DirectVoting");
      const voting = await DirectVoting.deploy("Batch Test Secimi", 3600);
      await voting.waitForDeployment();
      return { voting, admin, v1, v2, v3, v4, nonVoter };
    }

    it("Toplu kayıt ile birden fazla seçmen kaydedilmeli", async function () {
      const { voting, v1, v2, v3 } = await loadFixture(freshDeploy);
      await voting.batchRegisterVoters([v1.address, v2.address, v3.address]);
      expect(await voting.isRegistered(v1.address)).to.be.true;
      expect(await voting.isRegistered(v2.address)).to.be.true;
      expect(await voting.isRegistered(v3.address)).to.be.true;
    });

    it("Toplu kayıt sonrası totalVoters doğru olmalı", async function () {
      const { voting, v1, v2, v3, v4 } = await loadFixture(freshDeploy);
      await voting.batchRegisterVoters([v1.address, v2.address, v3.address, v4.address]);
      expect(await voting.totalVoters()).to.equal(4n);
    });

    it("Toplu kayıt VotersBatchRegistered event yayınlamalı", async function () {
      const { voting, v1, v2 } = await loadFixture(freshDeploy);
      await expect(voting.batchRegisterVoters([v1.address, v2.address]))
        .to.emit(voting, "VotersBatchRegistered")
        .withArgs(2);
    });

    it("Toplu kayıtta zaten kayıtlı adres atlanmalı (duplicate-safe)", async function () {
      const { voting, v1, v2 } = await loadFixture(freshDeploy);
      await voting.registerVoter(v1.address);
      // v1 zaten kayıtlı — tekrar sayılmamalı
      await voting.batchRegisterVoters([v1.address, v2.address]);
      expect(await voting.totalVoters()).to.equal(2n); // v1 + v2
    });

    it("Boş dizi ile toplu kayıt reddedilmeli", async function () {
      const { voting } = await loadFixture(freshDeploy);
      await expect(voting.batchRegisterVoters([])).to.be.revertedWith(
        "En az bir adres gerekli"
      );
    });

    it("Admin olmayan kullanıcı batchRegisterVoters çağıramamalı", async function () {
      const { voting, v1, v2 } = await loadFixture(freshDeploy);
      await expect(
        voting.connect(v1).batchRegisterVoters([v2.address])
      ).to.be.revertedWith("Yalnizca yonetici bu islemi yapabilir");
    });
  });

  // ─── getWinner & finalizeElection Testleri ─────────────────────────

  describe("Kazanan Belirleme (getWinner & finalizeElection)", function () {
    it("getWinner doğru kazananı döndürmeli", async function () {
      const { voting, voter1, voter2, voter3 } = await loadFixture(deployFixture);
      // Aday A: 2 oy, Aday B: 1 oy, Aday C: 0 oy
      await voting.connect(voter1).vote(0);
      await voting.connect(voter2).vote(0);
      await voting.connect(voter3).vote(1);

      const [winnerId, winnerName, winnerVotes] = await voting.getWinner();
      expect(winnerId).to.equal(0n);
      expect(winnerName).to.equal("Aday A");
      expect(winnerVotes).to.equal(2n);
    });

    it("Beraberlikte düşük ID'li aday kazanmalı", async function () {
      const { voting, voter1, voter2 } = await loadFixture(deployFixture);
      // Aday A: 1 oy, Aday B: 1 oy → Aday A (ID=0) kazanır
      await voting.connect(voter1).vote(0);
      await voting.connect(voter2).vote(1);

      const [winnerId, , winnerVotes] = await voting.getWinner();
      expect(winnerId).to.equal(0n);
      expect(winnerVotes).to.equal(1n);
    });

    it("Hiç oy yokken getWinner 0 oy ile ilk adayı döndürmeli", async function () {
      const { voting } = await loadFixture(deployFixture);
      const [winnerId, , winnerVotes] = await voting.getWinner();
      expect(winnerId).to.equal(0n);
      expect(winnerVotes).to.equal(0n);
    });

    it("finalizeElection seçim bitmeden çağrılamaz", async function () {
      const { voting } = await loadFixture(deployFixture);
      await expect(voting.finalizeElection()).to.be.revertedWith(
        "Secim henuz bitmedi"
      );
    });

    it("finalizeElection seçim bitince ElectionFinalized event yayınlamalı", async function () {
      const { voting, voter1, voter2, voter3, DURATION } =
        await loadFixture(deployFixture);
      await voting.connect(voter1).vote(2); // Aday C: 1 oy
      await voting.connect(voter2).vote(2); // Aday C: 2 oy
      await voting.connect(voter3).vote(0); // Aday A: 1 oy

      await time.increase(DURATION + 1);

      await expect(voting.finalizeElection())
        .to.emit(voting, "ElectionFinalized")
        .withArgs(2n, "Aday C", 2n);
    });

    it("finalizeElection admin olmayan kullanıcı çağıramamalı", async function () {
      const { voting, voter1, DURATION } = await loadFixture(deployFixture);
      await time.increase(DURATION + 1);
      await expect(
        voting.connect(voter1).finalizeElection()
      ).to.be.revertedWith("Yalnizca yonetici bu islemi yapabilir");
    });
  });
});
