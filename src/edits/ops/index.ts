/**
 * Edit operations (CLAUDE.md §6.6): every writer action is an EditOp, turned
 * into text patches against the current sources by a pure function.
 */
import { buildStory, buildSymbolTable, type Story } from '../../semantics';
import {
  parse,
  walk,
  type CstNode,
  type DocumentNode,
  type NodeId,
  type SequenceType,
} from '../../syntax';
import {
  applyPatches,
  SOURCE_FILES,
  textOf,
  type FileKey,
  type Sources,
  type TextPatch,
} from '../patch';
import {
  addCharacter,
  changeCharacterId,
  deleteCharacter,
  moveCharacter,
  setCharacterField,
  type CharacterField,
  type CharacterInput,
} from './characters';
import {
  addEnding,
  addSceneEnding,
  deleteEnding,
  endingTagBefore,
  renameEnding,
  setEndingAt,
  setEndingField,
  setEndingOnDivert,
} from './endings';
import { EditContext, mapOffset } from './context';
import { setNotes } from './notes';
import {
  addIntroScreen,
  deleteIntroScreen,
  moveIntroScreen,
  removeIntroUnknownFields,
  renewIntroId,
  setIntroText,
} from './intro';
import { detectEol } from '../format';
import {
  removeLayoutLinesPatches,
  setPositionsPatches,
  setRootPatches,
  type CardMove,
} from './layout';
import { parseCharacters, ROOT_SUFFIX } from '../../format';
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
import {
  addBranch,
  convertToVisit,
  moveBranch,
  removeBranch,
  setBranchCondition,
  setCondDivertCondition,
  unwrapCondition,
  wrapInCondition,
} from './conditions';
import { setVariants } from './cycles';
import { addVar, deleteVar, renameVar, setFactChange, setVarDefault } from './vars';
import {
  addRejoin,
  addReply,
  clearTarget,
  setReplyCondition,
  setReplyLabel,
  setTarget,
  toggleSticky,
  type NewReply,
  type ReplyAnchor,
} from './replies';
import {
  createContactScene,
  createScene,
  deleteScene,
  duplicateScene,
  incomingRefs,
  renameScene,
  replaceSceneText,
} from './scenes';
import { addTagPatches, removeTagPatches, setTagPatches } from './tags';
import { strayStatus } from './status';

export type { CardMove } from './layout';
export type { ItemAnchor, NewItem } from './messages';
export type { NewReply, ReplyAnchor } from './replies';
export { choiceDivert, rejoinPoint, replyInsertionPoint } from './replies';
export {
  incomingRefs,
  isInkName,
  knotRefs,
  sceneText,
  slugify,
  takenNames,
  uniqueName,
} from './scenes';
export {
  CHARACTER_COLORS,
  contactRefs,
  freeColor,
  nameFromId,
  rootLines,
  type CharacterField,
  type CharacterInput,
} from './characters';
export { canEndAt, endingContainer, endingNamedAt, endingRefs, isEndingId } from './endings';
export { INTRO_KEYS, INTRO_SCREEN_KEYS, introDoc, screenIds } from './intro';
export { EditContext, mapOffset } from './context';
export { canAddItem, canInsertAt, messageEditText, neighbourItem, plainLineText } from './messages';
export { insertOptions, replyAnchorOf, type InsertOptions } from './insertOptions';
export { orderTags } from './tags';
export { messageAbove, strayStatus, type StrayStatus } from './status';
export { isLiteral, varRefs, type VarRef } from './vars';
export { SEQUENCE_PREFIX, sequenceVariants } from './cycles';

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
  | { type: 'removeTag'; cstId: NodeId }
  /** Moves a status line's tags onto the message above (where the game applies them). */
  | { type: 'moveStatusUp'; cstId: NodeId }
  /** Reply label; `ink` writes it as Ink (labels with `{…}` or mixed text). */
  | { type: 'setReplyLabel'; cstId: NodeId; text: string; ink?: boolean }
  /** "Disappears after use" ↔ "Always available". */
  | { type: 'toggleSticky'; cstId: NodeId }
  /** A reply's condition as Ink (empty removes it). */
  | { type: 'setReplyCondition'; cstId: NodeId; condition: string }
  /** Where a reply, divert line or line ending in a divert goes. */
  | { type: 'setTarget'; cstId: NodeId; target: string }
  | { type: 'clearTarget'; cstId: NodeId }
  | { type: 'addReply'; at: ReplyAnchor; reply: NewReply }
  /** A rejoin point (gather) after the last reply of a block. */
  | { type: 'addRejoin'; after: NodeId }
  /** Puts sibling items `from`…`to` inside `{condition:` … `}`. */
  | { type: 'wrapInCondition'; from: NodeId; to: NodeId; condition: string }
  /** A branch's condition (by the branch's node id). */
  | { type: 'setBranchCondition'; cstId: NodeId; condition: string }
  /** The condition of a one-line `{cond: -> x}` (by the line's node id). */
  | { type: 'setCondDivertCondition'; cstId: NodeId; condition: string }
  | { type: 'addBranch'; block: NodeId; branch: { condition: string } | { else: true } }
  | { type: 'removeBranch'; cstId: NodeId }
  | { type: 'moveBranch'; cstId: NodeId; dir: -1 | 1 }
  | { type: 'convertToVisit'; block: NodeId }
  /** Removes the condition, keeping branch `keep`'s lines. */
  | { type: 'unwrapCondition'; block: NodeId; keep: number }
  /** Story facts: `value` is an Ink literal (true/false, a number, "text"). */
  | { type: 'addVar'; name: string; value: string }
  | { type: 'renameVar'; from: string; to: string }
  | { type: 'setVarDefault'; name: string; value: string }
  /** Refused while the fact is read or changed anywhere. */
  | { type: 'deleteVar'; name: string }
  /** A cycle/sequence's variants (plain text) and, optionally, its kind. */
  | { type: 'setVariants'; cstId: NodeId; variants: string[]; seqType?: SequenceType }
  /** Edits a `~ fact = value` line. */
  | {
      type: 'setFactChange';
      cstId: NodeId;
      name?: string;
      value?: string;
      /** Set to the value, or increase / decrease by it (number facts). */
      mode?: 'set' | 'add' | 'subtract';
    }
  /**
   * A new scene after `after`. `wire` points that reply or divert at it, and
   * `pos` saves its position (a drop on the canvas); `pin` saves the current
   * position of cards that had none, so they stay put (as for `moveCards`).
   */
  | {
      type: 'createScene';
      name: string;
      after?: string;
      wire?: NodeId;
      pos?: { x: number; y: number };
      pin?: CardMove[];
    }
  | { type: 'renameScene'; from: string; to: string }
  /** Refused while other scenes go to it, unless `force` (which clears those diverts). */
  | { type: 'deleteScene'; name: string; force?: boolean }
  | { type: 'duplicateScene'; name: string; newName: string }
  /** The raw Ink editor's Apply: the scene's own lines become `text`. */
  | { type: 'replaceSceneText'; name: string; text: string }
  /** A stub characters.json entry (TAG002 quick fix). */
  | ({ type: 'addCharacter' } & CharacterInput)
  /** A character, optionally with a first scene `<id>_start` and its `@root` line. */
  | ({ type: 'newCharacter'; startScene?: boolean } & CharacterInput)
  | { type: 'setCharacterField'; id: string; field: CharacterField; value: string | boolean }
  | { type: 'moveCharacter'; id: string; to: number }
  /** Refused while a tag names the character. */
  | { type: 'deleteCharacter'; id: string }
  | { type: 'changeCharacterId'; from: string; to: string }
  | { type: 'addEnding'; id: string; title?: string; body?: string }
  | { type: 'setEndingField'; id: string; field: 'title' | 'body'; value: string }
  | { type: 'renameEnding'; from: string; to: string }
  /** Refused while a tag uses the ending. */
  | { type: 'deleteEnding'; id: string }
  /** `# ending:<id>` at the end of a scene (before its `-> END`, or with one). */
  | { type: 'addSceneEnding'; knot: string; id: string }
  /**
   * Names the ending where a scene, reply or condition branch ends (before its
   * `-> END`, or with a new `-> END` at an open end). Refused if one is there.
   */
  | { type: 'setEndingAt'; container: NodeId; id: string }
  /** A reply or "go to" line now ends the story with this ending (replacing where it went). */
  | { type: 'setEnding'; cstId: NodeId; id: string }
  /** Sets (or with no knot, clears) the explicit start scene of a character. */
  | { type: 'setRoot'; contact: string; knot?: string }
  /** Story notes at the top of story.ink; empty text removes the block. */
  | { type: 'setNotes'; text: string }
  /**
   * Intro screens (intro.json), by position. A new screen goes before `at`, or
   * at the end; a missing file is created.
   */
  | { type: 'addIntroScreen'; at?: number; text?: string }
  | { type: 'setIntroText'; index: number; text: string }
  | { type: 'moveIntroScreen'; from: number; to: number }
  /** Deleting the last screen leaves `"screens": []` (the file stays). */
  | { type: 'deleteIntroScreen'; index: number }
  /** A new, unused id for a screen (INTRO001 quick fix). */
  | { type: 'renewIntroId'; index: number }
  /** Removes fields the game ignores (INTRO004 quick fix). */
  | { type: 'removeIntroUnknownFields' };

export interface EditResult {
  patches: TextPatch[];
  /** Offset in the new ink source of the item to select afterwards. */
  select?: number;
  /**
   * For ops made of several steps: each step's patches, in order. `patches`
   * is then one combined replacement, so map offsets through these instead.
   */
  steps?: TextPatch[][];
}

/** Maps an offset in the old ink through an edit's result (step by step when it has steps). */
export function mapThroughResult(offset: number, r: EditResult): number {
  return r.steps ? r.steps.reduce((o, p) => mapOffset(o, p), offset) : mapOffset(offset, r.patches);
}

export function computePatches(
  sources: Sources,
  cst: DocumentNode,
  story: Story,
  op: EditOp,
): EditResult {
  const ctx = () => new EditContext(sources.ink, cst, story);
  const first: State = { sources, cst, story };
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
    case 'moveStatusUp': {
      const stray = strayStatus(ctx(), op.cstId);
      if (!stray?.above) return { patches: [] };
      const start = stray.above.span.start;
      const above = (c: EditContext) => nodeAt(c.doc, 'ContentLine', start);
      return compose(first, [
        ...stray.bodies.map((body) => (c: EditContext) => {
          const m = above(c);
          return m ? addTagPatches(c, m.id, body) : { patches: [] };
        }),
        {
          run: (c) => {
            const m = above(c);
            if (!m) return { patches: [] };
            const { items, index } = c.siblings(m);
            const line = items[index + 1];
            return line?.kind === 'TagLine'
              ? { patches: [c.deleteLines(line)], select: m.span.start }
              : { patches: [] };
          },
          select: true,
        },
      ]);
    }
    case 'setReplyLabel':
      return setReplyLabel(ctx(), op.cstId, op.text, op.ink);
    case 'toggleSticky':
      return toggleSticky(ctx(), op.cstId);
    case 'setReplyCondition':
      return setReplyCondition(ctx(), op.cstId, op.condition);
    case 'setTarget':
      return withoutEnding(ctx(), op.cstId, op.target, setTarget(ctx(), op.cstId, op.target));
    case 'clearTarget':
      return withoutEnding(ctx(), op.cstId, '', clearTarget(ctx(), op.cstId));
    case 'addReply':
      return addReply(ctx(), op.at, op.reply);
    case 'createScene': {
      const steps: Step[] = [];
      if (op.wire !== undefined) steps.push((c) => setTarget(c, op.wire!, op.name));
      steps.push({ run: (c) => createScene(c, op.name, op.after), select: true });
      if (op.pos) {
        const pos = op.pos;
        steps.push({
          run: (c) => ({
            patches: setPositionsPatches(c.src, c.doc, c.story, [
              ...(op.pin ?? []),
              { knot: op.name, ...pos },
            ]),
          }),
          optional: true,
        });
      }
      return compose(first, steps);
    }
    case 'addRejoin':
      return addRejoin(ctx(), op.after);
    case 'wrapInCondition':
      return wrapInCondition(ctx(), op.from, op.to, op.condition);
    case 'setBranchCondition':
      return setBranchCondition(ctx(), op.cstId, op.condition);
    case 'setCondDivertCondition':
      return setCondDivertCondition(ctx(), op.cstId, op.condition);
    case 'addBranch':
      return addBranch(ctx(), op.block, op.branch);
    case 'removeBranch':
      return removeBranch(ctx(), op.cstId);
    case 'moveBranch':
      return moveBranch(ctx(), op.cstId, op.dir);
    case 'convertToVisit':
      return convertToVisit(ctx(), op.block);
    case 'unwrapCondition':
      return unwrapCondition(ctx(), op.block, op.keep);
    case 'setVariants':
      return setVariants(ctx(), op.cstId, op.variants, op.seqType);
    case 'replaceSceneText':
      return replaceSceneText(ctx(), op.name, op.text);
    case 'addVar':
      return addVar(ctx(), op.name, op.value);
    case 'renameVar':
      return renameVar(ctx(), op.from, op.to);
    case 'setVarDefault':
      return setVarDefault(ctx(), op.name, op.value);
    case 'deleteVar':
      return deleteVar(ctx(), op.name);
    case 'setFactChange':
      return setFactChange(ctx(), op.cstId, {
        ...(op.name !== undefined ? { name: op.name } : {}),
        ...(op.value !== undefined ? { value: op.value } : {}),
        ...(op.mode !== undefined ? { mode: op.mode } : {}),
      });
    case 'renameScene':
      return renameScene(ctx(), op.from, op.to);
    case 'deleteScene': {
      if (!op.force) return deleteScene(ctx(), op.name);
      return compose(first, [
        { run: (c) => clearIncoming(c, op.name), optional: true, repeat: true },
        { run: (c) => deleteScene(c, op.name, true), select: true },
      ]);
    }
    case 'duplicateScene':
      return duplicateScene(ctx(), op.name, op.newName);
    case 'addCharacter':
      return addCharacter(sources.characters, characterInput(op));
    case 'newCharacter': {
      const input = characterInput(op);
      const scene = `${op.id}${ROOT_SUFFIX}`;
      const steps: Step[] = [() => addCharacter(sources.characters, input)];
      if (op.startScene) {
        steps.push({ run: (c) => createContactScene(c, scene, op.id), select: true });
        steps.push((c) => ({
          patches: setRootPatches(c.src, c.doc, [...contactsOf(sources), op.id], op.id, scene),
        }));
      }
      return compose(first, steps);
    }
    case 'setCharacterField':
      return setCharacterField(sources.characters, op.id, op.field, op.value);
    case 'moveCharacter':
      return moveCharacter(sources.characters, op.id, op.to);
    case 'deleteCharacter':
      return deleteCharacter(ctx(), sources.characters, op.id);
    case 'changeCharacterId':
      return changeCharacterId(ctx(), sources.characters, op.from, op.to);
    case 'addEnding':
      return addEnding(sources.endings, {
        id: op.id,
        ...(op.title !== undefined ? { title: op.title } : {}),
        ...(op.body !== undefined ? { body: op.body } : {}),
      });
    case 'setEndingField':
      return setEndingField(sources.endings, op.id, op.field, op.value);
    case 'renameEnding':
      return renameEnding(ctx(), sources.endings, op.from, op.to);
    case 'deleteEnding':
      return deleteEnding(ctx(), sources.endings, op.id);
    case 'addSceneEnding':
      return addSceneEnding(ctx(), op.knot, op.id);
    case 'setEndingAt':
      return setEndingAt(ctx(), op.container, op.id);
    case 'setEnding': {
      const n = ctx().node(op.cstId);
      if (n?.kind !== 'Choice' && n?.kind !== 'DivertLine') return { patches: [] };
      const kind = n.kind;
      let start = n.span.start;
      const find = (c: EditContext) => nodeAt(c.doc, kind, start);
      return compose(first, [
        {
          run: (c) => {
            const m = find(c);
            const r = m ? setTarget(c, m.id, 'END') : { patches: [] };
            start = mapOffset(start, r.patches);
            return r;
          },
          optional: true,
        },
        {
          run: (c) => {
            const m = find(c);
            if (!m) return { patches: [] };
            return kind === 'Choice'
              ? setEndingAt(c, m.id, op.id, true)
              : setEndingOnDivert(c, m.id, op.id);
          },
        },
      ]);
    }
    case 'setRoot':
      if (op.knot !== undefined && !story.knots.some((k) => k.name === op.knot))
        return { patches: [] };
      return {
        patches: setRootPatches(sources.ink, cst, contactsOf(sources), op.contact, op.knot),
      };
    case 'setNotes':
      return setNotes(ctx(), op.text);
    case 'addIntroScreen':
      return addIntroScreen(sources.intro, op.at, op.text ?? '', detectEol(sources.ink));
    case 'setIntroText':
      return setIntroText(sources.intro, op.index, op.text);
    case 'moveIntroScreen':
      return moveIntroScreen(sources.intro, op.from, op.to);
    case 'deleteIntroScreen':
      return deleteIntroScreen(sources.intro, op.index);
    case 'renewIntroId':
      return renewIntroId(sources.intro, op.index);
    case 'removeIntroUnknownFields':
      return removeIntroUnknownFields(sources.intro);
  }
}

// ─── Composite ops ───────────────────────────────────────────────────────────

interface State {
  sources: Sources;
  cst: DocumentNode;
  story: Story;
}

type StepFn = (ctx: EditContext) => EditResult;
/**
 * One step of a composite op. A required step that changes nothing cancels
 * the op; `repeat` runs a step until it changes nothing; `select` takes the
 * selection from this step.
 */
type Step = StepFn | { run: StepFn; optional?: boolean; repeat?: boolean; select?: boolean };

/**
 * Runs steps one after another, re-parsing in between (so each step sees the
 * text the previous one produced), and returns one minimal patch per file.
 */
function compose(start: State, steps: Step[]): EditResult {
  let state = start;
  let select: number | undefined;
  const done: TextPatch[][] = [];
  for (const raw of steps) {
    const step = typeof raw === 'function' ? { run: raw } : raw;
    for (let round = 0; round < 200; round++) {
      const r = step.run(new EditContext(state.sources.ink, state.cst, state.story));
      if (r.patches.length === 0) {
        if (round === 0 && !step.optional) return { patches: [] };
        break;
      }
      const next = applyPatches(state.sources, r.patches);
      done.push(r.patches);
      if (select !== undefined) select = mapOffset(select, r.patches);
      if (step.select && r.select !== undefined) select = r.select;
      const cst = next.ink === state.sources.ink ? state.cst : parse(next.ink).cst;
      const story =
        next.ink === state.sources.ink
          ? state.story
          : buildStory(cst, next.ink, buildSymbolTable(cst));
      state = { sources: next, cst, story };
      if (!step.repeat) break;
    }
  }
  const patches = SOURCE_FILES.flatMap((file) =>
    start.sources[file] === state.sources[file]
      ? []
      : diffPatch(file, textOf(start.sources, file), textOf(state.sources, file)),
  );
  return { patches, steps: done, ...(select !== undefined ? { select } : {}) };
}

/** One patch replacing what differs between `a` and `b` (common prefix and suffix kept). */
function diffPatch(file: FileKey, a: string, b: string): TextPatch[] {
  if (a === b) return [];
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return [{ file, start: p, end: a.length - s, text: b.slice(p, b.length - s) }];
}

/** The first node of `kind` that starts at `start`. */
function nodeAt(doc: DocumentNode, kind: CstNode['kind'], start: number): CstNode | undefined {
  let found: CstNode | undefined;
  walk(doc, (n) => {
    if (!found && n.kind === kind && n.span.start === start) found = n;
  });
  return found;
}

/**
 * A reply or "go to" line that no longer ends the story loses its `# ending:`
 * tag too (an ending must be followed by `-> END`). The tag never overlaps the
 * divert being changed, so both patches apply together.
 */
function withoutEnding(ctx: EditContext, id: NodeId, target: string, r: EditResult): EditResult {
  if (r.patches.length === 0 || target === 'END') return r;
  const tag = endingTagBefore(ctx, id);
  if (!tag) return r;
  return { ...r, patches: [...r.patches, ...removeTagPatches(ctx, tag.id).patches] };
}

/** Nodes that hold an inline divert as part of a line. */
const LINE_HOLDERS = new Set(['ContentLine', 'Gather', 'ChoiceHead', 'CondOpen', 'CondBranchHead']);

/**
 * Clears one divert into `name` from another scene (force delete). A divert
 * line that can't go (a branch's only line) is pointed at END instead.
 */
function clearIncoming(ctx: EditContext, name: string): EditResult {
  const ref = incomingRefs(ctx, name).find((r) => r.kind === 'divert');
  if (!ref?.node) return { patches: [] };
  const n = ref.node;
  if (n.kind === 'DivertLine') {
    const r = clearTarget(ctx, n.id);
    return r.patches.length ? r : setTarget(ctx, n.id, 'END');
  }
  if (n.kind !== 'InlineDivert') return { patches: [] };
  // An inline divert: clear it through the line (or reply) that holds it.
  let holder = ctx.parent(n.id);
  while (holder && !LINE_HOLDERS.has(holder.kind)) holder = ctx.parent(holder.id);
  if (holder?.kind === 'ChoiceHead') holder = ctx.parent(holder.id);
  if (holder) {
    const r = clearTarget(ctx, holder.id);
    if (r.patches.length) return r;
  }
  // It can't go (e.g. `{cond: a -> x}` text): point it at END.
  return {
    patches: [{ file: 'ink', start: n.targetSpan.start, end: n.targetSpan.end, text: 'END' }],
  };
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
      switch (op.item.kind) {
        case 'message':
          return 'Add message';
        case 'tags':
          return `Add ${tagWord(op.item.tags[0] ?? '')}`;
        case 'divert':
          return 'Add go to scene';
        case 'condDivert':
          return 'Add conditional go to scene';
        case 'ending':
          return 'Add ending';
        case 'condition':
          return 'Add condition';
        case 'set':
          return 'Set story fact';
      }
      break;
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
    case 'moveStatusUp':
      return 'Move status onto the message above';
    case 'setReplyLabel':
      return 'Edit reply';
    case 'toggleSticky':
      return 'Change reply';
    case 'setReplyCondition':
      return op.condition.trim() ? 'Change condition' : 'Remove condition';
    case 'setTarget':
      return 'Change where it goes';
    case 'clearTarget':
      return 'Remove link';
    case 'addReply':
      return 'Add reply';
    case 'addRejoin':
      return 'Add rejoin point';
    case 'wrapInCondition':
      return 'Add condition';
    case 'setBranchCondition':
    case 'setCondDivertCondition':
      return 'Edit condition';
    case 'addBranch':
      return 'Add branch';
    case 'removeBranch':
      return 'Remove branch';
    case 'moveBranch':
      return 'Move branch';
    case 'convertToVisit':
      return '1st visit / later';
    case 'unwrapCondition':
      return 'Remove condition';
    case 'setVariants':
      return 'Edit variants';
    case 'replaceSceneText':
      return 'Edit scene as Ink';
    case 'addVar':
      return 'Add story fact';
    case 'renameVar':
      return 'Rename story fact';
    case 'setVarDefault':
      return 'Change starting value';
    case 'deleteVar':
      return 'Delete story fact';
    case 'setFactChange':
      return 'Edit story fact change';
    case 'createScene':
      return 'New scene';
    case 'renameScene':
      return 'Rename scene';
    case 'deleteScene':
      return 'Delete scene';
    case 'duplicateScene':
      return 'Duplicate scene';
    case 'addCharacter':
    case 'newCharacter':
      return 'Add character';
    case 'setCharacterField':
      return op.field === 'name'
        ? 'Rename character'
        : op.field === 'avatarColor'
          ? 'Change colour'
          : 'Change "starts unlocked"';
    case 'moveCharacter':
      return 'Reorder characters';
    case 'deleteCharacter':
      return 'Delete character';
    case 'changeCharacterId':
      return 'Change character id';
    case 'addEnding':
      return 'Add ending';
    case 'setEndingField':
      return op.field === 'title' ? 'Edit ending title' : 'Edit ending text';
    case 'renameEnding':
      return 'Rename ending';
    case 'deleteEnding':
      return 'Delete ending';
    case 'addSceneEnding':
    case 'setEndingAt':
      return 'Add ending';
    case 'setEnding':
      return 'End the story here';
    case 'setRoot':
      return op.knot ? 'Set start scene' : 'Clear start scene';
    case 'setNotes':
      return 'Edit notes';
    case 'addIntroScreen':
      return 'Add intro screen';
    case 'setIntroText':
      return 'Edit intro screen';
    case 'moveIntroScreen':
      return 'Move intro screen';
    case 'deleteIntroScreen':
      return 'Delete intro screen';
    case 'renewIntroId':
      return 'Give intro screen a new id';
    case 'removeIntroUnknownFields':
      return 'Remove ignored intro fields';
  }
  return 'Edit';
}

function characterInput(op: CharacterInput): CharacterInput {
  return {
    id: op.id,
    ...(op.name !== undefined ? { name: op.name } : {}),
    ...(op.avatarColor !== undefined ? { avatarColor: op.avatarColor } : {}),
    ...(op.startsUnlocked !== undefined ? { startsUnlocked: op.startsUnlocked } : {}),
  };
}

/** Contact ids in characters.json order (empty if the file can't be read). */
function contactsOf(sources: Sources): string[] {
  const r = parseCharacters(sources.characters);
  return r.ok ? r.value.map((c) => c.id) : [];
}
