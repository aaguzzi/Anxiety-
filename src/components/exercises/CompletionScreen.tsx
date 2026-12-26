import { createContext, ReactNode, RefObject, useContext, useEffect, useId, useLayoutEffect, useRef } from 'react';
import MainAction from '../MainAction';
import { STEP_AGAIN_MS, tapAt, tapTime } from '../../lib/taps';
import { useSay, wordsOf } from '../../lib/live';

/**
 * Reaching the end of an exercise counts it as practised, whatever the person taps next ('Finish',
 * the round button at the top, or the phone's back gesture). ExerciseModal provides this; it counts
 * once per opening.
 */
export const ReachedEndContext = createContext<() => void>(() => {});
export const useReachedEnd = () => useContext(ReachedEndContext);

/**
 * True while SOS is open over the exercise. An exercise with a clock stops it, so it cannot run on
 * and finish (and be counted) unseen under SOS; the person comes back to it paused.
 */
export const SuspendedContext = createContext(false);
export const useSuspended = () => useContext(SuspendedContext);

/**
 * The end of an exercise's page (ExerciseModal): an element after everything on it, the ACT card
 * included, for what has to come last. A Toolbox breathing exercise puts its bar there wherever
 * its page scrolls, so the bar is held at the bottom of the screen at every scroll position
 * (useBreathingLayout). Null outside an ExerciseModal.
 */
export const PageEndContext = createContext<HTMLElement | null>(null);

// The exercise's scroll area, and how far the element's top is below the top of its visible part.
function offsetInScroll(el: HTMLElement | null) {
  const sc = el?.closest<HTMLElement>('.exercise-scroll');
  if (!el || !sc) return null;
  return { sc, below: el.getBoundingClientRect().top - sc.getBoundingClientRect().top };
}

/**
 * An exercise's closing screen. It opens at its own top (the icon and the heading first), not
 * wherever the exercise above it had been scrolled to; where the page ends before its top can reach
 * the top of the screen, as near it as nothing above it (the exercise's title, subtitle or ACT card)
 * is cut through at the top, or, only where its buttons are not whole on the first screen there, as
 * far as the page goes, where at most the padding and border of a card under its last line are cut
 * (MainAction's `opens`). It counts the practice. Its buttons (`actions`: Finish, and 'Go again'
 * where there is one) are in their place under its words, side by side where both labels fit, or,
 * where large text puts them below the screen, held at its bottom once the words are clear of them,
 * with a sign that the screen goes on until then (MainAction).
 */
export default function CompletionScreen({ children, actions, gap = 24 }: { children: ReactNode; actions: ReactNode; gap?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="completion-screen" ref={ref}>
      <ReachEnd />
      {children}
      <MainAction className="completion-actions" gap={gap} from={ref} opens>{actions}</MainAction>
    </div>
  );
}

/**
 * Counts the practice as the closing screen comes. First in it, so this is done before its
 * MainAction works out where the screen opens (layout effects run in order, children first), and
 * that is worked out for the page as it then is (ExerciseModal takes away the note under the
 * exercise's title here).
 */
function ReachEnd() {
  const reachedEnd = useReachedEnd();
  useLayoutEffect(() => {
    reachedEnd();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/**
 * For the element that starts a step of an exercise: when the step changes, and the step's start
 * is above the visible part of the screen (the button that led here was further down), it is
 * scrolled back into view. A step that already starts on screen is left where it is. It is marked
 * as the step's start (data-step-start), where focus goes when what had it goes with the step that
 * was (its title: lib/layers.ts).
 */
export function useStepStart<T extends HTMLElement>(step: unknown) {
  const ref = useRef<T>(null);
  const marked = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (marked.current !== ref.current) {
      marked.current?.removeAttribute('data-step-start');
      ref.current?.setAttribute('data-step-start', '');
      marked.current = ref.current;
    }
    const o = offsetInScroll(ref.current);
    if (o && o.below < 0) o.sc.scrollTop += o.below;
  }, [step]);
  return ref;
}

/**
 * A bar of a step's main controls (Begin, Pause and Stop) that is held at the bottom of the
 * exercise's screen where its place is further down (position: sticky, index.css), over the words,
 * which scroll under it. The scroll area keeps as much room at its bottom as the bar takes, so
 * whatever is focused there (with a keyboard or switch access) or scrolled to is brought into view
 * above the bar, never under it; the bar's own controls, already in view in it, give that room back
 * (index.css), so focusing them scrolls nothing. While something before it reaches under it, it says
 * so (data-pinned, which React leaves alone), and what it covers fades into it over a whole line.
 * `place`: where the bar is put (the bar is a new element in each); the hook follows it.
 */
export function useBottomBar(barRef: RefObject<HTMLElement>, on = true, place: unknown = null) {
  useLayoutEffect(() => {
    const bar = barRef.current;
    const scroll = bar?.closest<HTMLElement>('.exercise-modal .exercise-scroll');
    if (!on || !bar || !scroll) return;
    // What comes before it: in its own box, or, where it is held at the end of the page (a Toolbox
    // breathing exercise), on the page.
    const from = bar.previousElementSibling ? bar : bar.closest('.exercise-page-end') ?? bar;
    const update = () => {
      scroll.style.setProperty('--bar-room', `${bar.offsetHeight}px`);
      scroll.style.scrollPaddingBottom = `${bar.offsetHeight}px`;
      const top = bar.getBoundingClientRect().top;
      let over = false;
      for (let e = from.previousElementSibling; e && !over; e = e.previousElementSibling) {
        const r = e.getBoundingClientRect();
        over = r.height > 0 && r.bottom > top + 1 && getComputedStyle(e).position !== 'absolute';
      }
      bar.toggleAttribute('data-pinned', over);
    };
    update();
    const resized = new ResizeObserver(update);
    resized.observe(bar);
    resized.observe(scroll);
    if (bar.parentElement) resized.observe(bar.parentElement);
    scroll.addEventListener('scroll', update, { passive: true });
    return () => {
      resized.disconnect();
      scroll.removeEventListener('scroll', update);
      scroll.style.removeProperty('--bar-room');
      scroll.style.scrollPaddingBottom = '';
      bar.removeAttribute('data-pinned');
    };
  }, [on, place]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * A step's main button, with Back beside it on its left, where every step's words take the room of
 * the longest (`room`: The Observer Self, the Brief Body Scan): both in one place from the first
 * step to the last, in their place under the words, or, where that is below the screen, held at its
 * bottom in a bar one button tall, never over the step's words as it opens (MainAction: each step
 * opens with its words in view above it, and nothing cut through at the top of the screen). On the
 * first step Back's room is kept, unseen. Where the row is narrow for the text size, Back is its
 * arrow alone (still named 'Back'). The label is as tall as the longest it has ('Continue', then
 * 'Complete' on the last step), so a label that wraps at a large text size does not make the
 * button taller on one step than on the others.
 *
 * Being in one place, the main button is where the finger is as the next step comes, while its words
 * are still fading in: a finger's tap on it within STEP_AGAIN_MS of the tap that moved on (or of the
 * first step coming, whose way in, 'Begin body scan', may be where it is) is a second tap, and does
 * not go on a step past one unseen. Back, the round button, Finish and a keyboard's or a screen
 * reader's click are never held.
 */
export function StepBar({ label, labels, onClick, onBack, step, start, words, room, gap }: {
  label: string;
  labels: string[];
  onClick: () => void;
  /** Stepping back: none on the first step. */
  onBack?: () => void;
  step: unknown;
  start: RefObject<HTMLElement>;
  /** The step's own words. */
  words: RefObject<HTMLElement>;
  /** The room every step's words take, with what goes with them (The Observer Self's dots). */
  room: RefObject<HTMLElement>;
  /** The space between what is above it and the bar, in px, as it always was. */
  gap: number;
}) {
  const movedAt = useRef(performance.now());
  // Where focus goes when Back goes from beside it (the first step): the step's words, which a screen
  // reader then reads (lib/layers.ts).
  useLayoutEffect(() => { words.current?.setAttribute('data-step-heading', ''); });
  useSpokenStep(step, () => (onBack ? wordsOf(words.current) : ''));
  return (
    <MainAction className="step-action" step={step} start={start} words={words} room={room} gap={gap}>
      <StepBack onClick={onBack} />
      <button className="btn btn-primary" onClick={e => {
        if (e.detail > 0 && tapTime(e) - movedAt.current < STEP_AGAIN_MS) return;
        movedAt.current = tapAt(e).t;
        onClick();
      }}>
        <span className="steady-label">
          {[...new Set([...labels, label])].map(t => t === label
            ? <span key={t}>{t}</span>
            : <span key={t} className="steady-words-room" aria-hidden="true">{t}</span>)}
        </span>
      </button>
    </MainAction>
  );
}

/**
 * A step's words, said to a screen reader as the step changes where focus stays on the button that
 * changed it (Continue, Next, Back; lib/live.ts): `words` as they are then, its heading first. Not as
 * the first step opens, nor back on the first step (`words` gives '' there): focus goes to its words
 * then (its title, or Back going from beside the main button: lib/layers.ts), and they are read
 * there, not twice. Taken away as the steps end (the end screen's title has focus).
 */
export function useSpokenStep(step: unknown, words: () => string) {
  const say = useSay();
  const was = useRef(step);
  useEffect(() => {
    if (was.current === step) return;
    was.current = step;
    say(words());
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => say(''), []); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Stepping back within an exercise: a quiet text button (beside the step's main button in StepBar).
 * Without `onClick` (a first step), its room is kept, unseen, not read out and not reachable.
 */
export function StepBack({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      className="btn btn-ghost step-back"
      onClick={onClick}
      aria-label="Back"
      aria-hidden={onClick ? undefined : true}
      tabIndex={onClick ? undefined : -1}
      disabled={!onClick}
    >
      <span aria-hidden="true">←</span><span className="step-back-word"> Back</span>
    </button>
  );
}

/**
 * A main button that waits for something to be written or chosen, with what it needs said right
 * under it while it waits.
 */
export function WaitingButton({ ready, need, className = '', onClick, children }: {
  ready: boolean;
  need: string;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <>
      <button
        className={`btn btn-primary w-full ${className}`.trim()}
        disabled={!ready}
        aria-describedby={ready ? undefined : id}
        onClick={onClick}
      >
        {children}
      </button>
      {!ready && <p id={id} className="btn-need">{need}</p>}
    </>
  );
}
