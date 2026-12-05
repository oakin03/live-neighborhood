import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { PROJECT_ROOT } from '../../src/config/loadConfig.js';

/** Entegrasyon testleri için: gerçek sunucuyu mock modunda, rastgele portta, bellek içi SQLite ile başlatır. */
export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      s.close(() => resolve(typeof addr === 'object' && addr ? addr.port : 0));
    });
  });
}

export async function startServer(): Promise<{ proc: ChildProcess; base: string; logs: string[] }> {
  const port = await freePort();
  const logs: string[] = [];
  const proc = spawn(process.execPath, ['--import', 'tsx', join(PROJECT_ROOT, 'src', 'server.ts'), '--mock'], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, HALAY_PORT: String(port), HALAY_DB_FILE: ':memory:' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout?.on('data', (d) => logs.push(String(d)));
  proc.stderr?.on('data', (d) => logs.push(String(d)));
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (proc.exitCode !== null) throw new Error(`sunucu kapandı:\n${logs.join('')}`);
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) break;
    } catch {
      /* henüz açılmadı */
    }
    if (Date.now() > deadline) throw new Error(`sunucu açılmadı:\n${logs.join('')}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  return { proc, base, logs };
}

export async function stopServer(proc: ChildProcess | undefined): Promise<void> {
  if (!proc || proc.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    proc.once('exit', () => resolve());
    proc.kill(); // Windows'ta SIGTERM = sonlandır
    setTimeout(() => {
      proc.kill('SIGKILL');
      resolve();
    }, 5000);
  });
}
