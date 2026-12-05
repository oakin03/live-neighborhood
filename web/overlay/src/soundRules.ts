/**
 * Ses yönetmeninin saf kuralları (DOM/howler yok → vitest ile birim test edilir: tests/soundRules.test.ts).
 * Kurallar: docs/ses-tasarimi.md §5. Meta veri: assets/audio/<köşe>/manifest.json → sounds / groups / globalRules.
 */

/** manifest `sounds.<anahtar>` */
export interface SoundDef {
  category?: string;
  variants: string[];
  gain?: number;
  loop?: boolean;
  minIntervalMs?: number;
  maxPerMinute?: number;
  /** yarım ses (±) */
  pitchJitter?: number;
  /** 0–100 */
  priority?: number;
  /** dB */
  duckMusic?: number;
  group?: string;
  durationMs?: number[];
}

/** grup bütçesi: iki ses arası `minGapMs` (aktiflik düşükse `maxGapMs`'e kadar uzar, ±jitter), kayan 60 sn'de ≤ maxPerMinute */
export interface GroupRule {
  minGapMs?: number;
  maxGapMs?: number;
  /** 0..1 — boşluğa ±oran rastgelelik (kedi: 0,15) */
  gapJitter?: number;
  maxPerMinute?: number;
}

export interface GlobalRules {
  maxVoices: number;
  maxSfxPerSecond: number;
  duckAttackMs: number;
  duckReleaseMs: number;
  /** bu öncelik ve üstü grup / saniye tavanını aşar, dolu ses havuzunda en düşüğü keser */
  bypassPriority: number;
  /** fırtına: saniyede bu kadar istek gelirse `stormMinPriority` altı tamamen susar */
  stormRequestsPerSec: number;
  stormMinPriority: number;
}

export const DEFAULT_GLOBAL: GlobalRules = {
  maxVoices: 4,
  maxSfxPerSecond: 3,
  duckAttackMs: 80,
  duckReleaseMs: 400,
  bypassPriority: 80,
  stormRequestsPerSec: 50,
  stormMinPriority: 30,
};

export type DropReason = 'key-interval' | 'key-minute' | 'group-gap' | 'group-minute' | 'per-second' | 'voices' | 'storm';

export interface Voice {
  key: string;
  priority: number;
  endAt: number;
  /** howler ses kimliği vb. (kurallar kullanmaz) */
  ref?: unknown;
}

export type Decision = { ok: true; preempt: Voice | null } | { ok: false; reason: DropReason };

const MINUTE = 60_000;

/** Kayan pencere sayacı (zaman damgaları, artan sırada) */
export class Window {
  private readonly t: number[] = [];
  constructor(private readonly spanMs: number) {}
  add(now: number): void {
    this.t.push(now);
  }
  count(now: number): number {
    const from = now - this.spanMs;
    let i = 0;
    while (i < this.t.length && (this.t[i] as number) <= from) i++;
    if (i) this.t.splice(0, i);
    return this.t.length;
  }
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * Math.max(0, Math.min(1, t));

/**
 * Bütçe: anahtar + grup + genel tavanlar ve öncelik. `check` karar verir, `commit` çalındığını kaydeder.
 * Düşen ses kuyruğa ALINMAZ (geç gelen ses yanlış olaya ait gibi duyulur).
 */
export class Budget {
  readonly global: GlobalRules;
  private readonly keys = new Map<string, { last: number; win: Window }>();
  private readonly groups = new Map<string, { nextAt: number; win: Window }>();
  private readonly rules = new Map<string, GroupRule>();
  private readonly starts = new Window(1000);
  private readonly requests = new Window(1000);
  /** 0..1 — grup boşluğunu ölçekler (sakin → maxGapMs, kalabalık → minGapMs) */
  activity = 0;

  constructor(global: Partial<GlobalRules> = {}, private readonly rng: () => number = Math.random) {
    this.global = { ...DEFAULT_GLOBAL, ...global };
  }

  setGroup(name: string, rule: GroupRule): void {
    this.rules.set(name, rule);
  }

  clearGroups(): void {
    this.rules.clear();
  }

  group(name: string): GroupRule | undefined {
    return this.rules.get(name);
  }

  /** fırtına modunda mıyız (son 1 sn'deki istek sayısı) */
  storm(now: number): boolean {
    return this.requests.count(now) >= this.global.stormRequestsPerSec;
  }

  check(key: string, def: SoundDef, now: number, voices: readonly Voice[]): Decision {
    this.requests.add(now);
    const g = this.global;
    const pri = def.priority ?? 50;
    const big = pri >= g.bypassPriority;
    if (!big && pri < g.stormMinPriority && this.storm(now)) return { ok: false, reason: 'storm' };
    const ks = this.keys.get(key);
    if (ks) {
      if (def.minIntervalMs && now - ks.last < def.minIntervalMs) return { ok: false, reason: 'key-interval' };
      if (!big && def.maxPerMinute && ks.win.count(now) >= def.maxPerMinute) return { ok: false, reason: 'key-minute' };
    }
    if (!big && def.group) {
      const rule = this.rules.get(def.group);
      const gs = this.groups.get(def.group);
      if (rule && gs) {
        if (now < gs.nextAt) return { ok: false, reason: 'group-gap' };
        if (rule.maxPerMinute && gs.win.count(now) >= rule.maxPerMinute) return { ok: false, reason: 'group-minute' };
      }
    }
    if (!big && this.starts.count(now) >= g.maxSfxPerSecond) return { ok: false, reason: 'per-second' };
    let live = 0;
    let lowest: Voice | null = null;
    for (const v of voices) {
      if (v.endAt <= now) continue;
      live++;
      if (!lowest || v.priority < lowest.priority) lowest = v;
    }
    if (live >= g.maxVoices) {
      if (!big || !lowest) return { ok: false, reason: 'voices' };
      return { ok: true, preempt: lowest };
    }
    return { ok: true, preempt: null };
  }

  commit(key: string, def: SoundDef, now: number): void {
    let ks = this.keys.get(key);
    if (!ks) {
      ks = { last: -Infinity, win: new Window(MINUTE) };
      this.keys.set(key, ks);
    }
    ks.last = now;
    ks.win.add(now);
    this.starts.add(now);
    if (def.group) {
      let gs = this.groups.get(def.group);
      if (!gs) {
        gs = { nextAt: -Infinity, win: new Window(MINUTE) };
        this.groups.set(def.group, gs);
      }
      gs.win.add(now);
      const rule = this.rules.get(def.group);
      if (rule?.minGapMs) gs.nextAt = now + groupGap(rule, this.activity, this.rng());
    }
  }
}

/** grup boşluğu: lerp(maxGap, minGap, aktiflik) × (1 ± jitter) — `r` 0..1 rastgele */
export function groupGap(rule: GroupRule, activity: number, r: number): number {
  const min = rule.minGapMs ?? 0;
  const max = rule.maxGapMs ?? min;
  const base = lerp(max, min, activity);
  const j = rule.gapJitter ?? 0;
  return base * (1 + (r * 2 - 1) * j);
}

/** Varyant dönüşü: aynı dosya art arda asla (tek varyant hariç); son çalınan dışında rastgele */
export class VariantRotator {
  private readonly last = new Map<string, number>();
  constructor(private readonly rng: () => number = Math.random) {}
  next(key: string, n: number): number {
    if (n <= 1) return 0;
    const prev = this.last.get(key) ?? -1;
    let i = Math.floor(this.rng() * (prev >= 0 ? n - 1 : n));
    if (prev >= 0 && i >= prev) i++;
    i = Math.min(n - 1, i);
    this.last.set(key, i);
    return i;
  }
}

/** Tonal kategorilerde (ui/bildirim/kutlama: Sol majör motifi) perde oynaması en çok bu kadar yarım ses */
export const TONAL_JITTER_CAP = 0.3;
const TONAL = new Set(['ui', 'notify', 'celebrate']);

export function jitterSemis(def: SoundDef, r: number): number {
  let j = def.pitchJitter ?? 0;
  if (TONAL.has(def.category ?? '')) j = Math.min(j, TONAL_JITTER_CAP);
  return (r * 2 - 1) * j;
}

export const semisToRate = (s: number): number => 2 ** (s / 12);

// ---------------- müzik kısma (ducking) ----------------

export interface Duck {
  start: number;
  end: number;
  db: number;
}

/** t anındaki tek bir kısmanın derinliği (dB): atak rampası → tutma → bırakma rampası */
export function duckDepth(d: Duck, t: number, attackMs: number, releaseMs: number): number {
  if (t < d.start) return 0;
  const a = attackMs > 0 ? Math.min(1, (t - d.start) / attackMs) : 1;
  if (t <= d.end) return d.db * a;
  // bırakma, tutmanın ulaştığı seviyeden başlar
  const held = attackMs > 0 ? Math.min(1, (d.end - d.start) / attackMs) : 1;
  const r = releaseMs > 0 ? 1 - (t - d.end) / releaseMs : 0;
  return r <= 0 ? 0 : d.db * held * r;
}

/** Çakışan kısmalar toplanmaz, en derini geçerli (üst üste 3 hediye müziği sıfırlamasın) */
export function duckGain(ducks: readonly Duck[], t: number, attackMs: number, releaseMs: number): number {
  let depth = 0;
  for (const d of ducks) depth = Math.max(depth, duckDepth(d, t, attackMs, releaseMs));
  return depth <= 0 ? 1 : 10 ** (-depth / 20);
}

/** Bitmiş kısmaları atar */
export function pruneDucks(ducks: Duck[], t: number, releaseMs: number): void {
  for (let i = ducks.length - 1; i >= 0; i--) if ((ducks[i] as Duck).end + releaseMs < t) ducks.splice(i, 1);
}

// ---------------- Meydan tempo bantları ----------------

export interface TempoVariant {
  key: string;
  bpm: number;
  /** ölçüdeki vuruş (2/4 → 2, 4/4 → 4) */
  beatsPerBar?: number;
  below?: number;
  from?: number;
  to?: number;
  above?: number;
}

function range(v: TempoVariant): [number, number] {
  if (v.below !== undefined) return [-Infinity, v.below];
  if (v.above !== undefined) return [v.above, Infinity];
  return [v.from ?? -Infinity, v.to ?? Infinity];
}

/**
 * Tempo değerine göre bant seçer; histerezis: mevcut bant, sınırını `h` kadar aşılmadıkça korunur
 * (0,69 ↔ 0,71 arası gidip gelen tempo dosyayı her saniye değiştirmesin).
 */
export function pickTempoBand(variants: readonly TempoVariant[], value: number, current: string | null, h: number): string | null {
  if (!variants.length) return null;
  const cur = current ? variants.find((v) => v.key === current) : undefined;
  if (cur) {
    const [lo, hi] = range(cur);
    if (value >= lo - h && value < hi + h) return cur.key;
  }
  for (const v of variants) {
    const [lo, hi] = range(v);
    if (value >= lo && value < hi) return v.key;
  }
  // boşlukta kaldıysa en yakın bant
  let best = variants[0] as TempoVariant;
  let bd = Infinity;
  for (const v of variants) {
    const [lo, hi] = range(v);
    const d = value < lo ? lo - value : value - hi;
    if (d < bd) {
      bd = d;
      best = v;
    }
  }
  return best.key;
}

export const barMs = (bpm: number, beatsPerBar = 4): number => (60_000 / bpm) * beatsPerBar;

/** Döngüde `posMs` konumundan bir sonraki ölçü başına kalan süre (tam ölçü başındaysak 0) */
export function msToNextBar(posMs: number, bpm: number, beatsPerBar = 4): number {
  const b = barMs(bpm, beatsPerBar);
  const r = posMs % b;
  return r < 1 ? 0 : b - r;
}

/**
 * Yeni döngüde başlanacak konum: eski döngüdeki ilerleme oranı korunur (üç tempo aynı ezgiyi paylaşır),
 * yeni döngünün ölçü başına yuvarlanır.
 */
export function alignedStartMs(oldPosMs: number, oldDurMs: number, newDurMs: number, newBpm: number, newBeatsPerBar = 4): number {
  if (oldDurMs <= 0 || newDurMs <= 0) return 0;
  const frac = (((oldPosMs % oldDurMs) + oldDurMs) % oldDurMs) / oldDurMs;
  const b = barMs(newBpm, newBeatsPerBar);
  const bars = Math.max(1, Math.round(newDurMs / b));
  return (Math.floor(frac * bars) % bars) * b;
}

/** Tempo histerezisi + en kısa kalış süresi: bant değişimine izin var mı */
export class TempoGovernor {
  current: string | null = null;
  private since = -Infinity;
  constructor(
    private readonly variants: readonly TempoVariant[],
    private readonly hysteresis = 0.1,
    private readonly minDwellMs = 8000,
  ) {}
  /** yeni bant seçildiyse döner, aksi hâlde null */
  update(value: number, now: number): string | null {
    const want = pickTempoBand(this.variants, value, this.current, this.hysteresis);
    if (!want || want === this.current) return null;
    if (this.current && now - this.since < this.minDwellMs) return null;
    this.current = want;
    this.since = now;
    return want;
  }
  force(key: string, now: number): void {
    this.current = key;
    this.since = now;
  }
}

// ---------------- kombo perdesi ----------------

/** kombo adımı 1 → 0 yarım ses, her adım +1, en çok +7 */
export const comboSemis = (step: number): number => Math.max(0, Math.min(7, step - 1));

// ---------------- dakika sayacı (ölçüm) ----------------

/** grup → son 60 sn çalınan / düşen sayıları (?debug=1 ölçümü) */
export class MinuteStats {
  private readonly played = new Map<string, Window>();
  private readonly dropped = new Map<string, Window>();
  readonly total = new Map<string, { played: number; dropped: number; reasons: Record<string, number> }>();

  add(name: string, ok: boolean, now: number, reason?: string): void {
    const m = ok ? this.played : this.dropped;
    let w = m.get(name);
    if (!w) {
      w = new Window(MINUTE);
      m.set(name, w);
    }
    w.add(now);
    let t = this.total.get(name);
    if (!t) {
      t = { played: 0, dropped: 0, reasons: {} };
      this.total.set(name, t);
    }
    if (ok) t.played++;
    else {
      t.dropped++;
      if (reason) t.reasons[reason] = (t.reasons[reason] ?? 0) + 1;
    }
  }

  perMinute(now: number): Record<string, { played: number; dropped: number }> {
    const out: Record<string, { played: number; dropped: number }> = {};
    for (const [k, w] of this.played) out[k] = { played: w.count(now), dropped: 0 };
    for (const [k, w] of this.dropped) {
      const o = out[k] ?? { played: 0, dropped: 0 };
      o.dropped = w.count(now);
      out[k] = o;
    }
    return out;
  }
}
