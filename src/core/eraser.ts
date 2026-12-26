/**
 * The eraser's rules (Canvas Tools): which lines a pattern matches, and a card's text without them. Pure.
 *
 * A pattern is a JavaScript regular expression, tried on one line at a time without its quote marks and the space
 * around it. A match anywhere takes the whole line; ^ and $ bind to the line. Code blocks and blank lines never match.
 */
export interface Pattern { id: string; name: string; pattern: string }

/**
 * Lines in your canvases that name a source and nothing else (*MED-401 W13 p4, p7*). A line that also makes a claim or
 * a remark is left: a bracket other than a figure or table, a formula sign, a second sentence. Everything it matches is
 * already left out of the SRS fingerprint (tests/eraser.test.ts), so erasing it never reopens a review.
 */
export const SOURCE_LINES: Readonly<Pattern> = Object.freeze({
  id: 'sources', name: 'Source lines',
  pattern: String.raw`^\*(?!.*(?:[=<>÷→]|\((?!Fig|Table)|\. |canvas|\bnot\b(?! in Hammer)| Not in| apply ))(?:(?:Computed from |No W\d+ deck: |Not in the (?:W[\d-]+ )?slides: )?(?:MED-40\d W\d|Hoffbrand (?:Ch )?\d|Hammer-McPhee \d|OHCS \d|Rang and Dale \d)|Not in the (?:W[\d-]+ )?slides: ModernEpi Ch \d|McMaster Textbook of Internal Medicine, Table [\d.-]+, not in Hammer)[^*]*\*$`,
});
const COMMENTS: Readonly<Pattern> = Object.freeze({ id: 'comments', name: 'Comments', pattern: '^%%.*%%$' });
export const BUILT_IN: readonly Readonly<Pattern>[] = [SOURCE_LINES, COMMENTS];

/** What the dropdown offers: the built-in patterns, as edited, then the reader's own. */
export function patternsOf(saved: readonly Pattern[] | undefined): Pattern[] {
  const list = saved ?? [];
  return [
    ...BUILT_IN.map((b) => ({ ...b, pattern: list.find((p) => p.id === b.id)?.pattern ?? b.pattern })),
    ...list.filter((p) => !BUILT_IN.some((b) => b.id === p.id)),
  ];
}

/** The saved list with one pattern added or changed. A built-in one is kept only while it differs from its default. */
export function keepPattern(saved: readonly Pattern[] | undefined, p: Pattern): Pattern[] {
  const list = [...(saved ?? [])], at = list.findIndex((x) => x.id === p.id);
  if (BUILT_IN.some((b) => b.id === p.id && b.pattern === p.pattern)) return list.filter((x) => x.id !== p.id);
  if (at < 0) list.push({ ...p }); else list[at] = { ...p };
  return list;
}

/** The pattern as typed, or as /pattern/flags; a sentence saying what is wrong when it cannot be used. */
export function compile(typed: string): RegExp | string {
  const s = typed.trim();
  if (!s) return 'The pattern is empty.';
  const slashed = /^\/(.+)\/([a-z]*)$/su.exec(s);
  // g and y make a RegExp remember where it stopped, so it would skip lines.
  const flags = new Set((slashed?.[2] ?? '').replace(/[gyv]/g, '') + 'u');
  try { return new RegExp(slashed ? slashed[1] : s, [...flags].join('')); } catch (e) { return (e as Error).message; }
}

const bodyOf = (line: string): string => line.replace(/^[\s>]+/u, '').trimEnd();
const isBlank = (line: string | undefined): boolean => line !== undefined && bodyOf(line) === '';
const depth = (line: string): number => (/^[\s>]*/u.exec(line)![0].match(/>/g) ?? []).length;

/** Which lines the pattern takes, by index. */
function matches(lines: readonly string[], rx: RegExp): Set<number> {
  const out = new Set<number>();
  let fence: string | null = null;
  lines.forEach((line, i) => {
    const body = bodyOf(line);
    const mark = /^(`{3,}|~{3,})(.*)$/u.exec(body);
    if (fence !== null) { if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null; return; }
    if (mark) { fence = mark[1]; return; }
    if (body && rx.test(body)) out.add(i);
  });
  return out;
}

export interface Erased { text: string; /** The lines taken, as written. */ erased: string[]; /** Nothing else was in the card, so it was left alone. */ whole: boolean }

export function eraseLines(text: string, rx: RegExp): Erased {
  const lines = text.split('\n');
  const hit = matches(lines, rx);
  if (!hit.size) return { text, erased: [], whole: false };
  if (lines.every((l, i) => hit.has(i) || isBlank(l))) return { text, erased: [], whole: true };
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!hit.has(i)) { out.push(lines[i]); continue; }
    const mark = depth(lines[i]);
    while (hit.has(i + 1)) i++;
    const before = out.at(-1), after = lines[i + 1] as string | undefined;
    if (lines.slice(i + 1).every((l) => isBlank(l))) { // nothing follows: the space above the line goes with it
      while (isBlank(out.at(-1))) out.pop();
      break;
    }
    if (before === undefined) { while (isBlank(lines[i + 1])) i++; continue; }
    if (isBlank(before) && isBlank(after)) { if (depth(before)) out.pop(); else i++; continue; } // one blank line is enough; a bare one separates best
    if (!isBlank(before) && !isBlank(after) && mark < Math.min(depth(before), depth(after!))) out.push(''); // it kept two quotes apart
  }
  return { text: out.join('\n'), erased: [...hit].map((i) => lines[i]), whole: false };
}
