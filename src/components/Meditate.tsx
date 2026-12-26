import { Fragment, MouseEvent, MutableRefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Meditation, MeditationSetup } from '../types';
import { BALANCES, ENDINGS, estimateSeconds, LENGTHS, POSITIONS, PRACTICES } from '../lib/meditationScript';
import { STARTER_GROUPS, starterMeditations } from '../data/starterMeditations';
import SosSpace from './SosSpace';
import { useHyphenated } from '../hooks/useHyphenated';
import AnswerField from './exercises/AnswerField';
import { LONG_HOLD_MS, useTapHold } from '../lib/taps';

const IDEAS = [
  'Winding down before sleep',
  'Stress about work',
  'Racing thoughts',
  'Before a difficult conversation',
  'Feeling overwhelmed',
];

interface Props {
  hasKey: boolean;
  speechSpeed: number;
  pauseScale: number;
  /** One line saying which voice and sounds are in use. */
  voiceSummary: string;
  meditations: Meditation[];
  setup: MeditationSetup;
  busy: boolean;
  error: string | null;
  onSetup: (setup: MeditationSetup) => void;
  onCreate: (prompt: string, setup: MeditationSetup) => Promise<boolean>;
  onPlay: (m: Meditation) => void;
  onDelete: (id: string) => void;
  onOpenVoice: () => void;
  onOpenKey: () => void;
  /** What Meditate does first with the phone's Back (returns true): while a saved meditation's Delete
      and Keep show, Back is Keep. Otherwise Back leaves the tab (App.tsx). */
  backRef?: MutableRefObject<(() => boolean) | null>;
}

interface ChoiceProps<T extends string | number> {
  title: string;
  options: readonly { id: T; label: string }[];
  value: T;
  disabled: boolean;
  onPick: (id: T) => void;
}

function Choice<T extends string | number>({ title, options, value, disabled, onPick }: ChoiceProps<T>) {
  return (
    <>
      <div className="settings-row-title mt-4">{title}</div>
      <div className="chip-row" role="group" aria-label={title}>
        {options.map(o => (
          <button
            key={o.id}
            className={`chip ${value === o.id ? 'selected' : ''}`}
            aria-pressed={value === o.id}
            disabled={disabled}
            onClick={() => onPick(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </>
  );
}

function minutesOf(m: Meditation, speed: number, pauseScale: number): number {
  return Math.max(1, Math.round(estimateSeconds(m.segments, speed, pauseScale) / 60));
}

function PlayIcon() {
  return (
    <span className="saved-med-play" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z" /></svg>
    </span>
  );
}

/** A meditation's title on its row: a word wider than the row at large text breaks with a hyphen
 *  ('Conversa-tion'), not anywhere. The person's own titles also break anywhere where a part is still
 *  too wide (user-text). */
function MedTitle({ title, own = false }: { title: string; own?: boolean }) {
  const [ref, shown] = useHyphenated<HTMLSpanElement>(title);
  return <span ref={ref} className={`exercise-card-title${own ? ' user-text' : ''}`}>{shown}</span>;
}

/**
 * A change above the button that was tapped leaves the button where it was on the screen. Closing up
 * a list or a long request ('Show fewer', 'Show less'): what is left of it is just above the button.
 * Otherwise the screen keeps its scroll while everything above the button shrinks away, and lands a
 * section or more further on, with the button gone from view. (A delete X tapped while another
 * meditation above it shows Delete and Keep: SavedRow keeps the X's own row where it was.)
 */
function collapseInPlace(button: HTMLElement | null, collapse: () => void) {
  const screen = button?.closest('.screen');
  if (!button || !screen) {
    collapse();
    return;
  }
  const before = button.getBoundingClientRect().top;
  flushSync(collapse);
  screen.scrollTop += button.getBoundingClientRect().top - before;
}

/**
 * Brings what has just come below the place tapped (Delete and Keep) into view above the tab bar and
 * the keyboard, 8px clear of them: the screen goes up by just as much as that takes, at once, or not
 * at all.
 */
function bringAboveBar(screen: HTMLElement, el: HTMLElement) {
  const view = window.visualViewport;
  let floor = view ? view.offsetTop + view.height : window.innerHeight;
  const bar = document.querySelector('.nav')?.getBoundingClientRect();
  if (bar && bar.height > 0) floor = Math.min(floor, bar.top);
  const over = el.getBoundingClientRect().bottom - (floor - 8);
  if (over > 0) screen.scrollTop += Math.ceil(over);
}

/** How many of the person's own meditations show before 'Show all'. */
const YOURS_SHOWN = 3;

type Tap = MouseEvent<HTMLButtonElement>;

interface SavedRowProps {
  meditation: Meditation;
  minutes: number;
  confirming: boolean;
  onPlay: () => void;
  onAskDelete: (e: Tap) => void;
  onDelete: (e: Tap) => void;
  /** Keep, or the phone's Back (no tap) while Delete and Keep show. */
  onKeep: (e?: Tap) => void;
  /** A tap that moves what is under the finger ('Show more', 'Show less'). */
  onMoved: (e: Tap) => void;
  /** The X's tap is held for LONG_HOLD_MS, not STEP_AGAIN_MS: the screen's going up took the X's
      column from under the finger. */
  onHoldLonger: () => void;
  backRef?: MutableRefObject<(() => boolean) | null>;
}

/** One of the person's own meditations: its title, what they asked for (up to three lines, with
 *  'Show more' when there is more) and its length and date.
 *
 *  Its delete X asks first: Delete and Keep take their own line under the words, in view above the
 *  tab bar (and the keyboard): when they would come under it, the screen goes up by just as much, at
 *  once. The X keeps its place meanwhile, unseen, doing nothing when tapped, not read out and not
 *  reachable, so the play button stays as wide as it was: a second tap where the X was, quick or
 *  because nothing seemed to happen, lands on it, and the phone has no reason to move that tap onto
 *  the play button beside it, as it does a tap on nothing (Chrome's touch adjustment). Its column then
 *  runs down the card's whole right side, from its top to its bottom, and 'Show more' and Delete and
 *  Keep end left of it (.saved-med.asking), so a tap anywhere in that column lands on the X, whatever
 *  the screen's going up brought there (a quick one is held anyway: Meditate; and for LONG_HOLD_MS
 *  where the screen's going up took the column from under the finger). Focus goes to Keep, and back
 *  to the X after Keep or the phone's Back (the screen staying where it is). */
function SavedRow({ meditation: m, minutes, confirming, onPlay, onAskDelete, onDelete, onKeep, onMoved, onHoldLonger, backRef }: SavedRowProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLSpanElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  // Once Delete and Keep have come or gone: where focus goes, and whether the screen may scroll to
  // show it (not after a finger's tap or the phone's Back, so that nothing moves under the finger but
  // as below); for the X, where its row was on the screen and where the finger was.
  // After Keep (or Back), the screen's scroll as it was (`scroll`), kept as remove() keeps it.
  const focusNext = useRef<{ finger: boolean; rowTop?: number; x?: number; y?: number; screen?: HTMLElement; scroll?: number } | null>(null);
  useLayoutEffect(() => {
    const to = focusNext.current;
    focusNext.current = null;
    if (!to) return;
    if (!confirming) {
      if (to.screen && to.scroll !== undefined) {
        to.screen.scrollTop = to.scroll;
        to.screen.style.overflowAnchor = '';
      }
      removeRef.current?.focus({ preventScroll: to.finger });
      return;
    }
    const screen = rowRef.current?.closest<HTMLElement>('.screen');
    // The X's row stays where it was: Delete and Keep going from a meditation above it moved it up.
    if (screen && rowRef.current && to.rowTop !== undefined) screen.scrollTop += rowRef.current.getBoundingClientRect().top - to.rowTop;
    keepRef.current?.focus({ preventScroll: to.finger });
    // Delete and Keep in view, also after a finger's tap (and when a long title then goes off the top).
    if (screen && confirmRef.current) bringAboveBar(screen, confirmRef.current);
    // The finger no longer over the X's column: what came there is held longer.
    const x = removeRef.current?.getBoundingClientRect();
    if (to.finger && x && to.x !== undefined && to.y !== undefined && !(to.x >= x.left && to.x < x.right && to.y >= x.top && to.y < x.bottom)) onHoldLonger();
  }, [confirming]);
  // Keep, or the phone's Back while Delete and Keep show: focus back on the X, the screen staying put
  // (but by the keyboard, to show the X). Delete and Keep going leave the screen's scroll as it was,
  // so what was below them comes up into their place: the phone would otherwise, where the row's top
  // is near or above the screen's top, keep what is below still and bring the row down by their
  // height (scroll anchoring), its own 'Show more' or play button coming where Keep was.
  const keep = (e?: Tap) => {
    const screen = rowRef.current?.closest<HTMLElement>('.screen') ?? undefined;
    if (screen) screen.style.overflowAnchor = 'none';
    focusNext.current = { finger: !e || e.detail > 0, screen, scroll: screen?.scrollTop };
    onKeep(e);
  };
  useEffect(() => {
    if (!confirming || !backRef) return;
    const back = () => { keep(); return true; };
    backRef.current = back;
    return () => { if (backRef.current === back) backRef.current = null; };
  });

  // Whether the three lines hide part of the request; checked again whenever the width or text size
  // changes. Not while it is shown in full (nothing is hidden then), so 'Show less' stays the same
  // button, in the same place, as it turns back into 'Show more'.
  useLayoutEffect(() => {
    const el = promptRef.current;
    if (!el || open) return;
    const check = () => setCut(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open]);

  const date = new Date(m.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  return (
    // While Delete and Keep show, a tap on the row's own room (where the X was, beside Delete) leaves
    // focus on them.
    <div ref={rowRef} className={`card saved-med${confirming ? ' asking' : ''}`} onMouseDown={e => { if (confirming && !(e.target as Element).closest('button')) e.preventDefault(); }}>
      <button className="saved-med-main" onClick={onPlay}>
        <PlayIcon />
        <span className="saved-med-text">
          <MedTitle title={m.title} own />
          <span ref={promptRef} id={`prompt-${m.id}`} className={`settings-row-sub saved-med-prompt user-text${open ? ' open' : ''}`}>
            {m.prompt}
          </span>
          <span className="settings-row-sub">{minutes} min · {date}</span>
        </span>
      </button>
      <button
        ref={removeRef}
        className="saved-med-remove"
        onMouseDown={e => { if (confirming) e.preventDefault(); }}
        onClick={e => {
          if (confirming) return;
          focusNext.current = { finger: e.detail > 0, rowTop: rowRef.current?.getBoundingClientRect().top, x: e.clientX, y: e.clientY };
          onAskDelete(e);
        }}
        aria-label={`Delete ${m.title}`}
        aria-hidden={confirming || undefined}
        tabIndex={confirming ? -1 : undefined}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
        </svg>
      </button>
      {(cut || open) && (
        <button
          ref={moreRef}
          className="saved-med-more"
          aria-expanded={open}
          aria-controls={`prompt-${m.id}`}
          onClick={e => { onMoved(e); if (open) collapseInPlace(moreRef.current, () => setOpen(false)); else setOpen(true); }}
        >
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
      {confirming && (
        // The question, said with the two answers to it (the X that asked it is hidden meanwhile):
        // 'Keep <title>' has focus as it asks.
        <div ref={confirmRef} className="saved-med-confirm" role="group" aria-label={`Delete ${m.title}?`}>
          <button className="btn btn-ghost danger-text" onClick={onDelete} aria-label={`Delete ${m.title}`}>Delete</button>
          <button ref={keepRef} className="btn btn-ghost" onClick={e => keep(e)} aria-label={`Keep ${m.title}`}>Keep</button>
        </div>
      )}
    </div>
  );
}

export default function Meditate({
  hasKey, speechSpeed, pauseScale, voiceSummary, meditations, setup, busy, error,
  onSetup, onCreate, onPlay, onDelete, onOpenVoice, onOpenKey, backRef,
}: Props) {
  const [prompt, setPrompt] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const showAllRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // A finger's tap here that takes away or moves what was under it brings another control there: the
  // delete X whatever the screen's going up to show Delete and Keep brings there (were it no longer
  // the X's unseen room), Keep and Delete the next meditation's play button (or 'Show all'), 'Show
  // all' the fourth meditation, 'Show more' the request's words (the play button), 'Show fewer' and
  // 'Show less' the button again, its other way. A quick second tap at that place on the screen is
  // not taken (useTapHold), whatever is there now, so a meditation does not start, nor a list close
  // that has just opened; after the X, where the screen's going up took its room from under the
  // finger, nor one within LONG_HOLD_MS.
  const tapHold = useTapHold();

  // Deleting: the meditation's row goes, and focus goes to the play button of the one now in its
  // place (or the one before it, the last), not to the page's start. When it was the last of the
  // person's own, 'Your meditations' goes with it: focus goes to the first meditation of the section
  // now in its place. The screen keeps its scroll, so what was below the row comes up into its place
  // (the phone would otherwise keep what is below still and bring what was above down into it: scroll
  // anchoring); after a finger's tap it moves only to bring the top of the one now focused into view,
  // if it went above the screen's top.
  function remove(e: Tap, id: string) {
    tapHold.moved(e);
    const at = shown.findIndex(m => m.id === id);
    const next = listRef.current?.closest('.home-section')?.nextElementSibling;
    const screen = listRef.current?.closest<HTMLElement>('.screen');
    const scroll = screen?.scrollTop ?? 0;
    if (screen) screen.style.overflowAnchor = 'none';
    flushSync(() => { onDelete(id); setConfirmId(null); });
    if (screen) {
      screen.scrollTop = scroll;
      screen.style.overflowAnchor = '';
    }
    const rows = listRef.current?.querySelectorAll<HTMLButtonElement>('.saved-med-main');
    const to = rows?.length ? rows[Math.min(at, rows.length - 1)] : next?.querySelector<HTMLButtonElement>('.saved-med-main');
    const finger = e.detail > 0;
    if (to && screen && finger) {
      const above = screen.getBoundingClientRect().top - to.getBoundingClientRect().top;
      if (above > 0) screen.scrollTop -= Math.ceil(above);
    }
    to?.focus({ preventScroll: finger });
  }
  const set = (patch: Partial<MeditationSetup>) => onSetup({ ...setup, ...patch });

  async function create() {
    if (!prompt.trim() || busy) return;
    if (await onCreate(prompt, setup)) setPrompt('');
  }

  const saved = [...meditations].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const shown = showAll ? saved : saved.slice(0, YOURS_SHOWN);

  // The person's own meditations, newest first: straight after 'For right now', so the ones they come
  // back to replay are near the top, and the meditations for a hard moment stay first.
  const yours = saved.length > 0 && (
    <div className="home-section">
      <div className="home-section-title">Your meditations</div>
      <div className="quick-exercises" ref={listRef}>
        {shown.map(m => (
          <SavedRow
            key={m.id}
            meditation={m}
            minutes={minutesOf(m, speechSpeed, pauseScale)}
            confirming={confirmId === m.id}
            onPlay={() => onPlay(m)}
            onAskDelete={e => { tapHold.moved(e); setConfirmId(m.id); }}
            onDelete={e => remove(e, m.id)}
            onKeep={e => { if (e) tapHold.moved(e); setConfirmId(null); }}
            onMoved={tapHold.moved}
            onHoldLonger={() => tapHold.longer(LONG_HOLD_MS)}
            backRef={backRef}
          />
        ))}
      </div>
      {saved.length > YOURS_SHOWN && (
        <button
          ref={showAllRef}
          className="btn btn-ghost w-full mt-2"
          aria-expanded={showAll}
          onClick={e => { tapHold.moved(e); if (showAll) collapseInPlace(showAllRef.current, () => setShowAll(false)); else setShowAll(true); }}
        >
          {showAll ? 'Show fewer' : `Show all ${saved.length}`}
        </button>
      )}
    </div>
  );

  return (
    <div {...tapHold.hold}>
      <div className="toolbox-header">
        <div className="tab-corner"><SosSpace /></div>
        <div className="toolbox-title" role="heading" aria-level={1}>Meditate</div>
        <div className="toolbox-sub">Guided meditations, read aloud on your phone</div>
      </div>

      <button className="card voice-card" onClick={onOpenVoice}>
        <span className="voice-card-text">
          <span className="exercise-card-title">Voice &amp; sounds</span>
          <span className="settings-row-sub">{voiceSummary}</span>
        </span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
          <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {STARTER_GROUPS.map((group, i) => (
        <Fragment key={group}>
          <div className="home-section">
            <div className="home-section-title">{group}</div>
            <div className="quick-exercises">
              {starterMeditations.filter(m => m.group === group).map(m => (
                <div key={m.id} className="card saved-med">
                  <button className="saved-med-main" onClick={() => onPlay(m)}>
                    <PlayIcon />
                    <span className="saved-med-text">
                      <MedTitle title={m.title} />
                      {/* When to use it: in full, on as many lines as it takes. */}
                      <span className="settings-row-sub">{minutesOf(m, speechSpeed, pauseScale)} min · {m.prompt}</span>
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </div>
          {i === 0 && yours}
        </Fragment>
      ))}

      <div className="home-section">
        <div className="home-section-title">Make your own</div>
        {!hasKey ? (
          <div className="card settings-card">
            <p className="settings-row-sub mb-4">
              Describe what's on your mind and get a meditation written for it. This uses Claude, Anthropic's AI,
              and needs your own Anthropic API key (a paid developer account). The voice itself runs on your phone.
            </p>
            <button className="btn btn-primary w-full" onClick={onOpenKey}>Add API key</button>
          </div>
        ) : (
          <div className="card settings-card">
            <label className="settings-row-title" htmlFor="med-prompt">What would you like help with?</label>
            <textarea
              id="med-prompt"
              className="form-textarea w-full mt-2"
              placeholder="e.g. I can't switch off after work and my chest feels tight"
              maxLength={600}
              value={prompt}
              disabled={busy}
              onChange={e => setPrompt(e.target.value)}
            />
            <div className="chip-row">
              {IDEAS.map(idea => (
                <button key={idea} className="chip" disabled={busy} onClick={() => setPrompt(idea)}>{idea}</button>
              ))}
            </div>

            <Choice
              title="Length"
              options={LENGTHS.map(m => ({ id: m, label: `${m} min` }))}
              value={setup.minutes}
              disabled={busy}
              onPick={minutes => set({ minutes })}
            />
            <Choice title="Practice" options={PRACTICES} value={setup.practice} disabled={busy} onPick={practice => set({ practice })} />
            <Choice title="Guidance" options={BALANCES} value={setup.balance} disabled={busy} onPick={balance => set({ balance })} />
            <Choice title="I'll be" options={POSITIONS} value={setup.position} disabled={busy} onPick={position => set({ position })} />
            <Choice title="End by bringing me" options={ENDINGS} value={setup.ending} disabled={busy} onPick={ending => set({ ending })} />

            <label className="settings-row-title mt-4 block" htmlFor="med-notes">Anything to include or leave out? (optional)</label>
            {/* One line at normal size on any phone, its example whole; wrapping and growing at large text. */}
            <AnswerField
              id="med-notes"
              className="form-input w-full mt-2"
              placeholder="e.g. no counting breaths"
              maxLength={200}
              value={setup.notes}
              disabled={busy}
              onValue={notes => set({ notes })}
            />

            {error && !busy && <p className="form-error" role="alert">{error}</p>}

            <button
              className="btn btn-primary w-full mt-4"
              disabled={busy || !prompt.trim()}
              aria-describedby={!busy && !prompt.trim() ? 'med-need' : undefined}
              onClick={create}
            >
              {busy ? 'Writing your meditation…' : 'Create meditation'}
            </button>
            {!busy && !prompt.trim() && (
              <p id="med-need" className="btn-need">Write what you'd like help with (at the top) to create one.</p>
            )}
            {busy && (
              <p className="caption-text mt-2 text-center">
                This usually takes under a minute. It will be saved under Your meditations, even if you leave this screen.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
