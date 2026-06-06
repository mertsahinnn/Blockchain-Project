/**
 * zk-setup.js
 *
 * ZK-SNARK Trusted Setup ve Verifier Üretim Scripti
 *
 * Bu script şunları yapar:
 *  1. Circom devreni derler (.r1cs + .wasm)  [önceki çalıştırmadan varsa atlar]
 *  2. Powers of Tau yerel olarak üretir (snarkjs, power=12)
 *  3. Groth16 zkey üretir
 *  4. Verification key'i export eder
 *  5. Groth16Verifier.sol'u generate eder
 *  6. WASM + zkey'i frontend/public/circuits/ klasörüne kopyalar
 *
 * Kullanım:
 *   node scripts/zk-setup.js
 *
 * ⚠️  Not: İlk çalıştırma ~3-5 dakika sürebilir (ptau üretimi).
 *          Sonraki çalıştırmalar cache sayesinde çok daha hızlıdır.
 */

const snarkjs = require("snarkjs");
const fs      = require("fs");
const path    = require("path");
const { execFileSync } = require("child_process");

// snarkjs CLI binary'si → build/cli.cjs
// require.resolve("snarkjs") → .../snarkjs/build/main.cjs
// cli.cjs aynı build/ dizininde bulunur.
const SNARKJS_CLI = path.join(path.dirname(require.resolve("snarkjs")), "cli.cjs");

/**
 * snarkjs CLI komutunu node üzerinden çalıştırır.
 * Tüm platformlarda (Windows dahil) güvenli çalışır.
 * Örnek: snarkjsCLI(["powersoftau", "new", "bn128", "12", outFile])
 */
function snarkjsCLI(args, label) {
  log(`  🔧 snarkjs ${args[0]} ${args[1] || ""} ...  (${label})`);
  execFileSync(process.execPath, [SNARKJS_CLI, ...args], { stdio: "inherit" });
}


// ─── Klasör Sabitleri ─────────────────────────────────────────────────────────

const ROOT_DIR      = path.resolve(__dirname, "..");
const CIRCUITS_DIR  = path.join(ROOT_DIR, "circuits");
const BUILD_DIR     = path.join(ROOT_DIR, "circuits", "build");
const CONTRACTS_DIR = path.join(ROOT_DIR, "contracts");
const FRONTEND_CIRCUITS_DIR = path.resolve(
  ROOT_DIR, "..", "frontend", "public", "circuits"
);

// ─── Dosya Yolları ────────────────────────────────────────────────────────────

const CIRCUIT_NAME  = "VoterEligibility";
const CIRCOM_FILE   = path.join(CIRCUITS_DIR, `${CIRCUIT_NAME}.circom`);
const R1CS_FILE     = path.join(BUILD_DIR, `${CIRCUIT_NAME}.r1cs`);
const WASM_FILE     = path.join(BUILD_DIR, `${CIRCUIT_NAME}_js`, `${CIRCUIT_NAME}.wasm`);

// Yerel üretilen ptau dosyaları (power 12 → 4096 constraint kapasitesi)
const PTAU_INITIAL  = path.join(BUILD_DIR, "pot12_initial.ptau");
const PTAU_CONTRIB  = path.join(BUILD_DIR, "pot12_contrib.ptau");
const PTAU_FINAL    = path.join(BUILD_DIR, "pot12_final.ptau");

const ZKEY_0_FILE   = path.join(BUILD_DIR, `${CIRCUIT_NAME}_0000.zkey`);
const ZKEY_FINAL    = path.join(BUILD_DIR, `${CIRCUIT_NAME}_final.zkey`);
const VKEY_FILE     = path.join(BUILD_DIR, "verification_key.json");
const VERIFIER_SOL  = path.join(CONTRACTS_DIR, "Groth16Verifier.sol");

// Circom binary: proje kök dizininden relative
const CIRCOM_BIN    = path.resolve(ROOT_DIR, "..", "circom.exe");

// ─── Yardımcı Fonksiyonlar ───────────────────────────────────────────────────

function log(msg) {
  console.log(`\n[ZK-Setup] ${msg}`);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    log(`Klasör oluşturuldu: ${dir}`);
  }
}

// ─── Ana Setup Fonksiyonu ─────────────────────────────────────────────────────

async function main() {
  console.log("╔═══════════════════════════════════════════════════╗");
  console.log("║         ZK-SNARK Trusted Setup Başlıyor           ║");
  console.log("╚═══════════════════════════════════════════════════╝");

  // ── Adım 0: Klasörler ────────────────────────────────────────────────────
  ensureDir(BUILD_DIR);
  ensureDir(FRONTEND_CIRCUITS_DIR);

  // ── Adım 1: Devreyi Derle ────────────────────────────────────────────────
  // .r1cs ve .wasm önceki çalıştırmadan varsa atla
  if (fs.existsSync(R1CS_FILE) && fs.existsSync(WASM_FILE)) {
    log("Adım 1/6: Devre zaten derlenmiş, atlanıyor...");
    log(`  ✅ ${path.basename(R1CS_FILE)}`);
    log(`  ✅ ${path.basename(WASM_FILE)}`);
  } else {
    log("Adım 1/6: Circom devresi derleniyor...");

    if (!fs.existsSync(CIRCOM_BIN)) {
      throw new Error(
        `Circom binary bulunamadı: ${CIRCOM_BIN}\n` +
        `Lütfen circom.exe'yi proje kök dizinine indirin.`
      );
    }

    const circomCmd = [
      `"${CIRCOM_BIN}"`,
      `"${CIRCOM_FILE}"`,
      `--r1cs`,
      `--wasm`,
      `--sym`,
      `--output "${BUILD_DIR}"`,
      `--O2`,
    ].join(" ");

    log(`Komut: ${circomCmd}`);
    execSync(circomCmd, { stdio: "inherit" });
    log("✅ Devre derlendi: .r1cs + .wasm");
  }

  // ── Adım 2: Powers of Tau — Yerel Üretim ─────────────────────────────────
  //
  // Devre: 2905 non-linear constraints → power 12 yeterli (2^12 = 4096 > 2905)
  //
  // ⚠️  Akademik Not:
  //     Gerçek üretim sistemlerinde çoklu katılımcı töreni (MPC ceremony) gerekir.
  //     (Örn: Hermez, PSE Perpetual Powers of Tau)
  //     Bu projede akademik/demo amaçlı tek taraflı setup kullanılmaktadır.
  //
  if (fs.existsSync(PTAU_FINAL)) {
    log("Adım 2/6: Powers of Tau zaten mevcut, atlanıyor...");
    log(`  ✅ ${path.basename(PTAU_FINAL)}`);
  } else {
    log("Adım 2/6: Powers of Tau üretiliyor (snarkjs CLI, power=12, ~2-5 dk)...");
    log("  ℹ️  Kapasite: 2^12 = 4096 ≥ 2905 constraint (yeterli)");
    log("  ℹ️  Akademik/demo setup — gerçek sistemlerde MPC ceremony gerekir.");

    // 2a: Yeni akümülatör
    log("  🔄 [1/3] Yeni akümülatör (bn128, power=12)...");
    snarkjsCLI(
      ["powersoftau", "new", "bn128", "12", PTAU_INITIAL, "-v"],
      "newAccumulator"
    );
    log("  ✅ Akümülatör oluşturuldu");

    // 2b: Katkı
    log("  🔄 [2/3] Katkı ekleniyor...");
    snarkjsCLI(
      [
        "powersoftau", "contribute",
        PTAU_INITIAL, PTAU_CONTRIB,
        "--name=BlockVote Academic Setup",
        "--entropy=BlockVoteZK2026" + Date.now(),
        "-v",
      ],
      "contribute"
    );
    log("  ✅ Katkı tamamlandı");

    // 2c: Phase 2 hazırlık
    log("  🔄 [3/3] Phase 2 hazırlanıyor (~1-3 dk)...");
    snarkjsCLI(
      ["powersoftau", "prepare", "phase2", PTAU_CONTRIB, PTAU_FINAL, "-v"],
      "preparePhase2"
    );
    log("✅ Powers of Tau hazır (power=12)");

    // Geçici dosyaları temizle
    if (fs.existsSync(PTAU_INITIAL)) fs.unlinkSync(PTAU_INITIAL);
    if (fs.existsSync(PTAU_CONTRIB)) fs.unlinkSync(PTAU_CONTRIB);
  }

  // ── Adım 3: Groth16 Setup (zkey_0) ───────────────────────────────────────
  log("Adım 3/6: Groth16 proving key oluşturuluyor (ilk zkey)...");
  snarkjsCLI(["groth16", "setup", R1CS_FILE, PTAU_FINAL, ZKEY_0_FILE], "groth16Setup");
  log("✅ İlk zkey oluşturuldu");

  // ── Adım 4: Beacon Katkısı (Test Amaçlı) ────────────────────────────────
  log("Adım 4/6: Beacon katkısı ekleniyor (randomness beacon)...");
  snarkjsCLI([
    "zkey", "beacon", ZKEY_0_FILE, ZKEY_FINAL,
    "0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "10", "-n=\"BlockVote ZK Test Ceremony 2026\""
  ], "zkeyBeacon");
  log("✅ Final zkey oluşturuldu");

  // Geçici ilk zkey temizle
  if (fs.existsSync(ZKEY_0_FILE)) fs.unlinkSync(ZKEY_0_FILE);

  // ── Adım 5: Verification Key Export ─────────────────────────────────────
  log("Adım 5/6: Verification key export ediliyor...");
  snarkjsCLI(["zkey", "export", "verificationkey", ZKEY_FINAL, VKEY_FILE], "exportVKey");
  log(`✅ Verification key: ${path.basename(VKEY_FILE)}`);

  // ── Adım 6: Groth16Verifier.sol Üret ─────────────────────────────────────
  log("Adım 6/6: Groth16Verifier.sol üretiliyor...");
  snarkjsCLI(["zkey", "export", "solidityverifier", ZKEY_FINAL, VERIFIER_SOL], "exportSolidityVerifier");
  log(`✅ Verifier sözleşmesi: contracts/Groth16Verifier.sol`);

  // ── Adım 7: Frontend'e Kopyala ───────────────────────────────────────────
  log("Frontend klasörüne kopyalanıyor...");

  const wasmDest = path.join(FRONTEND_CIRCUITS_DIR, `${CIRCUIT_NAME}.wasm`);
  const zkeyDest = path.join(FRONTEND_CIRCUITS_DIR, `${CIRCUIT_NAME}_final.zkey`);
  const vkeyDest = path.join(FRONTEND_CIRCUITS_DIR, "verification_key.json");

  fs.copyFileSync(WASM_FILE, wasmDest);
  log(`  ✅ WASM kopyalandı`);

  fs.copyFileSync(ZKEY_FINAL, zkeyDest);
  log(`  ✅ zkey kopyalandı`);

  fs.copyFileSync(VKEY_FILE, vkeyDest);
  log(`  ✅ vkey kopyalandı`);

  // ── Özet ─────────────────────────────────────────────────────────────────
  console.log("\n╔═══════════════════════════════════════════════════╗");
  console.log("║              ✅ SETUP TAMAMLANDI!                  ║");
  console.log("╠═══════════════════════════════════════════════════╣");
  console.log("║  Üretilen Dosyalar:                                ║");
  console.log(`║  📄 circuits/build/${CIRCUIT_NAME}.r1cs`);
  console.log(`║  📦 circuits/build/${CIRCUIT_NAME}_js/${CIRCUIT_NAME}.wasm`);
  console.log("║  🔑 circuits/build/VoterEligibility_final.zkey    ║");
  console.log("║  📋 circuits/build/verification_key.json          ║");
  console.log("║  📝 contracts/Groth16Verifier.sol                 ║");
  console.log("║  🌐 frontend/public/circuits/ (3 dosya)           ║");
  console.log("╠═══════════════════════════════════════════════════╣");
  console.log("║  Sonraki Adım:                                     ║");
  console.log("║  node scripts/generate-merkle.js                  ║");
  console.log("║  npx hardhat compile                              ║");
  console.log("║  npx hardhat run scripts/deploy.js                ║");
  console.log("╚═══════════════════════════════════════════════════╝");
}

main().catch((err) => {
  console.error("\n❌ ZK Setup Hatası:", err.message);
  process.exit(1);
});
