import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Platform } from './types.js';

// ---------- biçimlendirme ----------

const nf = new Intl.NumberFormat('tr-TR');
const nf1 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
export const fmt = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : nf.format(Math.round(n)));
export const fmt1 = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : nf1.format(n));
export function compact(n: number): string {
  if (n >= 1e6) return `${nf1.format(n / 1e6)} Mn`;
  if (n >= 1e4) return `${nf1.format(n / 1e3)} B`;
  return nf.format(Math.round(n));
}
export function duration(sec: number): string {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const p = (x: number) => String(x).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return 'şimdi';
  if (s < 60) return `${s} sn`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} dk`;
  return `${Math.floor(m / 60)} sa`;
}

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ---------- yapı taşları ----------

export function Card(props: {
  title: string;
  icon?: ComponentChildren;
  actions?: ComponentChildren;
  class?: string;
  bodyClass?: string;
  children: ComponentChildren;
  id?: string;
}) {
  const hid = props.id ? `${props.id}-h` : undefined;
  return (
    <section class={cx('card flex min-w-0 flex-col', props.class)} aria-labelledby={hid} id={props.id}>
      <header class="flex min-h-12 items-center gap-2 border-b border-line px-4 py-2.5">
        {props.icon && <span class="text-ink-3 [&>svg]:size-4">{props.icon}</span>}
        <h2 id={hid} class="text-[13px] font-semibold tracking-wide text-ink">
          {props.title}
        </h2>
        <div class="ml-auto flex items-center gap-2">{props.actions}</div>
      </header>
      <div class={cx('min-w-0 flex-1 p-4', props.bodyClass)}>{props.children}</div>
    </section>
  );
}

const PLATFORM: Record<Platform, { label: string; cls: string }> = {
  tiktok: { label: 'TikTok', cls: 'bg-tiktok/15 text-tiktok ring-tiktok/30' },
  youtube: { label: 'YouTube', cls: 'bg-youtube/15 text-youtube ring-youtube/30' },
  mock: { label: 'Mock', cls: 'bg-mock/15 text-ink-2 ring-mock/30' },
};
export function PlatformBadge({ p }: { p: Platform }) {
  const d = PLATFORM[p] ?? PLATFORM.mock;
  return <span class={cx('inline-flex h-5 items-center rounded-md px-1.5 text-[11px] font-semibold ring-1 ring-inset', d.cls)}>{d.label}</span>;
}

export type Tone = 'good' | 'warn' | 'crit' | 'neutral' | 'accent';
const TONE: Record<Tone, string> = {
  good: 'bg-good/12 text-good-ink ring-good/30',
  warn: 'bg-warn/12 text-warn ring-warn/30',
  crit: 'bg-crit/15 text-crit-ink ring-crit/35',
  neutral: 'bg-white/5 text-ink-2 ring-line-strong',
  accent: 'bg-accent-soft text-accent ring-accent/30',
};
export function Pill(props: { tone: Tone; children: ComponentChildren; title?: string; class?: string }) {
  return (
    <span title={props.title} class={cx('inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium ring-1 ring-inset', TONE[props.tone], props.class)}>
      {props.children}
    </span>
  );
}
export function Dot({ tone, pulse }: { tone: Tone; pulse?: boolean }) {
  const c = { good: 'bg-good', warn: 'bg-warn', crit: 'bg-crit', neutral: 'bg-ink-3', accent: 'bg-accent' }[tone];
  return <span aria-hidden="true" class={cx('inline-block size-2 shrink-0 rounded-full', c, pulse && 'pulse-soft')} />;
}

export function Progress({ value, max, color, label }: { value: number; max: number; color: string; label?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div class="bar-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label}>
      <div class="bar-fill" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

/**
 * Satır içi onay: ilk tıklama onay butonlarını açar, 5 sn içinde onaylanmazsa geri döner.
 * Tarayıcı confirm() penceresi kullanılmaz.
 */
export function ConfirmButton(props: {
  label: ComponentChildren;
  confirmLabel?: string;
  onConfirm: () => void;
  class?: string;
  disabled?: boolean;
  ariaLabel?: string;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [pending, setPending] = useState(false);
  const yesRef = useRef<HTMLButtonElement>(null);
  const { onPendingChange } = props;
  useEffect(() => {
    if (!pending) return;
    onPendingChange?.(true);
    yesRef.current?.focus();
    const t = setTimeout(() => setPending(false), 5000);
    return () => {
      clearTimeout(t);
      onPendingChange?.(false);
    };
  }, [pending]);
  if (!pending)
    return (
      <button type="button" class={cx('btn btn-sm', props.class)} disabled={props.disabled} aria-label={props.ariaLabel} onClick={() => setPending(true)}>
        {props.label}
      </button>
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: satır içi onay düğmeleri, fieldset düzeni bozar
    <span
      role="group"
      class="inline-flex items-center gap-1"
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === 'Escape') setPending(false);
      }}
    >
      <button
        ref={yesRef}
        type="button"
        class="btn btn-sm btn-danger"
        onClick={() => {
          setPending(false);
          props.onConfirm();
        }}
      >
        {props.confirmLabel ?? 'Evet'}
      </button>
      <button type="button" class="btn btn-sm btn-ghost" onClick={() => setPending(false)}>
        Vazgeç
      </button>
    </span>
  );
}

export function Segmented<T extends string>(props: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={props.label} class="inline-flex rounded-[10px] border border-line-strong bg-page p-0.5">
      {props.options.map((o) => {
        const on = o.value === props.value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: segmentli düğme grubu; role=radio + aria-checked bilinçli
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => !on && props.onChange(o.value)}
            class={cx('h-7 rounded-lg px-3 text-[12px] font-semibold transition-colors', on ? 'bg-surface-3 text-ink shadow-sm' : 'text-ink-3 hover:text-ink-2')}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Empty({ children }: { children: ComponentChildren }) {
  return <div class="flex min-h-20 items-center justify-center rounded-lg border border-dashed border-line px-4 py-6 text-center text-[13px] text-ink-3">{children}</div>;
}
