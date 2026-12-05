/**
 * Watchdog: oyun sunucusunu ayakta tutar.
 *  - Sunucu çökerse/kapanırsa üstel beklemeyle yeniden başlatır (1 sn → 2 → 4 … en fazla 60 sn).
 *  - En az `stableMs` (varsayılan 2 dk) sorunsuz çalışırsa bekleme sıfırlanır.
 *  - /health yanıt vermezse (3 kez üst üste) süreci sonlandırıp yeniden başlatır (donma koruması).
 *  - Çıktılar data/logs/server-YYYY-MM-DD.log, kendi kaydı data/logs/watchdog-YYYY-MM-DD.log.
 *
 * Kullanım:
 *   npm run watchdog                # canlı mod (önce web paketini derler)
 *   npm run watchdog -- --mock      # mock modu
 *   npm run watchdog -- --no-build  # derlemeyi atla
 * Ctrl+C: sunucuyu düzgünce kapatır ve çıkar.
 *
 * NOT: Watchdog yayını AÇMAZ; sadece oyun sunucusunu (overlay/panel) çalışır tutar. Canlıya çıkmak yayıncının işidir.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROJECT_ROOT } from '../src/config/loadConfig.js';

export interface BackoffOptions {
  initialMs: number;
  maxMs: number;
  factor: number;
  /** bu kadar sorunsuz çalışan süreçten sonra bekleme sıfırlanır */
  stableMs: number;
}

export const DEFAULT_BACKOFF: BackoffOptions = { initialMs: 1000, maxMs: 60_000, factor: 2, stableMs: 120_000 };

/** Üstel bekleme durumu (saf, test edilebilir). */
export class Backoff {
  private attempt = 0;
  constructor(private readonly o: BackoffOptions = DEFAULT_BACKOFF) {}

  /** Süreç `uptimeMs` çalıştıktan sonra kapandı → sonraki başlatmadan önce beklenecek süre */
  next(uptimeMs: number): number {
    if (uptimeMs >= this.o.stableMs) this.attempt = 0;
    const d = Math.min(this.o.maxMs, Math.round(this.o.initialMs * this.o.factor ** this.attempt));
    this.attempt++;
    return d;
  }

  get attempts(): number {
    return this.attempt;
  }

  reset(): void {
    this.attempt = 0;
  }
}

export interface WatchdogArgs {
  mock: boolean;
  build: boolean;
  port: number | null;
  healthEveryMs: number;
  healthFailLimit: number;
}

export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): WatchdogArgs {
  const get = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const port = Number(get('--port') ?? env.HALAY_PORT ?? NaN);
  return {
    mock: argv.includes('--mock'),
    build: !argv.includes('--no-build'),
    port: Number.isFinite(port) && port > 0 ? port : null,
    healthEveryMs: Math.max(2000, Number(get('--health-every') ?? 15) * 1000),
    healthFailLimit: Math.max(1, Number(get('--health-fails') ?? 3)),
  };
}

const day = () => new Date().toISOString().slice(0, 10);
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

class DailyLog {
  private stream: WriteStream | null = null;
  private date = '';
  constructor(
    private dir: string,
    private prefix: string,
  ) {}
  write(s: string): void {
    const d = day();
    if (d !== this.date) {
      this.stream?.end();
      mkdirSync(this.dir, { recursive: true });
      this.stream = createWriteStream(join(this.dir, `${this.prefix}-${d}.log`), { flags: 'a' });
      this.date = d;
    }
    this.stream?.write(s);
  }
  close(): void {
    this.stream?.end();
  }
}

async function readPort(): Promise<number> {
  try {
    const { loadConfig } = await import('../src/config/loadConfig.js');
    return loadConfig().app.port;
  } catch {
    return 3000;
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const logsDir = join(PROJECT_ROOT, 'data', 'logs');
  const wlog = new DailyLog(logsDir, 'watchdog');
  const slog = new DailyLog(logsDir, 'server');
  const say = (msg: string) => {
    const line = `[${stamp()}] ${msg}\n`;
    process.stdout.write(`[watchdog] ${msg}\n`);
    wlog.write(line);
  };

  if (args.build) {
    say('Web paketi derleniyor…');
    const r = spawnSync(process.execPath, ['--import', 'tsx', join(PROJECT_ROOT, 'tools', 'build-web.ts')], { cwd: PROJECT_ROOT, stdio: 'inherit' });
    if (r.status !== 0) say('UYARI: web derlemesi başarısız; önceki paketle devam ediliyor');
  }

  const port = args.port ?? (await readPort());
  const backoff = new Backoff();
  let child: ChildProcess | null = null;
  let startedAt = 0;
  let stopping = false;
  let healthFails = 0;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;

  const start = () => {
    restartTimer = null;
    if (stopping) return;
    const serverArgs = ['--import', 'tsx', join(PROJECT_ROOT, 'src', 'server.ts'), ...(args.mock ? ['--mock'] : [])];
    const env = { ...process.env, ...(args.port ? { HALAY_PORT: String(args.port) } : {}) };
    child = spawn(process.execPath, serverArgs, { cwd: PROJECT_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    startedAt = Date.now();
    healthFails = 0;
    say(`Sunucu başlatıldı (pid ${child.pid}${args.mock ? ', mock' : ''})`);
    child.stdout?.on('data', (d: Buffer) => {
      process.stdout.write(d);
      slog.write(d.toString());
    });
    child.stderr?.on('data', (d: Buffer) => {
      process.stderr.write(d);
      slog.write(d.toString());
    });
    child.once('exit', (code, signal) => {
      child = null;
      const up = Date.now() - startedAt;
      if (stopping) return;
      const wait = backoff.next(up);
      say(
        `Sunucu kapandı (kod ${code ?? '-'}${signal ? `, sinyal ${signal}` : ''}, ${Math.round(up / 1000)} sn çalıştı) → ${Math.round(wait / 1000)} sn sonra yeniden başlatılacak (deneme ${backoff.attempts})`,
      );
      restartTimer = setTimeout(start, wait);
    });
  };

  const health = setInterval(async () => {
    if (!child || Date.now() - startedAt < 20_000) return; // açılış payı
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(5000) });
      healthFails = r.ok ? 0 : healthFails + 1;
    } catch {
      healthFails++;
    }
    if (healthFails >= args.healthFailLimit && child) {
      say(`/health ${healthFails} kez yanıt vermedi — sunucu yeniden başlatılıyor`);
      healthFails = 0;
      child.kill();
      const c = child;
      setTimeout(() => c.exitCode === null && c.kill('SIGKILL'), 8000).unref();
    }
  }, args.healthEveryMs);

  const shutdown = (sig: string) => {
    if (stopping) return;
    stopping = true;
    say(`${sig} alındı, sunucu kapatılıyor…`);
    clearInterval(health);
    if (restartTimer) clearTimeout(restartTimer);
    const c = child;
    const done = () => {
      wlog.close();
      slog.close();
      process.exit(0);
    };
    if (!c) return done();
    c.once('exit', done);
    c.kill();
    setTimeout(() => {
      c.kill('SIGKILL');
      done();
    }, 8000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGBREAK', () => shutdown('SIGBREAK'));

  say(`Watchdog çalışıyor — port ${port}, kayıtlar: data/logs/`);
  start();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[watchdog] başlatılamadı: ${(err as Error).stack ?? err}`);
    process.exit(1);
  });
}
