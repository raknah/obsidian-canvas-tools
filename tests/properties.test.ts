// What the properties sheet of Canvas Tools shows for a canvas's frontmatter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hiddenKeys, readProperties } from '../src/core/properties.ts';

const canvas = (frontmatter: unknown) => JSON.stringify({ nodes: [], edges: [], metadata: { version: '1.0-1.0', frontmatter } });

test('the title heads the sheet, empty properties are left out, the rest keep their order', () => {
  const p = readProperties(canvas({ title: 'Gallstone Disease', 'author(s)': [], year: '', source: null, type: ['[[concepts]]'], tags: ['medicine', '#hepatobiliary'], created: '2026-08-23' }));
  assert.equal(p.state, 'ok');
  assert.equal(p.title, 'Gallstone Disease');
  assert.deepEqual(p.rows, [
    { key: 'type', items: [{ kind: 'link', target: 'concepts', text: 'concepts' }] },
    { key: 'tags', items: [{ kind: 'tag', text: 'medicine' }, { kind: 'tag', text: 'hepatobiliary' }] },
    { key: 'created', items: [{ kind: 'date', text: '2026-08-23', time: false }] },
  ]);
});

test('empty properties can be shown, and named ones left out whatever their case', () => {
  const text = canvas({ title: 'A', year: '', Status: ['clean'], links: [] });
  assert.deepEqual(readProperties(text, { showEmpty: true }).rows.map((r) => [r.key, r.items.length]), [['year', 0], ['Status', 1], ['links', 0]]);
  assert.deepEqual(readProperties(text, { hidden: hiddenKeys(' status, ,Links ') }).rows, []);
  assert.equal(readProperties(text, { hidden: hiddenKeys('title') }).title, null);
});

test('values: links with and without a name, headings, web addresses, numbers, yes and no, times', () => {
  const p = readProperties(canvas({ a: '[[jaundice.canvas|jaundice]]', b: '[[folder/note#Part]]', c: 'https://example.org/x', d: 0, e: false, f: '2026-08-23T14:05', g: 'see [[x]] later', h: '[[folder/x.canvas]]' }));
  assert.deepEqual(p.rows.map((r) => r.items[0]), [
    { kind: 'link', target: 'jaundice.canvas', text: 'jaundice' },
    { kind: 'link', target: 'folder/note#Part', text: 'note > Part' },
    { kind: 'url', target: 'https://example.org/x', text: 'example.org/x' },
    { kind: 'text', text: '0' },
    { kind: 'check', on: false },
    { kind: 'date', text: '2026-08-23T14:05', time: true },
    { kind: 'text', text: 'see [[x]] later' },
    { kind: 'link', target: 'folder/x.canvas', text: 'x' },
  ]);
});

test('tags written as one string are split; nested lists and objects stay readable', () => {
  const p = readProperties(canvas({ tags: 'renal, #cardio  neuro', o: { a: 1 }, n: [['x', 'y']] }));
  assert.deepEqual(p.rows[0].items.map((i) => (i as { text: string }).text), ['renal', 'cardio', 'neuro']);
  assert.deepEqual(p.rows[1].items, [{ kind: 'text', text: '{"a":1}' }]);
  assert.deepEqual(p.rows[2].items, [{ kind: 'text', text: '["x","y"]' }]);
});

test('only http addresses become web links, and an impossible date stays text', () => {
  const p = readProperties(canvas({ a: 'javascript:alert(1)', b: '2026-13-45', c: 'file:///etc/passwd' }));
  assert.deepEqual(p.rows.map((r) => r.items[0].kind), ['text', 'text', 'text']);
});

test('says which: no properties, all of them empty, or a canvas that cannot be read', () => {
  assert.equal(readProperties('').state, 'none');
  assert.equal(readProperties('{"nodes":[]}').state, 'none');
  assert.equal(readProperties(canvas({})).state, 'none');
  assert.equal(readProperties(canvas({ year: '', links: [] })).state, 'empty');
  assert.equal(readProperties(canvas({ title: 'A' })).state, 'empty');
  assert.equal(readProperties('{"nodes": [').state, 'unreadable');
  assert.equal(readProperties('[]').state, 'unreadable');
});
