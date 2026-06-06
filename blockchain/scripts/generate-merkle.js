/**
 * generate-merkle.js
 *
 * Poseidon tabanlı Merkle Ağacı Üretim Scripti
 *
 * Bu script şunları yapar:
 *  1. Örnek seçmenler için secret + commitment çiftleri üretir
 *  2. Commitment'lardan Poseidon Merkle ağacı inşa eder
 *  3. Her seçmen için Merkle kanıt yolunu (pathElements + pathIndices) hesaplar
 *  4. Tüm veriyi voter-secrets.json dosyasına kaydeder
 *  5. merkleRoot'u deployed-addresses.json ile entegre eder
 *
 * Kullanım:
 *   node scripts/generate-merkle.js
 *
 * Çıktı:
 *   frontend/src/contracts/voter-secrets.json   ← her seçmen için proof data
 *   (merkleRoot değeri deploy.js'e otomatik aktarılır)
 */

const { buildPoseidon } = require("circomlibjs");
const { ethers } = require("ethers");
const fs   = require("fs");
const path = require("path");

// ─── Sabitler ──────────────────────────────────────────────────────────────────

const TREE_DEPTH = 10;       // VoterEligibility.circom ile aynı olmalı
const TREE_SIZE  = 2 ** TREE_DEPTH;  // 1024

// Örnek seçmen sayısı (gerçek senaryo için dışarıdan alınabilir)
const VOTER_COUNT = 5;

const FRONTEND_CONTRACTS_DIR = path.resolve(
  __dirname, "..", "..", "frontend", "src", "contracts"
);
const OUTPUT_FILE = path.join(FRONTEND_CONTRACTS_DIR, "voter-secrets.json");

// ─── Poseidon Yardımcıları ─────────────────────────────────────────────────────

/**
 * Poseidon(a, b) → BigInt
 * circomlibjs'in poseidon fonksiyonu Uint8Array döndürür, onu BigInt'e çeviririz
 */
function poseidonHash(poseidon, F, a, b) {
  return F.toObject(poseidon([a, b]));
}

// ─── Merkle Ağacı Sınıfı ──────────────────────────────────────────────────────

class PoseidonMerkleTree {
  /**
   * @param {Function} poseidon  circomlibjs buildPoseidon çıktısı
   * @param {Object}   F         Finite field modülü
   * @param {number}   depth     ağaç derinliği
   */
  constructor(poseidon, F, depth) {
    this.poseidon = poseidon;
    this.F        = F;
    this.depth    = depth;
    this.size     = 2 ** depth;

    // Boş yaprak hash'i: Poseidon(0, 0)
    this.zeroValue = poseidonHash(poseidon, F, 0n, 0n);

    // Her derinlik için boş node hash'lerini önceden hesapla
    this.zeros = new Array(depth + 1);
    this.zeros[0] = this.zeroValue;
    for (let i = 1; i <= depth; i++) {
      this.zeros[i] = poseidonHash(poseidon, F, this.zeros[i - 1], this.zeros[i - 1]);
    }

    // Ağaç depolaması: düz dizi, index hesaplaması tree[2^level + idx]
    this.tree = new Array(2 * this.size).fill(null);

    // Yaprak seviyesini sıfırla
    for (let i = 0; i < this.size; i++) {
      this.tree[this.size + i] = this.zeros[0];
    }
    // İç node'ları hesapla
    for (let i = this.size - 1; i >= 1; i--) {
      this.tree[i] = poseidonHash(poseidon, F, this.tree[2 * i], this.tree[2 * i + 1]);
    }

    this.nextIndex = 0;
  }

  /**
   * Yeni bir yaprak ekler
   * @param {BigInt} leaf  Poseidon commitment
   * @returns {number}     eklenen yaprak indexi
   */
  insert(leaf) {
    if (this.nextIndex >= this.size) {
      throw new Error("Merkle ağacı dolu!");
    }
    const index = this.nextIndex;
    let pos = this.size + index;
    this.tree[pos] = leaf;

    // Kök'e kadar güncelle
    pos = pos >> 1;
    while (pos >= 1) {
      this.tree[pos] = poseidonHash(
        this.poseidon,
        this.F,
        this.tree[2 * pos],
        this.tree[2 * pos + 1]
      );
      pos = pos >> 1;
    }

    this.nextIndex++;
    return index;
  }

  /**
   * Belirtilen index için Merkle kanıt yolunu döndürür
   * @param {number} index  yaprak indexi
   * @returns {{ pathElements: BigInt[], pathIndices: number[] }}
   */
  getMerkleProof(index) {
    const pathElements = [];
    const pathIndices  = [];

    let pos = this.size + index;
    for (let i = 0; i < this.depth; i++) {
      const isRight = pos % 2 === 1;
      pathIndices.push(isRight ? 1 : 0);
      pathElements.push(isRight ? this.tree[pos - 1] : this.tree[pos + 1]);
      pos = Math.floor(pos / 2);
    }

    return { pathElements, pathIndices };
  }

  /**
   * Mevcut Merkle kökü
   */
  get root() {
    return this.tree[1];
  }
}

// ─── Ana Fonksiyon ────────────────────────────────────────────────────────────

async function main() {
  console.log("╔═══════════════════════════════════════════════════╗");
  console.log("║       Poseidon Merkle Tree Üretimi                ║");
  console.log("╚═══════════════════════════════════════════════════╝");

  // Poseidon hash fonksiyonunu başlat
  const poseidon = await buildPoseidon();
  const F = poseidon.F;

  // ─── Ağaç oluştur ───────────────────────────────────────────────────────
  const tree = new PoseidonMerkleTree(poseidon, F, TREE_DEPTH);

  const votersData = [];
  console.log(`\n${VOTER_COUNT} seçmen için commitment üretiliyor...\n`);

  // Aşama 1: Bütün seçmenleri ağaca ekle
  for (let i = 0; i < VOTER_COUNT; i++) {
    const secretBytes = ethers.randomBytes(31);
    const secret = BigInt("0x" + Buffer.from(secretBytes).toString("hex"));
    const commitment = poseidonHash(poseidon, F, secret, 0n);
    const nullifierHash = poseidonHash(poseidon, F, secret, 1n);

    const leafIndex = tree.insert(commitment);

    votersData.push({
      index: leafIndex,
      secret: secret.toString(),
      commitment: commitment.toString(),
      nullifierHash: nullifierHash.toString()
    });
  }

  // Aşama 2: Ağaç tam dolduktan sonra her seçmen için güncel kanıt yolunu hesapla
  for (let i = 0; i < votersData.length; i++) {
    const voter = votersData[i];
    const { pathElements, pathIndices } = tree.getMerkleProof(voter.index);
    
    voter.pathElements = pathElements.map((e) => e.toString());
    voter.pathIndices = pathIndices;

    console.log(`  Seçmen ${i + 1}:`);
    console.log(`    secret:       ${voter.secret.slice(0, 20)}...`);
    console.log(`    commitment:   ${voter.commitment.slice(0, 20)}...`);
    console.log(`    nullifier:    ${voter.nullifierHash.slice(0, 20)}...`);
    console.log(`    tree index:   ${voter.index}`);
  }

  const voters = votersData;

  // ─── Güncel kök ─────────────────────────────────────────────────────────
  const merkleRoot = tree.root.toString();
  console.log(`\n✅ Merkle Root: ${merkleRoot.slice(0, 30)}...`);

  // ─── Çıktı dosyası ──────────────────────────────────────────────────────
  if (!fs.existsSync(FRONTEND_CONTRACTS_DIR)) {
    fs.mkdirSync(FRONTEND_CONTRACTS_DIR, { recursive: true });
  }

  const output = {
    merkleRoot,
    treeDepth: TREE_DEPTH,
    generatedAt: new Date().toISOString(),
    note: "⚠️ Bu dosya seçmen secretlarını içerir! Gerçek sistemde her seçmene özel olarak dağıtılmalıdır.",
    voters,
  };

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(output, (key, value) => {
    // BigInt serialize fix
    return typeof value === 'bigint' ? value.toString() : value;
  }, 2));
  console.log(`\n✅ voter-secrets.json kaydedildi: ${OUTPUT_FILE}`);

  // ─── Özet ────────────────────────────────────────────────────────────────
  console.log("\n╔═══════════════════════════════════════════════════╗");
  console.log("║              Sonraki Adımlar:                     ║");
  console.log("╠═══════════════════════════════════════════════════╣");
  console.log("║  1. merkleRoot değerini deploy.js'e kopyalayın:  ║");
  console.log(`║     ${merkleRoot.slice(0, 45)}`);
  console.log("║  2. npx hardhat run scripts/deploy.js            ║");
  console.log("║  3. Frontend'i başlatın: npm run dev             ║");
  console.log("╚═══════════════════════════════════════════════════╝");

  return merkleRoot;
}

main().catch((err) => {
  console.error("\n❌ Merkle Tree Üretim Hatası:", err.message);
  process.exit(1);
});
