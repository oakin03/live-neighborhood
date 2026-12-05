import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterStatus, RawEvent } from '../src/types.js';
import { silentLogger } from '../src/util/log.js';
import { testConfig } from './helpers.js';

/**
 * YouTubeAdapter akışı, ağ olmadan: @googleapis/youtube ve fetch sahte.
 * Gerçek OAuth / canlı yayın bu testte YOK (canlı hesap gerektirir).
 */

const api = {
  broadcasts: [] as unknown[],
  chatPages: [] as (() => unknown)[],
  likes: [] as number[],
  creds: {} as Record<string, unknown>,
};

vi.mock('@googleapis/youtube', () => {
  class OAuth2 {
    credentials: Record<string, unknown> = {};
    private handlers: ((t: unknown) => void)[] = [];
    on(_e: string, fn: (t: unknown) => void) {
      this.handlers.push(fn);
    }
    setCredentials(c: Record<string, unknown>) {
      this.credentials = c;
    }
    generateAuthUrl(o: { scope: string[] }) {
      return `https://accounts.google.com/o/oauth2/auth?scope=${o.scope.join(' ')}`;
    }
    async getToken(code: string) {
      return { tokens: { access_token: `at-${code}`, refresh_token: 'rt' } };
    }
    async getAccessToken() {
      return { token: (this.credentials.access_token as string) ?? null };
    }
  }
  return {
    auth: { OAuth2 },
    youtube: () => ({
      liveBroadcasts: { list: async () => ({ data: { items: api.broadcasts.shift() ?? [] } }) },
      liveChatMessages: {
        list: async () => {
          const f = api.chatPages.shift();
          return { data: f ? f() : { items: [], pollingIntervalMillis: 5000 } };
        },
      },
      videos: {
        list: async () => ({
          data: { items: [{ statistics: { likeCount: String(api.likes.shift() ?? 0) }, liveStreamingDetails: { concurrentViewers: '42' } }] },
        }),
      },
    }),
  };
});

const text = (id: string, t: string) => ({
  id,
  snippet: { type: 'textMessageEvent', publishedAt: new Date(Date.now() + 60_000).toISOString(), textMessageDetails: { messageText: t } },
  authorDetails: { channelId: `UC${id}`, displayName: `İzleyen ${id}` },
});

describe('YouTubeAdapter akışı (sahte API)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'halay-yt-'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });

  async function adapter(withToken: boolean) {
    const { YouTubeAdapter } = await import('../src/adapters/YouTubeAdapter.js');
    const cfg = testConfig();
    const tokenFile = join(dir, 'token.json');
    if (withToken) writeFileSync(tokenFile, JSON.stringify({ access_token: 'at', refresh_token: 'rt' }));
    const events: RawEvent[] = [];
    const states: AdapterStatus['state'][] = [];
    const a = new YouTubeAdapter(
      { ...cfg.app.youtube, clientId: 'cid', clientSecret: 'sec', tokenFile, likePollSeconds: 25 },
      'http://localhost:3000',
      cfg.economy,
      { event: (e) => events.push(e), status: (s) => states.push(s.state) },
      silentLogger,
    );
    return { a, events, states, tokenFile };
  }

  it('token yoksa needs-auth; OAuth callback token yazar', async () => {
    const { a, tokenFile } = await adapter(false);
    await a.start();
    expect(a.status().state).toBe('needs-auth');
    expect(await a.authUrl()).toContain('youtube.readonly');
    api.broadcasts = [[]];
    await a.handleCallback('kod');
    expect(JSON.parse(readFileSync(tokenFile, 'utf8'))).toMatchObject({ access_token: 'at-kod', refresh_token: 'rt' });
    await vi.advanceTimersByTimeAsync(0);
    expect(a.status().state).toBe('offline'); // aktif yayın yok
    await a.stop();
  });

  it('aktif yayın yok → 30 sn sonra tekrar; streamList yoksa polling; beğeni farkı anonim', async () => {
    const { a, events, states } = await adapter(true);
    api.broadcasts = [[], [{ id: 'vid1', snippet: { liveChatId: 'chat1', title: 'Halay yayını' } }]];
    api.likes = [100, 130];
    api.chatPages = [
      () => ({ items: [text('1', 'halay'), text('1', 'halay')], nextPageToken: 'p2', pollingIntervalMillis: 3000 }),
      () => ({ items: [text('2', '1')] }),
    ];
    const fetchMock = vi.fn(async () => new Response('{"error":{"errors":[{"reason":"notFound"}]}}', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    await a.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.status().state).toBe('offline');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(a.status().state).toBe('connected');
    expect(fetchMock).toHaveBeenCalledTimes(1); // streamList 404 → polling
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('liveChatId=chat1');
    await vi.advanceTimersByTimeAsync(3000);
    const chats = events.filter((e) => e.kind === 'chat');
    expect(chats.map((e) => (e.kind === 'chat' ? e.text : ''))).toEqual(['halay', '1']); // tekrar eden id elendi
    expect(events.filter((e) => e.kind === 'like')).toEqual([{ kind: 'like', platform: 'youtube', ts: expect.any(Number), count: 0, total: 100 }]);
    expect(events.some((e) => e.kind === 'viewers' && e.count === 42)).toBe(true);
    await vi.advanceTimersByTimeAsync(25_000);
    const likes = events.filter((e) => e.kind === 'like');
    expect(likes[1]).toMatchObject({ count: 30, total: 130 });
    expect(likes.every((e) => e.kind === 'like' && e.user === undefined)).toBe(true);
    expect(states).toContain('connecting');
    await a.stop();
  });

  it('streamList akışı: parçalı JSON, sohbet bitince yeni yayın aranır', async () => {
    const { a, events } = await adapter(true);
    api.broadcasts = [[{ id: 'vid2', snippet: { liveChatId: 'chat2' } }], []];
    api.likes = [5];
    const enc = new TextEncoder();
    const body = new ReadableStream({
      start(c) {
        c.enqueue(enc.encode(`[${JSON.stringify({ items: [text('a', 'halay')] }).slice(0, 20)}`));
        c.enqueue(enc.encode(`${JSON.stringify({ items: [text('a', 'halay')] }).slice(20)},`));
        c.enqueue(enc.encode(JSON.stringify({ items: [{ id: 'end', snippet: { type: 'chatEndedEvent' }, authorDetails: { channelId: 'UCx' } }] })));
        c.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );
    await a.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(events.filter((e) => e.kind === 'chat')).toHaveLength(1);
    expect(a.status().state).toBe('offline');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(a.status().state).toBe('offline');
    await a.stop();
  });

  it('stream 403 liveChatEnded → yayın bitti', async () => {
    const { a } = await adapter(true);
    api.broadcasts = [[{ id: 'v3', snippet: { liveChatId: 'c3' } }]];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":{"errors":[{"reason":"liveChatEnded"}]}}', { status: 403 })),
    );
    await a.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(a.status().state).toBe('offline');
    await a.stop();
  });
});
