import { useState, useEffect } from "react";
import {
  getDirectVotingContract,
  getCommitRevealVotingContract,
} from "../services/web3";

/**
 * Sonuç Paneli — Her iki seçim sözleşmesinin sonuçlarını görselleştirir.
 */
export default function ResultsPanel({ signer, refreshKey }) {
  const [directResults, setDirectResults] = useState([]);
  const [commitRevealResults, setCommitRevealResults] = useState([]);
  const [directInfo, setDirectInfo] = useState({});
  const [crInfo, setCrInfo] = useState({});
  const [activeResult, setActiveResult] = useState("direct");

  useEffect(() => {
    loadResults();
  }, [signer, refreshKey]);

  async function loadResults() {
    try {
      // Direct Voting Sonuçları
      const dContract = getDirectVotingContract(signer);
      const [dResults, dName, dTotal] = await Promise.all([
        dContract.getResults(),
        dContract.electionName(),
        dContract.totalVotes(),
      ]);
      setDirectResults(
        dResults.map((c) => ({
          id: Number(c.id),
          name: c.name,
          voteCount: Number(c.voteCount),
        }))
      );
      setDirectInfo({ name: dName, totalVotes: Number(dTotal) });

      // Commit-Reveal Voting Sonuçları
      const crContract = getCommitRevealVotingContract(signer);
      const [crResults, crName, crTotal] = await Promise.all([
        crContract.getResults(),
        crContract.electionName(),
        crContract.totalReveals(),
      ]);
      setCommitRevealResults(
        crResults.map((c) => ({
          id: Number(c.id),
          name: c.name,
          voteCount: Number(c.voteCount),
        }))
      );
      setCrInfo({ name: crName, totalVotes: Number(crTotal) });
    } catch (err) {
      console.error("Sonuç yükleme hatası:", err);
    }
  }

  function renderBars(results, totalVotes) {
    if (!results.length) {
      return (
        <div className="loading-overlay">
          <p>Henüz aday bulunmuyor.</p>
        </div>
      );
    }

    const maxVotes = Math.max(...results.map((r) => r.voteCount), 1);
    const winnerId =
      totalVotes > 0
        ? results.reduce((max, c) =>
            c.voteCount > max.voteCount ? c : max
          ).id
        : -1;

    return results.map((c) => {
      const pct = totalVotes > 0 ? (c.voteCount / totalVotes) * 100 : 0;
      const isWinner = c.id === winnerId && totalVotes > 0;

      return (
        <div key={c.id} className="result-bar-container slide-up">
          <div className="result-bar-header">
            <span className="result-bar-name">
              {isWinner && "🏆 "}
              {c.name}
            </span>
            <span className="result-bar-count">
              {c.voteCount} oy ({pct.toFixed(1)}%)
            </span>
          </div>
          <div className="result-bar-track">
            <div
              className={`result-bar-fill ${isWinner ? "winner" : ""}`}
              style={{ width: `${Math.max(pct, 0)}%` }}
            >
              {pct > 10 ? `${pct.toFixed(0)}%` : ""}
            </div>
          </div>
        </div>
      );
    });
  }

  const currentResults =
    activeResult === "direct" ? directResults : commitRevealResults;
  const currentInfo = activeResult === "direct" ? directInfo : crInfo;

  return (
    <div className="stack fade-in">
      {/* Sekme Seçici */}
      <div className="tabs" style={{ maxWidth: 500 }}>
        <button
          className={`tab ${activeResult === "direct" ? "active" : ""}`}
          onClick={() => setActiveResult("direct")}
        >
          🗳️ Doğrudan Oy Sonuçları
        </button>
        <button
          className={`tab ${activeResult === "commitreveal" ? "active" : ""}`}
          onClick={() => setActiveResult("commitreveal")}
        >
          🔐 Commit-Reveal Sonuçları
        </button>
      </div>

      {/* Sonuç Kartı */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              📊 {currentInfo.name || "Seçim Sonuçları"}
            </h2>
            <p className="card-subtitle">
              Toplam {currentInfo.totalVotes || 0} oy kullanıldı
            </p>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={loadResults}
          >
            🔄 Yenile
          </button>
        </div>

        {renderBars(currentResults, currentInfo.totalVotes || 0)}
      </div>
    </div>
  );
}
