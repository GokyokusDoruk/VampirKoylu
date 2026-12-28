# Botlar: tasarım

> Durum: **ONAYLANDI.** "(öneri)" yazanlar da onayla kesinleşti.

## 1. Amaç

Odaya üç seviyede (kolay, orta, zor) bot eklenebilsin; az kişiyken de oyun oynanabilsin. Botların ne düşündüğü gündüz ekranının altındaki sohbet kutusundan izlenebilsin.

**Hedefler**
- Seviyeler gözle görülür biçimde ayrışır: zor > orta > kolay.
- Aynı seviyedeki botlar aynı kişiye oy vermek zorunda değildir; her oy olasılıkla seçilir.
- Botlar bir insan oyuncunun gördüğünden fazlasını görmez.

**Kapsam dışı**
- İnsanların sohbete yazması, botların sesli konuşmayı anlaması, yapay zekâ servisiyle üretilen serbest cümleler.

**Olmaması gerekenler**
- Botun gizli bilgi kullanması ya da sızdırması.
- Botların insanlar konuşamadan oylamayı bitirmesi.
- Kolay botun *hiçbir zaman* vampiri tutturamaması: oyu bedava masumiyet kanıtı olurdu.

## 2. Yaklaşımlar

| Yol | Artısı | Eksisi |
|---|---|---|
| **Sunucuda, kural ve olasılıkla (seçilen)** | Kimsenin telefonuna bağlı değil, gizli bilgi telefona gitmez, ücretsiz, test edilebilir | Zekâsı yazdığımız kurallar kadar |
| Kurucunun telefonunda | Sunucuya az iş | Telefon uyuyunca botlar durur; botların rolleri telefona gider, hileye açık |
| Yapay zekâ servisiyle | Doğal cümleler | Ücretli, gecikmeli, seviyesi ayarlanamaz; istenen zaten kalıp cümleler |

Yapım biçimini kullanıcı bize bıraktı; seçim bizim.

## 3. Lobi

- Yalnızca kurucu görür: **Bot ekle: Kolay / Orta / Zor**. Her dokunuş bir bot ekler; seviyeler karışabilir. İnsan + bot toplamı en fazla 20'dir.
- Bot adını şu listeden rastgele alır: Doruk, Dilan, Kadir, Şahin, Nil, Alper, Özlem, Ekin, Berk, Altay, Eren, Mert, Onur, Özge. Odadaki bir insanın ya da başka bir botun adı verilmez.
- Listedeki 14 ad biterse sayı eklenir: "Doruk 2" (öneri).
- Botun yanında 🤖 ve seviyesi yazar. Bu işaret oyunda da görünür (öneri).
- Kurucu botu tek dokunuşla çıkarır. Botlar "yeni oyun"da odada kalır.
- Bot her zaman bağlı sayılır. Kurucu ya da anlatıcı olamaz. Odada yalnızca botlar kalırsa oda kapanır.
- Lobide bir insan, botun adıyla girerse ad insanın olur, bot listeden boşta olan başka bir ada geçer (öneri). İnsan hiçbir durumda botun yerine geçmez; oyun sürerken zaten yeni oyuncu giremez.
- Bot varken kapalı oylama seçiliyse not: "Botlar açık oylamada daha iyi oynar" (öneri).

## 4. Botun gördüğü

Bot kararını yalnızca o koltuktaki oyuncuya gönderilen görünümden ve bunlardan biriktirdiği hafızadan verir: kendi rolü, takım arkadaşları, gece öğrendikleri, ölümler ve açıklanan kategoriler, sayılar, hayalet renkleri, bot sohbeti.

Kimin kime oy verdiğini **yalnızca açık oylamada** bilir. Kapalıda o da yalnızca toplamları görür.

## 5. Seviyeler

| | Kolay | Orta | Zor |
|---|---|---|---|
| Hafıza | Yok | Bugün ve önceki gün | Bütün oyun |
| Oy analizi | Yok | O günün ve önceki günün oyları: kim kime oy verdi, kim çok oy aldı | Bütün günlerin oyları: kim kimi astırdı, kim vampiri korudu, kimler birlikte oy veriyor |
| Ölümler | Önemsemez | Köylü astıranlardan biraz şüphelenir | Her açıklamadan sonra geçmiş oyları baştan değerlendirir |
| Gece gücü | Rastgele | Çoğunlukla mantıklı | En çok bilgi veren / en tehlikeli hedef |
| Kendi öğrendiği | Bazen göz ardı eder | Kullanır | Kullanır; Kurt Adam ve büyü payını hesaplar |
| Oy | Rastgele, saçma hatalarla | Şüphelilerinden birine | Çoğunlukla en yüksek ihtimale |

**Oylar ana kanıttır** (orta ve zor). Açık oylamada her günün "kim kime oy verdi" kaydı tutulur ve ölenlerin kimliği açıklandıkça yorumlanır:

| Görülen | Yorumu |
|---|---|
| Vampir çıkan birine oy vermişti | Daha masum |
| Köylü çıkan birinin asılmasına oy vermişti | Biraz daha şüpheli |
| Vampir asılırken başkasına ya da "kimse ölmesin"e oy vermişti | Daha şüpheli |
| Vampir çıkan biri ona hiç oy vermemişti | Biraz daha şüpheli |
| Vampir çıkan biriyle sürekli aynı kişilere oy vermişti | Daha şüpheli (yalnız zor) |
| Sonucu belli oylamada son anda çoğunluğa katıldı | Zayıf kanıt sayılır (yalnız zor) |

Hiçbiri kesin kanıt değildir, yalnızca puanı değiştirir. Orta bot bunları son iki güne, zor bot bütün oyuna uygular. Kapalı oylamada kişi kişi kayıt olmadığından yalnızca toplam oylar kullanılır.

**Olasılık**
- Her bot yaşayan herkes için kendi şüphe puanını tutar. Rolleri ve bildikleri farklı olduğu için puanlar farklıdır.
- Her bota oyun başında küçük bir kişilik verilir (oylara / ölümlere ne kadar önem verdiği, ne kadar çabuk şüphelendiği).
- Oy bu puanlarla ağırlıklı kurayla seçilir; seviye kuranın keskinliğini belirler. Kanıt zayıfsa zor botun oyları da dağılır.
- "Kimse ölmesin" de seçilebilir; kanıt zayıfken orta ve zorda ihtimali artar (öneri).

**Kolay botun hataları:** Polisken bulduğu vampire oy vermemek, vampirken arkadaşına oy vermek, masum bildiğini suçlamak. Vampiri ancak şans eseri tutturur.

**Vampir bot:** Amacı köylüleri astırmaktır. Orta ve zor arkadaşını korur; kendini gizlemek için arada arkadaşına oy verir (orta %10; zor, karşısında oylara bakan ne kadar çok kişi varsa o kadar, en çok %50; arkadaşı zaten asılacaksa daha sık). Gece arkadaşlarının seçimine uyar; insan bir vampir seçim yaptıysa onu izler (öneri).

**Bütün roller oynanır.** Gündüz güçleri (Avcı, Avukat, Çoban, Küçük Enişte, kumar) dahil. Postacı bot hazır mektuplardan birini yollar (öneri). Kumarbaz ve Tarikatçı kendi kazanma koşulu için oynar.

## 6. Sohbet kutusu

Gündüz oylama listesinin en altında durur. Herkes okur (ölüler dahil), yalnızca botlar yazar. O günün mesajları görünür.

1. Bence {isim} vampir.
2. {isim} bana {rol} gibi geliyor.
3. {isim} masum, ona oy vermeyin.
4. {isim} çok şüpheli davranıyor.
5. {isim} ile {isim} aynı takımda olabilir.
6. Henüz kimseden emin değilim.

- Yaşayan her bot günde 1–2 cümle yazar. Cümle botun düşüncesinden seçilir; {rol} yalnızca o oyunda bulunan rollerden olur.
- **Vampir bot yalan söyler:** masumu suçlar, arkadaşını aklar. Kolay beceriksizce, zor inandırıcı biçimde.
- Köylü bot düşündüğünü yazar.
- **Bilgi veren roller** (Polis, Yedek Polis, Duktur, Bekçi, Falcı, Medyum, Berber) gücünü mantıklı ama yanılabilir kullanır; kimse %100 bilmez. Rolünü ve bildiklerini **ilk gün asla**, ikinci günden sonra **yalnızca bazen** açıklar: "Ben Polis: Ali vampir takımından, Can köylü takımından."
- **Sahte rol:** vampir botlar oyundaki herhangi bir köylü rolünü sahiplenip bilgi uydurabilir (zor daha sık; oyunda en fazla iki kez, hep aynı rol). Söyleyecek bilgisi olmayan köylü bot da arada blöf yapar ama kimseyi suçlamaz. Botlar açıklamalara körü körüne inanmaz; zor bot çelişen sözü fark eder.
- **İtiraf:** gündüz en çok oyu alan ve çoğunluğa 1–2 oyu kalan bot, günde bir kez **%10 ihtimalle** rolünü itiraf eder; itiraf %60 doğru, %40 yalandır.
- **İlk gündüz:** ipucu olmadığı için her bot %95 ihtimalle "Kimse ölmesin"e basar.
- **Gece süresi:** bot hamlesi 3–7 sn arasında rastgele biter; 3 sn son sayımla tur, ölü rolün sahte turuyla aynı (6–10 sn) sürer, süreden rol anlaşılmaz.
- **Seviye farkı:** kolay vampir arkadaşını sohbette açıkça savunur; orta ve zor köylü bunu (zor bütün oyun boyunca) kanıt sayar. Zor köylü oyunu bölmemeye, zor vampir oy toplamış masumun üstüne gitmeye çalışır.
- **Tehdit:** asılmak üzere olup itiraf etmeyen bot bazen (%40) "Beni asarsanız sonuçlarına katlanırsınız!" der.
- **Atışma:** her gündüz bir kez botlar birbirine laf atar: "Eren, sen Doruk'u savundun!" (bazen alakasızca "Abdülhamit'i") → "Hayır, ben savunmadım! Çıkart göster!" → üçüncü bot "Alçak, puşt!". İki kalıp daha vardır. Kimsenin şüphesini etkilemez.
- Kaynana'nın susturduğu bot o gün yazmaz. Türkücü'nün seçtiğinin cümlesi ♪ ile çıkar (öneri). Ölen bot yazmaz.
- Cümleler telefonun diline göre Türkçe ya da İngilizce görünür (oyun iki dilli).
- Oyun bitince her botun gün gün **ne yazdığı ve gerçekte kimden şüphelendiği** listelenir. Oyun sürerken gerçek düşünceler hiçbir telefona gönderilmez.

## 7. Zamanlama

- Cümleler tartışma süresinin **ilk yarısında**, oylar **ikinci yarısında**, her bot için ayrı rastgele bir saniyede gelir. 2 dakikalık günde: 0–60 sn cümle, 60 sn'den son 10 saniyeye kadar oy.
- Oy kullanabilen bütün yaşayan insanlar oy verdiyse (ya da hiç kalmadıysa) botlar beklemez: kalan cümleler ve oylar birkaç saniyeye yayılarak gelir.
- Avukat ya da Avcı yüzünden oylar iade edilirse botlar kalan süreye göre yeniden oy zamanı seçer; mesaj hakkı yenilenmez.
- Gece hamleleri de tur içinde rastgele bir saniyede yapılır; tur süresi kuralları değişmez.
- Kurucu çıkıp oyun durduğunda botlar da durur, dönünce kaldığı yerden sürer.

## 8. Yapım kısıtları

- Kurallar değişmez: bot hamleleri insanlarınkiyle aynı yoldan geçer ve aynı denetime uğrar. Geçersiz kalan hamle oyunu durdurmaz; bot yeniden seçer.
- Karar kısmı saf ve tohumlu olur: aynı durum + aynı tohum = aynı karar.
- Bot hafızası ve planlanan saniyeler odayla birlikte kaydedilir; sunucu uyuyup uyansa da kaybolmaz. Botsuz ve eski kayıtlı odalar aynen çalışır.

## 9. Başarı ölçütü

- Yalnızca botlardan oluşan çok sayıda deneme oyunu her rol setinde, sıralı ve kaos gecede, takılmadan biter.
- Açık oylamada köylü botların vampir takımına oy verme oranı: zor > orta > kolay, farklar belirgin; kolay rastgele seçim düzeyindedir.
- Aynı seviyedeki botlar aynı günde farklı kişilere oy verebilir.
- Botun kararı, görmemesi gereken bilgi değiştirilince değişmez.

## 10. Yapana bırakılanlar

Puan ağırlıkları, kesin gecikmeler, hazır mektuplar ve kutunun mevcut tasarıma uyan görünümü.
