import type { MahalleConfig } from '../config/types.js';
import type { MahalleCornerView, MahalleView } from '../shared/protocol.js';
import type { Persistence } from './Persistence.js';
import type { Logger } from '../util/log.js';

/**
 * Mahalle: tüm konseptleri saran tek, kalıcı dünya. Her konsept mahallenin bir köşesidir (Halay = "Meydan").
 * Seviye, TÜM yayınlar boyunca toplam topluluk beğenisiyle (kalıcı, `app_state` tablosu) ilerler.
 * Konsepte özel kod içermez: köşeler config/mahalle.json + konseptin `cornerName` / `displayName`'inden gelir.
 *
 * Beğeni kaynağı: LikeEngine'in saydığı topluluk beğenisi (TikTok paketleri, YouTube anonim beğeni farkları,
 * platform toplam senkronu ile kaçırılan paketler). Senkronun ilk "taban" değeri (sunucu yayın ortasında
 * açıldığında daha önce sayılmış beğeniler) mahalleye EKLENMEZ — yeniden başlatmada çift sayım olmasın.
 */

export const TOTAL_KEY = 'mahalle.totalLikes';

export interface CornerSource {
  /** açık + yüklü konseptler (sıra = config/concepts.json → enabled) */
  ids(): string[];
  activeId(): string | null;
  /** konseptin kendi köşe adı (cornerName) — yoksa undefined */
  cornerName(id: string): string | undefined;
  displayName(id: string): string;
}

export interface LevelInfo {
  level: number;
  name: string;
  from: number;
  to: number | null;
}

export function levelFor(total: number, levels: MahalleConfig['levels']): LevelInfo {
  let i = 0;
  for (let j = 0; j < levels.length; j++) if (total >= (levels[j] as { likes: number }).likes) i = j;
  const cur = levels[i] ?? { name: '', likes: 0 };
  const next = levels[i + 1];
  return { level: i + 1, name: cur.name, from: cur.likes, to: next ? next.likes : null };
}

/** Konfigürasyonda konumu olmayan köşeler için yedek konumlar (harita üzerinde dağınık). */
const FALLBACK_POS: [number, number][] = [
  [0.5, 0.42],
  [0.24, 0.72],
  [0.78, 0.7],
  [0.22, 0.28],
  [0.8, 0.26],
  [0.5, 0.82],
];
const FALLBACK_COLORS = ['#ff8a3d', '#7ec8ff', '#9be27a', '#ffd34e', '#e58bff', '#ff6f91'];

export class Mahalle {
  total = 0;
  private persistedTotal = 0;
  private levelIdx = 0;
  private cornersCache: { key: string; list: MahalleCornerView[] } = { key: '', list: [] };

  constructor(
    readonly cfg: MahalleConfig,
    private readonly persistence: Persistence | null,
    private readonly corners: CornerSource,
    private readonly onLevelUp: (info: LevelInfo, prev: LevelInfo) => void,
    private readonly log?: Logger,
  ) {
    if (persistence) {
      try {
        const v = Number(persistence.getAppState(TOTAL_KEY) ?? 0);
        this.total = this.persistedTotal = Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
      } catch (err) {
        log?.error(`Mahalle durumu okunamadı: ${(err as Error).message}`);
      }
    }
    this.levelIdx = levelFor(this.total, cfg.levels).level;
  }

  get enabled(): boolean {
    return this.cfg.enabled;
  }

  level(): LevelInfo {
    return levelFor(this.total, this.cfg.levels);
  }

  /** Yeni sayılan topluluk beğenileri (taban senkronu hariç). */
  addLikes(n: number): void {
    if (!this.cfg.enabled || !(n > 0)) return;
    const before = this.total;
    this.total += Math.floor(n);
    const info = levelFor(this.total, this.cfg.levels);
    if (info.level > this.levelIdx) {
      const prev = levelFor(before, this.cfg.levels);
      this.levelIdx = info.level;
      this.log?.info(`Mahalle seviye ${info.level}: ${info.name} (${this.total} beğeni)`);
      this.onLevelUp(info, prev);
    }
  }

  /** Kalıcı toplamı yazar (GameCore flush döngüsünde). */
  flush(now: number): void {
    if (!this.persistence || this.total === this.persistedTotal) return;
    try {
      this.persistence.setAppState(TOTAL_KEY, String(this.total), now);
      this.persistedTotal = this.total;
    } catch (err) {
      this.log?.error(`Mahalle durumu yazılamadı: ${(err as Error).message}`);
    }
  }

  cornerName(id: string): string {
    return this.cfg.corners[id]?.name || this.corners.cornerName(id) || this.corners.displayName(id);
  }

  cornerViews(): MahalleCornerView[] {
    const ids = this.corners.ids();
    const active = this.corners.activeId();
    const key = `${ids.join(',')}|${active ?? ''}|${ids.map((id) => this.corners.cornerName(id) ?? '').join(',')}`;
    if (key === this.cornersCache.key) return this.cornersCache.list;
    const list = ids.map((id, i): MahalleCornerView => {
      const c = this.cfg.corners[id];
      const pos = FALLBACK_POS[i % FALLBACK_POS.length] as [number, number];
      return {
        id,
        name: this.cornerName(id),
        active: id === active,
        x: c?.x ?? pos[0],
        y: c?.y ?? pos[1],
        color: c?.color ?? (FALLBACK_COLORS[i % FALLBACK_COLORS.length] as string),
      };
    });
    this.cornersCache = { key, list };
    return list;
  }

  view(): MahalleView | null {
    if (!this.cfg.enabled) return null;
    const l = this.level();
    return {
      name: this.cfg.name,
      level: l.level,
      levelName: l.name,
      totalLikes: this.total,
      levelFrom: l.from,
      levelTo: l.to,
      corners: this.cornerViews(),
    };
  }
}
