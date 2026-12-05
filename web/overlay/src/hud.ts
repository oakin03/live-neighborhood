import { Container, FillGradient, Graphics, NineSliceSprite, Sprite, type Filter } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import gsap from 'gsap';
import type { Effect, Quality, Snapshot } from '../../../src/shared/protocol.js';
import { ANNOUNCE_LOW_CONCEPTS, type Layout } from './layout.js';
import type { Particles } from './particles.js';
import type { CommonTextures } from './sceneApi.js';
import { hex } from './textures.js';
import { Bt, C, CachedText, TIER_COLORS, clamp01, crownIcon, displayStyle, drumIcon, fill, fmt, panel, peopleIcon, plain, textStyle, trunc } from './ui.js';

/**
 * Genel (konseptten bağımsız) ekran öğeleri: beğeni çubuğu (hedef işaretleri + kalan sayı), dönen çağrı,
 * halay başı rozeti (K5'te 60 sn EFSANE vurgusu), liderlik tablosu, sabit hediye etkileri, kuyruk, hediye bildirimleri,
 * büyük duyurular, onur turu kartı, düello, oylama kartı, "bağlantı bekleniyor", mola ekranı ve konsept geçiş perdesi.
 * Animasyonlar gsap ile (Pixi ticker'ına bağlı, 30 fps). Sık değişen sayılar BitmapText; emoji içeren seyrek metinler Text.
 */

interface Toast {
  c: Container;
  bg: NineSliceSprite;
  stripe: Sprite;
  icon: Sprite;
  l1: Bt;
  l2: Bt;
  busy: boolean;
  slot: number;
}

export class Hud {
  readonly container = new Container();
  private readonly L: Layout;
  private q: Quality = 'medium';
  private glowFilter: Filter | null = null;
  private readonly heartsLayer = new Container();

  // beğeni çubuğu
  private readonly bar = new Container();
  private readonly barFillWrap = new Container();
  private readonly barMask = new Graphics();
  private readonly barShine: Sprite;
  private readonly barCap: Sprite;
  private readonly barFlash = new Graphics();
  private readonly barHeart: Sprite;
  private readonly barTicks: Sprite[] = [];
  private readonly barRainGlow = new Graphics();
  private readonly barText = new Bt('ui', 19);
  private readonly goalText = new Bt('small', 14, 0, 0.5, C.gold);
  private readonly figureText = new Bt('small', 14, 0.5, 0.5, C.cream);
  private readonly rateText = new Bt('small', 14, 1, 0.5, C.pinkLight);
  private readonly remainText = new Bt('small', 15, 0.5, 0.5, C.cream);
  private readonly rainChip = new Container();
  private readonly goalMedal = new Container();
  private shownTotal = -1;
  private lastTotal = 0;
  private lastGoal = -1;
  private heartAcc = 0;

  // çağrı
  private readonly cta = new Container();
  private readonly ctaBg = new Graphics();
  private readonly ctaText: CachedText;
  private ctaPending = '';

  // halay başı rozeti
  private readonly lead = new Container();
  private readonly leadBg = new Graphics();
  private readonly leadRole = new Bt('small', 13, 0, 0.5, C.gold);
  private readonly leadNick = new Bt('ui', 22, 0, 0.5);
  private readonly leadTimer = new Graphics();
  private readonly leadMedal = new Graphics();
  private leadKeyShown = '\u0000';
  private leadLegend = false;

  // liderlik
  private readonly board = new Container();
  private readonly boardRows: { nick: Bt; pts: Bt; last: string }[] = [];
  // hediye etkileri
  private readonly gifts = new Container();
  private readonly giftRows = new Container();
  private giftKey = '';
  private giftLabels: string[] = [];
  // kuyruk
  private readonly queue = new Container();
  private readonly queueBg = new Graphics();
  private readonly queueText = new Bt('ui', 19, 0, 0.5);
  private readonly queueSub = new Bt('small', 12, 0.5, 0.5, C.pinkLight);
  private lastQueueW = -1;
  // bildirimler
  private readonly toasts: Toast[] = [];
  private toastOrder: Toast[] = [];
  private toastBaseY = 0;
  // duyuru
  private readonly announceQ: string[] = [];
  private readonly announce = new Container();
  private readonly announceBg = new Graphics();
  private readonly announceText: CachedText;
  private readonly announceCrown = new Graphics();
  private announcing = false;
  // onur turu
  private readonly honor = new Container();
  private readonly honorTitle: CachedText;
  private readonly honorNames: Bt[] = [];
  private honorKey = '';
  // düello
  private readonly duel = new Container();
  private readonly duelBar = new Graphics();
  private readonly duelNames: Bt[] = [new Bt('ui', 18, 0, 0.5), new Bt('ui', 18, 1, 0.5)];
  private readonly duelScores: Bt[] = [new Bt('ui', 26, 0, 0.5), new Bt('ui', 26, 1, 0.5)];
  private readonly duelMembers: Bt[] = [new Bt('small', 13, 0, 0.5, C.muted), new Bt('small', 13, 1, 0.5, C.muted)];
  private readonly duelCmd: Bt[] = [new Bt('small', 15, 0.5, 0.5), new Bt('small', 15, 0.5, 0.5)];
  private readonly duelTimer = new Bt('ui', 22, 0.5, 0.5);
  private readonly duelResult: CachedText;
  private duelSplit = 0.5;
  private duelSwatch = new Graphics();
  private duelColorKey = '';
  // oylama
  private readonly vote = new Container();
  private readonly voteTitle: CachedText;
  private readonly voteMsg: CachedText;
  private readonly voteNotice: CachedText;
  private readonly voteRows: { name: Bt; bar: Graphics; num: Bt; chip: Graphics; key: string }[] = [];
  private readonly voteTimer = new Bt('ui', 24, 0.5, 0.5);
  private readonly voteRing = new Graphics();
  private voteWasOn = false;
  // tam ekran katmanlar
  private readonly waiting = new Container();
  private readonly waitingDrum = new Container();
  private readonly waitingMallet = new Graphics();
  private readonly waitingRings: Sprite[] = [];
  private readonly waitingText: CachedText;
  private readonly pause = new Container();
  private readonly pauseText: CachedText;
  private readonly pauseSteam: Sprite[] = [];
  private readonly curtain = new Container();
  private readonly curtainL = new Container();
  private readonly curtainR = new Container();
  private readonly curtainText: CachedText;
  private readonly curtainStars: Sprite[] = [];
  private readonly curtainPlaque = new Graphics();
  /** Mahalle açıkken oylama kartı ve geçiş perdesi yerine mahalle haritası (mahalle.ts) kullanılır */
  mahalleMode = false;
  private conceptId = '';

  constructor(
    layout: Layout,
    private readonly texts: Record<string, string>,
    private readonly fontFamily: string,
    private readonly particles: Particles,
    private readonly tex: CommonTextures,
    private readonly announceSeconds: number,
  ) {
    this.L = layout;
    const L = layout;
    const vertical = L.orientation === 'vertical';
    const ff = fontFamily;

    // ---------------- beğeni çubuğu ----------------
    const B = L.bar;
    this.bar.position.set(B.x, B.y);
    const pbg = new Graphics();
    // panel bar'ın iki yanına eşit taşar (kalp solda, madalyon sağda) → görsel blok bar merkezinde
    panel(pbg, -40, -30, B.w + 80, B.h + 58, { r: 18, alpha: 0.86 });
    // ray
    pbg.roundRect(0, 0, B.w, B.h, B.h / 2).fill(0x0c0309).stroke({ color: 0x000000, width: 2, alpha: 0.6 });
    pbg.roundRect(3, B.h * 0.55, B.w - 6, B.h * 0.4, B.h / 4).fill({ color: 0xffffff, alpha: 0.04 });
    this.barRainGlow.roundRect(-4, -4, B.w + 8, B.h + 8, B.h / 2 + 4).stroke({ color: C.pink, width: 5, alpha: 0.9 });
    this.barRainGlow.alpha = 0;
    // dolgu (gradyan) maskeli
    const fillG = new Graphics();
    const stops = [
      { offset: 0, color: '#ff2d6f' },
      { offset: 0.55, color: '#ff5a8a' },
      { offset: 1, color: '#ffb04a' },
    ];
    fillG.roundRect(3, 3, B.w - 6, B.h - 6, (B.h - 6) / 2).fill({ fill: gradient(stops, false) });
    fillG.roundRect(8, 5, B.w - 16, (B.h - 6) * 0.32, 4).fill({ color: 0xffffff, alpha: 0.28 });
    this.barShine = new Sprite(tex.streak);
    this.barShine.anchor.set(0.5);
    this.barShine.height = B.h * 1.6;
    this.barShine.width = 90;
    this.barShine.rotation = 0.3;
    this.barShine.y = B.h / 2;
    this.barShine.blendMode = 'add';
    this.barMask.rect(0, 0, 1, B.h).fill(0xffffff);
    this.barFillWrap.addChild(fillG, this.barShine);
    this.barFillWrap.mask = this.barMask;
    this.barCap = new Sprite(tex.spark);
    this.barCap.anchor.set(0.5);
    this.barCap.y = B.h / 2;
    this.barCap.scale.set(1.4);
    this.barCap.blendMode = 'add';
    this.barFlash.roundRect(0, 0, B.w, B.h, B.h / 2).fill(0xffffff);
    this.barFlash.alpha = 0;
    for (const t of [0.25, 0.5, 0.75]) {
      const s = new Sprite(tex.dot);
      s.anchor.set(0.5);
      s.position.set(B.w * t, B.h / 2);
      s.scale.set(0.9);
      s.tint = 0x000000;
      s.alpha = 0.5;
      this.barTicks.push(s);
    }
    // hedef madalyonu (sağ uç; kalbin aynası: x = B.w + 16 ↔ kalp x = -16)
    const gm = new Graphics();
    gm.circle(0, 0, 21).fill(C.goldDeep).stroke({ color: 0x5a3500, width: 2 });
    gm.circle(0, 0, 17).fill(0x3a1030);
    drumIcon(gm, 0, 0, 10);
    this.goalMedal.addChild(gm);
    this.goalMedal.position.set(B.w + 16, B.h / 2);
    // kalp (sol uç)
    this.barHeart = new Sprite(tex.heart);
    this.barHeart.anchor.set(0.5);
    this.barHeart.position.set(-16, B.h / 2);
    this.barHeart.scale.set(1.7);
    this.barText.view.position.set(B.w / 2, B.h / 2 + 1);
    this.goalText.view.position.set(14, -14);
    this.figureText.view.position.set(B.w / 2, -14);
    this.rateText.view.position.set(B.w - 14, -14);
    this.remainText.view.position.set(B.w / 2, B.h + 14);
    // kalp yağmuru rozeti
    const rc = new Graphics().roundRect(-62, -12, 124, 24, 12).fill(C.pink).stroke({ color: 0xffffff, width: 2 });
    const rt = new Bt('small', 14, 0.5, 0.5);
    rt.set('KALP YAĞMURU!');
    this.rainChip.addChild(rc, rt.view);
    this.rainChip.position.set(B.w / 2, B.h + 14);
    this.rainChip.visible = false;
    this.bar.addChild(pbg, this.barRainGlow, this.barFillWrap, this.barMask, this.barCap, this.barFlash, ...this.barTicks, this.goalMedal, this.barHeart, this.barText.view, this.goalText.view, this.figureText.view, this.rateText.view, this.remainText.view, this.rainChip);
    gsap.to(this.barShine, { x: B.w + 60, duration: 2.2, ease: 'none', repeat: -1, repeatDelay: 1.2, startAt: { x: -60 } });

    // ---------------- çağrı ----------------
    this.cta.position.set(L.cta.x, L.cta.y);
    this.ctaText = new CachedText(textStyle(ff, vertical ? 21 : 20, '#fff6e0', { stroke: { color: '#3a0a1e', width: 4, join: 'round' } }));
    this.cta.addChild(this.ctaBg, this.ctaText.view);
    gsap.to(this.cta.scale, { x: 1.035, y: 1.035, duration: 0.9, ease: 'sine.inOut', yoyo: true, repeat: -1 });

    // ---------------- halay başı rozeti ----------------
    this.lead.position.set(L.lead.x, L.lead.y);
    this.lead.addChild(this.leadBg, this.leadTimer, this.leadMedal, this.leadRole.view, this.leadNick.view);

    // ---------------- liderlik ----------------
    const LB = L.leaderboard;
    this.board.position.set(LB.x, LB.y);
    const bbg = new Graphics();
    panel(bbg, 0, 0, LB.w, 150, { r: 14, alpha: 0.82 });
    const bt = new CachedText(textStyle(ff, 15, '#ffc857', { stroke: { color: '#1a0614', width: 3 } }), 0, 0.5);
    bt.set('🏆 EN ÇOK DESTEK');
    bt.view.position.set(12, 17);
    this.board.addChild(bbg, bt.view);
    const medal = [0xffd54f, 0xcfd8dc, 0xd7a46b, 0x6d4c7d, 0x6d4c7d];
    for (let i = 0; i < 5; i++) {
      const y = 41 + i * 23;
      const m = new Graphics().circle(20, y, 9).fill(medal[i] as number).stroke({ color: 0x000000, width: 1, alpha: 0.4 });
      const num = new Bt('small', 12, 0.5, 0.5, i < 3 ? 0x2a1000 : 0xffffff);
      num.set(String(i + 1));
      num.view.position.set(20, y + 0.5);
      const nick = new Bt('small', 15, 0, 0.5);
      nick.view.position.set(36, y);
      const pts = new Bt('small', 14, 1, 0.5, C.gold);
      pts.view.position.set(LB.w - 10, y);
      this.boardRows.push({ nick, pts, last: '' });
      this.board.addChild(m, num.view, nick.view, pts.view);
    }

    // ---------------- hediye etkileri (sabit — şans yok) ----------------
    const GL = L.giftLegend;
    this.gifts.position.set(GL.x, GL.y);
    const gbg = new Graphics();
    panel(gbg, 0, 0, GL.w, 150, { r: 14, alpha: 0.82 });
    const gt = new CachedText(textStyle(ff, 15, '#ffc857', { stroke: { color: '#1a0614', width: 3 } }), 0, 0.5);
    gt.set('🎁 HEDİYE = SABİT ETKİ');
    gt.view.position.set(12, 17);
    this.gifts.addChild(gbg, gt.view, this.giftRows);

    // ---------------- kuyruk ----------------
    this.queue.position.set(L.queue.x, L.queue.y);
    this.queue.addChild(this.queueBg, this.queueText.view, this.queueSub.view);
    this.queueSub.set('♥ beğeni atan öne geçer');
    this.queue.visible = false;

    // ---------------- bildirimler ----------------
    for (let i = 0; i < 3; i++) {
      const c = new Container();
      const bg = new NineSliceSprite({ texture: tex.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
      bg.tint = 0x1d0b22;
      bg.alpha = 0.9;
      bg.height = 44;
      const stripe = new Sprite(tex.pill);
      stripe.width = 10;
      stripe.height = 44;
      const icon = new Sprite(tex.star);
      icon.anchor.set(0.5);
      icon.position.set(24, 22);
      const l1 = new Bt('small', 15, 0, 0.5, C.gold);
      l1.view.position.set(42, 13);
      const l2 = new Bt('small', 14, 0, 0.5);
      l2.view.position.set(42, 31);
      c.addChild(bg, stripe, icon, l1.view, l2.view);
      c.visible = false;
      this.toasts.push({ c, bg, stripe, icon, l1, l2, busy: false, slot: 0 });
    }

    // ---------------- duyuru ----------------
    this.announce.position.set(L.announce.x, L.announce.y);
    this.announceText = new CachedText(displayStyle(vertical ? 30 : 30, '#ffffff', { wordWrap: true, wordWrapWidth: L.announce.maxWidth - 50, lineHeight: vertical ? 38 : 38, stroke: { color: '#5a0a24', width: 7, join: 'round' } }));
    this.announce.addChild(this.announceBg, this.announceCrown, this.announceText.view);
    this.announce.visible = false;

    // ---------------- onur turu ----------------
    const H = L.honor;
    this.honor.position.set(H.x, vertical ? L.leaderboard.y : H.y);
    const hbg = new Graphics();
    panel(hbg, -H.w / 2, 0, H.w, 128, { r: 18, border: C.pinkLight, top: 0x4a1538, bottom: 0x1d0b22, glow: C.pink });
    this.honorTitle = new CachedText(textStyle(ff, 18, '#ffd1dc', { wordWrap: true, wordWrapWidth: H.w - 30 }));
    this.honorTitle.view.position.set(0, 24);
    this.honor.addChild(hbg, this.honorTitle.view);
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * (H.w / 3.2);
      const m = new Graphics();
      m.circle(x, 64, 15).fill([0xffd54f, 0xcfd8dc, 0xd7a46b][i] as number).stroke({ color: 0x3a0a1e, width: 2 });
      const heart = new Sprite(tex.heartWhite);
      heart.anchor.set(0.5);
      heart.position.set(x, 64);
      heart.tint = 0xd81b60;
      const nm = new Bt('small', 15, 0.5, 0.5);
      nm.view.position.set(x, 96);
      this.honorNames.push(nm);
      this.honor.addChild(m, heart, nm.view);
    }
    this.honor.visible = false;

    // ---------------- düello ----------------
    const D = L.duel;
    this.duel.position.set(D.x, D.y);
    const dbg = new Graphics();
    panel(dbg, 0, 0, D.w, 150, { r: 18, alpha: 0.9 });
    const dt = new CachedText(displayStyle(20, '#ffc857'), 0.5, 0.5);
    dt.set('⚔️ BEĞENİ DÜELLOSU');
    dt.view.position.set(D.w / 2, 22);
    this.duelResult = new CachedText(displayStyle(26, '#ffffff'));
    this.duelResult.view.position.set(D.w / 2, 96);
    this.duelNames[0]?.view.position.set(16, 50);
    this.duelNames[1]?.view.position.set(D.w - 16, 50);
    this.duelScores[0]?.view.position.set(16, 78);
    this.duelScores[1]?.view.position.set(D.w - 16, 78);
    this.duelMembers[0]?.view.position.set(16, 102);
    this.duelMembers[1]?.view.position.set(D.w - 16, 102);
    this.duelCmd[0]?.view.position.set(D.w * 0.3, 132);
    this.duelCmd[1]?.view.position.set(D.w * 0.7, 132);
    this.duelTimer.view.position.set(D.w / 2, 72);
    this.duel.addChild(dbg, this.duelSwatch, this.duelBar, dt.view, this.duelResult.view, this.duelTimer.view);
    for (const arr of [this.duelNames, this.duelScores, this.duelMembers, this.duelCmd]) for (const b of arr) this.duel.addChild(b.view);
    this.duel.visible = false;

    // ---------------- oylama ----------------
    const V = L.vote;
    this.vote.position.set(V.x, V.y);
    const vbg = new Graphics();
    panel(vbg, 0, 0, V.w, V.h, { r: 18, alpha: 0.92, glow: C.gold });
    this.voteTitle = new CachedText(displayStyle(19, '#ffc857', { wordWrap: true, wordWrapWidth: V.w - 100 }), 0, 0.5);
    this.voteTitle.view.position.set(16, 30);
    this.voteMsg = new CachedText(displayStyle(30, '#ffffff', { wordWrap: true, wordWrapWidth: V.w - 40 }));
    this.voteMsg.view.position.set(V.w / 2, V.h / 2 + 10);
    this.voteNotice = new CachedText(textStyle(ff, 12, '#e6d5ff', { stroke: { color: '#000', width: 3 } }));
    this.voteNotice.view.position.set(V.w / 2, V.h - 16);
    this.voteTimer.view.position.set(V.w - 36, 32);
    const keyG = new Graphics();
    const keys: [number, string][] = [
      [0x4fc3f7, 'Yorum'],
      [0xff6f91, 'Beğeni'],
      [0xffd54f, 'Hediye'],
    ];
    this.vote.addChild(vbg, this.voteRing, this.voteTitle.view, this.voteMsg.view, this.voteNotice.view, this.voteTimer.view, keyG);
    keys.forEach(([c, n], i) => {
      const x = 18 + i * 92;
      keyG.roundRect(x, V.h - 44, 14, 10, 3).fill(c);
      const t = new Bt('small', 12, 0, 0.5, C.muted);
      t.set(n);
      t.view.position.set(x + 19, V.h - 39);
      this.vote.addChild(t.view);
    });
    for (let i = 0; i < 4; i++) {
      const y = 76 + i * 44;
      const chip = new Graphics().roundRect(14, y - 14, 28, 28, 8).fill(C.gold);
      const num = new Bt('ui', 16, 0.5, 0.5, 0x2a1000);
      num.set(String(i + 1));
      num.view.position.set(28, y + 1);
      const name = new Bt('ui', 17, 0, 0.5);
      name.view.position.set(52, y);
      const bar = new Graphics();
      bar.position.set(V.w * 0.44, y - 11);
      const n2 = new Bt('small', 16, 1, 0.5, C.cream);
      n2.view.position.set(V.w - 14, y);
      const grp = new Container();
      grp.addChild(chip, num.view, name.view, bar, n2.view);
      this.vote.addChild(grp);
      this.voteRows.push({ name, bar, num: n2, chip, key: '' });
    }
    this.vote.visible = false;

    // ---------------- bağlantı bekleniyor ----------------
    const wd = new Graphics().rect(0, 0, L.width, L.height).fill({ color: 0x0b0614, alpha: 0.78 });
    const cx = vertical ? L.safe.cx : L.width / 2;
    this.waitingDrum.position.set(cx, L.height * 0.44);
    for (let i = 0; i < 2; i++) {
      const r = new Sprite(tex.ring);
      r.anchor.set(0.5);
      r.tint = C.gold;
      this.waitingRings.push(r);
      this.waitingDrum.addChild(r);
    }
    const drum = drumIcon(new Graphics(), 0, 0, 46);
    this.waitingMallet.moveTo(0, 0).lineTo(0, -46).stroke({ color: 0x6d4c41, width: 6, cap: 'round' }).circle(0, -50, 10).fill(0x8d6e63).stroke({ color: 0x3e2723, width: 2 });
    this.waitingMallet.position.set(40, -10);
    this.waitingDrum.addChild(drum, this.waitingMallet);
    this.waitingText = new CachedText(displayStyle(28, '#ffffff'));
    this.waitingText.view.position.set(cx, L.height * 0.44 + 92);
    const ws = new CachedText(textStyle(ff, 16, '#cdb8d6'));
    ws.set('Oyun ekranı donmaz — bağlantı gelince kaldığı yerden devam eder');
    ws.view.position.set(cx, L.height * 0.44 + 134);
    if (vertical) ws.view.style.wordWrap = true;
    ws.view.style.wordWrapWidth = L.safe.x1 - L.safe.x0 - 30;
    this.waiting.addChild(wd, this.waitingDrum, this.waitingText.view, ws.view);
    this.waiting.visible = false;

    // ---------------- mola ----------------
    const pd = new Graphics().rect(0, 0, L.width, L.height).fill({ color: 0x140804, alpha: 0.8 });
    const pw = Math.min(L.width * 0.8, 560);
    const pc = new Graphics();
    panel(pc, cx - pw / 2, L.height * 0.36, pw, 220, { r: 24, top: 0x6a2410, bottom: 0x2a0c06 });
    // çay bardağı (ince belli) + tabak
    const glass = new Graphics();
    const gx = cx;
    const gy = L.height * 0.36 + 92;
    glass.ellipse(gx, gy + 34, 38, 8).fill(0xc62828).stroke({ color: 0x7f0000, width: 2 });
    glass.poly([gx - 18, gy - 30, gx + 18, gy - 30, gx + 11, gy, gx + 17, gy + 30, gx - 17, gy + 30, gx - 11, gy]).fill({ color: 0xffffff, alpha: 0.25 }).stroke({ color: 0xffffff, width: 2, alpha: 0.8 });
    glass.poly([gx - 15, gy - 20, gx + 15, gy - 20, gx + 10, gy, gx + 15.5, gy + 27, gx - 15.5, gy + 27, gx - 10, gy]).fill(0xb7410e);
    glass.rect(gx - 13, gy - 20, 26, 3).fill({ color: 0xffffff, alpha: 0.3 });
    for (let i = 0; i < 3; i++) {
      const s = new Sprite(tex.spark);
      s.anchor.set(0.5);
      s.position.set(gx - 10 + i * 10, gy - 40);
      s.alpha = 0.5;
      this.pauseSteam.push(s);
    }
    this.pauseText = new CachedText(displayStyle(30, '#fff4d6', { wordWrap: true, wordWrapWidth: pw - 40 }));
    this.pauseText.view.position.set(cx, L.height * 0.36 + 180);
    this.pause.addChild(pd, pc, glass, ...this.pauseSteam, this.pauseText.view);
    this.pause.visible = false;

    // ---------------- geçiş perdesi ----------------
    const half = L.width / 2 + 4;
    const drawCurtain = (side: -1 | 1) => {
      const g = new Graphics();
      g.rect(0, 0, half, L.height).fill(0x7a0618);
      const folds = Math.round(half / 40);
      for (let i = 0; i < folds; i++) {
        const x = (i / folds) * half;
        g.rect(x, 0, half / folds / 2, L.height).fill({ color: 0x000000, alpha: 0.22 });
        g.rect(x + half / folds / 2 - 3, 0, 6, L.height).fill({ color: 0xff4d6d, alpha: 0.12 });
      }
      g.rect(0, L.height - 34, half, 34).fill(0xc9961a);
      for (let x = 4; x < half; x += 12) g.poly([x, L.height - 34, x + 8, L.height - 34, x + 4, L.height - 16]).fill(0xffd54f);
      g.rect(0, 0, half, 54).fill(0x5a0412);
      for (let x = 0; x < half; x += 46) g.ellipse(x + 23, 54, 23, 12).fill(0x5a0412);
      g.rect(0, 50, half, 4).fill(0xf2c14e);
      const edge = side < 0 ? half - 8 : 0;
      g.rect(edge, 0, 8, L.height).fill({ color: 0x000000, alpha: 0.35 });
      return g;
    };
    this.curtainL.addChild(drawCurtain(-1));
    this.curtainR.addChild(drawCurtain(1));
    this.curtainText = new CachedText(displayStyle(vertical ? 46 : 52, '#ffd700', { stroke: { color: '#3a0000', width: 9 }, wordWrap: true, wordWrapWidth: L.width - 80 }));
    this.curtainText.view.position.set(cx, L.height / 2);
    for (let i = 0; i < 6; i++) {
      const s = new Sprite(tex.star);
      s.anchor.set(0.5);
      s.tint = 0xffd54f;
      this.curtainStars.push(s);
    }
    this.curtainPlaque.position.set(cx, L.height / 2);
    this.curtain.addChild(this.curtainL, this.curtainR, this.curtainPlaque, ...this.curtainStars, this.curtainText.view);
    this.curtain.visible = false;

    this.container.addChild(this.heartsLayer, this.bar, this.cta, this.lead, this.board, this.gifts, this.honor, this.duel, this.vote, this.queue);
    for (const t of this.toasts) this.container.addChild(t.c);
    this.container.addChild(this.announce, this.curtain, this.pause, this.waiting);
  }

  // =====================================================================

  /**
   * Mahalle katmanlarını HUD sırasına yerleştirir: harita kartı bildirimlerin altına,
   * kutlama duyurunun üstüne, tam ekran harita yürüyüşü mola/bağlantı ekranlarının altına.
   */
  mount(card: Container, celebrate: Container, full: Container): void {
    const firstToast = this.toasts[0]?.c;
    this.container.addChildAt(card, firstToast ? this.container.getChildIndex(firstToast) : this.container.children.length);
    this.container.addChildAt(celebrate, this.container.getChildIndex(this.announce) + 1);
    this.container.addChildAt(full, this.container.getChildIndex(this.pause));
  }

  pushAnnouncement(text: string): void {
    if (!text) return;
    if (this.announceQ.length > 5) this.announceQ.shift();
    this.announceQ.push(text);
  }

  /** Sunucu efektleri (bildirim, kutlama) */
  effect(e: Effect): void {
    switch (e.name) {
      case 'gift': {
        const t = Math.max(1, Math.min(5, e.tier ?? 1));
        const rep = Number(e.data?.repeat ?? 1);
        const label = this.giftLabels[t - 1] ?? `K${t}`;
        this.toast(e.n ?? '', `${label}${rep > 1 ? `  x${rep}` : ''}`, TIER_COLORS[t] as number, t >= 3 ? this.tex.star : this.tex.heart, t);
        break;
      }
      case 'ribbon':
        this.toast(e.n ?? '', 'takip etti → kalıcı kurdele', 0x8bd3ff, this.tex.heart, 0);
        break;
      case 'share':
        this.toast(e.n ?? '', 'paylaştı → parıltı + 3 misafir', 0x3ad6c5, this.tex.star, 0);
        break;
      case 'member':
        this.toast(e.n ?? '', 'kanala üye oldu!', 0xffc857, this.tex.star, 0);
        break;
      case 'goal': {
        gsap.fromTo(this.barFlash, { alpha: 0.9 }, { alpha: 0, duration: 0.8, ease: 'power2.out' });
        gsap.fromTo(this.goalMedal.scale, { x: 1.8, y: 1.8 }, { x: 1, y: 1, duration: 0.7, ease: 'elastic.out(1, 0.4)' });
        const B = this.L.bar;
        this.particles.burst(this.tex.confetti, B.x + B.w + 16, B.y + B.h / 2, this.q === 'low' ? 25 : 60, { speed: 320, tints: [0xff5252, 0xffd740, 0x69f0ae, 0x40c4ff, 0xe040fb], wobble: 40, drag: 0.6 });
        break;
      }
      case 'lead':
        gsap.fromTo(this.lead.scale, { x: 1.3, y: 1.3 }, { x: 1, y: 1, duration: 0.6, ease: 'back.out(3)' });
        break;
      case 'voteStart':
        break;
    }
  }

  private toast(nick: string, line2: string, color: number, icon: CachedTexture, tier: number): void {
    const T = this.L.toasts;
    let t = this.toasts.find((x) => !x.busy);
    if (!t) {
      // en eskiyi hemen çıkar
      t = this.toastOrder.shift() as Toast;
      gsap.killTweensOf(t.c);
    }
    t.busy = true;
    t.l1.set(trunc(plain(nick), 16) || 'İzleyici');
    t.l2.set(plain(line2));
    const w = Math.max(t.l1.view.width, t.l2.view.width) + 56;
    t.bg.width = w;
    t.stripe.tint = color;
    t.icon.texture = icon;
    t.icon.tint = tier >= 3 ? color : 0xffffff;
    t.icon.scale.set(tier >= 3 ? 1.3 : 1);
    this.toastOrder = this.toastOrder.filter((x) => x !== t);
    this.toastOrder.push(t);
    this.layoutToasts();
    t.c.visible = true;
    t.c.alpha = 1;
    gsap.killTweensOf(t.c);
    // hizalama: sol kenardan / sağ kenardan kayar, ortalıysa yerinde belirir
    const tx = T.align === 'left' ? T.x : T.align === 'right' ? T.x - w : T.x - w / 2;
    const fromX = T.align === 'left' ? T.x - w - 20 : T.align === 'right' ? this.L.width + 20 : tx;
    const outX = T.align === 'left' ? tx - 30 : T.align === 'right' ? tx + 30 : tx;
    if (T.align === 'center') gsap.fromTo(t.c, { x: tx, alpha: 0 }, { alpha: 1, duration: 0.3, ease: 'power1.out' });
    else gsap.fromTo(t.c, { x: fromX }, { x: tx, duration: 0.35, ease: 'back.out(1.6)' });
    gsap.to(t.c, {
      alpha: 0,
      x: outX,
      duration: 0.35,
      delay: 3.6 + tier * 0.3,
      ease: 'power1.in',
      onComplete: () => {
        t.busy = false;
        t.c.visible = false;
        this.toastOrder = this.toastOrder.filter((x) => x !== t);
        this.layoutToasts();
      },
    });
  }

  private layoutToasts(): void {
    const n = this.toastOrder.length;
    const base = this.toastBaseY || this.L.toasts.y;
    for (let i = 0; i < n; i++) {
      const t = this.toastOrder[n - 1 - i] as Toast;
      const y = base + i * 50;
      if (t.c.y === 0) t.c.y = y;
      else gsap.to(t.c, { y, duration: 0.25, ease: 'power2.out', overwrite: 'auto' });
    }
  }

  setQuality(q: Quality): void {
    if (q === this.q) return;
    this.q = q;
    if (q === 'high') {
      this.glowFilter ??= new GlowFilter({ distance: 12, outerStrength: 1.6, innerStrength: 0, color: 0xffc857, quality: 0.25 });
      this.announce.filters = [this.glowFilter];
    } else this.announce.filters = null;
  }

  update(s: Snapshot | null, connected: boolean, now: number, dtMs: number, quality: Quality): void {
    this.setQuality(quality);
    const L = this.L;
    // Bağlantı bekleniyor: WS kopuk veya platform bağlı değil — oyun ekranı donmaz, animasyon döner
    const waiting = !connected || !s || s.waiting;
    this.waiting.visible = waiting;
    if (waiting) {
      const hit = Math.abs(Math.sin(now / 260));
      this.waitingMallet.rotation = -0.7 + hit * 0.9;
      this.waitingDrum.scale.set(1 + (hit > 0.95 ? 0.05 : 0));
      for (let i = 0; i < this.waitingRings.length; i++) {
        const r = this.waitingRings[i] as Sprite;
        const t = ((now / 1600 + i * 0.5) % 1 + 1) % 1;
        r.scale.set(1.6 + t * 3.2, 1.6 + t * 3.2);
        r.alpha = (1 - t) * 0.6;
      }
      const dots = '.'.repeat(1 + (Math.floor(now / 400) % 3));
      this.waitingText.set((s?.waitingText || this.texts.waiting || 'Bağlantı bekleniyor').replace(/[.…]+$/, '') + dots);
    }
    // tam ekran katman açıkken duyuru beklemede kalır (üst üste binmesin)
    this.conceptId = s?.conceptId ?? '';
    const blocked = waiting || !!s?.paused || !!s?.transition;
    this.announce.renderable = !blocked;
    if (!blocked) this.updateAnnouncements(now);
    if (!s) return;

    const overlayBusy = !!s.vote || !!s.duel;
    // oylama/düello kartı bildirim sütunuyla çakışıyorsa bildirimler kartın altına iner
    const tb = s.vote && this.overlapsToasts(L.vote.x, L.vote.w) ? L.vote.y + L.vote.h + 12 : s.duel && this.overlapsToasts(L.duel.x, L.duel.w) ? L.duel.y + 162 : L.toasts.y;
    if (tb !== this.toastBaseY) {
      this.toastBaseY = tb;
      this.layoutToasts();
    }
    const honorOn = s.honor.length > 0;
    this.updateBar(s, now, dtMs, quality);
    this.updateCta(s.cta);
    this.updateLead(s, now);
    // sol/sağ kartlar: oylama/düello/onur turu sırasında gizlenir (aynı alanı kullanırlar)
    this.board.visible = !overlayBusy && !(honorOn && L.orientation === 'vertical') && s.leaderboard.length > 0;
    if (this.board.visible) this.updateBoard(s);
    this.updateGiftLegend(s);
    this.gifts.visible = !overlayBusy && !(honorOn && L.orientation === 'vertical') && s.giftLegend.length > 0;
    this.updateHonor(s);
    this.updateQueue(s);
    this.updateDuel(s, now);
    this.updateVote(s, now);
    this.updateCurtain(s, now);
    this.pause.visible = s.paused;
    if (s.paused) {
      this.pauseText.set(s.pauseText);
      for (let i = 0; i < this.pauseSteam.length; i++) {
        const st = this.pauseSteam[i] as Sprite;
        const t = ((now / 1800 + i * 0.33) % 1 + 1) % 1;
        st.y = L.height * 0.36 + 92 - 40 - t * 50;
        st.x = L.width / 2 - 10 + i * 10 + Math.sin(now / 300 + i * 2) * 6;
        st.alpha = (1 - t) * 0.5;
        st.scale.set(0.8 + t * 1.2);
      }
    }
  }

  /** [x, x+w] aralığı bildirim sütunuyla (~260 px) yatayda kesişiyor mu */
  private overlapsToasts(x: number, w: number): boolean {
    const T = this.L.toasts;
    const tw = 260;
    const t0 = T.align === 'left' ? T.x : T.align === 'right' ? T.x - tw : T.x - tw / 2;
    return x < t0 + tw && x + w > t0;
  }

  // ---------------- parçalar ----------------

  private updateBar(s: Snapshot, now: number, dtMs: number, quality: Quality): void {
    const L = this.L;
    const B = L.bar;
    const lk = s.likes;
    if (this.shownTotal < 0 || lk.goalIndex !== this.lastGoal) this.shownTotal = lk.goalIndex !== this.lastGoal && this.lastGoal >= 0 ? lk.prevGoal : lk.total;
    this.lastGoal = lk.goalIndex;
    this.shownTotal += (lk.total - this.shownTotal) * Math.min(1, dtMs / 250);
    if (Math.abs(lk.total - this.shownTotal) < 0.5) this.shownTotal = lk.total;
    const span = Math.max(1, lk.goal - lk.prevGoal);
    const prog = clamp01((this.shownTotal - lk.prevGoal) / span);
    const fw = Math.max(B.h, (B.w - 6) * prog);
    this.barMask.scale.x = fw + 3;
    this.barCap.x = fw;
    this.barCap.alpha = 0.6 + Math.sin(now / 120) * 0.3;
    for (let i = 0; i < this.barTicks.length; i++) {
      const tk = this.barTicks[i] as Sprite;
      const passed = prog >= (i + 1) * 0.25;
      tk.tint = passed ? 0xfff3c4 : 0x000000;
      tk.alpha = passed ? 0.95 : 0.45;
    }
    this.barText.set(`${fmt(this.shownTotal)} / ${fmt(lk.goal)}`);
    this.goalText.set(`HEDEF ${lk.goalIndex + 1}`);
    const scene = s.scene as { figure?: string } | null;
    this.figureText.set(scene?.figure ? `${s.conceptName.toLocaleUpperCase('tr')} · ${scene.figure.toLocaleUpperCase('tr')}` : s.conceptName.toLocaleUpperCase('tr'));
    this.rateText.set(`${lk.rate.toFixed(1).replace('.', ',')} beğeni/sn`);
    this.remainText.set(lk.remaining > 0 ? `Sıradaki hedefe ${fmt(lk.remaining)} beğeni` : 'Hedef tamam!');
    this.remainText.view.visible = !lk.rain;
    this.rainChip.visible = lk.rain;
    this.barRainGlow.alpha = lk.rain ? 0.55 + Math.sin(now / 110) * 0.45 : 0;
    if (lk.rain) this.rainChip.scale.set(1 + Math.abs(Math.sin(now / 160)) * 0.08);
    // kalp: beğeni geldikçe atar
    if (lk.total > this.lastTotal) {
      if (!gsap.isTweening(this.barHeart.scale)) gsap.fromTo(this.barHeart.scale, { x: 2.1, y: 2.1 }, { x: 1.7, y: 1.7, duration: 0.3, ease: 'power2.out' });
    }
    this.lastTotal = lk.total;
    // kalp yağmuru (bütçe dahilinde)
    if (lk.rain) {
      const perSec = quality === 'low' ? 8 : quality === 'medium' ? 18 : 28;
      this.heartAcc += (perSec * dtMs) / 1000;
      // bütçenin ~%40'ı diğer efektlere ayrılır
      const reserve = this.particles.budget * 0.4;
      while (this.heartAcc >= 1) {
        this.heartAcc--;
        if (this.particles.free <= reserve) continue;
        const big = Math.random() < 0.12;
        const white = Math.random() < 0.35;
        this.particles.spawn(white ? this.tex.heartWhite : this.tex.heart, Math.random() * L.width, -20, { vy: 150 + Math.random() * 130, vx: (Math.random() - 0.5) * 40, g: 30, life: L.height / 200, spin: (Math.random() - 0.5) * 2, scale: big ? 1.5 : 0.6 + Math.random() * 0.6, wobble: 40, tint: white ? (HEART_TINTS[Math.floor(Math.random() * 3)] as number) : 0xffffff, alpha: 0.9, fade: false });
      }
    }
  }

  private updateCta(text: string): void {
    if (!text || text === this.ctaPending) return;
    this.ctaPending = text;
    const first = this.ctaText.value === '\u0000';
    const apply = () => {
      this.ctaText.set(text);
      const w = this.ctaText.view.width + 40;
      const h = this.ctaText.view.height + 14;
      this.ctaBg.clear();
      this.ctaBg.roundRect(-w / 2 + 2, -h / 2 + 4, w, h, h / 2).fill({ color: 0x000000, alpha: 0.35 });
      this.ctaBg.roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color: 0x8a1238, alpha: 0.92 }).stroke({ color: C.pinkLight, width: 2 });
      this.ctaBg.roundRect(-w / 2 + 10, -h / 2 + 3, w - 20, h * 0.35, h / 4).fill({ color: 0xffffff, alpha: 0.12 });
    };
    if (first) {
      apply();
      return;
    }
    gsap.killTweensOf(this.cta);
    gsap.to(this.cta, {
      alpha: 0,
      y: this.L.cta.y - 10,
      duration: 0.22,
      ease: 'power1.in',
      onComplete: () => {
        apply();
        gsap.fromTo(this.cta, { alpha: 0, y: this.L.cta.y + 12 }, { alpha: 1, y: this.L.cta.y, duration: 0.4, ease: 'back.out(2)' });
      },
    });
  }

  private updateLead(s: Snapshot, now: number): void {
    const legend = s.legend && s.legend.until > now ? s.legend : null;
    const key = `${s.lead?.k ?? ''}|${s.lead?.n ?? ''}|${legend ? 'L' : ''}|${s.leadRoleName}`;
    if (key !== this.leadKeyShown) {
      const changed = this.leadKeyShown !== '\u0000' && (s.lead?.k ?? '') !== this.leadKeyShown.split('|')[0];
      this.leadKeyShown = key;
      this.leadLegend = !!legend;
      const role = (legend ? `EFSANE · ${s.leadRoleName}` : s.leadRoleName).toLocaleUpperCase('tr');
      this.leadRole.set(role);
      this.leadNick.set(s.lead ? trunc(plain(s.lead.n), 16) : 'Sen de katıl!');
      this.leadNick.view.tint = s.lead ? (legend ? 0xfff3a0 : 0xffffff) : C.muted;
      this.leadNick.view.scale.set(s.lead ? 1 : 0.72);
      const tw = Math.max(this.leadRole.view.width, this.leadNick.view.width * this.leadNick.view.scale.x);
      const w = tw + 74;
      const h = 48;
      const x0 = -w / 2;
      this.leadBg.clear();
      panel(this.leadBg, x0, -h / 2, w, h, { r: h / 2, border: legend ? 0xfff176 : C.gold, top: legend ? 0x6a4a00 : 0x4a1a10, bottom: legend ? 0x2a1a00 : 0x1d0b22, glow: legend ? 0xffd54f : undefined });
      this.leadMedal.clear();
      this.leadMedal.circle(x0 + 24, 0, 19).fill(legend ? 0xffe066 : C.goldDeep).stroke({ color: 0x5a3500, width: 2 });
      crownIcon(this.leadMedal, x0 + 24, 1, 1, legend ? 0xffffff : 0xfff3c4);
      this.leadRole.view.position.set(x0 + 50, -10);
      this.leadNick.view.position.set(x0 + 50, 9);
      if (changed && s.lead) {
        gsap.fromTo(this.lead.scale, { x: 0.6, y: 0.2 }, { x: 1, y: 1, duration: 0.55, ease: 'back.out(2.5)' });
        this.particles.burst(this.tex.star, this.L.lead.x, this.L.lead.y, this.q === 'low' ? 10 : 24, { speed: 220, g: 200, tints: [0xffd700, 0xffffff], life: 1.1 });
      }
    }
    // efsane geri sayım çubuğu (60 sn)
    this.leadTimer.clear();
    if (legend) {
      const total = 60_000;
      const left = clamp01((legend.until - now) / total);
      const w = this.leadBg.width - 60;
      this.leadTimer.roundRect(-w / 2, 26, w, 5, 2.5).fill({ color: 0x000000, alpha: 0.5 });
      this.leadTimer.roundRect(-w / 2, 26, w * left, 5, 2.5).fill(0xffe066);
      this.lead.scale.set(1 + Math.sin(now / 220) * 0.025);
      if (this.q !== 'low' && Math.random() < 0.25) this.particles.spawn(this.tex.spark, this.L.lead.x + (Math.random() - 0.5) * w, this.L.lead.y + (Math.random() - 0.5) * 40, { vy: -30, life: 0.8, scale: 0.4, scaleEnd: 0, tint: 0xffe066, additive: true });
    } else if (this.leadLegend) this.leadLegend = false;
  }

  private updateBoard(s: Snapshot): void {
    for (let i = 0; i < 5; i++) {
      const row = this.boardRows[i] as (typeof this.boardRows)[number];
      const d = s.leaderboard[i];
      const k = d ? `${d.n}|${d.pts}` : '';
      if (k === row.last) continue;
      row.last = k;
      row.nick.set(d ? trunc(plain(d.n), 13) : '—');
      row.nick.view.tint = d ? 0xffffff : C.muted;
      row.pts.set(d ? fmt(d.pts) : '');
    }
  }

  private updateGiftLegend(s: Snapshot): void {
    const key = s.giftLegend.join('|');
    if (key === this.giftKey) return;
    this.giftKey = key;
    this.giftLabels = s.giftLegend.map((g) => plain(g.replace(/^K\d+\s*/, '')));
    for (const c of this.giftRows.removeChildren()) c.destroy({ children: true });
    const w = this.L.giftLegend.w;
    s.giftLegend.slice(0, 5).forEach((g, i) => {
      const y = 41 + i * 23;
      const m = /^K(\d+)\s*(.*)$/.exec(g);
      const tier = m ? Number(m[1]) : i + 1;
      const chip = new Graphics().roundRect(10, y - 9, 30, 18, 6).fill(TIER_COLORS[tier] ?? 0xffffff);
      const tt = new Bt('small', 12, 0.5, 0.5, 0x1a0614);
      tt.set(`K${tier}`);
      tt.view.position.set(25, y + 0.5);
      const label = new Bt('small', 14, 0, 0.5);
      label.set(trunc(plain(m ? (m[2] ?? '') : g), Math.floor((w - 52) / 7.4)));
      label.view.position.set(48, y);
      this.giftRows.addChild(chip, tt.view, label.view);
    });
  }

  private updateHonor(s: Snapshot): void {
    const on = s.honor.length > 0 && !s.vote && !s.duel;
    const key = s.honor.join('|');
    if (on && !this.honor.visible) {
      this.honor.visible = true;
      gsap.fromTo(this.honor, { alpha: 0 }, { alpha: 1, duration: 0.4 });
      gsap.fromTo(this.honor.scale, { x: 0.6, y: 0.6 }, { x: 1, y: 1, duration: 0.6, ease: 'back.out(2.2)' });
    } else if (!on) this.honor.visible = false;
    if (key !== this.honorKey) {
      this.honorKey = key;
      this.honorTitle.set(this.texts.honor ?? '❤️ Onur turu');
      for (let i = 0; i < 3; i++) (this.honorNames[i] as Bt).set(s.honor[i] ? trunc(plain(s.honor[i] as string), 12) : '');
    }
  }

  private updateQueue(s: Snapshot): void {
    const on = s.queue > 0;
    this.queue.visible = on;
    if (!on) return;
    if (this.queueText.set(plain(s.queueText) || `+${fmt(s.queue)} kişi sırada`)) {
      const tw = this.queueText.view.width;
      const w = tw + 64;
      if (Math.abs(w - this.lastQueueW) > 1) {
        this.lastQueueW = w;
        this.queueBg.clear();
        panel(this.queueBg, -w / 2, -22, w, 44, { r: 22, alpha: 0.85 });
        peopleIcon(this.queueBg, -w / 2 + 24, -2, C.gold);
        this.queueText.view.position.set(-w / 2 + 46, -4);
        this.queueSub.view.position.set(0, 12);
        this.queueSub.view.x = -w / 2 + 46 + tw / 2;
      }
    }
  }

  private updateDuel(s: Snapshot, now: number): void {
    const d = s.duel;
    if (!!d !== this.duel.visible) {
      this.duel.visible = !!d;
      if (d) gsap.fromTo(this.duel, { alpha: 0, y: this.L.duel.y - 30 }, { alpha: 1, y: this.L.duel.y, duration: 0.45, ease: 'back.out(1.8)' });
    }
    if (!d) return;
    const w = this.L.duel.w;
    const ck = d.colors.join('|');
    if (ck !== this.duelColorKey) {
      this.duelColorKey = ck;
      this.duelSwatch.clear();
      this.duelSwatch.roundRect(6, 36, 8, 76, 4).fill(hex(d.colors[0]));
      this.duelSwatch.roundRect(w - 14, 36, 8, 76, 4).fill(hex(d.colors[1]));
    }
    const total = d.scores[0] + d.scores[1];
    const left = total > 0 ? d.scores[0] / total : 0.5;
    this.duelSplit += (left - this.duelSplit) * 0.12;
    const bw = w - 32;
    const bx = 16;
    const by = 112;
    this.duelBar.clear();
    this.duelBar.roundRect(bx, by, bw, 14, 7).fill(hex(d.colors[1]));
    this.duelBar.roundRect(bx, by, Math.max(14, bw * this.duelSplit), 14, 7).fill(hex(d.colors[0]));
    this.duelBar.circle(bx + bw * this.duelSplit, by + 7, 10).fill(0xffffff).stroke({ color: 0x000000, width: 2, alpha: 0.5 });
    this.duelBar.roundRect(bx, by, bw, 14, 7).stroke({ color: 0xffffff, width: 1.5, alpha: 0.7 });
    for (let i = 0; i < 2; i++) {
      const nm = this.duelNames[i] as Bt;
      nm.set(plain(d.names[i] as string).toLocaleUpperCase('tr'));
      nm.view.tint = hex(d.colors[i] as string);
      (this.duelScores[i] as Bt).set(fmt(d.scores[i] as number));
      (this.duelMembers[i] as Bt).set(`${fmt(d.members[i] as number)} kişi`);
      (this.duelCmd[i] as Bt).set(`"${(d.commands[i] as string).toLocaleUpperCase('tr')}" yaz + beğen`);
      (this.duelCmd[i] as Bt).view.tint = hex(d.colors[i] as string);
    }
    if (d.phase === 'running') {
      const sec = Math.max(0, Math.ceil((d.endsAt - now) / 1000));
      this.duelTimer.set(`${sec}`);
      this.duelTimer.view.tint = sec <= 10 ? 0xff5252 : 0xffffff;
      this.duelTimer.view.scale.set(sec <= 10 ? 1 + Math.abs(Math.sin(now / 160)) * 0.2 : 1);
      this.duelResult.set('');
      this.duelTimer.view.visible = true;
    } else {
      this.duelTimer.view.visible = false;
      this.duelResult.set(d.winner === null ? '🤝 Berabere!' : `🏆 ${plain(d.names[d.winner])} kazandı!`);
    }
  }

  private updateVote(s: Snapshot, now: number): void {
    if (this.mahalleMode) {
      this.vote.visible = false;
      this.voteWasOn = false;
      return;
    }
    const v = s.vote;
    const on = !!v;
    if (on !== this.voteWasOn) {
      this.voteWasOn = on;
      this.vote.visible = on;
      if (on) {
        gsap.fromTo(this.vote, { alpha: 0 }, { alpha: 1, duration: 0.35 });
        gsap.fromTo(this.vote.scale, { x: 0.85, y: 0.85 }, { x: 1, y: 1, duration: 0.5, ease: 'back.out(2)' });
      }
    }
    if (!v) return;
    const V = this.L.vote;
    this.voteTitle.set(this.texts.voteTitle ?? 'SIRADAKİ NE OLSUN?');
    this.voteNotice.set(v.giftNotice ? (this.texts.voteGiftNotice ?? '') : '');
    const showRows = v.phase === 'voting';
    this.voteMsg.set(v.phase === 'result' ? (v.message ?? '') : '');
    let max = 1;
    for (const c of v.candidates) if (c.total > max) max = c.total;
    const bw = V.w * 0.56 - 70;
    for (let i = 0; i < this.voteRows.length; i++) {
      const row = this.voteRows[i] as (typeof this.voteRows)[number];
      const c = v.candidates[i];
      const vis = showRows && !!c;
      const grp = row.name.view.parent as Container;
      grp.visible = vis;
      if (!vis || !c) continue;
      row.name.set(trunc(plain(c.name), 12));
      const k = `${c.chat}|${c.like}|${c.gift}|${max}`;
      if (k !== row.key) {
        row.key = k;
        row.bar.clear();
        row.bar.roundRect(0, 0, bw, 22, 8).fill({ color: 0xffffff, alpha: 0.1 });
        let x = 0;
        const seg = (val: number, color: number) => {
          const w = (val / max) * bw;
          if (w > 0.5) row.bar.rect(x, 0, w, 22).fill(color);
          x += w;
        };
        seg(c.chat, 0x4fc3f7); // yorum oyu
        seg(c.like, 0xff6f91); // beğeni katkısı (ayrı çubuk)
        seg(c.gift, 0xffd54f); // hediye katkısı (ayrı çubuk)
        row.bar.roundRect(0, 0, bw, 22, 8).stroke({ color: 0xffffff, width: 1, alpha: 0.25 });
        row.num.set(fmt(c.total));
      }
    }
    const sec = Math.max(0, Math.ceil((v.endsAt - now) / 1000));
    const voting = v.phase === 'voting';
    this.voteTimer.set(voting ? `${sec}` : '');
    this.voteTimer.view.tint = v.countdown ? 0xff5252 : 0xffffff;
    this.voteTimer.view.scale.set(v.countdown ? 1 + Math.abs(Math.sin(now / 160)) * 0.25 : 1);
    this.voteRing.clear();
    if (voting) {
      const cx = V.w - 36;
      const frac = clamp01((v.endsAt - now) / 60_000);
      this.voteRing.circle(cx, 32, 22).fill({ color: 0x000000, alpha: 0.4 });
      this.voteRing.arc(cx, 32, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac).stroke({ color: v.countdown ? 0xff5252 : C.gold, width: 4, cap: 'round' });
    }
  }

  private updateAnnouncements(now: number): void {
    if (this.announcing || !this.announceQ.length) return;
    const text = this.announceQ.shift() as string;
    const L0 = this.L;
    this.announcing = true;
    this.announceText.set(text);
    const ay = ANNOUNCE_LOW_CONCEPTS.has(this.conceptId) ? L0.announceLow.y : L0.announce.y;
    const royal = /HALAY BAŞI|DAVULCU|ZURNACI|EFSANE|HEDEF/i.test(text) || /👑|🎉/u.test(text);
    const L = this.L;
    const tw = Math.min(L.announce.maxWidth, this.announceText.view.width + 70);
    const th = this.announceText.view.height + 34;
    const g = this.announceBg;
    g.clear();
    const x0 = -tw / 2;
    const y0 = -th / 2;
    // kurdele uçları
    g.poly([x0 - 26, y0 + 12, x0 + 10, y0 + 12, x0 + 10, y0 + th - 2, x0 - 26, y0 + th - 2, x0 - 12, y0 + th / 2 + 5]).fill(royal ? 0x9a6a00 : 0x7a0f33);
    g.poly([-x0 + 26, y0 + 12, -x0 - 10, y0 + 12, -x0 - 10, y0 + th - 2, -x0 + 26, y0 + th - 2, -x0 + 12, y0 + th / 2 + 5]).fill(royal ? 0x9a6a00 : 0x7a0f33);
    panel(g, x0, y0, tw, th, { r: 16, border: royal ? 0xfff176 : C.gold, top: royal ? 0xb3122f : 0x8a1238, bottom: royal ? 0x5a0820 : 0x3a0820, alpha: 0.96 });
    this.announceCrown.clear();
    if (royal) crownIcon(this.announceCrown, 0, y0 - 6, 1.7);
    const dur = Math.max(2.2, this.announceSeconds - (this.announceQ.length > 1 ? 2 : 0));
    const a = this.announce;
    a.visible = true;
    gsap.killTweensOf(a);
    gsap.killTweensOf(a.scale);
    a.alpha = 0;
    a.y = ay;
    const tl = gsap.timeline({
      onComplete: () => {
        a.visible = false;
        this.announcing = false;
      },
    });
    tl.fromTo(a.scale, { x: 0.3, y: 0.3 }, { x: 1, y: 1, duration: 0.5, ease: 'back.out(2.2)' }, 0)
      .to(a, { alpha: 1, duration: 0.2 }, 0)
      .to(a.scale, { x: 1.03, y: 1.03, duration: 0.5, yoyo: true, repeat: Math.max(1, Math.floor((dur - 1) / 0.5) - 1), ease: 'sine.inOut' }, 0.5)
      .to(a, { alpha: 0, y: ay - 24, duration: 0.35, ease: 'power1.in' }, dur - 0.35);
    if (royal) {
      const n = this.q === 'low' ? 12 : 30;
      this.particles.burst(this.tex.star, L.announce.x, ay, n, { speed: 320, g: 260, tints: [0xffd700, 0xffffff, 0xff8fb1], life: 1.3 });
    }
    void now;
  }

  private updateCurtain(s: Snapshot, now: number): void {
    const t = this.mahalleMode ? null : s.transition;
    this.curtain.visible = !!t;
    if (!t) return;
    const L = this.L;
    const half = L.width / 2;
    // kapanma: 0 → 1, bekleme: kapalı, açılma: 1 → 0
    const closed = t.phase === 'closing' ? easeOutBounce(t.progress) : t.phase === 'hold' ? 1 : 1 - easeInOut(t.progress);
    this.curtainL.x = -half - 4 + (half + 4) * closed;
    this.curtainR.x = L.width - half * closed;
    const hold = t.phase === 'hold';
    if (this.curtainText.set(hold ? fill(this.texts.transitionNext ?? 'Sıradaki: {ad}!', { ad: t.nextName.toLocaleUpperCase('tr') }) : '') && hold) {
      const w = this.curtainText.view.width + 80;
      const h = this.curtainText.view.height + 50;
      this.curtainPlaque.clear();
      panel(this.curtainPlaque, -w / 2, -h / 2, w, h, { r: 22, top: 0x3a0a12, bottom: 0x1a0306, border: 0xffd54f, glow: 0xffd54f });
      for (const sx of [-1, 1]) this.curtainPlaque.circle((sx * w) / 2, 0, 9).fill(0xffd54f).stroke({ color: 0x6b4500, width: 2 });
      gsap.fromTo(this.curtainText.view.scale, { x: 0.3, y: 0.3 }, { x: 1, y: 1, duration: 0.6, ease: 'elastic.out(1, 0.5)' });
      gsap.fromTo(this.curtainPlaque.scale, { x: 0.2, y: 0.2 }, { x: 1, y: 1, duration: 0.5, ease: 'back.out(2)' });
    }
    this.curtainPlaque.visible = hold;
    for (let i = 0; i < this.curtainStars.length; i++) {
      const st = this.curtainStars[i] as Sprite;
      st.visible = hold;
      if (!hold) continue;
      const a = now / 900 + (i / this.curtainStars.length) * Math.PI * 2;
      st.position.set(this.curtainPlaque.x + Math.cos(a) * (this.curtainPlaque.width / 2 + 30), L.height / 2 + Math.sin(a) * (this.curtainPlaque.height / 2 + 30));
      st.scale.set(1.2 + Math.sin(now / 200 + i) * 0.4);
    }
  }
}

const HEART_TINTS = [0xff8fb1, 0xff5c8a, 0xffc2d4];
type CachedTexture = CommonTextures['star'];

const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
function easeOutBounce(x: number): number {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}

function gradient(stops: { offset: number; color: string }[], vertical: boolean): FillGradient {
  return new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: vertical ? { x: 0, y: 1 } : { x: 1, y: 0 }, colorStops: stops, textureSpace: 'local' });
}
