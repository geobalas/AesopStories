/**
 * Variants of a cycle / sequence in a message (`{&a|b}` …): the kind and the
 * texts, one field each. Sequences whose variants hold more than text are
 * edited as Ink instead.
 */
import { sequenceVariants, type EditOp } from '../../edits';
import type { MessageItem } from '../../semantics';
import type { SequenceNode, SequenceType } from '../../syntax';
import { useStore } from '../../state/store';
import { TextField } from './fields';

const KINDS: Array<[SequenceType, string]> = [
  ['cycle', 'In turn, then start again'],
  ['stopping', 'In turn, then keep the last'],
  ['shuffle', 'At random'],
  ['once', 'Each once, then nothing'],
];

/** The top-level sequences of the selected message, as they are now. */
function sequencesOf(cstId: number | undefined): SequenceNode[] {
  const d = useStore.getState().derived;
  const n = cstId !== undefined ? d?.nodes.get(cstId) : undefined;
  if (n?.kind !== 'ContentLine') return [];
  return n.inline.filter((x): x is SequenceNode => x.kind === 'Sequence');
}

function runOnSeq(
  index: number,
  make: (seq: SequenceNode, variants: string[]) => EditOp | undefined,
  merge?: string,
) {
  const st = useStore.getState();
  const seq = sequencesOf(st.selection?.cstId)[index];
  const variants = seq && sequenceVariants(seq);
  if (!seq || !variants) return;
  const op = make(seq, variants);
  if (op) st.dispatch(op, merge !== undefined ? { merge } : {});
}

export function Variants({ item }: { item: MessageItem }) {
  const seqs = useStore((s) => {
    const n = s.derived?.nodes.get(item.cstId);
    return n?.kind === 'ContentLine' ? n.inline : undefined;
  });
  const list = (seqs ?? []).filter((x): x is SequenceNode => x.kind === 'Sequence');
  if (list.length === 0) return null;
  return (
    <>
      {list.map((seq, si) => {
        const variants = sequenceVariants(seq);
        return (
          <fieldset key={si} data-testid="variants">
            <legend>Variants{list.length > 1 ? ` ${si + 1}` : ''}</legend>
            {!variants ? (
              <p className="muted">These variants hold more than text: edit them as Ink.</p>
            ) : (
              <>
                <div className="field">
                  <label htmlFor={`seq-kind-${si}`}>Shown</label>
                  <select
                    id={`seq-kind-${si}`}
                    data-testid="variants-kind"
                    value={seq.seqType}
                    onChange={(e) =>
                      runOnSeq(si, (s, v) => ({
                        type: 'setVariants',
                        cstId: s.id,
                        variants: v,
                        seqType: e.target.value as SequenceType,
                      }))
                    }
                  >
                    {KINDS.map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                {variants.map((text, vi) => (
                  <div key={vi} className="variant-row">
                    <TextField
                      label={`${vi + 1}.`}
                      value={text}
                      testId={`variant-${vi}`}
                      onCommit={(v, m) =>
                        runOnSeq(
                          si,
                          (s, all) => ({
                            type: 'setVariants',
                            cstId: s.id,
                            variants: all.map((x, j) => (j === vi ? v : x)),
                          }),
                          m,
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn small ghost"
                      aria-label={`Remove variant ${vi + 1}`}
                      disabled={variants.length <= 1}
                      onClick={() =>
                        runOnSeq(si, (s, all) => ({
                          type: 'setVariants',
                          cstId: s.id,
                          variants: all.filter((_, j) => j !== vi),
                        }))
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn small"
                  data-testid="add-variant"
                  onClick={() =>
                    runOnSeq(si, (s, all) => ({
                      type: 'setVariants',
                      cstId: s.id,
                      variants: [...all, all.at(-1) ?? ''],
                    }))
                  }
                >
                  + Variant
                </button>
              </>
            )}
          </fieldset>
        );
      })}
    </>
  );
}
