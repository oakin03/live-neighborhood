import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/EventBus.js';
import { Moderation } from '../src/core/Moderation.js';
import type { GameEvent, RawEvent } from '../src/types.js';
import { Clock, chat, gift, like, testConfig, user } from './helpers.js';

function bus(mut?: Parameters<typeof testConfig>[0], maxQueue = 1000) {
  const cfg = testConfig(mut);
  const clock = new Clock();
  const b = new EventBus(new Moderation(cfg.moderation), cfg.moderation.spam, maxQueue, clock.now);
  const out: GameEvent[] = [];
  const drain = () => {
    out.length = 0;
    b.drain(1e9, (e) => out.push(e));
    return out;
  };
  return { b, clock, drain };
}

describe('EventBus — normalize', () => {
  it('kullanıcı anahtarı platform:id, nick temizlenir', () => {
    const { b, drain } = bus();
    b.push({ kind: 'follow', platform: 'tiktok', ts: 0, user: { id: '7', nick: 'Ayşe 🔥', avatarUrl: 'http://a', isMod: true } });
    const [e] = drain();
    expect(e?.kind).toBe('follow');
    if (e && 'user' in e && e.user) {
      expect(e.user).toEqual({ key: 'tiktok:7', nick: 'Ayşe', avatarUrl: 'http://a', isMod: true });
    }
    expect(EventBus.userKey('youtube', 'x')).toBe('youtube:x');
  });

  it('geçersiz olaylar düşer', () => {
    const { b } = bus();
    expect(b.push({ kind: 'follow', platform: 'mock', ts: 0, user: { id: '', nick: 'x' } })).toBe(false);
    expect(b.push(like(user(), Number.NaN))).toBe(false);
    expect(b.push(like(user(), -3))).toBe(false);
    expect(b.push(chat(user(), '   '))).toBe(false);
    expect(b.stats.dropped.invalid).toBe(4);
  });

  it('viewers kuyruğa girer', () => {
    const { b, drain } = bus();
    b.push({ kind: 'viewers', platform: 'mock', ts: 0, count: 12 });
    expect(drain()[0]).toMatchObject({ kind: 'viewers', count: 12 });
  });
});

describe('EventBus — spam / flood', () => {
  it('kişi başı 3 sn içinde 1 komut', () => {
    const { b, clock, drain } = bus();
    const u = user();
    expect(b.push(chat(u, 'halay'))).toBe(true);
    clock.advance(1000);
    expect(b.push(chat(u, 'a'))).toBe(false);
    expect(b.stats.dropped.spam).toBe(1);
    clock.advance(2000);
    expect(b.push(chat(u, 'b'))).toBe(true);
    // başka kullanıcı etkilenmez
    expect(b.push(chat(user(), 'halay'))).toBe(true);
    expect(drain().length).toBe(3);
  });

  it('aynı mesajı tekrarlamak yok sayılır (pencere içinde)', () => {
    const { b, clock } = bus();
    const u = user();
    b.push(chat(u, 'Halay'));
    clock.advance(5000);
    expect(b.push(chat(u, 'halay'))).toBe(false);
    expect(b.stats.dropped.duplicate).toBe(1);
    clock.advance(30_000);
    expect(b.push(chat(u, 'halay'))).toBe(true);
  });

  it('dakika başı limit', () => {
    const { b, clock } = bus((c) => {
      c.moderation.spam.commandCooldownMs = 0;
      c.moderation.spam.maxChatPerUserPerMinute = 3;
    });
    const u = user();
    for (let i = 0; i < 3; i++) {
      expect(b.push(chat(u, `m${i}`))).toBe(true);
      clock.advance(10);
    }
    expect(b.push(chat(u, 'm9'))).toBe(false);
    clock.advance(60_000);
    expect(b.push(chat(u, 'yeni'))).toBe(true);
  });

  it('global saniye limiti (flood)', () => {
    const { b, clock } = bus((c) => {
      c.moderation.spam.globalMaxChatPerSecond = 5;
    });
    let ok = 0;
    for (let i = 0; i < 10; i++) if (b.push(chat(user(), 'halay'))) ok++;
    expect(ok).toBe(5);
    expect(b.stats.dropped.flood).toBe(5);
    clock.advance(1000);
    expect(b.push(chat(user(), 'halay'))).toBe(true);
  });

  it('kuyruk taşması: hediyeler asla düşmez', () => {
    const { b, drain } = bus(undefined, 100);
    for (let i = 0; i < 150; i++) b.push({ kind: 'follow', platform: 'mock', ts: 0, user: user() });
    expect(b.stats.dropped.overflow).toBe(50);
    expect(b.push(gift(user(), 1, 1))).toBe(true);
    expect(drain().filter((e) => e.kind === 'gift').length).toBe(1);
  });
});

describe('EventBus — beğeni birleştirme ve ban', () => {
  it('aynı kullanıcının beğeni paketleri birleşir, toplam max alınır', () => {
    const { b, drain } = bus();
    const u = user();
    b.push(like(u, 5, 100));
    b.push(like(u, 7, 90));
    b.push(like(undefined, 3));
    b.push(like(undefined, 4, 500));
    const ev = drain();
    expect(ev.length).toBe(2);
    expect(ev[0]).toMatchObject({ kind: 'like', count: 12, total: 100 });
    expect(ev[1]).toMatchObject({ kind: 'like', count: 7, total: 500 });
    expect(ev[1] && 'user' in ev[1] ? ev[1].user : undefined).toBeUndefined();
  });

  it('yasaklı kullanıcı düşer, kuyruktakiler temizlenir', () => {
    const { b, drain } = bus();
    const u = user();
    b.push({ kind: 'share', platform: 'mock', ts: 0, user: u });
    b.push(like(u, 3));
    b.ban(`mock:${u.id}`);
    expect(b.isBanned(`mock:${u.id}`)).toBe(true);
    expect(drain()).toEqual([]);
    expect(b.push(chat(u, 'halay'))).toBe(false);
    expect(b.push(like(u, 1))).toBe(false);
    expect(b.stats.dropped.banned).toBe(2);
    expect(b.bannedKeys()).toEqual([`mock:${u.id}`]);
    b.unban(`mock:${u.id}`);
    expect(b.push(chat(u, 'halay'))).toBe(true);
  });

  it('nick önbelleği: nick değişince yeniden temizlenir', () => {
    const { b, drain } = bus();
    const push = (nick: string): RawEvent => ({ kind: 'share', platform: 'mock', ts: 0, user: { id: 'n1', nick } });
    b.push(push('Ali'));
    b.push(push('Ali'));
    b.push(push('Veli ✨'));
    const ev = drain();
    expect(ev.map((e) => ('user' in e ? e.user?.nick : ''))).toEqual(['Ali', 'Ali', 'Veli']);
  });

  it('drain sınırı ve olay/sn ölçümü', () => {
    const { b, clock } = bus();
    for (let i = 0; i < 10; i++) b.push({ kind: 'follow', platform: 'mock', ts: 0, user: user() });
    expect(b.size).toBe(10);
    expect(b.drain(4, () => {})).toBe(4);
    expect(b.stats.queue).toBe(6);
    expect(b.eventsPerSec()).toBe(2); // 10 olay / 5 sn pencere
    clock.advance(10_000);
    expect(b.eventsPerSec()).toBe(0);
  });
});
