import { Camera, Clapperboard, ExternalLink, MicOff, Play, RefreshCw, RotateCcw, Trash2, TriangleExclamationPoint } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import { CLIP_STATUS_LABEL, CLIP_TYPE_LABEL, type ClipItem, type ClipStatusView, type ClipsResponse } from '../../../../src/shared/clips.js';
import { Card, ConfirmButton, Empty, Pill, type Tone, cx } from '../ui.js';
import { dateTime } from './fmt.js';

/** Komuta Merkezi → Klipler: otomatik vurgu klipleri (tiktok-growth-studio/inbox), durum, eşikler. */

const STATUS_TONE: Record<ClipStatusView, Tone> = {
  pending: 'accent',
  saving: 'accent',
  processing: 'accent',
  ready: 'good',
  failed: 'crit',
  no_obs: 'warn',
  deleted: 'neutral',
};

async function api(method: string, url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : '{}' });
    return r.ok;
  } catch {
    return false;
  }
}

function useClips(): [ClipsResponse | null | 'off', () => void] {
  const [d, setD] = useState<ClipsResponse | null | 'off'>(null);
  const load = () => {
    void fetch('/api/clips')
      .then(async (r) => (r.ok ? setD((await r.json()) as ClipsResponse) : setD('off')))
      .catch(() => setD('off'));
  };
  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 5000);
    return () => clearInterval(t);
  }, []);
  return [d, load];
}

function ClipRow({ c, onChange }: { c: ClipItem; onChange: () => void }) {
  const [play, setPlay] = useState(false);
  return (
    <li class="flex min-w-0 gap-3 rounded-xl border border-line bg-surface-2/40 p-2.5">
      <button
        type="button"
        class="relative grid h-[96px] w-[54px] shrink-0 place-items-center overflow-hidden rounded-lg bg-page ring-1 ring-line"
        onClick={() => c.hasVideo && setPlay(!play)}
        aria-label={c.hasVideo ? 'Oynat' : 'Video yok'}
        disabled={!c.hasVideo}
      >
        {c.hasThumb ? (
          <img src={`/api/clips/${c.id}/thumb`} alt="" class="size-full object-cover" loading="lazy" />
        ) : (
          <Clapperboard size={18} class="text-ink-3" />
        )}
        {c.hasVideo && (
          <span class="absolute inset-0 grid place-items-center bg-black/25 text-white opacity-90">
            <Play size={16} />
          </span>
        )}
      </button>
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="truncate text-[13.5px] font-semibold">{c.title}</span>
          <Pill tone={STATUS_TONE[c.status]} title={c.error ?? undefined}>
            {CLIP_STATUS_LABEL[c.status]}
          </Pill>
        </div>
        <div class="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-ink-3">
          <span>{CLIP_TYPE_LABEL[c.type]}</span>
          {c.corner && <span>📍 {c.corner}</span>}
          <span class="num">{dateTime(c.ts)}</span>
          {c.durationSec != null && <span class="num">{Math.round(c.durationSec)} sn</span>}
        </div>
        {c.highlights.length > 0 && <div class="mt-1 truncate text-[12px] text-ink-2">{c.highlights.join(' · ')}</div>}
        {c.error && <div class="mt-1 truncate text-[12px] text-crit-ink">{c.error}</div>}
        <div class="mt-2 flex flex-wrap gap-1.5">
          {c.hasVideo && (
            <a class="btn btn-sm btn-ghost" href={`/api/clips/${c.id}/video`} target="_blank" rel="noopener">
              <ExternalLink size={13} /> Aç
            </a>
          )}
          {c.canReprocess && (
            <button type="button" class="btn btn-sm btn-ghost" onClick={() => void api('POST', `/api/clips/${c.id}/reprocess`).then(onChange)}>
              <RotateCcw size={13} /> Tekrar işle
            </button>
          )}
          <ConfirmButton
            class="btn-ghost"
            label={
              <>
                <Trash2 size={13} /> Sil
              </>
            }
            confirmLabel="Sil"
            ariaLabel="Klibi sil"
            onConfirm={() => void api('DELETE', `/api/clips/${c.id}`).then(onChange)}
          />
        </div>
        {play && c.hasVideo && (
          // biome-ignore lint/a11y/useMediaCaption: oyun klibi, konuşma yok
          <video class="mt-2 max-h-[60vh] w-full max-w-[280px] rounded-lg bg-black" src={`/api/clips/${c.id}/video`} controls autoplay playsinline />
        )}
      </div>
    </li>
  );
}

export function ClipsCard() {
  const [d, load] = useClips();
  if (d === null)
    return (
      <Card title="Klipler" icon={<Clapperboard />} id="klipler">
        Yükleniyor…
      </Card>
    );
  if (d === 'off')
    return (
      <Card title="Klipler" icon={<Clapperboard />} id="klipler">
        <Empty>Otomatik klipler kapalı (config/clips.json yok).</Empty>
      </Card>
    );
  const s = d.status;
  const t = d.thresholds;
  const tr = s.triggers;
  return (
    <Card
      title="Klipler"
      icon={<Clapperboard />}
      id="klipler"
      actions={
        <>
          <Pill tone={tr.today >= tr.dailyMax ? 'warn' : 'neutral'} title="Bugünkü klip / günlük üst sınır">
            Bugün {tr.today}/{tr.dailyMax}
          </Pill>
          <button type="button" class="btn btn-sm" onClick={() => void api('POST', '/api/clips/manual').then(load)} disabled={!s.enabled}>
            <Camera size={13} /> Şimdi klip al
          </button>
          <button type="button" class="btn btn-sm btn-ghost" onClick={load} aria-label="Yenile">
            <RefreshCw size={13} />
          </button>
        </>
      }
      bodyClass="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"
    >
      <div class="min-w-0">
        {d.clips.length === 0 ? (
          <Empty>Henüz klip yok. Büyük hediye, beğeni yağmuru, seviye atlama gibi anlarda kendiliğinden alınır.</Empty>
        ) : (
          <ul class="grid gap-2">
            {d.clips.map((c) => (
              <ClipRow key={c.id} c={c} onChange={load} />
            ))}
          </ul>
        )}
      </div>
      <aside class="grid min-w-0 content-start gap-3 text-[12.5px]">
        <div class="rounded-xl border border-line p-3">
          <h3 class="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-3">Yakalama</h3>
          <div class="flex flex-wrap gap-1.5">
            <Pill tone={s.source === 'obs' ? (s.obs.connected ? 'good' : 'warn') : 'neutral'}>
              {s.source === 'obs' ? (s.obs.connected ? 'OBS bağlı' : 'OBS bağlı değil') : s.source === 'sample' ? 'Deneme videosu' : 'Kapalı'}
            </Pill>
            {s.source === 'obs' && s.obs.connected && (
              <Pill tone={s.obs.replayBuffer === 'on' ? 'good' : 'crit'}>
                Replay Buffer {s.obs.replayBuffer === 'on' ? 'açık' : s.obs.replayBuffer === 'off' ? 'kapalı' : 'yok'}
              </Pill>
            )}
            {!s.ffmpeg && <Pill tone="crit">ffmpeg yok</Pill>}
            {tr.pending && <Pill tone="accent">Kayıt {tr.pending.saveInSec} sn sonra</Pill>}
            {tr.cooldownLeftSec > 0 && !tr.pending && <Pill tone="neutral">Bekleme {tr.cooldownLeftSec} sn</Pill>}
          </div>
          {s.obs.micWarning && (
            <div role="alert" class="mt-2 flex gap-2 rounded-lg border border-warn/40 bg-[#2a2212] p-2 text-warn">
              <MicOff size={14} class="mt-0.5 shrink-0" />
              <span>Mikrofon kliplere giriyor! README → "Otomatik klipler" adım 4.</span>
            </div>
          )}
          {(s.obs.audio?.warnings ?? []).map((w) => (
            <p key={w} class="mt-1.5 flex gap-1.5 text-ink-2">
              <TriangleExclamationPoint size={13} class="mt-0.5 shrink-0 text-warn" /> {w}
            </p>
          ))}
          {s.obs.lastError && <p class="mt-1.5 text-crit-ink">{s.obs.lastError}</p>}
          <p class="mt-2 break-all text-ink-3">Gelen kutusu: {s.inbox}</p>
        </div>
        <div class="rounded-xl border border-line p-3">
          <h3 class="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-3">Tetik eşikleri</h3>
          <ul class="grid gap-1 text-ink-2">
            {t.bigGift && (
              <li>
                🦁 Büyük hediye: K{t.bigGift.minTier}+{t.bigGift.minCoins > 0 ? ` veya ≥ ${t.bigGift.minCoins} jeton` : ''}
              </li>
            )}
            {t.giftBurst && (
              <li>
                🎁 Hediye yağmuru: {t.giftBurst.windowSec} sn'de ≥ {t.giftBurst.minGifts} hediye
                {t.giftBurst.minCoins > 0 ? ` / ≥ ${t.giftBurst.minCoins} jeton` : ''}
              </li>
            )}
            {t.likeSpike && (
              <li>
                ❤️ Beğeni: ≥ {t.likeSpike.multiplier}× medyan ({t.likeSpike.baselineMinutes} dk) ve ≥ {t.likeSpike.minPerSec}/sn
                <span class="num text-ink-3">
                  {' '}
                  · şimdi {tr.likeRate}/sn, medyan {tr.likeBaseline}
                </span>
              </li>
            )}
            {t.likeGoal && <li>🎯 Beğeni hedefi: {t.likeGoal.minGoalIndex + 1}. hedef ve sonrası</li>}
            {t.duelEnd && (
              <li>
                ⚔️ Düello: fark ≤ %{Math.round(t.duelEnd.maxScoreGapRatio * 100)}, toplam ≥ {t.duelEnd.minTotal}
              </li>
            )}
            {t.events.length > 0 && <li class="break-words">✨ Olaylar: {t.events.join(', ')}</li>}
            <li class={cx('text-ink-3')}>
              Bekleme {t.cooldownSec} sn · günlük {t.dailyMax} · süre {t.durationSec[0]}–{t.durationSec[1]} sn (önce {t.preRollSec} + sonra {t.postRollSec} sn)
              · atlanan {tr.skipped}
            </li>
            <li class="text-ink-3">Altyazıda nick: {t.includeNicks ? 'açık' : 'kapalı'}</li>
          </ul>
        </div>
      </aside>
    </Card>
  );
}
