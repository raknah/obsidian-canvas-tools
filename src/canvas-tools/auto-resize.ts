/**
 * Card auto-resize while you type on a canvas. Written fresh, not ported: instead of guessing widths from a table of character
 * widths and a factor per heading level, it measures what is on screen.
 *
 *   Height: the card is fitted to the editor's real content height plus the card's own chrome
 *   (borders and padding, read off the card itself), so there is no fixed "+20".
 *   Width:  each rendered line is measured with the font that line is actually drawn in (a
 *   heading line in its heading font and size), and the card grows to fit the widest one, up to
 *   a maximum. DEFAULT 'grow': a card you made wide by hand is never shrunk.
 *   Afterwards: a theme may draw a card differently from its editor (larger headings, callouts), so
 *   when editing ends the drawn text is measured once more and the card grows if it is cut off.
 *   Neighbours: a card sitting just below (or right of) the resized card, within 20 px and
 *   overlapping it, moves by the same amount, and so on down the chain, so growing a card does
 *   not bury the one under it. Groups, and cards shown through a portal, are never moved.
 *
 * This never writes a file itself. It changes the size of the card you are editing in the open
 * canvas, exactly as dragging its corner would, and Obsidian saves the canvas as it does after a
 * manual resize.
 */
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { debounce, editorInfoField, type Plugin } from 'obsidian';
import { pushPlan, type Box } from '../core/layout.ts';

export interface ResizeSettings {
  /** Fit cards to their text while editing. DEFAULT on (the community plugin was on). */
  enabled: boolean;
  /** 'grow': widen up to maxWidth, never narrow; 'fit': follow the text both ways; 'off': height only. DEFAULT 'grow'. */
  width: 'grow' | 'fit' | 'off';
  /** Widest a card is made automatically, in canvas pixels. DEFAULT 400 (the community plugin's). */
  maxWidth: number;
  /** Move touching cards below and to the right along with the resize. DEFAULT on. */
  pushNeighbours: boolean;
}
export const DEFAULT_RESIZE: Readonly<ResizeSettings> = Object.freeze({ enabled: true, width: 'grow', maxWidth: 400, pushNeighbours: true });

interface NodeData extends Box { type?: string; portal?: unknown }
interface CanvasNode { id: string; x: number; y: number; width: number; height: number; canvas: Canvas; nodeEl?: HTMLElement; resize(s: { width: number; height: number }): void; moveTo(p: { x: number; y: number }): void }
interface Canvas { nodes: Map<string, CanvasNode>; getData(): { nodes?: NodeData[] }; requestSave(): void }

const MIN_WIDTH = 120, FIT = 'ctools-fit';
/** When a closed card is looked at again, in ms. */
const LOOKS = [60, 250, 700];

let quietAt = 0;
const busyFor = (ms: number): void => { quietAt = Math.max(quietAt, Date.now() + ms); };
/** How long, in ms, cards may still be resized after typing. The ruler and the eraser wait for it, so that theirs is the last undo step. */
export const resizeLeft = (): number => Math.max(0, quietAt - Date.now());

export class AutoResize {
  private readonly plugin: Plugin;
  private readonly settings: () => ResizeSettings;
  private measure: CanvasRenderingContext2D | null = null;
  private readonly save = debounce((c: Canvas) => c.requestSave(), 250, true);
  /** Takes back the look that is waiting for the next frame. */
  private stop = (): void => {};
  /** Cards this tool has sized: only these are looked at again when their editor closes. */
  private readonly fitted = new WeakSet<CanvasNode>();
  constructor(plugin: Plugin, settings: () => ResizeSettings) { this.plugin = plugin; this.settings = settings; }

  /**
   * Called once from the plugin's onload. An editor extension cannot be taken back without a reload,
   * so it stays registered and does nothing while the setting is off; the CSS follows applyBodyClass.
   */
  load(): void {
    this.measure = activeDocument.createElement('canvas').getContext('2d');
    this.plugin.app.workspace.onLayoutReady(() => this.applyBodyClass());
    // A pop-out window has a page of its own.
    this.plugin.registerEvent(this.plugin.app.workspace.on('window-open', (w) => { w.doc.body.toggleClass(FIT, this.settings().enabled); }));
    this.plugin.registerEditorExtension(EditorView.updateListener.of((u: ViewUpdate) => {
      if (!u.docChanged && !u.geometryChanged) return;
      if (!this.settings().enabled) return;
      const node = (u.state.field(editorInfoField, false) as unknown as { node?: CanvasNode } | undefined)?.node;
      if (!node?.canvas) return;
      // after the editor has laid the change out, once per frame of its own window
      this.stop();
      const { win } = u.view.dom, frame = win.requestAnimationFrame(() => this.fit(node, u.view));
      this.stop = () => win.cancelAnimationFrame(frame);
    }));
    // An editor that closes: the card now shows its drawn text.
    const closed = (n: CanvasNode) => { if (this.fitted.has(n)) this.settle(n); };
    this.plugin.registerEditorExtension(ViewPlugin.fromClass(class {
      private readonly node: CanvasNode | undefined;
      constructor(view: EditorView) { this.node = (view.state.field(editorInfoField, false) as unknown as { node?: CanvasNode } | undefined)?.node; }
      destroy(): void { if (this.node?.canvas) closed(this.node); }
    }));
  }

  /** Looks a few times, since a card is drawn piece by piece, and only ever grows it. */
  private settle(node: CanvasNode): void {
    busyFor(LOOKS[LOOKS.length - 1] + 50);
    for (const ms of LOOKS) window.setTimeout(() => {
      if (!this.settings().enabled || !node.canvas.nodes.has(node.id)) return;
      const el = node.nodeEl?.querySelector<HTMLElement>('.markdown-preview-view');
      if (!el?.isConnected || !el.clientHeight) return; // being edited again, or not on screen
      const more = el.scrollHeight - el.clientHeight;
      if (more > 1) this.apply(node, node.width, Math.round(node.height + more));
    }, ms);
  }

  /** The tool's CSS (no scrollbar flash while a card grows) applies only while it is on. */
  applyBodyClass(): void { for (const d of this.pages()) d.body.toggleClass(FIT, this.settings().enabled); }

  unload(): void { this.stop(); for (const d of this.pages()) d.body.removeClass(FIT); }

  /** The page of the main window and of every pop-out. */
  private pages(): Set<Document> {
    const pages = new Set<Document>([document]);
    this.plugin.app.workspace.iterateAllLeaves((leaf) => { const d = leaf.view?.containerEl?.ownerDocument; if (d) pages.add(d); });
    return pages;
  }

  private fit(node: CanvasNode, view: EditorView): void {
    const s = this.settings();
    const scroller = view.scrollDOM, content = view.contentDOM;
    if (!scroller.isConnected || !scroller.clientHeight) return;
    // Height: content plus whatever the card adds around its scroller (both in canvas units:
    // the canvas zooms by transform, which leaves clientHeight unscaled).
    const chromeH = node.height - scroller.clientHeight;
    const height = Math.round(view.contentHeight + Math.min(Math.max(chromeH, 0), 120));
    let width = node.width;
    if (s.width !== 'off' && this.measure) {
      const win = content.ownerDocument.defaultView ?? window;
      const cs = win.getComputedStyle(content);
      const avail = content.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      let need = 0;
      content.querySelectorAll<HTMLElement>('.cm-line').forEach((line) => {
        const text = line.textContent ?? '';
        if (!text.trim()) return;
        const st = win.getComputedStyle(line);
        this.measure!.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
        need = Math.max(need, this.measure!.measureText(text).width * 1.03 + parseFloat(st.paddingLeft) + parseFloat(st.paddingRight) + 2);
      });
      if (need > 0 && avail > 0) {
        const fitted = Math.round(node.width + (need - avail));
        const capped = Math.max(MIN_WIDTH, Math.min(s.maxWidth, fitted));
        width = s.width === 'grow' ? Math.max(node.width, capped) : capped;
      }
    }
    this.fitted.add(node);
    this.apply(node, width, height);
  }

  private apply(node: CanvasNode, width: number, height: number): void {
    const dh = height - node.height, dw = width - node.width;
    if (Math.abs(dh) < 1 && Math.abs(dw) < 1) return;
    const canvas = node.canvas;
    if (this.settings().pushNeighbours) {
      // Only the host canvas's own cards move: getData() leaves out what a portal shows, and groups stay put.
      let own: NodeData[] = [];
      try { own = canvas.getData().nodes ?? []; } catch { own = []; }
      const others = own.filter((d) => d.id !== node.id && d.type !== 'group' && !d.portal);
      const plan = pushPlan({ id: node.id, x: node.x, y: node.y, width: node.width, height: node.height }, others, Math.max(dw, 0), dh);
      for (const [id, to] of plan) canvas.nodes.get(id)?.moveTo(to);
    }
    node.resize({ width, height });
    this.save(canvas);
    busyFor(300); // its save waits 250 ms
  }
}
