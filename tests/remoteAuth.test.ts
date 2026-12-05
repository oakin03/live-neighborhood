import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COOKIE_NAME, RemoteGuard, hostOnly, isLoopbackIp, originMatches, parseCookies, stripTokenParam, tokenEquals } from '../src/remote/Auth.js';
import { ensureToken, parseRemoteBlocks, RemoteConfigError } from '../src/remote/config.js';

const TOKEN = 'abcdefghijklmnop-qrstuv';
const lan = { ip: '192.168.1.40', host: '192.168.1.10:3000' };

describe('RemoteGuard (token denetimi)', () => {
  const guard = () => new RemoteGuard({ enforce: true, token: TOKEN, trustLocalhost: true });

  it('LAN isteği token olmadan reddedilir; /health açık', () => {
    expect(guard().check({ ...lan, url: '/panel/m' })).toMatchObject({ ok: false, status: 401 });
    expect(guard().check({ ...lan, url: '/api/state' })).toMatchObject({ ok: false, status: 401 });
    expect(guard().check({ ...lan, url: '/health' })).toMatchObject({ ok: true, via: 'public' });
  });

  it('?token= doğruysa geçer, çerez kurulur ve sayfa isteğinde adres temizlenir', () => {
    const r = guard().check({ ...lan, url: `/panel/m?token=${TOKEN}` });
    expect(r).toMatchObject({ ok: true, via: 'token', setCookie: true, stripQuery: true });
    expect(guard().cookieHeader(30)).toContain(`${COOKIE_NAME}=`);
    expect(guard().cookieHeader(30)).toContain('HttpOnly');
    expect(stripTokenParam(`/panel/m?token=${TOKEN}&x=1`)).toBe('/panel/m?x=1');
  });

  it('çerez ve X-Halay-Token başlığı ile geçer; yanlış token reddedilir', () => {
    expect(guard().check({ ...lan, url: '/api/host', cookie: `a=1; ${COOKIE_NAME}=${encodeURIComponent(TOKEN)}` })).toMatchObject({ ok: true, via: 'cookie' });
    expect(guard().check({ ...lan, url: '/api/host', headerToken: TOKEN })).toMatchObject({ ok: true, via: 'token' });
    expect(guard().check({ ...lan, url: '/api/host', cookie: `${COOKIE_NAME}=yanlis` })).toMatchObject({ ok: false, status: 401 });
    expect(guard().check({ ...lan, url: '/panel?token=yanlis' })).toMatchObject({ ok: false, status: 401 });
  });

  it('yerel istek token istemez — ama Host başlığı localhost olmalı (DNS rebinding)', () => {
    expect(guard().check({ ip: '127.0.0.1', host: 'localhost:3000', url: '/panel' })).toMatchObject({ ok: true, via: 'local' });
    expect(guard().check({ ip: '::ffff:127.0.0.1', host: '127.0.0.1:3000', url: '/overlay' })).toMatchObject({ ok: true, via: 'local' });
    expect(guard().check({ ip: '127.0.0.1', host: 'evil.example:3000', url: '/panel' })).toMatchObject({ ok: false, status: 401 });
    const strict = new RemoteGuard({ enforce: true, token: TOKEN, trustLocalhost: false });
    expect(strict.check({ ip: '127.0.0.1', host: 'localhost:3000', url: '/panel' })).toMatchObject({ ok: false, status: 401 });
  });

  it('başka siteden gelen POST / WebSocket reddedilir (Origin)', () => {
    const g = guard();
    expect(g.check({ ip: '127.0.0.1', host: 'localhost:3000', url: '/api/host', method: 'POST', origin: 'https://kotu.site' })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(g.check({ ip: '127.0.0.1', host: 'localhost:3000', url: '/ws', method: 'UPGRADE', origin: 'http://localhost:3000' })).toMatchObject({ ok: true });
    expect(g.check({ ip: '127.0.0.1', host: 'localhost:3000', url: '/ws', method: 'UPGRADE' })).toMatchObject({ ok: true });
    // guard kapalıyken de Origin denetimi geçerli
    const open = new RemoteGuard({ enforce: false, token: '', trustLocalhost: true });
    expect(open.check({ ip: '127.0.0.1', host: 'localhost:3000', url: '/ws', method: 'UPGRADE', origin: 'https://kotu.site' })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(open.check({ ip: '127.0.0.1', host: 'localhost:3000', url: '/panel' })).toMatchObject({ ok: true, via: 'open' });
  });

  it('çok sayıda hatalı denemede IP kilitlenir, süre dolunca açılır', () => {
    let now = 0;
    const g = new RemoteGuard({ enforce: true, token: TOKEN, trustLocalhost: true, maxFailures: 3, lockMs: 60_000, clock: () => now });
    for (let i = 0; i < 3; i++) g.check({ ...lan, url: '/panel?token=x' });
    expect(g.check({ ...lan, url: `/panel?token=${TOKEN}` })).toMatchObject({ ok: false, status: 429 });
    expect(g.check({ ip: '192.168.1.41', host: lan.host, url: `/panel?token=${TOKEN}` })).toMatchObject({ ok: true });
    now = 61_000;
    expect(g.check({ ...lan, url: `/panel?token=${TOKEN}` })).toMatchObject({ ok: true });
  });

  it('yardımcılar', () => {
    expect(tokenEquals('a', 'a')).toBe(true);
    expect(tokenEquals('a', 'b')).toBe(false);
    expect(tokenEquals('', '')).toBe(false);
    expect(isLoopbackIp('::1')).toBe(true);
    expect(isLoopbackIp('10.0.0.2')).toBe(false);
    expect(hostOnly('[::1]:3000')).toBe('[::1]');
    expect(hostOnly('LocalHost:3000')).toBe('localhost');
    expect(parseCookies('a=1; b=%C3%A7')).toEqual({ a: '1', b: 'ç' });
    expect(originMatches(undefined, 'x')).toBe(true);
    expect(originMatches('null', 'x')).toBe(false);
  });
});

describe('remote/obs ayarları', () => {
  it('bloklar yoksa güvenli varsayılan: kapalı', () => {
    const { remote, obs } = parseRemoteBlocks({});
    expect(remote.enabled).toBe(false);
    expect(obs.enabled).toBe(false);
    expect(obs.autoStart).toBe(false);
  });
  it('kısa token ve hatalı OBS adresi reddedilir', () => {
    expect(() => parseRemoteBlocks({ remote: { enabled: true, token: 'kisa' } })).toThrow(RemoteConfigError);
    expect(() => parseRemoteBlocks({ obs: { enabled: true, url: 'http://x' } })).toThrow(/ws:\/\//);
    expect(() => parseRemoteBlocks({ remote: { enabled: 'evet' } })).toThrow(/true\/false/);
  });
  it('depodaki app.json geçerli ve uzaktan erişim varsayılan kapalı', async () => {
    const app = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'config', 'app.json'), 'utf8'));
    const { remote, obs } = parseRemoteBlocks(app);
    expect(remote.enabled).toBe(false);
    expect(obs.autoStart).toBe(false);
  });
  it('token boşsa üretilir ve dosyada saklanır (yeniden başlatmada aynı)', () => {
    const d = mkdtempSync(join(tmpdir(), 'halay-tok-'));
    try {
      const f = join(d, 'sub', 'remote-token.txt');
      const a = ensureToken('', f);
      expect(a.generated).toBe(true);
      expect(a.token.length).toBeGreaterThanOrEqual(16);
      expect(ensureToken('', f)).toEqual({ token: a.token, generated: false });
      expect(ensureToken('x'.repeat(20), f).token).toBe('x'.repeat(20));
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
