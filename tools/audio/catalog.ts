/**
 * Ses kataloğu: her anahtarın dosyaları, kaynağı (tarif), hedef ses yüksekliği ve "bıktırmama" meta verisi.
 * build.ts bu listeden dosyaları üretir, manifest.json + LICENSES.md + önizlemeleri yazar.
 *
 * Meta alanları (Phase 2 "ses yönetmeni" bunlara uyar):
 *   gain          dosya üstüne önerilen doğrusal kazanç (dosyalar zaten kategori hedefine normalize)
 *   minIntervalMs aynı anahtarın iki çalınması arası en az süre
 *   maxPerMinute  kayan 60 sn pencerede en fazla çalınma
 *   variants      dönüşümlü dosyalar (aynı dosya art arda çalınmaz)
 *   pitchJitter   ± yarım ses rastgele perde (0 = yok)
 *   priority      0–100; ses bütçesi dolunca düşük öncelik düşer
 *   duckMusic     müziği bu kadar dB kıs (0 = kısma yok), süre = efekt süresi
 *   group         ortak bütçe grubu (ör. tüm kedi sesleri "kedi-vokal" grubunda)
 */
export type Concept = 'common' | 'halay' | 'kedi' | 'canavar';

export type Recipe =
  | {
      from: 'fs';
      id: number;
      t?: [number, number];
      auto?: { rank: number; minDur: number; maxDur: number };
      pitch?: number;
      rate?: number;
      hp?: number;
      lp?: number;
      stereo?: boolean;
    }
  | { from: 'kenney'; pack: string; file: string; repeat?: number; gapMs?: number; pitch?: number }
  | { from: 'synth'; fn: string; arg?: number }
  | { from: 'loop'; id: number; start: number; seconds: number; xfade: number; stereo: true }
  | { from: 'music'; fn: string };

export interface FileSpec {
  out: string;
  recipe: Recipe;
}

export interface SoundSpec {
  concept: Concept;
  key: string;
  category: 'music' | 'ambience' | 'ui' | 'notify' | 'celebrate' | 'vocal' | 'foley' | 'transition';
  lufs: number;
  files: FileSpec[];
  gain: number;
  minIntervalMs: number;
  maxPerMinute: number;
  pitchJitter: number;
  priority: number;
  duckMusic: number;
  group?: string;
  loop?: boolean;
  note: string;
}

const fs = (id: number, t?: [number, number], extra: Partial<Extract<Recipe, { from: 'fs' }>> = {}): Recipe => ({ from: 'fs', id, t, ...extra });
const kn = (pack: string, file: string, extra: Partial<Extract<Recipe, { from: 'kenney' }>> = {}): Recipe => ({ from: 'kenney', pack, file, ...extra });
const sy = (fn: string, arg?: number): Recipe => ({ from: 'synth', fn, arg });
const files = (base: string, rs: Recipe[]): FileSpec[] =>
  rs.map((recipe, i) => ({ out: rs.length > 1 ? `${base}-${String(i + 1).padStart(2, '0')}.ogg` : `${base}.ogg`, recipe }));

const S = (
  concept: Concept,
  key: string,
  category: SoundSpec['category'],
  lufs: number,
  f: FileSpec[],
  meta: Partial<Omit<SoundSpec, 'concept' | 'key' | 'category' | 'lufs' | 'files'>> & { note: string },
): SoundSpec => ({
  concept,
  key,
  category,
  lufs,
  files: f,
  gain: 1,
  minIntervalMs: 0,
  maxPerMinute: 60,
  pitchJitter: 0,
  priority: 50,
  duckMusic: 0,
  ...meta,
});

export const CATALOG: SoundSpec[] = [
  // ================= ORTAK (assets/audio/common) =================
  S(
    'common',
    'toast',
    'ui',
    -22,
    files('toast', [kn('interface-sounds', 'glass_001'), kn('interface-sounds', 'glass_002'), kn('interface-sounds', 'glass_003')]),
    {
      gain: 0.8,
      minIntervalMs: 900,
      maxPerMinute: 20,
      pitchJitter: 1,
      priority: 20,
      group: 'bildirim',
      note: 'genel bildirim balonu (yorum komutu, küçük HUD mesajı)',
    },
  ),
  S('common', 'join', 'ui', -26, files('join', [kn('ui-audio', 'rollover2'), kn('ui-audio', 'rollover3'), kn('ui-audio', 'rollover1')]), {
    gain: 0.6,
    minIntervalMs: 2500,
    maxPerMinute: 8,
    pitchJitter: 1.5,
    priority: 5,
    group: 'bildirim',
    note: 'izleyici katıldı — EN SIK olay, en kısık ses; fırtınada çoğu düşer',
  }),
  S('common', 'follow', 'notify', -19, files('follow', [kn('interface-sounds', 'confirmation_001'), kn('interface-sounds', 'confirmation_003')]), {
    minIntervalMs: 1500,
    maxPerMinute: 12,
    pitchJitter: 0.5,
    priority: 55,
    group: 'bildirim',
    note: 'takip — paylaşımdan ayrı ses (kalıcı bağlılık; yayıncı ayırt edebilsin)',
  }),
  S('common', 'share', 'notify', -19, files('share', [kn('interface-sounds', 'maximize_003'), kn('interface-sounds', 'maximize_008')]), {
    minIntervalMs: 1500,
    maxPerMinute: 12,
    pitchJitter: 0.5,
    priority: 50,
    group: 'bildirim',
    note: 'paylaşım — yukarı "fırlatma" sesi',
  }),
  ...([1, 2, 3, 4, 5] as const).map((t) =>
    S('common', `gift${t}`, 'celebrate', [0, -20, -19, -18, -17, -15][t] as number, files(`gift-${t}`, [sy('gift', t)]), {
      minIntervalMs: [0, 350, 600, 1200, 2500, 4000][t] as number,
      maxPerMinute: [0, 40, 24, 12, 6, 4][t] as number,
      pitchJitter: 0, // tonal (Sol majör): perde oynaması halayın üstünde falso verir
      priority: [0, 40, 55, 70, 85, 95][t] as number,
      duckMusic: [0, 0, 0, 3, 6, 9][t] as number,
      group: 'hediye',
      note: `hediye kademe ${t} — kademe yükseldikçe daha uzun/zengin (1: tek çan … 5: davul rulolu fanfar)`,
    }),
  ),
  S('common', 'combo', 'ui', -22, files('combo', [kn('interface-sounds', 'select_001'), kn('interface-sounds', 'select_002')]), {
    gain: 0.8,
    minIntervalMs: 180,
    maxPerMinute: 90,
    pitchJitter: 0,
    priority: 25,
    group: 'combo',
    note: 'kombo tık — Phase 2: kombo sayısı arttıkça perdeyi +1 yarım ses yükselt (en çok +7), sonra sıfırla',
  }),
  S('common', 'goal', 'celebrate', -17, files('goal', [sy('goal')]), {
    minIntervalMs: 5000,
    maxPerMinute: 4,
    priority: 80,
    duckMusic: 6,
    note: 'beğeni hedefi doldu',
  }),
  S('common', 'rain', 'celebrate', -19, files('rain', [sy('rainStart')]), {
    minIntervalMs: 8000,
    maxPerMinute: 3,
    priority: 60,
    duckMusic: 3,
    note: 'kalp/beğeni yağmuru başladı',
  }),
  S('common', 'announce', 'notify', -18, files('announce', [sy('chime')]), {
    minIntervalMs: 2500,
    maxPerMinute: 10,
    priority: 75,
    duckMusic: 6,
    group: 'duyuru',
    note: 'mahalle hoparlörü "ding-dong" — rol değişimi / duyuru',
  }),
  S('common', 'levelup', 'celebrate', -15, files('levelup', [sy('levelUp')]), {
    minIntervalMs: 20000,
    maxPerMinute: 2,
    priority: 100,
    duckMusic: 9,
    note: 'mahalle seviye atladı — kütüphanenin en büyük kutlaması',
  }),
  S('common', 'vote_start', 'notify', -19, files('vote-start', [kn('interface-sounds', 'question_001')]), {
    minIntervalMs: 10000,
    maxPerMinute: 3,
    priority: 70,
    duckMusic: 3,
    note: 'oylama başladı',
  }),
  S('common', 'vote_tick', 'ui', -24, files('vote-tick', [kn('interface-sounds', 'tick_001'), kn('interface-sounds', 'tick_002')]), {
    gain: 0.8,
    minIntervalMs: 800,
    maxPerMinute: 30,
    priority: 45,
    note: 'geri sayım tık (son 10 sn, saniyede 1)',
  }),
  S('common', 'vote_tick_final', 'ui', -21, files('vote-tick-final', [kn('interface-sounds', 'tick_004')]), {
    minIntervalMs: 800,
    maxPerMinute: 10,
    priority: 50,
    note: 'son 3 saniye tık (daha belirgin)',
  }),
  S('common', 'vote_result', 'celebrate', -17, files('vote-result', [sy('voteResult')]), {
    minIntervalMs: 10000,
    maxPerMinute: 3,
    priority: 85,
    duckMusic: 6,
    note: 'oylama sonucu "ta-daa"',
  }),
  S('common', 'duel_start', 'notify', -18, files('duel-start', [kn('impact-sounds', 'impactBell_heavy_000')]), {
    minIntervalMs: 10000,
    maxPerMinute: 3,
    priority: 80,
    duckMusic: 4,
    note: 'düello başladı (ring zili)',
  }),
  S('common', 'duel_end', 'notify', -18, files('duel-end', [kn('impact-sounds', 'impactBell_heavy_002', { repeat: 2, gapMs: 260 })]), {
    minIntervalMs: 10000,
    maxPerMinute: 3,
    priority: 80,
    duckMusic: 4,
    note: 'düello bitti (çift zil "ding-ding")',
  }),
  S('common', 'whoosh', 'transition', -20, files('whoosh', [fs(71852)]), {
    minIntervalMs: 1500,
    maxPerMinute: 6,
    pitchJitter: 1,
    priority: 60,
    note: 'köşe geçişi perde kapanışı',
  }),
  S(
    'common',
    'footstep',
    'transition',
    -24,
    files(
      'footstep',
      [0, 1, 2, 3, 4].map((i) => kn('impact-sounds', `footstep_concrete_00${i}`)),
    ),
    {
      gain: 0.7,
      minIntervalMs: 340,
      maxPerMinute: 120,
      pitchJitter: 1,
      priority: 30,
      group: 'adim',
      note: 'mahalle haritasında yürüyüş (adım başına bir; varyantlar döner)',
    },
  ),
  S('common', 'pause_on', 'ui', -21, files('pause-on', [kn('interface-sounds', 'minimize_005')]), {
    minIntervalMs: 1000,
    maxPerMinute: 6,
    priority: 90,
    note: 'mola başladı',
  }),
  S('common', 'pause_off', 'ui', -21, files('pause-off', [kn('interface-sounds', 'maximize_005')]), {
    minIntervalMs: 1000,
    maxPerMinute: 6,
    priority: 90,
    note: 'mola bitti',
  }),
  S('common', 'reconnect', 'ui', -22, files('reconnect', [kn('digital-audio', 'highUp')]), {
    minIntervalMs: 30000,
    maxPerMinute: 2,
    priority: 30,
    note: 'bağlantı geri geldi (yalnızca kopma > 5 sn sonrası çal)',
  }),
  S('common', 'firework', 'celebrate', -18, files('firework', [sy('firework', 0), sy('firework', 1), sy('firework', 2)]), {
    minIntervalMs: 400,
    maxPerMinute: 20,
    pitchJitter: 1,
    priority: 50,
    group: 'hediye',
    note: 'havai fişek (Meydan kutlaması)',
  }),

  // ================= MEYDAN (halay) =================
  S('halay', 'music_agir', 'music', -23, [{ out: 'music/meydan-agir.ogg', recipe: { from: 'music', fn: 'meydan-agir' } }], {
    loop: true,
    priority: 100,
    note: 'ağır halay (96 BPM, 4/4) — düşük beğeni hızında / köşe açılışında',
  }),
  S('halay', 'music_normal', 'music', -23, [{ out: 'music/meydan-normal.ogg', recipe: { from: 'music', fn: 'meydan-normal' } }], {
    loop: true,
    priority: 100,
    note: 'normal halay (120 BPM, 2/4) — varsayılan döngü',
  }),
  S('halay', 'music_coskulu', 'music', -23, [{ out: 'music/meydan-coskulu.ogg', recipe: { from: 'music', fn: 'meydan-coskulu' } }], {
    loop: true,
    priority: 100,
    note: 'coşkulu halay (150 BPM) — yüksek beğeni hızında',
  }),

  // ================= KEDİ SOKAĞI =================
  S('kedi', 'music', 'music', -27, [{ out: 'music/kedi-sokagi.ogg', recipe: { from: 'music', fn: 'kedi' } }], {
    loop: true,
    priority: 100,
    note: 'sakin akustik fon (80 BPM, Fa majör) — halay değil',
  }),
  S('kedi', 'ambience', 'ambience', -32, [{ out: 'ambiyans/sokak.ogg', recipe: { from: 'loop', id: 563547, start: 8, seconds: 48, xfade: 4, stereo: true } }], {
    loop: true,
    priority: 100,
    note: 'sokak ambiyansı: kuşlar, hafif rüzgâr (her zaman çalar)',
  }),
  S(
    'kedi',
    'ambience_breeze',
    'ambience',
    -36,
    [{ out: 'ambiyans/esinti.ogg', recipe: { from: 'loop', id: 181255, start: 10, seconds: 48, xfade: 4, stereo: true } }],
    {
      loop: true,
      priority: 100,
      note: 'isteğe bağlı ikinci katman: yumuşak esinti',
    },
  ),
  S('kedi', 'bed', 'music', -26, [{ out: 'music/kedi-bed-karisik.ogg', recipe: { from: 'music', fn: 'kedi-bed' } }], {
    loop: true,
    priority: 100,
    note: 'UYUMLULUK: ambiyans + müzik hazır karışım (bugünkü AudioManager tek döngü çalabildiği için music.loop)',
  }),
  S(
    'kedi',
    'miyav',
    'vocal',
    -21,
    files('miyav/miyav', [
      fs(110011),
      fs(412017),
      fs(479272),
      fs(763906, [0.8, 1.62]),
      fs(220019),
      fs(448018),
      fs(163286),
      fs(668816),
      fs(569528, [9.33, 10.05]),
      fs(110011, undefined, { pitch: 3 }),
      fs(412017, undefined, { pitch: -3 }),
      fs(220019, undefined, { pitch: -2 }),
    ]),
    {
      minIntervalMs: 3000,
      maxPerMinute: 14,
      pitchJitter: 1,
      priority: 45,
      group: 'kedi-vokal',
      note: 'yetişkin miyavlar (12 farklı; 3 tanesi perde kaydırılmış = farklı boy kedi). Kedi başına sabit perde + ±1 yarım ses jitter',
    },
  ),
  S(
    'kedi',
    'miyav_yavru',
    'vocal',
    -22,
    files('miyav/yavru', [
      fs(735643, [1.0, 1.45]),
      fs(735643, [2.28, 2.8]),
      fs(735643, [3.77, 4.4]),
      fs(735643, [4.85, 5.52]),
      fs(508686, [0.15, 0.42]),
      fs(508686, [0.99, 1.25]),
    ]),
    {
      minIntervalMs: 3000,
      maxPerMinute: 10,
      pitchJitter: 0.7,
      priority: 45,
      group: 'kedi-vokal',
      note: 'yavru kedi miyavları',
    },
  ),
  S('kedi', 'trill', 'vocal', -23, files('miyav/trill', [fs(850104, [0.15, 0.9]), fs(668825), fs(850103, [0.45, 0.86]), fs(200344)]), {
    minIntervalMs: 3000,
    maxPerMinute: 8,
    pitchJitter: 0.7,
    priority: 40,
    group: 'kedi-vokal',
    note: 'mırıl-trill (selamlaşma, mutlu)',
  }),
  S('kedi', 'purr', 'vocal', -25, files('miyav/mirlama', [fs(656500, [1.0, 3.0]), fs(436542), fs(656500, [5.0, 7.0])]), {
    minIntervalMs: 4000,
    maxPerMinute: 6,
    pitchJitter: 0.5,
    priority: 35,
    group: 'kedi-vokal',
    note: 'mırlama (sevilince / uyurken)',
  }),
  S('kedi', 'hiss', 'vocal', -23, files('miyav/fiss', [fs(874259), fs(269111, [0.3, 1.5])]), {
    minIntervalMs: 15000,
    maxPerMinute: 2,
    pitchJitter: 0.5,
    priority: 40,
    group: 'kedi-vokal',
    note: '"fısss" — nadir (yalnız oyun kavgası); asla saldırgan bağlamda değil',
  }),
  S('kedi', 'bell', 'foley', -24, files('esya/can', [fs(874633, [0, 0.36]), fs(874633, [2.75, 3.12]), fs(874633, [5.49, 6.05]), fs(323730, [1.6, 2.9])]), {
    minIntervalMs: 1200,
    maxPerMinute: 12,
    pitchJitter: 1,
    priority: 30,
    note: 'tasma çanı (kedi koşunca / hediye tasması)',
  }),
  S(
    'kedi',
    'crunch',
    'foley',
    -24,
    files('esya/mama', [
      fs(323043, undefined, { auto: { rank: 0, minDur: 0.3, maxDur: 1.0 } }),
      fs(323043, undefined, { auto: { rank: 1, minDur: 0.3, maxDur: 1.0 } }),
      fs(801808, undefined, { auto: { rank: 0, minDur: 0.3, maxDur: 1.0 } }),
      fs(801808, undefined, { auto: { rank: 1, minDur: 0.3, maxDur: 1.0 } }),
    ]),
    {
      minIntervalMs: 2000,
      maxPerMinute: 8,
      pitchJitter: 1,
      priority: 30,
      note: 'mama çıtırtısı',
    },
  ),
  S(
    'kedi',
    'play',
    'foley',
    -24,
    files('esya/oyuncak', [
      fs(594132, undefined, { auto: { rank: 0, minDur: 0.3, maxDur: 1.2 } }),
      fs(594132, undefined, { auto: { rank: 1, minDur: 0.3, maxDur: 1.2 } }),
      fs(629517, [0.55, 1.45]),
    ]),
    {
      minIntervalMs: 1500,
      maxPerMinute: 10,
      pitchJitter: 1,
      priority: 30,
      note: 'yumak/oyuncak hışırtısı-çıngırağı',
    },
  ),
  S('kedi', 'pop', 'ui', -24, files('esya/pit', [sy('pop', 0), sy('pop', 1), sy('pop', 2)]), {
    minIntervalMs: 2000,
    maxPerMinute: 10,
    pitchJitter: 1,
    priority: 25,
    note: 'yumuşak "pıt" (süs açılışı, ev konması)',
  }),

  // ================= CANAVAR YUVASI =================
  S('canavar', 'music', 'music', -25, [{ out: 'music/canavar-yuvasi.ogg', recipe: { from: 'music', fn: 'canavar' } }], {
    loop: true,
    priority: 100,
    note: 'zıp zıp oyunbaz fon (120 BPM, Do majör)',
  }),
  S(
    'canavar',
    'giggle',
    'vocal',
    -19,
    files('vokal/kikirdama', [
      fs(235165, undefined, { rate: 0.84 }),
      fs(235168, undefined, { rate: 0.8 }),
      fs(121103, undefined, { rate: 0.82 }),
      fs(323702, [0.02, 1.62], { rate: 0.86 }),
    ]),
    {
      minIntervalMs: 2500,
      maxPerMinute: 10,
      pitchJitter: 1,
      priority: 50,
      group: 'canavar-vokal',
      note: 'kıkırdama (sevgi hediyesi, oyuncak)',
    },
  ),
  S(
    'canavar',
    'munch',
    'vocal',
    -20,
    files('vokal/hapur', [
      fs(180158, [0.4, 1.5], { rate: 0.85 }),
      fs(180158, [3.0, 4.1], { rate: 0.85 }),
      fs(382650, [0.18, 0.5], { rate: 0.8 }),
      fs(382650, [2.9, 3.25], { rate: 0.8 }),
      fs(382650, [7.28, 7.62], { rate: 0.8 }),
    ]),
    {
      minIntervalMs: 3500,
      maxPerMinute: 8,
      pitchJitter: 1,
      priority: 35,
      group: 'canavar-vokal',
      note: 'mama yeme "hapur hupur" (beğeni = mama)',
    },
  ),
  S('canavar', 'burp', 'vocal', -20, files('vokal/gegirme', [fs(570266, undefined, { rate: 0.8 }), fs(399769, [0.17, 0.62], { rate: 0.75 })]), {
    minIntervalMs: 20000,
    maxPerMinute: 2,
    pitchJitter: 0.5,
    priority: 45,
    group: 'canavar-vokal',
    note: 'tatlı geğirme — ziyafet sonrası, NADİR',
  }),
  S(
    'canavar',
    'roar',
    'vocal',
    -18,
    files('vokal/kukreme', [fs(772686, [3.68, 4.46], { rate: 0.9 }), fs(772686, [6.0, 6.85], { rate: 0.9 }), fs(772686, [9.28, 10.13], { rate: 0.88 })]),
    {
      minIntervalMs: 6000,
      maxPerMinute: 4,
      pitchJitter: 0.7,
      priority: 65,
      group: 'canavar-vokal',
      duckMusic: 3,
      note: 'mutlu kükreme (aşama atlama, büyük hediye)',
    },
  ),
  S('canavar', 'yawn', 'vocal', -21, files('vokal/esneme', [fs(151240, undefined, { rate: 0.8 }), fs(388774, undefined, { rate: 0.9, hp: 120 })]), {
    minIntervalMs: 30000,
    maxPerMinute: 2,
    pitchJitter: 0.5,
    priority: 40,
    group: 'canavar-vokal',
    note: 'uykulu esneme (uzun süre mama gelmezse)',
  }),
  S('canavar', 'sneeze', 'vocal', -20, files('vokal/hapsirma', [fs(167642, undefined, { rate: 0.85 }), fs(185415, undefined, { rate: 0.8 })]), {
    minIntervalMs: 30000,
    maxPerMinute: 1,
    pitchJitter: 0.5,
    priority: 40,
    group: 'canavar-vokal',
    note: 'hapşırma (komik an, çok nadir)',
  }),
  S('canavar', 'hatch', 'celebrate', -18, files('hatch', [sy('hatch')]), {
    minIntervalMs: 60000,
    maxPerMinute: 1,
    priority: 95,
    duckMusic: 6,
    note: 'yumurta çatladı (Yumurta → Yavru)',
  }),
  S('canavar', 'grow', 'celebrate', -17, files('grow', [sy('grow')]), {
    minIntervalMs: 20000,
    maxPerMinute: 2,
    priority: 90,
    duckMusic: 6,
    note: 'aşama atladı (büyüdü)',
  }),
];

/** Bugünkü AudioManager (`music.loop` + düz `sfx` haritası) için uyumluluk eşlemesi: anahtar → [konsept, anahtar, varyant indeksi] */
export const COMPAT: Record<Exclude<Concept, 'common'>, { loop: [Concept, string]; sfx: Record<string, [Concept, string, number]> }> = {
  halay: {
    loop: ['halay', 'music_normal'],
    sfx: {
      goal: ['common', 'goal', 0],
      gift1: ['common', 'gift1', 0],
      gift2: ['common', 'gift2', 0],
      gift3: ['common', 'gift3', 0],
      gift4: ['common', 'gift4', 0],
      gift5: ['common', 'gift5', 0],
      countdown: ['common', 'vote_tick', 0],
      announce: ['common', 'announce', 0],
      firework: ['common', 'firework', 0],
      whoosh: ['common', 'whoosh', 0],
    },
  },
  kedi: {
    loop: ['kedi', 'bed'],
    sfx: {
      goal: ['common', 'goal', 0],
      gift1: ['common', 'gift1', 0],
      gift2: ['common', 'gift2', 0],
      gift3: ['common', 'gift3', 0],
      gift4: ['common', 'gift4', 0],
      gift5: ['common', 'gift5', 0],
      countdown: ['common', 'vote_tick', 0],
      announce: ['common', 'announce', 0],
      whoosh: ['common', 'whoosh', 0],
      purr: ['kedi', 'purr', 1],
      crunch: ['kedi', 'crunch', 0],
      bell: ['kedi', 'bell', 0],
      pop: ['kedi', 'pop', 0],
    },
  },
  canavar: {
    loop: ['canavar', 'music'],
    sfx: {
      goal: ['common', 'goal', 0],
      gift1: ['common', 'gift1', 0],
      gift2: ['common', 'gift2', 0],
      gift3: ['common', 'gift3', 0],
      gift4: ['common', 'gift4', 0],
      gift5: ['common', 'gift5', 0],
      countdown: ['common', 'vote_tick', 0],
      announce: ['common', 'announce', 0],
      whoosh: ['common', 'whoosh', 0],
    },
  },
};
