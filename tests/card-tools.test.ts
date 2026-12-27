// The ruler and the eraser on a stand-in canvas: what they change, what they leave, undo and the backup.
// Real card heights and Obsidian's own undo are checked in Obsidian, not here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter, El, notices, obsidian } from './adapter.ts';

const { Ruler } = adapter<any>('src/canvas-tools/ruler.ts');
const { Eraser } = adapter<any>('src/canvas-tools/eraser.ts');

type Card = { id: string; type?: string; text?: string; x?: number; y?: number; width?: number; height?: number; [k: string]: unknown };
/** `needs`: the height each card's drawn text asks for, its padding and borders included. */
function world(cards: Card[], needs: Record<string, number> = {}, top: Record<string, unknown> = {}) {
  const w: any = { history: [] as string[], pushed: 0, pending: false, saves: 0, files: new Map<string, string>(), order: [] as string[], importData: 0 };
  const nodes = new Map<string, any>();
  const canvas: any = {
    nodes, readonly: false, zoom: 0, zoomBreakpoint: -1.7, config: { minContainerDimension: 50 }, lastNodesInViewport: new Set(), data: top,
    getData: () => ({ ...top, nodes: [...nodes.values()].filter((n) => !n.id.startsWith('acportal||')).map((n) => n.getData()), edges: [{ id: 'e', fromNode: 'a', toNode: 'b' }] }),
    importData() { w.importData++; }, deselectAll() {},
    requestSave() { w.saves++; w.pending = true; },
    requestPushHistory: { run() { if (w.pending) { w.history.push(JSON.stringify(canvas.getData())); w.pending = false; } } },
  };
  for (const c of cards) {
    const { id, type = 'text', x = 0, y = 0, width = 300, height = 200, ...rest } = c;
    const n: any = { id, x, y, width, height, isEditing: false, isAttached: false, canvas, typed: null as string | null, ...(type === 'text' ? { text: c.text ?? '' } : {}),
      getData: () => ({ ...rest, id, type, x: n.x, y: n.y, width: n.width, height: n.height, ...(type === 'text' ? { text: n.text } : {}) }),
      attach() { n.isAttached = true; }, detach() { n.isAttached = false; }, drawn: height, render() { n.drawn = n.height; }, /* as in Obsidian, a card's size on the page follows only when it is drawn */ mountContent() {}, updateBreakpoint() {},
      setText(t: string) { n.text = t; w.order.push('change'); }, moveAndResize(b: any) { Object.assign(n, b); w.order.push('change'); },
      blur() { n.isEditing = false; if (n.typed !== null) { n.text = n.typed; n.typed = null; canvas.requestSave(); } } };
    const style: any = { height: '', setProperty() {}, removeProperty() {}, getPropertyValue: () => '' };
    n.nodeEl = { style };
    n.late = 0;
    const r: any = { text: n.text, parsing: false, cancelRender: null, asyncSections: [], rendered: null, renderExtraMinPx: 500, onResize() {},
      get lastText() { return n.late-- > 0 ? null : r.text; } };
    r.previewEl = { low: false, addClass: (c: string) => { if (c === 'ctools-measuring') r.previewEl.low = true; }, removeClass: (c: string) => { if (c === 'ctools-measuring') r.previewEl.low = false; }, isShown: () => n.isAttached, get clientHeight() { return n.drawn - 2; },
      get scrollHeight() { return n.late > 0 ? 32 : r.previewEl.low ? Math.floor((needs[id] ?? 100) - 2) : Math.max(n.drawn - 2, Math.ceil((needs[id] ?? 100) - 2)); } };
    n.child = { previewMode: { renderer: r } };
    n.renderer = r;
    nodes.set(id, n);
  }
  const file = new obsidian.TFile('year 4/x.canvas');
  (file as any).basename = 'x';
  const view: any = { file, canvas, getViewType: () => 'canvas', addAction: () => new El('button') };
  const app: any = { vault: { configDir: '.obsidian', adapter: { exists: async () => true, mkdir: async () => {}, write: async (p: string, t: string) => { w.order.push('backup'); w.files.set(p, t); await w.onBackup?.(); } } },
    workspace: { getActiveViewOfType: () => view, getLeavesOfType: () => [{ view }], onLayoutReady() {}, on() {} } };
  return Object.assign(w, { nodes, canvas, view, app, plugin: { app }, n: (id: string) => nodes.get(id), backup: () => JSON.parse([...w.files.values()].at(-1) as string) });
}
const ruler = (w: any, left?: () => number) => new Ruler(w.plugin, left);
const eraser = (w: any, pattern = 'TODO', left?: () => number) => new Eraser(w.plugin, () => ({ id: 'p', name: 'Todos', pattern }), left);
const said = () => notices.at(-1) ?? '';
const size = (n: any) => [n.x, n.y, n.width, n.height];

test('ruler: every card gets the height its drawn text asks for, off screen too; width and centre stay', async () => {
  const w = world([{ id: 'a', y: 100, height: 200 }, { id: 'b', x: 900, y: 0, height: 60 }], { a: 118, b: 158 });
  await ruler(w).run(w.view);
  assert.deepEqual([size(w.n('a')), size(w.n('b'))], [[0, 140, 300, 120], [900, -50, 300, 160]]);
  assert.match(said(), /^Fitted 2 cards/);
  assert.equal(w.n('a').isAttached, false, 'a card that was not on screen is taken off again');
  assert.equal(w.n('a').renderer.renderExtraMinPx, 500, 'the renderer is left as it was');
});
test('ruler: text that ends on part of a pixel does not scroll, also when the card stands on half a pixel', async () => {
  const w = world([{ id: 'a' }], { a: 120.4 });
  await ruler(w).run(w.view);
  w.n('a').render();
  const p = w.n('a').renderer.previewEl;
  assert.ok(p.clientHeight >= Math.ceil(118.4) + 1, `${p.clientHeight} for text of 118.4`);
});
test('ruler: a card still being drawn is waited for, not measured at 32 px', async () => {
  const w = world([{ id: 'a' }], { a: 298 });
  w.n('a').late = 6;
  await ruler(w).run(w.view);
  assert.equal(w.n('a').height, 300);
});
test('ruler: a card that never finishes drawing is left as it is, and said so', async () => {
  const w = world([{ id: 'a' }, { id: 'b', x: 900 }], { b: 118 });
  w.n('a').late = 1e9;
  const r = ruler(w); r.patience = 200;
  await r.run(w.view);
  assert.deepEqual([w.n('a').height, w.n('b').height], [200, 120]);
  assert.match(said(), /1 card could not be measured/);
});
test('ruler: cards that fit already are not touched and nothing is saved or backed up', async () => {
  const w = world([{ id: 'a', height: 120 }], { a: 118 });
  await ruler(w).run(w.view);
  assert.deepEqual([w.saves, w.files.size, w.history.length], [0, 0, 0]);
  assert.match(said(), /already fits/);
});
test('ruler: a card one pixel off counts as fitting, since a card on half a pixel can measure one more or less', async () => {
  const w = world([{ id: 'a', height: 121 }, { id: 'b', x: 900, height: 119 }], { a: 118, b: 118 });
  await ruler(w).run(w.view);
  assert.deepEqual([w.n('a').height, w.n('b').height, w.files.size], [121, 119, 0]);
});
test('ruler: pressed again and again it leaves the cards as they are, also those off screen', async () => {
  const w = world([{ id: 'a' }, { id: 'b', x: 900, height: 60 }], { a: 118, b: 158 });
  const r = ruler(w);
  for (let i = 0; i < 3; i++) await r.run(w.view);
  assert.deepEqual([w.n('a').height, w.n('b').height, w.files.size], [120, 160, 1]);
});
test('ruler: never smaller than Obsidian allows', async () => {
  const w = world([{ id: 'a' }], { a: 28 });
  await ruler(w).run(w.view);
  assert.equal(w.n('a').height, 50);
});
test('ruler: overlaps it makes are named and no other card is moved', async () => {
  const w = world([{ id: 'a', text: '>[!cause] **Iron** loss', height: 60 }, { id: 'b', text: '# Anaemia', y: 70, height: 100 }], { a: 200, b: 98 });
  await ruler(w).run(w.view);
  assert.deepEqual(size(w.n('b')), [0, 70, 300, 100]);
  assert.match(said(), /1 pair of cards now overlaps: “Iron loss” and “Anaemia”/);
});

const DEFER = [['ruler', ruler], ['eraser', (w: any, left?: () => number) => eraser(w, 'TODO', left)]] as const;
for (const [name, make] of DEFER) {
  const cards = (): Card[] => [{ id: 'a', text: 'keep\nTODO a' }, { id: 'b', x: 900, text: 'keep\nTODO b' }];
  const changed = (w: any, id: string) => (name === 'ruler' ? w.n(id).height !== 200 : !w.n(id).text.includes('TODO'));

  test(`${name}: one step back undoes the whole action, and what was typed just before keeps a step of its own`, async () => {
    const w = world(cards());
    w.n('a').isEditing = true; w.n('a').typed = 'keep\nTODO a typed';
    await make(w).run(w.view);
    assert.equal(w.history.length, 2);
    const [before, after] = w.history.map((h: string) => JSON.parse(h).nodes);
    assert.equal(before[0].text, 'keep\nTODO a typed');
    assert.deepEqual(before.map((n: any) => n.height), [200, 200]);
    assert.ok(changed(w, 'a') && changed(w, 'b'));
    assert.equal(after.length, 2);
  });
  test(`${name}: the auto-resize of a card just typed in finishes first, so it is not a later step that undo takes instead`, async () => {
    const w = world(cards());
    const end = Date.now() + 80;
    setTimeout(() => { w.n('b').height = 230; w.canvas.requestSave(); }, 50);
    await make(w, () => Math.max(0, end - Date.now())).run(w.view);
    assert.equal(w.pending, false);
    assert.deepEqual([w.history.length, JSON.parse(w.history[0]).nodes[1].height, w.backup().nodes[1].height], [2, 230, 230]);
    assert.ok(changed(w, 'b'));
  });
  test(`${name}: the backup is written before any change and holds unsaved typing and every top-level key`, async () => {
    const top = { metadata: { frontmatter: { tags: ['x'] } }, claude_write: { id: 'w1' } };
    const w = world(cards(), {}, top);
    w.n('a').isEditing = true; w.n('a').typed = 'keep\nTODO typed';
    await make(w).run(w.view);
    assert.deepEqual([w.order[0], w.order.includes('change')], ['backup', true]);
    const b = w.backup();
    assert.deepEqual([b.nodes[0].text, b.nodes[0].height, b.metadata, b.claude_write], ['keep\nTODO typed', 200, top.metadata, top.claude_write]);
    assert.match([...w.files.keys()][0], /^\.obsidian\/plugins\/canvas-tools\/backups\/x-.*\.canvas$/);
  });
  test(`${name}: another canvas opened in the same tab meanwhile is not touched`, async () => {
    const w = world(cards());
    w.onBackup = () => { w.view.file = new obsidian.TFile('year 4/other.canvas'); };
    await make(w).run(w.view);
    assert.equal(w.order.includes('change'), false);
    assert.match(said(), /another canvas/i);
  });
  test(`${name}: a card edited meanwhile keeps the edit and is left; the others are done`, async () => {
    const w = world(cards());
    w.onBackup = () => { w.n('a').text = 'edited TODO'; };
    await make(w).run(w.view);
    assert.deepEqual([w.n('a').text, w.n('a').height, changed(w, 'b')], ['edited TODO', 200, true]);
    assert.match(said(), /1 card changed meanwhile/);
  });
  test(`${name}: a card opened in the editor meanwhile is left`, async () => {
    const w = world(cards());
    w.onBackup = () => { w.n('a').isEditing = true; };
    await make(w).run(w.view);
    assert.deepEqual([w.n('a').text, w.n('a').height, changed(w, 'b')], ['keep\nTODO a', 200, true]);
  });
  test(`${name}: portal content, file cards, groups and edges stay, and the canvas is never re-imported`, async () => {
    const w = world([...cards(), { id: 'acportal||p||a', text: 'x\nTODO' }, { id: 'p', type: 'file', file: 'y.canvas', portal: true, x: 2000 }, { id: 'g', type: 'group', label: 'TODO', x: 3000 }]);
    const kept = () => JSON.stringify(['acportal||p||a', 'p', 'g'].map((id) => w.n(id).getData()).concat(w.canvas.getData().edges));
    const before = kept();
    await make(w).run(w.view);
    assert.equal(kept(), before);
    assert.equal(w.importData, 0);
    assert.ok(changed(w, 'a'));
  });
  test(`${name}: if the backup cannot be written, nothing changes`, async () => {
    const w = world(cards());
    w.onBackup = () => { throw new Error('disk full'); };
    await make(w).run(w.view);
    assert.equal(w.order.includes('change'), false);
    assert.match(said(), /nothing was changed/i);
  });
  test(`${name}: a read-only canvas is refused; a second press while it works does nothing`, async () => {
    const r = world(cards()); r.canvas.readonly = true;
    await make(r).run(r.view);
    assert.equal(r.order.length, 0);
    const w = world(cards()), tool = make(w);
    await Promise.all([tool.run(w.view), tool.run(w.view)]);
    assert.equal(w.files.size, 1);
  });
}

test('eraser: takes matching lines, keeps card sizes, and says how many and with which pattern', async () => {
  const w = world([{ id: 'a', text: '>x\n>TODO 1\n>TODO 2' }, { id: 'b', text: 'y' }]);
  await eraser(w).run(w.view);
  assert.deepEqual([w.n('a').text, w.n('b').text, w.n('a').height], ['>x', 'y', 200]);
  assert.match(said(), /^Erased 2 lines from 1 card \(Todos\)/);
});
test('eraser: a card holding nothing else is left and counted', async () => {
  const w = world([{ id: 'a', text: 'TODO' }]);
  await eraser(w).run(w.view);
  assert.equal(w.n('a').text, 'TODO');
  assert.match(said(), /1 card holds nothing else and was left/);
});
test('eraser: a broken pattern says why and changes nothing', async () => {
  const w = world([{ id: 'a', text: 'TODO\nx' }]);
  await eraser(w, '(').run(w.view);
  assert.equal(w.order.length, 0);
  assert.match(said(), /Todos.*group/is);
});
test('an error halfway through says the canvas is half changed and where the copy is', async () => {
  const w = world([{ id: 'a', text: 'x\nTODO' }, { id: 'b', text: 'y\nTODO' }]);
  w.n('b').setText = () => { throw new Error('gone'); };
  await eraser(w).run(w.view);
  assert.match(said(), /stopped partway.*gone.*backups\/x-/is);
});
test('eraser: the report names the pattern that was used, even if another is chosen meanwhile', async () => {
  const w = world([{ id: 'a', text: 'x\nTODO' }]);
  let now = { id: 'p', name: 'Todos', pattern: 'TODO' };
  const e = new Eraser(w.plugin, () => now);
  w.onBackup = () => { now = { id: 'q', name: 'Other', pattern: 'x' }; };
  await e.run(w.view);
  assert.match(said(), /^Erased 1 line from 1 card \(Todos\)/);
});
test('switched on, every open canvas gets one button, also after a layout change; switched off, they are gone', () => {
  for (const make of [ruler, eraser]) {
    const w = world([]);
    let on = 0, made = 0;
    w.view.addAction = () => { on++; made++; const b = new El('button'); (b as any).remove = () => { on--; }; return b; };
    const tool = make(w);
    tool.onload(); tool.refresh(); tool.refresh();
    assert.deepEqual([on, made], [1, 1]);
    tool.onunload();
    assert.equal(on, 0);
  }
});
