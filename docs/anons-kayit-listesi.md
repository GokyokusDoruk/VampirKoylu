# Kendi sesinle anons kaydetme

Anlatıcı telefonda şu anda robot ses okuyor. Aşağıdaki cümleleri **kendi sesinle** kaydedip dosyaları
`apps/web/public/audio/narration/` klasörüne koyarsan, o anonslar senin sesinle çalar. Dosyası olmayan anons
robot sesle okunmaya devam eder, yani hepsini kaydetmek zorunda değilsin.

## Nasıl
1. Telefonun ses kaydedicisiyle her cümleyi ayrı kaydet (sessiz bir yerde, başta ve sonda uzun boşluk bırakma).
2. Dosyayı aşağıdaki **dosya adıyla** `mp3` ya da `wav` olarak kaydet (ör. `NIGHT_START.mp3`).
   Telefon kaydı `m4a` ise önce mp3'e çevir (ücretsiz çevirici siteleri var).
3. Dosyaları klasöre koy ve yayınla (`pnpm run deploy`, APK için `pnpm cap:sync`). Yayın sırasında kayıtların
   uzunluğu otomatik ölçülür; sayaç ve şarkılar kaydın bitmesini bekler.

Kayıtlar sitede herkese açık olur; kendi sesin olduğu için telif sorunu yoktur.

## Cümleler

| Dosya adı | Ne zaman | Söylenecek cümle |
|---|---|---|
| `NIGHT_START` | Gece başlarken | Gece başlıyor. Gözleri kapatalım. |
| `VAMPIRES_WAKE` | Tanışma gecesi | Vampirler gözünü açsın. |
| `EYES_CLOSE` | Tanışma gecesi | Herkes gözünü kapatsın. |
| `SETUP_WAKE` | Tanışma gecesi sonu | Herkes gözünü açsın. |
| `DAY_START` | Gündüz başlarken | Gündüz tartışmalar başladı. |
| `VOTE_CLOSED` | Oylama bitince | Gündüz oylama bitti. |
| `CHAOS_START` | Kaos modu: gece başlarken | Kaos gecesi başlıyor. Herkes telefonundan seçimini yapsın. |
| `CHAOS_END` | Kaos modu: sabah | Gece bitti. |
| `TURN_WAKE_VAMPIR` | Gece, vampirler | Vampirler gözünü açsın. |
| `TURN_WAKE_DUKTUR` | Gece, Duktur | Duktuuuur gözünü açsın. |
| `TURN_WAKE_FEDAI` | Gece, Fedai | Fedai gözünü açsın. |
| `TURN_WAKE_POLIS` | Gece, Polis | Polis veya Yedek Polis gözünü açsın. |
| `TURN_WAKE_SARHOS` | Gece, Sarhoş | Sarhoş gözünü açsın. |
| `TURN_WAKE_BEKCI` | Gece, Bekçi | Bekçi gözünü açsın. |
| `TURN_WAKE_FALCI` | Gece, Falcı | Falcı gözünü açsın. |
| `TURN_WAKE_MEDYUM` | Gece, Medyum | Medyum gözünü açsın. |
| `TURN_WAKE_DEDIKODUCU` | Gece, Dedikoducu | Dedikoducu gözünü açsın. |
| `TURN_WAKE_KAYNANA` | Gece, Kaynana | Kaynana gözünü açsın. |
| `TURN_NEXT_DUKTUR` | Gece, Duktur (önceki turun kapanışıyla) | Herkes gözünü kapatsın. Duktuuuur gözünü açsın. |
| `TURN_NEXT_FEDAI` | Gece, Fedai (önceki turun kapanışıyla) | Herkes gözünü kapatsın. Fedai gözünü açsın. |
| `TURN_NEXT_POLIS` | Gece, Polis (önceki turun kapanışıyla) | Herkes gözünü kapatsın. Polis veya Yedek Polis gözünü açsın. |
| `TURN_NEXT_SARHOS` | Gece, Sarhoş (önceki turun kapanışıyla) | Herkes gözünü kapatsın. Sarhoş gözünü açsın. |
| `TURN_NEXT_BEKCI` | Gece, Bekçi (önceki turun kapanışıyla) | Herkes gözünü kapatsın. Bekçi gözünü açsın. |
| `TURN_NEXT_FALCI` | Gece, Falcı (önceki turun kapanışıyla) | Herkes gözünü kapatsın. Falcı gözünü açsın. |
| `TURN_NEXT_MEDYUM` | Gece, Medyum (önceki turun kapanışıyla) | Herkes gözünü kapatsın. Medyum gözünü açsın. |
| `TURN_NEXT_DEDIKODUCU` | Gece, Dedikoducu (önceki turun kapanışıyla) | Herkes gözünü kapatsın. Dedikoducu gözünü açsın. |
| `TURN_NEXT_KAYNANA` | Gece, Kaynana (önceki turun kapanışıyla) | Herkes gözünü kapatsın. Kaynana gözünü açsın. |
| `TURN_SLEEP_VAMPIR` | Her turdan sonra | Herkes gözünü kapatsın. |
| `TURN_SLEEP_DUKTUR` | Her turdan sonra | Herkes gözünü kapatsın. |
| `TURN_SLEEP_FEDAI` | Her turdan sonra | Herkes gözünü kapatsın. |
| `TURN_SLEEP_POLIS` | Her turdan sonra | Herkes gözünü kapatsın. |
| `TURN_SLEEP_SARHOS` | Her turdan sonra | Herkes gözünü kapatsın. |
| `TURN_SLEEP_BEKCI` | Her turdan sonra | Herkes gözünü kapatsın. |
| `TURN_SLEEP_FALCI` | Her turdan sonra | Herkes gözünü kapatsın. |
| `TURN_SLEEP_MEDYUM` | Her turdan sonra | Herkes gözünü kapatsın. |
| `TURN_SLEEP_DEDIKODUCU` | Her turdan sonra | Herkes gözünü kapatsın. |
| `TURN_SLEEP_KAYNANA` | Her turdan sonra | Herkes gözünü kapatsın. |
| `NIGHT_END` | Sabah | Herkes gözünü açsın. Gece bitti. |

İlk gece turu `TURN_WAKE_*` ile, sonraki turlar `TURN_NEXT_*` ile açılır (kapanış ve açılış tek cümle). `TURN_SLEEP_*` yalnızca **son turdan sonra** okunur; bu dosyaların hepsi aynı cümledir, bir kez kaydedip hepsinin adına kopyalayabilirsin.
