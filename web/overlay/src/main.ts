import { Application, Container } from 'pixi.js';
import gsap from 'gsap';
import { AdvancedBloomFilter } from 'pixi-filters';
import type { Effect, HelloMsg, Orientation, Quality, ServerMsg, Snapshot } from '../../../src/shared/protocol.js';
import { scenes } from '../.generated/scenes.js';
import { makeLayout } from './layout.js';
import { Particles } from './particles.js';
import { AudioManager } from './audio.js';
import { installAudioUnlock } from './audioUnlock.js';
import { SoundCues } from './soundCues.js';
import { Hud } from './hud.js';
import { MahalleHud } from './mahalle.js';
import { GenericScene } from './genericScene.js';
import { FONT_NICK, FONT_SMALL, FONT_UI, installFonts, makeCommonTextures } from './textures.js';
import type { ConceptScene, SceneContext } from './sceneApi.js';

/**
 * Overlay (yayına giden ekran). OBS / TikTok Live Studio tarayıcı kaynağı:
 *   http://localhost:3000/overlay?layout=vertical     (720x1280)
 *   http://localhost:3000/overlay?layout=horizontal   (1280x720, YouTube)
 *   &quality=low|medium|high  → sunucu ayarını ezer
 */

const params = new URLSearchParams(location.search);
const orientation: Orientation = params.get('layout') === 'horizontal' ? 'horizontal' : 'vertical';
const qualityOverride = (['low', 'medium', 'high'] as const).find((q) => q === params.get('quality'));

let ws: WebSocket | null = null;
let connected = false;
let snapshot: Snapshot | null = null;
const effectQueue: Effect[] = [];
let helloResolve: ((h: HelloMsg) => void) | null = null;
const helloPromise = new Promise<HelloMsg>((r) => (helloResolve = r));
let wsDelay = 1000;
/** ?debug=1: test betikleri durumu yamayabilir (oylama kartı, perde, onur turu görsel testi) — yayında kullanılmaz */
let debugPatch: Partial<Snapshot> | null = null;

function connect(): void {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?role=overlay`);
  ws.onopen = () => {
    connected = true;
    wsDelay = 1000;
  };
  ws.onclose = () => {
    connected = false;
    setTimeout(connect, wsDelay);
    wsDelay = Math.min(10_000, wsDelay * 2);
  };
  ws.onerror = () => ws?.close();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data)) as ServerMsg;
    if (msg.t === 'hello') helloResolve?.(msg);
    else if (msg.t === 'state') snapshot = debugPatch ? { ...msg.s, ...debugPatch } : msg.s;
    else if (msg.t === 'effect') {
      if (effectQueue.length < 200) effectQueue.push(msg.e);
    }
  };
}

async function boot(): Promise<void> {
  connect();
  const hello = await helloPromise;
  const r = hello.render;
  const [width, height] = orientation === 'horizontal' ? [Math.max(r.width, r.height), Math.min(r.width, r.height)] : [Math.min(r.width, r.height), Math.max(r.width, r.height)];

  const app = new Application();
  await app.init({
    width,
    height,
    background: '#120a1c',
    antialias: false,
    resolution: 1,
    preference: ['webgl', 'canvas'],
    powerPreference: 'low-power',
    hello: false,
  });
  app.ticker.maxFPS = r.fps; // sabit 30 fps
  document.body.appendChild(app.canvas);
  // gsap animasyonları Pixi ticker'ı ile aynı karede ilerler (ayrı 60 Hz döngü yok)
  gsap.ticker.remove(gsap.updateRoot);
  gsap.ticker.lagSmoothing(0);
  app.ticker.add(() => gsap.updateRoot(performance.now() / 1000));

  installFonts(r.fontFamily, r.nickFontSize);
  const layout = makeLayout(orientation, width, height);
  const common = makeCommonTextures(app);
  let quality: Quality = qualityOverride ?? hello.quality;
  const particles = new Particles(r.particleBudget);
  const audio = new AudioManager();
  const cues = new SoundCues(audio);
  installAudioUnlock();

  const sceneLayer = new Container();
  app.stage.addChild(sceneLayer, particles.container);
  const hud = new Hud(layout, hello.texts, r.fontFamily, particles, common, r.announceSeconds);
  app.stage.addChild(hud.container);
  // Mahalle: rozet, harita oylama kartı, harita yürüyüşü (geçiş), seviye kutlaması
  const mahalle = new MahalleHud(layout, particles, common, r.fontFamily, hello.texts);
  hud.mount(mahalle.card, mahalle.celebrate, mahalle.full);
  mahalle.onStep = () => audio.play('footstep');
  /** seviye kutlaması kendi kartını gösterir; aynı metinli genel duyuru tekrar edilmez */
  let skipAnnounce = '';
  // high kalite: parçacıklara hafif bloom (low/medium'da filtre yok — entegre GPU dostu)
  let bloom: AdvancedBloomFilter | null = null;
  let filterQuality: Quality | null = null;
  const applyFilters = (q: Quality) => {
    if (q === filterQuality) return;
    filterQuality = q;
    if (q === 'high') {
      bloom ??= new AdvancedBloomFilter({ threshold: 0.45, bloomScale: 0.9, brightness: 1, blur: 4, quality: 3 });
      particles.container.filters = [bloom];
    } else particles.container.filters = null;
  };

  const ctx: SceneContext = {
    app,
    layout,
    quality: () => quality,
    particles,
    audio,
    fonts: { nick: FONT_NICK, ui: FONT_UI, small: FONT_SMALL },
    nickFontSize: r.nickFontSize,
    maxVisible: r.maxVisibleCharacters,
    texts: hello.texts,
    common,
  };

  let scene: ConceptScene | null = null;
  let sceneId = '';
  let loading = false;
  const loadScene = async (id: string) => {
    loading = true;
    try {
      if (scene) {
        scene.container.removeFromParent();
        scene.destroy();
        scene = null;
      }
      particles.clear();
      const factory = scenes[id];
      const next = factory ? factory() : new GenericScene(id);
      await next.init(ctx);
      sceneLayer.addChild(next.container);
      scene = next;
      sceneId = id;
      void audio.load(id);
    } catch (err) {
      console.error('Sahne yüklenemedi', err);
      sceneId = id;
    } finally {
      loading = false;
    }
  };

  // test/ölçüm kancası (?debug=1): Playwright FPS ve parçacık sayısını okur
  if (params.has('debug')) (window as unknown as Record<string, unknown>).__overlay = {
      app,
      particles,
      hud,
      mahalle,
      layout,
      scene: () => scene,
      fps: () => app.ticker.FPS,
      patch: (p: Partial<Snapshot> | null) => (debugPatch = p),
      effect: (e: Effect) => effectQueue.push(e),
      audio: () => audio.director.debug(),
      audioCapture: { start: () => audio.director.startCapture(), stop: () => audio.director.stopCapture() },
    };
  let fpsAcc = 0;
  app.ticker.add((ticker) => {
    const dt = Math.min(100, ticker.deltaMS);
    const now = Date.now();
    const s = snapshot;
    if (s) {
      if (!qualityOverride) quality = s.quality;
      particles.budget = quality === 'low' ? Math.floor(r.particleBudget / 2) : r.particleBudget;
      applyFilters(quality);
      // Konsept geçişi: perde kapalıyken (veya ilk açılışta) sahne değişir
      if (!loading && s.conceptId && s.conceptId !== sceneId && (!s.transition || s.transition.phase !== 'closing')) void loadScene(s.conceptId);
      audio.apply(s.audio);
    }
    // ses: durum farkları (tempo, katılım, yağmur, düello, mola, geri sayım, geçiş, yeniden bağlanma) + kısma/katmanlar
    cues.frame(s, connected, now);
    audio.update();
    while (effectQueue.length) {
      const e = effectQueue.shift() as Effect;
      if (e.name === 'announce' && e.text) {
        if (e.text === skipAnnounce) skipAnnounce = '';
        else {
          hud.pushAnnouncement(e.text);
          audio.play('announce');
        }
      } else if (e.name === 'mahalleLevel') {
        skipAnnounce = String(e.data?.announce ?? '');
        audio.play('levelup');
      } else cues.effect(e);
      hud.effect(e);
      mahalle.effect(e);
      scene?.effect(e, s);
    }
    // mola: sahne donar. Köşe geçişinde yeni köşenin durumu eski sahneye verilmez (alan biçimleri farklı).
    if (s && scene && !s.paused && (!s.conceptId || s.conceptId === sceneId)) scene.update(s, dt, now);
    if (!s?.paused) particles.update(dt / 1000);
    hud.mahalleMode = !!s?.mahalle;
    mahalle.setQuality(quality);
    hud.update(s, connected, now, dt, quality);
    mahalle.update(connected ? s : null, now, dt);

    fpsAcc += dt;
    if (fpsAcc >= 2000 && ws?.readyState === WebSocket.OPEN) {
      fpsAcc = 0;
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
      ws.send(JSON.stringify({ t: 'fps', fps: app.ticker.FPS, mem: mem ? mem / 1e6 : 0, quality }));
    }
  });
}

void boot();
