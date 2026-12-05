import { existsSync, readFileSync } from 'node:fs';
import { run } from '../config/schema.js';
import { RemoteConfigError, scheduleShape } from './config.js';

/**
 * Planlı canlı yayın oturumları (config/schedule.json). Hatırlatma, istatistik ve (yalnızca açıkça izin verilirse)
 * OBS otomatik başlatma için kullanılır. Saat dilimi Intl ile hesaplanır (varsayılan Europe/Istanbul).
 */

export interface SessionDef {
  id: string;
  /** "pzt-cum", "cmt", "paz", "her gün", "mon", "*" … */
  days: string[];
  /** "HH:MM" */
  start: string;
  end: string;
}

export interface HostConfig {
  /** Yayıncıya "izleyicilere selam ver" gibi hatırlatma aralığı (dk, 0 = kapalı) */
  reminderEveryMinutes: number;
  reminders: string[];
  /** Panelde bu kadar dakika işlem yoksa uyarı (0 = kapalı) */
  idleWarnMinutes: number;
  /** Uzun oturumda mola hatırlatması (dk, 0 = kapalı) */
  breakEveryMinutes: number;
  /** Önerilen en uzun oturum (dk, 0 = sınırsız) — aşılınca "yayını bitir" önerisi */
  maxSessionMinutes: number;
  /** Planlı oturumdan kaç dk önce hatırlatma */
  preSessionNoticeMinutes: number;
  /** Panelden tek dokunuşla ekrana yazılan hazır yayıncı mesajları */
  quickMessages: string[];
}

export interface ScheduleConfig {
  timezone: string;
  sessions: SessionDef[];
  host: HostConfig;
}

export interface ParsedSession {
  id: string;
  /** 0=Pazar … 6=Cumartesi */
  days: Set<number>;
  startMin: number;
  endMin: number;
}

const DAY_NAMES: Record<string, number> = {
  paz: 0,
  pazar: 0,
  sun: 0,
  sunday: 0,
  pzt: 1,
  pts: 1,
  pazartesi: 1,
  mon: 1,
  monday: 1,
  sal: 2,
  sali: 2,
  tue: 2,
  tuesday: 2,
  car: 3,
  çar: 3,
  carsamba: 3,
  çarşamba: 3,
  wed: 3,
  wednesday: 3,
  per: 4,
  persembe: 4,
  perşembe: 4,
  thu: 4,
  thursday: 4,
  cum: 5,
  cuma: 5,
  fri: 5,
  friday: 5,
  cmt: 6,
  cumartesi: 6,
  sat: 6,
  saturday: 6,
};
const ALL = ['*', 'her gün', 'hergün', 'hergun', 'her gun', 'daily', 'everyday'];
const WEEKDAY = ['hafta içi', 'haftaici', 'hafta ici', 'weekdays'];
const WEEKEND = ['hafta sonu', 'haftasonu', 'weekend'];

const norm = (s: string) => s.trim().toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ç/g, 'c');

function dayIndex(name: string): number | undefined {
  const n = name.trim().toLocaleLowerCase('tr-TR');
  return DAY_NAMES[n] ?? DAY_NAMES[norm(n)];
}

/** Gün ifadesini 0..6 kümesine çevirir. Hatalıysa Error fırlatır. */
export function parseDays(items: string[]): Set<number> {
  const out = new Set<number>();
  for (const raw of items) {
    const s = raw.trim().toLocaleLowerCase('tr-TR');
    if (ALL.includes(s)) for (const d of [0, 1, 2, 3, 4, 5, 6]) out.add(d);
    else if (WEEKDAY.includes(s)) for (const d of [1, 2, 3, 4, 5]) out.add(d);
    else if (WEEKEND.includes(s)) for (const d of [0, 6]) out.add(d);
    else if (s.includes('-')) {
      const [a, b] = s.split('-');
      const from = dayIndex(a ?? '');
      const to = dayIndex(b ?? '');
      if (from === undefined || to === undefined) throw new Error(`gün aralığı anlaşılamadı: "${raw}"`);
      for (let d = from; ; d = (d + 1) % 7) {
        out.add(d);
        if (d === to) break;
      }
    } else {
      const d = dayIndex(s);
      if (d === undefined) throw new Error(`gün anlaşılamadı: "${raw}" (örn. pzt, sal, çar, per, cum, cmt, paz, "pzt-cum", "her gün")`);
      out.add(d);
    }
  }
  return out;
}

/** "HH:MM" → gün içi dakika. "24:00" gece yarısı olarak kabul edilir. */
export function parseHm(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) throw new Error(`saat "HH:MM" biçiminde olmalı: "${s}"`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) throw new Error(`geçersiz saat: "${s}"`);
  return h * 60 + min;
}

export function parseSessions(defs: SessionDef[]): ParsedSession[] {
  const ids = new Set<string>();
  return defs.map((d, i) => {
    if (ids.has(d.id)) throw new Error(`sessions[${i}].id tekrar ediyor: ${d.id}`);
    ids.add(d.id);
    const startMin = parseHm(d.start);
    const endMin = parseHm(d.end);
    if (startMin === endMin) throw new Error(`sessions[${i}]: başlangıç ve bitiş aynı olamaz`);
    return { id: d.id, days: parseDays(d.days), startMin, endMin };
  });
}

export function validateTimezone(tz: string): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    throw new Error(`geçersiz saat dilimi: ${tz}`);
  }
}

/** Saat dilimindeki yerel gün (0..6) ve dakika */
export function localParts(ts: number, tz: string): { day: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ts);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, minute: Number(get('hour')) * 60 + Number(get('minute')) };
}

export interface SessionWindow {
  id: string;
  start: number;
  end: number;
}

/**
 * Verilen andan itibaren oturum pencerelerini (ms) üretir. Bitişi başlangıçtan küçük olan oturum gece yarısını aşar
 * ("22:00"–"01:00"); gün başlangıç gününe göre değerlendirilir. Dakika hassasiyetinde, DST farkına dayanıklı tarama.
 */
export function windowsAround(sessions: ParsedSession[], tz: string, now: number, daysAhead = 8): SessionWindow[] {
  const out: SessionWindow[] = [];
  const startOfMinute = now - (now % 60_000);
  const p = localParts(startOfMinute, tz);
  // dünün başından itibaren tara (gece yarısını aşan dünkü oturum hâlâ sürüyor olabilir)
  const dayStart = startOfMinute - p.minute * 60_000 - 86_400_000;
  for (let d = 0; d <= daysAhead + 1; d++) {
    const base = dayStart + d * 86_400_000;
    const lp = localParts(base + 12 * 3_600_000, tz); // öğlen: DST geçişlerinden uzak
    const drift = lp.minute - 12 * 60; // saat dilimi farkı değiştiyse düzelt
    const midnight = base - drift * 60_000;
    for (const s of sessions) {
      if (!s.days.has(lp.day)) continue;
      const start = midnight + s.startMin * 60_000;
      const len = (s.endMin > s.startMin ? s.endMin - s.startMin : s.endMin + 1440 - s.startMin) * 60_000;
      out.push({ id: s.id, start, end: start + len });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export function currentAndNext(sessions: ParsedSession[], tz: string, now: number): { current: SessionWindow | null; next: SessionWindow | null } {
  const ws = windowsAround(sessions, tz, now);
  return { current: ws.find((w) => w.start <= now && now < w.end) ?? null, next: ws.find((w) => w.start > now) ?? null };
}

export const SCHEDULE_DEFAULTS: ScheduleConfig = {
  timezone: 'Europe/Istanbul',
  sessions: [],
  host: {
    reminderEveryMinutes: 15,
    reminders: ['👋 İzleyicilere selam ver, yeni gelenleri adıyla karşıla'],
    idleWarnMinutes: 20,
    breakEveryMinutes: 90,
    maxSessionMinutes: 240,
    preSessionNoticeMinutes: 15,
    quickMessages: [],
  },
};

export function validateSchedule(raw: unknown): { cfg: ScheduleConfig; sessions: ParsedSession[] } {
  const errors: string[] = [];
  run(scheduleShape, raw, 'schedule', errors);
  if (errors.length) throw new RemoteConfigError(errors);
  const cfg = raw as ScheduleConfig;
  try {
    validateTimezone(cfg.timezone);
    return { cfg, sessions: parseSessions(cfg.sessions) };
  } catch (err) {
    throw new RemoteConfigError([`schedule: ${(err as Error).message}`]);
  }
}

/** config/schedule.json yoksa varsayılan (plansız) döner. */
export function loadSchedule(file: string): { cfg: ScheduleConfig; sessions: ParsedSession[] } {
  if (!existsSync(file)) return { cfg: structuredClone(SCHEDULE_DEFAULTS), sessions: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new RemoteConfigError([`schedule.json okunamadı: ${(err as Error).message}`]);
  }
  return validateSchedule(raw);
}
