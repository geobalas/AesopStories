/**
 * Edit operations (CLAUDE.md §6.6): every writer action is an EditOp, turned
 * into text patches against the current sources by a pure function.
 */
import type { Story } from '../../semantics';
import type { DocumentNode } from '../../syntax';
import type { Sources, TextPatch } from '../patch';
import { setPositionsPatches, type CardMove } from './layout';

export type { CardMove } from './layout';

export type EditOp =
  /**
   * Cards dragged on the canvas (one or several). `pin` saves the current
   * position of cards that had none, so they stay put.
   */
  | { type: 'moveCards'; moves: CardMove[]; pin?: CardMove[] }
  /** "Tidy up": new positions for every card from a fresh automatic layout. */
  | { type: 'tidyUp'; positions: CardMove[] };

export interface EditResult {
  patches: TextPatch[];
}

export function computePatches(
  sources: Sources,
  cst: DocumentNode,
  story: Story,
  op: EditOp,
): EditResult {
  switch (op.type) {
    case 'moveCards':
      return {
        patches: setPositionsPatches(sources.ink, cst, story, [...(op.pin ?? []), ...op.moves]),
      };
    case 'tidyUp':
      return { patches: setPositionsPatches(sources.ink, cst, story, op.positions) };
  }
}

/** Short description of an op, for the undo button tooltip. */
export function describeOp(op: EditOp): string {
  switch (op.type) {
    case 'moveCards':
      return op.moves.length === 1 ? 'Move scene' : `Move ${op.moves.length} scenes`;
    case 'tidyUp':
      return 'Tidy up';
  }
}
