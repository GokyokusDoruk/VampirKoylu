# Task 8 — Web Yayını ve iOS / Android Paketleme

## 1. Web (canlı)

| | |
|---|---|
| Adres | https://vampirkoylu.dorukplays.com |
| Barındırma | Cloudflare Worker `vampir-koylu` + Durable Object `RoomDO` (oda başına bir nesne) |
| HTTPS / WSS | Cloudflare'in özel alan adı sertifikası; WebSocket `wss://…/ws/<kod>` |
| Giriş kartı | dorukplays.com → "Vampir Köylü" kartı (`Documents\dorukplays\index.html`) |

Yayınlamak (VampirKoylu klasöründe):

```powershell
pnpm run deploy
```

`pnpm deploy` değil, `pnpm run deploy` — ilki pnpm'in kendi komutudur.

**Bağlantı dayanıklılığı (zaten var):** her bağlanmada tam görünüm, kopunca 0,5 → 5 sn aralıkla otomatik yeniden bağlanma, telefon uyanınca / internet gelince anında bağlanma, sunucu yeniden başlasa da oda durumu Durable Object deposunda kalır.

## 2. Mobil uygulama (Capacitor)

Uygulama, web sürümünün aynısını **telefondaki yerel dosyalardan** açar ve canlı sunucuya bağlanır. Sitenin sarmalanmış hali değildir (Apple 4.2 "yalnızca web sitesi" reddine karşı).

| | |
|---|---|
| Paket kimliği | `com.dorukplays.vampirkoylu` |
| Ad | Vampir Köylü |
| Sunucu | `apps/web/.env.app` → `VITE_API_ORIGIN=https://vampirkoylu.dorukplays.com` |
| Yerel eklentiler | `@capacitor-community/text-to-speech` (anlatıcı sesi), `@capacitor-community/keep-awake` (ekranı açık tut) |
| Capacitor | 8.x (eklentiler henüz 9'u desteklemiyor) |

Neden yerel eklenti: **Android WebView'da Web Speech API yoktur**, yani tarayıcıdaki Türkçe anons uygulamada çalışmaz; uygulamada anonsu Android/iOS'un kendi TTS motoru okur. Ekranı açık tutma da tarayıcı API'si yerine yerel eklentiyle yapılır.

### Komutlar (`apps/web` içinde)

| Komut | Ne yapar |
|---|---|
| `pnpm cap:sync` | Uygulama derlemesini (`dist-app`) üretir ve Android/iOS projelerine kopyalar |
| `pnpm android` | Senkronlar ve Android Studio'da açar |
| `pnpm ios` | Senkronlar ve Xcode'da açar (yalnızca Mac) |
| `pnpm icons` | `public/icon.svg`'den uygulama simgelerini üretir |

### Android

Bu bilgisayarda Android Studio ve SDK kurulu. Android Studio'nun içindeki JDK 25, Capacitor 8'in Gradle 8.14'ü ile çalışmaz; bu yüzden ayrıca **Temurin JDK 21** kuruldu (`%USERPROFILE%\.jdks\jdk-21.0.13.1+2`). Hata ayıklama APK'si:

```powershell
cd apps/web; pnpm cap:sync; cd android; $env:JAVA_HOME="$env:USERPROFILE\.jdks\jdk-21.0.13.1+2"; .\gradlew.bat assembleDebug
```

Android Studio'dan derlerken: *Settings → Build Tools → Gradle → Gradle JDK* = bu JDK 21.

Çıktı: `apps/web/android/app/build/outputs/apk/debug/app-debug.apk` → telefona kopyalayıp kurulabilir (Ayarlar → bilinmeyen kaynaklara izin).

Google Play için (senin yapman gerekenler):
1. Google Play Console hesabı (tek seferlik 25 $).
2. Android Studio → *Build → Generate Signed App Bundle* ile imza anahtarı oluştur. **Anahtarı ve şifresini kaybetme, repoya koyma.**
3. `.aab` dosyasını Play Console'da önce "Dahili test"e yükle, arkadaşlarını test kullanıcısı olarak ekle.

### iOS

Windows'ta iOS derlenemez; Xcode ve bir Mac gerekir. Proje (`apps/web/ios`) hazır.

1. Mac'te repoyu klonla, `pnpm install`, `cd apps/web`, `pnpm ios`.
2. Xcode → *Signing & Capabilities* → Apple hesabını (Team) seç.
3. Kendi iPhone'unda denemek ücretsiz hesapla mümkün (7 gün geçerli). TestFlight / App Store için Apple Developer Program gerekir (yıllık 99 $).
4. Mac yoksa: bulut derleme servisleri (ör. Codemagic, GitHub Actions macOS) — imza sertifikası yine Apple hesabından gelir.

## 3. Mağaza öncesi kontrol listesi

- [ ] Gerçek Android telefonda: anlatıcı sesi Türkçe okuyor mu, müzik %50 seviyede mi, anons sırasında kısılıyor mu
- [ ] Gerçek iPhone'da (Safari ve uygulama): aynı kontroller + ekran kilitlenmiyor mu
- [ ] Telefon kilitlenip açılınca oyuna geri dönüyor mu
- [ ] Gizlilik metni: profil fotoğrafı yalnızca oda süresince sunucuda tutulur, müzik dosyaları telefondan çıkmaz
- [ ] Mağaza görselleri ve açıklama
- [ ] Müzik dosyaları: uygulamaya gömülmez; her kullanıcı kendi telefonundan seçer (telif)
