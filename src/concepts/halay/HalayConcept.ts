import type { Concept, ConceptContext, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';
import type { HalaySceneState } from './shared.js';
import defaults from './halay.json' with { type: 'json' };

/**
 * Halay konsepti (şartname §8.2 #1).
 * Sahne: köy meydanı, ortada davul-zurna. `halay` yazan halkaya girer; halka uzadıkça yay şeklinde kıvrılır.
 * Beğeni: tempo ve adım hızı. Kalp yağmurunda "omuz omuza coşma".
 * Hediyeler (sabit, önceden bilinen etkiler):
 *   K1 mendil sallama · K2 öne çıkıp figür · K3 davulcu/zurnacı · K4 gelin-damat girişi · K5 halay başı (10 dk)
 * Topluluk hedefi: her hedefte halay türü (figür seti) değişir.
 */

export type HalayData = typeof defaults;

export function mergeOptions(base: HalayData, opts: Readonly<Record<string, unknown>>): HalayData {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(opts)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v) ? { ...b, ...v } : v;
  }
  return out as HalayData;
}

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');

export class HalayConcept implements Concept {
  readonly id = 'halay';
  displayName = defaults.displayName;
  /** Mahalledeki köşesi */
  cornerName = defaults.cornerName;
  joinKeywords = defaults.joinKeywords;
  roles: RoleDef[] = defaults.roles;
  leadRoleName = defaults.leadRoleName;
  rankNames: Record<string, string> = defaults.rankNames;
  ctaTexts = defaults.ctaTexts;
  giftLegend: string[] = [];

  private data: HalayData = defaults;
  private ctx!: ConceptContext;
  private figureIndex = 0;
  private tempo = 1;
  private targetTempo = 1;
  private rain = false;
  private drummer: { k: string; n: string; until: number } | null = null;
  private zurna: { k: string; n: string; until: number } | null = null;
  private wedding: { n: string; until: number } | null = null;
  private guests: { id: number; until: number }[] = [];
  private guestSeq = 0;
  private readonly mendil = new Map<string, number>();
  private readonly featured = new Map<string, number>();
  private readonly glow = new Map<string, number>();

  async setup(ctx: ConceptContext): Promise<void> {
    this.ctx = ctx;
    this.data = mergeOptions(defaults, ctx.options);
    const d = this.data;
    this.displayName = d.displayName;
    this.cornerName = d.cornerName;
    this.joinKeywords = d.joinKeywords.map((k) => k.toLocaleLowerCase('tr'));
    this.roles = d.roles;
    this.leadRoleName = d.leadRoleName;
    this.rankNames = d.rankNames;
    this.ctaTexts = d.ctaTexts;
    this.giftLegend = (['1', '2', '3', '4', '5'] as const).map((t) => `K${t} ${d.gifts[t].label}`);
    this.tempo = this.targetTempo = d.tempo.base;
  }

  private gift(t: 1 | 2 | 3 | 4 | 5) {
    return this.data.gifts[String(t) as '1'];
  }

  private get figure() {
    const f = this.data.figures;
    return f[this.figureIndex % f.length] as HalayData['figures'][number];
  }

  onJoin(_p: Player): void {
    /* halkaya giriş animasyonu renderer'da (yeni karakter) */
  }

  onLikeBurst(_total: number, rate: number): void {
    const t = this.data.tempo;
    this.targetTempo = Math.min(t.max, (t.base + rate * t.perLikePerSec + (this.rain ? t.rainBoost : 0)) * this.figure.tempo);
  }

  onRainChange(active: boolean): void {
    this.rain = active;
    if (active) this.ctx.effect({ name: 'cosku', text: this.data.texts.cosku });
  }

  onLikeGoal(goalIndex: number): void {
    this.figureIndex = goalIndex + 1;
    this.ctx.effect({ name: 'goal', data: { goalIndex, figure: this.figure.name } });
    this.ctx.announce(fill(this.data.texts.goal, { figur: this.figure.name }));
  }

  onGiftCombo(p: Player, tier: number, repeat: number): void {
    this.ctx.effect({ name: 'combo', k: p.key, n: p.nick, tier, data: { repeat } });
  }

  onGift(p: Player, tier: number, _units: number): void {
    const now = this.ctx.now();
    switch (tier) {
      case 1:
        this.mendil.set(p.key, now + this.gift(1).seconds * 1000);
        this.ctx.effect({ name: 'mendil', k: p.key, n: p.nick, tier });
        break;
      case 2:
        this.featured.set(p.key, now + this.gift(2).seconds * 1000);
        this.ctx.effect({ name: 'featured', k: p.key, n: p.nick, tier });
        break;
      case 3: {
        const until = now + this.gift(3).seconds * 1000;
        // Boş koltuk ya da en eski sahibi değiştir; aynı kişi tekrar gönderirse süresi uzar
        if (this.drummer?.k === p.key) this.drummer.until = until;
        else if (this.zurna?.k === p.key) this.zurna.until = until;
        else if (!this.drummer || (this.zurna && this.drummer.until <= this.zurna.until)) {
          this.drummer = { k: p.key, n: p.nick, until };
          this.ctx.announce(fill(this.data.texts.drummer, { nick: p.nick }));
        } else {
          this.zurna = { k: p.key, n: p.nick, until };
          this.ctx.announce(fill(this.data.texts.zurna, { nick: p.nick }));
        }
        this.ctx.effect({ name: 'confetti', k: p.key, n: p.nick, tier });
        break;
      }
      case 4:
        this.wedding = { n: p.nick, until: now + this.gift(4).seconds * 1000 };
        this.ctx.effect({ name: 'fireworks', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(this.data.texts.wedding, { nick: p.nick }));
        break;
      case 5:
        this.ctx.lockLead(p.key, this.gift(5).seconds * 1000);
        this.ctx.effect({ name: 'legend', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(this.data.texts.lock, { nick: p.nick }));
        break;
    }
  }

  onFollow(p: Player): void {
    this.ctx.effect({ name: 'ribbon', k: p.key, n: p.nick });
  }

  onShare(p: Player): void {
    const now = this.ctx.now();
    const s = this.data.share;
    this.glow.set(p.key, now + s.glowSeconds * 1000);
    for (let i = 0; i < s.guestCount; i++) this.guests.push({ id: ++this.guestSeq, until: now + s.guestSeconds * 1000 });
    if (this.guests.length > 12) this.guests.splice(0, this.guests.length - 12);
    this.ctx.effect({ name: 'share', k: p.key, n: p.nick });
  }

  tick(_dtMs: number): SceneState {
    const now = this.ctx.now();
    this.tempo += (this.targetTempo - this.tempo) * this.data.tempo.smoothing;
    const live = (m: Map<string, number>) => {
      const out: string[] = [];
      for (const [k, until] of m) {
        if (until <= now) m.delete(k);
        else out.push(k);
      }
      return out;
    };
    if (this.drummer && this.drummer.until <= now) this.drummer = null;
    if (this.zurna && this.zurna.until <= now) this.zurna = null;
    if (this.wedding && this.wedding.until <= now) this.wedding = null;
    this.guests = this.guests.filter((g) => g.until > now);
    const f = this.figure;
    const state: HalaySceneState = {
      figure: f.name,
      figureId: f.id,
      figureIndex: this.figureIndex,
      step: f.step as HalaySceneState['step'],
      tempo: Math.round(this.tempo * 100) / 100,
      cosku: this.rain,
      drummer: this.drummer ? { k: this.drummer.k, n: this.drummer.n } : null,
      zurna: this.zurna ? { k: this.zurna.k, n: this.zurna.n } : null,
      wedding: this.wedding,
      guests: this.guests,
      mendil: live(this.mendil),
      featured: live(this.featured),
      glow: live(this.glow),
    };
    return state as unknown as SceneState;
  }

  async teardown(): Promise<void> {
    this.mendil.clear();
    this.featured.clear();
    this.glow.clear();
    this.guests = [];
  }
}
