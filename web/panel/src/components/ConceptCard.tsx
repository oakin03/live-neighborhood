import type { ComponentChildren } from 'preact';
import { Heart, Play, Save, Shuffle, Sparkles, Square, Swords, Target, Timer, Vote } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { S, send, serverNow } from '../store.js';
import { Card, ConfirmButton, Pill, Progress, cx, duration, fmt } from '../ui.js';

function secsTo(t: number) {
  return Math.max(0, Math.round((t - serverNow()) / 1000));
}

function SubHead({ icon, title, right }: { icon: ComponentChildren; title: string; right?: ComponentChildren }) {
  return (
    <div class="mb-2.5 flex items-center gap-2">
      <span class="text-ink-3 [&>svg]:size-4">{icon}</span>
      <h3 class="text-[12px] font-semibold uppercase tracking-wider text-ink-2">{title}</h3>
      <div class="ml-auto flex items-center gap-2">{right}</div>
    </div>
  );
}

function ConceptSwitch() {
  const c = S.concept.value;
  const [sel, setSel] = useState('');
  if (!c) return null;
  const others = c.enabled.filter((e) => e.id !== c.active);
  const value = others.some((o) => o.id === sel) ? sel : (others[0]?.id ?? '');
  return (
    <div>
      <SubHead icon={<Sparkles />} title="Konsept" right={c.transitioning && <Pill tone="accent">Geçiş sürüyor…</Pill>} />
      <div class="flex flex-wrap items-center gap-3">
        <div class="min-w-0">
          <div class="text-[11px] text-ink-3">Aktif</div>
          <div class="truncate text-[20px] font-semibold leading-tight">{c.name || '—'}</div>
        </div>
        {others.length === 0 ? (
          <div class="ml-auto max-w-72 rounded-lg border border-dashed border-line px-3 py-2 text-[12px] text-ink-3">
            Manuel geçiş için başka konsept açık değil (config/concepts.json → enabled).
          </div>
        ) : (
        <div class="ml-auto flex items-center gap-2">
          <label class="sr-only" for="concept-sel">
            Geçilecek konsept
          </label>
          <select id="concept-sel" class="field w-44" value={value} disabled={!others.length || c.transitioning} onChange={(e) => setSel(e.currentTarget.value)}>
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.corner && o.corner !== o.name ? `${o.corner} (${o.name})` : o.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            class="btn"
            disabled={!value || c.transitioning}
            onClick={() => send('concept.switch', { id: value }, `Köşeye yürüyüş: ${others.find((o) => o.id === value)?.corner ?? others.find((o) => o.id === value)?.name ?? value}`)}
          >
            <Shuffle size={14} /> Geç
          </button>
        </div>
        )}
      </div>
      <div class="mt-2 text-[12px] text-ink-3">
        Açık konseptler: {c.enabled.map((e) => (e.corner && e.corner !== e.name ? `${e.name} (${e.corner})` : e.name)).join(', ') || '—'}
      </div>
    </div>
  );
}

function VoteBlock() {
  const v = S.vote.value;
  const c = S.concept.value;
  if (!v || !c) return null;
  const enoughConcepts = c.enabled.length >= 2;
  const voting = v.phase === 'voting';
  const max = Math.max(1, ...v.candidates.map((x) => x.total));
  let right: ComponentChildren;
  if (!enoughConcepts || v.phase === 'disabled') right = <Pill tone="neutral">Kapalı</Pill>;
  else if (voting) right = <Pill tone={v.countdown ? 'warn' : 'accent'}>Oylama · {secsTo(v.endsAt)} sn</Pill>;
  else if (v.phase === 'result') right = <Pill tone="good">Sonuç</Pill>;
  else if (v.autoRotate === false) right = <Pill tone="neutral">Otomatik oylama kapalı</Pill>;
  else right = <span class="num text-[12px] text-ink-3">Sonraki oylama: {duration(secsTo(v.nextVoteAt))}</span>;
  return (
    <div>
      <SubHead icon={<Vote />} title="Oylama" right={right} />
      {!enoughConcepts ? (
        <div class="flex items-center justify-between gap-3 rounded-lg border border-dashed border-line px-3 py-2.5">
          <span class="text-[13px] text-ink-3">Oylama: en az 2 konsept gerekli</span>
          <button type="button" class="btn btn-sm" disabled>
            <Play size={13} /> Başlat
          </button>
        </div>
      ) : (
        <>
          {v.candidates.length > 0 && (
            <ul class="mb-3 space-y-2">
              {v.candidates.map((cand, i) => {
                const win = v.winner === cand.id;
                return (
                  <li key={cand.id}>
                    <div class="mb-1 flex items-baseline gap-2 text-[13px]">
                      <span class="num w-4 text-ink-3">{i + 1}</span>
                      <span class={cx('font-medium', win && 'text-good-ink')}>{cand.name}</span>
                      <span class="num ml-auto text-[12px] text-ink-3">
                        yorum {fmt(cand.chat)} · beğeni {fmt(cand.like)} · hediye {fmt(cand.gift)}
                      </span>
                      <span class="num w-12 text-right font-semibold">{fmt(cand.total)}</span>
                    </div>
                    <Progress value={cand.total} max={max} color={win ? 'var(--color-good)' : 'var(--color-accent)'} label={`${cand.name} oy`} />
                  </li>
                );
              })}
            </ul>
          )}
          {v.message && <div class="mb-3 rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-ink-2">{v.message}</div>}
          <IntervalControl />
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn btn-primary" disabled={voting || c.transitioning} onClick={() => send('vote.start', undefined, 'Oylama başlatıldı')}>
              <Play size={14} /> Oylamayı başlat
            </button>
            <ConfirmButton
              class="h-[2.125rem] px-3 text-[13px]"
              disabled={!voting}
              label={
                <>
                  <Square size={13} /> İptal et
                </>
              }
              confirmLabel="Oylamayı iptal et"
              onConfirm={() => send('vote.cancel', undefined, 'Oylama iptal edildi')}
            />
          </div>
        </>
      )}
    </div>
  );
}

const PRESETS = [5, 10, 15, 20, 30];

/** Köşe süresi (oylama aralığı): yayın öncesi ve sırasında değişir, son girilen değer kalıcıdır */
function IntervalControl() {
  const v = S.vote.value;
  const current = v?.intervalMinutes ?? 10;
  const auto = v?.autoRotate !== false;
  const [draft, setDraft] = useState<string | null>(null);
  if (!v) return null;
  const text = draft ?? String(current);
  const n = Number(text.replace(',', '.'));
  const valid = Number.isFinite(n) && n >= 1 && n <= 180;
  const dirty = valid && Math.abs(n - current) > 0.01;
  const save = (m: number) => {
    if (send('vote.setInterval', { minutes: m }, `Köşe süresi: ${m} dk`)) setDraft(null);
  };
  return (
    <div class="mb-3 rounded-lg border border-line px-3 py-2.5">
      <div class="mb-2 flex items-center gap-2 text-[12px] text-ink-2">
        <Timer size={13} class="text-ink-3" />
        <span class="font-medium">Köşe süresi</span>
        <span class="text-ink-3">(her köşe kaç dakika oynansın, sonra oylama)</span>
        <span class="num ml-auto text-ink-3">{auto ? `Sonraki oylama: ${duration(secsTo(v.nextVoteAt))}` : 'Tek köşede kal'}</span>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        {PRESETS.map((m) => (
          <button
            key={m}
            type="button"
            class={cx('btn btn-sm', Math.abs(current - m) < 0.01 && 'btn-primary')}
            aria-pressed={Math.abs(current - m) < 0.01}
            onClick={() => save(m)}
          >
            {m} dk
          </button>
        ))}
        <label class="sr-only" for="vote-interval">
          Köşe süresi (dakika)
        </label>
        <input
          id="vote-interval"
          class={cx('field num ml-1 w-20', !valid && 'border-crit')}
          type="number"
          min={1}
          max={180}
          step={1}
          value={text}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && valid) save(n);
          }}
        />
        <span class="text-[12px] text-ink-3">dk</span>
        <button type="button" class="btn btn-sm" disabled={!dirty} onClick={() => save(n)}>
          <Save size={12} /> Kaydet
        </button>
      </div>
      {!valid && <div class="mt-1 text-[12px] text-crit-ink">1 ile 180 dakika arası girin.</div>}
      <label class="mt-2 flex cursor-pointer items-center gap-2 text-[12px] text-ink-2">
        <input type="checkbox" checked={!auto} onChange={(e) => send('vote.autoRotate', { on: !e.currentTarget.checked }, e.currentTarget.checked ? 'Otomatik oylama kapalı: tek köşede kal' : 'Otomatik oylama açık')} />
        Oylama kapalı / tek köşede kal <span class="text-ink-3">(elle "Oylamayı başlat" yine çalışır)</span>
      </label>
    </div>
  );
}

function DuelBlock() {
  const d = S.duel.value;
  const running = d?.phase === 'running';
  const sum = d ? d.scores[0] + d.scores[1] : 0;
  const pctA = d && sum > 0 ? (d.scores[0] / sum) * 100 : 50;
  return (
    <div>
      <SubHead
        icon={<Swords />}
        title="Düello"
        right={d ? <Pill tone={running ? 'accent' : 'good'}>{running ? `${secsTo(d.endsAt)} sn` : 'Bitti'}</Pill> : <Pill tone="neutral">Yok</Pill>}
      />
      {d ? (
        <div class="mb-3">
          <div class="mb-1.5 flex items-baseline justify-between text-[13px]">
            <span class="font-medium" style={{ color: d.colors[0] }}>
              {d.names[0]} <span class="num text-ink-3">({fmt(d.members[0])} kişi)</span>
            </span>
            <span class="num font-semibold">
              {fmt(d.scores[0])} – {fmt(d.scores[1])}
            </span>
            <span class="font-medium" style={{ color: d.colors[1] }}>
              <span class="num text-ink-3">({fmt(d.members[1])} kişi)</span> {d.names[1]}
            </span>
          </div>
          <div class="flex h-2 gap-0.5 overflow-hidden rounded-full">
            <div class="bar-fill rounded-l-full" style={{ width: `${pctA}%`, background: d.colors[0] }} />
            <div class="bar-fill flex-1 rounded-r-full" style={{ background: d.colors[1] }} />
          </div>
          <div class="mt-1.5 text-[12px] text-ink-3">
            Katılım komutları: <span class="font-mono text-ink-2">{d.commands[0]}</span> / <span class="font-mono text-ink-2">{d.commands[1]}</span>
            {d.winner !== null && !running && <> · Kazanan: <span class="text-good-ink">{d.names[d.winner]}</span></>}
          </div>
        </div>
      ) : (
        <p class="mb-3 text-[13px] text-ink-3">Şu an düello yok. Beğeni hedefleri ilerledikçe otomatik başlayabilir.</p>
      )}
      <div class="flex gap-2">
        <button type="button" class="btn" disabled={running} onClick={() => send('duel.start', undefined, 'Düello başlatıldı')}>
          <Play size={14} /> Düello başlat
        </button>
        <button type="button" class="btn" disabled={!running} onClick={() => send('duel.stop', undefined, 'Düello bitirildi')}>
          <Square size={13} /> Bitir
        </button>
      </div>
    </div>
  );
}

function LikeGoal() {
  const l = S.likes.value;
  if (!l) return null;
  const span = Math.max(1, l.goal - l.prevGoal);
  const done = l.total - l.prevGoal;
  return (
    <div>
      <SubHead icon={<Target />} title="Beğeni hedefi" right={l.rain && <Pill tone="accent"><Heart size={12} /> Kalp yağmuru</Pill>} />
      <div class="mb-1.5 flex items-baseline gap-2">
        <span class="num text-[20px] font-semibold">{fmt(l.total)}</span>
        <span class="num text-[13px] text-ink-3">/ {fmt(l.goal)}</span>
        <span class="num ml-auto text-[12px] text-ink-3">
          Hedef {l.goalIndex + 1} · kalan {fmt(l.remaining)}
        </span>
      </div>
      <Progress value={done} max={span} color="var(--color-s-likes)" label="Beğeni hedefi ilerlemesi" />
    </div>
  );
}

export function ConceptCard() {
  return (
    <Card title="Oyun akışı" icon={<Sparkles />} bodyClass="p-0">
      <div class="grid divide-y divide-line">
        <div class="p-4">
          <ConceptSwitch />
        </div>
        <div class="grid divide-y divide-line xl:grid-cols-2 xl:divide-x xl:divide-y-0">
          <div class="p-4">
            <VoteBlock />
          </div>
          <div class="p-4">
            <DuelBlock />
          </div>
        </div>
        <div class="p-4">
          <LikeGoal />
        </div>
      </div>
    </Card>
  );
}
