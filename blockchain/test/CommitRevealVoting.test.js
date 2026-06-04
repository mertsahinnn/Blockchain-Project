const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  time,
  loadFixture,
} = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("CommitRevealVoting", function () {
  // ─── Yardımcı Fonksiyonlar ──────────────────────────────────────────

  /**
   * Commit hash'i oluşturur (sözleşmedeki keccak256 ile aynı).
   */
  function computeCommitment(candidateId, secret, voterAddress) {
    return ethers.solidityPackedKeccak256(
      ["uint256", "string", "address"],
      [candidateId, secret, voterAddress]
    );
  }

  // ─── Fixture ────────────────────────────────────────────────────────

  async function deployFixture() {
    const [admin, voter1, voter2, voter3, nonVoter] =
      await ethers.getSigners();

    const COMMIT_DURATION = 3600; // 1 saat
    const REVEAL_DURATION = 3600; // 1 saat

    const CommitRevealVoting = await ethers.getContractFactory(
      "CommitRevealVoting"
    );
    const voting = await CommitRevealVoting.deploy(
      "Gizli Test Secimi",
      COMMIT_DURATION,
      REVEAL_DURATION
    );
    await voting.waitForDeployment();

    // Adaylar ekle
    await voting.addCandidate("Aday X");
    await voting.addCandidate("Aday Y");
    // Aday listesini kilitle
    await voting.lockCandidates();

    // Seçmen kaydı
    await voting.registerVoter(voter1.address);
    await voting.registerVoter(voter2.address);
    await voting.registerVoter(voter3.address);

    return {
      voting,
      admin,
      voter1,
      voter2,
      voter3,
      nonVoter,
      COMMIT_DURATION,
      REVEAL_DURATION,
    };
  }

  // ─── Kurulum Testleri ───────────────────────────────────────────────

  describe("Kurulum ve Yönetici", function () {
    it("Admin doğru atanmalı", async function () {
      const { voting, admin } = await loadFixture(deployFixture);
      expect(await voting.admin()).to.equal(admin.address);
    });

    it("Seçim ismi doğru ayarlanmalı", async function () {
      const { voting } = await loadFixture(deployFixture);
      expect(await voting.electionName()).to.equal("Gizli Test Secimi");
    });

    it("Commit ve reveal süreleri doğru olmalı", async function () {
      const { voting } = await loadFixture(deployFixture);
      const start = await voting.startTime();
      const commitEnd = await voting.commitEndTime();
      const revealEnd = await voting.revealEndTime();

      expect(commitEnd - start).to.equal(3600n);
      expect(revealEnd - commitEnd).to.equal(3600n);
    });

    it("Admin olmayan kullanıcı aday ekleyememeli", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      await expect(
        voting.connect(voter1).addCandidate("Sahte")
      ).to.be.revertedWith("Yalnizca yonetici bu islemi yapabilir");
    });

    it("Aynı seçmen iki kez kaydedilemememeli", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      await expect(
        voting.registerVoter(voter1.address)
      ).to.be.revertedWith("Secmen zaten kayitli");
    });
  });

  // ─── Commit Aşaması Testleri ────────────────────────────────────────

  describe("Commit Aşaması", function () {
    it("Kayıtlı seçmen commit yapabilmeli", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      const commitment = computeCommitment(0, "gizliSifre1", voter1.address);
      await expect(voting.connect(voter1).commitVote(commitment))
        .to.emit(voting, "VoteCommitted")
        .withArgs(voter1.address, commitment);
    });

    it("Commit sonrası hasCommitted doğru olmalı", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      const commitment = computeCommitment(0, "sifre", voter1.address);
      await voting.connect(voter1).commitVote(commitment);
      expect(await voting.hasCommitted(voter1.address)).to.be.true;
    });

    it("Toplam commit sayısı doğru olmalı", async function () {
      const { voting, voter1, voter2 } = await loadFixture(deployFixture);
      await voting
        .connect(voter1)
        .commitVote(computeCommitment(0, "s1", voter1.address));
      await voting
        .connect(voter2)
        .commitVote(computeCommitment(1, "s2", voter2.address));
      expect(await voting.totalCommits()).to.equal(2n);
    });

    it("Kayıtlı olmayan adres commit yapamamalı", async function () {
      const { voting, nonVoter } = await loadFixture(deployFixture);
      const commitment = computeCommitment(0, "x", nonVoter.address);
      await expect(
        voting.connect(nonVoter).commitVote(commitment)
      ).to.be.revertedWith("Kayitli secmen degilsiniz");
    });

    it("Aynı seçmen iki kez commit yapamamalı", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      const c1 = computeCommitment(0, "s1", voter1.address);
      await voting.connect(voter1).commitVote(c1);
      const c2 = computeCommitment(1, "s2", voter1.address);
      await expect(
        voting.connect(voter1).commitVote(c2)
      ).to.be.revertedWith("Zaten taahut gonderdiniz");
    });

    it("Boş (sıfır) taahhüt reddedilmeli", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      await expect(
        voting.connect(voter1).commitVote(ethers.ZeroHash)
      ).to.be.revertedWith("Gecersiz taahut");
    });

    it("Commit süresi dolduktan sonra commit yapılamamalı", async function () {
      const { voting, voter1, COMMIT_DURATION } = await loadFixture(
        deployFixture
      );
      await time.increase(COMMIT_DURATION + 1);
      const commitment = computeCommitment(0, "late", voter1.address);
      await expect(
        voting.connect(voter1).commitVote(commitment)
      ).to.be.revertedWith("Commit suresi doldu");
    });
  });

  // ─── Reveal Aşaması Testleri ────────────────────────────────────────

  describe("Reveal Aşaması", function () {
    it("Doğru şifre ve aday ile reveal başarılı olmalı", async function () {
      const { voting, voter1, COMMIT_DURATION } = await loadFixture(
        deployFixture
      );
      const secret = "benimSifrem";
      const candidateId = 0;
      const commitment = computeCommitment(
        candidateId,
        secret,
        voter1.address
      );

      // Commit aşaması
      await voting.connect(voter1).commitVote(commitment);

      // Reveal aşamasına geç
      await time.increase(COMMIT_DURATION + 1);

      // Reveal
      await expect(
        voting.connect(voter1).revealVote(candidateId, secret)
      )
        .to.emit(voting, "VoteRevealed")
        .withArgs(voter1.address, candidateId);
    });

    it("Reveal sonrası aday oy sayısı artmalı", async function () {
      const { voting, voter1, COMMIT_DURATION } = await loadFixture(
        deployFixture
      );
      const secret = "test123";
      const commitment = computeCommitment(1, secret, voter1.address);

      await voting.connect(voter1).commitVote(commitment);
      await time.increase(COMMIT_DURATION + 1);
      await voting.connect(voter1).revealVote(1, secret);

      const results = await voting.getResults();
      expect(results[1].voteCount).to.equal(1n);
    });

    it("Yanlış şifre ile reveal reddedilmeli", async function () {
      const { voting, voter1, COMMIT_DURATION } = await loadFixture(
        deployFixture
      );
      const commitment = computeCommitment(0, "dogruSifre", voter1.address);
      await voting.connect(voter1).commitVote(commitment);
      await time.increase(COMMIT_DURATION + 1);

      await expect(
        voting.connect(voter1).revealVote(0, "yanlisSifre")
      ).to.be.revertedWith(
        "Taahut dogrulamasi basarisiz: yanlis aday veya sifre"
      );
    });

    it("Yanlış aday ID ile reveal reddedilmeli", async function () {
      const { voting, voter1, COMMIT_DURATION } = await loadFixture(
        deployFixture
      );
      const secret = "sifrem";
      const commitment = computeCommitment(0, secret, voter1.address);
      await voting.connect(voter1).commitVote(commitment);
      await time.increase(COMMIT_DURATION + 1);

      // Doğru şifre ama yanlış aday
      await expect(
        voting.connect(voter1).revealVote(1, secret)
      ).to.be.revertedWith(
        "Taahut dogrulamasi basarisiz: yanlis aday veya sifre"
      );
    });

    it("Geçersiz (var olmayan) aday ID ile reveal reddedilmeli", async function () {
      const { voting, voter1, COMMIT_DURATION } = await loadFixture(
        deployFixture
      );
      const secret = "abc";
      const commitment = computeCommitment(99, secret, voter1.address);
      await voting.connect(voter1).commitVote(commitment);
      await time.increase(COMMIT_DURATION + 1);

      await expect(
        voting.connect(voter1).revealVote(99, secret)
      ).to.be.revertedWith("Gecersiz aday ID");
    });

    it("Aynı seçmen iki kez reveal yapamamalı", async function () {
      const { voting, voter1, COMMIT_DURATION } = await loadFixture(
        deployFixture
      );
      const secret = "tekrar";
      const commitment = computeCommitment(0, secret, voter1.address);
      await voting.connect(voter1).commitVote(commitment);
      await time.increase(COMMIT_DURATION + 1);
      await voting.connect(voter1).revealVote(0, secret);

      await expect(
        voting.connect(voter1).revealVote(0, secret)
      ).to.be.revertedWith("Zaten oyunuzu acikladi");
    });

    it("Commit yapmadan reveal yapılamamalı", async function () {
      const { voting, voter1, COMMIT_DURATION } = await loadFixture(
        deployFixture
      );
      await time.increase(COMMIT_DURATION + 1);
      await expect(
        voting.connect(voter1).revealVote(0, "random")
      ).to.be.revertedWith("Oncelikle commit yapmaniz gerekiyor");
    });

    it("Commit aşamasında reveal yapılamamalı (zaman kontrolü)", async function () {
      const { voting, voter1 } = await loadFixture(deployFixture);
      const commitment = computeCommitment(0, "early", voter1.address);
      await voting.connect(voter1).commitVote(commitment);

      // Hâlâ commit aşamasında - reveal yapmaya çalış
      await expect(
        voting.connect(voter1).revealVote(0, "early")
      ).to.be.revertedWith("Reveal suresi henuz baslamadi");
    });

    it("Reveal süresi dolduktan sonra reveal yapılamamalı", async function () {
      const { voting, voter1, COMMIT_DURATION, REVEAL_DURATION } =
        await loadFixture(deployFixture);
      const secret = "gecKalan";
      const commitment = computeCommitment(0, secret, voter1.address);
      await voting.connect(voter1).commitVote(commitment);

      // Tüm süreyi aş
      await time.increase(COMMIT_DURATION + REVEAL_DURATION + 1);

      await expect(
        voting.connect(voter1).revealVote(0, secret)
      ).to.be.revertedWith("Reveal suresi doldu");
    });
  });

  // ─── Faz ve Sonuç Testleri ──────────────────────────────────────────

  describe("Faz ve Sonuçlar", function () {
    it("getCurrentPhase doğru faz döndürmeli", async function () {
      const { voting, COMMIT_DURATION, REVEAL_DURATION } = await loadFixture(
        deployFixture
      );

      // Faz 1: Commit aşaması
      expect(await voting.getCurrentPhase()).to.equal(1n);

      // Faz 2: Reveal aşaması
      await time.increase(COMMIT_DURATION + 1);
      expect(await voting.getCurrentPhase()).to.equal(2n);

      // Faz 3: Tamamlandı
      await time.increase(REVEAL_DURATION + 1);
      expect(await voting.getCurrentPhase()).to.equal(3n);
    });

    it("hasElectionEnded doğru değer döndürmeli", async function () {
      const { voting, COMMIT_DURATION, REVEAL_DURATION } = await loadFixture(
        deployFixture
      );

      expect(await voting.hasElectionEnded()).to.be.false;
      await time.increase(COMMIT_DURATION + REVEAL_DURATION + 1);
      expect(await voting.hasElectionEnded()).to.be.true;
    });

    it("Birden fazla seçmenin oyları doğru sayılmalı", async function () {
      const { voting, voter1, voter2, voter3, COMMIT_DURATION } =
        await loadFixture(deployFixture);

      // Her seçmen commit yapar
      const s1 = "secret1";
      const s2 = "secret2";
      const s3 = "secret3";

      await voting
        .connect(voter1)
        .commitVote(computeCommitment(0, s1, voter1.address));
      await voting
        .connect(voter2)
        .commitVote(computeCommitment(0, s2, voter2.address));
      await voting
        .connect(voter3)
        .commitVote(computeCommitment(1, s3, voter3.address));

      // Reveal aşamasına geç
      await time.increase(COMMIT_DURATION + 1);

      // Reveal
      await voting.connect(voter1).revealVote(0, s1);
      await voting.connect(voter2).revealVote(0, s2);
      await voting.connect(voter3).revealVote(1, s3);

      const results = await voting.getResults();
      expect(results[0].voteCount).to.equal(2n); // Aday X: 2 oy
      expect(results[1].voteCount).to.equal(1n); // Aday Y: 1 oy
      expect(await voting.totalReveals()).to.equal(3n);
    });

    it("Aday sayısı doğru olmalı", async function () {
      const { voting } = await loadFixture(deployFixture);
      expect(await voting.getCandidateCount()).to.equal(2n);
    });
  });

  // ─── Aday Kilitleme Testleri ────────────────────────────────────────────

  describe("Aday Kilitleme (lockCandidates)", function () {
    it("lockCandidates sonrası aday eklenememeli", async function () {
      const { voting } = await loadFixture(deployFixture);
      await expect(
        voting.addCandidate("Gec Kalan Aday")
      ).to.be.revertedWith("Adaylar kilitlendi, artik aday eklenemez");
    });

    it("lockCandidates CandidatesLocked event yayınlamalı", async function () {
      const [admin] = await ethers.getSigners();
      const CommitRevealVoting = await ethers.getContractFactory("CommitRevealVoting");
      const fresh = await CommitRevealVoting.deploy("Lock Test", 3600, 3600);
      await fresh.waitForDeployment();
      await fresh.addCandidate("Test Aday");
      await expect(fresh.lockCandidates()).to.emit(fresh, "CandidatesLocked");
    });
  });

  // ─── Toplu Seçmen Kaydı Testleri ──────────────────────────────────

  describe("Toplu Seçmen Kaydı (batchRegisterVoters)", function () {
    async function freshDeploy() {
      const [admin, v1, v2, v3, v4] = await ethers.getSigners();
      const CommitRevealVoting = await ethers.getContractFactory("CommitRevealVoting");
      const voting = await CommitRevealVoting.deploy("Batch CR Test", 3600, 3600);
      await voting.waitForDeployment();
      return { voting, admin, v1, v2, v3, v4 };
    }

    it("Toplu kayıt ile birden fazla seçmen kaydedilmeli", async function () {
      const { voting, v1, v2, v3 } = await loadFixture(freshDeploy);
      await voting.batchRegisterVoters([v1.address, v2.address, v3.address]);
      expect(await voting.isRegistered(v1.address)).to.be.true;
      expect(await voting.isRegistered(v2.address)).to.be.true;
      expect(await voting.isRegistered(v3.address)).to.be.true;
    });

    it("Toplu kayıt sonrası totalVoters doğru olmalı", async function () {
      const { voting, v1, v2 } = await loadFixture(freshDeploy);
      await voting.batchRegisterVoters([v1.address, v2.address]);
      expect(await voting.totalVoters()).to.equal(2n);
    });

    it("Toplu kayıt VotersBatchRegistered event yayınlamalı", async function () {
      const { voting, v1, v2 } = await loadFixture(freshDeploy);
      await expect(voting.batchRegisterVoters([v1.address, v2.address]))
        .to.emit(voting, "VotersBatchRegistered")
        .withArgs(2);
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
    it("getWinner commit-reveal sonrası doğru kazananı döndürmeli", async function () {
      const { voting, voter1, voter2, voter3, COMMIT_DURATION } =
        await loadFixture(deployFixture);

      const s1 = "secret1"; const s2 = "secret2"; const s3 = "secret3";
      await voting.connect(voter1).commitVote(computeCommitment(0, s1, voter1.address));
      await voting.connect(voter2).commitVote(computeCommitment(0, s2, voter2.address));
      await voting.connect(voter3).commitVote(computeCommitment(1, s3, voter3.address));

      await time.increase(COMMIT_DURATION + 1);
      await voting.connect(voter1).revealVote(0, s1);
      await voting.connect(voter2).revealVote(0, s2);
      await voting.connect(voter3).revealVote(1, s3);

      const [winnerId, winnerName, winnerVotes] = await voting.getWinner();
      expect(winnerId).to.equal(0n);
      expect(winnerName).to.equal("Aday X");
      expect(winnerVotes).to.equal(2n);
    });

    it("finalizeElection reveal süresi bitmeden çağrılamaz", async function () {
      const { voting } = await loadFixture(deployFixture);
      await expect(voting.finalizeElection()).to.be.revertedWith(
        "Reveal suresi henuz bitmedi"
      );
    });

    it("finalizeElection reveal sonrası ElectionFinalized event yayınlamalı", async function () {
      const { voting, voter1, COMMIT_DURATION, REVEAL_DURATION } =
        await loadFixture(deployFixture);

      const secret = "final";
      await voting.connect(voter1).commitVote(computeCommitment(1, secret, voter1.address));
      await time.increase(COMMIT_DURATION + 1);
      await voting.connect(voter1).revealVote(1, secret);
      await time.increase(REVEAL_DURATION + 1);

      await expect(voting.finalizeElection())
        .to.emit(voting, "ElectionFinalized")
        .withArgs(1n, "Aday Y", 1n);
    });
  });
});
