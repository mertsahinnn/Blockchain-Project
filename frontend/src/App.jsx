import { useState, useCallback } from "react";
import {
  connectWallet,
  onAccountChange,
  onChainChange,
  getAdminAddress,
} from "./services/web3";

import Navbar from "./components/Navbar";
import ConnectScreen from "./components/ConnectScreen";
import AdminPanel from "./components/AdminPanel";
import DirectVotingPanel from "./components/DirectVotingPanel";
import CommitRevealPanel from "./components/CommitRevealPanel";
import ZKVotingPanel from "./components/ZKVotingPanel";
import ResultsPanel from "./components/ResultsPanel";
import { getZKVotingContract } from "./services/web3";

/**
 * Ana uygulama bileşeni — Cüzdan yönetimi, sekme yönlendirmesi ve bileşen düzenleme.
 */
export default function App() {
  const [provider, setProvider] = useState(null);
  const [signer, setSigner] = useState(null);
  const [address, setAddress] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [activeTab, setActiveTab] = useState("direct");
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState(null);

  // ─── Cüzdan Bağlantısı ───────────────────────────────────────────

  async function handleConnect() {
    try {
      setError(null);
      const { provider: p, signer: s, address: a } = await connectWallet();
      setProvider(p);
      setSigner(s);
      setAddress(a);

      const adminAddr = getAdminAddress();
      const isAdm = a.toLowerCase() === adminAddr.toLowerCase();
      setIsAdmin(isAdm);

      if (isAdm) {
        setActiveTab("admin");
      }

      // Hesap değişikliği dinle
      onAccountChange((newAddr) => {
        if (newAddr) {
          window.location.reload();
        } else {
          setAddress(null);
          setSigner(null);
          setProvider(null);
        }
      });

      // Ağ değişikliği dinle
      onChainChange(() => {
        window.location.reload();
      });
    } catch (err) {
      setError(err.message);
    }
  }

  // ─── Veri Yenileme ────────────────────────────────────────────────

  const handleRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  // ─── Render ───────────────────────────────────────────────────────

  // Cüzdan bağlı değilse bağlantı ekranı göster
  if (!address) {
    return (
      <div className="app">
        <Navbar
          address={null}
          isAdmin={false}
          activeTab=""
          onTabChange={() => {}}
          onConnect={handleConnect}
        />
        {error && (
          <div className="container">
            <div className="alert alert-danger">❌ {error}</div>
          </div>
        )}
        <ConnectScreen onConnect={handleConnect} />
      </div>
    );
  }

  // Aktif sekmeye göre panel render et
  function renderPanel() {
    switch (activeTab) {
      case "admin":
        return <AdminPanel signer={signer} onRefresh={handleRefresh} />;
      case "direct":
        return (
          <DirectVotingPanel
            signer={signer}
            address={address}
            refreshKey={refreshKey}
          />
        );
      case "commitreveal":
        return (
          <CommitRevealPanel
            signer={signer}
            address={address}
            refreshKey={refreshKey}
          />
        );
      case "zkvoting": {
        const zkContract = getZKVotingContract(signer);
        return (
          <ZKVotingPanel
            contract={zkContract}
            account={address}
            isAdmin={isAdmin}
            candidates={[]}
            onRefresh={handleRefresh}
          />
        );
      }
      case "results":
        return <ResultsPanel signer={signer} refreshKey={refreshKey} />;
      default:
        return null;
    }
  }

  return (
    <div className="app">
      <Navbar
        address={address}
        isAdmin={isAdmin}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onConnect={handleConnect}
      />
      <main className="container">{renderPanel()}</main>
    </div>
  );
}
