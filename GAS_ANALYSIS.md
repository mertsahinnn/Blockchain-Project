# Gas Analiz Raporu

> **Nasıl üretildi:** `REPORT_GAS=true npx hardhat test` komutu ile `hardhat-gas-reporter` aracılığıyla ölçüldü.  
> **Ağ:** Hardhat Local (EVM Paris, Solidity 0.8.20 + optimizer enabled, runs: 200)  
> **Block limit:** 60,000,000 gas

---

## Sözleşme Deploy Maliyetleri

| Sözleşme | Deploy Gas (Ort.) | % of Block Limit | Açıklama |
|----------|------------------|-----------------|---------|
| `DirectVoting` | **1,340,813** | 2.2% | Geleneksel whitelist tabanlı doğrudan oy |
| `CommitRevealVoting` | **1,632,907** | 2.7% | İki aşamalı gizli oylama (commit + reveal) |
| `MerkleVoting` | **1,301,692** | 2.2% | Merkle root tabanlı eligibility (en hafif deploy) |

> **Gözlem:** `MerkleVoting`, `DirectVoting`'den ~39,000 gas daha ucuz deploy edilir — constructor'a sadece `bytes32 merkleRoot` yazılır, voter mapping sıfır kayıt içerir.

---

## Fonksiyon Gas Maliyetleri

### DirectVoting

| Fonksiyon | Min Gas | Max Gas | Ortalama | Çağrı Sayısı |
|-----------|---------|---------|----------|-------------|
| `addCandidate` | 77,865 | 80,665 | **79,274** | 4 |
| `lockCandidates` | — | — | **48,571** | 3 |
| `registerVoter` | 52,583 | 69,695 | **58,293** | 6 |
| `batchRegisterVoters` | 57,400 | 145,319 | **103,156** | 5 |
| `vote` | 64,293 | 98,505 | **87,433** | 17 |
| `finalizeElection` | — | — | **41,133** | 2 |

### CommitRevealVoting

| Fonksiyon | Min Gas | Max Gas | Ortalama | Çağrı Sayısı |
|-----------|---------|---------|----------|-------------|
| `addCandidate` | 77,904 | 80,704 | **78,849** | 3 |
| `lockCandidates` | — | — | **48,571** | 3 |
| `registerVoter` | 52,628 | 69,740 | **58,336** | 3 |
| `batchRegisterVoters` | 96,117 | 120,696 | **102,262** | 4 |
| `commitVote` | 79,447 | 96,547 | **92,475** | 21 |
| `revealVote` | 70,077 | 104,325 | **94,960** | 11 |
| `finalizeElection` | — | — | **38,330** | 2 |

> **Commit-Reveal overhead:** `commitVote` (~92,475) + `revealVote` (~94,960) = ~187,435 gas toplam. `DirectVoting.vote` (~87,433) ile kıyaslandığında gizlilik için ödenen fiyat **~2.1×** daha fazla gas.

### MerkleVoting

| Fonksiyon | Min Gas | Max Gas | Ortalama | Çağrı Sayısı |
|-----------|---------|---------|----------|-------------|
| `addCandidate` | 77,901 | 80,701 | **78,838** | 3 |
| `lockCandidates` | — | — | **48,549** | 3 |
| `registerVoter` | **N/A** | **N/A** | **0** | 0 |
| `vote` (Merkle proof ile) | 67,031 | 100,418 | **87,642** | 13 |
| `finalizeElection` | — | — | **38,264** | 2 |

> **Merkle avantajı:** `registerVoter` fonksiyonu **hiç yok** — N seçmen için N adet `registerVoter` transaction maliyeti tamamen ortadan kalkar.

---

## Gas Karşılaştırması: Whitelist vs Merkle Tree Eligibility

Bu tablo, raporun **Section 4.3** ve **Section 3.6.2**'de tartışılan kavramsal farkı sayısal olarak gösterir.

### On-Chain Seçmen Kayıt Maliyeti

| Seçmen Sayısı | Whitelist (`registerVoter × N`) | MerkleVoting | Tasarruf |
|--------------|--------------------------------|--------------|---------|
| 10 seçmen | 10 × 58,293 = **582,930 gas** | **0 gas** | 582,930 gas |
| 100 seçmen | 100 × 58,293 = **5,829,300 gas** | **0 gas** | 5,829,300 gas |
| 1,000 seçmen | 1,000 × 58,293 = **58,293,000 gas** | **0 gas** | 58,293,000 gas |

> **Anahtar Gözlem:** MerkleVoting'de on-chain voter kayıt maliyeti **sıfır**. Seçmen eligibility'si, oy kullanma sırasında Merkle proof göndererek on-the-fly kanıtlanır. Tek sabit maliyet, deploy sırasında `merkleRoot`'un saklanmasıdır (1 × SSTORE ≈ 20,000 gas).

---

## Batch vs Tekli Kayıt Gas Karşılaştırması

`batchRegisterVoters` ile `registerVoter × N` arasındaki fark (her transaction için 21,000 gas base fee eklenir):

| Kayıt Yöntemi | 3 Seçmen İçin Gas | Açıklama |
|--------------|------------------|---------|
| `registerVoter` × 3 (ayrı tx) | ~3 × (21,000 + 58,293) = **237,879 gas** | Her tx ayrı base fee öder |
| `batchRegisterVoters([3 adres])` | 1 × (21,000 + 103,156) = **124,156 gas** | Tek tx, tek base fee |
| **Tasarruf** | **~113,723 gas (~48%)** | Rapordaki gas optimizasyonu |

---

## View Fonksiyonları (Gas Maliyeti Yok)

Aşağıdaki fonksiyonlar `view` olduğu için gas harcamaz (read-only):

| Fonksiyon | Sözleşme | Açıklama |
|-----------|---------|---------|
| `getResults()` | Hepsi | Tüm aday sonuçları |
| `getWinner()` | Hepsi | On-chain kazanan hesaplama |
| `getCandidateCount()` | Hepsi | Aday sayısı |
| `hasElectionEnded()` | Hepsi | Seçim bitti mi? |
| `getCurrentPhase()` | CommitReveal | Faz sorgulama (0/1/2/3) |
| `isEligible()` | MerkleVoting | Off-chain eligibility ön-kontrolü |

---

## Özet: Üç Mekanizma Karşılaştırması

| Kriter | DirectVoting | CommitRevealVoting | MerkleVoting |
|--------|-------------|-------------------|-------------|
| **Deploy gas** | 1,340,813 | 1,632,907 | **1,301,692** ✅ |
| **Seçmen kayıt** | 58,293/kişi | 58,336/kişi | **0** ✅ |
| **Oy verme** | 87,433 | commitVote+revealVote: 187,435 | 87,642 |
| **Oy gizliliği** | ❌ On-chain görünür | ✅ Commit-reveal ile kısmi gizlilik | ❌ On-chain görünür |
| **Seçmen privacy** | ❌ Adresler on-chain | ❌ Adresler on-chain | ✅ Sadece root on-chain |
| **Front-running koruması** | ❌ Yok | ✅ Commit hash | ❌ Yok |
| **Gas verimliliği** | Orta | En yüksek maliyet | **En düşük toplam** ✅ |

---

*Gas değerleri `gas-report.txt` dosyasından alınmıştır. Gerçek Ethereum mainnet değerleri için:  
`gas × gas_price (gwei) × ETH/USD` formülü ile hesaplanabilir.*
