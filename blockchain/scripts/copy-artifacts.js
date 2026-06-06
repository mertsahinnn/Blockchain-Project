const fs = require("fs");
const path = require("path");

/**
 * Hardhat derlemesi sonrası oluşan ABI dosyalarını
 * frontend/src/contracts/ klasörüne kopyalar.
 *
 * Kullanım: node scripts/copy-artifacts.js
 */

const ARTIFACTS_DIR = path.join(__dirname, "..", "artifacts", "contracts");
const TARGET_DIR = path.join(__dirname, "..", "..", "frontend", "src", "contracts");

const CONTRACT_NAMES = ["DirectVoting", "CommitRevealVoting", "MerkleVoting", "ZKVoting"];

function main() {
  // Hedef klasörü oluştur
  if (!fs.existsSync(TARGET_DIR)) {
    fs.mkdirSync(TARGET_DIR, { recursive: true });
    console.log(`📁 Hedef klasör oluşturuldu: ${TARGET_DIR}`);
  }

  for (const name of CONTRACT_NAMES) {
    const artifactPath = path.join(
      ARTIFACTS_DIR,
      `${name}.sol`,
      `${name}.json`
    );

    if (!fs.existsSync(artifactPath)) {
      console.warn(`⚠️  Artifact bulunamadı: ${artifactPath}`);
      console.warn(`   Önce 'npx hardhat compile' komutunu çalıştırın.`);
      continue;
    }

    const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf-8"));

    // Sadece ABI ve contract name içeren minimal dosya oluştur
    const minimalArtifact = {
      contractName: artifact.contractName,
      abi: artifact.abi,
    };

    const targetPath = path.join(TARGET_DIR, `${name}.json`);
    fs.writeFileSync(targetPath, JSON.stringify(minimalArtifact, null, 2));
    console.log(`✅ ${name}.json → ${targetPath}`);
  }

  console.log("\n🎉 ABI dosyaları başarıyla kopyalandı!");
}

main();
