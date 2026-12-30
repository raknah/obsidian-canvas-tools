/**
 * Portal open.
 * A portal shows another canvas. This makes portal content inert and turns the
 * portal into a link: click it and land in the source canvas, where the edit belongs.
 * Hit-testing goes through canvas.posFromEvt and node rectangles, not the DOM. Not treated as
 * "open": a click that ended a drag, Shift or Alt clicks (selection gestures), and a click on a
 * node of the host canvas sitting over the portal. When portals nest, the smallest one wins.
 * Locking is CSS (styles.css, body.ctools-lock-portals). Links inside portal content still work.
 */
import { Component, Notice, TextFileView, type Plugin } from 'obsidian';
import { FIND } from './find.ts';
import { SHEET } from './properties.ts';

export interface PortalSettings {
  /** The tool as a whole. DEFAULT on (it replaced a plugin you had on). */
  enabled: boolean;
  lockPortalContent: boolean;
  trigger: 'click' | 'dblclick' | 'mod' | 'never';
  newTab: 'never' | 'mod' | 'always';
  cursorHint: boolean;
  dragTolerance: number;
}
export const DEFAULT_PORTAL: Readonly<PortalSettings> = Object.freeze({ enabled: true, lockPortalContent: true, trigger: 'click', newTab: 'mod', cursorHint: true, dragTolerance: 4 });

interface NodeData { id: string; x: number; y: number; width: number; height: number; type?: string; portal?: unknown; file?: string }
interface CanvasNode { getData(): NodeData }
interface Canvas {
  nodes: Map<string, CanvasNode>; wrapperEl?: HTMLElement; view?: { file?: { path: string } };
  posFromEvt?(e: MouseEvent): { x: number; y: number }; getData(): { nodes?: NodeData[] }; getSelectionData(): { nodes?: NodeData[] };
}
type Portal = { d: NodeData };

export class PortalOpen extends Component {
  private down: { x: number; y: number } | null = null;
  private live = false;
  private readonly plugin: Plugin;
  private readonly settings: () => PortalSettings;
  /** Portals that lie inside a portal, where they are drawn. */
  readonly inner: (canvas: unknown) => NodeData[];
  /** The card inside a portal at a place, so that a click on it leads to that very card. */
  readonly cardAt: (canvas: unknown, at: { x: number; y: number }) => { path: string; id: string } | null;
  constructor(plugin: Plugin, settings: () => PortalSettings, drawn?: Pick<PortalOpen, 'inner' | 'cardAt'>) {
    super(); this.plugin = plugin; this.settings = settings;
    this.inner = drawn?.inner ?? (() => []); this.cardAt = drawn?.cardAt ?? (() => null);
  }

  /** Loaded as a child of the plugin while the tool is on; everything registered here goes when it is turned off. */
  onload(): void {
    this.live = true;
    this.plugin.app.workspace.onLayoutReady(() => {
      if (!this.live) return;
      const { workspace } = this.plugin.app;
      this.hook(document);
      workspace.iterateAllLeaves((leaf) => { const d = leaf.view?.containerEl?.ownerDocument; if (d) this.hook(d); });
      this.registerEvent(workspace.on('window-open', (w) => this.hook(w.doc)));
      this.registerEvent(workspace.on('window-close', (w) => { this.docs.delete(w.doc); }));
    });
  }

  /** The windows listened to: the main one and each pop-out, which has a document of its own. */
  private docs = new Set<Document>();
  private hook(doc: Document): void {
    if (this.docs.has(doc)) return;
    this.docs.add(doc);
    this.applyBodyClass();
    this.registerDomEvent(doc, 'mousedown', (e) => { this.down = { x: e.clientX, y: e.clientY }; }, true);
    this.registerDomEvent(doc, 'click', (e) => {
      const t = this.settings().trigger;
      if (t === 'dblclick' || t === 'never' || (t === 'mod' && !(e.metaKey || e.ctrlKey))) return;
      this.maybeOpen(e);
    });
    this.registerDomEvent(doc, 'dblclick', (e) => { if (this.settings().trigger === 'dblclick') this.maybeOpen(e); });
    this.registerDomEvent(doc, 'mousemove', (e) => { if (this.settings().cursorHint && this.settings().trigger !== 'never') this.hint(e); });
  }

  /** The command: open the canvas behind the selected portal. False when there is none (the palette hides it). */
  openSelected(checking: boolean): boolean {
    const canvas = this.currentCanvas();
    const portal = canvas && this.selectedPortal(canvas);
    if (checking || !canvas || !portal) return !!portal;
    void this.open(canvas, portal, false);
    return true;
  }

  /** Lock (or unlock) portal content at once; called again whenever the setting changes. */
  applyBodyClass(): void {
    for (const d of this.docs) {
      d.body.toggleClass('ctools-portals', true);
      d.body.toggleClass('ctools-lock-portals', !!this.settings().lockPortalContent);
    }
  }

  onunload(): void {
    this.live = false;
    for (const d of this.docs) d.body.removeClass('ctools-portals', 'ctools-lock-portals');
    this.docs.clear();
    for (const leaf of this.plugin.app.workspace.getLeavesOfType('canvas')) (leaf.view as unknown as { canvas?: Canvas }).canvas?.wrapperEl?.removeClass('ctools-over-portal');
  }

  private currentCanvas(): Canvas | null {
    const v = this.plugin.app.workspace.getActiveViewOfType(TextFileView);
    return v && v.getViewType() === 'canvas' ? (v as unknown as { canvas?: Canvas }).canvas ?? null : null;
  }

  /** The canvas whose view contains this event, so clicks resolve in split panes and popout windows too. */
  private canvasFromEvent(e: MouseEvent): Canvas | null {
    if ((e.target as Element | null)?.closest?.(`.${SHEET}, .${FIND}, .ctools-keylist, .canvas-menu`)) return null; // these lie over the canvas, not in it
    for (const leaf of this.plugin.app.workspace.getLeavesOfType('canvas')) {
      const el = leaf.view?.containerEl;
      // No instanceof: a pop-out window has a Node class of its own.
      if (el?.contains(e.target as Node | null)) return (leaf.view as unknown as { canvas?: Canvas }).canvas ?? null;
    }
    return null;
  }

  private portals(c: Canvas): Portal[] { return [...[...c.nodes.values()].map((n) => n.getData()), ...this.inner(c)].filter((d) => d?.portal && d.file).map((d) => ({ d })); }
  private selectedPortal(c: Canvas): Portal | null {
    const ids = new Set((c.getSelectionData().nodes ?? []).map((d) => d.id));
    return this.portals(c).find((o) => ids.has(o.d.id)) ?? null;
  }
  /** The smallest portal containing the point, so a nested portal wins over its parent. */
  private portalAt(c: Canvas, pos: { x: number; y: number }): Portal | null {
    const hits = this.portals(c).filter((o) => pos.x >= o.d.x && pos.x <= o.d.x + o.d.width && pos.y >= o.d.y && pos.y <= o.d.y + o.d.height);
    hits.sort((a, b) => a.d.width * a.d.height - b.d.width * b.d.height);
    return hits[0] ?? null;
  }
  /** canvas.getData() holds only the host canvas's own nodes (Advanced Canvas strips portal ones), so a hit there must edit, not navigate. */
  private hostNodeAt(c: Canvas, pos: { x: number; y: number }, exceptId: string): NodeData | null {
    let nodes: NodeData[] = [];
    try { nodes = c.getData().nodes ?? []; } catch { return null; }
    const hits = nodes.filter((d) => d.id !== exceptId && !d.portal && d.type !== 'group' && pos.x >= d.x && pos.x <= d.x + d.width && pos.y >= d.y && pos.y <= d.y + d.height);
    hits.sort((a, b) => a.width * a.height - b.width * b.height);
    return hits[0] ?? null;
  }
  private posOf(c: Canvas, e: MouseEvent): { x: number; y: number } | null {
    try { return c.posFromEvt ? c.posFromEvt(e) : null; } catch { return null; }
  }

  private hint(e: MouseEvent): void {
    const c = this.canvasFromEvent(e);
    if (!c?.wrapperEl) return;
    const pos = this.posOf(c, e);
    const portal = pos && this.portalAt(c, pos);
    c.wrapperEl.toggleClass('ctools-over-portal', !!(pos && portal && !this.hostNodeAt(c, pos, portal.d.id)));
  }

  private maybeOpen(e: MouseEvent): void {
    if (e.shiftKey || e.altKey) return; // selection gestures stay Obsidian's
    if (this.down && Math.abs(e.clientX - this.down.x) + Math.abs(e.clientY - this.down.y) > this.settings().dragTolerance) return; // a drag, not a click
    const c = this.canvasFromEvent(e);
    const pos = c && this.posOf(c, e);
    const portal = c && pos && this.portalAt(c, pos);
    if (!c || !pos || !portal || this.hostNodeAt(c, pos, portal.d.id)) return;
    e.preventDefault();
    e.stopPropagation();
    const card = this.cardAt(c, pos), id = card && card.path === portal.d.file ? card.id : '';
    void this.open(c, portal, e.metaKey || e.ctrlKey, id);
  }

  private async open(c: Canvas, portal: Portal, mod: boolean, card = ''): Promise<void> {
    const path = portal.d.file!;
    const from = c.view?.file?.path ?? '';
    const s = this.settings();
    const newTab = s.newTab === 'always' || (s.newTab === 'mod' && mod);
    if (!this.plugin.app.metadataCache.getFirstLinkpathDest(path, from)) { new Notice(`That portal points at "${path}", which is not in the vault.`, 8000); return; }
    try { await this.plugin.app.workspace.openLinkText(card ? `${path}#${card}` : path, from, newTab); }
    catch (err) { console.error('[portal open]', err); new Notice(`Could not open ${path}: ${(err as Error).message}`, 8000); }
  }
}
