// SPEC 38.1: styles of cards and lines keep the file format of Advanced Canvas, and lose nothing in it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrowPoints, CARD_STYLES, isOutline, LINE_STYLES, PLAIN_ARROW, styleOf, withStyle } from '../src/core/canvas-styles.ts';
import { fromAdvanced } from '../src/core/canvas-import.ts';

const [border, align, shape] = CARD_STYLES, [, arrow] = LINE_STYLES;

test('a style is read from the file, and one that is not known is drawn as Obsidian does', () => {
  const d = { styleAttributes: { border: 'invisible', textAlign: 'center', shape: 'cloud' } };
  assert.equal(styleOf(d, border), 'invisible');
  assert.equal(styleOf(d, align), 'center');
  assert.equal(styleOf(d, shape), null);
  for (const odd of [undefined, null, [], 'x', 3]) assert.equal(styleOf({ styleAttributes: odd }, border), null);
});

test('changing one style keeps the others, unknown ones too, and leaves the old data alone', () => {
  const d = { id: 'a', extra: { x: 1 }, styleAttributes: { border: 'dashed', other: 7 } };
  const e = withStyle(d, 'textAlign', 'right');
  assert.deepEqual(e, { id: 'a', extra: { x: 1 }, styleAttributes: { border: 'dashed', other: 7, textAlign: 'right' } });
  assert.deepEqual(withStyle(e, 'border', null).styleAttributes, { other: 7, textAlign: 'right' });
  assert.deepEqual(d.styleAttributes, { border: 'dashed', other: 7 });
});

test('every arrow head has corners of its own, and an unknown one is a triangle', () => {
  for (const c of arrow.choices) assert.match(arrowPoints(c.value), /^(-?[\d.]+,-?[\d.]+ ?){3,}$/u);
  assert.equal(arrowPoints('spear'), PLAIN_ARROW);
  assert.equal(isOutline('circle-outline'), true);
  assert.equal(isOutline(null), false);
});

test('settings of Advanced Canvas are taken over as far as they have a place, and nothing is made up', () => {
  assert.deepEqual(fromAdvanced({ defaultTextNodeDimensions: [210, 70], defaultFileNodeDimensions: [400, 400], minNodeSize: 60, defaultTextNodeStyleAttributes: { border: 'invisible', textAlign: 'center' }, edgeHighlightEnabled: true, highlightIncomingEdges: true, disableFontSizeRelativeToZoom: true, hideBackgroundGridWhenInReadonly: true, betterReadonlyEnabled: true }), {
    look: { highlight: 'all', steadyLabels: true, plainWhenLocked: true },
    cards: { enabled: true, width: 210, height: 70, fileWidth: 400, fileHeight: 400, smallest: 60, border: 'invisible', textAlign: 'center' },
  });
  for (const none of [null, undefined, 'x', {}, { defaultTextNodeDimensions: ['a', 2], minNodeSize: -4 }]) assert.deepEqual(fromAdvanced(none), {});
  assert.deepEqual(fromAdvanced({ edgeHighlightEnabled: false }), { look: { highlight: 'off' } });
  assert.deepEqual(fromAdvanced({ edgeHighlightEnabled: true, highlightIncomingEdges: false }), { look: { highlight: 'out' } });
});
