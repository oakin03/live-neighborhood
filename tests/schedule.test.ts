import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROJECT_ROOT } from '../src/config/loadConfig.js';
import { HostSession } from '../src/remote/HostSession.js';
import { currentAndNext, loadSchedule, localParts, parseDays, parseHm, parseSessions, SCHEDULE_DEFAULTS, validateSchedule } from '../src/remote/Schedule.js';

const TZ = 'Europe/Istanbul';
// 2026-11-30 Pazartesi 12:00 İstanbul (UTC+3) = 09:00Z
const MON_NOON = Date.UTC(2026, 10, 30, 9, 0);
const at = (dayOffset: number, h: number, m = 0) => MON_NOON + dayOffset * 86_400_000 + ((h - 12) * 60 + m) * 60_000;

describe('plan ayrıştırma', () => {
  it('Türkçe/İngilizce gün adları, aralıklar ve kısayollar', () => {
    expect([...parseDays(['pzt-cum'])].sort()).toEqual([1, 2, 3, 4, 5]);
    expect([...parseDays(['Cmt', 'PAZ'])].sort()).toEqual([0, 6]);
    expect([...parseDays(['çar', 'perşembe'])].sort()).toEqual([3, 4]);
    expect([...parseDays(['cum-pzt'])].sort()).toEqual([0, 1, 5, 6]);
    expect(parseDays(['her gün']).size).toBe(7);
    expect([...parseDays(['hafta sonu'])].sort()).toEqual([0, 6]);
    expect([...parseDays(['mon', 'fri'])].sort()).toEqual([1, 5]);
    expect(() => parseDays(['salıcık'])).toThrow(/anlaşılamadı/);
  });

  it('saat biçimi', () => {
    expect(parseHm('20:30')).toBe(1230);
    expect(parseHm('9:05')).toBe(545);
    expect(parseHm('24:00')).toBe(1440);
    expect(() => parseHm('25:00')).toThrow();
    expect(() => parseHm('20.30')).toThrow(/HH:MM/);
  });

  it('hatalı plan anlaşılır hata verir', () => {
    expect(() => validateSchedule({ ...SCHEDULE_DEFAULTS, timezone: 'Mars/Olympus' })).toThrow(/saat dilimi/);
    expect(() => validateSchedule({ ...SCHEDULE_DEFAULTS, sessions: [{ id: 'a', days: ['pzt'], start: '20:00', end: '20:00' }] })).toThrow(/aynı/);
    expect(() => validateSchedule({ ...SCHEDULE_DEFAULTS, sessions: [{ id: 'a', days: [], start: '20:00', end: '21:00' }] })).toThrow(/en az 1/);
    expect(() => validateSchedule({ timezone: TZ })).toThrow(/eksik/);
  });

  it('depodaki config/schedule.json geçerli', () => {
    const { cfg, sessions } = loadSchedule(join(PROJECT_ROOT, 'config', 'schedule.json'));
    expect(cfg.timezone).toBe(TZ);
    expect(sessions.length).toBeGreaterThan(0);
    expect(cfg.host.quickMessages.length).toBeGreaterThan(0);
  });

  it('dosya yoksa plansız varsayılan', () => {
    expect(loadSchedule(join(PROJECT_ROOT, 'config', 'yok.json')).sessions).toEqual([]);
  });
});

describe('oturum pencereleri (Europe/Istanbul)', () => {
  const sessions = parseSessions([
    { id: 'aksam', days: ['pzt-per'], start: '20:30', end: '22:30' },
    { id: 'gece', days: ['cum'], start: '23:00', end: '01:00' },
  ]);

  it('yerel saat parçaları', () => {
    expect(localParts(MON_NOON, TZ)).toEqual({ day: 1, minute: 720 });
  });

  it('şu anki ve sıradaki oturum', () => {
    const a = currentAndNext(sessions, TZ, at(0, 12));
    expect(a.current).toBeNull();
    expect(a.next).toMatchObject({ id: 'aksam', start: at(0, 20, 30), end: at(0, 22, 30) });
    expect(currentAndNext(sessions, TZ, at(0, 21)).current?.id).toBe('aksam');
    expect(currentAndNext(sessions, TZ, at(0, 22, 30)).current).toBeNull();
  });

  it('gece yarısını aşan oturum (Cuma 23:00 → Cmt 01:00)', () => {
    expect(currentAndNext(sessions, TZ, at(4, 23, 30)).current?.id).toBe('gece');
    expect(currentAndNext(sessions, TZ, at(5, 0, 30)).current?.id).toBe('gece');
    expect(currentAndNext(sessions, TZ, at(5, 1, 1)).current).toBeNull();
    // Cumartesi'den sonraki: Pazartesi akşamı
    expect(currentAndNext(sessions, TZ, at(5, 12)).next).toMatchObject({ id: 'aksam', start: at(7, 20, 30) });
  });
});

describe('HostSession (hatırlatma + OBS emniyeti)', () => {
  const host = {
    ...SCHEDULE_DEFAULTS.host,
    reminderEveryMinutes: 15,
    reminders: ['selam', 'teşekkür'],
    idleWarnMinutes: 20,
    breakEveryMinutes: 90,
    maxSessionMinutes: 240,
  };
  const sessions = parseSessions([{ id: 'aksam', days: ['her gün'], start: '20:30', end: '22:30' }]);
  const obsOff = { enabled: false, autoStart: false, autoStartRequireHostMinutes: 10, autoStopAtEnd: false, unattendedStopMinutes: 0 };
  const min = 60_000;

  it('hatırlatma 15 dk sonra çıkar, "yaptım" ile ertelenir ve sıradakine geçer', () => {
    const h = new HostSession(host, sessions, TZ, obsOff);
    const t0 = at(0, 20, 30);
    h.start(t0);
    expect(h.notices(t0 + 14 * min)).toEqual([]);
    expect(h.notices(t0 + 15 * min)[0]).toMatchObject({ kind: 'reminder', text: 'selam' });
    h.ack(t0 + 16 * min);
    expect(h.notices(t0 + 17 * min).some((n) => n.kind === 'reminder')).toBe(false);
    expect(h.notices(t0 + 31 * min).find((n) => n.kind === 'reminder')?.text).toBe('teşekkür');
    expect(h.remindersAcked).toBe(1);
  });

  it('işlem yoksa uyarı, uzun oturumda mola ve bitirme önerisi', () => {
    const h = new HostSession(host, sessions, TZ, obsOff);
    const t0 = at(0, 18);
    h.start(t0);
    expect(h.notices(t0 + 21 * min).some((n) => n.kind === 'idle')).toBe(true);
    h.touch(t0 + 21 * min);
    expect(h.notices(t0 + 22 * min).some((n) => n.kind === 'idle')).toBe(false);
    expect(h.notices(t0 + 91 * min).some((n) => n.kind === 'break')).toBe(true);
    expect(h.notices(t0 + 241 * min).some((n) => n.kind === 'maxSession')).toBe(true);
  });

  it('oturum dışı: planlı oturumdan 15 dk önce haber verir', () => {
    const h = new HostSession(host, sessions, TZ, obsOff);
    expect(h.notices(at(0, 20, 0))).toEqual([]);
    expect(h.notices(at(0, 20, 20))[0]?.kind).toBe('preSession');
  });

  it('OBS kapalıyken asla yayın başlatma isteği üretmez', () => {
    const h = new HostSession(host, sessions, TZ, { ...obsOff, autoStart: true });
    expect(h.tick(at(0, 20, 31), false)).toEqual([]);
    expect(h.active).toBe(false);
  });

  it('autoStart: varsayılan kapalıyken planlı saatte bile başlatmaz', () => {
    const h = new HostSession(host, sessions, TZ, { ...obsOff, enabled: true });
    expect(h.tick(at(0, 20, 31), false)).toEqual([]);
  });

  it('autoStart açık: pencerenin başında bir kez başlatır; yayıncı 10 dk görünmezse durdurur', () => {
    const records: unknown[] = [];
    const h = new HostSession(host, sessions, TZ, { ...obsOff, enabled: true, autoStart: true }, (r) => records.push(r));
    expect(h.tick(at(0, 20, 31), false)).toEqual([{ type: 'obs.start', reason: 'planlı oturum: aksam' }]);
    expect(h.notices(at(0, 20, 32))[0]?.kind).toBe('hostCheck');
    expect(h.tick(at(0, 20, 32), true)).toEqual([]);
    expect(h.tick(at(0, 20, 41), true)).toEqual([expect.objectContaining({ type: 'obs.stop' })]);
    expect(h.tick(at(0, 20, 42), false)).toEqual([]);
    expect(h.active).toBe(false);
    expect(records).toHaveLength(1);
    // aynı pencerede tekrar başlatmaz
    expect(h.tick(at(0, 20, 43), false)).toEqual([]);
    // pencerenin 5. dakikasından sonra da başlatmaz (geç açılan sunucu)
    const late = new HostSession(host, sessions, TZ, { ...obsOff, enabled: true, autoStart: true });
    expect(late.tick(at(0, 20, 40), false)).toEqual([]);
  });

  it('autoStart sonrası yayıncı dokunursa yayın sürer', () => {
    const h = new HostSession(host, sessions, TZ, { ...obsOff, enabled: true, autoStart: true });
    h.tick(at(0, 20, 30), false);
    h.tick(at(0, 20, 31), true);
    h.touch(at(0, 20, 35));
    expect(h.tick(at(0, 20, 50), true)).toEqual([]);
  });

  it('gözetimsiz yayın emniyeti ve planlı bitişte durdurma', () => {
    const h = new HostSession(host, sessions, TZ, { ...obsOff, enabled: true, unattendedStopMinutes: 30 });
    h.tick(at(0, 20, 30), true); // OBS'te elle başlatıldı → oturum
    expect(h.active).toBe(true);
    expect(h.by).toBe('obs');
    expect(h.tick(at(0, 20, 59), true)).toEqual([]);
    expect(h.tick(at(0, 21, 0), true)).toEqual([expect.objectContaining({ type: 'obs.stop' })]);

    const e = new HostSession(host, sessions, TZ, { ...obsOff, enabled: true, autoStopAtEnd: true });
    e.tick(at(0, 20, 30), true);
    e.touch(at(0, 22, 20));
    expect(e.tick(at(0, 22, 29), true)).toEqual([]);
    expect(e.tick(at(0, 22, 30), true)).toEqual([expect.objectContaining({ type: 'obs.stop', reason: 'planlı oturum bitti: aksam' })]);
  });

  it('OBS durunca OBS kaynaklı oturum kapanır ve kaydedilir', () => {
    const recs: { endReason: string }[] = [];
    const h = new HostSession(host, [], TZ, obsOff, (r) => recs.push(r));
    h.tick(1000, true);
    h.tick(2000, false);
    expect(recs[0]?.endReason).toBe('OBS yayını durdu');
  });
});
