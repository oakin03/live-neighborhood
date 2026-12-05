import { render } from 'preact';
import { Check, RefreshCw, TriangleExclamationPoint, X } from 'lucide-preact';
import { conn, ready, startConnection, toasts } from './store.js';
import { Header } from './components/Header.js';
import { Charts } from './components/Charts.js';
import { ConceptCard } from './components/ConceptCard.js';
import { MahalleCard } from './components/Mahalle.js';
import { AudioCard, EmergencyCard, MockCard } from './components/Controls.js';
import { ModerationCard } from './components/Moderation.js';
import { EventLogCard, LeaderboardCard, ReportCard } from './components/Lists.js';
import { cx } from './ui.js';
import { RemoteCard } from './components/RemoteCard.js';
import { ClipCard } from './components/ClipCard.js';

function ConnBanner() {
  const c = conn.value;
  if (c === 'open') return null;
  const lost = c === 'lost';
  return (
    <div role="alert" class={cx('flex items-center justify-center gap-2 px-4 py-2 text-[13px] font-medium', lost ? 'bg-crit/90 text-white' : 'bg-surface-3 text-ink-2')}>
      <RefreshCw size={14} class="animate-spin motion-reduce:animate-none" />
      {lost ? 'Sunucu bağlantısı koptu, yeniden bağlanıyor…' : 'Sunucuya bağlanılıyor…'}
      {lost && <span class="font-normal opacity-80">Gösterilen veriler son bilinen durumdur.</span>}
    </div>
  );
}

function Toasts() {
  const list = toasts.value;
  return (
    <div class="pointer-events-none fixed right-4 bottom-4 z-50 flex w-72 flex-col gap-2" aria-live="polite">
      {list.map((t) => (
        <div
          key={t.id}
          class={cx(
            'flex items-center gap-2 rounded-lg border px-3 py-2 text-[13px] shadow-lg shadow-black/40',
            t.tone === 'err' ? 'border-crit/40 bg-[#2a1416] text-crit-ink' : t.tone === 'warn' ? 'border-warn/40 bg-[#2a2212] text-warn' : 'border-line-strong bg-surface-3 text-ink',
          )}
        >
          {t.tone === 'err' ? <X size={14} /> : t.tone === 'warn' ? <TriangleExclamationPoint size={14} /> : <Check size={14} class="text-good-ink" />}
          <span class="truncate">{t.text}</span>
        </div>
      ))}
    </div>
  );
}

function App() {
  const stale = conn.value !== 'open';
  return (
    <>
      <ConnBanner />
      <Header />
      <main class={cx('mx-auto max-w-[1600px] p-4 transition-opacity lg:p-6', stale && ready.value && 'opacity-60')}>
        {!ready.value ? (
          <div class="grid min-h-[50vh] place-items-center text-ink-3">Sunucudan veri bekleniyor…</div>
        ) : (
          <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px] lg:gap-5">
            <div class="grid min-w-0 gap-4 lg:gap-5">
              <Charts />
              <MahalleCard />
              <ConceptCard />
              <ModerationCard />
              <div class="grid min-w-0 items-start gap-4 lg:gap-5 xl:grid-cols-2">
                <LeaderboardCard />
                <EventLogCard />
              </div>
            </div>
            <div class="grid min-w-0 gap-4 lg:gap-5">
              <EmergencyCard />
              <RemoteCard />
              <ClipCard />
              <MockCard />
              <AudioCard />
              <ReportCard />
            </div>
          </div>
        )}
      </main>
      <Toasts />
    </>
  );
}

startConnection();
render(<App />, document.getElementById('app')!);
