/** How large a new card is, how small a card can be made, and the style new text cards begin with. Cards that are there stay as they are. */
import { Component } from 'obsidian';
import { withStyle } from '../core/canvas-styles.ts';
import type { Canvas, CanvasHook, Node, Part } from './hook.ts';

export interface NewCardSettings { enabled: boolean; width: number; height: number; fileWidth: number; fileHeight: number; smallest: number; border: string; textAlign: string }
/** DEFAULT off: Obsidian's own sizes are the ones shown until someone wants others. */
export const DEFAULT_NEW_CARDS: Readonly<NewCardSettings> = Object.freeze({ enabled: false, width: 250, height: 60, fileWidth: 400, fileHeight: 400, smallest: 50, border: '', textAlign: '' });

export class NewCards extends Component implements Part {
  private readonly hook: CanvasHook;
  private readonly settings: () => NewCardSettings;
  private readonly before = new WeakMap<Canvas, NonNullable<Canvas['config']>>();
  constructor(hook: CanvasHook, settings: () => NewCardSettings) { super(); this.hook = hook; this.settings = settings; }

  onload(): void { this.hook.add(this); }
  onunload(): void { this.hook.remove(this); for (const c of this.hook.canvases()) { Object.assign(c.config ?? {}, this.before.get(c)); this.before.delete(c); } }
  refresh(): void { for (const c of this.hook.canvases()) this.canvas(c); }

  canvas(c: Canvas): void {
    if (!c.config) return;
    if (!this.before.has(c)) this.before.set(c, { ...c.config });
    const s = this.settings();
    Object.assign(c.config, { defaultTextNodeDimensions: { width: s.width, height: s.height }, defaultFileNodeDimensions: { width: s.fileWidth, height: s.fileHeight }, minContainerDimension: s.smallest });
  }

  made(c: Canvas, n: Node, o: { save?: boolean }): void {
    const { border, textAlign } = this.settings();
    if (!border && !textAlign) return;
    let d = n.getData();
    if (border) d = withStyle(d, 'border', border);
    if (textAlign) d = withStyle(d, 'textAlign', textAlign);
    n.setData(d);
    if (o.save !== false) c.requestSave();
  }
}
