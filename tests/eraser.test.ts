// The eraser's rules: which lines a pattern matches, and a card's text without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, eraseLines, keepPattern, patternsOf, SOURCE_LINES, type Pattern } from '../src/core/eraser.ts';

const source = compile(SOURCE_LINES.pattern) as RegExp;
const erase = (text: string, rx: RegExp = source) => eraseLines(text, rx).text;

/** Forms taken from your canvases, 2026-12-25. */
const SOURCES = [
  '*MED-401 W13 p4, p7*', '*MED-403 W05 p100-101*', '*MED-404 W03 liver p18, p22, p26, p40*', '*MED-401 W13 p11 + Hoffbrand 22*',
  '*Hoffbrand Ch 6 (Fig 6.1); slides 3.2/8, 3.2/10*', '*No W11 deck: Hoffbrand 15*', '*Not in the W03 slides: ModernEpi Ch 20*',
  '*Not in the slides: Hoffbrand 12-13*', '*Hammer-McPhee 17 Clinical Manifestations, OHCS 07 post-operative hypocalcaemia*',
  '*MED-404 W10 Vaginal bleeding p34 · MED-404 W11-12 Reproductive scenarios p21-24*', '*MED-404 W03 p40; Hammer-McPhee 16 Clinical Manifestations, Table 16–11*',
  '*Computed from MED-403 W13 p90 p92-95*', '*McMaster Textbook of Internal Medicine, Table 11.3-1, not in Hammer-McPhee 16*',
];
/** Lines the first draft would have erased although they say something, or name no source. */
const CONTENT = [
  '*Not in the W09 slides: derived from PAR% = PAR ÷ risk in population (attributable-fraction)*', '*Not in the W09 slides: the integral (inference)*',
  '*MED-404 W03 p44 (slide: >45 urologist, <45 nephrologist; the nephrologist half is not in OHCS); OHCS 11 Haematuria, Fig. 11.4*',
  '*ModernEpi Ch 35, MED-404 W01 Chest pain (normal ECG does not exclude ACS)*', '*Not in the W05 slides: ModernEpi Ch 15, 18, 19 and 21 apply df to specific tests*',
  '*MED-401 W01-02 p17, p124–125; ZPP in Fe deficiency Not in the W01-02 slides: Hoffbrand Ch 3*', '*MED-401 W05 p10; Hoffbrand values, marrow rows Not in the W05 slides: Hoffbrand Ch 3*',
  '*Hammer toe*', '*Eyelash* loss **→** *trichiasis*', '*Lash* extensions', '*Hammer* and *anvil*', '*Not in the nephron*', '*Glutathione*', '*Vinck et al. 2011*',
  '**Hoffbrand 15**', 'MED-401 W13 p4', '*Haem* **→** *Fe²⁺* from *MED-401 W13 p4*',
];

test('the source-line pattern erases lines that only name a source', () => {
  for (const s of SOURCES) assert.equal(erase(`>x\n${s}`), '>x', s);
});
test('the source-line pattern leaves content, remarks and other italics', () => {
  for (const s of CONTENT) assert.equal(erase(`>x\n${s}`), `>x\n${s}`, s);
});

test('a line inside a callout is matched without its quote marks, and the blank line above it goes too', () => {
  assert.equal(erase('>[!cause] A\n>B\n>\n>*MED-401 W13 p4*'), '>[!cause] A\n>B');
  assert.equal(erase('>[!cause] A\n>B\n\n*MED-401 W13 p4*\n'), '>[!cause] A\n>B');
});
test('erasing between two blocks never joins them', () => {
  assert.equal(erase('>[!a] A\n*MED-401 W13 p4*\n>[!b] B'), '>[!a] A\n\n>[!b] B');
  assert.equal(erase('>[!a] A\n\n*MED-401 W13 p4*\n\n>[!b] B'), '>[!a] A\n\n>[!b] B');
  assert.equal(erase('>a\n>*MED-401 W13 p4*\n>b'), '>a\n>b');
});
test('text around the erased line keeps its own blank lines', () => {
  assert.equal(erase('a\n\n\nb\n*MED-401 W13 p4*\nc\n\n'), 'a\n\n\nb\nc\n\n');
});
test('code blocks are never touched, and a longer fence is not closed by a shorter one', () => {
  const code = '````text\n```\nTODO\n```\nTODO\n````';
  assert.equal(erase(`${code}\nTODO`, /TODO/u), code);
});
test('a card that is nothing but matching lines is left alone and counted', () => {
  assert.deepEqual(eraseLines('*MED-401 W13 p1*', source), { text: '*MED-401 W13 p1*', erased: [], whole: true });
});
test('says which lines went', () => {
  assert.deepEqual(eraseLines('a\n>*MED-401 W13 p1*', source), { text: 'a', erased: ['>*MED-401 W13 p1*'], whole: false });
});

test('any pattern works: a match anywhere takes the line, ^ and $ bind to the line without quote marks', () => {
  assert.equal(erase('keep\nTODO check\n> [ ] TODO', compile('TODO') as RegExp), 'keep');
  assert.equal(erase('>%% note %%\nkeep %% x %% this', compile('^%%.*%%$') as RegExp), 'keep %% x %% this');
});
test('/pattern/flags gives flags; g and y are dropped because they make a pattern skip lines', () => {
  assert.equal(erase('todo\nToDo\nx', compile('/todo/gi') as RegExp), 'x');
});
test('a blank line is never a match', () => {
  assert.equal(erase('a\n\nb\nzzz', compile('^z*$') as RegExp), 'a\n\nb');
});
test('an empty or broken pattern is refused with a reason', () => {
  assert.equal(compile('  '), 'The pattern is empty.');
  assert.match(compile('(') as string, /group/i);
});

test('the dropdown lists the built-in patterns first, with your edits, then your own', () => {
  const mine: Pattern = { id: 'p1', name: 'Todos', pattern: 'TODO' };
  assert.deepEqual(patternsOf(undefined).map((p) => p.id), ['sources', 'comments']);
  const list = patternsOf([mine, { id: 'sources', name: 'x', pattern: '^S$' }]);
  assert.deepEqual(list.map((p) => [p.id, p.name, p.pattern]).filter(([id]) => id !== 'comments'), [['sources', 'Source lines', '^S$'], ['p1', 'Todos', 'TODO']]);
});

test('editing a pattern keeps only what differs from the built-in one, so a reset is forgetting it', () => {
  const edited = keepPattern(undefined, { ...SOURCE_LINES, pattern: '^x$' });
  assert.deepEqual(edited.map((p) => [p.id, p.pattern]), [['sources', '^x$']]);
  assert.deepEqual(keepPattern(edited, { ...SOURCE_LINES }), []);
  const mine = keepPattern(keepPattern(edited, { id: 'p1', name: 'A', pattern: 'a' }), { id: 'p1', name: 'B', pattern: 'b' });
  assert.deepEqual(mine.map((p) => [p.id, p.name, p.pattern]), [['sources', 'Source lines', '^x$'], ['p1', 'B', 'b']]);
});
