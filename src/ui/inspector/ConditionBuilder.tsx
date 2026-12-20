/**
 * The condition builder (docs/UI_SPEC.md §6): rows of "story fact / scene +
 * operator + value" joined by and/or, with an Advanced field for any Ink
 * expression. An expression the builder can't read opens in Advanced and is
 * never rewritten unless the writer edits it there or switches to rows.
 */
import { useMemo, useState } from 'react';
import {
  factType,
  parseCondition,
  printCondition,
  quoteText,
  unquoteText,
  type ConditionRow,
  type ConditionRows,
  type FactType,
  type RowOp,
} from '../../semantics';
import { useStore } from '../../state/store';

interface Subject {
  name: string;
  kind: 'fact' | 'scene';
  type: FactType;
  /** A fact's starting value (Ink literal). */
  start?: string;
}

/** Story facts and scenes a row can test. */
function useSubjects(): Subject[] {
  const story = useStore((s) => s.derived?.analysis.story);
  return useMemo(() => {
    if (!story) return [];
    return [
      ...story.vars
        .filter((v) => !v.isConst)
        .map((v): Subject => ({
          name: v.name,
          kind: 'fact',
          type: factType(v.value),
          start: v.value.trim(),
        })),
      ...story.knots.map((k): Subject => ({ name: k.name, kind: 'scene', type: 'number' })),
    ];
  }, [story]);
}

/** Operators offered for a subject, with their labels. */
function opsFor(s: Subject | undefined): Array<[RowOp, string]> {
  if (s?.kind === 'scene') {
    return [
      ['true', 'has been seen'],
      ['false', 'has not been seen'],
      ['==', 'seen exactly'],
      ['>', 'seen more than'],
      ['<', 'seen fewer than'],
    ];
  }
  switch (s?.type) {
    case 'bool':
      return [
        ['true', 'is true'],
        ['false', 'is false'],
      ];
    case 'number':
      return [
        ['==', 'is'],
        ['!=', 'is not'],
        ['>', 'is more than'],
        ['<', 'is less than'],
        ['>=', 'is at least'],
        ['<=', 'is at most'],
      ];
    case 'text':
      return [
        ['==', 'is'],
        ['!=', 'is not'],
      ];
    default:
      return [
        ['true', 'is set'],
        ['false', 'is not set'],
        ['==', '=='],
        ['!=', '!='],
        ['>', '>'],
        ['<', '<'],
        ['>=', '>='],
        ['<=', '<='],
      ];
  }
}

const needsValue = (op: RowOp) => op !== 'true' && op !== 'false';

function defaultValue(s: Subject | undefined): string {
  if (s?.kind === 'scene') return '1';
  // A fact's first test compares with its starting value.
  if (s?.start !== undefined && (s.type === 'number' || s.type === 'text')) return s.start;
  if (s?.type === 'number') return '0';
  if (s?.type === 'text') return '""';
  return '0';
}

/** A row for a subject: its first operator, with a value when that needs one. */
function rowFor(s: Subject): ConditionRow {
  const op = opsFor(s)[0]![0];
  return needsValue(op) ? { subject: s.name, op, value: defaultValue(s) } : { subject: s.name, op };
}

/** The value field: true/false, a number or text, by the subject's type. */
function ValueField({
  subject,
  value,
  onChange,
}: {
  subject: Subject | undefined;
  value: string;
  onChange: (literal: string) => void;
}) {
  const text = subject?.kind === 'fact' && subject.type === 'text';
  const shown = text ? unquoteText(value) : value;
  const [draft, setDraft] = useState<string | null>(null);
  if (subject?.kind === 'fact' && subject.type === 'bool') {
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Value">
        <option value="true">true</option>
        <option value="false">false</option>
      </select>
    );
  }
  const commit = () => {
    if (draft === null) return;
    const v = draft.trim();
    setDraft(null);
    if (text) onChange(quoteText(draft));
    else if (/^-?\d+(?:\.\d+)?$/.test(v)) onChange(v);
  };
  return (
    <input
      type={text ? 'text' : 'number'}
      aria-label="Value"
      className="cond-value"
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

export function ConditionBuilder({
  value,
  onCommit,
  allowEmpty,
  testId,
}: {
  /** The current condition (Ink), '' for none. */
  value: string;
  onCommit: (expr: string) => void;
  /** Whether "no condition" is allowed (replies: always shown). */
  allowEmpty?: boolean;
  testId?: string;
}) {
  const subjects = useSubjects();
  const parsed = useMemo(() => parseCondition(value), [value]);
  const [advanced, setAdvanced] = useState(value !== '' && parsed === null);
  const [raw, setRaw] = useState<string | null>(null);
  const showAdvanced = advanced || (value !== '' && parsed === null);
  const rows: ConditionRows = parsed ?? { join: 'and', rows: [] };
  const subjectOf = (name: string) => subjects.find((s) => s.name === name);
  const commitRows = (next: ConditionRows) => {
    if (next.rows.length === 0 && !allowEmpty) return;
    onCommit(printCondition(next));
  };
  const setRow = (i: number, row: ConditionRow) =>
    commitRows({ ...rows, rows: rows.rows.map((r, j) => (j === i ? row : r)) });

  if (showAdvanced) {
    const commitRaw = () => {
      if (raw === null) return;
      const v = raw.replace(/\s+/g, ' ').trim();
      setRaw(null);
      if (/[{}]/.test(v) || (v === '' && !allowEmpty) || v === value) return;
      onCommit(v);
    };
    const back = parseCondition(raw ?? value);
    return (
      <div className="cond-builder" data-testid={testId}>
        <input
          type="text"
          className="cond-raw"
          data-testid={testId ? `${testId}-raw` : undefined}
          aria-label="Condition as Ink"
          placeholder={allowEmpty ? 'Always' : 'Ink condition, like weapon == "knife"'}
          value={raw ?? value}
          onChange={(e) => setRaw(e.target.value)}
          onBlur={commitRaw}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitRaw();
            if (e.key === 'Escape') setRaw(null);
          }}
        />
        {raw !== null && /[{}]/.test(raw) ? (
          <div className="hint error">Write the condition without {'{ }'}.</div>
        ) : null}
        <div className="cond-actions">
          <button
            type="button"
            className="btn small ghost"
            disabled={(raw ?? value) !== '' && back === null}
            title={
              back === null && (raw ?? value) !== ''
                ? 'This condition is too complex for the simple rows'
                : 'Edit with rows'
            }
            onClick={() => {
              if (raw !== null) commitRaw();
              setAdvanced(false);
            }}
          >
            Simple
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="cond-builder" data-testid={testId}>
      {rows.rows.length === 0 ? (
        <div className="muted">{allowEmpty ? 'Always' : 'No condition'}</div>
      ) : null}
      {rows.rows.map((r, i) => {
        const subject = subjectOf(r.subject);
        const ops = opsFor(subject);
        return (
          <div key={i} className="cond-row" data-testid="cond-row">
            {i > 0 ? (
              <select
                className="cond-join"
                aria-label="And / or"
                value={rows.join}
                onChange={(e) => commitRows({ ...rows, join: e.target.value as 'and' | 'or' })}
              >
                <option value="and">and</option>
                <option value="or">or</option>
              </select>
            ) : null}
            <select
              aria-label="Story fact or scene"
              value={r.subject}
              onChange={(e) => {
                const s = subjectOf(e.target.value);
                if (s) setRow(i, rowFor(s));
              }}
            >
              {!subject ? <option value={r.subject}>{r.subject}</option> : null}
              <optgroup label="Story facts">
                {subjects
                  .filter((s) => s.kind === 'fact')
                  .map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Scenes">
                {subjects
                  .filter((s) => s.kind === 'scene')
                  .map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name}
                    </option>
                  ))}
              </optgroup>
            </select>
            <select
              aria-label="Test"
              value={r.op}
              onChange={(e) => {
                const op = e.target.value as RowOp;
                setRow(
                  i,
                  needsValue(op)
                    ? { subject: r.subject, op, value: r.value ?? defaultValue(subject) }
                    : { subject: r.subject, op },
                );
              }}
            >
              {ops.some(([o]) => o === r.op) ? null : <option value={r.op}>{r.op}</option>}
              {ops.map(([o, label]) => (
                <option key={o} value={o}>
                  {label}
                </option>
              ))}
            </select>
            {needsValue(r.op) ? (
              <ValueField
                key={`${r.subject}:${r.value ?? ''}`}
                subject={subject}
                value={r.value ?? ''}
                onChange={(v) => setRow(i, { ...r, value: v })}
              />
            ) : null}
            {subject?.kind === 'scene' && needsValue(r.op) ? (
              <span className="muted">times</span>
            ) : null}
            <button
              type="button"
              className="btn small ghost"
              aria-label="Remove this test"
              title="Remove this test"
              disabled={!allowEmpty && rows.rows.length === 1}
              onClick={() => commitRows({ ...rows, rows: rows.rows.filter((_, j) => j !== i) })}
            >
              ×
            </button>
          </div>
        );
      })}
      <div className="cond-actions">
        <button
          type="button"
          className="btn small"
          data-testid={testId ? `${testId}-add` : undefined}
          disabled={subjects.length === 0}
          onClick={() => {
            const s = subjects[0];
            if (s) commitRows({ ...rows, rows: [...rows.rows, rowFor(s)] });
          }}
        >
          + Test
        </button>
        <button type="button" className="btn small ghost" onClick={() => setAdvanced(true)}>
          Advanced
        </button>
      </div>
    </div>
  );
}
