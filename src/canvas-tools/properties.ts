/**
 * Canvas properties: a canvas's frontmatter on the canvas itself, read only. A small button sits in the
 * top left corner of every canvas; pressing it unfolds the sheet out of the button, pressing it again
 * folds it back, so the pointer never has to move. Values are drawn as what they are: tags search,
 * links open and preview, dates are in the reader's own format, long lists are cut with a button for
 * the rest.
 *
 * The sheet stands beside the canvas's own wrapper, not in it, so scrolling, clicking or typing in it
 * never moves, zooms or edits the canvas. This tool reads the file through the vault and writes nothing
 * but its own settings.
 */
import { Component, Keymap, Platform, setIcon, setTooltip, type Plugin, type TFile, type WorkspaceLeaf } from 'obsidian';
import { hiddenKeys, readProperties, type CanvasProperties, type PropertyItem, type PropertyRow } from '../core/properties.ts';

export interface PropertiesSettings {
  /** The tool as a whole. DEFAULT on. */
  enabled: boolean;
  /** When a canvas opens: as last left on any canvas, or always one way. DEFAULT 'last'. */
  start: 'last' | 'hidden' | 'shown';
  /** Also list properties without a value. DEFAULT off. */
  showEmpty: boolean;
  /** Names of properties never listed, comma-separated. DEFAULT none. */
  hidden: string;
  /** Whether the sheet was last left open (for 'last'). */
  open: boolean;
}
export const DEFAULT_PROPERTIES: Readonly<PropertiesSettings> = Object.freeze({ enabled: true, start: 'last', showEmpty: false, hidden: '', open: false });
/** The sheet's class: portal open leaves clicks inside it alone. */
export const SHEET = 'ctools-props';
/** Where Page preview lists this tool's links. */
export const HOVER_SOURCE = 'canvas-tools-properties';

/** Values of one property shown before the rest go behind a button. */
const FIRST = 6;

interface CanvasView { contentEl: HTMLElement; file: TFile | null; canvas?: unknown; getViewType(): string }
interface Sheet {
  view: CanvasView; el: HTMLElement; button: HTMLButtonElement; title: HTMLElement; body: HTMLElement;
  open: boolean; path: string | null;
  /** What is drawn now, so a save that changed no property redraws nothing. */
  drawn: string; expanded: Set<string>;
}

export class CanvasPropertiesTool extends Component {
  private sheets = new Map<CanvasView, Sheet>();
  private live = false;
  private readonly plugin: Plugin;
  private readonly settings: () => PropertiesSettings;
  private readonly remember: (open: boolean) => Promise<void>;
  constructor(plugin: Plugin, settings: () => PropertiesSettings, remember: (open: boolean) => Promise<void>) {
    super(); this.plugin = plugin; this.settings = settings; this.remember = remember;
  }

  /** Loaded as a child of the plugin while the tool is on. */
  onload(): void {
    this.live = true;
    const { workspace, vault, metadataCache } = this.plugin.app;
    workspace.onLayoutReady(() => {
      if (!this.live) return;
      const track = () => this.track();
      this.registerEvent(workspace.on('layout-change', track));
      this.registerEvent(workspace.on('active-leaf-change', track));
      this.registerEvent(workspace.on('file-open', track));
      this.registerEvent(vault.on('modify', (f) => { for (const s of this.sheets.values()) if (s.view.file === f) void this.draw(s); }));
      this.registerEvent(vault.on('rename', track));
      // A link's target can appear or go while the sheet is open.
      this.registerEvent(metadataCache.on('resolved', () => { for (const s of this.sheets.values()) if (s.open) this.markLinks(s); }));
      track();
    });
  }

  onunload(): void {
    this.live = false;
    for (const s of this.sheets.values()) s.el.remove();
    this.sheets.clear();
  }

  /** Settings changed: draw every open sheet again. */
  refresh(): void { for (const s of this.sheets.values()) { s.drawn = ''; void this.draw(s); } }

  /** The command: show or hide the active canvas's properties. False when no canvas is active. */
  toggleActive(checking: boolean): boolean {
    const view = this.plugin.app.workspace.getMostRecentLeaf()?.view as unknown as CanvasView | undefined;
    const sheet = view && this.sheets.get(view);
    if (sheet && !checking) this.toggle(sheet);
    return !!sheet;
  }

  /** Give every open canvas its button, follow a view to its new file, and forget views that are gone. */
  private track(): void {
    if (!this.live) return;
    const views = new Set<CanvasView>();
    this.plugin.app.workspace.getLeavesOfType('canvas').forEach((leaf: WorkspaceLeaf) => {
      const view = leaf.view as unknown as CanvasView;
      if (view?.canvas && view.contentEl) views.add(view); // a background tab not loaded yet has no canvas
    });
    for (const [view, s] of this.sheets) if (!views.has(view)) { s.el.remove(); this.sheets.delete(view); }
    for (const view of views) {
      let s = this.sheets.get(view);
      if (!s) { s = this.make(view); this.sheets.set(view, s); }
      if (s.el.parentElement !== view.contentEl) view.contentEl.appendChild(s.el);
      const path = view.file?.path ?? null;
      if (path === s.path) continue;
      s.path = path;
      s.expanded.clear();
      s.drawn = '';
      const { start, open } = this.settings();
      this.setOpen(s, start === 'last' ? open : start === 'shown');
    }
  }

  private make(view: CanvasView): Sheet {
    // A phone draws Obsidian's groups of buttons itself and hides them on the page, so there the sheet is not one of them.
    const el = view.contentEl.createDiv({ cls: Platform.isPhone ? SHEET : `${SHEET} canvas-control-group mod-raised` });
    const head = el.createDiv({ cls: 'ctools-props-head' });
    const button = head.createEl('button', { cls: 'clickable-icon ctools-props-button' });
    setIcon(button, 'list');
    const title = head.createDiv({ cls: 'ctools-props-title' });
    const body = el.createDiv({ cls: 'ctools-props-body' });
    const s: Sheet = { view, el, button, title, body, open: false, path: null, drawn: '', expanded: new Set() };
    // Keep the focus where it was: with the button focused, the space bar would press it instead of moving the canvas.
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', () => this.toggle(s));
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !s.open) return;
      e.stopPropagation();
      this.toggle(s);
      button.focus();
    });
    return s;
  }

  private toggle(s: Sheet): void {
    this.setOpen(s, !s.open);
    s.el.toggleClass('is-unfolding', s.open); // only a press animates; a canvas that opens with its sheet just has it
    if (this.settings().open !== s.open) void this.remember(s.open);
  }

  private setOpen(s: Sheet, open: boolean): void {
    s.open = open;
    s.el.toggleClass('is-open', open);
    if (!open) s.el.removeClass('is-unfolding');
    s.button.setAttribute('aria-expanded', String(open));
    setTooltip(s.button, open ? 'Hide properties' : 'Show properties', { placement: open ? 'top' : 'right' });
    void this.draw(s);
  }

  /** Read the file and draw its properties, if the sheet is open and they changed. */
  private async draw(s: Sheet): Promise<void> {
    const file = s.view.file;
    if (!s.open || !file) return;
    const { showEmpty, hidden } = this.settings();
    let p: CanvasProperties;
    try { p = readProperties(await this.plugin.app.vault.cachedRead(file), { showEmpty, hidden: hiddenKeys(hidden) }); }
    catch (e) { console.error('[canvas properties]', e); p = { state: 'unreadable', title: null, rows: [] }; }
    if (!this.live || s.view.file !== file || !s.open) return; // moved on while reading
    const now = JSON.stringify([file.path, p]);
    if (now === s.drawn) return;
    s.drawn = now;
    s.title.setText(p.title ?? file.basename);
    s.body.empty();
    if (p.state !== 'ok') { s.body.createDiv({ cls: 'ctools-props-none', text: message(p) }); return; }
    const list = s.body.createEl('dl', { cls: 'ctools-props-list' });
    for (const row of p.rows) this.row(s, list, row, file.path);
    this.markLinks(s);
  }

  private row(s: Sheet, list: HTMLElement, row: PropertyRow, from: string): void {
    list.createEl('dt', { text: row.key });
    const dd = list.createEl('dd');
    const fill = () => {
      dd.empty();
      // One left over is shown rather than hidden behind a button of its own size.
      const all = s.expanded.has(row.key) || row.items.length <= FIRST + 1;
      for (const item of all ? row.items : row.items.slice(0, FIRST)) this.item(dd, item, from);
      if (all) return;
      const more = dd.createEl('button', { cls: 'ctools-props-more', text: `${row.items.length - FIRST} more`, attr: { 'aria-label': `Show all ${row.items.length} values of ${row.key}` } });
      more.addEventListener('click', () => {
        s.expanded.add(row.key);
        fill();
        this.markLinks(s);
        (dd.children[FIRST] as HTMLElement | undefined)?.focus();
      });
    };
    fill();
    if (!row.items.length) dd.createSpan({ cls: 'ctools-props-blank', text: 'Empty' });
  }

  private item(el: HTMLElement, item: PropertyItem, from: string): void {
    const app = this.plugin.app;
    switch (item.kind) {
      case 'link': {
        const a = el.createEl('a', { cls: 'internal-link', text: item.text, href: item.target, attr: { 'data-href': item.target } });
        const open = (e: MouseEvent) => { e.preventDefault(); void app.workspace.openLinkText(item.target, from, Keymap.isModEvent(e)); };
        a.addEventListener('click', open);
        a.addEventListener('auxclick', (e) => { if (e.button === 1) open(e); });
        a.addEventListener('mouseover', (event) => app.workspace.trigger('hover-link', { event, source: HOVER_SOURCE, hoverParent: this, targetEl: a, linktext: item.target, sourcePath: from }));
        return;
      }
      case 'tag': {
        const a = el.createEl('a', { cls: 'tag', text: item.text, href: `#${item.text}` });
        a.addEventListener('click', (e) => { e.preventDefault(); this.search(`tag:#${item.text}`); });
        return;
      }
      case 'url': el.createEl('a', { cls: 'external-link', text: item.text, href: item.target, attr: { target: '_blank', rel: 'noopener nofollow' } }); return;
      case 'date': el.createSpan({ text: showDate(item.text, item.time), attr: { title: item.text } }); return;
      case 'check': el.createSpan({ text: item.on ? 'Yes' : 'No' }); return;
      default: el.createSpan({ text: item.text });
    }
  }

  private search(query: string): void {
    const ip = (this.plugin.app as unknown as { internalPlugins?: { getEnabledPluginById?(id: string): { openGlobalSearch?(q: string): void } | null } }).internalPlugins;
    ip?.getEnabledPluginById?.('global-search')?.openGlobalSearch?.(query);
  }

  /** Links to files that do not exist look the way the theme draws them in notes. */
  private markLinks(s: Sheet): void {
    const from = s.path ?? '';
    s.body.querySelectorAll<HTMLElement>('a.internal-link').forEach((a) => {
      const path = (a.dataset.href ?? '').split('#')[0];
      a.toggleClass('is-unresolved', !!path && !this.plugin.app.metadataCache.getFirstLinkpathDest(path, from));
    });
  }
}

function message(p: CanvasProperties): string {
  if (p.state === 'unreadable') return 'This canvas file could not be read.';
  if (p.state === 'none') return 'This canvas has no properties.';
  return p.title ? 'No other properties to show.' : 'No properties to show.';
}

/** A date in the reader's own format. A day alone is that day everywhere, not midnight in Greenwich. */
function showDate(text: string, time: boolean): string {
  const d = new Date(time ? text.replace(' ', 'T') : `${text}T00:00`);
  if (Number.isNaN(d.getTime())) return text;
  return new Intl.DateTimeFormat(undefined, time ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(d);
}
