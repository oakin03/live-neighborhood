/**
 * Komuta Merkezi demo verisi: seçilen SQLite dosyasına gerçekçi, sahte bir yayın geçmişi yazar
 * (yayınlar, köşe turları, dakika kovaları, hediyeler, oylamalar). Ekran görüntüsü / deneme içindir.
 *
 *   npm run seed-stats -- --db data/demo-merkez.db              (varsayılan dosya; önce silinir)
 *   npm run seed-stats -- --db C:/tmp/x.db --days 45 --seed 7 --concepts halay,kedi
 *   HALAY_MOCK=1 HALAY_DB_FILE=data/demo-merkez.db npm run dev   → http://localhost:3000/merkez
 *
 * Güvenlik: gerçek veritabanına (config/app.json → persistence.dbFile, varsayılan data/halay.db) ASLA yazmaz.
 */
import { existsSync, rmSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { loadConfig, PROJECT_ROOT } from '../src/config/loadConfig.js';
import { Persistence } from '../src/core/Persistence.js';
import { randomTurkishNick } from '../src/util/nickGen.js';
import { poisson, seededRng, weightedIndex } from '../src/util/random.js';

interface Args {
  db: string;
  days: number;
  seed: number;
  concepts: string[];
  append: boolean;
}

function parseArgs(argv: string[]): Args {
  const get = (k: string) => {
    const i = argv.indexOf(`--${k}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    db: get('db') ?? 'data/demo-merkez.db',
    days: Math.max(1, Math.min(365, Number(get('days') ?? 30))),
    seed: Number(get('seed') ?? 7),
    concepts: (get('concepts') ?? 'halay,kedi,canavar')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    append: argv.includes('--append'),
  };
}

/** Köşe profilleri: hediye/beğeni eğilimi, izleyici tutma, oylamadaki çekicilik. Bilinmeyen köşe = nötr. */
const PROFILE: Record<string, { gift: number; like: number; keep: number; appeal: number }> = {
  halay: { gift: 0.85, like: 1.35, keep: 1.04, appeal: 1.5 },
  kedi: { gift: 1.45, like: 0.9, keep: 1.08, appeal: 1.0 },
  canavar: { gift: 1.15, like: 1.1, keep: 0.93, appeal: 1.1 },
};
const prof = (id: string) => PROFILE[id] ?? { gift: 1, like: 1, keep: 1, appeal: 1 };

/** TikTok hediye kataloğu (ad, jeton) — kademe economy.giftTiers'tan hesaplanır. */
const GIFTS: { name: string; coins: number; w: number; streak: boolean }[] = [
  { name: 'Gül', coins: 1, w: 40, streak: true },
  { name: 'TikTok', coins: 1, w: 18, streak: true },
  { name: 'Dondurma', coins: 1, w: 12, streak: true },
  { name: 'Parmak Kalp', coins: 5, w: 14, streak: true },
  { name: 'Parfüm', coins: 20, w: 6, streak: false },
  { name: 'Kahve', coins: 30, w: 4, streak: false },
  { name: 'Şapka ve Bıyık', coins: 99, w: 3, streak: false },
  { name: 'Konfeti', coins: 100, w: 2.4, streak: false },
  { name: 'El Feneri', coins: 500, w: 0.9, streak: false },
  { name: 'Spor Araba', coins: 7000, w: 0.12, streak: false },
  { name: 'Aslan', coins: 29999, w: 0.03, streak: false },
  { name: 'Evren', coins: 34999, w: 0.012, streak: false },
];

const HOUR = 3_600_000;
const MIN = 60_000;

async function main(): Promise<void> {
  const a = parseArgs(process.argv.slice(2));
  const cfg = loadConfig({ env: {} });
  const file = isAbsolute(a.db) ? a.db : join(PROJECT_ROOT, a.db);
  const real = resolve(isAbsolute(cfg.app.persistence.dbFile) ? cfg.app.persistence.dbFile : join(PROJECT_ROOT, cfg.app.persistence.dbFile));
  if (resolve(file).toLowerCase() === real.toLowerCase() || /[\\/]halay\.db$/i.test(file)) {
    console.error(`Reddedildi: ${file} gerçek veritabanı. Demo verisi için başka bir dosya seçin (--db data/demo-merkez.db).`);
    process.exit(2);
  }
  if (!a.append) for (const ext of ['', '-wal', '-shm']) if (existsSync(file + ext)) rmSync(file + ext);
  await run(a, file, cfg.economy.giftTiers);
}

async function run(a: Args, file: string, tiers: { tier: number; minUnits: number }[]): Promise<void> {
  const db = await Persistence.open(file);
  const rng = seededRng(a.seed);
  const tierOf = (coins: number) => {
    let t = 1;
    for (const d of tiers) if (coins >= d.minUnits) t = d.tier;
    return t;
  };
  // Destekçi havuzu: Zipf benzeri ağırlık (birkaç "balina", çok sayıda küçük destekçi)
  const users = Array.from({ length: 420 }, (_, i) => ({ key: `tiktok:${100000 + i}`, nick: randomTurkishNick(rng), w: 1 / (i + 1) ** 0.9, seen: 0 }));
  const ytUsers = Array.from({ length: 40 }, (_, i) => ({ key: `youtube:UC${9000 + i}`, nick: randomTurkishNick(rng), w: 1 / (i + 1), seen: 0 }));
  const uw = users.map((u) => u.w);
  const yw = ytUsers.map((u) => u.w);

  const now = Date.now();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  let nSessions = 0;
  let nGifts = 0;
  let nVotes = 0;
  const players = new Map<string, { nick: string; platform: string; first: number; last: number; units: number }>();

  db.transaction(() => {
    for (let d = a.days; d >= 0; d--) {
      if (d > 0 && rng() < 0.18) continue; // bazı günler yayın yok
      const day = new Date(today);
      day.setDate(day.getDate() - d);
      const weekend = day.getDay() === 0 || day.getDay() === 6;
      // Yayın başlangıcı: 18:30–21:30; hafta sonu bazen öğleden sonra ek yayın
      const starts = [day.getTime() + (18.5 + rng() * 3) * HOUR];
      if (weekend && rng() < 0.5) starts.unshift(day.getTime() + (14 + rng() * 2) * HOUR);
      for (const st0 of starts) {
        const start = Math.floor(st0 / MIN) * MIN;
        let durMin = Math.round(110 + rng() * 150);
        if (start + durMin * MIN > now) {
          if (start >= now) continue;
          durMin = Math.floor((now - start) / MIN); // bugünkü yayın: şu ana kadar (canlı)
        }
        if (durMin < 10) continue;
        const end = start + durMin * MIN;
        const live = d === 0 && end >= now - MIN;
        const withYt = rng() < 0.25;
        const platform = withYt ? 'tiktok+youtube' : 'tiktok';
        const sid = db.run(
          'INSERT INTO sessions (platform, started_at, ended_at, peak_viewers, total_likes, total_gift_units) VALUES (?, ?, ?, 0, 0, 0)',
          platform,
          start,
          live ? null : end,
        );
        nSessions++;
        const growth = 0.75 + ((a.days - d) / a.days) * 0.5; // kanal büyüyor
        let viewers = Math.round((25 + rng() * 25) * growth);
        let cur = a.concepts[Math.floor(rng() * a.concepts.length)] as string;
        let t = start;
        let peak = 0;
        let sessLikes = 0;
        let sessUnits = 0;
        while (t < end) {
          const runLen = Math.min(end - t, Math.round(18 + rng() * 22) * MIN);
          const runStart = t;
          const runEnd = t + runLen;
          const p = prof(cur);
          const runId = db.run(
            'INSERT INTO concept_runs (session_id, concept_id, started_at, ended_at, likes, gift_units, joins, avg_viewers) VALUES (?, ?, ?, ?, 0, 0, 0, 0)',
            sid,
            cur,
            runStart,
            live && runEnd >= end ? null : runEnd,
          );
          const run = {
            likes: 0,
            units: 0,
            joins: 0,
            vSum: 0,
            vN: 0,
            peak: 0,
            follows: 0,
            shares: 0,
            chats: 0,
            np: 0,
            gifts: 0,
            v0: 0,
            v5: null as number | null,
          };
          for (let m = runStart; m < runEnd; m += MIN) {
            const hour = new Date(m).getHours() + new Date(m).getMinutes() / 60;
            const hourF = 0.55 + 0.75 * Math.exp(-(((hour - 21.5) / 2.2) ** 2)); // 21:30 zirvesi
            const minsIn = (m - runStart) / MIN;
            const target = 70 * growth * hourF * (weekend ? 1.2 : 1) * (minsIn > 3 ? p.keep : 1);
            viewers = Math.max(3, Math.round(viewers + (target - viewers) * 0.08 + (rng() - 0.5) * 6));
            if (minsIn === 0) run.v0 = viewers;
            if (minsIn === 5) run.v5 = viewers;
            const L = poisson(viewers * 0.5 * p.like * hourF, 60, rng);
            const shares = poisson(viewers * 0.0003 * p.like, 60, rng);
            const follows = poisson(viewers * 0.00025 * (p.keep > 1 ? 1.2 : 0.9), 60, rng);
            const joins = poisson(viewers * 0.006, 60, rng);
            const chats = poisson(viewers * 0.018, 60, rng);
            const np = poisson(viewers * 0.0018, 60, rng);
            peak = Math.max(peak, viewers);
            run.peak = Math.max(run.peak, viewers);
            run.vSum += viewers;
            run.vN++;
            run.likes += L;
            run.follows += follows;
            run.shares += shares;
            run.chats += chats;
            run.np += np;
            run.joins += Math.round(joins * 0.4);
            sessLikes += L;
            db.run(
              `INSERT INTO stat_minutes (minute, session_id, concept_id, likes, shares, follows, joins, chats, new_players, viewers_sum, viewers_n, viewers_max)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              m,
              sid,
              cur,
              L,
              shares,
              follows,
              joins,
              chats,
              np,
              viewers * 12,
              12,
              viewers + Math.round(rng() * 4),
            );
            // Hediyeler
            const giftN = poisson(viewers * 0.00045 * p.gift * (0.6 + hourF * 0.6), 60, rng);
            for (let k = 0; k < giftN; k++) {
              const g =
                GIFTS[
                  weightedIndex(
                    GIFTS.map((x) => x.w),
                    rng,
                  )
                ]!;
              const repeat = g.streak ? 1 + Math.floor(rng() ** 2.6 * 25) : 1;
              const u = users[weightedIndex(uw, rng)]!;
              const units = g.coins * repeat;
              const ts = m + Math.floor(rng() * MIN);
              db.run(
                'INSERT INTO gift_events (ts, session_id, concept_id, platform, player_key, nick, tier, units, repeat, gift_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                ts,
                sid,
                cur,
                'tiktok',
                u.key,
                u.nick,
                tierOf(g.coins),
                units,
                repeat,
                g.name,
              );
              track(players, u.key, u.nick, 'tiktok', ts, units);
              run.units += units;
              run.gifts++;
              sessUnits += units;
              nGifts++;
            }
            if (withYt && rng() < 0.012 * p.gift) {
              const u = ytUsers[weightedIndex(yw, rng)]!;
              const amount = [20, 50, 50, 100, 100, 200, 500][Math.floor(rng() * 7)]!;
              const ts = m + Math.floor(rng() * MIN);
              db.run(
                'INSERT INTO gift_events (ts, session_id, concept_id, platform, player_key, nick, tier, units, repeat, gift_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
                ts,
                sid,
                cur,
                'youtube',
                u.key,
                u.nick,
                tierOf(amount),
                amount,
                'Super Chat',
              );
              track(players, u.key, u.nick, 'youtube', ts, amount);
              run.gifts++;
              nGifts++;
            }
          }
          db.run(
            `UPDATE concept_runs SET likes = ?, gift_units = ?, joins = ?, avg_viewers = ?, peak_viewers = ?, follows = ?, shares = ?, chats = ?,
               new_players = ?, gift_count = ?, viewers_start = ?, viewers_5m = ? WHERE id = ?`,
            run.likes,
            run.units,
            run.joins,
            run.vN ? run.vSum / run.vN : 0,
            run.peak,
            run.follows,
            run.shares,
            run.chats,
            run.np,
            run.gifts,
            run.v0,
            run.v5,
            runId,
          );
          t = runEnd;
          if (t >= end) break;
          // Tur sonu oylaması: aktif köşe hariç adaylar; köşe çekiciliği + saat etkisi
          const cands = a.concepts.filter((c) => c !== cur);
          if (!cands.length) continue;
          const voters = Math.max(2, Math.round(viewers * (0.18 + rng() * 0.2)));
          const chat = cands.map(() => 0);
          for (let i = 0; i < voters; i++)
            chat[
              weightedIndex(
                cands.map((c) => prof(c).appeal * (0.7 + rng() * 0.6)),
                rng,
              )
            ]!++;
          const like = cands.map((c) => Math.round(viewers * 0.15 * prof(c).like * rng() * 100) / 100);
          const gift = cands.map((c) => (rng() < 0.3 ? Math.round(rng() * 12 * prof(c).gift) : 0));
          const total = cands.map((_, i) => chat[i]! + like[i]! + gift[i]!);
          const sum = total.reduce((x, y) => x + y, 0);
          let best = 0;
          for (let i = 1; i < total.length; i++) if (total[i]! > total[best]!) best = i;
          const winner = sum >= 5 ? (cands[best] as string) : null;
          const vid = db.run(
            'INSERT INTO votes (session_id, at, candidates, winner, total_votes, voters) VALUES (?, ?, ?, ?, ?, ?)',
            sid,
            t,
            JSON.stringify(cands),
            winner,
            Math.round(sum),
            voters,
          );
          cands.forEach((c, i) => {
            db.run(
              'INSERT INTO vote_candidates (vote_id, idx, concept_id, chat, likes, gifts, total) VALUES (?, ?, ?, ?, ?, ?, ?)',
              vid,
              i,
              c,
              chat[i],
              like[i],
              gift[i],
              total[i],
            );
          });
          nVotes++;
          if (winner) cur = winner;
          t += 2 * MIN; // oylama + geçiş: aynı köşe devam eder gibi sayılmaz
        }
        db.run('UPDATE sessions SET peak_viewers = ?, total_likes = ?, total_gift_units = ? WHERE id = ?', peak, sessLikes, sessUnits, sid);
      }
    }
    for (const [key, p] of players)
      db.run(
        `INSERT INTO players (key, platform, nick, first_seen, last_seen, total_gift_units) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET total_gift_units = excluded.total_gift_units`,
        key,
        p.platform,
        p.nick,
        p.first,
        p.last,
        Math.round(p.units),
      );
  });
  db.close();
  console.log(`Demo verisi yazıldı: ${file}`);
  console.log(`  ${nSessions} yayın, ${nGifts} hediye, ${nVotes} oylama, ${players.size} destekçi — köşeler: ${a.concepts.join(', ')}`);
  console.log(`  Görmek için: HALAY_MOCK=1 HALAY_DB_FILE="${file}" npm run dev  →  /merkez`);
}

function track(
  m: Map<string, { nick: string; platform: string; first: number; last: number; units: number }>,
  key: string,
  nick: string,
  platform: string,
  ts: number,
  units: number,
) {
  const p = m.get(key);
  if (!p) m.set(key, { nick, platform, first: ts, last: ts, units });
  else {
    p.first = Math.min(p.first, ts);
    p.last = Math.max(p.last, ts);
    p.units += units;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
