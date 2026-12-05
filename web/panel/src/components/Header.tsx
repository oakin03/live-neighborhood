import { Activity, ChartColumn, Clock, Coffee, Cpu, Database, Gauge, Heart, Users } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { S, conn } from '../store.js';
import type { AdapterStatus, ConnectionState, Platform } from '../types.js';
import { Dot, Pill, cx, duration, fmt, fmt1, type Tone } from '../ui.js';

const STATE: Record<ConnectionState, { label: string; tone: Tone; pulse?: boolean }> = {
  connected: { label: 'Bağlı', tone: 'good' },
  connecting: { label: 'Bağlanıyor', tone: 'warn', pulse: true },
  reconnecting: { label: 'Yeniden bağlanıyor', tone: 'warn', pulse: true },
  offline: { label: 'Yayın kapalı', tone: 'neutral' },
  error: { label: 'Hata', tone: 'crit' },
  'needs-auth': { label: 'Yetki gerekli', tone: 'crit' },
  idle: { label: 'Beklemede', tone: 'neutral' },
};
const NAMES: Record<Platform, string> = { tiktok: 'TikTok', youtube: 'YouTube', mock: 'Mock' };

function AdapterBadge({ platform, a }: { platform: Platform; a: AdapterStatus | undefined }) {
  const st = a ? STATE[a.state] : { label: 'Kapalı', tone: 'neutral' as Tone };
  const pill = (
    <Pill tone={a ? st.tone : 'neutral'} title={a?.detail ?? (a ? undefined : 'Bu platform yapılandırmada açık değil')} class={cx(!a && 'opacity-60')}>
      <Dot tone={a ? st.tone : 'neutral'} pulse={'pulse' in st && st.pulse} />
      <span class="font-semibold">{NAMES[platform]}</span>
      <span class="opacity-80">{st.label}</span>
    </Pill>
  );
  if (a?.state === 'needs-auth' && platform === 'youtube')
    return (
      <a href="/oauth/youtube/start" target="_blank" rel="noopener" class="rounded-full" title="YouTube yetkilendirmesini başlat">
        {pill}
      </a>
    );
  return pill;
}

function Metric(props: { icon: ComponentChildren; label: string; value: ComponentChildren; sub?: ComponentChildren; tone?: Tone }) {
  return (
    <div class="flex min-w-0 items-center gap-2.5 px-4 py-2.5">
      <span
        class={cx(
          'grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 [&>svg]:size-4',
          props.tone === 'crit' ? 'text-crit-ink' : props.tone === 'warn' ? 'text-warn' : 'text-ink-3',
        )}
      >
        {props.icon}
      </span>
      <div class="min-w-0">
        <div class="text-[11px] font-medium uppercase tracking-wider text-ink-3">{props.label}</div>
        <div class="num flex items-baseline gap-1.5 truncate text-[17px] font-semibold leading-tight">
          {props.value}
          {props.sub && <span class="text-[12px] font-normal text-ink-3">{props.sub}</span>}
        </div>
      </div>
    </div>
  );
}

export function Header() {
  const s = S.status.value;
  const c = conn.value;
  const byPlat = new Map((s?.adapters ?? []).map((a) => [a.platform, a]));
  const ov = s?.overlay;
  const ovAlive = !!ov && ov.at > 0 && s!.now - ov.at < 6000;
  const fpsTone: Tone | undefined = !ovAlive ? 'warn' : ov!.fps < 24 ? 'crit' : ov!.fps < 28 ? 'warn' : undefined;
  return (
    <header class="sticky top-0 z-20 border-b border-line bg-page/90 backdrop-blur">
      <div class="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-6">
        <div class="flex items-center gap-2.5">
          <div class="grid size-8 place-items-center rounded-lg bg-accent-strong text-[15px] font-bold text-white" aria-hidden="true">
            H
          </div>
          <div class="leading-tight">
            <div class="text-[14px] font-semibold">Canlı Mahalle Operatör Paneli</div>
            <div class="flex items-center gap-1.5 text-[11px] text-ink-3">
              <Dot tone={c === 'open' ? 'good' : 'crit'} pulse={c !== 'open'} />
              {c === 'open' ? 'Sunucuya bağlı' : 'Sunucu bağlantısı yok'}
            </div>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-1.5" role="status" aria-label="Platform bağlantıları">
          {(['tiktok', 'youtube', 'mock'] as const).map((p) => (
            <AdapterBadge key={p} platform={p} a={byPlat.get(p)} />
          ))}
        </div>
        {s?.paused && (
          <Pill tone="warn" class="ml-auto h-7 px-3 text-[13px] font-semibold">
            <Coffee size={14} /> MOLA EKRANI AÇIK
          </Pill>
        )}
        <a href="/merkez" class={cx('btn btn-sm', !s?.paused && 'ml-auto')} title="İstatistik ve analiz: köşe kazançları, hediyeler, oylamalar, saatler">
          <ChartColumn size={14} /> Komuta Merkezi
        </a>
      </div>
      <div class="border-t border-line">
        <div class="mx-auto grid max-w-[1600px] grid-cols-2 divide-line sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:px-2">
          <Metric icon={<Users />} label="İzleyici" value={fmt(s?.viewers)} sub={s ? `zirve ${fmt(s.peakViewers)}` : undefined} />
          <Metric icon={<Heart />} label="Beğeni / sn" value={fmt1(s?.rate)} />
          <Metric
            icon={<Activity />}
            label="Olay / sn"
            value={fmt1(s?.bus.eventsPerSec)}
            sub={s && s.bus.queue > 0 ? `kuyruk ${fmt(s.bus.queue)}` : undefined}
            tone={s && s.bus.queue > 1000 ? 'warn' : undefined}
          />
          <Metric
            icon={<Gauge />}
            label="Overlay FPS"
            value={ovAlive ? fmt1(ov!.fps) : <span class="text-[14px] text-warn">bağlı değil</span>}
            sub={ovAlive && ov!.mem ? `${fmt(ov!.mem)} MB` : undefined}
            tone={fpsTone}
          />
          <Metric
            icon={<Cpu />}
            label="Sunucu bellek"
            value={s ? `${fmt(s.server.rssMb)} MB` : '—'}
            sub={
              s ? (
                <span class="inline-flex items-center gap-1">
                  <Database size={11} />
                  {s.persistence}
                </span>
              ) : undefined
            }
          />
          <Metric icon={<Clock />} label="Çalışma süresi" value={s ? duration(s.uptimeSec) : '—'} />
        </div>
      </div>
    </header>
  );
}
