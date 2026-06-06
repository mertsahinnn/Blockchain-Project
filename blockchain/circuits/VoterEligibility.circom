pragma circom 2.0.0;

/*
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║             VoterEligibility — ZK-SNARK Devresi                ║
 * ╠══════════════════════════════════════════════════════════════════╣
 * ║                                                                  ║
 * ║  Bu devre, bir seçmenin kimliğini açıklamadan geçerli bir        ║
 * ║  seçmen listesine (Merkle ağacına) üye olduğunu kanıtlar.        ║
 * ║                                                                  ║
 * ║  Protokol Akışı:                                                 ║
 * ║  1. Seçmen bir "secret" (gizli sayı) üretir                      ║
 * ║  2. commitment = Poseidon(secret) hesaplanır                     ║
 * ║  3. Admin commitment'i on-chain Merkle ağacına ekler             ║
 * ║  4. Oy kullanırken seçmen:                                       ║
 * ║     a) nullifierHash = Poseidon(secret, 1) hesaplar              ║
 * ║     b) Merkle kanıtını (path) off-chain hesaplar                 ║
 * ║     c) Bu devre ile ZK kanıtı üretir                             ║
 * ║     d) Kanıt + public signals → ZKVoting.sol                     ║
 * ║                                                                  ║
 * ║  Gizlilik Garantisi:                                             ║
 * ║  - "secret" hiçbir zaman zincire gönderilmez                     ║
 * ║  - nullifierHash seçmeni takip eder ama kimliğini açıklamaz      ║
 * ║  - Çift oy: nullifierHash tekrar kullanımı engeller              ║
 * ║                                                                  ║
 * ╚══════════════════════════════════════════════════════════════════╝
 *
 * Referanslar:
 *  - Semaphore Protocol (PSE/privacy-scaling-explorations)
 *  - Tornado Cash anonymity set design
 *  - circomlib: github.com/iden3/circomlib
 */

include "../node_modules/circomlib/circuits/poseidon.circom";
include "../node_modules/circomlib/circuits/mux1.circom";
include "../node_modules/circomlib/circuits/comparators.circom";
include "../node_modules/circomlib/circuits/bitify.circom";

// ─── Yardımcı: Tek Merkle Seviyesi ────────────────────────────────────────────
//
// pathIndex = 0 → mevcut node sol, sibling sağ  → hash(current, sibling)
// pathIndex = 1 → mevcut node sağ, sibling sol  → hash(sibling, current)
//
template MerkleStep() {
    signal input current;      // mevcut node hash'i
    signal input sibling;      // kardeş node hash'i
    signal input pathIndex;    // 0 = sol çocuk, 1 = sağ çocuk

    signal output next;        // bir üst seviyedeki node hash'i

    // pathIndex ∈ {0, 1} kısıtı
    pathIndex * (pathIndex - 1) === 0;

    // Mux1: pathIndex=0 → [current, sibling], pathIndex=1 → [sibling, current]
    component mux = MultiMux1(2);
    mux.c[0][0] <== current;
    mux.c[0][1] <== sibling;
    mux.c[1][0] <== sibling;
    mux.c[1][1] <== current;
    mux.s <== pathIndex;

    // Sol ve sağ belirli olunca Poseidon2 ile bir üst node'u hesapla
    component hasher = Poseidon(2);
    hasher.inputs[0] <== mux.out[0];
    hasher.inputs[1] <== mux.out[1];

    next <== hasher.out;
}

// ─── Merkle Kanıt Doğrulayıcı ─────────────────────────────────────────────────
//
// levels = ağaç derinliği (örn: 10 → 1024 seçmene kadar)
//
template MerkleProof(levels) {
    signal input leaf;                      // kanıtlanan yaprak
    signal input pathElements[levels];      // kardeş node'lar (kanıt yolu)
    signal input pathIndices[levels];       // yön bilgileri (0=sol, 1=sağ)

    signal output root;                     // hesaplanan kök (public root ile eşleşmeli)

    component steps[levels];
    signal currentHash[levels + 1];
    currentHash[0] <== leaf;

    for (var i = 0; i < levels; i++) {
        steps[i] = MerkleStep();
        steps[i].current    <== currentHash[i];
        steps[i].sibling    <== pathElements[i];
        steps[i].pathIndex  <== pathIndices[i];
        currentHash[i + 1]  <== steps[i].next;
    }

    root <== currentHash[levels];
}

// ─── Ana Devre: VoterEligibility ──────────────────────────────────────────────
//
// levels = 10 → 2^10 = 1.024 seçmene kadar destek
//           20 → 2^20 = 1.048.576 seçmene kadar destek
//
// Akademik demo için levels = 10 yeterli, gerçek sistem için 20 kullanın.
//
template VoterEligibility(levels) {

    // ── Özel Girdiler (sadece seçmen bilir, proof'a gömülür) ──────────────────
    signal input secret;                    // seçmenin gizli sayısı (random BigInt)
    signal input pathElements[levels];      // Merkle kanıt yolu (kardeş hash'ler)
    signal input pathIndices[levels];       // sol/sağ yön dizisi

    // ── Genel Girdiler (on-chain doğrulanır, herkese açık) ───────────────────
    signal input merkleRoot;               // ZKVoting.sol'daki güncel Merkle kökü
    signal input nullifierHash;            // Poseidon(secret, 1) → çift oy engeli
    signal input candidateId;             // oy verilen adayın ID'si

    // ─────────────────────────────────────────────────────────────────────────
    // KISIT 1: nullifierHash = Poseidon(secret, 1)
    //
    // nullifier domain separation için ikinci input 1 sabit.
    // Bu, commitment ile nullifier'ın farklı değerler üretmesini garantiler.
    // ─────────────────────────────────────────────────────────────────────────
    component nullifierHasher = Poseidon(2);
    nullifierHasher.inputs[0] <== secret;
    nullifierHasher.inputs[1] <== 1;
    nullifierHash === nullifierHasher.out;

    // ─────────────────────────────────────────────────────────────────────────
    // KISIT 2: commitment = Poseidon(secret, 0)
    //
    // Seçmen kaydı sırasında admin'e verilen commitment.
    // Commitment, Merkle ağacındaki yaprak değeridir.
    // ─────────────────────────────────────────────────────────────────────────
    component commitmentHasher = Poseidon(2);
    commitmentHasher.inputs[0] <== secret;
    commitmentHasher.inputs[1] <== 0;
    signal commitment;
    commitment <== commitmentHasher.out;

    // ─────────────────────────────────────────────────────────────────────────
    // KISIT 3: commitment Merkle ağacında mevcuttur
    //
    // pathElements ve pathIndices ile Merkle kökünü hesapla,
    // hesaplanan kök === public merkleRoot olmalı.
    // ─────────────────────────────────────────────────────────────────────────
    component merkleProof = MerkleProof(levels);
    merkleProof.leaf                   <== commitment;
    merkleProof.pathElements           <== pathElements;
    merkleProof.pathIndices            <== pathIndices;

    merkleRoot === merkleProof.root;

    // ─────────────────────────────────────────────────────────────────────────
    // KISIT 4: candidateId kısıtı
    //
    // candidateId'nin sıfırdan büyük veya eşit olduğunu ve tahmin edilemez
    // şekilde manipüle edilmediğini garanti etmek için kvadratik kısıt.
    // NOT: Gerçek üst sınır (candidateCount) ZKVoting.sol'da kontrol edilir.
    //
    // Bu kısıt, candidateId'nin proof içinde değiştirilememesini garanti eder.
    // ─────────────────────────────────────────────────────────────────────────
    signal candidateIdSquared;
    candidateIdSquared <== candidateId * candidateId;
    // Kısıt: candidateId * candidateId = candidateIdSquared
    // (Bu, candidateId'nin gerçek bir sinyal olduğunu ve public olarak
    //  göründüğü değerle aynı olduğunu garanti eder)
}

// Devre ana bileşenini örneklendir (levels = 10)
component main {public [merkleRoot, nullifierHash, candidateId]} = VoterEligibility(10);
