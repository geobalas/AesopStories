/**
 * The raw Ink editor (docs/UI_SPEC.md §6): one scene's text in CodeMirror,
 * with lines the editor doesn't understand listed live and compiler messages
 * after 500 ms. Apply replaces the scene's text (even with problems: saving
 * never blocks); Cancel leaves it alone.
 */
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CompileClient } from '../../compiler/client';
import type { CompilerMessage } from '../../compiler/compile';
import { sceneText } from '../../edits';
import { editContextOf } from '../../state/editing';
import { useStore } from '../../state/store';
import { editorLine, previewSceneEdit } from '../../view/rawEditor';
import { inkHighlighting, inkLanguage } from './inkLanguage';

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', background: 'var(--panel)', color: 'var(--text)' },
  '.cm-content': { fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
  '.cm-gutters': { background: 'var(--panel-2)', color: 'var(--muted)', border: 'none' },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor': { borderLeftColor: 'var(--text)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    background: 'color-mix(in srgb, var(--accent) 30%, transparent) !important',
  },
});

function Editor({ scene }: { scene: string }) {
  const sources = useStore((s) => s.sources);
  const derived = useStore((s) => s.derived);
  const close = useStore((s) => s.openRawEditor);
  const dispatch = useStore((s) => s.dispatch);
  const initial = useMemo(
    () => (derived ? (sceneText(editContextOf(derived), scene) ?? '') : ''),
    // Only when the editor opens: later changes to the story don't reset what's typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene],
  );
  const [text, setText] = useState(initial);
  const [compile, setCompile] = useState<{ ink: string; messages: CompilerMessage[] } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const applyRef = useRef<() => void>(() => {});
  const cancelRef = useRef<() => void>(() => {});

  const preview = useMemo(
    () => (sources ? previewSceneEdit(sources, scene, text) : undefined),
    [sources, scene, text],
  );

  // Compile the whole story with this text, 500 ms after the last change.
  const client = useMemo(() => new CompileClient((r) => setCompile(r)), []);
  useEffect(() => () => client.dispose(), [client]);
  useEffect(() => {
    if (preview) client.request(preview.ink);
  }, [client, preview]);

  const apply = () => {
    const ok = text === initial || dispatch({ type: 'replaceSceneText', name: scene, text });
    if (ok) close(null);
  };
  useEffect(() => {
    applyRef.current = apply;
    cancelRef.current = () => close(null);
  });

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: initial,
        extensions: [
          lineNumbers(),
          history(),
          keymap.of([
            { key: 'Mod-Enter', run: () => (applyRef.current(), true) },
            { key: 'Escape', run: () => (cancelRef.current(), true) },
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          inkLanguage,
          inkHighlighting,
          theme,
          EditorView.lineWrapping,
          EditorView.updateListener.of((u) => {
            if (u.docChanged) setText(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    v.focus();
    return () => v.destroy();
  }, [initial]);

  const compiled = compile && preview && compile.ink === preview.ink ? compile : null;
  const compileProblems = (compiled?.messages ?? []).filter((m) => m.severity !== 'todo');
  const goTo = (line: number) => {
    const v = view.current;
    if (!v || line < 1 || line > v.state.doc.lines) return;
    const pos = v.state.doc.line(line).from;
    v.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    v.focus();
  };

  return (
    <div
      className="raw-editor"
      role="dialog"
      aria-label={`Edit ${scene} as Ink`}
      data-testid="raw-editor"
    >
      <header>
        <span>
          Edit <span className="mono">{scene}</span> as Ink
        </span>
        <span className="muted">Ctrl/⌘+Enter applies · Esc cancels</span>
      </header>
      <div className="raw-code" ref={host} data-testid="raw-code" />
      <div className="raw-problems" data-testid="raw-problems">
        {preview?.renamedTo ? (
          <div className="raw-warning" data-testid="raw-rename-warning">
            The first line now names the scene <span className="mono">{preview.renamedTo}</span>.
            Replies and other scenes that go to <span className="mono">{scene}</span> won’t be
            updated: rename the scene in its inspector to do that.
          </div>
        ) : null}
        {preview?.noHeader ? (
          <div className="raw-warning">
            The first line should be the scene header (<span className="mono">=== {scene} ===</span>
            ); without it these lines join the scene above.
          </div>
        ) : null}
        {preview?.diagnostics.map((d, i) => (
          <button
            key={`p${i}`}
            type="button"
            className={`raw-problem sev-${d.severity}`}
            onClick={() => goTo(d.line)}
          >
            Line {d.line}: {d.message}
          </button>
        ))}
        {compiled === null ? (
          <div className="muted">Checking with the Ink compiler…</div>
        ) : compileProblems.length === 0 ? (
          <div className="muted">The Ink compiler found no problems.</div>
        ) : (
          compileProblems.map((m, i) => {
            const line = m.line !== undefined && preview ? editorLine(preview, m.line) : undefined;
            return (
              <button
                key={`c${i}`}
                type="button"
                className={`raw-problem sev-${m.severity === 'error' ? 'error' : 'warning'}`}
                onClick={() => line !== undefined && goTo(line)}
              >
                Ink compiler:{' '}
                {line !== undefined
                  ? `line ${line}: `
                  : m.line !== undefined
                    ? `story line ${m.line}: `
                    : ''}
                {m.message}
              </button>
            );
          })
        )}
      </div>
      <footer>
        <button type="button" className="btn" data-testid="raw-cancel" onClick={() => close(null)}>
          Cancel
        </button>
        <button type="button" className="btn primary" data-testid="raw-apply" onClick={apply}>
          Apply
        </button>
      </footer>
    </div>
  );
}

export function RawInkEditor() {
  const scene = useStore((s) => s.rawEditor);
  if (!scene) return null;
  return (
    <div className="raw-backdrop">
      <Editor key={scene} scene={scene} />
    </div>
  );
}
