import { BellRing, Smartphone } from 'lucide-preact';
import qrcode from 'qrcode-generator';
import { useEffect, useState } from 'preact/hooks';
import { clock, fetchRemoteInfo, host, hostAction, startHostPolling, type RemoteInfo } from '../hostApi.js';
import { Card, Pill } from '../ui.js';

/** Tarayıcıda QR (SVG) üretir — token ağ dışına çıkmaz. */
export function qrSvg(text: string): string {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

/** Masaüstü panel: "Telefondan yönet" (QR) + yayıncı oturumu ve hatırlatmalar. */
export function RemoteCard() {
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    void fetchRemoteInfo().then(setInfo);
    startHostPolling(5000);
  }, []);
  const h = host.value;
  const s = h?.session;
  const url = info?.urls[0]?.mobile;
  return (
    <Card
      title="Yayıncı · Telefondan yönet"
      icon={<Smartphone />}
      actions={s?.active ? <Pill tone="good">Oturum açık · {clock(s.elapsedSec)}</Pill> : <Pill tone="neutral">Oturum kapalı</Pill>}
    >
      <div class="space-y-3">
        {s?.notices.map((n) => (
          <div key={n.kind} class="flex items-start gap-2 rounded-lg border border-warn/40 bg-[#2a2212] p-2.5 text-[13px] text-warn">
            <BellRing size={15} class="mt-0.5 shrink-0" />
            <span class="flex-1">{n.text}</span>
            {(n.kind === 'reminder' || n.kind === 'break' || n.kind === 'idle' || n.kind === 'hostCheck') && (
              <button type="button" class="btn btn-sm" onClick={() => void hostAction('ack', { kind: n.kind })}>
                Yaptım
              </button>
            )}
          </div>
        ))}
        <div class="flex gap-2">
          {s?.active ? (
            <button type="button" class="btn flex-1" onClick={() => void hostAction('session.end', {}, 'Oturum bitti')}>
              Oturumu bitir
            </button>
          ) : (
            <button type="button" class="btn btn-primary flex-1" onClick={() => void hostAction('session.start', {}, 'Oturum başladı — hatırlatmalar açık')}>
              Yayına başladım
            </button>
          )}
          <a class="btn" href="/panel/m" target="_blank" rel="noopener">
            Mobil görünüm
          </a>
        </div>
        {!info ? null : !info.enforced ? (
          <p class="text-[12px] leading-snug text-ink-3">{info.hint}</p>
        ) : !url ? (
          <p class="text-[12px] text-ink-3">Ağ adresi bulunamadı (Wi-Fi bağlı mı?).</p>
        ) : (
          <div>
            {show ? (
              <div class="flex flex-col items-center gap-2">
                <div class="w-48 rounded-lg bg-white p-2" dangerouslySetInnerHTML={{ __html: qrSvg(url) }} />
                <p class="text-center text-[12px] text-ink-3">Telefon kamerasıyla okutun (aynı Wi-Fi). Kod gizlidir — yayına/ekrana gelmesin.</p>
                <button type="button" class="btn btn-sm" onClick={() => setShow(false)}>
                  QR'ı gizle
                </button>
              </div>
            ) : (
              <button type="button" class="btn w-full" onClick={() => setShow(true)}>
                <Smartphone size={14} /> QR kodu göster ({info.urls[0]?.ip})
              </button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
