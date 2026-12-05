# TikTok Uyum Rehberi — Mahalle canlı yayını

> Yayıncı için pratik rehber. Son araştırma: **Kasım 2026**. Kurallar sık değişir; önemli bir karar
> öncesi uygulamadaki **LIVE Center → Rules and guidance** sayfasını kontrol edin.
> Güven düzeyi etiketleri: **[RESMİ]** TikTok/YouTube/devlet kaynağı · **[YAYINCI]** sahibin kendi bilgisi ·
> **[İKİNCİL]** üçüncü taraf kaynak, doğrulanmadı · **[ÇIKARIM]** bizim yorumumuz.
> Bu belge hukuki/mali danışmanlık değildir.

**Platform önceliği:** Ana platform **TikTok**'tur. YouTube ikinci kanal / yedek gelir yoludur (§2.4).

---

## 0. Kısa özet (önce bunu oku)

1. **Hedef: 1.000 takipçi.** TikTok'ta canlı yayın açmak için 18+ yaş (✔ sende 30) ve genelde **1.000 takipçi** gerekir.
   Önce kısa videolarla 1.000'e ulaş; o zamana kadar sistemi `npm run dev` (mock) ile prova et.
2. **Hediyeler Türkiye'de alınabiliyor** (Gül, Aslan vb.) — yayıncı olarak sen de biliyorsun; uygulamada nasıl
   kontrol edeceğin §2.1'de.
3. **En büyük risk: "başında kimse olmayan" yayın.** TikTok'un LIVE Para Kazanma Kuralları, büyük ölçüde pasif, tekrarlayan,
   **gözetimsiz** veya izleyiciyle anlamlı etkileşimi olmayan içeriğin para kazanmaya **uygun olmayabileceğini** söyler [RESMİ].
   Bilgisayarı yayında bırakıp evden çıkmak = hediye/öne çıkarılma kaybı ve LIVE kısıtlaması riski.
   **Önerdiğimiz model:** planlı oturumlar (2–3 saat), sen evdesin ama meşgul olabilirsin; telefondan panelle
   yayına katılırsın, belli aralıklarla mikrofona konuşursun (§4).
4. **Hediye isterken dil:** dilenme / acındırma / "hediye at yoksa…" yok. Hediyenin karşılığı **sabit ve ekranda yazılı**
   bir oyun etkisi; şans, çekiliş, para/ödül vaadi yok (§3.3, §4.1).

---

## 1. LIVE'a erişim

### 1.1 Şartlar

| Şart | Değer | Güven |
|---|---|---|
| Yaş (LIVE açmak) | **18+** (TikTok yaş doğrulaması isteyebilir: kimlik + selfie) | [RESMİ] [Topluluk Kuralları — Hesaplar ve özellikler](https://www.tiktok.com/community-guidelines/en/accounts-features), [LIVE yaş şartı](https://support.tiktok.com/en/safety-hc/account-and-user-safety/age-requirements-for-tiktok-live) |
| Yaş (hediye almak/göndermek, para kazanmak) | **18+** | [RESMİ] aynı sayfa + [Sanal Eşyalar Politikası](https://www.tiktok.com/legal/page/global/virtual-items/en) |
| Takipçi | **1.000** (bölgeye göre değişebilir) | [RESMİ] [TikTok LIVE SSS](https://www.tiktok.com/support/faq_detail?id=7543604790438451768&category=web_account) (arama özetinden; sayfa betikle yükleniyor). "50/100/200 takipçiyle açıldı" iddiaları [İKİNCİL], güvenme. |
| Hesap durumu | Topluluk Kuralları ihlali/kısıtlama olmamalı | [İKİNCİL] (genel kabul) |

**Kontrol:** TikTok → **+** (oluştur) → alttaki sekmelerde **LIVE** görünüyorsa erişimin var. Görünmüyorsa: takipçi, yaş doğrulaması
veya hesap kısıtlaması eksiktir (Ayarlar → Hesap → Hesap durumu).

### 1.2 Bilgisayardan yayın: LIVE Studio mu, OBS mu?

Bizim sistem bir **tarayıcı kaynağı** (overlay) üretir: `http://localhost:3000/overlay?layout=vertical`. İki yol var:

| | **TikTok LIVE Studio** (resmi Windows uygulaması) | **OBS Studio + yayın anahtarı** |
|---|---|---|
| Erişim | LIVE erişimi olan hesapla giriş yapılır, anahtar gerekmez | Yayın anahtarı (Server URL + Stream Key) gerekir: **LIVE Producer** (`livecenter.tiktok.com/producer`) üzerinden üretilir. Herkese açık olmayabilir [İKİNCİL: [OBSBOT](https://www.obsbot.com/blog/live-streaming/tiktok-stream-key), [TikFinity](https://blog.tikfinity.com/?p=7010)] |
| Overlay ekleme | "Link/Bağlantı" kaynağı → overlay adresi | "Tarayıcı" kaynağı → overlay adresi |
| TikTok'un kendi araçları (LIVE Goal, hediye oyunları, Viewer Wishes) | Var | Bir kısmı yok (uygulamadan eklenebilir) |
| Bizim OBS entegrasyonu (telefondan yayın başlat/durdur, sahne) | **Yok** | **Var** (`config/app.json → obs`) |

**Önerimiz [ÇIKARIM]:** başlangıçta **LIVE Studio** (en az sürtünme, resmi araç). Anahtar erişimin açılınca OBS'e geçip telefondan
başlat/durdur özelliğini kullan. Bilgisayar zayıfsa ikisinde de 720p/30 fps, donanım kodlayıcı (şartname §10.1).

### 1.3 Telefondan mı bilgisayardan mı?

Oyun ekranı bilgisayarda çalıştığı için yayın **bilgisayardan** yapılır. Telefon, bizim **telefon panelimizle** (`/panel/m`)
kumanda + TikTok uygulamasıyla yorumları okumak için kullanılır. Aynı hesapla telefondan ayrıca canlı açmayın.

---

## 2. Gelir: hediyeler (TikTok) ve YouTube

### 2.1 Türkiye'de LIVE hediyeleri

- **Durum: AÇIK** — [YAYINCI] Türk yayıncılar Gül/Rose, Aslan/Lion vb. hediyeleri alıyor ("gül atın" yayınları yaygın).
  TikTok'un ülke ülke resmi bir hediye listesi yayımlamadığı bildiriliyor [İKİNCİL: [influencersgonewild](https://influencersgonewild.ai/tiktok-monetization-eligible-countries/)];
  TikTok'un Türkiye raporu ülkedeki canlı yayın pazarını büyük bir pazar olarak tarif ediyor [İKİNCİL/basın: [Forbes Türkiye](https://www.forbes.com.tr/ekonomi/tiktok-raporu-turkiye-de-canli-yayin-pazari-2030-a-kadar-5-milyar-dolari-asacak)].
  "Türkiye'de hediye yok" iddiası **yanlış** kabul edildi.
- Not: **Creator Rewards Programı** (video izlenme geliri) Türkiye'de yok [İKİNCİL: [monetizednow](https://monetizednow.com/tiktok-creator-rewards-turkey)] — bu ayrı bir programdır, LIVE hediyelerini etkilemez.

**Uygulamada nasıl doğrularsın (1.000 takipçiye ulaşınca):**
1. Profil → ☰ → **TikTok Studio** (veya Creator araçları) → **LIVE** / **LIVE Center** bölümünde "Gifts"/"Hediyeler" açık mı?
2. Profil → ☰ → **Bakiye (Balance)** → "LIVE ödülleri / Elmaslar" satırı görünüyor mu?
3. İlk yayında bir arkadaşından 1 Gül göndermesini iste; ekranda düşüyor ve bakiyende elmas oluşuyorsa tamam.
4. Bizim panel: hediye olayı gelince "Olay günlüğü"nde `gift` satırı ve overlay'de hediye efekti görünür.

### 2.2 Jeton → Elmas → Ödeme

| Adım | Ne olur | Güven |
|---|---|---|
| İzleyici **jeton (coin)** satın alır | Uygulama içi satın alma; jeton paraya çevrilemez | [RESMİ] [Sanal Eşyalar Politikası](https://www.tiktok.com/legal/page/global/virtual-items/en) |
| Jetonla **hediye** gönderir | Hediyeler kesin ve iadesizdir; gönderenin adı herkese görünür | [RESMİ] aynı |
| Yayıncıda **elmas (diamond)** birikir | Elmas satın alınamaz/devredilemez | [RESMİ] aynı |
| Elmas → **USD** çekim | Oranı TikTok "kendi takdirine göre" belirler ve çekim ekranında gösterir; günlük limitler var | [RESMİ] aynı |
| Tipik oran | Yayıncıya kalan pay ~%50 (bazı kaynaklar daha düşük); 1 elmas ≈ 0,005 USD civarı | [İKİNCİL] — kaynaklar çelişiyor, **uygulamadaki çekim ekranı esastır** |
| Asgari çekim | 10–100 USD arası farklı iddialar | [İKİNCİL] — uygulamadan kontrol et |
| Ödeme yolu | PayPal (hesap adı TikTok'taki adınızla birebir aynı olmalı) veya bölgede sunulan diğer kanal | [RESMİ] aynı politika |

Uyarı: elmasları "bozdurma" vaat eden üçüncü taraf sitelere/kişilere asla hesap bilgisi verme; elmas/hediyelerin platform dışında
alınıp satılması Sanal Eşyalar Politikası'na aykırıdır.

### 2.3 Vergi (kısa not — danışmanlık değildir)

Türkiye'de sosyal içerik üreticileri için **GVK mükerrer 20/B** istisnası var: gelir Türkiye'deki bir bankada bu amaçla açılan
hesaba gelirse banka **%15 stopaj** keser; yıllık tutar sınırın altındaysa beyanname gerekmez. 2026 sınırı **5.300.000 TL**
olarak raporlanıyor [İKİNCİL: [alomaliye](https://www.alomaliye.com/2026/02/21/sosyal-icerik-ureticilerine-yapilan-odemelerden-gelir-vergisi-ve-kdv-uygulamasi/)].
PayPal/USD ödemeleri bu hesaba nasıl aktarılacağı ve KDV durumu için bir **mali müşavire** danışın.

### 2.4 YouTube (ikinci kanal)

Sistem YouTube'u da destekler (Super Chat / Super Sticker → hediye kademesi, üyelik → `member`).
- **Türkiye**: Super Chat & Super Stickers sunulan ülkeler listesinde [RESMİ: [YouTube Yardım — Super Chat uygunluk](https://support.google.com/youtube/answer/9277801?hl=en)].
- **YPP şartı (hayran desteği)**: 500 abone + son 90 günde 3 herkese açık yükleme + (12 ayda 3.000 saat izlenme **veya** 90 günde
  3 milyon Shorts izlenmesi), 18+ [RESMİ: [Genişletilmiş YPP](https://support.google.com/youtube/answer/13429240?hl=en-GB&co=GENIE.Platform%3DDesktop)].
- YouTube'da da "gözetimsiz, tekrarlayan" içerik reklam/para kazanma politikalarına takılabilir [ÇIKARIM]. Aynı oturum modeli geçerli.

---

## 3. Kurallar — bizi ilgilendiren noktalar

### 3.1 LIVE Para Kazanma Kuralları (LIVE Monetization Guidelines)

Kaynak: [TikTok LIVE Monetization Guidelines](https://www.tiktok.com/live/creators/en-US/rules_and_guidance/live_monetization_guidelines) [RESMİ]
(sayfa betikle yükleniyor; içerik arama motoru özetinden ve basın duyurusundan doğrulandı:
[TikTok Newsroom, 24 Mayıs 2024](https://newsroom.tiktok.com/en-africa/tiktoklive)).

- **Düşük kalite / pasif:** büyük ölçüde pasif, tekrarlayan, **gözetimsiz** veya izleyiciyle anlamlı etkileşimi olmayan LIVE
  para kazanmaya uygun olmayabilir. Örnekler: yayında uyumak, izleyiciyle etkileşmeden rutin işler yapmak. [RESMİ]
- **Sahte (inauthentic) LIVE:** önceden kaydedilmiş, kurgulanmış veya **döngü (loop)** videoları canlıymış gibi göstermek. [RESMİ]
  → Bizim oyun gerçek zamanlı ve izleyici olaylarına tepki verir; bu yüzden "döngü video" değildir. Ama izleyici yokken bile
  sürekli aynı animasyonun dönmesi dışarıdan döngü gibi görünebilir [ÇIKARIM] → yayıncı sesi ve gerçek etkileşim şart.
- **Yaptırım:** ihlalde bildirim gelir, LIVE para kazanma özelliklerine erişim kısıtlanabilir; ihlaller uygulamadaki
  **LIVE Safety Education Center**'da görülür. [RESMİ: Newsroom]. Öneri akışına (For You) uygun olmayan LIVE'ın para kazanmaya da
  uygun olmadığı bildiriliyor [İKİNCİL: [Sirency](https://www.sirency.com/blog/tiktok-live-not-eligible-for-recommendation)].
- **İtiraz:** bildirim ekranında veya LIVE Center → ihlal kaydı üzerinden "İtiraz et (Appeal)". Süreç/süre resmi kaynakta net değil [İKİNCİL].
  İtiraz ederken: oyunun canlı ve etkileşimli olduğunu, yayıncının yayında konuştuğunu kısaca anlat; o yayının kaydını sakla.

### 3.2 Topluluk Kuralları (LIVE bölümü)

- LIVE ve hediye 18+; ihlalde yayın durdurulabilir, geçici LIVE yasağı, tekrarında hesap yasağı. [RESMİ: [Hesaplar ve özellikler](https://www.tiktok.com/community-guidelines/en/accounts-features)]
- **Reşit olmayanlar:** çocuklara yönelik hediye teşviki yok; kamerada çocuk yok. Oyunumuz kamerasızdır. Nick'i çocuk gibi görünen
  birine özel "hediye at" çağrısı yapma. [RESMİ + ÇIKARIM]
- **Kumar:** çekiliş, piyango, çark, rastgele ödül, "hediye at → şansına para/ödül" yok [İKİNCİL: [TikLiveGames](https://tiklivegames.io/articles/tiktok-live-gift-game-rules), [streamer.guide](https://streamer.guide/guides/tiktok-live-rules)].
  Oyunumuz zaten **rastgele ödül içermez**; her hediyenin etkisi sabittir (proje kuralı).
- **Dilenme / ısrarlı hediye isteme:** TikTok "begging" yayınlarını yasaklıyor [İKİNCİL/basın: [Gigazine — Guardian araştırması](https://gigazine.net/gsc_news/en/20250407-tiktok-begging/)].
  Yayıncıların "Inorganic gift solicitation" bildirimi aldığı raporlanıyor [İKİNCİL]. Kaynaklar, hediye istemenin tamamen yasak mı
  yoksa sadece manipülatif/transaksiyonel biçimin mi sorunlu olduğu konusunda **çelişiyor** → biz temkinli tarafta kalıyoruz (§4.1).
- **Resmi tarafın teşvik ettiği:** LIVE Goal (hedef) koymak, hediye gönderenlere ekranda teşekkür etmek, takipçi ve hediye
  gönderenler için **özel eylemler** tasarlamak, oyun oynarken izleyiciye soru sormak
  [RESMİ: [LIVE Studio — Etkileşimi artırma](https://www.tiktok.com/live/studio/help/article/Boost-viewer-engagement/How-to-increase-viewer-interaction-and-engagement?lang=en),
  [LIVE goal ile hediye](https://www.tiktok.com/live/studio/help/article/Monetize-your-creativity/Set-a-LIVE-goal-to-welcome-more-Gifts)].
  TikTok'un kendi "Interactive Games / Viewer Wishes" özellikleri hediyelerin oyun içi etki tetiklemesine izin veriyor
  [İKİNCİL özet; LIVE Studio içinde görülebilir]. → **Bizim konsept (hediye = sabit oyun etkisi) bu modelle uyumlu.**

### 3.3 "Hediye karşılığı ödül" mekanikleri

| Uygun [ÇIKARIM, resmi örneklerle uyumlu] | Uygun DEĞİL |
|---|---|
| "K3 hediyesi → 5 dk davulcu olursun" (sabit, önceden yazılı) | "Gül atanlardan biri çekilişle X kazanacak" |
| Hedefe ulaşınca topluluğa yeni figür/süs | "Hediye at, para/hediye kartı/eşya gönderirim" |
| Hediye gönderene ekranda teşekkür ve rozet | Rastgele kutu/çark/kasa |
| İlk 3 destekçiyle oyun oynamak (TikTok'un kendi önerisi) | Hediyeyi platform dışı alışverişle bağlamak |

### 3.4 Müzik telifi

LIVE'da telifli müzik yayını sessize alma/kısıtlama getirebilir. Sadece kendi müziğin veya açık ticari lisanslı (ör. CC0)
müzik kullan; lisans dosyalarını `assets/audio/` altında sakla. Popüler şarkıları arka planda çalma. [ÇIKARIM; şartname §17]

### 3.5 Üçüncü taraf araç: `tiktok-live-connector`

- Kütüphane kendi README'sinde **resmî olmadığını, ByteDance ile bağlantısız, tersine mühendislik projesi** ve "production-ready
  değil" olduğunu yazar [RESMİ: kütüphane belgesi]. Bağlantı imzası üçüncü taraf bir servisten (Euler Stream) geçer.
- Riskler [ÇIKARIM]: TikTok değişikliğiyle bozulabilir (oyun "bağlantı bekleniyor" ekranına düşer); TikTok'un otomasyon/izinsiz
  veri erişimi kurallarıyla çelişme ihtimali. Azaltma: kütüphane yalnızca **herkese açık yayın olaylarını okur**, hesabınıza giriş
  yapmaz/yorum yazmaz (`authenticateWs` kapalı — oturum çerezinizi asla vermeyin). TikFinity gibi yaygın araçlar da aynı yöntemi
  kullanıyor. Hesabınızı riske atmamak için sohbet botu/otomatik mesaj **kullanmıyoruz**.

### 3.6 Ekran alanı

TikTok dikey yayında sağda hediye/beğeni düğmeleri, altta yorumlar ve üstte profil şeridi vardır. Overlay'deki önemli yazıları
(hedef çubuğu, hediye tablosu) ekranın orta ~%70'inde tutun; LIVE Studio önizlemesinde telefonla kontrol edin. [ÇIKARIM]

---

## 4. Tasarımımız için anlamı

### 4.1 CTA ve hediye dili kuralları

**Yap:**
- Beğeni/yorumu birincil çağrı yap: "❤️ Ekrana dokun → halay hızlansın", "💬 'kedi' yaz, sokağa bir kedi gelsin".
- Hediyeyi **bilgi** olarak göster, emir olarak değil: "Hediye şart değil · etkiler sabit, şans yok: K1 → mendil (8 sn)…".
- Teşekkür: "🙏 @nick, Gül için teşekkürler — mendilin havada!" (TikTok resmen öneriyor).
- Hedef: "❤️ Hedefe 500 beğeni kaldı → yeni figür" (topluluk hedefi, LIVE Goal mantığı).

**Yapma:**
- "Hadi gül atın!", "Gül atmayan …", "Hediye gelmezse yayını kapatıyorum", "10 gül gelsin de …" → ısrarlı/şartlı talep.
- Acındırma: "canavar aç kaldı, hediye at yoksa üzülecek" → duygusal manipülasyon (özellikle sevimli karakterle + hediye birlikteyken).
- "Kazan", "şans", "çekiliş", "sürpriz ödül", "bedava jeton" kelimeleri hediye bağlamında.
- Yorumda "takip et yoksa …" gibi şartlı çağrılar.

"Hadi gül atın" yaygın olsa da resmi bir izin metni bulamadık ve "inorganic gift solicitation" bildirimleri raporlanıyor;
**sözlü olarak arada bir, nazikçe** ("Destek olmak isteyen Gül'le mendil sallatabilir, beğeni de yeter 🙏") söylemek, ekrana
sürekli yazılı "gül atın" bandı koymaktan daha güvenlidir. [ÇIKARIM]

### 4.2 Ekran metinleri — yapılan / önerilen değişiklikler

`config/texts.json` (güncellendi):
- `pause`: "☕ 5 dk mola — birazdan devam!" → "☕ Kısa mola — birazdan buradayım!" (yanlış süre vaadi yok)
- `voteGiftNotice`: → "Oy ücretsiz: numara yaz. Beğeni/hediye de sabit oranla sayılır" (oy satın alma algısını azaltır)
- `duelStart`: "…yaz, beğeni at!" → "…yaz, ekrana dokun!"
- `giftLegendTitle`: → "Hediye şart değil · etkiler sabit, şans yok:"

Konsept dosyaları (konsept sahiplerince yapılacak — öneriler):
- `src/concepts/halay/halay.json → roles[halayBasi].description`: "K5 hediyesiyle 10 dk **kalıcı**" → "K5 hediyesiyle **10 dk boyunca**".
- `src/concepts/canavar/canavar.json → texts.missed / missedNoName` ("🥺 … sizi çok özlemiş!"): tek başına sorun değil; ama bu
  metin **hediye çağrısıyla aynı anda** gösterilmemeli (acındırma + hediye = manipülasyon algısı). Öneri: "🎉 Yine buluştuk! {sure} olmuştu".
- `overlay/mahalle.ts` sabit metni "Beğeni ve hediyeler oya katkı sağlar (sabit)" → texts.json'daki `voteGiftNotice`'i kullansın (overlay sahibi).
- Tüm CTA'lar (halay/kedi/canavar `ctaTexts`) beğeni/yorum odaklı → **uyumlu**, değişiklik gerekmiyor.

### 4.3 Yayıncı varlığı — zorunlu pratikler

Bunlar TikTok'u "kandırmak" için değil; kuralın istediği **gerçek** katılım için:
1. **Sesli varlık:** oturumda en az her 15 dakikada bir mikrofona konuş (selam, teşekkür, hedef). Telefon paneli bu aralıkla
   hatırlatır ve telefonu titretir.
2. **Hediye/takip teşekkürü:** adıyla, sesli veya panelden hazır mesajla.
3. **Soru sor:** "Sıradaki köşe hangisi?", "Kedine hangi cinsi seçtin?"
4. **Mola ekranı kısa olsun** (≤ 5 dk). Uzun mola = statik ekran = pasif içerik.
5. **Bilgisayar başında değilsen bile evde ve telefonda ol.** Evden çıkacaksan yayını **bitir**.

Hazır ekran mesajları (`config/schedule.json → host.quickMessages`) yalnızca **sen butona bastığında** ekrana yazılır;
sistem kendiliğinden "yayıncı mesajı" atmaz ve yayıncı varmış gibi göstermez.

### 4.4 Güvenli oturum planı

- **Oturum uzunluğu:** 2–3 saat (varsayılan plan: hafta içi 20:30–22:30, cuma 21:00–23:30, hafta sonu 20:00–23:00).
  4 saati geçince panel "bitirmeyi düşün" der (`maxSessionMinutes`). Her 90 dk mola/su hatırlatması.
- **7/24 yayın yok.** Gece boyunca açık bırakma; izleyici az, etkileşim yok → pasif içerik sinyali.
- Bilgisayarın uykuya geçmemesi için: Ayarlar → Sistem → Güç → "Uyku: Hiçbir zaman (prize takılıyken)".

### 4.5 Yapmayacaklarımız

- Gözetimsiz 7/24 yayın, eski yayın kaydını/döngü videoyu canlı diye vermek.
- Sahte yayıncı varlığı: otomatik "yayıncı" mesajları, kayıtlı ses döngüsü, yapay zekâ sesiyle sahte konuşma.
- TikTok'un tespitinden kaçınma amaçlı hile (rastgele hareket, sahte etkileşim, bot izleyici/beğeni).
- Çark/çekiliş/rastgele ödül; hediyeyi para/eşya ödülüne bağlamak.

### 4.6 Otomatik yayın başlatma neden varsayılan KAPALI?

`config/app.json → obs.autoStart` açılırsa planlı saatte OBS yayını kendiliğinden başlar. Bu, yayıncı yokken canlı yayın açılması
demektir ve §3.1'deki "gözetimsiz" riskini doğrudan yaratır. Bu yüzden:
- Varsayılan **false**; yalnızca o saatte gerçekten evde/telefonda olacaksan aç.
- Açıksa emniyet: otomatik açılan yayında **10 dk** içinde panelden hiçbir işlem yapmazsan yayın **durdurulur**
  (`autoStartRequireHostMinutes`). Telefonda "🙋 buradaysan bir butona dokun" uyarısı çıkar.
- Ek emniyetler: `unattendedStopMinutes` (X dk hiç işlem yoksa OBS yayınını durdur), `autoStopAtEnd` (plan bitince durdur).
- LIVE Studio kullanıyorsan otomatik başlatma **mümkün değildir**; canlıya çıkmak her zaman senin işin.

---

## 5. Büyüme ipuçları (interaktif LIVE)

- **Saat:** TikTok'un Kearney ile hazırladığı Türkiye raporuna göre canlı yayın izlemede zirve **~21:00**; Türk kullanıcılar günde
  ~13 dk canlı içerik izliyor [İKİNCİL/basın: [Habertürk](https://www.haberturk.com/tiktok-tan-turkiye-raporu-3835958-teknoloji),
  [Forbes Türkiye](https://www.forbes.com.tr/ekonomi/tiktok-raporu-turkiye-de-canli-yayin-pazari-2030-a-kadar-5-milyar-dolari-asacak)].
  → Oturumları 20:00–23:30 aralığına koy. Kendi verin için TikTok Analytics → Takipçiler → etkin saatler.
- **Düzen:** her gün aynı saatte başlamak sadık izleyici yaratır; planı profil açıklamasına yaz ("Her akşam 20:30 Mahalle'de").
- **1.000 takipçiye giden yol:** yayından önce kısa videolar — overlay'den 15–30 sn ekran kaydı ("Kedin 5. seviyeye çıktı!",
  "Halay başı kim oldu?"), mock moddaki en eğlenceli anlar. İlk 2 saniyede hareket/yazı.
- **Teaser:** yayından 1–2 saat önce kısa video + TikTok'un **LIVE Etkinliği (LIVE Event)** özelliğiyle planlı yayın duyurusu
  (erişim açılınca LIVE Center'da). [İKİNCİL]
- **Oturum içi ritim:** ilk 5 dk herkesi selamla ve kuralları anlat → her 15 dk hedef/oylama → son 10 dk "günün kalp ustaları" ve
  yarının saati.
- **LIVE Goal:** TikTok'un kendi hedef aracını gerçekçi tut (çok büyük hedef motivasyonu düşürür [RESMİ]).
- **Topluluk:** düzenli izleyicileri adıyla hatırla (oyun zaten "seni hatırladı" efektleri gösteriyor).

---

## 6. Yazılımın uyum özellikleri (bu depoda)

| Özellik | Nerede |
|---|---|
| Telefon paneli (büyük butonlar, mola, hazır mesajlar, hatırlatmalar) | `/panel/m` · `web/panel/src/mobile.tsx` |
| QR ile güvenli telefon bağlantısı (token) | Panel → "Yayıncı · Telefondan yönet" · `config/app.json → remote` |
| Hatırlatmalar, oturum kaydı, plan | `config/schedule.json` · `src/remote/HostSession.ts` · kayıt: `data/logs/sessions.jsonl` |
| OBS başlat/durdur/sahne (opsiyonel) + emniyetler | `config/app.json → obs` · `src/remote/Obs.ts` |
| Sunucu çökerse yeniden başlatma | `npm run watchdog` · `tools/watchdog.ts` · `tools/windows/` |

Kurulum adımları: `README.md → Uyum ve Yarı-Otopilot`.
