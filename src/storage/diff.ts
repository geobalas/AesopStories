/**
 * Line diff for "Compare" (external changes and versions). Myers' O(ND)
 * algorithm on lines; output as side-by-side rows with unchanged runs folded.
 */

export type DiffOp = { k: 'same' | 'del' | 'add'; text: string };

export function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

export function diffLines(a: readonly string[], b: readonly string[]): DiffOp[] {
  // Trim the common prefix and suffix first (the usual case: a few changed lines).
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (
    suf < a.length - pre &&
    suf < b.length - pre &&
    a[a.length - 1 - suf] === b[b.length - 1 - suf]
  )
    suf++;
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  const middle = myers(A, B);
  return [
    ...a.slice(0, pre).map((text) => ({ k: 'same' as const, text })),
    ...middle,
    ...a.slice(a.length - suf).map((text) => ({ k: 'same' as const, text })),
  ];
}

function myers(a: readonly string[], b: readonly string[]): DiffOp[] {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const v = new Map<number, number>([[1, 0]]);
  const trace: Array<Map<number, number>> = [];
  outer: for (let d = 0; d <= max; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1))
          ? (v.get(k + 1) ?? 0)
          : (v.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v.set(k, x);
      if (x >= n && y >= m) break outer;
    }
  }
  // Backtrack.
  const ops: DiffOp[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vd = trace[d]!;
    const k = x - y;
    const prevK =
      k === -d || (k !== d && (vd.get(k - 1) ?? -1) < (vd.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const prevX = vd.get(prevK) ?? 0;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push({ k: 'same', text: a[--x]! });
      y--;
    }
    if (d > 0) {
      if (x === prevX) ops.push({ k: 'add', text: b[--y]! });
      else ops.push({ k: 'del', text: a[--x]! });
    }
  }
  return ops.reverse();
}

export interface SideRow {
  kind: 'same' | 'change' | 'del' | 'add' | 'fold';
  left?: { n: number; text: string };
  right?: { n: number; text: string };
  /** For folds: how many unchanged lines are hidden. */
  hidden?: number;
}

/** Side-by-side rows; runs of unchanged lines longer than 2×context are folded. */
export function sideBySide(before: string, after: string, context = 3): SideRow[] {
  const ops = diffLines(splitLines(before), splitLines(after));
  const rows: SideRow[] = [];
  let ln = 1;
  let rn = 1;
  for (let i = 0; i < ops.length;) {
    const op = ops[i]!;
    if (op.k === 'same') {
      rows.push({
        kind: 'same',
        left: { n: ln++, text: op.text },
        right: { n: rn++, text: op.text },
      });
      i++;
      continue;
    }
    const dels: string[] = [];
    const adds: string[] = [];
    while (i < ops.length && ops[i]!.k !== 'same') {
      const o = ops[i++]!;
      (o.k === 'del' ? dels : adds).push(o.text);
    }
    for (let j = 0; j < Math.max(dels.length, adds.length); j++) {
      const l = dels[j];
      const r = adds[j];
      rows.push({
        kind: l !== undefined && r !== undefined ? 'change' : l !== undefined ? 'del' : 'add',
        ...(l !== undefined ? { left: { n: ln++, text: l } } : {}),
        ...(r !== undefined ? { right: { n: rn++, text: r } } : {}),
      });
    }
  }
  // Fold long unchanged runs.
  const out: SideRow[] = [];
  for (let i = 0; i < rows.length;) {
    if (rows[i]!.kind !== 'same') {
      out.push(rows[i++]!);
      continue;
    }
    let j = i;
    while (j < rows.length && rows[j]!.kind === 'same') j++;
    const run = rows.slice(i, j);
    const keepHead = i === 0 ? 0 : context;
    const keepTail = j === rows.length ? 0 : context;
    if (run.length > keepHead + keepTail + 1) {
      out.push(...run.slice(0, keepHead));
      out.push({ kind: 'fold', hidden: run.length - keepHead - keepTail });
      out.push(...run.slice(run.length - keepTail));
    } else out.push(...run);
    i = j;
  }
  return out;
}
