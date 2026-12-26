// Pure maths of the canvas auto-resize: which touching cards move when one grows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitted, newOverlaps, pushPlan } from '../src/core/layout.ts';

const box = (id: string, x: number, y: number, width = 100, height = 50) => ({ id, x, y, width, height });

test('a card growing taller pushes the chain of touching cards below it, and nothing else', () => {
  const a = box('a', 0, 0), b = box('b', 0, 60), c = box('c', 10, 120), far = box('far', 0, 400), side = box('side', 300, 60);
  const plan = pushPlan(a, [b, c, far, side], 0, 30);
  assert.deepEqual(Object.fromEntries(plan), { b: { x: 0, y: 90 }, c: { x: 10, y: 150 } });
});

test('growing wider pushes touching cards on the right; height-only growth leaves them', () => {
  const a = box('a', 0, 0), r = box('r', 110, 10);
  assert.deepEqual(Object.fromEntries(pushPlan(a, [r], 40, 0)), { r: { x: 150, y: 10 } });
  assert.equal(pushPlan(a, [r], 0, 40).size, 0);
});

test('a card below but not overlapping horizontally stays put; a shrink pulls the chain up', () => {
  const a = box('a', 0, 0), off = box('off', 120, 55);
  assert.equal(pushPlan(a, [off], 0, 30).size, 0);
  assert.deepEqual(Object.fromEntries(pushPlan(a, [box('b', 0, 60)], 0, -20)), { b: { x: 0, y: 40 } });
});

test('every card moves at most once, even when two chains reach it', () => {
  const a = box('a', 0, 0, 200), b = box('b', 0, 60), c = box('c', 100, 60), d = box('d', 50, 120);
  const plan = pushPlan(a, [b, c, d], 0, 10);
  assert.equal(plan.size, 3);
  assert.deepEqual(plan.get('d'), { x: 50, y: 130 });
});

test('fitting a card keeps its width and its vertical centre', () => {
  assert.deepEqual(fitted(box('a', 10, 100, 300, 200), 120), { ...box('a', 10, 140, 300, 120) });
  assert.deepEqual(fitted(box('a', 10, 140, 300, 120), 200), { ...box('a', 10, 100, 300, 200) });
});

test('only overlaps that the change made or deepened are reported, each pair once', () => {
  const a = box('a', 0, 0), b = box('b', 0, 60), c = box('c', 50, 80), far = box('far', 900, 0);
  assert.deepEqual(newOverlaps([a, b, c, far], [a, b, c, far]), []);
  assert.deepEqual(newOverlaps([a, b, c, far], [{ ...a, height: 70 }, b, c, far]), [['a', 'b']]);
  assert.deepEqual(newOverlaps([a, b, c, far], [a, { ...b, y: 40, height: 60 }, c, far]), [['a', 'b']], 'b and c overlap less than before');
  assert.deepEqual(newOverlaps([a, b], [{ ...a, height: 60 }, b]), [], 'touching is not overlapping');
});
