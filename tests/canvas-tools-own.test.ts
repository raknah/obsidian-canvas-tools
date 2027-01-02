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
  // As Obsidian finds a note by a link, with the shortest name that leads to it: its name, else its whole path.
  const bare = (p: string) => p.replace(/\.md$/u, ''), named = (link: string) => [...tf.values()].filter((f) => [bare(f.path), bare(f.path.split('/').pop()!), f.path.split('/').pop()!, f.path].includes(link));
  const on: Record<string, ((f: unknown, old?: string) => void)[]> = {};
  const metadataCache: any = { getFirstLinkpathDest: (link: string) => named(link)[0] ?? null, fileToLinktext: (f: TFile, _from: string, short = true) => { const n = f.path.split('/').pop()!, s = named(bare(n)).length === 1 ? n : f.path; return short ? bare(s) : s; }, getCache: (p: string) => (p.endsWith('.md') ? native[p] : tf.has(p) ? {} : null), iterateFileCache: (f: (p: string, c: unknown) => unknown) => { for (const [p, c] of Object.entries(native)) if (f(p, c) === true) return; }, isUserIgnored: () => false, linkUpdaters: { canvas: updater }, queueFileForLinkResolution() {}, trigger() {} };
  // As Obsidian does it (read in 1.16.2): the start of a note is put before the text of every file whose cache has the property.
  const fileManager = { renameProperty: async (from: string, to: string) => { for (const p of tf.keys()) { const fm = metadataCache.getCache(p)?.frontmatter; if (fm && Object.hasOwn(fm, from)) await process({ path: p }, (t) => `---\n${to}: 1\n---\n${t}`); } } };
  const view = { file: tf.get(o.open ?? ''), canvas: o.open ? { data: JSON.parse(files[o.open]), requestSave() { files[o.open!] = JSON.stringify(this.data); seen.push('saved by Obsidian'); } } : undefined };
  const app: any = { metadataCache, fileManager, internalPlugins: { getEnabledPluginById: () => ({ index: { get: () => ({ caches: {}, embeds: [] }) } }) }, loadLocalStorage: (k: string) => stored[k] ?? null, saveLocalStorage: (k: string, v: unknown) => { stored[k] = v; },
    vault: { getFiles: () => [...tf.values()], getFileByPath: (p: string) => tf.get(p) ?? null, cachedRead: async (f: { path: string }) => files[f.path], process, on: (n: string, f: () => void) => { (on[n] ??= []).push(f); return {}; } },
    workspace: { onLayoutReady: (f: () => void) => f(), getLeavesOfType: (t: string) => (t === 'canvas' && o.open ? [{ view }] : []), on: () => ({}) } };
  const { IndexCanvases } = adapter<{ IndexCanvases: new (...a: unknown[]) => any }>('src/canvas-tools/index-canvases.ts');
  const index = new IndexCanvases({ app }, () => ({ enabled: true, links: o.links ?? 'ask' }));
  index.onload(); await new Promise((r) => setTimeout(r, 20));
  /** A file gets another path and stays the same file; without one it is deleted. */
  const move = (from: string, to?: string) => { const f = tf.get(from)!; tf.delete(from); if (to) { f.path = to; tf.set(to, f); } for (const g of on[to ? 'rename' : 'delete'] ?? []) g(f, from); };
  return { files, app, index, seen, updater, tf, move };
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
/** Questions as they stand on the screen: each with its text, its buttons, and whether it was taken away. */
async function asking(f: (asked: { text: string; gone: boolean; press(name: string): void }[]) => Promise<void>) {
  const plain = obsidian.Notice, asked: any[] = [];
  obsidian.Notice = class { gone = false; text: string; box: any; constructor(t: any) { this.box = t; this.text = typeof t === 'string' ? t : t.textContent; asked.push(this); } hide() { this.gone = true; } press(name: string) { this.box.button(name).click(); } };
  try { await f(asked); } finally { obsidian.Notice = plain; }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
test('two renames before the press leave one question, which speaks for both, and Update does both', async () => {
  const v = await vault({ 'a.canvas': canvas({ up: '[[old]]' }), 'b.canvas': canvas({ up: '[[old]]' }) });
  await asking(async (asked) => {
    await renamed(v, 'a.canvas'); await wait(450);
    await renamed(v, 'b.canvas'); await wait(450);
    assert.deepEqual(asked.map((q) => q.gone), [true, false]);
    assert.match(asked[1].text, /^2 canvases still have/u);
    asked[1].press('Update'); await wait(20);
    for (const p of ['a.canvas', 'b.canvas']) assert.deepEqual(JSON.parse(v.files[p]).metadata.frontmatter, { up: '[[new]]' }, p);
    assert.equal(asked[1].gone, true); assert.match(asked[2].text, /^2 links updated/u);
    // An answer speaks only for what was asked: what came since is asked for itself, and nothing waiting is no question.
    asked.length = 0;
    await renamed(v, 'a.canvas'); await wait(450);
    await renamed(v, 'b.canvas'); asked[0].press('Leave them'); await wait(450);
    assert.match(asked[1].text, /^One canvas still has/u);
    asked[1].press('Update'); await wait(20); const n = asked.length;
    await renamed(v, 'a.canvas'); await v.index.update(); await wait(450);
    assert.ok(!asked.slice(n).some((q) => /still ha/u.test(q.text)));
  });
});
/** As Obsidian: what a rename changes is worked out from the names that still lead to the file, so only the first rename is told. */
const told = (v: Awaited<ReturnType<typeof vault>>, path: string, changes: Record<string, string>) => {
  const refs: any[] = []; v.updater.iterateReferencesForFile(path, (r) => refs.push(r));
  return v.updater.applyUpdates(v.tf.get(path), refs.filter((r) => changes[r.original]).map((reference) => ({ reference, change: changes[reference.original] })));
};
const props = (v: Awaited<ReturnType<typeof vault>>, path: string) => JSON.parse(v.files[path]).metadata.frontmatter;
test('a note renamed again before the press: the canvas gets the name it has then', async () => {
  const v = await vault({ 'c.canvas': canvas({ up: '[[A#part|my words]]', list: ['[the note](A.md)', '[A](A.md)'], path: '[[x/A|A]]' }), 'x/A.md': '' });
  await asking(async (asked) => {
    v.move('x/A.md', 'x/B.md'); await told(v, 'c.canvas', { '[[A#part|my words]]': '[[B#part|my words]]', '[the note](A.md)': '[the note](B.md)', '[A](A.md)': '[B](B.md)', '[[x/A|A]]': '[[B|B]]' }); await wait(450);
    v.move('x/B.md', 'y/C c.md'); await wait(450);
    assert.equal(asked.length, 1, 'still the one question'); assert.equal(asked[0].gone, false);
    asked[0].press('Update'); await wait(20);
    assert.deepEqual(props(v, 'c.canvas'), { up: '[[C c#part|my words]]', list: ['[the note](C%20c.md)', '[C c](C%20c.md)'], path: '[[C c|C c]]' });
  });
});
test('a note renamed back to its first name needs nothing: the question goes, and nothing is written', async () => {
  const v = await vault({ 'c.canvas': canvas({ up: '[[A]]' }), 'A.md': '' }), before = v.files['c.canvas'];
  await asking(async (asked) => {
    v.move('A.md', 'B.md'); await told(v, 'c.canvas', { '[[A]]': '[[B]]' }); await wait(450);
    v.move('B.md', 'A.md'); await wait(450);
    assert.equal(asked.length, 1); assert.equal(asked[0].gone, true);
    await v.index.update(); assert.equal(v.files['c.canvas'], before);
  });
});
test('a folder renamed twice before the press, and a note in it deleted: one link follows, the other stays', async () => {
  const v = await vault({ 'c.canvas': canvas({ up: '[[one/N]]', gone: '[[one/Old]]' }), 'one/N.md': '', 'other/N.md': '', 'one/Old.md': '' });
  await asking(async (asked) => {
    for (const n of ['N', 'Old']) v.move(`one/${n}.md`, `two/${n}.md`);
    await told(v, 'c.canvas', { '[[one/N]]': '[[two/N]]', '[[one/Old]]': '[[two/Old]]' }); await wait(450);
    for (const n of ['N', 'Old']) v.move(`two/${n}.md`, `three/${n}.md`);
    v.move('three/Old.md'); await wait(450);
    asked.at(-1)!.press('Update'); await wait(20);
    assert.deepEqual(props(v, 'c.canvas'), { up: '[[three/N]]', gone: '[[one/Old]]' });
    assert.match(asked.at(-1)!.text, /^1 link updated/u); assert.deepEqual(asked.slice(0, -1).map((q) => q.gone), asked.slice(0, -1).map(() => true));
  });
});
test('a canvas that was itself renamed or moved before the press still gets its links, and one deleted is passed over', async () => {
  const v = await vault({ 'a.canvas': canvas({ up: '[[old]]' }), 'c.canvas': canvas({ up: '[[old]]' }) }), f = v.tf.get('a.canvas')! as { path: string };
  await renamed(v, 'a.canvas'); await renamed(v, 'c.canvas');
  // Obsidian keeps the file and changes its path; another canvas may have taken the old one.
  v.files['to/b.canvas'] = v.files['a.canvas']; v.files['a.canvas'] = canvas({ up: '[[old]]' }); const other = v.files['a.canvas'];
  f.path = 'to/b.canvas'; v.tf.set('to/b.canvas', f as never); v.tf.set('a.canvas', new TFile('a.canvas') as never); v.tf.delete('c.canvas');
  const gone = v.files['c.canvas'];
  await v.index.update();
  assert.deepEqual(JSON.parse(v.files['to/b.canvas']).metadata.frontmatter, { up: '[[new]]' });
  assert.equal(v.files['a.canvas'], other); assert.equal(v.files['c.canvas'], gone);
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

test('a portal drawn anew keeps what was drawn, and draws what was waiting, half drawn or failed', async () => {
  const P = El.prototype as any, { render } = obsidian.MarkdownRenderer ?? {}, said = console.error;
  const more = { detach: P.remove, setCssProps() {}, after(this: El, e: El) { const p = this.parent!; e.remove(); e.parent = p; p.children.splice(p.children.indexOf(this) + 1, 0, e); } };
  Object.assign(P, more);
  Object.defineProperty(P, 'parentNode', { configurable: true, get() { return this.parent; } }); Object.defineProperty(P, 'nextSibling', { configurable: true, get() { return this.nextElementSibling; } });
  const eyes: any[] = [], drawn: string[] = [], held: (() => void)[] = []; let fail = true;
  const Eye = class { f: any; els = new Set<El>(); constructor(f: any) { this.f = f; eyes.push(this); } observe(e: El) { this.els.add(e); } unobserve(e: El) { this.els.delete(e); } disconnect() { this.els.clear(); } };
  obsidian.MarkdownRenderer = { ...obsidian.MarkdownRenderer, render: async (_a: unknown, text: string, el: El) => { drawn.push(text); if (text === 'slow' && !held.length) await new Promise<void>((r) => held.push(r)); if (text === 'fails' && fail) throw new Error('no'); el.createEl('p', { text }); } };
  const at = (id: string, text: string, y: number) => ({ id, type: 'text', text, x: 0, y, width: 100, height: 50 });
  const json = { nodes: [at('1', 'done', 0), at('2', 'slow', 100), at('3', 'fails', 200), at('4', 'unseen', 900)], edges: [] };
  const tf: any = new TFile('b.canvas'), on: Record<string, (f: unknown) => void> = {}; tf.stat = { mtime: 1, size: 1 };
  const app = { vault: { on: (n: string, f: any) => { on[n] = f; }, getFileByPath: (p: string) => (p === 'b.canvas' ? tf : null), cachedRead: async () => JSON.stringify(json) }, workspace: { trigger() {} } };
  const { Portals } = adapter<{ Portals: new (...a: unknown[]) => any }>('src/canvas-tools/portals.ts');
  const wrapperEl = page(), canvasEl = wrapperEl.createDiv(); canvasEl.win = { IntersectionObserver: Eye };
  const host: any = { id: 'p', canvas: { wrapperEl, canvasEl, zoom: 0, zoomBreakpoint: -3, selection: new Set() }, nodeEl: canvasEl.createDiv(), initialized: true, x: 0, y: 0, width: 10, height: 10, zIndex: 1, getData: () => ({ id: 'p', type: 'file', file: 'b.canvas', portal: true, x: 0, y: 0, width: 10, height: 10 }), resize(s: object) { Object.assign(host, s); } };
  const see = async (most: number) => { const eye = eyes.at(-1); eye.f([...eye.els].slice(0, most).map((target) => ({ target, isIntersecting: true }))); await wait(60); };
  const shown = () => canvasEl.querySelectorAll('.canvas-node-content').map((e: El) => e.textContent);
  try {
    console.error = () => {};
    const p = new Portals({ app }, { add() {}, remove() {} }); p.onload(); p.drawn(host); await wait(60);
    await see(3);
    assert.deepEqual(shown(), ['done', '', '', '']);
    json.nodes[0].x = 10; tf.stat.mtime = 2; fail = false; on.modify(tf); await wait(250);   // saved in another tab
    assert.equal(eyes.at(-1).els.size, 3, 'all but the one that is done are waited for again');
    held[0](); await wait(20); await see(3);
    assert.deepEqual(shown(), ['done', 'slow', 'fails', 'unseen']);
    assert.equal(drawn.filter((t) => t === 'done').length, 1, 'what was drawn is not drawn twice');
  } finally { console.error = said; obsidian.MarkdownRenderer.render = render; for (const k of [...Object.keys(more), 'parentNode', 'nextSibling']) delete P[k]; }
});

test('the bar of the search goes when its tab shows another canvas, and takes nothing from where you type', () => {
  const { Find } = adapter<{ Find: new (...a: unknown[]) => any }>('src/canvas-tools/find.ts');
  const on: Record<string, () => void> = {}, cards = (...ids: string[]) => new Map(ids.map((id) => [id, { id, x: 0, y: 0, width: 10, height: 10, nodeEl: new El() }])), went: string[] = [];
  const c: any = { nodes: cards('a', 'b'), getData() { return { nodes: [...this.nodes.keys()].map((id) => ({ id, type: 'text', text: `word ${id}` })) }; }, wrapperEl: new El(), selectOnly(n: { id: string }) { went.push(n.id); }, zoomToBbox() {} };
  const v: any = { canvas: c, file: new TFile('1.canvas'), contentEl: page() }, f = new Find({ app: { workspace: { on: (n: string, g: () => void) => { on[n] = g; return {}; } } } }, { add() {}, remove() {} });
  f.onload(); f.open(v);
  const bar = v.contentEl.querySelector('.ctools-find'), input = bar.querySelector('input'); input.type('word');
  on['layout-change'](); on['file-open']();
  assert.ok(v.contentEl.querySelector('.ctools-find'), 'the same file: the bar stays'); assert.deepEqual(went, ['a']);
  c.nodes = cards('x', 'y', 'z'); v.file = new TFile('2.canvas'); const title = v.contentEl.createEl('input'); title.focus();
  on['file-open']();
  assert.equal(v.contentEl.querySelector('.ctools-find'), null); assert.equal(f.bars.size, 0); assert.equal(title.ownerDocument.activeElement, title);
  f.open(v); const again = v.contentEl.querySelector('.ctools-find'); again.querySelector('input').type('word');
  assert.match(again.textContent, /1 of 3/u);
  v.file = null; on['layout-change'](); assert.equal(f.bars.size, 0, 'a tab that was closed');
});

test('new cards: each canvas gets its own sizes back when this is turned off', () => {
  const { NewCards, DEFAULT_NEW_CARDS } = adapter<any>('src/canvas-tools/new-cards.ts');
  const c = { config: { minContainerDimension: 100 } }, open = [c], n = new NewCards({ add() {}, remove() {}, canvases: () => open }, () => DEFAULT_NEW_CARDS);
  n.canvas(c); n.canvas(c); assert.equal(c.config.minContainerDimension, 50);
  n.onunload(); assert.equal(c.config.minContainerDimension, 100);
});
