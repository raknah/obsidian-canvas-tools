/**
 * Find on a canvas: Obsidian's own *Search current file* (Cmd/Ctrl+F) asks the view in front for
 * `showSearch`, which a canvas does not have; here it gets one. Cards that do not match step back while you look.
 * And going to one card: from a link like [[name.canvas#card-id]], or from the card you clicked in a portal.
 */
import { Component, ItemView, setIcon, type Plugin } from 'obsidian';
import { findCards } from '../core/canvas-find.ts';
import { owner } from './patch.ts';
import type { Canvas, CanvasHook, Part, View } from './hook.ts';

export interface FindSettings { enabled: boolean }
export const DEFAULT_FIND: Readonly<FindSettings> = Object.freeze({ enabled: true });
/** The bar's class: clicks in it are not clicks on the canvas. */
export const FIND = 'ctools-find';
const MISS = 'ctools-miss';

interface Bar { file: View['file']; el: HTMLElement; input: HTMLInputElement; count: HTMLElement; found: string[]; at: number }

export class Find extends Component implements Part {
  private readonly plugin: Plugin;
  private readonly hook: CanvasHook;
  private readonly bars = new Map<View, Bar>();
  private giveBack: (() => void) | null = null;
  constructor(plugin: Plugin, hook: CanvasHook) { super(); this.plugin = plugin; this.hook = hook; }

  onload(): void {
    this.hook.add(this);
    // The same tab may show another canvas, or none: what was found is not in it. What has the focus now keeps it.
    const moved = () => { for (const [v, b] of [...this.bars]) if (v.file !== b.file) this.close(v, false); };
    this.registerEvent(this.plugin.app.workspace.on('file-open', moved));
    this.registerEvent(this.plugin.app.workspace.on('layout-change', moved));
  }
  onunload(): void { this.hook.remove(this); this.giveBack?.(); this.giveBack = null; for (const v of [...this.bars.keys()]) this.close(v); }

  /** The first canvas tells which kind of view it is; from then on all of them have the function. */
  canvas(c: Canvas): void {
    const proto = Object.getPrototypeOf(c.view) as Record<string, unknown>;
    if (this.giveBack || owner(c.view, 'showSearch')) return; // another plugin's search stays
    const open = (v: View) => this.open(v);
    proto.showSearch = function (this: View) { open(this); };
    const mine = proto.showSearch;
    this.giveBack = () => { if (proto.showSearch === mine) delete proto.showSearch; };
  }

  /** The command, offered while a canvas is in front. */
  openActive(checking: boolean): boolean {
    const v = this.plugin.app.workspace.getActiveViewOfType(ItemView) as unknown as View | null;
    if (!v?.canvas) return false;
    if (!checking) this.open(v);
    return true;
  }

  private open(v: View): void {
    const old = this.bars.get(v);
    if (old?.el.isConnected) { old.input.focus(); old.input.select(); return; }
    const el = v.contentEl.createDiv({ cls: FIND, attr: { role: 'search' } });
    const input = el.createEl('input', { type: 'text', attr: { placeholder: 'Find a card', 'aria-label': 'Find a card', enterkeyhint: 'search', spellcheck: 'false' } });
    const count = el.createSpan({ cls: 'ctools-find-count', attr: { 'aria-live': 'polite' } });
    const bar: Bar = { file: v.file, el, input, count, found: [], at: -1 };
    const button = (icon: string, label: string, act: () => void) => {
      const b = el.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
      setIcon(b, icon);
      b.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the focus
      b.addEventListener('click', act);
    };
    button('arrow-up', 'The one before', () => this.step(v, bar, -1));
    button('arrow-down', 'The next one', () => this.step(v, bar, 1));
    button('x', 'Close', () => this.close(v));
    input.addEventListener('input', () => this.search(v, bar));
    el.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); this.close(v); }
      else if (e.key === 'Enter') { e.preventDefault(); this.step(v, bar, e.shiftKey ? -1 : 1); }
      e.stopPropagation(); // the canvas has keys of its own
    });
    this.bars.set(v, bar);
    input.focus();
  }

  private close(v: View, back = true): void {
    const b = this.bars.get(v);
    if (!b) return;
    this.bars.delete(v);
    b.el.remove();
    for (const n of v.canvas?.nodes.values() ?? []) n.nodeEl.removeClass(MISS);
    if (back) v.canvas?.wrapperEl?.focus({ preventScroll: true });
  }

  private search(v: View, b: Bar): void {
    b.found = findCards(v.canvas?.getData().nodes ?? [], b.input.value).map((n) => n.id);
    b.at = -1;
    const hit = new Set(b.found);
    for (const n of v.canvas?.nodes.values() ?? []) n.nodeEl.toggleClass(MISS, !!b.input.value.trim() && !hit.has(n.id));
    if (b.found.length) this.step(v, b, 1);
    else b.count.setText(b.input.value.trim() ? 'None' : '');
  }
  private step(v: View, b: Bar, by: number): void {
    const c = v.canvas, n = b.found.length;
    if (!c || !n) return;
    b.at = b.at < 0 ? (by > 0 ? 0 : n - 1) : (b.at + by + n) % n;
    b.count.setText(`${b.at + 1} of ${n}`);
    goToCard(c, b.found[b.at]);
  }
}

/** Select a card and bring it into view with what is around it, so that you see where you are. */
export function goToCard(c: Canvas, id: string): boolean {
  const n = c.nodes.get(id);
  if (!n) return false;
  // On a narrow screen less around it, or its text would be too small to read.
  const { clientWidth: sw, clientHeight: sh } = c.wrapperEl, room = (most: number, screen: number) => (screen ? Math.min(most, screen * 1.25) : most);
  const w = Math.max(n.width * 1.15, room(1100, sw)), h = Math.max(n.height * 1.15, room(750, sh)), x = n.x + n.width / 2, y = n.y + n.height / 2;
  c.selectOnly(n);
  c.zoomToBbox({ minX: x - w / 2, minY: y - h / 2, maxX: x + w / 2, maxY: y + h / 2 });
  return true;
}

/** `#id` at the end of a link to a canvas. */
export const links: Part = {
  goTo(v: View, subpath: string): void {
    const id = subpath.replace(/^#\^?/u, ''), c = v.canvas;
    if (!c?.nodes.has(id)) return;
    goToCard(c, id);
    // The canvas may still be measuring itself.
    window.setTimeout(() => { if (v.canvas === c) goToCard(c, id); }, 80);
  },
};
