// SPEC 38.2: what a portal shows and where, worked out without Obsidian.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crossings, facing, gather, isPortal, line, picture, type PortalData, type PortalNode } from '../src/core/canvas-portal.ts';

const card = (id: string, x: number, y: number, width = 100, height = 50, more: Partial<PortalNode> = {}): PortalNode => ({ id, type: 'text', text: id, x, y, width, height, ...more });
const portal = (id: string, file: string, x: number, y: number): PortalNode => card(id, x, y, 10, 10, { type: 'file', file, portal: true });
const vault = (files: Record<string, PortalData>) => { const asked: string[] = []; return { asked, read: async (p: string) => { asked.push(p); return files[p] ?? null; } }; };

test('a portal is a card for a canvas that is marked as one', () => {
  assert.equal(isPortal({ type: 'file', file: 'a.canvas', portal: true }), true);
  for (const n of [{ type: 'file', file: 'a.canvas', portal: false }, { type: 'file', file: 'a.md', portal: true }, { type: 'text', portal: true }, { type: 'file', file: 'a.canvas' }]) assert.equal(isPortal(n), false);
});

test('the picture is the content with room around it, wherever it lies on its own canvas', async () => {
  const { read } = vault({ 'a.canvas': { nodes: [card('x', -500, 1000), card('y', 100, 1200, 300, 200)], edges: [{ id: 'e', fromNode: 'x', fromSide: 'right', toNode: 'y', toSide: 'left' }, { id: 'lost', fromNode: 'x', toNode: 'gone' }] } });
  const p = picture('a.canvas', await gather('a.canvas', read))!;
  assert.deepEqual([p.width, p.height], [1000, 500]);
  assert.deepEqual(p.cards.map((c) => [c.id, c.x, c.y, c.depth]), [['x', 50, 50, 0], ['y', 650, 250, 0]]);
  assert.deepEqual(p.lines.map((l) => l.edge.id), ['e']);
});

test('portals in portals are drawn to their real size, and each canvas is read once', async () => {
  const v = vault({ 'a.canvas': { nodes: [portal('p', 'b.canvas', 0, 0), portal('q', 'b.canvas', 2000, 0)] }, 'b.canvas': { nodes: [card('z', 0, 0, 400, 400)] } });
  const p = picture('a.canvas', await gather('a.canvas', v.read))!;
  assert.deepEqual(v.asked.sort(), ['a.canvas', 'b.canvas']);
  assert.deepEqual(p.cards.map((c) => [c.id, c.depth, !!c.open]), [['p', 0, true], ['p/z', 1, false], ['q', 0, true], ['q/z', 1, false]]);
  assert.equal(p.cards[0].width, 500);
  assert.deepEqual([p.cards[1].x, p.cards[1].y, p.cards[1].from], [100, 100, 'b.canvas']);
});

test('canvases that contain each other end', async () => {
  const { read } = vault({ 'a.canvas': { nodes: [portal('p', 'b.canvas', 0, 0), portal('self', 'a.canvas', 0, 900)] }, 'b.canvas': { nodes: [portal('back', 'a.canvas', 0, 0), card('z', 0, 100)] } });
  const p = picture('a.canvas', await gather('a.canvas', read))!;
  assert.deepEqual(p.cards.map((c) => [c.id, !!c.open]), [['p', true], ['p/back', false], ['p/z', false], ['self', false]]);
});

test('a canvas that is missing gives no picture; an empty one and broken cards do no harm', async () => {
  const { read } = vault({ 'e.canvas': {}, 'b.canvas': { nodes: [null, { id: 'n' }, card('ok', 0, 0)] as PortalNode[], edges: 'x' as never }, 'm.canvas': { nodes: [portal('p', 'gone.canvas', 0, 0)] } });
  assert.equal(picture('gone.canvas', await gather('gone.canvas', read)), null);
  assert.deepEqual(picture('e.canvas', await gather('e.canvas', read)), { width: 200, height: 200, cards: [], lines: [] });
  assert.deepEqual(picture('b.canvas', await gather('b.canvas', read))!.cards.map((c) => c.id), ['ok']);
  assert.equal(picture('m.canvas', await gather('m.canvas', read))!.cards[0].open, undefined);
});

test('groups lie under what they hold, the larger under the smaller, and the data is not reordered', async () => {
  const data = { nodes: [card('t', 0, 0), card('small', 0, 0, 200, 200, { type: 'group' }), card('big', 0, 0, 900, 900, { type: 'group' })] };
  const p = picture('a.canvas', new Map([['a.canvas', data]]))!;
  assert.deepEqual(p.cards.map((c) => c.id), ['big', 'small', 't']);
  assert.deepEqual(data.nodes.map((n) => n.id), ['t', 'small', 'big']);
});

test('a line leaves and arrives in the middle of the sides, with the heads the file asks for', () => {
  const a = { x: 0, y: 0, width: 100, height: 100 }, b = { x: 400, y: 0, width: 100, height: 100 };
  assert.equal(facing(a, b), 'right');
  const l = line(a, b, { fromSide: 'right', toSide: 'left' });
  assert.equal(l.d, 'M100,50 L107,50 C250,50 250,50 393,50');
  assert.deepEqual([l.from, l.to, l.middle], [null, { x: 400, y: 50, turn: 90 }, { x: 250, y: 50 }]);
  const none = line(a, b, { fromSide: 'right', toSide: 'left', fromEnd: 'arrow', toEnd: 'none' });
  assert.deepEqual([none.from, none.to], [{ x: 100, y: 50, turn: 270 }, null]);
  assert.match(none.d, /^M107,50 C.* L400,50$/u);
  assert.equal(line(a, b, { fromSide: 'odd' }).d, l.d);
});

test('lines into a portal are read as Advanced Canvas keeps them, nested ones too', () => {
  const edge = { id: 'e', fromNode: 'h', toNode: 'acportal||p||n' }, deep = { id: 'f', fromNode: 'acportal||p||acportal||q||z', toNode: 'h' };
  assert.deepEqual(crossings({ id: 'p', interdimensionalEdges: [edge, deep, null] }).map((c) => [c.from, c.to]), [[{ host: 'h' }, { inside: 'n' }], [{ inside: 'q/z' }, { host: 'h' }]]);
  assert.deepEqual(crossings({ id: 'p' }), []);
});
