import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Backoff } from '../src/adapters/Adapter.js';
import { TikTokAdapter, type TikTokConnectionLike, isOfflineError } from '../src/adapters/TikTokAdapter.js';
import {
  GiftStreakTracker,
  giftInfo,
  mapChat,
  mapFollow,
  mapLike,
  mapMember,
  mapRoomUser,
  mapShare,
  mapSubscribe,
  tiktokUser,
} from '../src/adapters/tiktokMapping.js';
import type { AdapterStatus, RawEvent } from '../src/types.js';
import { silentLogger } from '../src/util/log.js';
import { testConfig } from './helpers.js';

const cfg = testConfig();
const tiers = cfg.economy.giftTiers;

/** tiktok-live-connector v2.5 (tiktok-live-proto v3) biçiminde gerçekçi yükler */
const protoUser = (id = '6912345678901234567', nickname = 'Ayşe ✨', displayId = 'ayse.halay') => ({
  id,
  nickname,
  displayId,
  avatarThumb: { urlList: ['https://p16.tiktokcdn.com/a.webp'], uri: '', height: 100, width: 100 },
});
const protoGift = (
  o: Partial<{ repeatEnd: number; repeatCount: number; groupId: string; msgId: string; diamondCount: number; type: number; name: string; giftId: string }> = {},
) => ({
  common: { method: 'WebcastGiftMessage', msgId: o.msgId ?? '', roomId: '1', createTime: '0' },
  giftId: o.giftId ?? '5655',
  repeatCount: o.repeatCount ?? 1,
  repeatEnd: o.repeatEnd ?? 0,
  groupId: o.groupId ?? '',
  user: protoUser(),
  gift: { id: o.giftId ?? '5655', type: o.type ?? 1, diamondCount: o.diamondCount ?? 1, name: o.name ?? 'Rose' },
});

describe('tiktokMapping — kullanıcı', () => {
  it('proto v3 alanları (id, nickname, displayId, avatarThumb.urlList)', () => {
    expect(tiktokUser({ user: protoUser() })).toEqual({ id: '6912345678901234567', nick: 'Ayşe ✨', avatarUrl: 'https://p16.tiktokcdn.com/a.webp' });
  });
  it('eski düz alanlar (userId, uniqueId, profilePictureUrl) ve moderatör', () => {
    expect(tiktokUser({ userId: '42', uniqueId: 'ali', nickname: '', profilePictureUrl: 'x', userIdentity: { isModeratorOfAnchor: true } })).toEqual({
      id: '42',
      nick: 'ali',
      avatarUrl: 'x',
      isMod: true,
    });
  });
  it('id yoksa kullanıcı adı; ikisi de yoksa null', () => {
    expect(tiktokUser({ user: { id: '0', displayId: 'veli', nickname: 'Veli' } })).toEqual({ id: 'veli', nick: 'Veli' });
    expect(tiktokUser({ user: { id: '0' } })).toBeNull();
    expect(tiktokUser(null as never)).toBeNull();
  });
});

describe('tiktokMapping — olaylar', () => {
  it('chat: content (v2.5) veya comment (eski)', () => {
    expect(mapChat({ user: protoUser(), content: 'halay' }, 5)).toMatchObject({ kind: 'chat', platform: 'tiktok', ts: 5, text: 'halay' });
    expect(mapChat({ userId: '1', uniqueId: 'a', comment: '1' })).toMatchObject({ text: '1' });
    expect(mapChat({ user: protoUser(), content: '' })).toBeNull();
  });

  it('like: count + total(string) → toplam senkron alanı', () => {
    expect(mapLike({ user: protoUser(), count: 15, total: '123456' })).toMatchObject({ kind: 'like', count: 15, total: 123456 });
    expect(mapLike({ uniqueId: 'a', userId: '1', likeCount: 3, totalLikeCount: 99 })).toMatchObject({ count: 3, total: 99 });
    const anon = mapLike({ count: 2 }) as Extract<RawEvent, { kind: 'like' }>;
    expect(anon.total).toBeUndefined();
    expect(mapLike({ user: protoUser(), count: -4, total: '0' })).toMatchObject({ count: 0 });
  });

  it('follow / share / member(join) / subNotify(member) / roomUser(viewers)', () => {
    expect(mapFollow({ user: protoUser() })?.kind).toBe('follow');
    expect(mapShare({ user: protoUser() })?.kind).toBe('share');
    expect(mapMember({ user: protoUser() })?.kind).toBe('join');
    expect(mapSubscribe({ user: protoUser() })?.kind).toBe('member');
    expect(mapFollow({})).toBeNull();
    expect(mapRoomUser({ total: '321', totalUser: '9999' })).toMatchObject({ kind: 'viewers', count: 321 });
    expect(mapRoomUser({ viewerCount: 12 })).toMatchObject({ count: 12 });
    expect(mapRoomUser({ viewerCount: 'abc' })).toBeNull();
  });

  it('giftInfo: extendedGiftInfo (diamond_count) yedeği', () => {
    const g = giftInfo({ giftId: '7', repeatCount: 2, extendedGiftInfo: { id: 7, name: 'Lion', diamond_count: 29999, type: 2 } });
    expect(g).toMatchObject({ giftId: '7', name: 'Lion', diamond: 29999, streakable: false, repeatCount: 2 });
  });
});

describe('GiftStreakTracker — seri ve çift sayma koruması (§5.2)', () => {
  it('ara olaylar sadece combo; puan SADECE repeatEnd ile, repeatCount kadar', () => {
    const t = new GiftStreakTracker(tiers, 60_000);
    const out: (RawEvent | null)[] = [];
    for (let i = 1; i <= 4; i++) out.push(t.handle(protoGift({ repeatCount: i, groupId: 'g1', msgId: `m${i}` }), 1000 + i));
    out.push(t.handle(protoGift({ repeatCount: 5, repeatEnd: 1, groupId: 'g1', msgId: 'm5' }), 1100));
    expect(out.slice(0, 4).every((e) => e?.kind === 'giftCombo')).toBe(true);
    const end = out[4];
    expect(end).toMatchObject({ kind: 'gift', tier: 1, units: 5, repeat: 5, rawName: 'Rose' });
    const units = out.filter((e) => e?.kind === 'gift').reduce((a, e) => a + (e?.kind === 'gift' ? e.units : 0), 0);
    expect(units).toBe(5);
  });

  it('aynı seri sonu iki kez gelirse (farklı msgId, aynı groupId) ikinci sayılmaz', () => {
    const t = new GiftStreakTracker(tiers, 60_000);
    expect(t.handle(protoGift({ repeatCount: 10, repeatEnd: 1, groupId: 'g9', msgId: 'a' }), 0)?.kind).toBe('gift');
    expect(t.handle(protoGift({ repeatCount: 10, repeatEnd: 1, groupId: 'g9', msgId: 'b' }), 500)).toBeNull();
    // pencere dışında aynı groupId yeni seri sayılır
    expect(t.handle(protoGift({ repeatCount: 10, repeatEnd: 1, groupId: 'g9', msgId: 'c' }), 61_000)?.kind).toBe('gift');
  });

  it('aynı msgId tekrar gelirse yok sayılır', () => {
    const t = new GiftStreakTracker(tiers, 60_000);
    expect(t.handle(protoGift({ type: 2, diamondCount: 100, msgId: 'x' }), 0)?.kind).toBe('gift');
    expect(t.handle(protoGift({ type: 2, diamondCount: 100, msgId: 'x' }), 1)).toBeNull();
  });

  it('groupId yoksa kısa pencere (2 sn) + adetle ayırt eder', () => {
    const t = new GiftStreakTracker(tiers, 60_000);
    expect(t.handle(protoGift({ repeatCount: 3, repeatEnd: 1 }), 0)?.kind).toBe('gift');
    expect(t.handle(protoGift({ repeatCount: 3, repeatEnd: 1 }), 1000)).toBeNull();
    expect(t.handle(protoGift({ repeatCount: 3, repeatEnd: 1 }), 3000)?.kind).toBe('gift');
    expect(t.handle(protoGift({ repeatCount: 4, repeatEnd: 1 }), 3001)?.kind).toBe('gift');
  });

  it('seri olmayan hediye (type≠1) her olayda puan; kademe jeton değerinden', () => {
    const t = new GiftStreakTracker(tiers, 60_000);
    const cases: [number, number][] = [
      [1, 1],
      [99, 2],
      [100, 3],
      [1000, 4],
      [29999, 5],
    ];
    for (const [d, tier] of cases) {
      // AD yanıltıcı olsa bile ("Lion" ama 1 jeton) kademe değerden gelir
      const e = t.handle(protoGift({ type: 2, diamondCount: d, name: 'Lion', repeatCount: 2 }), d);
      expect(e).toMatchObject({ kind: 'gift', tier, units: d * 2 });
    }
  });

  it('jeton değeri bilinmiyorsa K1 sayılır ve uyarılır', () => {
    const warned: string[] = [];
    const t = new GiftStreakTracker(tiers, 60_000, (n) => warned.push(n));
    expect(t.handle(protoGift({ type: 2, diamondCount: 0, name: 'Gizem' }), 0)).toMatchObject({ tier: 1, units: 1 });
    expect(warned).toEqual(['Gizem']);
    expect(t.handle({ gift: {} }, 0)).toBeNull(); // kullanıcı yok
  });

  it('bellek temizliği (gc) büyük hacimde çalışır', () => {
    const t = new GiftStreakTracker(tiers, 1000);
    for (let i = 0; i < 6000; i++) t.handle(protoGift({ type: 2, msgId: `m${i}` }), i);
    expect(t.handle(protoGift({ type: 2, msgId: 'm0' }), 10_000)?.kind).toBe('gift'); // pencere dışı msgId temizlendi
  });
});

describe('Backoff ve hata sınıflaması', () => {
  it('5s, 10s, 20s, 40s, 60s tavan; reset', () => {
    const b = new Backoff(5000, 60000, 2);
    expect([b.next(), b.next(), b.next(), b.next(), b.next(), b.next()]).toEqual([5000, 10000, 20000, 40000, 60000, 60000]);
    expect(b.attempts).toBe(6);
    b.reset();
    expect(b.next()).toBe(5000);
  });
  it('isOfflineError', () => {
    class UserOfflineError extends Error {}
    expect(isOfflineError(new UserOfflineError('x'))).toBe(true);
    expect(isOfflineError(new Error("The requested user isn't online :("))).toBe(true);
    expect(isOfflineError(new Error('LIVE has ended'))).toBe(true);
    expect(isOfflineError(new Error('timeout'))).toBe(false);
    expect(isOfflineError(undefined)).toBe(false);
  });
});

class FakeConn extends EventEmitter implements TikTokConnectionLike {
  static plan: (() => Promise<unknown>)[] = [];
  connected = false;
  async connect() {
    const step = FakeConn.plan.shift();
    if (step) await step();
    this.connected = true;
    return {};
  }
  async disconnect() {
    this.connected = false;
  }
}

describe('TikTokAdapter — sahte bağlantı ile', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function adapter(username = 'yayinci') {
    const events: RawEvent[] = [];
    const states: AdapterStatus['state'][] = [];
    const conns: FakeConn[] = [];
    const a = new TikTokAdapter(
      cfg.app.tiktok,
      username,
      tiers,
      { event: (e) => events.push(e), status: (s) => states.push(s.state) },
      silentLogger,
      async (_u, opts) => {
        expect(opts.enableExtendedGiftInfo).toBe(true);
        const c = new FakeConn();
        conns.push(c);
        return c;
      },
    );
    return { a, events, states, conns };
  }

  it('kullanıcı adı yoksa hata durumu', async () => {
    const { a, states } = adapter('');
    await a.start();
    expect(states).toEqual(['error']);
    expect(a.status().detail).toContain('TIKTOK_USERNAME');
  });

  it('bağlanır, olayları eşler; kopunca 5/10/20 sn üstel bekleme', async () => {
    FakeConn.plan = [];
    const { a, events, states, conns } = adapter();
    await a.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.status().state).toBe('connected');
    const c = conns[0] as FakeConn;
    c.emit('chat', { user: protoUser(), content: 'halay' });
    c.emit('like', { user: protoUser(), count: 5, total: '50' });
    c.emit('gift', protoGift({ repeatCount: 2, groupId: 'g', msgId: 'q1' }));
    c.emit('gift', protoGift({ repeatCount: 2, repeatEnd: 1, groupId: 'g', msgId: 'q2' }));
    c.emit('follow', { user: protoUser() });
    c.emit('share', { user: protoUser() });
    c.emit('member', { user: protoUser() });
    c.emit('roomUser', { total: '10' });
    c.emit('subNotify', { user: protoUser() });
    c.emit('error', { info: 'x' });
    expect(events.map((e) => e.kind)).toEqual(['chat', 'like', 'giftCombo', 'gift', 'follow', 'share', 'join', 'viewers', 'member']);

    // kopma → 5 sn, sonra bağlanma başarısız → 10 sn, sonra başarısız → 20 sn
    FakeConn.plan = [() => Promise.reject(new Error('ağ yok')), () => Promise.reject(new Error('ağ yok'))];
    c.emit('disconnected', { code: 1006, reason: 'x' });
    expect(a.status().state).toBe('reconnecting');
    expect(conns).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(4999);
    expect(conns).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(conns).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(9999);
    expect(conns).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(conns).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(conns).toHaveLength(4);
    expect(a.status().state).toBe('connected');
    expect(states).toContain('reconnecting');
    await a.stop();
    expect(a.status().state).toBe('idle');
  });

  it('yayın kapalı → 30 sn aralıkla dener; streamEnd → offline', async () => {
    FakeConn.plan = [
      () => Promise.reject(Object.assign(new Error("The requested user isn't online :("), { name: 'UserOfflineError' })),
      () => Promise.reject(new Error('LIVE has ended')),
    ];
    const { a, conns } = adapter();
    await a.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.status().state).toBe('offline');
    await vi.advanceTimersByTimeAsync(29_999);
    expect(conns).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(conns).toHaveLength(2);
    expect(a.status().state).toBe('offline');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(a.status().state).toBe('connected');
    const c = conns[2] as FakeConn;
    c.emit('streamEnd', { action: 3 });
    c.emit('disconnected', { code: 1000 }); // offline'dayken yeniden bağlanma bekleme süresi değişmez
    expect(a.status().state).toBe('offline');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(conns).toHaveLength(4);
    await a.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(conns).toHaveLength(4);
  });
});
