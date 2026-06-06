import { shortenAddress } from "../services/web3";

/**
 * Üst navigasyon çubuğu — Marka, Tab menüsü ve cüzdan durumu.
 */
export default function Navbar({
  address,
  isAdmin,
  activeTab,
  onTabChange,
  onConnect,
}) {
  return (
    <nav className="navbar">
      {/* Sol: Marka */}
      <div className="navbar-brand">
        <span className="brand-icon">🗳️</span>
        <span className="brand-gradient">BlockVote</span>
      </div>

      {/* Orta: Sekmeler */}
      {address && (
        <div className="tabs">
          {isAdmin && (
            <button
              className={`tab ${activeTab === "admin" ? "active" : ""}`}
              onClick={() => onTabChange("admin")}
            >
              ⚙️ Yönetici Paneli
            </button>
          )}
          <button
            className={`tab ${activeTab === "direct" ? "active" : ""}`}
            onClick={() => onTabChange("direct")}
          >
            🗳️ Doğrudan Oy
          </button>
          <button
            className={`tab ${activeTab === "commitreveal" ? "active" : ""}`}
            onClick={() => onTabChange("commitreveal")}
          >
            🔐 Commit-Reveal
          </button>
          <button
            className={`tab tab-zk ${activeTab === "zkvoting" ? "active" : ""}`}
            onClick={() => onTabChange("zkvoting")}
          >
            ⚡ ZK-SNARK
          </button>
          <button
            className={`tab ${activeTab === "results" ? "active" : ""}`}
            onClick={() => onTabChange("results")}
          >
            📊 Sonuçlar
          </button>
        </div>
      )}

      {/* Sağ: Cüzdan */}
      <div className="navbar-right">
        {address ? (
          <div className="wallet-info">
            <span className="dot"></span>
            <span>{shortenAddress(address)}</span>
            {isAdmin && <span className="badge badge-warning">Admin</span>}
          </div>
        ) : (
          <button className="btn btn-primary" onClick={onConnect}>
            🦊 Cüzdanı Bağla
          </button>
        )}
      </div>
    </nav>
  );
}
