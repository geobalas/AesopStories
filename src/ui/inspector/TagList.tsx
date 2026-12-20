/**
 * Tag editors generated from TAG_SPECS: one row per tag with a field per
 * argument, unknown tags as raw text, and an "Add…" menu.
 */
import { TAG_SPECS, type ArgKind } from '../../format/contract';
import type { Character } from '../../format/files';
import type { Tag } from '../../semantics';
import { ContactSelect, DurationField, TextField } from './fields';
import {
  addTag,
  longestVariant,
  newTagBody,
  removeTagByRef,
  setTagByRef,
  tagBody,
  trimOptional,
  type TagRef,
} from './model';

const ARG_LABEL: Record<ArgKind, string> = {
  contact: 'Contact',
  reason: 'Reason',
  duration: 'For',
  ending: 'Ending',
  id: 'Id',
  label: 'Label',
};

function refsOf(tags: readonly Tag[]): Array<{ tag: Tag; ref: TagRef }> {
  const seen = new Map<string, number>();
  return tags.map((tag) => {
    const nth = seen.get(tag.name) ?? 0;
    seen.set(tag.name, nth + 1);
    return { tag, ref: { name: tag.name, nth } };
  });
}

function TagRow({
  tag,
  tref,
  characters,
}: {
  tag: Tag;
  tref: TagRef;
  characters: readonly Character[];
}) {
  const spec = tag.spec;
  const remove = (
    <button
      type="button"
      className="btn small ghost"
      aria-label={`Remove ${spec?.ui.label ?? tag.raw}`}
      onClick={() => removeTagByRef(tref)}
    >
      ✕
    </button>
  );
  if (!spec) {
    return (
      <div className="tag-row" data-testid="tag-row" data-tag={tag.name}>
        <TextField
          label="Other tag (as written)"
          value={tag.raw}
          onCommit={(v, m) => setTagByRef(tref, v, m)}
        />
        {remove}
      </div>
    );
  }
  // Every field the tag can take (e.g. busy's optional duration), so an
  // optional value can be added; empty optional values at the end aren't written.
  const kinds: ArgKind[] = [...longestVariant(spec.variants).args];
  const set = (i: number, value: string, merge?: string) => {
    const args = kinds.map((_, j) => (j === i ? value : (tag.args[j] ?? '')));
    setTagByRef(tref, tagBody(tag.name, trimOptional(spec.variants, args)), merge);
  };
  return (
    <div className="tag-row" data-testid="tag-row" data-tag={tag.name}>
      <div className="tag-title">{spec.ui.label}</div>
      {kinds.map((kind, i) => {
        const value = tag.args[i] ?? '';
        const label = ARG_LABEL[kind];
        if (kind === 'contact') {
          return (
            <ContactSelect
              key={i}
              label={label}
              value={value}
              characters={characters}
              onChange={(v) => set(i, v)}
            />
          );
        }
        if (kind === 'duration') {
          return (
            <DurationField key={i} label={label} value={value} onCommit={(v, m) => set(i, v, m)} />
          );
        }
        return <TextField key={i} label={label} value={value} onCommit={(v, m) => set(i, v, m)} />;
      })}
      {remove}
    </div>
  );
}

export function TagList({
  tags,
  hide = [],
  addable,
  sender,
  characters,
}: {
  tags: readonly Tag[];
  /** Tag kinds edited elsewhere in the form. */
  hide?: readonly string[];
  /** Tag kinds offered in "Add…". */
  addable: readonly string[];
  sender?: string;
  characters: readonly Character[];
}) {
  const rows = refsOf(tags).filter((r) => !hide.includes(r.tag.name));
  const present = new Set(tags.map((t) => t.name));
  const options = TAG_SPECS.filter((s) => addable.includes(s.name) && !present.has(s.name));
  return (
    <div className="tag-list">
      {rows.map(({ tag, ref }) => (
        <TagRow key={`${ref.name}:${ref.nth}`} tag={tag} tref={ref} characters={characters} />
      ))}
      {options.length > 0 ? (
        <select
          className="add-tag"
          aria-label="Add"
          value=""
          onChange={(e) => {
            if (e.target.value) addTag(newTagBody(e.target.value, sender, characters));
          }}
        >
          <option value="">Add…</option>
          {options.map((s) => (
            <option key={s.name} value={s.name}>
              {s.ui.label}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}
