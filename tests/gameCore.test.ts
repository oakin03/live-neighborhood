import { describe, expect, it } from 'vitest';
import type { Effect } from '../src/shared/protocol.js';
import { Clock, chat, fakeConcept, feed, gift, like, makeCore, user } from './helpers.js';

describe('GameCore — katılım ve puan', () => {
  it('katılım komutu oturum başı 1 kez puan; serbest metin puan vermez', async () => {
    const alfa = fakeConcept('alfa');
    const { core, clock } = await makeCore({ concepts: [alfa] });
    const u = user('a', 'Ali');
    feed(core, chat(u, 'ALFA'));
    clock.advance(4000);
    feed(core, chat(u, 'katil şimdi'));
    clock.advance(4000);
    feed(core, chat(u, 'merhaba'));
    const p = core.registry.get('mock:a');
    expect(p?.sessionPoints).toBe(1);
    expect(p?.joined).toBe(true);
    expect(alfa.calls.joins).toEqual(['mock:a']);
  });

  it('katılım olmayan sohbet satırı konseptin onChat kancasına gider (ör. "cins sarman")', async () => {
    const alfa = fakeConcept('alfa');
    const seen: string[] = [];
    const baseCreate = alfa.create.bind(alfa);
    alfa.create = () => {
      const c = baseCreate();
      c.onChat = (p, t) => {
        seen.push(`${p.key}|${t}`);
      };
      return c;
    };
    const { core, clock } = await makeCore({ concepts: [alfa] });
    const u = user('c', 'Cansu');
    feed(core, chat(u, 'alfa'));
    clock.advance(4000);
    feed(core, chat(u, 'Cins SARMAN'));
    expect(seen).toEqual(['mock:c|cins sarman']);
  });

  it('onChat true dönerse oyuncu katılım komutu yazmış gibi oyuna alınır (ör. maç: "mor")', async () => {
    const alfa = fakeConcept('alfa');
    const baseCreate = alfa.create.bind(alfa);
    alfa.create = () => {
      const c = baseCreate();
      c.onChat = (_p, t) => t === 'mor';
      return c;
    };
    const { core, clock } = await makeCore({ concepts: [alfa] });
    const u = user('m', 'Mert');
    feed(core, chat(u, 'merhaba'));
    expect(core.registry.get('mock:m')?.joined ?? false).toBe(false);
    clock.advance(4000); // sohbet hız sınırı
    feed(core, chat(u, 'Mor'));
    expect(core.registry.get('mock:m')?.joined).toBe(true);
    expect(alfa.calls.joins).toContain('mock:m');
  });

  it('beğeni: 10 beğeni = 1 puan, otomatik katılım, enerji', async () => {
    const { core } = await makeCore();
    const u = user('b');
    feed(core, like(u, 25));
    feed(core, like(u, 5));
    const p = core.registry.get('mock:b');
    expect(p?.sessionPoints).toBe(3);
    expect(p?.sessionLikes).toBe(30);
    expect(p?.joined).toBe(true);
    expect(p?.energy).toBeCloseTo(0.6);
    expect(core.likes.total).toBe(30);
  });

  it('anonim (YouTube) beğeni sadece topluluk sayacına yazılır', async () => {
    const { core } = await makeCore();
    feed(core, { kind: 'like', platform: 'youtube', ts: 0, count: 0, total: 400 });
    feed(core, { kind: 'like', platform: 'youtube', ts: 0, count: 50, total: 450 });
    expect(core.likes.total).toBe(450);
    expect(core.registry.size).toBe(0);
  });

  it('hediye: kademe × birim puanı, combo puansız, K5 efsane vurgusu', async () => {
    const alfa = fakeConcept('alfa');
    const { core, clock } = await makeCore({ concepts: [alfa] });
    const effects: Effect[] = [];
    core.onEffect((e) => effects.push(e));
    const u = user('g', 'Cömert');
    feed(core, { kind: 'giftCombo', platform: 'tiktok', ts: 0, user: u, tier: 1, rawName: 'Gül', repeat: 3 });
    expect(core.registry.get('tiktok:g')?.sessionPoints).toBe(0);
    feed(core, { kind: 'gift', platform: 'tiktok', ts: 0, user: u, tier: 1, rawName: 'Gül', units: 5, repeat: 5 });
    expect(core.registry.get('tiktok:g')?.sessionPoints).toBe(25);
    feed(core, { kind: 'gift', platform: 'tiktok', ts: 0, user: u, tier: 5, rawName: 'Aslan', units: 29999, repeat: 1 });
    expect(core.registry.get('tiktok:g')?.sessionPoints).toBe(25 + 59998);
    expect(alfa.calls.combos).toBe(1);
    expect(alfa.calls.gifts.map((g) => g.tier)).toEqual([1, 5]);
    expect(effects.filter((e) => e.name === 'gift')).toHaveLength(2);
    expect(core.snapshot().legend?.n).toBe('Cömert');
    expect(core.snapshot(clock.advance(61_000)).legend).toBeNull();
    expect(core.session.giftUnits).toBe(30004);
  });

  it('takip bir kez puan; paylaşım parlatır; üyelik bir kez', async () => {
    const alfa = fakeConcept('alfa');
    const { core } = await makeCore({ concepts: [alfa] });
    const u = user('f');
    const ev = (kind: 'follow' | 'share' | 'member') => ({ kind, platform: 'mock' as const, ts: 0, user: u });
    feed(core, ev('follow'), ev('follow'), ev('share'), ev('member'), ev('member'), { kind: 'join', platform: 'mock', ts: 0, user: u });
    const p = core.registry.get('mock:f');
    expect(p?.sessionPoints).toBe(15 + 10 + 50);
    expect(p?.follower).toBe(true);
    expect(p?.glowUntil).toBeGreaterThan(0);
    expect(alfa.calls.follows).toHaveLength(2);
    expect(alfa.calls.shares).toHaveLength(1);
  });

  it('izleyici sayısı ve tepe değer', async () => {
    const { core } = await makeCore();
    feed(core, { kind: 'viewers', platform: 'mock', ts: 0, count: 50 }, { kind: 'viewers', platform: 'mock', ts: 0, count: 20 });
    expect(core.session.viewers).toBe(20);
    expect(core.session.peakViewers).toBe(50);
  });
});

describe('GameCore — lider rolü (kayan 10 dk penceresi)', () => {
  it('son 10 dakikanın en yüksek puanlısı; eski puan pencereden çıkar', async () => {
    const { core, clock } = await makeCore();
    const effects: Effect[] = [];
    core.onEffect((e) => effects.push(e));
    const a = user('la', 'Eski');
    const b = user('lb', 'Yeni');
    feed(core, gift(a, 3, 100)); // 300 puan
    core.tick(clock.advance(5000));
    expect(core.snapshot().lead?.n).toBe('Eski');
    expect(effects.some((e) => e.name === 'announce' && e.text?.includes('Eski'))).toBe(true);
    clock.advance(8 * 60_000);
    feed(core, gift(b, 2, 50)); // 200 puan
    core.tick(clock.advance(5000));
    expect(core.snapshot().lead?.n).toBe('Eski');
    clock.advance(3 * 60_000); // Eski'nin puanı > 10 dk önce
    core.tick(clock.advance(5000));
    expect(core.snapshot().lead?.n).toBe('Yeni');
    // toplam puanda hâlâ Eski önde (liderlik tablosu)
    expect(core.snapshot().leaderboard[0]?.n).toBe('Eski');
  });

  it('konsept lockLead (K5) pencereyi ezer; ban lideri düşürür', async () => {
    const { core, clock } = await makeCore();
    const a = user('x1', 'Biri');
    const b = user('x2', 'Diğeri');
    feed(core, gift(a, 4, 1000), like(b, 10));
    core.tick(clock.advance(5000));
    expect(core.snapshot().lead?.n).toBe('Biri');
    // concept ctx üzerinden kilit (Halay K5 bunu kullanır)
    (core as unknown as { makeContext(id: string): { lockLead(k: string, ms: number): void } }).makeContext('alfa').lockLead('mock:x2', 60_000);
    expect(core.snapshot().lead?.n).toBe('Diğeri');
    core.tick(clock.advance(30_000));
    expect(core.snapshot().lead?.n).toBe('Diğeri');
    core.tick(clock.advance(31_000));
    expect(core.snapshot().lead?.n).toBe('Biri');
    core.command('ban', { key: 'mock:x1' });
    expect(core.snapshot().lead).toBeNull();
    expect(core.registry.get('mock:x1')).toBeUndefined();
  });
});

describe('GameCore — düello, oylama ve komutlar', () => {
  it('düello sırasında "a"/"b" takıma katar; oylama (tek konsept) kapalı', async () => {
    const { core, clock } = await makeCore();
    expect(core.command('vote.start')).toBe(false);
    expect(core.votes.phase).toBe('disabled');
    expect(core.command('duel.start')).toBe(true);
    const u = user('t1');
    feed(core, chat(u, 'B'));
    expect(core.registry.get('mock:t1')?.team).toBe(1);
    feed(core, like(u, 40));
    expect(core.snapshot().duel?.scores).toEqual([0, 40]);
    expect(core.command('duel.stop')).toBe(true);
    expect(core.registry.get('mock:t1')?.team).toBeNull();
    expect(core.registry.get('mock:t1')?.badges.size).toBe(1);
    core.tick(clock.advance(100));
    expect(core.snapshot().duel?.phase).toBe('result');
  });

  it('iki sahte konseptle oylama → kazanan konsepte geçiş', async () => {
    const { core, clock } = await makeCore({ concepts: [fakeConcept('alfa'), fakeConcept('beta')], mut: (c) => (c.economy.duel.enabled = false) });
    expect(core.command('vote.start')).toBe(true);
    expect(core.snapshot().vote?.candidates.map((c) => c.id)).toEqual(['beta']);
    for (let i = 0; i < 6; i++) feed(core, chat(user(`v${i}`), '1'));
    core.tick(clock.advance(61_000));
    expect(core.votes.winner).toBe('beta');
    core.tick(clock.advance(7000));
    expect(core.concepts.transitioning).toBe(true);
    for (let i = 0; i < 10; i++) {
      core.tick(clock.advance(1000));
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(core.concepts.active?.id).toBe('beta');
    expect(core.command('vote.cancel')).toBe(true);
  });

  it('mola, kalite, ses, duyuru, bilinmeyen komut', async () => {
    const { core } = await makeCore();
    const effects: Effect[] = [];
    core.onEffect((e) => effects.push(e));
    expect(core.command('pause', { on: true })).toBe(true);
    expect(core.snapshot().paused).toBe(true);
    core.command('quality', { value: 'low' });
    core.command('quality', { value: 'ultra' });
    expect(core.quality).toBe('low');
    core.command('audio', { musicVolume: 2, sfxVolume: -1, muted: true });
    expect(core.audio).toEqual({ musicVolume: 1, sfxVolume: 0, muted: true });
    core.command('announce', { text: 'x'.repeat(500) });
    expect(effects.at(-1)?.text).toHaveLength(120);
    expect(core.command('ban', {})).toBe(false);
    expect(core.command('unban', { key: 'mock:zz' })).toBe(true);
    expect(core.command('nope')).toBe(false);
  });

  it('snapshot ve panel durumu', async () => {
    const { core, clock } = await makeCore();
    core.setAdapterStatus({ platform: 'mock', state: 'connected', since: 0 });
    for (let i = 0; i < 5; i++) feed(core, chat(user(`s${i}`), 'alfa'));
    core.tick(clock.advance(3000));
    const s = core.snapshot();
    expect(s.waiting).toBe(false);
    expect(s.stage).toHaveLength(5);
    expect(s.stage[0]).toMatchObject({ p: 'm', r: 'Seyirci', ri: 0 });
    expect(s.conceptId).toBe('alfa');
    expect(s.cta).toContain('kaldı');
    expect(s.scene).toMatchObject({ id: 'alfa', stage: 5 });
    expect(s.vote).toBeNull();
    const ps = core.panelState();
    expect(ps.players).toMatchObject({ total: 5, joined: 5, stage: 5, queue: 0 });
    expect(ps.recent).toHaveLength(5);
    expect(ps.persistence).toBe('kapalı');
    core.setAdapterStatus({ platform: 'mock', state: 'reconnecting', since: 0 });
    expect(core.snapshot().waiting).toBe(true);
  });

  it('kuyruk metni: sahne sınırını aşanlar', async () => {
    const { core, clock } = await makeCore({ mut: (c) => (c.app.render.maxVisibleCharacters = 3) });
    for (let i = 0; i < 7; i++) feed(core, chat(user(`q${i}`), 'alfa'));
    core.tick(clock.advance(3000));
    const s = core.snapshot();
    expect(s.stage).toHaveLength(3);
    expect(s.queue).toBe(4);
    expect(s.queueText).toBe('+4 kişi sırada');
  });

  it('avatar sadece izinliyse ve K3+ hediye sonrası', async () => {
    const { core, clock } = await makeCore({ mut: (c) => (c.app.render.showAvatars = true) });
    const u = { id: 'av', nick: 'Av', avatarUrl: 'http://x/a.png' };
    feed(core, chat(u, 'alfa'));
    core.tick(clock.advance(3000));
    expect(core.snapshot().stage[0]?.a).toBeUndefined();
    feed(core, gift(u, 3, 100));
    expect(core.snapshot().stage[0]?.a).toBe('http://x/a.png');
  });
});

describe('GameCore — panel eklemeleri', () => {
  it('mola metni ezmesi, panel günlüğü, liderlik ve son katılımcı ayrıntıları', async () => {
    const { core } = await makeCore();
    core.command('pause', { on: true, text: '  Çay molası  ' });
    expect(core.snapshot().pauseText).toBe('Çay molası');
    expect(core.panelState().pauseText).toBe('Çay molası');
    const u = user('pl', 'Panelci');
    feed(core, gift(u, 2, 10), { kind: 'follow', platform: 'mock', ts: 0, user: u });
    core.announce('duyuru');
    const ps = core.panelState();
    expect(ps.log.length).toBeGreaterThan(0);
    expect(ps.log.some((l) => l.kind === 'gift' && l.tier === 2)).toBe(true);
    expect(ps.leaderboard[0]).toMatchObject({ k: 'mock:pl', n: 'Panelci', pts: 55 });
    expect(ps.recent[0]).toMatchObject({ k: 'mock:pl', rank: 'Oyuncu', gifts: 10, follower: true });
    for (let i = 0; i < 100; i++) core.announce(`d${i}`);
    expect(core.panelState().log.length).toBeLessThanOrEqual(30);
  });
});
