/**
 * The Play panel (docs/UI_SPEC.md §9): a phone-sized chat preview that runs
 * the story with inkjs in the compiler worker. Playing never changes the
 * story: nothing here dispatches edits. Played from the beginning, it first
 * shows the intro screens over the chat, as the game does (the story runs
 * underneath from the start).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { INTRO_FADE_MS } from '../../format/contract';
import type { IntroScreen } from '../../format/files';
import type { CompilerMessage } from '../../compiler/compile';
import { PlayClient } from '../../compiler/playClient';
import { factValue, type FactValue, type PlayChoice, type PlayStep } from '../../play/engine';
import { assignThreads, lineEvents, type ChatEvent, type ThreadEvent } from '../../play/events';
import type { PlayResponse } from '../../play/session';
import { factType, quoteText, unquoteText } from '../../semantics';
import { useStore } from '../../state/store';

type Speed = 'instant' | 'fast' | 'real';
const SPEED_FACTOR: Record<Speed, number> = { instant: 0, fast: 60, real: 1 };
/** Pause between bubbles when not instant, in ms of real time. */
const BUBBLE_PAUSE = 350;

interface Run {
  events: ChatEvent[];
  choices: PlayChoice[];
  ended: boolean;
  compileErrors: CompilerMessage[];
  startContact: string;
}

const EMPTY: Run = { events: [], choices: [], ended: false, compileErrors: [], startContact: '' };

/** "Start from: the beginning" (no Ink name can contain a colon). */
const BEGINNING = ':beginning';
const SKIP_INTRO_KEY = 'story-graph:play-skip-intro';
const NO_SCREENS: IntroScreen[] = [];

function loadSkipIntro(): boolean {
  try {
    return globalThis.localStorage?.getItem(SKIP_INTRO_KEY) === '1';
  } catch {
    return false;
  }
}

function saveSkipIntro(skip: boolean) {
  try {
    globalThis.localStorage?.setItem(SKIP_INTRO_KEY, skip ? '1' : '0');
  } catch {
    // Storage disabled: the choice just isn't remembered.
  }
}

function stepEvents(step: PlayStep, ctx: Parameters<typeof lineEvents>[1]): ChatEvent[] {
  return [
    ...step.lines.flatMap((l) => lineEvents(l, ctx)),
    ...step.errors.map((text): ChatEvent => ({ t: 'error', text })),
  ];
}

export function PlayPanel() {
  const derived = useStore((s) => s.derived);
  const ink = useStore((s) => s.sources?.ink ?? '');
  const selectedKnot = useStore((s) => s.selection?.knot);
  const close = useStore((s) => s.togglePlay);
  const setPlayingKnot = useStore((s) => s.setPlayingKnot);

  const story = derived?.analysis.story;
  const charParse = derived?.characters;
  const characters = useMemo(() => (charParse?.ok ? charParse.value : []), [charParse]);
  const roots = derived?.analysis.graph.roots;
  const names = useMemo(() => new Map(characters.map((c) => [c.id, c.name])), [characters]);
  const colors = useMemo(() => new Map(characters.map((c) => [c.id, c.avatarColor])), [characters]);
  const endings = derived?.endings.ok ? derived.endings.value : undefined;
  const facts = useMemo(() => (story?.vars ?? []).filter((v) => !v.isConst), [story?.vars]);
  const introParse = derived?.intro;
  const screens = introParse?.ok ? introParse.value.screens : NO_SCREENS;

  // Default start: the start scene of the first character who starts unlocked.
  const defaultStart = useMemo(() => {
    const unlocked = characters.find((c) => c.startsUnlocked)?.id;
    return (
      roots?.find((r) => r.contact === unlocked)?.knot ??
      roots?.[0]?.knot ??
      story?.knots[0]?.name ??
      ''
    );
  }, [characters, roots, story?.knots]);
  const [start, setStart] = useState<string | null>(null);
  const startValue = start ?? BEGINNING;
  const startKnot = startValue === BEGINNING ? defaultStart : startValue;
  const [skipIntro, setSkipIntro] = useState(loadSkipIntro);
  /** The intro view: which screen is showing, and whether it's fading into the chat. */
  const [intro, setIntro] = useState<{ index: number; fading: boolean } | null>(null);
  const [factInputs, setFactInputs] = useState<Record<string, string>>({});
  const [speed, setSpeed] = useState<Speed>('instant');
  const [run, setRun] = useState<Run>(EMPTY);
  const [shown, setShown] = useState(0);
  /** A tab the writer picked, while no new event has been shown since. */
  const [picked, setPicked] = useState<{ thread: string; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  /** The writer closed the ending card to read the chat. */
  const [endingHidden, setEndingHidden] = useState(false);

  const client = useMemo(() => new PlayClient(), []);
  useEffect(() => () => client.dispose(), [client]);
  useEffect(() => () => setPlayingKnot(null), [setPlayingKnot]);

  const ctx = { names, ...(endings ? { endings } : {}) };
  const contactOf = (knot: string) =>
    roots?.find((r) => r.knot === knot)?.contact ?? characters[0]?.id ?? '';

  const apply = (r: PlayResponse | null, base: Run, reply?: string) => {
    setBusy(false);
    if (!r) return;
    if (r.compileErrors) {
      setRun({ ...EMPTY, compileErrors: r.compileErrors, startContact: base.startContact });
      setShown(0);
      return;
    }
    const step = r.step!;
    const replyEvent: ChatEvent[] = reply ? [{ t: 'reply', text: reply }] : [];
    const events = [...base.events, ...replyEvent, ...stepEvents(step, ctx)];
    setRun({ ...base, events, choices: step.choices, ended: step.ended, compileErrors: [] });
    if (speed === 'instant') setShown(events.length);
    if (step.knot) setPlayingKnot(step.knot);
  };

  const begin = (opts: { knot?: string; intro?: boolean } = {}) => {
    const knot = opts.knot ?? startKnot;
    const withIntro =
      (opts.intro ?? (startValue === BEGINNING && !skipIntro)) && screens.length > 0;
    setIntro(withIntro ? { index: 0, fading: false } : null);
    const values: Record<string, FactValue> = {};
    for (const [name, literal] of Object.entries(factInputs)) {
      const v = factValue(literal);
      if (v !== undefined) values[name] = v;
    }
    const base: Run = { ...EMPTY, startContact: contactOf(knot) };
    setRun(base);
    setShown(0);
    setPicked(null);
    setEndingHidden(false);
    setBusy(true);
    void client
      .start(ink, { ...(knot ? { knot } : {}), facts: values })
      .then((r) => apply(r, base));
  };

  // The Intro panel's Preview: play from the beginning, with the intro.
  const previewRef = useRef(() => {});
  useLayoutEffect(() => {
    previewRef.current = () => {
      setStart(BEGINNING);
      begin({ knot: defaultStart, intro: true });
    };
  });
  useEffect(() => {
    // The request may be there before the panel mounts (Preview opens it).
    const check = () => {
      if (useStore.getState().introPreview === 0) return;
      useStore.getState().set({ introPreview: 0 });
      previewRef.current();
    };
    const timer = setTimeout(check, 0);
    const unsubscribe = useStore.subscribe((s, prev) => {
      if (s.introPreview !== prev.introPreview) check();
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  const advanceIntro = () =>
    setIntro((v) => {
      if (!v || v.fading) return v;
      return v.index < screens.length - 1
        ? { index: v.index + 1, fading: false }
        : { ...v, fading: true };
    });
  const backIntro = () =>
    setIntro((v) => (v && !v.fading && v.index > 0 ? { index: v.index - 1, fading: false } : v));
  const fading = intro?.fading ?? false;
  useEffect(() => {
    if (!fading) return;
    const timer = setTimeout(() => setIntro(null), INTRO_FADE_MS);
    return () => clearTimeout(timer);
  }, [fading]);
  const introKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      advanceIntro();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      backIntro();
    }
  };

  const choose = (c: PlayChoice) => {
    const base = { ...run, choices: [] };
    setRun(base);
    setBusy(true);
    void client.choose(c.index).then((r) => apply(r, base, c.text));
  };

  // Reveal events one by one, waiting as long as the speed says (instant: all).
  const count = speed === 'instant' ? run.events.length : shown;
  const next = run.events[count];
  useEffect(() => {
    if (!next) return;
    const factor = SPEED_FACTOR[speed];
    if (factor === 0) return;
    const ms = next.t === 'wait' ? next.ms / factor : next.t === 'reply' ? 0 : BUBBLE_PAUSE;
    const timer = setTimeout(() => setShown((n) => n + 1), Math.min(ms, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [next, speed]);

  const visible = run.events.slice(0, count);
  const { threads, items, current } = assignThreads(visible, run.startContact);
  let lastKnot: string | undefined;
  for (const e of visible) if ('knot' in e && e.knot) lastKnot = e.knot;
  useEffect(() => {
    if (lastKnot) setPlayingKnot(lastKnot);
  }, [lastKnot, setPlayingKnot]);
  // Follow the newest event's thread, unless the writer picked a tab since.
  const shownThread =
    picked && picked.at === count && threads.includes(picked.thread) ? picked.thread : current;
  const waiting = count < run.events.length;
  const ending = visible.find((e): e is Extract<ChatEvent, { t: 'ending' }> => e.t === 'ending');
  const started = run.events.length > 0 || run.compileErrors.length > 0 || busy;

  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [count, shownThread]);

  if (!story) return null;
  const jump = (knot: string) => useStore.getState().select({ knot }, true);

  return (
    <aside className="play-panel" aria-label="Play" data-testid="play-panel">
      <header>
        <span>Play</span>
        <button
          type="button"
          className="btn ghost small"
          title="Close the preview (P)"
          aria-label="Close the preview"
          onClick={() => close(false)}
        >
          ✕
        </button>
      </header>

      <div className="play-setup">
        <label className="field">
          <span>Start from</span>
          <select
            data-testid="play-start"
            value={startValue}
            onChange={(e) => setStart(e.target.value)}
          >
            <option value={BEGINNING}>
              The beginning{screens.length > 0 ? ' (intro first)' : ''}
            </option>
            {(roots ?? []).map((r) => (
              <option key={`r-${r.contact}`} value={r.knot}>
                {names.get(r.contact) ?? r.contact}’s start ({r.knot})
              </option>
            ))}
            {selectedKnot && !roots?.some((r) => r.knot === selectedKnot) ? (
              <option value={selectedKnot}>This scene ({selectedKnot})</option>
            ) : null}
            <optgroup label="Scenes">
              {story.knots.map((k) => (
                <option key={k.name} value={k.name}>
                  {k.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        {startValue === BEGINNING && screens.length > 0 ? (
          <label className="check">
            <input
              type="checkbox"
              data-testid="play-skip-intro"
              checked={skipIntro}
              onChange={(e) => {
                setSkipIntro(e.target.checked);
                saveSkipIntro(e.target.checked);
              }}
            />
            Skip intro
          </label>
        ) : null}
        {facts.length > 0 ? (
          <details className="play-facts">
            <summary>Story facts at the start</summary>
            <table>
              <tbody>
                {facts.map((v) => (
                  <FactInput
                    key={v.name}
                    name={v.name}
                    initial={v.value}
                    value={factInputs[v.name]}
                    onChange={(literal) =>
                      setFactInputs((f) => {
                        const nextFacts = { ...f };
                        if (literal === undefined) delete nextFacts[v.name];
                        else nextFacts[v.name] = literal;
                        return nextFacts;
                      })
                    }
                  />
                ))}
              </tbody>
            </table>
          </details>
        ) : null}
        <div className="play-controls">
          <select
            aria-label="Speed"
            data-testid="play-speed"
            value={speed}
            onChange={(e) => {
              // Changing speed never replays what was already shown.
              setShown(count);
              setSpeed(e.target.value as Speed);
            }}
          >
            <option value="instant">Instant</option>
            <option value="fast">×60</option>
            <option value="real">Real time</option>
          </select>
          <button
            type="button"
            className="btn primary"
            data-testid="play-start-button"
            disabled={story.knots.length === 0}
            onClick={() => begin()}
          >
            {started ? 'Restart' : '▶ Start'}
          </button>
        </div>
        {story.knots.length === 0 ? (
          <p className="muted" data-testid="play-empty">
            Add a scene with a message to play the story.
          </p>
        ) : !started ? (
          <p className="muted">Press Start to read the story as the player would.</p>
        ) : null}
      </div>

      {threads.length > 1 ? (
        <div className="play-tabs" role="tablist">
          {threads.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              data-testid="play-tab"
              aria-selected={t === shownThread}
              onClick={() => setPicked({ thread: t, at: count })}
            >
              <span className="dot" style={{ background: colors.get(t) ?? 'var(--muted)' }} />
              {names.get(t) ?? t}
            </button>
          ))}
        </div>
      ) : null}

      <div className="play-log" ref={log} data-testid="play-log">
        {!started ? (
          <p className="muted">
            Plays the story as the player sees it. Nothing you do here changes the story.
          </p>
        ) : null}
        {run.compileErrors.length > 0 ? (
          <div className="play-error" data-testid="play-compile-errors">
            The story can’t be played until these are fixed:
            <ul>
              {run.compileErrors.map((m, i) => (
                <li key={i}>
                  {m.line !== undefined ? `Line ${m.line}: ` : ''}
                  {m.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {items
          .filter((e) => e.thread === shownThread && e.t !== 'ending')
          .map((e, i) => (
            <EventRow
              key={i}
              event={e}
              speed={speed}
              name={e.t === 'message' ? (names.get(e.contact) ?? e.contact) : ''}
              color={e.t === 'message' ? colors.get(e.contact) : undefined}
              onJump={jump}
            />
          ))}
        {waiting && speed !== 'instant' ? (
          <button
            type="button"
            className="btn small play-skip"
            onClick={() => setShown(run.events.length)}
          >
            {next?.t === 'wait' ? `Waiting ${next.text.replace(/^⏱ /, '')}… Skip` : 'Show all'}
          </button>
        ) : null}
        {busy ? <p className="muted">…</p> : null}
        {!waiting && !busy && run.ended && !ending && run.events.length > 0 ? (
          <p className="play-end" data-testid="play-ended">
            The story ends here.
          </p>
        ) : null}
        {ending && !waiting && endingHidden ? (
          <button
            type="button"
            className="btn small play-skip"
            onClick={() => setEndingHidden(false)}
          >
            Ending: {ending.title}
          </button>
        ) : null}
      </div>

      {!waiting && !busy && run.choices.length > 0 ? (
        <div className="play-choices" data-testid="play-choices">
          {run.choices.map((c) => (
            <button
              key={c.index}
              type="button"
              className="play-choice"
              data-testid="play-choice"
              onClick={() => choose(c)}
            >
              {c.text}
            </button>
          ))}
        </div>
      ) : null}

      {intro && screens.length > 0 ? (
        <IntroView
          screens={screens}
          index={Math.min(intro.index, screens.length - 1)}
          fading={intro.fading}
          onNext={advanceIntro}
          onBack={backIntro}
          onKeyDown={introKeys}
        />
      ) : null}

      {ending && !waiting && !endingHidden ? (
        <div className="play-ending" data-testid="play-ending">
          <div className="play-ending-card">
            <div className="muted">Ending</div>
            <h3>{ending.title}</h3>
            {ending.body ? <p>{ending.body}</p> : null}
            {!ending.known ? (
              <p className="hint error">“{ending.id}” isn’t in endings.json.</p>
            ) : null}
            <div className="actions">
              <button type="button" className="btn primary" onClick={() => begin()}>
                Restart
              </button>
              <button type="button" className="btn" onClick={() => setEndingHidden(true)}>
                Back to the chat
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </aside>
  );
}

/**
 * The game's intro: one fullscreen line at a time, tap to go on, then a fade
 * into the chat. The back button and the "2 / 4" count are editor extras.
 */
function IntroView({
  screens,
  index,
  fading,
  onNext,
  onBack,
  onKeyDown,
}: {
  screens: IntroScreen[];
  index: number;
  fading: boolean;
  onNext: () => void;
  onBack: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      className={`play-intro${fading ? ' fading' : ''}`}
      data-testid="play-intro"
      role="region"
      aria-label="Intro"
      tabIndex={0}
      style={{ transitionDuration: `${INTRO_FADE_MS}ms` }}
      onKeyDown={onKeyDown}
    >
      <div
        className="play-intro-screen"
        data-testid="play-intro-screen"
        title="Click, Space or → to go on"
        onClick={onNext}
      >
        <p data-testid="play-intro-text">{screens[index]?.text}</p>
      </div>
      <div className="play-intro-bar">
        <button
          type="button"
          className="btn ghost small"
          data-testid="play-intro-back"
          aria-label="Previous intro screen"
          title="Previous screen (←) — only in the editor"
          disabled={index === 0 || fading}
          onClick={onBack}
        >
          ←
        </button>
        <span data-testid="play-intro-count" title="Only in the editor">
          {index + 1} / {screens.length}
        </span>
      </div>
      <p className="play-intro-note">
        In the game, the story starts running while the intro is shown.
      </p>
    </div>
  );
}

function EventRow({
  event: e,
  speed,
  name,
  color,
  onJump,
}: {
  event: ThreadEvent;
  speed: Speed;
  name: string;
  color: string | undefined;
  onJump: (knot: string) => void;
}) {
  const knot = 'knot' in e ? e.knot : undefined;
  const jumpButton = knot ? (
    <button
      type="button"
      className="play-jump"
      title={`Jump to scene ${knot}`}
      aria-label={`Jump to scene ${knot}`}
      onClick={() => onJump(knot)}
    >
      ↗
    </button>
  ) : null;
  switch (e.t) {
    case 'message':
      return (
        <div className="play-bubble them" data-testid="play-bubble" data-knot={knot}>
          <span className="play-sender" style={color ? { color } : undefined}>
            {name}
          </span>
          <span className="play-text">{e.text}</span>
          {jumpButton}
        </div>
      );
    case 'reply':
      return (
        <div className="play-bubble me" data-testid="play-reply">
          <span className="play-text">{e.text}</span>
        </div>
      );
    case 'wait':
      return (
        <div className="play-row tone-wait" data-testid="play-wait">
          {e.text}
          {speed === 'instant' ? ' (skipped)' : ''}
        </div>
      );
    case 'system':
      return (
        <div className={`play-row tone-${e.tone}`} data-testid="play-system">
          {e.text}
          {jumpButton}
        </div>
      );
    case 'error':
      return (
        <div className="play-error" data-testid="play-error">
          {e.text}
        </div>
      );
    default:
      return null;
  }
}

function FactInput({
  name,
  initial,
  value,
  onChange,
}: {
  name: string;
  initial: string;
  value: string | undefined;
  onChange: (literal: string | undefined) => void;
}) {
  const type = factType(initial);
  const literal = value ?? initial.trim();
  const set = (l: string) => onChange(l === initial.trim() ? undefined : l);
  return (
    <tr>
      <th className="mono">{name}</th>
      <td>
        {type === 'bool' ? (
          <select
            aria-label={name}
            data-testid={`play-fact-${name}`}
            value={literal}
            onChange={(e) => set(e.target.value)}
          >
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
        ) : type === 'number' ? (
          <input
            aria-label={name}
            data-testid={`play-fact-${name}`}
            type="number"
            value={literal}
            onChange={(e) => set(e.target.value.trim() || '0')}
          />
        ) : type === 'text' ? (
          <input
            aria-label={name}
            data-testid={`play-fact-${name}`}
            value={unquoteText(literal)}
            onChange={(e) => set(quoteText(e.target.value))}
          />
        ) : (
          <span className="mono muted" title="Set in Ink; not changed here">
            {initial}
          </span>
        )}
      </td>
    </tr>
  );
}
