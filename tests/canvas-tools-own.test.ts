// SPEC 38: what Canvas Tools does since it took over from Advanced Canvas, with Obsidian's own functions played by stubs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { after, owner, wrap } from '../src/canvas-tools/patch.ts';
import { adapter, El, notices, obsidian, page, TFile } from './adapter.ts';

test('a wrapped function is given back, also when another plugin wrapped it since', () => {
  class A { n(x: number) { return x; } }
  const plain = A.prototype.n, a = new A();
  const off = wrap(A.prototype, 'n', (before) => function (this: unknown, x: number) { return (before.call(this, x) as number) + 1; } as never);
  assert.equal(a.n(1), 2);
  const mine = A.prototype.n;
  A.prototype.n = function (this: A, x: number) { return mine.call(this, x) * 10; };
  assert.equal(a.n(1), 20);
  off();
  assert.equal(a.n(1), 10); // ours is only passed through now
  A.prototype.n = mine; off();
  assert.equal(A.prototype.n, plain);
  assert.doesNotThrow(wrap(null, 'n', () => () => 0)); assert.doesNotThrow(wrap({}, 'gone', () => () => 0));
  assert.equal(owner(a, 'n'), A.prototype);
});

test('an error of ours never reaches Obsidian', () => {
  const o = { f: () => 7 }, said = console.error; console.error = () => {};
  try { after(o, 'f', () => { throw new Error('ours'); }); assert.equal(o.f(), 7); } finally { console.error = said; }
});

const canvas = (fm: object, nodes: object[] = []) => `${JSON.stringify({ nodes, edges: [], metadata: { version: '1.0-1.0', frontmatter: fm } })}`;
async function vault(files: Record<string, string>, o: { links?: string; open?: string; native?: Record<string, object> } = {}) {
  notices.length = 0;
  const tf = new Map(Object.keys(files).map((p) => [p, Object.assign(new TFile(p), { stat: { mtime: 1, size: files[p].length } })])), stored: Record<string, unknown> = {}, seen: string[] = [];
  const process = async (f: { path: string }, g: (t: string) => string) => { files[f.path] = g(files[f.path]); };
  const native: Record<string, object> = { ...Object.fromEntries([...tf.keys()].filter((p) => p.endsWith('.md')).map((p) => [p, { frontmatter: { topic: 1 } }])), ...o.native };
  const updater = { iterateReferencesForFile: (_p: string, f: (r: unknown) => void) => f({ link: 'in a card' }), applyUpdates: async (_f: unknown, c: unknown[]) => { seen.push(`cards ${c.length}`); } };
  const metadataCache: any = { getCache: (p: string) => (p.endsWith('.md') ? native[p] : tf.has(p) ? {} : null), iterateFileCache: (f: (p: string, c: unknown) => unknown) => { for (const [p, c] of Object.entries(native)) if (f(p, c) === true) return; }, isUserIgnored: () => false, linkUpdaters: { canvas: updater }, queueFileForLinkResolution() {}, trigger() {} };
  // As Obsidian does it (read in 1.16.2): the start of a note is put before the text of every file whose cache has the property.
  const fileManager = { renameProperty: async (from: string, to: string) => { for (const p of tf.keys()) { const fm = metadataCache.getCache(p)?.frontmatter; if (fm && Object.hasOwn(fm, from)) await process({ path: p }, (t) => `---\n${to}: 1\n---\n${t}`); } } };
  const view = { file: tf.get(o.open ?? ''), canvas: o.open ? { data: JSON.parse(files[o.open]), requestSave() { files[o.open!] = JSON.stringify(this.data); seen.push('saved by Obsidian'); } } : undefined };
  const app: any = { metadataCache, fileManager, internalPlugins: { getEnabledPluginById: () => ({ index: { get: () => ({ caches: {}, embeds: [] }) } }) }, loadLocalStorage: (k: string) => stored[k] ?? null, saveLocalStorage: (k: string, v: unknown) => { stored[k] = v; },
    vault: { getFiles: () => [...tf.values()], getFileByPath: (p: string) => tf.get(p) ?? null, cachedRead: async (f: { path: string }) => files[f.path], process, on: () => ({}) },
    workspace: { onLayoutReady: (f: () => void) => f(), getLeavesOfType: (t: string) => (t === 'canvas' && o.open ? [{ view }] : []), on: () => ({}) } };
  const { IndexCanvases } = adapter<{ IndexCanvases: new (...a: unknown[]) => any }>('src/canvas-tools/index-canvases.ts');
  const index = new IndexCanvases({ app }, () => ({ enabled: true, links: o.links ?? 'ask' }));
  index.onload(); await new Promise((r) => setTimeout(r, 20));
  return { files, app, index, seen, updater, tf };
}

test('Rename property in the whole vault leaves every canvas as it was', async () => {
  const files = { 'a.canvas': canvas({ topic: 'x', tags: ['t'] }), 'n.md': 'note' }, before = files['a.canvas'];
  const v = await vault(files);
  assert.deepEqual(v.app.metadataCache.getCache('a.canvas').frontmatter, { topic: 'x', tags: ['t'] });
  await v.app.fileManager.renameProperty('topic', 'subject');
  assert.equal(v.files['a.canvas'], before);
  assert.equal(v.files['n.md'], '---\nsubject: 1\n---\nnote');
  assert.ok(v.app.metadataCache.getCache('a.canvas').frontmatter, 'and is known again after it');
  // The stand-in does harm without the guard; else this test would prove nothing.
  v.index.onunload(); v.app.metadataCache.getCache = () => ({ frontmatter: { topic: 1 } });
  await v.app.fileManager.renameProperty('topic', 'z');
  assert.notEqual(v.files['a.canvas'], before);
});

test('a canvas is counted once, also when Advanced Canvas left it in the cache, and not at all once this is off', async () => {
  const v = await vault({ 'a.canvas': canvas({ tags: ['t'] }), 'b.canvas': '{}', 'broken.canvas': '{"frontmatter"', 'n.md': '' }, { native: { 'a.canvas': { frontmatter: { tags: ['old'] } } } });
  const all = () => { const out: string[] = []; v.app.metadataCache.iterateFileCache((p: string, c: { frontmatter: { tags?: string[] } }) => { out.push(`${p} ${c.frontmatter.tags ?? ''}`); }); return out; };
  assert.deepEqual(all(), ['n.md ', 'a.canvas t']);
  const first: string[] = []; v.app.metadataCache.iterateFileCache((p: string) => { first.push(p); return true; });
  assert.deepEqual(first, ['n.md']);
  v.index.onunload();
  assert.equal(v.app.metadataCache.getCache('a.canvas').frontmatter, undefined);
});

const renamed = (v: Awaited<ReturnType<typeof vault>>, path: string) => {
  const refs: unknown[] = []; v.updater.iterateReferencesForFile(path, (r) => refs.push(r));
  return v.updater.applyUpdates(v.tf.get(path), refs.map((reference) => ({ reference, change: '[[new]]' })));
};
test('after a rename a closed canvas waits for a press; links in cards stay Obsidian’s', async () => {
  const v = await vault({ 'a.canvas': canvas({ up: '[[old]]', keep: 'x' }, [{ id: '1', odd: { deep: [1] } }]) }), before = v.files['a.canvas'];
  await renamed(v, 'a.canvas'); await new Promise((r) => setTimeout(r, 450));
  assert.deepEqual(v.seen, ['cards 1']);
  assert.equal(v.files['a.canvas'], before);
  assert.equal(notices.length, 1);
  await v.index.update();
  assert.deepEqual(JSON.parse(v.files['a.canvas']), { ...JSON.parse(before), metadata: { version: '1.0-1.0', frontmatter: { up: '[[new]]', keep: 'x' } } });
});
test('set to never, nothing is written or asked; set to always, an open canvas is saved by Obsidian itself', async () => {
  const never = await vault({ 'a.canvas': canvas({ up: '[[old]]' }) }, { links: 'never' }), before = never.files['a.canvas'];
  await renamed(never, 'a.canvas'); await new Promise((r) => setTimeout(r, 450));
  assert.equal(never.files['a.canvas'], before); assert.equal(notices.length, 0);
  const always = await vault({ 'a.canvas': canvas({ up: '[[old]]' }) }, { links: 'always', open: 'a.canvas' });
  await renamed(always, 'a.canvas'); await new Promise((r) => setTimeout(r, 450));
  assert.deepEqual(always.seen, ['cards 1', 'saved by Obsidian']);
  assert.deepEqual(JSON.parse(always.files['a.canvas']).metadata.frontmatter, { up: '[[new]]' });
});

test('the settings page: three groups, every tool with a switch, what waits says so, and a way back to the defaults', async () => {
  const { ToolsSettingTab } = adapter<{ ToolsSettingTab: new (...a: unknown[]) => any }>('src/canvas-tools/settings.ts');
  const { DEFAULT_LOOK } = adapter<{ DEFAULT_LOOK: object }>('src/canvas-tools/look.ts');
  const on = { enabled: true };
  const p: any = { data: { look: { highlight: 'off' } }, waiting: false, saves: 0, hasPlugin: () => p.waiting, conflicts: () => [], async saveSettings() { p.saves++; }, pattern: () => ({ name: 'x' }), scrollMode: null,
    portalSettings: () => ({ ...on, trigger: 'click', newTab: 'never', dragTolerance: 6 }), resizeSettings: () => ({ ...on, width: 'off', maxWidth: 400 }), scrollSettings: () => on, propertiesSettings: () => ({ ...on, start: 'last' }), rulerSettings: () => on, eraserSettings: () => on, findSettings: () => on, indexSettings: () => ({ ...on, links: 'ask' }),
    lookSettings: () => ({ ...DEFAULT_LOOK, ...p.data.look }), cardSettings: () => ({ ...on, width: 210, height: 70, border: 'invisible', textAlign: 'center' }), setLook() {}, setCards() {} };
  const tab = new ToolsSettingTab({}, p); tab.containerEl = page();
  tab.display();
  const text = () => tab.containerEl.textContent as string, cards = (): El[] => tab.containerEl.querySelectorAll('.ctools-card');
  assert.deepEqual(tab.containerEl.querySelectorAll('.ctools-group').map((e: El) => e.text), ['Cards and lines', 'Getting around', 'Text and properties']);
  assert.equal(cards().length, 10);
  assert.match(text(), /210 × 70, no border, centred/u);
  assert.doesNotMatch(text(), /Advanced Canvas/u);
  await tab.back('look'); assert.deepEqual({ ...p.data.look }, { enabled: true });
  p.waiting = true; tab.display();
  assert.match(text(), /Advanced Canvas is on/u);
  assert.equal(cards().filter((e) => /Waits/u.test(e.textContent)).length, 5);
  p.waiting = false; obsidian.Platform.isMobile = true;
  try { tab.display(); assert.equal(cards().length, 10); assert.match(text(), /Scroll mode cannot be done on Android\. It is for a mouse wheel or a trackpad\. Move the canvas with a finger/u); } finally { obsidian.Platform.isMobile = false; }
});

test('Advanced Canvas turned on or off while Obsidian runs is noticed at once, not at the next change of layout', async () => {
  const { default: P } = adapter<{ default: new (app: unknown) => any }>('src/canvas-tools/main.ts');
  const plugins: any = { enabledPlugins: new Set<string>(), plugins: {}, async enablePlugin(id: string) { this.plugins[id] = {}; return true; }, async disablePlugin(id: string) { delete this.plugins[id]; } };
  const own = plugins.enablePlugin, app: any = { plugins, metadataCache: {}, fileManager: {}, loadLocalStorage: () => null, saveLocalStorage() {}, vault: { configDir: '.obsidian', adapter: { exists: async () => false }, on: () => ({}), getFiles: () => [] }, workspace: { onLayoutReady() {}, getLeavesOfType: () => [], on: () => ({}) }, internalPlugins: { getEnabledPluginById: () => null } };
  const p = new P(app), undo: (() => void)[] = [], tick = () => new Promise((r) => setTimeout(r, 0));
  p.registerHoverLinkSource = () => {}; p.register = (f: () => void) => { undo.push(f); };
  await p.onload(); notices.length = 0;
  assert.equal(p.waiting, false);
  await plugins.enablePlugin('other'); await tick(); assert.equal(p.waiting, false);
  assert.equal(await plugins.enablePlugin('advanced-canvas'), true); await tick();
  assert.equal(p.waiting, true); assert.equal(p.portals, null); assert.equal(p.look, null); assert.equal(p.index, null);
  await plugins.disablePlugin('advanced-canvas'); await tick();
  assert.equal(p.waiting, true, 'open canvases still hold its changes'); assert.equal(notices.length, 1);
  for (const f of undo) f();
  assert.equal(plugins.enablePlugin, own);
});

test('a portal shows its text as long as Obsidian shows that of its own cards, whose limit you can move', async () => {
  const { Portals } = adapter<{ Portals: new (...a: unknown[]) => any }>('src/canvas-tools/portals.ts');
  const p = new Portals({ app: { vault: { on() {} } } }, { add() {}, remove() {} }), wrapperEl = page(), at = (zoom: number, more = {}) => { p.frame({ wrapperEl, zoom, ...more }); return wrapperEl.hasClass('ctools-far'); };
  assert.equal(at(-2, { zoomBreakpoint: -3 }), false);
  assert.equal(at(-3, { zoomBreakpoint: -3 }), true);
  assert.equal(at(-4, { zoomBreakpoint: -3, screenshotting: true }), false, 'an exported picture has all the text');
  wrapperEl.addClass('mod-zoomed-out');
  assert.equal(at(-1), true, 'without that limit, Obsidian’s class decides');
});

test('going to a card: much around it on a computer, less on a phone, never less than the card', () => {
  const { goToCard } = adapter<{ goToCard: (c: unknown, id: string) => boolean }>('src/canvas-tools/find.ts');
  const go = (w: number, h: number, width: number) => { let b: any; goToCard({ wrapperEl: { clientWidth: w, clientHeight: h }, nodes: new Map([['a', { x: 0, y: 0, width, height: 100 }]]), selectOnly() {}, zoomToBbox(x: unknown) { b = x; } }, 'a'); return Math.round(b.maxX - b.minX); };
  assert.deepEqual([go(1500, 900, 200), go(402, 700, 200), go(402, 700, 2000)], [1100, 503, 2300]);
  assert.equal(goToCard({ nodes: new Map() }, 'gone'), false);
});

test('every command has an icon, for the bar of the phone', async () => {
  const { default: P } = adapter<{ default: new (app: unknown) => any }>('src/canvas-tools/main.ts');
  const app = { metadataCache: {}, fileManager: {}, loadLocalStorage: () => null, saveLocalStorage() {}, vault: { configDir: '.obsidian', adapter: { exists: async () => false }, on: () => ({}), getFiles: () => [] }, workspace: { onLayoutReady() {}, getLeavesOfType: () => [], on: () => ({}) } };
  const p = new P(app), all: { id: string; icon?: string }[] = []; p.registerHoverLinkSource = () => {}; p.addCommand = (c: { id: string }) => { all.push(c); };
  await p.onload();
  assert.equal(all.length, 8); for (const c of all) assert.ok(c.icon, c.id);
});
