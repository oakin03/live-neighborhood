import {
  CalendarClock,
  ChartColumn,
  ChevronRight,
  Clock,
  Coins,
  Download,
  Flame,
  Gem,
  Gift,
  Heart,
  Info,
  Lightbulb,
  MapPin,
  Radio,
  Share2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  TriangleExclamationPoint,
  Trophy,
  UserPlus,
  Users,
  Vote,
  X,
} from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { CornerRow, Dashboard, HourCell, Insight, SessionDetail, SessionRow, TrendPoint, VoteRow } from '../../../../src/shared/stats.js';
import type { Platform } from '../types.js';
import { Card, Empty, PlatformBadge, Segmented, cx } from '../ui.js';
import { BarChart, LineChart } from './charts.js';
import { csvUrl, loadSession, setPeriod } from './data.js';
import { change, clock, dateTime, dayLabel, dec1, hh, hours, int, pct, short, tl, usd } from './fmt.js';

// ---------- ortak parçalar ----------

/** Veri sözlüğü: oy bileşenleri (kimlik rengi, metin değil) */
export const VOTE_COLORS = { chat: '#338ced', like: '#e24d8b', gift: '#d28e05' } as const;
const COIN = '#fbb315';

export function Estimated({ class: c }: { class?: string }) {
  return (
    <span
      title="Tahmini: config/economy.json → revenue oranlarıyla hesaplanır. Gerçek ödeme platform kesintisi ve kura göre değişir."
      class={cx(
        'inline-flex h-[18px] items-center rounded px-1.5 text-[10px] font-semibold uppercase tracking-wider text-warn ring-1 ring-inset ring-warn/30',
        c,
      )}
    >
      tahmini
    </span>
  );
}

function CsvButton({ kind, label = 'CSV' }: { kind: string; label?: string }) {
  return (
    <a class="btn btn-sm btn-ghost" href={csvUrl(kind)} download aria-label={`${label} olarak indir`} title="Excel için CSV (; ayırıcı)">
      <Download size={13} />
      <span class="hidden sm:inline">{label}</span>
    </a>
  );
}

function Delta({ cur, prev, invert }: { cur: number; prev: number | undefined | null; invert?: boolean }) {
  const d = change(cur, prev);
  if (d === null || Math.abs(d) < 0.005) return null;
  const up = d > 0;
  const good = invert ? !up : up;
  return (
    <span
      class={cx('inline-flex items-center gap-0.5 text-[11px] font-semibold', good ? 'text-good-ink' : 'text-crit-ink')}
      title="Önceki eşit uzunluktaki döneme göre"
    >
      {up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
      {pct(Math.abs(d))}
    </span>
  );
}

function Swatch({ color }: { color: string }) {
  return <span aria-hidden="true" class="inline-block size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />;
}

function Th({ children, right, class: c }: { children?: ComponentChildren; right?: boolean; class?: string }) {
  return (
    <th class={cx('whitespace-nowrap px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-3', right ? 'text-right' : 'text-left', c)}>
      {children}
    </th>
  );
}
function Td({ children, right, class: c }: { children?: ComponentChildren; right?: boolean; class?: string }) {
  return <td class={cx('whitespace-nowrap px-3 py-2', right && 'num text-right', c)}>{children}</td>;
}

function ShareBar({ value, color }: { value: number; color: string }) {
  return (
    <div class="h-1.5 w-full min-w-12 overflow-hidden rounded-full bg-surface-3">
      <div class="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value * 100))}%`, background: color }} />
    </div>
  );
}

// ---------- 1) KPI ----------

function Kpi(props: { icon: ComponentChildren; label: string; value: ComponentChildren; sub?: ComponentChildren; delta?: ComponentChildren }) {
  return (
    <div class="card flex min-w-0 flex-col gap-1 p-3.5">
      <div class="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-3 [&>svg]:size-3.5">
        {props.icon}
        <span class="truncate">{props.label}</span>
        <span class="ml-auto">{props.delta}</span>
      </div>
      <div class="num truncate text-[22px] font-semibold leading-tight">{props.value}</div>
      {props.sub && <div class="num truncate text-[12px] text-ink-3">{props.sub}</div>}
    </div>
  );
}

export function KpiRow({ d }: { d: Dashboard }) {
  const s = d.summary;
  const p = d.prev;
  const rv = s.revenue;
  const ytOnly = rv.youtubeGrossTry > 0;
  return (
    <section aria-label="Özet göstergeler" class="grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,3fr)]">
      {/* Ana para birimi: TikTok jetonu */}
      <div class="card relative flex min-w-0 flex-col justify-between gap-3 overflow-hidden p-4">
        <div
          aria-hidden="true"
          class="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full opacity-25 blur-3xl"
          style={{ background: 'radial-gradient(circle, #fbb315, transparent 70%)' }}
        />
        <div class="flex items-center gap-2 text-[12px] font-medium text-ink-2">
          <span class="grid size-7 place-items-center rounded-lg bg-warn/15 text-warn">
            <Coins size={15} />
          </span>
          TikTok jeton
          <span class="ml-auto">
            <Delta cur={rv.coins} prev={p?.revenue.coins} />
          </span>
        </div>
        <div>
          <div class="num text-[34px] font-bold leading-none tracking-tight sm:text-[40px]">{int(rv.coins)}</div>
          <div class="num mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
            <span class="inline-flex items-center gap-1">
              <Gem size={13} class="text-s-viewers" /> {int(rv.diamonds)} elmas
            </span>
            <span class="text-ink-3">·</span>
            <span>{int(s.giftCount)} hediye</span>
            <span class="text-ink-3">·</span>
            <span>{int(s.supporters)} destekçi</span>
          </div>
        </div>
        <div class="flex flex-wrap items-end justify-between gap-2 border-t border-line pt-3">
          <div>
            <div class="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-3">
              Kazanç <Estimated />
            </div>
            {d.revenue.configured ? (
              <div class="num text-[20px] font-semibold">
                {tl(rv.try)} <span class="text-[14px] font-normal text-ink-3">· {usd(rv.usd)}</span>
              </div>
            ) : (
              <div class="text-[13px] text-ink-3">Oranlar ayarlanmadı (economy.json → revenue)</div>
            )}
          </div>
          <div class="num text-right text-[12px] text-ink-3">
            {d.revenue.configured && <div>yayın saati başına {tl(s.tryPerHour)}</div>}
            {ytOnly && <div>YouTube Super Chat brüt {tl(rv.youtubeGrossTry)}</div>}
          </div>
        </div>
      </div>
      <div class="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        <Kpi icon={<Heart />} label="Beğeni" value={short(s.likes)} sub={`${int(s.likesPerMin)} / dk`} delta={<Delta cur={s.likes} prev={p?.likes} />} />
        <Kpi icon={<Share2 />} label="Paylaşım" value={int(s.shares)} delta={<Delta cur={s.shares} prev={p?.shares} />} />
        <Kpi icon={<UserPlus />} label="Takip" value={int(s.follows)} delta={<Delta cur={s.follows} prev={p?.follows} />} />
        <Kpi
          icon={<Sparkles />}
          label="Yeni izleyici"
          value={int(s.newPlayers)}
          sub={`${int(s.joins)} giriş`}
          delta={<Delta cur={s.newPlayers} prev={p?.newPlayers} />}
        />
        <Kpi
          icon={<Users />}
          label="Ort. izleyici"
          value={dec1(s.avgViewers)}
          sub={`zirve ${int(s.peakViewers)}`}
          delta={<Delta cur={s.avgViewers} prev={p?.avgViewers} />}
        />
        <Kpi
          icon={<Clock />}
          label="Yayın süresi"
          value={hours(s.streamMs)}
          sub={`${int(s.sessions)} yayın`}
          delta={<Delta cur={s.streamMs} prev={p?.streamMs} />}
        />
        <Kpi icon={<Gift />} label="Hediye / saat" value={s.streamMs > 0 ? dec1(s.giftCount / (s.streamMs / 3.6e6)) : '—'} sub={`${int(s.giftCount)} hediye`} />
        <Kpi
          icon={<Coins />}
          label="Jeton / saat"
          value={s.streamMs > 0 ? int(rv.coins / (s.streamMs / 3.6e6)) : '—'}
          sub={d.revenue.configured ? `≈ ${tl(s.tryPerHour)} / sa` : undefined}
        />
      </div>
    </section>
  );
}

// ---------- Trend ----------

type TrendMetric = 'coins' | 'revenueTry' | 'likes' | 'avgViewers' | 'follows';
const TREND: Record<TrendMetric, { label: string; color: string; fmt: (v: number) => string }> = {
  coins: { label: 'Jeton', color: COIN, fmt: short },
  revenueTry: { label: 'Tahmini ₺', color: '#0aac23', fmt: (v) => `₺${short(v)}` },
  likes: { label: 'Beğeni', color: '#e24d8b', fmt: short },
  avgViewers: { label: 'Ort. izleyici', color: '#338ced', fmt: (v) => dec1(v) },
  follows: { label: 'Takip', color: '#9887ef', fmt: short },
};
const GRAN_LABEL = { hour: 'saatlik', day: 'günlük', week: 'haftalık', session: 'yayın başına' } as const;

export function TrendCard({ d }: { d: Dashboard }) {
  const [m, setM] = useState<TrendMetric>('coins');
  const pts: TrendPoint[] = d.trend;
  const meta = TREND[m];
  return (
    <Card
      title="Gidişat"
      icon={<ChartColumn />}
      actions={<span class="text-[12px] text-ink-3">{GRAN_LABEL[d.granularity]}</span>}
      bodyClass="flex flex-col gap-3"
    >
      <div class="-mx-1 overflow-x-auto px-1 [&_button]:whitespace-nowrap">
        <Segmented
          value={m}
          onChange={setM}
          label="Gösterilen ölçü"
          options={(Object.keys(TREND) as TrendMetric[]).map((k) => ({ value: k, label: TREND[k].label }))}
        />
      </div>
      {pts.length === 0 ? (
        <Empty>Bu dönemde veri yok.</Empty>
      ) : (
        <BarChart
          label={`${meta.label} — ${GRAN_LABEL[d.granularity]}`}
          height={typeof innerWidth === 'number' && innerWidth < 640 ? 180 : 270}
          color={meta.color}
          fmt={meta.fmt}
          labels={pts.map((p) => (d.granularity === 'hour' ? p.label.slice(-5) : p.label))}
          tipLabels={pts.map((p) => (d.granularity === 'day' ? dayLabel(p.start) : p.label))}
          values={pts.map((p) => p[m])}
        />
      )}
    </Card>
  );
}

// ---------- 7) Öneriler ----------

const TONE_ICON = { good: Trophy, info: Lightbulb, warn: TriangleExclamationPoint } as const;
const TONE_CLS = {
  good: 'bg-good/12 text-good-ink',
  info: 'bg-accent-soft text-accent',
  warn: 'bg-warn/12 text-warn',
} as const;

export function InsightsCard({ list }: { list: Insight[] }) {
  return (
    <Card title="Öneriler" icon={<Lightbulb />} id="oneriler" actions={<span class="text-[12px] text-ink-3">kayıtlı sayılardan, kural tabanlı</span>}>
      {list.length === 0 ? (
        <Empty>Öneri için henüz yeterli veri yok. Birkaç yayın sonra burada köşe ve saat önerileri çıkar.</Empty>
      ) : (
        <ul class="grid gap-2.5 md:grid-cols-2 xl:grid-cols-1">
          {list.map((x) => {
            const Icon = TONE_ICON[x.tone];
            return (
              <li key={x.id} class="flex gap-3 rounded-xl border border-line bg-surface-2 p-3">
                <span class={cx('grid size-8 shrink-0 place-items-center rounded-lg', TONE_CLS[x.tone])}>
                  <Icon size={16} />
                </span>
                <div class="min-w-0">
                  <div class="text-[14px] font-semibold leading-snug">{x.title}</div>
                  <div class="mt-0.5 text-[13px] text-ink-2">{x.detail}</div>
                  <div class="mt-1 flex items-center gap-1 text-[11px] text-ink-3">
                    <Info size={11} /> {x.basis}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ---------- 2) Köşeler ----------

type CornerMetric = 'coinsPerHour' | 'tryPerHour' | 'coins' | 'likesPerMin' | 'avgViewers' | 'played';
const CORNER_METRIC: Record<CornerMetric, { label: string; get: (c: CornerRow) => number; fmt: (v: number) => string }> = {
  coinsPerHour: { label: 'Jeton / saat', get: (c) => c.coinsPerHour, fmt: int },
  tryPerHour: { label: '₺ / saat', get: (c) => c.tryPerHour, fmt: (v) => tl(v) },
  coins: { label: 'Toplam jeton', get: (c) => c.revenue.coins, fmt: short },
  likesPerMin: { label: 'Beğeni / dk', get: (c) => c.likesPerMin, fmt: int },
  avgViewers: { label: 'Ort. izleyici', get: (c) => c.avgViewers, fmt: dec1 },
  played: { label: 'Oynanan süre', get: (c) => c.playedMs, fmt: hours },
};

export function CornersCard({ d }: { d: Dashboard }) {
  const [m, setM] = useState<CornerMetric>('coinsPerHour');
  const meta = CORNER_METRIC[m];
  const rows = d.corners;
  const max = Math.max(1, ...rows.map(meta.get));
  const sorted = [...rows].sort((a, b) => meta.get(b) - meta.get(a));
  return (
    <Card title="Köşeler" icon={<MapPin />} id="koseler" actions={<CsvButton kind="corners" />} bodyClass="flex flex-col gap-4">
      {rows.length === 0 ? (
        <Empty>Bu dönemde köşe turu yok.</Empty>
      ) : (
        <>
          <div class="-mx-1 overflow-x-auto px-1 [&_button]:whitespace-nowrap">
            <Segmented
              value={m}
              onChange={setM}
              label="Köşe karşılaştırma ölçüsü"
              options={(Object.keys(CORNER_METRIC) as CornerMetric[]).map((k) => ({ value: k, label: CORNER_METRIC[k].label }))}
            />
          </div>
          <ul class="grid gap-2.5" aria-label={`Köşeler — ${meta.label}`}>
            {sorted.map((c, i) => {
              const v = meta.get(c);
              return (
                <li
                  key={c.id}
                  class="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_auto] items-center gap-3 sm:grid-cols-[11rem_minmax(0,1fr)_7rem]"
                  title={`${c.corner}: ${meta.fmt(v)}`}
                >
                  <div class="flex min-w-0 items-center gap-2">
                    <Swatch color={c.color} />
                    <span class="truncate text-[13px] font-medium">{c.corner}</span>
                    {i === 0 && v > 0 && <Trophy size={13} class="shrink-0 text-warn" aria-label="en yüksek" />}
                  </div>
                  <div class="h-5 overflow-hidden rounded-md bg-surface-2">
                    <div class="h-full rounded-r-md transition-[width] duration-500" style={{ width: `${(v / max) * 100}%`, background: c.color }} />
                  </div>
                  <div class="num text-right text-[13px] font-semibold">{meta.fmt(v)}</div>
                </li>
              );
            })}
          </ul>
          <div class="-mx-4 overflow-x-auto border-t border-line">
            <table class="w-full text-[13px]">
              <thead class="bg-surface-2/50">
                <tr>
                  <Th class="sticky left-0 z-[1] bg-surface">Köşe</Th>
                  <Th right>Oynanan</Th>
                  <Th right>Jeton</Th>
                  <Th right>Jeton/sa</Th>
                  <Th right>
                    ₺ <span class="normal-case tracking-normal text-warn">tah.</span>
                  </Th>
                  <Th right>₺/sa</Th>
                  <Th right>Beğeni/dk</Th>
                  <Th right>Paylaşım</Th>
                  <Th right>Takip</Th>
                  <Th right>Yeni</Th>
                  <Th right>Ort. izl.</Th>
                  <Th right>5. dk tutma</Th>
                  <Th right>Oy kazanma</Th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                {rows.map((c) => (
                  <tr key={c.id} class="hover:bg-surface-2/60">
                    <Td class="sticky left-0 z-[1] bg-surface">
                      <span class="flex items-center gap-2 font-medium">
                        <Swatch color={c.color} />
                        {c.corner}
                      </span>
                    </Td>
                    <Td right>
                      {hours(c.playedMs)} <span class="text-ink-3">· {c.runs} tur</span>
                    </Td>
                    <Td right>{int(c.revenue.coins)}</Td>
                    <Td right class="font-semibold">
                      {int(c.coinsPerHour)}
                    </Td>
                    <Td right>{tl(c.revenue.try)}</Td>
                    <Td right>{tl(c.tryPerHour)}</Td>
                    <Td right>{int(c.likesPerMin)}</Td>
                    <Td right>{int(c.shares)}</Td>
                    <Td right>{int(c.follows)}</Td>
                    <Td right>{int(c.newPlayers)}</Td>
                    <Td right>{dec1(c.avgViewers)}</Td>
                    <Td right>
                      <Retention r={c.retention} />
                    </Td>
                    <Td right>
                      {c.votes.contested
                        ? `${pct(c.votes.contestedWinRate)} (${c.votes.contestedWins}/${c.votes.contested})`
                        : c.votes.appearances
                          ? `${c.votes.wins}/${c.votes.appearances}`
                          : '—'}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="text-[12px] text-ink-3">
            <b class="font-semibold text-ink-2">Jeton/sa</b> = köşede oynanan her saat için gelen TikTok jetonu (asıl karşılaştırma). ₺ tahmini; YouTube Super
            Chat dahil.
            <b class="font-semibold text-ink-2"> 5. dk tutma</b> = köşe açıldıktan 5 dk sonraki izleyici ÷ açılıştaki izleyici.
          </p>
        </>
      )}
    </Card>
  );
}

function Retention({ r }: { r: number | null }) {
  if (r == null) return <span class="text-ink-3">—</span>;
  const d = r - 1;
  return (
    <span class={cx('font-semibold', d >= 0.02 ? 'text-good-ink' : d <= -0.05 ? 'text-crit-ink' : 'text-ink-2')}>
      {d >= 0 ? '+' : '−'}
      {pct(Math.abs(d))}
    </span>
  );
}

// ---------- 3) Hediyeler ----------

const TIER_COLORS = ['#7a8194', '#338ced', '#00a888', '#9887ef', '#fbb315'];

export function GiftsCard({ d }: { d: Dashboard }) {
  const g = d.gifts;
  const [all, setAll] = useState(false);
  const names = all ? g.byName : g.byName.slice(0, 10);
  const maxName = Math.max(1, ...g.byName.map((x) => x.units));
  return (
    <Card title="Hediyeler" icon={<Gift />} id="hediyeler" actions={<CsvButton kind="gifts" label="Hediyeler CSV" />} bodyClass="grid grid-cols-1 gap-5">
      {g.byName.length === 0 ? (
        <Empty>Bu dönemde hediye yok.</Empty>
      ) : (
        <>
          <div>
            <h3 class="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-3">Kademeye göre (tahmini kazanç payı)</h3>
            <div class="flex h-7 w-full gap-[2px] overflow-hidden rounded-lg" role="img" aria-label="Kademe payları">
              {g.byTier
                .filter((t) => t.share > 0)
                .map((t) => (
                  <div
                    key={t.tier}
                    class="grid h-full min-w-0 place-items-center text-[11px] font-semibold text-black/80"
                    style={{ width: `${t.share * 100}%`, background: TIER_COLORS[t.tier - 1] }}
                    title={`K${t.tier}: ${pct(t.share)} · ${int(t.units)} jeton`}
                  >
                    {t.share > 0.07 ? `K${t.tier}` : ''}
                  </div>
                ))}
            </div>
            <div class="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] sm:grid-cols-5">
              {g.byTier.map((t) => (
                <div key={t.tier} class="flex min-w-0 items-center gap-1.5">
                  <Swatch color={TIER_COLORS[t.tier - 1]!} />
                  <span class="font-semibold">K{t.tier}</span>
                  <span class="num truncate text-ink-3">
                    {pct(t.share)} · {int(t.count)} adet
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div class="grid gap-5 xl:grid-cols-2">
            <div class="min-w-0">
              <h3 class="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-3">Hediye adına göre</h3>
              <ul class="grid gap-1.5">
                {names.map((x) => (
                  <li key={`${x.name}|${x.platform}`} class="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-[13px]">
                    <span class="flex min-w-0 items-center gap-1.5">
                      <span class="rounded bg-surface-3 px-1 text-[10px] font-bold text-ink-2">K{x.tier}</span>
                      <span class="truncate">{x.name}</span>
                      {x.platform === 'youtube' && <PlatformBadge p="youtube" />}
                    </span>
                    <div class="h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <div class="h-full rounded-full" style={{ width: `${(x.units / maxName) * 100}%`, background: TIER_COLORS[x.tier - 1] }} />
                    </div>
                    <span class="num text-right">
                      <b class="font-semibold">{short(x.units)}</b>{' '}
                      <span class="text-ink-3">
                        {x.platform === 'youtube' ? '₺' : 'jeton'} · {int(x.items)} adet
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {g.byName.length > 10 && (
                <button type="button" class="btn btn-sm btn-ghost mt-2" onClick={() => setAll(!all)}>
                  {all ? 'Daha az göster' : `Tümü (${g.byName.length})`}
                </button>
              )}
            </div>
            <div class="min-w-0">
              <div class="mb-2 flex items-center gap-2">
                <h3 class="text-[12px] font-semibold uppercase tracking-wider text-ink-3">En çok destekleyenler</h3>
                <span class="ml-auto text-[12px] text-ink-3">ilk 5 = kazancın {pct(g.top5Share)}</span>
                <CsvButton kind="supporters" />
              </div>
              <div class="-mx-4 overflow-x-auto sm:mx-0">
                <table class="w-full text-[13px]">
                  <thead>
                    <tr class="border-b border-line">
                      <Th>#</Th>
                      <Th>Kim</Th>
                      <Th right>Jeton</Th>
                      <Th right>₺ tah.</Th>
                      <Th>Pay</Th>
                      <Th>Köşe</Th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-line">
                    {g.supporters.slice(0, 12).map((x, i) => {
                      const color = d.corners.find((c) => c.id === x.topConcept)?.color ?? '#6f7686';
                      return (
                        <tr key={x.key}>
                          <Td class="text-ink-3">{i + 1}</Td>
                          <Td>
                            <span class="flex max-w-[11rem] items-center gap-1.5">
                              <span class="truncate font-medium">{x.nick}</span>
                              {x.platform !== 'tiktok' && <PlatformBadge p={x.platform as Platform} />}
                            </span>
                          </Td>
                          <Td right class="font-semibold">
                            {x.platform === 'youtube' ? '—' : int(x.units)}
                          </Td>
                          <Td right>{tl(x.revenue.try)}</Td>
                          <Td class="w-20">
                            <ShareBar value={x.share / Math.max(0.0001, g.supporters[0]?.share ?? 1)} color={COIN} />
                          </Td>
                          <Td>
                            <span class="flex items-center gap-1.5 text-ink-2">
                              <Swatch color={color} />
                              {x.topCorner}
                            </span>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

// ---------- 4) Anketler ----------

function VoteBars({ v }: { v: VoteRow }) {
  return (
    <div class="grid gap-1.5">
      {v.candidates.map((x) => (
        <div key={x.id} class="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_3.2rem] items-center gap-2 text-[12px]">
          <span class={cx('flex min-w-0 items-center gap-1', v.winner === x.id ? 'font-semibold text-ink' : 'text-ink-2')}>
            {v.winner === x.id && <Trophy size={12} class="shrink-0 text-warn" aria-label="kazanan" />}
            <span class="truncate">{x.name}</span>
          </span>
          <div
            class="flex h-3.5 gap-[2px] overflow-hidden rounded bg-surface-3"
            role="img"
            aria-label={`${x.name}: yorum ${pct(x.chatPct)}, beğeni ${pct(x.likePct)}, hediye ${pct(x.giftPct)}`}
            title={`Yorum ${int(x.chat)} · Beğeni ${dec1(x.like)} · Hediye ${dec1(x.gift)}`}
          >
            {x.chatPct > 0 && <div style={{ width: `${x.chatPct * 100}%`, background: VOTE_COLORS.chat }} />}
            {x.likePct > 0 && <div style={{ width: `${x.likePct * 100}%`, background: VOTE_COLORS.like }} />}
            {x.giftPct > 0 && <div style={{ width: `${x.giftPct * 100}%`, background: VOTE_COLORS.gift }} />}
          </div>
          <span class="num text-right font-semibold">{v.detailed ? pct(x.share) : '—'}</span>
        </div>
      ))}
    </div>
  );
}

export function VoteLegend() {
  return (
    <div class="flex flex-wrap gap-3 text-[12px] text-ink-2">
      <span class="flex items-center gap-1.5">
        <Swatch color={VOTE_COLORS.chat} /> Yorum oyu
      </span>
      <span class="flex items-center gap-1.5">
        <Swatch color={VOTE_COLORS.like} /> Beğeni oyu
      </span>
      <span class="flex items-center gap-1.5">
        <Swatch color={VOTE_COLORS.gift} /> Hediye oyu
      </span>
    </div>
  );
}

export function VotesCard({ d }: { d: Dashboard }) {
  const v = d.votes;
  const [n, setN] = useState(8);
  const colorOf = (id: string) => d.corners.find((c) => c.id === id)?.color ?? '#6f7686';
  return (
    <Card title="Anketler" icon={<Vote />} id="anketler" actions={<CsvButton kind="votes" />} bodyClass="grid grid-cols-1 gap-5">
      {v.total === 0 ? (
        <Empty>Bu dönemde oylama yok.</Empty>
      ) : (
        <>
          <div class="grid gap-3 sm:grid-cols-3">
            <div class="rounded-xl bg-surface-2 p-3">
              <div class="text-[11px] font-medium uppercase tracking-wider text-ink-3">Oylama</div>
              <div class="num text-[22px] font-semibold">{int(v.total)}</div>
              <div class="text-[12px] text-ink-3">
                {int(v.decided)} kazananla bitti · {int(v.total - v.decided)} yetersiz oy
              </div>
            </div>
            {v.byConcept.slice(0, 2).map((x) => (
              <div key={x.id} class="rounded-xl bg-surface-2 p-3">
                <div class="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-3">
                  <Swatch color={colorOf(x.id)} /> {x.name}
                </div>
                <div class="num text-[22px] font-semibold">{x.contested ? pct(x.contestedWinRate) : `${x.wins}/${x.appearances}`}</div>
                <div class="text-[12px] text-ink-3">
                  {x.contested ? `${x.contestedWins}/${x.contested} rakipli oylamada kazandı · ort. pay ${pct(x.avgShare)}` : 'geçiş oylaması kabulü'}
                </div>
              </div>
            ))}
          </div>
          <div class="min-w-0">
            <div class="mb-2 flex flex-wrap items-center gap-2">
              <h3 class="text-[12px] font-semibold uppercase tracking-wider text-ink-3">Köşe bazında</h3>
            </div>
            <div class="-mx-4 overflow-x-auto sm:mx-0">
              <table class="w-full text-[13px]">
                <thead>
                  <tr class="border-b border-line">
                    <Th>Köşe</Th>
                    <Th right>Aday</Th>
                    <Th right>Kazandı</Th>
                    <Th right>Rakipli kazanma</Th>
                    <Th right>Ort. oy payı</Th>
                    <Th class="w-1/3" />
                  </tr>
                </thead>
                <tbody class="divide-y divide-line">
                  {v.byConcept.map((x) => (
                    <tr key={x.id}>
                      <Td>
                        <span class="flex items-center gap-2 font-medium">
                          <Swatch color={colorOf(x.id)} />
                          {x.name}
                        </span>
                      </Td>
                      <Td right>{int(x.appearances)}</Td>
                      <Td right>{int(x.wins)}</Td>
                      <Td right class="font-semibold">
                        {x.contested ? pct(x.contestedWinRate) : '—'}
                      </Td>
                      <Td right>{x.contested ? pct(x.avgShare) : '—'}</Td>
                      <Td>
                        <ShareBar value={x.avgShare} color={colorOf(x.id)} />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-[12px] font-semibold uppercase tracking-wider text-ink-3">Son oylamalar</h3>
              <VoteLegend />
            </div>
            <ul class="grid gap-3 md:grid-cols-2">
              {v.list.slice(0, n).map((x) => (
                <li key={x.id} class="rounded-xl border border-line p-3">
                  <div class="mb-2 flex items-center gap-2 text-[12px] text-ink-3">
                    <span class="num">{dateTime(x.at)}</span>
                    <span>·</span>
                    <span>{x.voters != null ? `${int(x.voters)} kişi oy verdi` : `${int(x.totalVotes)} oy`}</span>
                    {!x.winner && <span class="ml-auto text-warn">yetersiz oy — köşe değişmedi</span>}
                  </div>
                  <VoteBars v={x} />
                </li>
              ))}
            </ul>
            {v.list.length > n && (
              <button type="button" class="btn btn-sm btn-ghost mt-2" onClick={() => setN(n + 12)}>
                Daha fazla göster
              </button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

// ---------- 5) Saatler ----------

type HourMetric = 'voteShare' | 'avgViewers' | 'coinsPerHour' | 'likesPerMin' | 'minutes';
const HOUR_METRIC: Record<HourMetric, { label: string; get: (c: HourCell) => number | null; fmt: (v: number) => string; hint: string }> = {
  voteShare: { label: 'Oy payı', get: (c) => c.voteShare, fmt: (v) => pct(v), hint: 'O saatteki oylamalarda köşenin ortalama oy payı (talep)' },
  avgViewers: { label: 'Ort. izleyici', get: (c) => (c.minutes ? c.avgViewers : null), fmt: (v) => int(v), hint: 'Köşe oynarken ortalama izleyici' },
  coinsPerHour: { label: 'Jeton / saat', get: (c) => (c.minutes ? c.coinsPerHour : null), fmt: short, hint: 'Köşe oynarken saat başına TikTok jetonu' },
  likesPerMin: { label: 'Beğeni / dk', get: (c) => (c.minutes ? c.likesPerMin : null), fmt: short, hint: 'Köşe oynarken dakikada beğeni' },
  minutes: { label: 'Oynanan dk', get: (c) => (c.minutes ? c.minutes : null), fmt: int, hint: 'Bu saatte toplam kaç dakika oynandı' },
};

/** Sıralı tek ton: koyu yüzeyden vurgu moruna (açıklık arttıkça değer artar). */
function heat(t: number): string {
  const a = [26, 29, 37];
  const b = [169, 156, 255];
  const k = Math.max(0, Math.min(1, t)) ** 0.8;
  return `rgb(${a.map((x, i) => Math.round(x + ((b[i] as number) - x) * k)).join(',')})`;
}

export function HoursCard({ d }: { d: Dashboard }) {
  const [m, setM] = useState<HourMetric>('voteShare');
  const meta = HOUR_METRIC[m];
  const h = d.hours;
  const rows = [
    ...h.concepts.map((c) => ({ id: c.id, label: c.corner, color: c.color, cells: h.cells[c.id] ?? [] })),
    { id: '', label: 'Tümü', color: '#6f7686', cells: h.overall },
  ];
  const show = m === 'voteShare' ? rows.filter((r) => r.id) : rows;
  const vals = show.flatMap((r) => r.cells.map(meta.get)).filter((v): v is number => v != null);
  const max = Math.max(...vals, 0);
  const min = m === 'voteShare' ? 0 : 0;
  const hoursActive = h.overall.filter((c) => c.minutes > 0);
  // Kompakt görünüm: yalnızca yayın yapılan saatler (gece yarısını aşan yayınlarda boş saatler atlanır)
  const span = circularOrder(hoursActive.map((c) => c.hour));
  const [full, setFull] = useState(false);
  const cols = full ? Array.from({ length: 24 }, (_, i) => i) : span;
  return (
    <Card title="Saatler" icon={<CalendarClock />} id="saatler" actions={<CsvButton kind="hours" />} bodyClass="grid grid-cols-1 gap-5">
      {hoursActive.length === 0 ? (
        <Empty>Bu dönemde saatlik veri yok.</Empty>
      ) : (
        <>
          <div class="flex flex-wrap items-center gap-2">
            <div class="-mx-1 max-w-full overflow-x-auto px-1 [&_button]:whitespace-nowrap">
              <Segmented
                value={m}
                onChange={setM}
                label="Isı haritası ölçüsü"
                options={(Object.keys(HOUR_METRIC) as HourMetric[]).map((k) => ({ value: k, label: HOUR_METRIC[k].label }))}
              />
            </div>
            <label class="ml-auto flex items-center gap-1.5 text-[12px] text-ink-3">
              <input type="checkbox" checked={full} onChange={(e) => setFull((e.target as HTMLInputElement).checked)} class="accent-[var(--color-accent)]" />
              24 saat
            </label>
          </div>
          <p class="-mt-2 text-[12px] text-ink-3">{meta.hint}. Koyu = düşük, açık = yüksek.</p>
          <div class="-mx-4 overflow-x-auto px-4">
            <table class="border-separate border-spacing-[2px] text-[11px]" aria-label={`Saat × köşe — ${meta.label}`}>
              <thead>
                <tr>
                  <th class="sticky left-0 z-[1] bg-surface" />
                  {cols.map((x) => (
                    <th key={x} class="num min-w-9 px-0 pb-1 text-center font-medium text-ink-3">
                      {String(x).padStart(2, '0')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {show.map((r) => (
                  <tr key={r.id || 'all'}>
                    <th
                      scope="row"
                      class={cx('sticky left-0 z-[1] bg-surface pr-2 text-left text-[12px] font-medium whitespace-nowrap', !r.id && 'text-ink-3')}
                    >
                      <span class="flex items-center gap-1.5">
                        <Swatch color={r.color} />
                        {r.label}
                      </span>
                    </th>
                    {cols.map((x) => {
                      const c = r.cells[x];
                      const v = c ? meta.get(c) : null;
                      const t = v == null || max <= min ? 0 : (v - min) / (max - min);
                      return (
                        <td
                          key={x}
                          class="num h-9 min-w-9 rounded-[5px] text-center font-semibold"
                          style={{
                            background: v == null ? 'transparent' : heat(t),
                            color: t > 0.55 ? '#13151b' : '#c9cdd6',
                            outline: v == null ? '1px dashed rgb(255 255 255 / 0.06)' : undefined,
                          }}
                          title={
                            c
                              ? `${r.label} · ${hh(x)} — ${meta.label}: ${v == null ? 'veri yok' : meta.fmt(v)} · ${int(c.minutes)} dk · ort. ${int(c.avgViewers)} izleyici · ${short(c.coins)} jeton`
                              : undefined
                          }
                        >
                          {v == null ? '' : m === 'voteShare' ? Math.round(v * 100) : short(v)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div class="grid gap-5 lg:grid-cols-2">
            <div>
              <h3 class="mb-1 text-[12px] font-semibold text-ink-2">Saate göre ortalama izleyici</h3>
              <BarChart
                label="Saate göre ortalama izleyici"
                height={150}
                color="#338ced"
                fmt={(v) => int(v)}
                unit="izleyici"
                labels={span.map((x) => String(x).padStart(2, '0'))}
                tipLabels={span.map(hh)}
                values={span.map((x) => h.overall[x]?.avgViewers ?? 0)}
              />
            </div>
            <div>
              <h3 class="mb-1 text-[12px] font-semibold text-ink-2">Saate göre toplam jeton</h3>
              <BarChart
                label="Saate göre toplam jeton"
                height={150}
                color={COIN}
                fmt={short}
                unit="jeton"
                labels={span.map((x) => String(x).padStart(2, '0'))}
                tipLabels={span.map(hh)}
                values={span.map((x) => h.overall[x]?.coins ?? 0)}
              />
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

/** Saatleri, en uzun boşluktan sonra başlayacak şekilde sıralar: 19,20,…,23,00,01 (gece yarısını aşan yayınlar). */
export function circularOrder(hours: number[]): number[] {
  const h = [...new Set(hours)].sort((a, b) => a - b);
  if (h.length < 2) return h;
  let best = 0;
  let gap = -1;
  for (let i = 0; i < h.length; i++) {
    const next = h[(i + 1) % h.length] as number;
    const g = (next - (h[i] as number) + 24) % 24;
    if (g > gap) {
      gap = g;
      best = (i + 1) % h.length;
    }
  }
  return [...h.slice(best), ...h.slice(0, best)];
}

// ---------- 6) Yayınlar ----------

export function SessionsCard({ d, focus }: { d: Dashboard; focus: number | null }) {
  const [open, setOpen] = useState<number | null>(focus);
  const [n, setN] = useState(10);
  useEffect(() => setOpen(focus), [focus]);
  const list = d.sessions;
  const max = Math.max(1, ...list.map((s) => s.revenue.coins));
  const colorOf = (id: string) => d.corners.find((c) => c.id === id)?.color ?? '#6f7686';
  return (
    <Card title="Yayınlar" icon={<Radio />} id="yayinlar" actions={<CsvButton kind="sessions" />} bodyClass="grid grid-cols-1 gap-3">
      {list.length === 0 ? (
        <Empty>Bu dönemde yayın yok.</Empty>
      ) : (
        <>
          <ul class="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {list.slice(0, n).map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  class={cx(
                    'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-2 sm:grid-cols-[11rem_minmax(0,1fr)_auto_auto]',
                    open === s.id && 'bg-surface-2',
                  )}
                  aria-expanded={open === s.id}
                  onClick={() => setOpen(open === s.id ? null : s.id)}
                >
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5 text-[13px] font-semibold">
                      {dayLabel(s.startedAt)} <span class="num font-normal text-ink-3">{clock(s.startedAt)}</span>
                      {s.live && (
                        <span class="inline-flex items-center gap-1 rounded bg-crit/20 px-1.5 text-[10px] font-bold text-crit-ink">
                          <Flame size={10} />
                          CANLI
                        </span>
                      )}
                    </div>
                    <div class="text-[12px] text-ink-3">
                      #{s.id} · {hours(s.durationMs)} · ort. {int(s.avgViewers)} izleyici
                    </div>
                  </div>
                  <div class="hidden min-w-0 items-center gap-2 sm:flex">
                    <div class="flex gap-1">
                      {s.corners.map((c) => (
                        <Swatch key={c} color={colorOf(c)} />
                      ))}
                    </div>
                    <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                      <div class="h-full rounded-full" style={{ width: `${(s.revenue.coins / max) * 100}%`, background: COIN }} />
                    </div>
                  </div>
                  <div class="num text-right">
                    <div class="text-[13px] font-semibold">{int(s.revenue.coins)} jeton</div>
                    <div class="text-[12px] text-ink-3">
                      {tl(s.revenue.try)} · {short(s.likes)} beğeni
                    </div>
                  </div>
                  <ChevronRight size={16} class={cx('hidden text-ink-3 transition-transform sm:block', open === s.id && 'rotate-90')} />
                </button>
                {open === s.id && <SessionDrill id={s.id} row={s} colorOf={colorOf} />}
              </li>
            ))}
          </ul>
          {list.length > n && (
            <button type="button" class="btn btn-sm btn-ghost justify-self-start" onClick={() => setN(n + 20)}>
              Daha fazla yayın
            </button>
          )}
        </>
      )}
    </Card>
  );
}

function SessionDrill({ id, row, colorOf }: { id: number; row: SessionRow; colorOf: (id: string) => string }) {
  const [det, setDet] = useState<SessionDetail | null | 'loading'>('loading');
  useEffect(() => {
    let live = true;
    setDet('loading');
    void loadSession(id).then((x) => live && setDet(x));
    return () => {
      live = false;
    };
  }, [id]);
  if (det === 'loading') return <div class="px-3 py-6 text-center text-[13px] text-ink-3">Yükleniyor…</div>;
  if (!det) return <div class="px-3 py-6 text-center text-[13px] text-crit-ink">Yayın ayrıntısı alınamadı.</div>;
  const t0 = det.session.startedAt;
  const total = Math.max(1, (det.runs[det.runs.length - 1]?.endedAt ?? t0 + det.session.durationMs) - t0);
  const tl0 = det.timeline;
  return (
    <div class="grid gap-4 border-t border-line bg-page/40 px-3 py-4">
      <div class="grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-4">
        <MiniStat label="Jeton" value={int(row.revenue.coins)} sub={`≈ ${tl(row.revenue.try)}`} />
        <MiniStat label="Jeton / saat" value={row.durationMs ? int(row.revenue.coins / (row.durationMs / 3.6e6)) : '—'} />
        <MiniStat label="Takip · paylaşım" value={`${int(row.follows)} · ${int(row.shares)}`} />
        <MiniStat label="Zirve izleyici" value={int(row.peakViewers)} sub={`${int(row.newPlayers)} yeni`} />
      </div>
      <div>
        <h4 class="mb-1 text-[12px] font-semibold text-ink-2">İzleyici (dakika)</h4>
        <LineChart
          label="Yayın boyunca izleyici"
          height={140}
          color="#338ced"
          fmt={(v) => int(v)}
          unit="izleyici"
          t={tl0.map((x) => x.t / 1000)}
          values={tl0.map((x) => x.viewers)}
        />
        {/* Köşe şeridi: grafik alanıyla hizalı (y ekseni genişliği kadar içeriden) */}
        <div class="mt-1 ml-[50px] mr-[6px] flex h-3 gap-[2px] overflow-hidden rounded" role="img" aria-label="Köşe sırası">
          {det.runs.map((r) => (
            <div
              key={r.id}
              style={{ width: `${(r.durationMs / total) * 100}%`, background: colorOf(r.conceptId) }}
              title={`${r.corner} ${clock(r.startedAt)}–${clock(r.endedAt)}`}
            />
          ))}
        </div>
      </div>
      <div class="-mx-3 overflow-x-auto">
        <table class="w-full text-[12px]">
          <thead>
            <tr class="border-b border-line">
              <Th>Köşe turu</Th>
              <Th right>Süre</Th>
              <Th right>Jeton</Th>
              <Th right>Beğeni</Th>
              <Th right>Takip</Th>
              <Th right>İzleyici açılış → 5. dk</Th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            {det.runs.map((r) => (
              <tr key={r.id}>
                <Td>
                  <span class="flex items-center gap-1.5">
                    <Swatch color={colorOf(r.conceptId)} />
                    <span class="font-medium">{r.corner}</span>
                    <span class="num text-ink-3">{clock(r.startedAt)}</span>
                  </span>
                </Td>
                <Td right>{hours(r.durationMs)}</Td>
                <Td right class="font-semibold">
                  {int(r.revenue.coins)}
                </Td>
                <Td right>{short(r.likes)}</Td>
                <Td right>{int(r.follows)}</Td>
                <Td right>
                  {r.viewersStart != null && r.viewers5m != null ? (
                    <>
                      {int(r.viewersStart)} → {int(r.viewers5m)} <Retention r={r.viewers5m / Math.max(1, r.viewersStart)} />
                    </>
                  ) : (
                    '—'
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {det.gifts.supporters.length > 0 && (
        <div>
          <h4 class="mb-1.5 text-[12px] font-semibold text-ink-2">Bu yayının destekçileri</h4>
          <div class="flex flex-wrap gap-1.5">
            {det.gifts.supporters.slice(0, 10).map((x, i) => (
              <span key={x.key} class="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[12px]">
                <span class="text-ink-3">{i + 1}.</span>
                <span class="max-w-32 truncate font-medium">{x.nick}</span>
                <span class="num text-ink-3">{x.platform === 'youtube' ? tl(x.revenue.try) : `${short(x.units)} jeton`}</span>
              </span>
            ))}
          </div>
        </div>
      )}
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn btn-sm" onClick={() => setPeriod({ key: 'session', session: id })}>
          Tüm paneli bu yayına odakla
        </button>
      </div>
    </div>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: ComponentChildren; sub?: string }) {
  return (
    <div class="rounded-lg bg-surface-2 px-3 py-2">
      <div class="text-[11px] text-ink-3">{label}</div>
      <div class="num text-[15px] font-semibold">{value}</div>
      {sub && <div class="num text-[11px] text-ink-3">{sub}</div>}
    </div>
  );
}

// ---------- tek yayın odaklı başlık ----------

export function FocusBanner({ d, onClear }: { d: Dashboard; onClear: () => void }) {
  const s = useMemo(() => d.sessions.find((x) => x.id === d.range.sessionId), [d]);
  if (d.range.sessionId == null) return null;
  return (
    <div class="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px]">
      <Radio size={14} class="text-accent" />
      <span>
        Tek yayın: <b>#{d.range.sessionId}</b>
        {s && (
          <span class="text-ink-2">
            {' '}
            · {dayLabel(s.startedAt)} {clock(s.startedAt)} · {hours(s.durationMs)}
          </span>
        )}
      </span>
      <button type="button" class="btn btn-sm btn-ghost ml-auto" onClick={onClear} aria-label="Tek yayın odağını kaldır">
        <X size={13} /> Kaldır
      </button>
    </div>
  );
}
