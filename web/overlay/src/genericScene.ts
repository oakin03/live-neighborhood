import { BitmapText, Container, Graphics } from 'pixi.js';
import type { Effect, Snapshot } from '../../../src/shared/protocol.js';
import type { ConceptScene, SceneContext } from './sceneApi.js';
import { Pool } from './pool.js';

/**
 * Yedek sahne: render'ı olmayan konseptler için renkli dikdörtgen karakterler + nickler
 * (şartname §18 Aşama 1). Yeni konsept geliştirirken sahne yazılana kadar bu kullanılır.
 */
const COLORS = [0xe53935, 0x43a047, 0x1e88e5, 0xfdd835, 0x8e24aa, 0xfb8c00, 0x00acc1, 0xd81b60];

interface Char {
  view: Container;
  box: Graphics;
  label: BitmapText;
  key: string;
}

export class GenericScene implements ConceptScene {
  readonly container = new Container();
  private ctx!: SceneContext;
  private readonly chars = new Map<string, Char>();
  private pool!: Pool<Char>;
  private t = 0;

  constructor(readonly id: string) {}

  async init(ctx: SceneContext): Promise<void> {
    this.ctx = ctx;
    const bg = new Graphics().rect(0, 0, ctx.layout.width, ctx.layout.height).fill(0x2b1d3a);
    this.container.addChild(bg);
    this.pool = new Pool<Char>(() => {
      const view = new Container();
      const box = new Graphics();
      const label = new BitmapText({ text: '', style: { fontFamily: ctx.fonts.nick, fontSize: ctx.nickFontSize - 4 } });
      label.anchor.set(0.5, 0);
      label.y = 4;
      view.addChild(box, label);
      return { view, box, label, key: '' };
    }, (c) => c.view.removeFromParent());
  }

  update(s: Snapshot, dtMs: number): void {
    this.t += dtMs / 1000;
    const keep = new Set(s.stage.map((c) => c.k));
    for (const [k, c] of this.chars) if (!keep.has(k)) {
      this.pool.release(c);
      this.chars.delete(k);
    }
    const L = this.ctx.layout;
    const cols = 10;
    s.stage.forEach((sc, i) => {
      let c = this.chars.get(sc.k);
      if (!c) {
        c = this.pool.get();
        c.key = sc.k;
        c.box.clear().rect(-14, -40, 28, 40).fill(COLORS[i % COLORS.length] as number);
        this.container.addChild(c.view);
        this.chars.set(sc.k, c);
      }
      c.label.text = sc.n;
      const col = i % cols;
      const row = Math.floor(i / cols);
      c.view.position.set(60 + col * ((L.width - 120) / (cols - 1)), L.height * 0.35 + row * 90 + Math.sin(this.t * 4 + i) * 4 * (1 + sc.e));
    });
  }

  effect(_e: Effect): void {}

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
