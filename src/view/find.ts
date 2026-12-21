/**
 * Find (Cmd/Ctrl+F, UI_SPEC §2): message and reply text, scene names and
 * tags, case and accents ignored, in source order.
 */
import { forEachItem, knotItems, type Item, type Story, type Tag } from '../semantics';
import type { NodeId } from '../syntax';

export interface FindHit {
  knot: string;
  /** The item; absent for a scene-name hit. */
  cstId?: NodeId;
  kind: 'scene' | 'message' | 'reply' | 'tag';
  /** What to show for the hit. */
  text: string;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const tagsOf = (it: Item): Tag[] =>
  it.t === 'message' || it.t === 'tagline' || it.t === 'choice' ? it.tags : [];

export function findInStory(story: Story, query: string): FindHit[] {
  const q = fold(query.trim());
  if (!q) return [];
  const has = (s: string) => fold(s).includes(q);
  const hits: FindHit[] = [];
  for (const k of story.knots) {
    if (has(k.name)) hits.push({ knot: k.name, kind: 'scene', text: k.name });
    forEachItem(knotItems(k), (it) => {
      if (it.t === 'message' && has(it.text.plain)) {
        hits.push({ knot: k.name, cstId: it.cstId, kind: 'message', text: it.text.plain });
        return;
      }
      if (it.t === 'choice' && has(it.label)) {
        hits.push({ knot: k.name, cstId: it.cstId, kind: 'reply', text: it.label });
        return;
      }
      const tag = tagsOf(it).find((t) => has(`#${t.raw}`) || has(t.raw));
      if (tag) hits.push({ knot: k.name, cstId: it.cstId, kind: 'tag', text: `#${tag.raw}` });
    });
  }
  return hits;
}
