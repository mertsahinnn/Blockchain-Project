const hre = require("hardhat");
const { ethers } = hre;
const fs = require("fs");
const path = require("path");

/**
 * Dört seçim sözleşmesini örnek verilerle deploy eder.
 *  1. DirectVoting      — Doğrudan oy verme (batchRegisterVoters kullanır)
 *  2. CommitRevealVoting — Gizli oy verme (batchRegisterVoters kullanır)
 *  3. MerkleVoting      — Merkle Tree eligibility (registerVoter yok!)
 *  4. ZKVoting          — ZK-SNARK anonim oylama (Groth16 verifier)
 *
 * Deploy sonrası sözleşme adresleri ve ABI dosyaları frontend'e kopyalanır.
 */

// ─── Merkle Tree Yardımcı Fonksiyonları ─────────────────────────────────────

/**
 * OpenZeppelin StandardMerkleTree formatında leaf hash hesaplar.
 * keccak256(keccak256(abi.encodePacked(address)))
 */
function computeLeaf(address) {
  const innerHash = ethers.keccak256(
    ethers.solidityPacked(["address"], [address])
  );
  return ethers.keccak256(ethers.solidityPacked(["bytes32"], [innerHash]));
}

/**
 * Verilen adres listesinden Merkle root hesaplar.
 * @param {string[]} addresses Seçmen adresleri
 * @returns {string} Merkle root (bytes32)
 */
function buildMerkleRoot(addresses) {
  if (addresses.length === 0) throw new Error("Adres listesi boş olamaz");

  const leaves = addresses.map(computeLeaf);
  leaves.sort(); // Deterministik tree için sırala

  let layer = leaves;
  while (layer.length > 1) {
    const nextLayer = [];
    for (let i = 0; i < layer.length; i += 2) {
      if (i + 1 < layer.length) {
        const [a, b] = layer[i] < layer[i + 1]
          ? [layer[i], layer[i + 1]]
          : [layer[i + 1], layer[i]];
        nextLayer.push(
          ethers.keccak256(ethers.solidityPacked(["bytes32", "bytes32"], [a, b]))
        );
      } else {
        nextLayer.push(layer[i]);
      }
    }
    layer = nextLayer;
  }
  return layer[0];
}

// ─── Ana Deploy Fonksiyonu ───────────────────────────────────────────────────

async function main() {
  const [admin, voter1, voter2, voter3] = await ethers.getSigners();

  console.log("═══════════════════════════════════════════════════════════");
  console.log("  BlockVote — Sözleşme Deploy İşlemi (v2)");
  console.log("═══════════════════════════════════════════════════════════");
  console.log(`  Admin adresi: ${admin.address}`);
  console.log("");

  const voterAddresses = [voter1.address, voter2.address, voter3.address];

  // ─── 1. DirectVoting Deploy ──────────────────────────────────────────

  console.log("📦 [1/3] DirectVoting sözleşmesi deploy ediliyor...");

  const DirectVoting = await ethers.getContractFactory("DirectVoting");
  const directVoting = await DirectVoting.deploy(
    "Universite Ogrenci Temsilcisi Secimi",
    3600
  );
  await directVoting.waitForDeployment();

  const directAddress = await directVoting.getAddress();
  console.log(`  ✅ DirectVoting deploy edildi: ${directAddress}`);

  // Örnek adaylar ekle
  let tx;
  tx = await directVoting.addCandidate("Ahmet Yilmaz"); await tx.wait();
  tx = await directVoting.addCandidate("Elif Demir");   await tx.wait();
  tx = await directVoting.addCandidate("Can Kaya");     await tx.wait();
  console.log("  📋 3 örnek aday eklendi.");

  // Toplu seçmen kaydı (batchRegisterVoters — gas optimizasyonu)
  tx = await directVoting.batchRegisterVoters(voterAddresses);
  await tx.wait();
  console.log(`  👥 3 seçmen batchRegisterVoters ile tek tx'de kaydedildi.`);
  console.log("");

  // ─── 2. CommitRevealVoting Deploy ─────────────────────────────────────

  console.log("📦 [2/3] CommitRevealVoting sözleşmesi deploy ediliyor...");

  const CommitRevealVoting = await ethers.getContractFactory("CommitRevealVoting");
  const commitRevealVoting = await CommitRevealVoting.deploy(
    "Gizli Oylama - Kulup Baskani Secimi",
    1800,
    1800
  );
  await commitRevealVoting.waitForDeployment();

  const commitRevealAddress = await commitRevealVoting.getAddress();
  console.log(`  ✅ CommitRevealVoting deploy edildi: ${commitRevealAddress}`);

  tx = await commitRevealVoting.addCandidate("Zeynep Aksoy"); await tx.wait();
  tx = await commitRevealVoting.addCandidate("Burak Celik");  await tx.wait();
  console.log("  📋 2 örnek aday eklendi.");

  tx = await commitRevealVoting.batchRegisterVoters(voterAddresses);
  await tx.wait();
  console.log(`  👥 3 seçmen batchRegisterVoters ile tek tx'de kaydedildi.`);
  console.log("");

  // ─── 3. MerkleVoting Deploy ───────────────────────────────────────────

  console.log("📦 [3/3] MerkleVoting sözleşmesi deploy ediliyor...");

  // Merkle root hesapla (off-chain — sadece 32 byte on-chain gidecek)
  const merkleRoot = buildMerkleRoot(voterAddresses);
  console.log(`  🌳 Merkle root hesaplandı: ${merkleRoot}`);
  console.log(`  📊 ${voterAddresses.length} seçmen adresi → 32 byte on-chain`);

  const MerkleVoting = await ethers.getContractFactory("MerkleVoting");
  const merkleVoting = await MerkleVoting.deploy(
    "Şeffaf Seçim - Merkle Eligibility",
    3600,
    merkleRoot
  );
  await merkleVoting.waitForDeployment();

  const merkleAddress = await merkleVoting.getAddress();
  console.log(`  ✅ MerkleVoting deploy edildi: ${merkleAddress}`);

  tx = await merkleVoting.addCandidate("Mavi Parti"); await tx.wait();
  tx = await merkleVoting.addCandidate("Yesil Parti"); await tx.wait();
  console.log("  📋 2 örnek aday eklendi.");
  console.log(`  💡 Not: MerkleVoting'de registerVoter çağrısı yok!`);
  console.log(`         Seçmenler eligibility'lerini Merkle proof ile kanıtlar.`);
  console.log("");

  // ─── 4. ZKVoting Deploy ───────────────────────────────────────────────────

  console.log("📦 [4/4] ZKVoting sözleşmesi deploy ediliyor...");

  // Groth16Verifier.sol mevcut mu kontrol et (zk-setup.js çalıştırıldı mı?)
  let verifierAddress;
  const groth16VerifierPath = path.join(__dirname, "..", "contracts", "Groth16Verifier.sol");

  if (fs.existsSync(groth16VerifierPath)) {
    console.log("  ✅ Groth16Verifier.sol bulundu (gerçek ZK verifier).");
    const Groth16Verifier = await ethers.getContractFactory("Groth16Verifier");
    const groth16Verifier = await Groth16Verifier.deploy();
    await groth16Verifier.waitForDeployment();
    verifierAddress = await groth16Verifier.getAddress();
    console.log(`  ✅ Groth16Verifier deploy edildi: ${verifierAddress}`);
  } else {
    // Fallback: MockVerifierTrue (test/demo ortamı)
    console.log("  ⚠️  Groth16Verifier.sol bulunamadı. Önce 'node scripts/zk-setup.js' çalıştırın.");
    console.log("  🔄 Geçici olarak MockVerifierTrue kullanılıyor (demo mod)...");
    const MockVerifierTrue = await ethers.getContractFactory("MockVerifierTrue");
    const mockVerifier = await MockVerifierTrue.deploy();
    await mockVerifier.waitForDeployment();
    verifierAddress = await mockVerifier.getAddress();
    console.log(`  🧹 MockVerifierTrue deploy edildi: ${verifierAddress}`);
  }

  // Başlangıç Merkle root
  let zkInitialRoot = 1n;
  const voterSecretsPath = path.join(__dirname, "..", "..", "frontend", "src", "contracts", "voter-secrets.json");
  if (fs.existsSync(voterSecretsPath)) {
    const secretsData = JSON.parse(fs.readFileSync(voterSecretsPath, "utf-8"));
    if (secretsData.merkleRoot) {
      zkInitialRoot = BigInt(secretsData.merkleRoot);
      console.log(`  🌳 ZK Merkle root okundu: ${zkInitialRoot.toString().slice(0, 20)}...`);
    }
  }

  const ZKVoting = await ethers.getContractFactory("ZKVoting");
  const zkVoting = await ZKVoting.deploy(
    "ZK-SNARK Anonim Secim",
    3600,
    verifierAddress,
    zkInitialRoot
  );
  await zkVoting.waitForDeployment();

  const zkAddress = await zkVoting.getAddress();
  console.log(`  ✅ ZKVoting deploy edildi: ${zkAddress}`);

  tx = await zkVoting.addCandidate("Aday Alpha"); await tx.wait();
  tx = await zkVoting.addCandidate("Aday Beta");  await tx.wait();
  tx = await zkVoting.addCandidate("Aday Gamma"); await tx.wait();
  tx = await zkVoting.lockCandidates();            await tx.wait();
  console.log("  📋 3 örnek aday eklendi ve kilitlendi.");
  console.log(`  🔐 ZK proof olmadan oy kullanılamaz!`);
  console.log("");

  // ─── Adresleri Dosyaya Yaz ────────────────────────────────────────────

  const addresses = {
    DirectVoting: directAddress,
    CommitRevealVoting: commitRevealAddress,
    MerkleVoting: merkleAddress,
    ZKVoting: zkAddress,
    merkleRoot: merkleRoot,
    admin: admin.address,
    voters: voterAddresses,
    network: "localhost",
    chainId: 31337,
    deployedAt: new Date().toISOString(),
  };

  const targetDir = path.join(__dirname, "..", "..", "frontend", "src", "contracts");
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const addressPath = path.join(targetDir, "deployed-addresses.json");
  fs.writeFileSync(addressPath, JSON.stringify(addresses, null, 2));
  console.log(`📁 Sözleşme adresleri kaydedildi: ${addressPath}`);

  // ─── ABI Kopyalama ────────────────────────────────────────────────────

  console.log("📋 ABI dosyaları kopyalanıyor...");
  const copyScript = path.join(__dirname, "copy-artifacts.js");
  require(copyScript);

  console.log("");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("  🎉 Deploy işlemi başarıyla tamamlandı! (3 sözleşme)");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("");
  console.log("  Sonraki adımlar:");
  console.log("  1. cd ../frontend && npm install");
  console.log("  2. npm run dev");
  console.log("  3. MetaMask → Hardhat ağı: http://127.0.0.1:8545 (Chain ID: 31337)");
  console.log("");
  console.log("  ZK-SNARK için ek adımlar:");
  console.log("  4. node scripts/zk-setup.js    (Devre derleme + trusted setup)");
  console.log("  5. node scripts/generate-merkle.js  (Seçmen commitment üretimi)");
  console.log("");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("❌ Deploy hatası:", error);
    process.exit(1);
  });
