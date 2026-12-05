import { describe, expect, it } from 'vitest';
import { type Player, PlayerRegistry, type StageOptions } from '../src/core/PlayerRegistry.js';

const T0 = 1_800_000_000_000;
const opts: StageOptions = { maxVisible: 3, recentActivityMs: 60_000, idleMs: 30_000, maxSwaps: 5 };

function reg() {
  const r = new PlayerRegistry();
  const mk = (id: string, now = T0): Player => {
    const p = r.getOrCreate({ key: `mock:${id}`, nick: id }, 'mock', now);
    r.join(p, now);
    return p;
  };
  return { r, mk };
}

describe('PlayerRegistry', () => {
  it('getOrCreate günceller, join bir kez', () => {
    const r = new PlayerRegistry();
    const p = r.getOrCreate({ key: 'k', nick: 'a' }, 'mock', T0);
    expect(r.getOrCreate({ key: 'k', nick: 'b', avatarUrl: 'x' }, 'mock', T0)).toBe(p);
    expect(p.nick).toBe('b');
    expect(p.avatarUrl).toBe('x');
    expect(r.join(p, T0)).toBe(true);
    expect(r.join(p, T0)).toBe(false);
    expect(r.size).toBe(1);
    expect(r.joinedCount()).toBe(1);
  });

  it('sahne dolunca kuyruk; beğeni ve hediye atanlar öne alınır', () => {
    const { r, mk } = reg();
    const ps = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => mk(id, T0 + i));
    r.recomputeStage(T0 + 10, opts);
    expect(r.onStage().map((p) => p.nick)).toEqual(['f', 'e', 'd']); // eşitlikte son aktif önce
    expect(r.queueCount()).toBe(3);
    // kuyruktakiler: a, b, c. 'a' beğeni attı, 'b' K3 hediye attı
    const now = T0 + 1000;
    const [a, b] = ps as [Player, Player];
    a.lastLikeAt = now;
    b.lastGiftAt = now;
    b.lastGiftTier = 3;
    // sahnedekiler uzun süre hareketsiz → yer açılır
    const later = now + 31_000;
    for (const p of r.onStage()) {
      p.energy = 0;
      p.lastActiveAt = T0;
    }
    a.lastActiveAt = now;
    b.lastActiveAt = now;
    r.recomputeStage(later, opts);
    const names = r.onStage().map((p) => p.nick);
    expect(names).toContain('a');
    expect(names).toContain('b');
    // hediye > beğeni önceliği: b, a'dan önce sahneye alınır (ilk değiştirilen yere)
    expect(r.queueCount()).toBe(3);
    expect(b.onStage && a.onStage).toBe(true);
    expect(b.stageSince).toBe(later);
  });

  it('enerji varken / kuyrukta aktif kimse yokken kimse atılmaz', () => {
    const { r, mk } = reg();
    for (const id of ['a', 'b', 'c', 'd']) mk(id);
    r.recomputeStage(T0, opts);
    const before = r.onStage().map((p) => p.key);
    for (const p of r.onStage()) p.energy = 0;
    r.recomputeStage(T0 + 120_000, opts); // kuyruktaki 'd' de hareketsiz → değişim yok
    expect(r.onStage().map((p) => p.key)).toEqual(before);
  });

  it('maxSwaps sınırı', () => {
    const { r, mk } = reg();
    for (let i = 0; i < 10; i++) mk(`p${i}`, T0);
    r.recomputeStage(T0, { ...opts, maxSwaps: 1 });
    const now = T0 + 40_000;
    for (const p of r.all()) {
      if (p.onStage) p.energy = 0;
      else p.lastLikeAt = now;
    }
    const before = new Set(r.onStage().map((p) => p.key));
    r.recomputeStage(now, { ...opts, maxSwaps: 1 });
    const changed = r.onStage().filter((p) => !before.has(p.key)).length;
    expect(changed).toBe(1);
  });

  it('kayan pencere puanı ve lider adayı', () => {
    const { r, mk } = reg();
    const a = mk('a');
    const b = mk('b', T0 + 5);
    r.addPoints(a, 50, T0);
    r.addPoints(b, 30, T0 + 9 * 60_000);
    r.addPoints(b, 0, T0); // 0 yoksayılır
    expect(r.windowPoints(a, T0 + 60_000, 600_000)).toBe(50);
    expect(r.topInWindow(T0 + 9 * 60_000, 600_000, 5)?.nick).toBe('a');
    // 11+ dk sonra a'nın puanı pencereden çıkar
    expect(r.topInWindow(T0 + 12 * 60_000, 600_000, 5)?.nick).toBe('b');
    expect(r.topInWindow(T0 + 12 * 60_000, 600_000, 1000)).toBeNull();
    expect(r.topInWindow(T0 + 12 * 60_000, 600_000, 5, new Set([b.key]))).toBeNull();
    // eşitlikte önce katılan
    r.addPoints(a, 30, T0 + 12 * 60_000);
    expect(r.topInWindow(T0 + 12 * 60_000, 600_000, 5)?.nick).toBe('a');
  });

  it('pencere kovaları 120 ile sınırlı', () => {
    const { r, mk } = reg();
    const a = mk('a');
    for (let i = 0; i < 200; i++) r.addPoints(a, 1, T0 + i * 60_000);
    expect(a.window.length).toBe(120);
    expect(a.sessionPoints).toBe(200);
  });

  it('liderlik tablosu, son aktifler, kaldırma, kirli kayıt', () => {
    const { r, mk } = reg();
    const a = mk('a');
    const b = mk('b');
    mk('c');
    r.addPoints(a, 10, T0);
    r.addPoints(b, 20, T0);
    expect(r.leaderboard(5).map((p) => p.nick)).toEqual(['b', 'a']);
    b.lastActiveAt = T0 + 100;
    expect(r.recent(1)[0]?.nick).toBe('b');
    r.recomputeStage(T0, opts);
    r.remove(b.key);
    r.remove('yok');
    expect(r.get(b.key)).toBeUndefined();
    expect(r.onStage().some((p) => p.key === b.key)).toBe(false);
    const dirty = r.takeDirty();
    expect(dirty.find((d) => d.player === a)?.points).toBe(10);
    expect(r.takeDirty()).toEqual([]);
  });
});
