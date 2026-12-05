# Canlı Mahalle — İnteraktif Canlı Yayın Oyunu

İzleyicilerin **beğeni, yorum, takip, paylaşım ve hediye/Super Chat** ile ekrandaki halay ekibini yönettiği,
karakterlerin üzerinde izleyici nickinin göründüğü bir canlı yayın oyunu. TikTok ve YouTube'u destekler, kamera ve
mikrofon gerektirmez, zayıf bilgisayarda (4 GB RAM, entegre grafik) 720p/30 fps hedefler. Tamamen ücretsiz araçlarla yapıldı.

- **Beğeni ana motor:** topluluk beğeni çubuğu ve hedefler, kalp yağmuru, kişisel enerji, beğeni düellosu, Günün Kalp Ustası.
- **Hediye = sabit etki:** her kademenin etkisi önceden bilinir ve ekranda yazar. Çark, kasa, rastgele ödül **yok**.
- **Mahalle:** oyun tek, kalıcı bir mahalledir; her konsept mahallenin bir **köşesidir**. Açık köşeler: **Meydan** (Halay),
  **Kedi Sokağı** (`kedi`) ve **Canavar Yuvası** (`canavar`). Tüm yayınlar boyunca biriken topluluk beğenisi mahalleyi seviye seviye büyütür
  ("Yeni Sokak" → … → "Efsane Mahalle"). Oylama: *"Mahallenin hangi köşesine gidelim?"* — harita üzerinde.
- **Konsept sistemi:** konseptler eklentidir; oylama 2+ konseptle kendiliğinden açılır.

### Mahallenin köşeleri

| Köşe | id | Özet |
|---|---|---|
| **Meydan** | `halay` | Akşam düğünü; izleyiciler halay halkasında, K5 = Halay Başı. |
| **Kedi Sokağı** | `kedi` | Her izleyici bir sokak kedisi; kişisel beğeni kediyi besler (kalıcı tokluk, cins, tasma). |
| **Canavar Yuvası** | `canavar` | Evlerin arkasındaki bahçede mahallenin **tek, ortak, kalıcı** canavarı. Tüm yayınlardaki topluluk maması (beğeni + sabit hediye maması) onu 7 aşamada büyütür: Yumurta → Yavru → Minik → Genç → Koca → Muhteşem → Efsane. Aşama atlayınca 45 sn sohbet oylaması (isim, renk, boynuz, güç, kanat — deterministik çoğunluk) kalıcı özelliği seçer. Katılım: `canavar` / `yuva` / `besle`. K1 meyve · K2 sarılma · K3 adına kalıcı oyuncak · K4 dev ziyafet · K5 Yuva Bekçisi (sırtına biner). Kalıcı "Bakıcılar" tahtası. Ayar: `src/concepts/canavar/canavar.json` (`config/concepts.json → options.canavar.name` ile ad sabitlenebilir). |

Ayrıntılı şartname: [`docs/spec.md`](spec.md) · Mimari: [`docs/mimari.md`](mimari.md) ·
Konsept ekleme: [`docs/yeni-konsept-ekleme.md`](yeni-konsept-ekleme.md)

---

## Gereksinimler

- **Node.js ≥ 22.5** (önerilen: güncel LTS veya Node 24). `npm` ile gelir.
- Windows 10/11, macOS veya Linux.
- Yayın için: **OBS Studio** veya **TikTok Live Studio** (ikisi de ücretsiz).
- (Opsiyonel, testler için) Google Chrome — headless overlay testi sistem Chrome'unu kullanır; yoksa o test atlanır.

## Kurulum

```bash
cd live-neighborhood
npm install
```

`better-sqlite3` derlenemezse sorun değil: sistem otomatik olarak Node'un yerleşik `node:sqlite` modülüne geçer.

## Hemen dene: mock modu (canlı yayın gerekmez)

```bash
npm run dev
```

- Operatör paneli: <http://localhost:3000/panel>
- Overlay (yayına giden ekran): <http://localhost:3000/overlay?layout=vertical>

Mock modunda sahte Türkçe nickli izleyiciler katılır, beğeni ve hediye gönderir. Paneldeki test butonları:
"10 kişi katıl", "1000 beğeni", "Kademe-N hediye", takip/paylaşım, oy ve takım simülasyonu, bağlantı kopma testi.

Overlay adres parametreleri: `layout=vertical|horizontal` (TikTok dikey 720×1280 / YouTube yatay 1280×720),
`quality=low|medium|high` (panelden de değiştirilebilir).

---

## Canlı yayına bağlama

### Gizli bilgiler: `.env`

`.env.example` dosyasını `.env` olarak kopyalayın ve doldurun. **`.env` asla paylaşılmaz/commit edilmez** (`.gitignore`'da).

| Anahtar | Ne için |
|---|---|
| `TIKTOK_USERNAME` | Yayın yapan TikTok hesabının kullanıcı adı (`@` olmadan) |
| `TIKTOK_SIGN_API_KEY` | Opsiyonel. `tiktok-live-connector`'ın kullandığı Euler Stream imza servisi anahtarı (ücretsiz kota yetmezse) |
| `YT_CLIENT_ID` | Google Cloud OAuth istemci kimliği |
| `YT_CLIENT_SECRET` | Google Cloud OAuth istemci gizli anahtarı |

Platform seçimi `config/app.json → platforms`: `["tiktok"]`, `["youtube"]` veya `["tiktok", "youtube"]`. Sonra:

```bash
npm run start
```

### TikTok

1. `.env` → `TIKTOK_USERNAME=kullaniciadi`.
2. `config/app.json → platforms` içinde `"tiktok"` olsun.
3. TikTok'ta canlı yayını açın (TikTok LIVE için hesap şartları geçerlidir, ör. takipçi sayısı). Sunucu yayın kapalıyken
   30 sn'de bir tekrar dener; yayın açılınca kendiliğinden bağlanır. Bağlantı koparsa 5 → 10 → 20 → 40 → 60 sn bekleyerek yeniden bağlanır.

> `tiktok-live-connector` resmi TikTok API'si değildir; TikTok tarafındaki değişikliklerde bozulabilir. Adaptör izole
> olduğundan aynı arayüzle başka bir köprü (TikFinity, Python TikTokLive) yazılabilir (`src/adapters/Adapter.ts`).

### YouTube (Google Cloud OAuth)

1. <https://console.cloud.google.com/> → yeni (ücretsiz) proje oluşturun.
2. **API'ler ve Hizmetler → Kitaplık → "YouTube Data API v3" → Etkinleştir.**
3. **OAuth izin ekranı:** Kullanıcı türü "Harici", uygulama adı girin. Yayın durumu "Test" kalabilir; **Test kullanıcıları**na
   yayın yapan Google hesabını ekleyin. Kapsam: `.../auth/youtube.readonly`.
4. **Kimlik bilgileri → Kimlik bilgisi oluştur → OAuth istemci kimliği → Uygulama türü: Web uygulaması.**
   Yetkili yönlendirme URI'si: `http://localhost:3000/oauth/youtube/callback`
   (port veya `config/app.json → youtube.redirectPath` değiştiyse ona göre).
5. İstemci kimliğini ve gizli anahtarı `.env` → `YT_CLIENT_ID`, `YT_CLIENT_SECRET`.
6. `config/app.json → platforms` içine `"youtube"` ekleyin, `npm run start`.
7. Panelde "YouTube'a bağlan"a tıklayın veya <http://localhost:3000/oauth/youtube/start> adresini açın, hesabı onaylayın.
   Token `data/youtube-token.json` dosyasına yazılır (git'e girmez).
8. YouTube'da canlı yayını başlatın; sunucu aktif yayını 30 sn'de bir arar ve sohbete bağlanır.

Notlar:
- "Test" durumundaki OAuth uygulamalarında Google yenileme token'ını ~7 gün sonra geçersiz kılar; panelde durum
  `needs-auth` görünürse tekrar bağlanın. Kalıcı kullanım için izin ekranını "Yayında" durumuna alın.
- Kota: varsayılan günlük 10.000 birim. Sohbet `liveChatMessages.streamList` (akış) ile okunur; akış uç noktası
  kullanılamazsa otomatik olarak `liveChatMessages.list` polling'e düşer (sunucunun önerdiği aralıkla, en az 2 sn).
  Beğeni ve izleyici sayısı `videos.list` ile 25 sn'de bir (1 birim).
- YouTube'da kişi bazlı beğeni yoktur: beğeniler sadece **topluluk hedefine** sayılır; kişisel beğeni rütbesi TikTok'a özeldir.
- Super Chat / Super Sticker tutarı `config/economy.json → currencyToTRY` ile TL'ye, sonra birime çevrilir; kademe tablosu TikTok ile aynıdır.
  Super Chat için kanalın İş Ortağı Programı'nda olması gerekir; değilse oyun yorum + topluluk beğenisiyle çalışır.

---

## Yayın kurulumu (OBS / TikTok Live Studio) — kamera ve mikrofon olmadan

1. `npm run start` (veya denemek için `npm run dev`).
2. Yeni sahne → **Tarayıcı kaynağı** (Live Studio'da "Bağlantı/Link" kaynağı):
   - URL: `http://localhost:3000/overlay?layout=vertical` (YouTube yatay için `layout=horizontal`)
   - Boyut: **720×1280** (yatay: 1280×720), FPS: 30
   - **"Görünmediğinde kaynağı kapat" KAPALI** olmalı (açıksa oyun durur).
   - "Sesi OBS üzerinden kontrol et" açık: oyun sesi sadece bu kaynaktan gelir.
3. **Kamera gerekmez.** Mikrofonu **açık** tutmanız önerilir: oturum boyunca ara ara konuşmak TikTok'un "pasif/gözetimsiz yayın" kuralına karşı en iyi korumadır ([`docs/tiktok-uyum.md`](tiktok-uyum.md)). Konuşmadığınızda bas-konuş kısayolu veya sessize alma kullanın.
4. Operatör paneli `http://localhost:3000/panel` ayrı bir tarayıcı penceresinde açılır; yayına **alınmaz**. Telefondan: `/panel/m` (aşağıda "Uyum ve Yarı-Otopilot").
5. Bilgisayarda başka işler yapmak yayını etkilemez: overlay OBS'in içine gömülüdür.

### Ses

- Tüm sesler `assets/audio/` (CC0 / özgün, `assets/audio/LICENSES.md`); tasarım ve kurallar `docs/ses-tasarimi.md`.
- Overlay'deki **Ses Yönetmeni** (`web/overlay/src/soundDirector.ts`) köşe yataklarını (müzik + ambiyans) çapraz geçişle
  çalar, Meydan'da beğeni temposuna göre üç halay döngüsü arasında ölçü başında geçer (perde kaydırmaz), efektleri
  bütçeler (anahtar/grup/genel tavan, öncelik, en çok 4 eşzamanlı ses) ve büyük kutlamalarda müziği kısar.
- Panel ayarları: müzik ve efekt seviyesi, sessiz. Müzik 0'a çekilse de Kedi Sokağı ambiyansı kısık çalmaya devam eder.
- OBS tarayıcı kaynağı sesi jestsiz çalar. Normal tarayıcıda ses kilitliyse sağ altta küçük **🔊 sesi aç** düğmesi çıkar (OBS'de asla).
- Ölçüm: `/overlay?debug=1` → `__overlay.audio()` (grup başına dakikalık sayılar).
- OBS'de tarayıcı kaynağına limiter (−1 dBTP) önerilir; toplam hedef ≈ −16 LUFS.

### Zayıf bilgisayar için kodlama ayarları

- Ekran kartında donanım kodlayıcı varsa **mutlaka onu seçin**: Intel **QuickSync (QSV)**, AMD **AMF**, NVIDIA **NVENC**.
- Yoksa: x264, ön ayar `veryfast`, 720p30, 2500–3000 kbps, anahtar kare aralığı 2 sn.
- Çıkış çözünürlüğü 720×1280 (dikey) / 1280×720 (yatay), FPS 30. Ölçeklendirme gerekmesin diye taban çözünürlüğü de aynı olsun.
- Panelden kaliteyi **low** yapın (gölge yok, parçacık yarı, statik arka plan). Hedef: low modda 60 karakter + 50 olay/sn'de ≥ 28 fps.
- `config/app.json → render.maxVisibleCharacters` (varsayılan 60) düşürülebilir; fazlası kuyrukta bekler ("+124 kişi sırada").
- Avatarlar varsayılan kapalı (`render.showAvatars`); açılırsa sadece K3+ hediye gönderenler için yüklenir.

---

## Uyum ve Yarı-Otopilot (TikTok kuralları, telefon paneli, watchdog)

> Önce oku: [`docs/tiktok-uyum.md`](tiktok-uyum.md). Kısaca: TikTok, **gözetimsiz / pasif / tekrarlayan** canlı yayınları
> para kazanmaya uygun saymayabilir. Bu sistem yayını **senin yerine yapmaz**; sen evde ve telefonda iken yayını kolay yönetmeni,
> sesli katılımını unutmamanı ve bilgisayar tarafının çökmeden çalışmasını sağlar.

**Önerilen işleyiş:** planlı oturum (2–3 saat, `config/schedule.json`) → canlıya *sen* çıkarsın → telefonda `/panel/m` açık →
hatırlatma gelince mikrofona birkaç cümle konuş / teşekkür et → evden çıkacaksan yayını bitir.

### Telefondan yönetim (`/panel/m`)

1. `config/app.json → remote.enabled: true` yapın (varsayılan kapalı). İsterseniz `.env` içine `HALAY_REMOTE_TOKEN=` (≥ 16 karakter)
   yazın; boşsa güçlü bir anahtar `data/remote-token.txt` içinde otomatik üretilir.
2. Sunucuyu yeniden başlatın. Sunucu artık yerel ağda (`0.0.0.0`) dinler; **token olmadan hiçbir sayfa/API/WebSocket açılmaz**
   (sadece `/health` açık). Bu bilgisayardan (`localhost`) açılan panel ve OBS overlay'i token istemez.
3. Bilgisayardaki panelde **"Yayıncı · Telefondan yönet" → QR kodu göster** → telefon kamerasıyla okutun (aynı Wi-Fi).
   Token bir çereze yazılır ve adres çubuğundan silinir; telefon 30 gün hatırlar.
4. Windows ilk açılışta güvenlik duvarı izni sorarsa **yalnızca "Özel ağlar"**ı işaretleyin.
5. QR'ı kimseyle paylaşmayın, yayına/ekran görüntüsüne sokmayın. Sızdıysa `data/remote-token.txt` silip sunucuyu yeniden başlatın
   (veya `.env`'deki anahtarı değiştirin). 20 hatalı denemede o IP 10 dk kilitlenir.

Telefon panelinde: büyük **Ara ver (mola)** düğmesi, **Yayına başladım / Oturumu bitir**, tek dokunuşla **hazır yayıncı mesajları**
(`config/schedule.json → host.quickMessages`), kendi mesajın, oyun sesi, (OBS açıksa) yayını başlat/durdur ve sahne. Hatırlatmalar
(`host.reminders`, her `reminderEveryMinutes` dk) telefonu titretir; "Yaptım" ile kapanır. Hiçbir mesaj sen basmadan ekrana yazılmaz.

### Yayın planı (`config/schedule.json`)

```json
{
  "timezone": "Europe/Istanbul",
  "sessions": [{ "id": "hafta-ici-aksam", "days": ["pzt-per"], "start": "20:30", "end": "22:30" }],
  "host": { "reminderEveryMinutes": 15, "idleWarnMinutes": 20, "breakEveryMinutes": 90, "maxSessionMinutes": 240,
            "preSessionNoticeMinutes": 15, "reminders": ["…"], "quickMessages": ["…"] }
}
```

Günler: `pzt sal çar per cum cmt paz`, aralık `"pzt-cum"`, `"her gün"`, `"hafta sonu"` (İngilizce kısaltmalar da olur). Gece yarısını
aşan oturum: `"start": "23:00", "end": "01:00"`. Oturumlar `data/logs/sessions.jsonl` dosyasına kaydedilir (süre, hatırlatma sayısı).

### OBS entegrasyonu (opsiyonel)

OBS 28+ → **Araçlar → WebSocket Sunucu Ayarları** → etkinleştir, parola belirle → `.env`: `OBS_PASSWORD=…` →
`config/app.json → obs.enabled: true`. OBS kapalıysa sistem sessizce 30 sn'de bir yeniden dener, oyun etkilenmez.

| Ayar | Varsayılan | Anlamı |
|---|---|---|
| `obs.autoStart` | **false** | Planlı saatte OBS yayınını kendiliğinden başlatır. Yalnızca o saatte evde/telefonda olacaksan aç (bkz. uyum belgesi §4.6). |
| `obs.autoStartRequireHostMinutes` | 10 | Otomatik açılan yayında bu sürede panelden işlem yoksa yayın **durdurulur**. |
| `obs.unattendedStopMinutes` | 0 (kapalı) | Bu kadar dk hiç yayıncı işlemi yoksa OBS yayınını durdur (gözetimsiz yayın emniyeti). |
| `obs.autoStopAtEnd` | false | Planlı oturum bitince OBS yayınını durdur. |

TikTok LIVE Studio kullanıyorsanız (yayın anahtarı yoksa) başlat/durdur Live Studio'dan yapılır; panelin diğer özellikleri çalışır.

### Otomatik klipler (TikTok için vurgu anları)

Yayında öne çıkan bir an olunca (büyük hediye, hediye yağmuru, beğeni patlaması, mahalle seviyesi, canavar evrimi,
kıl payı düello, yüksek beğeni hedefi) sistem **OBS Replay Buffer**'dan kısa bir klip kaydeder, 9:16 1080×1920'ye çevirir,
ilk 2 sn'ye başlık koyar ("🦁 Aslan geldi!"), sesi ≈ −14 LUFS'a normalize eder ve `../tiktok-growth-studio/inbox/` klasörüne
`<id>.mp4` + `<id>.json` olarak bırakır (önce mp4, json **en son** — diğer uygulama yarım dosya görmez).
Ses yalnızca **oyunun kendi sesi** (müzik + efektler) olmalı, mikrofon değil. Ayarlar: `config/clips.json`.

**Bir kez yapılacaklar (OBS 28+):**

1. `config/app.json → obs.enabled: true` (yukarıdaki "OBS entegrasyonu").
2. **Ayarlar → Çıkış → Tekrar Oynatma Arabelleği** (Replay Buffer) → **"Tekrar Oynatma Arabelleğini Etkinleştir"** ✔,
   **En Fazla Tekrar Oynatma Süresi: 45 sn** (en az `preRollSec + postRollSec`, `maxDurationSec + 5` önerilir).
   Kayıt biçimi mp4/mkv fark etmez. Sistem OBS bağlanınca arabelleği kendisi başlatır (`capture.ensureReplayBuffer`).
3. Overlay tarayıcı kaynağında **"Sesi OBS ile kontrol et"** ✔ (kaynak → Özellikler). Böylece oyun sesi ayrı bir ses
   kaynağı olur ve Masaüstü Sesi'ne başka şeyler karışmaz.
4. **Mikrofonu kliplerden çıkarın** — iki yol:
   - **En kolayı:** mikrofon kullanmıyorsanız Ses Karıştırıcı'da mikrofonu sessize alın (🔇) veya Ayarlar → Ses → Mikrofon: Devre dışı.
   - **Mikrofon yayında olsun ama klipte olmasın:** Ayarlar → Çıkış → **Çıkış Modu: Gelişmiş**.
     *Yayın* sekmesi → Ses Parçası **2**; *Kayıt* sekmesi → Ses Parçası yalnızca **1**.
     Ses Karıştırıcı → ⚙ → **Gelişmiş Ses Özellikleri**: overlay (tarayıcı) → Parça 1 ✔ ve 2 ✔; Mikrofon → Parça 1 ☐, Parça 2 ✔.
     (Replay Buffer kayıt parçalarını kullanır → klipte yalnız oyun sesi; yayında oyun + mikrofon.)
5. Paneldeki **Klipler** kartı ve Komuta Merkezi → **Klipler** bölümü "Mikrofon kliplere giriyor" uyarısı vermiyorsa hazırsınız.
   Sistem bunu dakikada bir obs-websocket ile denetler (`GetInputList`, sessize alma, ses düzeyi, parça yönlendirmesi,
   `Output.Mode` / `AdvOut.RecTracks`). OBS ayarlarına **dokunmaz**; yalnızca `clips.json → obs.autoFixClipAudio: true`
   iken, Gelişmiş modda ve yayın parçasını bozmadan mikrofonu kayıt parçalarından çıkarır.

**Nasıl çalışır:** tetik → `postRollSec` (8 sn) beklenir → `SaveReplayBuffer` → OBS'in kaydettiği dosyanın son
`preRoll + postRoll` (12 + 8 = 20 sn; çakışan tetiklerle en çok 30 sn) saniyesi kesilir. Klipler arası **90 sn** bekleme,
günde en çok **20** klip; üst üste gelen tetikler tek klipte birleşir (öncelik: el ile > büyük hediye > seviye > canavar > hediye yağmuru > düello > hedef > beğeni).
Panel → **📸 Şimdi klip al** (`clip.manual`) bekleme ve günlük sınırı aşar.

| `clips.json` | Varsayılan | Anlamı |
|---|---|---|
| `likeSpike.multiplier` / `minPerSec` | 3× / 15 | Son ~10 sn beğeni/sn ≥ son 10 dk medyanının 3 katı **ve** ≥ 15/sn |
| `bigGift.minTier` / `minCoins` | 4 / 1000 | Kademe ≥ 4 veya tek hediye ≥ 1000 jeton (Aslan = 29.999) |
| `giftBurst` | 20 sn'de 12 hediye veya 600 jeton | Hediye yağmuru |
| `events` | `mahalleLevel`, `stageUp`… | Efekt adı → klip türü (konsept kodu içe aktarılmaz) |
| `duelEnd.maxScoreGapRatio` | 0.15 | Skor farkı ≤ %15 ise "kıl payı" |
| `likeGoal.minGoalIndex` | 3 | 4. topluluk hedefinden itibaren |
| `rules.cooldownSec` / `dailyMax` | 90 / 20 | Bekleme / günlük üst sınır (başarısızlar sayılmaz) |
| `caption.includeNicks` | **false** | İzleyici nick'leri otomatik altyazıya/vurgulara yazılmaz |
| `output.inboxDir` | `../tiktok-growth-studio/inbox` | Teslim klasörü |
| `capture.source` | `obs` | `sample` = OBS'siz deneme (test deseni + ton), `none` = kapalı |

Başlık PNG'si tarayıcıyla (sistem Chrome'u veya Edge, `playwright-core`) çizilir — Türkçe harf + renkli emoji; tarayıcı
bulunamazsa klip başlıksız üretilir. ffmpeg: `ffmpeg-static` (npm ile gelir). OBS yoksa tetikler yine kaydedilir,
durum **"OBS yok"** olur. Deneme: `HALAY_CLIP_CAPTURE=sample HALAY_CLIP_INBOX=<geçici klasör> npm run dev`.

`<id>.json` sözleşmesi (tiktok-growth-studio `docs/clip-sozlesmesi.md`):
`{ id, createdAt (ISO), type: "bigGift"|"giftBurst"|"likeSpike"|"levelUp"|"monsterEvolve"|"duelEnd"|"promo", corner, title,
highlights: string[], suggestedCaption, hasGameAudio, durationSec }` + opsiyonel `audioLicensed` (oyun sesi kendi/CC0 sesimiz),
`simulated` (deneme kaydı).

### Watchdog (sunucu çökerse yeniden başlat)

```bash
npm run watchdog            # canlı mod: web paketini derler, sunucuyu başlatır ve izler
npm run watchdog:mock       # mock modu
npm run watchdog -- --no-build --port 3800
```

Çökmede üstel bekleme (1 → 2 → 4 … 60 sn; 2 dk sorunsuz çalışınca sıfırlanır), `/health` 3 kez yanıt vermezse yeniden başlatma.
Kayıtlar: `data/logs/server-GÜN.log`, `data/logs/watchdog-GÜN.log`.

**Windows'ta oturum açılınca otomatik başlat** (yönetici gerekmez):

```powershell
powershell -ExecutionPolicy Bypass -File tools\windows\install-task.ps1          # kur
powershell -ExecutionPolicy Bypass -File tools\windows\install-task.ps1 -Remove  # kaldır
```

Elle: `tools\windows\start-watchdog.cmd` (çift tıklama) veya Görev Zamanlayıcı'ya `tools\windows\HalayMahalleWatchdog.xml`.
Watchdog yalnızca oyun sunucusunu çalışır tutar; **TikTok'ta canlıya çıkmaz.** Bilgisayarın uykuya geçmemesi için:
Ayarlar → Sistem → Güç → Uyku: "Hiçbir zaman" (prize takılıyken).

---

## Oyun kuralları (özet)

| Eylem | Puan | Etki (Halay) |
|---|---|---|
| `halay` / `h` / `meydan` yazmak | 1 (oturum başı bir kez) | Halkaya girer, nick üzerinde |
| Her 10 beğeni | 1 | Enerji dolar, dolunca özel figür; tempo artar |
| Takip | 15 (bir kez) | Kalıcı takipçi kurdelesi |
| Paylaşım | 10 | Kısa parıltı + sahneye 3 misafir |
| Hediye K1 (1–9 jeton) | 5 × jeton | Mendil sallama |
| K2 (10–99) | 4 × jeton | Öne çıkıp figür |
| K3 (100–999) | 3 × jeton | Davulcu / zurnacı |
| K4 (1000–9999) | 2,5 × jeton | Gelin-damat girişi, havai fişek |
| K5 (10000+) | 2 × jeton | 10 dk Halay Başı + 60 sn efsane vurgusu |

- Kademe hediye **adına göre değil, jeton değerine göre** belirlenir. Hediye serisinde puan sadece seri bitince verilir (çift sayma yok).
- **Halay Başı:** son 10 dakikanın en yüksek puanlısı (yeni gelenlerin de şansı olsun diye kayan pencere).
- Rütbeler: Seyirci → Halaycı (20) → Usta Halaycı (150) → Halay Başı Adayı (800) → Ağa (3000).
- **Köşe oylaması** (20 dk'da bir): yorumla `1`/`2`/`3` veya köşe/konsept adı (`kedi`, `kedi sokağı`, `meydan`, `halay`; Türkçe karakter
  şart değil). Oylama sürerken sadece rakamdan oluşan yorum **her zaman oy** sayılır (aralık dışıysa yok sayılır), katılım komutu olmaz.
- **Mahalle seviyesi:** tüm yayınların toplam topluluk beğenisiyle (YouTube anonim beğenileri dahil) ilerler; seviye atlayınca büyük kutlama.
- **Düello** (5 dk'da bir, 60 sn): `a` / `b` yazıp takım seç, beğenin takımına yazılsın; kazanan takıma rozet.
- **Spam koruması:** kişi başı 3 sn'de 1 komut; aynı mesajı tekrarlamak 30 sn yok sayılır. Serbest sohbet metni ekranda asla gösterilmez.
- Nickler temizlenir (emoji/görünmez karakter yok, en fazla 14 karakter). Küfürlü nick → `İzleyici####`.

---

## Yapılandırma (`config/*.json`)

Tüm dosyalar başlangıçta doğrulanır; hatalı değer olursa sunucu başlamaz ve **tüm hataları yol bilgisiyle** listeler
(ör. `economy.giftTiers[2].minUnits: artan sırada olmalı`). Değerlerde `"env:AD"` yazılırsa `.env`'den okunur.

### `app.json` — uygulama
| Alan | Açıklama |
|---|---|
| `platforms` | `["tiktok"]`, `["youtube"]`, `["tiktok","youtube"]` |
| `tiktokUsername` | `env:TIKTOK_USERNAME` |
| `host`, `port` | Sunucu adresi (varsayılan `127.0.0.1:3000`; ağdan erişim için `0.0.0.0`) |
| `logLevel` | `debug` · `info` · `warn` · `error` |
| `mock.enabled` / `autoGenerate` / `rates.*` | Mock modu ve saniyelik sahte olay oranları (`npm run dev` mock'u zorla açar) |
| `mock.giftTierWeights`, `giftStreakChance`, `maxMockUsers` | Mock hediye dağılımı, seri olasılığı, kullanıcı havuzu |
| `server.tickHz` / `broadcastHz` / `panelBroadcastHz` | Oyun döngüsü (20), overlay (10) ve panel (2) yayın sıklığı |
| `server.eventDrainPerTick`, `maxQueue` | Tick başına işlenen olay, kuyruk sınırı (hediyeler asla düşmez) |
| `server.stageRecomputeSeconds` | Sahne/kuyruk yeniden hesaplama aralığı |
| `render.width/height/fps` | 720×1280, 30 fps |
| `render.maxVisibleCharacters`, `particleBudget` | Karakter sınırı (60), parçacık bütçesi (300) |
| `render.quality`, `orientation` | `low/medium/high`, `vertical/horizontal` |
| `render.fontFamily`, `nickFontSize`, `announceSeconds` | Yazı tipi, nick boyutu, duyuru süresi |
| `render.showAvatars`, `avatarMinTier` | Avatar (varsayılan kapalı), en düşük kademe |
| `audio.*` | Başlangıç müzik/efekt seviyesi, sessiz |
| `tiktok.signApiKey`, `enableExtendedGiftInfo`, `processInitialData` | Bağlantı seçenekleri (jeton değeri için extended gift info açık) |
| `tiktok.giftDedupeWindowMs` | Aynı seri sonunun ikinci kez sayılmaması için pencere (60 sn) |
| `tiktok.reconnect` / `youtube.reconnect` | `initialDelayMs` 5000, `factor` 2, `maxDelayMs` 60000, `offlineRetryMs` 30000 |
| `youtube.clientId/clientSecret` | `env:YT_CLIENT_ID` / `env:YT_CLIENT_SECRET` |
| `youtube.redirectPath`, `tokenFile` | OAuth geri dönüş yolu, token dosyası |
| `youtube.chatMode`, `streamListUrl`, `minPollIntervalMs` | `stream` (akış, yoksa polling'e düşer) veya `poll` |
| `youtube.likePollSeconds`, `broadcastRetrySeconds` | Beğeni okuma (25 sn), aktif yayın arama (30 sn) |
| `persistence.driver`, `dbFile`, `flushSeconds` | `auto/better-sqlite3/node:sqlite`, `data/halay.db`, yazma aralığı |
| `panel.allowMockWhenLive`, `recentParticipants` | Canlıdayken test butonları (varsayılan kapalı), son katılımcı listesi |

### `economy.json` — puanlar ve beğeni mekanikleri
| Alan | Açıklama |
|---|---|
| `likeBatchSize`, `pointsPerLikeBatch` | 10 beğeni = 1 puan (artan beğeni devreder) |
| `joinPoints`, `followPoints`, `sharePoints`, `memberPoints` | 1 / 15 / 10 / 50 |
| `giftTiers[]` | 5 kademe: `minUnits` (jeton/birim eşiği), `pointsPerUnit` |
| `youtubeSuperChatTRYToUnits`, `currencyToTRY` | Super Chat: tutar × kur → TL × çarpan → birim. Listede olmayan para birimi yok sayılır |
| `communityLikeGoals`, `goalAfterLastMultiplier` | 1000 → 2500 → … → 100000, sonra ×2 |
| `likeRateWindowSeconds`, `likeRainThresholdPerSec`, `likeRainReleasePerSec` | Kalp yağmuru: son 10 sn'de ≥ 30/sn açılır, < 20/sn kapanır |
| `leadRoleWindowMinutes`, `leadRoleMinPoints`, `leadRoleCheckSeconds` | Halay Başı kayan penceresi (10 dk) |
| `legendHighlightSeconds` | K5 efsane vurgusu (60 sn) |
| `rankBasis` | Rütbe: `session` (bu yayın) veya `total` (tüm yayınlar) |
| `ranks[]` | `id`, `name`, `min` — konsept `rankNames` ile adları değiştirir |
| `autoJoinOn` | Hangi eylemler yazmadan da oyuna katar |
| `energy.*` | Beğeni başı enerji, 30 sn sonra boşalma hızı, özel figür süresi |
| `stage.recentActivitySeconds`, `maxSwapsPerRecompute` | Kuyrukta öne alma penceresi, tek seferde en fazla değişim |
| `share.glowSeconds` | Paylaşım parıltısı |
| `duel.*` | Aralık (5 dk), süre (60 sn), nötr takım adları/renkleri, komutlar (`a`/`b`), rozet |
| `heartMaster.topN`, `honorTourSeconds` | Dünün en çok beğeni atan 3 kişisi açılışta onur turu |
| `ctaRotateSeconds` | Ekrandaki çağrı metni dönüşüm süresi |
| `revenue.*` | Komuta Merkezi **tahmini** kazanç oranları: `diamondPerCoin` (yayıncıya düşen elmas/jeton, ≈ 0,5), `usdPerDiamond` (≈ 0,005), `tryPerUsd`, `youtubeCreatorShare` (Super Chat yayıncı payı, ≈ 0,7). Blok yoksa kazanç gösterilmez, jeton yine sayılır |

### `vote.json` — konsept oylaması (§9)
`intervalMinutes` (10 — fabrika varsayılanı; her köşenin oynama süresi), `voteDurationSeconds` (60), `candidates` (3, aktif hariç), `selection` (`weighted-random`/`random`/`round-robin`),
`allowLikeBoost`, `likeVoteWeight` (0,01 = 100 beğeni 1 oy), `giftVoteWeightPerTier` (`[0,1,3,10,30,100]`, hepsi 0 → kapalı),
`minVotesToSwitch` (5), `cooldownSameConcept` (son N kazanan aday olmaz), `retryMinutesOnInsufficient` (5),
`countdownSeconds` (10), `resultSeconds`, `minEnabledConcepts` (en az 2 — altında oylama kapalı).

**Köşe süresi panelden:** Panel → Oyun akışı → Oylama → "Köşe süresi" (5/10/15/20/30 dk hazır seçim veya 1–180 dk serbest
giriş + Kaydet). Yayın öncesi ve sırasında değişir; sonraki oylama mevcut köşenin başlangıcına göre yeniden kurulur
(süre zaten geçtiyse 30 sn sonra açılır). **Son girilen değer SQLite `app_state` (`vote.intervalMinutes`) içinde saklanır ve
yeniden başlatmada yeni varsayılan olur** (kayıt yoksa `intervalMinutes`). "Oylama kapalı / tek köşede kal" kutusu otomatik
oylamayı durdurur (`vote.autoRotate`, kalıcı); elle "Oylamayı başlat" yine çalışır.

### `moderation.json` — nick ve spam
`nick.maxLength` (14), `ellipsis` (`…`), `fallbackPrefix` (`İzleyici`) + `fallbackDigits` (4), `minVisibleChars`;
`bannedSubstrings` (her yerde aranır), `bannedWords` (tam sözcük), `allowSubstrings` (yanlış pozitifi önleyen masum
sözcükler: ışık, aşık…), `leetMap` (harf değiştirme varyantları), `spam.commandCooldownMs` (3000), `duplicateWindowMs` (30000),
`maxChatPerUserPerMinute`, `globalMaxChatPerSecond`.

### `concepts.json` — konseptler
`enabled` (`["halay", "kedi", "canavar"]`), `weights`, `startWith` (`halay`), `seasonal` (`MM-DD` veya `YYYY-MM-DD` aralıkları),
`transition` (harita yürüyüşü: kapanma/bekleme/açılma ms, toplam 5–8 sn önerilir), `options.<id>` (konsepte özel ayar ezmeleri).
Açık ama yüklenemeyen (klasörü eksik/bozuk) konsept uyarıyla atlanır; kurulumu hata veren konsept o oturumda devre dışı kalır.

### `mahalle.json` — mahalle (kalıcı dünya)
| Alan | Anlamı |
|---|---|
| `enabled` | Mahalle katmanı (rozet, harita oylaması, harita yürüyüşü, seviye) açık mı |
| `name` | Mahalle adı (varsayılan "Bizim Mahalle") |
| `levels[]` | `{ name, likes }` — tüm zamanların toplam topluluk beğenisi eşiği (artan, ilki 0). Varsayılan 8 seviye: Yeni Sokak (0) → Komşular (10 B) → Tanıdık Yüzler (50 B) → Canlı Mahalle (150 B) → Şenlikli Mahalle (400 B) → Meşhur Mahalle (1 Mn) → Dillere Destan (2,5 Mn) → Efsane Mahalle (6 Mn) |
| `levelUpText` | Seviye duyurusu (`{ad}`, `{seviye}`, `{mahalle}`) |
| `corners.<konseptId>` | `{ name?, x, y, color }` — haritadaki köşe (x/y 0..1, renk `#rrggbb`). `name` yoksa konseptin `cornerName`'i, o da yoksa `displayName` |

Toplam beğeni SQLite `app_state` tablosunda tutulur (`mahalle.totalLikes`). Platform toplam senkronunun ilk "taban" değeri
(sunucu yayın ortasında yeniden açıldığında) mahalleye eklenmez → yeniden başlatma/yeniden bağlanma çift saymaz.

### `texts.json` — ekran metinleri
Bağlantı bekleniyor, mola, kuyruk, lider duyurusu, düello, oylama, geçiş metinleri. `{nick}`, `{rol}`, `{n}` gibi yer tutucular.
Konsepte özel metinler konsept klasöründedir (ör. `src/concepts/halay/halay.json`).

---

## Komuta Merkezi (`/merkez`) — istatistik ve strateji

Yayını büyük ölçüde kendi hâline bırakıp kararı veriyle vermek için: **http://localhost:3000/merkez** (operatör panelinin
başındaki **Komuta Merkezi** düğmesi). Telefondan da açılır (uzaktan erişim açıksa aynı token/çerez geçerlidir).
**TikTok jetonu ana para birimidir**; YouTube Super Chat ikincildir ve ₺ tahminine eklenir.

| Bölüm | Ne gösterir |
|---|---|
| Özet | TikTok jeton, elmas, **tahmini** ₺/$ kazanç, beğeni, paylaşım, takip, yeni izleyici, ort./zirve izleyici, yayın süresi; önceki eşit döneme göre değişim. Dönem: Bugün / Dün / Son 7 gün / Son 30 gün / Tümü / tek yayın. Gidişat grafiği (saatlik/günlük/haftalık) |
| Öneriler | Kayıtlı sayılardan kural tabanlı çıkarımlar ("Kedi Sokağı saat başına en çok kazandıran köşe", "21:00–00:00 arası hediye zirvesi", "Meydan oylarda %78 kazanıyor"…) — her birinin dayanağı yazılır, az veride öneri çıkmaz |
| Köşeler | Köşe başına **jeton/saat** (asıl karşılaştırma), ₺/saat, beğeni/dk, paylaşım, takip, yeni izleyici, ort. izleyici, oynanan süre, 5. dk izleyici tutma, oylama kazanma |
| Hediyeler | Kademe payları, hediye adına göre (Gül, Aslan…), en çok destekleyenler (kim, ne kadar, hangi köşede) |
| Anketler | Her oylamada aday yüzdesi (yorum/beğeni/hediye oyu yığılı çubuk), kazanan; köşe bazında rakipli kazanma oranı ve ortalama oy payı |
| Saatler | Saat (0–23) × köşe ısı haritası: oy payı (talep), ort. izleyici, jeton/saat, beğeni/dk; saate göre izleyici ve jeton |
| Yayınlar | Yayın listesi; tıklayınca dakika dakika izleyici, köşe sırası, tur tablosu (açılış → 5. dk izleyici), destekçiler |

Her bölümde **CSV** düğmesi vardır (Türkçe Excel için `;` ayırıcı, ondalık virgül, UTF-8 BOM).

**Veri:** SQLite'a (mevcut 10 sn yazma döngüsüyle) eklenen tablolar — `gift_events` (her hediye; seri hediye yalnızca
**seri sonunda bir kez**), `stat_minutes` (dakika × yayın × köşe: beğeni, paylaşım, takip, giriş, yorum, yeni izleyici, izleyici örnekleri),
`vote_candidates` (aday bazında oylar) ve `concept_runs`/`votes` tablolarına eklenen sütunlar (zirve/açılış/5. dk izleyici, takip, paylaşım,
yeni oyuncu, oy veren sayısı). Eski veritabanları otomatik yükseltilir; bu özellikten önceki yayınlar için ayrıntı yoktur.

**Kazanç tahminidir:** TikTok: jeton × `diamondPerCoin` = elmas → × `usdPerDiamond` = $ → × `tryPerUsd` = ₺.
YouTube: birim ÷ `youtubeSuperChatTRYToUnits` = brüt ₺ → × `youtubeCreatorShare`. Gerçek ödeme platform kesintisine ve kura göre değişir;
oranları `config/economy.json → revenue` içinde güncelleyin.

**API:** `GET /api/stats/dashboard|summary|corners|gifts|votes|hours|sessions|trend` (`from`, `to` ms; veya `session=<id>`; `by=hour|day|week|session`),
`GET /api/stats/sessions/:id`, `GET /api/stats/export.csv?kind=corners|gifts|supporters|votes|sessions|hours|events`.

**Demo verisi** (ekran görüntüsü / deneme; gerçek veritabanına asla yazmaz):

```bash
npm run seed-stats -- --db data/demo-merkez.db --days 30 --concepts halay,kedi,canavar
HALAY_MOCK=1 HALAY_DB_FILE=data/demo-merkez.db npm run dev     # → http://localhost:3000/merkez
```

![Komuta Merkezi](images/command-center.jpg)

## Proje yapısı

```
live-neighborhood/
├─ config/              # tüm ayarlar (JSON)
├─ src/
│  ├─ server.ts         # tek süreç: adaptörler + oyun + web/WS sunucusu
│  ├─ adapters/         # TikTok, YouTube, Mock + saf eşleme kodu
│  ├─ core/             # EventBus, GameCore, PlayerRegistry, LikeEngine, VoteScheduler, ConceptManager, Moderation, Economy, Persistence
│  ├─ concepts/         # Concept.ts (arayüz), registry.ts (otomatik keşif), halay/ (+ render/)
│  ├─ config/           # yükleyici + şema + tipler
│  ├─ shared/protocol.ts# sunucu ↔ tarayıcı mesajları
│  └─ util/
├─ web/overlay/         # PixiJS overlay (yayına giden)
├─ web/panel/           # Preact operatör paneli
├─ assets/sprites|audio|fonts/<konsept>/
├─ data/                # SQLite (halay.db), YouTube token — git'e girmez
├─ tools/               # build-web.ts, mock-storm.ts, atlas-pack.ts
├─ tests/               # vitest (birim + entegrasyon + headless overlay)
└─ docs/
```

## Test, yük testi ve araçlar

```bash
npm run typecheck                 # tsc (sunucu + overlay + panel)
npm test                          # tüm testler (birim + entegrasyon + headless Chrome overlay)
npm run test:unit                 # sadece birim
npm run test:integration          # sunucuyu rastgele portta mock modunda açar, WS overlay/panel akışını dener
npm run coverage                  # kapsam raporu → coverage/index.html
npm run storm -- --rate 200 --duration 600        # 10 dk yük testi (süreç içi GameCore)
npm run storm -- --rate 200 --duration 60 --url ws://localhost:3000/ws   # çalışan (mock) sunucuya
npm run atlas-pack -- halay       # assets/sprites/halay/frames/*.png → atlas.png + atlas.json
npm run seed-stats -- --db data/demo-merkez.db   # Komuta Merkezi demo geçmişi (gerçek DB'ye yazmaz)
npm run lint · npm run format · npm run check     # Biome
```

`mock-storm` çıktısı: işlenen olay/sn, tick süresi p50/p95, snapshot boyutu, ısınma sonrası heap büyümesi ve
hedeflere göre GEÇTİ/KALDI (bellek büyümesi < %10). Örnek (200 olay/sn, 120 sn): ~196 olay/sn, tick p95 0,56 ms, heap +%5,4.
Overlay FPS'i tarayıcıda ölçülür ve panelde görünür.

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| Sunucu açılmıyor, "Yapılandırma hatası" | Mesajdaki yolu düzeltin (ör. `app.port`). JSON virgül/tırnak hatası da burada görünür |
| `EADDRINUSE` | 3000 portu dolu: `config/app.json → port` değiştirin (YouTube yönlendirme URI'sini de) veya `HALAY_PORT=3001` |
| `/overlay` "Overlay paketi yok" | `npm run build:web` (`npm run dev/start` bunu zaten yapar) |
| Overlay'de "Bağlantı bekleniyor" | Hiçbir platform bağlı değil: paneldeki bağlantı durumuna bakın (TikTok yayın kapalı mı, YouTube yetki istiyor mu) |
| TikTok "yayın kapalı" | Normal: yayın açılınca 30 sn içinde bağlanır. Kullanıcı adını kontrol edin (`@` olmadan) |
| TikTok sürekli kopuyor / imza hatası | Kütüphane veya TikTok değişmiş olabilir: `npm update tiktok-live-connector`; gerekirse `TIKTOK_SIGN_API_KEY` |
| Hediye "jeton değeri bilinmiyor" uyarısı | `tiktok.enableExtendedGiftInfo: true` olmalı; bilinmeyen hediyeler K1 sayılır |
| YouTube `needs-auth` | Panelden yeniden bağlanın (test modundaki OAuth token'ı 7 günde düşer) |
| YouTube `redirect_uri_mismatch` | Google Cloud'daki yönlendirme URI'si tam olarak `http://localhost:<port>/oauth/youtube/callback` olmalı |
| YouTube kota aşımı | `chatMode: "stream"` kalsın, `likePollSeconds` artırın; kota gece (Pasifik saati) yenilenir |
| Ses yok | OBS'de tarayıcı kaynağının sesi açık mı; panelde "sessiz" kapalı mı. Ses dosyası yoksa sentez sesler çalar |
| FPS düşük | Kalite `low`, `maxVisibleCharacters` düşür, OBS'de donanım kodlayıcı seç |
| `better-sqlite3` derlenmedi | Sorun değil, `node:sqlite` kullanılır (Node ≥ 22.5) |

## Yol haritası durumu

| Aşama | Durum |
|---|---|
| 1 — Çekirdek ve mock (config, MockAdapter, EventBus, PlayerRegistry, puanlar, overlay) | ✅ Tamam |
| 2 — Halay konsepti (arayüz, sahne, roller, efektler) + operatör paneli | ✅ Tamam (procedural çizim; gerçek sprite'lar `atlas-pack` ile eklenebilir) |
| 3 — TikTok canlı (adaptör, hediye serisi, yeniden bağlanma) | ✅ Kod + testler tamam · ⏳ gerçek yayında deneme bekliyor (hesap şartı) |
| 4 — VoteScheduler + geçiş animasyonları | ✅ Tamam (2+ konseptle etkinleşir) |
| 4b — **Mahalle** (kalıcı dünya, köşeler, harita oylaması, harita yürüyüşü, seviye, `ctx.store`) | ✅ Altyapı tamam · Meydan (Halay) + Kedi Sokağı + Canavar Yuvası açık |
| 5 — YouTube (OAuth, streamList, Super Chat, yatay layout) | ✅ Kod + sahte API testleri · ⏳ gerçek "liste dışı" test yayını bekliyor |
| 6 — Ölçüm ve büyüme (`concept_runs` raporu `/api/report`, kalite modları, yük testi) | ✅ Altyapı · ⏳ 81 İl / Düğün konseptleri, otomatik ağırlık güncelleme |

Bekleyen canlı denemeler: TikTok gerçek olay akışı ve hediye serisi alanları, YouTube `streamList` REST akış uç noktası
(Google belgeleri gRPC akışını tarif ediyor; REST uç noktası çalışmazsa adaptör otomatik polling'e düşer), 30 sn internet kesintisi testi.
