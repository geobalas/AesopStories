import { useMemo } from 'react';
import type { FileKey } from '../../edits/patch';
import { useStore } from '../../state/store';
import { sideBySide } from '../../storage/diff';

const FILES: FileKey[] = ['ink', 'characters', 'endings'];

export function CompareDialog() {
  const compare = useStore((s) => s.compare);
  const story = useStore((s) => s.story);
  const set = useStore((s) => s.set);
  const files = useMemo(
    () =>
      compare
        ? FILES.filter((f) => compare.left[f] !== compare.right[f]).map((f) => ({
            f,
            rows: sideBySide(compare.left[f], compare.right[f]),
          }))
        : [],
    [compare],
  );
  if (!compare) return null;
  return (
    <div className="overlay" onClick={() => set({ compare: undefined })}>
      <div
        className="dialog compare"
        role="dialog"
        aria-label={compare.title}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>{compare.title}</h2>
          <button type="button" className="btn" onClick={() => set({ compare: undefined })}>
            Close
          </button>
        </header>
        <div className="compare-body">
          {files.length === 0 ? <p className="muted">The texts are the same.</p> : null}
          {files.map(({ f, rows }) => (
            <section key={f}>
              <h3>{story?.files[f] ?? f}</h3>
              <table className="diff">
                <thead>
                  <tr>
                    <th colSpan={2}>{compare.leftLabel}</th>
                    <th colSpan={2}>{compare.rightLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) =>
                    r.kind === 'fold' ? (
                      <tr key={i} className="fold">
                        <td colSpan={4}>… {r.hidden} unchanged lines …</td>
                      </tr>
                    ) : (
                      <tr key={i} className={r.kind}>
                        <td className="ln">{r.left?.n}</td>
                        <td className={r.left ? 'l' : 'l empty'}>{r.left?.text}</td>
                        <td className="ln">{r.right?.n}</td>
                        <td className={r.right ? 'r' : 'r empty'}>{r.right?.text}</td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
