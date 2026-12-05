import { type ChildProcess, spawn } from 'node:child_process';
import { request } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { PROJECT_ROOT } from '../../src/config/loadConfig.js';
import { freePort, stopServer } from './serverHarness.js';

/**
 * Uzaktan erişim (token) uçtan uca: HALAY_REMOTE=local → sunucu 127.0.0.1'de dinler ama token zorunludur.
 * LAN'dan geliyormuş gibi davranmak için Host başlığı yerel olmayan bir adres verilir (yerel muafiyet Host'a da bakar).
 */

const TOKEN = 'entegrasyon-test-anahtari-123';
let proc: ChildProcess | undefined;
let port = 0;

function get(
  path: string,
  headers: Record<string, string> = {},
  method = 'GET',
  body?: string,
): Promise<{ status: number; headers: Record<string, unknown>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: b }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

const LAN = { host: '192.168.1.10:3000' };

describe('uzaktan erişim (token) entegrasyonu', () => {
  beforeAll(async () => {
    port = await freePort();
    const logs: string[] = [];
    proc = spawn(process.execPath, ['--import', 'tsx', join(PROJECT_ROOT, 'src', 'server.ts'), '--mock'], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, HALAY_PORT: String(port), HALAY_DB_FILE: ':memory:', HALAY_REMOTE: 'local', HALAY_REMOTE_TOKEN: TOKEN },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc.stdout?.on('data', (d) => logs.push(String(d)));
    proc.stderr?.on('data', (d) => logs.push(String(d)));
    const deadline = Date.now() + 30_000;
    for (;;) {
      if (proc.exitCode !== null) throw new Error(`sunucu kapandı:\n${logs.join('')}`);
      try {
        if ((await get('/health')).status === 200) break;
      } catch {
        /* açılıyor */
      }
      if (Date.now() > deadline) throw new Error(`sunucu açılmadı:\n${logs.join('')}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  });
  afterAll(() => stopServer(proc));

  it('LAN: token yoksa panel, API ve overlay kapalı; /health açık', async () => {
    expect((await get('/panel', { ...LAN, accept: 'text/html' })).status).toBe(401);
    expect((await get('/api/state', LAN)).status).toBe(401);
    expect((await get('/overlay', LAN)).status).toBe(401);
    expect((await get('/web/panel/dist/panel.js', LAN)).status).toBe(401);
    expect((await get('/health', LAN)).status).toBe(200);
  });

  it('LAN: ?token= ile çerez alınır, adres temizlenir; çerezle API açılır', async () => {
    const r = await get(`/panel/m?token=${TOKEN}`, LAN);
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe('/panel/m');
    const cookie = String((r.headers['set-cookie'] as string[])[0]).split(';')[0]!;
    expect((await get('/panel/m', { ...LAN, cookie })).status).toBe(200);
    const host = await get('/api/host', { ...LAN, cookie });
    expect(host.status).toBe(200);
    expect(JSON.parse(host.body).quickMessages.length).toBeGreaterThan(0);
    expect((await get('/api/state', { ...LAN, cookie: 'halay_remote=yanlis' })).status).toBe(401);
  });

  it('bu bilgisayardan (localhost) token gerekmez; /api/remote QR adresini verir', async () => {
    expect((await get('/panel', { host: `localhost:${port}` })).status).toBe(200);
    const info = JSON.parse((await get('/api/remote', { host: `127.0.0.1:${port}` })).body);
    expect(info.enforced).toBe(true);
    expect(info.urls[0].mobile).toContain(`token=${TOKEN}`);
  });

  it('POST /api/host: JSON şart, başka site Origin reddedilir, oturum açılır', async () => {
    const h = { host: `localhost:${port}`, 'content-type': 'application/json' };
    expect((await get('/api/host', { ...h, origin: 'https://kotu.site' }, 'POST', '{"action":"session.start"}')).status).toBe(403);
    expect((await get('/api/host', { host: h.host, 'content-type': 'text/plain' }, 'POST', '{"action":"session.start"}')).status).toBe(415);
    const ok = await get('/api/host', h, 'POST', '{"action":"session.start"}');
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body).state.session.active).toBe(true);
    const ann = await get('/api/host', h, 'POST', JSON.stringify({ action: 'announce', text: '👋 Merhaba' }));
    expect(JSON.parse(ann.body).ok).toBe(true);
  });

  it('WebSocket: LAN token olmadan reddedilir, token ile bağlanır', async () => {
    const tryWs = (path: string, headers: Record<string, string>) =>
      new Promise<boolean>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers });
        ws.once('open', () => {
          ws.close();
          resolve(true);
        });
        ws.once('error', () => resolve(false));
      });
    expect(await tryWs('/ws?role=panel', LAN)).toBe(false);
    expect(await tryWs(`/ws?role=panel&token=${TOKEN}`, LAN)).toBe(true);
    expect(await tryWs('/ws?role=panel', { ...LAN, cookie: `halay_remote=${TOKEN}` })).toBe(true);
    expect(await tryWs('/ws?role=overlay', { host: `localhost:${port}`, origin: 'https://kotu.site' })).toBe(false);
  });
});
