import { useId, useState } from 'react';
import { isDuration } from '../../format/duration';
import type { Character } from '../../format/files';
import { useField, useFocusRequest } from './useField';

const DURATION_PRESETS = ['10s', '1m', '5m', '10m', '1h'];

/** A text input that applies as you type (one undo step per focus). */
export function TextField({
  label,
  value,
  onCommit,
  placeholder,
  testId,
  hint,
  focusName,
}: {
  label: string;
  value: string;
  onCommit: (value: string, merge: string) => void;
  placeholder?: string;
  testId?: string;
  hint?: (value: string) => string | undefined;
  /** Focus (and select) the field when `requestFocus(focusName)` is called. */
  focusName?: string;
}) {
  const id = useId();
  const f = useField(value, onCommit);
  const problem = hint?.(f.value);
  const ref = useFocusRequest<HTMLInputElement>(focusName);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        ref={ref}
        id={id}
        type="text"
        value={f.value}
        placeholder={placeholder}
        data-testid={testId}
        aria-invalid={problem ? true : undefined}
        onChange={(e) => f.set(e.target.value)}
        onFocus={f.onFocus}
        onBlur={f.onBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') f.flush();
        }}
      />
      {problem ? <div className="hint error">{problem}</div> : null}
    </div>
  );
}

const durationHint = (v: string) =>
  v === '' || isDuration(v) ? undefined : 'Use a number with ms, s, m or h, like 30s or 5m.';

/** A duration with preset buttons. Empty means "none". */
export function DurationField({
  label,
  value,
  onCommit,
  testId,
}: {
  label: string;
  value: string;
  onCommit: (value: string, merge?: string) => void;
  testId?: string;
}) {
  return (
    <div className="duration-field">
      <TextField
        label={label}
        value={value}
        placeholder="none"
        onCommit={(v, m) => onCommit(v.trim(), m)}
        hint={durationHint}
        {...(testId ? { testId } : {})}
      />
      <div className="presets">
        {DURATION_PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            className="btn small"
            aria-pressed={value === p}
            onClick={() => onCommit(p)}
          >
            {p}
          </button>
        ))}
        {value ? (
          <button type="button" className="btn small ghost" onClick={() => onCommit('')}>
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function ContactSelect({
  label,
  value,
  characters,
  onChange,
  testId,
}: {
  label: string;
  value: string;
  characters: readonly Character[];
  onChange: (id: string) => void;
  testId?: string;
}) {
  const id = useId();
  const known = characters.some((c) => c.id === value);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} data-testid={testId} onChange={(e) => onChange(e.target.value)}>
        {!known ? (
          <option value={value}>{value ? `${value} (not a character)` : 'Choose…'}</option>
        ) : null}
        {characters.map((c) => (
          <option key={c.id} value={c.id}>
            ● {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * A text input applied only on Enter or when leaving it (Esc reverts): for
 * changes that shouldn't happen letter by letter, like renaming a scene.
 * `check` returns a problem to show instead of applying.
 */
export function CommitField({
  label,
  value,
  onCommit,
  check,
  preview,
  testId,
  focusName,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  check?: (value: string) => string | undefined;
  /** Shown under the field while typing (e.g. the name that will be used). */
  preview?: (value: string) => string | undefined;
  testId?: string;
  focusName?: string;
}) {
  const id = useId();
  // What's being typed; null while not editing (then the field shows `value`).
  const [draft, setDraft] = useState<string | null>(null);
  const local = draft ?? value;
  const ref = useFocusRequest<HTMLInputElement>(focusName);
  const problem = local !== value ? check?.(local) : undefined;
  const note = local !== value && !problem ? preview?.(local) : undefined;
  const apply = () => {
    setDraft(null);
    if (local === value || check?.(local)) return;
    onCommit(local);
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        ref={ref}
        id={id}
        type="text"
        value={local}
        data-testid={testId}
        aria-invalid={problem ? true : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            apply();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(null);
          }
        }}
      />
      {problem ? <div className="hint error">{problem}</div> : null}
      {note ? <div className="hint">{note}</div> : null}
    </div>
  );
}
