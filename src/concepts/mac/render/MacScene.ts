import { BitmapText, Container, Graphics, NineSliceSprite, Sprite } from 'pixi.js';
import gsap from 'gsap';
import type { Effect, Snapshot, StageChar } from '../../../shared/protocol.js';
import type { ConceptScene, SceneContext } from '../../../../web/overlay/src/sceneApi.js';
import { FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import { F_CAP, F_FRESH, F_GLOW, F_HOT, F_LEAD, hashKey, kidLookFor, type MacPl, type MacSceneState, type TeamIx } from '../shared.js';
import { HAIRS, SKINS, hexNum, loadMacTextures, mix, type KidSet, type MacTextures } from './kids.js';
import { makeBackground, pitchGeom, toScreen, type PitchGeom } from './pitch.js';
import { MacSounds } from './sounds.js';

/**
 * Sokak Maçı sahnesi. Sunucu durumu (MacSceneState) tek gerçek kaynaktır: skor, top konumu (u, v), aşama, şut sonucu.
 * Bu dosya yalnızca GÖRSEL yorum yapar: çocukların diziliş/koşu animasyonu, topun yumuşatılması, şut uçuşu,
 * kaleci uzanışı, kutlama, tribün. Görsel rastgelelik (konfeti, salınım) sonucu ETKİLEMEZ.
 *
 * Yerleşim: yatay bir saha iki yerleşimde de x = genişlik/2 eksenine ortalı; dikeyde üst HUD'un altında skor tabelası,
 * tabelanın altında evler + tribün (kaldırım), en altta (%20) yorum alanına saha girmez.
 */

interface Tag {
  c: Container;
  pill: NineSliceSprite;
  t: BitmapText;
  last: string;
  w: number;
}

interface Kid {
  key: string;
  filler: boolean;
  team: TeamIx;
  root: Container;
  spr: Sprite;
  shadow: Sprite;
  band: Sprite;
  glow: Sprite;
  skin: number;
  hair: number;
  seed: number;
  u: number;
  v: number;
  x: number;
  y: number;
  s: number;
  face: 1 | -1;
  set: KidSet;
  animT: number;
  kickT: number;
  flags: number;
  wins: number;
  nick: string;
  tag: Tag | null;
  slot: number;
  keeper: boolean;
  seen: number;
}

const TEAM_TINT_DARK = (c: number) => mix(c, 0x2a1a12, 0.62);
const SET_FPS: Record<KidSet, number> = { run: 12, idle: 2, kick: 9, cheer: 7, gk: 3, dive: 1 };
const CONFETTI = [0xe8504a, 0xf2b630, 0x3fae6a, 0x3f8fd9, 0xa368d8, 0xff8fb1];

export class MacScene implements ConceptScene {
  readonly id = 'mac';
  readonly container = new Container();
  private ctx!: SceneContext;
  private G!: PitchGeom;
  private tex: MacTextures | null = null;
  private loading = false;
  private snd!: MacSounds;
  private readonly world = new Container();
  private readonly labels = new Container();
  private readonly fx = new Container();
  private readonly ui = new Container();
  private colors: [number, number] = [0xff8a3d, 0x9b6bff];
  private trims: [number, number] = [0xfff1d0, 0xe8dcff];
  private readonly kids = new Map<string, Kid>();
  private readonly kidPool: Kid[] = [];
  private readonly tagPool: Tag[] = [];
  private readonly teamList: [Kid[], Kid[]] = [[], []];
  private st: MacSceneState | null = null;
  private lastSnap: Snapshot | null = null;
  private seenTick = 0;
  /** yerel saatle aşama bitişi */
  private phaseEndLocal = 0;
  private phaseDur = 1;
  private lastPhase = '';
  // top
  private ball!: Sprite;
  private ballShadow!: Sprite;
  private bu = 0;
  private bv = 0.5;
  private bz = 0;
  private bRot = 0;
  private shotFrom = { u: 0, v: 0.5 };
  private shotTo = { u: 1, v: 0.5 };
  private readonly fans: [Sprite[], Sprite[]] = [[], []];
  private readonly fanFlags: Sprite[] = [];
  // UI
  private board!: Container;
  private boardScore!: BitmapText;
  private boardNames: BitmapText[] = [];
  private boardMin!: BitmapText;
  private boardInfo!: BitmapText;
  private barFill: [Graphics, Graphics] = [new Graphics(), new Graphics()];
  private barKnob!: Sprite;
  private barRates: BitmapText[] = [];
  private barW = 300;
  private duelPanel!: Container;
  private duelTitle!: BitmapText;
  private duelBars: Graphics = new Graphics();
  private duelL!: BitmapText;
  private duelR!: BitmapText;
  private bigPanel!: Container;
  private bigBg!: NineSliceSprite;
  private bigLines: BitmapText[] = [];
  private replay!: Container;
  private replayText!: BitmapText;
  private boardSig = '';
  private bigSig = '';
  private cullAt = 0;
  private time = 0;
  private lastKickSound = 0;

  async init(ctx: SceneContext): Promise<void> {
    this.ctx = ctx;
    this.G = pitchGeom(ctx.layout);
    this.snd = new MacSounds(ctx.audio);
    this.world.sortableChildren = true;
  }

  // ------------------------------------------------------------ kurulum (takım renkleri ilk durumla gelir)

  private async build(st: MacSceneState): Promise<void> {
    this.loading = true;
    this.colors = [hexNum(st.tm[0].c), hexNum(st.tm[1].c)];
    this.trims = [hexNum(st.tm[0].c2), hexNum(st.tm[1].c2)];
    const tex = await loadMacTextures(this.ctx.app, [
      [this.colors[0], this.trims[0]],
      [this.colors[1], this.trims[1]],
    ]);
    if (this.container.destroyed) return;
    const G = this.G;
    const bg = makeBackground(this.ctx.app, this.ctx.layout, G, this.colors, this.ctx.common.soft);
    this.container.addChild(bg.container, this.world, this.labels, this.fx, bg.front, this.ui);
    // kale çantaları (derinlik sıralı)
    for (const s of [-1, 1]) {
      for (const [i, v] of G.goalV.entries()) {
        const p = toScreen(G, s, v);
        const b = new Sprite(tex.bag[(i + (s > 0 ? 1 : 0)) % 3]);
        b.scale.set(p.s * 1.05);
        b.position.set(p.x, p.y + 4);
        b.zIndex = p.y + 4;
        this.world.addChild(b);
      }
    }
    // tribün: kaldırımda taraftarlar (paylaşımla çoğalır)
    for (const t of [0, 1] as TeamIx[]) {
      for (let i = 0; i < 30; i++) {
        const h = hashKey(`fan${t}_${i}`);
        const sp = new Sprite(tex.kid[t]?.[h % SKINS.length]?.[(h >> 3) % HAIRS.length]?.idle[0]);
        sp.scale.set(0.5 + ((h >> 6) % 10) * 0.006);
        sp.visible = false;
        this.fans[t].push(sp);
        this.world.addChild(sp);
      }
    }
    for (let i = 0; i < 8; i++) {
      const f = new Sprite(tex.flag[i % 2]);
      f.scale.set(0.62);
      f.visible = false;
      this.fanFlags.push(f);
      this.world.addChild(f);
    }
    // top
    this.ballShadow = new Sprite(tex.shadow);
    this.ballShadow.scale.set(0.55, 0.6);
    this.ball = new Sprite(tex.ball[0]);
    this.world.addChild(this.ballShadow, this.ball);
    this.buildBoard();
    this.buildPanels();
    this.tex = tex;
    this.loading = false;
  }

  private pill(tint: number, alpha = 1): NineSliceSprite {
    const p = new NineSliceSprite({ texture: this.ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    p.tint = tint;
    p.alpha = alpha;
    return p;
  }

  private buildBoard(): void {
    const G = this.G;
    const b = new Container();
    const w = G.board.w;
    const h = 56;
    const frame = this.pill(0x3b2418);
    frame.width = w + 8;
    frame.height = h + 8;
    frame.position.set(-w / 2 - 4, -h / 2 - 4);
    const wood = this.pill(0x8a5a3b);
    wood.width = w;
    wood.height = h;
    wood.position.set(-w / 2, -h / 2);
    const shine = this.pill(0xfff1d0, 0.12);
    shine.width = w - 16;
    shine.height = h * 0.4;
    shine.position.set(-w / 2 + 8, -h / 2 + 4);
    b.addChild(frame, wood, shine);
    for (const t of [0, 1] as TeamIx[]) {
      const side = t === 0 ? -1 : 1;
      const chip = this.pill(this.colors[t]);
      const cw = w * 0.34;
      chip.width = cw;
      chip.height = h - 14;
      chip.position.set(side < 0 ? -w / 2 + 7 : w / 2 - 7 - cw, -h / 2 + 7);
      const nm = new BitmapText({ text: '', style: { fontFamily: FONT_UI, fontSize: 22 } });
      nm.anchor.set(0.5);
      nm.tint = 0xfff6e8;
      nm.position.set(side * (w / 2 - 7 - cw / 2), 0);
      b.addChild(chip, nm);
      this.boardNames.push(nm);
    }
    this.boardScore = new BitmapText({ text: '0 - 0', style: { fontFamily: FONT_UI, fontSize: 36 } });
    this.boardScore.anchor.set(0.5);
    this.boardScore.tint = 0xffe9a8;
    this.boardScore.y = -2;
    b.addChild(this.boardScore);
    // dakika etiketi (tabelanın üst kenarında)
    const mp = this.pill(0x2a1a12, 0.92);
    mp.width = 150;
    mp.height = 24;
    mp.position.set(-75, -h / 2 - 18);
    this.boardMin = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 16 } });
    this.boardMin.anchor.set(0.5);
    this.boardMin.position.set(0, -h / 2 - 6);
    this.boardMin.tint = 0xffe9a8;
    b.addChild(mp, this.boardMin);
    // baskı çubuğu
    this.barW = w - 120;
    const by = h / 2 + 14;
    const track = this.pill(0x2a1a12, 0.9);
    track.width = this.barW + 10;
    track.height = 20;
    track.position.set(-this.barW / 2 - 5, by - 10);
    b.addChild(track, this.barFill[0], this.barFill[1]);
    this.barKnob = new Sprite(this.ctx.common.dot);
    this.barKnob.anchor.set(0.5);
    b.addChild(this.barKnob);
    for (const t of [0, 1]) {
      const r = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 14 } });
      r.anchor.set(t === 0 ? 1 : 0, 0.5);
      r.position.set((t === 0 ? -1 : 1) * (this.barW / 2 + 10), by);
      r.tint = 0xfff6e8;
      b.addChild(r);
      this.barRates.push(r);
    }
    this.boardInfo = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
    this.boardInfo.anchor.set(0.5, 0);
    this.boardInfo.position.set(0, by + 12);
    this.boardInfo.tint = 0xffe066;
    b.addChild(this.boardInfo);
    b.position.set(G.board.x, G.board.y);
    this.board = b;
    this.ui.addChild(b);
  }

  private buildPanels(): void {
    const G = this.G;
    // pozisyon / penaltı / korner beğeni yarışı
    const d = new Container();
    const w = Math.min(440, G.W - 60);
    const bg = this.pill(0x2a1a12, 0.9);
    bg.width = w;
    bg.height = 74;
    bg.position.set(-w / 2, -37);
    this.duelTitle = new BitmapText({ text: '', style: { fontFamily: FONT_UI, fontSize: 22 } });
    this.duelTitle.anchor.set(0.5);
    this.duelTitle.y = -18;
    this.duelL = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
    this.duelL.anchor.set(0, 0.5);
    this.duelL.position.set(-w / 2 + 16, 18);
    this.duelR = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
    this.duelR.anchor.set(1, 0.5);
    this.duelR.position.set(w / 2 - 16, 18);
    d.addChild(bg, this.duelBars, this.duelTitle, this.duelL, this.duelR);
    d.position.set(G.cx, G.y1 - 84); // çekirdeğin kuyruk rozetinin (safe.y1 − 22) üstünde
    d.visible = false;
    this.duelPanel = d;
    this.ui.addChild(d);
    // maç sonu / lig tablosu
    const bp = new Container();
    this.bigBg = this.pill(0x2a1a12, 0.9);
    bp.addChild(this.bigBg);
    for (let i = 0; i < 6; i++) {
      const t = new BitmapText({ text: '', style: { fontFamily: i === 0 ? FONT_UI : FONT_SMALL, fontSize: i === 0 ? 30 : i === 1 ? 26 : 18 } });
      t.anchor.set(0.5, 0);
      bp.addChild(t);
      this.bigLines.push(t);
    }
    bp.position.set(G.cx, G.y0 + (G.y1 - G.y0) * 0.5);
    bp.visible = false;
    this.bigPanel = bp;
    this.ui.addChild(bp);
    // tekrar (K5) şeritleri
    const rp = new Container();
    const top = new Graphics().rect(0, G.y0 - 60, G.W, 34).fill({ color: 0x1d1820, alpha: 0.55 });
    const bot = new Graphics().rect(0, G.y1 + 6, G.W, 34).fill({ color: 0x1d1820, alpha: 0.55 });
    const tint = new Graphics().rect(0, G.y0 - 26, G.W, G.y1 - G.y0 + 32).fill({ color: 0xffd27a, alpha: 0.12 });
    this.replayText = new BitmapText({ text: '● TEKRAR · AĞIR ÇEKİM', style: { fontFamily: FONT_SMALL, fontSize: 18 } });
    this.replayText.anchor.set(0.5);
    this.replayText.position.set(G.cx, G.y0 - 43);
    this.replayText.tint = 0xfff6e8;
    rp.addChild(tint, top, bot, this.replayText);
    rp.visible = false;
    this.replay = rp;
    this.ui.addChild(rp);
  }

  // ------------------------------------------------------------ çocuklar

  private makeTag(): Tag {
    const t = this.tagPool.pop();
    if (t) {
      this.labels.addChild(t.c);
      return t;
    }
    const c = new Container();
    const pill = this.pill(0x2a1a12, 0.85);
    pill.height = 24;
    const tx = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
    tx.anchor.set(0.5);
    c.addChild(pill, tx);
    this.labels.addChild(c);
    return { c, pill, t: tx, last: '\u0000', w: 0 };
  }

  private setTag(tag: Tag, text: string, team: TeamIx, gold: boolean): void {
    const key = `${text}|${team}|${gold ? 1 : 0}`;
    if (tag.last === key) return;
    tag.last = key;
    tag.t.text = text;
    tag.t.tint = gold ? 0xffe066 : 0xfff6e8;
    tag.pill.tint = TEAM_TINT_DARK(this.colors[team]);
    tag.pill.width = tag.t.width + 18;
    tag.pill.position.set(-tag.pill.width / 2, -12);
    tag.w = tag.pill.width;
  }

  private acquireKid(key: string, team: TeamIx, filler: boolean): Kid {
    const tex = this.tex as MacTextures;
    let k = this.kidPool.pop();
    if (!k) {
      const root = new Container();
      const shadow = new Sprite(tex.shadow);
      const glow = new Sprite(tex.glow);
      glow.visible = false;
      glow.blendMode = 'add';
      const spr = new Sprite(tex.kid[0]?.[0]?.[0]?.idle[0]);
      const band = new Sprite(tex.band);
      band.visible = false;
      root.addChild(shadow, glow, spr, band);
      k = {
        key,
        filler,
        team,
        root,
        spr,
        shadow,
        band,
        glow,
        skin: 0,
        hair: 0,
        seed: 0,
        u: 0,
        v: 0.5,
        x: 0,
        y: 0,
        s: 1,
        face: 1,
        set: 'idle',
        animT: 0,
        kickT: 0,
        flags: 0,
        wins: 0,
        nick: '',
        tag: null,
        slot: 0,
        keeper: false,
        seen: 0,
      };
    }
    const look = kidLookFor(key, SKINS.length, HAIRS.length);
    k.key = key;
    k.filler = filler;
    k.team = team;
    k.skin = look.skin;
    k.hair = look.hair;
    k.seed = (hashKey(key) % 1000) / 1000;
    k.u = team === 0 ? -1.15 : 1.15;
    k.v = 0.15 + k.seed * 0.7;
    k.face = team === 0 ? 1 : -1;
    k.set = 'idle';
    k.animT = k.seed * 3;
    k.kickT = 0;
    k.flags = 0;
    k.wins = 0;
    k.root.visible = true;
    this.world.addChild(k.root);
    this.kids.set(key, k);
    return k;
  }

  private releaseKid(k: Kid): void {
    this.kids.delete(k.key);
    k.root.removeFromParent();
    if (k.tag) {
      k.tag.c.removeFromParent();
      this.tagPool.push(k.tag);
      k.tag = null;
    }
    this.kidPool.push(k);
  }

  private rebuild(s: Snapshot, st: MacSceneState): void {
    this.seenTick++;
    const nick = new Map<string, StageChar>();
    for (const c of s.stage) nick.set(c.k, c);
    const lists: [Kid[], Kid[]] = [[], []];
    for (const p of st.pl as MacPl[]) {
      const [key, team, flags, wins] = p;
      let k = this.kids.get(key);
      if (k && k.team !== team) {
        // takım değişti: forma değişsin
        k.team = team;
      }
      if (!k) k = this.acquireKid(key, team, false);
      k.flags = flags;
      k.wins = wins;
      k.nick = nick.get(key)?.n ?? k.nick;
      k.seen = this.seenTick;
      lists[team].push(k);
    }
    // mahalle çocukları (isimsiz): her takım en az 4 kişi görünür
    for (const t of [0, 1] as TeamIx[]) {
      for (let i = 0; lists[t].length < 4; i++) {
        const key = `_dolgu${t}_${i}`;
        const k = this.kids.get(key) ?? this.acquireKid(key, t, true);
        k.seen = this.seenTick;
        k.nick = '';
        k.flags = 0;
        k.wins = 0;
        lists[t].push(k);
      }
    }
    for (const k of [...this.kids.values()]) if (k.seen !== this.seenTick) this.releaseKid(k);
    for (const t of [0, 1] as TeamIx[]) {
      // kaleci: listenin ilki (en eski katılan); dolgu çocuklar en sona
      lists[t].sort((a, b) => Number(a.filler) - Number(b.filler));
      lists[t].forEach((k, i) => {
        k.slot = i;
        k.keeper = i === 0;
      });
      this.teamList[t] = lists[t];
    }
  }

  /** Diziliş hedefi (u, v) — takım topla birlikte ileri geri kayar. */
  private formation(k: Kid, n: number, ballU: number, t: number, st: MacSceneState): { u: number; v: number } {
    const side = k.team === 0 ? -1 : 1;
    if (k.keeper) return { u: side * 0.95, v: Math.max(0.36, Math.min(0.64, this.bv)) };
    const i = k.slot - 1;
    const rows = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(n * 0.9))));
    const cols = Math.max(1, Math.ceil(n / rows));
    const col = Math.floor(i / rows);
    const row = i % rows;
    const du = Math.min(0.2, 0.92 / cols);
    let uc = side * 0.42 + ballU * 0.55;
    if (st.ph === 'pre' || st.ph === 'ht' || st.ph === 'end') uc = side * 0.45;
    if (st.ph === 'ko') uc = side * 0.4;
    let u = uc + side * ((cols - 1) / 2 - col) * du;
    const off = (k.team === 1 ? 0.5 : 0) + (col % 2) * 0.25;
    let v = 0.1 + ((row + 0.25 + off * 0.5) / rows) * 0.8;
    u += 0.025 * Math.sin(t * 0.8 + k.seed * 9);
    v += 0.03 * Math.sin(t * 0.6 + k.seed * 13);
    if (st.ph === 'pen' || (st.ph === 'shot' && st.shot?.kind === 'penalti')) {
      const ps = st.pen?.t ?? st.shot?.t ?? 0;
      const box = ps === 0 ? 1 : -1;
      if (u * box > 0.7) u = box * 0.7 - box * 0.05 * (i % 3);
    }
    if (st.ph === 'ko' && u * side < 0.05) u = side * 0.05;
    return { u: Math.max(-0.93, Math.min(0.93, u)), v: Math.max(0.04, Math.min(0.98, v)) };
  }

  // ------------------------------------------------------------ kare

  update(s: Snapshot, dtMs: number, nowMs: number): void {
    const st = s.scene as MacSceneState | null;
    if (st?.v !== 1 || !Array.isArray(st.pl) || !Array.isArray(st.sc)) return;
    if (!this.tex) {
      if (!this.loading) void this.build(st);
      return;
    }
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    const low = this.ctx.quality() === 'low';
    this.snd.apply(s.audio);
    if (s !== this.lastSnap) {
      this.lastSnap = s;
      this.st = st;
      const rem = st.pe > 0 ? Math.max(0, st.pe - st.now) : 0;
      if (st.ph !== this.lastPhase) {
        this.onPhase(st, this.lastPhase);
        this.lastPhase = st.ph;
        this.phaseDur = Math.max(1, rem);
      }
      this.phaseEndLocal = nowMs + rem;
      this.rebuild(s, st);
    }
    const prog = Math.max(0, Math.min(1, 1 - (this.phaseEndLocal - nowMs) / this.phaseDur));
    this.updateBall(st, dt, prog);
    this.updateKids(st, dt, prog, low);
    this.updateFans(st, dt, low, nowMs);
    if (nowMs - this.cullAt > (low ? 300 : 160)) {
      this.cullAt = nowMs;
      this.cullTags();
    }
    this.updateBoard(st, nowMs);
    this.updatePanels(st, nowMs);
  }

  private onPhase(st: MacSceneState, prev: string): void {
    if (st.ph === 'shot') {
      this.shotFrom = { u: this.bu, v: this.bv };
      const sh = st.shot;
      if (sh) {
        const dir = sh.t === 0 ? 1 : -1;
        const h = hashKey(`${sh.n}|${st.sc.join()}|${st.clk}`);
        const corner = h % 2 ? 0.36 : 0.64;
        this.shotTo = sh.goal ? { u: dir * 1.05, v: corner } : { u: dir * 0.93, v: Math.max(0.38, Math.min(0.62, (corner + 0.5) / 2)) };
        const shooter = sh.k ? this.kids.get(sh.k) : this.nearest(sh.t);
        if (shooter) shooter.kickT = 0.4;
        this.snd.play('kick');
      }
    }
    if (prev === 'shot' && st.ph !== 'goal') {
      // kurtarış sonrası top uzaklaştırılır (sunucu konumu)
    }
  }

  private nearest(team: TeamIx): Kid | undefined {
    let best: Kid | undefined;
    let bd = 1e9;
    for (const k of this.teamList[team]) {
      if (k.keeper) continue;
      const d = (k.u - this.bu) ** 2 + ((k.v - this.bv) * 0.7) ** 2;
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    return best;
  }

  private updateBall(st: MacSceneState, dt: number, prog: number): void {
    const G = this.G;
    let tu = st.b[0];
    let tv = st.b[1];
    let z = 0;
    let k = 7;
    switch (st.ph) {
      case 'shot': {
        const e = prog < 1 ? 1 - (1 - prog) ** 2 : 1;
        const f = Math.min(1, e * 1.35);
        tu = this.shotFrom.u + (this.shotTo.u - this.shotFrom.u) * f;
        tv = this.shotFrom.v + (this.shotTo.v - this.shotFrom.v) * f;
        z = Math.sin(Math.min(1, f) * Math.PI) * 26;
        k = 40;
        break;
      }
      case 'goal':
        if (st.last) {
          tu = (st.last.t === 0 ? 1 : -1) * 1.06;
          tv = this.shotTo.v;
        }
        k = 4;
        break;
      case 'show': {
        const p = st.last?.path ?? [];
        const n = Math.floor(p.length / 2);
        if (n >= 2) {
          const pr = Math.min(1, prog / 0.8) * (n - 1);
          const i = Math.min(n - 2, Math.floor(pr));
          const fr = pr - i;
          tu = (p[i * 2] as number) + ((p[i * 2 + 2] as number) - (p[i * 2] as number)) * fr;
          tv = (p[i * 2 + 1] as number) + ((p[i * 2 + 3] as number) - (p[i * 2 + 1] as number)) * fr;
          if (prog > 0.8 && st.last) {
            const q = (prog - 0.8) / 0.2;
            tu = tu + ((st.last.t === 0 ? 1.05 : -1.05) - tu) * q;
            tv = tv + (0.45 - tv) * q;
            z = Math.sin(q * Math.PI) * 22;
          }
          k = 30;
        } else {
          tu = 0;
          tv = 0.5;
        }
        break;
      }
      case 'ko':
      case 'pre':
      case 'ht':
      case 'gg':
        tu = 0;
        tv = 0.5;
        k = 5;
        break;
      case 'end':
        tu = 0;
        tv = 0.5;
        break;
      case 'chance':
      case 'corner':
        tv += 0.04 * Math.sin(this.time * 7);
        break;
      default:
        break;
    }
    const a = Math.min(1, dt * k);
    const ou = this.bu;
    this.bu += (tu - this.bu) * a;
    this.bv += (tv - this.bv) * a;
    const speed = Math.abs(this.bu - ou) / Math.max(dt, 1e-3);
    if (st.ph === 'play' || st.ph === 'chance') z = Math.abs(Math.sin(this.time * 8)) * Math.min(5, speed * 40);
    this.bz += (z - this.bz) * Math.min(1, dt * 20);
    const p = toScreen(G, this.bu, this.bv);
    this.bRot += speed * dt * 40 * (this.bu > ou ? 1 : -1);
    const tex = this.tex as MacTextures;
    this.ball.texture = tex.ball[(((Math.floor(this.bRot) % 4) + 4) % 4) as 0] as typeof this.ball.texture;
    this.ball.scale.set(p.s * 1.5);
    this.ball.position.set(p.x, p.y - 6 * p.s - this.bz * p.s);
    this.ball.zIndex = p.y + 1;
    this.ballShadow.position.set(p.x, p.y);
    this.ballShadow.zIndex = p.y - 1;
    this.ballShadow.alpha = Math.max(0.3, 1 - this.bz / 40);
  }

  private updateKids(st: MacSceneState, dt: number, prog: number, low: boolean): void {
    const tex = this.tex as MacTextures;
    const G = this.G;
    const t = this.time;
    const attack: TeamIx | null =
      st.ph === 'chance' || st.ph === 'corner' ? (st.ch?.t ?? null) : st.ph === 'pen' ? (st.pen?.t ?? null) : st.P > 0.05 ? 0 : st.P < -0.05 ? 1 : null;
    const chasers = new Set<Kid>();
    const live = st.ph === 'play' || st.ph === 'chance' || st.ph === 'corner';
    if (live) {
      const a = this.nearest(0);
      const b = this.nearest(1);
      if (a) chasers.add(a);
      if (b) chasers.add(b);
    }
    const shooterKey = st.pen?.k ?? (st.ph === 'corner' ? null : null);
    const scoringTeam = st.ph === 'goal' && st.last ? st.last.t : null;
    const winners = st.ph === 'end' && st.end ? st.end.w : null;
    const showTeam = st.ph === 'show' ? (st.show?.t ?? null) : null;
    for (const team of [0, 1] as TeamIx[]) {
      const list = this.teamList[team];
      const n = Math.max(1, list.length - 1);
      for (const k of list) {
        let tg = this.formation(k, n, st.b[0], t, st);
        let speed = 0.42;
        if (chasers.has(k)) {
          const dir = k.team === 0 ? 1 : -1;
          const carrier = attack === k.team;
          tg = { u: this.bu - dir * (carrier ? 0.035 : -0.05), v: this.bv + (carrier ? 0 : 0.06) };
          speed = 0.7;
        }
        if (st.ph === 'pen' && st.pen) {
          const dir = st.pen.t === 0 ? 1 : -1;
          if (k.key === shooterKey || (!this.kids.has(st.pen.k) && k === this.teamList[st.pen.t][1])) {
            // koşu: geride bekler, sonra topa yaklaşır
            tg = { u: this.bu - dir * (0.12 - prog * 0.08), v: 0.5 };
            speed = 0.3;
          }
        }
        if (st.ph === 'shot' && st.shot?.kind === 'penalti' && (k.key === st.shot.k || k.key === shooterKey)) tg = { u: k.u, v: k.v };
        if (k.keeper && st.ph === 'shot' && st.shot && st.shot.t !== k.team) {
          // kaleci uzanışı: kurtarışta topu karşılar, golde geç kalır
          tg = { u: k.u, v: st.shot.goal ? 0.5 + (this.shotTo.v - 0.5) * 0.4 : this.shotTo.v };
          speed = 1.2;
        }
        if (scoringTeam !== null && k.team === scoringTeam && st.last?.k === k.key) {
          tg = { u: scoringTeam === 0 ? 0.7 : -0.7, v: 0.04 };
          speed = 0.5;
        }
        // hareket
        const du = tg.u - k.u;
        const dv = tg.v - k.v;
        const dist = Math.hypot(du, dv * 0.8);
        const step = speed * dt;
        let moving = false;
        if (dist > 0.008) {
          const m = Math.min(1, step / dist);
          k.u += du * m;
          k.v += dv * m;
          moving = dist > 0.02;
          if (Math.abs(du) > 0.01) k.face = du > 0 ? 1 : -1;
        } else k.face = k.team === 0 ? 1 : -1;
        if (k.keeper) k.face = k.team === 0 ? 1 : -1;
        // animasyon seti
        let set: KidSet = moving ? 'run' : 'idle';
        if (k.keeper) set = st.ph === 'shot' && st.shot && st.shot.t !== k.team && prog > 0.35 ? 'dive' : 'gk';
        const celebrate =
          (scoringTeam !== null && k.team === scoringTeam && !(st.last?.k === k.key && moving)) ||
          (winners !== null && k.team === winners) ||
          (showTeam !== null && k.team === showTeam && prog > 0.75) ||
          (st.ph === 'end' && winners === null && st.end !== null);
        if (celebrate && !k.keeper) set = 'cheer';
        if (celebrate && k.keeper && st.ph !== 'shot') set = 'cheer';
        if (k.kickT > 0) {
          k.kickT -= dt;
          set = 'kick';
        }
        if (set !== k.set) {
          k.set = set;
          k.animT = 0;
        }
        k.animT += dt;
        const frames = tex.kid[k.team]?.[k.skin]?.[k.hair]?.[set] ?? [];
        const fi =
          set === 'kick'
            ? Math.min(frames.length - 1, Math.floor((0.4 - k.kickT) * 7.5))
            : Math.floor(k.animT * SET_FPS[set] + k.seed * 6) % Math.max(1, frames.length);
        const ft = frames[Math.max(0, fi)];
        if (ft && k.spr.texture !== ft) k.spr.texture = ft;
        // ekrana yerleştir
        const p = toScreen(G, k.u, k.v);
        const sc = p.s * (k.keeper ? 1.04 : 1) * (k.flags & F_CAP ? 1.06 : 1);
        k.x = p.x;
        k.y = p.y;
        k.s = sc;
        k.root.position.set(p.x, p.y);
        k.root.scale.set(sc);
        k.spr.scale.x = k.face;
        k.root.zIndex = p.y;
        k.band.visible = (k.flags & F_CAP) !== 0;
        if (k.band.visible) k.band.position.set(k.face * 6, -30);
        k.glow.visible = !low && (k.flags & (F_GLOW | F_LEAD)) !== 0;
        if (k.glow.visible) k.glow.position.set(0, -34);
        k.shadow.scale.set(set === 'dive' ? 1.5 : 1, 1);
      }
    }
  }

  private updateFans(st: MacSceneState, dt: number, low: boolean, nowMs: number): void {
    const tex = this.tex as MacTextures;
    const G = this.G;
    let flagI = 0;
    for (const t of [0, 1] as TeamIx[]) {
      const n = Math.min(this.fans[t].length, 3 + (st.fans[t] ?? 0));
      const boosted = (st.bo[t] ?? 0) > st.now || (st.ph === 'goal' && st.last?.t === t) || (st.ph === 'end' && st.end?.w === t);
      const span = G.W * 0.42;
      for (let i = 0; i < this.fans[t].length; i++) {
        const sp = this.fans[t][i] as Sprite;
        sp.visible = i < n;
        if (!sp.visible) continue;
        const h = hashKey(`fan${t}_${i}`);
        const row = i % 2;
        const col = Math.floor(i / 2);
        const x = t === 0 ? 14 + ((col * 37 + row * 18) % span) : G.W - 14 - ((col * 37 + row * 18) % span);
        const y = G.fansY - 6 - row * 12;
        const frames = tex.kid[t]?.[h % SKINS.length]?.[(h >> 3) % HAIRS.length];
        if (!frames) continue;
        const cheering = boosted && !low;
        const ft = cheering ? frames.cheer[Math.floor(nowMs / 140 + i) % 3] : frames.idle[Math.floor(nowMs / 700 + i) % 2];
        if (ft && sp.texture !== ft) sp.texture = ft;
        sp.scale.x = (t === 0 ? 1 : -1) * Math.abs(sp.scale.y);
        sp.position.set(x, y);
        sp.zIndex = y - 400;
        if (i % 4 === 1 && flagI < this.fanFlags.length) {
          const f = this.fanFlags[flagI++] as Sprite;
          f.texture = tex.flag[t] as Sprite['texture'];
          f.visible = true;
          f.position.set(x + (t === 0 ? 6 : -6), y - 20);
          f.scale.x = (t === 0 ? 1 : -1) * 0.62;
          f.rotation = Math.sin(nowMs / (cheering ? 140 : 600) + i) * (cheering ? 0.2 : 0.06);
          f.zIndex = y - 399;
        }
      }
    }
    for (let i = flagI; i < this.fanFlags.length; i++) (this.fanFlags[i] as Sprite).visible = false;
    void dt;
  }

  private cullTags(): void {
    const L = this.ctx.layout;
    const max = L.orientation === 'vertical' ? 22 : 30;
    const cand: Kid[] = [];
    for (const k of this.kids.values()) if (!k.filler && k.nick) cand.push(k);
    const prio = (k: Kid) =>
      (k.flags & F_CAP ? 100 : 0) +
      (k.flags & F_LEAD ? 90 : 0) +
      (k.flags & F_HOT ? 60 : 0) +
      (k.flags & F_GLOW ? 40 : 0) +
      (k.flags & F_FRESH ? 30 : 0) +
      (this.st?.pen?.k === k.key || this.st?.shot?.k === k.key || this.st?.last?.k === k.key ? 120 : 0) +
      (k.keeper ? 20 : 0) +
      Math.min(10, k.wins) -
      k.slot * 0.01;
    cand.sort((a, b) => prio(b) - prio(a));
    const rects: number[] = [];
    let shown = 0;
    for (const k of cand) {
      const text = `${k.flags & F_CAP ? 'K ' : ''}${k.wins > 0 ? `★${k.wins} ` : ''}${k.nick}`;
      let ok = shown < max;
      const w = text.length * 8.4 + 18;
      let y = k.y - 74 * k.s;
      if (ok) {
        ok = false;
        for (const dy of [0, 82 * k.s]) {
          const yy = y + dy;
          const x0 = k.x - w / 2;
          let hit = false;
          for (let i = 0; i < rects.length; i += 4) {
            if (x0 < (rects[i + 2] as number) && x0 + w > (rects[i] as number) && yy - 12 < (rects[i + 3] as number) && yy + 12 > (rects[i + 1] as number)) {
              hit = true;
              break;
            }
          }
          if (!hit) {
            y = yy;
            ok = true;
            break;
          }
        }
      }
      if (!ok) {
        if (k.tag) {
          k.tag.c.removeFromParent();
          this.tagPool.push(k.tag);
          k.tag = null;
        }
        continue;
      }
      shown++;
      if (!k.tag) k.tag = this.makeTag();
      const gold = (k.flags & (F_CAP | F_LEAD)) !== 0 || this.st?.last?.k === k.key;
      this.setTag(k.tag, text, k.team, gold);
      const x = Math.max(L.safe.x0 + k.tag.w / 2, Math.min(L.safe.x1 - k.tag.w / 2, k.x));
      k.tag.c.position.set(x, y);
      rects.push(x - k.tag.w / 2, y - 12, x + k.tag.w / 2, y + 12);
    }
  }

  private fmt(ms: number): string {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  private updateBoard(st: MacSceneState, nowMs: number): void {
    const rem = this.phaseEndLocal - nowMs;
    let min = `${st.min}'`;
    if (st.half === 3) min = `ALTIN GOL ${this.fmt(Math.max(0, (st.dur + 30 - st.clk) * 1000))}`;
    else if (st.lm) min = `${st.min}' · SON ${Math.max(0, Math.ceil(st.dur - st.clk))} SN`;
    let info = '';
    switch (st.ph) {
      case 'pre':
        min = st.mn > 0 ? 'MAÇ SONRASI' : 'MAÇ ÖNCESİ';
        info = `SONRAKİ MAÇ ${this.fmt(rem)}`;
        break;
      case 'ko':
        info = st.half === 2 ? 'İKİNCİ YARI!' : st.half === 3 ? 'ALTIN GOL!' : 'BAŞLAMA DÜDÜĞÜ!';
        break;
      case 'ht':
        min = 'DEVRE ARASI';
        info = `İKİNCİ YARI ${this.fmt(rem)}`;
        break;
      case 'end':
        min = 'MAÇ SONU';
        break;
      default:
        if (st.mul[0] > 1) info = `${st.tm[0].s}: TARAFTAR DESTEĞİ +%${Math.round((st.mul[0] - 1) * 100)}`;
        else if (st.mul[1] > 1) info = `${st.tm[1].s}: TARAFTAR DESTEĞİ +%${Math.round((st.mul[1] - 1) * 100)}`;
        else if (st.q > 0) info = `SIRADA ${st.q} DURAN TOP`;
    }
    const sig = `${st.sc.join('-')}|${min}|${info}|${st.tm[0].s}|${st.tm[1].s}`;
    if (sig !== this.boardSig) {
      const prev = this.boardSig.split('|')[0];
      this.boardSig = sig;
      this.boardScore.text = `${st.sc[0]} - ${st.sc[1]}`;
      (this.boardNames[0] as BitmapText).text = st.tm[0].s;
      (this.boardNames[1] as BitmapText).text = st.tm[1].s;
      for (const nm of this.boardNames) {
        const maxW = this.G.board.w * 0.34 - 14;
        nm.scale.set(Math.min(1, maxW / Math.max(1, nm.width / nm.scale.x)));
      }
      this.boardMin.text = min;
      this.boardInfo.text = info;
      if (prev && prev !== st.sc.join('-')) gsap.fromTo(this.boardScore.scale, { x: 1.6, y: 1.6 }, { x: 1, y: 1, duration: 0.6, ease: 'elastic.out(1, 0.4)' });
    }
    // baskı çubuğu
    const bw = this.barW;
    const by = 56 / 2 + 14;
    const mid = Math.max(-1, Math.min(1, st.P)) * (bw / 2);
    const [g0, g1] = this.barFill;
    g0.clear()
      .roundRect(-bw / 2, by - 6, bw / 2 + mid, 12, 6)
      .fill(this.colors[0]);
    g1.clear()
      .roundRect(mid, by - 6, bw / 2 - mid, 12, 6)
      .fill(this.colors[1]);
    this.barKnob.position.set(mid, by);
    this.barKnob.scale.set(0.9 + 0.1 * Math.sin(nowMs / 120));
    this.barKnob.tint = 0xfff6e8;
    (this.barRates[0] as BitmapText).text = `${Math.round(st.R[0])}/sn`;
    (this.barRates[1] as BitmapText).text = `${Math.round(st.R[1])}/sn`;
    for (const t of [0, 1] as TeamIx[]) (this.barRates[t] as BitmapText).tint = (st.bo[t] ?? 0) > st.now ? 0xffe066 : 0xfff6e8;
  }

  private updatePanels(st: MacSceneState, nowMs: number): void {
    // beğeni yarışı paneli
    const d = this.duelPanel;
    let title = '';
    let a = 0;
    let need = 0;
    let la = '';
    let lb = '';
    let team: TeamIx = 0;
    const rem = Math.max(0, Math.ceil((this.phaseEndLocal - nowMs) / 1000));
    if ((st.ph === 'chance' || st.ph === 'corner') && st.ch) {
      team = st.ch.t;
      title = `${st.ph === 'corner' ? 'KORNER' : 'POZİSYON'}! ${st.tm[team].s} · ${rem}`;
      a = st.ch.a;
      need = st.ch.need;
      la = `HÜCUM ${a}`;
      lb = `GOL İÇİN ${need} · KALECİ ${st.tm[team === 0 ? 1 : 0].s}`;
    } else if (st.ph === 'pen' && st.pen) {
      team = st.pen.t;
      title = `PENALTI: ${st.pen.n} · ${rem}`;
      a = st.pen.sut;
      need = st.pen.kaleci;
      la = `ŞUT ${a}`;
      lb = `KALECİ ${need} (${st.tm[team === 0 ? 1 : 0].s})`;
    }
    d.visible = title !== '';
    if (d.visible) {
      this.duelTitle.text = title;
      this.duelTitle.tint = mix(this.colors[team], 0xffffff, 0.35);
      this.duelL.text = la;
      this.duelR.text = lb;
      const w = Math.min(440, this.G.W - 60) - 32;
      const tot = Math.max(1, a + need);
      const fa = (a / tot) * w;
      this.duelBars
        .clear()
        .roundRect(-w / 2, 2, fa, 8, 4)
        .fill(this.colors[team])
        .roundRect(-w / 2 + fa, 2, w - fa, 8, 4)
        .fill(this.colors[team === 0 ? 1 : 0]);
      d.scale.set(1 + 0.03 * Math.sin(nowMs / 90));
    }
    // büyük panel: maç sonu / lig
    let lines: string[] = [];
    let tints: number[] = [];
    if (st.ph === 'end' && st.end) {
      const e = st.end;
      lines = [
        'MAÇ SONU',
        `${st.tm[0].s} ${e.sc[0]} - ${e.sc[1]} ${st.tm[1].s}`,
        e.w === null ? 'BERABERE!' : `GALİP: ${st.tm[e.w].n.toLocaleUpperCase('tr')}`,
        e.mvp ? `MAÇIN YILDIZI: ${e.mvp.n}` : '',
        e.badges > 0 ? `${e.badges} TARAFTARA ★ GALİBİYET ROZETİ` : '',
      ];
      tints = [0xffe066, 0xfff6e8, e.w === null ? 0xfff6e8 : mix(this.colors[e.w], 0xffffff, 0.35), 0xffe066, 0xffd89a];
    } else if (st.ph === 'pre') {
      const lg = st.lg;
      const recs = lg.rec.map(([x, y]) => `${x}-${y}`).join('  ');
      lines = [
        'MAHALLE LİGİ',
        `SONRAKİ MAÇ ${this.fmt(this.phaseEndLocal - nowMs)}`,
        `${st.tm[0].n.toLocaleUpperCase('tr')}: ${lg.w[0]} G · ${lg.d} B · ${lg.g[0]} GOL`,
        `${st.tm[1].n.toLocaleUpperCase('tr')}: ${lg.w[1]} G · ${lg.d} B · ${lg.g[1]} GOL`,
        recs ? `SON MAÇLAR: ${recs}` : `"${st.tm[0].s.toLocaleLowerCase('tr')}" ya da "${st.tm[1].s.toLocaleLowerCase('tr')}" yaz, takımını seç`,
      ];
      tints = [0xffe066, 0xfff6e8, mix(this.colors[0], 0xffffff, 0.35), mix(this.colors[1], 0xffffff, 0.35), 0xffd89a];
    }
    const bp = this.bigPanel;
    bp.visible = lines.length > 0;
    if (bp.visible) {
      const sig = lines.join('|');
      if (sig !== this.bigSig) {
        const fresh = !this.bigSig;
        this.bigSig = sig;
        let y = 18;
        let w = 0;
        this.bigLines.forEach((t, i) => {
          const s = lines[i] ?? '';
          t.text = s;
          t.tint = tints[i] ?? 0xfff6e8;
          t.visible = s !== '';
          t.scale.set(1);
          const maxW = this.G.W - 70;
          if (t.width > maxW) t.scale.set(maxW / t.width);
          if (!t.visible) return;
          t.y = y;
          y += t.height + 8;
          w = Math.max(w, t.width);
        });
        w = Math.min(this.G.W - 40, w + 48);
        this.bigBg.width = w;
        this.bigBg.height = y + 10;
        this.bigBg.position.set(-w / 2, 0);
        bp.pivot.y = (y + 10) / 2;
        if (fresh) gsap.fromTo(bp.scale, { x: 0.5, y: 0.5 }, { x: 1, y: 1, duration: 0.5, ease: 'back.out(2)' });
      }
    } else this.bigSig = '';
    // tekrar şeridi
    this.replay.visible = st.ph === 'show';
    if (this.replay.visible) {
      this.replayText.text = st.last ? `● TEKRAR · ${st.last.min}' ${st.last.n || st.tm[st.last.t].s} · AĞIR ÇEKİM` : `FİNAL ŞOVU · ${st.show?.n ?? ''}`;
      this.replayText.alpha = 0.75 + 0.25 * Math.sin(nowMs / 200);
    }
  }

  // ------------------------------------------------------------ efektler

  private pos(k?: string): { x: number; y: number; c?: Kid } {
    const c = k ? this.kids.get(k) : undefined;
    if (c) return { x: c.x, y: c.y - 60 * c.s, c };
    const p = toScreen(this.G, this.bu, this.bv);
    return { x: p.x, y: p.y - 40 };
  }

  private fansPos(t: TeamIx): { x: number; y: number } {
    return { x: t === 0 ? this.G.W * 0.22 : this.G.W * 0.78, y: this.G.fansY - 40 };
  }

  effect(e: Effect): void {
    if (!this.tex) return;
    const P = this.ctx.particles;
    const T = this.ctx.common;
    const low = this.ctx.quality() === 'low';
    const n = (x: number) => (low ? Math.ceil(x / 2) : x);
    const G = this.G;
    const p = this.pos(e.k);
    const teamOf = (): TeamIx => (Number(e.data?.t ?? 0) === 1 ? 1 : 0);
    const center = toScreen(G, 0, 0.45);
    switch (e.name) {
      case 'macGoal': {
        const t = teamOf();
        const gp = toScreen(G, t === 0 ? 1 : -1, 0.5);
        const tints = [this.colors[t], this.trims[t], 0xffe066];
        P.burst(T.confetti, gp.x, gp.y - 40, n(70), { speed: 520, wobble: 50, drag: 0.8, g: 300, life: 2.4, tints });
        P.burst(T.confetti, t === 0 ? G.W * 0.75 : G.W * 0.25, G.fansY - 30, n(50), {
          speed: 420,
          angle: -Math.PI / 2,
          spread: 1.2,
          wobble: 50,
          drag: 0.8,
          tints,
        });
        if (!low) P.burst(T.spark, gp.x, gp.y - 30, 20, { speed: 200, g: 0, drag: 2, additive: true, tints: [0xffe066] });
        this.banner('GOL!', mix(this.colors[t], 0xffffff, 0.25), 1.6, e.n ? `${e.n} · ${String(e.data?.min ?? '')}'` : '');
        this.snd.play('horn', 800);
        this.snd.play('roar', 800);
        break;
      }
      case 'macSave': {
        const t = teamOf();
        const gp = toScreen(G, t === 0 ? -0.95 : 0.95, 0.5);
        P.burst(T.star, gp.x, gp.y - 30, n(16), { speed: 200, g: 120, tints: [0xffe066, 0xffffff] });
        this.banner('KURTARIŞ!', mix(this.colors[t], 0xffffff, 0.35), 1.2, 'KALECİ GEÇİT VERMEDİ');
        this.snd.play('ooh', 600);
        break;
      }
      case 'macChance': {
        this.pop(p.x, p.y - 20, 'POZİSYON!', 0xffe066, 0.7);
        this.snd.play('cheer', 1500);
        break;
      }
      case 'macPenalty':
        this.banner('PENALTI!', 0xffe066, 1.3, e.n ? `ATIŞI ${e.n} YAPIYOR` : '');
        this.snd.play('whistle', 300);
        break;
      case 'macPenaltyResult':
        break;
      case 'macCorner':
        this.banner('KORNER!', mix(this.colors[teamOf()], 0xffffff, 0.35), 1.1, e.n ?? '');
        this.snd.play('whistle', 300);
        break;
      case 'macCaptain':
        P.burst(T.star, p.x, p.y, n(30), { speed: 230, g: 70, tints: [0xffd700, 0xfff59d] });
        if (!low) P.burst(T.spark, p.x, p.y, 14, { speed: 140, g: 0, drag: 2, additive: true, tints: [0xffd54f] });
        this.pop(p.x, p.y - 30, 'KAPTAN!', 0xffe066, 0.8);
        this.snd.play('clap', 800);
        break;
      case 'macCheer': {
        const f = this.fansPos(teamOf());
        P.burst(T.heartWhite, f.x, f.y, n(14), { speed: 160, g: -40, life: 1.4, tints: [this.colors[teamOf()], 0xffffff] });
        this.pop(f.x, f.y - 10, 'TEZAHÜRAT!', mix(this.colors[teamOf()], 0xffffff, 0.35), 0.6);
        this.snd.play('cheer', 700);
        break;
      }
      case 'macFans': {
        const f = this.fansPos(teamOf());
        P.burst(T.star, f.x, f.y, n(14), { speed: 140, g: 40, tints: [0x80d8ff, 0xffffff] });
        this.pop(f.x, f.y - 10, '+1 TARAFTAR', 0x80d8ff, 0.6);
        this.snd.play('pop', 300);
        break;
      }
      case 'macShow':
        this.banner('FİNAL ŞOVU!', 0xffe066, 1.2, e.n ?? '');
        this.snd.play('whistleLong', 1000);
        P.burst(T.confetti, center.x, center.y - 80, n(60), { speed: 480, wobble: 50, drag: 0.8, tints: CONFETTI });
        break;
      case 'macKickoff':
        this.snd.play(Number(e.data?.half ?? 1) === 1 ? 'whistleLong' : 'whistle', 800);
        if (Number(e.data?.half ?? 1) === 1) this.banner('MAÇ BAŞLIYOR', 0xfff6e8, 0.9, '');
        break;
      case 'macHalf':
        this.banner('DEVRE ARASI', 0xfff6e8, 1, '');
        this.snd.play('whistleLong', 1000);
        break;
      case 'macLastMinute':
        this.banner(`SON ${String(e.data?.seconds ?? 30)} SANİYE!`, 0xffb347, 1, 'TOP DAHA HIZLI');
        this.snd.play('cheer', 500);
        break;
      case 'macGolden':
        this.banner('ALTIN GOL!', 0xffe066, 1.2, 'İLK GOL MAÇI BİTİRİR');
        this.snd.play('whistle', 300);
        break;
      case 'macEnd': {
        const w = e.data?.w;
        const tints = w === 0 || w === 1 ? [this.colors[w], this.trims[w], 0xffe066] : CONFETTI;
        P.burst(T.confetti, 10, G.fansY, n(55), { speed: 640, angle: -Math.PI / 3, spread: 0.6, g: 380, life: 2.6, drag: 0.9, wobble: 50, tints });
        P.burst(T.confetti, G.W - 10, G.fansY, n(55), { speed: 640, angle: (-2 * Math.PI) / 3, spread: 0.6, g: 380, life: 2.6, drag: 0.9, wobble: 50, tints });
        this.snd.play('whistleEnd', 1000);
        this.snd.play('roar', 1000);
        break;
      }
      case 'macTeam': {
        const t = teamOf();
        const label = e.data?.switched ? `→ ${this.st?.tm[t].s ?? ''}` : e.data?.fan ? `${e.n ?? ''} → ${this.st?.tm[t].s ?? ''}` : '';
        if (!label) break;
        const at = e.data?.fan ? this.fansPos(t) : p;
        this.pop(at.x, at.y - 10, label, mix(this.colors[t], 0xffffff, 0.35), 0.5);
        break;
      }
      case 'macGift':
        P.burst(T.star, p.x, p.y, n(14), { speed: 160, g: 60, tints: [0xffd700, 0xffffff] });
        break;
      case 'macRain':
        P.burst(T.heartWhite, G.cx, G.fansY - 60, n(30), { speed: 360, g: 200, tints: [0xff6f91, 0xffffff] });
        break;
      case 'ribbon':
        P.burst(T.heart, p.x, p.y, n(10), { speed: 120, g: -60, life: 1.3, scale: 0.7 });
        break;
      case 'lead':
        P.burst(T.star, p.x, p.y, n(24), { speed: 210, g: 70, tints: [0xffd700, 0xfff59d] });
        break;
      case 'combo': {
        const rep = Number(e.data?.repeat ?? 1);
        if (rep % 3 === 0) this.pop(p.x, p.y - 20, `x${rep}`, 0xffe066, 0.6);
        break;
      }
      case 'gift': {
        const tier = e.tier ?? 1;
        P.burst(tier >= 3 ? T.star : T.heart, p.x, p.y, n(4 + tier * 4), {
          speed: 110 + tier * 30,
          g: -10,
          scale: 0.8,
          tints: tier >= 3 ? [0xffd700, 0xffffff] : undefined,
        });
        break;
      }
    }
    // tekme sesi: şut / vuruş dışında da arada bir (sınırlı)
    const now = performance.now();
    if ((e.name === 'macChance' || e.name === 'macCorner') && now - this.lastKickSound > 600) {
      this.lastKickSound = now;
      this.snd.play('kick');
    }
  }

  /** Büyük başlık (sahanın ortasında), havuzsuz tek nesne değil: kısa ömürlü, en fazla birkaç tane. */
  private banner(text: string, tint: number, scale: number, sub: string): void {
    if (this.fx.children.length > 10) return;
    const G = this.G;
    const c = new Container();
    const big = new BitmapText({ text, style: { fontFamily: FONT_UI, fontSize: 64 } });
    big.anchor.set(0.5);
    big.tint = tint;
    c.addChild(big);
    if (sub) {
      const pill = this.pill(0x2a1a12, 0.85);
      const s = new BitmapText({ text: sub, style: { fontFamily: FONT_SMALL, fontSize: 20 } });
      s.anchor.set(0.5);
      s.tint = 0xfff6e8;
      s.y = 52;
      pill.width = s.width + 28;
      pill.height = 32;
      pill.position.set(-pill.width / 2, 36);
      c.addChild(pill, s);
    }
    const maxW = G.W - 60;
    const sc = Math.min(scale, maxW / Math.max(1, big.width));
    c.position.set(G.cx, G.y0 + (G.y1 - G.y0) * 0.6);
    c.scale.set(0.1);
    this.fx.addChild(c);
    gsap.to(c.scale, { x: sc, y: sc, duration: 0.45, ease: 'back.out(2.6)' });
    gsap.to(c, {
      alpha: 0,
      y: c.y - 30,
      duration: 0.5,
      delay: 1.7,
      ease: 'power1.in',
      onComplete: () => {
        gsap.killTweensOf(c.scale);
        c.destroy({ children: true });
      },
    });
  }

  private pop(x: number, y: number, text: string, tint: number, scale: number): void {
    if (this.fx.children.length > 14) return;
    const L = this.ctx.layout;
    const t = new BitmapText({ text, style: { fontFamily: FONT_UI, fontSize: 40 } });
    t.anchor.set(0.5, 1);
    t.tint = tint;
    const half = (t.width * scale) / 2 + 12;
    t.position.set(Math.max(L.safe.x0 + half, Math.min(L.safe.x1 - half, x)), y);
    t.scale.set(0.1);
    this.fx.addChild(t);
    gsap.to(t.scale, { x: scale, y: scale, duration: 0.3, ease: 'back.out(2.5)' });
    gsap.to(t, {
      y: t.y - 40,
      alpha: 0,
      duration: 0.5,
      delay: 1.1,
      ease: 'power1.in',
      onComplete: () => {
        gsap.killTweensOf(t.scale);
        t.destroy();
      },
    });
  }

  destroy(): void {
    for (const c of [...this.fx.children]) {
      gsap.killTweensOf(c);
      gsap.killTweensOf(c.scale);
    }
    if (this.bigPanel) gsap.killTweensOf(this.bigPanel.scale);
    if (this.boardScore) gsap.killTweensOf(this.boardScore.scale);
    this.kids.clear();
    this.snd?.destroy();
    this.container.destroy({ children: true });
  }
}
