/**
 * Canvas Tools settings: a grid with one card per tool, in three groups. The card carries the tool's switch and what is
 * set now; opening it shows that tool's options alone, with a way back to the defaults. Every change applies at once.
 */
import { App, Platform, Setting, requireApiVersion } from 'obsidian';
import type CanvasToolsPlugin from './main.ts';
import type { ToolsData } from './main.ts';
import { CARD_STYLES } from '../core/canvas-styles.ts';
import { BUILT_IN, compile, keepPattern, patternsOf, type Pattern } from '../core/eraser.ts';
import { cannot } from '../core/devices.ts';
import { systemHere } from '../shared/device.ts';
import { PagedTab, type Card } from '../shared/pages.ts';
import type { PortalSettings } from './portal-open.ts';
import type { ResizeSettings } from './auto-resize.ts';
import type { EraserSettings } from './eraser.ts';
import type { IndexSettings } from './index-canvases.ts';
import type { LookSettings } from './look.ts';
import type { NewCardSettings } from './new-cards.ts';
import type { PropertiesSettings } from './properties.ts';
import { SCROLL_MODES, type ScrollModeName, type ScrollSettings } from './scroll-mode.ts';

const TRIGGERS: Record<PortalSettings['trigger'], string> = { click: 'Click', dblclick: 'Double click', mod: 'Cmd/Ctrl + click', never: 'Never' };
const WIDTHS: Record<ResizeSettings['width'], string> = { grow: 'Grow', fit: 'Fit', off: 'Off' };
const STARTS: Record<PropertiesSettings['start'], string> = { last: 'As you left them', hidden: 'Hidden', shown: 'Shown' };
const LIT: Record<LookSettings['highlight'], string> = { all: 'All of them', out: 'Those going out', off: 'Off' };
const LINKS: Record<IndexSettings['links'], string> = { ask: 'Ask', always: 'Always', never: 'Never' };
const LOOKS = 'Cards and lines', ROUND = 'Getting around', PROPS = 'Text and properties';
/** What waits while Advanced Canvas is on. */
const WAITS = new Set(['look', 'cards', 'portals', 'find', 'index']);

export class ToolsSettingTab extends PagedTab {
  readonly tools: CanvasToolsPlugin;
  protected readonly prefix = 'ctools';
  constructor(app: App, plugin: CanvasToolsPlugin) { super(app, plugin); this.tools = plugin; if (requireApiVersion('1.11.0')) this.icon = 'layout-dashboard'; }

  protected front(el: HTMLElement): void {
    el.createEl('p', { cls: 'ctools-intro', text: 'Each card is one tool. Switch it on or off here, or open it for its options. Changes apply at once.' });
    const clash = this.tools.conflicts();
    if (clash.length) {
      const it = clash.length > 1 ? 'them' : 'it';
      el.createDiv({ cls: 'ctools-note is-warning', text: `Also on: ${clash.join(', ')}. Canvas Tools replaces ${it}, and with both on every action happens twice. Turn ${it} off in Community plugins.` });
    }
    if (!this.tools.waiting) return;
    const on = this.tools.hasPlugin('advanced-canvas');
    const note = el.createDiv({ cls: 'ctools-note ctools-switch-over' });
    note.createDiv({ text: on
      ? 'Advanced Canvas is on, so the tools marked “Waits” leave its work to it. To use Canvas Tools alone, turn Advanced Canvas off in Community plugins and reload Obsidian. Your canvases stay as they are: both use the same files.'
      : 'Advanced Canvas is off now. Reload Obsidian to let Canvas Tools take over.' });
    if (!on) note.createEl('button', { cls: 'mod-cta', text: 'Reload' }).onclick = () => this.tools.reload();
  }

  protected cards(): Card[] {
    const p = this.tools;
    const [portal, fit, scroll, props, look, cards, index] = [p.portalSettings(), p.resizeSettings(), p.scrollSettings(), p.propertiesSettings(), p.lookSettings(), p.cardSettings(), p.indexSettings()];
    const mode = p.scrollMode?.current() ?? null;
    const all: Card[] = [
      { id: 'look', group: LOOKS, name: 'Styles', icon: 'paintbrush', desc: 'Borders, centred text, shapes, dashed lines and arrow heads. Select a card or a line and press the brush.',
        now: () => (look.highlight === 'off' ? 'Styles only' : 'Lights up the lines of a selected card'),
        toggle: { on: look.enabled, set: (v) => this.saveLook({ enabled: v }) }, draw: (el) => this.look(el), reset: () => this.back('look') },
      { id: 'cards', group: LOOKS, name: 'New cards', icon: 'square-plus', desc: 'The size and style a new card begins with. Cards you have stay as they are.',
        now: () => `${cards.width} × ${cards.height}${cards.border === 'invisible' ? ', no border' : ''}${cards.textAlign ? `, ${cards.textAlign === 'center' ? 'centred' : 'right'}` : ''}`,
        toggle: { on: cards.enabled, set: (v) => this.saveCards({ enabled: v }) }, draw: (el) => this.newCards(el), reset: () => this.back('cards') },
      { id: 'fit', group: LOOKS, name: 'Fit cards to their text', icon: 'scaling', desc: 'A card grows with its text while you type, headings and callouts included.',
        now: () => (fit.width === 'off' ? 'Height only' : `Width ${fit.width === 'grow' ? 'grows' : 'fits'} up to ${fit.maxWidth} px`),
        toggle: { on: fit.enabled, set: (v) => this.saveFit({ enabled: v }) }, draw: (el) => this.fit(el), reset: () => this.back('resize') },
      { id: 'ruler', group: LOOKS, name: 'Ruler', icon: 'ruler', desc: 'One press gives every card on the canvas the height of its text. Widths and centres stay.',
        now: () => 'Fits every card at once',
        toggle: { on: p.rulerSettings().enabled, set: async (v) => { p.data.ruler = { ...p.data.ruler, enabled: v }; await p.saveSettings(); p.setRuler(v); } }, draw: (el) => this.ruler(el) },
      { id: 'portals', group: ROUND, name: 'Portals', icon: 'door-open', desc: 'Shows a whole canvas inside a card, always up to date. Click a card in it to go to that very card and edit.',
        now: () => (portal.trigger === 'never' ? 'A click does not open it' : `${TRIGGERS[portal.trigger]} opens its canvas`),
        toggle: { on: portal.enabled, set: (v) => this.savePortal({ enabled: v }) }, draw: (el) => this.portals(el), reset: () => this.back('portal') },
      { id: 'find', group: ROUND, name: 'Find a card', icon: 'search', desc: 'Obsidian\'s “Search current file” works on a canvas, and links to a single card go to that card.',
        now: () => (Platform.isMobile ? 'A command' : 'Cmd/Ctrl + F'),
        toggle: { on: p.findSettings().enabled, set: async (v) => { p.data.find = { ...p.data.find, enabled: v }; await p.saveSettings(); p.setFind(v); } }, draw: (el) => this.find(el) },
      { id: 'scroll', group: ROUND, name: 'Mouse or trackpad', icon: 'mouse', desc: 'Switch between a mouse, whose wheel zooms, and a trackpad, where two fingers move the canvas.',
        now: () => (mode ? `${SCROLL_MODES[mode].label} now` : ''),
        toggle: { on: scroll.enabled, set: (v) => this.saveScroll({ enabled: v }) }, draw: (el) => this.scroll(el), reset: () => this.back('scroll') },
      { id: 'eraser', group: PROPS, name: 'Eraser', icon: 'eraser', desc: 'One press takes out every line that matches a pattern. Choose one, edit it, or write your own.',
        now: () => `Erases: ${p.pattern().name}`,
        toggle: { on: p.eraserSettings().enabled, set: (v) => this.saveEraser({ enabled: v }) }, draw: (el) => this.eraser(el) },
      { id: 'properties', group: PROPS, name: 'Properties on the canvas', icon: 'list', desc: 'Read a canvas\'s properties on the canvas itself. The button in its top left corner shows and hides them.',
        now: () => (props.start === 'last' ? 'Opens as you left it' : `${STARTS[props.start]} when a canvas opens`),
        toggle: { on: props.enabled, set: (v) => this.saveProperties({ enabled: v }) }, draw: (el) => this.properties(el), reset: () => this.back('properties') },
      { id: 'index', group: PROPS, name: 'Properties everywhere else', icon: 'tags', desc: 'Tags and properties of canvases count in search, the tag list, Bases, the graph and the Properties view.',
        now: () => `Links after a rename: ${LINKS[index.links].toLowerCase()}`,
        toggle: { on: index.enabled, set: (v) => this.saveIndex({ enabled: v }) }, draw: (el) => this.index(el), reset: () => this.back('index') },
    ];
    const noScroll = cannot('scroll', systemHere());
    return all.map((c): Card => (c.id === 'scroll' && noScroll ? { id: c.id, group: c.group, name: c.name, icon: c.icon, desc: noScroll, now: () => 'Not on this device', draw: () => { /* `desc` says it all */ } } : c))
      .map((c) => (p.waiting && WAITS.has(c.id) ? { ...c, now: () => 'Waits' } : c));
  }

  /** The defaults for one tool, which stays on. */
  private async back(key: Exclude<keyof ToolsData, 'migratedFrom' | 'sawAdvanced' | 'eraser'>): Promise<void> {
    const p = this.tools, open = p.data.properties?.open;
    p.data[key] = { enabled: true } as never;
    if (key === 'properties' && open !== undefined) p.data.properties = { enabled: true, open };
    await p.saveSettings();
    p.portalOpen?.applyBodyClass(); p.autoResize?.applyBodyClass(); p.scrollMode?.refresh(); p.properties?.refresh(); p.look?.refresh(); p.newCards?.refresh();
  }

  private async saveLook(patch: Partial<LookSettings>): Promise<void> {
    const p = this.tools;
    p.data.look = { ...p.data.look, ...patch };
    await p.saveSettings();
    p.setLook(p.lookSettings().enabled);
    p.look?.refresh();
  }

  private async saveCards(patch: Partial<NewCardSettings>): Promise<void> {
    const p = this.tools;
    p.data.cards = { ...p.data.cards, ...patch };
    await p.saveSettings();
    p.setCards(p.cardSettings().enabled);
    p.newCards?.refresh();
  }

  private async saveIndex(patch: Partial<IndexSettings>): Promise<void> {
    const p = this.tools;
    p.data.index = { ...p.data.index, ...patch };
    await p.saveSettings();
    p.setIndex(p.indexSettings().enabled);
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

  private look(el: HTMLElement): void {
    const s = this.tools.lookSettings(), save = (patch: Partial<LookSettings>) => void this.saveLook(patch);
    new Setting(el).setName('Brush in the bar over a selection').setDesc('Where you choose a style for the selected cards or lines. Styles you gave them are drawn either way.')
      .addToggle((t) => t.setValue(s.button).onChange((v) => save({ button: v })));
    new Setting(el).setName('Light up the lines of a selected card').addDropdown((d) => d.addOptions(LIT).setValue(s.highlight).onChange((v) => save({ highlight: v as LookSettings['highlight'] })));
    new Setting(el).setName('Labels keep their size').setDesc('Names of cards, groups and lines shrink with the canvas as you zoom out. Off: they grow, so that they can still be read.')
      .addToggle((t) => t.setValue(s.steadyLabels).onChange((v) => save({ steadyLabels: v })));
    new Setting(el).setName('No dots on a locked canvas').setDesc('A canvas set to read-only gets a plain background.')
      .addToggle((t) => t.setValue(s.plainWhenLocked).onChange((v) => save({ plainWhenLocked: v })));
  }

  private newCards(el: HTMLElement): void {
    const s = this.tools.cardSettings(), save = (patch: Partial<NewCardSettings>) => void this.saveCards(patch);
    const options = (key: string) => Object.fromEntries(CARD_STYLES.find((x) => x.key === key)!.choices.map((c) => [c.value ?? '', c.label]));
    const size = (name: string, w: 'width' | 'fileWidth', h: 'height' | 'fileHeight') => {
      const row = new Setting(el).setName(name).setDesc('Width and height in pixels.').setClass('ctools-size');
      for (const [k, label] of [[w, 'Width'], [h, 'Height']] as const) row.addText((t) => {
        t.inputEl.type = 'number'; t.inputEl.min = '20'; t.inputEl.max = '5000'; t.inputEl.setAttribute('aria-label', `${name}: ${label.toLowerCase()}`);
        t.setValue(String(s[k])).onChange((v) => { const n = Math.round(Number(v)); if (n >= 20 && n <= 5000) save({ [k]: n }); });
      });
    };
    el.createDiv({ cls: 'ctools-note', text: 'Quicker on a canvas: select a card you like, press the brush, then “Use this size and style for new cards”.' });
    size('Text card', 'width', 'height');
    new Setting(el).setName('Border').setDesc('Of a new text card.').addDropdown((d) => d.addOptions(options('border')).setValue(s.border).onChange((v) => save({ border: v })));
    new Setting(el).setName('Text').setDesc('Where the text of a new card stands.').addDropdown((d) => d.addOptions(options('textAlign')).setValue(s.textAlign).onChange((v) => save({ textAlign: v })));
    size('Card for a file', 'fileWidth', 'fileHeight');
    this.slider(el, 'Smallest size', 'How small you can drag a card.', 20, 200, 10, s.smallest, (v) => save({ smallest: v }));
  }

  private portals(el: HTMLElement): void {
    const p = this.tools, s = p.portalSettings();
    const save = (patch: Partial<PortalSettings>) => void this.savePortal(patch);
    el.createDiv({ cls: 'ctools-note', text: 'To make one, put a canvas on the canvas as a card, select it and press the door in the bar over it. The door closes it again.' });
    new Setting(el).setName('Go to its canvas on').addDropdown((d) => d.addOptions(TRIGGERS).setValue(s.trigger).onChange(async (v) => { await this.savePortal({ trigger: v as PortalSettings['trigger'] }); this.display(); }));
    if (s.trigger !== 'never') {
      new Setting(el).setName('In a new tab').addDropdown((d) => d.addOptions({ never: 'Never', mod: 'Only with Cmd/Ctrl', always: 'Always' }).setValue(s.newTab).onChange((v) => save({ newTab: v as PortalSettings['newTab'] })));
      new Setting(el).setName('Show that it can be clicked').setDesc('The pointer changes and the border lights up.')
        .addToggle((t) => t.setValue(s.cursorHint).onChange((v) => save({ cursorHint: v })));
      this.slider(el, 'Drag tolerance', 'A press that moves further than this is a drag and opens nothing.', 0, 20, 1, s.dragTolerance, (v) => save({ dragTolerance: v }));
    }
    if (p.waiting) new Setting(el).setName('Lock what is inside').setDesc('Only for the portals of Advanced Canvas, whose cards could be edited here. Those of Canvas Tools are always read-only.')
      .addToggle((t) => t.setValue(s.lockPortalContent).onChange((v) => save({ lockPortalContent: v })));
  }

  private find(el: HTMLElement): void {
    el.createDiv({ cls: 'ctools-note', text: 'Enter goes to the next card, Shift and Enter to the one before. Cards that do not match step back. Several words are all looked for; put them in quotes to find them side by side. There is a command as well: Find a card on this canvas.' });
  }

  private index(el: HTMLElement): void {
    const s = this.tools.indexSettings();
    new Setting(el).setName('Update links when a note is renamed').setDesc('For links that stand in the properties of canvases. Ask: a message with a button. Links in cards are updated by Obsidian itself.')
      .addDropdown((d) => d.addOptions(LINKS).setValue(s.links).onChange((v) => void this.saveIndex({ links: v as IndexSettings['links'] })));
    el.createDiv({ cls: 'ctools-note', text: 'To change the properties of a canvas, open it and use Obsidian\'s Properties view in the sidebar. Renaming a property in the whole vault passes canvases over: Obsidian would write text into them that breaks the file.' });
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
