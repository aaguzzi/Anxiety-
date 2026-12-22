import { createContext, ReactNode, RefObject, useContext, useId, useLayoutEffect, useRef } from 'react';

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

// The exercise's scroll area, and how far the element's top is below the top of its visible part.
function offsetInScroll(el: HTMLElement | null) {
  const sc = el?.closest<HTMLElement>('.exercise-scroll');
  if (!el || !sc) return null;
  return { sc, below: el.getBoundingClientRect().top - sc.getBoundingClientRect().top };
}

/**
 * An exercise's closing screen. It opens at its own top (the icon and the heading first), not
 * wherever the exercise above it had been scrolled to, and it counts the practice.
 */
export default function CompletionScreen({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reachedEnd = useReachedEnd();
  useLayoutEffect(() => {
    const o = offsetInScroll(ref.current);
    if (o) o.sc.scrollTop += o.below;
    reachedEnd();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="completion-screen" ref={ref}>{children}</div>;
}

/**
 * For the element that starts a step of an exercise: when the step changes, and the step's start
 * is above the visible part of the screen (the button that led here was further down), it is
 * scrolled back into view. A step that already starts on screen is left where it is.
 */
export function useStepStart<T extends HTMLElement>(step: unknown) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const o = offsetInScroll(ref.current);
    if (o && o.below < 0) o.sc.scrollTop += o.below;
  }, [step]);
  return ref;
}

/**
 * A bar of a step's main controls (Begin, Pause and Stop; Continue) that is held at the bottom of the
 * exercise's screen where its place is further down (position: sticky, index.css), over the words,
 * which scroll under it. The scroll area keeps as much room at its bottom as the bar takes, so
 * whatever is focused there (with a keyboard or switch access) or scrolled to is brought into view
 * above the bar, never under it; the bar's own controls, already in view in it, give that room back
 * (index.css), so focusing them scrolls nothing. While something before it reaches under it, it says
 * so (data-pinned, which React leaves alone), and what it covers fades into it over a whole line.
 */
export function useBottomBar(barRef: RefObject<HTMLElement>, on = true) {
  useLayoutEffect(() => {
    const bar = barRef.current;
    const scroll = bar?.closest<HTMLElement>('.exercise-modal .exercise-scroll');
    if (!on || !bar || !scroll) return;
    const update = () => {
      scroll.style.setProperty('--bar-room', `${bar.offsetHeight}px`);
      scroll.style.scrollPaddingBottom = `${bar.offsetHeight}px`;
      const top = bar.getBoundingClientRect().top;
      let over = false;
      for (let e = bar.previousElementSibling; e && !over; e = e.previousElementSibling) {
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
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * A step's main button where every step's words take the room of the longest (The Observer Self, the
 * Brief Body Scan): in one place from the first step to the last, in its place under the words, or
 * held at the bottom of the screen where that is further down (see useBottomBar). Its label is as
 * tall as the longest it has ('Continue', then 'Complete scan' on the last step), so a label that
 * wraps at a large text size does not make the button taller on one step than on the others.
 */
export function StepBar({ label, labels, onClick }: { label: string; labels: string[]; onClick: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useBottomBar(ref);
  return (
    <div className="step-main-bar" ref={ref}>
      <button className="btn btn-primary w-full" onClick={onClick}>
        <span className="steady-label">
          {[...new Set([...labels, label])].map(t => t === label
            ? <span key={t}>{t}</span>
            : <span key={t} className="steady-words-room" aria-hidden="true">{t}</span>)}
        </span>
      </button>
    </div>
  );
}

/** Stepping back within an exercise: a quiet text button under the step's main button. */
export function StepBack({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn btn-ghost step-back" onClick={onClick}>
      <span aria-hidden="true">←</span> Back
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
