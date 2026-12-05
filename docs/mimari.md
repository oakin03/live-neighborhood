# Mimari (kurulduğu hâliyle)

Tek Node.js süreci: adaptörler → EventBus → GameCore → WebSocket → tarayıcı (overlay + panel).
Oyun motoru platformu bilmez; yalnızca normalize olayları (`src/types.ts → RawEvent / GameEvent`) işler.

```
 TikTokAdapter ─┐   (tiktok-live-connector v2.5, tiktokMapping.ts, GiftStreakTracker)
 YouTubeAdapter ┼─► AdapterSink.event(RawEvent) ──► EventBus.push()
 MockAdapter ───┘   AdapterSink.status(...)    ──► GameCore.setAdapterStatus()
                                                        │
                       GameCore.tick() (20 Hz) ◄────────┘ bus.drain(≤1000/tick)
                         ├─ handle(ev): puan/rütbe, katılım, hediye, takip…
                         ├─ LikeEngine: topluluk sayacı + hedefler, kalp yağmuru, enerji, düello, günlük kalp ustası
                         ├─ VoteScheduler: §9 oylama (≥2 konsept yoksa 'disabled')
                         ├─ ConceptManager: aktif Concept + geçiş (harita yürüyüşü: kapanır → kurulum → açılır), bozuk konsepti devre dışı bırakır
                         ├─ Mahalle: tüm zamanların topluluk beğenisi → seviye (+ 'mahalleLevel' efekti), köşeler
                         ├─ PlayerRegistry.recomputeStage() (2 sn): sahne ≤ maxVisible, kuyruk önceliği
                         ├─ lider rolü (5 sn): kayan 10 dk penceresi / K5 kilidi
                         └─ Persistence.flush() (10 sn): SQLite (oyuncular + ConceptData kirli kayıtları + mahalle toplamı
                                                            + StatsRecorder: hediye olayları, dakika kovaları, köşe turu ekleri)
                                                        │
             server.ts: snapshot() 10 Hz ─► overlay WS  │  panelState() 2 Hz ─► panel WS
                        efektler anında ─► overlay WS (t:'effect')
```

## Dosyalar

| Dosya | Görev |
|---|---|
| `src/server.ts` | Config + .env yükleme, SQLite, konsept keşfi, adaptörler, Fastify (statik dosyalar, `/overlay`, `/panel`, `/api/*`, YouTube OAuth), WebSocket (`/ws`, `/ws?role=panel`), döngüler, kapanış |
| `src/config/loadConfig.ts` | 6 JSON dosyasını okur, `env:AD` referanslarını çözer, bağımlılıksız şemayla doğrular; tüm hataları yol bilgisiyle tek seferde verir (`ConfigError`) |
| `src/core/EventBus.ts` | Kullanıcı anahtarı `platform:id`, nick temizleme (önbellekli), ban, spam (3 sn/komut, tekrar mesaj 30 sn, dakika limiti, global flood), beğeni paketlerini kullanıcı başına birleştirme, sınırlı kuyruk (hediyeler asla düşmez) |
| `src/core/Moderation.ts` | Emoji/görünmez karakter/Zalgo/Hangul dolgu temizleme, 14 karakter + `…`, leet (`@→a`, `1/ı→i`, `$→s`…), boşluklu yazım, harf uzatma; masum sözcük listesi (`allowSubstrings`: ışık, aşık…); yasaklı → `İzleyici####` |
| `src/core/Economy.ts` | Saf fonksiyonlar: jeton değerine göre kademe, hediye puanı, beğeni puanı (artık devreder), rütbe, Super Chat → birim, hedef listesi |
| `src/core/PlayerRegistry.ts` | Oyuncular (konsept değişse de kalır), dakika kovalı kayan pencere puanı, sahne/kuyruk (hediye > beğeni > son aktivite önceliği; hareketsizler kuyruğa döner, atılmaz), kirli kayıt takibi |
| `src/core/LikeEngine.ts` | §7 beğeni mekanikleri. Toplam sayaç platform başına `totalLikeCount`/`likeCount` ile senkronlanır (çift sayma yok, `both` modunda platformlar karışmaz, ilk senkron taban sayılır) |
| `src/core/VoteScheduler.ts` | §9: aday seçimi (ağırlıklı/rastgele/sıralı, cooldown), kişi başı 1 yorum oyu (son oy geçerli), beğeni/hediye ağırlıkları ayrı çubuk, `minVotesToSwitch`, yetersiz oyda 5 dk sonra tekrar |
| `src/core/ConceptManager.ts` | Konsept yaşam döngüsü, geçiş animasyonu zamanlaması, kurulum hatasında eski konsepte dönüş, mevsim kontrolü |
| `src/core/Persistence.ts` | `better-sqlite3`, yoksa `node:sqlite`. Şema §13 + `follower/badges` + `daily_stats` (günlük/haftalık liderlik, Günün Kalp Ustası) |
| `src/core/Mahalle.ts` | Kalıcı dünya: `config/mahalle.json` seviyeleri, köşeler (config adı → `cornerName` → `displayName`), seviye atlama efekti/duyurusu, toplamı `app_state`'e yazar |
| `src/core/ConceptData.ts` | `ctx.store` (ConceptStore): konsept başına kapsamlı, senkron okunan (önbellek + tek SQLite sorgusu), toplu yazılan (flush döngüsü + kapanış) kalıcı veri; 8 KB/değer sınırı; kalıcılık kapalıysa bellek içi |
| `web/overlay/src/mahalle.ts` | Mahalle rozeti, harita oylama kartı, geçişte harita yürüyüşü (kamera köşeden köşeye), seviye kutlaması — prosedürel Pixi Graphics + gsap |
| `web/panel/src/components/Mahalle.tsx` | Panel Mahalle kartı (seviye, tüm zamanlar beğeni, köşeler + "Git", mini harita) |
| `src/concepts/registry.ts` | `src/concepts/<klasör>/index.ts` default export'larını otomatik yükler |
| `src/core/stats/recorder.ts` | `StatsRecorder`: GameCore olaylarını (handle başında) aktif köşeyle birlikte bellekte toplar; flush döngüsünde `gift_events`, `stat_minutes`, `concept_runs` ek sütunları, `vote_candidates` yazar. Hediye yalnızca `gift` (seri sonu) türünden alınır |
| `src/core/stats/schema.ts` | Eklemeli tablolar + `ALTER TABLE ADD COLUMN` göçü (`Persistence.open` çağırır) |
| `src/core/stats/queries.ts` | Salt okunur toplamalar: özet, köşeler (aralığa kırpılmış oynanan süre), hediyeler, destekçiler, oylamalar (%), saat ısı haritası (yerel saat), gidişat, yayınlar + ayrıntı |
| `src/core/stats/revenue.ts`, `insights.ts`, `csv.ts`, `api.ts` | Tahmini kazanç (oranlar `economy.revenue`), kural tabanlı öneriler, CSV (`;`, ondalık virgül, BOM), `/api/stats/*` rotaları |
| `src/shared/stats.ts` | Komuta Merkezi API tipleri (sunucu ↔ `web/panel/src/merkez`) |
| `web/panel/src/merkez/` | `/merkez` sayfası (Preact + uPlot, panel CSS'i ortak); `tools/seed-stats.ts` demo geçmişi üretir |
| `tools/build-web.ts` | `src/concepts/<id>/render/index.ts` dosyalarını bulup `web/overlay/.generated/scenes.ts` üretir, esbuild ile overlay + panel paketler |

## Kurallar nasıl uygulanıyor

- **Hediye serisi (§5.2):** `GiftStreakTracker` — seri hediyede (giftType 1) ara olaylar `giftCombo` (puansız, görsel),
  puan sadece `repeatEnd` ile `repeatCount × jeton`. Aynı seri sonu (aynı `groupId`, 60 sn pencere) veya aynı `msgId` ikinci kez sayılmaz.
  Kademe **tek hediyenin jeton değerinden** (`gift.diamondCount`, yoksa `extendedGiftInfo.diamond_count`), ada bakılmaz.
- **Beğeni:** TikTok kişisel paket (`count`) kişisel enerji/puan/rütbeye yazılır (en iyi çaba); `total` topluluk sayacını senkronlar.
  YouTube'da kişi bazlı beğeni yok: `videos.list(statistics)` 25 sn'de bir, fark anonim `like` → sadece topluluk hedefi.
- **Lider rolü:** son 10 dakikanın (dakika kovası) en yüksek puanlısı, en az `leadRoleMinPoints`; K5 hediyesi konsept üzerinden `lockLead` ile 10 dk kilitler.
- **Konsept geçişi:** oyuncular/puanlar GameCore'da, konseptte değil → geçişte hiçbir şey kaybolmaz; sadece rol/rütbe adları değişir.
  Mahalle açıkken overlay perde yerine harita yürüyüşü gösterir (kapanış: haritaya yakınlaş · bekleme: kamera eski köşeden yeni köşeye yürür, sahne arkada değişir · açılış: yeni köşeye dalış).
- **Mahalle seviyesi:** her tick'te `LikeEngine.total - baselineLikes` farkı mahalleye eklenir. Platform toplam senkronunun ilk (taban)
  değeri `baselineLikes`'a yazılır ve sayılmaz → sunucu yeniden başlasa da çift sayım yok; yeniden bağlanmada aynı toplam zaten yok sayılır.
- **Oylama yorumları:** ilk geçerli rakam veya aday id/adı/köşe adı (aksan duyarsız: "kedi sokagi"). Oylama sürerken sadece rakamdan
  oluşan yorum her zaman tüketilir (aralık dışıysa oy sayılmaz) → çıplak rakam katılım komutu olarak işlenmez. Aktif köşenin adı oy değildir.
- **Bozuk konsept:** klasör yüklenemezse (import hatası/geçersiz export) keşifte atlanır; `enabled`'da olup yüklenmeyen uyarılır.
  `setup` hata verirse `ConceptManager.broken`'a eklenir: oylamaya/haritaya alınmaz, geçiş eski konsepte döner; başlangıç konsepti bozuksa sıradaki açık konseptle başlanır.
- **Yeniden bağlanma:** `Backoff` 5→10→20→40→60 sn (tavan); başarılı bağlantıda sıfırlanır. TikTok yayın kapalıysa (`UserOfflineError`/`streamEnd`) 30 sn'de bir dener.
  YouTube'da aktif yayın yoksa 30 sn'de bir arar; sohbet bitince (`chatEndedEvent`, `offlineAt`, `liveChatEnded`) yeni yayın arar.
- **Bağlantı yok:** hiçbir adaptör `connected` değilse `snapshot.waiting = true` → overlay "bağlantı bekleniyor" animasyonu, oyun donmaz.

## Komuta Merkezi verisi

- Dakika kovası anahtarı `(session_id, minute, concept_id)`; aynı dakikada birden çok flush toplanarak yazılır (upsert).
  Dakikada izleyici olayı gelmezse son bilinen değer bir kez taşınır → her yayın dakikasının izleyici örneği olur.
- Oynanan süre `concept_runs`'tan, açık kalmış (canlı/çökmüş) tur için son dakika kovasına kadar; seçilen aralığa kırpılır.
- Saat/gün kovaları sunucunun yerel saatiyle JS'de yapılır (SQL'de mutlak saat kovası → yerel saat).
- Tek adaylı oylama (2 köşeli mahallede "geçelim mi?") tercih ölçüsüne katılmaz; kazanma oranı rakipli (≥ 2 aday) oylamalardan hesaplanır.

## Klipler (`src/clips/`)

```
GameCore.onEffect ──► ClipManager.onEffect ─► ClipTriggerEngine (saf: gift/duelEnd/goal/events + saniyelik likes.rate)
ClipManager.tick (1 sn) ─► poll(): bekleyen pencere kapandı mı → plan
   plan ─► OBS SaveReplayBuffer (ReplayBufferSaved / GetLastReplayBufferReplay) | sample: ffmpeg lavfi
        ─► kuyruk (tek iş): probe → başlık PNG (title.ts, Chrome/Edge) → buildClipArgs (sseof kesim, 9:16, loudnorm, x264/aac, faststart)
        ─► küçük resim → publishToInbox (mp4.part→mp4, json.part→json EN SON) → clips tablosu (status: saving→processing→ready|failed|no_obs)
OBS denetimi (checkEverySec): GetReplayBufferStatus/StartReplayBuffer + obsAudio.checkClipAudio (mikrofon klibe giriyor mu)
```

| Dosya | Görev |
|---|---|
| `src/config/clips.ts` | `config/clips.json` şeması/doğrulama (dosya yoksa özellik kapalı) |
| `src/clips/triggers.ts` | Tetikler, birleştirme (pencere uzar, ≤ maxDurationSec, öncelik), bekleme, günlük sınır |
| `src/clips/obsAudio.ts` | Mikrofon yakalama denetimi (Simple/Advanced, RecTracks bit maskesi), isteğe bağlı güvenli düzeltme |
| `src/clips/ffmpeg.ts` | Saf komut kurucuları + `ffmpeg -i` çözümleyici (ffprobe gerekmez) |
| `src/clips/output.ts` | tiktok-growth-studio sözleşmesi, atomik teslim |
| `src/clips/store.ts` | `clips` tablosu (eklemeli; kalıcılık kapalıysa bellek) |
| `src/clips/index.ts` | `/api/clips*` rotaları (token korumasının arkasında) |
| `web/panel/src/merkez/clips.tsx`, `components/ClipCard.tsx` | Komuta Merkezi → Klipler, panel "Şimdi klip al" |

Çekirdeğe eklemeli dokunuşlar: `gift` efektine `data.units`, `duelEnd` efektine `data.scores`; `ObsController.onEvent/request`.

## WebSocket protokolü

`src/shared/protocol.ts` (Node + tarayıcı ortak). Sunucu → `hello` (render ayarları, konseptler, metinler), `state` (Snapshot, 10 Hz),
`effect` (anlık efekt: gift, combo, announce, goal, lead, legend, voteStart/voteResult, duelEnd, mahalleLevel + konsept efektleri), `panel` (panel durumu, 2 Hz).
İstemci → `fps` (overlay ölçümü) ve `cmd` (sadece `role=panel` bağlantısından kabul edilir).

Panel komutları (`GameCore.command` + `server.ts`): `ban`, `unban`, `concept.switch`, `vote.start`, `vote.cancel`, `vote.setInterval {minutes}` (1–180, kalıcı), `vote.autoRotate {on}`, `duel.start`, `duel.stop`,
`pause` (`on`, opsiyonel `text`), `quality`, `audio`, `announce`; mock: `mock.join`, `mock.likes`, `mock.gift`, `mock.follow`, `mock.share`,
`mock.votes`, `mock.teams`, `mock.auto`, `mock.disconnect` (canlı modda `panel.allowMockWhenLive` kapalıysa reddedilir).

## Ölçülen performans

`npm run storm -- --rate 200 --duration 120` (Node 24, Windows 11, süreç içi, SQLite bellek içi, 3000 kullanıcı):
~196 işlenen olay/sn, tick p50 0,15 ms / p95 0,56 ms (bütçe 50 ms), snapshot+JSON p95 ~1 ms (~9 KB), ısınma sonrası heap büyümesi %5,4.
Overlay FPS tarayıcıda ölçülür (panelde gösterilir).
