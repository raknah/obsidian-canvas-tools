/**
 * Ruler: one click gives every card on a canvas the height of its text.
 *
 * It measures the cards themselves, the way Obsidian does when the bottom edge of one card is double-clicked: the drawn
 * text is squeezed to one pixel for an instant and asked how much it holds. So theme, formulas, pictures, code and
 * Advanced Canvas's styles all count. Cards off screen are put on the canvas while they are measured and taken off after.
 * A card that is not drawn yet reports about 32 px, so each is waited for, and one that never finishes is left alone.
 */
import { count, pause, WholeCanvas, type Canvas, type CanvasNode, type Change, type NodeData, type Renderer } from './whole-canvas.ts';

export interface RulerSettings { /** DEFAULT on. */ enabled: boolean }
export const DEFAULT_RULER: Readonly<RulerSettings> = Object.freeze({ enabled: true });

/** Cards drawn at one time. */
const AT_ONCE = 60, LOOK_EVERY = 40;

const rendererOf = (n: CanvasNode): Renderer | null => n.child?.previewMode?.renderer ?? null;

/** Everything is drawn: no text waiting, no section being laid out, no picture or embed still loading. */
const isDrawn = (r: Renderer): boolean => r.previewEl.isShown() && r.lastText === r.text && !r.parsing && !r.cancelRender && !r.rendered && !r.asyncSections.length;

/** The height the card needs. The space above and below the text grows with the card up to a limit, so it is asked again at the answer. */
function need(n: CanvasNode, r: Renderer): number {
  const own = n.nodeEl.style.getPropertyValue('--canvas-node-height');
  const edge = n.height - r.previewEl.clientHeight;
  let height = n.height;
  try {
    for (let i = 0; i < 8; i++) {
      n.nodeEl.style.setProperty('--canvas-node-height', `${height}px`);
      r.previewEl.addClass('ctools-measuring');
      const next = r.previewEl.scrollHeight + edge;
      if (next === height) break;
      height = next;
    }
  } finally {
    r.previewEl.removeClass('ctools-measuring');
    n.nodeEl.style.setProperty('--canvas-node-height', own);
  }
  // Text can end on part of a pixel and a card can stand on half of one. Neither is reported, and each is enough for a scrollbar.
  return height + 2;
}

export class Ruler extends WholeCanvas {
  protected readonly icon = 'ruler';
  /** How long to wait, in ms, while no further card finishes. */
  patience = 4000;
  private unmeasured = 0;

  protected title(): string { return 'Fit cards to their text'; }

  protected async plan(canvas: Canvas, cards: NodeData[]): Promise<Change[] | string> {
    const heights = new Map<string, number>();
    for (let i = 0; i < cards.length; i += AT_ONCE) await this.measure(canvas, cards.slice(i, i + AT_ONCE), heights);
    this.unmeasured = cards.length - heights.size;
    const least = canvas.config?.minContainerDimension ?? 50;
    const plan = cards.flatMap((read) => {
      const h = heights.get(read.id);
      const height = h === undefined ? read.height : Math.max(least, h);
      return Math.abs(height - read.height) <= 1 ? [] : [{ read, height }]; // one of the two spare pixels may be gone
    });
    return plan.length ? plan : `${this.unmeasured ? 'Every other card' : 'Every card'} already fits.${this.left()}`;
  }

  protected report(done: Change[]): string { return `Fitted ${count(done.length, 'card')}.${this.left()}`; }

  private left(): string { return this.unmeasured ? ` ${count(this.unmeasured, 'card')} could not be measured and ${this.unmeasured === 1 ? 'was' : 'were'} left.` : ''; }

  private async measure(canvas: Canvas, cards: NodeData[], heights: Map<string, number>): Promise<void> {
    const waiting = new Map<CanvasNode, number>(); // the last height seen; a card is done when it gives the same one twice
    for (const c of cards) { const n = canvas.nodes.get(c.id); if (n) waiting.set(n, -1); }
    const all = [...waiting.keys()];
    const extra = new Map<Renderer, number>(), added = all.filter((n) => !n.isAttached);
    try {
      let deadline = Date.now() + this.patience;
      while (waiting.size && Date.now() < deadline) {
        for (const [n, last] of [...waiting]) {
          if (canvas.nodes.get(n.id) !== n) { waiting.delete(n); continue; }
          // Scrolling or zooming out meanwhile takes a card or its text off again.
          if (!n.isAttached) n.attach();
          // A card resized while off screen keeps its old size on the page until it is drawn, and the size of its edge is read there.
          if (!n.child || n.nodeEl.style.getPropertyValue('--canvas-node-height') !== `${n.height}px`) n.render();
          n.updateBreakpoint(true);
          n.mountContent?.();
          const r = rendererOf(n);
          if (!r) continue;
          // Only what is near the visible part of a card is drawn; for a true height all of it must be.
          if (!extra.has(r)) { extra.set(r, r.renderExtraMinPx); r.renderExtraMinPx = 1e6; r.onResize(); }
          if (!isDrawn(r)) { waiting.set(n, -1); continue; }
          const h = need(n, r);
          if (h === last) { heights.set(n.id, h); waiting.delete(n); deadline = Date.now() + this.patience; } else waiting.set(n, h);
        }
        if (waiting.size) await pause(LOOK_EVERY);
      }
    } finally {
      for (const [r, px] of extra) r.renderExtraMinPx = px;
      for (const n of all) n.updateBreakpoint(canvas.zoom > canvas.zoomBreakpoint || !!n.isEditing);
      for (const n of added) if (!canvas.lastNodesInViewport?.has(n)) n.detach();
    }
  }
}
