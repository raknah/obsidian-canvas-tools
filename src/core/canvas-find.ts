/** Finding cards on a canvas by what they say. */
export interface Findable { id: string; type?: string; x: number; y: number; text?: string; file?: string; url?: string; label?: string }

/** Letters as they are compared: no capitals, no accents. */
const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();

/** What a card says: its text, the name of its file, its address or a group's title. Marks of formatting are passed over, so “heart failure” finds “heart *failure*”. */
export function words(n: Findable): string {
  if (n.type === 'file') return (n.file ?? '').split('/').pop()!.replace(/\.(md|canvas)$/iu, '');
  return n.text ?? n.url ?? n.label ?? '';
}
const bare = (s: string): string => plain(s).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/gu, '$1').replace(/[*_`=~]+/gu, '').replace(/\s+/gu, ' ');

/** The cards that hold every word of the query, from the top down. Words in quotes must stand together. */
export function findCards<T extends Findable>(nodes: readonly T[], query: string): T[] {
  const parts = [...query.matchAll(/"([^"]+)"|(\S+)/gu)].map((m) => bare(m[1] ?? m[2])).filter(Boolean);
  if (!parts.length) return [];
  return nodes.filter((n) => { const s = bare(words(n)); return parts.every((p) => s.includes(p)); }).sort((a, b) => a.y - b.y || a.x - b.x);
}
