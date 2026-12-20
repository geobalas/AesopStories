import { createContext, useMemo } from 'react';
import { useStore } from '../../state/store';
import { compilerProblems, sortProblems, type Problem } from '../../validation';

/** Rule problems plus compiler problems, sorted (errors first). */
export function useProblems(): Problem[] {
  const derived = useStore((s) => s.derived);
  const messages = useStore((s) => s.compile.messages);
  return useMemo(() => {
    if (!derived) return [];
    return sortProblems([...derived.problems, ...compilerProblems(derived.validation, messages)]);
  }, [derived, messages]);
}

/** Scene name → its problems, worst first. */
export function groupByKnot(problems: readonly Problem[]): Map<string, Problem[]> {
  const out = new Map<string, Problem[]>();
  for (const p of problems) {
    const k = p.location.knot;
    if (!k) continue;
    const list = out.get(k);
    if (list) list.push(p);
    else out.set(k, [p]);
  }
  return out;
}

export const ProblemsByKnotContext = createContext<Map<string, Problem[]>>(new Map());
