# Ses tasarımı — Mahalle

Bu belge Mahalle'nin ses dünyasını tanımlar: her köşede ne çalar, seviyeler, olay → ses tablosu, **bıktırmama**
kuralları ve sesin nasıl değiştirileceği. Dosyalar `assets/audio/` altında, hepsi `npm run audio:build` ile üretilir
(kaynak kod: `tools/audio/`). Lisanslar: `assets/audio/LICENSES.md`. Ölçümler: `assets/audio/_preview/olcum.json`.

> **Durum (Phase 2, uygulandı):** Overlay'deki **Ses Yönetmeni** (`web/overlay/src/soundDirector.ts`; saf kurallar
> `soundRules.ts`, testler `tests/soundRules.test.ts`) manifestlerin `sounds` / `groups` / `globalRules` / `layers` /
> `tempoVariants` / `meowBudget` bloklarını uygular. Olay eşlemesi `web/overlay/src/soundCues.ts`, cephe `audio.ts`
> (`ctx.audio`), sentez yedeği `audioSynth.ts`, kilit düğmesi `audioUnlock.ts`. Uygulanan / planlanan: §9.

## 1. İlke

- **Ses bilgi taşır, süs değildir.** Yayını sesi kapalı izleyen çoktur; ses açık olanı ise 2 saatlik yayında
  yormamalıdır. Kural: *her ses bir olayın karşılığı, ama her olay ses almaz.*
- **Üç katman:** yatak (müzik + ambiyans, sürekli, kısık) → olay sesleri (kısa, belirgin) → büyük kutlamalar
  (seyrek, müziği kısar).
- **Tek dünya, tek tonalite:** ortak efektler Sol majör motifinde (G–B–D–G); Meydan zurnasının karar sesi de Sol.
  Böylece hediye çanı halayın üstünde "falso" vermez.
- **Kumar çağrışımı yok** (proje kuralı): jeton/slot/kasa sesi kullanılmaz; Kenney "Casino" paketi bilerek alınmadı.
- **Yayıncı taklidi yok** (TikTok uyumu): insan konuşması, "teşekkürler" gibi sözlü ses yok. Canavar sesleri insan
  sesinden türetilse bile kelime içermez ve perdesi kaydırılmıştır.

## 2. Köşeler

### Meydan (halay)
- **Müzik:** özgün davul-zurna halay döngüleri — `halay/music/`:
  | anahtar | dosya | tempo | ne zaman |
  |---|---|---|---|
  | `music_agir` | `meydan-agir.ogg` (60 sn) | 96 BPM, 4/4 ağır halay | beğeni hızı düşük (< 0,7) / köşe açılışı |
  | `music_normal` | `meydan-normal.ogg` (48 sn) | 120 BPM, 2/4 | varsayılan |
  | `music_coskulu` | `meydan-coskulu.ogg` (51,2 sn) | 150 BPM, 2/4, süslemeli | beğeni hızı yüksek (> 1,35) |
- Çalgılar: zurna (kamış osilatörü + formant + vibrato, çarpma/tril süslemeleri), dem zurnası (karar sesinde
  sürekli), davul (sentez düm/tek + gerçek davul kaydından vuruş katmanı, CC0), def zilleri.
- Ezgi Hüseyni dizisinde, 4 ölçülük cümleler, 16 ölçülük bölümler; üç tempo aynı ezgiyi paylaşır → geçişte kimlik
  korunur.
- **Tempo değişimi:** `rate()` ile perde kaydırmak yerine **dosya değiştir** (ölçü başında 1,5 sn çapraz geçiş,
  histerezis ±0,1, en az 15 sn kalış). `rate` ince ayarı **kapalı** (`maxRateNudge: 0`): zurna hiç perde kaydırmaz.
  Sinyal: sunucunun `scene.tempo` değeri (beğeni hızı × figür temposu; 0,7 / 1,35 eşikleri bu ölçektedir).
- Efekt ağırlığı: hediye/hedef/havai fişek (kutlama köşesi).

### Kedi Sokağı
- **Halay yok.** Yatak = `ambience` (kuşlar, uzak mahalle, hafif rüzgâr; −32 LUFS, **her zaman çalar**) +
  `music` (sakin akustik: naylon telli arpej, kalimba, yumuşak bas; −27 LUFS) + isteğe bağlı `ambience_breeze`.
- Ses Yönetmeni üç katmanı ayrı çalar (`layers`: ambiyans + müzik + esinti ×0,8); `music.loop` = `kedi-bed-karisik.ogg`
  yalnızca eski düz manifest okuyucusu için duruyor.
- **Kedi sesleri (29 dosya):** 12 yetişkin miyav (3'ü perde kaydırılmış "farklı boy" kedi), 6 yavru miyav,
  4 trill/mırıl, 3 mırlama, 2 "fısss"; eşya: 4 tasma çanı, 4 mama çıtırtısı, 3 oyuncak/yumak, 3 "pıt".

### Canavar Yuvası
- **Müzik:** `music/canavar-yuvasi.ogg` — zıp zıp marimba + pizzicato "um-pa" (120 BPM, Do majör, −25 LUFS).
- **Vokal seti** (CC0 insan/hayvan seslerinden yavaşlatılıp kalınlaştırılmış, kelime yok): kıkırdama ×4,
  hapur-hupur (çiğneme/ısırma) ×5, geğirme ×2, mutlu kükreme ×3, esneme ×2, hapşırma ×2; özel: `hatch`
  (yumurta çatlaması), `grow` (aşama atladı).

## 3. Seviyeler (miks)

Tüm dosyalar kategori hedefine **normalize** edilir (BS.1770 LUFS; gerçek tepe ≤ −1 dBTP); oyunda ek kazanç `gain`.

| Kategori | Hedef | Örnek |
|---|---|---|
| Müzik yatağı | −23 (Meydan) / −25 (Canavar) / −27 LUFS (Kedi) | halay döngüleri |
| Ambiyans | −32 / −36 LUFS | sokak, esinti |
| UI / küçük bildirim | −22 … −26 LUFS | toast, join, kombo, tık |
| Bildirim | −18 … −19 LUFS | takip, paylaşım, duyuru, oylama, düello |
| Kutlama | −20 (hediye 1) → −15 (hediye 5, seviye) | hediye, hedef, seviye |
| Kedi vokal / eşya | −21 … −25 LUFS | miyav, mırlama, çan |
| Canavar vokal | −18 … −21 LUFS | kükreme, kıkırdama |

Yayın tarafı (OBS) hedefi ≈ −16 LUFS toplam: yataklar bilerek ~7–10 dB aşağıda ki efektler maskelemeden duyulsun.
OBS'de tarayıcı kaynağına limiter (−1 dBTP) koyun; `musicVolume`/`sfxVolume` panel ayarları bunun üstüne çarpar.

## 4. Olay → ses tablosu

| Olay | Anahtar (`common/` aksi yazmadıkça) | Not |
|---|---|---|
| Yeni bildirim balonu | `toast` | 3 varyant |
| İzleyici katıldı | `join` | en kısık; çoğu bütçeye takılır (kasıtlı) |
| Takip | `follow` | paylaşımdan **ayrı** (yayıncı kulakla ayırt etsin) |
| Paylaşım | `share` | |
| Hediye kademe 1–5 | `gift1` … `gift5` | kademe yükseldikçe uzun/zengin; 4–5 müziği kısar |
| Kombo | `combo` | Phase 2: her adımda +1 yarım ses (en çok +7) |
| Beğeni hedefi | `goal` | |
| Kalp yağmuru başladı | `rain` | |
| Duyuru / rol değişimi | `announce` | "ding-dong" hoparlör |
| Mahalle seviye atladı | `levelup` | en büyük kutlama; `goal`'dan farklı (I–IV–V–I cümlesi) |
| Oylama başladı | `vote_start` | |
| Geri sayım (son 10 sn) | `vote_tick`; son 3 sn `vote_tick_final` | |
| Oylama sonucu | `vote_result` | |
| Düello başladı / bitti | `duel_start` (tek zil) / `duel_end` (çift zil) | |
| Köşe geçişi | `whoosh` + harita yürüyüşünde `footstep` (5 varyant) | |
| Mola açık / kapalı | `pause_on` / `pause_off` | |
| Bağlantı geri geldi | `reconnect` | yalnız kopma > 5 sn ise |
| Havai fişek | `firework` | 3 varyant |
| Kedi miyavı | `kedi/miyav`, `miyav_yavru`, `trill` | ortak bütçe (§5) |
| Kedi sevildi / uyuyor | `kedi/purr` | |
| Kedi oyun kavgası | `kedi/hiss` | çok nadir |
| Mama / tasma / oyuncak / süs | `kedi/crunch` / `bell` / `play` / `pop` | |
| Canavar mama yedi (beğeni) | `canavar/munch` | |
| Sevgi hediyesi, oyuncak | `canavar/giggle` | |
| Büyük hediye / aşama | `canavar/roar`, `grow`, `hatch` | |
| Ziyafet sonrası | `canavar/burp` | dakikada ≤ 2 |
| Uzun süre mama yok | `canavar/yawn` | |

**Neden ayrı / neden ortak:** takip ve paylaşım ayrı (farklı değer; yayıncı geri bildirimi). Katılım kendi en kısık
sesine sahip çünkü en sık olaydır; toast ile paylaşsaydı bildirim sesi anlamsızlaşırdı. Hediye 1–5 aynı motifin
büyüyen hâlleri (izleyici "büyüklüğü" kulaktan öğrenir). Hedef / seviye / oylama sonucu üç farklı kutlama — hepsine
aynı fanfar çalınırsa hiçbiri özel olmaz. Geri sayım tıkı tek, sadece son 3 sn belirginleşir.

## 5. Bıktırmama kuralları (Phase 2 ses yönetmeni)

Manifest `sounds.<anahtar>` alanları: `variants`, `gain`, `minIntervalMs`, `maxPerMinute`, `pitchJitter`,
`priority` (0–100), `duckMusic` (dB), `group`, `durationMs`.

1. **Anahtar başına:** `minIntervalMs` dolmadan aynı anahtar çalmaz; kayan 60 sn'de `maxPerMinute` aşılmaz.
2. **Aynı dosya art arda asla:** varyantlar karıştırılmış sırayla döner (son çalınan hariç rastgele).
3. **Perde:** her çalışta ±`pitchJitter` yarım ses. **Kediye sabit perde:** her kedi ilk görünüşünde −2…+2 yarım
   ses alır (yavrular +), tüm miyavları bu perdeyle + jitter.
4. **Kedi miyav bütçesi (grup `kedi-vokal`):** tüm kediler için ORTAK; iki kedi sesi arası
   `lerp(6000, 3000, aktiflik)` ms (±%15) → sakin sokakta ~6 sn'de bir, kalabalıkta ~3 sn'de bir; tavan **16/dk**.
   Daha çok kedi = daha çok *istek*, ama çalınan sayı tavana takılır. Bütçeye takılan miyav **kuyruğa alınmaz**,
   düşer (geç gelen miyav yanlış kediye ait gibi görünür).
5. **Canavar vokal grubu:** iki vokal arası ≥ 1,5 sn, ≤ 20/dk; `burp`/`sneeze`/`yawn` dakikada 1–2.
6. **Bildirim grubu** (toast/join/follow/share): aralarında ≥ 600 ms, ≤ 20/dk.
7. **Eşzamanlı ses tavanı:** en çok 4 efekt sesi; saniyede en çok 3 yeni efekt. Dolunca `priority < 80` olan yeni
   ses düşer; ≥ 80 (hediye 4–5, hedef, seviye, oylama sonucu, düello) en düşük öncelikli çalanı keser.
8. **Müzik kısma (ducking):** `duckMusic` > 0 olan ses çalarken müzik + ambiyans o kadar dB kısılır
   (atak 80 ms, bırakma 400 ms). Duyuru 6 dB, hediye 5 9 dB, seviye 9 dB.
9. **Ambiyans hep çalar** (Kedi Sokağı); müzik kapatılsa bile sokak sessiz kalmaz.
10. **Fırtına modu** (≥ 50 olay/sn, `npm run storm`): yukarıdaki tavanlar zaten sınırlar; ek olarak `priority < 30`
    tamamen susturulabilir.

Önizlemede ölçülen değerler (60 sn, tipik yoğunluk; `assets/audio/_preview/olcum.json → preview`) — bkz. §8.

## 6. Ses nasıl değiştirilir

1. **Dosyayı doğrudan değiştirmek:** aynı ada yeni `.ogg` koyun (48 kHz önerilir). Lisansını `LICENSES.md`'ye
   elle ekleyin — ama bir sonraki `npm run audio:build` dosyayı yeniden üretip üzerine yazar.
2. **Kalıcı yol (önerilen):** `tools/audio/catalog.ts`'de ilgili `SoundSpec`'in `files` tarifini değiştirin:
   - Freesound CC0: önce `tools/audio/sources.ts → FREESOUND` listesine ekleyin (kimlik, kullanıcı adı, kullanıcı
     kimliği, başlık). Derleme, sayfadaki lisans bağlantısını kontrol eder; CC0 değilse durur.
   - Kenney: `kn('<paket>', '<dosya adı>')`.
   - Sentez: `tools/audio/synth/*.ts`.
   Sonra `npm run audio:build` → dosyalar, manifestler, LICENSES.md, ölçüm ve önizlemeler yenilenir.
   `--only kedi` ile tek konsept; `--no-preview` ile önizlemesiz.
3. **Lisans kuralı:** yalnızca CC0 / kamu malı / Kenney / Pixabay İçerik Lisansı / CC-BY (atıf metniyle).
   NC, ND, SA, "kişisel kullanım", YouTube kopyası **yasak**. Pixabay müziğinde Content ID riski var (yükleyiciler
   kaydettirebiliyor) — mümkünse kullanmayın, kullanırsanız LICENSES.md'ye not düşün.
4. Kaynak önbelleği `tools/audio/.cache/` (yeniden indirilebilir, depoya konmaz). ffmpeg ikilisi eksikse:
   `node node_modules/ffmpeg-static/install.js` (npm'in `allowScripts` engeli kurulum betiğini çalıştırmıyor).

## 7. Neden bu müzikler özgün? (lisans gerekçesi)

Ticari kullanıma açık, doğrulanabilir lisanslı **gerçek davul-zurna kaydı bulunamadı**: Freesound'da CC0 zurna/halay
yok, Wikimedia Commons'ta yok, archive.org'daki 78'lik plak kayıtlarının kayıt tarihi ve hak durumu doğrulanamıyor
(belirsiz = ret). Bu yüzden müzik projenin kendi bestesi ve sentezidir: Content ID riski sıfır, CC0 olarak bizimdir.
Geleneksel bir türkünün notalarını ezbere/yaklaşık yazmak yerine **halay deyiminde özgün ezgi** seçildi: yanlış
hatırlanmış bir "ünlü türkü" hem müzikal olarak kötü olur hem de TRT repertuvarındaki derleme/notaya alma
düzenlemelerine yaklaşma riski taşır. Gerçek bir davul-zurna ekibi kaydı (kendi kaydınız) eklenirse
`halay/music/` dosyaları değiştirilir, başka hiçbir şey değişmez.

## 8. Ölçüm ve önizleme

- `assets/audio/_preview/meydan.ogg`, `kedi.ogg`, `canavar.ogg` — 60 sn, tipik olay yoğunluğu, §5 kurallarıyla
  simüle edilmiş miks (`tools/audio/preview.ts`).
- `assets/audio/_preview/olcum.json` — dosya başına süre, LUFS (iç ölçüm + ffmpeg ebur128), gerçek tepe (kodlama
  sonrası), döngü dikiş oranı, boyut; köşe başına istenen/çalınan olay sayıları.
- Dikiş oranı = |son örnek − ilk örnek| / kaydın örnek-arası farklarının 99. yüzdeliği; ≤ 1 → döngü noktası sinyalin sıradan bir adımından büyük değil (tık yok). Sentez döngüler
  periyodik üretilir (kuyruk başa sarılır, süzgeç/yankı iki tur), kayıt döngüleri 4 sn eşit-güç çapraz geçişlidir.

## 9. Uygulama (Phase 2) — ne yapıldı, ne planlı

**Uygulandı**
- Manifest yükleme: `common` bir kez + etkin köşe; köşe anahtarı ortak anahtarı ezer; `../common/…` yolları çözülür;
  eski düz `music.loop` / `sfx` manifesti de okunur (yeni köşeler için geçiş kolaylığı).
- §5.1–5.8 kuralları: anahtar (`minIntervalMs`, `maxPerMinute`), grup (`groups` + kedi `meowBudget`: aktifliğe göre
  6 → 3 sn, ±%15, ≤ 16/dk), genel (`maxVoices` 4, `maxSfxPerSecond` 3), öncelik ≥ 80 = grup/saniye tavanını aşar ve dolu
  havuzda en düşüğü keser (yine de aynı anahtarın `minIntervalMs`'i geçerli: iki özdeş fanfar üst üste binmez),
  fırtına (≥ 50 istek/sn → öncelik < 30 susar). Düşen ses kuyruğa alınmaz.
- Varyant dönüşü (son çalınan hariç rastgele). Perde: `pitchJitter` yarım ses; tonal kategorilerde (ui/notify/celebrate)
  en çok ±0,3. `gift1`/`gift2` jitter 0 (Sol majör motif). Kombo: aynı kişide 3 sn içinde her adım +1 yarım ses (≤ +7).
- Kısma: `duckMusic` dB, atak 80 / bırakma 400 ms, çakışmada en derini (toplanmaz); müzik + ambiyans birlikte.
- Katmanlar: köşe değişiminde eski yatak 1,2 sn söner, yenisi 1,5 sn belirir (sin eğrili eşit-güç). Geçişte perde
  kapanırken `whoosh`, harita yürüyüşünde ayak izi başına `footstep` (≥ 340 ms; yürüyüş sallanmasıyla aynı adım).
- Meydan: köşe ağır halayla açılır; bant değişince **bir sonraki ölçü başında** 1,5 sn çapraz geçiş, yeni döngü eski
  döngüdeki ilerleme oranından (ölçüye yuvarlanmış) başlar → ezgi kesilmez. Müzik dosyası yoksa eski sentez davul.
- Ayarlar: panel `musicVolume` / `sfxVolume` / `muted` (+ ileride opsiyonel `masterVolume` okunur). Müzik 0 iken Kedi
  ambiyansı `min(0,3, sfx)` seviyesinde sürer (§5.9).
- Autoplay: OBS'de (`window.obsstudio` / UA) hiçbir şey gösterilmez; normal tarayıcıda bağlam kilitliyse sağ altta
  "🔊 sesi aç". Kilitliyken efektler çalınmaz (kilit açılınca birikmiş ses patlaması olmasın).
- Sentez yedeği: dosya yüklenemezse (veya manifest yoksa) ortak/kedi/canavar sentezi; hepsi Howler bağlamını paylaşır.
- Kedi: `miyav` (yetişkin; %25 `trill` selam), perde ≥ 1,3 → `miyav_yavru`; kedi başına sabit perde ±2 yarım ses;
  mama → `crunch`, K3 → `bell`, karşılaşma → `hiss` + pati `pop`(×0,7), süs/ev/park → `pop`, sevilme/tokluk → `purr`.
- Canavar: uyanma/sarılma/özledim/oyuncak → `giggle`, beğeni lokması → `munch` (alt bütçe ≤ 8/dk, ≥ 3,5 sn),
  meyve → `munch` + 1,6 sn sonra `burp`, uyku → `yawn`, paylaşım → `sneeze`, ziyafet/özellik → `roar`,
  aşama 1 → `hatch`, aşama 2+ → `roar` + 1,1 sn sonra `grow`; canavar oylaması → `vote_start` / `vote_result`.
- Ölçüm: `?debug=1` → `__overlay.audio()` ve `__overlay.audioCapture.start()/stop()` (webm).

**Ortak olay eşlemesi** (`soundCues.ts`): gift → `gift1…5`, ribbon (takip) → `follow`, share → `share`,
member → `toast`, goal → `goal`, combo → `combo`, voteStart / voteResult, duel başladı (durum) / duelEnd, announce →
`announce`, mahalleLevel → `levelup` (aynı metinli duyuru tekrar çalmaz), sahneye yeni karakter → `join`, kalp yağmuru
→ `rain`, mola → `pause_on/off`, son 10 sn → `vote_tick` (son 3 sn `vote_tick_final`), kopma > 5 sn → `reconnect`.

**Planlı / yapılmadı**
- Kedi başına perde şu an sahnedeki `pitch` çarpanından türetiliyor (manifestteki `perCatPitch` aralığına sıkıştırılır).
- Boşta (olay yokken) kendiliğinden miyav yok: tüm kedi sesleri ekranda görünen bir olaya bağlı.
- `toast` yalnız YouTube üyeliğinde; konsept içi küçük HUD mesajlarına bağlanmadı.

**Ölçüm (Playwright, mock tipik aktivite, köşe başına 120 sn)** — §10.

## 10. Ölçüm (Phase 2, overlay içinde gerçek yönetmen)

Playwright + headless Chrome, `HALAY_MOCK=1`, mock otomatik aktivite (`config/app.json → mock.rates`: 0,6 katılım/sn,
4 beğeni/sn, ~3,6 hediye/dk, takip/paylaşım ~2/dk) + 20. sn'de bir K3 hediye, 45. sn'de takip, 60–90. sn beğeni patlaması.
Köşe başına 120 sn; sayılar **çalınan / dk** (`__overlay.audio()` toplamlarından). İkinci tur (ayarlamalardan sonra):

| Grup | Meydan | Kedi Sokağı | Canavar Yuvası | Hedef |
|---|---|---|---|---|
| bildirim (join/follow/share/toast) | 10,5 | 11,5 | 8,5 | ≤ 20 |
| hediye + havai fişek | 5 | 3,5 | 1,5 | — |
| kombo | 5 | 2 | 0,5 | — |
| duyuru | 2,5 | 0 | 4 | — |
| kedi-vokal (miyav/trill/yavru/mırlama/fısss) | — | 14,5 | — | ≤ 16, ~1 / 3–6 sn |
| crunch (mama) | — | 7,5 | — | ≤ 8 |
| pop (pati/süs) | — | 19 → **≤ 10** (ayar sonrası) | — | — |
| canavar-vokal (munch dahil) | — | — | 10,5 (munch 8) | ≤ 20; munch ≤ 8 |

- İlk turda kedi `crunch` 12/dk (111 düşen istek) ve canavar `munch` 10/dk idi → crunch ≤ 8/dk (≥ 2 sn), munch ≤ 8/dk
  (≥ 3,5 sn), kedi `pop` ≤ 10/dk (≥ 2 sn); Meydan bant değişimi en az 15 sn kalış (8 sn'de 30 sn içinde 3 değişim görüldü).
- Meydan tempo: açılış `music_agir` → beğeni patlamasıyla `music_coskulu` (ölçü başında), sonra sabit.
- Düşenlerin çoğu `key-interval` / `key-minute` (aynı anahtarın tekrarı) — kasıtlı.
- Kayıtlar (webm, MediaRecorder) ölçüm betiğiyle alınır: `__overlay.audioCapture.start()` / `stop()`.
