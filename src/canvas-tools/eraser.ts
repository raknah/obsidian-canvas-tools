/**
 * Eraser: one click takes every line that matches a pattern out of a canvas's cards. The pattern is chosen, edited or
 * written in the settings; the rules are in core/eraser.ts. Card sizes stay: the ruler is there to fit them.
 */
import type { Plugin } from 'obsidian';
import { compile, eraseLines, type Pattern } from '../core/eraser.ts';
import { count, ownCards, WholeCanvas, type Canvas, type CanvasView, type Change, type NodeData } from './whole-canvas.ts';

export interface EraserSettings {
  /** DEFAULT on. */
  enabled: boolean;
  /** Which pattern the button uses, by id. DEFAULT the source lines. */
  use: string;
  /** Patterns you edited or added; the built-in ones are in core/eraser.ts. */
  patterns: Pattern[];
}
export const DEFAULT_ERASER: Readonly<EraserSettings> = Object.freeze({ enabled: true, use: 'sources', patterns: [] });

export class Eraser extends WholeCanvas {
  protected readonly icon = 'eraser';
  private readonly pattern: () => Pattern;
  private used: Pattern | null = null;
  private whole = 0;
  constructor(plugin: Plugin, pattern: () => Pattern, resizeLeft?: () => number) { super(plugin, resizeLeft); this.pattern = pattern; }

  protected title(): string { return `Erase lines: ${this.pattern().name}`; }

  protected plan(_canvas: Canvas, cards: NodeData[]): Promise<Change[] | string> {
    const { name, pattern } = this.used = this.pattern();
    const rx = compile(pattern);
    if (typeof rx === 'string') return Promise.resolve(`The pattern “${name}” cannot be used. ${rx}`);
    this.whole = 0;
    const plan: Change[] = [];
    for (const read of cards) {
      const r = eraseLines(read.text ?? '', rx);
      if (r.whole) this.whole++;
      if (r.erased.length) plan.push({ read, text: r.text });
    }
    return Promise.resolve(plan.length ? plan : `No line to erase here (${name}).${this.left()}`);
  }

  protected report(done: Change[]): string {
    const { name, pattern } = this.used!;
    const lines = done.reduce((n, c) => n + eraseLines(c.read.text ?? '', compile(pattern) as RegExp).erased.length, 0);
    return `Erased ${count(lines, 'line')} from ${count(done.length, 'card')} (${name}).${this.left()}`;
  }

  /** What a pattern would take from the canvas in front, for the settings; null when no canvas is open. */
  preview(rx: RegExp): { file: string; lines: string[] } | null {
    const { workspace } = this.plugin.app;
    const views = [workspace.getMostRecentLeaf(), ...workspace.getLeavesOfType('canvas')].flatMap((l) => (l ? [l.view as CanvasView] : []));
    const view = views.find((v) => v.getViewType() === 'canvas' && v.canvas && v.file);
    if (!view) return null;
    return { file: view.file!.basename, lines: ownCards(view.canvas!).flatMap((c) => eraseLines(c.text ?? '', rx).erased) };
  }

  private left(): string { return this.whole ? ` ${count(this.whole, 'card')} ${this.whole === 1 ? 'holds' : 'hold'} nothing else and ${this.whole === 1 ? 'was' : 'were'} left.` : ''; }
}
