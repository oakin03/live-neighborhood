import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ClipManager, type ObsLike } from '../src/clips/ClipManager.js';
import { buildClipArgs, buildSampleArgs, ffmpegPath, parseProbe, probe, runFfmpeg, videoFilter } from '../src/clips/ffmpeg.js';
import { checkClipAudio, tracksFromMask, type ObsCall } from '../src/clips/obsAudio.js';
import { clipId, publishToInbox, validateClipMeta, type ClipMeta } from '../src/clips/output.js';
import { ClipTriggerEngine } from '../src/clips/triggers.js';
import { titleHtml } from '../src/clips/title.js';
import { type ClipsConfig, loadClipsConfig, parseClipsConfig } from '../src/config/clips.js';
import { PROJECT_ROOT } from '../src/config/loadConfig.js';
import { silentLogger } from '../src/util/log.js';

const base = (): ClipsConfig => structuredClone(loadClipsConfig(PROJECT_ROOT) as ClipsConfig);
const T0 = new Date(2026, 10, 29, 20, 0, 0).getTime();
const tmps: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'halay-klip-'));
  tmps.push(d);
  return d;
};
afterAll(() => {
  for (const d of tmps) rmSync(d, { recursive: true, force: true });
});

describe('clips.json', () => {
  it('proje dosyası geçerli', () => {
    const c = loadClipsConfig(PROJECT_ROOT);
    expect(c?.capture.source).toBe('obs');
    expect(c?.output.inboxDir).toBe('../tiktok-growth-studio/inbox');
    expect(c?.caption.includeNicks).toBe(false);
  });
  it('hataları yol bilgisiyle verir', () => {
    const c = base() as unknown as Record<string, Record<string, unknown>>;
    (c.capture as Record<string, unknown>).preRollSec = -1;
    (c.output as Record<string, unknown>).width = 1081;
    c.events = [{ effect: 'x', type: 'yok', priority: 1, title: 't' }] as unknown as Record<string, unknown>;
    expect(() => parseClipsConfig(c)).toThrow(/capture\.preRollSec[\s\S]*events\[0\]\.type/);
  });
});

describe('ClipTriggerEngine', () => {
  const fresh = (mut?: (c: ClipsConfig) => void) => {
    const c = base();
    c.likeSpike.warmupSec = 0;
    mut?.(c);
    return new ClipTriggerEngine(c);
  };

  it('beğeni sıçraması: medyanın N katı ve mutlak taban', () => {
    const e = fresh();
    let t = T0;
    for (let i = 0; i < 300; i++) e.sampleLikeRate(5, (t += 1000)); // taban 5/sn
    e.sampleLikeRate(12, (t += 1000)); // 12 < 15 (taban eşik) → yok
    expect(e.state(t).pending).toBeNull();
    e.sampleLikeRate(16, (t += 1000)); // 16 ≥ max(15, 3×5) → tetik
    expect(e.state(t).pending?.type).toBe('likeSpike');
  });

  it('beğeni: yüksek medyanda taban yetmez, N× gerekir', () => {
    const e = fresh();
    let t = T0;
    for (let i = 0; i < 300; i++) e.sampleLikeRate(20, (t += 1000));
    e.sampleLikeRate(50, (t += 1000));
    expect(e.state(t).pending).toBeNull(); // 50 < 60
    e.sampleLikeRate(61, (t += 1000));
    expect(e.state(t).pending).not.toBeNull();
  });

  it('beğeni: ısınma süresinde tetik yok', () => {
    const e = fresh((c) => (c.likeSpike.warmupSec = 120));
    e.sampleLikeRate(0, T0);
    e.sampleLikeRate(100, T0 + 5000);
    expect(e.state(T0 + 5000).pending).toBeNull();
  });

  it('büyük hediye: başlık Türkçe ad + emoji, plan postRoll sonra', () => {
    const e = fresh();
    e.onEffect({ name: 'gift', n: 'ayse', tier: 5, text: 'Lion', data: { units: 29999 } }, T0);
    expect(e.poll(T0 + 1000)).toBeNull();
    const p = e.poll(T0 + 8000);
    expect(p?.type).toBe('bigGift');
    expect(p?.title).toBe('🦁 Aslan geldi!');
    expect(p?.durationSec).toBe(20); // 12 önce + 8 sonra
    expect(p?.highlights.join()).not.toContain('ayse');
    expect(p?.nicks).toEqual(['ayse']);
  });

  it('büyük hediye: küçük kademe tetiklemez, jeton eşiği tetikler', () => {
    const e = fresh();
    e.onEffect({ name: 'gift', tier: 2, text: 'Rose', data: { units: 1 } }, T0);
    expect(e.state(T0).pending).toBeNull();
    e.onEffect({ name: 'gift', tier: 3, text: 'Bilinmeyen', data: { units: 1500 } }, T0);
    expect(e.state(T0).pending?.title).toBe('🎁 Bilinmeyen geldi!');
  });

  it('hediye patlaması: T sn içinde K hediye', () => {
    const e = fresh();
    for (let i = 0; i < 11; i++) e.onEffect({ name: 'gift', tier: 1, text: 'Rose', data: { units: 1 } }, T0 + i * 1000);
    expect(e.state(T0 + 11_000).pending).toBeNull();
    e.onEffect({ name: 'gift', tier: 1, text: 'Rose', data: { units: 1 } }, T0 + 11_500);
    expect(e.state(T0 + 11_500).pending?.type).toBe('giftBurst');
  });

  it('hediye patlaması: jeton eşiği (en az 2 hediye)', () => {
    const e = fresh((c) => (c.bigGift.enabled = false));
    e.onEffect({ name: 'gift', tier: 4, text: 'X', data: { units: 700 } }, T0);
    expect(e.state(T0).pending).toBeNull();
    e.onEffect({ name: 'gift', tier: 1, text: 'Rose', data: { units: 1 } }, T0 + 1000);
    expect(e.state(T0 + 1000).pending?.type).toBe('giftBurst');
  });

  it('hediye patlaması: pencere dışındakiler sayılmaz', () => {
    const e = fresh();
    for (let i = 0; i < 20; i++) e.onEffect({ name: 'gift', tier: 1, text: 'Rose', data: { units: 1 } }, T0 + i * 3000);
    expect(e.state(T0 + 60_000).pending).toBeNull();
  });

  it('birleştirme: çakışan tetik pencereyi uzatır, öncelikli tür kazanır, max süre aşılmaz', () => {
    const e = fresh();
    e.onEffect({ name: 'goal', data: { goalIndex: 4 } }, T0);
    e.onEffect({ name: 'mahalleLevel', text: 'Komşular', data: { level: 2, levelName: 'Komşular' } }, T0 + 5000);
    e.onEffect({ name: 'gift', tier: 5, text: 'Universe', data: { units: 34999 } }, T0 + 7000);
    expect(e.poll(T0 + 8000)).toBeNull(); // uzatıldı
    const p = e.poll(T0 + 15_000);
    expect(p?.type).toBe('bigGift');
    expect(p?.hits.map((h) => h.type)).toEqual(['likeSpike', 'levelUp', 'bigGift']); // tek büyük hediye 'yağmur' sayılmaz
    expect(p?.highlights).toContain('Seviye 2 · Komşular');
    expect(p?.durationSec).toBe(27);
    // çok uzun zincir: en fazla 30 sn
    const e2 = fresh();
    for (let i = 0; i < 10; i++) e2.onEffect({ name: 'mahalleLevel', data: { level: i } }, T0 + i * 7000);
    const p2 = e2.poll(T0 + 200_000);
    expect(p2?.durationSec).toBe(30);
  });

  it('bekleme ve günlük sınır; el ile klip ikisini de aşar', () => {
    const e = fresh((c) => (c.rules.dailyMax = 2));
    const lvl = (t: number) => e.onEffect({ name: 'mahalleLevel', data: { level: 3 } }, t);
    lvl(T0);
    expect(e.poll(T0 + 8000)).not.toBeNull();
    lvl(T0 + 30_000); // bekleme (90 sn)
    expect(e.state(T0 + 30_000).pending).toBeNull();
    expect(e.skipped).toBe(1);
    lvl(T0 + 100_000);
    expect(e.poll(T0 + 108_000)).not.toBeNull();
    lvl(T0 + 300_000); // günlük 2/2
    expect(e.state(T0 + 300_000).pending).toBeNull();
    expect(e.manual(T0 + 300_000)).toBe(true);
    expect(e.poll(T0 + 308_000)?.type).toBe('promo');
    // ertesi gün sayaç sıfırlanır
    expect(e.state(T0 + 86_400_000).today).toBe(0);
  });

  it('refund: başarısız klip günlük sınırdan düşülür', () => {
    const e = fresh();
    e.manual(T0);
    expect(e.state(T0).today).toBe(1);
    e.refund(T0);
    expect(e.state(T0).today).toBe(0);
  });

  it('düello: yakın skor tetikler, açık fark tetiklemez; canavar efekti adla eşleşir', () => {
    const e = fresh();
    e.onEffect({ name: 'duelEnd', data: { winner: 0, scores: [500, 120] } }, T0);
    expect(e.state(T0).pending).toBeNull();
    e.onEffect({ name: 'duelEnd', data: { winner: 0, scores: [520, 480] } }, T0);
    expect(e.state(T0).pending?.type).toBe('duelEnd');
    const e2 = fresh();
    e2.onEffect({ name: 'stageUp', text: 'Ergen', data: { stage: 2, stageName: 'Ergen' } }, T0);
    expect(e2.state(T0).pending?.type).toBe('monsterEvolve');
    const e3 = fresh();
    e3.onEffect({ name: 'goal', data: { goalIndex: 1 } }, T0); // minGoalIndex 3
    expect(e3.state(T0).pending).toBeNull();
  });

  it('olay kuralı cooldownSec: her turda gelen final kotayı doldurmaz', () => {
    const e = fresh((c) => {
      c.rules.cooldownSec = 0;
      c.events = [{ effect: 'yilbasiFinale', type: 'levelUp', priority: 78, title: 'f', cooldownSec: 1800 }];
    });
    const fin = (t: number) => e.onEffect({ name: 'yilbasiFinale' }, t);
    fin(T0);
    expect(e.poll(T0 + 30_000)).not.toBeNull();
    fin(T0 + 270_000); // ~4,5 dk sonra: efekt beklemesinde
    expect(e.state(T0 + 270_000).pending).toBeNull();
    fin(T0 + 1_800_000);
    expect(e.state(T0 + 1_800_000).pending?.type).toBe('levelUp');
  });
});

describe('gelen kutusu çıktısı', () => {
  const meta = (id: string): ClipMeta => ({
    id,
    createdAt: new Date(T0).toISOString(),
    type: 'bigGift',
    corner: 'Meydan',
    title: '🦁 Aslan geldi!',
    highlights: ['🦁 Aslan (K5)'],
    suggestedCaption: 'x',
    hasGameAudio: true,
    durationSec: 20,
  });

  it('şema doğrulama', () => {
    expect(validateClipMeta(meta('a-1'))).toEqual([]);
    expect(validateClipMeta({ ...meta('a b'), type: 'x', durationSec: 0 })).toEqual(['id', 'type', 'durationSec']);
    expect(clipId(T0, 'levelUp')).toMatch(/^mahalle-20261129-200000-levelUp$/);
  });

  it('mp4 önce, json en son; geçici dosya kalmaz', () => {
    const dir = tmp();
    const inbox = join(dir, 'inbox');
    const src = join(dir, 'x.mp4');
    writeFileSync(src, Buffer.alloc(1000, 1));
    publishToInbox(inbox, src, meta('k1'));
    expect(readdirSync(inbox).sort()).toEqual(['k1.json', 'k1.mp4']);
    const j = JSON.parse(readFileSync(join(inbox, 'k1.json'), 'utf8')) as ClipMeta;
    expect(j.hasGameAudio).toBe(true);
    expect(Object.keys(j)).toEqual(['id', 'createdAt', 'type', 'corner', 'title', 'highlights', 'suggestedCaption', 'hasGameAudio', 'durationSec']);
  });

  it('kaynak yoksa json yazılmaz (yarım çift yok)', () => {
    const dir = tmp();
    expect(() => publishToInbox(join(dir, 'inbox'), join(dir, 'yok.mp4'), meta('k2'))).toThrow();
    expect(readdirSync(join(dir, 'inbox'))).toEqual([]);
  });

  it('şeması bozuk meta yazılmaz', () => {
    const dir = tmp();
    expect(() => publishToInbox(join(dir, 'inbox'), join(dir, 'x.mp4'), { ...meta('k3'), title: '' })).toThrow(/title/);
  });
});

describe('ffmpeg komutları', () => {
  const opts = {
    input: 'in.mp4',
    output: 'out.mp4',
    durationSec: 20,
    title: 'title.png',
    titleSec: 2,
    width: 1080,
    height: 1920,
    fps: 30,
    crf: 20,
    preset: 'veryfast',
    loudnessLufs: -14,
    horizontalMode: 'blur' as const,
    srcWidth: 720,
    srcHeight: 1280,
    hasAudio: true,
    audioTrack: 0,
  };
  it('dikey kaynak: sondan kırp, ölçekle, başlık PNG, loudnorm, faststart', () => {
    const a = buildClipArgs(opts);
    const s = a.join(' ');
    expect(a.slice(a.indexOf('-sseof'), a.indexOf('-sseof') + 2)).toEqual(['-sseof', '-20.00']);
    expect(s).toContain('scale=1080:1920:force_original_aspect_ratio=decrease');
    expect(s).toContain('-loop 1 -t 2.00 -i title.png');
    expect(s).toContain("enable='lt(t,2.00)'");
    expect(s).toContain('[0:a:0]aresample=48000,loudnorm=I=-14');
    expect(s).toContain('-c:v libx264');
    expect(s).toContain('-c:a aac');
    expect(s).toContain('+faststart');
    expect(s).not.toContain('drawtext');
    expect(a.at(-1)).toBe('out.mp4');
  });
  it('yatay kaynak: bulanık arka plan veya orta kırpma', () => {
    expect(videoFilter({ ...opts, srcWidth: 1920, srcHeight: 1080 })).toContain('boxblur');
    expect(videoFilter({ ...opts, srcWidth: 1920, srcHeight: 1080, horizontalMode: 'crop' })).toContain('crop=1080:1920');
  });
  it('başlıksız + sessiz kaynak: anullsrc girişi', () => {
    const s = buildClipArgs({ ...opts, title: null, hasAudio: false }).join(' ');
    expect(s).toContain('anullsrc');
    expect(s).toContain('[1:a]aresample');
    expect(s).not.toContain('-loop');
  });
  it('başlangıçtan kesme (yeniden işleme)', () => {
    const a = buildClipArgs({ ...opts, startSec: 3 });
    expect(a).toContain('-ss');
    expect(a).not.toContain('-sseof');
  });
  it('ffmpeg -i çıktısını çözer', () => {
    const p = parseProbe(`Duration: 00:00:21.53, start: 0.000000, bitrate: 100 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, progressive), 1080x1920 [SAR 1:1 DAR 9:16], 30 fps
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 160 kb/s`);
    expect(p).toEqual({ durationSec: 21.53, width: 1080, height: 1920, audioStreams: 1, videoCodec: 'h264', audioCodec: 'aac' });
  });
  it('başlık HTML kaçışlı', () => {
    expect(titleHtml('<b>Ş</b>', 1080)).toContain('&lt;b&gt;Ş&lt;/b&gt;');
  });
});

describe('OBS mikrofon denetimi', () => {
  type Inp = { inputName: string; inputKind: string; muted?: boolean; vol?: number; tracks?: Record<string, boolean>; reroute?: boolean };
  const mock = (mode: string, recTracks: string, inputs: Inp[], log: string[] = []): ObsCall => {
    return async (req, d) => {
      const name = d?.inputName as string | undefined;
      const inp = inputs.find((i) => i.inputName === name);
      switch (req) {
        case 'GetProfileParameter': {
          const k = `${d?.parameterCategory}.${d?.parameterName}`;
          const v: Record<string, string> = {
            'Output.Mode': mode,
            'AdvOut.RecTracks': recTracks,
            'AdvOut.TrackIndex': '2',
            'AdvOut.RecRBTime': '45',
            'SimpleOutput.RecRBTime': '20',
          };
          return { parameterValue: v[k] ?? null };
        }
        case 'GetInputList':
          return { inputs: inputs.map((i) => ({ inputName: i.inputName, inputKind: i.inputKind })) };
        case 'GetInputMute':
          return { inputMuted: !!inp?.muted };
        case 'GetInputVolume':
          return { inputVolumeMul: inp?.vol ?? 1 };
        case 'GetInputAudioTracks':
          return { inputAudioTracks: inp?.tracks ?? { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true } };
        case 'GetInputSettings':
          return { inputSettings: { reroute_audio: inp?.reroute ?? true } };
        case 'SetInputAudioTracks':
          log.push(`${name}:${JSON.stringify(d?.inputAudioTracks)}`);
          return {};
        default:
          throw new Error(`beklenmeyen ${req}`);
      }
    };
  };
  const game = { inputName: 'Oyun', inputKind: 'browser_source' };

  it('bit maskesi', () => expect(tracksFromMask(5)).toEqual([1, 3]));

  it('Basit mod + açık mikrofon → uyarı; kısa tampon uyarısı', async () => {
    const r = await checkClipAudio(mock('Simple', '1', [game, { inputName: 'Mik', inputKind: 'wasapi_input_capture' }]), {
      autoFix: false,
      neededBufferSec: 35,
    });
    expect(r.ok).toBe(false);
    expect(r.mics[0]?.captured).toBe(true);
    expect(r.warnings.join('\n')).toMatch(/Mik[\s\S]*Basit/);
    expect(r.warnings.join('\n')).toMatch(/20 sn/);
  });

  it('sessize alınmış veya sesi 0 mikrofon → sorun yok', async () => {
    const r = await checkClipAudio(
      mock('Simple', '1', [
        game,
        { inputName: 'Mik', inputKind: 'wasapi_input_capture', muted: true },
        { inputName: 'Mik2', inputKind: 'wasapi_input_capture', vol: 0 },
      ]),
      { autoFix: false, neededBufferSec: 35 },
    );
    expect(r.ok).toBe(true);
  });

  it('Gelişmiş mod: mikrofon yalnızca yayın parçasında → klibe girmez', async () => {
    const r = await checkClipAudio(mock('Advanced', '1', [game, { inputName: 'Mik', inputKind: 'wasapi_input_capture', tracks: { 1: false, 2: true } }]), {
      autoFix: false,
      neededBufferSec: 35,
    });
    expect(r.recordTracks).toEqual([1]);
    expect(r.ok).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it('Gelişmiş mod: mikrofon kayıt parçasında → uyarı; autoFix yalnızca bayrak açıkken düzeltir', async () => {
    const inputs = [game, { inputName: 'Mik', inputKind: 'wasapi_input_capture', tracks: { 1: true, 2: true } }];
    const log: string[] = [];
    const r1 = await checkClipAudio(mock('Advanced', '1', inputs, log), { autoFix: false, neededBufferSec: 35 });
    expect(r1.ok).toBe(false);
    expect(log).toEqual([]);
    const r2 = await checkClipAudio(mock('Advanced', '1', inputs, log), { autoFix: true, neededBufferSec: 35 });
    expect(r2.ok).toBe(true);
    expect(log).toEqual(['Mik:{"1":false}']);
    expect(r2.fixed).toHaveLength(1);
  });

  it('autoFix yayın parçasını bozacaksa dokunmaz', async () => {
    const log: string[] = [];
    // kayıt parçaları 1+2, yayın parçası 2 → mikrofonu çıkarmak yayından da çıkarır
    const r = await checkClipAudio(mock('Advanced', '3', [game, { inputName: 'Mik', inputKind: 'wasapi_input_capture' }], log), {
      autoFix: true,
      neededBufferSec: 35,
    });
    expect(r.ok).toBe(false);
    expect(log).toEqual([]);
  });

  it('tarayıcı kaynağı yoksa / ses OBS üzerinden değilse bilgi uyarısı', async () => {
    const r = await checkClipAudio(mock('Simple', '1', []), { autoFix: false, neededBufferSec: 10 });
    expect(r.warnings.join()).toMatch(/tarayıcı kaynağı/);
    const r2 = await checkClipAudio(mock('Simple', '1', [{ ...game, reroute: false }]), { autoFix: false, neededBufferSec: 10 });
    expect(r2.warnings.join()).toMatch(/Sesi OBS ile kontrol et/);
  });
});

describe('ClipManager', () => {
  it('OBS yokken tetik → "OBS yok" kaydı, günlük sınıra sayılmaz', () => {
    const dir = tmp();
    const cfg = base();
    cfg.output.inboxDir = join(dir, 'inbox');
    cfg.output.workDir = join(dir, 'work');
    let now = T0;
    const m = new ClipManager({ cfg, root: dir, log: silentLogger, db: null, obs: null, corner: () => 'Meydan', likeRate: () => 0, clock: () => now });
    m.onEffect({ name: 'gift', tier: 5, text: 'Lion', data: { units: 29999 } });
    now += 9000;
    m.tick(now);
    const rows = m.store.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'no_obs', corner: 'Meydan', type: 'bigGift' });
    expect(m.status(now).triggers.today).toBe(0);
  });

  it('OBS bağlı: SaveReplayBuffer çağrılır, ReplayBufferSaved yolunu kullanır', async () => {
    const dir = tmp();
    const cfg = base();
    cfg.output.inboxDir = join(dir, 'inbox');
    cfg.output.workDir = join(dir, 'work');
    const calls: string[] = [];
    const handlers = new Map<string, (d: Record<string, unknown>) => void>();
    const obs: ObsLike = {
      status: { connected: true },
      request: async (req) => {
        calls.push(req);
        if (req === 'SaveReplayBuffer') setTimeout(() => handlers.get('ReplayBufferSaved')?.({ savedReplayPath: join(dir, 'yok.mkv') }), 5);
        return {};
      },
      onEvent: (ev, fn) => handlers.set(ev, fn),
    };
    let now = T0;
    const m = new ClipManager({ cfg, root: dir, log: silentLogger, db: null, obs, corner: () => 'Kedi Sokağı', likeRate: () => 0, clock: () => now });
    m.command('clip.manual');
    now += 9000;
    m.tick(now);
    await m.stop();
    expect(calls).toContain('SaveReplayBuffer');
    const r = m.store.list()[0];
    expect(r?.status).toBe('failed');
    expect(r?.error).toMatch(/bulunamadı/);
  });

  const ff = ffmpegPath();
  it.skipIf(!ff || !existsSync(ff))(
    'gerçek kodlama: deneme replay → 1080x1920, ses var, json sonra',
    async () => {
      const dir = tmp();
      const cfg = base();
      cfg.capture.source = 'sample';
      cfg.capture.preRollSec = 2;
      cfg.capture.postRollSec = 1;
      cfg.capture.minDurationSec = 3;
      cfg.output.inboxDir = join(dir, 'inbox');
      cfg.output.workDir = join(dir, 'work');
      cfg.output.width = 360;
      cfg.output.height = 640;
      cfg.output.preset = 'ultrafast';
      cfg.capture.sampleWidth = 180;
      cfg.capture.sampleHeight = 320;
      // başlık PNG'si: tarayıcısız test için ffmpeg ile üretilmiş düz renk PNG
      const png = join(dir, 'ttl.png');
      await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=red@0.8:s=300x60', '-frames:v', '1', png], ff as string);
      let now = T0;
      const m = new ClipManager({
        cfg,
        root: dir,
        log: silentLogger,
        db: null,
        obs: null,
        corner: () => 'Meydan',
        likeRate: () => 0,
        clock: () => now,
        renderTitle: async () => png,
      });
      m.onEffect({ name: 'mahalleLevel', text: 'Komşular', data: { level: 2, levelName: 'Komşular' } });
      now += 2000;
      m.tick(now);
      await m.stop();
      const row = m.store.list()[0];
      expect(row?.error ?? null).toBeNull();
      expect(row?.status).toBe('ready');
      const files = readdirSync(cfg.output.inboxDir).sort();
      expect(files).toHaveLength(2);
      const id = row?.id as string;
      const meta = JSON.parse(readFileSync(join(cfg.output.inboxDir, `${id}.json`), 'utf8')) as ClipMeta;
      expect(validateClipMeta(meta)).toEqual([]);
      expect(meta).toMatchObject({ type: 'levelUp', corner: 'Meydan', title: '🏘️ Mahalle seviye atladı!', hasGameAudio: true, simulated: true });
      const info = await probe(join(cfg.output.inboxDir, `${id}.mp4`), ff as string);
      expect(info.width).toBe(360);
      expect(info.height).toBe(640);
      expect(info.audioStreams).toBe(1);
      expect(info.durationSec).toBeGreaterThan(2.5);
      expect(info.durationSec).toBeLessThan(4);
      expect(existsSync(row?.thumb as string)).toBe(true);
      expect(buildSampleArgs('x', 1, 2, 2)).toContain('lavfi');
    },
    60_000,
  );
});
