import type { ModerationConfig } from '../config/types.js';

/**
 * Nick temizleme ve küfür/hakaret filtresi (şartname §11).
 * - Emoji / görünmez karakterler kırpılır, en fazla N karakter, sonu "…".
 * - Harf değiştirme varyantları (a→@, ı→1 ...), boşluklu yazım ve harf uzatma yakalanır.
 * - Yasaklı nick → "İzleyici####" (anahtardan türeyen sabit numara).
 */

// Görünmez / biçim karakterleri, birleştirici işaretler, değişken seçiciler, ZWJ vb.
// Hangul dolgu karakterleri (U+115F, U+1160, U+3164, U+FFA0) harf sayılır ama görünmez: "boş nick" hilesi.
// biome-ignore lint/suspicious/noMisleadingCharacterClass: değişken seçiciler / dolgu karakterleri tek tek silinmek isteniyor
const INVISIBLE = /[\p{Cf}\p{Cc}\p{Zl}\p{Zp}​-‏⁠-⁤︀-️ᅟᅠㅤﾠ\u{E0000}-\u{E007F}]/gu;
// biome-ignore lint/suspicious/noMisleadingCharacterClass: tuş kapağı (U+20E3) tek başına silinmek isteniyor
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}⃣]/gu;
// İzin verilen: harfler (Türkçe dahil), rakamlar, birkaç ayraç
const DISALLOWED = /[^\p{L}\p{N} ._\-']/gu;
// Zalgo vb. aşırı birleştirici işaretler
const COMBINING = /\p{M}+/gu;

export class Moderation {
  private readonly leet: Map<string, string>;
  private readonly substrings: { plain: string; collapsed: string }[];
  private readonly words: Set<string>;
  private readonly allow: string[];
  private readonly allowCollapsed: string[];

  constructor(private readonly cfg: ModerationConfig) {
    this.leet = new Map(Object.entries(cfg.leetMap).map(([k, v]) => [k.toLocaleLowerCase('tr'), v]));
    this.substrings = cfg.bannedSubstrings.map((w) => {
      const plain = this.compact(w);
      return { plain, collapsed: collapseRepeats(plain) };
    });
    this.allow = (cfg.allowSubstrings ?? [])
      .map((w) => this.compact(w))
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    this.allowCollapsed = this.allow.map(collapseRepeats);
    this.words = new Set<string>();
    for (const w of cfg.bannedWords) {
      const c = this.compact(w);
      this.words.add(c);
      this.words.add(collapseRepeats(c));
    }
  }

  /** Görünür nick'i temizler: emoji/görünmez karakter yok, uzunluk sınırı, boşluk sadeleştirme. */
  cleanNick(raw: string): string {
    let s = (raw ?? '').normalize('NFC');
    s = s.replace(INVISIBLE, '').replace(EMOJI, '').replace(COMBINING, '');
    s = s.normalize('NFC').replace(DISALLOWED, '');
    s = s.replace(/\s+/g, ' ').trim();
    const chars = Array.from(s);
    const max = this.cfg.nick.maxLength;
    if (chars.length > max) {
      const ell = this.cfg.nick.ellipsis;
      s =
        chars
          .slice(0, Math.max(1, max - Array.from(ell).length))
          .join('')
          .trimEnd() + ell;
    }
    return s;
  }

  /** Karşılaştırma biçimi: küçük harf (tr), leet → harf, aksan katlama, sadece harf/rakam. */
  normalizeForMatch(text: string): string {
    const lower = (text ?? '').normalize('NFC').toLocaleLowerCase('tr');
    let out = '';
    for (const ch of lower) out += this.leet.get(ch) ?? ch;
    // Kalan aksanları kaldır (ör. "â" tablo dışıysa)
    return out.normalize('NFD').replace(COMBINING, '').normalize('NFC');
  }

  private compact(text: string): string {
    return this.normalizeForMatch(text).replace(/[^\p{L}\p{N}]/gu, '');
  }

  /**
   * `hay` içinde `needle` masum bir sözcüğe (allowSubstrings) "yaslanmadan" geçiyor mu?
   * Bir geçiş, masum sözcüğün İÇİNDE başlıyorsa mazur sayılır: "a[şık]ım" → "asikim" ⊃ "sikim",
   * "ı[şık]ım" → "isikim" ⊃ "sikim", "a[şık]tır" ⊃ "siktir". Sadece tek bir sözcük (token) içinde uygulanır.
   */
  private hasUnexcused(hay: string, needle: string, allow: readonly string[]): boolean {
    if (!needle) return false;
    for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
      let excused = false;
      for (const a of allow) {
        for (let j = hay.indexOf(a); j >= 0 && j < i; j = hay.indexOf(a, j + 1)) {
          if (i < j + a.length) {
            excused = true;
            break;
          }
        }
        if (excused) break;
      }
      if (!excused) return true;
    }
    return false;
  }

  /** Birden çok sözcüğe yayılan (ör. "s i k t i r", "or ospu") geçiş var mı? */
  private static spansTokens(hay: string, tokenOf: readonly number[], needle: string): boolean {
    if (!needle) return false;
    for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
      if (tokenOf[i] !== tokenOf[i + needle.length - 1]) return true;
    }
    return false;
  }

  /** Metin yasaklı ifade içeriyor mu? (boşluklu/noktalı yazım, leet ve harf uzatma dahil) */
  containsBanned(text: string): boolean {
    if (!text) return false;
    const norm = this.normalizeForMatch(text);
    const tokens = norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    // birleşik metin + her karakterin hangi sözcükten geldiği (düz ve harf uzatması katlanmış)
    let compact = '';
    let collapsed = '';
    const tokOf: number[] = [];
    const tokOfC: number[] = [];
    tokens.forEach((tok, ti) => {
      for (const ch of tok) {
        compact += ch;
        for (let k = 0; k < ch.length; k++) tokOf.push(ti);
        if (collapsed.slice(-ch.length) !== ch) {
          collapsed += ch;
          for (let k = 0; k < ch.length; k++) tokOfC.push(ti);
        }
      }
    });
    for (const s of this.substrings) {
      for (const tok of tokens) {
        if (this.hasUnexcused(tok, s.plain, this.allow) || this.hasUnexcused(collapseRepeats(tok), s.collapsed, this.allowCollapsed)) return true;
      }
      if (Moderation.spansTokens(compact, tokOf, s.plain) || Moderation.spansTokens(collapsed, tokOfC, s.collapsed)) return true;
    }
    if (this.words.has(compact) || this.words.has(collapsed)) return true;
    // Kelime bazlı kontrol (ayraçlarla bölünmüş tokenlar)
    for (const tok of norm.split(/[^\p{L}\p{N}]+/u)) {
      if (!tok) continue;
      if (this.words.has(tok) || this.words.has(collapseRepeats(tok))) return true;
    }
    // Tek harflerin boşlukla yazılması: "s i k" → tek harfli token dizilerini birleştir
    const singles = norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    let run = '';
    for (const tok of singles) {
      if (Array.from(tok).length === 1) run += tok;
      else {
        if (run && this.words.has(collapseRepeats(run))) return true;
        run = '';
      }
    }
    if (run && this.words.has(collapseRepeats(run))) return true;
    return false;
  }

  /** Yasaklı nick yerine gösterilecek sabit takma ad. */
  fallbackNick(key: string): string {
    const digits = this.cfg.nick.fallbackDigits;
    const mod = 10 ** digits;
    const n = hashString(key) % mod;
    return `${this.cfg.nick.fallbackPrefix}${String(n).padStart(digits, '0')}`;
  }

  /** Nick'i temizler; boş veya yasaklı ise yedek ad döner. */
  displayNick(rawNick: string, key: string): string {
    const cleaned = this.cleanNick(rawNick);
    if (Array.from(cleaned.replace(/[ ._\-'…]/g, '')).length < this.cfg.nick.minVisibleChars) return this.fallbackNick(key);
    if (this.containsBanned(rawNick) || this.containsBanned(cleaned)) return this.fallbackNick(key);
    return cleaned;
  }
}

/** "siiiiktir" → "siktir" */
export function collapseRepeats(s: string): string {
  return s.replace(/(.)\1+/gu, '$1');
}

/** FNV-1a 32-bit */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
