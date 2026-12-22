import { ReactNode, RefObject, useLayoutEffect, useRef } from 'react';

/**
 * A screen's main action where large text can put it below the first screen: Welcome's 'Get
 * started', the check-in's Continue, an end screen's Finish (with 'Play again' or 'Go again'), The
 * Observer Self's and the Brief Body Scan's Continue and Back. One way for all of them:
 *
 * - Where its place under the screen's words is on the screen as it opens (normal text on a usual
 *   phone), nothing changes: it is in its place, as it always was.
 * - Where that place is further down, it is held at the bottom of the screen in a bar of the page
 *   colour (position: sticky), but never higher than just under the words before it, so it never
 *   covers them: it comes up with the end of the words as they are scrolled, and stays at the bottom
 *   from where they are clear of it. The scroll area keeps the bar's height free at its bottom, so
 *   what is focused there is brought into view above it.
 * - While it is (all but) out of view, below the screen or under the tab bar, a fade with a down
 *   arrow along the bottom of the screen says the screen goes on (.more-below).
 * - A screen with steps (`step`): the bar holds one place on the screen from the first step to the
 *   last, at its bottom, and each step opens (the first too) with its words in view above it: whole,
 *   or, taller than the room above it, from their start at the top of the screen. Where they then go
 *   on under the bar, they fade into it, with a line and a down arrow along its top.
 */
interface Options {
  /** The words the bar never goes over: by default whatever comes just before it. */
  words?: RefObject<HTMLElement>;
  /** Where the screen opens (its top is the top of the first screen): by default where it is scrolled to as it appears. */
  from?: RefObject<HTMLElement>;
  /** A screen with steps: the step, and where each step starts (scrolled back into view when above the screen). */
  step?: unknown;
  start?: RefObject<HTMLElement>;
}

// The scroll areas these screens are in: an exercise's (and Welcome's), a tab's, the player's end.
const SCROLLER = '.exercise-scroll, .screen, .player-end';

// An element's top and bottom as laid out, without a move of its own (a step's words fade in from a
// little lower).
function laid(el: Element) {
  const r = el.getBoundingClientRect();
  const t = getComputedStyle(el).transform;
  const dy = t && t !== 'none' ? new DOMMatrixReadOnly(t).m42 : 0;
  return { top: r.top - dy, bottom: r.bottom - dy };
}

export function useMainAction(wrapRef: RefObject<HTMLElement>, gap: number, { words, from, step, start }: Options) {
  const st = useRef({ first: true, pinned: false, openTop: 0, lift: 0 });
  const steps = step !== undefined;

  const parts = () => {
    const wrap = wrapRef.current;
    const sc = wrap?.closest<HTMLElement>(SCROLLER);
    if (!wrap || !sc) return null;
    const room = wrap.firstElementChild as HTMLElement;
    const bar = room.nextElementSibling as HTMLElement;
    const main = bar.querySelector<HTMLElement>('.btn-primary') ?? (bar.firstElementChild as HTMLElement);
    const w = words?.current ?? (wrap.previousElementSibling as HTMLElement | null);
    const s = sc.getBoundingClientRect();
    // What covers the bottom of the scroll area (a tab's bar): --floor, in px.
    const floor = parseFloat(getComputedStyle(sc).getPropertyValue('--floor')) || 0;
    const top = s.top + sc.clientTop;
    return { wrap, sc, room, bar, main, w, floor, view: { top, bottom: top + sc.clientHeight - floor } };
  };

  // Whether the bar's buttons are below the screen as it opened, and how far above its place the bar
  // may go (as high as the top of .main-action, which is moved to there, keeping the bar's place): to
  // 8px under the words before it, or, holding its place from step to step, their start.
  // True where it has just become held there.
  const lay = () => {
    const p = parts();
    if (!p) return;
    const { wrap, sc, room, bar, main, w, floor, view } = p;
    const s = st.current;
    // Where the main button ends in its place in the page, and the middle of the last under it (Back,
    // or 'Go again'; on a first step, where Back will be): held where the one is not whole on the first
    // screen, or the other not half on it.
    const place = room.getBoundingClientRect().bottom - bar.getBoundingClientRect().top - view.top + sc.scrollTop;
    const last = (bar.lastElementChild as HTMLElement).getBoundingClientRect();
    const openTop = from?.current ? Math.max(0, from.current.getBoundingClientRect().top - view.top + sc.scrollTop) : s.openTop;
    const firstEnd = openTop + (view.bottom - view.top) + 1;
    const was = s.pinned;
    s.pinned = place + main.getBoundingClientRect().bottom > firstEnd || place + (last.top + last.bottom) / 2 > firstEnd;
    wrap.toggleAttribute('data-pin', s.pinned);
    let lift = 0;
    if (s.pinned && w) {
      // Where the wrap would start with no lift, against the words.
      const natural = wrap.getBoundingClientRect().top + s.lift;
      const b = laid(w);
      // (Below the words with no room between, it starts lower, in the room above the bar.)
      lift = Math.max(-gap, Math.floor(natural - (steps ? b.top : b.bottom + 8)));
    }
    if (lift !== s.lift) {
      s.lift = lift;
      wrap.style.marginTop = lift ? `${-lift}px` : '';
      room.style.height = `${gap + lift}px`;
    }
    sc.style.scrollPaddingBottom = s.pinned ? `${bar.offsetHeight + floor}px` : '';
    if (s.pinned) sc.style.setProperty('--action-room', `${bar.offsetHeight}px`);
    else sc.style.removeProperty('--action-room');
    return s.pinned && !was;
  };

  // A step's words into view above the held bar: whole (with the step's start, where they both fit),
  // or from their start at the top of the screen where they are taller than the room above it.
  const bring = () => {
    const p = parts();
    if (!p || !st.current.pinned || !p.w) return;
    const b = laid(p.w);
    const room = p.view.bottom - p.bar.offsetHeight;
    if (b.bottom > room - 8) {
      let by = b.bottom - room + 8;
      const from = start?.current ? start.current.getBoundingClientRect().top - p.view.top : null;
      if (from !== null && by > from && b.bottom - from <= room) by = from;
      by = Math.min(by, b.top - p.view.top - 8);
      if (by > 0) p.sc.scrollTop += Math.ceil(by);
    }
  };

  // The line that says the screen goes on: along the bottom of the screen while the main button is
  // (all but) out of view below it, where most of it showing would say so itself; along the bar's top
  // while the step's words go on under it.
  const cue = () => {
    const p = parts();
    if (!p) return;
    const { wrap, sc, bar, main, w, view } = p;
    const s = st.current;
    const m = main.getBoundingClientRect();
    const shown = Math.min(m.bottom, view.bottom) - Math.max(m.top, view.top);
    const more = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1;
    let say = '';
    if (more && m.top > view.top && shown < 0.4 * m.height) say = 'below';
    else if (s.pinned && steps && w && laid(w).bottom > bar.getBoundingClientRect().top + 1) say = 'under';
    if (say) wrap.setAttribute('data-more', say);
    else wrap.removeAttribute('data-more');
  };

  // The screen opens, or a step: its start back into view if it is above the screen, and a step's
  // words into view above the held bar.
  useLayoutEffect(() => {
    const p = parts();
    if (!p) return;
    const s = st.current;
    if (start?.current) {
      const above = start.current.getBoundingClientRect().top - p.view.top;
      if (above < 0) p.sc.scrollTop += above;
    }
    if (s.first) {
      s.first = false;
      s.openTop = p.sc.scrollTop;
    }
    lay();
    if (steps) bring();
    cue();
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sizes that change (the text size, the window, the words as they come in) and scrolling.
  useLayoutEffect(() => {
    const p = parts();
    if (!p) return;
    const { wrap, sc } = p;
    // (Where the text grows enough on a step that its bar is now held, its words into view too.)
    const resized = () => { if (lay() && steps) bring(); cue(); };
    const ro = new ResizeObserver(resized);
    ro.observe(sc);
    for (const c of Array.from(sc.children)) ro.observe(c);
    ro.observe(wrap);
    if (wrap.parentElement) ro.observe(wrap.parentElement);
    const w = words?.current;
    if (w) ro.observe(w);
    sc.addEventListener('scroll', cue, { passive: true });
    sc.addEventListener('animationend', cue);
    return () => {
      ro.disconnect();
      sc.removeEventListener('scroll', cue);
      sc.removeEventListener('animationend', cue);
      sc.style.scrollPaddingBottom = '';
      sc.style.removeProperty('--action-room');
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function MainAction({ children, className = '', gap = 0, ...options }: Options & {
  children: ReactNode;
  className?: string;
  /** The space between the words and the bar's top, in px, as it always was. */
  gap?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useMainAction(ref, gap, options);
  return (
    <div className={`main-action ${className}`.trim()} ref={ref}>
      <div className="main-action-room" style={{ height: gap }} />
      <div className="main-action-bar">{children}</div>
      <div className="more-below" aria-hidden="true" />
    </div>
  );
}
