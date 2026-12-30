/**
 * How cards and lines look: borders, text in the middle, shapes, dashes and arrow heads, with a button for
 * them in the bar over a selected card or line; and what belongs to the look of a canvas as a whole. The values stand in
 * the canvas file where Advanced Canvas puts them. Drawing changes nothing in the file; choosing a style does, as
 * choosing a colour does, and Obsidian saves it.
 */
import { Component, Platform, setIcon, setTooltip } from 'obsidian';
import { arrowPoints, CARD_STYLES, isOutline, LINE_STYLES, nudge, styleOf, withStyle, type Style } from '../core/canvas-styles.ts';
import { isEdge, type Canvas, type CanvasHook, type Data, type Edge, type Node, type Part } from './hook.ts';

export interface LookSettings {
  enabled: boolean;
  /** The button in the bar over a selection. DEFAULT on. */
  button: boolean;
  /** The lines of a selected card stand out: all of them, those going out, or none. DEFAULT all. */
  highlight: 'all' | 'out' | 'off';
  /** Names of cards, groups and lines stay in proportion to the cards instead of growing as you zoom out. DEFAULT off, as in Obsidian. */
  steadyLabels: boolean;
  /** No dots behind a canvas that is locked. DEFAULT off, as in Obsidian. */
  plainWhenLocked: boolean;
}
export const DEFAULT_LOOK: Readonly<LookSettings> = Object.freeze({ enabled: true, button: true, highlight: 'all', steadyLabels: false, plainWhenLocked: false });

const name = (key: string): string => `data-ctools-${key === 'textAlign' ? 'text' : key}`;
const LIT = 'ctools-lit';

export class Look extends Component implements Part {
  private readonly hook: CanvasHook;
  private readonly settings: () => LookSettings;
  /** New cards are to begin like this one. */
  private readonly asDefault: (d: Data) => Promise<void>;
  constructor(hook: CanvasHook, settings: () => LookSettings, asDefault: (d: Data) => Promise<void>) { super(); this.hook = hook; this.settings = settings; this.asDefault = asDefault; }

  onload(): void { this.hook.add(this); this.refresh(); }
  onunload(): void {
    this.hook.remove(this);
    for (const c of this.hook.canvases()) {
      for (const n of c.nodes.values()) for (const s of CARD_STYLES) n.nodeEl.removeAttribute(name(s.key));
      for (const e of c.edges.values()) { this.draw(e, null, null); e.lineGroupEl.classList.remove(LIT); e.lineEndGroupEl.classList.remove(LIT); }
      c.wrapperEl.removeClasses(['ctools-steady', 'ctools-plain-locked']);
    }
  }
  /** Settings changed. */
  refresh(): void { for (const c of this.hook.canvases()) { this.canvas(c); this.selected(c); } }

  canvas(c: Canvas): void {
    c.wrapperEl.toggleClass('ctools-steady', this.settings().steadyLabels);
    c.wrapperEl.toggleClass('ctools-plain-locked', this.settings().plainWhenLocked);
  }

  node(n: Node): void { styleCard(n.nodeEl, n.getData()); }
  edge(e: Edge): void { const d = e.getData(); this.draw(e, styleOf(d, LINE_STYLES[0]), styleOf(d, LINE_STYLES[1])); }
  private draw(e: Edge, path: string | null, arrow: string | null): void { styleLine(e.lineGroupEl, e.lineEndGroupEl, path, arrow); }

  selected(c: Canvas): void {
    const how = this.settings().highlight;
    for (const e of c.edges.values()) {
      const on = how !== 'off' && !c.selection.has(e) && (c.selection.has(e.from.node) || (how === 'all' && c.selection.has(e.to.node)));
      e.lineGroupEl.classList.toggle(LIT, on);
      e.lineEndGroupEl.classList.toggle(LIT, on);
    }
  }

  /** A brush in the bar; under it a panel with a picture of every style. It stays open, so that styles can be tried one after another. */
  menu(c: Canvas): void {
    const bar = c.menu?.menuEl;
    if (!this.settings().button || c.readonly || !bar?.childElementCount) return;
    const all = [...c.selection], lines = all.filter(isEdge), cards = all.filter((x): x is Node => !isEdge(x));
    if (lines.length && cards.length) return;
    const styles = lines.length ? LINE_STYLES : cards.every((n) => n.getData().type === 'group') ? CARD_STYLES.slice(0, 1) : CARD_STYLES;
    const brush = barButton(bar, 'paintbrush', lines.length ? 'Line style' : 'Card style');
    let panel: HTMLElement | null = null;
    const close = () => { panel?.remove(); panel = null; brush.removeClass('is-active'); brush.setAttribute('aria-expanded', 'false'); };
    brush.setAttribute('aria-expanded', 'false');
    brush.addEventListener('click', () => {
      if (panel) { close(); return; }
      bar.querySelectorAll<HTMLElement>(':scope > .clickable-icon.is-active').forEach((b) => b.click()); // Obsidian's colours are open: one panel at a time
      panel = bar.createDiv({ cls: 'canvas-submenu ctools-styles', attr: { role: 'group', 'aria-label': lines.length ? 'Line style' : 'Card style' } });
      brush.addClass('is-active'); brush.setAttribute('aria-expanded', 'true');
      this.fill(panel, c, all, styles, close);
      // Over the bar if there is room: under it, it would hide the card being styled.
      const room = c.wrapperEl.getBoundingClientRect(), box = panel.getBoundingClientRect();
      panel.toggleClass('is-above', bar.getBoundingClientRect().top - panel.offsetHeight - 10 > room.top);
      panel.setCssProps({ '--ctools-nudge': `${nudge(box.left, box.right, room.left, room.right)}px` }); // on a phone, a card at the edge
    });
    // Another button of the bar takes over.
    bar.addEventListener('click', (e) => { const b = (e.target as Element).closest('button.clickable-icon'); if (panel && b && b !== brush && b.parentElement === bar) close(); }, { capture: true });
  }

  private fill(panel: HTMLElement, c: Canvas, all: (Node | Edge)[], styles: readonly Style[], close: () => void): void {
    for (const s of styles) {
      const row = panel.createDiv({ cls: 'ctools-styles-row', attr: { role: 'group', 'aria-label': s.label } });
      const buttons = s.choices.map((choice) => {
        const b = row.createEl('button', { cls: 'clickable-icon ctools-style', attr: { 'aria-label': choice.label } });
        preview(b, s.key, choice.value);
        if (!Platform.isMobile) setTooltip(b, choice.label, { placement: 'bottom' });
        b.addEventListener('click', () => {
          for (const x of all) x.setData(withStyle(x.getData(), s.key, choice.value) as never);
          c.requestSave();
          mark();
        });
        return b;
      });
      // With several chosen: marked when all of them have it.
      const mark = () => s.choices.forEach((choice, i) => {
        const on = all.every((x) => styleOf(x.getData(), s) === choice.value);
        buttons[i].toggleClass('is-active', on); buttons[i].setAttribute('aria-pressed', String(on));
      });
      mark();
    }
    const [one] = all;
    if (all.length !== 1 || isEdge(one) || !['text', 'file'].includes(one.getData().type ?? '')) return;
    const b = panel.createEl('button', { cls: 'ctools-styles-default', text: one.getData().type === 'text' ? 'Use this size and style for new cards' : 'Use this size for new cards' });
    b.addEventListener('click', () => { void this.asDefault(one.getData()); close(); });
  }
}

/** A small picture of a style, drawn with the same corners and dashes as on the canvas. */
function preview(b: HTMLElement, key: string, value: string | null): void {
  const NS = 'http://www.w3.org/2000/svg', doc = b.ownerDocument, svg = doc.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 28 20'); svg.setAttribute('class', 'ctools-preview-style'); svg.setAttribute('aria-hidden', 'true');
  const add = (tag: string, at: Record<string, string | number>) => { const e = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v)); svg.appendChild(e); };
  const box = { x: 4, y: 3, width: 20, height: 14, rx: 2.5 };
  if (key === 'border') {
    if (value !== 'invisible') add('rect', { ...box, ...(value ? { 'stroke-dasharray': value === 'dashed' ? '3.4 2.2' : '0.1 2.6' } : {}) });
    add('path', { d: 'M9 10h10' });
  } else if (key === 'textAlign') {
    [[16, 5], [10, 10], [13, 15]].forEach(([w, y]) => { const x = value === 'center' ? 14 - w / 2 : value === 'right' ? 23 - w : 5; add('path', { d: `M${x} ${y}h${w}` }); });
  } else if (key === 'shape') {
    if (value === null) add('rect', box);
    else if (value === 'pill') add('rect', { ...box, y: 5, height: 10, rx: 5 });
    else if (value === 'circle') add('ellipse', { cx: 14, cy: 10, rx: 8, ry: 8 });
    else if (value === 'database') { add('path', { d: 'M6 5v10c0 1.7 3.6 2.6 8 2.6s8-.9 8-2.6V5' }); add('ellipse', { cx: 14, cy: 5, rx: 8, ry: 2.6 }); }
    else { const d = SHAPES[value]; if (d) add('path', { d }); }
  } else if (key === 'path') add('path', { d: 'M3 10h22', ...(value ? { 'stroke-dasharray': value === 'dotted' ? '0.1 3.4' : value === 'short-dashed' ? '3 3' : '6 4' } : {}) });
  else { // arrow heads point right
    add('path', { d: 'M2 10h14' });
    add('polygon', { points: arrowPoints(value), transform: 'translate(25 10) rotate(90) scale(.82)', class: isOutline(value) ? 'is-open' : 'is-full' });
  }
  b.appendChild(svg);
}
const SHAPES: Record<string, string> = {
  diamond: 'M14 2l10 8-10 8-10-8z', parallelogram: 'M9 4h16l-6 12H3z', 'predefined-process': 'M4 3h20v14H4zM8 3v14M20 3v14', document: 'M5 3h18v12c-4-2-6-1-9 .5S9 17 5 15z',
};

/** A button like Obsidian's own in the bar over a selection. */
export function barButton(bar: HTMLElement, icon: string, title: string): HTMLElement {
  const b = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': title } });
  setIcon(b, icon);
  if (!Platform.isMobile) setTooltip(b, title, { placement: 'top' });
  return b;
}

/** Mark a card with its styles, for the stylesheet. Also for the cards drawn in a portal. */
export function styleCard(el: HTMLElement, data: { styleAttributes?: unknown }): void {
  for (const s of CARD_STYLES) {
    const v = styleOf(data, s);
    if (v === null) el.removeAttribute(name(s.key)); else if (el.getAttribute(name(s.key)) !== v) el.setAttribute(name(s.key), v);
  }
}
export function styleLine(line: SVGElement, ends: SVGElement, path: string | null, arrow: string | null): void {
  if (path) line.setAttribute(name('path'), path); else line.removeAttribute(name('path'));
  ends.classList.toggle('ctools-outline', isOutline(arrow));
  const points = arrowPoints(arrow);
  ends.querySelectorAll('polygon').forEach((p) => { if (p.getAttribute('points') !== points) p.setAttribute('points', points); });
}
