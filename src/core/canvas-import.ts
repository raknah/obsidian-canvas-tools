/**
 * The first start without Advanced Canvas: what someone had set there and Canvas Tools has too. Read from its
 * settings file, which is never changed. A switch that is not there keeps the default of Canvas Tools.
 */
type Json = Record<string, unknown>;
export interface Imported {
  look?: { highlight?: 'all' | 'out' | 'off'; steadyLabels?: boolean; plainWhenLocked?: boolean };
  cards?: { enabled: boolean; width?: number; height?: number; fileWidth?: number; fileHeight?: number; smallest?: number; border?: string; textAlign?: string };
}

const pair = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && n >= 20 && n <= 5000) ? (v as [number, number]) : null);
const bool = (v: unknown): v is boolean => typeof v === 'boolean';
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

export function fromAdvanced(old: unknown): Imported {
  if (!old || typeof old !== 'object') return {};
  const o = old as Json, look: NonNullable<Imported['look']> = {}, cards: NonNullable<Imported['cards']> = { enabled: true };
  if (bool(o.edgeHighlightEnabled)) look.highlight = !o.edgeHighlightEnabled ? 'off' : o.highlightIncomingEdges === false ? 'out' : 'all';
  if (bool(o.disableFontSizeRelativeToZoom)) look.steadyLabels = o.disableFontSizeRelativeToZoom;
  if (bool(o.hideBackgroundGridWhenInReadonly)) look.plainWhenLocked = o.betterReadonlyEnabled !== false && o.hideBackgroundGridWhenInReadonly;
  const card = pair(o.defaultTextNodeDimensions), file = pair(o.defaultFileNodeDimensions), style = (o.defaultTextNodeStyleAttributes ?? {}) as Json;
  if (card) [cards.width, cards.height] = card;
  if (file) [cards.fileWidth, cards.fileHeight] = file;
  if (typeof o.minNodeSize === 'number' && o.minNodeSize >= 20 && o.minNodeSize <= 500) cards.smallest = o.minNodeSize;
  if (text(style.border)) cards.border = text(style.border);
  if (text(style.textAlign)) cards.textAlign = text(style.textAlign);
  return { ...(Object.keys(look).length ? { look } : {}), ...(Object.keys(cards).length > 1 ? { cards } : {}) };
}
