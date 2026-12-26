/**
 * Pure layout maths for the canvas auto-resize (src/canvas-tools/auto-resize.ts). No Obsidian imports.
 */
export interface Box { id: string; x: number; y: number; width: number; height: number }

/** px: how close a neighbour must sit to move with the card (the community plugin's figure). */
const TOUCH = 20;

/**
 * Which neighbours move, and where, when a box grows by (dw, dh). A box just below (or right of) the
 * grown one, within TOUCH px and overlapping it, moves by the same amount, and so on down the chain.
 */
export function pushPlan(moved: Box, others: readonly Box[], dw: number, dh: number): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  const visit = (m: Box, dx: number, dy: number, seen: Set<string>) => {
    for (const n of others) {
      if (seen.has(n.id) || out.has(n.id)) continue;
      const below = dy !== 0 && Math.abs(m.y + m.height - n.y) <= TOUCH && m.x < n.x + n.width && m.x + m.width > n.x;
      const right = dx !== 0 && Math.abs(m.x + m.width - n.x) <= TOUCH && m.y < n.y + n.height && m.y + m.height > n.y;
      if (!below && !right) continue;
      const to = below ? { x: n.x, y: n.y + dy } : { x: n.x + dx, y: n.y };
      out.set(n.id, to);
      // the chain continues from the neighbour's NEW place, in the same direction only
      visit({ ...n, ...to }, below ? 0 : dx, below ? dy : 0, new Set([...seen, n.id]));
    }
  };
  // the moved box is judged at its old size: what touched its old edge is what gets pushed
  visit(moved, dw, dh, new Set([moved.id]));
  return out;
}


/** A card at a new height, with its width and its vertical centre kept. */
export function fitted<T extends Box>(card: T, height: number): T {
  return { ...card, y: Math.round(card.y + (card.height - height) / 2), height };
}

const shared = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** Pairs of cards that cover more of each other after a change than before it. */
export function newOverlaps(before: readonly Box[], after: readonly Box[]): [string, string][] {
  const old = new Map(before.map((b) => [b.id, b]));
  const out: [string, string][] = [];
  after.forEach((a, i) => {
    for (const b of after.slice(i + 1)) {
      const now = shared(a, b);
      if (!now) continue;
      const [x, y] = [old.get(a.id), old.get(b.id)];
      if (!x || !y || now > shared(x, y)) out.push([a.id, b.id]);
    }
  });
  return out;
}
