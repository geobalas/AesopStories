/**
 * The inspector (docs/UI_SPEC.md §6): a form for the selected item, or the
 * story summary and view settings when nothing is selected.
 */
import { useRef } from 'react';
import { messageEditText, strayStatus } from '../../edits';
import type { Character } from '../../format/files';
import type { Item, MessageItem, TagLineItem } from '../../semantics';
import { defaultSender, editContextOf, findItem } from '../../state/editing';
import { useStore, type ViewSettings } from '../../state/store';
import { useProblems } from '../panels/useProblems';
import { ItemActions } from './actions';
import { CondDivertForm, CondForm, FactChangeForm } from './condForms';
import { DivertForm, ReplyForm, SceneForm } from './flowForms';
import { Variants } from './Variants';
import { ContactSelect, DurationField, TextField } from './fields';
import { run, selectedItem, setNamedTag } from './model';
import { TagList } from './TagList';
import { useField } from './useField';

const NO_CHARS: Character[] = [];
let mergeSeq = 0;

function useCharacters(): Character[] {
  return useStore((s) => (s.derived?.characters.ok ? s.derived.characters.value : NO_CHARS));
}

function MessageText({ item }: { item: MessageItem }) {
  const knot = useStore((s) => s.selection?.knot ?? '');
  const derived = useStore((s) => s.derived)!;
  const edit = messageEditText(editContextOf(derived), item.cstId) ?? {
    text: item.text.plain,
    ink: false,
  };
  const f = useField(edit.text, (v, merge) =>
    run((it) => ({ type: 'setMessageText', cstId: it.cstId, text: v, ink: edit.ink }), merge),
  );
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="field">
      <label htmlFor="msg-text">Text</label>
      <textarea
        id="msg-text"
        ref={ref}
        data-testid="message-text"
        value={f.value}
        rows={3}
        onChange={(e) => f.set(e.target.value.replace(/\n/g, ' '))}
        onFocus={f.onFocus}
        onBlur={f.onBlur}
        onKeyDown={(e) => {
          const st = useStore.getState();
          if (e.key === 'Enter') {
            // Messages are single lines: Enter starts the next message.
            e.preventDefault();
            f.flush();
            const cur = selectedItem();
            if (cur?.t !== 'message') return;
            st.setEditing({
              mode: 'draft',
              knot,
              anchor: { cstId: cur.cstId, where: 'after' },
              ...(cur.from ? { from: cur.from } : {}),
            });
          } else if (e.key === 'Backspace' && f.value === '') {
            e.preventDefault();
            const cur = selectedItem();
            if (cur) st.dispatch({ type: 'deleteItem', cstId: cur.cstId });
          }
        }}
      />
      {edit.ink ? <div className="hint">This message contains Ink, shown as written.</div> : null}
    </div>
  );
}

type AfterMode = 'none' | 'timed' | 'untimed' | 'offline';

function AfterMessage({ item }: { item: MessageItem }) {
  const busy = item.tags.find((t) => t.name === 'busy');
  const logout = item.tags.some((t) => t.name === 'logout');
  const mode: AfterMode = busy
    ? busy.args.length >= 3
      ? 'timed'
      : 'untimed'
    : logout
      ? 'offline'
      : 'none';
  const contact = busy?.args[0] || item.from || '';
  const reason = busy?.args[1] ?? '';
  const duration = busy?.args[2] ?? '';
  const busyBody = (m: 'timed' | 'untimed', r: string, d: string) =>
    m === 'timed'
      ? `busy:${contact}:${r || 'busy'}:${d || '5m'}`
      : `busy:${contact}:${r || 'busy'}`;
  const choose = (m: AfterMode) => {
    const merge = `after:${++mergeSeq}`;
    if (m !== 'offline') setNamedTag('logout', undefined, merge);
    if (m === 'none' || m === 'offline') setNamedTag('busy', undefined, merge);
    if (m === 'offline') setNamedTag('logout', 'logout', merge);
    if (m === 'timed' || m === 'untimed') setNamedTag('busy', busyBody(m, reason, duration), merge);
  };
  return (
    <fieldset className="after">
      <legend>After this message</legend>
      <select
        data-testid="after-mode"
        value={mode}
        onChange={(e) => choose(e.target.value as AfterMode)}
      >
        <option value="none">Nothing</option>
        <option value="timed">Busy for a while</option>
        <option value="untimed">Busy until freed</option>
        <option value="offline">Goes offline</option>
      </select>
      {mode === 'timed' || mode === 'untimed' ? (
        <>
          {mode === 'timed' ? (
            <DurationField
              label="Busy for"
              value={duration}
              testId="busy-duration"
              onCommit={(v, m) =>
                setNamedTag('busy', busyBody(v ? 'timed' : 'untimed', reason, v), m)
              }
            />
          ) : null}
          <TextField
            label="Reason (for you; the player doesn't see it)"
            value={reason}
            testId="busy-reason"
            onCommit={(v, m) =>
              setNamedTag('busy', busyBody(mode, v.replace(/:/g, '-'), duration), m)
            }
          />
        </>
      ) : null}
    </fieldset>
  );
}

function MessageForm({ item }: { item: MessageItem }) {
  const characters = useCharacters();
  const tag = (name: string) => item.tags.find((t) => t.name === name);
  return (
    <div className="form" data-testid="message-inspector">
      <h3>Message</h3>
      <ContactSelect
        label="From"
        value={item.from ?? ''}
        characters={characters}
        testId="sender"
        onChange={(id) => run((it) => ({ type: 'setSender', cstId: it.cstId, contact: id }))}
      />
      <MessageText item={item} />
      <Variants item={item} />
      <DurationField
        label="Wait before"
        value={tag('delay')?.args[0] ?? ''}
        testId="wait-before"
        onCommit={(v, m) => setNamedTag('delay', v ? `delay:${v}` : undefined, m)}
      />
      <DurationField
        label="Typing time"
        value={tag('typing')?.args[0] ?? ''}
        onCommit={(v, m) => setNamedTag('typing', v ? `typing:${v}` : undefined, m)}
      />
      <AfterMessage item={item} />
      <fieldset>
        <legend>Also</legend>
        <TagList
          tags={item.tags}
          hide={['from', 'delay', 'typing', 'busy', 'logout']}
          addable={['unlock', 'free', 'kill', 'checkpoint', 'anchor', 'intro', 'intro_end']}
          {...(item.from ? { sender: item.from } : {})}
          characters={characters}
        />
      </fieldset>
      <ItemActions />
    </div>
  );
}

function TagLineForm({ item, knot }: { item: TagLineItem; knot: string }) {
  const characters = useCharacters();
  const sender = useStore((s) =>
    s.derived ? defaultSender(s.derived, knot, item.cstId) : undefined,
  );
  // 0: fine; 1: a status the game shows after the next message; 2: and it can move up.
  const stray = useStore((s) => {
    if (!s.derived) return 0;
    const st = strayStatus(editContextOf(s.derived), item.cstId);
    return st ? (st.above ? 2 : 1) : 0;
  });
  return (
    <div className="form" data-testid="tags-inspector">
      <h3>Status and waits</h3>
      {stray ? (
        <div className="callout warning" data-testid="stray-status">
          <p>
            The game shows a status after the message on its line. On a line of its own, it happens
            after the next message, not here.
          </p>
          {stray === 2 ? (
            <button
              type="button"
              className="btn small"
              onClick={() =>
                useStore.getState().dispatch({ type: 'moveStatusUp', cstId: item.cstId })
              }
            >
              Put on the message above
            </button>
          ) : null}
        </div>
      ) : (
        <p className="muted">These apply when the story reaches this point.</p>
      )}
      <TagList
        tags={item.tags}
        addable={[
          'delay',
          'busy',
          'free',
          'unlock',
          'kill',
          'checkpoint',
          'anchor',
          'intro',
          'intro_end',
        ]}
        {...(sender ? { sender } : {})}
        characters={characters}
      />
      <ItemActions />
    </div>
  );
}

const KIND_TITLE: Partial<Record<Item['t'], string>> = {
  choice: 'Reply',
  cond: 'Condition',
  set: 'Story fact change',
  logic: 'Logic',
  divert: 'Go to scene',
  raw: 'Ink the editor doesn’t model',
  gather: 'Rejoin point',
};

function OtherForm({ item }: { item: Item }) {
  const text = useStore((s) => {
    const n = s.derived?.nodes.get(item.cstId);
    return n ? s.derived!.validation.src.slice(n.span.start, n.span.end).trimEnd() : '';
  });
  const movable = ['set', 'logic', 'divert', 'cond'].includes(item.t);
  return (
    <div className="form">
      <h3>{KIND_TITLE[item.t] ?? 'Item'}</h3>
      <pre className="ink-preview">{text}</pre>
      {movable ? <ItemActions /> : null}
    </div>
  );
}

const VIEW_TOGGLES: Array<{ key: keyof ViewSettings; label: string }> = [
  { key: 'compact', label: 'Compact cards' },
  { key: 'showLogic', label: 'Show logic chips' },
  { key: 'minimap', label: 'Minimap' },
];

function Summary() {
  const derived = useStore((s) => s.derived);
  const settings = useStore((s) => s.viewSettings);
  const setSetting = useStore((s) => s.setViewSetting);
  const problems = useProblems();
  if (!derived) return null;
  const story = derived.analysis.story;
  let messages = 0;
  let words = 0;
  const count = (items: Item[]) =>
    items.forEach((it) => {
      if (it.t === 'message') {
        messages++;
        words += it.text.plain.split(/\s+/).filter(Boolean).length;
      }
      if (it.t === 'choice') count(it.body);
      if (it.t === 'cond') it.branches.forEach((b) => count(b.body));
    });
  story.knots.forEach((k) => {
    count(k.body);
    k.stitches.forEach((st) => count(st.body));
  });
  const chars = derived.characters.ok ? derived.characters.value.length : 0;
  const endings = derived.endings.ok ? Object.keys(derived.endings.value).length : 0;
  const introScreens = derived.intro.ok ? derived.intro.value.screens.length : undefined;
  const n = (sev: string) => problems.filter((p) => p.severity === sev).length;
  return (
    <div className="form" data-testid="summary">
      <h3>Story</h3>
      <dl className="stats">
        <dt>Scenes</dt>
        <dd>{story.knots.length}</dd>
        <dt>Messages</dt>
        <dd>{messages}</dd>
        <dt>Words</dt>
        <dd>{words}</dd>
        <dt>Characters</dt>
        <dd>{chars}</dd>
        <dt>Endings</dt>
        <dd>{endings}</dd>
        <dt>Intro screens</dt>
        <dd data-testid="summary-intro">
          {introScreens === undefined ? 'intro.json can’t be read' : introScreens}
        </dd>
        <dt>Problems</dt>
        <dd>
          {n('error')} errors, {n('warning')} warnings
        </dd>
      </dl>
      <h3>View settings</h3>
      <div className="field">
        <label htmlFor="back-edges">Links back to earlier scenes</label>
        <select
          id="back-edges"
          value={settings.backEdges}
          onChange={(e) => setSetting('backEdges', e.target.value as ViewSettings['backEdges'])}
        >
          <option value="chips">Show as chips</option>
          <option value="arrows">Draw arrows</option>
        </select>
      </div>
      {VIEW_TOGGLES.map((t) => (
        <label key={t.key} className="check">
          <input
            type="checkbox"
            checked={settings[t.key] as boolean}
            onChange={(e) => setSetting(t.key, e.target.checked as never)}
          />
          {t.label}
        </label>
      ))}
    </div>
  );
}

export function Inspector() {
  const open = useStore((s) => s.panels.inspectorOpen);
  const setPanels = useStore((s) => s.setPanels);
  const selection = useStore((s) => s.selection);
  const key = useStore((s) => s.selectionKey);
  const item = useStore((s) =>
    s.selection?.cstId !== undefined && s.derived
      ? findItem(s.derived.analysis.story, s.selection.cstId)
      : undefined,
  );
  if (!open) {
    return (
      <aside className="inspector closed">
        <button
          type="button"
          className="btn ghost"
          title="Show the inspector"
          onClick={() => setPanels({ inspectorOpen: true })}
        >
          ‹
        </button>
      </aside>
    );
  }
  let body;
  if (!selection) body = <Summary />;
  else if (item?.t === 'message') body = <MessageForm item={item} />;
  else if (item?.t === 'tagline') body = <TagLineForm item={item} knot={selection.knot} />;
  else if (item?.t === 'choice') body = <ReplyForm item={item} knot={selection.knot} />;
  else if (item?.t === 'divert') body = <DivertForm item={item} />;
  else if (item?.t === 'cond' && item.inline) body = <CondDivertForm item={item} />;
  else if (item?.t === 'cond') body = <CondForm item={item} knot={selection.knot} />;
  else if (item?.t === 'set') body = <FactChangeForm item={item} />;
  else if (item) body = <OtherForm item={item} />;
  else body = <SceneForm knot={selection.knot} />;
  return (
    <aside className="inspector" aria-label="Inspector" data-testid="inspector">
      <header>
        <span>Inspector</span>
        <button
          type="button"
          className="btn ghost small"
          title="Hide the inspector"
          onClick={() => setPanels({ inspectorOpen: false })}
        >
          ›
        </button>
      </header>
      <div className="inspector-body" key={key}>
        {body}
      </div>
    </aside>
  );
}
