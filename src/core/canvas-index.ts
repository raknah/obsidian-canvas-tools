/**
 * The properties of canvases as Obsidian knows those of notes. They stand in the file under
 * `metadata.frontmatter`, where Advanced Canvas put them. Obsidian reads cards and their links itself, but not this, so
 * without help a canvas has no tags or properties in search panes, in Bases or in the graph.
 */
import { frontmatterOf } from './meta.ts';

type Json = Record<string, unknown>;
export interface PropertyLink { key: string; link: string; original: string; displayText?: string }
export interface CanvasCache { frontmatter: Json; frontmatterLinks?: PropertyLink[] }
/** What is remembered of a file between two starts. */
export interface Entry { mtime: number; size: number; fm: Json | null }

const WIKI = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/u, MARKDOWN = /^\[([^\]]*)\]\(<?([^)>]+?)>?\)$/u;

/** A property value that is a link and nothing else, as Obsidian takes them. */
function linkIn(key: string, value: string): PropertyLink | null {
  const text = value.trim(), wiki = WIKI.exec(text);
  if (wiki) return { key, link: wiki[1].trim(), original: value, displayText: wiki[2] ?? wiki[1].trim() };
  const md = MARKDOWN.exec(text);
  if (!md || /^[a-z][a-z0-9+.-]*:/iu.test(md[2])) return null;
  try { return { key, link: decodeURI(md[2]), original: value, displayText: md[1] }; } catch { return null; }
}

const split = (link: string): [path: string, subpath: string] => { const at = link.indexOf('#'); return at < 0 ? [link, ''] : [link.slice(0, at), link.slice(at)]; };
const last = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
/** What a property value links to, without the heading or card behind it; null when it is no link. */
export function linkPath(value: string): string | null { const l = linkIn('', value); return l && split(l.link)[0]; }
export const isWiki = (value: string): boolean => WIKI.test(value.trim());
/** A link led to another path, as Obsidian writes it: the heading is that of `now`, and words of your own stay, but words that were only the old name become the new one. */
export function ledTo(original: string, now: string, path: string): string {
  const l = linkIn('', original);
  if (!l) return original;
  const [old] = split(l.link), to = path + split(linkIn('', now)?.link ?? l.link)[1], words = l.displayText ?? '', wiki = WIKI.exec(original.trim());
  if (wiki) return wiki[2] === undefined ? `[[${to}]]` : `[[${to}|${old.includes('/') && words.trim() === last(old).replace(/(.)\.[^.]+$/u, '$1') ? last(path).replace(/(.)\.[^.]+$/u, '$1') : words}]]`;
  const plain = (p: string): string => p.replace(/\.md$/iu, '');
  const name = words.trim() === last(plain(old)) ? last(plain(path)) : old.includes('/') && words.trim() === plain(old) ? plain(path) : words;
  return `[${name}](${original.includes('](<') ? `<${to}>` : to.replace(/[\\ ]/gu, encodeURIComponent)})`;
}

/** Every link in the properties, with where it stands: `related.2` is the third of `related`. */
export function propertyLinks(fm: Json): PropertyLink[] {
  const out: PropertyLink[] = [];
  const walk = (key: string, v: unknown, deep: number): void => {
    if (typeof v === 'string') { const l = linkIn(key, v); if (l) out.push(l); }
    else if (v && typeof v === 'object' && deep < 6) for (const [k, x] of Object.entries(v)) walk(`${key}.${k}`, x, deep + 1);
  };
  for (const [k, v] of Object.entries(fm)) walk(k, v, 0);
  return out;
}

/** What Obsidian is told about a canvas; null when it has no properties. */
export function cacheOf(fm: Json | null): CanvasCache | null {
  if (!fm || !Object.keys(fm).length) return null;
  const links = propertyLinks(fm);
  return links.length ? { frontmatter: fm, frontmatterLinks: links } : { frontmatter: fm };
}

/** The properties in a canvas file's text, null when it has none or cannot be read. */
export function propertiesIn(text: string): Json | null {
  if (!text.includes('"frontmatter"')) return null; // most of the work is parsing, and this saves it
  try { const fm = frontmatterOf(JSON.parse(text) as Json); return Object.keys(fm).length ? fm : null; } catch { return null; }
}

/** The canvas with these properties, everything else as it was. One that had none gets the version Advanced Canvas writes, so that it can read it too. */
export function withProperties(json: Json, fm: Json): Json {
  const meta = json.metadata && typeof json.metadata === 'object' && !Array.isArray(json.metadata) ? (json.metadata as Json) : { version: '1.0-1.0' };
  return { ...json, metadata: { ...meta, frontmatter: fm } };
}

/** The properties with some links written anew. A place that no longer holds what was read is left alone. */
export function relinked(fm: Json, changes: readonly { reference: PropertyLink; change: string }[]): { fm: Json; done: number } {
  const next = structuredClone(fm);
  let done = 0;
  for (const { reference, change } of changes) {
    const path = place(next, reference.key.split('.'));
    if (!path || path.at[path.name] !== reference.original) continue;
    path.at[path.name] = change;
    done++;
  }
  return { fm: next, done };
}
/** Where a key like `related.2` points. A name may hold dots itself, so the longest name that fits is taken first. */
function place(at: unknown, parts: string[]): { at: Json; name: string } | null {
  if (!at || typeof at !== 'object') return null;
  for (let n = parts.length; n > 0; n--) {
    const name = parts.slice(0, n).join('.');
    if (!Object.hasOwn(at, name)) continue;
    if (n === parts.length) return { at: at as Json, name };
    const deeper = place((at as Json)[name], parts.slice(n));
    if (deeper) return deeper;
  }
  return null;
}

/** Fits on one line. Obsidian does not count null among these, so an object with an empty value is spread out. */
const flat = (v: unknown): boolean => typeof v !== 'object';
/** A canvas as Obsidian writes it: tabs, and every card and line on one line of its own. */
export function canvasText(v: unknown): string { return lines(v).join('\n'); }
function lines(v: unknown): string[] {
  if (v === undefined) return ['null'];
  if (v === null || flat(v)) return [JSON.stringify(v)];
  const list = Array.isArray(v), items = list ? v : Object.values(v as Json).filter((x) => x !== undefined);
  if (items.every(flat)) return [JSON.stringify(v)];
  const keys = list ? null : Object.keys(v as Json).filter((k) => (v as Json)[k] !== undefined);
  const out = [list ? '[' : '{'];
  items.forEach((x, i) => {
    const inner = lines(x);
    if (keys) inner[0] = `${JSON.stringify(keys[i])}:${inner[0]}`;
    if (i < items.length - 1) inner[inner.length - 1] += ',';
    out.push(...inner.map((l) => `\t${l}`));
  });
  out.push(list ? ']' : '}');
  return out;
}

/** What Obsidian's search keeps of a match: where the words stand in the text, and which properties matched. */
export interface Found { content?: unknown[]; properties?: unknown[] }
/**
 * A canvas that matches as a note would: the properties that matched are kept, so that search counts it as a note is counted;
 * where its words stand is left out, since that text stands in no file. `null` stays no match.
 */
export const listed = (found: Found | null): Found | null => found === null ? null : { content: [], properties: found.properties ?? [] };
