# Halay Sistemi — İnteraktif Canlı Yayın Otomasyonu (Proje Şartnamesi)

> Bu belge projenin ilk şartnamesidir (ürün adı sonradan "Canlı Mahalle" oldu). Güncel durum için README'ye bakın.

---

## 0. Özet

İzleyicilerin **beğeni (kalp), yorum, takip, paylaşım ve hediye/Super Chat** ile ekrandaki animasyonlu karakterleri yönettiği, karakterlerin üzerinde izleyicinin **nickinin** göründüğü, çok konseptli (halay, horon, İstanbul'un Fethi, düğün, vb.) bir canlı yayın oyunu.

Temel hedefler:

1. **Beğeni odaklı tasarım:** Beğeni ücretsizdir; herkes katılabilir. Oyunun ana motoru beğenidir. Hediye, beğeninin üstüne "hızlandırıcı / statü" katmanıdır. (Beğeni, yayının TikTok algoritmasında öne çıkmasına da yardım eder.)
2. **Çoklu platform:** TikTok ve YouTube. Yapılandırmadan seçilir: `tiktok`, `youtube` veya `both`.
3. **Düşük donanım:** Eski/zayıf bir bilgisayarda (4 GB RAM, entegre grafik, 4 çekirdekli eski işlemci) 720p/30fps yayın yapabilmeli.
4. **Sıfır bütçe:** Ücretli servis, ücretli kütüphane, ücretli asset yok.
5. **Konsept rotasyonu:** Belli aralıklarla sohbete oylama açılır; kazanan konsepte otomatik geçilir.

---

## 1. Tasarım İlkeleri

- **Önce mock, sonra canlı:** Her şey önce sahte olay üreticisiyle (MockAdapter) test edilir. Canlı yayın açmadan geliştirme yapılabilmeli.
- **Platformdan bağımsız çekirdek:** Oyun motoru "TikTok" veya "YouTube" bilmez; sadece normalize edilmiş olaylar (Bölüm 5) alır.
- **Konseptler eklenti (plugin) olarak:** Her konsept ayrı bir klasör/modül. Yeni konsept eklemek çekirdeğe dokunmadan yapılabilmeli.
- **Ayarlar koddan ayrı:** Hediye eşikleri, oylama süresi, beğeni hedefleri vb. tamamı `config/*.json` dosyalarında.
- **Bozulmaya dayanıklı:** Bağlantı koparsa otomatik yeniden bağlan; oyun ekranı donmasın, "bağlantı bekleniyor" animasyonu göstersin.
- **Kumar benzeri mekanik yok:** "Hediye at, şansına ödül çıksın" (çark, kasa açma, rastgele ödül) mekanikleri kullanılmaz. Her hediyenin karşılığı **önceden bilinen, sabit** bir etkidir.

---

## 2. Mimari

```
 ┌───────────────┐   ┌────────────────┐   ┌───────────────┐
 │ TikTokAdapter │   │ YouTubeAdapter │   │  MockAdapter  │
 └──────┬────────┘   └───────┬────────┘   └──────┬────────┘
        │  ham olaylar        │                   │
        ▼                     ▼                   ▼
 ┌──────────────────────────────────────────────────────────┐
 │            EventBus (normalize + filtre + kuyruk)        │
 │  - nick temizleme/moderasyon  - spam/flood koruması      │
 └──────────────────────────┬───────────────────────────────┘
                            ▼
 ┌──────────────────────────────────────────────────────────┐
 │                 GameCore (durum makinesi)                │
 │  - PlayerRegistry (izleyici → karakter, puan, rütbe)     │
 │  - LikeEngine (beğeni sayaçları, hedefler)               │
 │  - VoteScheduler (konsept oylaması)                      │
 │  - ConceptManager → aktif Concept eklentisi              │
 │  - Persistence (SQLite: liderlik tablosu, istatistik)    │
 └──────────────────────────┬───────────────────────────────┘
                            │ WebSocket (durum + efekt komutları)
              ┌─────────────┴──────────────┐
              ▼                            ▼
 ┌──────────────────────────┐   ┌──────────────────────────┐
 │ Renderer (tarayıcı sayfa)│   │ Operatör Paneli (yerel)  │
 │ PixiJS, 720x1280, 30fps  │   │ konsept değiştir, ban,   │
 │ OBS/Live Studio kaynağı  │   │ ses, test olayları       │
 └──────────────────────────┘   └──────────────────────────┘
```

- **Sunucu (Node.js):** Adaptörler + EventBus + GameCore. Tek süreç.
- **Renderer:** `http://localhost:3000/overlay` adresinde çalışan bir web sayfası. OBS'de "Tarayıcı Kaynağı", TikTok Live Studio'da bağlantı (link) kaynağı olarak eklenir. Ayrı bir oyun motoru kurmaya gerek kalmaz; düşük donanımda en hafif seçenek budur.
- **Operatör paneli:** `http://localhost:3000/panel` — sadece yayıncının bilgisayarında açılır, yayına gitmez.

---

## 3. Teknoloji Yığını (hepsi ücretsiz/açık kaynak)

| Katman | Seçim | Neden |
|---|---|---|
| Sunucu | Node.js 20 LTS + TypeScript | TikTok canlı olay kütüphanesi Node'da en olgun |
| TikTok olayları | `tiktok-live-connector` (npm) | Yorum, hediye, beğeni, takip, paylaşım, izleyici sayısı olayları |
| YouTube olayları | YouTube Data API v3 — `liveChatMessages.streamList` | Sunucu akışı; polling'e göre kota dostu |
| Web sunucu + WS | `fastify` + `ws` (veya `socket.io`) | Hafif |
| Renderer | PixiJS v8 (WebGL, WebGL yoksa Canvas'a düşer) | 2D sprite için hızlı ve hafif |
| Veri | SQLite (`better-sqlite3`) | Kurulum gerektirmez, tek dosya |
| Ses efekti | Renderer içinde Web Audio (`howler.js`) | Oyun sesleri overlay'den çıkar, yalnız o kaynak yayına alınır |
| Asset üretimi | Kendi çizimin / Aseprite yerine **LibreSprite** veya **Piskel** (ücretsiz) | Sprite sheet |
| Müzik | Kendi kaydın veya lisansı açıkça ticari kullanıma izin veren telifsiz müzik | Telif ihlali yayını kapattırabilir |

> **Önemli:** `tiktok-live-connector` resmi bir TikTok API'si değildir, tersine mühendislik projesidir. TikTok tarafındaki değişikliklerde bozulabilir. Bu yüzden adaptör katmanı izole tutulur; gerekirse aynı arayüzle TikFinity köprüsü veya Python `TikTokLive` kütüphanesine geçilebilir.

---

## 4. Klasör Yapısı

```
live-neighborhood/
├─ docs/spec.md               # bu şartname
├─ package.json
├─ tsconfig.json
├─ .env.example               # TIKTOK_USERNAME, YT_CLIENT_ID, YT_CLIENT_SECRET ...
├─ config/
│  ├─ app.json                # platform seçimi, port, fps, çözünürlük
│  ├─ economy.json            # puanlar, hediye kademeleri, beğeni hedefleri
│  ├─ vote.json               # oylama aralığı, süresi, aday sayısı
│  ├─ moderation.json         # yasaklı kelimeler, nick kuralları
│  └─ concepts.json           # hangi konseptler açık, ağırlıkları
├─ src/
│  ├─ server.ts
│  ├─ adapters/
│  │  ├─ Adapter.ts           # ortak arayüz
│  │  ├─ TikTokAdapter.ts
│  │  ├─ YouTubeAdapter.ts
│  │  └─ MockAdapter.ts
│  ├─ core/
│  │  ├─ EventBus.ts
│  │  ├─ GameCore.ts
│  │  ├─ PlayerRegistry.ts
│  │  ├─ LikeEngine.ts
│  │  ├─ VoteScheduler.ts
│  │  ├─ ConceptManager.ts
│  │  ├─ Moderation.ts
│  │  └─ Persistence.ts
│  └─ concepts/
│     ├─ Concept.ts           # eklenti arayüzü
│     ├─ halay/
│     ├─ horon/
│     ├─ fetih/
│     ├─ dugun/
│     └─ ...
├─ web/
│  ├─ overlay/                # yayına giden ekran (PixiJS)
│  └─ panel/                  # operatör paneli
├─ assets/
│  ├─ sprites/<konsept>/      # sprite sheet + atlas json
│  ├─ audio/<konsept>/
│  └─ fonts/                  # Türkçe karakter destekli açık lisanslı font
├─ data/
│  └─ halay.db                # SQLite
└─ tools/
   ├─ mock-storm.ts           # yük testi: saniyede N olay
   └─ atlas-pack.ts           # sprite'ları atlas'a paketleme
```

---

## 5. Platform Adaptörleri ve Normalize Olay Şeması

### 5.1 Ortak olay tipi

```ts
type Platform = 'tiktok' | 'youtube' | 'mock';

type GameEvent =
  | { kind: 'chat';    platform; user: User; text: string; ts: number }
  | { kind: 'like';    platform; user?: User; count: number; total?: number; ts: number }
  | { kind: 'follow';  platform; user: User; ts: number }
  | { kind: 'share';   platform; user: User; ts: number }
  | { kind: 'join';    platform; user: User; ts: number }
  | { kind: 'gift';    platform; user: User; tier: 1|2|3|4|5; rawName: string;
                       units: number; ts: number }     // units = jeton veya para karşılığı puan
  | { kind: 'member';  platform; user: User; ts: number } // YouTube üyelik / TikTok abone
  | { kind: 'viewers'; platform; count: number; ts: number };

interface User {
  key: string;        // `${platform}:${userId}` — platformlar arası çakışmayı önler
  nick: string;       // temizlenmiş görünen ad
  avatarUrl?: string; // opsiyonel; düşük donanımda kapalı
  isMod?: boolean;
}
```

### 5.2 TikTokAdapter

- Kütüphane: `tiktok-live-connector` v2.x (`TikTokLiveConnection`, `WebcastEvent`).
- Dinlenecek olaylar: `chat`, `like`, `gift`, `social` (takip/paylaşım), `member` (katılım), `roomUser` (izleyici sayısı), `streamEnd`, `disconnected`, `error`.
- **Hediye serileri (streak):** Seri gönderilebilen hediyelerde aynı hediye için birden fazla olay gelir; seri bitince `repeatEnd: true` ile son olay gelir. Kural: **puanı sadece `repeatEnd === true` olduğunda `repeatCount` kadar ver**, ara olaylarda sadece görsel "combo" efekti göster. Böylece çift sayma olmaz.
- **Hediye → kademe:** Hediye adına göre değil, **jeton değerine göre** kademe belirlenir (TikTok hediye adları değişebiliyor). `enableExtendedGiftInfo: true` ile `diamondCount` alınır.
- **Beğeni olayları toplu gelir:** Bir olayda `likeCount` (o paket) ve `totalLikeCount` (yayın toplamı) bulunur. Kalabalık yayınlarda TikTok her beğeni paketini göndermeyebilir; bu yüzden **toplam sayaç `totalLikeCount`'tan senkronlanır**, kişisel sayaçlar en iyi çaba (best effort) olarak tutulur.
- Yeniden bağlanma: üstel bekleme (5s, 10s, 20s, en fazla 60s). Yayın kapalıyken her 30 saniyede bir dene.

### 5.3 YouTubeAdapter

- OAuth 2.0 ile kanal sahibinin hesabı yetkilendirilir (Google Cloud'da ücretsiz proje, YouTube Data API v3 açılır).
- Aktif yayın: `liveBroadcasts.list(mine=true, broadcastStatus=active)` → `snippet.liveChatId`.
- Sohbet: **`liveChatMessages.streamList`** (sunucu akışı). `liveChatMessages.list` ile sık polling kotayı çabuk bitirir; varsayılan proje kotası günlük 10.000 birimdir ve iki yöntem de çağrı başına 5 birimdir. Akış bağlantısı uzun süre açık kaldığı için çok daha az çağrı yapılır.
- Mesaj tipleri:
  - `textMessageEvent` → `chat`
  - `superChatEvent` / `superStickerEvent` → `gift` (tutar → kademe, `config/economy.json`)
  - `newSponsorEvent` / `membershipGiftingEvent` → `member`
- **YouTube'da kişi bazlı beğeni olayı yoktur.** Canlı yayının toplam beğenisi `videos.list(part=statistics)` ile (1 birim) her 20–30 saniyede okunur; artış farkı anonim `like` olayı olarak yayınlanır (`user` yok). Bu yüzden YouTube'da beğeni mekanikleri **topluluk hedefi** şeklinde çalışır, kişisel beğeni rütbesi sadece TikTok'ta vardır.
- Super Chat için kanalın İş Ortağı Programı'nda olması gerekir; yoksa YouTube modu yine çalışır ama sadece yorum + topluluk beğenisi ile.

### 5.4 MockAdapter

- `config/app.json → mock.enabled = true` ise çalışır.
- Ayarlanabilir: saniyede yorum, beğeni, hediye oranları; rastgele Türkçe nick üretici.
- Panelde butonlar: "10 kişi katıl", "1000 beğeni", "Kademe-3 hediye", "Oylama başlat".
- `tools/mock-storm.ts`: saniyede 200 olay ile yük testi.

### 5.5 Platform seçimi

```json
// config/app.json
{
  "platforms": ["tiktok"],          // ["tiktok"] | ["youtube"] | ["tiktok","youtube"]
  "tiktokUsername": "env:TIKTOK_USERNAME",
  "mock": { "enabled": false },
  "render": { "width": 720, "height": 1280, "fps": 30, "maxVisibleCharacters": 60 },
  "port": 3000
}
```

`both` modunda aynı oyun iki platforma birden yayınlanır (OBS'de çoklu yayın eklentisi veya iki ayrı yayın). Nickler platform rozetiyle gösterilir (küçük TikTok/YouTube ikonu).

---

## 6. Etkileşim Ekonomisi

Her izleyicinin bir **puanı** ve **rütbesi** vardır. Puan yayın boyunca birikir; liderlik tablosu SQLite'ta günlük/haftalık tutulur.

### 6.1 Varsayılan puan tablosu (`config/economy.json`)

| Eylem | Puan | Oyundaki etkisi |
|---|---|---|
| Sohbete katılım komutu (ör. `halay`, `horon`, `1`) | 1 (oturum başı bir kez) | Karakter sahneye girer, nick üzerinde |
| Beğeni (her 10 beğeni) | 1 | Karakter enerjisi dolar, dans hızlanır |
| Takip | 15 | Karaktere kalıcı "takipçi kurdelesi" |
| Paylaşım | 10 | Karakter kısa süre parlar, sahneye 3 "misafir" çağırır |
| Hediye kademe 1 (1–9 jeton) | 5 × adet | Küçük efekt (konfeti, mendil sallama) |
| Hediye kademe 2 (10–99) | 40 × adet | Orta efekt, karakter öne geçer |
| Hediye kademe 3 (100–999) | 300 × adet | Büyük efekt, özel rol (ör. davulcu) |
| Hediye kademe 4 (1000–9999) | 2500 × adet | Sahne olayı (havai fişek, konsepte özel) |
| Hediye kademe 5 (10000+) | 20000 × adet | "Efsane" sahnesi, 60 sn liderlik vurgusu |
| YouTube Super Chat | Tutar kademelerine göre aynı tablo | Aynı |

### 6.2 Rütbeler (puan eşiğiyle)

`Seyirci → Oyuncu → Usta → Halay Başı adayı → Ağa/Efe/Paşa (konsepte göre ad değişir)`

- **Halay başı / horon başı / sancaktar** gibi tekil roller: Son 10 dakikanın en yüksek puanlısına verilir (tüm yayın değil — yeni gelenlerin de şansı olsun diye kayan pencere).
- Rol değiştiğinde ekranda büyük duyuru: `🎉 @nick yeni HALAY BAŞI!`

### 6.3 Neden beğeni ana motor

- Beğeni bedava → herkes katılır → izleyici "benim de etkim var" hisseder.
- Kişisel beğeni sayacı (TikTok) → "200 beğeni daha at, Usta ol" gibi **görünür kişisel hedef**.
- Topluluk beğeni hedefleri → herkes aynı çubuğu doldurur (Bölüm 7).

---

## 7. Beğeni Mekanikleri (projenin kalbi)

1. **Topluluk Beğeni Çubuğu:** Ekranın üstünde sürekli görünen çubuk. Hedefler kademeli artar: 1.000 → 2.500 → 5.000 → 10.000 → 25.000 … Her hedefte konsepte özel **sahne olayı** tetiklenir (halayda davul-zurna coşması, fetihte gemilerin bir tepe daha aşması).
2. **Kalp Yağmuru:** Beğeni hızı (son 10 sn) belli bir eşiği geçerse ekrana kalp parçacıkları yağar ve müzik temposu artar. Hız düşünce yavaşlar. → İzleyiciye "durursan dans yavaşlıyor" geri bildirimi.
3. **Kişisel Enerji (TikTok):** Karakterin altında küçük enerji barı. Beğeni attıkça dolar; doluysa karakter özel figür yapar (zıplama, diz kırma). 30 sn beğeni gelmezse yavaşça boşalır ama karakter sahneden **atılmaz** (sadece kuyruğa döner).
4. **Beğeni Düellosu (5 dakikada bir, 60 sn):** Sahne iki takıma ayrılır (sağ halka / sol halka veya konsepte göre iki gemi). Yorumla takım seçilir (`A` / `B`), beğeniler takım puanına yazılır. Kazanan takıma kozmetik rozet. (Takımlar asla etnik/bölgesel/siyasi kimliğe göre değil, nötr renk veya rastgele adlarla.)
5. **Günün Kalp Ustası:** Gün sonunda en çok beğeni atan 3 kişi bir sonraki yayının açılışında sahnede "onur turu" yapar. → Geri gelme motivasyonu.
6. **Ekranda net çağrı:** Sabit küçük metin: `❤️ Ekrana dokun → halay hızlansın` ve sıradaki hedefe kalan sayı. Çağrı dönüşümlü değişir (3–4 farklı cümle, tekrara düşmesin).

---

## 8. Konsept Sistemi

### 8.1 Eklenti arayüzü

```ts
interface Concept {
  id: string;                    // 'halay'
  displayName: string;           // 'Halay'
  joinKeywords: string[];        // ['halay', 'h', '1']
  roles: RoleDef[];              // halay başı, davulcu, zurnacı, mendil...
  setup(ctx: ConceptContext): Promise<void>;   // asset yükleme, sahne kurma
  onJoin(p: Player): void;
  onLikeBurst(total: number, rate: number): void;
  onLikeGoal(goalIndex: number): void;
  onGift(p: Player, tier: number, units: number): void;
  onFollow(p: Player): void;
  onShare(p: Player): void;
  tick(dtMs: number): SceneState;              // renderer'a gidecek durum
  teardown(): Promise<void>;
}
```

- Konsept değişirken: mevcut oyuncular ve puanlar **korunur**, sadece görünüm ve roller değişir (ör. halay başı → horon başı). İzleyici "emeğim gitti" hissi yaşamaz.
- Geçiş animasyonu 5–8 sn: perde kapanır, "Sıradaki: HORON!" yazısı, perde açılır.

### 8.2 Konsept listesi

Her konsept için: **sahne**, **katılım**, **beğeni etkisi**, **hediye rolleri**, **topluluk hedef olayı**.

#### 1) Halay (Doğu / Güneydoğu düğün halayı)
- Sahne: köy meydanı veya düğün salonu, ortada davul-zurna.
- Katılım: `halay` yazan halkaya girer; halka uzadıkça yay şeklinde kıvrılır.
- Beğeni: tempo ve adım hızı. Kalp yağmurunda "omuz omuza coşma" animasyonu.
- Hediyeler: K1 mendil sallama · K2 öne çıkıp figür · K3 davulcu/zurnacı olma · K4 sahneye "gelin-damat" girişi · K5 halay başı kalıcı (10 dk).
- Topluluk hedefi: her hedefte halay türü değişir (Govend → Delilo → Grani gibi, figür seti değişimi).

#### 2) Horon (Karadeniz)
- Sahne: yayla, sis, uzakta çay bahçesi.
- Katılım: `horon`. Sıra düz çizgi, yan yana.
- Beğeni: horon "titreme" hızlanması — Karadeniz horonunun hızlanan ritmi beğeniyle birebir eşlenir; bu konsept beğeni için en doğal olanı.
- Hediyeler: K1 "hey!" bağırışı balonu · K2 kemençeci · K3 tulumcu · K4 yayla şenliği (havai fişek + uşaklar) · K5 horon başı.
- Topluluk hedefi: hız kademeleri (yavaş → orta → "deli horon").

#### 3) İstanbul'un Fethi — "Gemiler Karadan Yürüsün"
- Sahne: Galata sırtları; gemiler kızaklar üzerinde tepeden Haliç'e doğru ilerliyor.
- Katılım: `fetih` veya `gemi`. Her katılımcı bir gemiye "kürekçi" olarak yazılır (nick gemi yanında küçük bayrakta).
- Beğeni: gemileri tepe yukarı iter (en net beğeni→ilerleme eşlemesi). Beğeni durursa gemi hafifçe geri kayar → "bırakma!" heyecanı.
- Hediyeler: K1 kızağa yağ sürme (hız +) · K2 yeni gemi açma (kaptan olarak nick) · K3 top atışı efekti (sadece duman/ses, şiddet görüntüsü yok) · K4 sancak dikme sahnesi — gönderen "sancaktar" · K5 "Fetih" final sahnesi + Mehter.
- Topluluk hedefi: her hedef bir tepe; son hedef gemilerin Haliç'e inişi → konsept tamamlanır, kutlama, yeni oylama.
- **Hassasiyet notu:** Karikatürize, şiddetsiz, kimseyi aşağılamayan bir anlatım. "Düşman" ifadesi yerine tarihsel olay anlatımı. Gerçek kişi portreleri yerine stilize figürler.

#### 4) Düğün / Kına Gecesi
- Sahne: düğün salonu, ortada gelin-damat.
- Katılım: `düğün`. Davetliler masalara oturur, sonra pistte.
- Beğeni: pist kalabalığı ve ışık şovu.
- Hediyeler: K1 alkış · K2 **takı takma** — gönderenin nicki altın üzerinde yazar ve gelinin kurdelesine asılır (çok görsel, Türk izleyici için çok tanıdık) · K3 "sağdıç" rolü · K4 ayakkabıya isim yazma · K5 "düğün sahibi".
- Topluluk hedefi: takı kurdelesi doldukça yeni kurdele.

#### 5) Kırkpınar — Yağlı Güreş (takım beğeni savaşı)
- Sahne: çayır, iki pehlivan ortada.
- Katılım: `kırmızı` veya `mavi` — iki pehlivandan birini destekle.
- Beğeni: destekçi takımın beğenisi pehlivanını itme gücüne dönüşür (halat çekme gibi). Tamamen beğeni yarışı.
- Hediyeler: K1 zeytinyağı dökme (güç +) · K2 cazgır anonsunda nick okunur · K3 "başpehlivan" rozeti · K4 tur kazandıran "paça" hamlesi animasyonu.
- Raunt: 90 sn, 3 raunt, kazanan takımın destekçilerine rozet.

#### 6) Kapadokya Balon Yarışı
- Sahne: gün doğumu, peri bacaları.
- Katılım: `balon`. Her 5 katılımcı bir balonun sepetini paylaşır.
- Beğeni: balonu yükseltir; yükseklik sırası canlı gösterilir.
- Hediyeler: K1 alev püskürtme (ani yükselme) · K2 kendi balonu (nick balonda) · K3 balon rengini seçme (yorumla) · K4 tüm sepete rüzgâr bonusu.
- Sakin, estetik konsept; yorgunluk anlarında oylamaya iyi bir alternatif.

#### 7) 81 İl Yarışı ("Memleketin hangisi?")
- Sahne: Türkiye haritası, iller arası yarış çubukları.
- Katılım: izleyici plaka kodu yazar (`34`, `61`, `21`). Nick o ilin bayrağına eklenir.
- Beğeni: atanın ilini ilerletir. Anlık ilk 10 il gösterilir.
- Hediyeler: K1 ile +1 adım · K2 il çubuğuna turbo · K3 "il valisi" rolü (o ilin en çok destekçisi) · K4 il için havai fişek + türkü ezgisi.
- Türk izleyicide memleket rekabeti çok güçlü bir motivasyon. Kurallar: iller arası hakaret içeren yorumlar filtrelenir; yarış eğlenceli tonda tutulur.

#### 8) Hıdrellez Dilek Ağacı
- Sahne: gece, büyük bir ağaç, ateş.
- Katılım: `dilek`. İzleyicinin nicki ağaca kurdele olarak bağlanır.
- Beğeni: ağaç çiçek açar, ateş büyür; hedeflerde "ateşten atlama" animasyonu.
- Hediyeler: K1 kurdele rengi · K2 nick altın kurdele · K3 ağacın tepesine yıldız · K4 tüm ağaç ışıl ışıl.
- Mevsimsel (5–6 Mayıs çevresinde) veya sakin dönemlerde.

#### 9) Zeybek (Ege) — Efe Kademesi
- Sahne: zeytinlik.
- Katılım: `zeybek`. Ağır, gösterişli figürler; diz vurma.
- Beğeni: figür "güç" seviyesi (diz vurma sertliği, toz efekti).
- Hediyeler: K1 "hey" · K2 kızan · K3 efe · K4 "Efeler Efesi" sahnesi.

#### 10) Sahur Davulcusu (Ramazan mevsimi)
- Sahne: gece mahalle, pencereler.
- Katılım: `sahur`. Her katılımcının penceresinin ışığı yanar.
- Beğeni: davulcunun yürüyüş hızı, mahalle uyanma oranı.
- Hediyeler: K1 mani balonu · K2 davulcuya bahşiş (nick'li mani okunur) · K3 kendi sokağı.
- Sadece mevsiminde açılır (`concepts.json → season`).

> **Ekleme önerisi:** İlk sürümde 3 konsept yeterli: **Halay, Horon, Fetih**. Sonra **81 İl** (en güçlü etkileşim potansiyeli) ve **Düğün** eklenir. Diğerleri yol haritasında.

---

## 9. Oylama Döngüsü (VoteScheduler)

```json
// config/vote.json
{
  "intervalMinutes": 20,        // her konsept en az bu kadar oynar
  "voteDurationSeconds": 60,
  "candidates": 3,              // aktif konsept hariç rastgele 3 aday
  "selection": "weighted-random", // aday seçimi: concepts.json ağırlıklarıyla
  "allowLikeBoost": true,       // oylama sırasında beğeni de oy sayılır (ayrı çubuk)
  "likeVoteWeight": 0.01,       // 100 beğeni = 1 oy
  "giftVoteWeightPerTier": [0, 1, 3, 10, 30, 100],
  "minVotesToSwitch": 5,        // az oy gelirse mevcut konsept devam eder
  "cooldownSameConcept": 1      // aynı konsept arka arkaya kaç kez kazanabilir
}
```

Akış:

1. `intervalMinutes` dolunca ekranın altına oylama kartı çıkar: `SIRADAKİ NE OLSUN? 1️⃣ Horon 2️⃣ Fetih 3️⃣ 81 İl — yorumla 1/2/3 yaz!`
2. Oylar: yorumdaki ilk geçerli rakam veya konsept adı. **Kişi başı 1 yorum oyu** (son oy geçerli). Beğeni ve hediye oy ağırlıkları ayrıca eklenir ve şeffaf gösterilir.
3. Son 10 sn geri sayım + ses efekti.
4. Kazanan duyurulur → geçiş animasyonu → yeni konsept.
5. `minVotesToSwitch` sağlanmazsa: "Oylar yetersiz, şimdilik devam!" ve 5 dk sonra tekrar.
6. Operatör panelinden manuel tetikleme ve iptal mümkün.
7. Hediye oy ağırlığı açıksa ekranda "hediyeler oya katkı sağlar" net yazılır; istenirse tamamen kapatılabilir (`giftVoteWeightPerTier` hepsi 0).

---

## 10. Renderer ve Düşük Donanım Performansı

Hedef cihaz: 4 GB RAM, Intel HD/UHD entegre grafik, 2–4 çekirdek.

- **Çözünürlük:** 720×1280 dikey (TikTok). YouTube için 1280×720 yatay **ayrı layout** (`render.orientation`), aynı sahne mantığı.
- **FPS:** 30 sabit (`app.ticker.maxFPS = 30`).
- **Sprite atlas:** Konsept başına tek atlas (en fazla 2048×2048). Her karakter ≤ 8 kare yürüyüş/dans döngüsü.
- **Karakter sınırı:** Ekranda en fazla `maxVisibleCharacters` (varsayılan 60). Fazlası "kuyruk"ta bekler; ekranda `+124 kişi sırada` yazar. Beğeni atanlar ve hediye gönderenler kuyrukta öne alınır (yine beğeni teşviki).
- **Nesne havuzu (object pooling):** Karakter ve parçacık nesneleri yeniden kullanılır; çöp toplayıcı takılmaları önlenir.
- **Parçacık bütçesi:** Aynı anda en fazla 300 parçacık; kalp yağmuru bu bütçeyi aşmaz.
- **Nick yazıları:** `BitmapText` (önceden üretilmiş Türkçe karakterli bitmap font). Normal `Text` her değişimde doku üretir, yavaştır.
- **Avatar resimleri:** Varsayılan kapalı (ağ ve bellek yükü). Sadece K3+ hediye gönderenler için açılabilir.
- **Kalite modu:** `low | medium | high`. `low`: gölge yok, parçacık yarı, arka plan statik.
- **Ölçüm:** Panelde FPS, bellek, olay/saniye göstergesi. Hedef: `low` modda 60 karakter + saniyede 50 olayda ≥ 28 fps.

### 10.1 Yayın kodlama ayarları (zayıf PC)

- OBS veya TikTok Live Studio. Ekran kartında donanım kodlayıcı varsa (Intel QuickSync / AMD AMF / NVIDIA NVENC) **mutlaka onu seç**; işlemciyi rahatlatır.
- Donanım kodlayıcı yoksa: x264, `veryfast`, 720p30, 2500–3000 kbps.
- Overlay tarayıcı kaynağında "görünmediğinde kaynağı kapat" kapalı olmalı; aksi hâlde oyun durur.

---

## 11. Oyuncu, Nick ve Moderasyon

- **Nick temizleme:** Emoji ve görünmez karakterler kırpılır, en fazla 14 karakter, sonu `…`.
- **Küfür/hakaret filtresi:** `config/moderation.json` içinde Türkçe yasaklı kelime listesi + harf değiştirme varyantları (`a→@`, `ı→1`, boşluklu yazım). Yasaklı nick → `İzleyici####` olarak gösterilir.
- **Spam koruması:** Kişi başı 3 sn'de 1 komut; aynı mesajı tekrarlama yok sayılır.
- **Ban listesi:** Panelden kullanıcıyı ekrandan kaldır + kalıcı listeye ekle.
- **Hassas içerik:** Siyasi, etnik, dini aşağılama içeren yorumlar ekranda asla gösterilmez (oyun zaten serbest metin göstermez; sadece komut/nick).
- **Yaş:** Hediye gönderme/alma TikTok'ta 18+ ile sınırlı; oyun içinde çocuklara yönelik özel teşvik veya hedefleme yok.

---

## 12. Yayın Kurulumu (kamera ve mikrofon olmadan)

1. `npm run start` → sunucu ve overlay ayağa kalkar.
2. OBS / Live Studio'da yeni sahne:
   - Tarayıcı/bağlantı kaynağı: `http://localhost:3000/overlay?layout=vertical`
   - Boyut: 720×1280
   - **Kamera ekleme, mikrofonu kapat.**
   - Ses: sadece tarayıcı kaynağının sesi (OBS'de "Sesi OBS üzerinden kontrol et").
3. Operatör paneli `http://localhost:3000/panel` ayrı tarayıcı penceresinde; yayına alınmaz.
4. Bilgisayarı kullanırken: overlay OBS'in içinde çalıştığı için başka pencerelere geçmek yayını etkilemez (tarayıcı kaynağı OBS'e gömülüdür, simge durumuna küçültme sorunu yaşamaz).

---

## 13. Kalıcılık (SQLite)

```sql
CREATE TABLE players (
  key TEXT PRIMARY KEY, platform TEXT, nick TEXT,
  first_seen INTEGER, last_seen INTEGER,
  total_points INTEGER DEFAULT 0, total_likes INTEGER DEFAULT 0,
  total_gift_units INTEGER DEFAULT 0, banned INTEGER DEFAULT 0
);
CREATE TABLE sessions (
  id INTEGER PRIMARY KEY, platform TEXT, started_at INTEGER, ended_at INTEGER,
  peak_viewers INTEGER, total_likes INTEGER, total_gift_units INTEGER
);
CREATE TABLE concept_runs (
  id INTEGER PRIMARY KEY, session_id INTEGER, concept_id TEXT,
  started_at INTEGER, ended_at INTEGER,
  likes INTEGER, gift_units INTEGER, joins INTEGER, avg_viewers REAL
);
CREATE TABLE votes (
  id INTEGER PRIMARY KEY, session_id INTEGER, at INTEGER,
  candidates TEXT, winner TEXT, total_votes INTEGER
);
```

`concept_runs` tablosu sayesinde **hangi konseptin daha çok beğeni/hediye/izleyici getirdiği** ölçülür; `concepts.json` ağırlıkları haftalık güncellenebilir (ileride otomatik).

---

## 14. Operatör Paneli

- Durum: bağlantı (TikTok/YouTube), izleyici, beğeni/sn, FPS.
- Konsept: şu an aktif, manuel değiştir, oylamayı başlat/iptal.
- Test: mock olay butonları (canlıdayken kapalı).
- Moderasyon: son 50 katılımcı, ban butonu.
- Ses: müzik/efekt seviyesi, tümünü sustur.
- Acil durum: "Mola ekranı" (oyunu dondurup "5 dk mola" kartı gösterir).

---

## 15. Yapılandırma Örnekleri

```json
// config/economy.json
{
  "likeBatchSize": 10,
  "pointsPerLikeBatch": 1,
  "joinPoints": 1,
  "followPoints": 15,
  "sharePoints": 10,
  "giftTiers": [
    { "tier": 1, "minUnits": 1,     "pointsPerUnit": 5 },
    { "tier": 2, "minUnits": 10,    "pointsPerUnit": 4 },
    { "tier": 3, "minUnits": 100,   "pointsPerUnit": 3 },
    { "tier": 4, "minUnits": 1000,  "pointsPerUnit": 2.5 },
    { "tier": 5, "minUnits": 10000, "pointsPerUnit": 2 }
  ],
  "youtubeSuperChatTRYToUnits": 1.0,
  "communityLikeGoals": [1000, 2500, 5000, 10000, 25000, 50000, 100000],
  "likeRainThresholdPerSec": 30,
  "leadRoleWindowMinutes": 10,
  "ranks": [
    { "name": "Seyirci", "min": 0 },
    { "name": "Oyuncu",  "min": 20 },
    { "name": "Usta",    "min": 150 },
    { "name": "Aday",    "min": 800 }
  ]
}
```

```json
// config/concepts.json
{
  "enabled": ["halay", "horon", "fetih"],
  "weights": { "halay": 1.0, "horon": 1.0, "fetih": 0.8 },
  "startWith": "halay",
  "seasonal": { "sahur": { "from": "ramazan-baslangic", "to": "ramazan-bitis" } }
}
```

---

## 16. Test Planı

- **Birim testleri (vitest):** puan hesaplama, hediye serisi çift sayma koruması, oylama sonucu, nick filtresi.
- **Entegrasyon:** MockAdapter → GameCore → WS → headless tarayıcıda overlay açılıyor mu.
- **Yük testi:** `tools/mock-storm.ts --rate 200 --duration 600` → 10 dk boyunca bellek artışı < %10, fps ≥ 28 (low modda).
- **Canlı deneme:** YouTube'da "liste dışı" bir test yayını açılıp gerçek olay akışı denenir.
- **Bağlantı kopma testi:** İnternet 30 sn kesilir → otomatik yeniden bağlanma, oyun donmamalı.

---

## 17. Kurallar ve Riskler

| Risk | Önlem |
|---|---|
| TikTok canlı olay kütüphanesi resmi değil, bozulabilir | Adaptör izolasyonu; alternatif köprü (TikFinity / Python TikTokLive) için hazır arayüz |
| Başında kimse olmayan, sürekli tekrar eden yayınların TikTok kurallarına takılması | Gerçek etkileşim zorunlu oyun; yayıncı ara ara panelden duyuru yapabilir; konsept rotasyonu tekrarı azaltır; uzun süreli tamamen gözetimsiz yayından kaçın |
| Kumar algısı | Rastgele ödül yok; her hediyenin etkisi sabit ve ekranda yazılı |
| Telifli müzik | Sadece kendi ya da açık ticari lisanslı müzik |
| Hakaret/nefret içerikli nick | Filtre + ban listesi + platform moderasyonu |
| YouTube API kotası | `streamList` kullanımı; beğeni sorgusu 20–30 sn'de bir |
| Zayıf PC'de yayın donması | Kalite modları, karakter sınırı, donanım kodlayıcı |
| Hesap/anahtar sızıntısı | `.env` git'e eklenmez; `.env.example` sadece anahtar adlarını içerir |

---

## 18. Yol Haritası

**Aşama 1 — Çekirdek ve mock (1. hafta)**
- Proje iskeleti, TypeScript, config okuma.
- MockAdapter, EventBus, PlayerRegistry, puan sistemi.
- Basit overlay: renkli dikdörtgen karakterler + nickler + beğeni çubuğu.

**Aşama 2 — Halay konsepti (2. hafta)**
- Concept arayüzü, halay sahnesi, sprite'lar, roller, efektler.
- Operatör paneli v1.

**Aşama 3 — TikTok canlı (3. hafta)**
- TikTokAdapter, hediye serisi mantığı, yeniden bağlanma.
- Gerçek yayında test (1.000 takipçi şartı sağlandığında). O zamana kadar mock + YouTube ile test.

**Aşama 4 — Horon + Fetih + Oylama (4. hafta)**
- VoteScheduler, geçiş animasyonları, 2 yeni konsept.

**Aşama 5 — YouTube (5. hafta)**
- OAuth, streamList, Super Chat eşlemesi, yatay layout.

**Aşama 6 — Ölçüm ve büyüme (6. hafta+)**
- `concept_runs` raporu, 81 İl ve Düğün konseptleri, kalite modları, yük testi iyileştirmeleri.
- Halay oyununun kliplerini kaydedip `tiktok-growth-studio` projesine içerik olarak verme (OBS replay buffer klasörü → tiktok-growth-studio `inbox/`).

---
