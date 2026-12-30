/**
 * The keyboard reminder on every canvas: what your pointer and keys do there. A canvas is Obsidian's own view,
 * so nothing here claims a key of it but Escape, and that only while the list is open. The tools have no hotkeys of
 * their own: the ones you gave them in Obsidian are shown, and there is a way to Obsidian's page to set the others.
 */
import { Component, ItemView, Platform, Scope, type KeymapEventHandler, type Plugin } from 'obsidian';
import type { Keys, Row } from '../core/keys.ts';
import { hotkeysOf, openHotkeys, Reminder } from '../shared/reminder.ts';
import type { PortalSettings } from './portal-open.ts';

/** What the list needs to know of the tools. */
export interface ToolKeys { portal: PortalSettings; portals: boolean; ruler: boolean; eraser: boolean; properties: boolean; scroll: boolean; find: boolean }
/** The part of Obsidian's scope that says which keys a view has; not published. */
type Known = Scope & { keys?: { modifiers: string | null; key: string | null }[] };

/** How a portal opens, as it is set. */
export function portalRows({ trigger, newTab }: PortalSettings): Row[] {
  if (trigger === 'never') return [];
  const press = trigger === 'dblclick' ? 'double click' : 'click';
  if (trigger === 'mod') return [['Open a portal', '~Mod+click']];
  return [['Open a portal', `~${press}`], ...(newTab === 'mod' ? [['In a new tab', `~Mod+${press}`]] as Row[] : [])];
}

export class Shortcuts extends Component {
  private readonly plugin: Plugin;
  private readonly tools: () => ToolKeys;
  private readonly shown = new Map<ItemView, { button: HTMLElement; reminder: Reminder }>();
  constructor(plugin: Plugin, tools: () => ToolKeys) { super(); this.plugin = plugin; this.tools = tools; }

  onload(): void {
    if (Platform.isMobile) return;
    const { workspace } = this.plugin.app;
    workspace.onLayoutReady(() => this.refresh());
    this.registerEvent(workspace.on('layout-change', () => this.refresh()));
  }
  onunload(): void {
    for (const { button, reminder } of this.shown.values()) { reminder.close(); button.remove(); }
    this.shown.clear();
  }

  /** The symbol on every open canvas. */
  private refresh(): void {
    const open = new Set(this.plugin.app.workspace.getLeavesOfType('canvas').map((l) => l.view as ItemView));
    for (const [view, { reminder }] of this.shown) if (!open.has(view)) { reminder.close(); this.shown.delete(view); }
    for (const view of open) {
      if (typeof view.addAction !== 'function' || this.shown.has(view)) continue; // a tab not loaded yet
      let escape: { scope: Scope; key: KeymapEventHandler } | null = null;
      const { app } = this.plugin, reminder: Reminder = new Reminder({
        prefix: 'ctools', home: () => view.containerEl, keys: () => this.keys(view), more: () => this.more(),
        turned: (on) => {
          if (escape) { escape.scope.unregister(escape.key); escape = null; }
          if (!on) return;
          const scope = view.scope ??= new Scope(app.scope);
          escape = { scope, key: scope.register([], 'Escape', () => { reminder.close(); return false; }) };
        },
      });
      const button = view.addAction('command', 'Keyboard shortcuts', () => {});
      reminder.adopt(button);
      this.shown.set(view, { button, reminder });
    }
  }

  /** The command, offered while a canvas is in front. */
  toggleActive(checking: boolean): boolean {
    const view = this.plugin.app.workspace.getActiveViewOfType(ItemView), at = view && this.shown.get(view);
    if (at && !checking) at.reminder.toggle();
    return !!at;
  }

  private his(command: string): string[] { return hotkeysOf(this.plugin.app, `${this.plugin.manifest.id}:${command}`); }
  /** The tools that are on, with their commands. */
  private commands(): [what: string, command: string][] {
    const t = this.tools(), portals = t.portals && t.portal.enabled;
    return [...(portals ? [['Open the selected portal', 'open-selected-portal']] : []), ...(t.ruler ? [['Fit all cards', 'fit-all-cards']] : []), ...(t.eraser ? [['Erase lines', 'erase-lines']] : []),
      ...(t.properties ? [['Properties', 'toggle-canvas-properties']] : []), ...(t.scroll ? [['Mouse or trackpad', 'toggle-canvas-scroll-mode']] : [])] as [string, string][];
  }
  private keys(view: ItemView): Keys {
    const t = this.tools(), known = (view.scope as Known | null)?.keys, has = (modifiers: string, key: string) => !known || known.some((k) => k.key === key && k.modifiers === modifiers);
    return [
      t.portals && t.portal.enabled ? portalRows(t.portal) : [],
      [...(has('Shift', '1') ? [['Zoom to fit', 'Shift+1']] as Row[] : []), ...(has('Shift', '2') ? [['Zoom to the selection', 'Shift+2']] as Row[] : []), ['Move the canvas', ' ', '~drag'],
        ...(has('', 'ArrowLeft') ? [['Move the card', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']] as Row[] : [])],
      t.find ? [['Find a card', ...hotkeysOf(this.plugin.app, 'editor:open-search')]] as Row[] : [],
      this.commands().map(([what, id]): Row => [what, ...this.his(id)]),
    ];
  }
  /** Tools without a hotkey: where you can give them one. */
  private more(): { text: string; label: string; act(): void } | null {
    const without = this.commands().filter(([, id]) => !this.his(id).length).map(([what]) => what);
    if (!without.length) return null;
    return { text: without.length > 2 ? 'Ruler, eraser and more' : without.join(', '), label: 'Set keys', act: () => openHotkeys(this.plugin.app, this.plugin.manifest.id) };
  }
}
