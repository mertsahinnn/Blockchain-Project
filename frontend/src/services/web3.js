import { ethers } from "ethers";

/**
 * Web3 servisi — MetaMask bağlantısı, sözleşme etkileşimleri ve yardımcı fonksiyonlar.
 */

// ─── ABI ve Adres İçe Aktarımı ─────────────────────────────────────────
import DirectVotingABI from "../contracts/DirectVoting.json";
import CommitRevealVotingABI from "../contracts/CommitRevealVoting.json";
import ZKVotingABI from "../contracts/ZKVoting.json";
import deployedAddresses from "../contracts/deployed-addresses.json";

// ─── MetaMask Bağlantısı ────────────────────────────────────────────────

/**
 * MetaMask cüzdanı bağlar.
 * @returns {{ provider, signer, address }} Bağlantı nesneleri
 */
export async function connectWallet() {
  if (!window.ethereum) {
    throw new Error("MetaMask bulunamadı. Lütfen MetaMask eklentisini yükleyin.");
  }

  const provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  const signer = await provider.getSigner();
  const address = await signer.getAddress();

  return { provider, signer, address };
}

/**
 * Aktif hesabı dinler ve değişiklik callback'ini çağırır.
 */
export function onAccountChange(callback) {
  if (window.ethereum) {
    window.ethereum.on("accountsChanged", (accounts) => {
      callback(accounts[0] || null);
    });
  }
}

/**
 * Ağ değişikliğini dinler.
 */
export function onChainChange(callback) {
  if (window.ethereum) {
    window.ethereum.on("chainChanged", () => {
      callback();
    });
  }
}

// ─── Sözleşme Örnekleri ─────────────────────────────────────────────────

/**
 * DirectVoting sözleşme örneklerini döndürür (okuma ve yazma).
 */
export function getDirectVotingContract(signerOrProvider) {
  return new ethers.Contract(
    deployedAddresses.DirectVoting,
    DirectVotingABI.abi,
    signerOrProvider
  );
}

/**
 * CommitRevealVoting sözleşme örneklerini döndürür.
 */
export function getCommitRevealVotingContract(signerOrProvider) {
  return new ethers.Contract(
    deployedAddresses.CommitRevealVoting,
    CommitRevealVotingABI.abi,
    signerOrProvider
  );
}

/**
 * ZKVoting sözleşme örneklerini döndürür (ZK-SNARK anonim oylama).
 */
export function getZKVotingContract(signerOrProvider) {
  return new ethers.Contract(
    deployedAddresses.ZKVoting,
    ZKVotingABI.abi,
    signerOrProvider
  );
}

// ─── Yardımcı Fonksiyonlar ──────────────────────────────────────────────

/**
 * Adresi kısaltır: 0x1234...abcd
 */
export function shortenAddress(addr) {
  if (!addr) return "";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

/**
 * Commit hash'i oluşturur (sözleşmedeki keccak256 ile aynı).
 */
export function computeCommitment(candidateId, secret, voterAddress) {
  return ethers.solidityPackedKeccak256(
    ["uint256", "string", "address"],
    [candidateId, secret, voterAddress]
  );
}

/**
 * Rastgele gizli kelime (secret) üretir.
 */
export function generateSecret() {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Secret'ı localStorage'a kaydet.
 */
export function saveSecret(electionKey, secret) {
  localStorage.setItem(`blockvote_secret_${electionKey}`, secret);
}

/**
 * Secret'ı localStorage'dan oku.
 */
export function loadSecret(electionKey) {
  return localStorage.getItem(`blockvote_secret_${electionKey}`);
}

/**
 * Secret'ı dosya olarak indir.
 */
export function downloadSecret(secret, filename) {
  const blob = new Blob(
    [
      `BlockVote — Gizli Oy Şifreniz\n`,
      `═══════════════════════════════\n\n`,
      `Bu şifreyi güvenli bir yerde saklayın!\n`,
      `Reveal aşamasında oyunuzu doğrulamak için gerekecektir.\n\n`,
      `Şifre: ${secret}\n\n`,
      `Tarih: ${new Date().toLocaleString("tr-TR")}\n`,
    ],
    { type: "text/plain" }
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "blockvote-secret.txt";
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Admin adresini döndürür.
 */
export function getAdminAddress() {
  return deployedAddresses.admin;
}

/**
 * Unix timestamp'ı okunabilir biçime dönüştürür.
 */
export function formatTimestamp(ts) {
  if (!ts) return "—";
  const d = new Date(Number(ts) * 1000);
  return d.toLocaleString("tr-TR");
}
