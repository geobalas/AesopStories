/**
 * Symbols: knots, stitches, labels and variables declared in a story, divert
 * target resolution, identifier extraction from expressions, and a usage index.
 */
import type { CstNode, DocumentNode, NodeId } from '../syntax';
import type { DivertTarget, Item, Story, Segment } from './model';

export interface KnotSymbol {
  name: string;
  cstId: NodeId;
  /** Position in source order. */
  index: number;
  stitches: Map<string, NodeId>;
  /** Gather and choice labels: name → where it is (stitch undefined = knot top level). */
  labels: Map<string, { cstId: NodeId; stitch?: string }>;
}

export interface VarSymbol {
  name: string;
  cstId: NodeId;
  isConst: boolean;
}

export interface SymbolTable {
  knots: Map<string, KnotSymbol>;
  vars: Map<string, VarSymbol>;
}

export interface Scope {
  knot?: string;
  stitch?: string;
}

function collectLabels(nodes: CstNode[], stitch: string | undefined, into: KnotSymbol['labels']) {
  for (const n of nodes) {
    if (n.kind === 'Stitch') continue;
    let name: string | undefined;
    if (n.kind === 'Gather') name = n.labelName;
    else if (n.kind === 'ChoiceHead') name = n.labelName;
    if (name && !into.has(name)) into.set(name, { cstId: n.id, stitch });
    if (n.children.length > 0 && n.kind !== 'ContentLine' && n.kind !== 'Tok') {
      collectLabels(n.children, stitch, into);
    }
  }
}

export function buildSymbolTable(doc: DocumentNode): SymbolTable {
  const knots = new Map<string, KnotSymbol>();
  doc.knots.forEach((k, index) => {
    if (knots.has(k.name)) return; // duplicates: the first one wins (validation reports it)
    const sym: KnotSymbol = {
      name: k.name,
      cstId: k.id,
      index,
      stitches: new Map(),
      labels: new Map(),
    };
    collectLabels(k.children, undefined, sym.labels);
    for (const s of k.stitches) {
      if (!sym.stitches.has(s.name)) sym.stitches.set(s.name, s.id);
      collectLabels(s.children, s.name, sym.labels);
    }
    knots.set(k.name, sym);
  });
  const vars = new Map<string, VarSymbol>();
  for (const n of doc.children) {
    if ((n.kind === 'VarDecl' || n.kind === 'ConstDecl') && !vars.has(n.name)) {
      vars.set(n.name, { name: n.name, cstId: n.id, isConst: n.kind === 'ConstDecl' });
    }
  }
  return { knots, vars };
}

/**
 * Resolves a divert target the way Ink looks it up: END/DONE, then names local
 * to the current knot (labels, stitches), then knots; dotted paths are
 * `knot.stitch`, `knot.label`, `knot.stitch.label` or `stitch.label`.
 */
export function resolveTarget(table: SymbolTable, raw: string, scope: Scope): DivertTarget {
  if (raw === 'END') return { raw, kind: 'end' };
  if (raw === 'DONE') return { raw, kind: 'done' };
  const parts = raw.split('.');
  const here = scope.knot !== undefined ? table.knots.get(scope.knot) : undefined;

  if (parts.length === 1) {
    if (here) {
      const label = here.labels.get(raw);
      if (label) return { raw, kind: 'label', knot: here.name, stitch: label.stitch, label: raw };
      if (here.stitches.has(raw)) return { raw, kind: 'stitch', knot: here.name, stitch: raw };
    }
    if (table.knots.has(raw)) return { raw, kind: 'knot', knot: raw };
    return { raw, kind: 'unknown' };
  }

  const [a, b, c] = parts as [string, string, string | undefined];
  const knot = table.knots.get(a);
  if (knot) {
    if (parts.length === 2) {
      if (knot.stitches.has(b)) return { raw, kind: 'stitch', knot: a, stitch: b };
      if (knot.labels.has(b)) {
        return { raw, kind: 'label', knot: a, stitch: knot.labels.get(b)!.stitch, label: b };
      }
    } else if (parts.length === 3 && knot.stitches.has(b) && knot.labels.get(c!)?.stitch === b) {
      return { raw, kind: 'label', knot: a, stitch: b, label: c };
    }
    return { raw, kind: 'unknown' };
  }
  if (parts.length === 2 && here?.stitches.has(a) && here.labels.get(b)?.stitch === a) {
    return { raw, kind: 'label', knot: here.name, stitch: a, label: b };
  }
  return { raw, kind: 'unknown' };
}

const EXPR_KEYWORDS = new Set([
  'and',
  'or',
  'not',
  'true',
  'false',
  'mod',
  'has',
  'hasnt',
  'temp',
  'return',
  'else',
]);

/**
 * Identifiers an Ink expression reads, in order of first appearance: variables,
 * visit counts (`knot`, `knot.stitch`) and `-> target` references. String
 * contents, keywords and function names (identifiers followed by `(`) are skipped.
 */
export function exprRefs(expr: string): string[] {
  const blanked = expr.replace(/"(?:[^"\\]|\\.)*"?/g, (m) => ' '.repeat(m.length));
  const out: string[] = [];
  const re = /[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/g;
  for (let m = re.exec(blanked); m; m = re.exec(blanked)) {
    const prev = blanked[m.index - 1];
    if (prev !== undefined && /[\w.]/.test(prev)) continue; // part of a number like 1.5e3
    const name = m[0];
    const after = blanked.slice(m.index + name.length).trimStart();
    if (EXPR_KEYWORDS.has(name) || after.startsWith('(')) continue;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

export interface Usage {
  varReads: Map<string, NodeId[]>;
  varWrites: Map<string, NodeId[]>;
  /** Knots referenced inside expressions (visit counts), by knot name. */
  knotReads: Map<string, NodeId[]>;
  /** Items that divert to a knot (or somewhere inside it), by knot name. */
  diverts: Map<string, NodeId[]>;
}

function push(map: Map<string, NodeId[]>, key: string, id: NodeId) {
  const list = map.get(key);
  if (list) {
    if (list[list.length - 1] !== id) list.push(id);
  } else map.set(key, [id]);
}

/** Index of who reads/writes which variable and references which knot. */
export function collectUsage(story: Story, table: SymbolTable): Usage {
  const usage: Usage = {
    varReads: new Map(),
    varWrites: new Map(),
    knotReads: new Map(),
    diverts: new Map(),
  };
  const read = (refs: string[], id: NodeId) => {
    for (const ref of refs) {
      if (table.vars.has(ref)) push(usage.varReads, ref, id);
      else {
        const knot = ref.split('.')[0]!;
        if (table.knots.has(knot)) push(usage.knotReads, knot, id);
      }
    }
  };
  const divert = (t: DivertTarget | undefined, id: NodeId) => {
    if (t?.knot !== undefined) push(usage.diverts, t.knot, id);
  };
  const segments = (segs: Segment[], id: NodeId) => {
    for (const s of segs) {
      if (s.k === 'interp') read([s.name], id);
      else if (s.k === 'seq') s.variants.forEach((v) => segments(v.segments, id));
      else if (s.k === 'cond') {
        read(s.condition.refs, id);
        s.branches.forEach((v) => segments(v.segments, id));
      }
    }
  };
  const walk = (items: Item[]) => {
    for (const it of items) {
      switch (it.t) {
        case 'message':
          segments(it.text.segments, it.cstId);
          divert(it.divert, it.cstId);
          break;
        case 'choice':
          for (const c of it.conditions) read(c.refs, it.cstId);
          segments(it.labelText.segments, it.cstId);
          divert(it.divert, it.cstId);
          walk(it.body);
          break;
        case 'set':
          push(usage.varWrites, it.varName, it.cstId);
          read(exprRefs(it.expr), it.cstId);
          break;
        case 'logic':
          read(exprRefs(it.code), it.cstId);
          break;
        case 'divert':
          divert(it.target, it.cstId);
          break;
        case 'cond':
          for (const b of it.branches) {
            if (b.condition) read(b.condition.refs, it.cstId);
            walk(b.body);
          }
          break;
        default:
          break;
      }
    }
  };
  walk(story.topItems);
  for (const k of story.knots) {
    walk(k.body);
    for (const s of k.stitches) walk(s.body);
  }
  return usage;
}
