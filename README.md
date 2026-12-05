# Live Neighborhood

Interactive game overlay for **TikTok LIVE** (and YouTube Live). Viewers control what happens on screen with **likes, comments,
follows, shares and gifts**, and every character carries the viewer's nickname. The game is a single persistent neighborhood
("Canlı Mahalle") with nine **corners**. Viewers vote on which corner to visit next, and community likes collected over every
stream grow the neighborhood level by level.

No camera or microphone is needed and it runs on modest hardware (integrated graphics, 720p / 30 fps). The on-screen language is Turkish.

<p align="center">
  <img src="docs/images/square.jpg" width="200" alt="Square (halay)">
  <img src="docs/images/cat-street.jpg" width="200" alt="Cat Street">
  <img src="docs/images/monster-den.jpg" width="200" alt="Monster Den">
</p>
<p align="center">
  <img src="docs/images/street-match.jpg" width="200" alt="Street Match">
  <img src="docs/images/pigeon-loft.jpg" width="200" alt="Pigeon Loft">
  <img src="docs/images/new-year-sky.jpg" width="200" alt="New Year Sky">
</p>
<p align="center">
  <img src="docs/images/garden.jpg" width="200" alt="Neighborhood Garden">
  <img src="docs/images/frog-choir.jpg" width="200" alt="Frog Choir">
  <img src="docs/images/bakery.jpg" width="200" alt="Simit Bakery">
</p>

## Corners
| Corner | id | What viewers do |
|---|---|---|
| Square | `halay` | Join a wedding halay circle; likes speed up the dance, top supporter leads the line |
| Cat Street | `kedi` | Every viewer gets a street cat that keeps its breed, collar and fullness between streams |
| Monster Den | `canavar` | Feed one shared, persistent monster through 7 evolution stages; chat votes pick its traits |
| Street Match | `mac` | Two teams push the ball with their like rate; penalties, corners and a persistent league table |
| Pigeon Loft | `guvercin` | Each viewer's pigeon flies in flock formations (circle, V, heart) driven by likes |
| New Year Sky | `yilbasi` | Likes speed up the clock to a midnight fireworks finale (seasonal, December–January) |
| Neighborhood Garden | `bostan` | Personal garden beds grow from seed to harvest; harvests fill a shared basket counter |
| Frog Choir | `kurbaga` | Every viewer's frog sings in a pentatonic choir whose tempo follows the like rate |
| Simit Bakery | `simitci` | Likes knead and bake trays; the menu grows from simit to poğaça, açma, pide and tea |

## Features
- **Likes are the main engine:** community like bar and goals, heart rain, personal energy, like duels
- **Fixed gift effects:** each gift tier has a known effect that is always written on screen. There are no wheels, loot boxes or random rewards
- **Persistent world:** neighborhood level, corner decorations and each viewer's character are stored in SQLite between streams
- **Corner voting** on a neighborhood map, with a rotation interval that can be changed live from the panel
- **Operator panel** and a token-protected **mobile panel** to run the stream from a phone
- **Command Center:** revenue and gifts per corner, vote shares and demand by hour
- **Automatic highlight clips:** big gifts and like spikes are saved from the OBS Replay Buffer, converted to 9:16 with game audio only
  (no microphone) and dropped into an inbox folder for a companion video tool
- **Sound director:** licensed (CC0 / CC-BY) and original music and effects with rate limits so sounds never get annoying
- **Plugin architecture:** a new corner is a folder under `src/concepts/<id>/`, no core changes needed
- **TikTok compliance:** no gift begging, no gambling mechanics, free chat text is never shown, auto start of the stream is off by default

## Tech stack
| Layer | Technologies |
|---|---|
| Server | Node.js 24, TypeScript (strict), Fastify, WebSocket (ws), better-sqlite3 |
| Overlay | PixiJS v8, pixi-filters, GSAP, Howler.js |
| Panel | Preact, @preact/signals, Tailwind CSS v4, uPlot, Lucide icons |
| Platforms | tiktok-live-connector, YouTube Data API v3, OBS WebSocket |
| Tooling | esbuild, Vitest, Biome, Playwright (headless Chrome tests), ffmpeg |

## Project structure
```
src/
  core/          game loop, likes, votes, neighborhood, persistence (SQLite)
  adapters/      TikTok, YouTube and mock event sources
  concepts/<id>/ one folder per corner (game logic + render/ scene)
  clips/         highlight clips (OBS Replay Buffer -> ffmpeg -> inbox)
  remote/        mobile panel, stream schedule, OBS control
web/
  overlay/       the screen that goes on stream (PixiJS)
  panel/         operator panel and Command Center (Preact)
config/          all tunable values (*.json)
assets/audio/    music and sound effects with LICENSES.md
tests/           unit, integration and headless Chrome tests
docs/            setup guide, architecture, compliance notes
```

## Getting started
```bash
npm install
npm run dev          # mock mode: fake viewers, no live stream needed
```
Open the panel at http://localhost:3000/panel and the overlay at http://localhost:3000/overlay?layout=vertical.

For a real stream, copy `.env.example` to `.env`, set `TIKTOK_USERNAME`, and run `npm run start`.
Add the overlay URL to OBS (or TikTok Live Studio) as a **browser source** (720×1280).
The full setup guide is in Turkish: [`docs/kurulum-ve-kullanim.md`](docs/kurulum-ve-kullanim.md).

```bash
npm test             # unit + integration + headless Chrome tests
npm run typecheck
npm run lint
```

---

# Canlı Mahalle

**TikTok LIVE** (ve YouTube) için etkileşimli canlı yayın oyunu. İzleyiciler **beğeni, yorum, takip, paylaşım ve hediye** ile ekranda
olanları yönetir, her karakterin üstünde izleyicinin adı yazar. Oyun tek ve kalıcı bir mahalledir; dokuz **köşesi** vardır. İzleyiciler
sıradaki köşeyi oylar, bütün yayınlarda toplanan beğeniler mahalleyi seviye seviye büyütür.

Kamera ve mikrofon gerekmez. Entegre ekran kartlı bilgisayarlarda da 720p / 30 fps çalışır.

## Köşeler
- **Meydan (halay):** düğün halayı; beğeniler halayı hızlandırır
- **Kedi Sokağı:** her izleyicinin kalıcı bir sokak kedisi olur
- **Canavar Yuvası:** mahallenin tek ve ortak canavarı 7 aşamada büyür, özelliklerini sohbet oylaması seçer
- **Sokak Maçı:** iki takım beğeni hızıyla topu iter; penaltı, korner, kalıcı lig tablosu
- **Güvercinlik:** güvercin sürüsü beğenilerle gökyüzünde şekiller çizer
- **Yılbaşı Gökyüzü:** beğeniler saati hızlandırır, gece yarısı havai fişek şovu (Aralık–Ocak)
- **Mahalle Bostanı:** kişisel tarhlar tohumdan hasada büyür
- **Kurbağa Korosu:** kurbağalar beğeni temposuyla koro hâlinde şarkı söyler
- **Simitçi Fırını:** beğeniler simit pişirir; menü poğaça, açma, pide ve çayla genişler

## Özellikler
- Beğeni çubuğu ve hedefler, kalp yağmuru, beğeni düellosu
- Hediye etkileri sabittir ve ekranda yazar; çark, kasa ya da rastgele ödül yoktur
- Mahalle seviyesi, köşe süsleri ve izleyici karakterleri yayınlar arasında saklanır
- Harita üzerinde köşe oylaması; köşe süresi yayın sırasında panelden değiştirilebilir
- Operatör paneli, telefondan yönetim paneli ve Komuta Merkezi (köşe başına hediye, oy oranları, saatlik talep)
- Büyük anlardan otomatik klip: yalnızca oyun sesiyle 9:16 video, yardımcı video uygulamasının gelen kutusuna bırakılır
- Lisanslı ve özgün müzik/efektler, sinir bozmayacak şekilde sınırlandırılmış
- Yeni köşe eklemek için çekirdeğe dokunmak gerekmez
- TikTok kurallarına uyum: hediye isteme, kumar mekaniği ve serbest sohbet metni yok

## Çalıştırma
`npm install` ve ardından `npm run dev` ile sahte izleyicilerle deneme modunda açılır. Panel: http://localhost:3000/panel.
Gerçek yayın için `.env.example` dosyasını `.env` olarak kopyalayıp `TIKTOK_USERNAME` değerini yazın ve `npm run start` çalıştırın.
Ayrıntılı kurulum (OBS, otomatik klipler, telefon paneli, ayarlar): [`docs/kurulum-ve-kullanim.md`](docs/kurulum-ve-kullanim.md).
