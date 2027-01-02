/**
 * Properties and tags of canvases, where Obsidian looks for those of notes: the tag pane, search, Bases, the
 * graph, links to other notes, and the Properties view in the sidebar, where they can be changed.
 *
 * What was read is remembered on this device, so at the next start only canvases that changed are read again. No canvas
 * is written by reading it. A change typed into the Properties view goes through the open canvas, which Obsidian saves.
 * When a note is renamed, links to it in the properties of canvases are updated only after a press on *Update*, or
 * always, or never, as set.
 *
 * Obsidian's *Rename property* for the whole vault writes the start of a note into every file that has the property. In a
 * canvas that would destroy the file, so while it runs canvases have no properties.
 */
import { Component, Notice, parseYaml, stringifyYaml, TFile, type Plugin } from 'obsidian';
import { cacheOf, canvasText, isWiki, ledTo, linkPath, listed, propertiesIn, relinked, withProperties, type CanvasCache, type Entry, type Found, type PropertyLink } from '../core/canvas-index.ts';
import { frontmatterOf } from '../core/meta.ts';
import { after, owner, wrap } from './patch.ts';
import type { View } from './hook.ts';

export interface IndexSettings { enabled: boolean; links: 'ask' | 'always' | 'never' }
/** DEFAULT 'ask': a canvas that is not open is not written to without a press on a button. */
export const DEFAULT_INDEX: Readonly<IndexSettings> = Object.freeze({ enabled: true, links: 'ask' });

type Json = Record<string, unknown>;
interface Change { reference: PropertyLink; change: string }
/** With the note it is about: it may be renamed again, renamed back or deleted before the press. */
interface Held extends Change { to: TFile | null }
interface Updater { iterateReferences(f: (path: string, r: unknown) => void): void; iterateReferencesForFile(path: string, f: (r: unknown) => void): void; applyUpdates(file: TFile, changes: Change[]): Promise<void> }
interface MetadataCache { getCache(path: string): unknown; iterateFileCache(f: (path: string, cache: unknown) => unknown): void; isUserIgnored?(path: string): boolean; linkUpdaters?: Record<string, Updater>; queueFileForLinkResolution?(f: TFile): void; trigger(name: string, ...a: unknown[]): void }
interface CanvasIndex { get(f: TFile): { caches: unknown; embeds: { file: string; subpath?: string }[] } | null }

const STORE = 'canvas-tools-properties', isCanvas = (path: string): boolean => path.toLowerCase().endsWith('.canvas');

export class IndexCanvases extends Component {
  private readonly plugin: Plugin;
  private readonly settings: () => IndexSettings;
  private readonly undo: (() => void)[] = [];
  private entries = new Map<string, Entry>();
  private readonly caches = new Map<string, CanvasCache>();
  /** Links handed to Obsidian, so that the ones it hands back can be told from links in cards. */
  private readonly ours = new WeakSet<object>();
  /** Above 0 while Obsidian must not see properties of canvases. */
  private hidden = 0;
  private live = false;
  /** By the file, not its path: a canvas may be renamed or moved itself before the press. */
  private readonly held = new Map<TFile, Held[]>();
  /** The open question, and what it asks about. */
  private question: { notice: Notice; asked: [TFile, Held[]][] } | null = null;
  private timer = 0;
  private saveTimer = 0;
  constructor(plugin: Plugin, settings: () => IndexSettings) { super(); this.plugin = plugin; this.settings = settings; }

  private get cache(): MetadataCache { return this.plugin.app.metadataCache as unknown as MetadataCache; }

  onload(): void {
    this.live = true;
    this.remembered();
    this.patch();
    const { workspace, vault } = this.plugin.app;
    workspace.onLayoutReady(() => {
      if (!this.live) return;
      this.patchCanvasIndex();
      this.patchViews();
      this.registerEvent(vault.on('create', (f) => { if (f instanceof TFile && f.extension === 'canvas') void this.read([f]); }));
      this.registerEvent(vault.on('modify', (f) => { if (f instanceof TFile && f.extension === 'canvas') void this.read([f]); }));
      this.registerEvent(vault.on('delete', (f) => { this.set(f.path, null); if (this.held.size) this.soon(); }));
      this.registerEvent(vault.on('rename', (f, old) => {
        const e = this.entries.get(old), c = this.caches.get(old);
        this.entries.delete(old); this.caches.delete(old);
        if (e) this.entries.set(f.path, e);
        if (c) this.caches.set(f.path, c);
        if (e) this.saveSoon();
        if (this.held.size) this.soon();
      }));
      void this.start();
    });
  }
  onunload(): void {
    this.live = false;
    window.clearTimeout(this.timer); window.clearTimeout(this.saveTimer);
    for (const f of this.undo.splice(0).reverse()) f();
    const files = [...this.caches.keys()].flatMap((p) => this.plugin.app.vault.getFileByPath(p) ?? []);
    this.caches.clear(); this.entries.clear();
    for (const f of files) { this.cache.trigger('changed', f, '', {}); this.cache.queueFileForLinkResolution?.(f); }
  }

  // ---- reading ----------------------------------------------------------------------------------

  private remembered(): void {
    const saved = this.plugin.app.loadLocalStorage(STORE) as { v?: number; files?: Record<string, Entry> } | null;
    if (saved?.v !== 1 || !saved.files) return;
    for (const [path, e] of Object.entries(saved.files)) { this.entries.set(path, e); const c = cacheOf(e.fm); if (c) this.keep(path, c); }
  }
  private keep(path: string, c: CanvasCache): void { this.caches.set(path, c); for (const l of c.frontmatterLinks ?? []) this.ours.add(l); }
  private saveSoon(): void {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      try { this.plugin.app.saveLocalStorage(STORE, { v: 1, files: Object.fromEntries(this.entries) }); }
      catch (e) { console.warn('Canvas Tools: the properties of canvases could not be remembered; they are read again at the next start', e); }
    }, 2000);
  }

  private async start(): Promise<void> {
    const files = this.plugin.app.vault.getFiles().filter((f) => f.extension === 'canvas'), here = new Set(files.map((f) => f.path));
    for (const p of [...this.entries.keys()]) if (!here.has(p)) this.set(p, null);
    await this.read(files.filter((f) => { const e = this.entries.get(f.path); return e?.mtime !== f.stat.mtime || e.size !== f.stat.size; }));
    // Links are looked up once all is known; those of canvases that did not change were not, at this start.
    for (const p of this.caches.keys()) { const f = this.plugin.app.vault.getFileByPath(p); if (f) this.cache.queueFileForLinkResolution?.(f); }
  }

  /** A few at a time, with room for everything else between them. */
  private async read(files: TFile[]): Promise<void> {
    let since = performance.now();
    for (const f of files) {
      if (!this.live) return;
      try {
        const text = await this.plugin.app.vault.cachedRead(f);
        if (!this.live) return;
        this.set(f.path, { mtime: f.stat.mtime, size: f.stat.size, fm: propertiesIn(text) }, f, text);
      } catch (e) { console.warn(`Canvas Tools: could not read the properties of ${f.path}`, e); }
      if (performance.now() - since > 12) { await new Promise((go) => { window.setTimeout(go, 0); }); since = performance.now(); }
    }
  }

  private set(path: string, e: Entry | null, file?: TFile, text = ''): void {
    const before = JSON.stringify(this.entries.get(path)?.fm ?? null), known = this.entries.has(path);
    if (e) this.entries.set(path, e); else this.entries.delete(path);
    if (e || known) this.saveSoon();
    if (before === JSON.stringify(e?.fm ?? null)) return;
    const c = cacheOf(e?.fm ?? null);
    if (c) this.keep(path, c); else this.caches.delete(path);
    if (!file) return;
    this.cache.trigger('changed', file, text, c ?? {});
    this.cache.queueFileForLinkResolution?.(file);
  }

  // ---- telling Obsidian -------------------------------------------------------------------------

  private known(path: string): CanvasCache | undefined { return this.hidden ? undefined : this.caches.get(path); }

  private patch(): void {
    const { app } = this.plugin, cache = this.cache, known = (p: string) => this.known(p);
    this.undo.push(
      wrap(cache, 'getCache', (before) => function (this: unknown, path: string) { return (isCanvas(path) && known(path)) || before.call(this, path); }),
      wrap(cache, 'iterateFileCache', (before) => ((self) => function (this: unknown, f: (p: string, c: unknown) => unknown) {
        let stop = false;
        // Advanced Canvas leaves its own entries for canvases in Obsidian's cache on disk; with ours they would count twice.
        before.call(this, (p: string, c: unknown) => (isCanvas(p) ? false : (stop = f(p, c) === true)));
        if (!stop && !self.hidden) for (const [p, c] of self.caches) if (!cache.isUserIgnored?.(p) && f(p, c) === true) return;
      })(this)),
      // See the head of this file.
      ...(['renameProperty', 'deleteProperty'] as const).map((n) => wrap(app.fileManager, n, (before) => ((self) => async function (this: unknown, ...a: unknown[]) {
        self.hidden++;
        try { return await before.apply(this, a); } finally { self.hidden--; }
      })(this))),
    );
  }

  /** Links in properties count as links of the canvas: in the graph, in backlinks, and when a note is renamed. */
  private patchCanvasIndex(): void {
    const up = this.cache.linkUpdaters?.canvas;
    if (up) this.undo.push(
      wrap(up, 'iterateReferencesForFile', (before) => ((self) => function (this: unknown, path: string, f: (r: unknown) => void) {
        before.call(this, path, f);
        for (const l of self.known(path)?.frontmatterLinks ?? []) f(l);
      })(this)),
      wrap(up, 'applyUpdates', (before) => ((self) => async function (this: unknown, file: TFile, changes: Change[]) {
        const mine = changes.filter((c) => self.ours.has(c.reference)), rest = changes.filter((c) => !self.ours.has(c.reference));
        if (mine.length) self.hold(file, mine);
        if (rest.length) await before.call(this, file, rest);
      })(this)),
    );
    const core = (this.plugin.app as unknown as { internalPlugins?: { getEnabledPluginById?(id: string): { index?: CanvasIndex } | null } }).internalPlugins?.getEnabledPluginById?.('canvas')?.index;
    // The backlinks pane reads a canvas's cards itself; given the links as if they were cards, it lists the canvas.
    if (core) this.undo.push(wrap(core, 'get', (before) => ((self) => function (this: unknown, file: TFile) {
      const at = before.call(this, file) as ReturnType<CanvasIndex['get']>, links = self.known(file.path)?.frontmatterLinks;
      return at && links ? { ...at, embeds: [...at.embeds, ...links.map((l) => ({ file: l.link, subpath: '' }))] } : at;
    })(this)));
  }

  // ---- search and the Properties view -----------------------------------------------------------

  private readonly seen = new WeakSet<object>();
  private patchViews(): void {
    const { workspace } = this.plugin.app;
    const look = () => {
      for (const l of workspace.getLeavesOfType('file-properties')) this.patchProperties(l.view);
      for (const l of workspace.getLeavesOfType('search')) this.patchSearch(l.view);
    };
    this.registerEvent(workspace.on('layout-change', look));
    this.registerEvent(workspace.on('active-leaf-change', look));
    look();
  }

  /** A canvas is found by its tags and properties too, listed without an excerpt of its text since that stands in no card. */
  private patchSearch(view: object): void {
    const start = owner(view, 'startSearch');
    if (!start || this.seen.has(start)) return;
    this.seen.add(start);
    const queries = (q: object | null | undefined): void => {
      const proto = q && owner(q, 'match');
      if (!proto || this.seen.has(proto)) return;
      this.seen.add(proto);
      this.undo.push(wrap(proto, 'match', (before) => ((self) => function (this: unknown, file: TFile, text: string) {
        const found = before.call(this, file, text);
        if (found !== null || file.extension !== 'canvas' || !self.known(file.path)) return found;
        let all = ''; // empty when the query asks for no text
        if (text) try { all = ((JSON.parse(text) as { nodes?: { text?: string }[] }).nodes ?? []).map((n) => n.text ?? '').join('\n\n'); } catch { return found; }
        const asNote = { path: file.path, name: file.name, basename: file.basename, extension: 'md', stat: file.stat };
        return listed(before.call(this, asNote, all) as Found | null);
      })(this)));
    };
    queries((view as { searchQuery?: object }).searchQuery);
    // The query is made inside, and matched in later turns.
    this.undo.push(after(start, 'startSearch', (self: { searchQuery?: object }) => queries(self.searchQuery)));
  }

  /** The Properties view takes the text of a note; a canvas's properties are given to it in that form. */
  private patchProperties(view: object): void {
    const proto = owner(view, 'saveFrontmatter');
    if (!proto || this.seen.has(proto)) return;
    this.seen.add(proto);
    const canvas = (f: TFile | null | undefined): f is TFile => f?.extension === 'canvas';
    this.undo.push(
      wrap(proto, 'isSupportedFile', (before) => function (this: unknown, f: TFile) { return canvas(f) || before.call(this, f); }),
      wrap(proto, 'updateFrontmatter', (before) => function (this: unknown, f: TFile, text: string) {
        if (!canvas(f)) return before.call(this, f, text);
        const fm = propertiesIn(text);
        return before.call(this, f, fm ? `---\n${stringifyYaml(fm)}---\n` : '');
      }),
      wrap(proto, 'saveFrontmatter', (before) => ((self) => function (this: { file?: TFile; modifyingFile?: TFile }, fm: Json) {
        if (!canvas(this.file)) return before.call(this, fm);
        if (this.file === this.modifyingFile && !self.write(this.file, () => parseYaml(stringifyYaml(fm)) as Json ?? {})) new Notice('Open this canvas to change its properties.');
        return undefined;
      })(this) as never),
    );
    // Already showing a canvas: let it read again.
    const v = view as { file?: TFile; onFileChange?(f: TFile): unknown; modifyingFile?: TFile | null };
    if (canvas(v.file)) { v.modifyingFile = v.file; void v.onFileChange?.(v.file); }
  }

  /** Change the properties of a canvas that is open, and let Obsidian save it. False when it is not open. */
  private write(file: TFile, change: (fm: Json) => Json): boolean {
    const c = this.plugin.app.workspace.getLeavesOfType('canvas').map((l) => l.view as unknown as View).find((v) => v.file === file && v.canvas?.data)?.canvas;
    if (!c?.data) return false;
    c.data = withProperties(c.data, change(frontmatterOf(c.data)));
    c.requestSave();
    return true;
  }

  // ---- a note was renamed -----------------------------------------------------------------------

  private hold(file: TFile, changes: Change[]): void {
    if (this.settings().links === 'never') return;
    this.held.set(file, [...(this.held.get(file) ?? []), ...changes.map((c) => ({ ...c, to: this.leadsTo(c.change, file) }))]);
    this.soon();
  }
  private soon(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { if (this.settings().links === 'always') void this.update(); else this.ask(); }, 400);
  }
  private leadsTo(link: string, from: TFile): TFile | null { const p = linkPath(link); return p ? this.plugin.app.metadataCache.getFirstLinkpathDest(p, from.path) : null; }
  /** The link as it must be now. What was held is right as long as it still leads to its note. */
  private present(file: TFile, { reference: { original }, change, to }: Held): string {
    if (!to || this.leadsTo(change, file) === to) return change;
    if (this.leadsTo(original, file) === to) return original; // renamed back
    return ledTo(original, change, this.plugin.app.metadataCache.fileToLinktext(to, file.path, isWiki(original)));
  }
  /** Lets go of what needs no update any more: the canvas or the note was deleted, or the note has its first name again. */
  private sift(): void {
    const there = (f: TFile): boolean => this.plugin.app.vault.getFileByPath(f.path) === f;
    for (const [file, all] of [...this.held]) {
      const left = there(file) ? all.filter((c) => !c.to || (there(c.to) && this.present(file, c) !== c.reference.original)) : [];
      if (!left.length) this.held.delete(file); else if (left.length < all.length) this.held.set(file, left);
    }
  }
  /** One question at a time, for everything that waits: a second rename takes the first question's place. */
  private ask(): void {
    this.sift();
    const open = this.question;
    if (open && open.asked.length === this.held.size && open.asked.every(([f, c]) => this.held.get(f) === c)) return; // it asks just that
    open?.notice.hide(); this.question = null;
    if (!this.held.size) return; // answered since, or nothing left to do
    const asked = [...this.held], n = asked.length, box = createFragment();
    box.createDiv({ text: `${n === 1 ? 'One canvas still has' : `${n} canvases still have`} the old name in ${n === 1 ? 'its' : 'their'} properties.` });
    const row = box.createDiv({ cls: 'ctools-ask' });
    const notice = new Notice(box, 0);
    this.question = { notice, asked };
    row.createEl('button', { cls: 'mod-cta', text: 'Update' }).addEventListener('click', () => void this.update());
    row.createEl('button', { text: 'Leave them' }).addEventListener('click', () => { notice.hide(); for (const [f, c] of asked) if (this.held.get(f) === c) this.held.delete(f); });
  }
  private async update(): Promise<void> {
    this.question?.notice.hide(); this.question = null;
    this.sift();
    const all = [...this.held];
    this.held.clear();
    let done = 0;
    for (const [file, changes] of all) {
      const { path } = file;
      const change = (fm: Json): Json => { const r = relinked(fm, changes.map((c) => ({ ...c, change: this.present(file, c) }))); done += r.done; return r.fm; };
      try {
        if (this.write(file, change)) continue;
        await this.plugin.app.vault.process(file, (text) => {
          const json = JSON.parse(text) as Json, before = done, fm = change(frontmatterOf(json));
          return done === before ? text : canvasText(withProperties(json, fm));
        });
      } catch (e) { console.error(`Canvas Tools: ${path}`, e); new Notice(`The links in the properties of ${path} were not updated: ${(e as Error).message}`, 10000); }
    }
    if (done) new Notice(`${done === 1 ? '1 link' : `${done} links`} updated in the properties of canvases.`);
  }
}
