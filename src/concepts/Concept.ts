import type { Player } from '../core/PlayerRegistry.js';
import type { Logger } from '../util/log.js';
import type { Effect, MahalleView } from '../shared/protocol.js';

/**
 * Konsept eklenti arayüzü (şartname §8.1).
 *
 * Yeni konsept eklemek için çekirdeğe (src/core) dokunulmaz:
 *   src/concepts/<id>/index.ts   → `export default` bir ConceptModule
 *   src/concepts/<id>/render/    → (opsiyonel) tarayıcı sahnesi
 *   assets/sprites/<id>/, assets/audio/<id>/
 *   config/concepts.json         → enabled + weights
 * Ayrıntı: docs/yeni-konsept-ekleme.md
 */

export interface RoleDef {
  id: string;
  name: string;
  description: string;
  /** Tekil rol mü (ör. halay başı) */
  single: boolean;
}

/** Sahneye gidecek konsepte özel durum. Renderer bunu konsept sahnesine verir. */
export type SceneState = Record<string, unknown>;

/**
 * Konsepte özel KALICI veri (yayınlar arası, SQLite). Senkron okunur; yazmalar arka planda toplu kaydedilir.
 * Kalıcılık kapalıysa bellek içi çalışır (yayın bitince silinir). Değerler JSON'a çevrilebilir olmalı.
 */
export interface ConceptStore {
  /** Oyuncunun bu konseptteki kalıcı verisi (ör. kedisinin cinsi, büyüklüğü). Yoksa undefined. */
  getPlayer<T>(playerKey: string): T | undefined;
  setPlayer<T>(playerKey: string, data: T): void;
  /** Konseptin genel kalıcı durumu (ör. sokakta açılmış süslemeler). */
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T): void;
}

export interface ConceptContext {
  /** Kalıcı konsept verisi (yayınlar arası) */
  readonly store: ConceptStore;
  /** Mahalle (tüm konseptleri saran kalıcı dünya) durumu; kapalıysa null */
  mahalle(): MahalleView | null;
  /** config/concepts.json → options.<id> ile birleşmiş konsept ayarları */
  readonly options: Readonly<Record<string, unknown>>;
  readonly log: Logger;
  now(): number;
  /** Tek seferlik efekt komutu (renderer'a) */
  effect(e: Effect): void;
  /** Büyük ekran duyurusu */
  announce(text: string): void;
  /** Tekil lider rolünü (ör. HALAY BAŞI) belirli süre kilitle (K5 hediyesi gibi) */
  lockLead(playerKey: string, ms: number): void;
  /** Sahnedeki oyuncular (sıra = sahne sırası) */
  stage(): readonly Player[];
  player(key: string): Player | undefined;
}

export interface Concept {
  id: string;
  displayName: string;
  /** Katılım komutları (küçük harf), ör. ['halay', 'h', '1'] */
  joinKeywords: string[];
  roles: RoleDef[];
  /** Tekil lider rolünün adı (ör. "Halay Başı") */
  leadRoleName: string;
  /** Mahalledeki köşesinin adı (ör. "Meydan", "Kedi Sokağı"). Yoksa displayName kullanılır. */
  cornerName?: string;
  /** Rütbe id → konsepte özel ad (ör. aday → "Halay Başı Adayı", lider → "Ağa") */
  rankNames: Record<string, string>;
  /** true ise çekirdeğin periyodik beğeni düellosu bu köşe aktifken başlamaz (ör. maçın kendi takım rekabeti var). */
  suppressCoreDuel?: boolean;
  /** Dönüşümlü çağrı metinleri ({kalan}, {hedef}, {toplam} yer tutucuları) */
  ctaTexts: string[];
  /** Ekranda sabit yazan hediye etkileri (kumar algısı olmasın: her etki önceden bilinir) */
  giftLegend: string[];

  setup(ctx: ConceptContext): Promise<void>;
  onJoin(p: Player): void;
  onLikeBurst(total: number, rate: number): void;
  onLikeGoal(goalIndex: number): void;
  onGift(p: Player, tier: number, units: number): void;
  /** Seri devam ederken (puan yok), sadece görsel */
  onGiftCombo?(p: Player, tier: number, repeat: number): void;
  onFollow(p: Player): void;
  onShare(p: Player): void;
  onLeadChange?(p: Player | null): void;
  /**
   * Oy/takım/katılım komutu olmayan sohbet satırı (küçük harfe çevrilmiş, tr). Konsepte özel komutlar için
   * (ör. kedi: "cins sarman"). Metni ekranda GÖSTERME (§11); yalnızca tanınan komutlara tepki ver.
   * `true` dönerse çekirdek oyuncuyu katılım komutu yazmış gibi oyuna alır (ör. maç: "mor" → takım seç + katıl).
   */
  onChat?(p: Player, text: string): boolean | void;
  onRainChange?(active: boolean): void;
  tick(dtMs: number): SceneState;
  teardown(): Promise<void>;
}

/** Bir konsept klasörünün `export default` değeri. */
export interface ConceptModule {
  id: string;
  displayName: string;
  /** (opsiyonel) Mahalle köşe adı — konsept aktif değilken de harita/oylamada kullanılır. Yoksa Concept.cornerName / displayName. */
  cornerName?: string;
  create(): Concept;
}
