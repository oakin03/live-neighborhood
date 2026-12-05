import type { AllConfig } from '../config/types.js';
import type { ConceptContext, ConceptModule } from '../concepts/Concept.js';
import type { AdapterStatus, GameEvent, Platform } from '../types.js';
import type { AudioSettings, Effect, MahalleView, Quality, Snapshot, StageChar } from '../shared/protocol.js';
import { EventBus } from './EventBus.js';
import { Moderation } from './Moderation.js';
import { PlayerRegistry, type Player } from './PlayerRegistry.js';
import { LikeEngine, dayKey } from './LikeEngine.js';
import { VoteScheduler, validIntervalMinutes } from './VoteScheduler.js';
import { ConceptManager } from './ConceptManager.js';
import { ConceptData } from './ConceptData.js';
import { Mahalle } from './Mahalle.js';
import { giftPoints, likePoints, rankFor } from './Economy.js';
import type { Persistence } from './Persistence.js';
import { StatsRecorder } from './stats/recorder.js';
import type { Logger } from '../util/log.js';
import type { Rng } from '../util/random.js';

/**
 * GameCore (şartname §2): durum makinesi. Normalize olayları işler, puan/rütbe/rol hesaplar,
 * beğeni mekaniklerini, oylamayı ve konsepti yönetir; renderer için anlık görüntü (snapshot) üretir.
 */

export interface GameCoreOptions {
  cfg: AllConfig;
  concepts: Map<string, ConceptModule>;
  persistence?: Persistence | null;
  log: Logger;
  clock?: () => number;
  rng?: Rng;
}

const fill = (tpl: string, vars: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
const PLATFORM_CHAR: Record<Platform, StageChar['p']> = { tiktok: 't', youtube: 'y', mock: 'm' };

export class GameCore {
  readonly cfg: AllConfig;
  readonly moderation: Moderation;
  readonly bus: EventBus;
  readonly registry = new PlayerRegistry();
  readonly likes: LikeEngine;
  readonly votes: VoteScheduler;
  readonly concepts: ConceptManager;
  /** Konseptlerin kalıcı verisi (ctx.store) */
  readonly conceptData: ConceptData;
  /** Mahalle: kalıcı dünya (seviye, köşeler) */
  readonly mahalle: Mahalle;
  /** Mahalleye aktarılmış (taban hariç) topluluk beğenisi */
  private mahalleCounted = 0;
  private readonly persistence: Persistence | null;
  /** Komuta Merkezi veri toplayıcısı (kalıcılık kapalıysa yok) */
  private readonly stats: StatsRecorder | null;
  private readonly log: Logger;
  private readonly clock: () => number;

  paused = false;
  quality: Quality;
  audio: AudioSettings;
  overlay = { fps: 0, mem: 0, at: 0 };
  readonly adapters = new Map<Platform, AdapterStatus>();

  private sceneState: unknown = null;
  private lead: { key: string; since: number } | null = null;
  private leadLock: { key: string; until: number } | null = null;
  private legend: { n: string; until: number } | null = null;
  private honor: { nicks: string[]; until: number } = { nicks: [], until: 0 };
  private readonly effectListeners: ((e: Effect) => void)[] = [];
  /** Panel olay akışı (son olaylar; sadece panel için, halka tampon). */
  private readonly panelLog: { at: number; kind: string; n?: string; tier?: number; text?: string }[] = [];
  /** Paneldan girilen özel mola metni (boşsa texts.pause). */
  pauseTextOverride = '';

  private lastTick = 0;
  private lastStage = 0;
  private lastLeadCheck = 0;
  private lastFlush = 0;
  private sessionId: number | null = null;
  private run: { id: number | null; conceptId: string; likes: number; giftUnits: number; joins: number; viewerSum: number; viewerN: number } | null = null;
  readonly session = { startedAt: 0, viewers: 0, peakViewers: 0, giftUnits: 0, events: 0 };

  constructor(o: GameCoreOptions) {
    this.cfg = o.cfg;
    this.log = o.log;
    this.clock = o.clock ?? Date.now;
    this.persistence = o.persistence ?? null;
    this.stats = this.persistence ? new StatsRecorder(this.persistence) : null;
    const now = this.clock();
    this.quality = o.cfg.app.render.quality;
    this.audio = { ...o.cfg.app.audio };
    this.moderation = new Moderation(o.cfg.moderation);
    this.bus = new EventBus(this.moderation, o.cfg.moderation.spam, o.cfg.app.server.maxQueue, this.clock);
    this.likes = new LikeEngine(
      o.cfg.economy,
      {
        onGoal: (idx, goal) => {
          this.log.info(`Topluluk hedefi ${idx + 1} tamam (${goal} beğeni)`);
          this.concepts.active?.onLikeGoal(idx);
        },
        onRainChange: (active) => this.concepts.active?.onRainChange?.(active),
        onDuelStart: () => {
          const d = o.cfg.economy.duel;
          this.announce(
            fill(o.cfg.texts.duelStart ?? '', {
              a: d.teamNames[0],
              b: d.teamNames[1],
              ca: d.teamCommands[0].toUpperCase(),
              cb: d.teamCommands[1].toUpperCase(),
            }),
          );
        },
        onDuelEnd: (winner, scores) => {
          const d = o.cfg.economy.duel;
          this.announce(winner === null ? (o.cfg.texts.duelDraw ?? '') : fill(o.cfg.texts.duelWin ?? '', { takim: d.teamNames[winner] }));
          this.emit({ name: 'duelEnd', data: { winner, scores: [scores[0], scores[1]] } });
        },
      },
      now,
    );
    this.conceptData = new ConceptData(this.persistence, o.log.child('konsept-veri'));
    this.concepts = new ConceptManager(o.concepts, o.cfg.concepts, (id) => this.makeContext(id), o.log.child('konsept'));
    this.mahalle = new Mahalle(
      o.cfg.mahalle,
      this.persistence,
      {
        ids: () => this.concepts.enabledIds(this.clock()),
        activeId: () => this.concepts.active?.id ?? null,
        cornerName: (id) => this.concepts.cornerName(id),
        displayName: (id) => this.concepts.displayName(id),
      },
      (info) => {
        const text = fill(o.cfg.mahalle.levelUpText, { ad: info.name, seviye: info.level, mahalle: o.cfg.mahalle.name });
        this.emit({ name: 'mahalleLevel', text: info.name, data: { level: info.level, levelName: info.name, mahalle: o.cfg.mahalle.name, announce: text } });
        this.announce(text);
      },
      o.log.child('mahalle'),
    );
    this.concepts.onSwitched((prev, next) => this.onConceptSwitched(prev, next));
    this.votes = new VoteScheduler(
      o.cfg.vote,
      {
        enabledIds: (t) => this.concepts.enabledIds(t),
        activeId: () => this.concepts.active?.id ?? null,
        displayName: (id) => this.concepts.displayName(id),
        weight: (id) => this.concepts.weight(id),
        aliases: (id) => {
          const out: string[] = [];
          const cn = this.concepts.cornerName(id);
          if (cn) out.push(cn);
          if (this.mahalle.enabled) out.push(this.mahalle.cornerName(id));
          return out;
        },
        onWinner: (id) => {
          this.concepts.requestSwitch(id, this.clock());
        },
        onResult: (r) => {
          if (this.persistence && this.sessionId !== null) {
            const voteId = this.persistence.recordVote(this.sessionId, r.at, r.candidates, r.winner, r.totalVotes);
            this.stats?.vote(voteId, r);
          }
          this.emit({ name: 'voteResult', data: { winner: r.winner } });
        },
        onStart: () => this.emit({ name: 'voteStart' }),
        rng: o.rng,
        log: o.log.child('oylama'),
      },
      now,
    );
    // operatörün son girdiği oylama aralığı / otomatik köşe değişimi kalıcıdır (yeni varsayılan)
    const savedInterval = Number(this.persistence?.getAppState(VOTE_INTERVAL_KEY) ?? Number.NaN);
    if (validIntervalMinutes(savedInterval)) this.votes.setIntervalMinutes(savedInterval, now);
    if (this.persistence?.getAppState(VOTE_AUTO_KEY) === '0') this.votes.setAutoRotate(false, now);
    this.onEffect((e) => this.logForPanel(e));
  }

  // ---------- yaşam döngüsü ----------

  async init(platformLabel: string): Promise<void> {
    const now = this.clock();
    this.session.startedAt = now;
    this.lastTick = this.lastStage = this.lastLeadCheck = this.lastFlush = now;
    if (this.persistence) {
      for (const b of this.persistence.bannedPlayers()) this.bus.ban(b.key);
      this.sessionId = this.persistence.startSession(platformLabel, now);
      this.stats?.setSession(this.sessionId);
      // Günün Kalp Ustası: bir önceki günün en çok beğeni atanları açılışta onur turu yapar
      const prevDay = this.persistence.lastDayBefore(dayKey(now));
      const hm = this.cfg.economy.heartMaster;
      if (prevDay && hm.topN > 0) {
        const top = this.persistence.topDaily(prevDay, 'likes', hm.topN);
        if (top.length) {
          this.honor = { nicks: top.map((t) => t.nick), until: now + hm.honorTourSeconds * 1000 };
          this.announce(this.cfg.texts.honor ?? '');
        }
      }
    }
    await this.concepts.startFirstAvailable(this.cfg.concepts.startWith, now);
  }

  async shutdown(): Promise<void> {
    const now = this.clock();
    this.flush(now);
    this.endRun(now);
    if (this.persistence && this.sessionId !== null) {
      this.persistence.updateSession(this.sessionId, {
        endedAt: now,
        peakViewers: this.session.peakViewers,
        totalLikes: this.likes.total,
        totalGiftUnits: this.session.giftUnits,
      });
    }
    await this.concepts.active?.teardown();
  }

  private makeContext(id: string): ConceptContext {
    return {
      store: this.conceptData.scoped(id),
      mahalle: () => this.mahalleView(),
      options: this.cfg.concepts.options[id] ?? {},
      log: this.log.child(id),
      now: () => this.clock(),
      effect: (e) => this.emit(e),
      announce: (text) => this.announce(text),
      lockLead: (key, ms) => {
        this.leadLock = { key, until: this.clock() + ms };
        this.checkLead(this.clock());
      },
      stage: () => this.registry.onStage(),
      player: (key) => this.registry.get(key),
    };
  }

  private onConceptSwitched(_prev: string | null, next: string): void {
    const now = this.clock();
    this.endRun(now);
    this.run = { id: null, conceptId: next, likes: 0, giftUnits: 0, joins: 0, viewerSum: 0, viewerN: 0 };
    if (this.persistence && this.sessionId !== null) this.run.id = this.persistence.startConceptRun(this.sessionId, next, now);
    this.stats?.runStarted(this.run.id, next, now);
    this.votes.resetTimer(now);
    // Liderlik konsepte bağlı değil; aynı kişi yeni konseptte de lider (sadece ad değişir)
    this.concepts.active?.onLeadChange?.(this.lead ? (this.registry.get(this.lead.key) ?? null) : null);
  }

  private endRun(now: number): void {
    const r = this.run;
    if (r) this.stats?.runEnded(now);
    if (r && r.id !== null && this.persistence) {
      this.persistence.endConceptRun(r.id, {
        endedAt: now,
        likes: r.likes,
        giftUnits: r.giftUnits,
        joins: r.joins,
        avgViewers: r.viewerN ? r.viewerSum / r.viewerN : 0,
      });
    }
    this.run = null;
  }

  // ---------- efektler ----------

  onEffect(fn: (e: Effect) => void): void {
    this.effectListeners.push(fn);
  }

  emit(e: Effect): void {
    for (const fn of this.effectListeners) fn(e);
  }

  private static readonly PANEL_LOG_KINDS = new Set([
    'gift',
    'ribbon',
    'share',
    'member',
    'lead',
    'goal',
    'voteStart',
    'voteResult',
    'duelEnd',
    'cosku',
    'legend',
    'mahalleLevel',
  ]);

  private logForPanel(e: Effect): void {
    if (!GameCore.PANEL_LOG_KINDS.has(e.name)) return;
    const text = e.name === 'mahalleLevel' ? `${String(e.data?.level ?? '')}. ${e.text ?? ''}` : e.name === 'voteResult' ? String(e.data?.winner ?? '') : e.name === 'goal' ? String(Number(e.data?.goalIndex ?? 0) + 1) : e.text;
    this.panelLog.push({ at: this.clock(), kind: e.name, n: e.n, tier: e.tier, text });
    if (this.panelLog.length > 60) this.panelLog.splice(0, this.panelLog.length - 60);
  }

  announce(text: string): void {
    if (text) this.emit({ name: 'announce', text });
  }

  setAdapterStatus(s: AdapterStatus): void {
    this.adapters.set(s.platform, s);
  }

  // ---------- olay işleme ----------

  private player(ev: { user: { key: string; nick: string; avatarUrl?: string }; platform: Platform }, now: number): Player {
    const existed = this.registry.get(ev.user.key);
    const p = this.registry.getOrCreate(ev.user, ev.platform, now);
    if (!existed && this.persistence) {
      const s = this.persistence.loadPlayer(p.key);
      if (!s) this.stats?.newPlayer(this.concepts.active?.id ?? null, now);
      if (s) {
        p.storedPoints = s.total_points;
        p.follower = s.follower === 1;
        try {
          for (const b of JSON.parse(s.badges || '[]') as string[]) p.badges.add(b);
        } catch {
          /* bozuk rozet listesi yoksay */
        }
      }
    }
    return p;
  }

  private joinGame(p: Player, now: number, viaCommand: boolean): void {
    if (viaCommand && !p.joinPointsGiven) {
      p.joinPointsGiven = true;
      this.registry.addPoints(p, this.cfg.economy.joinPoints, now);
    }
    if (this.registry.join(p, now)) {
      if (this.run) this.run.joins++;
      this.concepts.active?.onJoin(p);
    }
  }

  private autoJoin(kind: 'like' | 'gift' | 'follow' | 'share' | 'member', p: Player, now: number): void {
    if (this.cfg.economy.autoJoinOn.includes(kind)) this.joinGame(p, now, false);
  }

  handle(ev: GameEvent): void {
    const now = this.clock();
    const eco = this.cfg.economy;
    const concept = this.concepts.active;
    this.session.events++;
    this.stats?.event(ev, concept?.id ?? null, now);
    switch (ev.kind) {
      case 'chat': {
        const p = this.player(ev, now);
        p.lastActiveAt = now;
        const text = ev.text.trim().toLocaleLowerCase('tr');
        if (this.votes.handleChat(p.key, text)) return;
        if (this.likes.joinTeam(p, text)) {
          this.joinGame(p, now, false);
          return;
        }
        const first = text.split(/\s+/)[0] ?? '';
        if (concept && (concept.joinKeywords.includes(text) || concept.joinKeywords.includes(first))) {
          this.joinGame(p, now, true);
          return;
        }
        // Konsepte özel komutlar (ör. kedi: "cins sarman"). Metin ekranda gösterilmez (§11).
        if (concept?.onChat?.(p, text) === true) this.joinGame(p, now, true);
        return;
      }
      case 'like': {
        if (ev.user) {
          const p = this.player({ user: ev.user, platform: ev.platform }, now);
          this.autoJoin('like', p, now);
          const r = likePoints(p.likeRemainder, ev.count, eco);
          p.likeRemainder = r.remainder;
          this.registry.addPoints(p, r.points, now);
          p.sessionLikes += ev.count;
          p.dirty.likes += ev.count;
          this.likes.addLikes(ev.count, now, p, ev.platform);
          this.votes.addLikes(p.key, ev.count);
        } else {
          this.likes.addLikes(ev.count, now, undefined, ev.platform);
        }
        if (this.run) this.run.likes += ev.count;
        if (ev.total !== undefined) this.likes.syncTotal(ev.total, now, ev.platform);
        return;
      }
      case 'gift': {
        const p = this.player(ev, now);
        this.autoJoin('gift', p, now);
        const pts = giftPoints(ev.tier, ev.units, eco);
        this.registry.addPoints(p, pts, now);
        p.sessionGiftUnits += ev.units;
        p.dirty.giftUnits += ev.units;
        p.lastGiftAt = now;
        p.lastGiftTier = Math.max(ev.tier, p.lastGiftTier);
        p.lastActiveAt = now;
        this.session.giftUnits += ev.units;
        if (this.run) this.run.giftUnits += ev.units;
        this.votes.addGift(p.key, ev.tier, Math.max(1, ev.repeat));
        this.emit({ name: 'gift', k: p.key, n: p.nick, tier: ev.tier, text: ev.rawName, data: { repeat: ev.repeat, points: pts, units: ev.units } });
        if (ev.tier >= 5) this.legend = { n: p.nick, until: now + eco.legendHighlightSeconds * 1000 };
        concept?.onGift(p, ev.tier, ev.units);
        return;
      }
      case 'giftCombo': {
        const p = this.player(ev, now);
        concept?.onGiftCombo?.(p, ev.tier, ev.repeat);
        return;
      }
      case 'follow': {
        const p = this.player(ev, now);
        this.autoJoin('follow', p, now);
        if (!p.follower) {
          p.follower = true;
          p.dirty.flags = true;
          this.registry.addPoints(p, eco.followPoints, now);
        }
        p.lastActiveAt = now;
        concept?.onFollow(p);
        return;
      }
      case 'share': {
        const p = this.player(ev, now);
        this.autoJoin('share', p, now);
        this.registry.addPoints(p, eco.sharePoints, now);
        p.glowUntil = now + eco.share.glowSeconds * 1000;
        p.lastActiveAt = now;
        concept?.onShare(p);
        return;
      }
      case 'member': {
        const p = this.player(ev, now);
        this.autoJoin('member', p, now);
        if (!p.member) {
          p.member = true;
          this.registry.addPoints(p, eco.memberPoints, now);
        }
        this.emit({ name: 'member', k: p.key, n: p.nick });
        return;
      }
      case 'join':
        return; // izleyici yayına girdi: oyuna katılım yorumla olur
      case 'viewers': {
        this.session.viewers = ev.count;
        this.session.peakViewers = Math.max(this.session.peakViewers, ev.count);
        if (this.run) {
          this.run.viewerSum += ev.count;
          this.run.viewerN++;
        }
        return;
      }
    }
  }

  // ---------- liderlik ----------

  private checkLead(now: number): void {
    const eco = this.cfg.economy;
    let candidate: Player | null = null;
    if (this.leadLock && this.leadLock.until > now) candidate = this.registry.get(this.leadLock.key) ?? null;
    else {
      this.leadLock = null;
      candidate = this.registry.topInWindow(now, eco.leadRoleWindowMinutes * 60_000, eco.leadRoleMinPoints);
    }
    const cur = this.lead?.key ?? null;
    if ((candidate?.key ?? null) === cur) return;
    this.lead = candidate ? { key: candidate.key, since: now } : null;
    if (candidate) {
      const rol = (this.concepts.active?.leadRoleName ?? '').toLocaleUpperCase('tr');
      this.announce(fill(this.cfg.texts.leadAnnounce ?? '', { nick: candidate.nick, rol }));
      this.emit({ name: 'lead', k: candidate.key, n: candidate.nick });
    }
    this.concepts.active?.onLeadChange?.(candidate);
  }

  // ---------- tick ----------

  tick(now = this.clock()): void {
    const dt = Math.max(0, now - this.lastTick);
    this.lastTick = now;
    this.bus.drain(this.cfg.app.server.eventDrainPerTick, (e) => this.handle(e));

    this.syncMahalle();
    this.likes.tick(now);
    this.likes.decayEnergy(this.registry.onStage(), now, dt);
    this.concepts.tick(now);
    const busy = this.concepts.transitioning || this.paused;
    this.votes.tick(now, !busy && this.likes.duel?.phase !== 'running');
    this.likes.tickDuel(now, !busy && !this.votes.active && !this.concepts.active?.suppressCoreDuel, this.registry.all());

    if (now - this.lastStage >= this.cfg.app.server.stageRecomputeSeconds * 1000) {
      this.lastStage = now;
      const eco = this.cfg.economy;
      this.registry.recomputeStage(now, {
        maxVisible: this.cfg.app.render.maxVisibleCharacters,
        recentActivityMs: eco.stage.recentActivitySeconds * 1000,
        idleMs: eco.energy.idleSecondsBeforeDecay * 1000,
        maxSwaps: eco.stage.maxSwapsPerRecompute,
      });
    }
    if (now - this.lastLeadCheck >= this.cfg.economy.leadRoleCheckSeconds * 1000) {
      this.lastLeadCheck = now;
      this.checkLead(now);
    }
    const c = this.concepts.active;
    if (c) {
      c.onLikeBurst(this.likes.total, this.likes.rate(now));
      this.sceneState = c.tick(dt);
    }
    if (this.persistence && now - this.lastFlush >= this.cfg.app.persistence.flushSeconds * 1000) {
      this.lastFlush = now;
      this.flush(now);
    }
  }

  /** LikeEngine'in yeni saydığı (taban senkronu hariç) topluluk beğenilerini mahalleye aktarır. */
  private syncMahalle(): void {
    const counted = this.likes.total - this.likes.baselineLikes;
    if (counted > this.mahalleCounted) {
      this.mahalle.addLikes(counted - this.mahalleCounted);
      this.mahalleCounted = counted;
    }
  }

  mahalleView(): MahalleView | null {
    return this.mahalle.view();
  }

  flush(now: number): void {
    this.conceptData.flush(now);
    try {
      this.stats?.flush(now);
    } catch (err) {
      this.log.error(`İstatistik yazılamadı: ${(err as Error).message}`);
    }
    this.syncMahalle();
    this.mahalle.flush(now);
    if (!this.persistence) return;
    const rows = this.registry.takeDirty().map(({ player: p, points, likes, giftUnits }) => ({
      key: p.key,
      platform: p.platform,
      nick: p.nick,
      points,
      likes,
      giftUnits,
      follower: p.follower,
      badges: [...p.badges],
    }));
    try {
      this.persistence.flushPlayers(rows, now, dayKey(now));
      if (this.sessionId !== null)
        this.persistence.updateSession(this.sessionId, {
          peakViewers: this.session.peakViewers,
          totalLikes: this.likes.total,
          totalGiftUnits: this.session.giftUnits,
        });
    } catch (err) {
      this.log.error(`Kalıcılık yazılamadı: ${(err as Error).message}`);
    }
  }

  // ---------- anlık görüntü ----------

  rankPoints(p: Player): number {
    return this.cfg.economy.rankBasis === 'total' ? p.storedPoints + p.sessionPoints : p.sessionPoints;
  }

  snapshot(now = this.clock()): Snapshot {
    const c = this.concepts.active;
    const names = c?.rankNames ?? {};
    const render = this.cfg.app.render;
    const stage: StageChar[] = this.registry.onStage().map((p) => {
      const r = rankFor(this.rankPoints(p), this.cfg.economy.ranks, names);
      const ch: StageChar = {
        k: p.key,
        n: p.nick,
        p: PLATFORM_CHAR[p.platform],
        r: r.name,
        ri: r.index,
        e: Math.round(p.energy * 100) / 100,
        f: p.follower,
        s: p.specialUntil > now,
        t: p.team,
        b: p.badges.size,
      };
      if (render.showAvatars && p.avatarUrl && p.lastGiftTier >= render.avatarMinTier) ch.a = p.avatarUrl;
      return ch;
    });
    const lead = this.lead ? this.registry.get(this.lead.key) : undefined;
    const queue = this.registry.queueCount();
    const waiting = ![...this.adapters.values()].some((a) => a.state === 'connected');
    const vote = this.votes.view(now);
    const mahalle = this.mahalle.view();
    const snap: Snapshot = {
      now,
      conceptId: c?.id ?? '',
      conceptName: c?.displayName ?? '',
      leadRoleName: c?.leadRoleName ?? '',
      waiting,
      waitingText: this.cfg.texts.waiting ?? '',
      paused: this.paused,
      pauseText: this.pauseTextOverride || (this.cfg.texts.pause ?? ''),
      quality: this.quality,
      likes: this.likes.view(now),
      cta: c ? this.likes.cta(c.ctaTexts, now) : '',
      stage,
      queue,
      queueText: queue > 0 ? fill(this.cfg.texts.queue ?? '', { n: queue.toLocaleString('tr-TR') }) : '',
      lead: lead ? { k: lead.key, n: lead.nick } : null,
      legend: this.legend && this.legend.until > now ? this.legend : null,
      leaderboard: this.registry.leaderboard(5).map((p) => ({ n: p.nick, pts: Math.round(p.sessionPoints) })),
      scene: c ? this.sceneState : null,
      vote: vote.phase === 'voting' || vote.phase === 'result' ? vote : null,
      duel: this.likes.duelView(),
      transition: this.concepts.transitionView(now),
      honor: this.honor.until > now ? this.honor.nicks : [],
      giftLegend: c?.giftLegend ?? [],
      audio: this.audio,
    };
    if (mahalle) snap.mahalle = mahalle;
    return snap;
  }

  // ---------- operatör komutları ----------

  /** Panel komutları. İşlendiyse true. */
  command(cmd: string, args: Record<string, unknown> = {}): boolean {
    const now = this.clock();
    switch (cmd) {
      case 'ban': {
        const key = String(args.key ?? '');
        if (!key) return false;
        const p = this.registry.get(key);
        this.bus.ban(key);
        this.registry.remove(key);
        if (this.lead?.key === key) this.lead = null;
        this.persistence?.setBanned(key, true, p?.nick ?? String(args.nick ?? ''), p?.platform ?? key.split(':')[0]);
        this.log.info(`Yasaklandı: ${p?.nick ?? key}`);
        return true;
      }
      case 'unban': {
        const key = String(args.key ?? '');
        this.bus.unban(key);
        this.persistence?.setBanned(key, false);
        return true;
      }
      case 'concept.switch':
        return this.concepts.requestSwitch(String(args.id ?? ''), now);
      case 'vote.start':
        return this.votes.start(now);
      case 'vote.cancel':
        this.votes.cancel(now);
        return true;
      case 'vote.setInterval': {
        const m = Number(args.minutes);
        if (!this.votes.setIntervalMinutes(m, now)) return false;
        this.persistence?.setAppState(VOTE_INTERVAL_KEY, String(this.votes.intervalMinutes), now);
        if (typeof args.autoRotate === 'boolean') {
          this.votes.setAutoRotate(args.autoRotate, now);
          this.persistence?.setAppState(VOTE_AUTO_KEY, args.autoRotate ? '1' : '0', now);
        }
        return true;
      }
      case 'vote.autoRotate': {
        const on = Boolean(args.on);
        this.votes.setAutoRotate(on, now);
        this.persistence?.setAppState(VOTE_AUTO_KEY, on ? '1' : '0', now);
        return true;
      }
      case 'duel.start':
        return this.likes.startDuel(now, this.registry.all());
      case 'duel.stop':
        this.likes.endDuel(now, this.registry.all());
        return true;
      case 'pause':
        this.paused = Boolean(args.on);
        if (typeof args.text === 'string') this.pauseTextOverride = args.text.trim().slice(0, 80);
        return true;
      case 'quality':
        if (args.value === 'low' || args.value === 'medium' || args.value === 'high') this.quality = args.value;
        return true;
      case 'audio':
        if (typeof args.musicVolume === 'number') this.audio.musicVolume = clamp01(args.musicVolume);
        if (typeof args.sfxVolume === 'number') this.audio.sfxVolume = clamp01(args.sfxVolume);
        if (typeof args.muted === 'boolean') this.audio.muted = args.muted;
        return true;
      case 'announce':
        this.announce(String(args.text ?? '').slice(0, 120));
        return true;
      default:
        return false;
    }
  }

  // ---------- panel durumu ----------

  panelState(now = this.clock()) {
    const top = this.persistence ? this.persistence.topDaily(dayKey(now), 'likes', this.cfg.economy.heartMaster.topN) : [];
    const rankNames = this.concepts.active?.rankNames ?? {};
    const recent = this.registry.recent(this.cfg.app.panel.recentParticipants).map((p) => ({
      k: p.key,
      n: p.nick,
      p: p.platform,
      pts: Math.round(p.sessionPoints),
      likes: p.sessionLikes,
      onStage: p.onStage,
      joined: p.joined,
      rank: rankFor(this.rankPoints(p), this.cfg.economy.ranks, rankNames).name,
      gifts: p.sessionGiftUnits,
      follower: p.follower,
    }));
    const vote = this.votes.view(now);
    return {
      now,
      uptimeSec: Math.round((now - this.session.startedAt) / 1000),
      adapters: [...this.adapters.values()],
      viewers: this.session.viewers,
      peakViewers: this.session.peakViewers,
      likes: this.likes.view(now),
      bus: { ...this.bus.stats, eventsPerSec: Math.round(this.bus.eventsPerSec() * 10) / 10 },
      overlay: this.overlay,
      server: { rssMb: Math.round(process.memoryUsage().rss / 1e6), heapMb: Math.round(process.memoryUsage().heapUsed / 1e6) },
      concept: {
        active: this.concepts.active?.id ?? null,
        name: this.concepts.active?.displayName ?? '',
        enabled: this.concepts.enabledIds(now).map((id) => ({ id, name: this.concepts.displayName(id), corner: this.mahalle.cornerName(id) })),
        broken: [...this.concepts.broken],
        transitioning: this.concepts.transitioning,
        transition: this.concepts.transitionView(now),
      },
      mahalle: this.mahalle.view(),
      vote: { ...vote, nextVoteAt: this.votes.nextVoteAt, intervalMinutes: this.votes.intervalMinutes, autoRotate: this.votes.autoRotate },
      duel: this.likes.duelView(),
      players: { total: this.registry.size, joined: this.registry.joinedCount(), stage: this.registry.onStage().length, queue: this.registry.queueCount() },
      lead: this.lead ? (this.registry.get(this.lead.key)?.nick ?? null) : null,
      recent,
      banned: this.persistence ? this.persistence.bannedPlayers() : this.bus.bannedKeys().map((k) => ({ key: k, nick: k })),
      heartMasters: top,
      paused: this.paused,
      pauseText: this.pauseTextOverride || (this.cfg.texts.pause ?? ''),
      leaderboard: this.registry.leaderboard(10).map((p) => ({ k: p.key, n: p.nick, p: p.platform, pts: Math.round(p.sessionPoints), likes: p.sessionLikes })),
      log: this.panelLog.slice(-30).reverse(),
      quality: this.quality,
      audio: this.audio,
      persistence: this.persistence?.driver ?? 'kapalı',
    };
  }
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
/** app_state anahtarları: operatörün oylama aralığı (dk) ve otomatik köşe değişimi ('1'/'0') */
export const VOTE_INTERVAL_KEY = 'vote.intervalMinutes';
export const VOTE_AUTO_KEY = 'vote.autoRotate';
