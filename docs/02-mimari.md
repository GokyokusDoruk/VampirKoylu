# Task 2 — Teknoloji Yığını, Klasör Yapısı ve Veri Modelleri

> Durum: **TASLAK — onay bekliyor** (yalnızca §2'deki barındırma seçimi). Veri modelleri koda döküldü: `packages/engine/src/`.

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

- **İstemci → sunucu:** yalnızca niyet (`protocol.ts` → `ClientMessage`).
- **Sunucu → istemci:**
  - `SNAPSHOT` — o oyuncunun **tam** kişisel görünümü + `serverNow`. Her durum değişiminde ve her bağlanmada gönderilir. Fark (diff) yok; görünüm birkaç KB.
  - `NARRATE` — yalnızca anlatıcı telefona: "şu anonsu çal".
  - `AVATARS` — profil fotoğrafları ayrı ve bir kez gönderilir (görünüm şişmesin).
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
