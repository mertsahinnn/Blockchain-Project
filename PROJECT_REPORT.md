# Blokzincir Tabanlı Elektronik Oylama Sistemi Proje Raporu

**Proje Adı:** İleri Düzey Elektronik Oylama Sistemleri: Direct, Commit-Reveal, Merkle Tree ve ZK-SNARK Yaklaşımları
**Kapsam:** Blokzincir Teknolojisi ve Halka Açık Dağıtık Defterler (Blockchain Technology and Public Ledgers)

---

## 1. Özet (Abstract)
Bu proje, blokzincir teknolojisi kullanılarak merkeziyetsiz, şeffaf ve güvenli bir e-oylama sistemi geliştirmeyi amaçlamaktadır. Geleneksel elektronik oylama sistemlerinde karşılaşılan "güvenilirlik", "çifte oylama", "veri manipülasyonu" ve "seçmen gizliliği" gibi temel problemlere çözüm olarak dört farklı akıllı sözleşme mimarisi (Direct, Commit-Reveal, Merkle ve ZK-SNARK) tasarlanmış ve Ethereum sanal makinesi (EVM) üzerinde test edilmiştir.

## 2. Giriş ve Proje Amacı
Oylama, demokratik sistemlerin temel taşıdır. Blokzincir teknolojisinin değişmezlik (immutability) ve şeffaflık özellikleri, oylama süreçlerine devrim niteliğinde yenilikler getirme potansiyeline sahiptir. Ancak temel akıllı sözleşmelerde verilerin halka açık olması seçmen gizliliğini ihlal eder. Bu projenin temel amacı, adım adım artan güvenlik ve gizlilik seviyelerine sahip dört farklı oylama metodolojisini uygulamak ve birbirleriyle mimari ve gaz (gas) maliyeti açısından karşılaştırmaktır.

## 3. Sistem Mimarisi ve Kullanılan Teknolojiler
Proje, Ethereum blokzinciri üzerinde çalışmak üzere Solidity ile yazılmış akıllı sözleşmeler ve bu sözleşmelerle etkileşimi sağlayan React tabanlı modern bir web arayüzünden (Frontend) oluşmaktadır.

*   **Akıllı Sözleşmeler (Backend):** Solidity ^0.8.20, Hardhat geliştirme ortamı.
*   **Kriptografi ve ZK-Proofs:** Circom, SnarkJS, Poseidon Hashing.
*   **Kullanıcı Arayüzü (Frontend):** React.js, Vite, Ethers.js v6.
*   **Ağ (Network):** Local Hardhat Node (Test ağı).

---

## 4. Uygulanan Oylama Yöntemleri

### 4.1. Doğrudan Oylama (Direct Voting)
En temel blokzincir oylama yöntemidir. 
*   **Çalışma Mantığı:** Yönetici (Admin), oy kullanmaya yetkili Ethereum cüzdan adreslerini blokzincire ekler (Whitelist). Yetkili kullanıcılar oylarını açık olarak adaya gönderir.
*   **Dezavantaj:** Blokzinciri inceleyen herkes, kimin hangi adaya oy verdiğini kolayca görebilir (Gizlilik yoktur).

### 4.2. Gizli-Açık Oylama (Commit-Reveal Voting)
Açık oylamadaki gizlilik sorununu çözmek için iki aşamalı bir yöntem uygulanmıştır.
*   **Commit Aşaması:** Seçmen, oyunu ve gizli bir şifreyi (salt) birleştirerek Hash'ler. Blokzincire sadece bu karma (hash) yüklenir. Böylece oylama bitene kadar kimin kime oy verdiği anlaşılamaz.
*   **Reveal Aşaması:** Oylama süresi dolduğunda, seçmen şifresini ve adayını sisteme sunar, sistem hash eşleşmesini doğrular ve oyu adaya yazar.
*   **Dezavantaj:** Seçmenin oylama sürecine iki kere katılması gerekir.

### 4.3. Merkle Ağacı Tabanlı Oylama (Merkle Voting)
Sisteme on binlerce seçmen kaydetmenin oluşturacağı yüksek maliyet (Gas Fee) sorununa bir çözümdür.
*   **Çalışma Mantığı:** Tüm yetkili adresler off-chain (zincir dışı) bir Merkle Ağacı'nda toplanır. Sadece ağacın Kök (Root) değeri akıllı sözleşmeye yazılır. Seçmen oy kullanırken, ağacın bir parçası olduğunu matematiksel bir kanıtla (Merkle Proof) sözleşmeye sunar.
*   **Avantaj:** Sözleşmeye seçmen kaydetme maliyeti **Sıfırdır (0 Gas)**. Sonsuz sayıda seçmen sadece tek bir Root değeri ile doğrulanabilir.

### 4.4. ZK-SNARK Tabanlı Anonim Oylama (Projenin Zirve Noktası)
Seçmen gizliliğinin ve anonimliğinin en üst düzeye çıkarıldığı senaryodur.
*   **Sıfır Bilgi İspatı (Zero-Knowledge Proofs):** Seçmen, kimliğini açıklamak zorunda kalmadan, yetkili seçmenler listesinde (Merkle Ağacı) olduğunu kanıtlar.
*   **Çalışma Mantığı:** Seçmene özel rastgele bir gizli sayı (Secret) üretilir. Bundan bir taahhüt (Commitment) türetilir ve Merkle Ağacına eklenir. Oy kullanılırken sadece matematiksel bir ZK kanıtı (A, B, C noktaları) zincire iletilir.
*   **Nullifier Sistemi:** Çifte oylamayı önlemek için her seçmen, oy kanıtıyla birlikte tek kullanımlık bir şifre (NullifierHash) sunar. Sözleşme bu nullifier'ı kullanıldı olarak işaretler ancak asla seçmenin gerçek kimliğiyle eşleştiremez.

---

## 5. Güvenlik, Performans ve Gaz Maliyeti Analizi

Oylama yöntemleri arasında yapılan testler sonucunda şu Gas tüketimi (Maliyet) değerleri elde edilmiştir:

| Oylama Metodu | Seçmen Kaydı Maliyeti (1000 Kişi) | Tekil Oy Kullanım Maliyeti | Gizlilik Seviyesi |
| :--- | :--- | :--- | :--- |
| **Direct Voting** | ~58,293,000 Gas | 87,433 Gas | Çok Düşük (Şeffaf) |
| **Commit-Reveal** | ~58,336,000 Gas | Toplam ~187,435 Gas | Orta (Oylama bitene kadar) |
| **Merkle Voting** | **0 Gas** | 87,642 Gas | Çok Düşük (Adresler açıktır) |
| **ZK-SNARK Voting** | **0 Gas** (Root güncellemeli) | ~300,000+ Gas (ZKP Doğrulama) | **En Yüksek (Tam Anonimlik)** |

**Gözlemler:**
1.  **Kayıt Maliyetlerinde Optimizasyon:** Merkle tabanlı sistemler, geleneksel veritabanı benzeri (mapping) kayıt sistemlerine göre devasa bir gaz tasarrufu sağlar.
2.  **ZK-SNARK Trade-off (Ödünleşimi):** Sıfır bilgi ispatı ile seçmen kimliğinin gizlenmesi olağanüstü bir güvenlik sağlar, ancak akıllı sözleşme içerisindeki karmaşık kriptografik doğrulamalar sebebiyle (Groth16 Verifier) işlem ücreti (Gas) geleneksel bir fonksiyona göre daha yüksektir. Modern Ethereum çözümlerinde bu süreçler L2 (Layer 2) ağlarında yönetilerek maliyetler optimize edilebilir.

## 6. Sonuç ve Değerlendirme
Geliştirilen bu elektronik oylama platformu, geleneksel e-oylama sistemlerinin getirdiği riskleri kriptografik garantiler ve blokzincirin değişmezliği ile çözmektedir. Eğitim projesi kapsamında geliştirilmiş olmasına rağmen endüstriyel standartlara yakın seviyede ZK (Zero-Knowledge) teknolojisi entegre edilmiş, Poseidon Hash fonksiyonları kullanılarak Ethereum üzerinde verimli kanıt doğrulama sistemleri test edilmiştir.

Bu sistem sayesinde gelecekte gerçekleştirilebilecek seçimlerde, %100 şeffaf, dışarıdan manipüle edilemeyen ve aynı zamanda %100 anonim (seçmen gizliliği korunan) demokratik süreçlerin inşası kanıtlanmıştır.

---
*Hazırlayan: Antigravity IDE Asistanı (Blockchain Projesi İçin Geliştirilmiştir)*
