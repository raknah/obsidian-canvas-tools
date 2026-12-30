/**
 * A portal as a picture: another canvas drawn inside its card, read only. This works out where everything
 * goes; src/canvas-tools/portals.ts puts it on the screen. The picture never becomes cards of the canvas it is shown in,
 * so nothing of it can end up in that canvas's file.
 *
 * The room around the content and the smallest size are Advanced Canvas's, so a portal keeps the size it has in the file.
 */
export interface PortalNode { id: string; type?: string; x: number; y: number; width: number; height: number; color?: string; text?: string; file?: string; subpath?: string; url?: string; label?: string; portal?: unknown; styleAttributes?: unknown; background?: string }
export interface PortalEdge { id: string; fromNode: string; fromSide?: string; fromEnd?: string; toNode: string; toSide?: string; toEnd?: string; color?: string; label?: string; styleAttributes?: unknown }
export interface PortalData { nodes?: PortalNode[]; edges?: PortalEdge[] }
export interface Rect { x: number; y: number; width: number; height: number }
export type Side = 'top' | 'right' | 'bottom' | 'left';

export const PADDING = 50, SMALLEST = 200;

/** A card of the picture, at its place inside the portal. `from` is the canvas it is in; `open` says its own content is drawn as well.
 *  `depth`: 0 in the canvas itself, 1 in a portal in it, and so on. What is deeper lies on top. */
export interface DrawnCard extends Rect { id: string; node: PortalNode; from: string; depth: number; open?: boolean }
export interface LineEnd { x: number; y: number; turn: number }
export interface Line { d: string; from: LineEnd | null; to: LineEnd | null; middle: { x: number; y: number } }
export interface DrawnLine extends Line { edge: PortalEdge; depth: number }
export interface Picture { width: number; height: number; cards: DrawnCard[]; lines: DrawnLine[] }

const good = (n: PortalNode): boolean => !!n && typeof n.id === 'string' && [n.x, n.y, n.width, n.height].every(Number.isFinite);
const nodesOf = (d: PortalData): PortalNode[] => (Array.isArray(d.nodes) ? d.nodes.filter(good) : []);
export const isPortal = (n: { portal?: unknown; type?: string; file?: string }): boolean => !!n.portal && n.type === 'file' && !!n.file?.toLowerCase().endsWith('.canvas');

/** The canvases a portal to `path` needs, itself included. `read` gives null for one that is missing or broken. */
export async function gather(path: string, read: (path: string) => Promise<PortalData | null>): Promise<Map<string, PortalData>> {
  const all = new Map<string, PortalData>(), next = [path], seen = new Set<string>();
  while (next.length) {
    const p = next.pop()!;
    if (seen.has(p)) continue;
    seen.add(p);
    const data = await read(p);
    if (!data) continue;
    all.set(p, data);
    for (const n of nodesOf(data)) if (isPortal(n)) next.push(n.file!);
  }
  return all;
}

/** The picture of `path`, or null when it cannot be read. A canvas that contains itself, by whatever way, is drawn once and then left as a frame. */
export function picture(path: string, all: ReadonlyMap<string, PortalData>, above: readonly string[] = []): Picture | null {
  const data = all.get(path);
  if (!data) return null;
  const nodes = nodesOf(data), inner = new Map<string, Picture>();
  const sized = nodes.map((n): PortalNode => {
    if (!isPortal(n) || n.file === path || above.includes(n.file!)) return n;
    const p = picture(n.file!, all, [...above, path]);
    if (!p) return n;
    inner.set(n.id, p);
    return { ...n, width: p.width, height: p.height };
  });
  const left = Math.min(...sized.map((n) => n.x)), top = Math.min(...sized.map((n) => n.y));
  const right = Math.max(...sized.map((n) => n.x + n.width)), bottom = Math.max(...sized.map((n) => n.y + n.height));
  if (!sized.length) return { width: SMALLEST, height: SMALLEST, cards: [], lines: [] };
  const dx = PADDING - left, dy = PADDING - top;
  const cards: DrawnCard[] = [], lines: DrawnLine[] = [], at = new Map<string, Rect>(), depth = above.length;
  // A group in a larger group is drawn after it, as in Obsidian.
  const size = (n: PortalNode) => (n.type === 'group' ? n.width * n.height : 0);
  for (const n of sized.sort((a, b) => size(b) - size(a))) {
    const card: DrawnCard = { id: n.id, node: n, from: path, depth, x: n.x + dx, y: n.y + dy, width: n.width, height: n.height };
    at.set(n.id, card);
    const p = inner.get(n.id);
    if (p) card.open = true;
    cards.push(card);
    if (!p) continue;
    for (const c of p.cards) cards.push({ ...c, id: `${n.id}/${c.id}`, x: c.x + card.x, y: c.y + card.y });
    for (const l of p.lines) lines.push({ ...l, ...moved(l, card.x, card.y) });
  }
  for (const e of Array.isArray(data.edges) ? data.edges : []) {
    const a = at.get(e.fromNode), b = at.get(e.toNode);
    if (a && b) lines.push({ edge: e, depth, ...line(a, b, e) });
  }
  return { width: Math.max(SMALLEST, right - left + 2 * PADDING), height: Math.max(SMALLEST, bottom - top + 2 * PADDING), cards, lines };
}

const TURN: Record<Side, number> = { top: 180, bottom: 0, left: 90, right: 270 };
const OUT: Record<Side, [number, number]> = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
const isSide = (s: unknown): s is Side => typeof s === 'string' && s in TURN;
const n2 = (n: number): string => String(Math.round(n * 100) / 100);

/** The side of `a` that looks towards `b`, for a line that does not say. */
export function facing(a: Rect, b: Rect): Side {
  const dx = b.x + b.width / 2 - a.x - a.width / 2, dy = b.y + b.height / 2 - a.y - a.height / 2;
  return Math.abs(dx) * a.height > Math.abs(dy) * a.width ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
}

const middleOf = (r: Rect, s: Side): { x: number; y: number } => ({
  x: s === 'left' ? r.x : s === 'right' ? r.x + r.width : r.x + r.width / 2,
  y: s === 'top' ? r.y : s === 'bottom' ? r.y + r.height : r.y + r.height / 2,
});

/** A line between two cards as Obsidian draws it: out of the middle of a side, a curve, and into the middle of the other. */
export function line(a: Rect, b: Rect, e: Pick<PortalEdge, 'fromSide' | 'toSide' | 'fromEnd' | 'toEnd'>): Line {
  const s = isSide(e.fromSide) ? e.fromSide : facing(a, b), t = isSide(e.toSide) ? e.toSide : facing(b, a);
  const p = middleOf(a, s), q = middleOf(b, t);
  const p1 = { x: p.x + 7 * OUT[s][0], y: p.y + 7 * OUT[s][1] }, q1 = { x: q.x + 7 * OUT[t][0], y: q.y + 7 * OUT[t][1] };
  const reach = Math.min(150, Math.max(70, Math.hypot(p1.x - q1.x, p1.y - q1.y) / 2));
  const c = { x: p1.x + reach * OUT[s][0], y: p1.y + reach * OUT[s][1] }, k = { x: q1.x + reach * OUT[t][0], y: q1.y + reach * OUT[t][1] };
  const from = e.fromEnd === 'arrow' ? { ...p, turn: TURN[s] } : null, to = e.toEnd === 'none' ? null : { ...q, turn: TURN[t] };
  const xy = (o: { x: number; y: number }) => `${n2(o.x)},${n2(o.y)}`;
  const d = `${from ? `M${xy(p1)}` : `M${xy(p)} L${xy(p1)}`} C${xy(c)} ${xy(k)} ${xy(q1)}${to ? '' : ` L${xy(q)}`}`;
  return { d, from, to, middle: { x: (p1.x + 3 * c.x + 3 * k.x + q1.x) / 8, y: (p1.y + 3 * c.y + 3 * k.y + q1.y) / 8 } };
}

/** The same line somewhere else. */
function moved(l: Line, dx: number, dy: number): Line {
  const end = (o: LineEnd | null) => (o ? { ...o, x: o.x + dx, y: o.y + dy } : null);
  return { d: l.d.replace(/(-?[\d.]+),(-?[\d.]+)/gu, (_, x: string, y: string) => `${n2(Number(x) + dx)},${n2(Number(y) + dy)}`), from: end(l.from), to: end(l.to), middle: { x: l.middle.x + dx, y: l.middle.y + dy } };
}

/** Advanced Canvas keeps a line from a card into a portal on the portal, its end named `acportal||portal||card`. */
export interface Crossing { edge: PortalEdge; /** The ends as ids here: a card of this canvas, or one of the picture. */ from: { host: string } | { inside: string }; to: { host: string } | { inside: string } }
export function crossings(portal: { id: string; interdimensionalEdges?: unknown }): Crossing[] {
  const list = portal.interdimensionalEdges, head = `acportal||${portal.id}||`;
  if (!Array.isArray(list)) return [];
  const end = (id: unknown) => (typeof id !== 'string' ? null : id.startsWith(head) ? { inside: id.slice(head.length).split(/\|\|/u).filter((x) => x !== 'acportal').join('/') } : { host: id });
  return (list as PortalEdge[]).flatMap((edge) => {
    const from = end(edge?.fromNode), to = end(edge?.toNode);
    return from && to ? [{ edge, from, to }] : [];
  });
}
