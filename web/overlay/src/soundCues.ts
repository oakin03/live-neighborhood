import type { Effect, Snapshot } from '../../../src/shared/protocol.js';
import type { AudioManager } from './audio.js';
import { comboSemis } from './soundRules.js';

/**
 * Çekirdek / HUD olayları → ses (docs/ses-tasarimi.md §4). Konsepte özel sesler sahnelerde
 * (`ctx.audio.play('<köşe anahtarı>')`); burası yalnızca her köşede ortak olanları çalar.
 *  - efektler: gift → gift1..5, ribbon → follow, share → share, member → toast, goal, combo (adım başına +1 yarım ses),
 *    voteStart / voteResult, duelEnd  (announce ve mahalleLevel main.ts'de: duyuru tekrarını o eler)
 *  - durum farkları: yeni sahne karakteri → join, kalp yağmuru → rain, düello başladı → duel_start, mola → pause_on/off,
 *    oylamanın son 10 sn'si → vote_tick (son 3 sn vote_tick_final), köşe geçişi kapanışı → whoosh,
 *    bağlantı > 5 sn koptuktan sonra geri geldi → reconnect
 */
export class SoundCues {
  private readonly seen = new Set<string>();
  private sceneId = '';
  private stageReady = false;
  private rain = false;
  private duel = false;
  private paused: boolean | null = null;
  private lastSec = -1;
  private transPhase = '';
  private downSince = 0;
  private wasConnected = false;
  private readonly combo = new Map<string, { step: number; at: number }>();

  constructor(private readonly audio: AudioManager) {}

  effect(e: Effect): void {
    const a = this.audio;
    switch (e.name) {
      case 'gift':
        if (e.tier) a.play(`gift${Math.max(1, Math.min(5, e.tier))}`);
        break;
      case 'ribbon':
        a.play('follow');
        break;
      case 'share':
        a.play('share');
        break;
      case 'member':
        a.play('toast');
        break;
      case 'goal':
        a.play('goal');
        break;
      case 'combo': {
        const k = e.k ?? '_';
        const now = performance.now();
        const c = this.combo.get(k);
        const step = c && now - c.at < 3000 ? c.step + 1 : 1;
        this.combo.set(k, { step, at: now });
        if (this.combo.size > 50) this.combo.clear();
        a.play('combo', { semis: comboSemis(step) });
        break;
      }
      case 'voteStart':
        a.play('vote_start');
        break;
      case 'voteResult':
        a.play('vote_result');
        break;
      case 'duelEnd':
        a.play('duel_end');
        break;
    }
  }

  /** Her kare: durum farklarından doğan sesler */
  frame(s: Snapshot | null, connected: boolean, now: number): void {
    const a = this.audio;
    // bağlantı
    if (!connected) {
      if (this.wasConnected) this.downSince = now;
      this.wasConnected = false;
    } else if (!this.wasConnected) {
      if (this.downSince && now - this.downSince > 5000) a.play('reconnect');
      this.wasConnected = true;
      this.downSince = 0;
    }
    if (!s) return;
    // aktiflik: sahne kalabalığı + beğeni hızı (kedi miyav bütçesi bu ölçekle 6 sn → 3 sn)
    a.activity(0.5 * Math.min(1, s.stage.length / 25) + 0.5 * Math.min(1, s.likes.rate / 6));
    const tempo = (s.scene as { tempo?: number } | null)?.tempo;
    if (typeof tempo === 'number' && s.conceptId === a.conceptId) a.tempo(tempo);

    // katılım: sahneye yeni gelen (köşe değişiminde ve ilk karede sayılmaz)
    if (s.conceptId !== this.sceneId) {
      this.sceneId = s.conceptId;
      this.seen.clear();
      this.stageReady = false;
    }
    let joined = false;
    for (const c of s.stage) {
      if (this.seen.has(c.k)) continue;
      this.seen.add(c.k);
      joined = true;
    }
    if (joined && this.stageReady && !s.transition) a.play('join');
    this.stageReady = true;
    if (this.seen.size > 2000) this.seen.clear();

    if (s.likes.rain && !this.rain) a.play('rain');
    this.rain = s.likes.rain;
    const duel = s.duel?.phase === 'running';
    if (duel && !this.duel) a.play('duel_start');
    this.duel = duel;
    if (this.paused !== null && s.paused !== this.paused) a.play(s.paused ? 'pause_on' : 'pause_off');
    this.paused = s.paused;

    if (s.vote?.countdown && s.vote.phase === 'voting') {
      const sec = Math.ceil((s.vote.endsAt - now) / 1000);
      if (sec !== this.lastSec && sec > 0) {
        this.lastSec = sec;
        a.play(sec <= 3 ? 'vote_tick_final' : 'vote_tick');
      }
    } else this.lastSec = -1;

    const ph = s.transition?.phase ?? '';
    if (ph === 'closing' && this.transPhase !== 'closing') a.play('whoosh');
    this.transPhase = ph;
  }
}
