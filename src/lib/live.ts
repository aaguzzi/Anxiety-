import { createContext, createElement, ReactElement, useCallback, useContext, useEffect, useRef, useState } from 'react';

/**
 * Words a screen reader says as they change, where the eye has them on the screen and focus stays
 * where it is (a breath's name as it changes, a step's words after Continue or Next, a leaf placed on
 * the stream, 'Preparing the voice…'): TalkBack reads out only what focus moves to and what changes
 * in a live node. Each screen over the tabs that says such things (an exercise, SOS, the player) has
 * one node for them: visually hidden (.sr-only, so nothing a sighted person sees changes), read out
 * politely and whole (role="status"), at the screen's own level, outside its scroll area (where the
 * words on the page are measured, it is not among them). It is there from the moment the screen
 * opens and never drawn anew, and is written into from an effect: a node put in together with its
 * words is not read out, so words written in its first moment wait until it has been there
 * SETTLE_MS (SOS's first breath, the player's 'Preparing the voice…').
 */
const SETTLE_MS = 500;

export type Say = (words: string) => void;

/** The screen's way to say something (useLiveNode), for what is in it: an exercise in ExerciseModal,
    the breathing in SOS. Outside such a screen, nothing is said. */
export const SayContext = createContext<Say>(() => {});
export const useSay = () => useContext(SayContext);

/** The screen's live node, to put at its own level, and the way to write into it. */
export function useLiveNode(): [ReactElement, Say] {
  const ref = useRef<HTMLParagraphElement>(null);
  const [since] = useState(() => performance.now());
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const say = useCallback((words: string) => {
    window.clearTimeout(timer.current);
    const put = () => {
      const el = ref.current;
      if (el && el.textContent !== words) el.textContent = words;
    };
    const wait = since + SETTLE_MS - performance.now();
    if (wait > 0) timer.current = window.setTimeout(put, wait);
    else put();
  }, [since]);
  const node = createElement('p', { ref, className: 'sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  return [node, say];
}

/**
 * Words as they are read: each of an element's blocks (a step's heading, then its words), in turn,
 * each ending as a sentence does, so the reader pauses between them.
 */
export function wordsOf(el: Element | null | undefined) {
  if (!el) return '';
  const parts = el.children.length ? [...el.children].map(c => c.textContent ?? '') : [el.textContent ?? ''];
  return parts.map(t => t.trim()).filter(Boolean).map(t => (/[.!?…:]$/.test(t) ? t : `${t}.`)).join(' ');
}

/** 'n seconds', as said. */
export const seconds = (n: number) => `${n} second${n === 1 ? '' : 's'}`;
