import type { ClipType, ClipsConfig } from '../config/clips.js';
import type { Effect } from '../shared/protocol.js';

/**
 * Klip tetik motoru (saf, saat dışarıdan verilir). Olaylar (GameCore efektleri) ve saniyelik beğeni hızı
 * örnekleriyle beslenir; öne çıkan anlarda bir "bekleyen klip" açar, `postRollSec` sonra `poll()` planı döndürür.
 *
 *  - Çakışan tetikler tek klipte birleşir (pencere uzar, maxDurationSec'i aşmaz); tür/başlık en yüksek önceliğe göre.
 *  - Klipler arası bekleme (cooldown) ve günlük üst sınır. El ile klip (manual) ikisini de aşar.
 */

export interface TriggerHit {
  type: ClipType;
  priority: number;
  title: string;
  at: number;
  /** ekran/altyazı vurgusu (nick içermez) */
  highlight: string;
  /** tetik ayrıntısı (tabloya yazılır) */
  data: Record<string, unknown>;
  /** sadece caption.includeNicks açıkken kullanılır */
  nick?: string;
}

export interface ClipPlan {
  type: ClipType;
  title: string;
  highlights: string[];
  nicks: string[];
  hits: TriggerHit[];
  /** ilk tetik anı */
  firstAt: number;
  /** klip penceresi [startAt, saveAt] */
  startAt: number;
  saveAt: number;
  durationSec: number;
  manual: boolean;
}

export interface TriggerState {
  pending: { type: ClipType; title: string; saveInSec: number; hits: number } | null;
  cooldownLeftSec: number;
  today: number;
  dailyMax: number;
  likeBaseline: number;
  likeRate: number;
  skipped: number;
}

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

export function localDayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export class ClipTriggerEngine {
  private pending: ClipPlan | null = null;
  private lastClipAt = Number.NEGATIVE_INFINITY;
  /** olay kuralı başına son kabul edilen an (cooldownSec için) */
  private lastEventAt = new Map<string, number>();
  private day = '';
  private dayCount = 0;
  skipped = 0;
  /** saniyelik beğeni hızı örnekleri (likes/sn, son ~10 sn ortalaması) */
  private rates: { at: number; rate: number }[] = [];
  private firstRateAt: number | null = null;
  private spikeArmed = true;
  private lastRate = 0;
  private gifts: { at: number; coins: number }[] = [];

  constructor(private readonly cfg: ClipsConfig) {}

  /** Açılışta bugünkü klip sayısı (veritabanından). */
  seedToday(count: number, now: number): void {
    this.day = localDayKey(now);
    this.dayCount = count;
  }

  private today(now: number): number {
    const k = localDayKey(now);
    if (k !== this.day) {
      this.day = k;
      this.dayCount = 0;
    }
    return this.dayCount;
  }

  /** Başarısız klip günlük sınırdan düşülür (rules.countFailedInDailyMax = false iken). */
  refund(now: number): void {
    if (this.today(now) > 0) this.dayCount--;
  }

  // ---------- girdiler ----------

  /** Saniyede bir: LikeEngine'in kayan beğeni hızı. */
  sampleLikeRate(rate: number, now: number): void {
    const c = this.cfg.likeSpike;
    this.lastRate = rate;
    if (this.firstRateAt === null) this.firstRateAt = now;
    const horizon = now - c.baselineMinutes * 60_000;
    while (this.rates.length && (this.rates[0] as { at: number }).at < horizon) this.rates.shift();
    // taban: hız penceresinin (10 sn) içindeki örnekler hariç — ani artış kendi tabanını yükseltmesin
    const base = this.baseline(now);
    this.rates.push({ at: now, rate });
    if (!c.enabled) return;
    const threshold = Math.max(c.minPerSec, base * c.multiplier);
    if (!this.spikeArmed) {
      // yeniden kurma: hız eşiğin %70'inin altına inmeli
      if (rate < threshold * 0.7) this.spikeArmed = true;
      return;
    }
    if (now - this.firstRateAt < c.warmupSec * 1000) return;
    // taban için en az 30 örnek (≈ 30 sn) gerekir
    if (this.rates.filter((r) => r.at < now - 10_000).length < 30) return;
    if (rate >= threshold && rate > 0) {
      this.spikeArmed = false;
      this.hit(
        {
          type: 'likeSpike',
          priority: c.priority,
          title: c.title,
          at: now,
          highlight: `Beğeni yağmuru: ${Math.round(rate)}/sn`,
          data: { rate: Math.round(rate * 10) / 10, baseline: Math.round(base * 10) / 10, threshold: Math.round(threshold * 10) / 10 },
        },
        now,
      );
    }
  }

  baseline(now: number): number {
    const cut = now - 10_000;
    return median(this.rates.filter((r) => r.at < cut).map((r) => r.rate));
  }

  /** GameCore efekti. */
  onEffect(e: Effect, now: number): void {
    const cfg = this.cfg;
    if (e.name === 'gift') {
      const tier = Number(e.tier ?? 0);
      const coins = Number(e.data?.units ?? 0) || 0;
      const g = cfg.bigGift;
      if (g.enabled && (tier >= g.minTier || (g.minCoins > 0 && coins >= g.minCoins))) {
        const raw = String(e.text ?? '');
        const label = g.giftLabels[raw] ?? `${g.defaultEmoji} ${raw || 'Büyük hediye'}`.trim();
        const [emoji, ...rest] = label.split(' ');
        const hasEmoji = !!emoji && !/^[\p{L}\p{N}]/u.test(emoji);
        const giftName = hasEmoji ? rest.join(' ') : label;
        const title = g.title
          .replaceAll('{emoji}', hasEmoji ? emoji : g.defaultEmoji)
          .replaceAll('{gift}', giftName)
          .replace(/\s+/g, ' ')
          .trim();
        this.hit({ type: 'bigGift', priority: g.priority, title, at: now, highlight: `${label} (K${tier})`, data: { tier, coins, gift: raw }, nick: e.n }, now);
      }
      const b = cfg.giftBurst;
      if (b.enabled) {
        this.gifts.push({ at: now, coins });
        const from = now - b.windowSec * 1000;
        while (this.gifts.length && (this.gifts[0] as { at: number }).at < from) this.gifts.shift();
        const n = this.gifts.length;
        const sum = this.gifts.reduce((a, x) => a + x.coins, 0);
        // jeton eşiği en az 2 hediyeyle (tek büyük hediye 'yağmur' sayılmaz; o bigGift)
        if ((b.minGifts > 1 && n >= b.minGifts) || (b.minCoins > 0 && n >= 2 && sum >= b.minCoins)) {
          this.gifts = []; // aynı patlama tekrar tetiklemesin
          this.hit(
            {
              type: 'giftBurst',
              priority: b.priority,
              title: b.title,
              at: now,
              highlight: `${n} hediye / ${b.windowSec} sn`,
              data: { gifts: n, coins: sum, windowSec: b.windowSec },
            },
            now,
          );
        }
      }
      return;
    }
    if (e.name === 'duelEnd') {
      const d = cfg.duelEnd;
      const s = e.data?.scores;
      if (!d.enabled || !Array.isArray(s)) return;
      const a = Number(s[0] ?? 0);
      const b2 = Number(s[1] ?? 0);
      const total = a + b2;
      if (total < d.minTotal || total <= 0) return;
      const gap = Math.abs(a - b2) / total;
      if (gap <= d.maxScoreGapRatio) {
        this.hit(
          {
            type: 'duelEnd',
            priority: d.priority,
            title: d.title,
            at: now,
            highlight: `Düello ${a}–${b2}`,
            data: { scores: [a, b2], winner: e.data?.winner ?? null },
          },
          now,
        );
      }
      return;
    }
    if (e.name === 'goal') {
      const g = cfg.likeGoal;
      const idx = Number(e.data?.goalIndex ?? -1);
      if (g.enabled && idx >= g.minGoalIndex) {
        this.hit({ type: 'likeSpike', priority: g.priority, title: g.title, at: now, highlight: `Beğeni hedefi ${idx + 1}`, data: { goalIndex: idx } }, now);
      }
      return;
    }
    for (const ev of cfg.events) {
      if (ev.effect !== e.name) continue;
      const cd = (ev.cooldownSec ?? 0) * 1000;
      if (cd > 0 && now - (this.lastEventAt.get(ev.effect) ?? Number.NEGATIVE_INFINITY) < cd) return;
      const lv = e.data?.level ?? e.data?.stage;
      const name = e.data?.levelName ?? e.data?.stageName ?? e.text;
      const highlight = [lv !== undefined ? `Seviye ${String(lv)}` : '', typeof name === 'string' ? name : ''].filter(Boolean).join(' · ') || ev.title;
      const ok = this.hit(
        { type: ev.type, priority: ev.priority, title: ev.title, at: now, highlight, data: { effect: e.name, level: lv ?? null, name: name ?? null } },
        now,
      );
      if (ok) this.lastEventAt.set(ev.effect, now);
      return;
    }
  }

  /** Paneldeki "Şimdi klip al". Bekleme ve günlük sınırı aşar. */
  manual(now: number): boolean {
    const m = this.cfg.manual;
    return this.hit({ type: 'promo', priority: m.priority, title: m.title, at: now, highlight: 'Operatör anı', data: { manual: true } }, now, true);
  }

  // ---------- karar ----------

  /** Tetik: yeni bekleyen klip açar ya da açık olanla birleştirir. Kabul edildiyse true. */
  hit(h: TriggerHit, now: number, force = false): boolean {
    const cap = this.cfg.capture;
    if (this.pending) {
      const p = this.pending;
      p.hits.push(h);
      if (!p.highlights.includes(h.highlight)) p.highlights.push(h.highlight);
      if (h.nick && !p.nicks.includes(h.nick)) p.nicks.push(h.nick);
      const top = p.hits.reduce((a, b) => (b.priority > a.priority ? b : a));
      p.type = top.type;
      p.title = top.title;
      p.manual ||= force;
      // pencereyi uzat (en fazla maxDurationSec)
      const maxSave = p.startAt + cap.maxDurationSec * 1000;
      p.saveAt = Math.min(maxSave, Math.max(p.saveAt, h.at + cap.postRollSec * 1000));
      p.durationSec = (p.saveAt - p.startAt) / 1000;
      return true;
    }
    if (!force) {
      if (now - this.lastClipAt < this.cfg.rules.cooldownSec * 1000 || this.today(now) >= this.cfg.rules.dailyMax) {
        this.skipped++;
        return false;
      }
    }
    this.today(now);
    this.dayCount++;
    let startAt = h.at - cap.preRollSec * 1000;
    const saveAt = h.at + cap.postRollSec * 1000;
    if (saveAt - startAt < cap.minDurationSec * 1000) startAt = saveAt - cap.minDurationSec * 1000;
    if (saveAt - startAt > cap.maxDurationSec * 1000) startAt = saveAt - cap.maxDurationSec * 1000;
    this.pending = {
      type: h.type,
      title: h.title,
      highlights: [h.highlight],
      nicks: h.nick ? [h.nick] : [],
      hits: [h],
      firstAt: h.at,
      startAt,
      saveAt,
      durationSec: (saveAt - startAt) / 1000,
      manual: force,
    };
    return true;
  }

  /** Pencere kapandıysa planı verir (bir kez). Bekleme bu andan başlar. */
  poll(now: number): ClipPlan | null {
    const p = this.pending;
    if (!p || now < p.saveAt) return null;
    this.pending = null;
    this.lastClipAt = now;
    // birleştirmede kısa kalan pencereyi minimuma tamamla
    const min = this.cfg.capture.minDurationSec * 1000;
    if (p.saveAt - p.startAt < min) p.startAt = p.saveAt - min;
    p.durationSec = Math.round(((p.saveAt - p.startAt) / 1000) * 10) / 10;
    return p;
  }

  state(now: number): TriggerState {
    const p = this.pending;
    return {
      pending: p ? { type: p.type, title: p.title, saveInSec: Math.max(0, Math.round((p.saveAt - now) / 1000)), hits: p.hits.length } : null,
      cooldownLeftSec: Math.max(0, Math.ceil((this.lastClipAt + this.cfg.rules.cooldownSec * 1000 - now) / 1000)),
      today: this.today(now),
      dailyMax: this.cfg.rules.dailyMax,
      likeBaseline: Math.round(this.baseline(now) * 10) / 10,
      likeRate: this.lastRate,
      skipped: this.skipped,
    };
  }
}
