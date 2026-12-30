// Smoke test of the built bundle with a stub 'obsidian' module: it loads, registers what it should, and writes nothing.
// It does not prove anything renders in Obsidian.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const TOOLS = fileURLToPath(new URL('../dist', import.meta.url));

/** A stub Obsidian for the Canvas Tools bundle; `files` is the vault adapter's content, `writes` records every write. */
function toolsHarness(files: Record<string, string>, dir = TOOLS, theme = '') {
  const calls: string[] = [];
  const writes: string[] = [];
  let saved: unknown = null;
  class Base { constructor(..._a: unknown[]) {} }
  class Component {
    onload() {} onunload() {}
    load() { this.onload(); } unload() { this.onunload(); }
    register() {} registerEvent() {} registerObsidianProtocolHandler() {} registerDomEvent() {} registerInterval() {}
    addChild<T extends Component>(c: T): T { calls.push(`child:${c.constructor.name}`); c.load(); return c; }
    removeChild<T extends Component>(c: T): T { calls.push(`unchild:${c.constructor.name}`); c.unload(); return c; }
  }
  const adapter = {
    exists: async (p: string) => p in files,
    read: async (p: string) => files[p],
    write: async (p: string) => { writes.push(p); },
  };
  class Plugin extends Component {
    manifest = { id: 'some-id', name: 'Some name' };
    app = { loadLocalStorage: () => null, saveLocalStorage() {}, metadataCache: {}, fileManager: {}, vault: { configDir: '.obsidian', adapter, getConfig: () => theme, on: () => ({}) }, workspace: { onLayoutReady: () => calls.push('onLayoutReady'), getLeavesOfType: () => [], on: () => ({}) } };
    async loadData() { return null; }
    async saveData(d: unknown) { saved = d; calls.push('saveData'); }
    addCommand(c: { id: string }) { calls.push(`command:${c.id}`); }
    registerHoverLinkSource() {}
    addSettingTab(t: { name?: string }) { calls.push(t.name ? `settings:${t.name}` : 'settings'); }
    registerEditorExtension() { calls.push('editor-extension'); }
  }
  const obsidian = { Platform: {}, Plugin, Component, requireApiVersion: () => true, PluginSettingTab: Base, Setting: Base, Modal: Base, Notice: Base, TextFileView: Base, setIcon() {}, debounce: (f: unknown) => f, editorInfoField: {} };
  const mod = { exports: {} as Record<string, unknown> };
  const req = (name: string) => {
    if (name === 'obsidian') return obsidian;
    if (name === '@codemirror/view') return { EditorView: { updateListener: { of: (f: unknown) => f } }, ViewPlugin: { fromClass: () => ({}) } };
    throw new Error(`unexpected require ${name}`);
  };
  const activeDocument = { createElement: () => ({ getContext: () => null }), body: null };
  runInNewContext(readFileSync(join(dir, 'main.js'), 'utf-8'), { module: mod, exports: mod.exports, require: req, console, activeDocument, window: {}, document: { body: { removeClass() {}, toggleClass() {} } } });
  const P = mod.exports.default as new () => { onload(): Promise<void>; data: Record<string, unknown>; setPortal(on: boolean): void };
  return { plugin: new P(), calls, writes, saved: () => saved };
}

test('Canvas Tools: loads with every tool on, registers its commands once, and writes no file', { skip: !existsSync(join(TOOLS, 'main.js')) && 'run npm run build first' }, async () => {
  const h = toolsHarness({});
  await h.plugin.onload();
  assert.deepEqual(h.calls.sort(), ['child:CanvasHook', 'child:CanvasPropertiesTool', 'child:Eraser', 'child:Find', 'child:IndexCanvases', 'child:Look', 'child:PortalOpen', 'child:Portals', 'child:Ruler', 'child:ScrollMode', 'child:Shortcuts', 'command:erase-lines', 'command:find-card', 'command:fit-all-cards', 'command:open-selected-portal', 'command:show-shortcuts', 'command:toggle-canvas-properties', 'command:toggle-canvas-scroll-mode', 'command:toggle-portal',
    'editor-extension', 'editor-extension', ...Array(8).fill('onLayoutReady'), 'settings']);
  assert.deepEqual(h.writes, []);
  // Turning a tool off unloads it; turning it on again loads a fresh one.
  h.plugin.setPortal(false);
  h.plugin.setPortal(true);
  assert.deepEqual(h.calls.filter((c) => c.includes('PortalOpen')), ['child:PortalOpen', 'unchild:PortalOpen', 'child:PortalOpen']);
  const manifest = JSON.parse(readFileSync(join(TOOLS, 'manifest.json'), 'utf-8'));
  assert.equal(manifest.id, 'canvas-tools');
  assert.equal(manifest.isDesktopOnly, false); // since 0.6.0
});

test('Canvas Tools: first start copies portal and resize settings from the SRS plugin\'s data.json, read only', { skip: !existsSync(join(TOOLS, 'main.js')) && 'run npm run build first' }, async () => {
  const old = { folder: 'year 4/_srs', subjects: { x: 1 }, portal: { trigger: 'dblclick' }, resize: { maxWidth: 520 } };
  const h = toolsHarness({ '.obsidian/plugins/canvas-srs/data.json': JSON.stringify(old) });
  await h.plugin.onload();
  assert.deepEqual(JSON.parse(JSON.stringify(h.saved())), { portal: { trigger: 'dblclick' }, resize: { maxWidth: 520 }, migratedFrom: 'canvas-srs' });
  assert.deepEqual(h.writes, []); // saveData goes to its own data.json through Obsidian; the SRS file is only read
});

test('Canvas Tools: no old settings means defaults and nothing saved', { skip: !existsSync(join(TOOLS, 'main.js')) && 'run npm run build first' }, async () => {
  const h = toolsHarness({ '.obsidian/plugins/canvas-srs/data.json': JSON.stringify({ folder: 'x' }) });
  await h.plugin.onload();
  assert.equal(h.saved(), null);
  assert.deepEqual(JSON.parse(JSON.stringify(h.plugin.data)), {});
});
