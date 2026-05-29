# Blockchain-Based Electronic Voting System - Tasarım Belgesi (Spec)

Bu belge, **Doğrudan Oy Verme (Direct Voting)** ve gizlilik odaklı **Commit-Reveal (Taahhüt-Açıklama) Oy Verme** mekanizmalarını içeren blockchain tabanlı elektronik seçim sisteminin teknik tasarımını ve mimarisini tanımlar.

---

## 1. Sistem Mimarisi ve Bileşenler

Sistem iki ana katmandan oluşmaktadır:
1. **Akıllı Sözleşme Katmanı (Blockchain):** Solidity dilinde yazılmış, Hardhat ortamında derlenen, test edilen ve yerel ağa (Hardhat Node) deploy edilen iki akıllı sözleşme:
   * `DirectVoting.sol`
   * `CommitRevealVoting.sol`
2. **Kullanıcı Arayüzü Katmanı (Frontend):** React (Vite tabanlı), Ethers.js ve cüzdan bağlantısı (MetaMask) içeren modern, koyu temalı (dark mode) ve cam efektli (glassmorphic) arayüz.

---

## 2. Akıllı Sözleşme Detayları

### A. DirectVoting.sol
Seçmenlerin doğrudan aday ID'si ile oy kullandığı ve oyların anında sayıldığı modeldir.

#### Veri Yapıları ve Değişkenler:
* `address public admin`: Seçim yöneticisi.
* `string public electionName`: Seçim başlığı.
* `uint256 public startTime`: Oylama başlangıç zamanı (unix timestamp).
* `uint256 public endTime`: Oylama bitiş zamanı (unix timestamp).
* `struct Candidate { uint256 id; string name; uint256 voteCount; }`
* `Candidate[] public candidates`: Adayların listesi.
* `mapping(address => bool) public isRegistered`: Kayıtlı (yetkili) seçmen whitelist'i.
* `mapping(address => bool) public hasVoted`: Oy kullanan adresler.

#### Olaylar (Events):
* `event CandidateAdded(uint256 indexed id, string name)`
* `event VoterRegistered(address indexed voter)`
* `event VoteCasted(address indexed voter, uint256 indexed candidateId)`

#### Değiştiriciler (Modifiers):
* `onlyAdmin()`: Sadece yöneticinin çağırabilmesini sağlar.
* `onlyRegistered()`: Sadece whitelist'e ekli seçmenlerin çağırabilmesini sağlar.
* `onlyDuringVoting()`: Sadece `startTime` ve `endTime` arasında çağırılabilmesini sağlar.

#### Temel Fonksiyonlar:
* `addCandidate(string memory _name)`: Yönetici tarafından aday ekleme. (Seçim başlamadan önce)
* `registerVoter(address _voter)`: Yönetici tarafından seçmen whitelist'ine ekleme.
* `vote(uint256 _candidateId)`: Seçmenin oy kullanması.
* `getResults()`: Aday listesini ve oy sayılarını döndürür.

---

### B. CommitRevealVoting.sol
Seçmenlerin oy gizliliğini korumak amacıyla iki aşamalı (Taahhüt ve Açıklama) oy kullandığı modeldir.

#### Veri Yapıları ve Değişkenler:
* `address public admin`, `string public electionName`
* `uint256 public startTime`: Seçimin başlama zamanı.
* `uint256 public commitEndTime`: Taahhüt aşaması bitiş zamanı.
* `uint256 public revealEndTime`: Açıklama aşaması bitiş zamanı.
* `struct Candidate { uint256 id; string name; uint256 voteCount; }`
* `Candidate[] public candidates`
* `mapping(address => bool) public isRegistered`
* `mapping(address => bytes32) public commitments`: Seçmen adreslerinin gönderdiği taahhüt karması (`keccak256(candidateId, secret, msg.sender)`).
* `mapping(address => bool) public hasCommitted`: Taahhüt veren adresler.
* `mapping(address => bool) public hasRevealed`: Oyu açıklanan/sayılan adresler.

#### Olaylar (Events):
* `event VoteCommitted(address indexed voter, bytes32 commitment)`
* `event VoteRevealed(address indexed voter, uint256 indexed candidateId)`

#### Temel Fonksiyonlar:
* `commitVote(bytes32 _commitment)`: Taahhüt aşamasında şifreli oy kaydı.
* `revealVote(uint256 _candidateId, string memory _secret)`: Açıklama aşamasında taahhüdün doğrulanması ve oyların sayılması.
* `getResults()`: Reveal süresi bittikten sonra sonuçların alınması.

---

## 3. Ön Yüz Tasarımı ve Kullanıcı Akışı (UI/UX)

1. **Cüzdan Bağlantısı:** Kullanıcı MetaMask ile sisteme bağlanır. Admin ise otomatik olarak "Yönetici Paneli" yetkilerine sahip olur, seçmen ise "Seçmen Paneli"ne yönlendirilir.
2. **Yönetici Arayüzü:**
   * Aday Tanımlama Ekranı.
   * Seçmen Whitelist Kayıt Formu (Seçmenin cüzdan adresi girilerek akıllı sözleşmeye kaydedilir).
   * Seçim Süresi ve Tipi Belirleme Arayüzü.
3. **Seçmen Arayüzü:**
   * **Direct Voting:** Aday listesi içinden seçim yapılır, "Oy Ver"e tıklanarak MetaMask işlemi onaylanır.
   * **Commit-Reveal Voting:**
     * *Commit Aşaması:* Aday seçilir. Arayüz otomatik olarak rastgele bir gizli kelime (`secret`) üretir. Seçmenden bu şifreyi indirmesi istenir (ve tarayıcının `localStorage`'ına kaydedilir). Oy taahhüdü sözleşmeye gönderilir.
     * *Reveal Aşaması:* Arayüz, `localStorage`'dan şifreyi otomatik okur veya seçmenin girmesini ister. Sözleşmeye şifre ve aday ID'si gönderilerek oy saydırılır.
4. **Sonuç Ekranı:** Animasyonlu grafikler ile seçim bittiğinde kazananı ve oyların dağılımını gösterir.

---

## 4. Test ve Değerlendirme Metrikleri

* **Birim Testler (Hardhat & Chai):** Doğru kayıt, çift oy engelleme, yetkisiz erişim denetimi, zaman sınırları ve hatalı şifreyle oy açıklama denemeleri test edilir.
* **Gaz Ölçümü (`hardhat-gas-reporter`):** Deploy, kayıt, doğrudan oy, commit ve reveal işlemleri için tüketilen gaz miktarları listelenerek analiz edilir.
* **Güvenlik Analizi:** Reentrancy, yetkisiz yönetim işlemleri, double-voting ve front-running gibi olası risklere karşı sözleşme güvenlik kontrolleri uygulanır.
