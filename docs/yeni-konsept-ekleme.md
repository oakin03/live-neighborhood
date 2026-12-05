# Yeni konsept ekleme rehberi

> **Not:** Oyun tek bir **Mahalle**dir; her konsept mahallenin bir **köşesi**dir. Kararlaştırılanlar: **halay** ("Meydan"),
> **kedi** ("Kedi Sokağı"), **canavar** ("Canavar Yuvası" — ortak kalıcı durum + sohbet oylaması), **mac** ("Sokak Maçı" —
> takımlar, `onChat` → `true` ile katılım, `suppressCoreDuel`), **guvercin** ("Güvercinlik"), **yilbasi** ("Yılbaşı Gökyüzü" — `seasonal`),
> **bostan** ("Mahalle Bostanı"), **kurbaga** ("Kurbağa Korosu"), **simitci** ("Simitçi Fırını"). Sahne ortası doluysa köşeyi
> `web/overlay/src/layout.ts → ANNOUNCE_LOW_CONCEPTS`'e ekleyin (duyuru bandı alta iner). Bu rehber ileride yeni bir köşeye karar verildiğinde kullanılmak içindir.
> Karar verilmeden `src/concepts/` altına yeni klasör eklemeyin: klasör eklendiği anda konsept keşfedilir.

Konseptler eklentidir: **çekirdeğe (`src/core`) dokunulmaz**, hiçbir merkezi listeyi düzenlemek gerekmez.

```
src/concepts/<id>/
├─ index.ts            # ZORUNLU: export default ConceptModule (sunucu tarafı)
├─ <Ad>Concept.ts      # Concept arayüzünü uygulayan sınıf
├─ <id>.json           # (öneri) metinler, rol adları, süreler — kod içine sabit gömmeyin
├─ shared.ts           # (öneri) sunucu ↔ sahne ortak SceneState tipi
└─ render/
   └─ index.ts         # (opsiyonel) export default SceneFactory (tarayıcı/PixiJS sahnesi)
assets/sprites/<id>/frames/*.png   → npm run atlas-pack -- <id> → atlas.png + atlas.json
assets/audio/<id>/manifest.json    # { "sounds": {…}, "layers": {…}, "groups": {…} } — bkz. §4b
```

## Nasıl bulunuyor?

1. **Sunucu:** `src/concepts/registry.ts → discoverConcepts()` başlangıçta `src/concepts/*/index.ts` dosyalarını içe aktarır.
   `_` veya `.` ile başlayan klasörler atlanır (taslaklar için `_horon/` kullanabilirsiniz). Default export
   `{ id, displayName, create }` değilse uyarı verilir ve atlanır; klasör adı `id` ile aynı olmalı.
2. **Overlay:** `npm run build:web` (`tools/build-web.ts`) `src/concepts/*/render/index.ts` dosyalarını bulur ve
   `web/overlay/.generated/scenes.ts` dosyasını üretir (elle düzenlemeyin). Sahnesi olmayan konsept için overlay
   yedek `GenericScene`'i (renkli dikdörtgen + nick) kullanır — yani sunucu tarafını sahneden önce geliştirebilirsiniz.
3. **Açma:** `config/concepts.json → enabled` listesine `id` eklenir, `weights` ile oylama ağırlığı verilir; mahalle haritasında
   yeri için `config/mahalle.json → corners.<id>` eklenir (aşağıda). Klasör eksik/bozuksa sunucu düşmez: uyarı verip atlar.
   Mevsimsel konsept: `seasonal: { "<id>": { "from": "03-01", "to": "03-30" } }` (`MM-DD` veya `YYYY-MM-DD`).
   Konsepte özel ayar ezmeleri: `options: { "<id>": { ... } }` → `ctx.options`.

En az **2 konsept** açık olunca oylama (VoteScheduler) kendiliğinden etkinleşir; tek konseptte kapalı kalır.

## Adım adım

### 1. Sunucu modülü — `src/concepts/ornek/index.ts`

```ts
import type { ConceptModule } from '../Concept.js';
import { OrnekConcept } from './OrnekConcept.js';

const ornek: ConceptModule = { id: 'ornek', displayName: 'Örnek', cornerName: 'Örnek Çıkmazı', create: () => new OrnekConcept() };
export default ornek;
```

### 2. Concept sınıfı — `src/concepts/ornek/OrnekConcept.ts`

Arayüz: `src/concepts/Concept.ts`. Oyuncu/puan/rütbe/lider **çekirdekte** tutulur; konsept sadece görünümü ve
rollerin sahnedeki karşılığını yönetir. Her hediyenin etkisi **sabit ve önceden bilinir** olmalı (rastgele ödül yok)
ve `giftLegend` ile ekranda yazılmalıdır.

```ts
import type { Concept, ConceptContext, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';

export interface OrnekSceneState {
  tempo: number;
  stars: string[]; // K1 gönderenlerin anahtarları
}

export class OrnekConcept implements Concept {
  readonly id = 'ornek';
  displayName = 'Örnek';
  cornerName = 'Örnek Çıkmazı'; // mahalledeki köşe adı (oylamada da yazılabilir)
  joinKeywords = ['ornek', 'örnek']; // küçük harf; çıplak rakam kullanmayın (oylamada rakamlar oydur)
  roles: RoleDef[] = [{ id: 'bas', name: 'Örnek Başı', description: 'Son 10 dk en yüksek puan', single: true }];
  leadRoleName = 'Örnek Başı';
  rankNames: Record<string, string> = { lider: 'Örnek Ağası' }; // config/economy.json → ranks[].id
  ctaTexts = ['❤️ {kalan} beğeni kaldı!', '💬 "ornek" yaz, katıl!'];
  giftLegend = ['K1 yıldız', 'K2 öne çık', 'K3 rol', 'K4 sahne olayı', 'K5 lider (10 dk)'];

  private ctx!: ConceptContext;
  private tempo = 1;
  private readonly stars = new Map<string, number>();

  async setup(ctx: ConceptContext): Promise<void> {
    this.ctx = ctx; // asset/sahne hazırlığı burada; hata fırlatırsa önceki konsepte dönülür
  }
  onJoin(p: Player): void {
    // kalıcı oyuncu verisi (yayınlar arası): senkron okunur, toplu yazılır
    const d = this.ctx.store.getPlayer<{ gelis: number }>(p.key) ?? { gelis: 0 };
    this.ctx.store.setPlayer(p.key, { gelis: d.gelis + 1 });
  }
  onLikeBurst(_total: number, rate: number): void {
    this.tempo = Math.min(2, 0.8 + rate * 0.01);
  }
  onLikeGoal(goalIndex: number): void {
    this.ctx.effect({ name: 'goal', data: { goalIndex } });
    this.ctx.announce(`Hedef ${goalIndex + 1} tamam!`);
  }
  onGift(p: Player, tier: number, _units: number): void {
    if (tier === 1) this.stars.set(p.key, this.ctx.now() + 8000);
    if (tier === 5) this.ctx.lockLead(p.key, 10 * 60_000);
    this.ctx.effect({ name: tier >= 4 ? 'fireworks' : 'confetti', k: p.key, n: p.nick, tier });
  }
  onGiftCombo(p: Player, tier: number, repeat: number): void {
    this.ctx.effect({ name: 'combo', k: p.key, n: p.nick, tier, data: { repeat } }); // puansız, görsel
  }
  onFollow(p: Player): void {
    this.ctx.effect({ name: 'ribbon', k: p.key, n: p.nick });
  }
  onShare(p: Player): void {
    this.ctx.effect({ name: 'share', k: p.key, n: p.nick });
  }
  tick(_dtMs: number): SceneState {
    const now = this.ctx.now();
    for (const [k, until] of this.stars) if (until <= now) this.stars.delete(k);
    const s: OrnekSceneState = { tempo: this.tempo, stars: [...this.stars.keys()] };
    return s as unknown as SceneState; // snapshot.scene olarak overlay'e gider (10 Hz) — küçük tutun
  }
  async teardown(): Promise<void> {
    this.stars.clear();
  }
}
```

Önemli noktalar:
- `tick()` sunucuda 20 Hz çağrılır, dönen nesne her snapshot'ta JSON'a çevrilir: oyuncu listesini tekrar koymayın
  (`snapshot.stage` zaten var), sadece konsepte özel küçük durum.
- Oylama sırasında rakam yorumları oy olarak tüketilir; sadece rakamdan oluşan yorum (aralık dışı olsa bile) asla katılım
  komutu olmaz. Bu yüzden `joinKeywords` içine çıplak rakam koymayın. Köşe adı ve konsept adı oylamada aday adı olarak da
  kabul edilir (aksan duyarsız: "kedi sokagi" = "Kedi Sokağı").
- Düello takım komutları (`a`/`b`) ve oy komutları çekirdekte; konsept ayrıca işlemez.
- Metinleri `<id>.json` içinde tutun (bkz. `src/concepts/halay/halay.json`), `ctx.options` ile `config/concepts.json`'dan ezilebilir.

### 2b. Kalıcı veri — `ctx.store` (ConceptStore)

Konsepte özel, **yayınlar arası** kalan veri (ör. izleyicinin kedisinin cinsi, sokakta açılmış süslemeler):

```ts
type Kedim = { cins: string; boy: number };
const k = this.ctx.store.getPlayer<Kedim>(p.key);     // senkron; yoksa undefined
this.ctx.store.setPlayer(p.key, { cins: 'tekir', boy: (k?.boy ?? 0) + 1 });
const susler = this.ctx.store.get<string[]>('susler') ?? [];
this.ctx.store.set('susler', [...susler, 'fener']);
this.ctx.store.setPlayer(p.key, undefined);            // sil
```

- Kapsam: her konsept yalnızca kendi verisini görür (SQLite `concept_player_data` / `concept_state`, anahtar `concept_id`).
- Okuma senkrondur (önbellek; ilk okumada tek SQLite sorgusu). Yazmalar önbelleğe gider, `persistence.flushSeconds` döngüsünde
  ve kapanışta toplu yazılır. Kalıcılık kapalıysa bellek içi çalışır.
- Değer JSON'a çevrilebilir olmalı ve **8 KB'ı** geçmemeli (aşan değer uyarıyla reddedilir, eski değer kalır).
  `get` dönen nesneyi değiştirmeyin; değiştirdiyseniz tekrar `set` edin.
- `ctx.mahalle()` mahalle durumunu verir (ad, seviye, toplam beğeni, köşeler) — ör. seviyeye göre sahneye süs eklemek için. Kapalıysa `null`.

### 2c. Mahalle köşesi — `config/mahalle.json`

```json
"corners": {
  "halay": { "name": "Meydan", "x": 0.62, "y": 0.3, "color": "#ff8a3d" },
  "ornek": { "name": "Örnek Çıkmazı", "x": 0.8, "y": 0.75, "color": "#9be27a" }
}
```

`x`/`y` haritada 0..1 konum, `color` `#rrggbb`. `name` verilmezse `Concept.cornerName` (veya `ConceptModule.cornerName`),
o da yoksa `displayName` kullanılır. Köşe eklenmezse yedek bir konum/renk atanır. Oylama kartı, panel ve geçişteki harita
yürüyüşü bu köşeleri kendiliğinden gösterir — overlay'de konsepte özel kod gerekmez.

### 3. Sahne — `src/concepts/ornek/render/index.ts` (opsiyonel)

Arayüz: `web/overlay/src/sceneApi.ts` (`ConceptScene`, `SceneContext`). Bu klasör `tsconfig.web.json` ile derlenir
(sunucu `tsconfig.json`'ı `src/concepts/*/render/**` dosyalarını hariç tutar); Node API'si kullanmayın.

```ts
import { BitmapText, Container } from 'pixi.js';
import type { Effect, Snapshot } from '../../../shared/protocol.js';
import type { ConceptScene, SceneContext, SceneFactory } from '../../../../web/overlay/src/sceneApi.js';
import type { OrnekSceneState } from '../OrnekConcept.js';

class OrnekScene implements ConceptScene {
  readonly id = 'ornek';
  readonly container = new Container();
  private ctx!: SceneContext;
  private readonly labels = new Map<string, BitmapText>();

  async init(ctx: SceneContext): Promise<void> {
    this.ctx = ctx; // ctx.layout (720×1280 dikey / 1280×720 yatay), ctx.particles (bütçeli), ctx.audio, ctx.common dokular
  }
  update(s: Snapshot, _dtMs: number): void {
    const scene = s.scene as OrnekSceneState | null;
    // s.stage: sahnedeki karakterler (k, n, r, e, f, s, t ...). Nesne havuzu kullanın; her karede yeni nesne üretmeyin.
    s.stage.forEach((c, i) => {
      let t = this.labels.get(c.k);
      if (!t) {
        t = new BitmapText({ text: c.n, style: { fontFamily: this.ctx.fonts.nick, fontSize: this.ctx.nickFontSize } });
        this.labels.set(c.k, t);
        this.container.addChild(t);
      }
      t.position.set(40 + (i % 6) * 110, 300 + Math.floor(i / 6) * 90 + (scene?.stars.includes(c.k) ? -10 : 0));
    });
  }
  effect(_e: Effect, _s: Snapshot | null): void {}
  destroy(): void {
    this.container.destroy({ children: true });
  }
}

const factory: SceneFactory = () => new OrnekScene();
export default factory;
```

Sonra `npm run build:web` (veya `npm run dev`). Performans kuralları (§10): tek atlas (≤ 2048²), nickler `BitmapText`,
nesne havuzu, parçacık bütçesi (`ctx.particles`), `low` kalitede gölge yok/parçacık yarı.

### 4. Sprite ve ses

- Kareleri `assets/sprites/ornek/frames/` altına PNG olarak koyun (`yurume_0.png … yurume_7.png` → `animations.yurume`).
  `npm run atlas-pack -- ornek` → `atlas.png` + `atlas.json` (Pixi Spritesheet). Kareye özel orijin: `frames/anchors.json`.
- Ses: `assets/audio/ornek/manifest.json`. Sadece kendi kaydınız veya ticari kullanıma açık lisanslı ses.

### 4b. Ses — Ses Yönetmenine bağlanma (mac, guvercin ve sonraki köşeler)

Overlay'de tek bir **Ses Yönetmeni** vardır (`web/overlay/src/soundDirector.ts`, kurallar `soundRules.ts`, ayrıntı
`docs/ses-tasarimi.md`). Köşe kendi `AudioContext`'ini **açmaz**, kendi sayaç/seyreltmesini **yazmaz**:

1. `assets/audio/<id>/manifest.json` → `sounds` bloğu (ortak `common/manifest.json` ile aynı alanlar):
   ```json
   {
     "version": 1,
     "sounds": {
       "music":    { "category": "music", "variants": ["music/yatak.ogg"], "loop": true, "gain": 1 },
       "ambience": { "category": "ambience", "variants": ["ambiyans/x.ogg"], "loop": true },
       "tekme":    { "category": "foley", "variants": ["tekme-01.ogg", "tekme-02.ogg"], "minIntervalMs": 400,
                     "maxPerMinute": 30, "pitchJitter": 1, "priority": 35, "duckMusic": 0, "group": "mac-oyun",
                     "durationMs": [180, 200] }
     },
     "layers": { "always": ["ambience", "music"], "gains": { "ambience": 1 } },
     "groups": { "mac-oyun": { "minGapMs": 800, "maxPerMinute": 24 } }
   }
   ```
   - `layers` yoksa `sounds.music` tek yatak olarak çalar (yoksa yatak sessiz; sentez davul yalnız Meydan'da).
   - `variants` yolu manifest klasörüne göredir; ortak dosya için `../common/x.ogg`. Köşenin anahtarı aynı adlı ortak anahtarı ezer.
   - `group` + `groups.<ad>`: birden çok anahtarın ortak bütçesi (`minGapMs`, isteğe bağlı `maxGapMs` → aktifliğe göre ölçek,
     `gapJitter`, `maxPerMinute`). Vokal/kalabalık sesler mutlaka bir gruba girsin; hedef: tek grup ≤ 16–20/dk.
   - `priority` ≥ 80 yalnız gerçekten büyük anlar (grup/saniye tavanını aşar, dolu havuzda en düşüğü keser).
     `durationMs` girin: eşzamanlı ses sayımı ve müzik kısma süresi buradan.
   - Tonal (Sol majör) seslerde `category: "ui" | "notify" | "celebrate"` → perde oynaması en çok 0,3 yarım ses.
2. Sahnede: `this.ctx.audio.play('tekme', { semis?, gain?, priority? })` → `'played' | 'dropped' | 'missing' | 'muted' | 'locked'`.
   `'missing'` (dosya yok/yüklenemedi) ise isterseniz kendi sentez yedeğinizi `this.ctx.audio.synth()` (paylaşılan bağlam +
   çıkış, kilitliyse `null`) üzerinde çalın — örnek `src/concepts/kedi/render/sounds.ts`.
3. Ortak olaylar (hediye, takip, paylaşım, hedef, kombo, oylama, düello, mola, katılım, geçiş) **zaten**
   `web/overlay/src/soundCues.ts` tarafından çalınır; sahnede tekrar çalmayın. Sahne yalnız köşeye özgü, ekranda görünen olaylara ses verir.
4. Ölçün: `/overlay?debug=1` → `__overlay.audio()` (grup başına son 60 sn çalınan/düşen, katmanlar),
   `__overlay.audioCapture.start()` / `stop()` (base64 webm). 2 dk tipik mock aktivitesinde her grup hedefin altında kalmalı.
5. Kalıcı ayar `tools/audio/catalog.ts` / `build.ts`'te: `npm run audio:build` manifestleri yeniden yazar.

### 5. Açma ve test

1. `config/concepts.json`: `"enabled": ["halay", "kedi", "ornek"]`, `"weights": { ..., "ornek": 0.8 }`; `config/mahalle.json → corners.ornek`.
2. `npm run dev` → panelden "Konsepte geç" ile manuel geçiş, "Oylama başlat" ile oylama, mock butonlarıyla hediye/beğeni.
3. Test: `tests/` altına birim testi (bkz. `tests/halayConcept.test.ts` — GameCore üzerinden gerçek modül).
4. `npm run typecheck && npm test && npm run storm -- --rate 200 --duration 120`.

## Sık atlanan noktalar (Canavar Yuvası eklenirken görüldü)

- **İzin listeli testler:** `tests/config.test.ts` (açık konseptler) ve `tests/registryAndMock.test.ts` (keşfedilen klasörler)
  kararlaştırılmış konsept listesini doğrular; yeni köşe kararıyla birlikte bu iki listeyi de güncelleyin.
- **Topluluk beğenisi:** `onLikeBurst(total, rate)` her tikte (20 Hz) çağrılır ve `total` yayının toplamıdır. Köşeye özel birikim
  istiyorsanız ilk çağrıyı taban alın ve farkı kullanın; platform taban senkronu (`syncTotal`) tek tikte büyük sıçrama yapabilir,
  tik başına farkı sınırlayın (bkz. `CanavarConcept.onLikeBurst`, `food.maxLikesPerTick`). Kişi bazlı beğeni için
  `Player.sessionLikes` farkını kullanın (köşeye ilk girişte taban alın; başka köşedeki beğeni sayılmasın).
- **Sohbet oylaması (konsept içi):** sadece rakam olmayan, sabit seçenek kelimeleri kullanın (rakamlar çekirdek oylamasınındır,
  katılım kelimeleri `onChat`'e hiç gelmez). Eşitlik kuralını deterministik yazın ve belgeleyin (bkz. `canavar/shared.ts → TraitPoll`).
  Yarıda kalan oylamayı `teardown`'da kalıcı veriye yazıp sonraki `setup`'ta yeniden açın.
- **Tek olayda çok aşama:** büyük bir hediye birkaç eşiği birden geçebilir; tek kutlama + sıralı işlemler yapın (duyuru seli olmasın).
- **Görsel test kancası:** sahnede yalnızca `?debug=1` iken `window.__<id>` gibi bir kanca açıp gelen `snapshot.scene`'i ezmek
  (ör. `__canavar.force({ st: 5 })`) her durumu sunucuyu yeniden kurmadan ekran görüntüsüyle denemeyi kolaylaştırır.
- **Kare başına iş:** `update()` her karede çağrılır ama sunucu durumu 10 Hz gelir; liste/tahta senkronunu yalnızca yeni snapshot
  geldiğinde yapın, aradaki karelerde sadece animasyon (bkz. `CanavarScene.update → fresh`).
