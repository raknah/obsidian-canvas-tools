/**
 * How cards and lines can look: what the fields in a canvas file say, which values there are, and how to
 * change one. The fields are the ones Advanced Canvas writes (`styleAttributes`), so a canvas looks the same with either
 * plugin and nothing has to be converted. Values this list does not know are left in the file and drawn as Obsidian does.
 */
export type Attributes = Record<string, unknown>;
export interface Choice { value: string | null; label: string }
export interface Style { key: string; label: string; choices: readonly Choice[] }

/** What a card can have. The first choice of each is Obsidian's own look and is not written into the file. */
export const CARD_STYLES: readonly Style[] = [
  { key: 'border', label: 'Border', choices: [
    { value: null, label: 'Solid' }, { value: 'dashed', label: 'Dashed' },
    { value: 'dotted', label: 'Dotted' }, { value: 'invisible', label: 'None' }] },
  { key: 'textAlign', label: 'Text', choices: [
    { value: null, label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }] },
  { key: 'shape', label: 'Shape', choices: [
    { value: null, label: 'Card' }, { value: 'pill', label: 'Pill' }, { value: 'circle', label: 'Circle' },
    { value: 'diamond', label: 'Diamond' }, { value: 'parallelogram', label: 'Parallelogram' }, { value: 'predefined-process', label: 'Process' },
    { value: 'document', label: 'Document' }, { value: 'database', label: 'Database' }] },
];
export const LINE_STYLES: readonly Style[] = [
  { key: 'path', label: 'Line', choices: [
    { value: null, label: 'Solid' }, { value: 'dotted', label: 'Dotted' },
    { value: 'short-dashed', label: 'Short dashes' }, { value: 'long-dashed', label: 'Long dashes' }] },
  { key: 'arrow', label: 'Arrow head', choices: [
    { value: null, label: 'Triangle' }, { value: 'triangle-outline', label: 'Open triangle' }, { value: 'thin-triangle', label: 'Thin arrow' },
    { value: 'halved-triangle', label: 'Half arrow' }, { value: 'diamond', label: 'Diamond' }, { value: 'diamond-outline', label: 'Open diamond' },
    { value: 'circle', label: 'Circle' }, { value: 'circle-outline', label: 'Open circle' }, { value: 'blunt', label: 'Bar (inhibits)' }] },
];

/** Its styles, or none. */
export function attributes(data: { styleAttributes?: unknown }): Attributes {
  const a = data.styleAttributes;
  return a && typeof a === 'object' && !Array.isArray(a) ? (a as Attributes) : {};
}

/** The value of one style as it is drawn: one of the known ones, or null for Obsidian's own look. */
export function styleOf(data: { styleAttributes?: unknown }, style: Style): string | null {
  const v = attributes(data)[style.key];
  return style.choices.some((c) => c.value === v) ? (v as string | null) : null;
}

/** The same card or line with one style changed. The object is new: Obsidian's undo keeps the old one, and they must not share it. */
export function withStyle<T extends object>(data: T, key: string, value: string | null): T {
  const next: Attributes = { ...attributes(data) };
  if (value === null) delete next[key]; else next[key] = value;
  return { ...data, styleAttributes: next };
}

const disc = (r: number, n = 24): string => Array.from({ length: n }, (_, i) => {
  const a = (2 * Math.PI * i) / n;
  return `${(r * Math.sin(a)).toFixed(2)},${(r - r * Math.cos(a)).toFixed(2)}`;
}).join(' ');

/** Arrow heads as corners: the tip at 0,0 where the line meets the card, the line coming from below. The line itself stops 7 short of the card. */
const ARROWS: Record<string, string> = {
  'triangle-outline': '0,0 6.5,10.4 -6.5,10.4',
  'thin-triangle': '0,0 6.5,9.5 0.4,2 0.4,9.5 -0.4,9.5 -0.4,2 -6.5,9.5',
  'halved-triangle': '0,0 7,11 -0.5,11',
  diamond: '0,0 5,8 0,16 -5,8', 'diamond-outline': '0,0 5,8 0,16 -5,8',
  circle: disc(5), 'circle-outline': disc(5),
  blunt: '-9,6 9,6 9,8.5 -9,8.5',
};
export const PLAIN_ARROW = '0,0 6.5,10.4 -6.5,10.4';
export const arrowPoints = (arrow: string | null): string => (arrow && ARROWS[arrow]) || PLAIN_ARROW;
/** Heads that are drawn as an outline over the line. */
export const isOutline = (arrow: string | null): boolean => !!arrow?.endsWith('-outline');

/** How far a box from `left` to `right` must move sideways to lie between `min` and `max` with `margin` to spare: on a phone a menu
 *  centred on a card at the edge of the screen would run off it. A box wider than the room is put against the left. */
export function nudge(left: number, right: number, min: number, max: number, margin = 8): number {
  if (left < min + margin || right - left > max - min - 2 * margin) return Math.round(min + margin - left);
  return right > max - margin ? Math.round(max - margin - right) : 0;
}
