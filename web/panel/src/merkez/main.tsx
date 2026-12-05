import { render } from 'preact';
import { ArrowLeft, ChartColumn, RefreshCw, TriangleExclamationPoint } from 'lucide-preact';
import { useEffect } from 'preact/hooks';
import { cx } from '../ui.js';
import { PERIODS, dash, error, isLive, load, loading, period, setPeriod } from './data.js';
import { clock, dayLabel, dateTime } from './fmt.js';
import { ClipsCard } from './clips.js';
import { CornersCard, FocusBanner, GiftsCard, HoursCard, InsightsCard, KpiRow, SessionsCard, TrendCard, VotesCard } from './sections.js';

/**
 * Komuta Merkezi (/merkez): yayıncının strateji ekranı. Veriler /api/stats/dashboard'dan gelir;
 * canlı dönemlerde 60 sn'de bir yenilenir. Telefon tarayıcısında da kullanılır.
 */

const NAV = [
  { id: 'ozet', label: 'Özet' },
  { id: 'oneriler', label: 'Öneriler' },
  { id: 'koseler', label: 'Köşeler' },
  { id: 'hediyeler', label: 'Hediyeler' },
  { id: 'anketler', label: 'Anketler' },
  { id: 'saatler', label: 'Saatler' },
  { id: 'yayinlar', label: 'Yayınlar' },
  { id: 'klipler', label: 'Klipler' },
];

function PeriodBar() {
  const p = period.value;
  const d = dash.value;
  return (
    <div class="flex flex-wrap items-center gap-2">
      <div class="-mx-1 max-w-full overflow-x-auto px-1">
        <div role="radiogroup" aria-label="Dönem" class="inline-flex rounded-[10px] border border-line-strong bg-page p-0.5">
          {PERIODS.map((o) => {
            const on = p.key === o.value;
            return (
              // biome-ignore lint/a11y/useSemanticElements: role=radio + aria-checked bilinçli
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => !on && setPeriod({ key: o.value })}
                class={cx(
                  'h-8 whitespace-nowrap rounded-lg px-3 text-[12.5px] font-semibold transition-colors',
                  on ? 'bg-surface-3 text-ink shadow-sm' : 'text-ink-3 hover:text-ink-2',
                )}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </div>
      <label class="flex min-w-0 items-center gap-1.5">
        <span class="sr-only">Tek yayın seç</span>
        <select
          class={cx('field h-9 max-w-[15rem] pr-7 text-[12.5px]', p.key === 'session' && 'border-accent text-ink')}
          value={p.key === 'session' ? String(p.session) : ''}
          onChange={(e) => {
            const v = Number((e.target as HTMLSelectElement).value);
            if (v > 0) setPeriod({ key: 'session', session: v });
          }}
        >
          <option value="">Tek yayın…</option>
          {(d?.sessions ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              #{s.id} · {dayLabel(s.startedAt)} {clock(s.startedAt)}
            </option>
          ))}
        </select>
      </label>
      <button type="button" class="btn ml-auto h-9" onClick={() => void load()} disabled={loading.value} aria-label="Yenile">
        <RefreshCw size={14} class={cx(loading.value && 'animate-spin motion-reduce:animate-none')} />
        <span class="hidden sm:inline">Yenile</span>
      </button>
    </div>
  );
}

function Header() {
  const d = dash.value;
  return (
    <header class="sticky top-0 z-20 border-b border-line bg-page/90 backdrop-blur">
      <div class="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-6">
        <div class="flex min-w-0 items-center gap-2.5">
          <div class="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-strong text-white" aria-hidden="true">
            <ChartColumn size={17} />
          </div>
          <div class="min-w-0 leading-tight">
            <h1 class="text-[15px] font-semibold">Komuta Merkezi</h1>
            <div class="truncate text-[11px] text-ink-3">{d ? `Güncellendi ${dateTime(d.generatedAt)}` : 'Mahalle yayın analizi'}</div>
          </div>
        </div>
        <a href="/panel" class="btn btn-sm btn-ghost ml-auto">
          <ArrowLeft size={14} /> Operatör paneli
        </a>
      </div>
      <nav aria-label="Bölümler" class="border-t border-line">
        <div class="mx-auto flex max-w-[1500px] gap-1 overflow-x-auto px-3 py-1.5 lg:px-5">
          {NAV.map((n) => (
            <a
              key={n.id}
              href={`#${n.id}`}
              class="whitespace-nowrap rounded-md px-2.5 py-1 text-[12.5px] font-medium text-ink-3 hover:bg-surface-2 hover:text-ink"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(n.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              {n.label}
            </a>
          ))}
        </div>
      </nav>
    </header>
  );
}

function App() {
  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (isLive() && document.visibilityState === 'visible') void load();
    }, 60_000);
    return () => clearInterval(t);
  }, []);
  const d = dash.value;
  const err = error.value;
  return (
    <>
      <Header />
      <main class={cx('mx-auto grid max-w-[1500px] gap-4 p-4 transition-opacity lg:gap-5 lg:p-6', loading.value && d && 'opacity-70')}>
        <div id="ozet" class="grid scroll-mt-28 gap-3">
          <PeriodBar />
          {err && (
            <div role="alert" class="flex items-center gap-2 rounded-xl border border-crit/40 bg-[#2a1416] px-3 py-2 text-[13px] text-crit-ink">
              <TriangleExclamationPoint size={14} /> {err}
            </div>
          )}
          {d && <FocusBanner d={d} onClear={() => setPeriod({ key: '7d' })} />}
        </div>
        {!d ? (
          <div class="grid min-h-[50vh] place-items-center text-ink-3">{err ? 'Veri yok.' : 'Veriler yükleniyor…'}</div>
        ) : (
          <>
            <KpiRow d={d} />
            <div class="grid min-w-0 items-start gap-4 lg:gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              <TrendCard d={d} />
              <InsightsCard list={d.insights} />
            </div>
            <CornersCard d={d} />
            <GiftsCard d={d} />
            <VotesCard d={d} />
            <HoursCard d={d} />
            <SessionsCard d={d} focus={d.range.sessionId ?? null} />
            <ClipsCard />
            <footer class="pb-6 text-center text-[12px] text-ink-3">
              Kazanç rakamları <b class="text-warn">tahminidir</b> (config/economy.json → revenue: jeton→elmas {d.revenue.rates?.diamondPerCoin ?? '—'}, elmas→${' '}
              {d.revenue.rates?.usdPerDiamond ?? '—'}, $→₺ {d.revenue.rates?.tryPerUsd ?? '—'}, YouTube payı {d.revenue.rates?.youtubeCreatorShare ?? '—'}).
              Gerçek ödeme platform kesintisine ve kura göre değişir.
            </footer>
          </>
        )}
      </main>
    </>
  );
}

render(<App />, document.getElementById('app')!);
