import { useState, useEffect } from "react";
import { getDirectVotingContract, formatTimestamp } from "../services/web3";

/**
 * Doğrudan Oy Verme Paneli — Aday kartlarıyla oy seçimi ve gönderim.
 */
export default function DirectVotingPanel({ signer, address, refreshKey }) {
  const [candidates, setCandidates] = useState([]);
  const [selected, setSelected] = useState(null);
  const [electionInfo, setElectionInfo] = useState({});
  const [voterStatus, setVoterStatus] = useState({
    registered: false,
    voted: false,
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);

  function showMessage(text, type = "success") {
    setMessage({ text, type });
    setTimeout(() => setMessage(null), 5000);
  }

  // ─── Verileri Yükle ───────────────────────────────────────────────

  useEffect(() => {
    loadData();
  }, [signer, address, refreshKey]);

  async function loadData() {
    try {
      const contract = getDirectVotingContract(signer);

      const [name, start, end, results, isReg, hasV, totalV, totalVotes] =
        await Promise.all([
          contract.electionName(),
          contract.startTime(),
          contract.endTime(),
          contract.getResults(),
          contract.isRegistered(address),
          contract.hasVoted(address),
          contract.totalVoters(),
          contract.totalVotes(),
        ]);

      setElectionInfo({
        name,
        startTime: start,
        endTime: end,
        totalVoters: Number(totalV),
        totalVotes: Number(totalVotes),
        ended: Date.now() / 1000 > Number(end),
      });

      setCandidates(
        results.map((c) => ({
          id: Number(c.id),
          name: c.name,
          voteCount: Number(c.voteCount),
        }))
      );

      setVoterStatus({ registered: isReg, voted: hasV });
    } catch (err) {
      console.error("DirectVoting veri yükleme hatası:", err);
    }
  }

  // ─── Oy Ver ───────────────────────────────────────────────────────

  async function handleVote() {
    if (selected === null) return;
    setLoading(true);
    try {
      const contract = getDirectVotingContract(signer);
      const tx = await contract.vote(selected);
      await tx.wait();
      showMessage(
        `✅ Oyunuz "${candidates[selected]?.name}" için başarıyla kaydedildi!`
      );
      setSelected(null);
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

      {/* Seçim Bilgisi */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">🗳️ {electionInfo.name || "Seçim"}</h2>
            <p className="card-subtitle">Doğrudan Oy Verme Sistemi</p>
          </div>
          <span
            className={`badge ${
              electionInfo.ended ? "badge-danger" : "badge-success"
            }`}
          >
            {electionInfo.ended ? "⏹ Sona Erdi" : "🟢 Aktif"}
          </span>
        </div>

        <div className="grid-3">
          <div className="stat-box">
            <div className="stat-value">{electionInfo.totalVoters || 0}</div>
            <div className="stat-label">Kayıtlı Seçmen</div>
          </div>
          <div className="stat-box">
            <div className="stat-value">{electionInfo.totalVotes || 0}</div>
            <div className="stat-label">Kullanılan Oy</div>
          </div>
          <div className="stat-box">
            <div className="stat-value">{candidates.length}</div>
            <div className="stat-label">Aday Sayısı</div>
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
            {voterStatus.registered ? "✅ Kayıtlı Seçmen" : "❌ Kayıtlı Değil"}
          </span>
          {voterStatus.voted && (
            <span className="badge badge-info">🗳️ Oy Kullandı</span>
          )}
        </div>
      </div>

      {/* Aday Kartları */}
      {voterStatus.registered && !voterStatus.voted && !electionInfo.ended && (
        <>
          <h3 style={{ color: "var(--text-secondary)", fontSize: "0.9rem" }}>
            Oy vermek istediğiniz adayı seçin:
          </h3>
          <div className="grid-3">
            {candidates.map((c) => (
              <div
                key={c.id}
                className={`candidate-card slide-up ${
                  selected === c.id ? "selected" : ""
                }`}
                onClick={() => setSelected(c.id)}
              >
                <div className="candidate-id">Aday #{c.id}</div>
                <div className="candidate-name">{c.name}</div>
                {selected === c.id && (
                  <span
                    style={{
                      color: "var(--accent-primary)",
                      fontSize: "1.2rem",
                      marginTop: 8,
                    }}
                  >
                    ✓ Seçildi
                  </span>
                )}
              </div>
            ))}
          </div>

          <button
            id="direct-vote-btn"
            className="btn btn-success btn-lg"
            onClick={handleVote}
            disabled={selected === null || loading}
            style={{ alignSelf: "center" }}
          >
            {loading ? (
              <span className="spinner"></span>
            ) : (
              `🗳️ Oyumu Gönder${
                selected !== null ? ` — ${candidates[selected]?.name}` : ""
              }`
            )}
          </button>
        </>
      )}

      {voterStatus.voted && (
        <div className="alert alert-success">
          ✅ Oyunuz başarıyla kaydedildi. Teşekkür ederiz!
        </div>
      )}

      {!voterStatus.registered && (
        <div className="alert alert-warning">
          ⚠️ Bu cüzdan adresi kayıtlı seçmen listesinde bulunmamaktadır. Yöneticinizle iletişime geçin.
        </div>
      )}
    </div>
  );
}
