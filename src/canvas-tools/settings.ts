/**
 * Canvas Tools settings: a grid with one card per tool. The card carries the tool's switch and what is set now; opening
 * it shows that tool's options alone. Every change applies at once.
 */
import { App, Setting, requireApiVersion } from 'obsidian';
import type CanvasToolsPlugin from './main.ts';
import { BUILT_IN, compile, keepPattern, patternsOf, type Pattern } from '../core/eraser.ts';
import { PagedTab, type Card } from '../shared/pages.ts';
import type { PortalSettings } from './portal-open.ts';
import type { ResizeSettings } from './auto-resize.ts';
import type { EraserSettings } from './eraser.ts';
import type { PropertiesSettings } from './properties.ts';
import { SCROLL_MODES, type ScrollModeName, type ScrollSettings } from './scroll-mode.ts';

const TRIGGERS: Record<PortalSettings['trigger'], string> = { click: 'Click', dblclick: 'Double click', mod: 'Cmd/Ctrl + click' };
const WIDTHS: Record<ResizeSettings['width'], string> = { grow: 'Grow', fit: 'Fit', off: 'Off' };
const STARTS: Record<PropertiesSettings['start'], string> = { last: 'As you left them', hidden: 'Hidden', shown: 'Shown' };

export class ToolsSettingTab extends PagedTab {
  readonly tools: CanvasToolsPlugin;
  protected readonly prefix = 'ctools';
  constructor(app: App, plugin: CanvasToolsPlugin) { super(app, plugin); this.tools = plugin; if (requireApiVersion('1.11.0')) this.icon = 'layout-dashboard'; }

  protected front(el: HTMLElement): void {
    el.createEl('p', { cls: 'ctools-intro', text: 'Small tools for working on canvases. Each has its own switch and takes effect at once. None of them writes to a canvas file by itself: they change the open canvas, and Obsidian saves that as it would a change by hand.' });
    const clash = this.tools.conflicts();
    if (clash.length) {
      const it = clash.length > 1 ? 'them' : 'it';
      el.createDiv({ cls: 'ctools-note is-warning', text: `Also on: ${clash.join(', ')}. Canvas Tools replaces ${it}, and with both on every action happens twice. Turn ${it} off in Community plugins.` });
    }
  }

  protected cards(): Card[] {
    const p = this.tools;
    const [portal, fit, scroll, props] = [p.portalSettings(), p.resizeSettings(), p.scrollSettings(), p.propertiesSettings()];
    const mode = p.scrollMode?.current() ?? null;
    return [
      { id: 'portals', name: 'Portals', icon: 'door-open', desc: 'Click a portal to open the canvas it shows. What is inside stays read-only here, so you edit it in its own canvas.',
        now: () => `${TRIGGERS[portal.trigger]} opens, ${portal.lockPortalContent ? 'content locked' : 'content unlocked'}`,
        toggle: { on: portal.enabled, set: (v) => this.savePortal({ enabled: v }) }, draw: (el) => this.portals(el) },
      { id: 'fit', name: 'Fit cards to their text', icon: 'scaling', desc: 'A card grows with its text while you type. The drawn text is measured, so headings and callouts fit too.',
        now: () => (fit.width === 'off' ? 'Height only' : `Width ${fit.width === 'grow' ? 'grows' : 'fits'} up to ${fit.maxWidth} px`),
        toggle: { on: fit.enabled, set: (v) => this.saveFit({ enabled: v }) }, draw: (el) => this.fit(el) },
      { id: 'scroll', name: 'Scroll mode', icon: 'mouse', desc: 'Switch the canvas between a mouse, where the wheel zooms, and a trackpad, where two fingers move it.',
        now: () => (mode ? `${SCROLL_MODES[mode].label} now` : ''),
        toggle: { on: scroll.enabled, set: (v) => this.saveScroll({ enabled: v }) }, draw: (el) => this.scroll(el) },
      { id: 'properties', name: 'Properties', icon: 'list', desc: 'Read a canvas\'s properties on the canvas. The button in its top left corner shows and hides them.',
        now: () => (props.start === 'last' ? 'Opens as you left it' : `${STARTS[props.start]} when a canvas opens`),
        toggle: { on: props.enabled, set: (v) => this.saveProperties({ enabled: v }) }, draw: (el) => this.properties(el) },
      { id: 'ruler', name: 'Ruler', icon: 'ruler', desc: 'One click in a canvas\'s header gives every card the height of its text. Widths and centres stay.',
        now: () => 'Fits every card at once',
        toggle: { on: p.rulerSettings().enabled, set: async (v) => { p.data.ruler = { ...p.data.ruler, enabled: v }; await p.saveSettings(); p.setRuler(v); } }, draw: (el) => this.ruler(el) },
      { id: 'eraser', name: 'Eraser', icon: 'eraser', desc: 'One click in a canvas\'s header takes out every line that matches a pattern. Choose one, edit it, or write your own.',
        now: () => `Erases: ${p.pattern().name}`,
        toggle: { on: p.eraserSettings().enabled, set: (v) => this.saveEraser({ enabled: v }) }, draw: (el) => this.eraser(el) },
    ];
  }

  private async savePortal(patch: Partial<PortalSettings>): Promise<void> {
    const p = this.tools;
    p.data.portal = { ...p.data.portal, ...patch };
    await p.saveSettings();
    p.setPortal(p.portalSettings().enabled);
    p.portalOpen?.applyBodyClass();
  }

  private async saveFit(patch: Partial<ResizeSettings>): Promise<void> {
    const p = this.tools;
    p.data.resize = { ...p.data.resize, ...patch };
    await p.saveSettings();
    p.autoResize?.applyBodyClass();
  }

  private async saveScroll(patch: Partial<ScrollSettings>): Promise<void> {
    const p = this.tools;
    p.data.scroll = { ...p.data.scroll, ...patch };
    await p.saveSettings();
    p.setScroll(p.scrollSettings().enabled);
    p.scrollMode?.refresh();
  }

  private async saveProperties(patch: Partial<PropertiesSettings>): Promise<void> {
    const p = this.tools;
    p.data.properties = { ...p.data.properties, ...patch };
    await p.saveSettings();
    p.setProperties(p.propertiesSettings().enabled);
    p.properties?.refresh();
  }

  private async saveEraser(patch: Partial<EraserSettings>): Promise<void> {
    const p = this.tools;
    p.data.eraser = { ...p.data.eraser, ...patch };
    await p.saveSettings();
    p.setEraser(p.eraserSettings().enabled);
    p.eraser?.refresh();
  }

  private portals(el: HTMLElement): void {
    const s = this.tools.portalSettings();
    const save = (patch: Partial<PortalSettings>) => void this.savePortal(patch);
    if (!this.tools.hasPlugin('advanced-canvas')) el.createDiv({ cls: 'ctools-note is-warning', text: 'Portals come from the Advanced Canvas plugin, which is off. This tool does nothing without it.' });
    new Setting(el).setName('Open the source canvas on').addDropdown((d) => d.addOptions(TRIGGERS).setValue(s.trigger).onChange((v) => save({ trigger: v as PortalSettings['trigger'] })));
    new Setting(el).setName('Open it in a new tab').addDropdown((d) => d.addOptions({ never: 'Never', mod: 'Only with Cmd/Ctrl', always: 'Always' }).setValue(s.newTab).onChange((v) => save({ newTab: v as PortalSettings['newTab'] })));
    new Setting(el).setName('Lock portal content').setDesc('No selecting, dragging, resizing or editing of portal cards here. Links inside them still work.')
      .addToggle((t) => t.setValue(s.lockPortalContent).onChange((v) => save({ lockPortalContent: v })));
    new Setting(el).setName('Show that a portal can be clicked').setDesc('The cursor changes and the portal\'s border lights up.')
      .addToggle((t) => t.setValue(s.cursorHint).onChange((v) => save({ cursorHint: v })));
    this.slider(el, 'Drag tolerance', 'A press that moves further than this is a drag, not a click, and opens nothing.', 0, 20, 1, s.dragTolerance, (v) => save({ dragTolerance: v }));
  }

  private fit(el: HTMLElement): void {
    const r = this.tools.resizeSettings();
    new Setting(el).setName('Card width').setDesc('Grow: widens to the longest line, never narrower than you made it. Fit: follows the text both ways. Off: height only.')
      .addDropdown((d) => d.addOptions(WIDTHS).setValue(r.width).onChange(async (v) => { await this.saveFit({ width: v as ResizeSettings['width'] }); this.display(); }));
    if (r.width !== 'off') this.slider(el, 'Maximum width', 'The widest a card is made automatically.', 200, 1000, 20, r.maxWidth, (v) => void this.saveFit({ maxWidth: v }));
    new Setting(el).setName('Move touching cards').setDesc('A card touching the bottom or right edge moves along as the card grows, and so on down the chain. Groups and portal cards never move.')
      .addToggle((t) => t.setValue(r.pushNeighbours).onChange((v) => void this.saveFit({ pushNeighbours: v })));
  }

  private scroll(el: HTMLElement): void {
    const p = this.tools;
    const s = p.scrollSettings();
    const now = p.scrollMode?.current() ?? null;
    if (now) {
      const hint = SCROLL_MODES[now].hint;
      new Setting(el).setName('Mode now').setDesc(`${hint.charAt(0).toUpperCase()}${hint.slice(1)}. This is Obsidian's own canvas setting, so the two always agree.`)
        .addDropdown((d) => d.addOptions({ mouse: SCROLL_MODES.mouse.label, trackpad: SCROLL_MODES.trackpad.label }).setValue(now)
          .onChange(async (v) => { await p.scrollMode?.set(v as ScrollModeName); this.display(); }));
    } else el.createDiv({ cls: 'ctools-note is-warning', text: 'The Canvas core plugin is off, so there is no canvas setting to switch.' });
    new Setting(el).setName('Show in the status bar').setDesc('The current mode, while a canvas is open. Click it to switch.')
      .addToggle((t) => t.setValue(s.statusBar).onChange((v) => void this.saveScroll({ statusBar: v })));
    new Setting(el).setName('Fix fast wheel turns').setDesc('Mouse mode only. Obsidian takes two quick wheel notches for a trackpad and moves the canvas; this makes them zoom like the rest.')
      .addToggle((t) => t.setValue(s.wheelFix).onChange((v) => void this.saveScroll({ wheelFix: v })));
  }

  private properties(el: HTMLElement): void {
    const s = this.tools.propertiesSettings();
    const save = (patch: Partial<PropertiesSettings>) => void this.saveProperties(patch);
    new Setting(el).setName('When a canvas opens').setDesc('For canvases you open from now on. Show or hide them at any time with the button, or give the command a hotkey: Show or hide canvas properties.')
      .addDropdown((d) => d.addOptions(STARTS).setValue(s.start).onChange((v) => save({ start: v as PropertiesSettings['start'] })));
    new Setting(el).setName('Show empty properties').setDesc('Also list properties that have no value yet.')
      .addToggle((t) => t.setValue(s.showEmpty).onChange((v) => save({ showEmpty: v })));
    new Setting(el).setName('Leave out').setDesc('Names of properties you do not want to see, separated by commas.')
      .addText((t) => t.setPlaceholder('status, aliases').setValue(s.hidden).onChange((v) => save({ hidden: v })));
  }

  private ruler(el: HTMLElement): void {
    el.createDiv({ cls: 'ctools-note', text: `The button is in the header of every canvas, and there is a command for it. Undo takes the whole change back. A copy of the canvas as it was goes to ${this.backups()} first. Cards that come to overlap are named, not moved.` });
  }

  private backups(): string { return `${this.app.vault.configDir}/plugins/canvas-tools/backups`; }

  private eraser(el: HTMLElement): void {
    const p = this.tools, s = p.eraserSettings(), now = p.pattern();
    const builtIn = BUILT_IN.find((b) => b.id === now.id);
    const keep = (q: Pattern) => this.saveEraser({ patterns: keepPattern(p.eraserSettings().patterns, q) });
    const NEW = '+new';
    new Setting(el).setName('Pattern').setDesc('What the button in the header erases.').addDropdown((d) => {
      for (const q of patternsOf(s.patterns)) d.addOption(q.id, q.name || 'Unnamed');
      d.addOption(NEW, 'New pattern…').setValue(now.id).onChange(async (id) => {
        if (id === NEW) { const q = { id: `p${Date.now().toString(36)}`, name: 'My pattern', pattern: '^TODO' }; await this.saveEraser({ use: q.id, patterns: keepPattern(s.patterns, q) }); }
        else await this.saveEraser({ use: id });
        this.display();
      });
    });
    if (!builtIn) {
      new Setting(el).setName('Name').addText((t) => t.setValue(now.name).onChange((name) => {
        const shown = el.querySelector('select')?.selectedOptions[0];
        if (shown) shown.text = name || 'Unnamed';
        void keep({ ...p.pattern(), name });
      }))
        .addExtraButton((b) => b.setIcon('trash-2').setTooltip('Delete this pattern').onClick(async () => {
          await this.saveEraser({ use: 'sources', patterns: (p.eraserSettings().patterns).filter((q) => q.id !== now.id) });
          this.display();
        }));
    }
    const field = new Setting(el).setName('Regular expression').setClass('ctools-regex')
      .setDesc('Tried on each line, without the > of a callout. A match anywhere erases the whole line; ^ is its start and $ its end. Write /pattern/i to ignore capitals. Code blocks are left alone.');
    const seen = el.createDiv({ cls: 'ctools-preview' });
    const show = (typed: string): boolean => {
      seen.empty();
      const rx = compile(typed);
      if (typeof rx === 'string') { seen.createDiv({ cls: 'ctools-note is-warning', text: `Not saved. ${rx}` }); return false; }
      const hit = p.eraser?.preview(rx) ?? null;
      seen.createDiv({ cls: 'ctools-preview-head', text: hit ? `${hit.lines.length === 1 ? '1 line' : `${hit.lines.length} lines`} in “${hit.file}” now` : 'Open a canvas to see here what would be erased.' });
      if (hit?.lines.length) seen.createEl('pre', { text: hit.lines.join('\n') });
      return true;
    };
    field.addTextArea((t) => {
      t.setValue(now.pattern).onChange((typed) => { if (show(typed)) void keep({ ...p.pattern(), pattern: typed.trim() }); });
      t.inputEl.rows = 4;
      t.inputEl.spellcheck = false;
      t.inputEl.setAttribute('aria-label', 'Regular expression');
      if (builtIn) field.addExtraButton((b) => b.setIcon('rotate-ccw').setTooltip('Back to the default').onClick(async () => { await keep({ ...builtIn }); this.display(); }));
    });
    show(now.pattern);
    el.createDiv({ cls: 'ctools-note', text: `Undo takes the whole change back. A copy of the canvas as it was goes to ${this.backups()} first. A card that holds nothing else is left. Card sizes stay; the ruler fits them.` });
  }

  private slider(el: HTMLElement, name: string, desc: string, min: number, max: number, step: number, value: number, save: (v: number) => void): void {
    new Setting(el).setName(name).setDesc(`${desc} In pixels.`).addSlider((sl) => sl.setLimits(min, max, step).setValue(value).onChange(save));
  }
}
