/**
 * Inspector actions: each reads the selected item at the moment it runs (ids
 * change after every edit) and dispatches an EditOp.
 */
import type { EditOp } from '../../edits';
import { tagSpec, type ArgKind } from '../../format/contract';
import type { Character } from '../../format/files';
import type { Item, MessageItem, Tag, TagLineItem } from '../../semantics';
import { findItem } from '../../state/editing';
import { useStore } from '../../state/store';

export type Tagged = MessageItem | TagLineItem;

export function selectedItem(): Item | undefined {
  const st = useStore.getState();
  const id = st.selection?.cstId;
  if (id === undefined || !st.derived) return undefined;
  return findItem(st.derived.analysis.story, id);
}

/** A tag identified by name and occurrence, so it can be found again after edits. */
export interface TagRef {
  name: string;
  nth: number;
}

export function findTag(item: Tagged, ref: TagRef): Tag | undefined {
  return item.tags.filter((t) => t.name === ref.name)[ref.nth];
}

export const tagBody = (name: string, args: readonly string[]) =>
  [name, ...args].join(':').replace(/:+$/, '');

/**
 * Runs `make` on the selected tagged item and dispatches the op it returns.
 * For several ops, call it once per op (each sees the item after the last).
 */
export function run(make: (item: Tagged) => EditOp | undefined, merge?: string) {
  const item = selectedItem();
  if (!item || (item.t !== 'message' && item.t !== 'tagline')) return;
  const op = make(item);
  if (op) useStore.getState().dispatch(op, merge !== undefined ? { merge } : {});
}

/** Sets (or, with an empty body, removes) the first tag with this name. */
export function setNamedTag(name: string, body: string | undefined, merge?: string) {
  run((item) => {
    const tag = item.tags.find((t) => t.name === name);
    if (!body) return tag ? { type: 'removeTag', cstId: tag.cstId } : undefined;
    if (tag) return { type: 'setTag', cstId: tag.cstId, body };
    return { type: 'addTag', cstId: item.cstId, body };
  }, merge);
}

export function setTagByRef(ref: TagRef, body: string, merge?: string) {
  run((item) => {
    const tag = findTag(item, ref);
    return tag ? { type: 'setTag', cstId: tag.cstId, body } : undefined;
  }, merge);
}

export function removeTagByRef(ref: TagRef) {
  run((item) => {
    const tag = findTag(item, ref);
    return tag ? { type: 'removeTag', cstId: tag.cstId } : undefined;
  });
}

export function addTag(body: string) {
  run((item) => ({ type: 'addTag', cstId: item.cstId, body }));
}

/** Default body for a newly added tag. */
export function newTagBody(
  name: string,
  sender: string | undefined,
  characters: readonly Character[],
): string {
  const spec = tagSpec(name);
  if (!spec) return name;
  const args = spec.variants[0]!.args.map((kind) => {
    switch (kind) {
      case 'contact':
        return name === 'unlock'
          ? (characters.find((c) => c.id !== sender)?.id ?? sender ?? '')
          : (sender ?? characters[0]?.id ?? '');
      case 'reason':
        return 'busy';
      case 'duration':
        return '1m';
      case 'id':
        return name;
      default:
        return '';
    }
  });
  return tagBody(name, args);
}

export type Variants = ReadonlyArray<{ args: readonly ArgKind[] }>;

export function longestVariant(variants: Variants) {
  return variants.reduce((a, b) => (b.args.length > a.args.length ? b : a));
}

/** Drops empty values at the end while a shorter variant still fits. */
export function trimOptional(variants: Variants, args: string[]): string[] {
  const lengths = new Set(variants.map((v) => v.args.length));
  const out = [...args];
  while (out.length > 0 && out.at(-1) === '' && lengths.has(out.length - 1)) out.pop();
  return out;
}

/** Dispatches the op `make` builds for the selected item's current id. */
export function runSelected(make: (cstId: number) => EditOp | undefined, merge?: string): boolean {
  const st = useStore.getState();
  const id = st.selection?.cstId;
  if (id === undefined) return false;
  const op = make(id);
  return op ? st.dispatch(op, merge !== undefined ? { merge } : {}) : false;
}
