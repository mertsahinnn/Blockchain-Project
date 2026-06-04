const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  time,
  loadFixture,
} = require("@nomicfoundation/hardhat-toolbox/network-helpers");

/**
 * MerkleVoting Test Suite
 *
 * Bu test dosyası, OpenZeppelin StandardMerkleTree formatını kullanarak
 * Merkle proof tabanlı seçmen eligibility doğrulamasını test eder.
 *
 * Merkle tree oluşturma yaklaşımı:
 *   - Her leaf: keccak256(keccak256(abi.encodePacked(address)))
 *   - Bu, OpenZeppelin'in StandardMerkleTree standardıdır (double-hash).
 *   - Sözleşmedeki hesaplama ile birebir eşleşmesi gerekir.
 */
describe("MerkleVoting", function () {
  // ─── Yardımcı Fonksiyonlar ──────────────────────────────────────────

  /**
   * Bir adres için Merkle leaf hash'ini hesaplar.
   * Sözleşmedeki: keccak256(bytes.concat(keccak256(abi.encodePacked(msg.sender))))
   */
  function computeLeaf(address) {
    const innerHash = ethers.keccak256(
      ethers.solidityPacked(["address"], [address])
    );
    return ethers.keccak256(
      ethers.solidityPacked(["bytes32"], [innerHash])
    );
  }

  /**
   * Verilen yapraklar listesinden Merkle root ve her adres için proof hesaplar.
   * Basit binary Merkle tree implementasyonu (sıralı çiftler).
   *
   * @param {string[]} addresses - Seçmen adresleri
   * @returns {{ root: string, proofs: Map<string, string[]> }}
   */
  function buildMerkleTree(addresses) {
    // Leaf'leri hesapla
    const leaves = addresses.map((addr) => computeLeaf(addr));

    // Leaf'leri sırala (deterministik tree için)
    const sortedPairs = leaves.map((leaf, i) => ({ leaf, addr: addresses[i] }));
    sortedPairs.sort((a, b) => (a.leaf < b.leaf ? -1 : 1));
    const sortedLeaves = sortedPairs.map((p) => p.leaf);
    const sortedAddrs = sortedPairs.map((p) => p.addr);

    // Tree katmanlarını oluştur
    let layers = [sortedLeaves];
    let currentLayer = sortedLeaves;

    while (currentLayer.length > 1) {
      const nextLayer = [];
      for (let i = 0; i < currentLayer.length; i += 2) {
        if (i + 1 < currentLayer.length) {
          // İki node'u sıralı hash'le (küçük olan solda)
          const left = currentLayer[i];
          const right = currentLayer[i + 1];
          const [a, b] = left < right ? [left, right] : [right, left];
          nextLayer.push(
            ethers.keccak256(ethers.solidityPacked(["bytes32", "bytes32"], [a, b]))
          );
        } else {
          // Tek kalan node yukarı taşınır
          nextLayer.push(currentLayer[i]);
        }
      }
      layers.push(nextLayer);
      currentLayer = nextLayer;
    }

    const root = currentLayer[0];

    // Her adres için proof hesapla
    const proofs = new Map();
    for (let addrIdx = 0; addrIdx < sortedAddrs.length; addrIdx++) {
      const proof = [];
      let idx = addrIdx;
      for (let layerIdx = 0; layerIdx < layers.length - 1; layerIdx++) {
        const layer = layers[layerIdx];
        const siblingIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
        if (siblingIdx < layer.length) {
          proof.push(layer[siblingIdx]);
        }
        idx = Math.floor(idx / 2);
      }
      proofs.set(sortedAddrs[addrIdx], proof);
    }

    return { root, proofs, sortedAddrs };
  }

  // ─── Fixture ────────────────────────────────────────────────────────

  async function deployFixture() {
    const [admin, voter1, voter2, voter3, outsider] =
      await ethers.getSigners();

    const DURATION = 3600; // 1 saat

    // Merkle tree oluştur: voter1, voter2, voter3 kayıtlı; outsider değil
    const eligibleVoters = [voter1.address, voter2.address, voter3.address];
    const { root, proofs } = buildMerkleTree(eligibleVoters);

    const MerkleVoting = await ethers.getContractFactory("MerkleVoting");
    const voting = await MerkleVoting.deploy(
      "Merkle Test Secimi",
      DURATION,
      root
    );
    await voting.waitForDeployment();

    // Adaylar ekle
    await voting.addCandidate("Aday Alpha");
    await voting.addCandidate("Aday Beta");
    // Aday listesini kilitle
    await voting.lockCandidates();

    return {
      voting,
      admin,
      voter1,
      voter2,
      voter3,
      outsider,
      DURATION,
      merkleRoot: root,
      proofs,
    };
  }

  // ─── Kurulum Testleri ───────────────────────────────────────────────

  describe("Kurulum ve Yapılandırma", function () {
    it("Admin doğru atanmalı", async function () {
      const { voting, admin } = await loadFixture(deployFixture);
      expect(await voting.admin()).to.equal(admin.address);
    });

    it("Seçim ismi doğru ayarlanmalı", async function () {
      const { voting } = await loadFixture(deployFixture);
      expect(await voting.electionName()).to.equal("Merkle Test Secimi");
    });

    it("Merkle root doğru saklanmalı", async function () {
      const { voting, merkleRoot } = await loadFixture(deployFixture);
      expect(await voting.merkleRoot()).to.equal(merkleRoot);
    });

    it("Sözleşmede isRegistered mapping'i bulunmamalı (Merkle yapısı)", async function () {
      const { voting } = await loadFixture(deployFixture);
      // Merkle sözleşmesinde hasVoted mapping'i var ama isRegistered yok
      // Bu, Merkle yaklaşımının temel avantajıdır: whitelist on-chain saklanmaz
      expect(voting.isRegistered).to.be.undefined;
    });

    it("Geçersiz (sıfır) Merkle root ile deploy reddedilmeli", async function () {
      const MerkleVoting = await ethers.getContractFactory("MerkleVoting");
      await expect(
        MerkleVoting.deploy("Invalid", 3600, ethers.ZeroHash)
      ).to.be.revertedWith("Gecersiz Merkle koku");
    });
  });

  // ─── isEligible Testleri ────────────────────────────────────────────

  describe("Eligibility Doğrulama (isEligible)", function () {
    it("Kayıtlı seçmen için isEligible true döndürmeli", async function () {
      const { voting, voter1, proofs } = await loadFixture(deployFixture);
      const proof = proofs.get(voter1.address);
      expect(await voting.isEligible(voter1.address, proof)).to.be.true;
    });

    it("Kayıtlı olmayan adres için isEligible false döndürmeli", async function () {
      const { voting, outsider, voter1, proofs } = await loadFixture(deployFixture);
      // outsider, voter1'in proof'unu kullansa bile doğrulama başarısız olmalı
      const voter1Proof = proofs.get(voter1.address);
      expect(await voting.isEligible(outsider.address, voter1Proof)).to.be.false;
    });

    it("Boş proof ile kayıtlı olmayan adres false döndürmeli", async function () {
      const { voting, outsider } = await loadFixture(deployFixture);
      expect(await voting.isEligible(outsider.address, [])).to.be.false;
    });
  });

  // ─── Oy Verme Testleri ─────────────────────────────────────────────

  describe("Merkle Proof ile Oy Verme", function () {
    it("Geçerli Merkle proof ile kayıtlı seçmen oy kullanabilmeli", async function () {
      const { voting, voter1, proofs } = await loadFixture(deployFixture);
      const proof = proofs.get(voter1.address);
      await expect(voting.connect(voter1).vote(0, proof))
        .to.emit(voting, "VoteCasted")
        .withArgs(voter1.address, 0n);
    });

    it("Oy sonrası aday oy sayısı artmalı", async function () {
      const { voting, voter1, voter2, proofs } = await loadFixture(deployFixture);
      await voting.connect(voter1).vote(0, proofs.get(voter1.address));
      await voting.connect(voter2).vote(0, proofs.get(voter2.address));

      const results = await voting.getResults();
      expect(results[0].voteCount).to.equal(2n);
    });

    it("Geçersiz Merkle proof ile oy reddedilmeli", async function () {
      const { voting, voter1, outsider, proofs } = await loadFixture(deployFixture);
      // outsider, voter1'in proof'u ile oy kullanmaya çalışıyor
      const voter1Proof = proofs.get(voter1.address);
      await expect(
        voting.connect(outsider).vote(0, voter1Proof)
      ).to.be.revertedWith("Gecersiz Merkle kaniti: secmen listesinde degilsiniz");
    });

    it("Boş proof ile kayıtlı olmayan adres oy verememeli", async function () {
      const { voting, outsider } = await loadFixture(deployFixture);
      await expect(
        voting.connect(outsider).vote(0, [])
      ).to.be.revertedWith("Gecersiz Merkle kaniti: secmen listesinde degilsiniz");
    });

    it("Çift oy verme engellemeli (Double Voting)", async function () {
      const { voting, voter1, proofs } = await loadFixture(deployFixture);
      const proof = proofs.get(voter1.address);
      await voting.connect(voter1).vote(0, proof);
      await expect(
        voting.connect(voter1).vote(1, proof)
      ).to.be.revertedWith("Zaten oy kullandiniz");
    });

    it("Geçersiz aday ID'sine oy verilememeli", async function () {
      const { voting, voter1, proofs } = await loadFixture(deployFixture);
      const proof = proofs.get(voter1.address);
      await expect(
        voting.connect(voter1).vote(99, proof)
      ).to.be.revertedWith("Gecersiz aday ID");
    });

    it("Seçim bittikten sonra oy verilememeli", async function () {
      const { voting, voter1, proofs, DURATION } = await loadFixture(deployFixture);
      await time.increase(DURATION + 1);
      const proof = proofs.get(voter1.address);
      await expect(
        voting.connect(voter1).vote(0, proof)
      ).to.be.revertedWith("Secim suresi doldu");
    });
  });

  // ─── Aday Kilitleme Testleri ───────────────────────────────────────

  describe("Aday Kilitleme (lockCandidates)", function () {
    it("lockCandidates sonrası aday eklenememeli", async function () {
      const { voting } = await loadFixture(deployFixture);
      // candidatesLocked = true (fixture'da lockCandidates çağrıldı)
      await expect(
        voting.addCandidate("Gec Kalan Aday")
      ).to.be.revertedWith("Adaylar kilitlendi, artik aday eklenemez");
    });

    it("lockCandidates CandidatesLocked event yayınlamalı", async function () {
      const [admin] = await ethers.getSigners();
      const { ethers: hreEthers } = require("hardhat");
      const MerkleVoting = await hreEthers.getContractFactory("MerkleVoting");
      const root = ethers.keccak256(ethers.toUtf8Bytes("test"));
      const fresh = await MerkleVoting.deploy("Lock Test", 3600, root);
      await fresh.waitForDeployment();
      await fresh.addCandidate("Test Aday");
      await expect(fresh.lockCandidates()).to.emit(fresh, "CandidatesLocked");
    });
  });

  // ─── getWinner & finalizeElection Testleri ─────────────────────────

  describe("Kazanan Belirleme (getWinner & finalizeElection)", function () {
    it("getWinner doğru kazananı döndürmeli", async function () {
      const { voting, voter1, voter2, voter3, proofs } =
        await loadFixture(deployFixture);

      await voting.connect(voter1).vote(1, proofs.get(voter1.address));
      await voting.connect(voter2).vote(1, proofs.get(voter2.address));
      await voting.connect(voter3).vote(0, proofs.get(voter3.address));

      const [winnerId, winnerName, winnerVotes] = await voting.getWinner();
      expect(winnerId).to.equal(1n);
      expect(winnerName).to.equal("Aday Beta");
      expect(winnerVotes).to.equal(2n);
    });

    it("finalizeElection seçim bitmeden çağrılamaz", async function () {
      const { voting } = await loadFixture(deployFixture);
      await expect(voting.finalizeElection()).to.be.revertedWith(
        "Secim henuz bitmedi"
      );
    });

    it("finalizeElection ElectionFinalized event yayınlamalı", async function () {
      const { voting, voter1, voter2, proofs, DURATION } =
        await loadFixture(deployFixture);

      await voting.connect(voter1).vote(0, proofs.get(voter1.address));
      await voting.connect(voter2).vote(0, proofs.get(voter2.address));
      await time.increase(DURATION + 1);

      await expect(voting.finalizeElection())
        .to.emit(voting, "ElectionFinalized")
        .withArgs(0n, "Aday Alpha", 2n);
    });

    it("hasElectionEnded doğru değer döndürmeli", async function () {
      const { voting, DURATION } = await loadFixture(deployFixture);
      expect(await voting.hasElectionEnded()).to.be.false;
      await time.increase(DURATION + 1);
      expect(await voting.hasElectionEnded()).to.be.true;
    });
  });

  // ─── Gas Karşılaştırma Notları ──────────────────────────────────────

  describe("Merkle vs Whitelist Gas Karşılaştırması", function () {
    it("Sözleşmede registerVoter fonksiyonu olmamalı (gas optimizasyonu)", async function () {
      const { voting } = await loadFixture(deployFixture);
      // MerkleVoting'de registerVoter yok — on-chain voter kayıt işlemi gereksiz
      // Bu test, Merkle yaklaşımının temel gas avantajını belgelemek içindir
      expect(voting.registerVoter).to.be.undefined;
    });

    it("totalVotes doğru sayılmalı (on-chain tally)", async function () {
      const { voting, voter1, voter2, voter3, proofs } =
        await loadFixture(deployFixture);

      await voting.connect(voter1).vote(0, proofs.get(voter1.address));
      await voting.connect(voter2).vote(1, proofs.get(voter2.address));
      await voting.connect(voter3).vote(0, proofs.get(voter3.address));

      expect(await voting.totalVotes()).to.equal(3n);
    });
  });
});
