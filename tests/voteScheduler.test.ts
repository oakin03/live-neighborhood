import { describe, expect, it } from 'vitest';
import type { VoteConfig } from '../src/config/types.js';
import { DISABLED_MESSAGE, RESCHEDULE_GRACE_MS, VoteScheduler, validIntervalMinutes } from '../src/core/VoteScheduler.js';
import { seededRng } from '../src/util/random.js';
import { testConfig } from './helpers.js';

const T0 = 1_800_000_000_000;
const NAMES: Record<string, string> = { halay: 'Halay', horon: 'Horon', fetih: 'Fetih', dugun: 'Düğün' };

/** Sahte konsept listesiyle (gerçek konsept OLUŞTURULMAZ). */
function sched(o: { enabled?: string[]; active?: string; mut?: (v: VoteConfig) => void; weights?: Record<string, number> } = {}) {
  const cfg = testConfig().vote;
  o.mut?.(cfg);
  const state = {
    enabled: o.enabled ?? ['halay', 'horon', 'fetih', 'dugun'],
    active: o.active ?? 'halay',
    winners: [] as string[],
    results: [] as unknown[],
    starts: 0,
  };
  const v = new VoteScheduler(
    cfg,
    {
      enabledIds: () => state.enabled,
      activeId: () => state.active,
      displayName: (id) => NAMES[id] ?? id,
      weight: (id) => o.weights?.[id] ?? 1,
      onWinner: (id) => {
        state.winners.push(id);
        state.active = id;
      },
      onResult: (r) => state.results.push(r),
      onStart: () => state.starts++,
      rng: seededRng(7),
    },
    T0,
  );
  return { v, cfg, state };
}

describe('VoteScheduler — devre dışı (< 2 konsept)', () => {
  it('tek konsept (sadece Halay) → oylama kapalı, hiç başlamaz', () => {
    const { v, state } = sched({ enabled: ['halay'] });
    expect(v.phase).toBe('disabled');
    expect(v.message).toBe(DISABLED_MESSAGE);
    expect(v.start(T0)).toBe(false);
    v.tick(T0 + 100 * 60_000);
    expect(v.phase).toBe('disabled');
    expect(state.starts).toBe(0);
    expect(v.handleChat('u', '1')).toBe(false);
    expect(v.view(T0).phase).toBe('disabled');
  });

  it('konsept sayısı artınca etkinleşir, azalınca tekrar kapanır', () => {
    const { v, state } = sched({ enabled: ['halay'] });
    state.enabled = ['halay', 'horon'];
    v.tick(T0 + 1000);
    expect(v.phase).toBe('idle');
    expect(v.nextVoteAt).toBe(T0 + 1000 + 10 * 60_000);
    state.enabled = ['halay'];
    v.tick(T0 + 2000);
    expect(v.phase).toBe('disabled');
  });
});

describe('VoteScheduler — akış', () => {
  it('intervalMinutes dolunca açılır; aktif konsept aday değil; 3 aday', () => {
    const { v, state } = sched();
    v.tick(T0 + 9 * 60_000);
    expect(v.phase).toBe('idle');
    v.tick(T0 + 10 * 60_000);
    expect(v.phase).toBe('voting');
    expect(state.starts).toBe(1);
    expect(v.candidates).toHaveLength(3);
    expect(v.candidates).not.toContain('halay');
    expect(new Set(v.candidates).size).toBe(3);
    expect(v.start(T0)).toBe(false); // zaten açık
  });

  it('izin yoksa (geçiş/düello) 30 sn ertelenir', () => {
    const { v } = sched();
    v.tick(T0 + 10 * 60_000, false);
    expect(v.phase).toBe('idle');
    expect(v.nextVoteAt).toBe(T0 + 10 * 60_000 + 30_000);
  });

  it('kişi başı 1 yorum oyu, son oy geçerli; rakam veya konsept adı', () => {
    const { v } = sched();
    v.start(T0);
    const [c0, c1] = v.candidates as [string, string, string];
    expect(v.handleChat('u1', '1')).toBe(true);
    expect(v.handleChat('u1', `bence ${NAMES[c1]?.toLocaleLowerCase('tr')}`)).toBe(true); // son oy
    expect(v.handleChat('u2', 'oy: 1!!')).toBe(true);
    expect(v.handleChat('u3', 'selam')).toBe(false);
    expect(v.handleChat('u4', '7')).toBe(true); // aday yok: oy sayılmaz ama çıplak rakam tüketilir (katılım değil)
    expect(v.handleChat('u4', 'selam 7')).toBe(false);
    expect(v.handleChat('u5', c0)).toBe(true);
    const t = v.tallies();
    expect(t.chat).toEqual([2, 1, 0]);
  });

  it('beğeni ve hediye ağırlıkları ayrı çubuklarda', () => {
    const { v } = sched();
    v.start(T0);
    v.handleChat('u1', '2');
    v.addLikes('u1', 250); // 0.01 → 2.5 oy
    v.addLikes('yabanci', 1000); // oy vermemiş → sayılmaz
    v.addLikes(undefined, 1000);
    v.addGift('u1', 3, 2); // K3 = 10 × 2
    v.addGift('yabanci', 5);
    const t = v.tallies();
    expect(t.like).toEqual([0, 2.5, 0]);
    expect(t.gift).toEqual([0, 20, 0]);
    expect(t.total).toEqual([0, 23.5, 0]);
    const view = v.view(T0);
    expect(view.candidates[1]).toMatchObject({ chat: 1, like: 2.5, gift: 20, total: 23.5 });
    expect(view.giftNotice).toBe(true);
  });

  it('allowLikeBoost=false ve hediye ağırlığı 0 → sadece yorum oyu; şeffaflık notu kapalı', () => {
    const { v } = sched({
      mut: (c) => {
        c.allowLikeBoost = false;
        c.giftVoteWeightPerTier = [0, 0, 0, 0, 0, 0];
      },
    });
    v.start(T0);
    v.handleChat('u', '1');
    v.addLikes('u', 10_000);
    v.addGift('u', 5);
    expect(v.tallies().total).toEqual([1, 0, 0]);
    expect(v.view(T0).giftNotice).toBe(false);
  });

  it('kazanan: süre bitince sonuç, sonra geçiş; cooldown sonrası aday olamaz', () => {
    const { v, state } = sched({ enabled: ['halay', 'horon', 'fetih'], mut: (c) => (c.candidates = 2) });
    v.start(T0);
    const winIdx = v.candidates.indexOf('horon');
    for (let i = 0; i < 6; i++) v.handleChat(`u${i}`, String(winIdx + 1));
    v.tick(T0 + 50_000);
    expect(v.view(T0 + 50_000).countdown).toBe(true); // son 10 sn
    v.tick(T0 + 60_000);
    expect(v.phase).toBe('result');
    expect(v.winner).toBe('horon');
    expect(v.message).toContain('Horon');
    expect(state.results).toHaveLength(1);
    expect(state.winners).toEqual([]); // sonuç ekranı bitmeden geçiş yok
    v.tick(T0 + 66_000);
    expect(state.winners).toEqual(['horon']);
    expect(v.phase).toBe('idle');
    expect(v.nextVoteAt).toBe(T0 + 60_000 + 10 * 60_000);
    // aktif artık horon; cooldown=1: son kazanan (horon) zaten aktif → adaylar halay+fetih
    v.start(T0 + 100_000);
    expect(v.candidates.sort()).toEqual(['fetih', 'halay']);
  });

  it('cooldownSameConcept=2: son iki kazanan aday olmaz (gerekirse gevşer)', () => {
    const { v, state } = sched({ mut: (c) => (c.cooldownSameConcept = 2) });
    v.history.push('horon', 'fetih');
    state.active = 'dugun';
    expect(v.pickCandidates(T0)).toEqual(['halay']);
    v.history.push('halay');
    // halay+fetih yasak (son 2), dugun aktif → horon
    expect(v.pickCandidates(T0)).toEqual(['horon']);
  });

  it('cooldownSameConcept=0: geçmiş kısıt uygulanmaz (slice(-0) hatası)', () => {
    const { v } = sched({ mut: (c) => (c.cooldownSameConcept = 0) });
    v.history.push('horon', 'fetih', 'dugun');
    expect(v.pickCandidates(T0).sort()).toEqual(['dugun', 'fetih', 'horon']);
  });

  it('minVotesToSwitch sağlanmazsa: "Oylar yetersiz", 5 dk sonra tekrar', () => {
    const { v, state } = sched();
    v.start(T0);
    v.handleChat('a', '1');
    v.handleChat('b', '1');
    v.tick(T0 + 60_000);
    expect(v.winner).toBeNull();
    expect(v.message).toBe('Oylar yetersiz, şimdilik devam!');
    expect(v.nextVoteAt).toBe(T0 + 60_000 + 5 * 60_000);
    v.tick(T0 + 70_000);
    expect(state.winners).toEqual([]);
    expect(v.phase).toBe('idle');
  });

  it('beraberlikte daha çok yorum oyu alan kazanır', () => {
    const { v } = sched({ mut: (c) => (c.minVotesToSwitch = 1) });
    v.start(T0);
    v.handleChat('a', '1'); // c0: 1 yorum
    v.handleChat('b', '2');
    v.addLikes('b', 0); // c1: 1 yorum
    v.handleChat('c', '2'); // c1: 2 yorum
    v.addGift('a', 1, 1); // c0: 1+1 = 2
    expect(v.resolve(T0)).toBe(v.candidates[1]);
  });

  it('operatör iptali', () => {
    const { v } = sched();
    v.cancel(T0); // açık değilken etkisiz
    v.start(T0);
    v.cancel(T0 + 1000);
    expect(v.phase).toBe('idle');
    expect(v.candidates).toEqual([]);
    expect(v.nextVoteAt).toBe(T0 + 1000 + 10 * 60_000);
    v.resetTimer(T0 + 5000);
    expect(v.nextVoteAt).toBe(T0 + 5000 + 10 * 60_000);
  });

  it('seçim türleri: round-robin ve ağırlıklı', () => {
    const rr = sched({ mut: (c) => ((c.selection = 'round-robin'), (c.candidates = 1)) });
    const a = rr.v.pickCandidates(T0);
    const b = rr.v.pickCandidates(T0);
    expect(a).not.toEqual(b);
    const w = sched({ weights: { horon: 1000, fetih: 0.0001, dugun: 0.0001 }, mut: (c) => (c.candidates = 1) });
    let horon = 0;
    for (let i = 0; i < 50; i++) if (w.v.pickCandidates(T0)[0] === 'horon') horon++;
    expect(horon).toBeGreaterThan(45);
    const r = sched({ mut: (c) => (c.selection = 'random') });
    expect(r.v.pickCandidates(T0)).toHaveLength(3);
  });

  it('parseVote: oylama dışı null', () => {
    const { v } = sched();
    expect(v.parseVote('1')).toBeNull();
  });
});

describe('VoteScheduler — köşe süresi (canlı değişim)', () => {
  it('varsayılan config: 10 dk', () => {
    const { v, cfg } = sched();
    expect(cfg.intervalMinutes).toBe(10);
    expect(v.intervalMinutes).toBe(10);
    expect(v.nextVoteAt).toBe(T0 + 10 * 60_000);
  });

  it('doğrulama: 1–180 dk dışı reddedilir, değer değişmez', () => {
    const { v } = sched();
    for (const bad of [0, 0.5, 181, -3, Number.NaN, Number.POSITIVE_INFINITY]) expect(v.setIntervalMinutes(bad, T0)).toBe(false);
    expect(v.intervalMinutes).toBe(10);
    expect(validIntervalMinutes('15')).toBe(false);
    expect(validIntervalMinutes(1)).toBe(true);
    expect(validIntervalMinutes(180)).toBe(true);
  });

  it('canlı değişim: sonraki oylama köşe başlangıcına göre yeniden kurulur', () => {
    const { v } = sched();
    // köşe T0'da başladı; 3. dakikada 20 dk'ya uzat → T0 + 20 dk
    expect(v.setIntervalMinutes(20, T0 + 3 * 60_000)).toBe(true);
    expect(v.nextVoteAt).toBe(T0 + 20 * 60_000);
    // 5 dk'ya kısalt (henüz 5. dakika gelmedi) → T0 + 5 dk
    v.setIntervalMinutes(5, T0 + 4 * 60_000);
    expect(v.nextVoteAt).toBe(T0 + 5 * 60_000);
    v.tick(T0 + 5 * 60_000);
    expect(v.phase).toBe('voting');
  });

  it('yeni süre zaten geçmişse kısa gecikmeyle (30 sn) açılır', () => {
    const { v } = sched();
    const now = T0 + 8 * 60_000;
    v.setIntervalMinutes(3, now);
    expect(v.nextVoteAt).toBe(now + RESCHEDULE_GRACE_MS);
    v.tick(now + RESCHEDULE_GRACE_MS - 1);
    expect(v.phase).toBe('idle');
    v.tick(now + RESCHEDULE_GRACE_MS);
    expect(v.phase).toBe('voting');
  });

  it('köşe değişince (resetTimer) yeni süre baştan sayılır', () => {
    const { v } = sched();
    v.setIntervalMinutes(15, T0);
    v.resetTimer(T0 + 60_000);
    expect(v.cornerStartedAt).toBe(T0 + 60_000);
    expect(v.nextVoteAt).toBe(T0 + 60_000 + 15 * 60_000);
  });

  it('oylama sürerken değişim mevcut turu bozmaz, sonraki turda geçerli', () => {
    const { v } = sched();
    v.start(T0);
    v.setIntervalMinutes(30, T0 + 1000);
    expect(v.phase).toBe('voting');
    v.cancel(T0 + 2000);
    expect(v.nextVoteAt).toBe(T0 + 2000 + 30 * 60_000);
  });

  it('tek köşede kal (autoRotate=false): süre dolsa da oylama açılmaz; elle başlatılabilir; açınca yeniden kurulur', () => {
    const { v, state } = sched();
    v.setAutoRotate(false, T0);
    v.tick(T0 + 60 * 60_000);
    expect(v.phase).toBe('idle');
    expect(state.starts).toBe(0);
    v.setAutoRotate(true, T0 + 61 * 60_000);
    expect(v.nextVoteAt).toBe(T0 + 61 * 60_000 + RESCHEDULE_GRACE_MS);
    expect(v.start(T0 + 61 * 60_000)).toBe(true);
  });
});
