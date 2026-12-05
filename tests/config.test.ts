import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigError, PROJECT_ROOT, configWarnings, loadConfig, resolveEnvRefs, validateConfig } from '../src/config/loadConfig.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** config/ klasörünün geçici kopyası; `edit` ile bir dosya değiştirilir. */
function tempConfig(file?: string, edit?: (j: Record<string, any>) => void, raw?: string): string {
  const d = mkdtempSync(join(tmpdir(), 'halay-cfg-'));
  dirs.push(d);
  cpSync(join(PROJECT_ROOT, 'config'), d, { recursive: true });
  if (file) {
    const p = join(d, file);
    if (raw !== undefined) writeFileSync(p, raw);
    else {
      const j = JSON.parse(readFileSync(p, 'utf8'));
      edit?.(j);
      writeFileSync(p, JSON.stringify(j));
    }
  }
  return d;
}

function errorsOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (e) {
    if (e instanceof ConfigError) return e.errors;
    throw e;
  }
  return [];
}

describe('loadConfig', () => {
  it('depodaki config geçerli; Mahalle: Halay (Meydan) + Kedi Sokağı + Canavar Yuvası açık', () => {
    const c = loadConfig({ env: {} });
    expect(c.concepts.enabled).toEqual(['halay', 'kedi', 'canavar', 'mac', 'guvercin', 'yilbasi', 'simitci', 'kurbaga', 'bostan']);
    expect(c.mahalle.corners.canavar?.name).toBe('Canavar Yuvası');
    expect(c.mahalle.enabled).toBe(true);
    expect(c.mahalle.levels[0]?.likes).toBe(0);
    expect(c.mahalle.corners.halay?.name).toBe('Meydan');
    expect(c.concepts.startWith).toBe('halay');
    expect(c.app.tiktokUsername).toBe('');
    expect(c.economy.giftTiers).toHaveLength(5);
  });

  it('env: referansları çözülür; --mock ezmesi', () => {
    const c = loadConfig({ env: { TIKTOK_USERNAME: 'deneme', YT_CLIENT_ID: 'id' }, overrides: { mock: true } });
    expect(c.app.tiktokUsername).toBe('deneme');
    expect(c.app.youtube.clientId).toBe('id');
    expect(c.app.mock.enabled).toBe(true);
    expect(resolveEnvRefs({ a: ['env:X', 1, null], b: 'env:Y' }, { X: '1' })).toEqual({ a: ['1', 1, null], b: '' });
  });

  it('eksik dosya ve bozuk JSON net hata', () => {
    const d = tempConfig('vote.json', undefined, '{ bozuk');
    rmSync(join(d, 'texts.json'));
    const errs = errorsOf(() => loadConfig({ dir: d, env: {} }));
    expect(errs.some((e) => e.startsWith('vote.json: JSON okunamadı'))).toBe(true);
    expect(errs.some((e) => e.startsWith('texts.json: dosya bulunamadı'))).toBe(true);
  });

  it.each([
    ['app.json', (j: any) => (j.port = 'abc'), 'app.port: sayı olmalı'],
    ['app.json', (j: any) => (j.port = 70000), 'app.port: 1 ile 65535'],
    ['app.json', (j: any) => (j.render.quality = 'ultra'), 'app.render.quality: şunlardan biri'],
    ['app.json', (j: any) => delete j.server.tickHz, 'app.server.tickHz: eksik'],
    ['app.json', (j: any) => (j.platforms = ['twitch']), 'app.platforms[0]'],
    ['economy.json', (j: any) => (j.giftTiers[2].minUnits = 5), 'economy.giftTiers: artan sırada'],
    ['economy.json', (j: any) => j.giftTiers.pop(), 'economy.giftTiers: en az 5'],
    ['economy.json', (j: any) => (j.ranks[0].min = 5), 'ilk rütbenin min değeri 0'],
    ['economy.json', (j: any) => (j.communityLikeGoals = [5000, 1000]), 'economy.communityLikeGoals: artan'],
    ['economy.json', (j: any) => (j.likeRainReleasePerSec = 99), 'likeRainReleasePerSec'],
    ['economy.json', (j: any) => (j.duel.teamCommands = ['a', 'A']), 'teamCommands: iki komut farklı'],
    ['economy.json', (j: any) => (j.ranks[1].id = 'seyirci'), 'economy.ranks: id değerleri benzersiz'],
    ['economy.json', (j: any) => (j.likeBatchSize = 1.5), 'economy.likeBatchSize: tam sayı'],
    ['vote.json', (j: any) => (j.giftVoteWeightPerTier = [1, 2]), 'vote.giftVoteWeightPerTier: en az 6'],
    ['vote.json', (j: any) => (j.minEnabledConcepts = 1), 'vote.minEnabledConcepts'],
    ['concepts.json', (j: any) => (j.startWith = 'horon'), 'concepts.startWith: "horon" enabled listesinde yok'],
    ['concepts.json', (j: any) => (j.enabled = ['halay', 'halay']), 'tekrar eden konsept'],
    ['moderation.json', (j: any) => (j.nick.maxLength = 2), 'moderation.nick.maxLength'],
    ['moderation.json', (j: any) => (j.allowSubstrings = [1]), 'moderation.allowSubstrings[0]: metin olmalı'],
    ['texts.json', (j: any) => delete j.waiting, 'texts.waiting: eksik'],
    ['mahalle.json', (j: any) => (j.levels[0].likes = 5), 'ilk seviyenin likes değeri 0'],
    ['mahalle.json', (j: any) => (j.levels = [{ name: 'a', likes: 0 }, { name: 'b', likes: 0 }]), 'mahalle.levels: artan'],
    ['mahalle.json', (j: any) => (j.corners.halay.color = 'kırmızı'), 'mahalle.corners.halay.color: #rrggbb'],
    ['mahalle.json', (j: any) => (j.corners.halay.x = 2), 'mahalle.corners.halay.x: 0 ile 1'],
    ['mahalle.json', (j: any) => delete j.name, 'mahalle.name: eksik'],
    ['app.json', (j: any) => ((j.platforms = []), (j.mock.enabled = false)), 'en az bir platform'],
  ])('%s doğrulama hatası: %s', (file, edit, expected) => {
    const d = tempConfig(file, edit);
    const errs = errorsOf(() => loadConfig({ dir: d, env: {} }));
    expect(errs.join('\n')).toContain(expected as string);
  });

  it('ConfigError mesajı tüm hataları listeler', () => {
    const e = new ConfigError(['a', 'b']);
    expect(e.message).toBe('Yapılandırma hatası (2):\n  - a\n  - b');
    expect(() => validateConfig({})).toThrow(ConfigError);
  });

  it('canlı mod uyarıları (gizli bilgi eksik)', () => {
    const c = loadConfig({ env: {} });
    c.app.platforms = ['tiktok', 'youtube'];
    c.app.mock.enabled = false;
    const w = configWarnings(c);
    expect(w).toHaveLength(2);
    c.app.mock.enabled = true;
    expect(configWarnings(c)).toEqual([]);
  });
});
