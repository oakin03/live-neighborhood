/**
 * OBS ses denetimi: klip (Replay Buffer) sesine mikrofon karışıyor mu?
 *
 * Mantık: Replay Buffer, kayıt (recording) ses parçalarını kullanır.
 *   - Basit çıkış modu (Output → Mode = Simple): tek parça (Parça 1) kaydedilir.
 *   - Gelişmiş (Advanced): `AdvOut.RecTracks` bit maskesi (Parça 1 = 1, Parça 2 = 2, Parça 3 = 4 …).
 * Bir mikrofon girişi (wasapi_input_capture vb.) sessize alınmamış, sesi > 0 ve kaydedilen bir parçaya
 * yönlendirilmişse klibe girer → uyarı. Sahibinin ayarları yalnızca `clips.json → obs.autoFixClipAudio = true`
 * iken ve YAYIN sesini bozmadan düzeltilebiliyorsa değiştirilir.
 */

export type ObsCall = (req: string, data?: Record<string, unknown>) => Promise<Record<string, unknown>>;

/** Mikrofon/giriş türü OBS girişleri (platforma göre) */
export const MIC_KINDS = new Set([
  'wasapi_input_capture',
  'coreaudio_input_capture',
  'pulse_input_capture',
  'alsa_input_capture',
  'jack_input_client',
  'sndio_input_capture',
]);

export interface MicInfo {
  name: string;
  kind: string;
  muted: boolean;
  volumeMul: number;
  tracks: number[];
  /** klibe giriyor mu */
  captured: boolean;
}

export interface ClipAudioReport {
  ok: boolean;
  mode: 'Simple' | 'Advanced' | 'unknown';
  recordTracks: number[];
  streamTrack: number | null;
  mics: MicInfo[];
  browserSources: { name: string; rerouteAudio: boolean | null }[];
  replayBufferSec: number | null;
  warnings: string[];
  fixed: string[];
}

export function tracksFromMask(mask: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 6; i++) if (mask & (1 << i)) out.push(i + 1);
  return out;
}

async function param(call: ObsCall, category: string, name: string): Promise<string | null> {
  try {
    const r = await call('GetProfileParameter', { parameterCategory: category, parameterName: name });
    const v = r.parameterValue ?? r.defaultParameterValue;
    return typeof v === 'string' ? v : v == null ? null : String(v);
  } catch {
    return null;
  }
}

export interface CheckOptions {
  autoFix: boolean;
  /** klip için gereken tampon (sn) — Replay Buffer süresi bundan kısaysa uyarı */
  neededBufferSec: number;
}

export async function checkClipAudio(call: ObsCall, o: CheckOptions): Promise<ClipAudioReport> {
  const rep: ClipAudioReport = {
    ok: true,
    mode: 'unknown',
    recordTracks: [1],
    streamTrack: null,
    mics: [],
    browserSources: [],
    replayBufferSec: null,
    warnings: [],
    fixed: [],
  };
  const modeRaw = await param(call, 'Output', 'Mode');
  rep.mode = modeRaw === 'Advanced' ? 'Advanced' : modeRaw === 'Simple' ? 'Simple' : 'unknown';
  if (rep.mode === 'Advanced') {
    const mask = Number(await param(call, 'AdvOut', 'RecTracks'));
    rep.recordTracks = Number.isFinite(mask) && mask > 0 ? tracksFromMask(mask) : [1];
    const st = Number(await param(call, 'AdvOut', 'TrackIndex'));
    rep.streamTrack = Number.isFinite(st) && st > 0 ? st : 1;
    const rb = Number(await param(call, 'AdvOut', 'RecRBTime'));
    rep.replayBufferSec = Number.isFinite(rb) && rb > 0 ? rb : null;
  } else {
    rep.recordTracks = [1];
    rep.streamTrack = 1;
    const rb = Number(await param(call, 'SimpleOutput', 'RecRBTime'));
    rep.replayBufferSec = Number.isFinite(rb) && rb > 0 ? rb : null;
  }
  if (rep.replayBufferSec !== null && rep.replayBufferSec < o.neededBufferSec) {
    rep.warnings.push(
      `OBS Replay Buffer süresi ${rep.replayBufferSec} sn; klipler için en az ${o.neededBufferSec} sn olmalı (Ayarlar → Çıkış → Tekrar Oynatma Arabelleği).`,
    );
  }

  const list = await call('GetInputList');
  const inputs = Array.isArray(list.inputs) ? (list.inputs as { inputName?: unknown; inputKind?: unknown; unversionedInputKind?: unknown }[]) : [];
  for (const inp of inputs) {
    const name = String(inp.inputName ?? '');
    const kind = String(inp.unversionedInputKind ?? inp.inputKind ?? '');
    if (!name) continue;
    if (kind === 'browser_source') {
      let reroute: boolean | null = null;
      try {
        const s = await call('GetInputSettings', { inputName: name });
        const st = (s.inputSettings ?? {}) as Record<string, unknown>;
        reroute = typeof st.reroute_audio === 'boolean' ? st.reroute_audio : false;
      } catch {
        reroute = null;
      }
      rep.browserSources.push({ name, rerouteAudio: reroute });
      continue;
    }
    if (!MIC_KINDS.has(kind)) continue;
    const [mute, vol, tr] = await Promise.all([
      call('GetInputMute', { inputName: name }).catch(() => ({})),
      call('GetInputVolume', { inputName: name }).catch(() => ({})),
      call('GetInputAudioTracks', { inputName: name }).catch(() => ({})),
    ]);
    const tracksObj = ((tr as Record<string, unknown>).inputAudioTracks ?? {}) as Record<string, unknown>;
    const tracks = Object.entries(tracksObj)
      .filter(([, v]) => v === true)
      .map(([k]) => Number(k))
      .filter((n) => n > 0)
      .sort();
    const muted = (mute as Record<string, unknown>).inputMuted === true;
    const volRaw = (vol as Record<string, unknown>).inputVolumeMul;
    const volumeMul = typeof volRaw === 'number' ? volRaw : 1;
    // Basit modda parça yönlendirmesi kullanılmaz: kaydedilen karışım = Parça 1
    const routed = rep.mode === 'Simple' ? tracks.length === 0 || tracks.includes(1) : tracks.some((t) => rep.recordTracks.includes(t));
    const captured = !muted && volumeMul > 0 && routed;
    rep.mics.push({ name, kind, muted, volumeMul, tracks, captured });
  }

  for (const m of rep.mics.filter((x) => x.captured)) {
    const streamTrackRecorded = rep.streamTrack !== null && rep.recordTracks.includes(rep.streamTrack);
    if (o.autoFix && rep.mode === 'Advanced' && !streamTrackRecorded) {
      // Yayın parçasına dokunmadan, yalnızca kaydedilen parçalardan mikrofonu çıkar
      const patch: Record<string, boolean> = {};
      for (const t of rep.recordTracks) patch[String(t)] = false;
      try {
        await call('SetInputAudioTracks', { inputName: m.name, inputAudioTracks: patch });
        m.tracks = m.tracks.filter((t) => !rep.recordTracks.includes(t));
        m.captured = false;
        rep.fixed.push(`"${m.name}" mikrofonu kayıt parçalarından (${rep.recordTracks.join(', ')}) çıkarıldı`);
        continue;
      } catch {
        /* düzeltilemedi → uyarı */
      }
    }
    rep.warnings.push(
      rep.mode === 'Advanced'
        ? `Mikrofon "${m.name}" kliplere giriyor (Parça ${m.tracks.join(', ')}). Gelişmiş Ses Özellikleri'nde mikrofonu kayıt parçasından (${rep.recordTracks.join(', ')}) çıkarın veya Kayıt → Ses Parçası'nı yalnızca oyun parçası yapın.`
        : `Mikrofon "${m.name}" kliplere giriyor (Basit çıkış modu tek karışım kaydeder). Mikrofonu sessize alın ya da Çıkış Modu'nu Gelişmiş yapıp mikrofonu ayrı parçaya taşıyın.`,
    );
  }
  if (rep.browserSources.length === 0) rep.warnings.push("OBS'te tarayıcı kaynağı (overlay) bulunamadı — oyun sesi klibe girmeyebilir.");
  for (const b of rep.browserSources) {
    if (b.rerouteAudio === false)
      rep.warnings.push(`Tarayıcı kaynağı "${b.name}": "Sesi OBS ile kontrol et" kapalı — oyun sesi Masaüstü Sesi'nden gelir (başka sesler de karışabilir).`);
  }
  rep.ok = !rep.mics.some((m) => m.captured);
  return rep;
}
