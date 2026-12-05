import { effect } from '@preact/signals';
import { ChartLine } from 'lucide-preact';
import { useEffect, useRef } from 'preact/hooks';
import uPlot from 'uplot';
import { S, history, historyTick } from '../store.js';
import { Card, fmt, fmt1 } from '../ui.js';

type Key = 'likeRate' | 'viewers' | 'fps' | 'eps';

const INK_2 = '#9c9c9c';
const GRID = '#2a2d36';
const AXIS = '#474747';
const SURFACE = '#13151b';

const hhmm = (t: number) => {
  const d = new Date(t * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const hhmmss = (t: number) => `${hhmm(t)}:${String(new Date(t * 1000).getSeconds()).padStart(2, '0')}`;

function hexA(hex: string, a: number) {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function LiveChart(props: { k: Key; title: string; color: string; unit: string; height: number; decimals?: boolean; minMax?: number; refLine?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    const fmtv = props.decimals ? fmt1 : fmt;
    const opts: uPlot.Options = {
      width: Math.max(200, el.clientWidth),
      height: props.height,
      padding: [8, 4, 0, 0],
      legend: { show: false },
      cursor: {
        y: false,
        points: { size: 8, width: 2, stroke: SURFACE, fill: props.color },
        drag: { x: false, y: false },
      },
      scales: {
        x: { time: true },
        y: { range: (_u, _min, max) => [0, Math.max(props.minMax ?? 1, Math.ceil((max || 0) * 1.15))] },
      },
      axes: [
        {
          stroke: INK_2,
          grid: { show: false },
          ticks: { stroke: AXIS, size: 4, width: 1 },
          font: '11px Segoe UI, system-ui, sans-serif',
          values: (_u, splits) => {
            const span = (splits[splits.length - 1] ?? 0) - (splits[0] ?? 0);
            return splits.map(span < 180 ? hhmmss : hhmm);
          },
          space: 70,
        },
        {
          stroke: INK_2,
          grid: { stroke: GRID, width: 1 },
          ticks: { show: false },
          font: '11px Segoe UI, system-ui, sans-serif',
          size: 44,
          space: props.height < 120 ? 16 : 28,
          values: (_u, splits) => splits.map((v) => fmt(v)),
        },
      ],
      series: [
        {},
        {
          label: props.title,
          stroke: props.color,
          width: 2,
          fill: (u: uPlot) => {
            const g = u.ctx.createLinearGradient(0, u.bbox.top, 0, u.bbox.top + u.bbox.height);
            g.addColorStop(0, hexA(props.color, 0.28));
            g.addColorStop(1, hexA(props.color, 0.01));
            return g;
          },
          points: { show: false },
          spanGaps: false,
        },
      ],
      hooks: {
        setCursor: [
          (u) => {
            const t = tip.current!;
            const i = u.cursor.idx;
            if (i == null || u.cursor.left == null || u.cursor.left < 0) {
              t.style.display = 'none';
              return;
            }
            const x = u.data[0][i]!;
            const y = u.data[1]![i];
            t.textContent = `${hhmmss(x)}  ·  ${y == null ? 'veri yok' : `${fmtv(y)} ${props.unit}`}`;
            t.style.display = 'block';
            const left = Math.min(u.cursor.left + u.bbox.left / devicePixelRatio + 12, el.clientWidth - t.offsetWidth - 4);
            t.style.left = `${Math.max(0, left)}px`;
            t.style.top = '4px';
          },
        ],
      },
    };
    if (props.refLine) {
      const ref = props.refLine;
      opts.hooks!.draw = [
        (u) => {
          const y = u.valToPos(ref, 'y', true);
          const ctx = u.ctx;
          ctx.save();
          ctx.strokeStyle = hexA('#fbb315', 0.55);
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 1 * devicePixelRatio;
          ctx.beginPath();
          ctx.moveTo(u.bbox.left, y);
          ctx.lineTo(u.bbox.left + u.bbox.width, y);
          ctx.stroke();
          ctx.restore();
        },
      ];
    }
    const data = () => [history.t, history[props.k]] as uPlot.AlignedData;
    const u = new uPlot(opts, data(), el);
    const ro = new ResizeObserver(() => u.setSize({ width: Math.max(200, el.clientWidth), height: props.height }));
    ro.observe(el);
    const stop = effect(() => {
      historyTick.value;
      // imleç grafiğin üzerindeyken veri kaymasın diye yine de güncelle (uPlot imleci korur)
      u.setData(data());
    });
    return () => {
      stop();
      ro.disconnect();
      u.destroy();
    };
  }, []);
  return (
    <div class="relative min-w-0">
      <div ref={box} class="w-full" role="img" aria-label={`${props.title} — son 10 dakika`} />
      <div ref={tip} class="chart-tip" style={{ display: 'none' }} />
    </div>
  );
}

function ChartHead({ color, title, value, sub }: { color: string; title: string; value: string; sub?: string }) {
  return (
    <div class="mb-1 flex items-baseline gap-2">
      <span class="inline-block size-2 translate-y-[-1px] rounded-full" style={{ background: color }} aria-hidden="true" />
      <span class="text-[12px] font-medium text-ink-2">{title}</span>
      <span class="num ml-auto text-[15px] font-semibold">{value}</span>
      {sub && <span class="text-[11px] text-ink-3">{sub}</span>}
    </div>
  );
}

function LikeHead() {
  const s = S.status.value;
  return <ChartHead color="var(--color-s-likes)" title="Beğeni / sn" value={fmt1(s?.rate)} sub="5 sn ort." />;
}
function ViewerHead() {
  const s = S.status.value;
  return <ChartHead color="var(--color-s-viewers)" title="İzleyici" value={fmt(s?.viewers)} sub={s ? `zirve ${fmt(s.peakViewers)}` : undefined} />;
}
function FpsHead() {
  const s = S.status.value;
  const alive = !!s && s.overlay.at > 0 && s.now - s.overlay.at < 6000;
  return <ChartHead color="var(--color-s-fps)" title="Overlay FPS" value={alive ? fmt1(s!.overlay.fps) : '—'} sub="hedef 30" />;
}
function EpsHead() {
  const s = S.status.value;
  return <ChartHead color="var(--color-s-eps)" title="Olay / sn" value={fmt1(s?.bus.eventsPerSec)} />;
}

export function Charts() {
  return (
    <Card title="Canlı metrikler" icon={<ChartLine />} actions={<span class="text-[12px] text-ink-3">son 10 dakika</span>}>
      <div class="grid gap-x-6 gap-y-4 md:grid-cols-2">
        <div>
          <LikeHead />
          <LiveChart k="likeRate" title="Beğeni / sn" color="#e24d8b" unit="beğeni/sn" height={150} decimals minMax={5} />
        </div>
        <div>
          <ViewerHead />
          <LiveChart k="viewers" title="İzleyici" color="#338ced" unit="izleyici" height={150} minMax={10} />
        </div>
        <div>
          <FpsHead />
          <LiveChart k="fps" title="Overlay FPS" color="#00a888" unit="fps" height={90} decimals minMax={35} refLine={28} />
        </div>
        <div>
          <EpsHead />
          <LiveChart k="eps" title="Olay / sn" color="#9887ef" unit="olay/sn" height={90} decimals minMax={5} />
        </div>
      </div>
    </Card>
  );
}
