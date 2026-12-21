import type { EditOp } from '../../edits';
import type { Severity } from '../../syntax';
import { useStore } from '../../state/store';
import type { Problem } from '../../validation';

const ICON: Record<Severity, string> = { error: '●', warning: '▲', info: 'ℹ' };
const LABEL: Record<Severity, string> = { error: 'Errors', warning: 'Warnings', info: 'Tips' };
const SEVERITIES: Severity[] = ['error', 'warning', 'info'];

export function ProblemsPanel({ problems }: { problems: Problem[] }) {
  const panels = useStore((s) => s.panels);
  const setPanels = useStore((s) => s.setPanels);
  const select = useStore((s) => s.select);
  const dispatch = useStore((s) => s.dispatch);
  const story = useStore((s) => s.story);
  const selection = useStore((s) => s.selection);
  const compiling = useStore((s) => s.compile.status === 'running');
  const counts = Object.fromEntries(
    SEVERITIES.map((s) => [s, problems.filter((p) => p.severity === s).length]),
  ) as Record<Severity, number>;
  const shown = problems.filter((p) => panels.filter[p.severity]);

  return (
    <section
      className={`problems${panels.problemsOpen ? ' open' : ''}`}
      aria-label="Problems"
      data-testid="problems"
    >
      <header>
        <button
          type="button"
          className="btn ghost"
          aria-expanded={panels.problemsOpen}
          onClick={() => setPanels({ problemsOpen: !panels.problemsOpen })}
        >
          {panels.problemsOpen ? '▾' : '▸'} Problems
        </button>
        {SEVERITIES.map((s) => (
          <button
            key={s}
            type="button"
            className={`filter sev-${s}`}
            aria-pressed={panels.filter[s]}
            title={`Show ${LABEL[s].toLowerCase()}`}
            onClick={() =>
              setPanels({
                filter: { ...panels.filter, [s]: !panels.filter[s] },
                problemsOpen: true,
              })
            }
          >
            {ICON[s]} {counts[s]} {LABEL[s].toLowerCase()}
          </button>
        ))}
        {compiling ? <span className="muted">Checking with the Ink compiler…</span> : null}
      </header>
      {panels.problemsOpen ? (
        <ul className="problem-list">
          {shown.length === 0 ? (
            <li className="muted empty">
              {problems.length === 0 ? 'No problems found.' : 'Nothing to show with these filters.'}
            </li>
          ) : null}
          {shown.map((p) => {
            const loc = p.location;
            const file = loc.file === 'ink' ? '' : `${story?.files[loc.file] ?? loc.file} `;
            const selected =
              !!selection && loc.cstId !== undefined && selection.cstId === loc.cstId;
            return (
              <li
                key={p.id}
                className={`problem sev-${p.severity}${selected ? ' selected' : ''}`}
                data-testid="problem"
                data-rule={p.rule}
                onClick={() => {
                  if (loc.file === 'intro') useStore.getState().openIntro(loc.screen);
                  else if (loc.knot)
                    select(
                      { knot: loc.knot, ...(loc.cstId !== undefined ? { cstId: loc.cstId } : {}) },
                      true,
                    );
                }}
              >
                <span className="icon" aria-label={p.severity}>
                  {ICON[p.severity]}
                </span>
                <span className="problem-message">{p.message}</span>
                <span className="where">
                  {loc.knot ? <span className="scene">{loc.knot}</span> : null}
                  <span className="line">
                    {file}line {loc.line}
                  </span>
                </span>
                {p.quickFixes?.map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    className="btn small"
                    onClick={(e) => {
                      e.stopPropagation();
                      // A new character or ending opens in the sidebar, to name it.
                      if (dispatch(f.op)) revealFix(f.op);
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

function revealFix(op: EditOp) {
  const st = useStore.getState();
  if (op.type === 'addCharacter') st.openSidebarItem({ kind: 'character', id: op.id });
  if (op.type === 'addEnding') st.openSidebarItem({ kind: 'ending', id: op.id });
  if (op.type === 'addIntroScreen') {
    const screens = st.derived?.intro.ok ? st.derived.intro.value.screens.length : 0;
    st.openIntro(op.at ?? Math.max(0, screens - 1));
  }
  if (op.type === 'renewIntroId' || op.type === 'removeIntroUnknownFields') st.openIntro();
  if (op.type === 'deleteIntroScreen') {
    const left = st.derived?.intro.ok ? st.derived.intro.value.screens.length : 0;
    st.openIntro(left > 0 ? Math.min(op.index, left - 1) : undefined);
  }
}
