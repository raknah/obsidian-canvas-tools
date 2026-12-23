/**
 * Canvas scroll mode, toggled from the status bar.
 *   mouse    -> Obsidian's canvas option "zoom": the wheel zooms, middle-button drag pans.
 *   trackpad -> option "pan": two-finger scroll pans, pinch zooms.
 * It only flips Obsidian's own "Default wheel behavior" canvas setting, so that setting and this
 * toggle are the same thing. Also guards one Obsidian quirk in mouse mode: a wheel event whose
 * |wheelDeltaY| is exactly 240 (two coalesced notches) is read as "inverted" and pans instead of
 * zooming; that single event is routed to the zoom branch. Nothing else is touched.
 */
import { Component, Notice, type Plugin } from 'obsidian';

type Mode = 'mouse' | 'trackpad';
const MODES: Record<Mode, { option: 'zoom' | 'pan'; label: string; hint: string }> = {
  mouse: { option: 'zoom', label: 'Mouse', hint: 'wheel zooms, middle-click drag pans' },
  trackpad: { option: 'pan', label: 'Trackpad', hint: 'two-finger scroll pans, pinch zooms' },
};

interface CanvasOptions { defaultWheelBehavior?: string }
interface CoreCanvas { instance?: { options?: CanvasOptions; plugin?: { saveData(d: unknown): Promise<void> } }; saveData?(d: unknown): Promise<void> }
interface CanvasLike { wrapperEl?: HTMLElement; isHoldingSpace?: boolean }

export interface ScrollSettings {
  /** The tool as a whole. DEFAULT on (it replaced a plugin you had on). */
  enabled: boolean;
  /** "Scroll: Mouse / Trackpad" in the status bar while a canvas is active. DEFAULT on. */
  statusBar: boolean;
  /** Mouse mode only: a two-notch wheel event (|wheelDeltaY| 240) zooms instead of panning. DEFAULT on. */
  wheelFix: boolean;
}
export const DEFAULT_SCROLL: Readonly<ScrollSettings> = Object.freeze({ enabled: true, statusBar: true, wheelFix: true });
export type ScrollModeName = Mode;
export const SCROLL_MODES = MODES;

export class ScrollMode extends Component {
  private statusEl: HTMLElement | null = null;
  private pending: { canvas: CanvasLike; space: boolean | undefined } | null = null;
  private hooked = new WeakSet<Window>();
  private live = false;
  private readonly plugin: Plugin;
  private readonly settings: () => ScrollSettings;
  constructor(plugin: Plugin, settings: () => ScrollSettings) { super(); this.plugin = plugin; this.settings = settings; }

  /** Loaded as a child of the plugin while the tool is on: status bar item and wheel hooks once the layout is ready. */
  onload(): void {
    this.live = true;
    const p = this.plugin;
    p.app.workspace.onLayoutReady(() => {
      if (!this.live) return;
      this.statusEl = p.addStatusBarItem();
      this.statusEl.addClass('mod-clickable');
      this.register(() => { this.statusEl?.remove(); this.statusEl = null; });
      this.registerDomEvent(this.statusEl, 'click', () => void this.toggle());
      const refresh = () => this.render();
      this.registerEvent(p.app.workspace.on('active-leaf-change', refresh));
      this.registerEvent(p.app.workspace.on('layout-change', refresh));
      // Keeps the label honest if the setting is changed in Settings > Canvas instead.
      this.registerInterval(window.setInterval(refresh, 1500));
      this.hook(window);
      p.app.workspace.iterateAllLeaves((leaf) => { const w = leaf.view?.containerEl?.ownerDocument?.defaultView; if (w) this.hook(w); });
      this.registerEvent(p.app.workspace.on('window-open', (_w: unknown, win: Window) => this.hook(win)));
      refresh();
    });
  }

  onunload(): void { this.live = false; this.restore(); this.hooked = new WeakSet(); }

  /** Redraw the status bar item now (after a settings change). */
  refresh(): void { this.render(); }

  private core(): CoreCanvas | null {
    const ip = (this.plugin.app as unknown as { internalPlugins?: { getPluginById?(id: string): CoreCanvas | null } }).internalPlugins;
    return ip?.getPluginById?.('canvas') ?? null;
  }
  private options(): CanvasOptions | null { return this.core()?.instance?.options ?? null; }
  /** The current mode, read from Obsidian's own canvas setting; null when the Canvas core plugin is off. */
  current(): Mode | null { return this.options() ? this.mode() : null; }
  private mode(): Mode { return this.options()?.defaultWheelBehavior === 'zoom' ? 'mouse' : 'trackpad'; }

  async toggle(): Promise<void> { await this.set(this.mode() === 'mouse' ? 'trackpad' : 'mouse'); }

  async set(next: Mode): Promise<void> {
    if (next === this.mode()) { this.render(); return; }
    try {
      const core = this.core(), opts = this.options();
      if (!core || !opts) throw new Error('the Canvas core plugin is not enabled');
      opts.defaultWheelBehavior = MODES[next].option;
      const saver = core.instance?.plugin?.saveData ? core.instance.plugin : core;
      await saver.saveData?.(opts);
    } catch (err) {
      console.error('[canvas scroll mode]', err);
      new Notice(`Canvas scroll mode: could not change (${(err as Error).message})`);
      return;
    }
    this.render();
    new Notice(`Canvas scroll: ${MODES[next].label} · ${MODES[next].hint}`);
  }

  private activeIsCanvas(): boolean {
    const ws = this.plugin.app.workspace;
    const leaf = ws.getMostRecentLeaf?.() ?? null; // stays on the canvas while a sidebar has focus
    return leaf?.view?.getViewType?.() === 'canvas';
  }

  private render(): void {
    const el = this.statusEl;
    if (!el) return;
    const show = this.settings().statusBar && this.activeIsCanvas();
    el.toggle(show);
    if (!show) return;
    const m = this.mode();
    const text = `Scroll: ${MODES[m].label}`;
    if (el.textContent !== text) el.setText(text);
    el.setAttribute('aria-label', `${MODES[m].hint}. Click to switch to ${MODES[m === 'mouse' ? 'trackpad' : 'mouse'].label}.`);
  }

  // ---- the |wheelDeltaY| == 240 guard (mouse mode only) ----
  private hook(win: Window): void {
    if (!win || this.hooked.has(win)) return;
    this.hooked.add(win);
    this.registerDomEvent(win, 'wheel', (e) => this.before(e), { capture: true, passive: true });
    this.registerDomEvent(win, 'wheel', () => this.restore(), { passive: true });
  }

  private before(e: WheelEvent): void {
    try {
      this.restore();
      if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const w = e as WheelEvent & { wheelDeltaY?: number; wheelDeltaX?: number };
      if (Math.abs(w.wheelDeltaY ?? 0) !== 240 || w.wheelDeltaX !== 0) return;
      if (!this.settings().wheelFix || this.options()?.defaultWheelBehavior !== 'zoom') return;
      const t = e.target as Element | null;
      const wrapper = t?.closest ? t.closest('.canvas-wrapper') : null; // duck-typed: popout windows have their own Element class
      if (!wrapper) return;
      for (const leaf of this.plugin.app.workspace.getLeavesOfType('canvas')) {
        const canvas = (leaf.view as unknown as { canvas?: CanvasLike }).canvas;
        if (canvas && canvas.wrapperEl === wrapper) {
          this.pending = { canvas, space: canvas.isHoldingSpace };
          canvas.isHoldingSpace = true; // zoom mode + "space held" => the zoom branch
          window.setTimeout(() => this.restore(), 0); // safety net if no bubble-phase event arrives
          return;
        }
      }
    } catch (err) { console.error('[canvas scroll mode]', err); }
  }

  private restore(): void {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    p.canvas.isHoldingSpace = p.space;
  }
}
