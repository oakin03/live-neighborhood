/**
 * Yük testi (şartname §16): saniyede N olay ile GameCore'u zorlar.
 *
 *   npm run storm -- --rate 200 --duration 600            (süreç içi GameCore, varsayılan)
 *   npm run storm -- --rate 200 --duration 120 --users 5000 --no-db
 *   npm run storm -- --url ws://localhost:3000/ws --rate 200 --duration 60
 *        (çalışan sunucuya panel mock komutlarıyla olay basar; sunucu mock modunda olmalı
 *         veya config/app.json → panel.allowMockWhenLive = true)
 *
 * Ölçülenler: işlenen olay/sn, tick süresi p50/p95/maks, snapshot (+JSON) süresi, heap büyümesi %.
 * Hedefler: heap büyümesi < %10 (ısınmadan sonra), tick p95 < tick aralığı, işlenen ≥ %95 × hedef oran.
 * Not: overlay FPS'i (≥ 28, low modda) tarayıcıda ölçülür — panelde "Overlay FPS" göstergesine bakın.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { loadConfig, PROJECT_ROOT } from '../src/config/loadConfig.js';
import { discoverConcepts } from '../src/concepts/registry.js';
import { GameCore } from '../src/core/GameCore.js';
import { Persistence } from '../src/core/Persistence.js';
import type { RawEvent, RawUser, Tier } from '../src/types.js';
import { silentLogger } from '../src/util/log.js';
import { randomTurkishNick } from '../src/util/nickGen.js';
import { seededRng, weightedIndex } from '../src/util/random.js';

interface Args {
  rate: number;
  duration: number;
  users: number;
  db: boolean;
  url: string | null;
  seed: number;
  quiet: boolean;
}

export function parseArgs(argv: string[]): Args {
  const a: Args = { rate: 200, duration: 600, users: 3000, db: true, url: null, seed: 1, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === '--rate') a.rate = Number(v);
    else if (k === '--duration') a.duration = Number(v);
    else if (k === '--users') a.users = Number(v);
    else if (k === '--seed') a.seed = Number(v);
    else if (k === '--url') a.url = v ?? null;
    else if (k === '--no-db') {
      a.db = false;
      continue;
    } else if (k === '--quiet') {
      a.quiet = true;
      continue;
    } else continue;
    i++;
  }
  if (!(a.rate > 0) || !(a.duration > 0) || !(a.users > 0)) throw new Error('--rate, --duration ve --users pozitif olmalı');
  return a;
}

function gcFn(): (() => void) | null {
  try {
    setFlagsFromString('--expose-gc');
    return runInNewContext('gc') as () => void;
  } catch {
    return null;
  }
}

const pct = (sorted: number[], p: number) => (sorted.length ? (sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] as number) : 0);
const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

/** Gerçekçi olay karışımı üretici (beğeni ağırlıklı). */
export function makeGenerator(users: number, seed: number) {
  const rng = seededRng(seed);
  const pool: RawUser[] = [];
  const userAt = (i: number): RawUser => {
    let u = pool[i];
    if (!u) {
      u = { id: `s${i}`, nick: randomTurkishNick(rng) };
      pool[i] = u;
    }
    return u;
  };
  const words = ['halay', 'h', 'selam', 'süper', 'a', 'b', '1', '2', 'davul', 'zurna çal'];
  let totalLikes = 0;
  const mix = [60, 25, 3, 1, 1, 2, 1, 7]; // like, chat, gift, follow, share, join, member, giftCombo
  return (): RawEvent => {
    const u = userAt(Math.floor(rng() * users));
    const ts = Date.now();
    switch (weightedIndex(mix, rng)) {
      case 0: {
        const count = 1 + Math.floor(rng() * 15);
        totalLikes += count;
        return { kind: 'like', platform: 'tiktok', ts, user: u, count, total: totalLikes };
      }
      case 1:
        return { kind: 'chat', platform: 'tiktok', ts, user: u, text: words[Math.floor(rng() * words.length)] as string };
      case 2: {
        const tier = (weightedIndex([60, 25, 10, 4, 1], rng) + 1) as Tier;
        const unit = [1, 10, 100, 1000, 10000][tier - 1] as number;
        const repeat = 1 + Math.floor(rng() * 5);
        return { kind: 'gift', platform: 'tiktok', ts, user: u, tier, rawName: 'Storm', units: unit * repeat, repeat };
      }
      case 3:
        return { kind: 'follow', platform: 'tiktok', ts, user: u };
      case 4:
        return { kind: 'share', platform: 'tiktok', ts, user: u };
      case 5:
        return { kind: 'join', platform: 'tiktok', ts, user: u };
      case 6:
        return { kind: 'member', platform: 'tiktok', ts, user: u };
      default:
        return { kind: 'giftCombo', platform: 'tiktok', ts, user: u, tier: 1, rawName: 'Storm', repeat: 2 };
    }
  };
}

export interface StormResult {
  rate: number;
  durationSec: number;
  generated: number;
  processed: number;
  processedPerSec: number;
  tick: { p50: number; p95: number; max: number; budgetMs: number };
  snapshot: { p50: number; p95: number; bytesAvg: number };
  heap: { baseline: number; end: number; peak: number; growthPct: number };
  players: number;
  pass: { memory: boolean; tick: boolean; throughput: boolean; all: boolean };
}

export async function runInProcess(a: Args): Promise<StormResult> {
  const gc = gcFn();
  const cfg = loadConfig({ env: {}, overrides: { mock: true } });
  const concepts = await discoverConcepts(join(PROJECT_ROOT, 'src', 'concepts'));
  const persistence = a.db ? await Persistence.open(':memory:') : null;
  const core = new GameCore({ cfg, concepts, persistence, log: silentLogger });
  core.setAdapterStatus({ platform: 'mock', state: 'connected', since: Date.now() });
  await core.init('storm');
  let effects = 0;
  core.onEffect(() => effects++);

  const gen = makeGenerator(a.users, a.seed);
  const tickMs = 1000 / cfg.app.server.tickHz;
  const bcastMs = 1000 / cfg.app.server.broadcastHz;
  const tickTimes: number[] = [];
  const snapTimes: number[] = [];
  let snapBytes = 0;
  let generated = 0;
  let processed = 0;
  const origHandle = core.handle.bind(core);
  core.handle = (e) => {
    processed++;
    origHandle(e);
  };

  const start = performance.now();
  const end = start + a.duration * 1000;
  // Isınma: kullanıcı havuzunun ~%95'i görülene kadar (3 × users / rate sn), en az sürenin %20'si,
  // en fazla %50'si. Böylece "yeni oyuncu = yeni bellek" büyümesi sızıntı sanılmaz.
  const warmupMs = Math.min(a.duration * 500, Math.max(a.duration * 200, ((3 * a.users) / a.rate) * 1000));
  let baseline = 0;
  let peak = 0;
  let lastGen = start;
  let lastBcast = start;
  let lastReport = start;
  let processedAtWarm = 0;
  let warmAt = 0;

  const sampleHeap = () => {
    gc?.();
    return process.memoryUsage().heapUsed;
  };

  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      const now = performance.now();
      // olay üret (biriken süre kadar)
      const due = Math.floor(((now - lastGen) / 1000) * a.rate);
      if (due > 0) {
        for (let i = 0; i < due; i++) core.bus.push(gen());
        generated += due;
        lastGen += (due / a.rate) * 1000;
      }
      const t0 = performance.now();
      core.tick();
      tickTimes.push(performance.now() - t0);
      if (now - lastBcast >= bcastMs) {
        lastBcast = now;
        const s0 = performance.now();
        const json = JSON.stringify({ t: 'state', s: core.snapshot() });
        snapTimes.push(performance.now() - s0);
        snapBytes += json.length;
      }
      if (!baseline && now - start >= warmupMs) {
        baseline = sampleHeap();
        peak = baseline;
        processedAtWarm = processed;
        warmAt = now;
      }
      if (now - lastReport >= 10_000) {
        lastReport = now;
        const h = process.memoryUsage().heapUsed;
        peak = Math.max(peak, h);
        if (!a.quiet) {
          const el = (now - start) / 1000;
          console.log(
            `  ${el.toFixed(0).padStart(4)} sn | işlenen ${processed} (${(processed / el).toFixed(0)}/sn) | oyuncu ${core.registry.size} | sahne ${core.registry.onStage().length} | kuyruk ${core.bus.size} | heap ${mb(h)}`,
          );
        }
      }
      if (now >= end) {
        clearInterval(timer);
        resolve();
      }
    }, tickMs);
  });

  // kalan kuyruğu boşalt
  core.tick();
  const endHeap = sampleHeap();
  await core.shutdown();
  persistence?.close();

  const durationSec = (performance.now() - start) / 1000;
  const sortedT = [...tickTimes].sort((x, y) => x - y);
  const sortedS = [...snapTimes].sort((x, y) => x - y);
  const growthPct = baseline ? ((endHeap - baseline) / baseline) * 100 : 0;
  const measuredSec = warmAt ? (performance.now() - warmAt) / 1000 : durationSec;
  const processedPerSec = (processed - processedAtWarm) / measuredSec;
  const tick = { p50: pct(sortedT, 0.5), p95: pct(sortedT, 0.95), max: sortedT.at(-1) ?? 0, budgetMs: tickMs };
  const pass = {
    memory: growthPct < 10,
    tick: tick.p95 < tickMs,
    throughput: processedPerSec >= a.rate * 0.95,
    all: false,
  };
  pass.all = pass.memory && pass.tick && pass.throughput;
  void effects;
  return {
    rate: a.rate,
    durationSec,
    generated,
    processed,
    processedPerSec,
    tick,
    snapshot: { p50: pct(sortedS, 0.5), p95: pct(sortedS, 0.95), bytesAvg: snapTimes.length ? snapBytes / snapTimes.length : 0 },
    heap: { baseline, end: endHeap, peak: Math.max(peak, endHeap), growthPct },
    players: core.registry.size,
    pass,
  };
}

/** Çalışan sunucuya panel WS mock komutlarıyla olay basar (sunucunun olay/sn ölçümünü raporlar). */
async function runRemote(a: Args): Promise<void> {
  const { default: WebSocket } = await import('ws');
  const url = new URL(a.url as string);
  url.searchParams.set('role', 'panel');
  const ws = new WebSocket(url);
  await new Promise<void>((res, rej) => {
    ws.once('open', () => res());
    ws.once('error', rej);
  });
  let last: { bus?: { eventsPerSec?: number; accepted?: number }; server?: { heapMb?: number }; overlay?: { fps?: number }; mockAllowed?: boolean } = {};
  const eps: number[] = [];
  const heaps: number[] = [];
  ws.on('message', (d) => {
    const m = JSON.parse(String(d)) as { t: string; p?: typeof last };
    if (m.t === 'panel' && m.p) {
      last = m.p;
      if (typeof m.p.bus?.eventsPerSec === 'number') eps.push(m.p.bus.eventsPerSec);
      if (typeof m.p.server?.heapMb === 'number') heaps.push(m.p.server.heapMb);
    }
  });
  await new Promise((r) => setTimeout(r, 1000));
  if (last.mockAllowed === false) throw new Error('Sunucu mock komutlarını kabul etmiyor (mock modu kapalı ve panel.allowMockWhenLive=false).');
  const send = (cmd: string, args: Record<string, unknown>) => ws.send(JSON.stringify({ t: 'cmd', cmd, args }));
  const start = Date.now();
  // saniyede: %60 beğeni (1 paket ≈ 18 beğeni → mock.likes n), %30 katılım, %10 hediye
  const perSec = a.rate;
  const timer = setInterval(() => {
    const n = Math.max(1, Math.round(perSec / 10));
    send('mock.likes', { n: Math.round(n * 0.6) * 18 });
    send('mock.join', { n: Math.max(1, Math.round(n * 0.3)) });
    if (Math.random() < 0.5) send('mock.gift', { tier: 1 + Math.floor(Math.random() * 3), repeat: 1 + Math.floor(Math.random() * 3) });
  }, 100);
  await new Promise((r) => setTimeout(r, a.duration * 1000));
  clearInterval(timer);
  ws.close();
  const sorted = [...eps].sort((x, y) => x - y);
  console.log(`\nUzak sunucu (${a.url}) — ${((Date.now() - start) / 1000).toFixed(0)} sn`);
  console.log(`  sunucu olay/sn p50 ${pct(sorted, 0.5).toFixed(1)}  p95 ${pct(sorted, 0.95).toFixed(1)}`);
  if (heaps.length > 2) {
    const base = heaps[Math.floor(heaps.length * 0.2)] as number;
    const endH = heaps.at(-1) as number;
    console.log(`  sunucu heap ${base} MB → ${endH} MB (${(((endH - base) / base) * 100).toFixed(1)}%)`);
  }
  console.log(`  overlay FPS (son): ${last.overlay?.fps ?? '-'}`);
}

function printResult(r: StormResult): void {
  const ok = (b: boolean) => (b ? 'GEÇTİ' : 'KALDI');
  console.log('\n=== mock-storm sonucu ===');
  console.log(`Hedef oran      : ${r.rate} olay/sn, süre ${r.durationSec.toFixed(0)} sn`);
  console.log(`Üretilen/işlenen: ${r.generated} / ${r.processed} (spam/çift filtreleri sonrası işlenen)`);
  console.log(`İşlenen olay/sn : ${r.processedPerSec.toFixed(1)}  [${ok(r.pass.throughput)} ≥ ${(r.rate * 0.95).toFixed(0)}]`);
  console.log(
    `Tick süresi     : p50 ${r.tick.p50.toFixed(2)} ms, p95 ${r.tick.p95.toFixed(2)} ms, maks ${r.tick.max.toFixed(1)} ms  [${ok(r.pass.tick)} p95 < ${r.tick.budgetMs} ms]`,
  );
  console.log(`Snapshot+JSON   : p50 ${r.snapshot.p50.toFixed(2)} ms, p95 ${r.snapshot.p95.toFixed(2)} ms, ort. ${(r.snapshot.bytesAvg / 1024).toFixed(1)} KB`);
  console.log(
    `Heap            : ısınma sonrası ${mb(r.heap.baseline)} → son ${mb(r.heap.end)} (tepe ${mb(r.heap.peak)}), büyüme ${r.heap.growthPct.toFixed(1)}%  [${ok(r.pass.memory)} < %10]`,
  );
  console.log(`Oyuncu sayısı   : ${r.players}`);
  console.log(`SONUÇ           : ${r.pass.all ? 'GEÇTİ' : 'KALDI'}`);
}

const isMain = process.argv[1] && /mock-storm\.ts$/.test(process.argv[1].replaceAll('\\', '/'));
if (isMain) {
  const a = parseArgs(process.argv.slice(2));
  if (a.url) {
    await runRemote(a);
  } else {
    console.log(`mock-storm: ${a.rate} olay/sn × ${a.duration} sn, ${a.users} kullanıcı havuzu, SQLite ${a.db ? 'bellek içi' : 'kapalı'}`);
    const r = await runInProcess(a);
    printResult(r);
    process.exitCode = r.pass.all ? 0 : 1;
  }
}
