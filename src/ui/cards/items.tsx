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
import { useStore } from '../../state/store';
import { useFocusScene } from '../canvas/focus';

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
      isConnectable={false}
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
      <div>{item.text}</div>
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

function Reply({ item }: { item: ReplyView }) {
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
        <span>{item.label}</span>
        {item.once ? (
          <span className="once" title="Disappears after use">
            1×
          </span>
        ) : null}
        {item.target ? (
          <div className="reply-target">
            <Target target={item.target} inReply />
          </div>
        ) : null}
        <Chips chips={item.chips} />
        <SourceHandle id={item.handle} />
      </div>
      {item.body.length > 0 ? (
        <div className="reply-body">
          <ItemList items={item.body} />
        </div>
      ) : null}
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
  const selected = useStore((s) => s.condTabs[item.tabKey] ?? 0);
  const setTab = useStore((s) => s.setCondTab);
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

export function ItemList({ items }: { items: ItemView[] }) {
  return (
    <div className="items">
      {items.map((it) => (
        <Item key={it.key} item={it} />
      ))}
    </div>
  );
}
