import { Clapperboard, MicOff } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import type { ClipsStatusView } from '../../../../src/shared/clips.js';
import { send } from '../store.js';
import { Card, Pill } from '../ui.js';

/** Operatör paneli: "📸 Şimdi klip al" (cmd `clip.manual`) + OBS Replay Buffer / mikrofon durumu. Ayrıntı: /merkez#klipler */
export function ClipCard() {
  const [s, setS] = useState<ClipsStatusView | null | 'off'>(null);
  useEffect(() => {
    const load = () =>
      void fetch('/api/clips/status')
        .then(async (r) => setS(r.ok ? ((await r.json()) as ClipsStatusView) : 'off'))
        .catch(() => setS('off'));
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);
  if (s === 'off' || s === null || !s.enabled) return null;
  const tr = s.triggers;
  return (
    <Card
      title="Klipler"
      icon={<Clapperboard />}
      actions={
        <a class="btn btn-sm btn-ghost" href="/merkez#klipler">
          Tümü
        </a>
      }
    >
      <div class="space-y-2.5">
        <button type="button" class="btn btn-primary w-full" onClick={() => send('clip.manual', {}, 'Klip alınıyor…')}>
          📸 Şimdi klip al
        </button>
        <div class="flex flex-wrap gap-1.5">
          {s.source === 'obs' ? (
            s.obs.connected ? (
              <Pill tone={s.obs.replayBuffer === 'on' ? 'good' : 'crit'}>Replay Buffer {s.obs.replayBuffer === 'on' ? 'açık' : 'kapalı'}</Pill>
            ) : (
              <Pill tone="warn">OBS bağlı değil</Pill>
            )
          ) : (
            <Pill tone="neutral">{s.source === 'sample' ? 'Deneme videosu' : 'Yakalama kapalı'}</Pill>
          )}
          <Pill tone={tr.today >= tr.dailyMax ? 'warn' : 'neutral'}>
            Bugün {tr.today}/{tr.dailyMax}
          </Pill>
          {tr.pending ? (
            <Pill tone="accent">Kayıt {tr.pending.saveInSec} sn</Pill>
          ) : s.processing ? (
            <Pill tone="accent">İşleniyor</Pill>
          ) : tr.cooldownLeftSec > 0 ? (
            <Pill tone="neutral">Bekleme {tr.cooldownLeftSec} sn</Pill>
          ) : null}
        </div>
        {s.obs.micWarning && (
          <div role="alert" class="flex gap-2 rounded-lg border border-warn/40 bg-[#2a2212] p-2 text-[12.5px] text-warn">
            <MicOff size={14} class="mt-0.5 shrink-0" />
            <span>Mikrofon kliplere giriyor — OBS ses parçalarını kontrol edin (README → Otomatik klipler).</span>
          </div>
        )}
      </div>
    </Card>
  );
}
