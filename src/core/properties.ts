/**
 * What the properties sheet of Canvas Tools shows: a canvas's frontmatter (`metadata.frontmatter`), read
 * only, turned into rows of typed values. `title` heads the sheet; the other properties keep the order
 * they have in the file, under the names they have there.
 */
import { frontmatterOf } from './meta.ts';

export type PropertyItem =
  | { kind: 'text'; text: string }
  | { kind: 'link'; target: string; text: string }
  | { kind: 'url'; target: string; text: string }
  | { kind: 'tag'; text: string }
  /** `text` is the value as written; the view puts it in the reader's own date format. */
  | { kind: 'date'; text: string; time: boolean }
  | { kind: 'check'; on: boolean };
export interface PropertyRow { key: string; items: PropertyItem[] }
export interface CanvasProperties {
  /** 'none': the canvas has no properties. 'empty': it has, but no row to show. 'unreadable': the file is not a canvas. */
  state: 'ok' | 'none' | 'empty' | 'unreadable';
  title: string | null;
  rows: PropertyRow[];
}
export interface PropertyOptions {
  /** Also give properties without a value. */
  showEmpty?: boolean;
  /** Property names to leave out, lower case (hiddenKeys). */
  hidden?: ReadonlySet<string>;
}

/** The names in a comma-separated setting, for `hidden`. */
export function hiddenKeys(setting: string): Set<string> {
  return new Set(setting.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean));
}

/** The sheet for a canvas file's text. `state` says why there are no rows: no frontmatter, or a file that cannot be read. */
export function readProperties(text: string, o: PropertyOptions = {}): CanvasProperties {
  const none = (state: CanvasProperties['state']): CanvasProperties => ({ state, title: null, rows: [] });
  if (!text.trim()) return none('none'); // a canvas just made is an empty file
  let json: unknown;
  try { json = JSON.parse(text); } catch { return none('unreadable'); }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return none('unreadable');
  const entries = Object.entries(frontmatterOf(json as Record<string, unknown>));
  if (!entries.length) return none('none');
  let title: string | null = null;
  const rows: PropertyRow[] = [];
  for (const [key, value] of entries) {
    const k = key.trim().toLowerCase();
    if (o.hidden?.has(k)) continue;
    if (k === 'title' && title === null && typeof value === 'string' && value.trim()) { title = value.trim(); continue; }
    const items = itemsOf(value, k === 'tags' || k === 'tag');
    if (items.length || o.showEmpty) rows.push({ key, items });
  }
  return { state: rows.length ? 'ok' : 'empty', title, rows };
}

function itemsOf(value: unknown, tags: boolean): PropertyItem[] {
  if (tags) {
    const parts = Array.isArray(value) ? value.map(String) : typeof value === 'string' ? value.split(/[,\s]+/) : [];
    return parts.map((t) => t.trim().replace(/^#+/, '')).filter(Boolean).map((t) => ({ kind: 'tag', text: t }));
  }
  return (Array.isArray(value) ? value : [value]).map(itemOf).filter((i): i is PropertyItem => i !== null);
}

const DATE = /^(\d{4})-(\d\d)-(\d\d)(?:[T ]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)?$/;

function itemOf(value: unknown): PropertyItem | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return { kind: 'check', on: value };
  if (typeof value === 'object') return { kind: 'text', text: JSON.stringify(value) };
  const s = String(value).trim();
  if (!s) return null;
  const link = /^\[\[([^|]+?)(?:\|(.+))?\]\]$/.exec(s);
  if (link) return { kind: 'link', target: link[1], text: link[2] ?? linkName(link[1]) };
  if (/^https?:\/\/\S+$/i.test(s)) return { kind: 'url', target: s, text: s.replace(/^https?:\/\//i, '').replace(/\/$/, '') };
  const d = DATE.exec(s);
  if (d && isDay(+d[1], +d[2], +d[3])) return { kind: 'date', text: s, time: d[4] !== undefined };
  return { kind: 'text', text: s };
}

function isDay(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** A link without a name of its own reads as the file's name, its folder and extension left off. */
function linkName(target: string): string {
  const [path, ...heads] = target.split('#');
  const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.(?:canvas|md)$/i, '');
  return [name, ...heads].filter(Boolean).join(' > ');
}
