import { useState } from "react";
import {
  getDirectVotingContract,
  getCommitRevealVotingContract,
  formatTimestamp,
} from "../services/web3";

/**
 * Yönetici Paneli — Aday ekleme, seçmen kayıt etme, seçim durumu izleme.
 */
export default function AdminPanel({ signer, onRefresh }) {
  const [candidateName, setCandidateName] = useState("");
  const [voterAddress, setVoterAddress] = useState("");
  const [contractType, setContractType] = useState("direct");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);

  function showMessage(text, type = "success") {
    setMessage({ text, type });
    setTimeout(() => setMessage(null), 5000);
  }

  function getContract() {
    return contractType === "direct"
      ? getDirectVotingContract(signer)
      : getCommitRevealVotingContract(signer);
  }

  // ─── Aday Ekleme ────────────────────────────────────────────────────

  async function handleAddCandidate(e) {
    e.preventDefault();
    if (!candidateName.trim()) return;
    setLoading(true);
    try {
      const contract = getContract();
      const tx = await contract.addCandidate(candidateName.trim());
      await tx.wait();
      showMessage(`✅ Aday "${candidateName.trim()}" başarıyla eklendi.`);
      setCandidateName("");
      onRefresh();
    } catch (err) {
      showMessage(`❌ Hata: ${err.reason || err.message}`, "danger");
    }
    setLoading(false);
  }

  // ─── Seçmen Kaydı ──────────────────────────────────────────────────

  async function handleRegisterVoter(e) {
    e.preventDefault();
    if (!voterAddress.trim()) return;
    setLoading(true);
    try {
      const contract = getContract();
      const tx = await contract.registerVoter(voterAddress.trim());
      await tx.wait();
      showMessage(`✅ Seçmen ${voterAddress.slice(0, 10)}... başarıyla kaydedildi.`);
      setVoterAddress("");
      onRefresh();
    } catch (err) {
      showMessage(`❌ Hata: ${err.reason || err.message}`, "danger");
    }
    setLoading(false);
  }

  return (
    <div className="stack fade-in">
      {/* Mesaj */}
      {message && (
        <div className={`alert alert-${message.type}`}>{message.text}</div>
      )}

      {/* Sözleşme Seçici */}
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">⚙️ Yönetici Kontrol Paneli</h2>
        </div>
        <div className="form-group">
          <label className="form-label">Hedef Sözleşme</label>
          <div className="tabs" style={{ maxWidth: 400 }}>
            <button
              className={`tab ${contractType === "direct" ? "active" : ""}`}
              onClick={() => setContractType("direct")}
            >
              Doğrudan Oy
            </button>
            <button
              className={`tab ${contractType === "commitreveal" ? "active" : ""}`}
              onClick={() => setContractType("commitreveal")}
            >
              Commit-Reveal
            </button>
          </div>
        </div>
      </div>

      <div className="grid-2">
        {/* Aday Ekleme */}
        <div className="card slide-up">
          <div className="card-header">
            <h3 className="card-title">📋 Aday Ekle</h3>
          </div>
          <form onSubmit={handleAddCandidate}>
            <div className="form-group">
              <label className="form-label">Aday İsmi</label>
              <input
                id="admin-candidate-name"
                className="form-input"
                type="text"
                placeholder="Aday ismini girin..."
                value={candidateName}
                onChange={(e) => setCandidateName(e.target.value)}
                disabled={loading}
              />
            </div>
            <button
              id="admin-add-candidate-btn"
              className="btn btn-primary"
              type="submit"
              disabled={loading || !candidateName.trim()}
            >
              {loading ? <span className="spinner"></span> : "➕ Aday Ekle"}
            </button>
          </form>
        </div>

        {/* Seçmen Kayıt */}
        <div className="card slide-up">
          <div className="card-header">
            <h3 className="card-title">👥 Seçmen Kaydet</h3>
          </div>
          <form onSubmit={handleRegisterVoter}>
            <div className="form-group">
              <label className="form-label">Seçmen Cüzdan Adresi</label>
              <input
                id="admin-voter-address"
                className="form-input"
                type="text"
                placeholder="0x..."
                value={voterAddress}
                onChange={(e) => setVoterAddress(e.target.value)}
                disabled={loading}
              />
            </div>
            <button
              id="admin-register-voter-btn"
              className="btn btn-success"
              type="submit"
              disabled={loading || !voterAddress.trim()}
            >
              {loading ? <span className="spinner"></span> : "✅ Seçmen Kaydet"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
