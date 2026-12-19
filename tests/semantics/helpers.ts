import { readFileSync } from 'node:fs';
import { parseCharacters } from '../../src/format';
import { analyse, type Analysis, type Edge } from '../../src/semantics';
import { parse } from '../../src/syntax';

export function analyseSrc(
  src: string,
  characters?: Array<{ id: string; startsUnlocked: boolean }>,
): Analysis {
  return analyse(parse(src).cst, src, { characters });
}

export function analyseFixture(dir: string): Analysis & { src: string } {
  const src = readFileSync(`${dir}/story.ink`, 'utf8');
  const chars = parseCharacters(readFileSync(`${dir}/characters.json`, 'utf8'));
  if (!chars.ok) throw new Error(chars.error);
  return { ...analyse(parse(src).cst, src, { characters: chars.value }), src };
}

/** `from -> to` plus markers: `?label` conditional, `!` back-edge, `~` unlock. */
export function describeEdge(e: Edge): string {
  let s = `${e.from} -> ${e.to}`;
  if (e.kind === 'unlock') s += ' ~unlock';
  if (e.conditional) s += ` ?${e.label}`;
  if (e.backEdge) s += ' !back';
  return s;
}
