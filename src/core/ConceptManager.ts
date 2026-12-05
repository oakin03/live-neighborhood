import type { ConceptsConfig } from '../config/types.js';
import type { Concept, ConceptContext, ConceptModule } from '../concepts/Concept.js';
import type { TransitionView } from '../shared/protocol.js';
import type { Logger } from '../util/log.js';

/**
 * Aktif konsepti yönetir, geçiş animasyonunu (perde kapanır → "Sıradaki: X" → perde açılır)
 * zamanlar. Oyuncular ve puanlar GameCore'da kalır; konsept değişince sadece görünüm ve roller değişir.
 */
export class ConceptManager {
  active: Concept | null = null;
  private transition: {
    phase: 'closing' | 'hold' | 'opening';
    nextId: string;
    nextName: string;
    phaseStart: number;
    ready: boolean;
    failed: boolean;
  } | null = null;
  private readonly runListeners: ((prev: string | null, next: string) => void)[] = [];
  /** Kurulumu (setup) hata veren konseptler: bu süreç boyunca oylamaya/haritaya alınmaz. */
  readonly broken = new Set<string>();
  /** Konsept örneklerinden öğrenilen köşe adları (konsept aktif değilken de kullanılır) */
  private readonly knownCornerNames = new Map<string, string>();

  constructor(
    private readonly modules: Map<string, ConceptModule>,
    private readonly cfg: ConceptsConfig,
    private readonly makeContext: (id: string) => ConceptContext,
    private readonly log: Logger,
  ) {
    for (const id of cfg.enabled)
      if (!modules.has(id)) log.warn(`Konsept "${id}" açık (config/concepts.json) ama yüklenemedi/bulunamadı; atlanıyor`);
  }

  /** Konsept değiştiğinde (kurulum bitince) çağrılır. */
  onSwitched(fn: (prev: string | null, next: string) => void): void {
    this.runListeners.push(fn);
  }

  available(): string[] {
    return [...this.modules.keys()];
  }

  /** Açık + yüklü + mevsiminde olan konseptler. */
  enabledIds(now: number): string[] {
    return this.cfg.enabled.filter((id) => {
      if (!this.modules.has(id) || this.broken.has(id)) return false;
      const season = this.cfg.seasonal[id];
      return !season || inSeason(season, new Date(now));
    });
  }

  displayName(id: string): string {
    return this.modules.get(id)?.displayName ?? id;
  }

  /** Mahalle köşe adı: aktif örneğin cornerName'i → modülün cornerName'i → önceden öğrenilen → yok */
  cornerName(id: string): string | undefined {
    if (this.active?.id === id && this.active.cornerName) return this.active.cornerName;
    return this.modules.get(id)?.cornerName ?? this.knownCornerNames.get(id);
  }

  weight(id: string): number {
    return this.cfg.weights[id] ?? 1;
  }

  async start(id: string): Promise<void> {
    const mod = this.modules.get(id);
    if (!mod) throw new Error(`Konsept bulunamadı: "${id}". Yüklü konseptler: ${this.available().join(', ') || '(yok)'}`);
    let c: Concept;
    try {
      c = mod.create();
      await c.setup(this.makeContext(id));
    } catch (err) {
      this.broken.add(id);
      this.log.error(`Konsept "${id}" kurulamadı, bu oturumda devre dışı: ${(err as Error).message}`);
      throw err;
    }
    if (c.cornerName) this.knownCornerNames.set(id, c.cornerName);
    const prev = this.active?.id ?? null;
    this.active = c;
    this.log.info(`Aktif konsept: ${c.displayName}`);
    for (const fn of this.runListeners) fn(prev, id);
  }

  /**
   * Açılış: tercih edilen konsepti başlatır; yoksa/bozuksa açık konseptlerden ilk çalışanı dener.
   * Geliştirme sırasında yarım kalmış bir konsept klasörü sunucuyu düşürmesin diye.
   */
  async startFirstAvailable(preferred: string, now: number): Promise<void> {
    const order = [preferred, ...this.enabledIds(now).filter((id) => id !== preferred)];
    let lastErr: unknown = null;
    for (const id of order) {
      if (!this.modules.has(id) || this.broken.has(id)) continue;
      try {
        await this.start(id);
        if (id !== preferred) this.log.warn(`Başlangıç konsepti "${preferred}" açılamadı; "${id}" ile başlandı`);
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(`Başlatılabilecek konsept yok (tercih: "${preferred}")`);
  }

  get transitioning(): boolean {
    return this.transition !== null;
  }

  /** Geçiş animasyonuyla konsept değiştir. */
  requestSwitch(id: string, now: number): boolean {
    if (this.transition) return false;
    if (!this.modules.has(id) || this.broken.has(id)) {
      this.log.warn(`Geçiş reddedildi, konsept yok/bozuk: ${id}`);
      return false;
    }
    if (this.active?.id === id) return false;
    this.transition = { phase: 'closing', nextId: id, nextName: this.displayName(id), phaseStart: now, ready: false, failed: false };
    return true;
  }

  tick(now: number): void {
    const t = this.transition;
    if (!t) return;
    const { closeMs, holdMs, openMs } = this.cfg.transition;
    if (t.phase === 'closing' && now - t.phaseStart >= closeMs) {
      t.phase = 'hold';
      t.phaseStart = now;
      const old = this.active;
      void (async () => {
        try {
          if (old) await old.teardown();
          await this.start(t.nextId);
        } catch (err) {
          this.log.error(`Konsept geçişi başarısız: ${(err as Error).message}`);
          t.failed = true;
          if (old) {
            try {
              await old.setup(this.makeContext(old.id));
              this.active = old;
            } catch {
              /* yoksay */
            }
          }
        } finally {
          t.ready = true;
        }
      })();
    } else if (t.phase === 'hold' && t.ready && now - t.phaseStart >= holdMs) {
      t.phase = 'opening';
      t.phaseStart = now;
    } else if (t.phase === 'opening' && now - t.phaseStart >= openMs) {
      this.transition = null;
    }
  }

  transitionView(now: number): TransitionView | null {
    const t = this.transition;
    if (!t) return null;
    const { closeMs, holdMs, openMs } = this.cfg.transition;
    const dur = t.phase === 'closing' ? closeMs : t.phase === 'hold' ? holdMs : openMs;
    return {
      phase: t.phase,
      nextId: t.nextId,
      nextName: t.nextName,
      progress: dur <= 0 ? 1 : Math.min(1, (now - t.phaseStart) / dur),
    };
  }
}

/** Mevsim kontrolü. Tarihler "MM-DD" (her yıl) veya "YYYY-MM-DD". Yıl dönümü aşan aralık desteklenir. */
export function inSeason(season: { from: string; to: string }, date: Date): boolean {
  const full = /^\d{4}-\d{2}-\d{2}$/;
  const md = /^\d{2}-\d{2}$/;
  const ymd = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  if (full.test(season.from) && full.test(season.to)) return ymd >= season.from && ymd <= season.to;
  if (md.test(season.from) && md.test(season.to)) {
    const cur = ymd.slice(5);
    return season.from <= season.to ? cur >= season.from && cur <= season.to : cur >= season.from || cur <= season.to;
  }
  // Tanınmayan biçim (ör. "ramazan-baslangic"): güvenli tarafta kal, kapalı say
  return false;
}
