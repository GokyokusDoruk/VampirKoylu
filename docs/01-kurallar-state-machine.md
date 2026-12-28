# Task 1 — Kurallar, State Machine ve Edge-Case Analizi

> Durum: **ONAYLANDI (v3).** Tüm kararlar §9'da.
> Bu belge kod içermez; motorun uyacağı sözleşmedir.

---

## 0. Temel ilkeler

1. **Sunucu otoritesi.** Kurallar, sayaçlar ve rastgelelik sunucuda çalışır. Telefonlar yalnızca niyet gönderir (`oyVer`, `hedefSeç`, `avcıAteş`…).
2. **Oyuncuya özel görünüm.** Sunucu hiçbir telefona tam oyun durumunu göndermez; herkes yalnızca görmeye hakkı olanı alır.
3. **Saf, deterministik motor.** `(durum, olay) → yeni durum`. Rastgelelik oyun başı üretilen tohumdan (seed) gelir; her oyun tekrar oynatılabilir ve test edilebilir.
4. **Zincirler atomik.** Bir ölüm zinciri bitmeden kazanma kontrolü yapılmaz, başka aksiyon kabul edilmez.
5. **Anlatıcı (narrator) = oyunu kuranın telefonu.** Tüm sesli anonslar yalnızca bu telefondan çalar. Sıra, süre ve anons tetiklemesi sunucudan gelir; anlatıcı telefonu yalnızca "şu anonsu çal" komutunu uygular.
6. **Kanıt yok.** Gece sonuçları yalnızca o tur boyunca, yalnızca aksiyonu yapanın ekranında görünür. Gündüz hiçbir telefonda gizli bilgi kalmaz; herkesin ekranı köylü ekranıyla aynıdır.

---

## 1. Rol dağılımı (düzeltilmiş)

Sevgililer **ayrı rol slotudur** (2 oyuncuya "Sevgili" kartı verilir). Orijinal tabloda 9–11 kişi satırlarının toplamı tutmadığı için düzeltildi; 12 ve sonrası aynen korundu.

| Kişi | V | Duktur | Polis | Yedek K. | Enişte | Bekçi | Sarhoş | Avcı | Sevgili | Köylü |
|---|---|---|---|---|---|---|---|---|---|---|
| 4 | 1 | 1 | 1 | | | | | | | 1 |
| 5 | 1 | 1 | 1 | | 1 | | | | | 1 |
| 6 | 1 | 1 | 1 | | 1 | 1 | | | | 1 |
| 7 | 2 | 1 | 1 | | 1 | 1 | 1 | | | |
| 8 | 2 | 1 | 1 | | 1 | 1 | 1 | 1 | | |
| 9 | 2 | 1 | 1 | | 1 | 1 | 1 | 1 | | 1 |
| 10 | 2 | 1 | 1 | | 1 | 1 | 1 | 1 | 2 | |
| 11 | 2 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 2 | |
| 12 | 3 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 2 | |
| 13–16 | 3 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 2 | N−12 |
| 17–20 | 4 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 2 | N−13 |

Host rol setini değiştirebilir; doğrulama: en az 1 vampir, vampirler oyuncuların yarısından az, Sevgili 0 ya da 2.

---

## 2. Roller

| Rol | Takım | Ölünce ekranda | Gece turu | Kısıtlar |
|---|---|---|---|---|
| Vampir | Vampir | VAMPİR | Evet — ortak oylama | Vampir arkadaşını seçemez. |
| Köylü | Köylü | KÖYLÜ | — | |
| Duktur | Köylü | KÖYLÜ *(S1)* | Evet | Kendini koruyamaz; önceki gece koruduğunu koruyamaz; yalnızca vampire karşı korur. |
| Polis | Köylü | KÖYLÜ *(S1)* | Evet | Sonuç: yalnızca "Vampir" / "Köylü". |
| Yedek Polis | Köylü | KÖYLÜ | — | Polis ölünce ya da o gece kahvedeyken sorguyu devralır (§18). Polis turunda Polis'le birlikte gözünü açar ve birbirlerini tanırlar; Polis görevdeyken seçim yapmaz, Polis de onu sorgulayamaz. Kaos gecesinde tanışma ekranda yazar. |
| Küçük Enişte | Köylü | KÜÇÜK ENİŞTE | — | Ölünce intikam hedefi seçer (§5). |
| Bekçi | Köylü | KÖYLÜ *(S1)* | Evet | Kendini seçemez. Hedefe gelenlerden rastgele birinin **adını** görür. |
| Sarhoş | Köylü | KÖYLÜ *(S1)* | Evet | Önceki gece seçtiğini seçemez; kendini seçemez. Hedef ertesi gündüz oy veremez. |
| Avcı | Köylü | KÖYLÜ *(S1)* | — | Gündüz, tek mermi (§3.8). |
| Sevgili ×2 | Köylü | SEVGİLİ | — | Oyun başında birbirini görür. Biri ölüp açıklanınca diğeri de ölür. Eşikte tek başına kazanır. |

"Önceki gece" kısıtı yalnızca bir önceki gecenin hedefine uygulanır; o gece aksiyon yapılmadıysa sıfırlanır.

**Sevgili eşikleri** (başlangıç sayısına göre sabit):

| Başlangıç | 4–7 | 8–12 | 13–16 | 17–20 |
|---|---|---|---|---|
| Hayatta kalan ≤ | 3 | 4 | 5 | 6 |

---

## 3. State Machine

### 3.1 Oda seviyesi
```
LOBBY ──(host: Başlat)──▶ IN_GAME ──(oyun bitti)──▶ POST_GAME ──(host: Tekrar Oyna)──▶ LOBBY
```
Lobi: kullanıcı adı + profil fotoğrafı, oda kodu, ayarlar (gündüz süresi, gece tur süresi, açık/kapalı oylama, rol seti). Oda, oyunlar arası taşınan durumu (Yedek Polis devri) tutar.

### 3.2 Oyun seviyesi

```
SETUP_NIGHT ──▶ DAY ──▶ VOTE_REVEAL ──▶ DEATH_CHAIN* ──▶ WIN_CHECK ──▶ NIGHT ──▶ DAWN ──▶ DEATH_CHAIN* ──▶ WIN_CHECK ──▶ DAY …
                 │ ▲
       avcıAteş  ▼ │ kalan süreyle devam
               HUNTER_AIM ──▶ DEATH_CHAIN* ──▶ WIN_CHECK
```
Her WIN_CHECK kazanan bulursa → GAME_OVER (tüm roller açılır).

`DEATH_CHAIN*` yeniden kullanılan alt-makinedir (§5): linç, gece ve Avcı aynı çözümleyiciyi çağırır.

### 3.3 SETUP_NIGHT (tanışma gecesi)

| Adım | Anons (anlatıcı telefonu) | Telefonlar |
|---|---|---|
| 1 | "Herkes rolüne baksın" | Herkes kendi kartını basılı tutarak görür → "Gördüm" |
| 2 | "Herkes gözlerini kapatsın" | Tüm ekranlar karanlık "gözler kapalı" ekranı |
| 3 | "Vampirler gözlerini açsın, telefonlarına baksın" | Vampirlerde: diğer vampirlerin fotoğraf + adı |
| 4 | "Vampirler gözlerini kapatsın" | |
| 5 | "Sevgililer gözlerini açsın…" *(yalnızca sette Sevgili varsa)* | Sevgililerde: partnerin fotoğraf + adı |
| 6 | "Sevgililer gözlerini kapatsın" | |
| 7 | "Herkes gözlerini açsın, tartışma başlıyor" | → DAY 1 |

Her bakış adımı sabit süredir (öneri 10 sn) ve **erken bitmez** (§6.2).

### 3.4 DAY (gündüz)

- Gündüz başında ekranlarda **GÜNDÜZ BAŞLADI** → sayaç başlar. Gündüz tartışmasında müzik çalmaz (yalnızca sarhoş duyurusunda sarhoş şarkısı).
- Sayaç **2 dakika** (host değiştirebilir). Anons: "Tartışma başlasın".
- Sayaç boyunca her canlı ve sarhoş olmayan oyuncu **bir kez** oy verir; **oy geri alınamaz**.
- Açık oylama: kim kime oy verdiği canlı görünür. Kapalı oylama: yalnızca "X kişi oy verdi" görünür, kimin kime verdiği hiç gösterilmez.
- Sarhoş oyuncunun ekranında "Bu gün oy veremezsin" yazar.
- Avcı herhangi bir anda ateş edebilir (§3.8).
- **Son 10 saniye kuralı (S4, onaylandı):**
  - Oy verebilecek herkes oyunu verdiyse ve sayaçta 10 sn'den fazla varsa, sayaç **10 sn'ye iner**.
  - Sayaç 10 sn'ye geldiğinde hâlâ oy vermemiş olanların ekranında **"SON 10 SANİYE"** uyarısı çıkar.
  - Sayaç bitince oy vermeyenler **çekimser** sayılır.
  - Son 10 sn içinde Avcı atışıyla oy hakkı iade edilirse, sayaç **yeniden gündüz süresine (2 dk)** döner.

### 3.5 VOTE_REVEAL

1. Sayaç biter → oylar sayılır.
2. En çok oyu alan **tek kişi** varsa: tüm ekranlarda fotoğrafı + adı, gerilim şarkısı (`DOCTOR_THEME`) ~8 sn çalar → ardından rolü (KÜÇÜK ENİŞTE / SEVGİLİ / KÖYLÜ / VAMPİR) → DEATH_CHAIN.
3. Eşitlik: eşit oyu alanlar (varsa "Kimse ölmesin" dahil) arasından tohumlu RNG ile biri seçilir, herkesin şansı eşittir; ekran yazıları §14'te.
4. WIN_CHECK → "Geceye geçiliyor" → NIGHT.

### 3.6 NIGHT — sıralı turlar

"Herkes gözlerini kapatsın" → roller aşağıdaki sırayla çağrılır. Her tur: **anons → seçim süresi → "gözlerini kapat" anonsu → sonraki tur**.

**Tur süresi (onaylandı):**
- Süre **anons bittikten sonra** başlar. Sunucu her anonsun süresini ses dosyası listesinden (manifest) bilir; sayacı anlatıcı telefonun çalmasına bağlamaz (telefon gecikse bile herkes aynı sayacı görür).
- Canlı sahip: en fazla **30 sn**. Erken seçerse tur **20. saniyede** biter; 20 sn'den sonra seçerse seçtiği an biter. Seçim yapmazsa 30 sn sonunda "aksiyon yok".
- Ölü sahip: tur yine anons edilir; süresi **20–30 sn arasında tohumlu rastgele** belirlenir *(S12)*. Sabit 20 sn olsaydı, 20 sn'yi aşan her tur "sahibi canlı" demek olurdu.
- Sesli uyarı, titreşim, bildirim yok. Sırası gelen oyuncunun ekranına yalnızca seçenekler gelir.

| Sıra | Tur | Telefonda |
|---|---|---|
| 1 | Vampirler | Hedef seçer; her vampir diğerlerinin seçimini canlı görür |
| 2 | Duktur | Korunacak kişiyi seçer |
| 3 | Polis | Kişi seçer → sonuç anında yalnızca Polis'in ekranında |
| 4 | Sarhoş | Sarhoş edilecek kişiyi seçer |
| 5 | Bekçi | Kişi seçer → o kişiye bu gece gelenlerden rastgele birinin adı görünür |

- Bekçi **en son** olmak zorunda: sonucu diğer tüm ziyaretlere bağlı.
- Yalnızca rol setinde olan rollerin turu yapılır. **Rolün sahibi ölmüş olsa bile tur oynanır**, yoksa masadakiler Polis'in/Duktur'un öldüğünü anlar (çünkü ölünce "KÖYLÜ" diye açıklandılar).
- Seçimler kaydedilir ama **ölümler gece sonunda uygulanır**: o gece ölen Duktur'un koruması da geçerlidir.

**Vampir oylaması:** Vampirler 30 sn içinde oylarını değiştirebilir ve birbirlerinin seçimini canlı görür (onaylandı). Tur sonunda en çok oyu alan hedef seçilir; eşitlikte eşit oy alanlar arasından tohumlu RNG ile biri seçilir; hiç oy yoksa saldırı yok. Bekçi için saldırıyı yapan, o hedefe oy veren vampirlerden rastgele biri sayılır.

### 3.7 DAWN (gece çözümü + sabah)

Çözümleme sırası (deterministik):
1. Sarhoş → hedef ertesi gündüz oy veremez.
2. Duktur → koruma kümesi.
3. Vampir kurbanı → korunuyorsa ölmez, `doktorKurtardı = true`.
4. Bekçi ziyaretçisi zaten turunda hesaplandı (ziyaret = Duktur, Polis, Sarhoş, saldıran vampir; etkili olup olmaması fark etmez).

Sabah ekranı / anons:
- "Herkes gözlerini açsın."
- Ölüm varsa: fotoğraf + ad → rol → DEATH_CHAIN.
- Doktor kurtardıysa: tüm ekranlarda **"DOKTOR KURTARDI"** — isimsiz (onaylandı), arkada ses efekti/anons.
- Kimse saldırıya uğramadıysa: "Bu gece kimse ölmedi".
- WIN_CHECK → DAY.

### 3.8 Avcı (gündüz)

0. "Ateş Et" tuşu gündüz boyunca her an kullanılabilir — Avcı oy vermiş olsa bile. *(S13: gece de mi?)*
1. Avcı "Ateş Et"e basar → sayaç durur (`kalanMs` saklanır), oy verme kilitlenir, tüm ekranlarda "AVCI NİŞAN ALIYOR".
2. Avcı 15 sn içinde hedef seçer (süre dolarsa vazgeçmiş sayılır, mermi korunur).
3. Hedef vampir → yalnızca hedef ölür. Hedef vampir değil → hedef, sonra Avcı ölür.
4. Ölenler açıklanır → DEATH_CHAIN → WIN_CHECK → oyun sürüyorsa DAY `kalanMs` ile devam eder.
5. **Ölen birine oy verenlerin oy hakkı iade edilir** (onaylandı; "oy geri alınamaz" kuralının tek istisnası). Ölenlerin verdiği oylar silinir.

---

## 5. Ölüm zinciri çözümleyicisi

Her ölüm **açıklandıktan sonra** zincir işler (Sevgili "açıklandığı zaman diğeri de ölür").

```
kuyruk = [{oyuncu, neden}]           (FIFO)
intikamBekleyen = []

döngü:
  1. kuyruk boşalana kadar:
       ölüm = kuyruktan al; oyuncu zaten ölüyse atla
       öldür → tüm ekranlarda fotoğraf + ad → rol
       Sevgiliyse ve partner canlıysa → "X üzüntüden öldü" olarak kuyruğa ekle
       Küçük Enişte ise → intikamBekleyen'e ekle
  2. intikamBekleyen boşsa → BİTTİ
  3. Anons: "Küçük Enişte sinirlendi!" → Enişte 20 sn içinde canlı birini seçer
       seçti → hedef kuyruğa ("intikam"); süre doldu → S5
  4. adım 1'e dön
çıkış → WIN_CHECK
```

Otomatik ölümler (Sevgili) intikamdan **önce** işlenir: Enişte zaten ölecek birini seçip hakkını boşa harcamasın. Her tur bir canlıyı öldürdüğü için döngü en fazla N turda biter.

| # | Senaryo | Sonuç |
|---|---|---|
| Z1 | Vampirler Sevgili A'yı öldürür | Sabah A açıklanır → B ölür, açıklanır |
| Z2 | Enişte linç edilir | Açıklanır → intikam → hedef ölür → WIN_CHECK |
| Z3 | Enişte intikamla Sevgili A'yı seçer | A ölür → B ölür |
| Z4 | Duktur, Enişte'nin hedefini o gece korumuştu | Koruma yalnızca vampire karşı; hedef ölür |
| Z5 | Avcı Enişte'yi vurur | Enişte + Avcı ölür → Enişte intikam seçer |
| Z6 | Avcı Sevgili A'yı vurur | A, Avcı, B ölür |
| Z7 | Gece Enişte ölür, intikam son vampiri vurur | Zincir bitince kontrol → Köylüler kazanır (ara adımdaki vampir eşitliği sayılmaz) |
| Z8 | Duktur o gece öldürüldü ama başkasını korumuştu | Koruma geçerli (ölümler gece sonunda) |
| Z9 | Zincir sonunda herkes ölü | Berabere |

---

## 6. Masa ve anlatıcı kaynaklı edge-case'ler

### 6.1 Anlatıcı telefonu
- **Ekran kapanırsa ses ve sayaç durur.** iOS/Android tarayıcıları arka plandaki sekmeyi dondurur. Anlatıcı telefonda **Screen Wake Lock** açılır (iOS 16.4+ Safari destekler); desteklemeyen cihazda "ekranı açık tut" uyarısı.
- **Ses otomatik çalmaz.** Tarayıcılar kullanıcı dokunuşu olmadan ses çalmaya izin vermez → host "Oyunu Başlat"a bastığında ses kilidi açılır.
- **Anlatıcı düşerse:** oyun sunucuda devam eder, sayaçlar işler. Host dönünce kaldığı yerden anonsa devam eder; host 2 dk dönmezse anlatıcılık başka bir telefona devredilebilir.
- **Host da oyuncu.** Anlatıcı telefonu aynı zamanda host'un kendi oyun ekranıdır; anlatıcı katmanı yalnızca herkese açık bilgiyi gösterir.
- Anonslar: hazır kaydedilmiş Türkçe ses dosyaları (tutarlı, kısa, ~2 MB bütçeye sığar) veya cihazın Türkçe TTS'i. Karar Task 2/7'de.

### 6.2 Zamanlama sızıntısı
Gözler kapalıyken masa yalnızca anonsların aralığını duyar. Canlı oyuncunun turu 20–30 sn arasında biter (§3.6); ölü rolün turu da aynı aralıkta rastgele süre alır, böylece süreden ölü/canlı ayrımı yapılamaz. Tanışma adımları sabit sürelidir.

### 6.3 Telefon sinyalleri
Titreşim, bildirim sesi ve dokunma sesi yok. Gece tüm ekranlar aynı karanlık ekranı gösterir; sırası gelen oyuncunun ekranı yalnızca kısık ışıkla aktifleşir.

### 6.4 Ölü oyuncular
Oy veremez, aksiyon alamaz, talimatları dinlemez (gözleri açık kalabilir). Telefonu izleyici moduna geçer. Gözleri açık olduğu için masada her şeyi zaten görür → ölülerin telefonunda tüm rolleri göstermek ek bir sızıntı yaratmaz *(S6)*. **(v9 ile değişti: ölüler rolleri görmez, §19.)**

---

## 7. Kazanma koşulları

Yalnızca zincir tamamen çözüldükten sonra kontrol edilir. Öncelik:
1. Herkes ölü → **Berabere**
2. Canlı vampir yok → **Köylüler** (Sevgililer dahil)
3. Canlı vampir ≥ canlı vampir-olmayan → **Vampirler**. (v9'da kalktı, bkz. §18) İstisna: sabah kontrolünde ertesi gündüz sarhoş olacak (ya da gündüz ortasında o gün sarhoş olan) bir vampir sayılmaz; o oy veremeyeceği için köylüler gündüz onu asabilir. Örn. 1–1, 2–2, 3–3'te vampirlerden biri sarhoşsa oyun gündüz oylamasıyla sürer; 2 vampir – 1 köylüde yine biter. Gündüz o vampir asılmazsa bir sonraki kontrolde eşitlik kuralı normal işler.

---

## 8. Yeniden bağlanma

- **Kimlik:** Sunucu ilk girişte tahmin edilemez bir `sessionToken` verir, cihazda saklanır; geri dönüşte otomatik bağlanır.
- **Yedek:** Token yoksa kullanıcı adı + oda kodu, **yalnızca o oyuncu şu an bağlı değilse** kabul edilir. Odada aynı ad iki kez alınamaz.
- **Geri yüklenen:** faz, kalan süre, rol kartı, canlı/ölü, vampir arkadaşları / Sevgili partneri, kendi oyu, sarhoşluk. Gece sonuçları "kanıt yok" ilkesi gereği **yalnızca o tur devam ediyorsa** geri gelir.
- **Zaman:** Sunucu mutlak `phaseEndsAt` gönderir; arka planda kalıp dönen telefon doğru süreyi gösterir.
- Bağlı olmayan oyuncu beklenmez; sırası geçerse "aksiyon yok".
- **Kopma süresi (S9, onaylandı):** Kopan oyuncuya **2 dk** dönüş süresi tanınır, oyun bu sırada durmaz. Oyundan çıkarılan oyuncu ölmüş sayılır: rolü açıklanır, Sevgili zinciri işler, Enişte intikamı yoktur.
- **Risk:** Telefon ekranı kilitlenince tarayıcı bağlantıyı birkaç saniyede keser; gece gözler kapalıyken telefonunu masaya bırakan oyuncu uzun süre kopuk kalabilir. Önlemler:
  - Oyun süresince **tüm telefonlarda** ekran açık tutulur (Screen Wake Lock); gece ekranı neredeyse siyah olduğu için pil etkisi düşüktür.
  - Telefon uyanınca otomatik yeniden bağlanır.
  - 2 dk dolunca oyuncu otomatik öldürülmez; host'un ekranına "Oyundan çıkar" düğmesi gelir (S9b, onaylandı).

---

## 9. Kararlar

**Onaylananlar:** S9 (2 dk dönüş süresi, oyun durmaz; sonra host "Oyundan çıkar" düğmesini görür) · S4 (son 10 sn kuralı, §3.4) · S5 (Enişte seçmezse kimse ölmez) · S6 (ölüler tüm rolleri görür) · S7 (vampir ≥ vampir-olmayan) · S8 (sarhoş Avcı ateş edebilir) · S10 (KÜÇÜK ENİŞTE) · S11 (anons bitince 30 sn, erken seçimde 20. sn) · S12 (ölü rol turu 20–30 sn rastgele) · S13 (Avcı yalnızca gündüz) · S1 (ölünce yalnızca 4 kategori: KÜÇÜK ENİŞTE / SEVGİLİ / KÖYLÜ / VAMPİR) · S2 (DOKTOR KURTARDI isimsiz, arkada ses) · S3 (vampirler 30 sn içinde oy değiştirebilir) · gece turu 30 sn, en az 20 sn · bildirim/titreşim yok · Avcı vurunca oy hakkı iade.

Açık soru kalmadı — Task 1 tamamlandı.

---

## 10. Task 2 için ön not

- `packages/engine` — saf TypeScript, tohumlu RNG; §5 ve §7 tabloları birebir birim testi olur.
- `apps/server` — oda başına tek otoriter süreç + WebSocket. Adaylar: Node + Socket.IO veya Cloudflare Durable Objects.
- `apps/web` — Vite + React + TypeScript PWA; profil fotoğrafı telefonda ~128 px'e küçültülür (~10 KB), yalnızca oda yaşadığı sürece tutulur. iOS/Android için aynı kod Capacitor ile paketlenir.

---

## 11. Masa testinden sonra gelen değişiklikler (v4)

- **Tanışma:** "Diğer vampirlerle tanış" / "Sevgilinle tanış" ekranında herkes "Gördüm" deyince adım beklemeden biter.
- **Gece onayı:** Vampir, Duktur ve Polis önce seçer, sonra **Onayla**'ya basar. Onaya kadar seçim değişebilir.
  - Tüm vampirler onaylayınca tur erken biter (yine en az 20 sn). Vampirler hiç oy vermezse kurban rastgele seçilir.
  - Duktur onaylamazsa kimseyi korumamış olur; Polis onaylamazsa sorgu yapılmamış sayılır.
  - Sarhoş ve Bekçi'de tek dokunuş kesindir (değişmedi).
- **Gündüz:** "GÜNDÜZ BAŞLADI" 3 sn ekranda kalır, sonra "Tartışma başlasın" ve oyuncu listesi gelir. Oy listesinde oyuncu kendi adını görmez. **"Oyumu değiştir"** ile oy hakkı geri gelir (S4'teki "oy geri alınamaz" kuralı kalktı).
- **Ölüm açıklaması** (her ölüm sahne sahne, herkesin ekranında):
  - Köylü / Vampir: Öldürülen oyuncu → … → "X KÖYLÜYDÜ / VAMPİRDİ" → "OYUNA VEDA ETTİ X" → "Yaşayan vampir sayısı: N"
  - Sevgili: … → "X SEVGİLİYDİ" → "SEVGİLİSİ DE Y" → "OYUNA VEDA ETTİLER X ve Y" → sayı
  - Küçük Enişte: … → "X KÜÇÜK ENİŞTEYDİ" → herkeste **10 sn** geri sayım (seçim yapılınca biter) → "Küçük Enişte yanında" → … → "Z götürdü" → "OYUNA VEDA ETTİLER X ve Z" → sayı. Seçmezse "kimseyi götürmedi".
  - Avcı vampir olmayanı vurursa: "X KÖYLÜYDÜ" → Avcı için "VİCDAN AZABINA YENİLDİ VE O DA ÖLDÜ" → rolü → veda listesinde "Köylü = X" ve "Avcı = A".
  - Sevgilinin biri ölünce diğeri: "Y DAYANAMADI VE KENDİNİ ÖLDÜRDÜ" → veda listesinde iki satır "Sevgili = …".
  - Veda ekranı her ölümde "Rol = Oyuncu adı" satırlarıyla verilir; her satırın üstünde oyuncunun profil resmi durur.
  - Linçte "Öldürülen oyuncu" sahnesi gerilim adımında gösterildiği için zincir "…" ile başlar.
- **Basılı tut:** Oyun ekranında boş bir yere basılı tutan oyuncu yalnızca kendi rolünü görür.
- **Ölüler** telefonlarını kapatabilir (anlatıcı telefon hariç).
- **Sesler:** Köylü ve Küçük Enişte ölüm sesleri için yuvalar; her yuvada başlangıç saniyesi ayarı; Köylü ölüm sesi bir kez, Küçük Enişte ölüm sesi iki kez çalar.

---

## 12. Tek dokunuş ve kurucunun rol seti (v5 — önceki bölümlerin üzerine)

- **Onay yok, değiştirme yok:** Gece seçimi, gündüz oyu, Küçük Enişte ve Avcı hedefi tek dokunuşla kesinleşir. "Onayla", "Oyumu değiştir" ve seçimi geri alma kaldırıldı. (Avcı'nın "Ateş et" düğmesi kimliğini herkese gösterdiği için "Emin misin?" sorusu kaldı.)
- **Tur bitişi:** O roldeki tüm canlı oyuncular seçince sayaç 3 sn'ye iner. Seçmeyen için aksiyon yok; hiçbir vampir seçmezse kurban rastgele.
- **Son 10 saniye:** Henüz seçmemiş rol sahibinde (gündüz herkeste) ekranı kaplayan geri sayım çıkar; dokunuşları engellemez. Geri sayım gece başkalarına gösterilmez, yoksa ölü rolün kısa turu anlaşılır.
- **Rol sayıları:** Kurucu lobide her rolün sayısını ayarlar; aynı özel rolden birden fazla olabilir (Sevgili 0 ya da 2). Toplam oyuncu sayısına eşit olmadan oyun başlamaz. §1'deki tablo öneri olarak gösterilir; kurucu dokunmadıysa otomatik uygulanır.
- **Aynı rolden birden fazla:** Her oyuncunun hedefi, sonucu, "önceki gece" kısıtı ve mermisi kendine aittir. Birden fazla sarhoş birlikte duyurulur.
- **Görseller:** Her rolün ayrı çizimi vardır (rol kartı, basılı tutma, lobi, oyun sonu). Ölünce yalnızca açıklanan kategorinin çizimi görünür (S1): Polis ölünce Köylü çizimi çıkar. Polis sonucunda Vampir / Köylü çizimi görünür.

---

## 13. Yeni roller (v6)

| Rol | Takım | Ölünce ekranda | Gece turu | Kural |
|---|---|---|---|---|
| Kurt Adam | Vampir | VAMPİR (Kurt Adam olduğunu yalnızca Medyum öğrenir) | Vampirlerle birlikte | Vampirlerle tanışır ve avlanır; Polis onu Köylü görür. Vampir sayımına dahildir; Avcı onu vurursa yaşar. |
| Muhtar (en fazla 1) | Köylü | KÖYLÜ | — | Gündüz oyu 2 sayılır ama belli olmasın diye tüm ekranlarda 1 görünür; fark yalnızca sonuçta hissedilir. |
| Fedai | Köylü | KÖYLÜ | Evet | Seçtiği kişiye vampirler saldırırsa onun yerine ölür. Duktur hedefi koruduysa Fedai ölmez; Duktur Fedai'yi koruduysa ikisi de yaşar. Aynı kişiyi üst üste seçebilir. |
| Falcı | Köylü | KÖYLÜ | Evet | Sırayla iki kişi seçer; aynı takımda olup olmadıklarını öğrenir. Gerçek takıma bakar: Kurt Adam vampir takımındadır, Sevgili köylü takımından sayılır. |
| Medyum | Köylü | KÖYLÜ | Evet | Bir ölünün gerçek rolünü öğrenir. Ölen yokken turu kısa sürer. |
| Dedikoducu | Köylü | KÖYLÜ | Evet | Seçtiği kişi ertesi gün fazladan 1 oyla başlar. Hiç kimse oy vermezse bu oy kimseyi astırmaz. |
| Kaynana | Köylü | KÖYLÜ | Evet | Seçtiği kişi ertesi gün konuşamaz, oy verebilir. |

- Dedikoducu ve Kaynana kendini ve önceki gece seçtiğini seçemez. Etkilenenler gündüz herkese gösterilir; kimin yaptığı gösterilmez.
- **Gece sırası:** Vampirler → Duktur → Fedai → Polis → Falcı → Medyum → Sarhoş → Dedikoducu → Kaynana → Bekçi. Bekçi yeni ziyaretçileri de görür (Medyum kimseye uğramaz).
- **Öneri:** 14 kişiden itibaren en az 1 düz köylü kalacak şekilde sırayla Muhtar, Kaynana, Fedai, Falcı, Medyum, Dedikoducu eklenir. 17 kişiden itibaren vampir takımı 2 Vampir, 1 Kurt Adam ve 1 Yarasa'dır. 20 kişi: 2 Vampir, 1 Kurt Adam, 1 Yarasa, 1 Köylü ve diğer rollerden birer tane (Sevgili 2).

---

## 14. Oylama sonucu yazıları

"OYLAMA BİTTİ" → karar ekranı → (karar üstte kalır) "ÖLEN KİŞİ…" → ad.

| Durum | Karar ekranı |
|---|---|
| Gerçek sayımda eşitlik | BERABERLİK VAR / "X ve Y" (kurayla biri seçilir) |
| Ekranda eşit, Muhtar'ın ikinci oyu ayırdı | BERABERLİK YOK / "Muhtar beraberliği bozdu" |
| Ekranda fark var, Muhtar'ın ikinci oyu eşitledi | BERABERLİK VAR / "Muhtar oyları eşitledi" / "X ve Y" |
| Diğer | BERABERLİK YOK |

"Kimse ölmesin" kazanırsa ad yerine "KİMSE ÖLMEDİ" yazar. Hiç oy yoksa karar ekranı atlanır: "KİMSE OY VERMEDİ / ÖLEN KİŞİ… / KİMSE ÖLMEDİ".

---

## 15. Kurucu çıkınca

**Odadan ayrıl** düğmesi her ekranda vardır ve önce sorar. Kurucu ayrılırsa oda kapanır: oyun sonlanır, herkes ana sayfaya döner. Başka biri oyun sürerken ayrılırsa ölmüş sayılır, oyun sürer; lobide ya da oyun sonunda ayrılırsa listeden silinir. Aşağıdakiler yalnızca kurucunun **bağlantısı kesilirse** geçerlidir.

Oyun sırasında kurucunun bağlantısı kesilirse oyun durur: süreler donar, hamle kabul edilmez, herkeste "Oda kurucusu X çıktı — geri dönmesi bekleniyor" yazar. Kurucu dönünce (siteyi yeniden açarak ya da aynı oda kodu ve adla girerek) oyun kaldığı saniyeden sürer. Oyun sonunda da yeni oyun için kurucu beklenir; diğerleri isterse odadan ayrılabilir. Kurucu 30 dk içinde dönmez ve odada kimse kalmazsa oda kapanır.

---

## 16. Avcı, ölüm yazıları ve yeni roller (v7 — önceki bölümlerin üzerine)

**Avcı**
- Oyun boyunca tek mermisi vardır. Yalnızca oylama bitmeden silahını çekebilir; asılırken ya da gece ölürken ateş edemez.
- Silahını çekince önce herkese "X AVCIYDI VE SİLAHINI DOĞRULTUYOR" yazar, sonra 20 sn içinde hedefini seçer; seçince 3 sn sayılır ve ateş edilir. Vazgeçemez; süre dolarsa mermisi boşa gider ve gündüz kaldığı yerden sürer.
- Ateş ederse ölümler açıklanır, **bütün oylar silinir ve gündüz süresi baştan başlar**; yaşayanlar yeniden oy verir.
- Silahını çekmeden ölen Avcı için "KÖYLÜYDÜ" yazar. Silahını çekmiş Avcı artık listede AVCI olarak görünür.

**Ölüm yazıları** (gece ve gündüz aynı): vampir takımı "VAMPİRDİ", "KÜÇÜK ENİŞTEYDİ", "SEVGİLİYDİ", diğer herkes "KÖYLÜYDÜ". Sevgilinin eşi için: "Y DE SEVGİLİYDİ, AŞKINDAN ÖLDÜ".

| Rol | Takım | Ölünce ekranda | Kural |
|---|---|---|---|
| Yarasa | Vampir | VAMPİR | Vampir turunda önce kurbana oy verir, sonra birinin gerçek rolünü öğrenir. O gece yalnızca kendisi görür; ertesi geceden itibaren bütün vampir takımının (Vampir, Kurt Adam, Yarasa) gece ve gündüz ekranında o kişinin adının altında kalıcı yazar. Polis onu Vampir görür; Bekçi baktığı kişiye uğradığını görebilir. |
| Türkücü | Köylü | KÖYLÜ | Seçtiği kişi ertesi gün yalnızca şarkı söyleyerek konuşabilir (kurala masa bakar). Kendini ve önceki gece seçtiğini seçemez. |
| Kelepçeci | Köylü | KÖYLÜ | İki kişiyi kelepçeler; kimler olduğunu yalnızca kendisi ve kelepçelenenler görür. Ertesi gün ilk oy veren ikisinin de oyunu belirler; birbirlerine oy veremezler. Sarhoşun oyu yine yoktur; biri ölürse kelepçe çözülür. Önceki gece kelepçelediklerini seçemez. |
| Kumarbaz (en fazla 1) | Tek başına | KÖYLÜ | Her sabah, tartışmadan önce bugün asılacak ve bu gece vampirlerin öldüreceği kişiyi tahmin eder. |

**Kumarbaz**
- Belli olmasın diye canlı herkes aynı ekranda tahmin yapar (en çok 20 sn, herkes bitirince 3 sn sayılır); yalnızca Kumarbaz'ınki sayılır. Kumarbaz ölse de ekran açılmaya devam eder.
- Gereken doğru sayısı: 9 kişiye kadar 2, 10–15 kişide 3, 16–20 kişide 4 (`gambleTarget`). Sayısını rolüne bakarken görür.
- Yaşarken hedefe ulaşırsa oyun o anda biter ve tek başına kazanır. Sayımda vampir olmayanlardandır; köylüler kazanınca kazanmış sayılmaz.

**Gece sırası:** … Kaynana → Türkücü → Kelepçeci → Bekçi.

---

## 17. Süreler ve Sevgililer (v8 — önceki bölümlerin üzerine)

- **Sevgililerin ayrı kazanma durumu yoktur**; köylülerle birlikte kazanır ya da kaybederler. Önceki bölümlerdeki "eşik" kuralı kalktı.
- **Gündüz tartışması:** varsayılan 4 dakika. Oy verebilecek herkes oy verince ya da **kalan oylar sonucu değiştiremeyecek hâle gelince** 3 sn sayılır. İkinci durumda ekrandaki sayılara bakılır; oyunda Muhtar varsa (ölmüş olsa da) bir oy pay bırakılır ki Muhtar belli olmasın.
- **Her hamle:** varsayılan 20 saniye; hamle tamamlanınca 3 sn sayılır. Gece rolleri (kaos gecesi dahil), kumar, Avcı'nın nişanı, Küçük Enişte'nin seçimi ve tanışma gecesindeki bakışlar için geçerlidir. Kurucu gündüz ve gece hamle sürelerini lobide değiştirebilir.
- **Sahibi ölü rolün turu:** yine anons edilir ve her seferinde rastgele **6–10 saniye** sürer (son sayım dahil). Kaos gecesinde de ölü roller 6–10. saniyede "seçmiş" sayılır.
- Avcı'nın ve Küçük Enişte'nin seçimi kesindir; son sayımda seçtikleri kişi yalnızca kendi ekranlarında görünür.

---

## 18. Yedi yeni rol (v9 — önceki bölümlerin üzerine)

**Sayılar:** Vampir ve Köylü istenen sayıda, Sevgili 0 ya da 2, diğer her rol en fazla 1 kişidir.

| Rol | Takım | Ölünce ekranda | Kural |
|---|---|---|---|
| Avukat | Köylü | KÖYLÜ | Gece uyanmaz. Oyunda bir kez ve yalnızca gündüz: tartışmada istediğini ya da asılacak kişi ekrandayken onu korur; kendini koruyamaz. "AVUKAT MÜVEKKİLİNİ SEÇTİ" yazılıp okunur, Avukat'ın adı söylenmez. Bütün oylar iade edilir, o gündüz müvekkile oy verilemez (dedikodu oyu da işlemez), Avcı yine vurabilir. Tartışmada kullanılırsa kalan süreye 30 sn eklenir; asılmaktan kurtarırsa gündüz 1 dakikayla sürer. |
| Büyücü | Köylü | KÖYLÜ | Kahveci'den sonra, Polis'ten önce uyanır ve birini büyüler. O gece Polis (ya da görevi devralan Yedek Polis) büyülüyü ters görür; Kurt Adam büyülenince Vampir görünür. Falcı, Medyum, Yarasa, Çoban ve Berber yanılmaz. Kendini ve önceki gece büyülediğini seçemez; seçmezse kimse büyülenmez. |
| Kahveci | Köylü | KÖYLÜ | Gece ilk uyanır, birini kahveye kapatır. O kişi rolünü oynayamaz (vampirse oylamaya katılmaz) ve kimsenin hedefi olamaz; Kahveci'den sonra uyanan herkesin ekranında "kahveye kapatıldı" yazar ve listede soluk görünür (kaos gecesinde seçim sürerken belli edilmez). Turu yine anons edilir, 6–10 sn sürer. Kendini ve önceki gece seçtiğini seçemez. Tek vampir kahvedeyse o gece saldırı olmaz. |
| Çoban | Köylü | "ÇOBANDI", ardından KÖYLÜ | Gece uyanmaz. Asılınca, Avcı vurunca ya da Küçük Enişte götürünce (gece ölen Enişte sabah götürse de) ölmeden önce 10 sn içinde birini seçer; gerçek rolü herkese açıklanır (Kurt Adam dahil). Gece ölürse yeteneği çalışmaz. |
| Postacı | Köylü | KÖYLÜ | Birini seçip en fazla 120 harflik mektup yazar (en az 45 sn). Mektup "Gündüz tartışmalar başladı" anonsundan sonra herkesin ekranında çıkar ve kurucunun telefonundan okunur. Yazan açıklanmaz. |
| Berber | Köylü | KÖYLÜ | Her gece birini tıraş eder. Vampir takımından değilse gerçek rolünü öğrenir; rol yalnızca Berber'in ekranında kalıcı yazar. Vampir takımındansa (Kurt Adam dahil) sabah ölür. Rolünü bildiğini yeniden seçemez. |
| Tarikatçı | Tek başına | KÖYLÜ | Her gece birini tarikata katar; üye sabah öğrenir ve kendi rolünü oynamayı sürdürür. Üyeler kendilerini ve birbirlerini 🕯️ işaretiyle (takımını bilmiyorsa yeşil) görür, lideri göremez. Yaşayan herkes tarikattaysa Tarikatçı tek başına kazanır. |

**Gece sırası:** Kahveci → Büyücü → Vampirler → Duktur → Fedai → Polis → … → Medyum → Berber → … → Kelepçeci → Tarikatçı → Postacı → Bekçi.

**Polis ve Yedek Polis:** birlikte uyanır, birbirini tanır. Polis yaşadıkça yalnızca o sorgular; ölünce ertesi geceden itibaren Yedek Polis sorgular ("Polis öldü. Görevini sen yap!"). Polis o gece kahvedeyse de sorguyu Yedek Polis yapar ("Amirin kahvede, sen görevdesin!"); kaos gecesinde kahve sonda belli olduğu için Kahveci oyundaysa Yedek de seçer ve Polis kahvede çıkarsa seçimi geçerli olur. Polis'in öğrendikleri yalnızca kendi ekranında adların altında kalıcı yazar, Yedek Polis'e geçmez. Sonuç "vampir / köylü takımından" diye yazar; yanıltabilecek rol (Kurt Adam, Büyücü) oyundaysa altında uyarısı çıkar. Yedek Polis'in sonraki oyunda Polis olması kalktı.

**Sabah (vampir tıraş eden Berber de vampirlerin hedefi gibi tehlikededir):**

| Durum | Sonuç |
|---|---|
| Duktur tehlikedekini koruduysa | Yaşar; yalnızca "DOKTOR KURTARDI" yazar, ad yazmaz |
| Fedai tehlikedekini koruduysa | Fedai ölür: "Ali, Mehmet için kendini feda etti" |
| Fedai'yi vampirler öldürdüyse | Kimseyi kurtaramaz; normal ölüm |
| Duktur Fedai'yi koruduysa | İkisi de yaşar |
| Berber kurtulmadıysa | "Berber son tıraşını yaptı"; vampirler de onu seçtiyse bu da yazar |
| Berber kurtulduysa | Tıraş ettiği kişi ekranında "Vampir takımı" diye kalıcı yazar |

Kurtarma ve her ölüm ayrı ekranlarda sırayla çıkar.

"Berber son tıraşını yaptı" çıktıysa Berber'in öldüğünü herkes bilir: sonraki gecelerde turu çağrılmaz, listede adının yanında KÖYLÜ yerine BERBER yazar. Başka türlü ölürse turu, diğer roller gibi, oynanmayı sürdürür.

**İsim renkleri (gündüz ve gece):** vampir takımı takım arkadaşlarını kırmızı, herkesi yeşil görür. Diğerleri yalnızca rolünü öğrendiği kişileri renkli görür: vampir takımındansa kırmızı, değilse yeşil. Öğrenenler: Polis / Yedek Polis (sorgu sonucu; yanıltıldıysa yanlış renk), Berber, Medyum, Sevgililer, birlikte uyanan polisler ve Çoban'ın açtığı kişi ile silahını çeken Avcı için herkes. Falcı ve Bekçi rol öğrenmediği için renk görmez.

**Süre:** Avukat rolü oyundaysa (ölmüş ya da hakkını kullanmış olsa da) oylar kesinleşince 10 sn sayılır, asılacak kişi 5 sn görünür. Rol yoksa bu süreler 3 sn ve 3 sn olur.

**Kazanma:** Canlı vampir takımı kalanlara eşitlenince vampirler kazanır; sarhoş vampir istisnası kalktı. Tarikatçı ve Kumarbaz bu sayımda köylü tarafındadır.

**Kaos gecesi:** herkes aynı anda seçtiği için kahve ve büyü gece sonunda uygulanır. Kahveci ya da Büyücü oyundaysa Polis, Falcı, Medyum, Yarasa ve Berber de sonucunu gece sonunda görür. Kahvedekini seçenin hamlesi boşa gider; vampirlerin hepsi onu seçtiyse kimse ölmez.

## 19. Hayaletler (v9)

- Ölen oyuncu, gündüz tartışmasında yaşayanların ismini **yeşile (KÖYLÜ)** ya da **kırmızıya (VAMPİR)** boyar. Sık dokundukça renk ve yazı canlanır; bırakınca 2,5 saniyede yarıya iner ve söner.
- Aynı isme yeşil ve kırmızı dokunuşlar birbirini götürür. Kimin boyadığı kimseye gönderilmez.
- **Ölüler artık kimsenin rolünü bilmez** (S6 kalktı): roller telefonlarına oyun bitene kadar gönderilmez. Boyamak yalnızca tahmindir, yanıltmak serbesttir.
- Oyunun durumunu değiştirmez, kaydedilmez. Renkler saniyede en çok 5 kez yayınlanır.

## 20. Botlar (v10)

Kurucu lobide istediği kadar **kolay / orta / zor** bot ekler (oda en fazla 20 kişi). Bot normal oyuncudur: aynı kurallar, aynı süreler. Botun adıyla bir insan girerse ad insanın olur, bot başka ada geçer. Odada yalnızca botlar kalırsa oda kapanır.

- **Gördüğü:** yalnızca o koltuktaki telefonun göreceği. Kimin kime oy verdiğini ancak açık oylamada bilir.
- **Kolay:** rastgele oynar, bildiğini bile çoğu zaman kullanmaz. **Orta:** son iki günün oylarına, ölümlere ve öğrendiklerine bakar. **Zor:** bütün oyunu hatırlar, her ölümden sonra oyları baştan değerlendirir, açıklamaların çelişkisini fark eder.
- Oy her botun kendi şüphe puanlarıyla ağırlıklı kuradır; aynı seviyedeki botlar farklı kişilere oy verebilir.
- **Süre:** cümleler tartışmanın ilk yarısında, oylar ikinci yarısında rastgele saniyelerde gelir. Oy verebilen bütün insanlar oy verdiyse (ya da hiç kalmadıysa) botlar 12 saniye içinde bitirir.
- **Sohbet:** gündüz ekranının altındaki kutuya yalnızca botlar yazar; yaşayan her bot günde 1–2 kalıp cümle. Vampir bot yalan söyler. Susturulan yazmaz, Türkücü'nün seçtiği ♪ ile yazar.
- **Rol açıklama:** bilgi veren roller bildiklerini ilk gün hiç, sonra yalnızca bazen açıklar. Vampir botlar her köylü rolünün sahtesini uydurabilir; köylü bot da arada başka bir rolü sahiplenir ama kimseyi suçlamaz.
- **İlk gündüz:** her bot %95 ihtimalle "Kimse ölmesin"e basar.
- **Gece:** bot hamlesi rastgele 3–7 sn arasında biter; tur, sahibi ölü rolün sahte turuyla aynı uzunlukta (6–10 sn) sürer.
- **Atışma:** her gündüz bir kez üç bot (iki bot varsa ikisi) sırayla atışır; yalnızca eğlencedir, kimsenin şüphesini etkilemez.
- **İtiraf:** en çok oyu alan ve çoğunluğa 1–2 oyu kalan bot, günde bir kez %10 ihtimalle rolünü itiraf eder (%60 doğru, %40 yalan); etmezse bazen köyü tehdit eder.
- Oyun bitince her botun gün gün yazdıkları ve gerçekte kimden şüphelendiği listelenir; oyun sürerken telefonlara gönderilmez.
