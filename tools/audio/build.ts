/**
 * Ses kütüphanesi derlemesi — `npm run audio:build`
 *   1) kaynakları indir + lisans doğrula (fetch.ts)   2) sentez + işleme (kırp, sönümle, LUFS/gerçek tepe, dikişsiz döngü)
 *   3) Ogg Vorbis kodla → assets/audio/<konsept>/…     4) manifest.json + LICENSES.md
 *   5) ölçüm (ffmpeg ebur128) + dikiş kontrolü          6) köşe başına 60 sn "karışım önizlemesi" (bıktırmama kurallarıyla)
 * Seçenekler: --no-preview, --only <konsept>
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { CATALOG, COMPAT, type Concept, type FileSpec, type Recipe, type SoundSpec } from './catalog.js';
import { fetchAll, fsFile, kenneyDir } from './fetch.js';
import { segments } from './analyze.js';
import { decode, encodeOgg, filter, measure } from './lib/ffmpeg.js';
import { SR, activeRange, applyFilter, crossfadeLoop, fade, limit, lufs, normalize, peak, seamRatio, sec, slice, toDb, truePeakDb } from './lib/dsp.js';
import { STYLES, renderHalay, type DavulSamples } from './synth/halay.js';
import { renderCanavarMusic, renderKediMusic } from './synth/music.js';
import * as SFX from './synth/sfx.js';
import { DOWNLOADED_AT, FREESOUND, fsPage } from './sources.js';
import { renderPreviews } from './preview.js';

const ROOT = join(import.meta.dirname, '..', '..');
export const AUDIO = join(ROOT, 'assets', 'audio');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;

export interface Built {
  spec: SoundSpec;
  file: FileSpec;
  path: string;
  seconds: number;
  lufs: number;
  tp: number;
  seam?: number;
  channels: number;
  data: Float32Array[];
}

// ---------------- kaynak işleme ----------------
function findKenney(pack: string, name: string): string {
  const walk = (d: string): string | null => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) {
        const r = walk(p);
        if (r) return r;
      } else if (e === `${name}.ogg`) return p;
    }
    return null;
  };
  const p = walk(kenneyDir(pack));
  if (!p) throw new Error(`kenney ${pack}/${name}.ogg yok`);
  return p;
}

function oneShot(chs: Float32Array[], r: Extract<Recipe, { from: 'fs' }> | null): Float32Array[] {
  const pk = toDb(peak(chs));
  const [a, b] = activeRange(chs, pk - 38);
  let x = slice(chs, a, b);
  for (const c of x) applyFilter(c, 'highpass', r?.hp ?? 70, 0.7);
  if (r?.lp) for (const c of x) applyFilter(c, 'lowpass', r.lp, 0.7);
  if (r?.rate) x = filter(x, `asetrate=${Math.round(SR * r.rate)},aresample=${SR}`);
  if (r?.pitch) x = filter(x, `rubberband=pitch=${(2 ** (r.pitch / 12)).toFixed(5)}`);
  for (const c of x) fade(c, 0.004, Math.min(0.04, (c.length / SR) * 0.15));
  return x;
}

let davul: DavulSamples | null = null;
function davulSamples(): DavulSamples {
  if (davul) return davul;
  const x = decode(fsFile({ id: 538257 } as never), 1)[0] as Float32Array;
  const cut = (t: number, len: number) => {
    const s = x.slice(Math.round((t - 0.005) * SR), Math.round((t + len) * SR));
    applyFilter(s, 'highpass', 35);
    fade(s, 0.001, len * 0.35);
    const p = peak([s]);
    for (let i = 0; i < s.length; i++) s[i] = ((s[i] as number) / p) * 0.8;
    return s;
  };
  davul = { dum: [8.785, 5.4, 1.11, 7.49].map((t) => cut(t, 0.26)), tek: [2.17, 5.15].map((t) => cut(t, 0.12)) };
  return davul;
}

const musicCache = new Map<string, Float32Array[]>();
function music(fn: string): Float32Array[] {
  const hit = musicCache.get(fn);
  if (hit) return hit.map((c) => c.slice());
  let chs: Float32Array[];
  const st = STYLES.find((s) => s.name === fn);
  if (st) chs = renderHalay(st, davulSamples()).chs;
  else if (fn === 'kedi') chs = renderKediMusic().chs;
  else if (fn === 'canavar') chs = renderCanavarMusic().chs;
  else if (fn === 'kedi-bed') {
    const m = music('kedi');
    normalize(m, -27);
    const amb = loopFrom({ from: 'loop', id: 563547, start: 8, seconds: 48, xfade: 4, stereo: true });
    normalize(amb, -32);
    chs = m.map((c, k) => c.map((v, i) => v + ((amb[k] as Float32Array)[i] ?? 0)));
  } else throw new Error(`bilinmeyen müzik ${fn}`);
  musicCache.set(fn, chs);
  return chs.map((c) => c.slice());
}

function loopFrom(r: Extract<Recipe, { from: 'loop' }>): Float32Array[] {
  const x = decode(fsFile({ id: r.id } as never), 2);
  for (const c of x) applyFilter(c, 'highpass', 60, 0.7);
  return crossfadeLoop(x, sec(r.start), sec(r.seconds), sec(r.xfade));
}

function render(spec: SoundSpec, f: FileSpec): Float32Array[] {
  const r = f.recipe;
  switch (r.from) {
    case 'fs': {
      let x = decode(fsFile({ id: r.id } as never), r.stereo ? 2 : 1);
      if (r.t) x = slice(x, sec(r.t[0]), sec(r.t[1]));
      if (r.auto) {
        const segs = segments(x[0] as Float32Array)
          .filter((s) => s.dur >= (r.auto?.minDur ?? 0) && s.dur <= (r.auto?.maxDur ?? 9))
          .sort((p, q) => q.lufs - p.lufs);
        const s = segs[r.auto.rank] ?? segs[0];
        if (!s) throw new Error(`${spec.key}: uygun bölüt yok (#${r.id})`);
        x = slice(x, s.a, s.b);
      }
      return oneShot(x, r);
    }
    case 'kenney': {
      const one = decode(findKenney(r.pack, r.file), 1);
      if (!r.repeat) return oneShot(one, null);
      const base = oneShot(one, null)[0] as Float32Array;
      const gap = sec((r.gapMs ?? 200) / 1000);
      const out = new Float32Array(base.length + gap * (r.repeat - 1));
      for (let k = 0; k < r.repeat; k++) for (let i = 0; i < base.length; i++) out[k * gap + i] = (out[k * gap + i] as number) + (base[i] as number);
      return [out];
    }
    case 'synth': {
      const fn = (SFX as unknown as Record<string, (a?: number) => Float32Array[]>)[r.fn];
      if (!fn) throw new Error(`sentez yok: ${r.fn}`);
      const x = fn(r.arg);
      const [a, b] = activeRange(x, toDb(peak(x)) - 60);
      return slice(x, a, b);
    }
    case 'loop':
      return loopFrom(r);
    case 'music':
      return music(r.fn);
  }
}

// ---------------- lisans kayıtları ----------------
interface LicRow {
  file: string;
  title: string;
  author: string;
  url: string;
  license: string;
  licenseUrl: string;
  mods: string;
}
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
function licRows(path: string, spec: SoundSpec, r: Recipe): LicRow[] {
  const p = relative(AUDIO, path).replaceAll('\\', '/');
  const proc = `kırpma, 70 Hz alçak kesme, 4/40 ms sönüm, ${spec.lufs} LUFS normalize (≤ −1 dBTP), Ogg Vorbis`;
  const own = { file: p, author: 'Canlı Mahalle projesi (özgün)', url: 'tools/audio/ (sentez kodu)', license: 'CC0 1.0 (proje, özgün)', licenseUrl: CC0 };
  switch (r.from) {
    case 'fs': {
      const s = FREESOUND.find((x) => x.id === r.id);
      if (!s) throw new Error(`kaynak yok #${r.id}`);
      const m = [
        r.t ? `${r.t[0]}–${r.t[1]} sn bölümü` : r.auto ? `otomatik bölüt #${r.auto.rank + 1}` : 'tamamı',
        r.rate ? `hız/perde ×${r.rate} (asetrate)` : '',
        r.pitch ? `perde ${r.pitch > 0 ? '+' : ''}${r.pitch} yarım ses (rubberband)` : '',
        proc,
      ]
        .filter(Boolean)
        .join('; ');
      return [{ file: p, title: s.title, author: s.user, url: fsPage(s), license: 'CC0 1.0', licenseUrl: CC0, mods: m }];
    }
    case 'kenney':
      return [
        {
          file: p,
          title: `${r.file}.ogg (${r.pack})`,
          author: 'Kenney (kenney.nl)',
          url: `https://kenney.nl/assets/${r.pack}`,
          license: 'CC0 1.0',
          licenseUrl: CC0,
          mods: `${r.repeat ? `${r.repeat}× tekrar (${r.gapMs} ms arayla); ` : ''}${proc}`,
        },
      ];
    case 'synth':
      return [{ ...own, title: `sentez: ${r.fn}${r.arg !== undefined ? `(${r.arg})` : ''}`, mods: `tools/audio/synth/sfx.ts; ${spec.lufs} LUFS` }];
    case 'music': {
      const rows: LicRow[] = [];
      if (r.fn.startsWith('meydan')) {
        rows.push({
          ...own,
          title: `${r.fn} — özgün halay bestesi + sentez (zurna, dem, davul, def)`,
          mods: 'tools/audio/synth/halay.ts; dikişsiz döngü; −23 LUFS',
        });
        const s = FREESOUND.find((x) => x.id === 538257);
        if (s)
          rows.push({
            file: p,
            title: `${s.title} (davul vuruş katmanı: 6 kısa vuruş kesildi)`,
            author: s.user,
            url: fsPage(s),
            license: 'CC0 1.0',
            licenseUrl: CC0,
            mods: 'tek vuruşlar kesildi, sentez düm/tek altına karıştırıldı',
          });
      } else if (r.fn === 'kedi-bed') {
        rows.push({ ...own, title: 'kedi-sokagi müziği (özgün) + sokak ambiyansı karışımı', mods: 'müzik −27 + ambiyans −32 LUFS toplandı, −26 LUFS' });
        const s = FREESOUND.find((x) => x.id === 563547);
        if (s)
          rows.push({
            file: p,
            title: s.title,
            author: s.user,
            url: fsPage(s),
            license: 'CC0 1.0',
            licenseUrl: CC0,
            mods: '8–60 sn, 4 sn çapraz geçişli 48 sn döngü',
          });
      } else rows.push({ ...own, title: `${r.fn} — özgün fon müziği (sentez)`, mods: `tools/audio/synth/music.ts; dikişsiz döngü; ${spec.lufs} LUFS` });
      return rows;
    }
    case 'loop': {
      const s = FREESOUND.find((x) => x.id === r.id);
      if (!s) throw new Error(`kaynak yok #${r.id}`);
      return [
        {
          file: p,
          title: s.title,
          author: s.user,
          url: fsPage(s),
          license: 'CC0 1.0',
          licenseUrl: CC0,
          mods: `${r.start}–${r.start + r.seconds + r.xfade} sn alındı, ${r.xfade} sn eşit-güç çapraz geçişle ${r.seconds} sn dikişsiz döngü; 60 Hz alçak kesme; ${spec.lufs} LUFS; Ogg Vorbis`,
        },
      ];
    }
  }
}

// ---------------- ana akış ----------------
async function main(): Promise<void> {
  console.log('1/6 kaynaklar (lisans doğrulamalı)…');
  await fetchAll();
  const specs = CATALOG.filter((s) => !only || s.concept === only);
  // yalnızca üretilen dosyaları temizle (README.md vb. kalır)
  const clean = (d: string): void => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) clean(p);
      else if (e.endsWith('.ogg') || e === 'manifest.json') rmSync(p);
    }
  };
  for (const c of new Set(specs.map((s) => s.concept))) clean(join(AUDIO, c));
  console.log(`2/6 ${specs.reduce((n, s) => n + s.files.length, 0)} dosya üretiliyor…`);
  const built: Built[] = [];
  const lic: LicRow[] = [];
  for (const spec of specs) {
    for (const f of spec.files) {
      const t0 = Date.now();
      const chs = render(spec, f);
      if (spec.category !== 'music' && spec.category !== 'ambience') {
        // geçici (tepe ağırlıklı) sesler gerçek tepe tavanına takılıp hedefin altında kalmasın: en çok 8 dB sınırla
        const need = spec.lufs - lufs(chs);
        const room = -1 - truePeakDb(chs);
        if (need > room + 0.5) {
          const pre = Math.min(need, room + 8);
          for (const c of chs) for (let i = 0; i < c.length; i++) c[i] = (c[i] as number) * 10 ** (pre / 20);
          limit(chs, -1.5);
        }
      }
      const n = normalize(chs, spec.lufs, -1);
      const path = join(AUDIO, spec.concept, f.out);
      const q = spec.category === 'music' ? 3 : spec.category === 'ambience' ? 2 : 4;
      encodeOgg(chs, path, q);
      const b: Built = { spec, file: f, path, seconds: (chs[0]?.length ?? 0) / SR, lufs: n.lufs, tp: n.tp, channels: chs.length, data: chs };
      if (spec.loop) b.seam = seamRatio(chs);
      built.push(b);
      lic.push(...licRows(path, spec, f.recipe));
      console.log(
        `  ${relative(AUDIO, path).padEnd(40)} ${b.seconds.toFixed(2).padStart(6)} s  ${n.lufs.toFixed(1)} LUFS  ${n.tp.toFixed(1)} dBTP${b.seam !== undefined ? `  dikiş ${b.seam.toFixed(2)}` : ''}  (${Date.now() - t0} ms)`,
      );
    }
  }

  console.log('3/6 manifestler…');
  writeManifests(built);
  console.log('4/6 LICENSES.md…');
  writeLicenses(lic);
  console.log('5/6 ölçüm (ffmpeg ebur128, kodlanmış dosyalar)…');
  const report = built.map((b) => {
    const m = b.seconds >= 0.4 ? measure(b.path) : { lufs: Number.NaN, tp: Number.NaN };
    return {
      file: relative(AUDIO, b.path).replaceAll('\\', '/'),
      seconds: +b.seconds.toFixed(3),
      lufs: +b.lufs.toFixed(1),
      tpDb: +b.tp.toFixed(1),
      ffmpegLufs: Number.isFinite(m.lufs) ? m.lufs : null,
      ffmpegPeak: Number.isFinite(m.tp) ? m.tp : null,
      encodedTp: +truePeakDb(decode(b.path, b.channels as 1 | 2)).toFixed(2),
      seam: b.seam !== undefined ? +b.seam.toFixed(2) : null,
      kb: +(statSync(b.path).size / 1024).toFixed(1),
    };
  });
  const clip = report.filter((r) => r.encodedTp > -0.5);
  if (clip.length) console.warn('  UYARI kodlama sonrası tepe > −0.5 dBTP:', clip.map((r) => r.file).join(', '));
  let preview: unknown = null;
  if (!args.includes('--no-preview') && !only) {
    console.log('6/6 önizleme karışımları…');
    preview = renderPreviews(built);
  }
  const total = report.reduce((s, r) => s + r.kb, 0);
  mkdirSync(join(AUDIO, '_preview'), { recursive: true });
  writeFileSync(join(AUDIO, '_preview', 'olcum.json'), `${JSON.stringify({ totalKb: +total.toFixed(0), files: report, preview }, null, 2)}\n`);
  console.log(`bitti: ${report.length} dosya, toplam ${(total / 1024).toFixed(2)} MB → assets/audio/_preview/olcum.json`);
}

function writeManifests(built: Built[]): void {
  const by = new Map<Concept, Built[]>();
  for (const b of built) by.set(b.spec.concept, [...(by.get(b.spec.concept) ?? []), b]);
  const rel = (from: Concept, b: Built) => relative(join(AUDIO, from), b.path).replaceAll('\\', '/');
  const meta = (from: Concept, bs: Built[]) => {
    const out: Record<string, unknown> = {};
    for (const spec of new Set(bs.map((b) => b.spec))) {
      const fs = bs.filter((b) => b.spec === spec);
      out[spec.key] = {
        category: spec.category,
        variants: fs.map((b) => rel(from, b)),
        gain: spec.gain,
        ...(spec.loop ? { loop: true } : { minIntervalMs: spec.minIntervalMs, maxPerMinute: spec.maxPerMinute, pitchJitter: spec.pitchJitter }),
        priority: spec.priority,
        duckMusic: spec.duckMusic,
        ...(spec.group ? { group: spec.group } : {}),
        durationMs: fs.map((b) => Math.round(b.seconds * 1000)),
        lufs: spec.lufs,
        note: spec.note,
      };
    }
    return out;
  };
  for (const [concept, bs] of by) {
    const m: Record<string, unknown> = {
      $doc: 'docs/ses-tasarimi.md — music/sfx: bugünkü AudioManager uyumluluğu (düz harita); sounds: Phase 2 ses yönetmeni meta verisi',
      version: 1,
    };
    if (concept !== 'common') {
      const c = COMPAT[concept];
      const find = (cc: Concept, key: string, i: number) =>
        built.find((b) => b.spec.concept === cc && b.spec.key === key && b.spec.files.indexOf(b.file) === i);
      const loop = find(c.loop[0], c.loop[1], 0);
      if (loop) m.music = { loop: rel(concept, loop) };
      const sfx: Record<string, string> = {};
      for (const [k, [cc, key, i]] of Object.entries(c.sfx)) {
        const b = find(cc, key, i);
        if (b) sfx[k] = rel(concept, b);
      }
      m.sfx = sfx;
    }
    if (concept === 'halay') {
      m.tempoVariants = {
        $note: 'Beğeni hızına göre döngü DEĞİŞTİR (rate ile perde kaydırma yerine). Geçiş: ölçü başında 1,5 sn çapraz geçiş. Histerezis ile.',
        variants: [
          { key: 'music_agir', bpm: 96, beatsPerBar: 4, below: 0.7 },
          { key: 'music_normal', bpm: 120, beatsPerBar: 2, from: 0.7, to: 1.35 },
          { key: 'music_coskulu', bpm: 150, beatsPerBar: 2, above: 1.35 },
        ],
        hysteresis: 0.1,
        minDwellMs: 15000,
        crossfadeMs: 1500,
        start: 'music_agir',
        maxRateNudge: 0,
      };
    }
    if (concept === 'kedi') {
      m.layers = {
        $note: 'Phase 2: ambience + ambience_breeze + music üçü birlikte döner (bed = hazır karışım, yalnızca uyumluluk)',
        always: ['ambience', 'music'],
        optional: ['ambience_breeze'],
        gains: { ambience_breeze: 0.8 },
      };
      m.meowBudget = {
        $note: 'Tüm "kedi-vokal" grubu için ortak bütçe',
        minGapMs: 3000,
        maxGapMsAtLowActivity: 6000,
        maxPerMinute: 16,
        group: 'kedi-vokal',
        gapJitter: 0.15,
        noRepeat: true,
        perCatPitch: [-2, 2],
        activityScaling: 'gap = lerp(6000, 3000, aktiflik 0..1)',
      };
    }
    m.sounds = meta(concept, bs);
    if (concept !== 'common') m.shared = 'Ortak olay sesleri: ../common/manifest.json';
    if (concept === 'common') {
      m.globalRules = {
        maxVoices: 4,
        maxSfxPerSecond: 3,
        sameFileTwiceInARow: false,
        duckAttackMs: 80,
        duckReleaseMs: 400,
        bypassPriority: 80,
        stormRequestsPerSec: 50,
        stormMinPriority: 30,
      };
      m.groups = { bildirim: { minGapMs: 600, maxPerMinute: 20 } };
    }
    if (concept === 'canavar') m.groups = { 'canavar-vokal': { minGapMs: 1500, maxPerMinute: 20 } };
    writeFileSync(join(AUDIO, concept, 'manifest.json'), `${JSON.stringify(m, null, 2)}\n`);
  }
}

function writeLicenses(rows: LicRow[]): void {
  const esc = (s: string) => s.replaceAll('|', '\\|');
  const lines = [
    '# Ses lisansları (assets/audio)',
    '',
    'Bu dosya `npm run audio:build` tarafından üretilir — elle düzenlemeyin (kaynak listesi: `tools/audio/sources.ts`, tarifler: `tools/audio/catalog.ts`).',
    '',
    '**Kural:** yayın para kazandırır → yalnızca ticari kullanıma açık lisans. Kabul: CC0 / Kamu malı, Kenney (CC0), Pixabay İçerik Lisansı, CC-BY (atıfla).',
    'Ret: CC-BY-NC, CC-BY-ND, CC-BY-SA, "kişisel kullanım", YouTube kopyası, belirsiz. Bu kütüphanedeki **her dosya CC0** (indirilen) veya **projenin özgün CC0 üretimi**dir;',
    'atıf zorunluluğu yoktur (yine de aşağıda tam kayıt tutulur). Freesound lisansı her indirmede ses sayfasından otomatik doğrulanır (`tools/audio/fetch.ts`).',
    "Pixabay müziği KULLANILMADI (bazı yükleyiciler YouTube Content ID'ye kaydettiği için hak talebi riski). Content ID riski: yok — müzikler tamamen özgün sentez.",
    '',
    `İndirme tarihi (tümü): **${DOWNLOADED_AT}**. Freesound dosyaları sitenin herkese açık HQ önizlemesinden (128 kbps mp3) alınmıştır.`,
    '',
    '| Dosya | Başlık | Yazar | Kaynak | Lisans | Değişiklikler |',
    '|---|---|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| \`${esc(r.file)}\` | ${esc(r.title)} | ${esc(r.author)} | ${r.url.startsWith('http') ? `[bağlantı](${r.url})` : esc(r.url)} | [${r.license}](${r.licenseUrl}) | ${esc(r.mods)} |`,
    ),
    '',
    '## Reddedilen / kullanılmayan adaylar',
    '',
    '| Aday | Neden |',
    '|---|---|',
    '| archive.org "Halay Havasi (Ağrı Dağından Uçtum) – Zurnacı Halil" (78rpm, yükleyici "public domain" işaretlemiş) | Kayıt tarihi/yayıncı belirsiz; ses kaydı hakkı (TR 70 yıl, ABD 1923 sonrası kayıtlar için 100+ yıl) doğrulanamadı; eski plak remasterları Content ID\'de sık talep ediliyor → belirsiz = ret |',
    '| archive.org "Bozlak and Halay – Yozgatlı Hafız Süleyman Bey" (78rpm, "public domain") | Aynı gerekçe (kayıt tarihi doğrulanamadı); ayrıca davul-zurna değil (ud/kanun/keman) |',
    '| archive.org "Zurna Halay", "Turkish Halay", jamendo "Davul Zurna Havaları" vb. | Lisans alanı boş veya CC-BY-NC-ND → ret |',
    '| Wikimedia Commons (zurna/davul/halay araması) | Gerçek davul-zurna kaydı yok (yalnızca telaffuz dosyaları, CC-BY-SA müzikler) |',
    '| Freesound "A nice day for a turkish wedding" (CC0) | Düğün konvoyu korna sesi; müzik değil |',
    '| Freesound "Raw Davul Beats in Tulkarem" (CC0) | Kullanılabilir ama halay ritmi değil; davul katmanı için daha temiz oda kaydı (#538257) seçildi |',
    '| Freesound "Begging Meow" #732521, "Small Cat Meow" #795848 | CC0 ama çok kısık (tepe ≈ −38 dBFS): normalize edilince gürültü tabanı yükselir → kullanılmadı |',
    '| Pixabay Music ("davul zurna", "turkish folk") | Site otomatik erişime 403 veriyor + Content ID riski → bakılmadı/kullanılmadı |',
    '| Kenney Casino Audio | Kumar çağrışımı (proje kuralı: kumar benzeri mekanik yok) → bilerek kullanılmadı |',
    '',
  ];
  writeFileSync(join(AUDIO, 'LICENSES.md'), lines.join('\n'));
}

await main();
