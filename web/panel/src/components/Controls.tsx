import {
  Coffee,
  FlaskConical,
  Gauge,
  Gift,
  Heart,
  Lock,
  Megaphone,
  Play,
  Ribbon,
  Share2,
  SlidersHorizontal,
  Swords,
  Unplug,
  UserPlus,
  Volume2,
  VolumeX,
  Vote,
  EighthNotes,
} from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { S, send } from '../store.js';
import { Card, Pill, Segmented, cx } from '../ui.js';
import type { Quality } from '../../../../src/shared/protocol.js';

// ---------- Acil durum: mola ekranı + duyuru ----------

export function EmergencyCard() {
  const c = S.controls.value;
  const paused = !!c?.paused;
  const [text, setText] = useState('');
  const [ann, setAnn] = useState('');
  const toggle = () => {
    const args: Record<string, unknown> = { on: !paused };
    if (!paused) args.text = text.trim();
    send('pause', args, paused ? 'Mola bitti, oyun devam ediyor' : 'Mola ekranı açıldı');
  };
  return (
    <Card
      title="Acil durum"
      icon={<Coffee />}
      class={cx(paused && 'border-warn/50 shadow-[0_0_0_1px_rgb(251_179_21/0.25),0_0_32px_-8px_rgb(251_179_21/0.35)]')}
      actions={paused ? <Pill tone="warn">Oyun donduruldu</Pill> : <Pill tone="good">Oyun akıyor</Pill>}
    >
      <button
        type="button"
        onClick={toggle}
        disabled={!c}
        aria-pressed={paused}
        class={cx(
          'flex h-16 w-full items-center justify-center gap-3 rounded-xl text-[16px] font-bold tracking-wide transition-colors disabled:opacity-50',
          paused ? 'bg-good text-white hover:bg-good/90' : 'bg-warn text-[#1a1200] hover:bg-warn/90',
        )}
      >
        {paused ? <Play size={20} /> : <Coffee size={20} />}
        {paused ? 'Molayı bitir, oyuna dön' : 'Mola ekranını aç'}
      </button>
      <label class="mt-3 block text-[12px] font-medium text-ink-2" for="pause-text">
        Mola metni
      </label>
      <input
        id="pause-text"
        class="field mt-1 w-full"
        maxLength={80}
        placeholder={c?.pauseText || '☕ 5 dk mola — birazdan devam!'}
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => e.key === 'Enter' && !paused && toggle()}
      />
      <p class="mt-1 text-[11px] text-ink-3">{paused ? `Ekranda: “${c?.pauseText ?? ''}”` : 'Boş bırakılırsa varsayılan metin kullanılır.'}</p>

      <div class="mt-4 border-t border-line pt-4">
        <label class="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-ink-2" for="announce-text">
          <Megaphone size={13} /> Ekrana duyuru
        </label>
        <form
          class="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const t = ann.trim();
            if (!t) return;
            if (send('announce', { text: t }, 'Duyuru gönderildi')) setAnn('');
          }}
        >
          <input id="announce-text" class="field flex-1" maxLength={120} placeholder="Örn. Hedefe 500 beğeni kaldı!" value={ann} onInput={(e) => setAnn(e.currentTarget.value)} />
          <button type="submit" class="btn" disabled={!ann.trim()}>
            Gönder
          </button>
        </form>
      </div>
    </Card>
  );
}

// ---------- Ses + kalite ----------

function VolumeSlider(props: { id: string; label: string; icon: ComponentChildren; value: number; disabled: boolean; onChange: (v: number) => void }) {
  // Sürüklerken sunucu yankısı kaydırıcıyı geri itmesin
  const [local, setLocal] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef(0);
  const v = local ?? Math.round(props.value * 100);
  const push = (n: number) => {
    const now = performance.now();
    if (timer.current) clearTimeout(timer.current);
    if (now - last.current > 120) {
      last.current = now;
      props.onChange(n / 100);
    } else timer.current = setTimeout(() => props.onChange(n / 100), 120);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return (
    <div class={cx(props.disabled && 'opacity-50')}>
      <div class="mb-1 flex items-center gap-2 text-[12px]">
        <span class="text-ink-3 [&>svg]:size-3.5">{props.icon}</span>
        <label for={props.id} class="font-medium text-ink-2">
          {props.label}
        </label>
        <span class="num ml-auto text-ink">{v}%</span>
      </div>
      <input
        id={props.id}
        type="range"
        min={0}
        max={100}
        step={1}
        value={v}
        class="w-full"
        onInput={(e) => {
          const n = Number(e.currentTarget.value);
          setLocal(n);
          push(n);
        }}
        onChange={() => setTimeout(() => setLocal(null), 1200)}
      />
    </div>
  );
}

export function AudioCard() {
  const c = S.controls.value;
  const a = c?.audio;
  const muted = !!a?.muted;
  return (
    <Card
      title="Ses ve görüntü"
      icon={<SlidersHorizontal />}
      actions={
        <button
          type="button"
          class={cx('btn btn-sm', muted && 'btn-danger')}
          aria-pressed={muted}
          disabled={!a}
          onClick={() => send('audio', { muted: !muted }, muted ? 'Ses açıldı' : 'Tüm sesler kapatıldı')}
        >
          {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          {muted ? 'Sessiz' : 'Tümünü sustur'}
        </button>
      }
    >
      <div class="space-y-4">
        <VolumeSlider id="vol-music" label="Müzik" icon={<EighthNotes />} value={a?.musicVolume ?? 0} disabled={muted} onChange={(v) => send('audio', { musicVolume: v })} />
        <VolumeSlider id="vol-sfx" label="Efektler" icon={<Volume2 />} value={a?.sfxVolume ?? 0} disabled={muted} onChange={(v) => send('audio', { sfxVolume: v })} />
        <div class="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <span class="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
            <Gauge size={14} class="text-ink-3" /> Kalite modu
          </span>
          <div class="ml-auto">
            <Segmented<Quality>
              label="Kalite modu"
              value={c?.quality ?? 'medium'}
              options={[
                { value: 'low', label: 'Düşük' },
                { value: 'medium', label: 'Orta' },
                { value: 'high', label: 'Yüksek' },
              ]}
              onChange={(v) => send('quality', { value: v }, `Kalite: ${v === 'low' ? 'Düşük' : v === 'medium' ? 'Orta' : 'Yüksek'}`)}
            />
          </div>
        </div>
        <p class="text-[11px] leading-snug text-ink-3">Düşük: gölge yok, yarı parçacık, statik arka plan — zayıf bilgisayarda FPS 28'in altına düşerse kullanın.</p>
      </div>
    </Card>
  );
}

// ---------- Test / Mock ----------

function MockBtn(props: { cmd: string; args?: Record<string, unknown>; note: string; children: ComponentChildren; class?: string }) {
  return (
    <button type="button" class={cx('btn w-full justify-start', props.class)} onClick={() => send(props.cmd, props.args, props.note)}>
      {props.children}
    </button>
  );
}

const TIER_COLORS = ['#9aa1b2', '#338ced', '#00a888', '#f2a600', '#e24d8b'];

export function MockCard() {
  const c = S.controls.value;
  if (!c) return <Card title="Test olayları" icon={<FlaskConical />}>{null}</Card>;
  if (!c.mockAllowed)
    return (
      <Card title="Test olayları" icon={<FlaskConical />} actions={<Pill tone="neutral"><Lock size={12} /> Kilitli</Pill>}>
        <div class="flex gap-3 rounded-lg bg-surface-2 p-3 text-[13px] text-ink-2">
          <Lock size={16} class="mt-0.5 shrink-0 text-ink-3" />
          <p>
            Canlı yayındayken sahte olay butonları kapalıdır; gerçek izleyici verisi bozulmasın diye. Açmak için <span class="font-mono text-ink">config/app.json → panel.allowMockWhenLive</span> veya{' '}
            <span class="font-mono text-ink">npm run dev</span> (mock modu).
          </p>
        </div>
      </Card>
    );
  return (
    <Card
      title="Test olayları"
      icon={<FlaskConical />}
      actions={
        <label class="flex cursor-pointer items-center gap-2 text-[12px] text-ink-2">
          <span>Otomatik üretim</span>
          <button
            type="button"
            role="switch"
            aria-checked={c.mockAuto}
            aria-label="Otomatik sahte olay üretimi"
            onClick={() => send('mock.auto', { on: !c.mockAuto }, c.mockAuto ? 'Otomatik üretim durdu' : 'Otomatik üretim açık')}
            class={cx('relative h-5 w-9 rounded-full transition-colors', c.mockAuto ? 'bg-accent-strong' : 'bg-surface-3')}
          >
            <span class={cx('absolute top-0.5 size-4 rounded-full bg-white transition-all', c.mockAuto ? 'left-[18px]' : 'left-0.5')} />
          </button>
        </label>
      }
    >
      <div class="space-y-3">
        <div>
          <div class="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-3">Katılım ve beğeni</div>
          <div class="grid grid-cols-2 gap-2">
            <MockBtn cmd="mock.join" args={{ n: 10 }} note="10 kişi katıldı">
              <UserPlus size={14} /> 10 kişi katıl
            </MockBtn>
            <MockBtn cmd="mock.join" args={{ n: 50 }} note="50 kişi katıldı">
              <UserPlus size={14} /> 50 kişi katıl
            </MockBtn>
            <MockBtn cmd="mock.likes" args={{ n: 100 }} note="100 beğeni">
              <Heart size={14} /> 100 beğeni
            </MockBtn>
            <MockBtn cmd="mock.likes" args={{ n: 1000 }} note="1000 beğeni">
              <Heart size={14} /> 1000 beğeni
            </MockBtn>
          </div>
        </div>
        <div>
          <div class="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-3">Hediye kademesi</div>
          <div class="grid grid-cols-5 gap-1.5">
            {[1, 2, 3, 4, 5].map((t) => (
              <button
                key={t}
                type="button"
                class="btn h-10 flex-col gap-0 px-0 text-[12px]"
                aria-label={`Kademe ${t} hediye`}
                onClick={() => send('mock.gift', { tier: t }, `Kademe ${t} hediye`)}
              >
                <Gift size={14} style={{ color: TIER_COLORS[t - 1] }} />
                <span class="num leading-none">K{t}</span>
              </button>
            ))}
          </div>
          <button type="button" class="btn btn-sm mt-1.5 w-full" onClick={() => send('mock.gift', { tier: 3, repeat: 10 }, 'K3 hediye ×10 kombo')}>
            <Gift size={13} /> K3 kombo ×10
          </button>
        </div>
        <div>
          <div class="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-3">Diğer</div>
          <div class="grid grid-cols-2 gap-2">
            <MockBtn cmd="mock.follow" note="Takip">
              <Ribbon size={14} /> Takip
            </MockBtn>
            <MockBtn cmd="mock.share" note="Paylaşım">
              <Share2 size={14} /> Paylaşım
            </MockBtn>
            <MockBtn cmd="mock.votes" args={{ n: 30 }} note="30 oy (oylama açıksa)">
              <Vote size={14} /> 30 oy
            </MockBtn>
            <MockBtn cmd="mock.teams" args={{ n: 20 }} note="20 kişi takıma katıldı">
              <Swords size={14} /> Düello takımları
            </MockBtn>
            <MockBtn cmd="mock.disconnect" args={{ ms: 8000 }} note="8 sn bağlantı kopması" class="col-span-2">
              <Unplug size={14} /> Bağlantı kopması (8 sn)
            </MockBtn>
          </div>
        </div>
      </div>
    </Card>
  );
}
