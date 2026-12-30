/**
 * The one place that listens to Obsidian's canvas. Obsidian publishes no events for a card that is drawn, moved
 * or taken away, so the functions that do it are wrapped once and every tool that wants to know is told. The names are
 * those of Obsidian 1.8.7 to 1.16.2; one that is missing in another version is passed over, and only its tool stands still.
 */
import { Component, type Plugin, type TFile, type WorkspaceLeaf } from 'obsidian';
import { after, owner, safely, wrap } from './patch.ts';

export interface Data { id: string; type?: string; x: number; y: number; width: number; height: number; file?: string; text?: string; label?: string; url?: string; portal?: unknown; styleAttributes?: unknown; interdimensionalEdges?: unknown }
export interface Node {
  id: string; x: number; y: number; width: number; height: number; canvas: Canvas; nodeEl: HTMLElement; zIndex: number; renderedZIndex?: number; initialized?: boolean; isAttached?: boolean;
  getData(): Data; setData(d: Data): void; resize(s: { width: number; height: number }): void; getBBox(): unknown;
}
export interface Edge {
  id: string; canvas: Canvas; from: { node: Node }; to: { node: Node }; path?: unknown; lineGroupEl: SVGElement; lineEndGroupEl: SVGElement;
  getData(): { styleAttributes?: unknown }; setData(d: object): void;
}
export interface Canvas {
  nodes: Map<string, Node>; edges: Map<string, Edge>; selection: Set<Node | Edge>; readonly?: boolean; isDragging?: boolean; zoom: number; zoomBreakpoint?: number; screenshotting?: boolean;
  view: View; canvasEl: HTMLElement; wrapperEl: HTMLElement; edgeContainerEl?: SVGElement; menu?: { menuEl: HTMLElement; render(changed?: boolean): void }; nodeInteractionLayer?: { interactionEl: HTMLElement; target?: Node | null };
  config?: { defaultTextNodeDimensions?: Size; defaultFileNodeDimensions?: Size; minContainerDimension?: number }; data?: Record<string, unknown>;
  getData(): { nodes: Data[] }; requestSave(): void; selectOnly(n: Node): void; zoomToBbox(b: unknown): void; markMoved?(n: Node): void;
}
export interface Size { width: number; height: number }
export type View = { canvas?: Canvas; file?: TFile | null; contentEl: HTMLElement; leaf?: WorkspaceLeaf; getViewType(): string };
export const isEdge = (x: Node | Edge): x is Edge => 'lineGroupEl' in x;

/** What a tool may want to be told. All of it is called on what is there already when the tool is turned on. */
export interface Part {
  canvas?(c: Canvas): void;
  /** A card got its data: made, changed or undone. */
  node?(n: Node): void;
  /** A card was put where it is, or moved in depth. */
  drawn?(n: Node): void;
  /** On the page, or taken off it because it is out of sight. */
  shown?(n: Node, on: boolean): void;
  gone?(n: Node): void;
  edge?(e: Edge): void;
  selected?(c: Canvas): void;
  /** The small bar over what is selected was made anew. */
  menu?(c: Canvas): void;
  /** Resize handles went to another card. */
  handles?(c: Canvas): void;
  made?(c: Canvas, n: Node, o: { save?: boolean }): void;
  frame?(c: Canvas): void;
  /** A link asks for a place on this canvas. */
  goTo?(v: View, subpath: string): void;
}

export class CanvasHook extends Component {
  private readonly parts = new Set<Part>();
  private readonly patched = new WeakSet<object>();
  private readonly undo: (() => void)[] = [];
  private readonly plugin: Plugin;
  constructor(plugin: Plugin) { super(); this.plugin = plugin; }

  onload(): void {
    const { app } = this.plugin, types = (app as unknown as { viewRegistry?: { viewByType?: Record<string, unknown> } }).viewRegistry?.viewByType;
    // A canvas that is opened from now on is known before its first card is.
    this.undo.push(after(types, 'canvas', (_self, _args, view: View) => this.meet(view)));
    for (const c of this.canvases()) this.meet(c.view);
    this.registerEvent(app.workspace.on('layout-change', () => { for (const c of this.canvases()) this.meet(c.view); }));
  }
  onunload(): void { for (const f of this.undo.splice(0).reverse()) f(); this.parts.clear(); }

  /** Every canvas that is open and loaded. */
  canvases(): Canvas[] {
    return this.plugin.app.workspace.getLeavesOfType('canvas').flatMap((l) => { const c = (l.view as unknown as View).canvas; return c?.nodes instanceof Map ? [c] : []; });
  }

  add(part: Part): void {
    this.parts.add(part);
    for (const c of this.canvases()) safely('canvas', () => this.tell(part, c));
  }
  remove(part: Part): void { this.parts.delete(part); }

  private tell(part: Part, c: Canvas): void {
    part.canvas?.(c);
    for (const n of c.nodes.values()) { part.node?.(n); if (n.initialized) part.drawn?.(n); }
    for (const e of c.edges.values()) part.edge?.(e);
    part.selected?.(c);
  }
  private all(what: string, f: (p: Part) => void): void { for (const p of this.parts) safely(what, () => f(p)); }

  private readonly met = new WeakSet<Canvas>();
  private meet(view: View): void {
    const c = view?.canvas;
    if (!c || this.met.has(c)) return;
    this.met.add(c);
    this.patchCanvas(c, view);
    this.all('canvas', (p) => this.tell(p, c));
  }

  /** Once for each kind of object, not for each canvas. */
  private once(o: object | null | undefined, f: (o: object) => (() => void)[]): void {
    if (!o || this.patched.has(o)) return;
    this.patched.add(o);
    this.undo.push(...f(o));
  }

  private patchCanvas(c: Canvas, view: View): void {
    this.once(owner(c, 'addNode'), (proto) => [
      wrap(proto, 'addNode', (before) => ((hook) => function (this: Canvas, n: Node) { safely('card', () => hook.patchNode(n)); return before.call(this, n); })(this) as never),
      wrap(proto, 'addEdge', (before) => ((hook) => function (this: Canvas, e: Edge) { safely('line', () => hook.patchEdge(e)); return before.call(this, e); })(this) as never),
      after(proto, 'updateSelection', (self: Canvas) => this.all('selection', (p) => p.selected?.(self))),
      after(proto, 'virtualize', (self: Canvas) => this.all('frame', (p) => p.frame?.(self))),
      after(proto, 'createTextNode', (self: Canvas, [o]: [{ save?: boolean }], n: Node) => this.all('new card', (p) => p.made?.(self, n, o ?? {}))),
    ]);
    if (c.menu) this.once(owner(c.menu, 'render'), (proto) => [
      after(proto, 'render', (self: { canvas: Canvas }, [changed]: [boolean]) => { if (changed && self.canvas.selection.size) this.all('menu', (p) => p.menu?.(self.canvas)); }),
    ]);
    if (c.nodeInteractionLayer) this.once(owner(c.nodeInteractionLayer, 'setTarget'), (proto) => [
      after(proto, 'setTarget', (self: { canvas: Canvas }) => this.all('handles', (p) => p.handles?.(self.canvas))),
    ]);
    this.once(owner(view, 'setEphemeralState'), (proto) => [
      after(proto, 'setEphemeralState', (self: View, [s]: [{ subpath?: string } | undefined]) => { if (s?.subpath) this.all('link', (p) => p.goTo?.(self, s.subpath!)); }),
    ]);
    for (const n of c.nodes.values()) this.patchNode(n);
    for (const e of c.edges.values()) this.patchEdge(e);
  }

  /** What every kind of card has in common. */
  private patchNode(n: Node): void {
    this.once(owner(n, 'renderZIndex') ?? owner(n, 'moveAndResize'), (proto) => [
      after(proto, 'setData', (self: Node) => this.all('card', (p) => p.node?.(self))),
      after(proto, 'render', (self: Node) => this.all('card drawn', (p) => p.drawn?.(self))),
      after(proto, 'renderZIndex', (self: Node) => { if (self.initialized) this.all('card depth', (p) => p.drawn?.(self)); }),
      after(proto, 'attach', (self: Node) => this.all('card shown', (p) => p.shown?.(self, true))),
      after(proto, 'detach', (self: Node) => this.all('card hidden', (p) => p.shown?.(self, !!self.nodeEl.parentNode))),
      after(proto, 'destroy', (self: Node) => this.all('card gone', (p) => p.gone?.(self))),
    ]);
  }
  private patchEdge(e: Edge): void {
    this.once(owner(e, 'updatePath') ?? owner(e, 'render'), (proto) => [
      after(proto, 'setData', (self: Edge) => this.all('line', (p) => p.edge?.(self))),
      after(proto, 'render', (self: Edge) => this.all('line', (p) => p.edge?.(self))),
    ]);
  }
}
