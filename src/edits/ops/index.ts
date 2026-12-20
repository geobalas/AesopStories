/**
 * Edit operations (CLAUDE.md §6.6): every writer action is an EditOp, turned
 * into text patches against the current sources by a pure function.
 */
import type { Story } from '../../semantics';
import type { DocumentNode, NodeId } from '../../syntax';
import type { Sources, TextPatch } from '../patch';
import { EditContext } from './context';
import { removeLayoutLinesPatches, setPositionsPatches, type CardMove } from './layout';
import {
  addItem,
  deleteItem,
  mergeMessage,
  moveItem,
  setMessageText,
  setSender,
  splitMessage,
  type ItemAnchor,
  type NewItem,
} from './messages';
import { addTagPatches, removeTagPatches, setTagPatches } from './tags';

export type { CardMove } from './layout';
export type { ItemAnchor, NewItem } from './messages';
export { EditContext, mapOffset } from './context';
export { canInsertAt, messageEditText, neighbourItem, plainLineText } from './messages';
export { orderTags } from './tags';

export type EditOp =
  /**
   * Cards dragged on the canvas (one or several). `pin` saves the current
   * position of cards that had none, so they stay put.
   */
  | { type: 'moveCards'; moves: CardMove[]; pin?: CardMove[] }
  /** "Tidy up": new positions for every card from a fresh automatic layout. */
  | { type: 'tidyUp'; positions: CardMove[] }
  /** Delete layout-block lines (orphaned entries). */
  | { type: 'removeLayoutLines'; cstIds: number[] }
  /** Message text; `ink` writes it as Ink (messages with `{…}`), otherwise it's escaped. */
  | { type: 'setMessageText'; cstId: NodeId; text: string; ink?: boolean }
  | { type: 'setSender'; cstId: NodeId; contact: string }
  | { type: 'addItem'; at: ItemAnchor; item: NewItem }
  | { type: 'deleteItem'; cstId: NodeId }
  | { type: 'moveItem'; cstId: NodeId; dir: -1 | 1 }
  /** Split a message at an index into its text. */
  | { type: 'splitMessage'; cstId: NodeId; at: number }
  /** Merge a message with the message on the next line. */
  | { type: 'mergeMessage'; cstId: NodeId }
  /** Add a tag (`body` like `delay:5m`) to a message or tag-only line. */
  | { type: 'addTag'; cstId: NodeId; body: string }
  /** Change a tag's body (`cstId` is the tag's); empty removes it. */
  | { type: 'setTag'; cstId: NodeId; body: string }
  | { type: 'removeTag'; cstId: NodeId };

export interface EditResult {
  patches: TextPatch[];
  /** Offset in the new ink source of the item to select afterwards. */
  select?: number;
}

export function computePatches(
  sources: Sources,
  cst: DocumentNode,
  story: Story,
  op: EditOp,
): EditResult {
  const ctx = () => new EditContext(sources.ink, cst, story);
  switch (op.type) {
    case 'moveCards':
      return {
        patches: setPositionsPatches(sources.ink, cst, story, [...(op.pin ?? []), ...op.moves]),
      };
    case 'tidyUp':
      return { patches: setPositionsPatches(sources.ink, cst, story, op.positions) };
    case 'removeLayoutLines':
      return { patches: removeLayoutLinesPatches(sources.ink, cst, op.cstIds) };
    case 'setMessageText':
      return setMessageText(ctx(), op.cstId, op.text, op.ink);
    case 'setSender':
      return setSender(ctx(), op.cstId, op.contact);
    case 'addItem':
      return addItem(ctx(), op.at, op.item);
    case 'deleteItem':
      return deleteItem(ctx(), op.cstId);
    case 'moveItem':
      return moveItem(ctx(), op.cstId, op.dir);
    case 'splitMessage':
      return splitMessage(ctx(), op.cstId, op.at);
    case 'mergeMessage':
      return mergeMessage(ctx(), op.cstId);
    case 'addTag':
      return addTagPatches(ctx(), op.cstId, op.body);
    case 'setTag':
      return setTagPatches(ctx(), op.cstId, op.body);
    case 'removeTag':
      return removeTagPatches(ctx(), op.cstId);
  }
}

const TAG_WORDS: Record<string, string> = {
  from: 'sender',
  delay: 'wait',
  typing: 'typing time',
  busy: 'busy',
  free: 'free',
  logout: 'offline',
  unlock: 'unlock',
  kill: 'death',
  ending: 'ending',
};
const tagWord = (body: string) => TAG_WORDS[body.split(':')[0]!.trim()] ?? 'tag';

/** Short description of an op, for the undo button tooltip. */
export function describeOp(op: EditOp): string {
  switch (op.type) {
    case 'moveCards':
      return op.moves.length === 1 ? 'Move scene' : `Move ${op.moves.length} scenes`;
    case 'tidyUp':
      return 'Tidy up';
    case 'removeLayoutLines':
      return op.cstIds.length === 1 ? 'Remove layout entry' : 'Remove layout entries';
    case 'setMessageText':
      return 'Edit message';
    case 'setSender':
      return 'Change sender';
    case 'addItem':
      return op.item.kind === 'message' ? 'Add message' : `Add ${tagWord(op.item.tags[0] ?? '')}`;
    case 'deleteItem':
      return 'Delete';
    case 'moveItem':
      return op.dir < 0 ? 'Move up' : 'Move down';
    case 'splitMessage':
      return 'Split message';
    case 'mergeMessage':
      return 'Join messages';
    case 'addTag':
      return `Add ${tagWord(op.body)}`;
    case 'setTag':
      return `Change ${tagWord(op.body)}`;
    case 'removeTag':
      return 'Remove tag';
  }
}
