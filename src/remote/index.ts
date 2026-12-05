import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AllConfig } from '../config/types.js';
import type { Logger } from '../util/log.js';
import { RemoteGuard, stripTokenParam, type AuthDecision } from './Auth.js';
import { ensureToken, isLoopbackHost, parseRemoteBlocks, type ObsConfig, type RemoteConfig } from './config.js';
import { HostSession, type NoticeKind, type SessionRecord } from './HostSession.js';
import { ObsController } from './Obs.js';
import { loadSchedule, type ScheduleConfig } from './Schedule.js';

/**
 * Uzaktan panel (telefon), yayıncı oturumu/hatırlatmalar ve OBS denetimini sunucuya bağlar.
 * server.ts'ten tek çağrı: `const remote = setupRemote(...)` (Fastify oluşturulur oluşturulmaz, rotalardan önce).
 */

export interface RemoteDeps {
  app: FastifyInstance;
  cfg: AllConfig;
  log: Logger;
  root: string;
  /** Panel komutu çalıştırır (GameCore.command) */
  command: (cmd: string, args: Record<string, unknown>) => boolean;
  clock?: () => number;
}

export interface RemoteHandle {
  listenHost: string;
  enforced: boolean;
  remote: RemoteConfig;
  obsConfig: ObsConfig;
  schedule: ScheduleConfig;
  /** WebSocket yükseltmesine izin var mı */
  allowUpgrade(req: IncomingMessage): AuthDecision;
  /** Panelden yayıncı işlemi geldi */
  touch(): void;
  lanUrls(): { ip: string; mobile: string; panel: string }[];
  /** OBS denetleyicisi (klipler: Replay Buffer) */
  obs: ObsController;
  start(): void;
  stop(): Promise<void>;
}

/** Yerel ağ IPv4 adresleri (özel aralıklar önce) */
export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(a.address);
  }
  const score = (ip: string) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  return out.sort((a, b) => score(a) - score(b));
}

const DENY_HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Erişim anahtarı gerekli</title><body style="font:16px system-ui;background:#0b0c10;color:#eceef3;padding:24px">
<h1 style="font-size:20px">🔒 Erişim anahtarı gerekli</h1>
<p>Bu paneli telefondan açmak için bilgisayardaki panelde <b>“Telefondan yönet”</b> kartındaki QR kodu tarayın.</p></body>`;

export function setupRemote(d: RemoteDeps): RemoteHandle {
  const { app, cfg, log } = d;
  const clock = d.clock ?? Date.now;
  const { remote, obs: obsConfig } = parseRemoteBlocks(cfg.app);
  // Test/çoklu örnek ezmesi: HALAY_REMOTE=local (token zorunlu, sadece 127.0.0.1) | lan | off
  const envRemote = process.env.HALAY_REMOTE;
  if (envRemote === 'local' || envRemote === 'lan') Object.assign(remote, { enabled: true, bindLan: envRemote === 'lan' });
  else if (envRemote === 'off') remote.enabled = false;
  const { cfg: schedule, sessions } = loadSchedule(join(d.root, 'config', 'schedule.json'));

  const listenHost = remote.enabled && remote.bindLan ? '0.0.0.0' : cfg.app.host;
  // Sunucu dışarıya açıksa token HER ZAMAN zorunlu (uzaktan erişim kapalı olsa bile)
  const enforced = remote.enabled || !isLoopbackHost(listenHost);
  const tok = enforced ? ensureToken(remote.token, join(d.root, 'data', 'remote-token.txt')) : { token: '', generated: false };
  if (tok.generated) log.info('Uzaktan erişim anahtarı üretildi: data/remote-token.txt (paneldeki QR ile kullanılır)');
  const guard = new RemoteGuard({ enforce: enforced, token: tok.token, trustLocalhost: remote.trustLocalhost });

  const logsDir = join(d.root, 'data', 'logs');
  const sessionsFile = join(logsDir, 'sessions.jsonl');
  const onEnd = (r: SessionRecord) => {
    try {
      mkdirSync(logsDir, { recursive: true });
      appendFileSync(sessionsFile, `${JSON.stringify(r)}\n`);
    } catch (err) {
      log.warn(`Oturum kaydı yazılamadı: ${(err as Error).message}`);
    }
    log.info(`Yayın oturumu bitti (${Math.round((r.endedAt - r.startedAt) / 60_000)} dk, ${r.endReason})`);
  };
  const host = new HostSession(schedule.host, sessions, schedule.timezone, obsConfig, onEnd);
  const obs = new ObsController(obsConfig, log.child('obs'));

  const history = (n = 10): SessionRecord[] => {
    if (!existsSync(sessionsFile)) return [];
    try {
      return readFileSync(sessionsFile, 'utf8')
        .trim()
        .split('\n')
        .slice(-n)
        .filter(Boolean)
        .map((l) => JSON.parse(l) as SessionRecord)
        .reverse();
    } catch {
      return [];
    }
  };

  const decide = (req: IncomingMessage, method?: string): AuthDecision =>
    guard.check({
      ip: req.socket.remoteAddress,
      url: req.url ?? '/',
      host: req.headers.host,
      origin: req.headers.origin,
      cookie: req.headers.cookie,
      headerToken: typeof req.headers['x-halay-token'] === 'string' ? req.headers['x-halay-token'] : undefined,
      method: method ?? req.method,
    });

  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    const r = decide(req.raw);
    if (!r.ok) {
      const wantsHtml = req.method === 'GET' && String(req.headers.accept ?? '').includes('text/html');
      if (r.status === 401 && wantsHtml) return reply.code(401).type('text/html; charset=utf-8').send(DENY_HTML);
      return reply.code(r.status).send({ error: r.reason });
    }
    if (r.setCookie) reply.header('set-cookie', guard.cookieHeader(remote.cookieDays));
    // Token'ı adres çubuğundan temizle (sayfa istekleri için)
    if (r.stripQuery && !req.url.startsWith('/api/') && !req.url.startsWith('/web/') && !req.url.startsWith('/assets/'))
      return reply.redirect(stripTokenParam(req.url), 302);
  });

  const lanUrls = () => {
    const port = cfg.app.port;
    if (!enforced) return [];
    const q = `token=${encodeURIComponent(tok.token)}`;
    const ips = listenHost === '0.0.0.0' ? lanAddresses() : [listenHost];
    return ips.map((ip) => ({ ip, mobile: `http://${ip}:${port}/panel/m?${q}`, panel: `http://${ip}:${port}/panel?${q}` }));
  };

  app.get('/panel/m', (_req, reply) => reply.sendFile('panel/mobile.html'));

  app.get('/api/remote', () => ({
    enabled: remote.enabled,
    enforced,
    lan: listenHost === '0.0.0.0',
    urls: lanUrls(),
    hint: remote.enabled
      ? 'Telefon bilgisayarla aynı Wi-Fi ağında olmalı. QR kodu kimseyle paylaşmayın; paylaştıysanız data/remote-token.txt dosyasını silip sunucuyu yeniden başlatın.'
      : 'Telefondan yönetmek için config/app.json → remote.enabled = true yapın ve sunucuyu yeniden başlatın.',
  }));

  const hostView = () => ({
    session: host.view(clock()),
    obs: {
      ...obs.status,
      autoStart: obsConfig.enabled && obsConfig.autoStart,
      autoStopAtEnd: obsConfig.autoStopAtEnd,
      unattendedStopMinutes: obsConfig.unattendedStopMinutes,
    },
    quickMessages: schedule.host.quickMessages,
    timezone: schedule.timezone,
    sessions: schedule.sessions,
    history: history(),
  });
  app.get('/api/host', () => hostView());

  app.post('/api/host', async (req, reply) => {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return reply.code(415).send({ error: 'application/json gerekli' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const now = clock();
    let res: { ok: boolean; error?: string } = { ok: true };
    switch (b.action) {
      case 'session.start':
        host.start(now, 'host');
        log.info('Yayıncı oturumu başlattı');
        break;
      case 'session.end':
        host.end(now, 'yayıncı bitirdi');
        break;
      case 'ack':
        host.ack(now, (typeof b.kind === 'string' ? b.kind : 'reminder') as NoticeKind);
        break;
      case 'touch':
        host.touch(now);
        break;
      case 'announce': {
        const text = String(b.text ?? '')
          .trim()
          .slice(0, 120);
        if (!text) return reply.code(400).send({ error: 'metin boş' });
        host.touch(now);
        res = { ok: d.command('announce', { text }) };
        break;
      }
      case 'obs.start':
        host.touch(now);
        res = await obs.startStream();
        if (res.ok) host.start(now, 'host');
        break;
      case 'obs.stop':
        host.touch(now);
        res = await obs.stopStream();
        if (res.ok) host.end(now, 'yayıncı OBS yayınını durdurdu');
        break;
      case 'obs.scene':
        host.touch(now);
        res = await obs.setScene(String(b.name ?? ''));
        break;
      default:
        return reply.code(400).send({ error: 'bilinmeyen işlem' });
    }
    if (!res.ok) return reply.code(409).send({ ...res, state: hostView() });
    return { ok: true, state: hostView() };
  });

  let tick: ReturnType<typeof setInterval> | null = null;
  return {
    listenHost,
    enforced,
    remote,
    obsConfig,
    schedule,
    allowUpgrade: (req) => decide(req, 'UPGRADE'),
    touch: () => host.touch(clock()),
    lanUrls,
    obs,
    start() {
      obs.start();
      tick = setInterval(() => {
        const acts = host.tick(clock(), obs.status.connected ? obs.status.streaming : null);
        for (const a of acts) {
          log.warn(`OBS ${a.type === 'obs.start' ? 'yayını BAŞLATILIYOR' : 'yayını DURDURULUYOR'}: ${a.reason}`);
          void (a.type === 'obs.start' ? obs.startStream() : obs.stopStream()).then((r) => {
            if (!r.ok) log.warn(`OBS işlemi başarısız: ${r.error}`);
          });
        }
      }, 5000);
      tick.unref?.();
      if (enforced) {
        for (const u of lanUrls()) log.info(`Telefon paneli: http://${u.ip}:${cfg.app.port}/panel/m  (anahtar için bilgisayardaki paneldeki QR'ı okutun)`);
      }
    },
    async stop() {
      if (tick) clearInterval(tick);
      host.end(clock(), 'sunucu kapandı');
      await obs.stop();
    },
  };
}
