/**
 * Pure layout maths for the canvas auto-resize (src/obsidian/tools/auto-resize.ts). No Obsidian imports.
 */
export interface Box { id: string; x: number; y: number; width: number; height: number }

/** px: how close a neighbour must sit to move with the card (the community plugin's figure). */
export const TOUCH = 20;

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

