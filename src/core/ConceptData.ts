import type { ConceptStore } from '../concepts/Concept.js';
import type { ConceptDataRow, Persistence } from './Persistence.js';
import type { Logger } from '../util/log.js';

/**
 * Konseptlerin kalıcı verisi (`ctx.store`). Tüm konseptler için tek nesne; her konsepte `scoped(id)` ile
 * kendi alanı verilir (bir konsept diğerinin verisini göremez).
 *
 * - Okuma senkron: önce bellek önbelleği, yoksa SQLite'tan tek sorgu (sonuç — "yok" dahil — önbelleğe alınır).
 * - Yazma: önbelleğe + kirli kümesine; `flush()` GameCore'un kalıcılık döngüsünde (persistence.flushSeconds) ve kapanışta çağrılır.
 * - Kalıcılık kapalıysa (persistence = null) sadece bellek içi çalışır (yayın bitince silinir).
 * - Boyut sınırı: JSON hâli `maxBytes`'ı aşan değer reddedilir (uyarı loglanır, eski değer kalır).
 * - Değerler JSON üzerinden kopyalanır: `set` sonrası nesneyi değiştirmek kayıtlı değeri bozmaz.
 *   `get` önbellekteki nesneyi döndürür — salt okunur kabul edin, değiştirdiyseniz tekrar `set` edin.
 */

interface Entry {
  json: string | null;
  value: unknown;
}

export const DEFAULT_MAX_BYTES = 8 * 1024;
/** Önbellekteki oyuncu kaydı sayısı bu sınırı aşarsa (kirli olmayanlar) boşaltılır. */
const PLAYER_CACHE_LIMIT = 50_000;

export class ConceptData {
  private readonly players = new Map<string, Map<string, Entry>>();
  private readonly states = new Map<string, Map<string, Entry>>();
  private readonly dirty = new Map<string, ConceptDataRow>();
  private playerCacheSize = 0;
  private readonly scopes = new Map<string, ConceptStore>();

  constructor(
    private readonly persistence: Persistence | null,
    private readonly log?: Logger,
    readonly maxBytes = DEFAULT_MAX_BYTES,
  ) {}

  get persistent(): boolean {
    return this.persistence !== null;
  }

  /** Bekleyen (henüz yazılmamış) değişiklik sayısı */
  get pending(): number {
    return this.dirty.size;
  }

  scoped(conceptId: string): ConceptStore {
    let s = this.scopes.get(conceptId);
    if (!s) {
      s = {
        getPlayer: <T>(k: string) => this.getPlayer<T>(conceptId, k),
        setPlayer: <T>(k: string, d: T) => this.setPlayer(conceptId, k, d),
        get: <T>(k: string) => this.get<T>(conceptId, k),
        set: <T>(k: string, v: T) => this.set(conceptId, k, v),
      };
      this.scopes.set(conceptId, s);
    }
    return s;
  }

  getPlayer<T>(conceptId: string, playerKey: string): T | undefined {
    const m = this.playerMap(conceptId);
    let e = m.get(playerKey);
    if (!e) {
      let json: string | null = null;
      try {
        json = this.persistence?.loadConceptPlayer(conceptId, playerKey) ?? null;
      } catch (err) {
        this.log?.error(`Konsept verisi okunamadı (${conceptId}/${playerKey}): ${(err as Error).message}`);
      }
      e = { json, value: parse(json) };
      m.set(playerKey, e);
      this.playerCacheSize++;
    }
    return e.value as T | undefined;
  }

  setPlayer<T>(conceptId: string, playerKey: string, data: T): void {
    const json = this.encode(conceptId, playerKey, data);
    if (json === false) return;
    const m = this.playerMap(conceptId);
    if (!m.has(playerKey)) this.playerCacheSize++;
    m.set(playerKey, { json, value: parse(json) });
    this.dirty.set(`p\u0000${conceptId}\u0000${playerKey}`, { kind: 'player', conceptId, key: playerKey, json });
  }

  get<T>(conceptId: string, key: string): T | undefined {
    return this.stateMap(conceptId).get(key)?.value as T | undefined;
  }

  set<T>(conceptId: string, key: string, value: T): void {
    const json = this.encode(conceptId, key, value);
    if (json === false) return;
    this.stateMap(conceptId).set(key, { json, value: parse(json) });
    this.dirty.set(`s\u0000${conceptId}\u0000${key}`, { kind: 'state', conceptId, key, json });
  }

  /** Kirli kayıtları tek işlemde yazar. Hata olursa kayıtlar kirli kalır, sonraki turda tekrar denenir. */
  flush(now: number): number {
    if (!this.dirty.size) return 0;
    if (!this.persistence) {
      this.dirty.clear();
      return 0;
    }
    const rows = [...this.dirty.values()];
    try {
      this.persistence.flushConceptData(rows, now);
      this.dirty.clear();
    } catch (err) {
      this.log?.error(`Konsept verisi yazılamadı: ${(err as Error).message}`);
      return 0;
    }
    if (this.playerCacheSize > PLAYER_CACHE_LIMIT) {
      this.players.clear();
      this.playerCacheSize = 0;
    }
    return rows.length;
  }

  private playerMap(conceptId: string): Map<string, Entry> {
    let m = this.players.get(conceptId);
    if (!m) {
      m = new Map();
      this.players.set(conceptId, m);
    }
    return m;
  }

  private stateMap(conceptId: string): Map<string, Entry> {
    let m = this.states.get(conceptId);
    if (!m) {
      m = new Map();
      try {
        for (const r of this.persistence?.loadConceptState(conceptId) ?? []) m.set(r.key, { json: r.value, value: parse(r.value) });
      } catch (err) {
        this.log?.error(`Konsept durumu okunamadı (${conceptId}): ${(err as Error).message}`);
      }
      this.states.set(conceptId, m);
    }
    return m;
  }

  /** JSON'a çevirir; undefined/null → silme (null). Geçersiz/büyükse false. */
  private encode(conceptId: string, key: string, v: unknown): string | null | false {
    if (v === undefined || v === null) return null;
    let json: string | undefined;
    try {
      json = JSON.stringify(v);
    } catch (err) {
      this.log?.warn(`Konsept verisi JSON'a çevrilemedi (${conceptId}/${key}): ${(err as Error).message}`);
      return false;
    }
    if (json === undefined) {
      this.log?.warn(`Konsept verisi JSON'a çevrilemedi (${conceptId}/${key})`);
      return false;
    }
    const bytes = Buffer.byteLength(json, 'utf8');
    if (bytes > this.maxBytes) {
      this.log?.warn(`Konsept verisi reddedildi (${conceptId}/${key}): ${bytes} bayt > ${this.maxBytes} bayt sınırı`);
      return false;
    }
    return json;
  }
}

function parse(json: string | null): unknown {
  if (json === null) return undefined;
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}
