import type { ObsConfig } from './config.js';
import { currentAndNext, type HostConfig, type ParsedSession, type SessionWindow } from './Schedule.js';

/**
 * Yayıncı oturumu ve hatırlatmalar. Amaç: yayıncının yayında GERÇEKTEN var olmasını kolaylaştırmak
 * (selam ver, konuş, mola ver, fazla uzatma). Hiçbir hatırlatma ekrana kendiliğinden yazılmaz ve
 * yayıncı varmış gibi göstermez; sadece yayıncıya (panel/telefon) gösterilir.
 *
 * Saf durum makinesi: saat dışarıdan verilir, OBS'e yapılacak işlemler `tick()` dönüşüyle istenir.
 */

export type NoticeKind = 'reminder' | 'idle' | 'break' | 'maxSession' | 'preSession' | 'hostCheck';
export interface Notice {
  kind: NoticeKind;
  text: string;
  since: number;
}

export type HostAction = { type: 'obs.start'; reason: string } | { type: 'obs.stop'; reason: string };

export interface SessionRecord {
  startedAt: number;
  endedAt: number;
  by: 'host' | 'auto' | 'obs';
  plannedId: string | null;
  hostActions: number;
  remindersAcked: number;
  endReason: string;
}

export class HostSession {
  active = false;
  startedAt = 0;
  by: SessionRecord['by'] = 'host';
  plannedId: string | null = null;
  hostActions = 0;
  remindersAcked = 0;
  lastHostAt = 0;
  private reminderDueAt = 0;
  private reminderIdx = 0;
  private breakDueAt = 0;
  private autoWindowKey = '';
  private stopRequested = false;
  private lastObs: boolean | null = null;

  constructor(
    private host: HostConfig,
    private sessions: ParsedSession[],
    private tz: string,
    private obs: Pick<ObsConfig, 'enabled' | 'autoStart' | 'autoStartRequireHostMinutes' | 'autoStopAtEnd' | 'unattendedStopMinutes'>,
    private onEnd: (r: SessionRecord) => void = () => {},
  ) {}

  private planned(now: number): { current: SessionWindow | null; next: SessionWindow | null } {
    return this.sessions.length ? currentAndNext(this.sessions, this.tz, now) : { current: null, next: null };
  }

  start(now: number, by: SessionRecord['by'] = 'host'): boolean {
    if (this.active) return false;
    this.active = true;
    this.startedAt = now;
    this.by = by;
    this.plannedId = this.planned(now).current?.id ?? null;
    this.hostActions = 0;
    this.remindersAcked = 0;
    this.lastHostAt = by === 'auto' ? 0 : now;
    this.reminderDueAt = now + this.host.reminderEveryMinutes * 60_000;
    this.breakDueAt = now + this.host.breakEveryMinutes * 60_000;
    this.stopRequested = false;
    if (by !== 'auto') this.hostActions = 1;
    return true;
  }

  end(now: number, reason = 'yayıncı bitirdi'): SessionRecord | null {
    if (!this.active) return null;
    this.active = false;
    const r: SessionRecord = {
      startedAt: this.startedAt,
      endedAt: now,
      by: this.by,
      plannedId: this.plannedId,
      hostActions: this.hostActions,
      remindersAcked: this.remindersAcked,
      endReason: reason,
    };
    this.onEnd(r);
    return r;
  }

  /** Yayıncı panelden bir şey yaptı (komut, duyuru, onay…) */
  touch(now: number): void {
    this.lastHostAt = now;
    if (this.active) this.hostActions++;
  }

  /** Hatırlatmayı "yaptım" ile kapat */
  ack(now: number, kind: NoticeKind = 'reminder'): void {
    this.touch(now);
    if (kind === 'reminder') {
      this.remindersAcked++;
      this.reminderDueAt = now + this.host.reminderEveryMinutes * 60_000;
      this.reminderIdx = (this.reminderIdx + 1) % Math.max(1, this.host.reminders.length);
    } else if (kind === 'break') {
      this.breakDueAt = now + this.host.breakEveryMinutes * 60_000;
    }
  }

  notices(now: number): Notice[] {
    const out: Notice[] = [];
    const h = this.host;
    if (!this.active) {
      const next = this.planned(now).next;
      if (next && h.preSessionNoticeMinutes > 0 && next.start - now <= h.preSessionNoticeMinutes * 60_000)
        out.push({
          kind: 'preSession',
          text: `📅 Planlı yayın ${Math.max(1, Math.ceil((next.start - now) / 60_000))} dk sonra (${next.id})`,
          since: next.start - h.preSessionNoticeMinutes * 60_000,
        });
      return out;
    }
    if (this.by === 'auto' && this.lastHostAt === 0)
      out.push({ kind: 'hostCheck', text: '🙋 Yayın otomatik açıldı — buradaysan herhangi bir butona dokun', since: this.startedAt });
    if (h.reminderEveryMinutes > 0 && h.reminders.length && now >= this.reminderDueAt)
      out.push({ kind: 'reminder', text: h.reminders[this.reminderIdx % h.reminders.length] ?? '', since: this.reminderDueAt });
    if (h.idleWarnMinutes > 0 && this.lastHostAt > 0 && now - this.lastHostAt >= h.idleWarnMinutes * 60_000)
      out.push({
        kind: 'idle',
        text: `⏱️ ${Math.floor((now - this.lastHostAt) / 60_000)} dk'dır panelde işlem yok — yayında mısın?`,
        since: this.lastHostAt + h.idleWarnMinutes * 60_000,
      });
    if (h.breakEveryMinutes > 0 && now >= this.breakDueAt)
      out.push({ kind: 'break', text: '☕ Uzun süredir yayındasın: su iç, kısa ara ver (mola ekranını uzun tutma)', since: this.breakDueAt });
    if (h.maxSessionMinutes > 0 && now - this.startedAt >= h.maxSessionMinutes * 60_000)
      out.push({
        kind: 'maxSession',
        text: `🛑 ${Math.round(h.maxSessionMinutes / 60)} saati geçtin — yayını güzel bir finalle bitirmeyi düşün`,
        since: this.startedAt + h.maxSessionMinutes * 60_000,
      });
    return out;
  }

  /**
   * Zaman ilerletir. `obsStreaming`: OBS durumu (bilinmiyorsa null). OBS'e yapılacak işlemleri döndürür.
   * Otomatik başlatma yalnızca obs.enabled && obs.autoStart ise ve planlı pencerenin ilk 5 dakikasındadır.
   */
  tick(now: number, obsStreaming: boolean | null): HostAction[] {
    const acts: HostAction[] = [];
    const o = this.obs;
    // OBS'te elle başlatılan yayın = yayıncı işlemi
    const prev = this.lastObs;
    this.lastObs = obsStreaming;
    if (obsStreaming === true && prev !== true && !this.active) this.start(now, 'obs');
    if (obsStreaming === false && prev === true && this.active && (this.by === 'obs' || this.by === 'auto' || this.stopRequested))
      this.end(now, this.stopRequested ? 'otomatik durdurma' : 'OBS yayını durdu');
    if (!o.enabled) return acts;

    const { current } = this.planned(now);
    if (o.autoStart && !this.active && current && obsStreaming === false) {
      const key = `${current.id}@${current.start}`;
      if (this.autoWindowKey !== key && now - current.start < 5 * 60_000) {
        this.autoWindowKey = key;
        this.start(now, 'auto');
        acts.push({ type: 'obs.start', reason: `planlı oturum: ${current.id}` });
        return acts;
      }
    }
    if (!this.active || this.stopRequested) return acts;
    const stop = (reason: string) => {
      this.stopRequested = true;
      acts.push({ type: 'obs.stop', reason });
    };
    if (this.by === 'auto' && this.lastHostAt === 0 && o.autoStartRequireHostMinutes > 0 && now - this.startedAt >= o.autoStartRequireHostMinutes * 60_000)
      stop(`otomatik açılan yayında ${o.autoStartRequireHostMinutes} dk içinde yayıncı görünmedi`);
    else if (o.unattendedStopMinutes > 0 && this.lastHostAt > 0 && now - this.lastHostAt >= o.unattendedStopMinutes * 60_000)
      stop(`${o.unattendedStopMinutes} dk boyunca yayıncı işlemi yok (gözetimsiz yayın emniyeti)`);
    else if (o.autoStopAtEnd && this.plannedId) {
      const w = this.planned(this.startedAt).current;
      if (w && w.id === this.plannedId && now >= w.end) stop(`planlı oturum bitti: ${w.id}`);
    }
    return acts;
  }

  view(now: number) {
    const { current, next } = this.planned(now);
    return {
      active: this.active,
      startedAt: this.startedAt || null,
      by: this.by,
      plannedId: this.plannedId,
      elapsedSec: this.active ? Math.round((now - this.startedAt) / 1000) : 0,
      lastHostAgoSec: this.lastHostAt ? Math.round((now - this.lastHostAt) / 1000) : null,
      hostActions: this.hostActions,
      remindersAcked: this.remindersAcked,
      nextReminderInSec: this.active && this.host.reminderEveryMinutes > 0 ? Math.max(0, Math.round((this.reminderDueAt - now) / 1000)) : null,
      notices: this.notices(now),
      planned: { current, next },
    };
  }
}
