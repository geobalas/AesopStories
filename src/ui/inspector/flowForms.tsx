/**
 * Inspector forms for where the story goes (docs/UI_SPEC.md §6): replies,
 * "go to scene" lines and scenes.
 */
import { useId, useMemo, useState } from 'react';
import { incomingRefs, isInkName, slugify, takenNames, uniqueName, type EditOp } from '../../edits';
import type { ChoiceItem, DivertItem, DivertTarget, Item } from '../../semantics';
import { defaultSender, editContextOf } from '../../state/editing';
import type { Character } from '../../format/files';
import { useStore } from '../../state/store';
import { ItemActions } from './actions';
import { ConditionBuilder } from './ConditionBuilder';
import { CommitField, TextField } from './fields';
import { runSelected } from './model';

/** How a divert target is written (`END`, `hub`, `hub.inner`). */
const targetValue = (t: DivertTarget | undefined) => t?.raw ?? '';

const NEW_SCENE = '\u0000new';

/**
 * Picks where something goes: a scene, the end of the story, or (when
 * `allowNone`) nowhere. "New scene…" creates a scene and wires it.
 */
export function ScenePicker({
  label,
  value,
  onChange,
  onNew,
  allowNone,
  testId,
}: {
  label: string;
  value: string;
  onChange: (target: string) => void;
  onNew?: () => void;
  allowNone?: boolean;
  testId?: string;
}) {
  const id = useId();
  const knots = useStore((s) => s.derived?.analysis.story.knots);
  const list = useMemo(() => (knots ?? []).map((k) => k.name), [knots]);
  const known = value === '' || value === 'END' || value === 'DONE' || list.includes(value);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        data-testid={testId}
        onChange={(e) => {
          if (e.target.value === NEW_SCENE) onNew?.();
          else onChange(e.target.value);
        }}
      >
        {allowNone ? <option value="">Continues below</option> : null}
        {!known ? <option value={value}>{value} (not a scene)</option> : null}
        <option value="END">Ends the story</option>
        {value === 'DONE' ? <option value="DONE">Stops here (DONE)</option> : null}
        <optgroup label="Scenes">
          {list.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </optgroup>
        {onNew ? <option value={NEW_SCENE}>+ New scene…</option> : null}
      </select>
    </div>
  );
}

/** The reply's own divert: on its line, or the divert line ending its body. */
function replyTarget(item: ChoiceItem): DivertTarget | undefined {
  if (item.divert) return item.divert;
  const last = item.body.at(-1);
  if (last?.t === 'divert') return last.target;
  if (last?.t === 'message') return last.divert;
  return undefined;
}

/** Creates a scene named after `text` next to `knot`, wired from the selected item. */
function newSceneFrom(text: string) {
  const st = useStore.getState();
  if (!st.derived || !st.selection || st.selection.cstId === undefined) return;
  const name = uniqueName(slugify(text), takenNames(editContextOf(st.derived)));
  st.dispatch({
    type: 'createScene',
    name,
    after: st.selection.knot,
    wire: st.selection.cstId,
  });
}

/** Where a new inline message goes: after the reply's last message, else first in its body. */
function inlineAnchor(item: ChoiceItem) {
  const body = item.body.filter((b, i) => !(i === item.body.length - 1 && b.t === 'divert'));
  const last = body.at(-1);
  return last
    ? { cstId: last.cstId, where: 'after' as const }
    : { container: item.cstId, where: 'start' as const };
}

export function ReplyForm({ item, knot }: { item: ChoiceItem; knot: string }) {
  const rawLabel = useStore((s) => {
    const n = s.derived?.nodes.get(item.cstId);
    if (n?.kind !== 'Choice' || !n.head.text) return '';
    return s.derived!.validation.src.slice(n.head.text.span.start, n.head.text.span.end);
  });
  // Mixed labels (`a [b] c`) and labels with `{…}` are edited as Ink.
  const asInk = item.labelStyle === 'mixed' || item.labelText.segments.some((s) => s.k !== 'text');
  const target = replyTarget(item);
  const messages = item.body.filter((b) => b.t === 'message').length;
  const setEditing = useStore((s) => s.setEditing);
  return (
    <div className="form" data-testid="reply-inspector">
      <h3>Reply</h3>
      <TextField
        label={asInk ? 'Label (as Ink)' : 'Label'}
        value={asInk ? rawLabel : item.label}
        testId="reply-label"
        focusName="reply-label"
        onCommit={(v, m) =>
          runSelected((id) => ({ type: 'setReplyLabel', cstId: id, text: v, ink: asInk }), m)
        }
      />
      <label className="check">
        <input
          type="checkbox"
          data-testid="reply-once"
          checked={!item.sticky}
          onChange={() => runSelected((id) => ({ type: 'toggleSticky', cstId: id }))}
        />
        Disappears after use
      </label>
      <div className="field">
        <label>Shown only if</label>
        <ConditionBuilder
          value={item.condition?.text ?? ''}
          allowEmpty
          testId="reply-condition"
          onCommit={(v) =>
            runSelected((id) => ({ type: 'setReplyCondition', cstId: id, condition: v }))
          }
        />
      </div>
      <ScenePicker
        label="Goes to"
        value={targetValue(target)}
        allowNone
        testId="reply-target"
        onChange={(t) =>
          runSelected((id): EditOp =>
            t === ''
              ? { type: 'clearTarget', cstId: id }
              : { type: 'setTarget', cstId: id, target: t },
          )
        }
        onNew={() => newSceneFrom(item.label || 'scene')}
      />
      <fieldset>
        <legend>Inline reply</legend>
        <p className="muted">
          {messages === 0
            ? 'Messages shown after this reply, before going on.'
            : `${messages} message${messages === 1 ? '' : 's'} before going on.`}
        </p>
        <button
          type="button"
          className="btn small"
          data-testid="add-inline"
          onClick={() => {
            const d = useStore.getState().derived;
            const from = d ? defaultSender(d, knot, item.cstId) : undefined;
            setEditing({
              mode: 'draft',
              knot,
              anchor: inlineAnchor(item),
              ...(from ? { from } : {}),
            });
          }}
        >
          + Add message
        </button>
      </fieldset>
      <ItemActions />
    </div>
  );
}

export function DivertForm({ item }: { item: DivertItem }) {
  return (
    <div className="form" data-testid="divert-inspector">
      <h3>Go to scene</h3>
      <ScenePicker
        label="Goes to"
        value={targetValue(item.target)}
        testId="divert-target"
        onChange={(t) => runSelected((id) => ({ type: 'setTarget', cstId: id, target: t }))}
        onNew={() => newSceneFrom('scene')}
      />
      <ItemActions />
    </div>
  );
}

function countMessages(items: Item[]): number {
  let n = 0;
  for (const it of items) {
    if (it.t === 'message') n++;
    if (it.t === 'choice') n += countMessages(it.body);
    if (it.t === 'cond') for (const b of it.branches) n += countMessages(b.body);
  }
  return n;
}

export function SceneForm({ knot }: { knot: string }) {
  const derived = useStore((s) => s.derived);
  const dispatch = useStore((s) => s.dispatch);
  const [confirm, setConfirm] = useState(false);
  const info = useMemo(() => {
    const k = derived?.analysis.story.knots.find((x) => x.name === knot);
    if (!derived || !k) return undefined;
    const ctx = editContextOf(derived);
    const refs = incomingRefs(ctx, knot);
    return {
      messages: countMessages(k.body) + k.stitches.reduce((n, s) => n + countMessages(s.body), 0),
      diverts: refs.filter((r) => r.kind === 'divert').length,
      visits: refs.filter((r) => r.kind === 'expr').length,
      taken: takenNames(ctx),
    };
  }, [derived, knot]);
  if (!info) return null;
  const used = info.diverts + info.visits;
  const check = (v: string) => {
    const name = v.trim();
    if (!isInkName(name)) {
      return 'Use letters, digits and _, starting with a letter (no spaces).';
    }
    if (name !== knot && info.taken.has(name)) return `“${name}” is already used.`;
    return undefined;
  };
  return (
    <div className="form" data-testid="scene-inspector">
      <h3>Scene</h3>
      <CommitField
        label="Scene name"
        value={knot}
        testId="scene-name"
        focusName="scene-name"
        check={check}
        preview={(v) => (v.trim() !== v ? `Will be saved as “${v.trim()}”.` : undefined)}
        onCommit={(v) => dispatch({ type: 'renameScene', from: knot, to: v.trim() })}
      />
      <p className="muted">
        {info.messages} message{info.messages === 1 ? '' : 's'} ·{' '}
        {info.diverts === 0
          ? 'nothing goes here yet'
          : `used by ${info.diverts} repl${info.diverts === 1 ? 'y or divert' : 'ies and diverts'}`}
        {info.visits > 0
          ? ` · checked in ${info.visits} condition${info.visits === 1 ? '' : 's'}`
          : ''}
      </p>
      <SceneStarts knot={knot} />
      <div className="actions">
        <button
          type="button"
          className="btn small"
          data-testid="scene-duplicate"
          onClick={() =>
            dispatch({
              type: 'duplicateScene',
              name: knot,
              newName: uniqueName(`${knot}_copy`, info.taken),
            })
          }
        >
          Duplicate
        </button>
        <button
          type="button"
          className="btn small"
          data-testid="scene-edit-ink"
          onClick={() => useStore.getState().openRawEditor(knot)}
        >
          Edit as Ink
        </button>
        <button
          type="button"
          className="btn small danger"
          data-testid="scene-delete"
          onClick={() => {
            if (used === 0) dispatch({ type: 'deleteScene', name: knot });
            else setConfirm(true);
          }}
        >
          Delete
        </button>
      </div>
      {confirm ? (
        <div className="confirm" role="alertdialog" data-testid="scene-delete-confirm">
          <p>
            {info.diverts > 0
              ? `${info.diverts} repl${info.diverts === 1 ? 'y or divert goes' : 'ies and diverts go'} here. Deleting the scene removes those links.`
              : ''}
            {info.visits > 0
              ? ` ${info.visits} condition${info.visits === 1 ? ' checks' : 's check'} whether it was seen; they'll show as problems to fix.`
              : ''}
          </p>
          <div className="actions">
            <button
              type="button"
              className="btn small danger"
              onClick={() => {
                setConfirm(false);
                dispatch({ type: 'deleteScene', name: knot, force: true });
              }}
            >
              Delete scene and links
            </button>
            <button type="button" className="btn small" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const NO_CHARACTERS: Character[] = [];

/** Lane root toggles: which characters' conversations start in this scene. */
function SceneStarts({ knot }: { knot: string }) {
  const chars = useStore((s) =>
    s.derived?.characters.ok ? s.derived.characters.value : NO_CHARACTERS,
  );
  const roots = useStore((s) => s.derived?.analysis.graph.roots);
  const dispatch = useStore((s) => s.dispatch);
  if (chars.length === 0) return null;
  return (
    <fieldset data-testid="scene-starts">
      <legend>Starts the conversation of</legend>
      {chars.map((c) => {
        const root = roots?.find((r) => r.contact === c.id);
        const here = root?.knot === knot;
        const fixed = here && root?.via !== 'explicit';
        return (
          <label
            key={c.id}
            className="check"
            title={
              fixed
                ? root?.via === 'convention'
                  ? `Starts here because of the scene's name (${c.id}_start)`
                  : 'The story starts here'
                : undefined
            }
          >
            <input
              type="checkbox"
              checked={here}
              disabled={fixed}
              onChange={(e) =>
                dispatch({ type: 'setRoot', contact: c.id, ...(e.target.checked ? { knot } : {}) })
              }
            />
            <span className="dot" style={{ background: c.avatarColor }} /> {c.name}
          </label>
        );
      })}
    </fieldset>
  );
}
