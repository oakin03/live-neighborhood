import { useEffect, useRef } from 'preact/hooks';
import uPlot from 'uplot';

/**
 * uPlot sarmalayıcıları (koyu tema; canlı metriklerle aynı eksen/ızgara tonları).
 * Tek eksen kuralı: her grafik tek ölçü gösterir. Üzerine gelince ipucu (değer + etiket).
 */

const INK_2 = '#9c9c9c';
const GRID = '#2a2d36';
const AXIS = '#474747';
const SURFACE = '#13151b';
const FONT = '11px Segoe UI, system-ui, sans-serif';

export function hexA(hex: string, a: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

interface Common {
  height: number;
  color: string;
  /** Değer biçimi (eksen ve ipucu) */
  fmt: (v: number) => string;
  /** İpucunda değerin yanında */
  unit?: string;
  label: string;
}

function useUPlot(build: (el: HTMLDivElement, tip: HTMLDivElement) => uPlot, deps: unknown[]) {
  const box = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    const u = build(el, tip.current!);
    const ro = new ResizeObserver(() => u.setSize({ width: Math.max(160, el.clientWidth), height: u.height }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.destroy();
    };
  }, deps);
  return { box, tip };
}

function placeTip(u: uPlot, el: HTMLElement, t: HTMLElement, text: string | null) {
  if (text === null || u.cursor.left == null || u.cursor.left < 0) {
    t.style.display = 'none';
    return;
  }
  t.textContent = text;
  t.style.display = 'block';
  const left = Math.min(u.cursor.left + u.bbox.left / devicePixelRatio + 12, el.clientWidth - t.offsetWidth - 4);
  t.style.left = `${Math.max(0, left)}px`;
  t.style.top = '2px';
}

/**
 * Kategorik/sıralı çubuk grafik: x = 0..n-1, etiketler ayrı.
 * Çubuk uçları yuvarlatılmış değil (uPlot) ama ince; aralarında yüzey boşluğu bırakılır.
 */
export function BarChart(props: Common & { labels: string[]; values: number[]; colors?: string[]; tipLabels?: string[]; labelEvery?: number }) {
  const key = JSON.stringify([props.labels, props.values, props.colors, props.color, props.height]);
  const { box, tip } = useUPlot(
    (el, t) => {
      const xs = props.values.map((_, i) => i);
      const bars = uPlot.paths.bars!({ size: [0.72, 46], gap: 2 });
      const every = props.labelEvery ?? Math.max(1, Math.ceil(props.labels.length / Math.max(2, Math.floor(el.clientWidth / 56))));
      const opts: uPlot.Options = {
        width: Math.max(160, el.clientWidth),
        height: props.height,
        padding: [10, 6, 0, 0],
        legend: { show: false },
        cursor: { y: false, points: { show: false }, drag: { x: false, y: false } },
        scales: {
          x: { time: false, range: () => [-0.6, Math.max(0, xs.length - 1) + 0.6] },
          y: { range: (_u, _min, max) => [0, Math.max(1, (max || 0) * 1.12)] },
        },
        axes: [
          {
            stroke: INK_2,
            grid: { show: false },
            ticks: { show: false },
            font: FONT,
            gap: 4,
            size: 26,
            splits: () => xs.filter((i) => i % every === 0),
            values: (_u, splits) => splits.map((i) => props.labels[i] ?? ''),
          },
          {
            stroke: INK_2,
            grid: { stroke: GRID, width: 1 },
            ticks: { show: false },
            font: FONT,
            size: 50,
            space: 28,
            values: (_u, splits) => splits.map((v) => props.fmt(v)),
          },
        ],
        series: [
          {},
          {
            label: props.label,
            stroke: props.color,
            fill: props.color,
            width: 0,
            paths: bars,
            points: { show: false },
          },
        ],
        hooks: {
          setCursor: [
            (u) => {
              const i = u.cursor.idx;
              const v = i == null ? null : props.values[i];
              placeTip(
                u,
                el,
                t,
                i == null || v == null ? null : `${props.tipLabels?.[i] ?? props.labels[i] ?? ''}  ·  ${props.fmt(v)}${props.unit ? ` ${props.unit}` : ''}`,
              );
            },
          ],
        },
      };
      if (props.colors) {
        // Çubuk başına renk (ör. köşe rengi): fill'i çizimden önce değiştir
        const colors = props.colors;
        opts.hooks!.draw = [
          (u) => {
            const ctx = u.ctx;
            ctx.save();
            const w = (u.bbox.width / Math.max(1, xs.length + 0.2)) * 0.72;
            for (let i = 0; i < xs.length; i++) {
              const v = props.values[i] ?? 0;
              const x = u.valToPos(i, 'x', true);
              const y = u.valToPos(v, 'y', true);
              const y0 = u.valToPos(0, 'y', true);
              ctx.fillStyle = colors[i] ?? props.color;
              ctx.fillRect(x - w / 2, y, w, y0 - y);
            }
            ctx.restore();
          },
        ];
        opts.series[1]!.fill = 'transparent';
        opts.series[1]!.stroke = 'transparent';
      }
      return new uPlot(opts, [xs, props.values] as uPlot.AlignedData, el);
    },
    [key],
  );
  return (
    <div class="relative min-w-0">
      <div ref={box} class="w-full" role="img" aria-label={props.label} />
      <div ref={tip} class="chart-tip" style={{ display: 'none' }} />
    </div>
  );
}

const hhmm = (t: number) => {
  const d = new Date(t * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Zaman serisi çizgi grafik (x saniye cinsinden unix zamanı). */
export function LineChart(props: Common & { t: number[]; values: (number | null)[] }) {
  const key = JSON.stringify([props.t.length, props.t[0], props.t[props.t.length - 1], props.values.length, props.color]);
  const { box, tip } = useUPlot(
    (el, t) => {
      const opts: uPlot.Options = {
        width: Math.max(160, el.clientWidth),
        height: props.height,
        padding: [10, 6, 0, 0],
        legend: { show: false },
        cursor: { y: false, points: { size: 8, width: 2, stroke: SURFACE, fill: props.color }, drag: { x: false, y: false } },
        scales: { x: { time: true }, y: { range: (_u, _min, max) => [0, Math.max(1, Math.ceil((max || 0) * 1.12))] } },
        axes: [
          {
            stroke: INK_2,
            grid: { show: false },
            ticks: { stroke: AXIS, size: 4, width: 1 },
            font: FONT,
            space: 64,
            size: 26,
            values: (_u, splits) => splits.map(hhmm),
          },
          {
            stroke: INK_2,
            grid: { stroke: GRID, width: 1 },
            ticks: { show: false },
            font: FONT,
            size: 50,
            space: 28,
            values: (_u, splits) => splits.map((v) => props.fmt(v)),
          },
        ],
        series: [
          {},
          {
            label: props.label,
            stroke: props.color,
            width: 2,
            fill: (u: uPlot) => {
              const g = u.ctx.createLinearGradient(0, u.bbox.top, 0, u.bbox.top + u.bbox.height);
              g.addColorStop(0, hexA(props.color, 0.26));
              g.addColorStop(1, hexA(props.color, 0.01));
              return g;
            },
            points: { show: false },
          },
        ],
        hooks: {
          setCursor: [
            (u) => {
              const i = u.cursor.idx;
              const v = i == null ? null : props.values[i];
              placeTip(
                u,
                el,
                t,
                i == null ? null : `${hhmm(props.t[i]!)}  ·  ${v == null ? 'veri yok' : `${props.fmt(v)}${props.unit ? ` ${props.unit}` : ''}`}`,
              );
            },
          ],
        },
      };
      return new uPlot(opts, [props.t, props.values] as uPlot.AlignedData, el);
    },
    [key],
  );
  return (
    <div class="relative min-w-0">
      <div ref={box} class="w-full" role="img" aria-label={props.label} />
      <div ref={tip} class="chart-tip" style={{ display: 'none' }} />
    </div>
  );
}
