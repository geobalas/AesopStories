/**
 * The condition builder's model: a condition as rows joined by one `and`/`or`.
 * `parseCondition` reads the shapes the builder writes (and the other spellings
 * Ink allows for them); anything else gives null and stays "Advanced" text.
 * Nothing is rewritten unless the writer edits the rows.
 */

/** `true` is a bare `name` (set / seen), `false` is `not name`. */
export type RowOp = 'true' | 'false' | '==' | '!=' | '>' | '<' | '>=' | '<=';

export interface ConditionRow {
  /** A story fact (VAR) or a scene name (visit count), possibly `knot.stitch`. */
  subject: string;
  op: RowOp;
  /** The Ink literal for comparisons: `"text"`, a number, `true` or `false`. */
  value?: string;
}

export interface ConditionRows {
  join: 'and' | 'or';
  rows: ConditionRow[];
}

export const COMPARE_OPS = ['==', '!=', '>', '<', '>=', '<='] as const;

type Tok =
  | { k: 'id'; v: string }
  | { k: 'lit'; v: string }
  | { k: 'op'; v: string }
  | { k: 'not' }
  | { k: 'join'; v: 'and' | 'or' };

const LITERAL_WORDS = new Set(['true', 'false']);

function tokenize(expr: string): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  while (i < expr.length) {
    const rest = expr.slice(i);
    const ws = /^\s+/.exec(rest);
    if (ws) {
      i += ws[0].length;
      continue;
    }
    const str = /^"(?:[^"\\]|\\.)*"/.exec(rest);
    const num = /^-?\d+(?:\.\d+)?(?![\w.])/.exec(rest);
    const id = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/.exec(rest);
    const op = /^(?:==|!=|>=|<=|&&|\|\||[<>!])/.exec(rest);
    if (str) {
      out.push({ k: 'lit', v: str[0] });
      i += str[0].length;
    } else if (num) {
      out.push({ k: 'lit', v: num[0] });
      i += num[0].length;
    } else if (id) {
      const w = id[0];
      if (w === 'and' || w === 'or') out.push({ k: 'join', v: w });
      else if (w === 'not') out.push({ k: 'not' });
      else if (LITERAL_WORDS.has(w)) out.push({ k: 'lit', v: w });
      else if (['mod', 'has', 'hasnt'].includes(w)) return null;
      else out.push({ k: 'id', v: w });
      i += w.length;
    } else if (op) {
      const v = op[0];
      if (v === '&&') out.push({ k: 'join', v: 'and' });
      else if (v === '||') out.push({ k: 'join', v: 'or' });
      else if (v === '!') out.push({ k: 'not' });
      else out.push({ k: 'op', v });
      i += v.length;
    } else {
      return null; // parentheses, arithmetic, `?`, calls…
    }
  }
  return out;
}

export function parseCondition(expr: string): ConditionRows | null {
  const toks = tokenize(expr);
  if (!toks || toks.length === 0) return null;
  const rows: ConditionRow[] = [];
  let join: 'and' | 'or' | undefined;
  let i = 0;
  for (;;) {
    let t = toks[i];
    let negated = false;
    if (t?.k === 'not') {
      negated = true;
      t = toks[++i];
    }
    if (t?.k !== 'id') return null;
    const subject = t.v;
    i++;
    const op = toks[i];
    if (op?.k === 'op') {
      const value = toks[i + 1];
      if (negated || value?.k !== 'lit') return null;
      rows.push({ subject, op: op.v as RowOp, value: value.v });
      i += 2;
    } else {
      rows.push({ subject, op: negated ? 'false' : 'true' });
    }
    const next = toks[i];
    if (next === undefined) break;
    if (next.k !== 'join' || (join !== undefined && join !== next.v)) return null;
    join = next.v;
    i++;
  }
  return { join: join ?? 'and', rows };
}

export function printRow(r: ConditionRow): string {
  if (r.op === 'true') return r.subject;
  if (r.op === 'false') return `not ${r.subject}`;
  return `${r.subject} ${r.op} ${r.value ?? ''}`.trimEnd();
}

export function printCondition(c: ConditionRows): string {
  return c.rows.map(printRow).join(` ${c.join} `);
}

export type FactType = 'bool' | 'number' | 'text' | 'other';

/** A story fact's type, from its starting value. */
export function factType(value: string): FactType {
  const v = value.trim();
  if (v === 'true' || v === 'false') return 'bool';
  if (/^-?\d+(?:\.\d+)?$/.test(v)) return 'number';
  if (/^"(?:[^"\\]|\\.)*"$/.test(v)) return 'text';
  return 'other';
}

/** How a `~` line changes a fact: `=` sets it, `+=`/`++` increase it, `-=`/`--` decrease it. */
export type FactChangeMode = 'set' | 'add' | 'subtract';

/** The kind of change and its value or amount (`++` and `--` count as 1). */
export function factChangeOf(
  op: string,
  expr: string | undefined,
): { mode: FactChangeMode; value: string } {
  const mode: FactChangeMode = op === '=' ? 'set' : op === '+=' || op === '++' ? 'add' : 'subtract';
  return { mode, value: op === '++' || op === '--' ? '1' : (expr ?? '').trim() };
}

/** A text value as an Ink string literal, and back. */
export const quoteText = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
export const unquoteText = (lit: string) =>
  /^"(?:[^"\\]|\\.)*"$/.test(lit) ? lit.slice(1, -1).replace(/\\(.)/g, '$1') : lit;
