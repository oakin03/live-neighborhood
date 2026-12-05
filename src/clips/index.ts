import { createReadStream, existsSync, statSync } from 'node:fs';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { type ClipsConfig, loadClipsConfig } from '../config/clips.js';
import type { Logger } from '../util/log.js';
import { ClipManager, type ObsLike } from './ClipManager.js';
import type { SqlLike } from './store.js';

/**
 * Otomatik klipleri sunucuya bağlar (server.ts'ten tek çağrı, `setupRemote`'tan SONRA — rotalar token korumasının arkasında).
 * HTTP: GET /api/clips, GET /api/clips/status, POST /api/clips/manual, POST /api/clips/:id/reprocess,
 *       DELETE /api/clips/:id, GET /api/clips/:id/video, GET /api/clips/:id/thumb
 * Ortam ezmeleri: HALAY_CLIP_CAPTURE=obs|sample|none, HALAY_CLIP_INBOX=<klasör>, HALAY_CLIP_COOLDOWN=<sn>
 */

export interface ClipsSetup {
  app: FastifyInstance;
  root: string;
  log: Logger;
  db: SqlLike | null;
  obs: ObsLike | null;
  corner: () => string;
  likeRate: () => number;
  /** test için: dosya yerine verilen ayar */
  config?: ClipsConfig | null;
}

export function setupClips(s: ClipsSetup): ClipManager | null {
  const cfg = s.config === undefined ? loadClipsConfig(s.root) : s.config;
  if (!cfg) {
    s.log.info('config/clips.json yok — otomatik klipler kapalı');
    return null;
  }
  const envCap = process.env.HALAY_CLIP_CAPTURE;
  if (envCap === 'obs' || envCap === 'sample' || envCap === 'none') cfg.capture.source = envCap;
  if (process.env.HALAY_CLIP_COOLDOWN) cfg.rules.cooldownSec = Math.max(0, Number(process.env.HALAY_CLIP_COOLDOWN) || 0);
  const m = new ClipManager({ cfg, root: s.root, log: s.log, db: s.db, obs: s.obs, corner: s.corner, likeRate: s.likeRate });
  const { app } = s;

  const sendFile = (reply: FastifyReply, file: string | null | undefined, type: string, range?: string) => {
    if (!file || !existsSync(file)) return reply.code(404).send({ error: 'dosya yok' });
    const size = statSync(file).size;
    reply.header('accept-ranges', 'bytes').header('cache-control', 'no-store').type(type);
    const r = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
    if (r && size > 0) {
      const start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]));
      const end = r[1] && r[2] ? Math.min(size - 1, Number(r[2])) : size - 1;
      if (start >= size || start > end) return reply.code(416).header('content-range', `bytes */${size}`).send();
      reply
        .code(206)
        .header('content-range', `bytes ${start}-${end}/${size}`)
        .header('content-length', String(end - start + 1));
      return reply.send(createReadStream(file, { start, end }));
    }
    reply.header('content-length', String(size));
    return reply.send(createReadStream(file));
  };

  const view = () =>
    m.store.list(80).map((r) => ({
      id: r.id,
      ts: r.ts,
      type: r.type,
      corner: r.corner,
      title: r.title,
      status: r.status,
      durationSec: r.duration_sec,
      error: r.error,
      hasVideo: !!r.path && existsSync(r.path),
      hasThumb: !!r.thumb && existsSync(r.thumb),
      canReprocess: !!r.source_path && existsSync(r.source_path),
      highlights: (() => {
        try {
          return (JSON.parse(r.trigger) as { highlights?: string[] }).highlights ?? [];
        } catch {
          return [];
        }
      })(),
    }));

  app.get('/api/clips', () => ({ status: m.status(), thresholds: m.thresholds(), clips: view() }));
  app.get('/api/clips/status', () => m.status());
  app.post('/api/clips/manual', (_req, reply) =>
    m.command('clip.manual') ? { ok: true, status: m.status() } : reply.code(409).send({ error: 'klipler kapalı' }),
  );
  app.post<{ Params: { id: string } }>('/api/clips/:id/reprocess', (req, reply) => {
    const r = m.reprocess(req.params.id);
    return r.ok ? r : reply.code(409).send(r);
  });
  app.delete<{ Params: { id: string } }>('/api/clips/:id', (req, reply) => {
    const r = m.remove(req.params.id);
    return r.ok ? r : reply.code(404).send(r);
  });
  app.get<{ Params: { id: string } }>('/api/clips/:id/video', (req, reply) =>
    sendFile(reply, m.store.get(req.params.id)?.path, 'video/mp4', req.headers.range),
  );
  app.get<{ Params: { id: string } }>('/api/clips/:id/thumb', (req, reply) => sendFile(reply, m.store.get(req.params.id)?.thumb, 'image/jpeg'));

  s.log.info(`Otomatik klipler: ${cfg.enabled ? 'AÇIK' : 'kapalı'} (yakalama: ${cfg.capture.source}, gelen kutusu: ${m.inbox})`);
  return m;
}
