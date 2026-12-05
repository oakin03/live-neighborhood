import { Howler } from 'howler';

/**
 * Dosyasız WebAudio sentez yedeği. Yalnızca bir ses dosyası yüklenemezse (veya manifest yoksa) çalar.
 * Howler'ın AudioContext'ini ve ana kazancını paylaşır → sessize alma (Howler.mute) ve ?debug=1 ses kaydı
 * sentez seslerini de kapsar. Bağlam çalışmıyorsa (autoplay kilidi) her çağrı sessizce hiçbir şey yapmaz.
 */
export interface SynthOut {
  ctx: AudioContext;
  out: AudioNode;
  noise: AudioBuffer;
}

let noiseBuf: AudioBuffer | null = null;
let bus: GainNode | null = null;

/** Paylaşılan çıkış (Howler.ctx → sıkıştırıcı → Howler.masterGain). Ses kilitliyse null. */
export function synthOut(): SynthOut | null {
  try {
    const ctx = Howler.ctx as AudioContext | undefined;
    const master = (Howler as unknown as { masterGain?: GainNode }).masterGain;
    if (!ctx || !master || ctx.state !== 'running') return null;
    if (!bus || bus.context !== ctx) {
      bus = ctx.createGain();
      bus.gain.value = 0.8;
      const comp = ctx.createDynamicsCompressor();
      bus.connect(comp).connect(master);
      const len = Math.floor(ctx.sampleRate * 0.6);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return { ctx, out: bus, noise: noiseBuf as AudioBuffer };
  } catch {
    return null;
  }
}

export function tone(o: SynthOut, t: number, f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine'): void {
  const c = o.ctx;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(o.out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export function noise(o: SynthOut, t: number, dur: number, vol: number, freq: number, q = 1): void {
  const c = o.ctx;
  const s = c.createBufferSource();
  s.buffer = o.noise;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(o.out);
  s.start(t, Math.random() * 0.3);
  s.stop(t + dur + 0.02);
}

const lastAt = new Map<string, number>();

/** Ortak efektlerin sentez karşılığı (dosya yoksa). Bilinmeyen ad → sessiz. */
export function synthCommon(name: string, vol: number, semis = 0): void {
  if (vol <= 0.01) return;
  const o = synthOut();
  if (!o) return;
  const nowMs = performance.now();
  const minGap = name === 'dum' || name === 'tek' ? 60 : 120;
  if (nowMs - (lastAt.get(name) ?? 0) < minGap) return;
  lastAt.set(name, nowMs);
  const t = o.ctx.currentTime + 0.01;
  const p = 2 ** (semis / 12);
  try {
    switch (name) {
      case 'dum': // davul tokmağı: kalın gövde
        tone(o, t, 120, 46, 0.32, vol * 0.9);
        noise(o, t, 0.06, vol * 0.25, 900, 0.8);
        break;
      case 'tek': // çubuk: ince "tek"
        noise(o, t, 0.07, vol * 0.45, 3200, 1.4);
        tone(o, t, 420, 300, 0.05, vol * 0.18, 'triangle');
        break;
      case 'goal':
      case 'levelup':
      case 'vote_result': {
        tone(o, t, 110, 45, 0.4, vol * 0.8);
        const notes = name === 'levelup' ? [392, 523, 587, 784, 1047] : [392, 494, 587, 784];
        for (let i = 0; i < notes.length; i++) tone(o, t + 0.09 * i, notes[i] as number, (notes[i] as number) * 0.995, 0.35, vol * 0.2, 'square');
        break;
      }
      case 'gift1':
      case 'gift2':
      case 'gift3':
      case 'gift4':
      case 'gift5': {
        const tier = Number(name.slice(4));
        const base = [0, 784, 988, 1175, 1319, 1568][tier] as number;
        for (let i = 0; i < Math.min(tier, 4); i++) tone(o, t + i * 0.07, base * (1 + i * 0.25), base * (1 + i * 0.25), 0.5, vol * 0.14);
        if (tier >= 3) tone(o, t, 90, 40, 0.45, vol * 0.7);
        break;
      }
      case 'announce':
      case 'vote_start':
      case 'duel_start':
      case 'duel_end':
        noise(o, t, 0.3, vol * 0.12, 1800, 0.6);
        tone(o, t + 0.05, 784, 784, 0.45, vol * 0.16, 'triangle');
        tone(o, t + 0.2, 1175, 1175, 0.5, vol * 0.12, 'triangle');
        break;
      case 'vote_tick':
      case 'vote_tick_final':
        tone(o, t, name === 'vote_tick' ? 1000 : 1400, 980, 0.08, vol * 0.2, 'square');
        break;
      case 'firework':
        noise(o, t, 0.6, vol * 0.35, 600, 0.5);
        tone(o, t, 70, 30, 0.5, vol * 0.6);
        break;
      case 'whoosh':
      case 'rain':
        noise(o, t, 0.4, vol * 0.25, 1200, 0.4);
        break;
      case 'footstep':
        noise(o, t, 0.05, vol * 0.2, 500, 1.2);
        break;
      case 'toast':
      case 'follow':
      case 'share':
      case 'combo':
      case 'join':
      case 'reconnect':
      case 'pause_on':
      case 'pause_off':
        tone(o, t, 880 * p, 880 * p, 0.12, vol * (name === 'join' ? 0.06 : 0.12));
        if (name === 'follow' || name === 'share') tone(o, t + 0.08, 1175 * p, 1175 * p, 0.16, vol * 0.1);
        break;
      case 'pop':
        tone(o, t, 520, 980, 0.12, vol * 0.2);
        break;
    }
  } catch {
    /* ses hatası oyunu durdurmaz */
  }
}
