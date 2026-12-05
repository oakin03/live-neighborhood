import { Ban, Pause, Search, ShieldOff, Undo2, Ribbon } from 'lucide-preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import { S, send } from '../store.js';
import type { Platform, RecentPlayer } from '../types.js';
import { Card, ConfirmButton, Empty, PlatformBadge, Segmented, cx, fmt } from '../ui.js';

type Sort = 'recent' | 'pts' | 'likes';
type PFilter = 'all' | Platform;

const trLower = (s: string) => s.toLocaleLowerCase('tr');

function StatusCell({ p }: { p: RecentPlayer }) {
  if (p.onStage) return <span class="text-good-ink">Sahnede</span>;
  if (p.joined) return <span class="text-warn">Sırada</span>;
  return <span class="text-ink-3">İzliyor</span>;
}

function ParticipantTable() {
  const live = S.recent.value ?? [];
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [plat, setPlat] = useState<PFilter>('all');
  const [hover, setHover] = useState(false);
  const [pending, setPending] = useState(0);
  const frozen = hover || pending > 0;
  // İmleç tablodayken veya bir onay beklerken satırlar yer değiştirmesin
  const shown = useRef<RecentPlayer[]>(live);
  if (!frozen) shown.current = live;
  const rows = useMemo(() => {
    const needle = trLower(q.trim());
    let r = shown.current.filter((p) => (plat === 'all' || p.p === plat) && (!needle || trLower(p.n).includes(needle)));
    if (sort === 'pts') r = [...r].sort((a, b) => b.pts - a.pts);
    else if (sort === 'likes') r = [...r].sort((a, b) => b.likes - a.likes);
    return r;
  }, [shown.current, q, sort, plat]);

  return (
    <div>
      <div class="flex flex-wrap items-center gap-2 px-4 pb-3">
        <div class="relative min-w-48 flex-1">
          <Search size={14} class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
          <input class="field w-full pl-8" type="search" placeholder="Nick ara…" aria-label="Katılımcı ara" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
        </div>
        <label class="sr-only" for="plat-filter">
          Platform
        </label>
        <select id="plat-filter" class="field w-32" value={plat} onChange={(e) => setPlat(e.currentTarget.value as PFilter)}>
          <option value="all">Tüm platformlar</option>
          <option value="tiktok">TikTok</option>
          <option value="youtube">YouTube</option>
          <option value="mock">Mock</option>
        </select>
        <Segmented<Sort>
          label="Sıralama"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'recent', label: 'Son aktif' },
            { value: 'pts', label: 'Puan' },
            { value: 'likes', label: 'Beğeni' },
          ]}
        />
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: kaydırılabilir tablo kabı; hover ile listeyi sabitler */}
      <div
        role="region"
        aria-label="Katılımcı listesi"
        class="relative max-h-[420px] overflow-auto border-t border-line"
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocusCapture={() => setHover(true)}
        onBlurCapture={() => setHover(false)}
      >
        {frozen && (
          <div class="pointer-events-none sticky top-0 z-[2] flex h-0 justify-end pr-3">
            <span class="mt-1.5 inline-flex h-5 items-center gap-1 rounded-md bg-surface-3 px-1.5 text-[11px] text-ink-2 shadow">
              <Pause size={10} /> Liste sabitlendi
            </span>
          </div>
        )}
        <table class="w-full table-fixed border-collapse text-[13px]">
          <colgroup>
            <col />
            <col class="w-[84px]" />
            <col class="w-[120px] max-xl:hidden" />
            <col class="w-[72px]" />
            <col class="w-[76px] max-xl:hidden" />
            <col class="w-[76px] max-md:hidden" />
            <col class="w-[150px]" />
          </colgroup>
          <thead class="sticky top-0 z-[1] bg-surface text-left text-[11px] font-semibold uppercase tracking-wider text-ink-3">
            <tr class="border-b border-line">
              <th class="px-4 py-2 font-semibold">Nick</th>
              <th class="py-2 font-semibold">Platform</th>
              <th class="py-2 font-semibold max-xl:hidden">Rütbe</th>
              <th class="py-2 pr-3 text-right font-semibold">Puan</th>
              <th class="py-2 pr-3 text-right font-semibold max-xl:hidden">Beğeni</th>
              <th class="py-2 font-semibold max-md:hidden">Durum</th>
              <th class="py-2 pr-4 text-right font-semibold">
                <span class="sr-only">İşlem</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.k} class="h-10 border-b border-line/60 hover:bg-white/[0.025]">
                <td class="truncate px-4 font-medium" title={p.k}>
                  {p.n}
                  {p.follower && <Ribbon size={12} class="ml-1.5 inline -translate-y-px text-accent" aria-label="takipçi" />}
                </td>
                <td>
                  <PlatformBadge p={p.p} />
                </td>
                <td class="truncate text-ink-2 max-xl:hidden">{p.rank ?? '—'}</td>
                <td class="num pr-3 text-right">{fmt(p.pts)}</td>
                <td class="num pr-3 text-right text-ink-2 max-xl:hidden">{fmt(p.likes)}</td>
                <td class="text-[12px] max-md:hidden">
                  <StatusCell p={p} />
                </td>
                <td class="pr-4 text-right">
                  <ConfirmButton
                    class="btn-ghost text-ink-3 hover:text-crit-ink"
                    ariaLabel={`${p.n} kullanıcısını yasakla`}
                    label={
                      <>
                        <Ban size={13} /> Yasakla
                      </>
                    }
                    confirmLabel="Yasakla"
                    onPendingChange={(on) => setPending((n) => Math.max(0, n + (on ? 1 : -1)))}
                    onConfirm={() => send('ban', { key: p.k, nick: p.n }, `${p.n} yasaklandı`)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div class="p-4">
            <Empty>{live.length ? 'Filtreye uyan katılımcı yok.' : 'Henüz katılımcı yok. İzleyiciler yorum, beğeni veya hediye ile katıldıkça burada görünür.'}</Empty>
          </div>
        )}
      </div>
    </div>
  );
}

function BannedList() {
  const b = S.banned.value ?? [];
  const [q, setQ] = useState('');
  const needle = trLower(q.trim());
  const rows = needle ? b.filter((x) => trLower(x.nick).includes(needle) || x.key.includes(needle)) : b;
  return (
    <div class="px-4 pb-4">
      {b.length > 6 && (
        <div class="relative mb-3">
          <Search size={14} class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
          <input class="field w-full pl-8" type="search" placeholder="Yasaklılarda ara…" aria-label="Yasaklılarda ara" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
        </div>
      )}
      {rows.length === 0 ? (
        <Empty>{b.length ? 'Eşleşen kayıt yok.' : 'Yasaklı kullanıcı yok.'}</Empty>
      ) : (
        <ul class="max-h-[420px] divide-y divide-line overflow-auto rounded-lg border border-line">
          {rows.map((x) => (
            <li key={x.key} class="flex h-11 items-center gap-3 px-3">
              <ShieldOff size={14} class="shrink-0 text-crit-ink" />
              <span class="truncate font-medium">{x.nick || x.key}</span>
              <span class="truncate font-mono text-[11px] text-ink-3">{x.key}</span>
              <span class="ml-auto shrink-0">
                <ConfirmButton
                  label={
                    <>
                      <Undo2 size={13} /> Yasağı kaldır
                    </>
                  }
                  confirmLabel="Kaldır"
                  ariaLabel={`${x.nick || x.key} yasağını kaldır`}
                  onConfirm={() => send('unban', { key: x.key }, `${x.nick || x.key} yasağı kaldırıldı`)}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
      <p class="mt-2 text-[11px] text-ink-3">Yasak kalıcıdır (SQLite). Yasağı kaldırılan kişi tekrar yorum yaptığında oyuna katılabilir.</p>
    </div>
  );
}

export function ModerationCard() {
  const [tab, setTab] = useState<'recent' | 'banned'>('recent');
  const bannedN = S.banned.value?.length ?? 0;
  const recentN = S.recent.value?.length ?? 0;
  return (
    <Card
      title="Moderasyon"
      icon={<ShieldOff />}
      bodyClass="p-0 pt-3"
      actions={
        <div role="tablist" aria-label="Moderasyon görünümü" class="flex gap-1">
          {(
            [
              ['recent', `Son katılımcılar · ${recentN}`],
              ['banned', `Yasaklılar · ${bannedN}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              class={cx('h-7 rounded-lg px-2.5 text-[12px] font-semibold transition-colors', tab === id ? 'bg-surface-3 text-ink' : 'text-ink-3 hover:text-ink-2')}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      {tab === 'recent' ? <ParticipantTable /> : <BannedList />}
    </Card>
  );
}
