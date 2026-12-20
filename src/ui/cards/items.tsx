import { Handle, Position } from '@xyflow/react';
import type {
  ChipView,
  CondView,
  ForkView,
  ItemView,
  MessageView,
  ReplyView,
  TargetView,
} from '../../view/cards';
import { Fragment, type ReactNode } from 'react';
import { useStore } from '../../state/store';
import { useFocusScene } from '../canvas/focus';
import { useCard } from './CardContext';
import { DraftEditor, InlineEditor, InsertGap } from './editing';
import { sameAnchor } from './insert';

const WAIT_ICONS = { delay: '⏱', busy: '⏸', free: '▶', offline: '⏻' } as const;

/** `data-cst` value: the model items a row shows, for selection highlighting. */
const cst = (item: ItemView): string | undefined =>
  item.srcs && item.srcs.length > 0 ? item.srcs.join(' ') : undefined;

function SourceHandle({ id }: { id?: string }) {
  if (!id) return null;
  return (
    <Handle
      type="source"
      position={Position.Right}
      id={id}
      className="item-handle"
      title="Drag to a scene, or to empty space for a new scene"
    />
  );
}

function Chips({ chips }: { chips: ChipView[] }) {
  if (chips.length === 0) return null;
  return (
    <div className="chips">
      {chips.map((c) => (
        <span key={c.key} className={`chip tone-${c.tone}`} title={c.title}>
          {c.text}
        </span>
      ))}
    </div>
  );
}

export function Target({ target, inReply }: { target: TargetView; inReply?: boolean }) {
  const focus = useFocusScene();
  const mode = useStore((s) => s.viewSettings.backEdges);
  if (target.kind === 'scene' && target.back && mode === 'chips') {
    return (
      <button
        type="button"
        className="back-chip nodrag"
        title={`Goes back to ${target.name}`}
        onClick={(e) => {
          e.stopPropagation();
          focus(target.name);
        }}
      >
        ↩ {target.name}
      </button>
    );
  }
  const arrow = target.conditional ? '⇢' : '→';
  const name = target.kind === 'done' ? 'DONE' : target.kind === 'end' ? 'END' : target.name;
  return (
    <span>
      {arrow} <span className="target">{name}</span>
      {target.kind === 'missing' && !inReply ? ' (missing)' : ''}
      {target.label ? ` if ${target.label}` : ''}
    </span>
  );
}

function Message({ item }: { item: MessageView }) {
  const { knot } = useCard();
  const editing = useStore((s) =>
    s.editing?.mode === 'text' && s.editing.cstId === item.cstId ? s.editing : undefined,
  );
  return (
    <div
      className="item bubble message"
      data-testid="message"
      data-cst={cst(item)}
      style={{
        background: `color-mix(in srgb, ${item.color} 18%, transparent)`,
        borderLeftColor: item.color,
      }}
    >
      {item.showSender && item.senderName ? <div className="sender">{item.senderName}</div> : null}
      {editing ? (
        <InlineEditor key={editing.cstId} cstId={editing.cstId} caret={editing.caret} />
      ) : (
        <div
          className="text"
          onDoubleClick={(e) => {
            e.stopPropagation();
            const st = useStore.getState();
            st.select({ knot, cstId: item.cstId });
            st.setEditing({ mode: 'text', cstId: item.cstId });
          }}
        >
          {item.text}
        </div>
      )}
      {item.target ? (
        <div className="divert">
          <Target target={item.target} />
        </div>
      ) : null}
      <Chips chips={item.chips} />
      <SourceHandle id={item.handle} />
    </div>
  );
}

/** Every model item shown inside a row (for expanding collapsed reply bodies). */
function srcsWithin(items: ItemView[], out = new Set<number>()): Set<number> {
  for (const it of items) {
    it.srcs?.forEach((s) => out.add(s));
    if (it.kind === 'reply') srcsWithin(it.body, out);
    if (it.kind === 'fork') it.replies.forEach((r) => srcsWithin([r], out));
    if (it.kind === 'cond') it.tabs.forEach((t) => srcsWithin(t.items, out));
  }
  return out;
}

function CollapsedBody({ item }: { item: ReplyView }) {
  const messages = item.body.filter((b) => b.kind === 'message').length;
  const text =
    messages > 0
      ? `${messages} message${messages === 1 ? '' : 's'}`
      : `${item.body.length} item${item.body.length === 1 ? '' : 's'}`;
  return (
    <div className="collapsed-body" title="Select the reply to show these">
      {text}
    </div>
  );
}

function Reply({ item }: { item: ReplyView }) {
  const hasBody = item.body.length > 0;
  const compact = useStore((s) => s.viewSettings.compact);
  const expanded = useStore((s) => {
    if (!compact) return true;
    const id = s.editing?.mode === 'text' ? s.editing.cstId : s.selection?.cstId;
    const draft = s.editing?.mode === 'draft' ? s.editing.anchor : undefined;
    const ids = srcsWithin([item]);
    return (
      (id !== undefined && ids.has(id)) ||
      (draft !== undefined && 'cstId' in draft && ids.has(draft.cstId))
    );
  });
  return (
    <div className="item reply-wrap">
      {item.condition ? (
        <div className="cond-chip" title={`Shown only if ${item.condition}`}>
          if {item.condition}
        </div>
      ) : null}
      <div
        className="bubble reply"
        data-testid="reply"
        data-cst={cst(item)}
        style={{ position: 'relative' }}
      >
        <span className="label">{item.label}</span>
        {item.once ? (
          <span className="once" title="Disappears after use">
            1×
          </span>
        ) : null}
        {item.target && !hasBody ? (
          <div className="reply-target">
            <Target target={item.target} inReply />
          </div>
        ) : null}
        <Chips chips={item.chips} />
        {hasBody ? null : <SourceHandle id={item.handle} />}
      </div>
      <ReplyDraft item={item} />
      {hasBody ? (
        expanded ? (
          <div className="reply-body">
            <ItemList items={item.body} />
          </div>
        ) : (
          <CollapsedBody item={item} />
        )
      ) : null}
      {hasBody ? (
        // The reply's messages come first; where it goes next is drawn after them.
        <div className="reply-end" data-testid="reply-end">
          {item.target ? <Target target={item.target} /> : null}
          <SourceHandle id={item.handle} />
        </div>
      ) : null}
    </div>
  );
}

/** A draft at the start of a reply's body (its first inline message). */
function ReplyDraft({ item }: { item: ReplyView }) {
  const draft = useStore((s) =>
    s.editing?.mode === 'draft' &&
    'container' in s.editing.anchor &&
    s.editing.anchor.container === item.cstId
      ? s.editing
      : undefined,
  );
  if (!draft) return null;
  return (
    <div className="reply-body">
      <DraftEditor anchor={draft.anchor} {...(draft.from ? { from: draft.from } : {})} />
    </div>
  );
}

function Fork({ item }: { item: ForkView }) {
  return (
    <div className="item">
      <div
        className={`fork ${item.layout}`}
        style={{ gridTemplateColumns: `repeat(${item.replies.length}, minmax(0, 1fr))` }}
      >
        {item.replies.map((r) => (
          <div className="fork-col" key={r.key}>
            <Reply item={r} />
          </div>
        ))}
      </div>
      <div className="rejoin">{item.rejoinLabel ? `rejoin (${item.rejoinLabel})` : 'rejoin'}</div>
    </div>
  );
}

function Cond({ item }: { item: CondView }) {
  const { knot } = useCard();
  const selected = useStore((s) => s.condTabs[item.tabKey] ?? 0);
  const setTab = useStore((s) => s.setCondTab);
  const select = useStore((s) => s.select);
  const index = Math.min(selected, item.tabs.length - 1);
  const tab = item.tabs[index];
  return (
    <div className="item cond" data-testid="cond" data-cst={cst(item)}>
      <div className="cond-tabs" role="tablist">
        {item.tabs.map((t, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            className="cond-tab nodrag"
            aria-selected={i === index}
            title={t.title}
            onClick={(e) => {
              e.stopPropagation();
              setTab(item.tabKey, i);
              select({ knot, cstId: item.cstId });
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="cond-body" role="tabpanel">
        {tab && tab.items.length > 0 ? (
          <ItemList items={tab.items} />
        ) : (
          <div className="empty">Nothing here</div>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        id={item.handle}
        className="item-handle"
        isConnectable={false}
        style={{ opacity: 0 }}
      />
    </div>
  );
}

function Item({ item }: { item: ItemView }) {
  const showLogic = useStore((s) => s.viewSettings.showLogic);
  switch (item.kind) {
    case 'message':
      return <Message item={item} />;
    case 'wait':
      return (
        <div className="item wait" data-cst={cst(item)}>
          {WAIT_ICONS[item.icon]} {item.text}
        </div>
      );
    case 'reply':
      return <Reply item={item} />;
    case 'fork':
      return <Fork item={item} />;
    case 'cond':
      return <Cond item={item} />;
    case 'fact':
      return (
        <div className="item fact" data-cst={cst(item)}>
          {item.text}
        </div>
      );
    case 'logic':
      return showLogic ? (
        <div className="item logic" data-cst={cst(item)}>
          {item.text}
        </div>
      ) : null;
    case 'divert':
      return (
        <div
          className={`item divert${item.target.conditional ? ' conditional' : ''}${item.target.kind === 'missing' ? ' missing' : ''}`}
          data-cst={cst(item)}
        >
          <Target target={item.target} />
          <SourceHandle id={item.handle} />
        </div>
      );
    case 'end':
      return (
        <div className="item end" data-cst={cst(item)}>
          ■ {item.text}
        </div>
      );
    case 'chips':
      return (
        <div className="item" data-cst={cst(item)}>
          <Chips chips={item.chips} />
          <SourceHandle id={item.handle} />
        </div>
      );
    case 'raw':
      return (
        <pre className="item raw" title="Ink the editor doesn't model" data-cst={cst(item)}>
          {item.text}
        </pre>
      );
    case 'section':
      return <div className="item section">§ {item.name}</div>;
    case 'rejoin':
      return (
        <div className="item rejoin" data-cst={cst(item)}>
          {item.label ? `rejoin (${item.label})` : 'rejoin'}
        </div>
      );
  }
}

const firstSrc = (row: ItemView | undefined): number | undefined =>
  row?.srcs?.[0] ?? (row?.kind === 'fork' ? row.replies[0]?.srcs?.[0] : undefined);
/** The last model item a row shows; for a fork, its rejoin point (drawn last). */
const lastSrc = (row: ItemView): number | undefined =>
  row.kind === 'fork' ? row.rejoinId : row.srcs?.at(-1);

/**
 * Rows with "+" gaps between groups of rows (a message and its wait rows are
 * one group), and the new-message draft where it's being typed.
 */
export function ItemList({ items, top }: { items: ItemView[]; top?: boolean }) {
  const { knotId } = useCard();
  const editing = useStore((s) => s.editing);
  const draft = editing?.mode === 'draft' ? editing : undefined;
  const draftAt = (anchor: Parameters<typeof sameAnchor>[0]) =>
    draft && sameAnchor(draft.anchor, anchor) ? (
      <DraftEditor
        key="draft"
        anchor={draft.anchor}
        {...(draft.from ? { from: draft.from } : {})}
        {...(draft.condition !== undefined ? { condition: draft.condition } : {})}
      />
    ) : null;
  const out: ReactNode[] = [];
  if (top && knotId !== undefined) out.push(draftAt({ container: knotId, where: 'start' }));
  items.forEach((row, i) => {
    const first = firstSrc(row);
    const start = i === 0 || first !== firstSrc(items[i - 1]);
    const end = i === items.length - 1 || firstSrc(items[i + 1]) !== first;
    const parts: ReactNode[] = [];
    if (start && first !== undefined) {
      const anchor = { cstId: first, where: 'before' as const };
      parts.push(draftAt(anchor) ?? (editing ? null : <InsertGap key="gap" anchor={anchor} />));
    }
    parts.push(<Item key="item" item={row} />);
    const last = end ? lastSrc(row) : undefined;
    if (last !== undefined) {
      const anchor = { cstId: last, where: 'after' as const };
      parts.push(draftAt(anchor));
      if (i === items.length - 1 && !editing)
        parts.push(<InsertGap key="gap-end" anchor={anchor} />);
    }
    out.push(<Fragment key={row.key}>{parts}</Fragment>);
  });
  if (top && knotId !== undefined) out.push(draftAt({ container: knotId, where: 'end' }));
  return <div className="items">{out}</div>;
}
