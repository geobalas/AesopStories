/**
 * Story facts (VARs) in the left sidebar (docs/UI_SPEC.md §7): name, starting
 * value and type; where each is read and changed (click to go there); add,
 * rename, change the starting value, delete (blocked while used).
 */
import { useMemo, useState } from 'react';
import { isInkName, takenNames, uniqueName, varRefs } from '../../edits';
import {
  factType,
  quoteText,
  unquoteText,
  type FactType,
  type Item,
  type Story,
} from '../../semantics';
import { editContextOf } from '../../state/editing';
import { useStore } from '../../state/store';
import { CommitField } from '../inspector/fields';

const TYPE_LABEL: Record<FactType, string> = {
  bool: 'true/false',
  number: 'number',
  text: 'text',
  other: 'Ink',
};

/** The scene and a short description of a model item (or condition branch). */
function describe(story: Story, id: number): { knot: string; text: string } | undefined {
  const find = (items: Item[]): string | undefined => {
    for (const it of items) {
      if (it.cstId === id) {
        switch (it.t) {
          case 'message':
            return `“${it.text.plain.slice(0, 40)}”`;
          case 'choice':
            return `reply “${it.label.slice(0, 32)}”`;
          case 'set':
            return `set ${it.varName}`;
          case 'cond':
            return 'condition';
          case 'logic':
            return `~ ${it.code.slice(0, 32)}`;
          default:
            return it.t;
        }
      }
      if (it.t === 'choice') {
        const f = find(it.body);
        if (f) return f;
      }
      if (it.t === 'cond') {
        for (const b of it.branches) {
          if (b.cstId === id) return 'condition';
          const f = find(b.body);
          if (f) return f;
        }
      }
    }
    return undefined;
  };
  for (const k of story.knots) {
    const text = find(k.body) ?? k.stitches.map((s) => find(s.body)).find(Boolean);
    if (text) return { knot: k.name, text };
  }
  return undefined;
}

/** A starting value field, typed by the fact's type. */
function ValueInput({
  type,
  value,
  onCommit,
  testId,
}: {
  type: FactType;
  value: string;
  onCommit: (literal: string) => void;
  testId?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (type === 'bool') {
    return (
      <select data-testid={testId} value={value} onChange={(e) => onCommit(e.target.value)}>
        <option value="true">true</option>
        <option value="false">false</option>
      </select>
    );
  }
  const shown = type === 'text' ? unquoteText(value) : value;
  const commit = () => {
    if (draft === null) return;
    const d = draft;
    setDraft(null);
    if (type === 'text') onCommit(quoteText(d));
    else if (/^-?\d+(?:\.\d+)?$/.test(d.trim())) onCommit(d.trim());
  };
  return (
    <input
      data-testid={testId}
      type={type === 'number' ? 'number' : 'text'}
      value={draft ?? shown}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

function UseList({ label, ids, story }: { label: string; ids: number[]; story: Story }) {
  const select = useStore((s) => s.select);
  const uses = ids.flatMap((id) => {
    const d = describe(story, id);
    return d ? [{ id, ...d }] : [];
  });
  return (
    <div className="uses">
      <div className="uses-label">{label}</div>
      {uses.length === 0 ? (
        <div className="muted">nowhere</div>
      ) : (
        uses.map((u) => (
          <button
            key={u.id}
            type="button"
            className="use-link"
            title={`Go to ${u.knot}`}
            onClick={() => select({ knot: u.knot, cstId: u.id }, true)}
          >
            <span className="mono">{u.knot}</span> · {u.text}
          </button>
        ))
      )}
    </div>
  );
}

function FactRow({
  name,
  value,
  open,
  onToggle,
}: {
  name: string;
  value: string;
  open: boolean;
  onToggle: () => void;
}) {
  const derived = useStore((s) => s.derived);
  const dispatch = useStore((s) => s.dispatch);
  const type = factType(value);
  const info = useMemo(() => {
    if (!derived) return undefined;
    const ctx = editContextOf(derived);
    return {
      reads: derived.analysis.usage.varReads.get(name) ?? [],
      writes: derived.analysis.usage.varWrites.get(name) ?? [],
      refs: varRefs(ctx, name).length,
      taken: takenNames(ctx),
    };
  }, [derived, name]);
  if (!info || !derived) return null;
  return (
    <li className={`fact${open ? ' open' : ''}`} data-testid="fact" data-fact={name}>
      <button type="button" className="fact-head" onClick={onToggle} aria-expanded={open}>
        <span className="mono">{name}</span>
        <span className="badge">{TYPE_LABEL[type]}</span>
        <span className="fact-value mono">{value}</span>
      </button>
      {open ? (
        <div className="fact-body">
          <CommitField
            label="Name"
            value={name}
            testId="fact-name"
            check={(v) =>
              !isInkName(v.trim())
                ? 'Letters, digits and _, starting with a letter.'
                : v.trim() !== name && info.taken.has(v.trim())
                  ? `“${v.trim()}” is already used.`
                  : undefined
            }
            onCommit={(v) => dispatch({ type: 'renameVar', from: name, to: v.trim() })}
          />
          <div className="field">
            <label>Starts as</label>
            {type === 'other' ? (
              <code>{value}</code>
            ) : (
              <ValueInput
                type={type}
                value={value.trim()}
                testId="fact-default"
                onCommit={(v) => dispatch({ type: 'setVarDefault', name, value: v })}
              />
            )}
          </div>
          <UseList label="Read in" ids={info.reads} story={derived.analysis.story} />
          <UseList label="Changed in" ids={info.writes} story={derived.analysis.story} />
          <button
            type="button"
            className="btn small danger"
            data-testid="fact-delete"
            disabled={info.refs > 0}
            title={
              info.refs > 0 ? `Used in ${info.refs} place${info.refs === 1 ? '' : 's'}` : undefined
            }
            onClick={() => dispatch({ type: 'deleteVar', name })}
          >
            Delete
          </button>
        </div>
      ) : null}
    </li>
  );
}

const START: Record<Exclude<FactType, 'other'>, string> = {
  bool: 'false',
  number: '0',
  text: '""',
};

function AddFact({ onAdded }: { onAdded: (name: string) => void }) {
  const derived = useStore((s) => s.derived);
  const dispatch = useStore((s) => s.dispatch);
  const [name, setName] = useState('');
  const [type, setType] = useState<Exclude<FactType, 'other'>>('bool');
  const [value, setValue] = useState(START.bool);
  const taken = useMemo(
    () => (derived ? takenNames(editContextOf(derived)) : new Set<string>()),
    [derived],
  );
  const slug = name.trim().replace(/\s+/g, '_');
  const problem = !slug
    ? undefined
    : !isInkName(slug)
      ? 'Letters, digits and _, starting with a letter.'
      : taken.has(slug)
        ? `“${slug}” is already used.`
        : undefined;
  const add = () => {
    const n = slug || uniqueName('fact', taken);
    if (problem) return;
    if (dispatch({ type: 'addVar', name: n, value })) {
      setName('');
      onAdded(n);
    }
  };
  return (
    <div className="add-fact" data-testid="add-fact">
      <input
        type="text"
        aria-label="New story fact name"
        data-testid="add-fact-name"
        placeholder="new_fact"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add();
        }}
      />
      <select
        aria-label="Type"
        data-testid="add-fact-type"
        value={type}
        onChange={(e) => {
          const t = e.target.value as Exclude<FactType, 'other'>;
          setType(t);
          setValue(START[t]);
        }}
      >
        <option value="bool">true/false</option>
        <option value="number">number</option>
        <option value="text">text</option>
      </select>
      <ValueInput key={type} type={type} value={value} onCommit={setValue} />
      <button
        type="button"
        className="btn small"
        data-testid="add-fact-button"
        disabled={!!problem}
        onClick={add}
      >
        Add
      </button>
      {problem ? <div className="hint error">{problem}</div> : null}
    </div>
  );
}

export function FactsPanel() {
  const vars = useStore((s) => s.derived?.analysis.story.vars);
  const [open, setOpen] = useState<string | null>(null);
  const facts = (vars ?? []).filter((v) => !v.isConst);
  return (
    <section className="sidebar-section" data-testid="facts-panel">
      <h4 title="Ink: VAR">Story facts</h4>
      {facts.length === 0 ? <p className="muted">No story facts yet.</p> : null}
      <ul className="facts">
        {facts.map((v) => (
          <FactRow
            key={v.name}
            name={v.name}
            value={v.value}
            open={open === v.name}
            onToggle={() => setOpen(open === v.name ? null : v.name)}
          />
        ))}
      </ul>
      <AddFact onAdded={setOpen} />
    </section>
  );
}
