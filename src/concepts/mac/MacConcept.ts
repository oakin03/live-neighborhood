import type { Concept, ConceptContext, ConceptStore, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';
import {
  F_CAP,
  F_FRESH,
  F_GLOW,
  F_HOT,
  F_LEAD,
  ema,
  emptyLeague,
  footballMinute,
  penaltyScore,
  pressure,
  shorterTeam,
  shotIsGoal,
  teamForText,
  type MacEnd,
  type MacGoalRec,
  type MacLeague,
  type MacChance,
  type MacPen,
  type MacPhase,
  type MacPl,
  type MacPlayerData,
  type MacSceneState,
  type MacShot,
  type MacTeamView,
  type ShotKind,
  type TeamIx,
} from './shared.js';
import defaults from './mac.json' with { type: 'json' };

/**
 * Sokak Maçı (Mahalle köşesi) — iki nötr mahalle takımı arasında beğeniyle oynanan sokak futbolu.
 *
 * Kurallar (hepsi deterministik; rastgelelik sadece görsel):
 *  - "turuncu"/"mor" (mac.json → teams[].keywords) takım seçer; "maç"/"top" kısa takıma yazar. Rakam yok.
 *  - Her takımın beğeni hızı (kaptanın beğenisi çift) + takviyeler → baskı = (R0−R1)/(R0+R1+yumuşatma) → top rakip kaleye kayar.
 *  - Top ceza sahasına (|u| ≥ boxU) girince POZİSYON: 2 sn boyunca iki takımın beğenisi sayılır;
 *    gol ⇔ hücum ≥ savunma × 1,25 + 2 (ekranda canlı). Korner (K2) aynı yarış, hücum ×1,3.
 *  - K3 penaltı: koşu süresince beğeniler sayılır; şut = hücum × 1,5 + 5, kaleci = savunma; gol ⇔ şut ≥ kaleci (ekranda canlı).
 *  - Geride kalan takım (2+ gol) +%25 taraftar desteği alır; son 30 sn top daha hızlı; beraberlikte 30 sn altın gol.
 *  - Maç sonu: galip takımın bu maçta oynayan taraftarlarına kalıcı galibiyet rozeti (ctx.store), maçın yıldızı, lig tablosu.
 *
 * Hediyeler (sabit, ekranda yazılı): K1 tezahürat (8 sn güç) · K2 korner · K3 penaltı (atışı gönderen yapar)
 *   · K4 kaptanlık (maç sonuna kadar, beğenileri çift) + 20 sn güç · K5 final şovu (son golün tekrarı) + Maçın Adamı 10 dk.
 *
 * Klip sistemi için efekt adları: macGoal · macPenalty (başlangıç) · macPenaltyResult · macSave · macEnd · macShow ·
 *   macChance · macKickoff · macHalf · macLastMinute · macGolden · macCorner · macCaptain · macCheer · macFans · macTeam.
 */

export type MacData = typeof defaults;

export function mergeOptions(base: MacData, opts: Readonly<Record<string, unknown>>): MacData {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(opts)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v) ? { ...b, ...v } : v;
  }
  return out as MacData;
}

const fill = (tpl: string, vars: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] !== undefined ? String(vars[k]) : m));

/** ctx.store yoksa bellek içi yedek. */
export function memoryStore(): ConceptStore {
  const players = new Map<string, string>();
  const kv = new Map<string, string>();
  return {
    getPlayer: <T>(k: string) => (players.has(k) ? (JSON.parse(players.get(k) as string) as T) : undefined),
    setPlayer: <T>(k: string, d: T) => void (d === undefined ? players.delete(k) : players.set(k, JSON.stringify(d))),
    get: <T>(k: string) => (kv.has(k) ? (JSON.parse(kv.get(k) as string) as T) : undefined),
    set: <T>(k: string, v: T) => void kv.set(k, JSON.stringify(v)),
  };
}

interface Member {
  t: TeamIx;
  /** son görülen sessionLikes */
  sl: number;
  /** son saniyelerdeki beğeni (azalan) — golü kimin attığını belirler */
  hot: number;
  /** YouTube: son sayılan sohbet zamanı */
  la: number;
  switchAt: number;
  seq: number;
  /** bu maça katılma zamanı */
  joinedAt: number;
}

interface Queued {
  kind: 'corner' | 'pen' | 'show';
  t: TeamIx;
  k: string;
  n: string;
}

interface Boost {
  t: TeamIx;
  until: number;
  rate: number;
}

const other = (t: TeamIx): TeamIx => (t === 0 ? 1 : 0);
const r1 = (x: number) => Math.round(x * 10) / 10;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

export class MacConcept implements Concept {
  readonly id = 'mac';
  displayName = defaults.displayName;
  cornerName = defaults.cornerName;
  joinKeywords: string[] = defaults.joinKeywords;
  roles: RoleDef[] = defaults.roles;
  leadRoleName = defaults.leadRoleName;
  readonly suppressCoreDuel = true;
  rankNames: Record<string, string> = defaults.rankNames;
  ctaTexts: string[] = [...defaults.ctaTexts];
  giftLegend: string[] = [];

  private data: MacData = defaults;
  private ctx!: ConceptContext;
  private store!: ConceptStore;
  private teams!: [MacTeamView, MacTeamView];
  private teamKeywords: string[][] = [[], []];

  private readonly members = new Map<string, Member>();
  private readonly pref = new Map<string, TeamIx>();
  private readonly pdata = new Map<string, MacPlayerData>();
  private readonly dirty = new Set<string>();
  private readonly glow = new Map<string, number>();
  private seq = 0;

  // fizik
  private readonly acc: [number, number] = [0, 0];
  private readonly rate: [number, number] = [0, 0];
  private readonly R: [number, number] = [0, 0];
  private readonly mul: [number, number] = [1, 1];
  private boosts: Boost[] = [];
  private P = 0;
  private u = 0;
  private v = 0.5;
  private lastTotal = -1;
  private anon = 0;
  private readonly cooldown: [number, number] = [0, 0];
  private path: number[] = [];
  private pathAcc = 0;

  // maç
  private phase: MacPhase = 'pre';
  private phaseEnd = 0;
  private resumeAt = 0;
  private clk = 0;
  private half = 1;
  private sc: [number, number] = [0, 0];
  private mn = 0;
  private matchLikes: [number, number] = [0, 0];
  private cap: [string | null, string | null] = [null, null];
  private fans: [number, number] = [0, 0];
  private shot: MacShot | null = null;
  private pen: MacPen | null = null;
  private corner: { t: TeamIx; k: string; n: string } | null = null;
  private chance: (MacChance & { k: string | null; mult: number; ra: number; rd: number }) | null = null;
  private show: { t: TeamIx; n: string } | null = null;
  private last: MacGoalRec | null = null;
  private endInfo: MacEnd | null = null;
  private queue: Queued[] = [];
  private league: MacLeague = emptyLeague();
  private readonly active = new Set<string>();
  private readonly contrib = new Map<string, number>();
  private lmAnnounced = false;
  private readonly comebackOn: [boolean, boolean] = [false, false];
  private leadKey: string | null = null;
  private lastSaveAnnounce = 0;
  private lastCheerAnnounce = 0;

  // görünüm
  private viewAcc = 1e9;
  private saveAcc = 0;
  private plView: MacPl[] = [];
  private cnt: [number, number] = [0, 0];
  private ctaSig = '';

  async setup(ctx: ConceptContext): Promise<void> {
    this.ctx = ctx;
    this.store = (ctx as Partial<ConceptContext>).store ?? memoryStore();
    this.data = mergeOptions(defaults, ctx.options);
    const d = this.data;
    this.displayName = d.displayName;
    this.cornerName = d.cornerName;
    // rakam yok: rakamlar oylama içindir. Takım kelimeleri katılım komutu DEĞİL (onChat'te takım seçer/değiştirir).
    this.joinKeywords = d.joinKeywords.map((k) => k.toLocaleLowerCase('tr')).filter((k) => !/\d/.test(k));
    this.roles = d.roles;
    this.leadRoleName = d.leadRoleName;
    this.rankNames = d.rankNames;
    const tm = d.teams;
    this.teams = [0, 1].map((i) => {
      const t = tm[i] as (typeof tm)[number];
      return { n: t.name, s: t.short, c: t.color, c2: t.trim };
    }) as [MacTeamView, MacTeamView];
    this.teamKeywords = [0, 1].map((i) => (tm[i]?.keywords ?? []).map((k) => k.toLocaleLowerCase('tr')).filter((k) => !/\d/.test(k)));
    this.giftLegend = (['1', '2', '3', '4', '5'] as const).map((t) => `K${t} ${d.gifts[t].label}`);
    const lg = this.store.get<MacLeague>('lig');
    if (lg && lg.v === 1 && Array.isArray(lg.w) && Array.isArray(lg.g))
      this.league = { ...emptyLeague(), ...lg, rec: Array.isArray(lg.rec) ? lg.rec.slice(-5) : [] };
    this.setPhase('pre', d.match.firstMatchDelaySeconds);
    this.refreshCta(true);
  }

  // ------------------------------------------------------------ yardımcılar

  private now(): number {
    return this.ctx.now();
  }

  private setPhase(ph: MacPhase, seconds: number): void {
    this.phase = ph;
    this.phaseEnd = seconds > 0 ? this.now() + seconds * 1000 : 0;
  }

  private teamName(t: TeamIx): string {
    return this.teams[t].n;
  }

  private scoreText(): string {
    return `${this.teams[0].s} ${this.sc[0]}-${this.sc[1]} ${this.teams[1].s}`;
  }

  private pd(key: string, nick = ''): MacPlayerData {
    let d = this.pdata.get(key);
    if (d) return d;
    const s = this.store.getPlayer<MacPlayerData>(key);
    d =
      s && s.v === 1 && (s.t === 0 || s.t === 1)
        ? { v: 1, t: s.t, ...(s.ch ? { ch: 1 as const } : {}), w: s.w | 0, d: s.d | 0, m: s.m | 0, g: s.g | 0, mvp: s.mvp | 0, n: s.n || nick }
        : { v: 1, t: 0, w: 0, d: 0, m: 0, g: 0, mvp: 0, n: nick };
    this.pdata.set(key, d);
    return d;
  }

  private touch(key: string): void {
    this.dirty.add(key);
  }

  private flush(): void {
    for (const k of this.dirty) {
      const d = this.pdata.get(k);
      if (d) this.store.setPlayer(k, d);
    }
    this.dirty.clear();
  }

  /** Aktif katılımcı sayıları (sahnede ya da son 3 dk içinde etkin). */
  private counts(): [number, number] {
    const now = this.now();
    const c: [number, number] = [0, 0];
    for (const [k, m] of this.members) {
      const p = this.ctx.player(k);
      if (!p?.joined) continue;
      if (p.onStage || now - p.lastActiveAt < 180_000) c[m.t]++;
    }
    return c;
  }

  private member(p: Player): Member {
    const have = this.members.get(p.key);
    if (have) return have;
    const stored = this.store.getPlayer<MacPlayerData>(p.key);
    const pref = this.pref.get(p.key);
    const t: TeamIx = pref ?? (stored?.ch && (stored.t === 0 || stored.t === 1) ? stored.t : shorterTeam(this.counts(), this.matchLikes));
    const now = this.now();
    const m: Member = { t, sl: p.sessionLikes, hot: 0, la: p.lastActiveAt, switchAt: 0, seq: ++this.seq, joinedAt: now };
    this.members.set(p.key, m);
    const d = this.pd(p.key, p.nick);
    d.n = p.nick;
    if (d.t !== t) d.t = t;
    if (pref !== undefined) d.ch = 1;
    this.touch(p.key);
    if (this.inMatch()) this.active.add(p.key);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'macTeam', k: p.key, n: p.nick, data: { t, back: stored ? 1 : 0, wins: d.w } });
    return m;
  }

  private inMatch(): boolean {
    return this.phase !== 'pre' && this.phase !== 'end';
  }

  private boostRate(t: TeamIx): number {
    let r = 0;
    for (const b of this.boosts) if (b.t === t) r += b.rate;
    return r;
  }

  private addBoost(t: TeamIx, rate: number, seconds: number): void {
    const now = this.now();
    this.boosts.push({ t, rate, until: now + seconds * 1000 });
    if (this.boosts.length > 40) this.boosts.splice(0, this.boosts.length - 40);
  }

  private boostUntil(t: TeamIx): number {
    let u = 0;
    for (const b of this.boosts) if (b.t === t) u = Math.max(u, b.until);
    return u;
  }

  private addContrib(k: string, x: number): void {
    this.contrib.set(k, (this.contrib.get(k) ?? 0) + x);
  }

  /** Takımın en "sıcak" oyuncusu (son saniyelerde en çok beğeni atan; eşitlikte önce katılan). Sahnedekiler öncelikli. */
  private hottest(t: TeamIx): { k: string; n: string } | null {
    let best: { k: string; n: string; h: number; s: number; st: boolean } | null = null;
    for (const [k, m] of this.members) {
      if (m.t !== t) continue;
      const p = this.ctx.player(k);
      if (!p?.joined) continue;
      const st = p.onStage;
      const better = !best || (st && !best.st) || (st === best.st && (m.hot > best.h || (m.hot === best.h && m.seq < best.s)));
      if (better) best = { k, n: p.nick, h: m.hot, s: m.seq, st };
    }
    return best ? { k: best.k, n: best.n } : null;
  }

  // ------------------------------------------------------------ maç akışı

  private startMatch(): void {
    this.mn++;
    this.sc = [0, 0];
    this.clk = 0;
    this.half = 1;
    this.cap = [null, null];
    this.matchLikes = [0, 0];
    this.active.clear();
    this.contrib.clear();
    this.endInfo = null;
    this.lmAnnounced = false;
    this.comebackOn[0] = this.comebackOn[1] = false;
    this.mul[0] = this.mul[1] = 1;
    this.cooldown[0] = this.cooldown[1] = 0;
    const now = this.now();
    for (const [k, m] of this.members) {
      m.joinedAt = now;
      const p = this.ctx.player(k);
      if (p?.onStage) this.active.add(k);
    }
    this.kickoff();
    this.ctx.announce(fill(this.data.texts.kickoff, { a: this.teamName(0), b: this.teamName(1) }));
  }

  private kickoff(): void {
    this.u = 0;
    this.P = 0;
    this.path = [];
    this.shot = null;
    this.pen = null;
    this.corner = null;
    this.chance = null;
    this.show = null;
    this.setPhase('ko', this.data.match.kickoffSeconds);
    this.ctx.effect({ name: 'macKickoff', data: { match: this.mn, half: this.half } });
  }

  private resume(): void {
    this.phase = 'play';
    this.phaseEnd = 0;
    this.resumeAt = this.now() + 800;
    this.shot = null;
    this.pen = null;
    this.corner = null;
    this.chance = null;
    this.show = null;
  }

  /** Pozisyon / korner: pencere boyunca iki takımın beğenisi sayılır (kaptan çift, takviyeler dahil). */
  private startChance(t: TeamIx, kind: ShotKind, who: { k: string; n: string } | null, mult: number, seconds: number): void {
    const s = who ?? this.hottest(t);
    this.chance = { t, kind, k: s?.k ?? null, n: s?.n ?? '', a: 0, d: 0, need: 0, mult, ra: 0, rd: 0 };
    this.updateChance();
    this.setPhase(kind === 'korner' ? 'corner' : 'chance', seconds);
    if (kind === 'acik') this.ctx.effect({ name: 'macChance', k: s?.k, n: s?.n || undefined, data: { t } });
  }

  private updateChance(): void {
    const c = this.chance;
    if (!c) return;
    const k = this.data.keeper;
    c.a = Math.round(c.ra * c.mult);
    c.d = Math.round(c.rd);
    c.need = Math.round(c.rd * k.saveFactor + k.saveBias);
  }

  /** Pozisyon sonu → şut: gol ⇔ hücum ≥ savunma × kurtarış çarpanı + taban (rastgelelik yok). */
  private shootChance(): void {
    const c = this.chance;
    this.chance = null;
    if (!c) {
      this.resume();
      return;
    }
    const goal = shotIsGoal(c.ra * c.mult, c.rd, this.data.keeper);
    // açık oyunda golü pozisyonun en "sıcak" oyuncusu atar
    const s = c.kind === 'acik' ? (this.hottest(c.t) ?? (c.k ? { k: c.k, n: c.n } : null)) : c.k ? { k: c.k, n: c.n } : null;
    this.shot = {
      t: c.t,
      goal,
      k: s?.k ?? null,
      n: s?.n ?? '',
      kind: c.kind,
      a: Math.round(c.ra * c.mult),
      d: Math.round(c.rd * this.data.keeper.saveFactor + this.data.keeper.saveBias),
    };
    this.setPhase('shot', this.data.physics.shotSeconds);
  }

  private afterShot(): void {
    const s = this.shot;
    if (!s) {
      this.resume();
      return;
    }
    if (s.goal) {
      this.scoreGoal(s);
      return;
    }
    const now = this.now();
    const def = other(s.t);
    this.ctx.effect({ name: 'macSave', data: { t: def, kind: s.kind, shooter: s.n } });
    if (s.kind === 'penalti' || now - this.lastSaveAnnounce > 15_000) {
      this.lastSaveAnnounce = now;
      if (s.kind !== 'penalti') this.ctx.announce(fill(this.data.texts.save, { takim: this.teamName(def) }));
    }
    const cu = this.data.physics.clearU;
    this.u = s.t === 0 ? cu : -cu;
    this.P = 0;
    this.cooldown[s.t] = now + this.data.physics.shotCooldownSeconds * 1000;
    this.resume();
  }

  private scoreGoal(s: MacShot): void {
    const t = s.t;
    this.sc[t]++;
    const min = footballMinute(this.clk, this.dur());
    this.last = { t, n: s.n, k: s.k, kind: s.kind, min, path: this.path.slice(-24) };
    if (s.k) {
      const d = this.pd(s.k, s.n);
      d.g++;
      this.touch(s.k);
      this.addContrib(s.k, this.data.mvp.goalWeight);
      this.active.add(s.k);
    }
    this.ctx.effect({
      name: 'macGoal',
      k: s.k ?? undefined,
      n: s.n || undefined,
      data: { t, team: this.teamName(t), sc: [...this.sc], kind: s.kind, min, half: this.half },
    });
    const T = this.data.texts;
    this.ctx.announce(
      s.n
        ? fill(T.goal, { nick: s.n, takim: this.teamName(t), skor: this.scoreText() })
        : fill(T.goalNoName, { takim: this.teamName(t), skor: this.scoreText() }),
    );
    this.updateComeback();
    this.setPhase('goal', this.data.match.goalSeconds);
  }

  private updateComeback(): void {
    const cb = this.data.comeback;
    for (const t of [0, 1] as TeamIx[]) {
      const on = this.sc[other(t)] - this.sc[t] >= cb.goalGap;
      this.mul[t] = on ? cb.multiplier : 1;
      if (on && !this.comebackOn[t]) this.ctx.announce(fill(this.data.texts.comeback, { takim: this.teamName(t) }));
      this.comebackOn[t] = on;
    }
  }

  private dur(): number {
    return this.data.match.halfSeconds * 2;
  }

  private startPenalty(q: Queued): void {
    const T = this.data.texts;
    this.pen = { t: q.t, k: q.k, n: q.n, pa: 0, pd: 0, sut: 0, kaleci: 0 };
    this.updatePen();
    this.u = q.t === 0 ? 0.88 : -0.88;
    this.P = 0;
    this.setPhase('pen', this.data.gifts['3'].seconds);
    this.ctx.effect({ name: 'macPenalty', k: q.k, n: q.n, data: { t: q.t, team: this.teamName(q.t) } });
    this.ctx.announce(fill(T.penalty, { nick: q.n }));
  }

  private updatePen(): void {
    const p = this.pen;
    if (!p) return;
    const r = penaltyScore(p.pa, p.pd, this.data.gifts['3']);
    p.sut = r.sut;
    p.kaleci = r.kaleci;
  }

  private finishPenalty(): void {
    const p = this.pen;
    if (!p) {
      this.resume();
      return;
    }
    const r = penaltyScore(p.pa, p.pd, this.data.gifts['3']);
    this.shot = { t: p.t, goal: r.goal, k: p.k, n: p.n, kind: 'penalti', a: r.sut, d: r.kaleci };
    const T = this.data.texts;
    this.ctx.effect({ name: 'macPenaltyResult', k: p.k, n: p.n, data: { t: p.t, goal: r.goal, sut: r.sut, kaleci: r.kaleci } });
    this.ctx.announce(fill(r.goal ? T.penaltyGoal : T.penaltySave, { nick: p.n, sut: r.sut, kaleci: r.kaleci }));
    this.setPhase('shot', this.data.gifts['3'].shotSeconds);
  }

  private startQueued(q: Queued): void {
    if (q.kind === 'pen') {
      this.startPenalty(q);
      return;
    }
    if (q.kind === 'corner') {
      this.corner = { t: q.t, k: q.k, n: q.n };
      this.u = q.t === 0 ? 0.97 : -0.97;
      this.P = 0;
      this.startChance(q.t, 'korner', { k: q.k, n: q.n }, this.data.gifts['2'].attackMultiplier, this.data.gifts['2'].seconds);
      this.ctx.effect({ name: 'macCorner', k: q.k, n: q.n, data: { t: q.t } });
      this.ctx.announce(fill(this.data.texts.corner, { takim: this.teamName(q.t), nick: q.n }));
      return;
    }
    this.show = { t: q.t, n: q.n };
    this.setPhase('show', this.data.gifts['5'].showSeconds);
    this.ctx.effect({ name: 'macShow', k: q.k, n: q.n, data: { t: q.t, last: this.last } });
  }

  private endMatch(): void {
    const [a, b] = this.sc;
    const w: TeamIx | null = a === b ? null : a > b ? 0 : 1;
    // kredi: bu maçta oynayan (beğeni/hediye/takım seçimi/sahnede) taraftarlar
    let badges = 0;
    for (const k of this.active) {
      const m = this.members.get(k);
      if (!m) continue;
      const d = this.pd(k);
      d.m++;
      if (w === null) d.d++;
      else if (m.t === w) {
        d.w++;
        badges++;
      }
      this.touch(k);
    }
    // maçın yıldızı: galip takımda (beraberlikte herkes) en yüksek katkı; eşitlikte önce katılan
    let mvp: { k: string; n: string; t: TeamIx; c: number; s: number } | null = null;
    for (const [k, c] of this.contrib) {
      const m = this.members.get(k);
      if (!m || c <= 0) continue;
      if (w !== null && m.t !== w) continue;
      if (!mvp || c > mvp.c || (c === mvp.c && m.seq < mvp.s)) mvp = { k, n: this.ctx.player(k)?.nick ?? this.pd(k).n, t: m.t, c, s: m.seq };
    }
    if (mvp) {
      this.pd(mvp.k).mvp++;
      this.touch(mvp.k);
    }
    const lg = this.league;
    lg.m++;
    if (w === null) lg.d++;
    else lg.w[w]++;
    lg.g[0] += a;
    lg.g[1] += b;
    lg.rec = [...lg.rec, [a, b] as [number, number]].slice(-5);
    this.store.set('lig', lg);
    this.flush();
    this.endInfo = { w, sc: [a, b], mvp: mvp ? { n: mvp.n, t: mvp.t } : null, badges };
    this.ctx.effect({
      name: 'macEnd',
      k: mvp?.k,
      n: mvp?.n,
      data: { w, sc: [a, b], team: w === null ? null : this.teamName(w), mvp: mvp?.n ?? null, badges, match: this.mn },
    });
    const T = this.data.texts;
    this.ctx.announce(w === null ? fill(T.draw, { skor: this.scoreText() }) : fill(T.win, { takim: this.teamName(w), skor: this.scoreText() }));
    if (mvp) this.ctx.announce(fill(T.mvp, { nick: mvp.n }));
    this.cap = [null, null];
    this.setPhase('end', this.data.match.endSeconds);
  }

  // ------------------------------------------------------------ olaylar

  onJoin(p: Player): void {
    this.member(p);
  }

  onLikeBurst(total: number, _rate: number): void {
    if (this.lastTotal < 0) {
      this.lastTotal = total;
      return;
    }
    if (total > this.lastTotal) this.anon += total - this.lastTotal;
    this.lastTotal = total;
  }

  onLikeGoal(goalIndex: number): void {
    this.ctx.effect({ name: 'goal', data: { goalIndex } });
    const max = this.data.share.maxFans;
    this.fans = [Math.min(max, this.fans[0] + 1), Math.min(max, this.fans[1] + 1)];
  }

  onRainChange(active: boolean): void {
    if (active) this.ctx.effect({ name: 'macRain' });
  }

  onGiftCombo(p: Player, tier: number, repeat: number): void {
    this.ctx.effect({ name: 'combo', k: p.key, n: p.nick, tier, data: { repeat } });
  }

  private enqueue(q: Queued): void {
    // aynı kişinin aynı türden bekleyen isteği tekrar eklenmez; kuyruk sınırlı
    if (this.queue.some((x) => x.k === q.k && x.kind === q.kind)) return;
    if (this.queue.length >= this.data.queueMax) return;
    this.queue.push(q);
  }

  onGift(p: Player, tier: number, _units: number): void {
    const m = this.member(p);
    const t = m.t;
    const g = this.data.gifts;
    const T = this.data.texts;
    const now = this.now();
    this.addContrib(p.key, this.data.mvp.giftWeight * Math.max(1, Math.min(5, tier)));
    if (this.inMatch()) this.active.add(p.key);
    switch (tier as 1 | 2 | 3 | 4 | 5) {
      case 1:
        this.addBoost(t, g['1'].rate, g['1'].seconds);
        this.ctx.effect({ name: 'macCheer', k: p.key, n: p.nick, tier, data: { t } });
        if (now - this.lastCheerAnnounce > 6000) {
          this.lastCheerAnnounce = now;
          this.ctx.announce(fill(T.cheer, { nick: p.nick, takim: this.teamName(t) }));
        }
        break;
      case 2:
        this.enqueue({ kind: 'corner', t, k: p.key, n: p.nick });
        this.ctx.effect({ name: 'macGift', k: p.key, n: p.nick, tier, data: { t, kind: 'corner' } });
        break;
      case 3:
        this.enqueue({ kind: 'pen', t, k: p.key, n: p.nick });
        this.ctx.effect({ name: 'macGift', k: p.key, n: p.nick, tier, data: { t, kind: 'pen' } });
        break;
      case 4:
        this.cap[t] = p.key;
        this.addBoost(t, g['4'].rate, g['4'].seconds);
        this.ctx.effect({ name: 'macCaptain', k: p.key, n: p.nick, tier, data: { t } });
        this.ctx.announce(fill(T.captain, { nick: p.nick, takim: this.teamName(t) }));
        break;
      case 5:
        this.ctx.lockLead(p.key, g['5'].seconds * 1000);
        this.enqueue({ kind: 'show', t, k: p.key, n: p.nick });
        this.ctx.effect({ name: 'macGift', k: p.key, n: p.nick, tier, data: { t, kind: 'show' } });
        this.ctx.announce(fill(T.show, { nick: p.nick }));
        break;
    }
    this.viewAcc = 1e9;
  }

  /** "turuncu"/"mor" → takım seç / değiştir (30 sn bekleme). Katılmamış izleyicinin tercihi saklanır. Metin ekrana gitmez. */
  onChat(p: Player, text: string): boolean | void {
    const t = teamForText(text, this.teamKeywords);
    if (t === null) return;
    const now = this.now();
    const m = this.members.get(p.key);
    if (!m) {
      this.pref.set(p.key, t);
      const d = this.pd(p.key, p.nick);
      d.t = t;
      d.ch = 1;
      this.touch(p.key);
      if (p.joined) {
        this.member(p);
        return;
      }
      // takım kelimesi = katılım: çekirdek oyuna alır → onJoin → member() tercihi kullanır
      return true;
    }
    const d = this.pd(p.key, p.nick);
    if (m.t === t) {
      if (!d.ch) {
        d.ch = 1;
        this.touch(p.key);
      }
      return;
    }
    if (m.switchAt && now - m.switchAt < this.data.switchCooldownSeconds * 1000) return;
    const old = m.t;
    m.t = t;
    m.switchAt = now;
    m.hot = 0;
    if (this.cap[old] === p.key) this.cap[old] = null;
    d.t = t;
    d.ch = 1;
    this.touch(p.key);
    if (this.inMatch()) this.active.add(p.key);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'macTeam', k: p.key, n: p.nick, data: { t, switched: 1, wins: d.w } });
  }

  onFollow(p: Player): void {
    this.ctx.effect({ name: 'ribbon', k: p.key, n: p.nick });
  }

  onShare(p: Player): void {
    const m = this.member(p);
    const s = this.data.share;
    this.fans[m.t] = Math.min(s.maxFans, this.fans[m.t] + 1);
    this.addBoost(m.t, s.rate, s.boostSeconds);
    this.glow.set(p.key, this.now() + 6000);
    if (this.inMatch()) this.active.add(p.key);
    this.ctx.effect({ name: 'macFans', k: p.key, n: p.nick, data: { t: m.t, fans: this.fans[m.t] } });
    this.ctx.announce(fill(this.data.texts.share, { nick: p.nick, takim: this.teamName(m.t) }));
    this.viewAcc = 1e9;
  }

  onLeadChange(p: Player | null): void {
    this.leadKey = p?.key ?? null;
    this.viewAcc = 1e9;
  }

  // ------------------------------------------------------------ tick

  /** Üye beğenilerini topla (kaptan çift), YouTube sohbet katılımı, isimsiz beğeniler (iki takıma eşit). */
  private poll(dt: number): void {
    const ph = this.data.physics;
    const capMul = this.data.gifts['4'].captainLikeMultiplier;
    const decay = Math.exp(-dt / 2);
    let attributed = 0;
    for (const [k, m] of this.members) {
      m.hot *= decay;
      const p = this.ctx.player(k);
      if (!p) continue;
      const d = p.sessionLikes - m.sl;
      if (d > 0) {
        m.sl = p.sessionLikes;
        attributed += d;
        this.acc[m.t] += d * (this.cap[m.t] === k ? capMul : 1);
        m.hot += d;
        this.addContrib(k, d);
        if (this.inMatch()) this.active.add(k);
      } else if (d < 0) m.sl = p.sessionLikes;
      if (p.platform === 'youtube' && p.lastActiveAt > 0 && p.lastActiveAt >= m.la + ph.youtubeChatGapSeconds * 1000) {
        m.la = p.lastActiveAt;
        this.acc[m.t] += ph.youtubeChatLikes;
        m.hot += ph.youtubeChatLikes;
        this.addContrib(k, ph.youtubeChatLikes);
        if (this.inMatch()) this.active.add(k);
      }
    }
    // isimsiz (kullanıcısız / takımsız) beğeniler: iki takıma eşit — baskıyı değiştirmez; ani taban senkronu sınırlanır
    const anon = Math.min(Math.max(0, this.anon - attributed), 60 * Math.max(dt, 0.05));
    this.anon = 0;
    if (anon > 0) {
      const half = anon * ph.anonymousShare;
      this.acc[0] += half;
      this.acc[1] += half;
    }
  }

  tick(dtMs: number): SceneState {
    const now = this.now();
    const dt = Math.max(0, Math.min(0.5, dtMs / 1000));
    const ph = this.data.physics;
    const M = this.data.match;
    this.acc[0] = this.acc[1] = 0;
    this.poll(dt);
    if (this.inMatch()) {
      this.matchLikes[0] += this.acc[0];
      this.matchLikes[1] += this.acc[1];
    }
    // beğeni hızı (EMA) → etkili hız → baskı
    this.boosts = this.boosts.filter((b) => b.until > now);
    if (dt > 0) {
      const k = ema(dt, ph.rateTauSeconds);
      for (const t of [0, 1] as TeamIx[]) this.rate[t] += (this.acc[t] / dt - this.rate[t]) * k;
    }
    for (const t of [0, 1] as TeamIx[]) this.R[t] = this.rate[t] * this.mul[t] + this.boostRate(t);
    const target = pressure(this.R[0], this.R[1], ph.softRate);
    this.P += (target - this.P) * ema(dt, ph.pressureTauSeconds);
    if (this.pen && this.phase === 'pen') {
      const t = this.pen.t;
      this.pen.pa += this.acc[t] + this.boostRate(t) * dt;
      this.pen.pd += this.acc[other(t)] + this.boostRate(other(t)) * dt;
      this.updatePen();
    }
    if (this.chance && (this.phase === 'chance' || this.phase === 'corner')) {
      const t = this.chance.t;
      this.chance.ra += this.acc[t] + this.boostRate(t) * dt;
      this.chance.rd += this.acc[other(t)] + this.boostRate(other(t)) * dt;
      this.updateChance();
    }
    const lmSec = M.lastMinuteSeconds;
    const lm = this.inMatch() && ((this.half === 2 && this.dur() - this.clk <= lmSec) || this.half === 3);

    switch (this.phase) {
      case 'pre':
        if (now >= this.phaseEnd) this.startMatch();
        break;
      case 'ko':
        if (now >= this.phaseEnd) this.resume();
        break;
      case 'play': {
        this.clk += dt;
        this.u += this.P * ph.maxSpeed * (lm ? this.data.lastMinute.speedMultiplier : 1) * dt;
        this.u = Math.max(-1, Math.min(1, this.u));
        const s = now / 1000;
        this.v = 0.5 + 0.28 * Math.sin(s * 0.9) + 0.08 * Math.sin(s * 2.3);
        this.pathAcc += dt;
        if (this.pathAcc >= 0.5) {
          this.pathAcc = 0;
          this.path.push(r3(this.u), r3(this.v));
          if (this.path.length > 24) this.path.splice(0, this.path.length - 24);
        }
        if (lm && !this.lmAnnounced && this.half === 2) {
          this.lmAnnounced = true;
          this.ctx.effect({ name: 'macLastMinute', data: { seconds: lmSec } });
          this.ctx.announce(fill(this.data.texts.lastMinute, { sure: lmSec }));
        }
        if (this.half === 1 && this.clk >= M.halfSeconds) {
          this.clk = M.halfSeconds;
          this.setPhase('ht', M.halftimeSeconds);
          this.ctx.effect({ name: 'macHalf', data: { sc: [...this.sc] } });
          this.ctx.announce(fill(this.data.texts.halftime, { skor: this.scoreText() }));
          break;
        }
        if (this.half === 2 && this.clk >= this.dur()) {
          this.clk = this.dur();
          if (this.sc[0] === this.sc[1] && M.goldenGoalSeconds > 0) {
            this.half = 3;
            this.setPhase('gg', M.goldenIntroSeconds);
            this.ctx.effect({ name: 'macGolden', data: { seconds: M.goldenGoalSeconds } });
            this.ctx.announce(this.data.texts.golden);
          } else this.endMatch();
          break;
        }
        if (this.half === 3 && this.clk >= this.dur() + M.goldenGoalSeconds) {
          this.endMatch();
          break;
        }
        if (this.queue.length && now >= this.resumeAt) {
          this.startQueued(this.queue.shift() as Queued);
          break;
        }
        if (this.u >= ph.boxU && now >= this.cooldown[0]) this.startChance(0, 'acik', null, 1, ph.chanceSeconds);
        else if (this.u <= -ph.boxU && now >= this.cooldown[1]) this.startChance(1, 'acik', null, 1, ph.chanceSeconds);
        break;
      }
      case 'shot':
        if (now >= this.phaseEnd) this.afterShot();
        break;
      case 'chance':
      case 'corner':
        if (now >= this.phaseEnd) {
          this.corner = null;
          this.shootChance();
        }
        break;
      case 'pen':
        if (now >= this.phaseEnd) this.finishPenalty();
        break;
      case 'goal':
        if (now >= this.phaseEnd) {
          if (this.half === 3) this.endMatch();
          else this.kickoff();
        }
        break;
      case 'show':
        if (now >= this.phaseEnd) this.resume();
        break;
      case 'ht':
        if (now >= this.phaseEnd) {
          this.half = 2;
          this.kickoff();
          this.ctx.announce(fill(this.data.texts.secondHalf, { skor: this.scoreText() }));
        }
        break;
      case 'gg':
        if (now >= this.phaseEnd) this.kickoff();
        break;
      case 'end':
        if (now >= this.phaseEnd) {
          this.endInfo = null;
          this.setPhase('pre', M.nextSeconds);
        }
        break;
    }

    for (const [k, u] of this.glow) if (u <= now) this.glow.delete(k);
    this.saveAcc += dtMs;
    if (this.saveAcc >= 4000) {
      this.saveAcc = 0;
      this.flush();
    }
    this.viewAcc += dtMs;
    if (this.viewAcc >= 250) {
      this.viewAcc = 0;
      this.buildView(now);
    }
    this.refreshCta(false, lm);
    const state: MacSceneState = {
      v: 1,
      tm: this.teams,
      ph: this.phase,
      pe: this.phaseEnd,
      now,
      clk: r1(this.clk),
      dur: this.dur(),
      half: this.half,
      min: footballMinute(this.clk, this.dur()),
      sc: this.sc,
      b: [r3(this.u), r3(this.phase === 'play' ? this.v : 0.5)],
      P: r3(this.P),
      R: [r1(this.R[0]), r1(this.R[1])],
      mul: this.mul,
      lm,
      bo: [this.boostUntil(0), this.boostUntil(1)],
      cap: this.cap,
      fans: this.fans,
      pl: this.plView,
      shot: this.shot,
      pen: this.pen ? { ...this.pen, pa: Math.round(this.pen.pa), pd: Math.round(this.pen.pd) } : null,
      ch: this.chance ? { t: this.chance.t, kind: this.chance.kind, n: this.chance.n, a: this.chance.a, d: this.chance.d, need: this.chance.need } : null,
      last: this.phase === 'show' ? this.last : this.last ? { ...this.last, path: [] } : null,
      show: this.show,
      corner: this.corner ? { t: this.corner.t, n: this.corner.n } : null,
      end: this.endInfo,
      lg: this.league,
      q: this.queue.length,
      mn: this.mn,
      cnt: this.cnt,
    };
    return state as unknown as SceneState;
  }

  private buildView(now: number): void {
    const stage = this.ctx.stage();
    const rows: { pl: MacPl; s: number }[] = [];
    const hot: [{ k: string; h: number } | null, { k: string; h: number } | null] = [null, null];
    for (const p of stage) {
      const m = this.member(p);
      if (m.hot > 0.5 && (!hot[m.t] || m.hot > (hot[m.t] as { h: number }).h)) hot[m.t] = { k: p.key, h: m.hot };
    }
    for (const p of stage) {
      const m = this.members.get(p.key) as Member;
      let f = 0;
      if (this.cap[m.t] === p.key) f |= F_CAP;
      if (hot[m.t]?.k === p.key) f |= F_HOT;
      if (this.leadKey === p.key) f |= F_LEAD;
      if (now - m.joinedAt < 15_000 && this.mn > 0) f |= F_FRESH;
      if ((this.glow.get(p.key) ?? 0) > now) f |= F_GLOW;
      rows.push({ pl: [p.key, m.t, f, this.pd(p.key, p.nick).w], s: m.t * 1e9 + m.seq });
    }
    rows.sort((a, b) => a.s - b.s);
    this.plView = rows.map((r) => r.pl);
    this.cnt = this.counts();
  }

  private refreshCta(force: boolean, lm = false): void {
    const T = this.data.texts;
    let durum: string;
    if (!this.inMatch()) durum = T.statusIdle;
    else if (lm && this.half === 2) durum = fill(T.statusLast, { sure: Math.max(0, Math.ceil(this.dur() - this.clk)), skor: this.scoreText() });
    else durum = fill(T.statusPlay, { dakika: footballMinute(this.clk, this.dur()), skor: this.scoreText() });
    if (!force && durum === this.ctaSig) return;
    this.ctaSig = durum;
    this.ctaTexts = this.data.ctaTexts.map((t) => t.replaceAll('{durum}', durum));
  }

  // ------------------------------------------------------------ test / teşhis

  teamOf(key: string): TeamIx | null {
    return this.members.get(key)?.t ?? null;
  }

  record(key: string): MacPlayerData | undefined {
    return this.pdata.get(key) ?? this.store?.getPlayer<MacPlayerData>(key);
  }

  get leagueTable(): MacLeague {
    return this.league;
  }

  async teardown(): Promise<void> {
    this.flush();
    this.queue = [];
    this.boosts = [];
    this.glow.clear();
  }
}
