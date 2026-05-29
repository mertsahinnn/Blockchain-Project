const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

/**
 * Her iki seçim sözleşmesini örnek verilerle deploy eder.
 * Deploy sonrası sözleşme adreslerini frontend/src/contracts/deployed-addresses.json
 * dosyasına yazar ve ABI dosyalarını kopyalar.
 */
async function main() {
  const [admin, voter1, voter2, voter3] = await hre.ethers.getSigners();

  console.log("═══════════════════════════════════════════════════════════");
  console.log("  BlockVote — Sözleşme Deploy İşlemi");
  console.log("═══════════════════════════════════════════════════════════");
  console.log(`  Admin adresi: ${admin.address}`);
  console.log("");

  // ─── DirectVoting Deploy ──────────────────────────────────────────

  console.log("📦 DirectVoting sözleşmesi deploy ediliyor...");

  const DirectVoting = await hre.ethers.getContractFactory("DirectVoting");
  // 1 saat süre (3600 saniye)
  const directVoting = await DirectVoting.deploy("Universite Ogrenci Temsilcisi Secimi", 3600);
  await directVoting.waitForDeployment();

  const directAddress = await directVoting.getAddress();
  console.log(`  ✅ DirectVoting deploy edildi: ${directAddress}`);

  // Örnek adaylar ekle
  let tx;
  tx = await directVoting.addCandidate("Ahmet Yilmaz");
  await tx.wait();
  tx = await directVoting.addCandidate("Elif Demir");
  await tx.wait();
  tx = await directVoting.addCandidate("Can Kaya");
  await tx.wait();
  console.log("  📋 3 örnek aday eklendi.");

  // Örnek seçmen kaydı
  tx = await directVoting.registerVoter(voter1.address);
  await tx.wait();
  tx = await directVoting.registerVoter(voter2.address);
  await tx.wait();
  tx = await directVoting.registerVoter(voter3.address);
  await tx.wait();
  console.log(`  👥 3 örnek seçmen kaydedildi.`);
  console.log("");

  // ─── CommitRevealVoting Deploy ────────────────────────────────────

  console.log("📦 CommitRevealVoting sözleşmesi deploy ediliyor...");

  const CommitRevealVoting = await hre.ethers.getContractFactory("CommitRevealVoting");
  // Commit süresi: 30 dakika (1800 sn), Reveal süresi: 30 dakika (1800 sn)
  const commitRevealVoting = await CommitRevealVoting.deploy(
    "Gizli Oylama - Kulup Baskani Secimi",
    1800,
    1800
  );
  await commitRevealVoting.waitForDeployment();

  const commitRevealAddress = await commitRevealVoting.getAddress();
  console.log(`  ✅ CommitRevealVoting deploy edildi: ${commitRevealAddress}`);

  // Örnek adaylar ekle
  tx = await commitRevealVoting.addCandidate("Zeynep Aksoy");
  await tx.wait();
  tx = await commitRevealVoting.addCandidate("Burak Celik");
  await tx.wait();
  console.log("  📋 2 örnek aday eklendi.");

  // Örnek seçmen kaydı
  tx = await commitRevealVoting.registerVoter(voter1.address);
  await tx.wait();
  tx = await commitRevealVoting.registerVoter(voter2.address);
  await tx.wait();
  tx = await commitRevealVoting.registerVoter(voter3.address);
  await tx.wait();
  console.log(`  👥 3 örnek seçmen kaydedildi.`);
  console.log("");

  // ─── Adresleri Dosyaya Yaz ────────────────────────────────────────

  const addresses = {
    DirectVoting: directAddress,
    CommitRevealVoting: commitRevealAddress,
    admin: admin.address,
    voters: [voter1.address, voter2.address, voter3.address],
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

  // ─── ABI Kopyalama ────────────────────────────────────────────────

  console.log("📋 ABI dosyaları kopyalanıyor...");
  const copyScript = path.join(__dirname, "copy-artifacts.js");
  require(copyScript);

  console.log("");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("  🎉 Deploy işlemi başarıyla tamamlandı!");
  console.log("═══════════════════════════════════════════════════════════");
  console.log("");
  console.log("  Sonraki adımlar:");
  console.log("  1. cd ../frontend && npm install");
  console.log("  2. npm run dev");
  console.log("  3. MetaMask'ta Hardhat ağını ekleyin (http://127.0.0.1:8545, Chain ID: 31337)");
  console.log("");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("❌ Deploy hatası:", error);
    process.exit(1);
  });
