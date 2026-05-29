# Proje Uygulama Planı (plan.md)

Bu dosya, **Blockchain Tabanlı Elektronik Seçim Sistemi** projesinin geliştirme adımlarını, fazlarını ve her fazın detaylı kontrol listesini içerir. Proje `blockchain/` (Hardhat/Solidity) ve `frontend/` (React/Vite) olarak iki ana klasörde geliştirilecektir.

---

## 📅 FAZ ZAMAN ÇİZELGESİ VE DETAYLAR

### 🛠️ FAZ 1: Geliştirme Ortamının Kurulması ve İskelet Yapı ✅
Bu aşamada Hardhat ve React projeleri oluşturulup birbirine bağlandı.

*   [x] **Kök Dizin Yapılandırması:** `blockchain/` ve `frontend/` dizinleri oluşturuldu.
*   [x] **Hardhat Projesinin Kurulması (`blockchain/`):**
    *   `package.json` ve `hardhat.config.js` yapılandırıldı.
    *   Solidity `^0.8.20`, optimizer aktif, gas reporter entegrasyonu.
*   [x] **React Projesinin Kurulması (`frontend/`):**
    *   `package.json`, `vite.config.js`, `index.html` oluşturuldu.
    *   Ethers.js v6 bağımlılığı eklendi.
*   [x] **Konfigürasyon Bağlantıları:** `scripts/copy-artifacts.js` betiği — ABI dosyalarını otomatik olarak `frontend/src/contracts/` klasörüne kopyalar.

---

### 📝 FAZ 2: Akıllı Sözleşmelerin (Solidity) Yazılması ✅

*   [x] **`DirectVoting.sol` Kodlandı:**
    *   `admin`, `startTime`, `endTime`, `electionName`, `Candidate` struct.
    *   `addCandidate`, `registerVoter`, `vote`, `getResults`, `hasElectionEnded`.
    *   `onlyAdmin`, `onlyRegistered`, `onlyDuringVoting` modifier'ları.
    *   `CandidateAdded`, `VoterRegistered`, `VoteCasted` event'leri.
*   [x] **`CommitRevealVoting.sol` Kodlandı:**
    *   İki fazlı zaman sistemi: `commitEndTime`, `revealEndTime`.
    *   `commitVote(bytes32)` — keccak256 hash taahhüdü.
    *   `revealVote(uint256, string)` — hash doğrulaması ve oy sayımı.
    *   `getCurrentPhase()` — 0/1/2/3 faz döndürür.
    *   `onlyDuringCommitPhase`, `onlyDuringRevealPhase` modifier'ları.

---

### 🚀 FAZ 3: Deploy Betikleri ve Hardhat Yapılandırması ✅

*   [x] **`scripts/deploy.js` Yazıldı:**
    *   `DirectVoting` — 1 saat süreli, 3 örnek aday, 3 seçmen.
    *   `CommitRevealVoting` — 30dk commit + 30dk reveal, 2 aday, 3 seçmen.
    *   Sözleşme adresleri `frontend/src/contracts/deployed-addresses.json` dosyasına yazılıyor.
    *   ABI kopyalama betiği deploy sonrası otomatik çağrılıyor.

---

### 🧪 FAZ 4: Birim Testleri (Unit Tests) ve Gaz Analizleri ✅

*   [x] **`DirectVoting.test.js` Yazıldı (15 test senaryosu):**
    *   Admin ataması, yetki kontrolleri.
    *   Seçmen whitelist: kayıt, mükerrer kayıt engelleme, event doğrulama.
    *   Oy verme: geçerli oy, çift oy engelleme, geçersiz aday, zaman sınırları.
    *   Sonuçlar: aday sayısı ve oy dağılımı doğrulaması.
*   [x] **`CommitRevealVoting.test.js` Yazıldı (18 test senaryosu):**
    *   Commit aşaması: doğru commit, mükerrer commit engelleme, boş hash reddi, süre aşımı.
    *   Reveal aşaması: doğru reveal, yanlış şifre reddi, yanlış aday reddi, mükerrer reveal engelleme, commit'siz reveal engelleme.
    *   Zaman kontrolleri: commit sırasında reveal deneme, reveal süresi aşımı.
    *   Faz/sonuç: `getCurrentPhase` doğrulaması, çoklu seçmen oy sayımı.

---

### 🎨 FAZ 5: React Ön Yüz (Frontend) Geliştirme (UI/UX) ✅

*   [x] **Tasarım Sistemi (`index.css`):** Koyu tema, glassmorphism kartlar, gradyan butonlar, animasyonlu timeline, responsive grid, mikro-animasyonlar.
*   [x] **Web3 Servisi (`services/web3.js`):** MetaMask bağlantısı, sözleşme örnekleri, commit hash hesaplama, secret üretme/kaydetme/indirme.
*   [x] **Bileşenler:**
    *   `Navbar.jsx` — Marka, rol tabanlı sekmeler, cüzdan durumu.
    *   `ConnectScreen.jsx` — Cüzdan bağlantı ekranı.
    *   `AdminPanel.jsx` — Aday ekleme, seçmen kayıt, sözleşme seçici.
    *   `DirectVotingPanel.jsx` — İstatistikler, aday kartları, tek tıkla oy verme.
    *   `CommitRevealPanel.jsx` — İki aşamalı gizli oylama (secret üretme, indirme, commit, reveal).
    *   `ResultsPanel.jsx` — Animasyonlu bar grafik sonuç görselleştirme.
*   [x] **`App.jsx`:** Cüzdan yönetimi, admin tespiti, sekme yönlendirmesi, hesap/ağ değişikliği dinleme.

---

### 🔍 FAZ 6: Manuel Test, Hata Giderme ve Verifikasyon ✅

*   [x] `blockchain/` klasöründe `npm install` çalıştırılması (ERESOLVE hatası giderildi).
*   [x] `npx hardhat compile` ile sözleşmelerin derlenmesi (Doğrudan Node CLI üzerinden).
*   [x] `npx hardhat test` ile tüm testlerin (46 adet) geçtiğinin doğrulanması.
*   [x] `npx hardhat run scripts/deploy.js` ile deploy yapılarak `deployed-addresses.json` ve ABI dosyalarının frontend'e aktarılması.
*   [x] `frontend/` klasöründe `npm install` ve `npm run build` ile build/bağımlılık kontrollerinin yapılması.
*   [ ] `npx hardhat node` ile yerel ağ başlatılması.
*   [ ] `npx hardhat run scripts/deploy.js --network localhost` ile deploy.
*   [ ] MetaMask'ta Hardhat ağı eklenmesi (http://127.0.0.1:8545, Chain ID: 31337).
*   [ ] Admin hesabı ile aday ve seçmen kaydı yapılması.
*   [ ] Farklı hesaplarla doğrudan ve commit-reveal oylama akışlarının test edilmesi.

---

## 📁 PROJE DOSYA YAPISI

```
Project - 1/
├── blockchain/
│   ├── contracts/
│   │   ├── DirectVoting.sol
│   │   └── CommitRevealVoting.sol
│   ├── scripts/
│   │   ├── deploy.js
│   │   └── copy-artifacts.js
│   ├── test/
│   │   ├── DirectVoting.test.js
│   │   └── CommitRevealVoting.test.js
│   ├── hardhat.config.js
│   ├── package.json
│   └── .gitignore
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Navbar.jsx
│   │   │   ├── ConnectScreen.jsx
│   │   │   ├── AdminPanel.jsx
│   │   │   ├── DirectVotingPanel.jsx
│   │   │   ├── CommitRevealPanel.jsx
│   │   │   └── ResultsPanel.jsx
│   │   ├── services/
│   │   │   └── web3.js
│   │   ├── contracts/          ← (deploy sonrası ABI dosyaları gelir)
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── index.html
│   ├── vite.config.js
│   ├── package.json
│   └── .gitignore
├── docs/superpowers/specs/
│   └── 2026-05-29-voting-system-design.md
└── plan.md
```
