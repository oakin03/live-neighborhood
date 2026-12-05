import { Crown, Gift, Heart, House, Megaphone, RefreshCw, Ribbon, ScrollText, Share2, Sparkles, Star, Swords, Target, Trophy, UserPlus, Vote } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { S, serverNow } from '../store.js';
import type { ConceptReportRow, LogEntry } from '../types.js';
import { Card, Empty, PlatformBadge, cx, fmt, ago } from '../ui.js';

// ---------- Liderlik ----------

const MEDAL = ['text-[#f2c94c]', 'text-[#c0c6d2]', 'text-[#d29a5f]'];

export function LeaderboardCard() {
  const [tab, setTab] = useState<'session' | 'hearts'>('session');
  const lb = S.leaderboard.value ?? [];
  const hm = S.heartMasters.value ?? [];
  const lead = S.status.value?.lead ?? null;
  return (
    <Card
      title="Liderlik"
      icon={<Trophy />}
      actions={
        <div role="tablist" aria-label="Liderlik görünümü" class="flex gap-1">
          {(
            [
              ['session', 'Oturum'],
              ['hearts', 'Kalp Ustaları'],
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
      {lead && (
        <div class="mb-3 flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-[13px]">
          <Crown size={14} class="text-accent" />
          <span class="text-ink-2">Lider rolü:</span>
          <span class="truncate font-semibold">{lead}</span>
        </div>
      )}
      {tab === 'session' ? (
        lb.length === 0 ? (
          <Empty>Henüz puan alan yok.</Empty>
        ) : (
          <ol class="space-y-0.5">
            {lb.map((r, i) => (
              <li key={r.k} class="flex h-9 items-center gap-2.5 rounded-lg px-2 hover:bg-white/[0.025]">
                <span class={cx('num w-5 text-center text-[13px] font-bold', MEDAL[i] ?? 'text-ink-3')}>{i + 1}</span>
                <span class="min-w-0 flex-1 truncate font-medium">{r.n}</span>
                <PlatformBadge p={r.p} />
                <span class="num w-16 text-right font-semibold">{fmt(r.pts)}</span>
              </li>
            ))}
          </ol>
        )
      ) : hm.length === 0 ? (
        <Empty>Bugün henüz beğeni kaydı yok (veya kalıcılık kapalı).</Empty>
      ) : (
        <ol class="space-y-0.5">
          {hm.map((r, i) => (
            <li key={r.key} class="flex h-9 items-center gap-2.5 rounded-lg px-2">
              <span class={cx('num w-5 text-center text-[13px] font-bold', MEDAL[i] ?? 'text-ink-3')}>{i + 1}</span>
              <span class="min-w-0 flex-1 truncate font-medium">{r.nick}</span>
              <Heart size={12} class="text-s-likes" />
              <span class="num w-16 text-right font-semibold">{fmt(r.value)}</span>
            </li>
          ))}
        </ol>
      )}
      <p class="mt-2 text-[11px] text-ink-3">{tab === 'session' ? 'Bu yayındaki puanlar.' : 'Bugünün en çok beğeni atanları — yarın açılışta onur turu yapar.'}</p>
    </Card>
  );
}

// ---------- Olay akışı ----------

const KIND: Record<string, { icon: ComponentChildren; label: (e: LogEntry) => ComponentChildren; cls: string }> = {
  gift: { icon: <Gift />, cls: 'text-warn', label: (e) => <><b>{e.n}</b> K{e.tier ?? '?'} hediye gönderdi{e.text ? <span class="text-ink-3"> · {e.text}</span> : null}</> },
  ribbon: { icon: <Ribbon />, cls: 'text-accent', label: (e) => <><b>{e.n}</b> takip etti</> },
  share: { icon: <Share2 />, cls: 'text-s-viewers', label: (e) => <><b>{e.n}</b> yayını paylaştı</> },
  member: { icon: <UserPlus />, cls: 'text-good-ink', label: (e) => <><b>{e.n}</b> kanala üye oldu</> },
  lead: { icon: <Crown />, cls: 'text-accent', label: (e) => <><b>{e.n}</b> lider rolünü aldı</> },
  goal: { icon: <Target />, cls: 'text-s-likes', label: (e) => <>Beğeni hedefi {e.text} tamamlandı</> },
  voteStart: { icon: <Vote />, cls: 'text-ink-2', label: () => <>Oylama başladı</> },
  voteResult: { icon: <Vote />, cls: 'text-good-ink', label: (e) => (e.text ? <>Oylama bitti · kazanan <b>{e.text}</b></> : <>Oylama bitti · oylar yetersiz</>) },
  duelEnd: { icon: <Swords />, cls: 'text-ink-2', label: () => <>Düello bitti</> },
  cosku: { icon: <Sparkles />, cls: 'text-s-likes', label: () => <>Coşku modu başladı</> },
  mahalleLevel: { icon: <House />, cls: 'text-warn', label: (e) => <>Mahalle seviye atladı · <b>{e.text}</b></> },
  legend: { icon: <Star />, cls: 'text-warn', label: (e) => <><b>{e.n}</b> efsane hediye gönderdi</> },
};
const FALLBACK = { icon: <Megaphone />, cls: 'text-ink-3', label: (e: LogEntry) => <>{e.kind}{e.n ? ` · ${e.n}` : ''}</> };

export function EventLogCard() {
  const log = S.log.value ?? [];
  // göreli zaman için durum güncellemesi yeterli (2 Hz)
  S.status.value;
  const now = serverNow();
  return (
    <Card title="Olay akışı" icon={<ScrollText />} bodyClass="p-0" actions={<span class="text-[12px] text-ink-3">hediye · takip · rol</span>}>
      {log.length === 0 ? (
        <div class="p-4">
          <Empty>Henüz olay yok.</Empty>
        </div>
      ) : (
        <ul class="max-h-[340px] divide-y divide-line/60 overflow-auto" aria-live="off">
          {log.map((e) => {
            const d = KIND[e.kind] ?? FALLBACK;
            return (
              <li key={`${e.at}-${e.kind}-${e.n ?? ''}`} class="flex items-start gap-2.5 px-4 py-2 text-[13px]">
                <span class={cx('mt-0.5 shrink-0 [&>svg]:size-3.5', d.cls)}>{d.icon}</span>
                <span class="min-w-0 flex-1 truncate text-ink-2 [&_b]:font-semibold [&_b]:text-ink">{d.label(e)}</span>
                <span class="num shrink-0 text-[11px] text-ink-3">{ago(now - e.at)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ---------- Konsept raporu (/api/report) ----------

export function ReportCard() {
  const [rows, setRows] = useState<ConceptReportRow[] | null>(null);
  const [err, setErr] = useState(false);
  const names = new Map((S.concept.value?.enabled ?? []).map((c) => [c.id, c.name]));
  const load = async () => {
    try {
      const r = await fetch('/api/report');
      const j = (await r.json()) as { concepts: ConceptReportRow[] };
      setRows(j.concepts);
      setErr(false);
    } catch {
      setErr(true);
    }
  };
  useEffect(() => {
    void load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  return (
    <Card
      title="Konsept raporu"
      icon={<ScrollText />}
      actions={
        <button type="button" class="btn btn-sm btn-ghost" onClick={load} aria-label="Raporu yenile">
          <RefreshCw size={13} />
        </button>
      }
    >
      {err ? (
        <Empty>Rapor alınamadı.</Empty>
      ) : !rows ? (
        <Empty>Yükleniyor…</Empty>
      ) : rows.length === 0 ? (
        <Empty>Henüz kayıt yok.</Empty>
      ) : (
        <table class="w-full text-[13px]">
          <thead class="text-left text-[11px] uppercase tracking-wider text-ink-3">
            <tr>
              <th class="pb-1.5 font-semibold">Konsept</th>
              <th class="pb-1.5 text-right font-semibold">Oturum</th>
              <th class="pb-1.5 text-right font-semibold">Beğeni</th>
              <th class="pb-1.5 text-right font-semibold">Hediye</th>
              <th class="pb-1.5 text-right font-semibold">Ort. izl.</th>
            </tr>
          </thead>
          <tbody class="num">
            {rows.map((r) => (
              <tr key={r.concept_id} class="h-8 border-t border-line">
                <td class="font-medium">{names.get(r.concept_id) ?? r.concept_id}</td>
                <td class="text-right">{fmt(r.runs)}</td>
                <td class="text-right">{fmt(r.likes)}</td>
                <td class="text-right">{fmt(r.gift_units)}</td>
                <td class="text-right">{fmt(r.avg_viewers)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
