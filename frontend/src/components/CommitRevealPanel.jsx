import { useState, useEffect } from "react";
import {
  getCommitRevealVotingContract,
  computeCommitment,
  generateSecret,
  saveSecret,
  loadSecret,
  downloadSecret,
  formatTimestamp,
} from "../services/web3";

/**
 * Commit-Reveal Oy Verme Paneli — İki aşamalı gizlilik korumalı oylama.
 */
export default function CommitRevealPanel({ signer, address, refreshKey }) {
  const [candidates, setCandidates] = useState([]);
  const [selected, setSelected] = useState(null);
  const [electionInfo, setElectionInfo] = useState({});
  const [phase, setPhase] = useState(0);
  const [voterStatus, setVoterStatus] = useState({
    registered: false,
    committed: false,
    revealed: false,
  });
  const [secret, setSecret] = useState("");
  const [revealSecret, setRevealSecret] = useState("");
  const [revealCandidateId, setRevealCandidateId] = useState("");
  const [secretGenerated, setSecretGenerated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);

  const STORAGE_KEY = "commitreveal";

  function showMessage(text, type = "success") {
    setMessage({ text, type });
    setTimeout(() => setMessage(null), 6000);
  }

  const phaseLabels = {
    0: "Başlamadı",
    1: "Commit Aşaması",
    2: "Reveal Aşaması",
    3: "Tamamlandı",
  };

  const phaseColors = {
    0: "badge-info",
    1: "badge-warning",
    2: "badge-success",
    3: "badge-danger",
  };

  // ─── Verileri Yükle ───────────────────────────────────────────────

  useEffect(() => {
    loadData();
  }, [signer, address, refreshKey]);

  async function loadData() {
    try {
      const contract = getCommitRevealVotingContract(signer);

      const [name, start, commitEnd, revealEnd, results, currentPhase, isReg, committed, revealed, totalV, totalC, totalR] =
        await Promise.all([
          contract.electionName(),
          contract.startTime(),
          contract.commitEndTime(),
          contract.revealEndTime(),
          contract.getResults(),
          contract.getCurrentPhase(),
          contract.isRegistered(address),
          contract.hasCommitted(address),
          contract.hasRevealed(address),
          contract.totalVoters(),
          contract.totalCommits(),
          contract.totalReveals(),
        ]);

      setElectionInfo({
        name,
        startTime: start,
        commitEndTime: commitEnd,
        revealEndTime: revealEnd,
        totalVoters: Number(totalV),
        totalCommits: Number(totalC),
        totalReveals: Number(totalR),
      });

      setPhase(Number(currentPhase));

      setCandidates(
        results.map((c) => ({
          id: Number(c.id),
          name: c.name,
          voteCount: Number(c.voteCount),
        }))
      );

      setVoterStatus({
        registered: isReg,
        committed: committed,
        revealed: revealed,
      });

      // localStorage'dan secret'ı yükle
      const saved = loadSecret(STORAGE_KEY);
      if (saved) {
        setRevealSecret(saved);
      }
    } catch (err) {
      console.error("CommitRevealVoting veri yükleme hatası:", err);
    }
  }

  // ─── Commit İşlemi ───────────────────────────────────────────────

  function handleGenerateSecret() {
    const newSecret = generateSecret();
    setSecret(newSecret);
    setSecretGenerated(true);
    saveSecret(STORAGE_KEY, newSecret);
  }

  async function handleCommit() {
    if (selected === null || !secret) return;
    setLoading(true);
    try {
      const commitment = computeCommitment(selected, secret, address);
      const contract = getCommitRevealVotingContract(signer);
      const tx = await contract.commitVote(commitment);
      await tx.wait();

      showMessage(
        `✅ Oy taahhüdünüz başarıyla gönderildi! Şifrenizi kaybetmeyin.`
      );
      await loadData();
    } catch (err) {
      showMessage(`❌ Hata: ${err.reason || err.message}`, "danger");
    }
    setLoading(false);
  }

  function handleDownloadSecret() {
    downloadSecret(secret || revealSecret, "blockvote-commit-secret.txt");
  }

  // ─── Reveal İşlemi ───────────────────────────────────────────────

  async function handleReveal() {
    if (revealCandidateId === "" || !revealSecret) return;
    setLoading(true);
    try {
      const contract = getCommitRevealVotingContract(signer);
      const tx = await contract.revealVote(
        parseInt(revealCandidateId),
        revealSecret
      );
      await tx.wait();
      showMessage(`✅ Oy açıklamanız başarıyla doğrulandı ve sayıldı!`);
      await loadData();
    } catch (err) {
      showMessage(`❌ Hata: ${err.reason || err.message}`, "danger");
    }
    setLoading(false);
  }

  // ─── Render ───────────────────────────────────────────────────────

  return (
    <div className="stack fade-in">
      {message && (
        <div className={`alert alert-${message.type}`}>{message.text}</div>
      )}

      {/* Seçim Bilgisi ve Faz Zaman Çizelgesi */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              🔐 {electionInfo.name || "Seçim"}
            </h2>
            <p className="card-subtitle">Commit-Reveal Gizli Oylama</p>
          </div>
          <span className={`badge ${phaseColors[phase]}`}>
            {phaseLabels[phase]}
          </span>
        </div>

        {/* Faz Zaman Çizelgesi */}
        <div className="timeline">
          <div className="timeline-step">
            <div
              className={`timeline-dot ${
                phase >= 1 ? "completed" : ""
              } ${phase === 1 ? "active" : ""}`}
            ></div>
            <span
              className={`timeline-label ${phase === 1 ? "active" : ""}`}
            >
              Commit
            </span>
          </div>
          <div
            className={`timeline-line ${phase >= 2 ? "completed" : ""}`}
          ></div>
          <div className="timeline-step">
            <div
              className={`timeline-dot ${
                phase >= 2 ? "completed" : ""
              } ${phase === 2 ? "active" : ""}`}
            ></div>
            <span
              className={`timeline-label ${phase === 2 ? "active" : ""}`}
            >
              Reveal
            </span>
          </div>
          <div
            className={`timeline-line ${phase >= 3 ? "completed" : ""}`}
          ></div>
          <div className="timeline-step">
            <div
              className={`timeline-dot ${phase >= 3 ? "completed" : ""}`}
            ></div>
            <span className="timeline-label">Sonuçlar</span>
          </div>
        </div>

        <div className="grid-3">
          <div className="stat-box">
            <div className="stat-value">{electionInfo.totalVoters || 0}</div>
            <div className="stat-label">Kayıtlı Seçmen</div>
          </div>
          <div className="stat-box">
            <div className="stat-value">{electionInfo.totalCommits || 0}</div>
            <div className="stat-label">Commit Sayısı</div>
          </div>
          <div className="stat-box">
            <div className="stat-value">{electionInfo.totalReveals || 0}</div>
            <div className="stat-label">Reveal Sayısı</div>
          </div>
        </div>
      </div>

      {/* Seçmen Durumu */}
      <div className="card">
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <span
            className={`badge ${
              voterStatus.registered ? "badge-success" : "badge-danger"
            }`}
          >
            {voterStatus.registered ? "✅ Kayıtlı" : "❌ Kayıtlı Değil"}
          </span>
          {voterStatus.committed && (
            <span className="badge badge-warning">📝 Commit Yapıldı</span>
          )}
          {voterStatus.revealed && (
            <span className="badge badge-success">✅ Reveal Yapıldı</span>
          )}
        </div>
      </div>

      {/* ─── COMMIT AŞAMASI UI ──────────────────────────────────────── */}
      {phase === 1 &&
        voterStatus.registered &&
        !voterStatus.committed && (
          <div className="card slide-up">
            <div className="card-header">
              <h3 className="card-title">📝 Taahhüt Gönder (Commit)</h3>
            </div>

            <p
              style={{
                color: "var(--text-secondary)",
                fontSize: "0.9rem",
                marginBottom: 16,
              }}
            >
              Adayınızı seçin, ardından sistemi bir şifre oluşturacaktır. Bu
              şifreyi güvenli bir yerde saklayın — Reveal aşamasında ihtiyacınız
              olacak!
            </p>

            {/* Aday Seçimi */}
            <div className="grid-3" style={{ marginBottom: 20 }}>
              {candidates.map((c) => (
                <div
                  key={c.id}
                  className={`candidate-card ${
                    selected === c.id ? "selected" : ""
                  }`}
                  onClick={() => setSelected(c.id)}
                >
                  <div className="candidate-id">Aday #{c.id}</div>
                  <div className="candidate-name">{c.name}</div>
                </div>
              ))}
            </div>

            {/* Şifre Üretimi */}
            {selected !== null && !secretGenerated && (
              <button
                className="btn btn-primary"
                onClick={handleGenerateSecret}
              >
                🔑 Gizli Şifre Oluştur
              </button>
            )}

            {secretGenerated && (
              <div className="secret-display">
                <p
                  style={{
                    fontWeight: 600,
                    color: "var(--accent-warning)",
                    marginBottom: 4,
                  }}
                >
                  ⚠️ Bu şifreyi mutlaka kaydedin!
                </p>
                <div className="secret-value">{secret}</div>
                <div
                  style={{
                    display: "flex",
                    gap: 12,
                    marginTop: 12,
                  }}
                >
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={handleDownloadSecret}
                  >
                    💾 Şifreyi İndir
                  </button>
                  <button
                    className="btn btn-success"
                    onClick={handleCommit}
                    disabled={loading}
                  >
                    {loading ? (
                      <span className="spinner"></span>
                    ) : (
                      "📤 Taahhüdü Gönder"
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

      {/* ─── REVEAL AŞAMASI UI ──────────────────────────────────────── */}
      {phase === 2 &&
        voterStatus.committed &&
        !voterStatus.revealed && (
          <div className="card slide-up">
            <div className="card-header">
              <h3 className="card-title">🔓 Oy Açıklama (Reveal)</h3>
            </div>
            <p
              style={{
                color: "var(--text-secondary)",
                fontSize: "0.9rem",
                marginBottom: 16,
              }}
            >
              Commit aşamasında seçtiğiniz adayın ID'sini ve gizli şifrenizi
              girin. Doğrulama başarılı olursa oyunuz sayılacaktır.
            </p>

            <div className="form-group">
              <label className="form-label">Aday ID</label>
              <select
                id="reveal-candidate-select"
                className="form-input"
                value={revealCandidateId}
                onChange={(e) => setRevealCandidateId(e.target.value)}
              >
                <option value="">Aday seçin...</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.id} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Gizli Şifre (Secret)</label>
              <input
                id="reveal-secret-input"
                className="form-input"
                type="text"
                placeholder="Commit aşamasındaki şifrenizi girin..."
                value={revealSecret}
                onChange={(e) => setRevealSecret(e.target.value)}
              />
              {loadSecret(STORAGE_KEY) && (
                <p
                  style={{
                    fontSize: "0.8rem",
                    color: "var(--accent-success)",
                    marginTop: 4,
                  }}
                >
                  ✅ Şifre tarayıcı belleğinden otomatik yüklendi.
                </p>
              )}
            </div>

            <button
              id="reveal-vote-btn"
              className="btn btn-success btn-lg"
              onClick={handleReveal}
              disabled={loading || !revealSecret || revealCandidateId === ""}
            >
              {loading ? (
                <span className="spinner"></span>
              ) : (
                "🔓 Oyu Doğrula ve Saydir"
              )}
            </button>
          </div>
        )}

      {/* Commit yapıldı, Reveal bekleniyor */}
      {phase === 1 && voterStatus.committed && (
        <div className="alert alert-info">
          📝 Taahhüdünüz kaydedildi. Reveal aşaması başladığında oyunuzu
          açıklayabilirsiniz.
        </div>
      )}

      {voterStatus.revealed && (
        <div className="alert alert-success">
          ✅ Oyunuz başarıyla doğrulandı ve sayıldı. Teşekkür ederiz!
        </div>
      )}

      {!voterStatus.registered && (
        <div className="alert alert-warning">
          ⚠️ Bu cüzdan adresi kayıtlı seçmen listesinde bulunmamaktadır.
        </div>
      )}
    </div>
  );
}
