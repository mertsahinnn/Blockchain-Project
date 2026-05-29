/**
 * Cüzdan bağlantısı istemi ekranı — MetaMask bağlı değilken gösterilir.
 */
export default function ConnectScreen({ onConnect }) {
  return (
    <div className="connect-screen fade-in">
      <div className="connect-icon">🗳️</div>
      <h1 className="connect-title">BlockVote'a Hoş Geldiniz</h1>
      <p className="connect-subtitle">
        Blockchain tabanlı şeffaf, denetlenebilir ve kurcalamaya dayanıklı
        elektronik seçim sistemi. Başlamak için MetaMask cüzdanınızı bağlayın.
      </p>
      <button className="btn btn-primary btn-lg" onClick={onConnect}>
        🦊 MetaMask ile Bağlan
      </button>
      <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 8 }}>
        Hardhat Ağı · Chain ID: 31337 · http://127.0.0.1:8545
      </p>
    </div>
  );
}
