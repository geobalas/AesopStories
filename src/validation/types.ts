/** Problems (CLAUDE.md §7.5). */
import type { EditOp } from '../edits/ops';
import type { FileKey } from '../edits/patch';
import type { NodeId, Severity } from '../syntax';

export type RuleId =
  | 'INK001'
  | 'INK002'
  | 'SYN001'
  | 'TAG001'
  | 'TAG002'
  | 'TAG003'
  | 'TAG004'
  | 'TAG005'
  | 'TAG006'
  | 'TAG007'
  | 'TAG008'
  | 'FLOW001'
  | 'FLOW002'
  | 'FLOW003'
  | 'FLOW004'
  | 'FLOW005'
  | 'CHO001'
  | 'STATE001'
  | 'STATE002'
  | 'CON001'
  | 'CON002'
  | 'CON003'
  | 'LAY001'
  | 'JSON001'
  | 'INTRO001'
  | 'INTRO002'
  | 'INTRO003'
  | 'INTRO004'
  | 'INTRO005';

export interface ProblemLocation {
  file: FileKey;
  /** The scene the problem is in, if any. */
  knot?: string;
  /** The model item (or CST node) to select. */
  cstId?: NodeId;
  /** 1-based line in the file. */
  line: number;
  /** intro.json problems: the position of the screen (absent: the whole intro). */
  screen?: number;
}

export interface QuickFix {
  label: string;
  op: EditOp;
}

export interface Problem {
  /** Unique within one validation run: rule, place and a counter. */
  id: string;
  rule: RuleId;
  severity: Severity;
  message: string;
  location: ProblemLocation;
  quickFixes?: QuickFix[];
}

export const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
