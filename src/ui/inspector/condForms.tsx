/**
 * Inspector forms for conditions and story facts (docs/UI_SPEC.md §6):
 * condition blocks, one-line conditional "go to" lines, and "set story fact".
 */
import { useState } from 'react';
import type { EditOp } from '../../edits';
import {
  factChangeOf,
  factType,
  quoteText,
  unquoteText,
  type CondItem,
  type FactChangeMode,
  type SetItem,
} from '../../semantics';
import type { CondBlockNode } from '../../syntax';
import { useStore } from '../../state/store';
import { ItemActions } from './actions';
import { ConditionBuilder } from './ConditionBuilder';
import { ScenePicker } from './flowForms';
import { condView, defaultCondition, runSelected } from './model';

/** Dispatches the op built from the selected condition block as it is now. */
function runOnBlock(make: (block: CondBlockNode) => EditOp | undefined): boolean {
  const st = useStore.getState();
  const id = st.selection?.cstId;
  const n = id !== undefined ? st.derived?.nodes.get(id) : undefined;
  if (n?.kind !== 'CondBlock') return false;
  const op = make(n);
  return op ? st.dispatch(op) : false;
}

export function CondForm({ item, knot }: { item: CondItem; knot: string }) {
  const view = useStore((s) => (s.derived ? condView(s.derived.view, item.cstId) : undefined));
  const current = useStore((s) => (view ? (s.condTabs[view.tabKey] ?? 0) : 0));
  const story = useStore((s) => s.derived?.analysis.story);
  const node = useStore((s) => s.derived?.nodes.get(item.cstId));
  const block = node?.kind === 'CondBlock' ? node : undefined;
  const hasElse = item.branches.some((b) => b.isElse);
  const visit = item.kind === 'visit';
  const n = item.branches.length;
  const keepIndex = Math.min(current, n - 1);
  const keepLabel = view?.tabs[keepIndex]?.label ?? `branch ${keepIndex + 1}`;
  const firstHasItems = (item.branches[0]?.body.length ?? 0) > 0;
  const canVisit =
    !visit &&
    !item.branches[0]?.isElse &&
    (n === 1 || (n === 2 && hasElse)) &&
    (n === 2 || firstHasItems);
  const onlyElseLeft = (i: number) =>
    item.branches.filter((_, j) => j !== i).every((b) => b.isElse);

  return (
    <div className="form" data-testid="cond-inspector">
      <h3>{visit ? '1st visit / later' : 'Condition'}</h3>
      {visit ? (
        <p className="muted">
          The first tab shows the first time the player reaches this scene; the other, every time
          after.
        </p>
      ) : null}
      {item.branches.map((b, i) => (
        <fieldset key={b.cstId} className="branch" data-testid="cond-branch">
          <legend>{view?.tabs[i]?.label ?? (b.isElse ? 'otherwise' : `if …`)}</legend>
          {b.isElse ? (
            <p className="muted">When nothing above is true.</p>
          ) : visit ? null : (
            <ConditionBuilder
              value={b.condition?.text ?? ''}
              testId={`branch-condition-${i}`}
              onCommit={(v) =>
                runOnBlock((blk) => {
                  const br = blk.branches[i];
                  return br
                    ? { type: 'setBranchCondition', cstId: br.id, condition: v }
                    : undefined;
                })
              }
            />
          )}
          {visit ? null : (
            <div className="actions">
              <button
                type="button"
                className="btn small ghost"
                disabled={i === 0 || b.isElse}
                title="Check this one earlier"
                onClick={() =>
                  runOnBlock((blk) => {
                    const br = blk.branches[i];
                    return br ? { type: 'moveBranch', cstId: br.id, dir: -1 } : undefined;
                  })
                }
              >
                ↑
              </button>
              <button
                type="button"
                className="btn small ghost"
                disabled={i >= n - 1 || b.isElse || item.branches[i + 1]?.isElse}
                title="Check this one later"
                onClick={() =>
                  runOnBlock((blk) => {
                    const br = blk.branches[i];
                    return br ? { type: 'moveBranch', cstId: br.id, dir: 1 } : undefined;
                  })
                }
              >
                ↓
              </button>
              <button
                type="button"
                className="btn small danger"
                disabled={n === 1 || onlyElseLeft(i)}
                title={
                  onlyElseLeft(i)
                    ? 'Only "otherwise" would be left: remove the condition instead'
                    : 'Remove this branch and its messages'
                }
                onClick={() =>
                  runOnBlock((blk) => {
                    const br = blk.branches[i];
                    return br ? { type: 'removeBranch', cstId: br.id } : undefined;
                  })
                }
              >
                Remove
              </button>
            </div>
          )}
        </fieldset>
      ))}
      <div className="actions wrap">
        {visit ? null : (
          <>
            <button
              type="button"
              className="btn small"
              data-testid="add-branch"
              onClick={() =>
                story &&
                runOnBlock((blk) => ({
                  type: 'addBranch',
                  block: blk.id,
                  branch: { condition: defaultCondition(story, knot) },
                }))
              }
            >
              + Condition
            </button>
            <button
              type="button"
              className="btn small"
              data-testid="add-otherwise"
              disabled={hasElse || !firstHasItems}
              title="Starts as a copy of the first branch"
              onClick={() =>
                runOnBlock((blk) => ({ type: 'addBranch', block: blk.id, branch: { else: true } }))
              }
            >
              + Otherwise
            </button>
          </>
        )}
        {canVisit ? (
          <button
            type="button"
            className="btn small"
            data-testid="to-visit"
            title={n === 1 ? 'The "later" tab starts as a copy' : undefined}
            onClick={() => runOnBlock((blk) => ({ type: 'convertToVisit', block: blk.id }))}
          >
            Convert to 1st visit / later
          </button>
        ) : null}
        {block ? (
          <button
            type="button"
            className="btn small"
            data-testid="unwrap"
            title={n > 1 ? 'The other branches and their messages are removed' : undefined}
            onClick={() =>
              runOnBlock((blk) => ({ type: 'unwrapCondition', block: blk.id, keep: keepIndex }))
            }
          >
            Remove condition, keep “{keepLabel}”
          </button>
        ) : null}
      </div>
      <ItemActions />
    </div>
  );
}

/** `{cond: -> scene}` */
export function CondDivertForm({ item }: { item: CondItem }) {
  const branch = item.branches[0];
  const target = branch?.body.find((b) => b.t === 'divert');
  return (
    <div className="form" data-testid="cond-divert-inspector">
      <h3>Go to scene, if…</h3>
      <div className="field">
        <label>Only if</label>
        <ConditionBuilder
          value={branch?.condition?.text ?? ''}
          testId="cond-divert-condition"
          onCommit={(v) =>
            runSelected((id) => ({ type: 'setCondDivertCondition', cstId: id, condition: v }))
          }
        />
      </div>
      <ScenePicker
        label="Goes to"
        value={target?.t === 'divert' ? target.target.raw : ''}
        onChange={(t) => runSelected((id) => ({ type: 'setTarget', cstId: id, target: t }))}
      />
      <ItemActions />
    </div>
  );
}

/** `~ fact = value` */
export function FactChangeForm({ item }: { item: SetItem }) {
  const vars = useStore((s) => s.derived?.analysis.story.vars);
  const facts = vars?.filter((v) => !v.isConst);
  const fact = facts?.find((v) => v.name === item.varName);
  const type = fact ? factType(fact.value) : 'other';
  const [draft, setDraft] = useState<string | null>(null);
  const change = factChangeOf(item.op, item.expr);
  // Increase / decrease are offered for number facts; other changes of other facts are Ink.
  if (item.op !== '=' && type !== 'number') {
    return (
      <div className="form">
        <h3>Story fact change</h3>
        <p className="muted">
          <code>
            ~ {item.varName} {item.op} {item.expr}
          </code>
          <br />
          This kind of change is edited as Ink (scene ⋯ → Edit as Ink).
        </p>
        <ItemActions />
      </div>
    );
  }
  const setValue = (v: string) =>
    runSelected((id) => ({ type: 'setFactChange', cstId: id, value: v }));
  const commitDraft = () => {
    if (draft === null) return;
    const d = draft;
    setDraft(null);
    if (type === 'text') setValue(quoteText(d));
    else if (type === 'number') {
      if (/^-?\d+(?:\.\d+)?$/.test(d.trim())) setValue(d.trim());
    } else if (d.trim() && !/[{}]/.test(d)) setValue(d.trim());
  };
  const shown = type === 'text' ? unquoteText(item.expr) : change.value;
  const setMode = (mode: FactChangeMode) =>
    runSelected((id) => ({ type: 'setFactChange', cstId: id, mode }));
  return (
    <div className="form" data-testid="fact-change-inspector">
      <h3>{type === 'number' ? 'Change story fact' : 'Set story fact'}</h3>
      <div className="field">
        <label htmlFor="fact-change-name">Story fact</label>
        <select
          id="fact-change-name"
          data-testid="fact-change-name"
          value={item.varName}
          onChange={(e) => {
            const next = facts?.find((v) => v.name === e.target.value);
            if (!next) return;
            // A different fact keeps the value when the type matches, else takes its default.
            const value = factType(next.value) === type ? undefined : next.value.trim();
            // Only numbers are increased or decreased: another fact is set instead.
            const toSet = change.mode !== 'set' && factType(next.value) !== 'number';
            runSelected((id) => ({
              type: 'setFactChange',
              cstId: id,
              name: next.name,
              ...(value !== undefined ? { value } : {}),
              ...(toSet ? { mode: 'set' as const } : {}),
            }));
          }}
        >
          {!fact ? <option value={item.varName}>{item.varName} (not a story fact)</option> : null}
          {facts?.map((v) => (
            <option key={v.name} value={v.name}>
              {v.name}
            </option>
          ))}
        </select>
      </div>
      {type === 'number' ? (
        <div className="field">
          <label htmlFor="fact-change-mode">Change</label>
          <select
            id="fact-change-mode"
            data-testid="fact-change-mode"
            value={change.mode}
            onChange={(e) => setMode(e.target.value as FactChangeMode)}
          >
            <option value="set">Set to a value</option>
            <option value="add">Increase by</option>
            <option value="subtract">Decrease by</option>
          </select>
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="fact-change-value">{change.mode === 'set' ? 'Becomes' : 'By'}</label>
        {type === 'bool' ? (
          <select
            id="fact-change-value"
            data-testid="fact-change-value"
            value={item.expr.trim()}
            onChange={(e) => setValue(e.target.value)}
          >
            {['true', 'false'].includes(item.expr.trim()) ? null : (
              <option value={item.expr}>{item.expr}</option>
            )}
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
        ) : (
          <input
            id="fact-change-value"
            data-testid="fact-change-value"
            type={type === 'number' ? 'number' : 'text'}
            value={draft ?? shown}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitDraft();
              if (e.key === 'Escape') setDraft(null);
            }}
          />
        )}
        {type === 'other' ? <div className="hint">Written as Ink.</div> : null}
      </div>
      <ItemActions />
    </div>
  );
}
