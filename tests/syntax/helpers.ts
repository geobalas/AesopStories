import { readFileSync } from 'node:fs';
import { checkTiling, parse, print, walk, type CstNode, type ParseResult } from '../../src/syntax';

export const FIXTURES = [
  'fixtures/anna/story.ink',
  'fixtures/two-characters/story.ink',
  'fixtures/syntax-torture.ink',
  'fixtures/notes/story.ink',
] as const;

export function readFixture(path: string): string {
  return readFileSync(path, 'utf8');
}

export const VARIANTS: Record<string, (src: string) => string> = {
  original: (s) => s,
  crlf: (s) => s.replace(/\r?\n/g, '\r\n'),
  bom: (s) => '﻿' + s,
  noFinalNewline: (s) => s.replace(/(\r?\n)+$/, ''),
  tabs: (s) => s.replace(/^((?: {4})+)/gm, (m) => '\t'.repeat(m.length / 4)),
};

/** Parses and asserts every invariant. Returns the parse result. */
export function parseChecked(src: string): ParseResult {
  const result = parse(src);
  const problems: string[] = [];
  if (print(result.cst) !== src) problems.push('print(parse(src)) !== src');
  problems.push(...checkTiling(result.cst, src));
  walk(result.cst, (n) => {
    if (n.kind === 'Raw' && n.reason === 'internalError') problems.push('internal parser error');
  });
  if (problems.length > 0) throw new Error(problems.slice(0, 5).join('\n'));
  return result;
}

export function collect<K extends CstNode['kind']>(
  root: CstNode,
  kind: K,
): Array<Extract<CstNode, { kind: K }>> {
  const out: Array<Extract<CstNode, { kind: K }>> = [];
  walk(root, (n) => {
    if (n.kind === kind) out.push(n as Extract<CstNode, { kind: K }>);
  });
  return out;
}

/** Top-level children of the first knot (or of the document if there is none), minus trivia. */
export function body(src: string): CstNode[] {
  const { cst } = parseChecked(src);
  const knot = cst.knots[0];
  const list = knot ? knot.children.slice(1) : cst.children;
  return list.filter((n) => n.kind !== 'Trivia');
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
