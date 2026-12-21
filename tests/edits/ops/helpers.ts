import { applyPatches, computePatches, type EditOp, type Sources } from '../../../src/edits';
import { analyse } from '../../../src/semantics';
import { parse, walk, type CstNode, type TagNode } from '../../../src/syntax';

const ITEM = new Set([
  'ContentLine',
  'TagLine',
  'Choice',
  'Gather',
  'LogicLine',
  'DivertLine',
  'CondBlock',
  'Raw',
]);

export interface Finder {
  /** The item node on the first line containing `text`. */
  item(text: string): number;
  /** A tag on the first line containing `text`, by tag name. */
  tag(text: string, name: string): number;
  /** A container node (Knot, Stitch, Choice, CondBranch) by its first line. */
  container(text: string, kind?: string): number;
}

export function finder(ink: string): Finder & { cst: ReturnType<typeof parse>['cst'] } {
  const { cst } = parse(ink);
  const lineStartOf = (text: string) => {
    const i = ink.indexOf(text);
    if (i < 0) throw new Error(`not found: ${text}`);
    return ink.lastIndexOf('\n', i - 1) + 1;
  };
  const first = (pred: (n: CstNode) => boolean, start: number) => {
    let found: CstNode | undefined;
    walk(cst, (n) => {
      if (!found && pred(n) && n.span.start === start) found = n;
    });
    if (!found) throw new Error(`no node at ${start}`);
    return found;
  };
  return {
    cst,
    item: (text) => first((n) => ITEM.has(n.kind), lineStartOf(text)).id,
    container: (text, kind) =>
      first(
        (n) =>
          kind ? n.kind === kind : ['Knot', 'Stitch', 'Choice', 'CondBranch'].includes(n.kind),
        lineStartOf(text),
      ).id,
    tag: (text, name) => {
      const ls = lineStartOf(text);
      const le = ink.indexOf('\n', ls);
      let found: TagNode | undefined;
      walk(cst, (n) => {
        if (
          !found &&
          n.kind === 'Tag' &&
          n.span.start >= ls &&
          n.span.end <= (le < 0 ? ink.length : le) &&
          n.text.split(':')[0] === name
        )
          found = n;
      });
      if (!found) throw new Error(`no tag ${name} on ${text}`);
      return found.id;
    },
  };
}

export interface RunResult {
  ink: string;
  select?: number;
  /** The text of the line at the selected offset. */
  selectedLine?: string;
  changed: boolean;
}

export function run(ink: string, make: (f: Finder) => EditOp): RunResult {
  const sources: Sources = { ink, characters: '', endings: '', intro: null };
  const f = finder(ink);
  const { story } = analyse(f.cst, ink);
  const r = computePatches(sources, f.cst, story, make(f));
  const out = applyPatches(sources, r.patches).ink;
  let selectedLine: string | undefined;
  if (r.select !== undefined) {
    const s = out.lastIndexOf('\n', r.select - 1) + 1;
    const e = out.indexOf('\n', r.select);
    selectedLine = out.slice(s, e < 0 ? out.length : e).replace(/\r$/, '');
  }
  return { ink: out, select: r.select, selectedLine, changed: r.patches.length > 0 };
}

/** Runs an op on LF text, on the CRLF version, and on a tab-indented version, and checks all three. */
export function expectAllStyles(
  ink: string,
  make: (f: Finder) => EditOp,
  expected: string,
  check: (actual: string, expected: string) => void,
) {
  check(run(ink, make).ink, expected);
  const crlf = (s: string) => s.replace(/\n/g, '\r\n');
  check(run(crlf(ink), make).ink, crlf(expected));
  const tabs = (s: string) => s.replace(/^((?: {4})+)/gm, (m) => '\t'.repeat(m.length / 4));
  check(run(tabs(ink), make).ink, tabs(expected));
}
