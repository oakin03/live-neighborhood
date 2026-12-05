import type { VoteConfig } from '../config/types.js';
import type { VoteView, VotePhase } from '../shared/protocol.js';
import { weightedIndex, type Rng, defaultRng } from '../util/random.js';
import type { Logger } from '../util/log.js';

/**
 * Konsept oylaması (şartname §9).
 * - `intervalMinutes` dolunca aktif konsept hariç aday seçilir, oylama kartı açılır.
 * - Kişi başı 1 yorum oyu (son oy geçerli). Beğeni ve hediye ağırlıkları ayrı çubuklarda, şeffaf.
 * - `minVotesToSwitch` sağlanmazsa mevcut konsept devam eder, `retryMinutesOnInsufficient` sonra tekrar.
 * - Açık konsept sayısı `minEnabledConcepts`'ten azsa otomatik devre dışı kalır.
 * - Aralık yayın öncesi/sırasında operatörce değiştirilebilir (`setIntervalMinutes`, 1–180 dk); sonraki oylama
 *   mevcut köşenin başlangıcına göre yeniden kurulur. `autoRotate=false` → otomatik oylama yok (tek köşede kal).
 */

export interface VoteDeps {
  enabledIds(now: number): string[];
  activeId(): string | null;
  displayName(id: string): string;
  weight(id: string): number;
  /** (opsiyonel) Adayın oy için kabul edilen ek adları (ör. mahalle köşe adı "Meydan", "Kedi Sokağı") */
  aliases?(id: string): string[];
  /** Konsept değişimini başlat */
  onWinner(id: string): void;
  onResult?(r: {
    candidates: string[];
    winner: string | null;
    totalVotes: number;
    at: number;
    /** Aday bazında yorum/beğeni/hediye oyu (Komuta Merkezi) */
    tally?: { chat: number[]; like: number[]; gift: number[]; total: number[] };
    /** Yorumla oy veren kişi sayısı */
    voters?: number;
  }): void;
  onStart?(candidates: string[]): void;
  rng?: Rng;
  log?: Logger;
}

export const DISABLED_MESSAGE = 'Oylama: en az 2 konsept gerekli';
export const MIN_INTERVAL_MINUTES = 1;
export const MAX_INTERVAL_MINUTES = 180;
/** canlı değişiklikte yeni zaman geçmişte kalırsa oylama bu kadar sonra açılır */
export const RESCHEDULE_GRACE_MS = 30_000;

/** Geçerli aralık mı (1–180 dk, sonlu sayı) */
export function validIntervalMinutes(m: unknown): m is number {
  return typeof m === 'number' && Number.isFinite(m) && m >= MIN_INTERVAL_MINUTES && m <= MAX_INTERVAL_MINUTES;
}

export class VoteScheduler {
  phase: VotePhase = 'idle';
  nextVoteAt: number;
  candidates: string[] = [];
  private chatVotes = new Map<string, number>();
  private likeVotes: number[] = [];
  private giftVotes: number[] = [];
  endsAt = 0;
  private resultUntil = 0;
  winner: string | null = null;
  message: string | null = null;
  readonly history: string[] = [];
  private disabledLogged = false;
  private rrIndex = 0;
  /** her köşenin oynama süresi (dk) — config varsayılanı, operatör değiştirebilir */
  intervalMinutes: number;
  /** false: zamanlayıcı oylama açmaz (operatör "Şimdi oylama" ile yine açabilir) */
  autoRotate = true;
  /** mevcut köşenin başladığı an (aralık değişince sonraki oylama buna göre kurulur) */
  cornerStartedAt: number;

  constructor(
    private readonly cfg: VoteConfig,
    private readonly deps: VoteDeps,
    now: number,
  ) {
    this.intervalMinutes = cfg.intervalMinutes;
    this.cornerStartedAt = now;
    this.nextVoteAt = now + this.intervalMs;
    this.refreshEnabled(now);
  }

  private get intervalMs(): number {
    return this.intervalMinutes * 60_000;
  }

  /**
   * Aralığı canlı değiştir (1–180 dk). Boşta iken sonraki oylama = köşe başlangıcı + yeni aralık;
   * o an geçmişte kaldıysa kısa bir gecikmeyle (30 sn) açılır. Oylama sürerken sadece sonraki turları etkiler.
   * Geçersiz değerde false.
   */
  setIntervalMinutes(minutes: number, now: number): boolean {
    if (!validIntervalMinutes(minutes)) return false;
    this.intervalMinutes = Math.round(minutes * 10) / 10;
    if (this.phase === 'idle') this.reschedule(now);
    return true;
  }

  /** Otomatik köşe değişimini aç/kapat. Açılınca sonraki oylama köşe başlangıcına göre yeniden kurulur. */
  setAutoRotate(on: boolean, now: number): void {
    if (this.autoRotate === on) return;
    this.autoRotate = on;
    if (on && this.phase === 'idle') this.reschedule(now);
  }

  private reschedule(now: number): void {
    const at = this.cornerStartedAt + this.intervalMs;
    this.nextVoteAt = at > now ? at : now + RESCHEDULE_GRACE_MS;
  }

  private get rng(): Rng {
    return this.deps.rng ?? defaultRng;
  }

  /** En az 2 konsept yoksa devre dışı. Konfigürasyon değişince tekrar etkinleşebilir. */
  private refreshEnabled(now: number): boolean {
    const n = this.deps.enabledIds(now).length;
    const min = Math.max(2, this.cfg.minEnabledConcepts);
    if (n < min) {
      if (this.phase !== 'disabled') {
        this.phase = 'disabled';
        this.message = DISABLED_MESSAGE;
        this.candidates = [];
      }
      if (!this.disabledLogged) {
        this.deps.log?.info(`Oylama devre dışı: ${n} konsept açık, en az ${min} gerekli (config/concepts.json → enabled).`);
        this.disabledLogged = true;
      }
      return false;
    }
    if (this.phase === 'disabled') {
      this.phase = 'idle';
      this.message = null;
      this.disabledLogged = false;
      this.nextVoteAt = now + this.intervalMs;
    }
    return true;
  }

  get active(): boolean {
    return this.phase === 'voting';
  }

  /** Aktif konsept değiştiğinde (manuel geçiş vb.) sayacı sıfırla. */
  resetTimer(now: number): void {
    this.cornerStartedAt = now;
    this.nextVoteAt = now + this.intervalMs;
  }

  pickCandidates(now: number): string[] {
    const active = this.deps.activeId();
    const enabled = this.deps.enabledIds(now).filter((id) => id !== active);
    // Son `cooldownSameConcept` kazanan aday olamaz (0 = kısıt yok; slice(-0) tüm geçmişi döndürürdü)
    const cd = this.cfg.cooldownSameConcept;
    const recent = new Set(cd > 0 ? this.history.slice(-cd) : []);
    let pool = enabled.filter((id) => !recent.has(id));
    if (pool.length === 0) pool = enabled; // kısıt çok darsa gevşet
    const count = Math.min(this.cfg.candidates, pool.length);
    if (this.cfg.selection === 'round-robin') {
      const out: string[] = [];
      for (let i = 0; i < count; i++) out.push(pool[(this.rrIndex + i) % pool.length] as string);
      this.rrIndex = (this.rrIndex + count) % Math.max(1, pool.length);
      return out;
    }
    const left = [...pool];
    const out: string[] = [];
    while (out.length < count && left.length) {
      const weights = left.map((id) => (this.cfg.selection === 'weighted-random' ? this.deps.weight(id) : 1));
      const i = weightedIndex(weights, this.rng);
      out.push(left.splice(i, 1)[0] as string);
    }
    return out;
  }

  /** Oylamayı başlat (zamanlayıcı veya operatör). */
  start(now: number): boolean {
    if (!this.refreshEnabled(now)) return false;
    if (this.phase === 'voting') return false;
    const cands = this.pickCandidates(now);
    if (cands.length === 0) return false;
    this.candidates = cands;
    this.chatVotes = new Map();
    this.likeVotes = cands.map(() => 0);
    this.giftVotes = cands.map(() => 0);
    this.phase = 'voting';
    this.endsAt = now + this.cfg.voteDurationSeconds * 1000;
    this.winner = null;
    this.message = null;
    this.deps.onStart?.(cands);
    return true;
  }

  /** Operatör iptali: mevcut konsept devam eder. */
  cancel(now: number): void {
    if (this.phase !== 'voting' && this.phase !== 'result') return;
    this.phase = 'idle';
    this.candidates = [];
    this.message = null;
    this.winner = null;
    this.nextVoteAt = now + this.intervalMs;
  }

  /**
   * Oylama sırasında yorum. Kurallar:
   *  - Yorumdaki ilk geçerli rakam (1..aday sayısı) → o adaya oy ("1", "1️⃣", "bence 2").
   *  - Aday id'si, görünen adı veya takma adı (mahalle köşe adı) → o adaya oy ("kedi", "meydan", "kedi sokagi").
   *  - Sadece rakamdan oluşan yorum (ör. aralık dışı "7") oy sayılmasa da TÜKETİLİR: oylama sırasında
   *    çıplak rakam asla katılım komutu olarak işlenmez.
   * Tüketildiyse true (GameCore yorumu başka amaçla işlemez).
   */
  handleChat(userKey: string, text: string): boolean {
    if (this.phase !== 'voting') return false;
    const idx = this.parseVote(text);
    if (idx === null) return isBareDigits(text);
    this.chatVotes.set(userKey, idx); // son oy geçerli
    return true;
  }

  parseVote(text: string): number | null {
    const t = foldTr(text ?? '');
    for (const ch of t) {
      if (ch >= '1' && ch <= '9') {
        const n = Number(ch);
        if (n <= this.candidates.length) return n - 1;
      }
    }
    for (let i = 0; i < this.candidates.length; i++) {
      const id = this.candidates[i] as string;
      const names = [id, this.deps.displayName(id), ...(this.deps.aliases?.(id) ?? [])];
      for (const n of names) {
        const f = foldTr(n).trim();
        if (f && t.includes(f)) return i;
      }
    }
    return null;
  }

  /** Oy vermiş kişinin beğenileri adayına ayrı çubuk olarak eklenir. */
  addLikes(userKey: string | undefined, count: number): void {
    if (this.phase !== 'voting' || !this.cfg.allowLikeBoost || !userKey) return;
    const idx = this.chatVotes.get(userKey);
    if (idx === undefined) return;
    this.likeVotes[idx] = (this.likeVotes[idx] as number) + count * this.cfg.likeVoteWeight;
  }

  /** Oy vermiş kişinin hediyesi, kademe ağırlığıyla adayına eklenir (ayrı çubuk). */
  addGift(userKey: string, tier: number, count = 1): void {
    if (this.phase !== 'voting') return;
    const idx = this.chatVotes.get(userKey);
    if (idx === undefined) return;
    const w = this.cfg.giftVoteWeightPerTier[tier] ?? 0;
    this.giftVotes[idx] = (this.giftVotes[idx] as number) + w * count;
  }

  tallies(): { chat: number[]; like: number[]; gift: number[]; total: number[] } {
    const chat = this.candidates.map(() => 0);
    for (const idx of this.chatVotes.values()) chat[idx] = (chat[idx] as number) + 1;
    const like = this.likeVotes.map((v) => Math.round(v * 100) / 100);
    const gift = [...this.giftVotes];
    const total = chat.map((c, i) => c + (like[i] as number) + (gift[i] as number));
    return { chat, like, gift, total };
  }

  /** Sonucu hesapla. Kazanan yoksa null. */
  resolve(now: number): string | null {
    const tally = this.tallies();
    const { chat, total } = tally;
    const sum = total.reduce((a, b) => a + b, 0);
    let winner: string | null = null;
    if (sum >= this.cfg.minVotesToSwitch && sum > 0) {
      let best = 0;
      for (let i = 1; i < total.length; i++) {
        const better =
          (total[i] as number) > (total[best] as number) || ((total[i] as number) === (total[best] as number) && (chat[i] as number) > (chat[best] as number));
        if (better) best = i;
      }
      winner = this.candidates[best] ?? null;
    }
    this.winner = winner;
    this.phase = 'result';
    this.resultUntil = now + this.cfg.resultSeconds * 1000;
    if (winner) {
      this.message = `Kazanan: ${this.deps.displayName(winner)}!`;
      this.history.push(winner);
      if (this.history.length > 50) this.history.splice(0, this.history.length - 50);
      this.nextVoteAt = now + this.intervalMs;
    } else {
      this.message = 'Oylar yetersiz, şimdilik devam!';
      this.nextVoteAt = now + this.cfg.retryMinutesOnInsufficient * 60_000;
    }
    this.deps.onResult?.({ candidates: [...this.candidates], winner, totalVotes: Math.round(sum * 100) / 100, at: now, tally, voters: this.chatVotes.size });
    return winner;
  }

  tick(now: number, allowed = true): void {
    if (!this.refreshEnabled(now)) return;
    if (this.phase === 'idle' && now >= this.nextVoteAt) {
      if (!this.autoRotate) return; // tek köşede kal: zaman dolsa da oylama açılmaz
      if (allowed) this.start(now);
      else this.nextVoteAt = now + 30_000;
    } else if (this.phase === 'voting' && now >= this.endsAt) {
      this.resolve(now);
    } else if (this.phase === 'result' && now >= this.resultUntil) {
      const w = this.winner;
      this.phase = 'idle';
      this.candidates = [];
      this.message = null;
      if (w) this.deps.onWinner(w);
    }
  }

  view(now: number): VoteView {
    const t = this.tallies();
    return {
      phase: this.phase,
      candidates: this.candidates.map((id, i) => ({
        id,
        name: this.deps.displayName(id),
        chat: t.chat[i] ?? 0,
        like: t.like[i] ?? 0,
        gift: t.gift[i] ?? 0,
        total: Math.round((t.total[i] ?? 0) * 100) / 100,
      })),
      endsAt: this.endsAt,
      countdown: this.phase === 'voting' && this.endsAt - now <= this.cfg.countdownSeconds * 1000,
      winner: this.winner,
      message: this.message,
      giftNotice: this.cfg.giftVoteWeightPerTier.some((w) => w > 0),
    };
  }
}

/** Türkçe küçük harf + aksan katlama (ç→c, ğ→g, ı→i, ö→o, ş→s, ü→u): "Kedi Sokağı" ≈ "kedi sokagi". */
export function foldTr(s: string): string {
  return s
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, (c) => FOLD[c] ?? c)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}
const FOLD: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** "1", " 2 ", "3️⃣", "#1" gibi sadece rakamdan oluşan yorum */
export function isBareDigits(text: string): boolean {
  const t = (text ?? '').replace(/[\uFE0F\u20E3#.!\s]/g, '');
  return t.length > 0 && /^\d+$/.test(t);
}
