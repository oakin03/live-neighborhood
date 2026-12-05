import { describe, expect, it } from 'vitest';
import { YouTubeAdapter, errorReason, isChatEndedReason } from '../src/adapters/YouTubeAdapter.js';
import { JsonObjectStream, LikeDeltaTracker, mapYouTubeMessage, youtubeUser } from '../src/adapters/youtubeMapping.js';
import type { AdapterStatus, RawEvent } from '../src/types.js';
import { silentLogger } from '../src/util/log.js';
import { testConfig } from './helpers.js';

const cfg = testConfig();
const eco = cfg.economy;

const author = { channelId: 'UCabc123', displayName: 'Mehmet Yılmaz', profileImageUrl: 'https://yt3.ggpht.com/x', isChatModerator: false, isChatOwner: false };
const msg = (snippet: Record<string, unknown>, a: Record<string, unknown> = author, id = 'LCC.1') => ({
  kind: 'youtube#liveChatMessage',
  id,
  snippet: { liveChatId: 'chat1', authorChannelId: a.channelId, publishedAt: '2026-11-28T12:00:00.000Z', hasDisplayContent: true, ...snippet },
  authorDetails: a,
});

describe('youtubeMapping', () => {
  it('kullanıcı: kanal id, ad, avatar, moderatör', () => {
    expect(youtubeUser(msg({}))).toEqual({ id: 'UCabc123', nick: 'Mehmet Yılmaz', avatarUrl: 'https://yt3.ggpht.com/x' });
    expect(youtubeUser(msg({}, { ...author, isChatOwner: true }))?.isMod).toBe(true);
    expect(youtubeUser({ snippet: {} })).toBeNull();
  });

  it('textMessageEvent → chat', () => {
    const e = mapYouTubeMessage(msg({ type: 'textMessageEvent', displayMessage: 'halay', textMessageDetails: { messageText: 'halay' } }), eco);
    expect(e).toMatchObject({ kind: 'chat', platform: 'youtube', text: 'halay', ts: Date.parse('2026-11-28T12:00:00.000Z') });
    expect(mapYouTubeMessage(msg({ type: 'textMessageEvent', textMessageDetails: { messageText: '' } }), eco)).toBeNull();
  });

  it('superChatEvent → gift (tutar → birim → kademe)', () => {
    const e = mapYouTubeMessage(
      msg({
        type: 'superChatEvent',
        superChatDetails: { amountMicros: '5000000', currency: 'USD', amountDisplayString: '$5.00', userComment: 'harika', tier: 2 },
      }),
      eco,
    );
    expect(e).toMatchObject({ kind: 'gift', tier: 3, units: 200, rawName: '$5.00', repeat: 1 });
  });

  it('superStickerEvent → gift; TRY tutarı', () => {
    const e = mapYouTubeMessage(
      msg({
        type: 'superStickerEvent',
        superStickerDetails: { amountMicros: 20_000_000, currency: 'TRY', tier: 1, superStickerMetadata: { stickerId: 's', altText: 'x' } },
      }),
      eco,
    );
    expect(e).toMatchObject({ kind: 'gift', tier: 2, units: 20, rawName: 'Super Sticker' });
  });

  it('bilinmeyen para birimi / 0 tutar → yok sayılır', () => {
    expect(mapYouTubeMessage(msg({ type: 'superChatEvent', superChatDetails: { amountMicros: 100, currency: 'XYZ' } }), eco)).toBeNull();
  });

  it('newSponsorEvent / membershipGiftingEvent → member; diğer tipler yok', () => {
    expect(mapYouTubeMessage(msg({ type: 'newSponsorEvent', newSponsorDetails: { memberLevelName: 'Halaycı' } }), eco)?.kind).toBe('member');
    expect(mapYouTubeMessage(msg({ type: 'membershipGiftingEvent', membershipGiftingDetails: { giftMembershipsCount: 5 } }), eco)?.kind).toBe('member');
    expect(mapYouTubeMessage(msg({ type: 'tombstone' }), eco)).toBeNull();
    expect(mapYouTubeMessage(msg({ type: 'chatEndedEvent' }), eco)).toBeNull();
  });

  it('LikeDeltaTracker: ilk okuma taban, sonra fark; geri gitmez (anonim, kişisel değil)', () => {
    const t = new LikeDeltaTracker();
    expect(t.update(Number.NaN)).toBeNull();
    expect(t.update(100, 1)).toEqual({ kind: 'like', platform: 'youtube', ts: 1, count: 0, total: 100 });
    expect(t.update(130, 2)).toEqual({ kind: 'like', platform: 'youtube', ts: 2, count: 30, total: 130 });
    expect(t.update(120)).toBeNull();
    expect(t.update(130)).toBeNull();
    const e = t.update(131) as Extract<RawEvent, { kind: 'like' }>;
    expect(e.user).toBeUndefined();
  });

  it('JsonObjectStream: parçalı akıştan tam nesneler', () => {
    const s = new JsonObjectStream();
    expect(s.push('[{"a":1,"b":"x}{"')).toEqual([]);
    expect(s.push('},{"c":{"d":[1,2]}}')).toEqual([{ a: 1, b: 'x}{' }, { c: { d: [1, 2] } }]);
    expect(s.push(',\n{"e":"\\"q\\""}]')).toEqual([{ e: '"q"' }]);
    expect(s.push('{bozuk}')).toEqual([]);
  });

  it('hata nedeni çıkarma', () => {
    expect(errorReason({ error: { errors: [{ reason: 'liveChatEnded' }] } })).toBe('liveChatEnded');
    expect(errorReason({ response: { data: { error: { errors: [{ reason: 'liveChatNotFound' }] } } }, message: 'x' })).toBe('liveChatNotFound');
    expect(errorReason(new Error('The specified live chat is no longer live.'))).toContain('no longer live');
    expect(isChatEndedReason('liveChatDisabled')).toBe(true);
    expect(isChatEndedReason('rateLimitExceeded')).toBe(false);
  });
});

describe('YouTubeAdapter — yanıt işleme (ağsız)', () => {
  function adapter(over: Partial<typeof cfg.app.youtube> = {}) {
    const events: RawEvent[] = [];
    const states: AdapterStatus[] = [];
    const a = new YouTubeAdapter(
      { ...cfg.app.youtube, ...over },
      'http://localhost:3000',
      eco,
      { event: (e) => events.push(e), status: (s) => states.push(s) },
      silentLogger,
    );
    return { a, events, states };
  }

  it('istemci bilgisi yoksa hata durumu', async () => {
    const { a } = adapter({ clientId: '', clientSecret: '' });
    await a.start();
    expect(a.status().state).toBe('error');
    expect(a.redirectUri).toBe('http://localhost:3000/oauth/youtube/callback');
    await a.stop();
  });

  it('handleChatResponse: tekrar eden id, eski mesajlar, sohbet sonu', () => {
    const { a, events } = adapter();
    (a as unknown as { connectedAt: number }).connectedAt = Date.parse('2026-11-28T12:00:00.000Z');
    const text = (id: string, at = '2026-11-28T12:00:05.000Z') => ({
      ...msg({ type: 'textMessageEvent', publishedAt: at, textMessageDetails: { messageText: 'halay' } }),
      id,
    });
    let r = a.handleChatResponse({ items: [text('1'), text('1'), text('2', '2026-11-28T11:00:00.000Z')], nextPageToken: 'p2', pollingIntervalMillis: 3000 });
    expect(events).toHaveLength(1);
    expect(r).toEqual({ nextPageToken: 'p2', pollingIntervalMillis: 3000, ended: false });
    r = a.handleChatResponse({ items: [{ ...msg({ type: 'chatEndedEvent' }), id: '3' }] });
    expect(r.ended).toBe(true);
    expect(a.handleChatResponse({ offlineAt: '2026-11-28T13:00:00Z', items: [] }).ended).toBe(true);
    expect(a.handleChatResponse({ error: { errors: [{ reason: 'liveChatEnded' }] } }).ended).toBe(true);
    expect(a.handleChatResponse({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }).ended).toBe(false);
  });
});
