/**
 * Portals: another canvas drawn inside its card, live and read only. What is drawn lies beside the card, not
 * in Obsidian's list of cards, so it can neither be edited here nor be saved into the wrong file. It uses the classes of
 * Obsidian's own cards, so the theme and the recall of Custom SRS treat it like any card.
 *
 * Text is drawn when it comes into sight and the canvas is near enough to read it, a few milliseconds a frame.
 */
import { Component, Keymap, MarkdownRenderer, setIcon, TFile, type Plugin } from 'obsidian';
import { styleOf, LINE_STYLES } from '../core/canvas-styles.ts';
import { crossings, gather, isPortal, line, picture, type DrawnCard, type Line, type Picture, type PortalData, type PortalEdge, type Rect } from '../core/canvas-portal.ts';
import { frontmatterOf } from '../core/meta.ts';
import { barButton, styleCard, styleLine } from './look.ts';
import { isEdge, type Canvas, type CanvasHook, type Data, type Node, type Part } from './hook.ts';

const FRAME = 'ctools-portal-frame', FAR = 'ctools-far', SVG = 'http://www.w3.org/2000/svg';
const PICTURE = /^(png|jpe?g|gif|webp|avif|bmp|svg)$/iu;
/** Milliseconds a frame may take for text. */
const BUDGET = 8;

export class Portals extends Component implements Part {
  readonly plugin: Plugin;
  private readonly hook: CanvasHook;
  private readonly layers = new Map<Node, Layer>();
  constructor(plugin: Plugin, hook: CanvasHook) { super(); this.plugin = plugin; this.hook = hook; }

  onload(): void {
    const { vault } = this.plugin.app;
    const changed = (f: unknown) => { if (f instanceof TFile) for (const l of this.layers.values()) l.touched(f.path); };
    this.hook.add(this);
    this.registerEvent(vault.on('modify', changed));
    this.registerEvent(vault.on('delete', changed));
    this.registerEvent(vault.on('create', changed));
    this.registerEvent(vault.on('rename', () => { for (const l of this.layers.values()) l.soon(); }));
  }
  onunload(): void { this.hook.remove(this); for (const n of [...this.layers.keys()]) this.gone(n); }

  /** The portals inside the portals of this canvas, where they are drawn, for the click that opens them. */
  inner(c: unknown): Data[] {
    return [...this.layers].flatMap(([n, l]) => (n.canvas === c ? l.inner() : []));
  }

  /** The card drawn at a place, and the canvas it is in: where a click there leads. */
  cardAt(c: unknown, at: { x: number; y: number }): { path: string; id: string } | null {
    for (const [n, l] of this.layers) { const card = n.canvas === c && l.at(at.x - n.x, at.y - n.y); if (card) return { path: card.from, id: card.node.id }; }
    return null;
  }

  drawn(n: Node): void {
    const d = n.getData();
    let l = this.layers.get(n);
    if (!isPortal(d)) { if (l) this.gone(n); }
    else {
      if (!l) { l = new Layer(this.plugin, n); this.layers.set(n, l); this.addChild(l); }
      n.canvas.wrapperEl.toggleClass(FAR, far(n.canvas));
      l.place(d);
    }
    for (const [m, x] of this.layers) if (m !== n && m.canvas === n.canvas) x.moved(n);
  }
  node(n: Node): void { if (n.initialized) this.drawn(n); }
  shown(n: Node): void { this.layers.get(n)?.follow(); }
  gone(n: Node): void { const l = this.layers.get(n); if (l) { this.layers.delete(n); this.removeChild(l); n.canvas.wrapperEl.removeClass(FAR); } }
  frame(c: Canvas): void {
    c.wrapperEl.toggleClass(FAR, far(c));
    for (const [n, l] of this.layers) if (n.canvas === c) l.wake();
  }

  /** A portal is as large as what it shows, so it has no handles; lines can still be drawn from it. */
  handles(c: Canvas): void { const h = c.nodeInteractionLayer; h?.interactionEl.toggleClass('ctools-no-resize', !!h.target && this.layers.has(h.target)); }

  menu(c: Canvas): void {
    const n = one(c);
    if (!n || c.readonly || !c.menu?.menuEl.childElementCount) return;
    const open = !!n.getData().portal;
    barButton(c.menu.menuEl, open ? 'door-closed' : 'door-open', open ? 'Close the portal' : 'Open as a portal').addEventListener('click', () => this.toggle(c));
  }

  /** Show the canvas behind the selected card here, or go back to its small picture. False when no such card is selected. */
  toggle(c: Canvas, checking = false): boolean {
    const n = one(c);
    if (!n || c.readonly) return false;
    if (checking) return true;
    const { portal, ...d } = n.getData();
    n.setData(portal ? { ...d, portal: false } : { ...d, portal: true });
    c.markMoved?.(n);
    c.requestSave();
    return true;
  }
}

/** Too far away to read: where Obsidian stops drawing the text of its own cards, which its canvas settings can move. */
const far = (c: Canvas): boolean => !c.screenshotting && (c.zoomBreakpoint === undefined ? c.wrapperEl.hasClass('mod-zoomed-out') : c.zoom <= c.zoomBreakpoint);

/** The one selected card, if it shows a canvas. */
function one(c: Canvas): Node | null {
  const [x] = c.selection;
  return c.selection.size === 1 && !isEdge(x) && isPortal({ ...x.getData(), portal: true }) ? x : null;
}

interface Waiting { card: DrawnCard; body: HTMLElement; done(): void }

class Layer extends Component {
  private readonly plugin: Plugin;
  private readonly host: Node;
  private readonly el: HTMLElement;
  private path = '';
  private paths = new Set<string>();
  private shape: Picture | null = null;
  /** What is drawn now, so that nothing is drawn twice. */
  private sign = '';
  /** What is in the cards, once it is drawn to its end: only this is kept when the portal is drawn anew. */
  private bodies = new Map<string, HTMLElement>();
  private waiting = new Map<Element, Waiting>();
  private readonly near = new Set<Element>();
  private eye: IntersectionObserver | null = null;
  private asked = 0;
  private timer = 0;
  private busy = 0;
  private lines: SVGElement | null = null;
  private crossed = new Set<string>();
  /** The titles that canvases have in their properties. */
  private titles = new Map<string, string>();

  constructor(plugin: Plugin, host: Node) {
    super();
    this.plugin = plugin; this.host = host;
    this.el = host.canvas.canvasEl.createDiv({ cls: 'ctools-portal' });
    this.el.detach();
    this.el.addEventListener('click', (e) => this.click(e));
    this.el.addEventListener('auxclick', (e) => { if (e.button === 1) this.click(e); });
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation()); // only links take the pointer here: pressing one drags nothing
    this.el.addEventListener('mouseover', (event) => {
      const a = (event.target as HTMLElement).closest<HTMLElement>('a.internal-link'), linktext = a?.dataset.href;
      if (a && linktext) plugin.app.workspace.trigger('hover-link', { event, source: 'preview', hoverParent: this, targetEl: a, linktext, sourcePath: this.from(a) });
    });
  }
  onunload(): void {
    window.clearTimeout(this.timer);
    this.asked++;
    this.eye?.disconnect();
    this.lines?.remove();
    this.el.remove();
    this.host.nodeEl.removeClass(FRAME);
  }

  /** Where the card is, and whether it still shows the same canvas. */
  place(d: Data): void {
    if (d.file !== this.path) { this.path = d.file!; this.paths = new Set([this.path]); void this.look(); }
    this.fit();
    this.follow();
    this.cross(d);
  }
  /** On the page exactly while its card is, right behind it and at its depth. */
  follow(): void {
    const { nodeEl, x, y, width, height, zIndex, renderedZIndex } = this.host;
    if (!this.shape || !nodeEl.parentNode) { this.el.detach(); this.lines?.remove(); return; }
    this.el.setCssStyles({ transform: `translate(${x}px, ${y}px)`, width: `${width}px`, height: `${height}px`, zIndex: String(renderedZIndex ?? zIndex) });
    if (nodeEl.nextSibling !== this.el) nodeEl.after(this.el);
    if (this.lines && !this.lines.parentNode) this.host.canvas.edgeContainerEl?.appendChild(this.lines);
  }
  /** The size of what it shows. The card on screen changes; the file only with the next change by hand. */
  private fit(): void {
    const s = this.shape, n = this.host;
    if (!s) return;
    const width = Math.round(s.width), height = Math.round(s.height);
    if (n.width !== width || n.height !== height) n.resize({ width, height });
  }

  touched(path: string): void { if (this.paths.has(path)) this.soon(); }
  soon(): void { window.clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.look(), 150); }

  private async look(): Promise<void> {
    const ask = ++this.asked, { vault } = this.plugin.app, stamps: string[] = [];
    this.paths = new Set([this.path]);
    const all = await gather(this.path, async (p): Promise<PortalData | null> => {
      this.paths.add(p);
      const f = vault.getFileByPath(p);
      if (!f) return null;
      try { const text = await vault.cachedRead(f); stamps.push(`${p}:${f.stat.mtime}:${text.length}`); return text.trim() ? (JSON.parse(text) as PortalData) : {}; } catch { return null; }
    });
    if (ask !== this.asked) return; // a newer one is on its way
    const shape = picture(this.path, all), sign = stamps.join('\n');
    if (shape && sign === this.sign) return;
    this.sign = sign;
    this.titles = new Map([...all].flatMap(([p, d]) => { const t = frontmatterOf(d as Record<string, unknown>).title; return typeof t === 'string' ? [[p, t] as const] : []; }));
    this.shape = shape;
    this.host.nodeEl.toggleClass(FRAME, !!shape); // a canvas that is missing or broken stays the card Obsidian draws
    if (shape) this.draw(shape); else this.el.empty();
    this.fit();
    this.follow();
    this.cross(this.host.getData());
  }

  private draw(p: Picture): void {
    const kept = this.bodies;
    this.bodies = new Map();
    this.waiting.clear(); this.near.clear();
    this.eye?.disconnect();
    const Eye = (this.host.canvas.canvasEl.win as unknown as { IntersectionObserver: typeof IntersectionObserver }).IntersectionObserver;
    this.eye = new Eye((seen) => { for (const s of seen) if (s.isIntersecting) this.near.add(s.target); else this.near.delete(s.target); this.wake(); }, { rootMargin: '200px' });
    this.el.empty();
    for (const c of p.cards) this.card(c, kept);
    // Groups lie under the lines and cards over them; what is in a portal lies over what is around it.
    const layers = new Map<number, SVGElement>();
    for (const l of p.lines) {
      let into = layers.get(l.depth);
      if (!into) { into = svg('svg', this.el, 'canvas-edges'); into.style.zIndex = String(3 * l.depth + 1); layers.set(l.depth, into); }
      this.line(into, into, l, l.edge);
    }
    this.name(p);
    this.wake();
  }

  /** Its name across the whole of it, for when the canvas is too far away to read any card. One that holds portals shows theirs, and its own above them. */
  private name(p: Picture): void {
    const open = p.cards.filter((c) => c.open), put = (r: Rect, path: string, top: boolean) => {
      const text = this.titles.get(path) || title(path), longest = Math.max(...text.split(/[\s-]+/u).map((w) => w.length), 6);
      const el = this.el.createDiv({ cls: `ctools-portal-name${top ? ' is-above' : ''}` });
      el.setCssStyles({ transform: `translate(${r.x}px, ${r.y}px)`, width: `${r.width}px`, height: `${r.height}px` });
      el.setCssProps({ '--ctools-name': `${Math.round(Math.min(r.width / longest / 0.72, r.height / 4, 300))}px` });
      el.createDiv({ text });
    };
    put({ x: 0, y: 0, width: p.width, height: p.height }, this.path, open.length > 0);
    for (const c of open) if (!open.some((o) => o.id.startsWith(`${c.id}/`))) put(c, c.node.file!, false);
  }

  private card(c: DrawnCard, kept: Map<string, HTMLElement>): void {
    const { node: n } = c, group = n.type === 'group';
    const el = this.el.createDiv({ cls: `canvas-node${group ? ' canvas-node-group' : ''}${c.open ? ` ${FRAME}` : ''}` });
    el.setCssStyles({ transform: `translate(${c.x}px, ${c.y}px)`, width: `${c.width}px`, height: `${c.height}px`, zIndex: String(3 * c.depth + (group ? 0 : 2)) });
    el.setCssProps({ '--canvas-node-width': `${c.width}px`, '--canvas-node-height': `${c.height}px` });
    paint(el, n.color);
    styleCard(el, n);
    const box = el.createDiv({ cls: 'canvas-node-container' });
    if (group) { box.createDiv({ cls: 'canvas-node-content' }); if (n.label) el.createDiv({ cls: 'canvas-group-label', text: n.label }); return; }
    if (n.type === 'file') el.createDiv({ cls: 'canvas-node-label', text: title(n.file ?? '') });
    if (c.open) return;
    const key = JSON.stringify([c.id, n.text, n.file, n.subpath, n.url, this.stamp(n.file)]), old = kept.get(key);
    if (old) { box.appendChild(old); this.bodies.set(key, old); return; }
    const body = box.createDiv({ cls: 'canvas-node-content' }), { bodies } = this;
    this.waiting.set(el, { card: c, body, done: () => bodies.set(key, body) });
    this.eye!.observe(el);
  }
  private stamp(file?: string): number { return (file && this.plugin.app.vault.getFileByPath(file)?.stat.mtime) || 0; }

  /** Draw what is near, if the canvas is close enough to be read. */
  wake(): void {
    const { canvas } = this.host;
    if (canvas.screenshotting) { for (const k of [...this.waiting.keys()]) this.fill(k); return; }
    if (this.busy || !this.near.size || !this.el.isConnected || far(canvas)) return;
    this.busy = window.setTimeout(() => {
      this.busy = 0;
      const until = performance.now() + BUDGET;
      for (const k of [...this.near]) { this.near.delete(k); this.fill(k); if (performance.now() > until) break; }
      this.wake();
    }, 0);
  }

  private fill(k: Element): void {
    const w = this.waiting.get(k);
    if (!w) return;
    this.waiting.delete(k);
    this.eye?.unobserve(k);
    void this.content(w).then(w.done, (e) => console.error('Canvas Tools (portal):', e));
  }
  private async content({ card: { node: n, from }, body }: Waiting): Promise<void> {
    const { app } = this.plugin;
    if (n.type === 'link') { body.createEl('a', { cls: 'external-link ctools-portal-url', text: n.url ?? '', href: n.url ?? '', attr: { target: '_blank', rel: 'noopener nofollow' } }); return; }
    if (n.type === 'file') {
      const f = app.vault.getFileByPath(n.file ?? '');
      if (!f || f.extension === 'canvas' || f.extension === 'pdf') { const p = body.createDiv({ cls: 'canvas-node-placeholder' }); setIcon(p.createDiv({ cls: 'canvas-icon-placeholder' }), f ? (f.extension === 'pdf' ? 'file-text' : 'layout-dashboard') : 'alert-triangle'); return; }
      if (PICTURE.test(f.extension)) { body.addClass('media-embed'); body.createEl('img', { attr: { src: app.vault.getResourcePath(f), alt: f.basename } }); return; }
    }
    body.addClass('markdown-embed');
    const note = n.type === 'file';
    const view = body.createDiv({ cls: 'markdown-embed-content' }).createDiv({ cls: `markdown-preview-view markdown-rendered show-indentation-guide${note ? ' ctools-portal-note' : ''}` });
    await this.write(view.createDiv({ cls: 'markdown-preview-sizer markdown-preview-section' }), note ? `![[${n.file}${n.subpath ?? ''}]]` : (n.text ?? ''), from);
  }

  /** Every block stands in a box of its own, as in Obsidian's own cards: themes set their distances by it. */
  private async write(page: HTMLElement, text: string, from: string): Promise<void> {
    const drawn = createDiv();
    await MarkdownRenderer.render(this.plugin.app, text, drawn, from, this);
    page.createDiv({ cls: 'markdown-preview-pusher' });
    for (const x of [...drawn.children]) page.createDiv({ cls: `el-${x.tagName.toLowerCase()}` }).appendChild(x);
  }

  private line(back: SVGElement, ends: SVGElement, l: Line, e: PortalEdge): void {
    const g = svg('g', back), h = svg('g', ends);
    svg('path', g, 'canvas-display-path').setAttribute('d', l.d);
    for (const at of [l.from, l.to]) if (at) {
      const end = svg('g', h);
      end.setAttribute('style', `transform: translate(${at.x}px, ${at.y}px) rotate(${at.turn}deg)`);
      svg('polygon', end, 'canvas-path-end');
    }
    paint(g, e.color); paint(h, e.color);
    styleLine(g, h, styleOf(e, LINE_STYLES[0]), styleOf(e, LINE_STYLES[1]));
    if (!e.label || back.parentElement !== this.el) return;
    const w = this.el.createDiv({ cls: 'canvas-path-label-wrapper' });
    w.setCssStyles({ zIndex: back.style.zIndex, transform: `translate(${l.middle.x}px, ${l.middle.y}px)` });
    paint(w, e.color);
    w.createDiv({ cls: 'canvas-path-label', text: e.label });
  }

  /** Another card moved: a line of ours may hang on it. */
  moved(n: Node): void { if (this.crossed.has(n.id)) this.cross(this.host.getData()); }
  /** Lines between cards of this canvas and cards in the portal, kept in the file by Advanced Canvas. They are drawn; new ones end at the portal itself. */
  private cross(d: Data): void {
    const all = this.shape ? crossings(d) : [], { canvas } = this.host;
    this.crossed = new Set(all.flatMap((c) => [c.from, c.to]).flatMap((x) => ('host' in x ? [x.host] : [])));
    this.lines?.remove(); this.lines = null;
    if (!all.length || !this.host.nodeEl.parentNode) return;
    const at = (x: { host: string } | { inside: string }): Rect | null => {
      if ('host' in x) return canvas.nodes.get(x.host) ?? null;
      const c = this.shape!.cards.find((y) => y.id === x.inside);
      return c ? { x: c.x + this.host.x, y: c.y + this.host.y, width: c.width, height: c.height } : null;
    };
    this.lines = svg('g', canvas.edgeContainerEl ?? this.el, 'ctools-portal-lines');
    for (const { edge, from, to } of all) { const a = at(from), b = at(to); if (a && b) this.line(this.lines, this.lines, line(a, b, edge), edge); }
  }

  /** The uppermost card at a place in the picture. Groups and open portals are only ground. */
  at(x: number, y: number): DrawnCard | null {
    const hit = (this.shape?.cards ?? []).filter((c) => c.node.type !== 'group' && !c.open && x >= c.x && x <= c.x + c.width && y >= c.y && y <= c.y + c.height);
    return hit.sort((a, b) => a.depth - b.depth).pop() ?? null;
  }
  inner(): Data[] {
    return (this.shape?.cards ?? []).filter((c) => c.open || isPortal(c.node)).map((c) => ({ id: `${this.host.id}/${c.id}`, type: 'file', portal: true, file: c.node.file, x: c.x + this.host.x, y: c.y + this.host.y, width: c.width, height: c.height }));
  }

  /** The canvas the card with this link is in. */
  private from(a: Element): string {
    const at = a.closest('.canvas-node'), i = at ? [...this.el.children].indexOf(at) : -1;
    return this.shape?.cards[i]?.from ?? this.path;
  }
  private click(e: MouseEvent): void {
    const a = (e.target as HTMLElement).closest<HTMLElement>('a');
    if (!a) return;
    e.stopPropagation(); // the click is the link's, not the portal's
    const { app } = this.plugin;
    if (a.hasClass('internal-link')) { e.preventDefault(); void app.workspace.openLinkText(a.dataset.href ?? a.getAttribute('href') ?? '', this.from(a), Keymap.isModEvent(e)); }
    else if (a.hasClass('tag')) {
      e.preventDefault();
      (app as unknown as { internalPlugins?: { getEnabledPluginById?(id: string): { openGlobalSearch?(q: string): void } | null } }).internalPlugins?.getEnabledPluginById?.('global-search')?.openGlobalSearch?.(`tag:${a.textContent}`);
    }
  }
}

const title = (path: string): string => path.split('/').pop()!.replace(/\.(md|canvas)$/iu, '');
function svg(tag: string, into: Element, cls = ''): SVGElement {
  const el = into.ownerDocument.createElementNS(SVG, tag);
  if (cls) el.setAttribute('class', cls);
  into.appendChild(el);
  return el;
}
/** A card's colour, one of the six or its own, in the classes Obsidian uses. */
function paint(el: HTMLElement | SVGElement, color?: string): void {
  if (!color) return;
  el.classList.add('is-themed');
  if (/^[1-6]$/u.test(color)) { el.classList.add(`mod-canvas-color-${color}`); return; }
  el.classList.add('mod-canvas-color-custom');
  // Before 1.13 Obsidian's colours of canvases were three numbers, not a colour.
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/iu.exec(color), numbers = /^\s*\d+\s*,/u.test(getComputedStyle(el.ownerDocument.body).getPropertyValue('--canvas-color-1'));
  el.style.setProperty('--canvas-color', hex && numbers ? hex.slice(1).map((x) => parseInt(x, 16)).join(', ') : color);
}
