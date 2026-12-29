/**
 * Canvas Tools: portal open, fit cards to their text,
 * canvas scroll mode, canvas properties, and the ruler and the eraser. Each tool can be turned on and off from Settings without a reload. This plugin keeps no study data; it never reads or writes the SRS log.
 *
 * Settings live in this plugin's data.json. On first start, if there is none, the portal and
 * card-fitting settings are copied (read only) from the SRS plugin's data.json, where they lived
 * before the split, so nothing you set is lost. The SRS plugin's file is never changed.
 */
import { Plugin } from 'obsidian';
import { AutoResize, DEFAULT_RESIZE, resizeLeft, type ResizeSettings } from './auto-resize.ts';
import { DEFAULT_ERASER, Eraser, type EraserSettings } from './eraser.ts';
import { DEFAULT_PORTAL, PortalOpen, type PortalSettings } from './portal-open.ts';
import { CanvasPropertiesTool, DEFAULT_PROPERTIES, HOVER_SOURCE, type PropertiesSettings } from './properties.ts';
import { DEFAULT_RULER, Ruler, type RulerSettings } from './ruler.ts';
import { DEFAULT_SCROLL, ScrollMode, type ScrollSettings } from './scroll-mode.ts';
import { ToolsSettingTab } from './settings.ts';
import { Shortcuts } from './shortcuts.ts';
import { patternsOf, type Pattern } from '../core/eraser.ts';

export interface ToolsData {
  portal?: Partial<PortalSettings>;
  resize?: Partial<ResizeSettings>;
  scroll?: Partial<ScrollSettings>;
  properties?: Partial<PropertiesSettings>;
  ruler?: Partial<RulerSettings>;
  eraser?: Partial<EraserSettings>;
  /** Where the settings were first copied from, if anywhere (kept for the record). */
  migratedFrom?: string;
}

/** The SRS plugin's id; before 2026-12-21 the tools lived in it and kept their settings in its data.json. */
const SRS_ID = 'canvas-srs';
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
  private shortcuts: Shortcuts | null = null;

  portalSettings(): PortalSettings { return { ...DEFAULT_PORTAL, ...this.data.portal }; }
  resizeSettings(): ResizeSettings { return { ...DEFAULT_RESIZE, ...this.data.resize }; }
  scrollSettings(): ScrollSettings { return { ...DEFAULT_SCROLL, ...this.data.scroll }; }
  propertiesSettings(): PropertiesSettings { return { ...DEFAULT_PROPERTIES, ...this.data.properties }; }

  rulerSettings(): RulerSettings { return { ...DEFAULT_RULER, ...this.data.ruler }; }
  eraserSettings(): EraserSettings { return { ...DEFAULT_ERASER, ...this.data.eraser }; }
  /** The pattern the eraser uses now; the first one if the chosen one is gone. */
  pattern(): Pattern { const s = this.eraserSettings(), all = patternsOf(s.patterns); return all.find((p) => p.id === s.use) ?? all[0]; }

  async onload(): Promise<void> {
    const saved = (await this.loadData()) as ToolsData | null;
    this.data = saved ?? (await this.fromSrs()) ?? {};
    if (!saved && this.data.migratedFrom) await this.saveData(this.data);

    // Commands are registered once; each is offered only while its tool is on.
    this.addCommand({
      id: 'open-selected-portal', name: 'Open the canvas behind the selected portal',
      checkCallback: (checking) => !!this.portalOpen && this.portalOpen.openSelected(checking),
    });
    this.addCommand({
      id: 'toggle-canvas-scroll-mode', name: 'Toggle canvas scroll mode (mouse / trackpad)',
      checkCallback: (checking) => { if (!this.scrollMode) return false; if (!checking) void this.scrollMode.toggle(); return true; },
    });
    this.addCommand({
      id: 'toggle-canvas-properties', name: 'Show or hide canvas properties',
      checkCallback: (checking) => !!this.properties && this.properties.toggleActive(checking),
    });
    this.addCommand({
      id: 'fit-all-cards', name: 'Fit all cards on this canvas to their text',
      checkCallback: (checking) => !!this.ruler && this.ruler.runActive(checking),
    });
    this.addCommand({
      id: 'erase-lines', name: 'Erase the lines on this canvas that match the chosen pattern',
      checkCallback: (checking) => !!this.eraser && this.eraser.runActive(checking),
    });
    this.addCommand({
      id: 'show-shortcuts', name: 'Show or hide the keyboard shortcuts',
      checkCallback: (checking) => !!this.shortcuts && this.shortcuts.toggleActive(checking),
    });
    this.registerHoverLinkSource(HOVER_SOURCE, { display: 'Canvas properties', defaultMod: true });

    this.autoResize = new AutoResize(this, () => this.resizeSettings());
    this.autoResize.load();
    this.setPortal(this.portalSettings().enabled);
    this.setScroll(this.scrollSettings().enabled);
    this.setProperties(this.propertiesSettings().enabled);
    this.setRuler(this.rulerSettings().enabled);
    this.setEraser(this.eraserSettings().enabled);
    // Last: Obsidian puts each new button before the ones that are there.
    this.shortcuts = this.addChild(new Shortcuts(this, () => ({
      portal: this.portalSettings(), portals: this.hasPlugin('advanced-canvas'), ruler: !!this.ruler, eraser: !!this.eraser, properties: !!this.properties, scroll: !!this.scrollMode,
    })));
    this.addSettingTab(new ToolsSettingTab(this.app, this));
  }

  onunload(): void {
    // Children (portal open, scroll mode, properties, ruler, eraser) are unloaded by Obsidian with the plugin.
    this.autoResize?.unload();
  }

  /** Turn portal open on or off now. */
  setPortal(on: boolean): void {
    if (on && !this.portalOpen) this.portalOpen = this.addChild(new PortalOpen(this, () => this.portalSettings()));
    else if (!on && this.portalOpen) { this.removeChild(this.portalOpen); this.portalOpen = null; }
  }

  /** Turn scroll mode's status bar item and wheel fix on or off now. Obsidian's own canvas setting is left as it is. */
  setScroll(on: boolean): void {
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

  /** Whether another plugin is enabled (Advanced Canvas makes the portals this tool opens). */
  hasPlugin(id: string): boolean {
    return (this.app as unknown as { plugins?: { enabledPlugins?: Set<string> } }).plugins?.enabledPlugins?.has(id) ?? false;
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
