import { describe, expect, it } from 'vitest';
import { LikeEngine, dayKey, formatTr } from '../src/core/LikeEngine.js';
import { PlayerRegistry } from '../src/core/PlayerRegistry.js';
import { testConfig } from './helpers.js';

const T0 = Date.UTC(2026, 10, 28, 10, 0, 0);

function engine(mut?: Parameters<typeof testConfig>[0]) {
  const eco = testConfig(mut).economy;
  const events = { goals: [] as number[], rain: [] as boolean[], duelStart: 0, duelEnd: [] as (0 | 1 | null)[] };
  const le = new LikeEngine(
    eco,
    {
      onGoal: (i) => events.goals.push(i),
      onRainChange: (a) => events.rain.push(a),
      onDuelStart: () => events.duelStart++,
      onDuelEnd: (w) => events.duelEnd.push(w),
    },
    T0,
  );
  const reg = new PlayerRegistry();
  const player = (id: string) => reg.getOrCreate({ key: `tiktok:${id}`, nick: id }, 'tiktok', T0);
  return { le, eco, events, reg, player };
}

describe('LikeEngine — topluluk hedefleri', () => {
  it('hedefler sırayla ilerler (1000 → 2500 → 5000…)', () => {
    const { le, events } = engine();
    le.addLikes(999, T0);
    expect(events.goals).toEqual([]);
    le.addLikes(1, T0);
    expect(events.goals).toEqual([0]);
    le.addLikes(4000, T0);
    expect(events.goals).toEqual([0, 1, 2]);
    const v = le.view(T0);
    expect(v).toMatchObject({ total: 5000, goal: 10000, prevGoal: 5000, goalIndex: 3, remaining: 5000 });
    le.addLikes(0, T0);
    le.addLikes(-5, T0);
    expect(le.total).toBe(5000);
  });

  it('totalLikeCount senkronu: kaçırılan paketler eklenir, çift sayılmaz', () => {
    const { le, events } = engine();
    le.addLikes(10, T0, undefined, 'tiktok');
    le.syncTotal(10, T0, 'tiktok'); // taban: fark yok
    le.addLikes(5, T0, undefined, 'tiktok');
    le.syncTotal(1200, T0, 'tiktok'); // 1185 kaçırılmış
    expect(le.total).toBe(1200);
    expect(events.goals).toEqual([0]);
    le.syncTotal(1100, T0, 'tiktok'); // geri gitmez
    le.syncTotal(Number.NaN, T0, 'tiktok');
    expect(le.total).toBe(1200);
    le.addLikes(10, T0, undefined, 'tiktok');
    le.syncTotal(1210, T0, 'tiktok'); // zaten sayılmış
    expect(le.total).toBe(1210);
  });

  it('ilk senkron (yayın ortasında bağlanma) hızı şişirmez ve hedef olayı yağdırmaz', () => {
    const { le, events } = engine();
    le.addLikes(5, T0, undefined, 'tiktok');
    le.syncTotal(60_005, T0, 'tiktok');
    expect(le.total).toBe(60_005);
    expect(le.goalIndex).toBe(6);
    expect(events.goals).toEqual([]);
    expect(le.rate(T0)).toBeLessThan(1);
    le.tick(T0);
    expect(le.rain).toBe(false);
  });

  it('platformlar ayrı senkronlanır (both modu)', () => {
    const { le } = engine();
    le.syncTotal(20_000, T0, 'tiktok');
    le.syncTotal(500, T0, 'youtube');
    expect(le.total).toBe(20_500);
    le.addLikes(30, T0, undefined, 'youtube');
    le.syncTotal(530, T0, 'youtube');
    le.syncTotal(20_100, T0, 'tiktok');
    expect(le.total).toBe(20_630);
  });
});

describe('LikeEngine — kalp yağmuru', () => {
  it('eşik üstü açılır, histerezisle kapanır', () => {
    const { le, events } = engine();
    // 10 sn pencere, eşik 30/sn → 300 beğeni
    le.addLikes(299, T0);
    le.tick(T0);
    expect(le.rain).toBe(false);
    le.addLikes(1, T0);
    le.tick(T0);
    expect(le.rain).toBe(true);
    // 25/sn: release (20) üstünde → açık kalır
    const t = T0 + 5_000;
    le.tick(t);
    expect(le.rain).toBe(true);
    le.tick(T0 + 9_000); // pencereden çoğu çıktı
    le.tick(T0 + 11_000);
    expect(le.rain).toBe(false);
    expect(events.rain).toEqual([true, false]);
  });

  it('hız penceresi kayar', () => {
    const { le } = engine();
    le.addLikes(100, T0);
    expect(le.rate(T0)).toBe(10);
    expect(le.rate(T0 + 5000)).toBe(10);
    expect(le.rate(T0 + 10_000)).toBe(0);
    expect(le.rate(T0 + 100_000)).toBe(0);
  });
});

describe('LikeEngine — kişisel enerji', () => {
  it('beğeniyle dolar, dolunca özel figür, 30 sn sonra yavaşça boşalır', () => {
    const { le, player } = engine();
    const p = player('a');
    le.addLikes(25, T0, p);
    expect(p.energy).toBeCloseTo(0.5);
    le.addLikes(100, T0, p);
    expect(p.energy).toBe(1);
    expect(p.specialUntil).toBe(T0 + 3000);
    le.decayEnergy([p], T0 + 29_000, 1000);
    expect(p.energy).toBe(1);
    le.decayEnergy([p], T0 + 31_000, 10_000);
    expect(p.energy).toBeCloseTo(0.8);
    le.decayEnergy([p], T0 + 200_000, 1_000_000);
    expect(p.energy).toBe(0);
  });
});

describe('LikeEngine — düello', () => {
  it('5 dk sonra başlar, takımlar yorumla seçilir, beğeniler takım puanına yazılır', () => {
    const { le, events, player, reg } = engine();
    const a = player('a');
    const b = player('b');
    expect(le.joinTeam(a, 'a')).toBe(false); // düello yok
    le.tickDuel(T0 + 4 * 60_000, true, reg.all());
    expect(le.duel).toBeNull();
    const start = T0 + 5 * 60_000;
    le.tickDuel(start, true, reg.all());
    expect(le.duel?.phase).toBe('running');
    expect(events.duelStart).toBe(1);
    expect(le.startDuel(start, reg.all())).toBe(false);
    expect(le.joinTeam(a, 'A')).toBe(true);
    expect(le.joinTeam(b, ' b ')).toBe(true);
    expect(le.joinTeam(b, 'c')).toBe(false);
    le.addLikes(50, start, a);
    le.addLikes(20, start, b);
    // takım değiştirme
    expect(le.joinTeam(b, 'a')).toBe(true);
    expect(le.duelView()?.members).toEqual([2, 0]);
    le.addLikes(5, start, b);
    expect(le.duelView()?.scores).toEqual([55, 20]);
    le.tickDuel(start + 60_000, true, reg.all());
    expect(le.duel?.phase).toBe('result');
    expect(events.duelEnd).toEqual([0]);
    expect(a.badges.has('Düello Galibi')).toBe(true);
    expect(a.team).toBeNull();
    le.tickDuel(start + 70_000, true, reg.all());
    expect(le.duel).toBeNull();
    expect(le.nextDuelAt).toBe(start + 60_000 + 5 * 60_000);
  });

  it('beraberlik ve izin yokken erteleme', () => {
    const { le, events, reg } = engine();
    le.tickDuel(T0 + 5 * 60_000, false, reg.all());
    expect(le.duel).toBeNull();
    expect(le.nextDuelAt).toBe(T0 + 5 * 60_000 + 30_000);
    le.startDuel(T0, reg.all());
    le.endDuel(T0 + 1, reg.all());
    expect(events.duelEnd).toEqual([null]);
    le.endDuel(T0 + 2, reg.all()); // tekrar: etkisiz
    expect(events.duelEnd).toEqual([null]);
  });

  it('kapalıysa hiç başlamaz', () => {
    const { le, reg } = engine((c) => {
      c.economy.duel.enabled = false;
    });
    le.tickDuel(T0 + 60 * 60_000, true, reg.all());
    expect(le.duel).toBeNull();
    expect(le.duelView()).toBeNull();
  });
});

describe('LikeEngine — günün kalp ustası ve çağrı metni', () => {
  it('günlük en çok beğeni atanlar', () => {
    const { le, player } = engine();
    const [a, b, c] = [player('a'), player('b'), player('c')];
    le.addLikes(10, T0, a);
    le.addLikes(30, T0, b);
    le.addLikes(20, T0, c);
    le.addLikes(5, T0, a);
    const day = dayKey(T0);
    expect(le.dailyTop(day, 2)).toEqual([
      { key: b.key, likes: 30 },
      { key: c.key, likes: 20 },
    ]);
    expect(le.dailyTop('1999-01-01', 3)).toEqual([]);
    // ertesi gün ayrı sayılır
    le.addLikes(1, T0 + 86_400_000, a);
    expect(le.dailyTop(dayKey(T0 + 86_400_000), 3)).toEqual([{ key: a.key, likes: 1 }]);
  });

  it('çağrı metni dönüşümlü ve yer tutucular dolu', () => {
    const { le } = engine();
    const texts = ['{kalan} kaldı', 'hedef {hedef}', 'toplam {toplam}'];
    le.addLikes(250, T0);
    expect(le.cta(texts, T0)).toBe('750 kaldı');
    expect(le.cta(texts, T0 + 8000)).toBe('hedef 1.000');
    expect(le.cta(texts, T0 + 16000)).toBe('toplam 250');
    expect(le.cta([], T0)).toBe('');
    expect(formatTr(1234567)).toBe('1.234.567');
    expect(dayKey(new Date(2026, 0, 5, 12).getTime())).toBe('2026-01-05');
  });
});
