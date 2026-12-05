import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { ServerMsg } from '../../src/shared/protocol.js';
import { startServer, stopServer } from './serverHarness.js';

/**
 * Entegrasyon: gerçek sunucu süreci mock modunda, rastgele portta, bellek içi SQLite ile.
 * MockAdapter → EventBus → GameCore → WebSocket (overlay + panel).
 */

// biome-ignore lint/suspicious/noExplicitAny: test JSON yanıtları
const getJson = async (url: string): Promise<any> => (await fetch(url)).json();

class Client {
  readonly msgs: ServerMsg[] = [];
  private waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  constructor(readonly ws: WebSocket) {
    ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      this.msgs.push(m);
      this.waiters = this.waiters.filter((w) => {
        if (!w.pred(m)) return true;
        w.resolve(m);
        return false;
      });
    });
  }
  static async open(url: string): Promise<Client> {
    const ws = new WebSocket(url);
    const c = new Client(ws);
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res());
      ws.once('error', rej);
    });
    return c;
  }
  wait<T extends ServerMsg>(pred: (m: ServerMsg) => boolean, ms = 10_000): Promise<T> {
    const hit = this.msgs.find(pred);
    if (hit) return Promise.resolve(hit as T);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('mesaj gelmedi')), ms);
      this.waiters.push({
        pred,
        resolve: (m) => {
          clearTimeout(t);
          resolve(m as T);
        },
      });
    });
  }
  send(o: unknown) {
    this.ws.send(JSON.stringify(o));
  }
  close() {
    this.ws.close();
  }
}

describe('sunucu (mock modu) entegrasyonu', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer();
  }, 40_000);
  afterAll(async () => {
    await stopServer(srv?.proc);
  });

  it('HTTP uçları', async () => {
    expect(await getJson(`${srv.base}/health`)).toEqual({ ok: true });
    const st = await getJson(`${srv.base}/api/state`);
    expect(st.conceptId).toBe('halay');
    // Mahalle: Halay = "Meydan" köşesi (Kedi Sokağı geliştirme sırasında yüklenemezse atlanır, sunucu düşmez)
    expect(st.mahalle.name).toBeTruthy();
    expect(st.mahalle.corners.find((c: { id: string }) => c.id === 'halay')).toMatchObject({ name: 'Meydan', active: true });
    const panel = await getJson(`${srv.base}/api/panel`);
    const ids = (panel.concept.enabled as { id: string }[]).map((e) => e.id);
    expect(ids[0]).toBe('halay');
    expect(panel.concept.enabled[0]).toMatchObject({ id: 'halay', name: 'Halay', corner: 'Meydan' });
    expect(panel.vote.phase).toBe(ids.length >= 2 ? 'idle' : 'disabled');
    expect(panel.mahalle.level).toBeGreaterThanOrEqual(1);
    expect((await fetch(`${srv.base}/api/report`)).ok).toBe(true);
    const ov = await fetch(`${srv.base}/overlay`);
    expect([200, 503]).toContain(ov.status);
    const yt = await fetch(`${srv.base}/oauth/youtube/start`, { redirect: 'manual' });
    expect(yt.status).toBe(400);
  });

  it('overlay: hello → state akışı, mock olaylarla sahne dolar', async () => {
    const ov = await Client.open(`${srv.base.replace('http', 'ws')}/ws`);
    const hello = await ov.wait((m) => m.t === 'hello');
    expect(hello.t === 'hello' && hello.render.width).toBe(720);
    expect(hello.t === 'hello' && hello.concepts.map((c) => c.id)[0]).toBe('halay');
    const s = await ov.wait<Extract<ServerMsg, { t: 'state' }>>((m) => m.t === 'state' && m.s.stage.length > 0, 15_000);
    expect(s.s.conceptName).toBe('Halay');
    expect(s.s.waiting).toBe(false);
    ov.send({ t: 'fps', fps: 29.7, mem: 80 });
    ov.close();
  }, 20_000);

  it('panel: panel durumu, komutlar ve overlay efektleri', async () => {
    const ws = `${srv.base.replace('http', 'ws')}/ws`;
    const panel = await Client.open(`${ws}?role=panel`);
    const ov = await Client.open(ws);
    const p0 = await panel.wait<Extract<ServerMsg, { t: 'panel' }>>((m) => m.t === 'panel');
    expect((p0.p as { mockAllowed: boolean }).mockAllowed).toBe(true);

    // duyuru → overlay'e efekt
    panel.send({ t: 'cmd', cmd: 'announce', args: { text: 'Merhaba test' } });
    const eff = await ov.wait<Extract<ServerMsg, { t: 'effect' }>>((m) => m.t === 'effect' && m.e.name === 'announce' && m.e.text === 'Merhaba test');
    expect(eff.e.text).toBe('Merhaba test');

    // K4 hediye testi → gift efekti
    panel.send({ t: 'cmd', cmd: 'mock.gift', args: { tier: 4, repeat: 1 } });
    await ov.wait((m) => m.t === 'effect' && m.e.name === 'gift' && m.e.tier === 4);

    // mola + düello
    panel.send({ t: 'cmd', cmd: 'pause', args: { on: true } });
    await ov.wait((m) => m.t === 'state' && m.s.paused === true);
    panel.send({ t: 'cmd', cmd: 'pause', args: { on: false } });
    panel.send({ t: 'cmd', cmd: 'duel.start' });
    await ov.wait((m) => m.t === 'state' && m.s.duel?.phase === 'running');
    panel.send({ t: 'cmd', cmd: 'duel.stop' });
    await ov.wait((m) => m.t === 'state' && m.s.duel?.phase === 'result');

    // 1000 beğeni → topluluk sayacı artar
    const before = (await getJson(`${srv.base}/api/state`)).likes.total as number;
    panel.send({ t: 'cmd', cmd: 'mock.likes', args: { n: 1000 } });
    await ov.wait((m) => m.t === 'state' && m.s.likes.total >= before + 1000);

    // ses / kalite
    panel.send({ t: 'cmd', cmd: 'audio', args: { muted: true } });
    panel.send({ t: 'cmd', cmd: 'quality', args: { value: 'low' } });
    await ov.wait((m) => m.t === 'state' && m.s.audio.muted && m.s.quality === 'low');

    // overlay komut gönderemez
    ov.send({ t: 'cmd', cmd: 'pause', args: { on: true } });
    await new Promise((r) => setTimeout(r, 400));
    expect((await getJson(`${srv.base}/api/state`)).paused).toBe(false);

    // ban: son katılımcılardan birini yasakla
    const p1 = await panel.wait<Extract<ServerMsg, { t: 'panel' }>>((m) => m.t === 'panel' && (m.p as { recent: unknown[] }).recent.length > 0);
    const victim = (p1.p as { recent: { k: string }[] }).recent[0]?.k as string;
    panel.send({ t: 'cmd', cmd: 'ban', args: { key: victim } });
    await panel.wait((m) => m.t === 'panel' && (m.p as { banned: { key: string }[] }).banned.some((b) => b.key === victim));

    // bozuk mesaj sunucuyu düşürmez
    panel.ws.send('{bozuk');
    expect((await fetch(`${srv.base}/health`)).ok).toBe(true);
    panel.close();
    ov.close();
  }, 30_000);

  it('bilinmeyen WS yolu reddedilir', async () => {
    const ws = new WebSocket(`${srv.base.replace('http', 'ws')}/baska`);
    await new Promise<void>((resolve) => {
      ws.once('error', () => resolve());
      ws.once('close', () => resolve());
    });
    expect(ws.readyState).not.toBe(WebSocket.OPEN);
  });
});
