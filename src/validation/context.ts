/**
 * Shared, precomputed data for the validation rules: lines, node lookup, which
 * scene each item is in, and lenient readings of the JSON files (so one bad
 * entry doesn't hide every contact).
 */
import type { FileKey } from '../edits/patch';
import type { Character, Endings, FileParse, Intro } from '../format/files';
import { forEachItem, knotItems, type Analysis, type Item } from '../semantics';
import {
  lineOf,
  lineStarts,
  walk,
  type CstNode,
  type Diagnostic,
  type DocumentNode,
  type NodeId,
  type Severity,
} from '../syntax';
import type { Problem, ProblemLocation, QuickFix, RuleId } from './types';

export interface ValidationInput {
  src: string;
  doc: DocumentNode;
  diagnostics: readonly Diagnostic[];
  analysis: Analysis;
  characters: FileParse<Character[]>;
  charactersText: string;
  endings: FileParse<Endings>;
  endingsText: string;
  intro: FileParse<Intro>;
  /** `null`: intro.json doesn't exist. */
  introText: string | null;
}

export interface Contact {
  id: string;
  name: string;
  startsUnlocked: boolean;
}

export interface ItemRef {
  item: Item;
  /** Scene name; undefined for items before the first knot. */
  knot?: string;
}

/** Characters from a valid file, or the usable entries of an invalid one; undefined if unreadable. */
export function readContacts(parsed: FileParse<Character[]>, text: string): Contact[] | undefined {
  if (parsed.ok)
    return parsed.value.map((c) => ({ id: c.id, name: c.name, startsUnlocked: c.startsUnlocked }));
  try {
    const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (!Array.isArray(data)) return undefined;
    return data
      .filter(
        (c): c is { id: string; name?: unknown; startsUnlocked?: unknown } =>
          typeof (c as { id?: unknown })?.id === 'string',
      )
      .map((c) => ({
        id: c.id,
        name: typeof c.name === 'string' && c.name ? c.name : c.id,
        startsUnlocked: c.startsUnlocked === true,
      }));
  } catch {
    return undefined;
  }
}

/** Ending ids from a valid file, or the keys of an invalid one; undefined if unreadable. */
export function readEndingIds(parsed: FileParse<Endings>, text: string): Set<string> | undefined {
  if (parsed.ok) return new Set(Object.keys(parsed.value));
  try {
    const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    return data && typeof data === 'object' && !Array.isArray(data)
      ? new Set(Object.keys(data))
      : undefined;
  } catch {
    return undefined;
  }
}

export class Ctx {
  readonly problems: Problem[] = [];
  readonly nodes = new Map<NodeId, CstNode>();
  readonly knotOf = new Map<NodeId, string>();
  /** Every item in source order (nested ones included) with its scene. */
  readonly items: ItemRef[] = [];
  readonly contacts?: Contact[];
  readonly contactIds?: Set<string>;
  readonly endingIds?: Set<string>;
  private readonly starts: number[];
  private readonly ids = new Map<string, number>();

  constructor(readonly input: ValidationInput) {
    this.starts = lineStarts(input.src);
    walk(input.doc, (n) => {
      this.nodes.set(n.id, n);
    });
    const { story } = input.analysis;
    forEachItem(story.topItems, (item) => this.items.push({ item }));
    for (const k of story.knots) {
      this.knotOf.set(k.cstId, k.name);
      for (const s of k.stitches) this.knotOf.set(s.cstId, k.name);
      forEachItem(knotItems(k), (item) => {
        this.items.push({ item, knot: k.name });
        this.knotOf.set(item.cstId, k.name);
      });
    }
    this.contacts = readContacts(input.characters, input.charactersText);
    this.contactIds = this.contacts && new Set(this.contacts.map((c) => c.id));
    this.endingIds = readEndingIds(input.endings, input.endingsText);
  }

  /** The character's name, or the id when unknown. */
  nameOf(id: string): string {
    return this.contacts?.find((c) => c.id === id)?.name ?? id;
  }

  get story() {
    return this.input.analysis.story;
  }

  get graph() {
    return this.input.analysis.graph;
  }

  lineAt(offset: number): number {
    return lineOf(this.starts, offset);
  }

  /** Location of a CST node or model item in story.ink. */
  at(cstId: NodeId, knot?: string): ProblemLocation {
    const node = this.nodes.get(cstId);
    const k = knot ?? this.knotOf.get(cstId);
    return {
      file: 'ink',
      cstId,
      line: node ? this.lineAt(node.span.start) : 1,
      ...(k ? { knot: k } : {}),
    };
  }

  fileStart(file: FileKey): ProblemLocation {
    return { file, line: 1 };
  }

  add(
    rule: RuleId,
    severity: Severity,
    message: string,
    location: ProblemLocation,
    quickFixes?: QuickFix[],
  ): void {
    const place = `${location.file}:${location.cstId ?? `L${location.line}`}`;
    const base = `${rule}@${place}`;
    const n = this.ids.get(base) ?? 0;
    this.ids.set(base, n + 1);
    this.problems.push({
      id: n === 0 ? base : `${base}#${n}`,
      rule,
      severity,
      message,
      location,
      ...(quickFixes && quickFixes.length > 0 ? { quickFixes } : {}),
    });
  }
}
