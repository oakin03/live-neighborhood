import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BellRing, Coffee, Eye, Heart, Megaphone, Mic, Play, Radio, Square, Volume2, VolumeX } from 'lucide-preact';
import { S, conn, ready, send, startConnection, toasts } from './store.js';
import { clock, host, hostAction, hostError, hm, startHostPolling } from './hostApi.js';
import { ConfirmButton, compact, cx, fmt } from './ui.js';

/**
 * /panel/m — telefondan yayıncı paneli. Büyük butonlar, tek sütun, 390 px genişlikte rahat.
 * Amaç: yayıncı mutfakta/odada meşgulken bile yayına GERÇEKTEN katılabilsin (duyuru, mola, teşekkür, hatırlatmalar).
 */

function useVibrateOnNew(keys: string): void {
  const prev = useRef('');
  useEffect(() => {
    if (keys && keys !== prev.current && prev.current !== '') navigator.vibrate?.([120, 60, 120]);
    prev.current = keys || ' ';
  }, [keys]);
}

function StatusBar() {
  const st = S.status.value;
  const likes = S.likes.value;
  const online = conn.value === 'open';
  return (
    <header class="sticky top-0 z-10 border-b border-line bg-page/95 px-4 pt-3 pb-2 backdrop-blur">
      <div class="flex items-center gap-2">
        <span class={cx('inline-block size-2.5 rounded-full', online ? 'bg-good' : 'bg-crit pulse-soft')} aria-hidden="true" />
        <h1 class="text-[15px] font-bold">Mahalle · Yayıncı</h1>
        <span class="ml-auto text-[12px] text-ink-3">{online ? 'bağlı' : conn.value === 'lost' ? 'bağlantı koptu…' : 'bağlanıyor…'}</span>
      </div>
      <div class="mt-2 grid grid-cols-3 gap-2 text-center">
        <div class="rounded-lg bg-surface-2 py-1.5">
          <div class="flex items-center justify-center gap-1 text-[11px] text-ink-3">
            <Eye size={12} /> izleyici
          </div>
          <div class="num text-[17px] font-bold">{fmt(st?.viewers)}</div>
        </div>
        <div class="rounded-lg bg-surface-2 py-1.5">
          <div class="flex items-center justify-center gap-1 text-[11px] text-ink-3">
            <Heart size={12} /> beğeni/sn
          </div>
          <div class="num text-[17px] font-bold">{fmt(likes?.rate)}</div>
        </div>
        <div class="rounded-lg bg-surface-2 py-1.5">
          <div class="text-[11px] text-ink-3">hedef</div>
          <div class="num text-[17px] font-bold">{likes ? compact(Math.max(0, likes.remaining)) : '—'}</div>
        </div>
      </div>
    </header>
  );
}

function Notices() {
  const s = host.value?.session;
  const list = s?.notices ?? [];
  useVibrateOnNew(list.map((n) => `${n.kind}:${n.since}`).join('|'));
  if (!list.length) return null;
  return (
    <section class="space-y-2" aria-live="assertive">
      {list.map((n) => (
        <div key={n.kind} class="flex items-center gap-3 rounded-xl border border-warn/50 bg-[#2a2212] p-3 text-warn">
          <BellRing size={20} class="shrink-0" />
          <p class="flex-1 text-[15px] leading-snug font-medium">{n.text}</p>
          {n.kind !== 'preSession' && n.kind !== 'maxSession' && (
            <button
              type="button"
              class="h-11 shrink-0 rounded-lg bg-warn px-3 text-[14px] font-bold text-[#1a1200]"
              onClick={() => void hostAction('ack', { kind: n.kind })}
            >
              Yaptım
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

function SessionBox() {
  const h = host.value;
  const s = h?.session;
  if (!h || !s) return <p class="text-[13px] text-ink-3">{hostError.value ?? 'Yayıncı durumu yükleniyor…'}</p>;
  const next = s.planned.next;
  return (
    <section class="rounded-xl border border-line bg-surface p-3">
      <div class="flex items-center gap-2 text-[13px]">
        <Radio size={16} class={s.active ? 'text-good-ink' : 'text-ink-3'} />
        {s.active ? (
          <span>
            Oturum açık · <b>{clock(s.elapsedSec)}</b>
            {s.nextReminderInSec != null && <span class="text-ink-3"> · sonraki hatırlatma {Math.ceil(s.nextReminderInSec / 60)} dk</span>}
          </span>
        ) : (
          <span class="text-ink-2">Oturum kapalı{next ? ` · planlı: ${hm(next.start, h.timezone)}` : ''}</span>
        )}
      </div>
      <div class="mt-3">
        {s.active ? (
          <ConfirmButton
            class="h-12 w-full text-[15px]"
            label="Oturumu bitir"
            confirmLabel="Evet, bitir"
            onConfirm={() => void hostAction('session.end', {}, 'Oturum bitti')}
          />
        ) : (
          <button
            type="button"
            class="h-14 w-full rounded-xl bg-accent-strong text-[16px] font-bold text-white"
            onClick={() => void hostAction('session.start', {}, 'Oturum başladı — hatırlatmalar açık')}
          >
            Yayına başladım
          </button>
        )}
      </div>
    </section>
  );
}

function PauseButton() {
  const c = S.controls.value;
  const paused = !!c?.paused;
  return (
    <button
      type="button"
      disabled={!c}
      aria-pressed={paused}
      onClick={() => send('pause', { on: !paused }, paused ? 'Mola bitti' : 'Mola ekranı açıldı')}
      class={cx(
        'flex h-20 w-full items-center justify-center gap-3 rounded-2xl text-[18px] font-bold disabled:opacity-50',
        paused ? 'bg-good text-white' : 'bg-warn text-[#1a1200]',
      )}
    >
      {paused ? <Play size={24} /> : <Coffee size={24} />}
      {paused ? 'Molayı bitir' : 'Ara ver (mola ekranı)'}
    </button>
  );
}

function QuickMessages() {
  const msgs = host.value?.quickMessages ?? [];
  const [text, setText] = useState('');
  return (
    <section>
      <h2 class="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
        <Megaphone size={15} /> Ekrana yayıncı mesajı
      </h2>
      <div class="grid gap-2">
        {msgs.map((m) => (
          <button
            key={m}
            type="button"
            class="min-h-12 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 text-left text-[14px] leading-snug active:bg-surface-3"
            onClick={() => void hostAction('announce', { text: m }, 'Ekrana yazıldı')}
          >
            {m}
          </button>
        ))}
      </div>
      <form
        class="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (t) void hostAction('announce', { text: t }, 'Ekrana yazıldı').then((ok) => ok && setText(''));
        }}
      >
        <input
          class="field h-12 flex-1 text-[15px]"
          maxLength={120}
          placeholder="Kendi mesajın…"
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
        />
        <button type="submit" class="btn h-12 px-4" disabled={!text.trim()}>
          Yaz
        </button>
      </form>
      <p class="mt-1.5 flex items-start gap-1.5 text-[12px] leading-snug text-ink-3">
        <Mic size={13} class="mt-0.5 shrink-0" /> Yazılı mesaj sesini yerine geçmez: fırsat buldukça mikrofona birkaç cümle konuş.
      </p>
    </section>
  );
}

function ObsBox() {
  const o = host.value?.obs;
  if (!o?.enabled) return null;
  return (
    <section class="rounded-xl border border-line bg-surface p-3">
      <div class="mb-2 flex items-center gap-2 text-[13px]">
        <span class={cx('inline-block size-2.5 rounded-full', o.streaming ? 'bg-crit pulse-soft' : o.connected ? 'bg-good' : 'bg-ink-3')} />
        <b>OBS</b>
        <span class="text-ink-2">{!o.connected ? 'bağlı değil' : o.streaming ? 'YAYINDA' : 'hazır, yayın kapalı'}</span>
        {o.autoStart && <span class="ml-auto rounded bg-warn/15 px-1.5 text-[11px] text-warn">oto-başlat açık</span>}
      </div>
      {o.connected &&
        (o.streaming ? (
          <ConfirmButton
            class="h-12 w-full text-[15px] btn-danger"
            label={
              <>
                <Square size={16} /> Yayını durdur
              </>
            }
            confirmLabel="Evet, yayını kapat"
            onConfirm={() => void hostAction('obs.stop', {}, 'OBS yayını durduruldu')}
          />
        ) : (
          <ConfirmButton
            class="h-12 w-full text-[15px]"
            label={
              <>
                <Radio size={16} /> Yayını başlat
              </>
            }
            confirmLabel="Evet, canlıya çık"
            onConfirm={() => void hostAction('obs.start', {}, 'OBS yayını başlatıldı')}
          />
        ))}
      {o.connected && o.scenes.length > 1 && (
        <div class="mt-2 flex flex-wrap gap-2">
          {o.scenes.map((sc) => (
            <button
              key={sc}
              type="button"
              aria-pressed={sc === o.scene}
              class={cx('btn h-10', sc === o.scene && 'btn-primary')}
              onClick={() => void hostAction('obs.scene', { name: sc }, `Sahne: ${sc}`)}
            >
              {sc}
            </button>
          ))}
        </div>
      )}
      {o.error && !o.connected && <p class="mt-1 text-[12px] text-ink-3">{o.error}</p>}
    </section>
  );
}

function AudioRow() {
  const a = S.controls.value?.audio;
  const muted = !!a?.muted;
  return (
    <button
      type="button"
      class={cx('btn h-12 w-full text-[15px]', muted && 'btn-danger')}
      disabled={!a}
      onClick={() => send('audio', { muted: !muted }, muted ? 'Ses açıldı' : 'Oyun sesi kapatıldı')}
    >
      {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
      {muted ? 'Oyun sesi kapalı — aç' : 'Oyun sesini kapat'}
    </button>
  );
}

function Toasts() {
  return (
    <div class="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col gap-2" aria-live="polite">
      {toasts.value.map((t) => (
        <div
          key={t.id}
          class={cx(
            'rounded-lg border px-3 py-2.5 text-[14px] shadow-lg',
            t.tone === 'err' ? 'border-crit/40 bg-[#2a1416] text-crit-ink' : 'border-line-strong bg-surface-3',
          )}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

function App() {
  const concept = S.concept.value;
  return (
    <>
      <StatusBar />
      <main class="mx-auto max-w-[520px] space-y-4 px-4 pt-3 pb-24">
        <Notices />
        <SessionBox />
        <PauseButton />
        <QuickMessages />
        <ObsBox />
        <AudioRow />
        <p class="text-center text-[12px] text-ink-3">
          {ready.value ? `Köşe: ${concept?.name ?? '—'}` : 'Oyun durumu bekleniyor…'} ·{' '}
          <a class="underline" href="/panel">
            Tam panel
          </a>
        </p>
      </main>
      <Toasts />
    </>
  );
}

startConnection();
startHostPolling(3000);
render(<App />, document.getElementById('app')!);
