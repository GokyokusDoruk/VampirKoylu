# Task 2 — Teknoloji Yığını, Klasör Yapısı ve Veri Modelleri

> Durum: **ONAYLANDI** — barındırma: Cloudflare Workers + Durable Objects. Veri modelleri koda döküldü: `packages/engine/src/`.

---

## 1. Katmanlar

```
┌──────────────┐  WebSocket (JSON)  ┌──────────────────────────────┐
│ apps/web     │ ◀────────────────▶ │ apps/server                  │
│ React PWA    │   niyet ▶          │ Oda başına 1 otorite          │
│ (+Capacitor) │   ◀ kişisel görünüm │  ├─ packages/engine (saf TS) │
└──────────────┘   ◀ anons komutu   │  └─ kalıcı depo + zamanlayıcı │
                                    └──────────────────────────────┘
```

| Katman | Görev | Bilmediği şeyler |
|---|---|---|
| `packages/engine` | Tüm oyun kuralları: `reduce(durum, olay)`, `viewFor(durum, oyuncu)`, `nextDeadline(durum)` | Ağ, saat, depolama, ses |
| `apps/server` | Bağlantılar, oturum anahtarları, oda kodu, zamanlayıcıyı tetikleme, durumu kaydetme, görünümleri yayınlama | Oyun kuralları |
| `apps/web` | Ekranlar, anlatıcı sesi, ekranı açık tutma, yeniden bağlanma | Oyun kuralları, başkalarının rolü |

Kurallar tek yerde (engine) durduğu için sunucu barındırma seçimi değişse bile oyun mantığı yeniden yazılmaz.

## 2. Barındırma — öneri: Cloudflare Workers + Durable Objects

| | **Cloudflare Durable Objects** (önerim) | Node + Socket.IO (Fly.io / Railway) |
|---|---|---|
| Oda modeli | Her oda kodu = 1 Durable Object; tek iş parçacıklı, yarış durumu yok | Tek süreçte `Map<kod, Oda>` |
| Sunucu yeniden başlarsa | Durum DO deposunda kalır, oyun sürer | Ayrı Redis/SQLite gerekir |
| Zamanlayıcı | DO Alarm (bir sonraki son tarih) | `setTimeout` |
| WebSocket | Yerleşik, hibernation ile boşta ücretsiz | Socket.IO |
| Özel domain + HTTPS | Cloudflare DNS ile tek tık; statik site aynı Worker'dan | Ayrı ayar |
| Maliyet (masa oyunu ölçeği) | Ücretsiz katmana sığar | ~0–5 $/ay |
| Eksi | Yerelde `wrangler dev` ile geliştirme; Socket.IO yok (kendi küçük protokolümüz) | Ölçek/kalıcılık elle |

Socket.IO'nun bize sağlayacağı "yeniden bağlanma" zaten kendi tasarımımızda var (her bağlanmada tam görünüm, §4), bu yüzden onun yokluğu sorun değil.

## 3. Klasör yapısı

```
VampirKoylu/
├─ docs/                      # Task belgeleri
├─ packages/
│  └─ engine/                 # Saf oyun motoru (Task 2–6)
│     └─ src/
│        ├─ types.ts          # Rol, oyuncu, faz, oyun durumu
│        ├─ roles.ts          # Rol meta verisi (takım, ölüm kategorisi, gece turu)
│        ├─ distribution.ts   # 4–20 kişi rol tablosu + doğrulama
│        ├─ protocol.ts       # İstemci niyetleri, sunucu mesajları, kişisel görünüm
│        ├─ narration.ts      # Anons kimlikleri
│        └─ (Task 4–6) reduce.ts, night.ts, day.ts, deathChain.ts, win.ts, view.ts, rng.ts
├─ apps/
│  ├─ server/                 # Cloudflare Worker + RoomDurableObject (Task 3)
│  └─ web/                    # Vite + React + TS PWA, sonra Capacitor (Task 3, 7, 8)
├─ package.json               # pnpm workspace
└─ tsconfig.base.json
```

Next.js kullanmıyoruz: sunucu tarafında sayfa üretmeye (SSR) ihtiyaç yok, Capacitor statik çıktıyı doğrudan paketler, Vite çok daha küçük ve hızlı.

## 4. Protokol

- **Oda kurma / katılma (HTTP):** `POST /api/rooms` ve `POST /api/rooms/:kod/join` → `{kod, playerId, token}`. Kod sunucuda rastgele seçilir, doluysa başka kod denenir.
- **WebSocket:** `GET /ws/:kod`. İlk mesaj her zaman `RESUME {token}`. İlk bağlanma ile yeniden bağlanma aynı yoldan geçer.
- **İstemci → sunucu:** yalnızca niyet (`protocol.ts` → `ClientMessage`).
- **Sunucu → istemci:**
  - `SNAPSHOT` — o oyuncunun **tam** kişisel görünümü + `serverNow`. Her durum değişiminde ve her bağlanmada gönderilir. Fark (diff) yok; görünüm birkaç KB.
  - `NARRATE` — yalnızca anlatıcı telefona: "şu anonsu çal".
  - `AVATARS` — profil fotoğrafları ayrı gönderilir: bağlanınca hepsi, sonra yalnızca değişenler (istemci birleştirir).
  - `ERROR`.
- **Zaman:** Görünümdeki tüm süreler mutlak `endsAt`; istemci `serverNow` ile saat farkını düzeltir.
- **Kimlik:** Odaya ilk girişte 128 bit rastgele `sessionToken`; sunucu yalnızca özetini (hash) saklar, telefon `localStorage`'da `{kod, token}` tutar.

## 5. Motor sözleşmesi

```ts
reduce(state: GameState, event: GameEvent): { state: GameState; effects: Effect[] }
nextDeadline(state: GameState): number | null      // sunucu alarmı buna kurar
viewFor(state: GameState, playerId: PlayerId): GameView
```
- Saat motora olayla gelir (`event.now`); motor `Date.now()` çağırmaz.
- Rastgelelik `state.rng` (mulberry32 durumu) üzerinden; aynı tohum + aynı olaylar = aynı oyun.
- Süreler `GameConfig` ile gelir; anons süreleri ses manifestinden (`clipDurationsMs`) — gece turu sayacı anons bitince başlasın diye.
- Zamanlayıcı yalnızca `TICK` olayıdır: sunucu `nextDeadline` anında `TICK` gönderir.

## 6. Ses ve ekran

- Anonslar `apps/web/public/audio/*.opus` (kısa, toplam < 1 MB hedef) + `manifest.json` (süreler). Sunucu da aynı manifesti kullanır.
- Tüm telefonlarda oyun süresince Screen Wake Lock.
- Profil fotoğrafı telefonda 128×128 WebP'ye küçültülür (~10 KB) ve yalnızca oda yaşadığı sürece tutulur.

## 7. Test

- Vitest. `docs/01` §5 (Z1–Z9) ve §7 tabloları birebir senaryo testi olur.
- Rol tablosu testi: her oyuncu sayısında toplam = N ve doğrulama geçer.

## 8. Müzik ve ses efektleri

### 8.1 İstenen ses akışı

| Kimlik | Ne zaman | Tekrar | Ses |
|---|---|---|---|
| `NIGHT_AMBIENCE` | "Geceye geçiliyor"dan sabah "Herkes gözlerini açsın"a kadar | Döngü | %50 |
| `DOCTOR_THEME` | Gece: Duktur sırasının anonsu bitince → "Duktur gözlerini kapatsın" anonsuna kadar. Bu sürede gece ambiyansı duraklar. Duktur ölmüş olsa bile çalar, yoksa ses ölümü ele verir. | Döngü | %100 |
| `DOCTOR_THEME` (gerilim) | Oylama bitti, biri ölecek: fotoğrafı + adı görünür, şarkı ~8 sn çalar, **sonra** rolü açıklanır. Eşitlikte çalmaz. | Tek sefer | %100 |

Müzik yalnızca anlatıcı telefonda çalar. Motor hangi parçanın çalacağını durumdan türetir (`musicFor(state)`), yani anlatıcı telefon yeniden bağlanınca doğru parçaya döner. Tek seferlik efektler `Effect` olarak gider.

### 8.2 Ses dosyaları — YouTube'dan değil, anlatıcı telefondan

Verilen beş bağlantı da başkalarına ait içerik: iki TV dizisi/programı müziği, bir TV yayınından kesit, bir şirketin videosu ve bir ambiyans kanalı. Bunlar:

- **Siteye gömülüp herkese açık bir domainden yayınlanamaz:** telif hakkı sahiplerine ait.
- **YouTube oynatıcısıyla da çalınamaz:** oyunun ortasında reklam girebilir. iOS'ta YouTube oynatıcısının sesi koddan kısılamaz, yani %50 kısıklık uygulanamaz. YouTube kuralları da oynatıcının gizlenmesine izin vermez.

**Çözüm:** Lobide oda kurucusunun telefonunda **"Sesler"** ekranı olur. Her yuva (`NIGHT_AMBIENCE`, `DOCTOR_THEME`) için kurucu kendi telefonundan bir ses dosyası seçer. Dosyalar yalnızca o telefonun tarayıcı deposunda (IndexedDB) kalır, sunucuya yüklenmez, domainde yayınlanmaz. Bir sonraki oyunlarda yeniden seçmek gerekmez. Yuvası boş kalan efekt sessiz geçer. İstenirse gece ambiyansı için telifsiz (CC0) bir cırcır böceği/kurt sesi varsayılan olarak pakete eklenebilir.

### 8.3 Ses seviyesi
iOS Safari'de `<audio>.volume` salt okunurdur. Bu yüzden tüm sesler Web Audio API üzerinden çalınır. İki kanal vardır: **müzik** (parça başına kazanç: %50 / %100) ve **anons** (%100). Anons çalarken müzik kısa süreliğine kısılır (ducking).

## 9. Güncel ses düzeni (§8'in yerine geçer)

İki kanal: **arka fon** (anons ve efekt sırasında kısılır) ve **efekt**. Hazır sesler `apps/web/public/audio/` altında; **repoya girmez** (`.gitignore`), yayın ve APK bu bilgisayardan derlenir. Başka bir bilgisayarda derlemek için dosyaları bu klasöre koymak gerekir. Sesler ekranında seçilen dosya hazır sesin yerine geçer.

| Dosya | Yuva | Ne zaman |
|---|---|---|
| `night_ambience.mp3` (1 saatlik kaydın ilk 6 dk'sı) | NIGHT_AMBIENCE | Gece arka fonu, %50, döngü |
| `night_kill.mp3` | NIGHT_KILL | Vampirler gece öldürdüyse sabah, 1 kez |
| `villager_death.mp3` | VILLAGER_DEATH | Köylü gündüz ölünce, 2 kez |
| `eniste_death.mp3` | ENISTE_DEATH | KÜÇÜK ENİŞTEYDİ yazısıyla, 2 kez |
| `applause.mp3` | APPLAUSE | Duktur kurtardıysa sabah, yükseltilmiş, 2 kez |
| *(yok)* | DOCTOR_THEME | Duktur turunda 0:56–1:12 döngü; linçten önce gerilim. Dosya yokken gece fonu sürer |

**Güncelleme:** Lobideki Sesler ekranı kaldırıldı; artık yeni dosya seçilemez. Bir telefonda daha önce seçilmiş dosya varsa o telefonda çalmaya devam eder.

## 10. Son ses ve süre düzeni

- Vampir ölüm sesi kaldırıldı: vampir ölünce yeni ses başlamaz.
- Gece arka fonu %25 seviyede. Gündüz sesli anons yok; yalnızca ekran yazısı ve müzik.
- Anlatıcı telefon anons bitince `NARRATION_DONE` gönderir; sayaç ve tur şarkısı o an başlar (haber gelmezse süre sonunda ilerler).
- Yeni sesler: `drunk_turn.mp3` (Sarhoş turu, 1 kez), `drunk_day.mp3` (gündüz sarhoş duyurusu; bitince tartışma başlar). Enişte şarkısı "KÜÇÜK ENİŞTE YANINDA" ile başlar.
- `apps/web/private-audio/doctor.mp3` (0:56–1:12 döngü) **yalnızca yerel APK'ye** girer; sitede ve repoda yoktur. Bu APK paylaşılmamalı ve mağazaya yüklenmemelidir.
- Süreler: gündüz 6 dk, gece turu 90 sn, Enişte 30 sn, Avcı 45 sn, tanışma bakışı 30 sn. Hamle onaylanınca / herkes oy verince son 10 sn (Sarhoş ve Bekçi turu şarkı bitmeden kapanmaz). Sahibi ölü rolün turu 17–45 sn rastgele.
- Tüm seçimlerde seçili kişiye tekrar dokunmak seçimi kaldırır; Sarhoş, Bekçi, Küçük Enişte ve Avcı da onayla kesinleşir.

## 11. Anons listesi ve "Kimse ölmesin" (en güncel)

Sesli okunan yalnızca şunlar: "Gündüz tartışmalar başladı" · "Gündüz oylama bitti" · "Gece başlıyor. Gözleri kapatalım." · "Vampirler / Duktuur / Polis / Sarhoş / Bekçi gözünü açsın" · "Herkes gözünü kapatsın" · "Sevgililer gözünü açsın" (tanışma gecesi, Sevgili varsa) · "Herkes gözünü açsın. Gece bitti." Geri kalan her şey ekran yazısıdır ve 2–3 sn görünür (istisna: sarhoş duyurusu şarkı süresince, linç gerilimi 8 sn, alkışlı sabah 4,5 sn).

Sevgililer için ayrı tanışma adımı yoktur; partner, rol kartı açıkken (ve basılı tutunca) görünür.

Gündüz oylamasında herkes **"Gündüz kimse ölmesin"** oyu verebilir; diğer oylar gibi onaylanır ve geri alınabilir. Tek başına en çok oyu alırsa kimse ölmez; bir oyuncuyla eşitse de kimse ölmez.

**Sevgili şarkısı:** `apps/web/public/audio/lovers.mp3` (kaynak kaydın 5:15–5:49 arası, 34 sn). "SEVGİLİYDİ" yazısıyla başlar; "yaşayan vampir sayısı" ekranı şarkı bitene kadar kalır. Diğer hazır sesler gibi `apps/web/public/audio/` altındadır (sitede ve APK'de; repoda değil).

## 12. Masa geri bildirimi (en güncel; §8–§11 ile çelişirse bu geçerli)

- Her ses son 5 sn'de kısılarak biter (kısa seslerde sürenin %70'i). Tur sesleri tur sonuna göre kısılır; gece fonu kısılmaz.
- Gündüz giriş sesi tek kez (7,4 sn). Sarhoş duyurusu 5,65 sn (şarkının ilk yarısı). Alkış 3 kez. Sevgili şarkısı 20 sn (kaynağın 5:15'inden). Gündüz ölen köylü için ses yok.
- `surprise.mp3`: Avcı ya da Küçük Enişte vampir olmayan birini götürünce, rolü açıklanırken 1 kez (Sevgili'de Sevgili şarkısı çalar). Enişte'nin götürdüğünün rolü her zaman yazılır.
- Oylamada hedef başına toplam oy iki oylama tipinde de görünür (kimin verdiği yalnızca açık oylamada).
- Vampir onayladıktan sonra da tur bitene kadar seçimini değiştirebilir.
- Avcı: "Ateş et" → "Emin misin" (İptal / Ateş et). Nişanda "İptal — kimseyi vurma"; süre biterse ya da iptalde mermi kalır.
- Sahibi ölü rolün turu: 5–20 sn rastgele "düşünme" + son 10 sn (tur şarkısından kısa olmaz).

## 13. Süre ve ses düzeltmeleri (§12'nin üzerine)

- Duktur, Polis, Sarhoş ve Bekçi onaylayınca 5 sn sayılır (vampirler ve gündüz 10 sn). Tur şarkısı için ek bekleme yoktur; şarkı tur sonuyla kısılarak biter. Ölü rol: 5–20 sn düşünme + 5 sn.
- Polis turunda ayrı müzik yoktur; gece arka fonu sürer. Linç öncesi "Köy kararını verdi" ekranı 4 sn. Linçte "KÖYLÜYDÜ" çıkarsa şaşırma şarkısı.
- Gündüz listesinde oyuncu kendini de görür (seçemez); aldığı oy ve oy verenler diğerleri gibi görünür.

## 14. Tamamlanınca 3 saniye

Seçim ya da oylama tamamlanınca kalan sayım her yerde 3 sn: vampirlerin hepsi onayladığında, Duktur/Polis/Sarhoş/Bekçi onayladığında ve herkes oy verdiğinde. Süre kendiliğinden dolarken çıkan "SON 10 SANİYE" uyarısı değişmedi. Ölü rol: 5–20 sn düşünme + 3 sn.

## 15. Kaos modu

Lobide "Kaos modu" açıksa (yalnızca oda kurucusu, oyun dışında) her gece roller sırayla değil **aynı anda** oynar. Tanışma gecesi etkilenmez.

- Akış: `NIGHT_CHAOS` INTRO ("Kaos gecesi başlıyor…" anonsu) → ACT (45 sn pencere; herkes aynı ekranı görür) → RESULT (5 sn, yalnızca Bekçi rolü oyunda varsa; sonucu Bekçi görür) → sabah ("Gece bitti.").
- Aktif roller (Vampir, Duktur, Polis, Sarhoş, Bekçi) gerçek seçim yapar; diğer canlı oyuncular sahte seçim + onay yapar, etkisiz ve bitişi geciktirmez. Ekranlar rolü ele vermez (başlık ve ipuçları aynı).
- Tüm canlı aktif roller onaylayınca 3 sn sayılır. Sahibi ölü roller "oynuyormuş" gibi 4–8 sn sahte süre alır; gece bundan önce bitmez.
- Bekçi'nin sonucu tüm hamleler belli olunca hesaplanır. Kaos gecesinde rol şarkıları yok, yalnızca gece fonu çalar.
- Kurallar (kısıtlar, sabah çözümü, ölüm zinciri) sıralı geceyle aynıdır.


## 14. Gündüz tartışma müziği

- `apps/web/public/audio/day_music.mp3` (`DAY_MUSIC`): tartışma boyunca %15 seviyede döner; Avcı nişan alırken susar, sonra kaldığı yerden sürer. Dosya diğer sesler gibi repoda yoktur; yoksa tartışma sessiz geçer.

## 16. Yeni ses seti (en güncel; §8–§15 ile çelişirse bu geçerli)

Eski müziklerin tümü kaldırıldı; telefonda daha önce seçilmiş dosyalar da kullanılmaz. Dosyalar `apps/web/public/audio/` altındadır, repoya girmez; dosyası olmayan ses sessiz geçer. Eşleme: `apps/web/src/sounds.ts`, ne zaman çalacağı: `packages/engine/src/view.ts` (`musicFor`).

**Tekrar kuralı:** yalnız gündüz tartışma müziği başa sarar; alkış ve Postacı turu 3, Küçük Enişte'nin seçimi 2 kez çalar. Diğer her ses bir kez çalar, süresi bitince susar ve durum her tekrarlandığında (her gece, her gündüz) baştan başlar. Kendi süresi dolmadan ekran değişirse son 0,8 saniyede kısılır.

| Dosya | Ne zaman |
|---|---|
| `intro` | Açılış ekranına ilk dokunuş (her telefonda; süren bir oyuna geri dönülüyorsa çalmaz) |
| `role_look` | Oyun başında roller bakılırken |
| `vampire_turn`, `guard_turn`, `police_turn`, `fortune_turn`, `medium_turn`, `drunk_turn`, `gossip_turn`, `silence_turn`, `singer_turn`, `cuff_turn`, `watch_turn` | Anons bitince o rolün gece turunda; rolün sahibi ölüyse de çalar |
| `cafe_turn`, `wizard_turn`, `barber_turn`, `cult_turn` | Kahveci, Büyücü, Berber, Tarikatçı turu |
| `postman_turn` | Postacı turu; yazma süresi uzun olduğu için en fazla 3 kez |
| `eniste_choose` | Küçük Enişte kimi götüreceğini seçerken (20 sn, 2 kez) |
| `shepherd` | Gündüz ölen Çoban, 10 sn içinde seçerken; seçince kısılır |
| `lawyer_1`, `lawyer_2` | Avukat müvekkilini seçince (10 sn); her kullanımda sıra öbür şarkıya geçer, oda oyunlar arasında hatırlar |
| `letter` | Gündüz, mektup okunmadan önce (10 sn) |
| `doctor` | Duktur turu (artık sitede de var; `private-audio` klasörü boş) |
| `night_death` | Gece biri öldüyse sabah yazısıyla |
| `applause` | Duktur kurtarınca, 3 kez |
| `bet_music` | Sabah kumarı |
| `day_music` | Tartışma; kısık, başa sarar |
| `no_votes` | Tartışma açılalı 1 dakika oldu ve hiç oy yok; bu sırada gündüz müziği susar, ilk oyda kesilir |
| `tie_draw` | Beraberlik ekranı (5,6 sn) |
| `hunter_draw` | Avcı silahını çekince, hedef seçene kadar |
| `hunter_shot` | Hedefe dokunulduğu an |
| `villager_taken` | Rol yazısıyla: Avcı / Küçük Enişte köylü tarafından birini götürünce ya da köylü asılınca. Ayrıca Avcı süreyi kaçırınca |
| `lover_taken` | Rol yazısıyla: Avcı Sevgili'yi vurunca, Küçük Enişte Sevgili'yi götürünce |
| `lover_death` | Rol yazısıyla: Sevgili gece ölünce ya da asılınca |
| `eniste_vampire` | Rol yazısıyla: Küçük Enişte vampiri götürünce |
| `vampire_hanged` | Rol yazısıyla: asılan vampir çıkınca |

Linç öncesi gerilim ekranı, gündüz sarhoş duyurusu ve kaos gecesi sessizdir.

## Diller (TR / EN)

- Her telefon kendi dilini seçer (sağ üstteki EN/TR; `localStorage: vk.lang`, seçilmediyse Türkçe). Oda dili diye bir şey yoktur.
- Ekran yazıları `apps/web/src/i18n/en.ts` sözlüğünden gelir; anahtar Türkçe yazının kendisidir (`t("…")`). Karşılığı olmayan yazıda typecheck hata verir. Rol metinleri `roleInfo.ts` ve `i18n/roles.en.ts` içindedir.
- Sunucu ve motor hataları Türkçe gönderir, ekran çevirir; eksik çeviriyi `apps/server/src/i18n.test.mjs` yakalar.
- Anonslar kurucunun telefonunun dilinde okunur. Türkçede kayıtlar (`audio/narration/`), İngilizcede telefonun kendi sesi (`NARRATION_TEXT_EN`). İngilizce kayıt eklenirse `narrator.ts` içindeki `CLIP_DIR` ayarlanır.

## Botlar

Kurallar: `docs/01` §20. Karar `packages/engine/src/bots.ts` içinde saf fonksiyondur ve girdi olarak yalnızca botun koltuğuna giden `PlayerView` ile ondan biriken hafızayı alır; `GameState` görmez. `apps/server/src/bots.ts` her kayıttan önce botların ekranına bakar (`syncBots`), işlerine saat verir ve zamanı gelince hamleyi telefondan gelmiş gibi `applyPlayerAction` ile oynatır (`runBots`). Durable Object alarmı motorun son tarihi ile sıradaki bot anından erken olanına kurulur. Hafıza, sohbet ve saatler `RoomRecord.bots` içinde odayla kaydedilir. Seviye farkı `botLevels.test.ts` içinde yüzlerce deneme oyunuyla ölçülür.
