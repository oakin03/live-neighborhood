import type { GiftTierDef } from '../config/types.js';
import type { RawEvent, RawUser } from '../types.js';
import { tierForUnits } from '../core/Economy.js';

/**
 * tiktok-live-connector v2.x olay yükleri → normalize RawEvent.
 *
 * v2.5.0 tipleri (node_modules/tiktok-live-proto/dist/node/v3.d.ts) protobuf alan adlarını kullanır:
 *   chat.content, like.count / like.total, gift.repeatEnd(number) / gift.repeatCount / gift.gift.diamondCount / gift.gift.type,
 *   user.id / user.displayId (kullanıcı adı) / user.nickname, roomUser.total.
 * README'deki eski düz alanlar (comment, likeCount, totalLikeCount, uniqueId, diamondCount, viewerCount) da desteklenir,
 * böylece kütüphane sürüm değişikliklerine karşı dayanıklı kalır.
 */

type Any = Record<string, any>;

const num = (v: unknown): number | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  if (typeof v === 'bigint') return Number(v);
  return undefined;
};

export function tiktokUser(data: Any): RawUser | null {
  const u: Any = data?.user ?? data;
  if (!u) return null;
  const uniqueId: string | undefined = u.uniqueId ?? u.displayId;
  const id = String(u.userId ?? u.id ?? uniqueId ?? '');
  if (!id || id === '0') {
    if (!uniqueId) return null;
  }
  const nick = String(u.nickname || u.nickName || uniqueId || id);
  const avatar: string | undefined = u.profilePictureUrl ?? u.avatarThumb?.urlList?.[0] ?? u.avatarThumb?.url?.[0] ?? u.profilePicture?.url?.[0] ?? undefined;
  const out: RawUser = { id: id && id !== '0' ? id : String(uniqueId), nick };
  if (avatar) out.avatarUrl = avatar;
  if (data?.userIdentity?.isModeratorOfAnchor || u.isModerator) out.isMod = true;
  return out;
}

export function mapChat(data: Any, ts = Date.now()): RawEvent | null {
  const user = tiktokUser(data);
  const text = String(data?.comment ?? data?.content ?? '');
  if (!user || !text) return null;
  return { kind: 'chat', platform: 'tiktok', ts, user, text };
}

/** Beğeni paketi. `total` = yayının toplam beğenisi (topluluk sayacı bununla senkronlanır). */
export function mapLike(data: Any, ts = Date.now()): RawEvent | null {
  const count = num(data?.likeCount ?? data?.count) ?? 0;
  const total = num(data?.totalLikeCount ?? data?.total);
  const user = tiktokUser(data);
  const ev: Extract<RawEvent, { kind: 'like' }> = { kind: 'like', platform: 'tiktok', ts, count: Math.max(0, count) };
  if (total !== undefined && total > 0) ev.total = total;
  if (user) ev.user = user;
  return ev;
}

export function mapFollow(data: Any, ts = Date.now()): RawEvent | null {
  const user = tiktokUser(data);
  return user ? { kind: 'follow', platform: 'tiktok', ts, user } : null;
}

export function mapShare(data: Any, ts = Date.now()): RawEvent | null {
  const user = tiktokUser(data);
  return user ? { kind: 'share', platform: 'tiktok', ts, user } : null;
}

export function mapMember(data: Any, ts = Date.now()): RawEvent | null {
  const user = tiktokUser(data);
  return user ? { kind: 'join', platform: 'tiktok', ts, user } : null;
}

export function mapRoomUser(data: Any, ts = Date.now()): RawEvent | null {
  const count = num(data?.viewerCount ?? data?.total ?? data?.totalUser);
  return count === undefined ? null : { kind: 'viewers', platform: 'tiktok', ts, count };
}

export function mapSubscribe(data: Any, ts = Date.now()): RawEvent | null {
  const user = tiktokUser(data);
  return user ? { kind: 'member', platform: 'tiktok', ts, user } : null;
}

export interface GiftInfo {
  giftId: string;
  name: string;
  diamond: number;
  streakable: boolean;
  repeatEnd: boolean;
  repeatCount: number;
  groupId: string;
  msgId: string;
}

export function giftInfo(data: Any): GiftInfo {
  const g: Any = data?.gift ?? {};
  const ext: Any = data?.extendedGiftInfo ?? {};
  const det: Any = data?.giftDetails ?? {};
  const giftType = num(g.type ?? data?.giftType ?? det.giftType ?? ext.type);
  return {
    giftId: String(data?.giftId ?? g.id ?? ext.id ?? ''),
    name: String(g.name ?? det.giftName ?? ext.name ?? data?.giftName ?? 'Hediye'),
    diamond: num(g.diamondCount ?? data?.diamondCount ?? det.diamondCount ?? ext.diamond_count ?? ext.diamondCount) ?? 0,
    streakable: giftType === 1,
    repeatEnd: Boolean(data?.repeatEnd),
    repeatCount: Math.max(1, num(data?.repeatCount) ?? 1),
    groupId: String(data?.groupId ?? ''),
    msgId: String(data?.common?.msgId ?? data?.msgId ?? ''),
  };
}

/**
 * Hediye serisi (streak) kuralı (şartname §5.2):
 *  - Seri gönderilebilen hediyede (giftType 1) ara olaylar sadece görsel "combo" → `giftCombo` (puan yok).
 *  - Puan SADECE `repeatEnd === true` geldiğinde, `repeatCount` kadar verilir.
 *  - Aynı serinin son olayı iki kez gelirse (veya aynı msgId tekrar gelirse) ikinci kez sayılmaz.
 *  - Kademe hediye ADINA göre değil, tek hediyenin JETON değerine göre belirlenir.
 */
export class GiftStreakTracker {
  private readonly finished = new Map<string, number>();
  private readonly seenMsg = new Map<string, number>();

  constructor(
    private readonly tiers: readonly GiftTierDef[],
    private readonly dedupeWindowMs: number,
    private readonly onUnknownValue?: (name: string) => void,
  ) {}

  handle(data: Any, ts = Date.now()): RawEvent | null {
    const user = tiktokUser(data);
    if (!user) return null;
    const g = giftInfo(data);
    this.gc(ts);
    if (g.msgId) {
      if (this.seenMsg.has(g.msgId)) return null;
      this.seenMsg.set(g.msgId, ts);
    }
    let diamond = g.diamond;
    if (diamond <= 0) {
      this.onUnknownValue?.(g.name);
      diamond = 1;
    }
    const tier = tierForUnits(diamond, this.tiers);
    if (g.streakable && !g.repeatEnd) {
      return { kind: 'giftCombo', platform: 'tiktok', ts, user, tier, rawName: g.name, repeat: g.repeatCount };
    }
    if (g.streakable) {
      // groupId seriyi tanımlar; yoksa (eski sürüm) adet + kısa pencere ile ayırt edilir
      const key = g.groupId ? `${user.id}:${g.giftId}:${g.groupId}` : `${user.id}:${g.giftId}:n${g.repeatCount}`;
      const windowMs = g.groupId ? this.dedupeWindowMs : Math.min(this.dedupeWindowMs, 2000);
      const prev = this.finished.get(key);
      if (prev !== undefined && ts - prev < windowMs) return null; // çift seri sonu
      this.finished.set(key, ts);
    }
    return { kind: 'gift', platform: 'tiktok', ts, user, tier, rawName: g.name, units: diamond * g.repeatCount, repeat: g.repeatCount };
  }

  private gc(now: number): void {
    if (this.finished.size + this.seenMsg.size < 5000) return;
    for (const [k, t] of this.finished) if (now - t > this.dedupeWindowMs) this.finished.delete(k);
    for (const [k, t] of this.seenMsg) if (now - t > this.dedupeWindowMs) this.seenMsg.delete(k);
  }
}
