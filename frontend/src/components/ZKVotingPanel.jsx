import React, { useState, useEffect, useCallback } from "react";

/**
 * ZKVotingPanel
 *
 * Zero-Knowledge Proof tabanlı anonim oylama arayüzü.
 *
 * Seçmen Akışı:
 *  1. "Commitment Oluştur" → secret + commitment üretilir
 *  2. Admin'e commitment verilir, admin merkle tree'ye ekler
 *  3. "Secret Dosyasını İndir" → güvenli saklama
 *  4. "ZK Kanıtı Üret & Oy Ver" → snarkjs ile proof üretilir, blockchain'e gönderilir
 *
 * Admin Akışı (ayrı tab):
 *  1. Seçmenden commitment alır → addVoterCommitment() çağırır
 *  2. Off-chain merkle tree günceller → updateMerkleRoot() çağırır
 */

// ─── Sabitler ─────────────────────────────────────────────────────────────────

const WASM_URL  = "/circuits/VoterEligibility.wasm";
const ZKEY_URL  = "/circuits/VoterEligibility_final.zkey";
const VKEY_URL  = "/circuits/verification_key.json";

const VOTER_SECRETS_FILE = "voter-secrets.json"; // frontend/public/'den yüklenebilir

// ─── ZKVotingPanel Bileşeni ───────────────────────────────────────────────────

export default function ZKVotingPanel({
  contract,
  account,
  isAdmin,
  onRefresh,
}) {
  // ─── State ───────────────────────────────────────────────────────────────
  const [activeTab,      setActiveTab]      = useState("voter");    // "voter" | "admin"
  const [step,           setStep]           = useState(1);          // seçmen akış adımı
  const [secretData,     setSecretData]     = useState(null);       // üretilen secret/commitment
  const [loadedSecret,   setLoadedSecret]   = useState(null);       // dosyadan yüklenen secret
  const [localCandidates,setLocalCandidates] = useState([]);        // ZK adayları
  const [selectedCand,   setSelectedCand]   = useState(null);       // seçilen aday ID
  const [isGenerating,   setIsGenerating]   = useState(false);      // proof üretimi flag
  const [status,         setStatus]         = useState(null);       // {type, message}
  const [txHash,         setTxHash]         = useState(null);       // transaction hash
  const [hasVoted,       setHasVoted]       = useState(false);      // bu session'da oy kullandı mı
  const [nullifierUsed,  setNullifierUsed]  = useState(false);      // nullifier kullanılmış mı
  const [adminCommInput, setAdminCommInput] = useState("");         // admin commitment input
  const [adminRootInput, setAdminRootInput] = useState("");         // admin merkle root input
  const [totalVotes,     setTotalVotes]     = useState(0);

  // ─── Yardımcılar ─────────────────────────────────────────────────────────

  const setInfo    = (msg) => setStatus({ type: "info",    message: msg });
  const setSuccess = (msg) => setStatus({ type: "success", message: msg });
  const setError   = (msg) => setStatus({ type: "error",   message: msg });
  const clearStatus = ()   => setStatus(null);

  // ─── Yükleme: Total votes + nullifier kontrolü ────────────────────────
  useEffect(() => {
    if (!contract) return;
    (async () => {
      try {
        const tv = await contract.totalVotes();
        setTotalVotes(Number(tv));

        // Adayları Çek
        const candsArray = await contract.getResults();
        const cands = candsArray.map((c, i) => ({
          id: i,
          name: c.name,
          voteCount: Number(c.voteCount)
        }));
        setLocalCandidates(cands);

        // Yüklü secret varsa nullifier kontrolü yap
        if (loadedSecret?.nullifierHash) {
          const used = await contract.isNullifierUsed(BigInt(loadedSecret.nullifierHash));
          setNullifierUsed(used);
          if (used) setHasVoted(true);
        }
      } catch (e) {
        console.error("ZKPanel veri yükleme hatası:", e);
      }
    })();
  }, [contract, loadedSecret]);

  // ─── ADIM 1: Commitment Üret ──────────────────────────────────────────

  const generateCommitment = useCallback(async () => {
    clearStatus();
    setInfo("Circomlibjs yükleniyor ve commitment üretiliyor...");
    try {
      // circomlibjs dinamik import
      const { buildPoseidon } = await import("circomlibjs");
      const poseidon = await buildPoseidon();
      const F = poseidon.F;

      // Rastgele secret (31 byte, BN254 field içinde)
      const secretArr = crypto.getRandomValues(new Uint8Array(31));
      const secret = BigInt(
        "0x" + Array.from(secretArr).map((b) => b.toString(16).padStart(2, "0")).join("")
      );

      // commitment = Poseidon(secret, 0)
      const commitmentRaw  = poseidon([secret, 0n]);
      const commitment     = F.toObject(commitmentRaw);

      // nullifierHash = Poseidon(secret, 1)
      const nullifierRaw   = poseidon([secret, 1n]);
      const nullifierHash  = F.toObject(nullifierRaw);

      const data = {
        secret:       secret.toString(),
        commitment:   commitment.toString(),
        nullifierHash: nullifierHash.toString(),
        generatedAt:  new Date().toISOString(),
      };
      setSecretData(data);
      setStep(2);
      setSuccess("✅ Commitment başarıyla üretildi!");
    } catch (err) {
      setError("Commitment üretme hatası: " + err.message);
      console.error(err);
    }
  }, []);

  // ─── ADIM 2: Secret Dosyasını İndir ──────────────────────────────────

  const downloadSecret = useCallback(() => {
    if (!secretData) return;
    const blob = new Blob([JSON.stringify(secretData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a   = document.createElement("a");
    a.href     = url;
    a.download = `zk-voter-secret-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStep(3);
    setSuccess("✅ Secret dosyası indirildi. Güvenli bir yerde saklayın!");
  }, [secretData]);

  // ─── Secret Dosyası Yükle ─────────────────────────────────────────────

  const handleSecretFileLoad = useCallback((e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        let data = JSON.parse(ev.target.result);
        
        // Eğer toplu secret dosyası (generate-merkle çıktısı) yüklenirse, kolaylık için ilk seçmeni otomatik al
        if (data.voters && Array.isArray(data.voters) && data.voters.length > 0) {
          data = data.voters[0];
        }

        if (!data.secret || !data.commitment || !data.nullifierHash) {
          throw new Error("Geçersiz secret dosyası formatı");
        }
        setLoadedSecret(data);

        // Nullifier kullanılmış mı kontrol et
        if (contract) {
          const used = await contract.isNullifierUsed(BigInt(data.nullifierHash));
          setNullifierUsed(used);
          if (used) {
            setHasVoted(true);
            setError("⚠️ Bu secret ile daha önce oy kullanılmış (nullifier aktif).");
          } else {
            setSuccess("✅ Secret dosyası yüklendi. Aday seçerek oy kullanabilirsiniz.");
          }
        }
      } catch (err) {
        setError("Secret dosyası okunamadı: " + err.message);
      }
    };
    reader.readAsText(file);
  }, [contract]);

  // ─── ADIM 3: ZK Kanıtı Üret ve Oy Ver ───────────────────────────────

  const voteWithZK = useCallback(async () => {
    if (!loadedSecret || selectedCand === null) {
      setError("Lütfen önce secret dosyasını yükleyin ve bir aday seçin.");
      return;
    }
    if (nullifierUsed || hasVoted) {
      setError("Bu secret ile zaten oy kullanılmış!");
      return;
    }

    clearStatus();
    setIsGenerating(true);

    try {
      // ── 1. Merkle kanıt yolu yükle ──────────────────
      setInfo("🔍 Merkle kanıt yolu kontrol ediliyor...");
      
      let pathElements, pathIndices, merkleRoot;
      
      if (loadedSecret.pathElements && loadedSecret.pathIndices) {
        pathElements = loadedSecret.pathElements.map(e => BigInt(e));
        pathIndices  = loadedSecret.pathIndices;
        merkleRoot   = (await contract.merkleRoot()).toString();
      } else {
        throw new Error("Yüklenen secret dosyasında Merkle ağacı yolu (pathElements) eksik!");
      }

      // ── 2. Circuit girdilerini hazırla ────────────────────────────────
      setInfo("🧮 ZK kanıt girdileri hazırlanıyor...");

      const circuitInputs = {
        // Özel girdiler
        secret:       BigInt(loadedSecret.secret),
        pathElements: pathElements,
        pathIndices:  pathIndices,
        // Genel girdiler
        merkleRoot:    BigInt(merkleRoot),
        nullifierHash: BigInt(loadedSecret.nullifierHash),
        candidateId:   BigInt(selectedCand),
      };

      // ── 3. snarkjs ile proof üret ─────────────────────────────────────
      setInfo("⚡ ZK kanıtı üretiliyor... (birkaç saniye sürebilir)");

      const snarkjs = await import("snarkjs");

      const { proof, publicSignals } = await snarkjs.groth16.fullProve(
        circuitInputs,
        WASM_URL,
        ZKEY_URL
      );

      setInfo("✅ Kanıt üretildi! Blockchain'e gönderiliyor...");

      // ── 4. Proof'u Solidity formatına dönüştür ─────────────────────────
      const pA = [BigInt(proof.pi_a[0]), BigInt(proof.pi_a[1])];
      const pB = [
        [BigInt(proof.pi_b[0][1]), BigInt(proof.pi_b[0][0])],
        [BigInt(proof.pi_b[1][1]), BigInt(proof.pi_b[1][0])],
      ];
      const pC = [BigInt(proof.pi_c[0]), BigInt(proof.pi_c[1])];
      const pubSignals = [
        BigInt(publicSignals[0]), // merkleRoot
        BigInt(publicSignals[1]), // nullifierHash
        BigInt(publicSignals[2]), // candidateId
      ];

      // ── 5. Sözleşmeye gönder ──────────────────────────────────────────
      const tx  = await contract.voteWithProof(pA, pB, pC, pubSignals);
      const rec = await tx.wait();

      setTxHash(rec.hash);
      setHasVoted(true);
      setNullifierUsed(true);
      setSuccess("🎉 Oyunuz anonim olarak kaydedildi! Kimliğiniz hiçbir zaman açıklanmadı.");
      onRefresh?.();
    } catch (err) {
      if (err.message?.includes("Bu nullifier")) {
        setError("⚠️ Bu secret ile daha önce oy kullanılmış!");
        setHasVoted(true);
      } else if (err.message?.includes("Yanlis Merkle")) {
        setError("❌ Merkle kökü uyuşmuyor. Admin'den güncel kök bilgisi isteyin.");
      } else {
        setError("❌ Hata: " + (err.reason || err.message));
      }
      console.error(err);
    } finally {
      setIsGenerating(false);
    }
  }, [loadedSecret, selectedCand, contract, nullifierUsed, hasVoted, onRefresh]);

  // ─── Admin: Commitment Ekle ───────────────────────────────────────────

  const adminAddCommitment = useCallback(async () => {
    if (!adminCommInput.trim()) return;
    try {
      setInfo("Commitment ekleniyor...");
      const tx = await contract.addVoterCommitment(BigInt(adminCommInput.trim()));
      await tx.wait();
      setSuccess("✅ Commitment eklendi!");
      setAdminCommInput("");
    } catch (err) {
      setError("Commitment eklenemedi: " + (err.reason || err.message));
    }
  }, [contract, adminCommInput]);

  // ─── Admin: Merkle Root Güncelle ─────────────────────────────────────

  const adminUpdateRoot = useCallback(async () => {
    if (!adminRootInput.trim()) return;
    try {
      setInfo("Merkle root güncelleniyor...");
      const tx = await contract.updateMerkleRoot(BigInt(adminRootInput.trim()));
      await tx.wait();
      setSuccess("✅ Merkle root güncellendi!");
      setAdminRootInput("");
    } catch (err) {
      setError("Root güncellenemedi: " + (err.reason || err.message));
    }
  }, [contract, adminRootInput]);

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="zk-panel">
      {/* ── Başlık ── */}
      <div className="zk-header">
        <div className="zk-badge">
          <span className="zk-icon">🔐</span>
          <span>ZK-SNARK</span>
        </div>
        <h2>Anonim Oylama</h2>
        <p className="zk-subtitle">
          Kimliğinizi açıklamadan oy kullanın — sıfır bilgi kanıtı ile
        </p>
        <div className="zk-stats">
          <div className="zk-stat">
            <span className="zk-stat-num">{totalVotes}</span>
            <span className="zk-stat-lbl">Anonim Oy</span>
          </div>
          <div className="zk-stat">
            <span className="zk-stat-num">{localCandidates.length}</span>
            <span className="zk-stat-lbl">Aday</span>
          </div>
        </div>
      </div>

      {/* ── Kavram Kartı ── */}
      <div className="zk-concept-card">
        <h3>🧠 Nasıl Çalışır?</h3>
        <div className="zk-steps-overview">
          <div className="zk-step-dot">
            <div className="dot">1</div>
            <span>Secret üret</span>
          </div>
          <div className="zk-step-arrow">→</div>
          <div className="zk-step-dot">
            <div className="dot">2</div>
            <span>Commitment ver</span>
          </div>
          <div className="zk-step-arrow">→</div>
          <div className="zk-step-dot">
            <div className="dot">3</div>
            <span>ZK Kanıt üret</span>
          </div>
          <div className="zk-step-arrow">→</div>
          <div className="zk-step-dot">
            <div className="dot">4</div>
            <span>Anonim oy</span>
          </div>
        </div>
        <p className="zk-concept-note">
          Zincirde sadece <code>nullifierHash = Poseidon(secret)</code> görünür.
          Seçmen kimliği asla açıklanmaz.
        </p>
      </div>

      {/* ── Sekmeler ── */}
      {isAdmin && (
        <div className="zk-tabs">
          <button
            className={`zk-tab ${activeTab === "voter" ? "active" : ""}`}
            onClick={() => setActiveTab("voter")}
          >
            🗳️ Seçmen
          </button>
          <button
            className={`zk-tab ${activeTab === "admin" ? "active" : ""}`}
            onClick={() => setActiveTab("admin")}
          >
            ⚙️ Admin
          </button>
        </div>
      )}

      {/* ── Status Mesajı ── */}
      {status && (
        <div className={`zk-status zk-status-${status.type}`}>
          {status.message}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* SEÇMEN SEKMESİ                                                     */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "voter" && (
        <div className="zk-voter-section">

          {/* ── Bölüm A: Yeni Commitment Üret ── */}
          <div className="zk-section">
            <h3>🔑 A. Yeni Secret Üret (İlk kez kayıt)</h3>
            <p className="zk-section-desc">
              Eğer henüz seçmen listesine kayıtlı değilseniz, bir commitment üretin
              ve admin'e verin.
            </p>

            {!secretData ? (
              <button className="btn btn-primary btn-zk" onClick={generateCommitment}>
                ⚡ Commitment Oluştur
              </button>
            ) : (
              <div className="zk-commitment-result">
                <div className="zk-field">
                  <label>Commitment (Admin'e verin):</label>
                  <code className="zk-code">{secretData.commitment}</code>
                  <button
                    className="btn-copy"
                    onClick={() => {
                      navigator.clipboard.writeText(secretData.commitment);
                      setInfo("Commitment kopyalandı!");
                    }}
                  >
                    📋 Kopyala
                  </button>
                </div>
                <div className="zk-warning">
                  ⚠️ <strong>Secret'inizi kaydedin!</strong> Kaybolursa oy kullanamazsınız.
                </div>
                <button className="btn btn-secondary" onClick={downloadSecret}>
                  💾 Secret Dosyasını İndir
                </button>
              </div>
            )}
          </div>

          {/* ── Bölüm B: Oy Kullan ── */}
          <div className="zk-section">
            <h3>🗳️ B. ZK Kanıtı ile Oy Kullan</h3>
            <p className="zk-section-desc">
              Önceden indirilmiş secret dosyanızı yükleyin ve bir aday seçin.
            </p>

            {/* Secret dosyası yükle */}
            {!loadedSecret ? (
              <div className="zk-file-upload">
                <label className="btn btn-outline">
                  📂 Secret Dosyasını Yükle
                  <input
                    type="file"
                    accept=".json"
                    style={{ display: "none" }}
                    onChange={handleSecretFileLoad}
                  />
                </label>
                <p className="zk-hint">zk-voter-secret-*.json dosyasını seçin</p>
              </div>
            ) : (
              <div className="zk-loaded-secret">
                <span className="zk-check">✅</span>
                <span>Secret yüklendi</span>
                {hasVoted && (
                  <span className="zk-voted-badge">OY KULLANILDI</span>
                )}
              </div>
            )}

            {/* Aday seçimi */}
            {loadedSecret && !hasVoted && localCandidates.length > 0 && (
              <>
                <div className="zk-candidates">
                  <h4>Aday Seçin:</h4>
                  <div className="zk-candidate-grid">
                    {localCandidates.map((c, i) => (
                      <button
                        key={i}
                        className={`zk-candidate-card ${selectedCand === i ? "selected" : ""}`}
                        onClick={() => setSelectedCand(i)}
                      >
                        <span className="zk-cand-num">{i + 1}</span>
                        <span className="zk-cand-name">{c.name}</span>
                        {selectedCand === i && <span className="zk-cand-check">✓</span>}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  className="btn btn-primary btn-zk btn-glow"
                  onClick={voteWithZK}
                  disabled={selectedCand === null || isGenerating}
                >
                  {isGenerating ? (
                    <>
                      <span className="spinner" />
                      ZK Kanıtı Üretiliyor...
                    </>
                  ) : (
                    "🔐 Anonim Oy Kullan"
                  )}
                </button>
              </>
            )}

            {/* TX Hash */}
            {txHash && (
              <div className="zk-tx">
                <span>Transaction:</span>
                <code>{txHash.slice(0, 20)}...{txHash.slice(-8)}</code>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* ADMİN SEKMESİ                                                      */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "admin" && isAdmin && (
        <div className="zk-admin-section">
          <div className="zk-section">
            <h3>➕ Seçmen Commitment Ekle</h3>
            <p className="zk-section-desc">
              Seçmenden aldığınız Poseidon commitment değerini girin.
            </p>
            <div className="zk-input-row">
              <input
                type="text"
                className="input"
                placeholder="Commitment (büyük sayı)"
                value={adminCommInput}
                onChange={(e) => setAdminCommInput(e.target.value)}
              />
              <button className="btn btn-primary" onClick={adminAddCommitment}>
                Ekle
              </button>
            </div>
          </div>

          <div className="zk-section">
            <h3>🌳 Merkle Root Güncelle</h3>
            <p className="zk-section-desc">
              <code>node scripts/generate-merkle.js</code> çıktısındaki merkleRoot değerini girin.
            </p>
            <div className="zk-input-row">
              <input
                type="text"
                className="input"
                placeholder="Yeni Merkle Root (büyük sayı)"
                value={adminRootInput}
                onChange={(e) => setAdminRootInput(e.target.value)}
              />
              <button className="btn btn-primary" onClick={adminUpdateRoot}>
                Güncelle
              </button>
            </div>
          </div>

          <div className="zk-section">
            <h3>📋 Toplu Seçmen Kaydı</h3>
            <p className="zk-section-desc">
              <code>node scripts/generate-merkle.js</code> komutunu çalıştırarak
              tüm seçmenleri otomatik kaydedin ve Merkle root'u güncelleyin.
            </p>
            <div className="zk-code-block">
              <code>cd blockchain</code>
              <br />
              <code>node scripts/generate-merkle.js</code>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
