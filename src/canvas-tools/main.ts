/**
 * Canvas Tools: what Obsidian's canvas lacks, each tool with its own switch that
 * works without a reload. Since 2026-12-30 it also does what Advanced Canvas was used for: looks of cards and lines,
 * portals, properties of canvases, find. While that plugin is on, those parts stand aside, so nothing is done
 * twice; the files are the same for both. This plugin keeps no study data; it never reads or writes the SRS log.
 *
 * Settings live in this plugin's data.json. On first start, if there is none, the portal and
 * card-fitting settings are copied (read only) from the SRS plugin's data.json, where they lived
 * before the split, so nothing you set is lost. The SRS plugin's file is never changed, nor is Advanced Canvas's.
 */
import { Notice, Platform, Plugin } from 'obsidian';
import { AutoResize, DEFAULT_RESIZE, resizeLeft, type ResizeSettings } from './auto-resize.ts';
import { DEFAULT_ERASER, Eraser, type EraserSettings } from './eraser.ts';
import { DEFAULT_FIND, Find, links, type FindSettings } from './find.ts';
import { CanvasHook, type Data } from './hook.ts';
import { DEFAULT_INDEX, IndexCanvases, type IndexSettings } from './index-canvases.ts';
import { DEFAULT_LOOK, Look, type LookSettings } from './look.ts';
import { DEFAULT_NEW_CARDS, NewCards, type NewCardSettings } from './new-cards.ts';
import { after } from './patch.ts';
import { DEFAULT_PORTAL, PortalOpen, type PortalSettings } from './portal-open.ts';
import { Portals } from './portals.ts';
import { CanvasPropertiesTool, DEFAULT_PROPERTIES, HOVER_SOURCE, type PropertiesSettings } from './properties.ts';
import { DEFAULT_RULER, Ruler, type RulerSettings } from './ruler.ts';
import { DEFAULT_SCROLL, ScrollMode, type ScrollSettings } from './scroll-mode.ts';
import { ToolsSettingTab } from './settings.ts';
import { Shortcuts } from './shortcuts.ts';
import { fromAdvanced } from '../core/canvas-import.ts';
import { CARD_STYLES, styleOf } from '../core/canvas-styles.ts';
import { patternsOf, type Pattern } from '../core/eraser.ts';

export interface ToolsData {
  portal?: Partial<PortalSettings>;
  resize?: Partial<ResizeSettings>;
  scroll?: Partial<ScrollSettings>;
  properties?: Partial<PropertiesSettings>;
  ruler?: Partial<RulerSettings>;
  eraser?: Partial<EraserSettings>;
  look?: Partial<LookSettings>;
  cards?: Partial<NewCardSettings>;
  index?: Partial<IndexSettings>;
  find?: Partial<FindSettings>;
  /** Where the settings were first copied from, if anywhere (kept for the record). */
  migratedFrom?: string;
  /** Advanced Canvas's settings were looked at. Once only: what is changed here afterwards stays. */
  sawAdvanced?: boolean;
}

/** The SRS plugin's id; before 2026-12-21 the tools lived in it and kept their settings in its data.json. */
const SRS_ID = 'canvas-srs';
export const ADVANCED = 'advanced-canvas';
/** Community plugins these tools replace: running both would double every click. */
const REPLACED: Record<string, string> = {
  'canvas-portal-open': 'Canvas Portal Open',
  'node-auto-resize': 'Node Auto Resize',
  'canvas-input-switcher': 'Canvas Input Switcher',
};

export default class CanvasToolsPlugin extends Plugin {
  data: ToolsData = {};
  portalOpen: PortalOpen | null = null;
  scrollMode: ScrollMode | null = null;
  autoResize: AutoResize | null = null;
  properties: CanvasPropertiesTool | null = null;
  ruler: Ruler | null = null;
  eraser: Eraser | null = null;
  look: Look | null = null;
  newCards: NewCards | null = null;
  portals: Portals | null = null;
  index: IndexCanvases | null = null;
  find: Find | null = null;
  /** Null while Advanced Canvas does these things. */
  private hook: CanvasHook | null = null;
  private shortcuts: Shortcuts | null = null;

  portalSettings(): PortalSettings { return { ...DEFAULT_PORTAL, ...this.data.portal }; }
  resizeSettings(): ResizeSettings { return { ...DEFAULT_RESIZE, ...this.data.resize }; }
  scrollSettings(): ScrollSettings { return { ...DEFAULT_SCROLL, ...this.data.scroll }; }
  propertiesSettings(): PropertiesSettings { return { ...DEFAULT_PROPERTIES, ...this.data.properties }; }

  rulerSettings(): RulerSettings { return { ...DEFAULT_RULER, ...this.data.ruler }; }
  eraserSettings(): EraserSettings { return { ...DEFAULT_ERASER, ...this.data.eraser }; }
  lookSettings(): LookSettings { return { ...DEFAULT_LOOK, ...this.data.look }; }
  cardSettings(): NewCardSettings { return { ...DEFAULT_NEW_CARDS, ...this.data.cards }; }
  indexSettings(): IndexSettings { return { ...DEFAULT_INDEX, ...this.data.index }; }
  findSettings(): FindSettings { return { ...DEFAULT_FIND, ...this.data.find }; }
  /** The pattern the eraser uses now; the first one if the chosen one is gone. */
  pattern(): Pattern { const s = this.eraserSettings(), all = patternsOf(s.patterns); return all.find((p) => p.id === s.use) ?? all[0]; }

  async onload(): Promise<void> {
    const saved = (await this.loadData()) as ToolsData | null;
    this.data = saved ?? (await this.fromSrs()) ?? {};
    if (!saved && this.data.migratedFrom) await this.saveData(this.data);
    await this.takeOver();

    // Commands are registered once; each is offered only while its tool is on.
    this.addCommand({
      id: 'open-selected-portal', icon: 'square-arrow-out-up-right', name: 'Open the canvas behind the selected portal',
      checkCallback: (checking) => !!this.portalOpen && this.portalOpen.openSelected(checking),
    });
    this.addCommand({
      id: 'toggle-canvas-scroll-mode', icon: 'mouse', name: 'Toggle canvas scroll mode (mouse / trackpad)',
      checkCallback: (checking) => { if (!this.scrollMode) return false; if (!checking) void this.scrollMode.toggle(); return true; },
    });
    this.addCommand({
      id: 'toggle-canvas-properties', icon: 'list', name: 'Show or hide canvas properties',
      checkCallback: (checking) => !!this.properties && this.properties.toggleActive(checking),
    });
    this.addCommand({
      id: 'fit-all-cards', icon: 'ruler', name: 'Fit all cards on this canvas to their text',
      checkCallback: (checking) => !!this.ruler && this.ruler.runActive(checking),
    });
    this.addCommand({
      id: 'erase-lines', icon: 'eraser', name: 'Erase the lines on this canvas that match the chosen pattern',
      checkCallback: (checking) => !!this.eraser && this.eraser.runActive(checking),
    });
    this.addCommand({
      id: 'toggle-portal', icon: 'door-open', name: 'Open or close the selected canvas card as a portal',
      checkCallback: (checking) => { const c = this.activeCanvas(); return !!c && !!this.portals && this.portals.toggle(c, checking); },
    });
    this.addCommand({
      id: 'find-card', icon: 'search', name: 'Find a card on this canvas',
      checkCallback: (checking) => !!this.find && this.find.openActive(checking),
    });
    this.addCommand({
      id: 'show-shortcuts', icon: 'command', name: 'Show or hide the keyboard shortcuts',
      checkCallback: (checking) => !!this.shortcuts && this.shortcuts.toggleActive(checking),
    });
    this.registerHoverLinkSource(HOVER_SOURCE, { display: 'Canvas properties', defaultMod: true });

    this.autoResize = new AutoResize(this, () => this.resizeSettings());
    this.autoResize.load();
    if (!this.hasPlugin(ADVANCED)) this.startOwn();
    this.setPortal(this.portalSettings().enabled);
    this.setScroll(this.scrollSettings().enabled);
    this.setProperties(this.propertiesSettings().enabled);
    this.setRuler(this.rulerSettings().enabled);
    this.setEraser(this.eraserSettings().enabled);
    // Last: Obsidian puts each new button before the ones that are there.
    this.shortcuts = this.addChild(new Shortcuts(this, () => ({
      portal: this.portalSettings(), portals: !!this.portals || this.hasPlugin(ADVANCED), find: !!this.find, ruler: !!this.ruler, eraser: !!this.eraser, properties: !!this.properties, scroll: !!this.scrollMode,
    })));
    this.addSettingTab(new ToolsSettingTab(this.app, this));
    this.registerEvent(this.app.workspace.on('layout-change', () => this.watch()));
    // The switch itself says nothing to other plugins, and until the next change of layout both would draw.
    const { plugins } = this.app as unknown as { plugins?: object };
    for (const f of ['enablePlugin', 'disablePlugin']) this.register(after(plugins, f, (_self, args: string[], done) => { if (args[0] === ADVANCED) void Promise.resolve(done).then(() => this.watch()); }));
  }

  onunload(): void {
    // Children (portal open, scroll mode, properties, ruler, eraser) are unloaded by Obsidian with the plugin.
    this.autoResize?.unload();
  }

  /** What Advanced Canvas did, as far as it is turned on in the settings. */
  private startOwn(): void {
    if (this.hook) return;
    this.hook = this.addChild(new CanvasHook(this));
    this.hook.add(links);
    this.setLook(this.lookSettings().enabled);
    this.setCards(this.cardSettings().enabled);
    this.setIndex(this.indexSettings().enabled);
    this.setFind(this.findSettings().enabled);
  }
  private stopOwn(): void {
    if (!this.hook) return;
    this.setLook(false); this.setCards(false); this.setIndex(false); this.setFind(false);
    if (this.portals) { this.removeChild(this.portals); this.portals = null; }
    this.removeChild(this.hook); this.hook = null;
  }
  /** Whether Advanced Canvas is on and these parts wait. */
  get waiting(): boolean { return !this.hook; }

  /** Advanced Canvas was turned on or off while Obsidian runs. It leaves its changes in open canvases, so taking over needs a fresh start. */
  private told = false;
  private watch(): void {
    const on = this.hasPlugin(ADVANCED);
    if (on && this.hook) { this.stopOwn(); this.setPortal(this.portalSettings().enabled); }
    if (on || this.hook || this.told) return;
    this.told = true;
    const text = createFragment();
    text.createDiv({ text: 'Advanced Canvas is off. Reload Obsidian, and Canvas Tools draws portals, styles and properties instead.' });
    text.createDiv({ cls: 'ctools-ask' }).createEl('button', { cls: 'mod-cta', text: 'Reload' }).addEventListener('click', () => this.reload());
    new Notice(text, 0);
  }
  reload(): void { (this.app as unknown as { commands?: { executeCommandById?(id: string): boolean } }).commands?.executeCommandById?.('app:reload'); }

  private activeCanvas() {
    const v = this.app.workspace.getMostRecentLeaf()?.view as unknown as { canvas?: Parameters<Portals['toggle']>[0] } | undefined;
    return v?.canvas ?? null;
  }

  /** New cards begin like this one from now on. */
  private async likeThis(d: Data): Promise<void> {
    const width = Math.round(d.width), height = Math.round(d.height), [border, text] = CARD_STYLES.map((s) => styleOf(d, s) ?? '');
    this.data.cards = { ...this.data.cards, enabled: true, ...(d.type === 'file' ? { fileWidth: width, fileHeight: height } : { width, height, border, textAlign: text }) };
    await this.saveSettings();
    this.setCards(true); this.newCards?.refresh();
    new Notice(`New ${d.type === 'file' ? 'cards for files' : 'text cards'} will be ${width} × ${height}${d.type === 'file' ? '' : ', in this style'}.`);
  }

  setLook(on: boolean): void {
    if (on && this.hook && !this.look) this.look = this.addChild(new Look(this.hook, () => this.lookSettings(), (d) => this.likeThis(d)));
    else if (!on && this.look) { this.removeChild(this.look); this.look = null; }
  }
  setCards(on: boolean): void {
    if (on && this.hook && !this.newCards) this.newCards = this.addChild(new NewCards(this.hook, () => this.cardSettings()));
    else if (!on && this.newCards) { this.removeChild(this.newCards); this.newCards = null; }
  }
  setIndex(on: boolean): void {
    if (on && this.hook && !this.index) this.index = this.addChild(new IndexCanvases(this, () => this.indexSettings()));
    else if (!on && this.index) { this.removeChild(this.index); this.index = null; }
  }
  setFind(on: boolean): void {
    if (on && this.hook && !this.find) this.find = this.addChild(new Find(this, this.hook));
    else if (!on && this.find) { this.removeChild(this.find); this.find = null; }
  }

  /** Turn portals on or off now: drawing them, and the click that opens them. */
  setPortal(on: boolean): void {
    if (on && this.hook && !this.portals) this.portals = this.addChild(new Portals(this, this.hook));
    else if (!on && this.portals) { this.removeChild(this.portals); this.portals = null; }
    if (on && !this.portalOpen) this.portalOpen = this.addChild(new PortalOpen(this, () => this.portalSettings(), { inner: (c) => this.portals?.inner(c) ?? [], cardAt: (c, at) => this.portals?.cardAt(c, at) ?? null }));
    else if (!on && this.portalOpen) { this.removeChild(this.portalOpen); this.portalOpen = null; }
  }

  /** Turn scroll mode's status bar item and wheel fix on or off now. Obsidian's own canvas setting is left as it is. */
  setScroll(on: boolean): void {
    if (Platform.isMobile) return; // no wheel there, and no status bar
    if (on && !this.scrollMode) this.scrollMode = this.addChild(new ScrollMode(this, () => this.scrollSettings()));
    else if (!on && this.scrollMode) { this.removeChild(this.scrollMode); this.scrollMode = null; }
  }

  /** Turn the properties button and sheet on or off now, on every open canvas. */
  setProperties(on: boolean): void {
    if (on && !this.properties) {
      this.properties = this.addChild(new CanvasPropertiesTool(this, () => this.propertiesSettings(), async (open) => {
        this.data.properties = { ...this.data.properties, open };
        await this.saveSettings();
      }));
    } else if (!on && this.properties) { this.removeChild(this.properties); this.properties = null; }
  }

  /** Turn the ruler's button and command on or off now, on every open canvas. */
  setRuler(on: boolean): void {
    if (on && !this.ruler) this.ruler = this.addChild(new Ruler(this, resizeLeft));
    else if (!on && this.ruler) { this.removeChild(this.ruler); this.ruler = null; }
  }

  /** The same for the eraser. */
  setEraser(on: boolean): void {
    if (on && !this.eraser) this.eraser = this.addChild(new Eraser(this, () => this.pattern(), resizeLeft));
    else if (!on && this.eraser) { this.removeChild(this.eraser); this.eraser = null; }
  }

  async saveSettings(): Promise<void> { await this.saveData(this.data); }

  /** Enabled community plugins this one replaces, by display name. */
  conflicts(): string[] {
    const on = (this.app as unknown as { plugins?: { enabledPlugins?: Set<string> } }).plugins?.enabledPlugins;
    return on ? Object.entries(REPLACED).filter(([id]) => on.has(id)).map(([, n]) => n) : [];
  }

  /** Whether another plugin is on, or will be once Obsidian has started (see `waiting`). */
  hasPlugin(id: string): boolean {
    const { plugins } = this.app as unknown as { plugins?: { enabledPlugins?: Set<string>; plugins?: Record<string, unknown> } };
    return !!plugins?.enabledPlugins?.has(id) || !!plugins?.plugins?.[id];
  }

  /** Once: the settings of Advanced Canvas that have a place here, read only. What is already set here wins. */
  private async takeOver(): Promise<void> {
    if (this.data.sawAdvanced) return;
    try {
      const file = `${this.app.vault.configDir}/plugins/${ADVANCED}/data.json`, { adapter } = this.app.vault;
      if (!(await adapter.exists(file))) return;
      const { look, cards } = fromAdvanced(JSON.parse(await adapter.read(file)));
      if (look) this.data.look = { ...look, ...this.data.look };
      if (cards) this.data.cards = { ...cards, ...this.data.cards };
      this.data.sawAdvanced = true;
      await this.saveSettings();
    } catch (e) { console.error('Canvas Tools: could not read the settings of Advanced Canvas', e); }
  }

  /** First start: the tools' settings as they were inside the SRS plugin, read only. Null if there were none. */
  private async fromSrs(): Promise<ToolsData | null> {
    try {
      const file = `${this.app.vault.configDir}/plugins/${SRS_ID}/data.json`;
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(file))) return null;
      const old = JSON.parse(await adapter.read(file)) as ToolsData;
      if (!old.portal && !old.resize) return null;
      return { portal: old.portal, resize: old.resize, migratedFrom: SRS_ID };
    } catch (e) {
      console.error('Canvas Tools: could not read the old settings', e);
      return null;
    }
  }
}
