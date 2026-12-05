import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { WebSocketServer, type WebSocket } from 'ws';
import { loadConfig, configWarnings, PROJECT_ROOT, ConfigError } from './config/loadConfig.js';
import { createLogger, setLogLevel } from './util/log.js';
import { Persistence } from './core/Persistence.js';
import { StatsService, conceptInfoResolver, registerStatsRoutes } from './core/stats/api.js';
import { revenueRates } from './core/stats/revenue.js';
import { discoverConcepts } from './concepts/registry.js';
import { GameCore } from './core/GameCore.js';
import { MockAdapter } from './adapters/MockAdapter.js';
import { TikTokAdapter } from './adapters/TikTokAdapter.js';
import { YouTubeAdapter } from './adapters/YouTubeAdapter.js';
import type { Adapter, AdapterSink } from './adapters/Adapter.js';
import type { ClientMsg, HelloMsg, ServerMsg } from './shared/protocol.js';
import type { Tier } from './types.js';
import { setupRemote } from './remote/index.js';
import { RemoteConfigError } from './remote/config.js';
import { setupClips } from './clips/index.js';
import { ClipsConfigError } from './config/clips.js';

/**
 * Tek süreç: adaptörler + EventBus + GameCore + web sunucusu (overlay, panel, WebSocket).
 *   npm run dev    → mock modu
 *   npm run start  → config/app.json → platforms
 */

const log = createLogger('sunucu');

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const forceMock = argv.includes('--mock') || process.env.HALAY_MOCK === '1';
  // .env (varsa) — gizli bilgiler buradan okunur; dosya git'e girmez
  const envFile = join(PROJECT_ROOT, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  let cfg: ReturnType<typeof loadConfig>;
  try {
    cfg = loadConfig(forceMock ? { overrides: { mock: true } } : {});
  } catch (err) {
    if (err instanceof ConfigError) {
      log.error(err.message);
      process.exit(1);
    }
    throw err;
  }
  // Test / çoklu örnek için ortam ezmeleri (config dosyalarına dokunmadan)
  if (process.env.HALAY_PORT) cfg.app.port = Number(process.env.HALAY_PORT);
  if (process.env.HALAY_DB_FILE) cfg.app.persistence.dbFile = process.env.HALAY_DB_FILE;
  setLogLevel(cfg.app.logLevel);
  for (const w of configWarnings(cfg)) log.warn(w);

  const dbFile =
    cfg.app.persistence.dbFile === ':memory:' || isAbsolute(cfg.app.persistence.dbFile)
      ? cfg.app.persistence.dbFile
      : join(PROJECT_ROOT, cfg.app.persistence.dbFile);
  let persistence: Persistence | null = null;
  try {
    persistence = await Persistence.open(dbFile, cfg.app.persistence.driver, log);
    log.info(`SQLite: ${dbFile} (${persistence.driver})`);
  } catch (err) {
    log.error(`SQLite açılamadı, kalıcılık kapalı: ${(err as Error).message}`);
  }

  const concepts = await discoverConcepts(join(PROJECT_ROOT, 'src', 'concepts'), log.child('konsept'));
  log.info(`Yüklü konseptler: ${[...concepts.keys()].join(', ') || '(yok)'} — açık: ${cfg.concepts.enabled.join(', ')}`);

  const core = new GameCore({ cfg, concepts, persistence, log: log.child('oyun') });
  const sink: AdapterSink = { event: (e) => core.bus.push(e), status: (s) => core.setAdapterStatus(s) };
  const baseUrl = `http://${cfg.app.host === '0.0.0.0' ? 'localhost' : cfg.app.host === '127.0.0.1' ? 'localhost' : cfg.app.host}:${cfg.app.port}`;

  const adapters: Adapter[] = [];
  const mockMode = cfg.app.mock.enabled;
  const mock = new MockAdapter(cfg.app.mock, cfg.economy.giftTiers, sink, () => core.concepts.active?.joinKeywords[0] ?? 'katıl');
  let youtube: YouTubeAdapter | null = null;
  if (mockMode) {
    adapters.push(mock);
  } else {
    mock.auto = false; // canlıda sadece (izin verilirse) test butonları
    if (cfg.app.platforms.includes('tiktok')) {
      adapters.push(new TikTokAdapter(cfg.app.tiktok, cfg.app.tiktokUsername, cfg.economy.giftTiers, sink, log.child('tiktok')));
    }
    if (cfg.app.platforms.includes('youtube')) {
      youtube = new YouTubeAdapter(cfg.app.youtube, baseUrl, cfg.economy, sink, log.child('youtube'));
      adapters.push(youtube);
    }
  }
  for (const a of adapters) sink.status(a.status());

  await core.init(mockMode ? 'mock' : cfg.app.platforms.join('+'));

  // ---------- web ----------
  const app = Fastify({ logger: false });
  // Uzaktan (telefon) panel: token denetimi + /panel/m + /api/remote + /api/host (rotalardan ÖNCE kurulmalı)
  let remote: ReturnType<typeof setupRemote>;
  try {
    remote = setupRemote({ app, cfg, log: log.child('uzaktan'), root: PROJECT_ROOT, command: (c, a) => core.command(c, a) });
  } catch (err) {
    if (err instanceof RemoteConfigError) {
      log.error(err.message);
      process.exit(1);
    }
    throw err;
  }
  // Otomatik klipler (config/clips.json): OBS Replay Buffer → ffmpeg → tiktok-growth-studio/inbox; rotalar token korumasının arkasında
  let clips: ReturnType<typeof setupClips> = null;
  try {
    clips = setupClips({
      app,
      root: PROJECT_ROOT,
      log: log.child('klip'),
      db: persistence,
      obs: remote.obsConfig.enabled ? remote.obs : null,
      corner: () => (core.concepts.active ? core.mahalle.cornerName(core.concepts.active.id) : ''),
      likeRate: () => core.likes.view(Date.now()).rate,
    });
  } catch (err) {
    if (err instanceof ClipsConfigError) {
      log.error(err.message);
      process.exit(1);
    }
    throw err;
  }
  if (clips) core.onEffect((e) => clips?.onEffect(e));
  await app.register(fastifyStatic, { root: join(PROJECT_ROOT, 'web'), prefix: '/web/' });
  await app.register(fastifyStatic, { root: join(PROJECT_ROOT, 'assets'), prefix: '/assets/', decorateReply: false });

  app.get('/', (_req, reply) => reply.redirect('/panel'));
  app.get('/overlay', (_req, reply) => {
    if (!existsSync(join(PROJECT_ROOT, 'web', 'overlay', 'dist', 'overlay.js')))
      return reply.code(503).type('text/plain; charset=utf-8').send('Overlay paketi yok. Önce: npm run build:web');
    return reply.sendFile('overlay/index.html');
  });
  app.get('/panel', (_req, reply) => reply.sendFile('panel/index.html'));
  // Komuta Merkezi: istatistik/analiz sayfası + /api/stats/*
  app.get('/merkez', (_req, reply) => reply.sendFile('panel/merkez.html'));
  registerStatsRoutes(
    app,
    persistence
      ? new StatsService({
          db: persistence,
          rates: () => revenueRates(cfg.economy),
          enabled: () => core.concepts.enabledIds(Date.now()),
          concept: conceptInfoResolver({
            displayName: (id) => core.concepts.displayName(id),
            cornerName: (id) => core.mahalle.cornerName(id),
            color: (id) => cfg.mahalle.corners[id]?.color,
          }),
        })
      : null,
  );
  app.get('/health', () => ({ ok: true }));
  app.get('/api/state', () => core.snapshot());
  app.get('/api/panel', () => core.panelState());
  app.get('/api/report', () => ({ concepts: persistence?.conceptReport() ?? [] }));
  app.get('/oauth/youtube/start', async (_req, reply) => {
    if (!youtube) return reply.code(400).type('text/plain; charset=utf-8').send('YouTube platformu açık değil (config/app.json → platforms).');
    return reply.redirect(await youtube.authUrl());
  });
  app.get(cfg.app.youtube.redirectPath, async (req, reply) => {
    const code = (req.query as Record<string, string>).code;
    if (!youtube || !code) return reply.code(400).send('Eksik kod');
    try {
      await youtube.handleCallback(code);
      return reply.type('text/html; charset=utf-8').send('<meta charset="utf-8"><p>YouTube bağlandı. Bu sekmeyi kapatabilirsiniz.</p>');
    } catch (err) {
      return reply
        .code(500)
        .type('text/plain; charset=utf-8')
        .send(`Yetkilendirme hatası: ${(err as Error).message}`);
    }
  });

  await app.listen({ host: remote.listenHost, port: cfg.app.port });

  // ---------- WebSocket ----------
  const wss = new WebSocketServer({ noServer: true });
  const overlays = new Set<WebSocket>();
  const panels = new Set<WebSocket>();
  app.server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/ws') return socket.destroy();
    const auth = remote.allowUpgrade(req);
    if (!auth.ok) {
      socket.write(`HTTP/1.1 ${auth.status} ${auth.status === 403 ? 'Forbidden' : 'Unauthorized'}\r\nConnection: close\r\n\r\n`);
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const role = url.searchParams.get('role') === 'panel' ? 'panel' : 'overlay';
      onClient(ws, role);
    });
  });

  const send = (ws: WebSocket, msg: ServerMsg) => {
    if (ws.readyState === ws.OPEN && ws.bufferedAmount < 2_000_000) ws.send(JSON.stringify(msg));
  };
  const hello = (): HelloMsg => ({
    t: 'hello',
    render: {
      width: cfg.app.render.width,
      height: cfg.app.render.height,
      fps: cfg.app.render.fps,
      maxVisibleCharacters: cfg.app.render.maxVisibleCharacters,
      particleBudget: cfg.app.render.particleBudget,
      fontFamily: cfg.app.render.fontFamily,
      nickFontSize: cfg.app.render.nickFontSize,
      announceSeconds: cfg.app.render.announceSeconds,
    },
    concepts: core.concepts.enabledIds(Date.now()).map((id) => ({ id, name: core.concepts.displayName(id) })),
    texts: cfg.texts,
    quality: core.quality,
  });

  const mockAllowed = () => mockMode || (cfg.app.panel.allowMockWhenLive && true);

  function onClient(ws: WebSocket, role: 'overlay' | 'panel'): void {
    (role === 'panel' ? panels : overlays).add(ws);
    send(ws, hello());
    send(ws, { t: 'state', s: core.snapshot() });
    if (role === 'panel') send(ws, { t: 'panel', p: { ...core.panelState(), mockAllowed: mockAllowed(), mockAuto: mock.auto } });
    ws.on('close', () => {
      overlays.delete(ws);
      panels.delete(ws);
    });
    ws.on('message', (data) => {
      let msg: ClientMsg;
      try {
        msg = JSON.parse(String(data)) as ClientMsg;
      } catch {
        return;
      }
      if (msg.t === 'fps' && role === 'overlay') {
        core.overlay = { fps: Math.round(msg.fps * 10) / 10, mem: Math.round(msg.mem ?? 0), at: Date.now() };
      } else if (msg.t === 'cmd' && role === 'panel') {
        handleCommand(msg.cmd, msg.args ?? {});
      }
    });
  }

  function handleCommand(cmd: string, args: Record<string, unknown>): void {
    remote.touch(); // yayıncı panelde (hatırlatma/gözetimsiz yayın emniyeti için)
    if (cmd.startsWith('mock.')) {
      if (!mockAllowed()) {
        log.warn(`Mock komutu reddedildi (canlı mod): ${cmd}`);
        return;
      }
      const n = Math.max(1, Math.min(5000, Number(args.n ?? 1)));
      switch (cmd) {
        case 'mock.join':
          mock.joinMany(n);
          return;
        case 'mock.likes':
          mock.like(n, true);
          return;
        case 'mock.gift':
          mock.gift(Math.max(1, Math.min(5, Number(args.tier ?? 1))) as Tier, Math.max(1, Number(args.repeat ?? 1)));
          return;
        case 'mock.follow':
          mock.follow();
          return;
        case 'mock.share':
          mock.share();
          return;
        case 'mock.votes':
          mock.votes(n, core.votes.candidates.length || 3);
          return;
        case 'mock.teams':
          mock.teams(n, cfg!.economy.duel.teamCommands);
          return;
        case 'mock.auto':
          mock.auto = Boolean(args.on);
          return;
        case 'mock.disconnect':
          mock.simulateDisconnect(Number(args.ms ?? 8000));
          return;
      }
      return;
    }
    if (cmd.startsWith('clip.')) {
      if (!clips?.command(cmd)) log.warn(`Klip komutu işlenmedi (klipler kapalı?): ${cmd}`);
      return;
    }
    if (!core.command(cmd, args)) log.warn(`Bilinmeyen/başarısız komut: ${cmd}`);
  }

  core.onEffect((e) => {
    const msg = JSON.stringify({ t: 'effect', e } satisfies ServerMsg);
    for (const ws of overlays) if (ws.readyState === ws.OPEN) ws.send(msg);
  });

  // ---------- döngüler ----------
  const tick = setInterval(() => core.tick(), 1000 / cfg.app.server.tickHz);
  const bcast = setInterval(() => {
    if (!overlays.size && !panels.size) return;
    const msg = JSON.stringify({ t: 'state', s: core.snapshot() } satisfies ServerMsg);
    for (const ws of overlays) if (ws.readyState === ws.OPEN && ws.bufferedAmount < 2_000_000) ws.send(msg);
  }, 1000 / cfg.app.server.broadcastHz);
  const pbcast = setInterval(() => {
    if (!panels.size) return;
    const msg = JSON.stringify({ t: 'panel', p: { ...core.panelState(), mockAllowed: mockAllowed(), mockAuto: mock.auto } } satisfies ServerMsg);
    for (const ws of panels) if (ws.readyState === ws.OPEN) ws.send(msg);
  }, 1000 / cfg.app.server.panelBroadcastHz);

  for (const a of adapters) await a.start();

  log.info(`Overlay: ${baseUrl}/overlay?layout=${cfg.app.render.orientation}`);
  log.info(`Panel:   ${baseUrl}/panel`);
  remote.start();
  clips?.start();
  log.info(mockMode ? 'MOCK modu: sahte olaylar üretiliyor' : `Canlı mod: ${cfg.app.platforms.join(' + ')}`);

  let closing = false;
  const shutdown = async (sig: string) => {
    if (closing) return;
    closing = true;
    log.info(`${sig} alındı, kapanıyor…`);
    clearInterval(tick);
    clearInterval(bcast);
    clearInterval(pbcast);
    for (const a of adapters) await a.stop().catch(() => {});
    await mock.stop();
    await clips?.stop().catch(() => {});
    await remote.stop().catch(() => {});
    await core.shutdown();
    persistence?.close();
    for (const ws of [...overlays, ...panels]) ws.close();
    wss.close();
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  log.error(`Başlatılamadı: ${(err as Error).stack ?? err}`);
  process.exit(1);
});
