import { House, MapPin, Shuffle } from 'lucide-preact';
import { S, send } from '../store.js';
import { Card, Pill, Progress, compact, cx, fmt } from '../ui.js';

/**
 * Mahalle kartı: kalıcı dünya (ad, seviye, tüm zamanların beğenisi, sonraki seviyeye ilerleme) ve
 * köşeler (her konsept bir köşe) — aktif köşe işaretli, diğerlerine tek tıkla geçiş.
 */
export function MahalleCard() {
  const m = S.mahalle.value;
  const c = S.concept.value;
  if (!m) return null;
  const span = m.levelTo === null ? 1 : Math.max(1, m.levelTo - m.levelFrom);
  const done = m.levelTo === null ? 1 : m.totalLikes - m.levelFrom;
  const transitioning = !!c?.transitioning;
  const nextName = c?.transition?.nextId ? (m.corners.find((x) => x.id === c.transition?.nextId)?.name ?? c.transition.nextName) : null;
  return (
    <Card
      title={m.name}
      icon={<House />}
      id="mahalle"
      actions={
        transitioning ? (
          <Pill tone="accent">Yürüyüş: {nextName ?? '…'}</Pill>
        ) : (
          <Pill tone="good">
            Seviye {m.level} · {m.levelName}
          </Pill>
        )
      }
    >
      <div class="grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
        <div class="min-w-0">
          <div class="mb-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span class="text-[20px] font-semibold leading-tight">{m.levelName}</span>
            <span class="num text-[13px] text-ink-3">Seviye {m.level}</span>
            <span class="num ml-auto text-[12px] text-ink-3" title="Tüm yayınlar boyunca toplam topluluk beğenisi (kalıcı)">
              Tüm zamanlar: <b class="text-ink-2">{fmt(m.totalLikes)}</b> beğeni
            </span>
          </div>
          <Progress value={done} max={span} color="var(--color-s-likes)" label="Mahalle seviyesi ilerlemesi" />
          <div class="num mt-1.5 text-[12px] text-ink-3">
            {m.levelTo === null ? 'Son seviye — mahalle efsane oldu!' : <>Sonraki seviyeye {fmt(m.levelTo - m.totalLikes)} beğeni ({compact(m.levelTo)})</>}
          </div>
          <h3 class="mt-4 mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-2">Köşeler</h3>
          <ul class="grid gap-2 sm:grid-cols-2">
            {m.corners.map((k) => (
              <li
                key={k.id}
                class={cx('flex items-center gap-2.5 rounded-lg border px-3 py-2', k.active ? 'border-accent/50 bg-accent-soft' : 'border-line bg-surface-2')}
              >
                <span class="size-3 shrink-0 rounded-full ring-2 ring-black/30" style={{ background: k.color }} aria-hidden="true" />
                <div class="min-w-0">
                  <div class="truncate text-[13px] font-medium">{k.name}</div>
                  <div class="font-mono text-[11px] text-ink-3">{k.id}</div>
                </div>
                {k.active ? (
                  <Pill tone="accent" class="ml-auto">
                    <MapPin size={12} /> Buradayız
                  </Pill>
                ) : (
                  <button
                    type="button"
                    class="btn btn-sm ml-auto"
                    disabled={transitioning}
                    onClick={() => send('concept.switch', { id: k.id }, `Köşeye yürüyüş: ${k.name}`)}
                  >
                    <Shuffle size={13} /> Git
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!!c?.broken?.length && <p class="mt-2 text-[12px] text-crit-ink">Kurulamayan konsept(ler): {c.broken.join(', ')} — bu oturumda haritadan çıkarıldı.</p>}
        </div>
        <MiniMap />
      </div>
    </Card>
  );
}

/** Köşelerin harita üzerindeki yeri (config/mahalle.json x/y) — overlay haritasının basit önizlemesi */
function MiniMap() {
  const m = S.mahalle.value;
  if (!m) return null;
  const W = 260;
  const H = 180;
  const streetsH = [0.2, 0.42, 0.72, 0.9];
  const streetsV = [0.1, 0.24, 0.5, 0.78, 0.92];
  const active = m.corners.find((k) => k.active);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} class="w-full rounded-lg border border-line" role="img" aria-label="Mahalle haritası önizlemesi">
      <rect width={W} height={H} fill="#4f7a45" />
      {streetsH.map((y) => (
        <line key={`h${y}`} x1={0} x2={W} y1={y * H} y2={y * H} stroke="#e9d6ad" stroke-width={5} />
      ))}
      {streetsV.map((x) => (
        <line key={`v${x}`} y1={0} y2={H} x1={x * W} x2={x * W} stroke="#e9d6ad" stroke-width={5} />
      ))}
      {active &&
        m.corners
          .filter((k) => !k.active)
          .map((k) => (
            <polyline
              key={`r${k.id}`}
              points={`${active.x * W},${active.y * H} ${active.x * W},${k.y * H} ${k.x * W},${k.y * H}`}
              fill="none"
              stroke="#ffffff"
              stroke-width={2}
              stroke-dasharray="5 4"
              opacity={0.8}
            />
          ))}
      {m.corners.map((k) => (
        <g key={k.id} transform={`translate(${k.x * W} ${k.y * H})`}>
          {k.active && <circle r={15} fill="none" stroke="#fff" stroke-width={2} opacity={0.8} />}
          <circle r={10} fill={k.color} stroke="#1a0614" stroke-width={2} />
          <text y={25} text-anchor="middle" font-size={11} font-weight={600} fill="#fff" stroke="#1a0614" stroke-width={3} paint-order="stroke">
            {k.name}
          </text>
        </g>
      ))}
    </svg>
  );
}
