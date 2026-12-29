// Canvas Tools: the reminder on every canvas, what it says, and the keys of Obsidian it leaves alone.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter, obsidian, page, type El } from './adapter.ts';
import { names } from './key-check.ts';

const { Shortcuts, portalRows } = adapter<any>('src/canvas-tools/shortcuts.ts');
const { DEFAULT_PORTAL } = adapter<any>('src/canvas-tools/portal-open.ts');
afterEach(() => { obsidian.Platform.isMobile = false; });

function world(o: { tools?: any; hotkeys?: Record<string, any>; known?: any[]; loaded?: boolean } = {}) {
  const containerEl = page(), opened: string[] = [], buttons: string[] = [];
  const view: any = { containerEl, scope: new obsidian.Scope(), getViewType: () => 'canvas' };
  view.scope.keys = o.known ?? [{ modifiers: 'Shift', key: '1' }, { modifiers: 'Shift', key: '2' }, { modifiers: '', key: 'ArrowLeft' }];
  if (o.loaded !== false) view.addAction = (icon: string) => { buttons.push(icon); return containerEl.createEl('button', { attr: { 'aria-label': 'x' } }); };
  const on: Record<string, () => void> = {}, leaves = [{ view }];
  const app: any = { scope: {}, hotkeyManager: { getHotkeys: (id: string) => o.hotkeys?.[id] }, setting: { open() {}, openTabById: (id: string) => { opened.push(id); return { setQuery: (q: string) => opened.push(q) }; } },
    workspace: { getLeavesOfType: () => leaves, onLayoutReady: (f: () => void) => f(), on: (t: string, f: () => void) => { on[t] = f; }, getActiveViewOfType: () => view } };
  const tools = { portal: DEFAULT_PORTAL, portals: true, ruler: true, eraser: true, properties: true, scroll: true, ...o.tools };
  const s = new Shortcuts({ app, manifest: { id: 'canvas-tools' } }, () => tools); s.onload();
  const list = () => containerEl.querySelector('.ctools-keylist') as El | null;
  return { s, view, containerEl, list, opened, buttons, on, leaves, keys: () => s.keys(view), text: () => (list()?.all() ?? []).map((e) => e.text).filter(Boolean).join(' ') };
}
test('one symbol on every open canvas, once, taken away with the plugin; none on a tab not loaded, nor on a tablet', () => {
  const w = world(); w.on['layout-change'](); assert.deepEqual(w.buttons, ['command']); assert.ok(w.containerEl.querySelector('.ctools-keyspot'));
  w.s.onunload(); assert.equal(w.containerEl.querySelector('.ctools-keyspot'), null);
  assert.deepEqual(world({ loaded: false }).buttons, []);
  obsidian.Platform.isMobile = true; assert.deepEqual(world().buttons, []);
});
test('how a portal opens, as it is set', () => {
  const said = (p: any) => JSON.parse(JSON.stringify(portalRows({ ...DEFAULT_PORTAL, ...p })));
  assert.deepEqual(said({}), [['Open a portal', '~click'], ['In a new tab', '~Mod+click']]);
  assert.deepEqual(said({ trigger: 'dblclick', newTab: 'always' }), [['Open a portal', '~double click']]);
  assert.deepEqual(said({ trigger: 'mod' }), [['Open a portal', '~Mod+click']]);
});
test('only tools that are on, only keys that Obsidian has here, and your own hotkeys', () => {
  const all = names(world().keys()); assert.ok(all.includes('Open a portal') && all.includes('Zoom to fit') && all.includes('Move the card')); assert.ok(!all.includes('Fit all cards'), 'no hotkey is set');
  const less = names(world({ tools: { portals: false }, known: [] }).keys()); assert.deepEqual([...less], ['Move the canvas']);
  const his = world({ hotkeys: { 'canvas-tools:fit-all-cards': [{ modifiers: ['Mod'], key: 'J' }] } }).keys(); assert.ok(names(his).includes('Fit all cards'));
});
test('tools without a hotkey: one quiet line leads to Obsidian\'s page; with all of them set it is gone', () => {
  const w = world(); w.s.toggleActive(false); assert.match(w.text(), /Ruler, eraser and more Set keys/);
  w.list()!.button('Set keys').fire('click'); assert.deepEqual(w.opened, ['hotkeys', 'canvas-tools']); assert.equal(w.list(), null);
  const key = [{ modifiers: ['Mod'], key: 'J' }], set = world({ hotkeys: Object.fromEntries(['open-selected-portal', 'fit-all-cards', 'erase-lines', 'toggle-canvas-properties', 'toggle-canvas-scroll-mode'].map((c) => [`canvas-tools:${c}`, key])) });
  set.s.toggleActive(false); assert.doesNotMatch(set.text(), /Set keys/);
});
test('Escape is claimed only while the list is open', () => {
  const w = world(), escape = () => w.view.scope.keys.filter((k: any) => k.key === 'Escape'); assert.equal(escape().length, 0);
  assert.equal(w.s.toggleActive(true), true); assert.equal(w.list(), null, 'asking whether the command is there opens nothing');
  w.s.toggleActive(false); assert.equal(escape().length, 1); assert.equal(escape()[0].fn(), false); assert.equal(w.list(), null); assert.equal(escape().length, 0);
});
test('a click in the list opens no portal that lies under it', () => {
  const { PortalOpen } = adapter<any>('src/canvas-tools/portal-open.ts'), w = world(); w.s.toggleActive(false);
  const p = Object.create(PortalOpen.prototype); let asked = 0; p.plugin = { app: { workspace: { getLeavesOfType: () => { asked++; return []; }, iterateAllLeaves() { asked++; } } } };
  p.settings = () => DEFAULT_PORTAL; p.down = null;
  assert.equal(p.canvasFromEvent({ target: w.list()!.children[0] }), null); assert.equal(asked, 0);
});
