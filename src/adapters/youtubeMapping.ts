import type { EconomyConfig } from '../config/types.js';
import type { RawEvent, RawUser } from '../types.js';
import { superChatUnits, tierForUnits } from '../core/Economy.js';

/**
 * YouTube Data API v3 liveChatMessage → normalize RawEvent (şartname §5.3).
 *   textMessageEvent                      → chat
 *   superChatEvent / superStickerEvent    → gift (tutar → birim → kademe, config/economy.json)
 *   newSponsorEvent / membershipGiftingEvent → member
 * YouTube'da kişi bazlı beğeni yoktur; LikeDeltaTracker toplam beğeni farkını anonim `like` olarak üretir.
 */

type Any = Record<string, any>;

export function youtubeUser(item: Any): RawUser | null {
  const a: Any = item?.authorDetails ?? {};
  const id = String(a.channelId ?? item?.snippet?.authorChannelId ?? '');
  if (!id) return null;
  const u: RawUser = { id, nick: String(a.displayName ?? id) };
  if (a.profileImageUrl) u.avatarUrl = String(a.profileImageUrl);
  if (a.isChatModerator || a.isChatOwner) u.isMod = true;
  return u;
}

export function mapYouTubeMessage(item: Any, eco: Pick<EconomyConfig, 'giftTiers' | 'currencyToTRY' | 'youtubeSuperChatTRYToUnits'>): RawEvent | null {
  const sn: Any = item?.snippet ?? {};
  const user = youtubeUser(item);
  if (!user) return null;
  const ts = Date.parse(sn.publishedAt ?? '') || Date.now();
  switch (sn.type) {
    case 'textMessageEvent': {
      const text = String(sn.textMessageDetails?.messageText ?? sn.displayMessage ?? '');
      return text ? { kind: 'chat', platform: 'youtube', ts, user, text } : null;
    }
    case 'superChatEvent':
    case 'superStickerEvent': {
      const d: Any = sn.superChatDetails ?? sn.superStickerDetails ?? {};
      const units = superChatUnits(Number(d.amountMicros ?? 0), String(d.currency ?? ''), eco);
      if (units <= 0) return null;
      const rawName = String(d.amountDisplayString ?? (sn.type === 'superChatEvent' ? 'Super Chat' : 'Super Sticker'));
      return { kind: 'gift', platform: 'youtube', ts, user, tier: tierForUnits(units, eco.giftTiers), rawName, units, repeat: 1 };
    }
    case 'newSponsorEvent':
    case 'membershipGiftingEvent':
      return { kind: 'member', platform: 'youtube', ts, user };
    default:
      return null;
  }
}

/** videos.list(statistics.likeCount) okumalarından fark üretir. İlk okuma sadece taban + toplam senkronu. */
export class LikeDeltaTracker {
  private last: number | null = null;
  update(likeCount: number, ts = Date.now()): RawEvent | null {
    if (!Number.isFinite(likeCount) || likeCount < 0) return null;
    if (this.last === null) {
      this.last = likeCount;
      return { kind: 'like', platform: 'youtube', ts, count: 0, total: likeCount };
    }
    const delta = likeCount - this.last;
    if (delta <= 0) return null; // beğeni geri alınması: sayaç geri gitmez
    this.last = likeCount;
    return { kind: 'like', platform: 'youtube', ts, count: delta, total: likeCount };
  }
}

/**
 * streamList sunucu akışı için toleranslı JSON ayrıştırıcı: gelen parçalardan tam üst düzey
 * JSON nesnelerini çıkarır (`[`, `,`, `]` ve boşluklar arada olabilir).
 */
export class JsonObjectStream {
  private buf = '';
  push(chunk: string): Any[] {
    this.buf += chunk;
    const out: Any[] = [];
    let depth = 0;
    let start = -1;
    let inStr = false;
    let esc = false;
    let consumed = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const ch = this.buf[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') {
        if (depth === 0) start = i;
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0 && start >= 0) {
          try {
            out.push(JSON.parse(this.buf.slice(start, i + 1)));
          } catch {
            /* bozuk parça yoksay */
          }
          consumed = i + 1;
          start = -1;
        }
      }
    }
    this.buf = depth === 0 ? '' : this.buf.slice(start >= 0 ? start : consumed);
    return out;
  }
}
