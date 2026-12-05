import { describe, expect, it } from 'vitest';
import { giftPoints, likeGoalAt, likePoints, rankFor, superChatUnits, tierDef, tierForUnits } from '../src/core/Economy.js';
import { testConfig } from './helpers.js';

const eco = testConfig().economy;

describe('Economy — hediye kademesi (jeton değerine göre)', () => {
  it.each([
    [1, 1],
    [9, 1],
    [10, 2],
    [99, 2],
    [100, 3],
    [999, 3],
    [1000, 4],
    [9999, 4],
    [10000, 5],
    [44999, 5],
  ])('%i jeton → K%i', (units, tier) => {
    expect(tierForUnits(units, eco.giftTiers)).toBe(tier);
  });

  it('0 veya negatif değer en düşük kademe', () => {
    expect(tierForUnits(0, eco.giftTiers)).toBe(1);
    expect(tierForUnits(-5, eco.giftTiers)).toBe(1);
    expect(tierForUnits(5, [])).toBe(1);
  });

  it('şartname §6.1 puan tablosu: 1→5, 10→40, 100→300, 1000→2500, 10000→20000', () => {
    expect(giftPoints(1, 1, eco)).toBe(5);
    expect(giftPoints(2, 10, eco)).toBe(40);
    expect(giftPoints(3, 100, eco)).toBe(300);
    expect(giftPoints(4, 1000, eco)).toBe(2500);
    expect(giftPoints(5, 10000, eco)).toBe(20000);
    // × adet
    expect(giftPoints(1, 1 * 7, eco)).toBe(35);
    expect(giftPoints(2, 0, eco)).toBe(0);
  });

  it('tanımsız kademe hata verir', () => {
    expect(() => tierDef(9, eco.giftTiers)).toThrow(/Tanımsız/);
  });
});

describe('Economy — beğeni puanı', () => {
  it('her 10 beğeni 1 puan, artık devreder', () => {
    let r = likePoints(0, 25, eco);
    expect(r).toEqual({ points: 2, remainder: 5 });
    r = likePoints(r.remainder, 5, eco);
    expect(r).toEqual({ points: 1, remainder: 0 });
    expect(likePoints(3, -4, eco)).toEqual({ points: 0, remainder: 3 });
    expect(likePoints(0, 9.9, eco)).toEqual({ points: 0, remainder: 9 });
  });
});

describe('Economy — rütbe', () => {
  it('eşiklere göre rütbe ve sonraki hedef', () => {
    expect(rankFor(0, eco.ranks).name).toBe('Seyirci');
    const r = rankFor(19, eco.ranks);
    expect(r.id).toBe('seyirci');
    expect(r.next).toEqual({ id: 'oyuncu', name: 'Oyuncu', min: 20, missing: 1 });
    expect(rankFor(20, eco.ranks).id).toBe('oyuncu');
    expect(rankFor(150, eco.ranks).id).toBe('usta');
    expect(rankFor(800, eco.ranks).id).toBe('aday');
    const top = rankFor(1e9, eco.ranks);
    expect(top.id).toBe('lider');
    expect(top.next).toBeNull();
  });
  it('konsepte özel rütbe adları', () => {
    expect(rankFor(3000, eco.ranks, { lider: 'Ağa' }).name).toBe('Ağa');
    expect(rankFor(800, eco.ranks, { lider: 'Ağa' }).next?.name).toBe('Ağa');
  });
});

describe('Economy — YouTube Super Chat tutarı → birim → kademe', () => {
  it.each([
    [20_000_000, 'TRY', 20, 2],
    [5_000_000, 'TRY', 5, 1],
    [1_000_000, 'USD', 40, 2],
    [5_000_000, 'usd', 200, 3],
    [100_000_000, 'EUR', 4600, 4],
    [500_000_000, 'USD', 20000, 5],
  ])('%i micros %s → %i birim → K%i', (micros, cur, units, tier) => {
    const u = superChatUnits(micros, cur, eco);
    expect(u).toBe(units);
    expect(tierForUnits(u, eco.giftTiers)).toBe(tier);
  });
  it('bilinmeyen para birimi 0 birim', () => {
    expect(superChatUnits(1_000_000, 'JPY', eco)).toBe(0);
  });
});

describe('Economy — topluluk hedefleri', () => {
  it('liste + son hedef × çarpan', () => {
    expect(likeGoalAt(-1, eco)).toBe(0);
    expect(likeGoalAt(0, eco)).toBe(1000);
    expect(likeGoalAt(6, eco)).toBe(100000);
    expect(likeGoalAt(7, eco)).toBe(200000);
    expect(likeGoalAt(8, eco)).toBe(400000);
  });
});
