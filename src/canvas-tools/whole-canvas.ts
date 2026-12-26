/**
 * What the ruler and the eraser share: a button in the header of every canvas, and one safe way to change many cards.
 *
 * A job runs in this order. Cards being edited are closed, so their text is read as it stands, and the auto-resize is
 * given the time it takes after that. The tool works out its
 * changes, which may take seconds. The canvas as it is then is copied to this plugin's backups folder. Then, without a
 * pause in between: the tab must still show the same canvas, and only cards still as they were read are changed.
 *
 * Cards are changed one by one, never through canvas.importData(): Advanced Canvas hooks that call and brings the data it
 * was given in once more a moment later, over anything typed meanwhile. Obsidian saves the canvas itself, from its own
 * data, so keys it does not know (claude_write, metadata) stay.
 */
import { Component, ItemView, Notice, type Plugin, type TFile } from 'obsidian';
import { fitted, newOverlaps, type Box } from '../core/layout.ts';

export interface Renderer {
  previewEl: HTMLElement; text: string; lastText: string | null; parsing: boolean; cancelRender: unknown;
  asyncSections: unknown[]; rendered: unknown; renderExtraMinPx: number; onResize(): void;
}
export interface CanvasNode extends Box {
  text?: string; isEditing?: boolean; isAttached?: boolean; nodeEl: HTMLElement; child?: { previewMode?: { renderer?: Renderer } } | null;
  getData(): NodeData; setText(t: string): void; moveAndResize(b: Omit<Box, 'id'>): void; blur(): void;
  attach(): void; detach(): void; render(): void; mountContent?(): void; updateBreakpoint(close: boolean): void;
}
export interface NodeData extends Box { type?: string; text?: string; file?: string }
export interface Canvas {
  nodes: Map<string, CanvasNode>; readonly?: boolean; zoom: number; zoomBreakpoint: number;
  config?: { minContainerDimension?: number }; lastNodesInViewport?: Set<CanvasNode>;
  getData(): { nodes: NodeData[] }; deselectAll(): void; requestSave(): void; requestPushHistory?: { run?(): void };
}
export type CanvasView = ItemView & { canvas?: Canvas; file?: TFile | null };
/** A change to one card, with the card as it was when the change was worked out. */
export interface Change { read: NodeData; text?: string; height?: number }

/** Advanced Canvas gives the cards it shows through a portal ids that start with this (its PORTAL_ID_PREFIX, 7.0.0). They belong to another file. */
const FROM_PORTAL = 'acportal||';

export const pause = (ms: number): Promise<void> => new Promise((done) => { window.setTimeout(done, ms); });

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The canvas's own text cards: not files, groups, or what a portal shows. */
export const ownCards = (canvas: Canvas): NodeData[] => canvas.getData().nodes.filter((n) => n.type === 'text' && !n.id.startsWith(FROM_PORTAL));

/** A card's first line as you would name it. */
function nameOf(card: NodeData | undefined): string {
  const line = (card?.text ?? card?.file ?? '').split('\n').map((l) => l.replace(/^[\s>]*(\[![^\]]*\][+-]?)?[\s#]*/u, '').replace(/[*=`_]/gu, '').trim()).find(Boolean) ?? 'a card';
  return `“${line.length > 40 ? `${line.slice(0, 39)}…` : line}”`;
}

export abstract class WholeCanvas extends Component {
  protected readonly plugin: Plugin;
  private readonly busy = new WeakSet<CanvasView>();
  private readonly buttons = new Map<CanvasView, HTMLElement>();
  protected abstract readonly icon: string;
  private readonly resizeLeft: () => number;
  /** `resizeLeft`: how long the auto-resize may still be at work, in ms. */
  constructor(plugin: Plugin, resizeLeft: () => number = () => 0) { super(); this.plugin = plugin; this.resizeLeft = resizeLeft; }

  /** The button's name, also shown when the pointer rests on it. */
  protected abstract title(): string;
  /** The changes to make, or a sentence saying why there are none. */
  protected abstract plan(canvas: Canvas, cards: NodeData[]): Promise<Change[] | string>;
  /** What was done, for the notice. */
  protected abstract report(done: Change[]): string;

  onload(): void {
    const { workspace } = this.plugin.app;
    workspace.onLayoutReady(() => this.refresh());
    this.registerEvent(workspace.on('layout-change', () => this.refresh()));
  }

  onunload(): void {
    for (const b of this.buttons.values()) b.remove();
    this.buttons.clear();
  }

  /** A button on every open canvas, named as it is now. */
  refresh(): void {
    const open = new Set(this.plugin.app.workspace.getLeavesOfType('canvas').map((l) => l.view as CanvasView));
    for (const view of this.buttons.keys()) if (!open.has(view)) this.buttons.delete(view);
    for (const view of open) {
      if (typeof view.addAction !== 'function') continue; // a tab not loaded yet
      const b = this.buttons.get(view);
      if (b) b.setAttr('aria-label', this.title());
      else this.buttons.set(view, view.addAction(this.icon, this.title(), () => void this.run(view)));
    }
  }

  /** The command, offered while a canvas is in front. */
  runActive(checking: boolean): boolean {
    const view = this.plugin.app.workspace.getActiveViewOfType(ItemView) as CanvasView | null;
    if (!view || view.getViewType() !== 'canvas') return false;
    if (!checking) void this.run(view);
    return true;
  }

  async run(view: CanvasView): Promise<void> {
    const { canvas, file } = view;
    if (this.busy.has(view)) return;
    if (!canvas || !file || canvas.readonly) { new Notice('This canvas cannot be edited.'); return; }
    this.busy.add(view);
    let copy = '';
    try {
      for (const n of canvas.nodes.values()) if (n.isEditing) n.blur(); // its text reaches the canvas up to 2 s late otherwise
      canvas.deselectAll();
      for (let ms = this.resizeLeft(); ms > 0; ms = this.resizeLeft()) await pause(ms);
      const plan = await this.plan(canvas, ownCards(canvas));
      if (typeof plan === 'string') { new Notice(plan, 8000); return; }
      const written = await this.backup(canvas, file);
      if (view.canvas !== canvas || view.file !== file || canvas.readonly) { new Notice('Another canvas was opened meanwhile, so nothing was changed.', 8000); return; }
      copy = written;
      this.apply(canvas, plan);
    } catch (e) {
      console.error('Canvas Tools:', e);
      const why = (e as Error).message;
      new Notice(copy ? `This stopped partway: ${why}. Undo, or take the canvas as it was from ${copy}` : `Nothing was changed: ${why}`, 20000);
    } finally { this.busy.delete(view); }
  }

  private apply(canvas: Canvas, plan: Change[]): void {
    const boxes = () => canvas.getData().nodes.filter((n) => n.type !== 'group');
    const before = boxes();
    const still = plan.filter(({ read }) => {
      const n = canvas.nodes.get(read.id);
      return !!n && !n.isEditing && n.text === read.text && n.width === read.width && n.height === read.height;
    });
    const missed = plan.length - still.length;
    const also = missed ? ` ${count(missed, 'card')} changed meanwhile and ${missed === 1 ? 'was' : 'were'} left.` : '';
    if (!still.length) { new Notice(`Nothing was changed.${also}`, 8000); return; }
    canvas.requestPushHistory?.run?.(); // what was typed just before keeps an undo step of its own
    for (const { read, text, height } of still) {
      const n = canvas.nodes.get(read.id)!;
      if (text !== undefined) n.setText(text);
      if (height !== undefined) { const { x, y, width, height: h } = fitted({ id: n.id, x: n.x, y: n.y, width: n.width, height: n.height }, height); n.moveAndResize({ x, y, width, height: h }); }
    }
    canvas.requestSave();
    canvas.requestPushHistory?.run?.();
    const after = boxes(), over = newOverlaps(before, after);
    const card = (id: string) => nameOf(after.find((n) => n.id === id));
    const shown = over.slice(0, 5).map(([a, b]) => `${card(a)} and ${card(b)}`).join('; ');
    const overlaps = over.length ? ` ${over.length === 1 ? '1 pair of cards now overlaps' : `${over.length} pairs of cards now overlap`}: ${shown}${over.length > 5 ? '; and more' : ''}. No other card was moved.` : '';
    new Notice(`${this.report(still)}${also}${overlaps} Undo takes it all back.`, over.length ? 20000 : 6000);
  }

  /** The canvas as it is on screen, saved or not, written again if it changed while it was being written. */
  private async backup(canvas: Canvas, file: TFile): Promise<string> {
    const { adapter, configDir } = this.plugin.app.vault;
    const dir = `${configDir}/plugins/canvas-tools/backups`;
    if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
    const path = `${dir}/${file.basename}-${new Date().toISOString().replace(/[:.]/g, '-')}.canvas`;
    let written = '';
    for (let i = 0; i < 3; i++) {
      const now = JSON.stringify(canvas.getData(), null, '\t');
      if (now === written) break;
      await adapter.write(path, now);
      written = now;
    }
    return path;
  }
}
