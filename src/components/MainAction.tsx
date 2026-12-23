import { ReactNode, RefObject, useLayoutEffect, useRef } from 'react';

/**
 * A screen's main action where large text can put it below the first screen: Welcome's 'Get
 * started', the check-in's Continue, an end screen's Finish (with 'Play again' or 'Go again'), The
 * Observer Self's and the Brief Body Scan's Continue with Back beside it. One way for all of them:
 *
 * - Where the main button's place under the screen's words is on the screen as it opens (normal
 *   text on a usual phone), nothing changes: it is in its place, as it always was.
 * - Where that place is further down, it is held at the bottom of the screen in a bar of the page
 *   colour (position: sticky), but never higher than just under the words before it (8px, or less
 *   where that is what puts it whole on the first screen), so it never covers them: it comes up
 *   with the end of the words as they are scrolled, and stays at the bottom from where they are
 *   clear of it. The scroll area keeps the bar's height free at its bottom, so what is focused there
 *   is brought into view above it.
 * - While the main button is not whole on the screen, below it or under the tab bar, a fade with a
 *   down arrow along the bottom of the screen says the screen goes on (.more-below). The fade covers
 *   only what the screen's edge already cuts (never a line that is whole on the screen), and the
 *   arrow is in the margin beside the words, where no words go.
 * - A screen with steps (`step`): the bar, one button tall, holds one place on the screen from the
 *   first step to the last, and each step opens with its words in view above it: where they are, if
 *   they are whole above it there and nothing is cut at the top of the screen; otherwise scrolled,
 *   the same on every step, until the room every step's words take (`room`, the longest's, with The
 *   Observer Self's dots) is whole above it (bring); never so that a title, a line, a picture or a
 *   card is cut through at the top. Where the step's words then go on under the bar, the line they
 *   are cut by fades into it, with a line along its top and a down arrow at its end.
 */
interface Options {
  /** The words the bar never goes over: by default whatever comes just before it; on a screen with steps, the step's own words. */
  words?: RefObject<HTMLElement>;
  /** A screen with steps: the room every step's words take (as tall as the longest), with what goes with them. */
  room?: RefObject<HTMLElement>;
  /** Where the screen opens (its top is the top of the first screen): by default where it is scrolled to as it appears. */
  from?: RefObject<HTMLElement>;
  /** A screen with steps: the step, and where each step starts (scrolled back into view when above the screen, where the bar is in its place). */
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

// How far an element's own drawing goes, as laid out: its lines of words from their letters' top to
// their bottom (not the room a line keeps under them), and its pictures and boxes (`words`: its
// words alone); unseen copies that keep the room of the longest step's words too. (Each without a
// move of its own or of what it is in, up to the element: a step's words fade in from a little
// lower.)
function ink(el: Element, words = false) {
  let top = Infinity, bottom = -Infinity;
  const add = (t: number, b: number) => { if (b > t) { top = Math.min(top, t); bottom = Math.max(bottom, b); } };
  const moved = (e: Element | null) => {
    let dy = 0;
    for (; e && e !== el.parentElement; e = e.parentElement) {
      const t = getComputedStyle(e).transform;
      if (t && t !== 'none') dy += new DOMMatrixReadOnly(t).m42;
    }
    return dy;
  };
  const range = document.createRange();
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n: Node | null = el; n; n = walk.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      if (!n.textContent!.trim()) continue;
      const dy = moved(n.parentElement);
      range.selectNodeContents(n);
      for (const r of Array.from(range.getClientRects())) if (r.width > 0) add(r.top - dy, r.bottom - dy);
    } else if (!words && n !== el && drawn(n as Element, getComputedStyle(n as Element))) {
      const r = (n as Element).getBoundingClientRect(), dy = moved(n as Element);
      add(r.top - dy, r.bottom - dy);
    }
  }
  return top <= bottom ? { top, bottom } : laid(el);
}

// Whether an element is drawn as more than its words: a picture, a control, or a box with a
// background, a border or a shadow.
const PICTURE = /^(IMG|svg|INPUT|TEXTAREA|SELECT|BUTTON|CANVAS|VIDEO|PROGRESS|METER)$/;
const seen = (c: string) => !/^transparent$|rgba\([^)]*,\s*0(\.0+)?\)$/.test(c);
function drawn(el: Element, cs: CSSStyleDeclaration) {
  return PICTURE.test(el.tagName) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || seen(cs.backgroundColor) ||
    (['Top', 'Right', 'Bottom', 'Left'] as const).some(s => parseFloat(cs[`border${s}Width`]) > 0 && seen(cs[`border${s}Color`]));
}

// What is on the scroll area that a person sees, outside `skip` (the main action), each with its top
// and bottom on the screen: a box of words, a picture, a control or a box with a background
// (`lines`: each line of words on its own, from its letters' top to their bottom, instead of the
// box; `boxes` false: no box for its background, border or shadow alone, only its lines). A picture
// that floats up (--float-up) counts with the room it floats into.
function things(sc: HTMLElement, skip: Element | null, lines: boolean, boxes = true) {
  const out: { top: number; bottom: number; el: Element }[] = [];
  const range = document.createRange();
  for (const el of Array.from(sc.querySelectorAll('*'))) {
    if (skip?.contains(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || cs.display === 'contents') continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
    const pic = boxes ? drawn(el, cs) : PICTURE.test(el.tagName) || cs.backgroundImage !== 'none';
    if (!text.length && !pic) continue;
    const up = parseFloat(cs.getPropertyValue('--float-up')) || 0;
    if (pic || !lines) {
      const r = laid(el);
      if (r.bottom > r.top) out.push({ top: r.top - up, bottom: r.bottom, el });
    }
    if (lines) for (const n of text) {
      range.selectNodeContents(n);
      for (const r of Array.from(range.getClientRects())) if (r.width > 0 && r.height > 0) out.push({ top: r.top - up, bottom: r.bottom, el });
    }
  }
  return out;
}

/**
 * Where a scroll area can be scrolled to without cutting through anything above `limit` at the top
 * of the screen (a title, a line, a picture, a card, outside `skip`), in px from its top: whether a
 * place is clean; the first clean place at or past `from` and up to `to` (the top of a block, or
 * between two), if there is one; and the last clean place at or before `to`. (`edges`: a card may be
 * cut through its edge, where no line in it is: only lines of words and pictures count.)
 */
export function cleanStops(sc: HTMLElement, limit: Element, skip: Element | null = null, edges = false) {
  const top = sc.getBoundingClientRect().top + sc.clientTop, now = sc.scrollTop;
  const lim = laid(limit).top;
  const cuts = things(sc, skip, edges, !edges).filter(t => t.top < lim - 0.5 && !t.el.contains(limit)).map(t => [t.top - top + now, t.bottom - top + now]);
  const clean = (at: number) => cuts.every(([a, b]) => !(a < at - 0.5 && b > at + 0.5));
  const after = (from: number, to: number) =>
    [from, ...cuts.map(c => c[1])].map(Math.ceil).filter(v => v >= from && v <= to).sort((a, b) => a - b).find(clean);
  const before = (to: number) =>
    [to, ...cuts.map(c => c[0]), ...cuts.map(c => c[1])].map(Math.floor).filter(v => v <= to && v >= 0).sort((a, b) => b - a).find(clean) ?? 0;
  return { clean, after, before };
}

export function useMainAction(wrapRef: RefObject<HTMLElement>, gap: number, { words, room, from, step, start }: Options) {
  // (`reach`: where the screen opened, where the page ends before `from` can reach its top; null
  // where it can; undefined until `from` is there to tell.)
  const st = useRef({ first: true, pinned: false, openTop: 0, lift: 0, reach: undefined as number | null | undefined });
  const steps = step !== undefined;

  const parts = () => {
    const wrap = wrapRef.current;
    const sc = wrap?.closest<HTMLElement>(SCROLLER);
    if (!wrap || !sc) return null;
    const space = wrap.firstElementChild as HTMLElement;
    const bar = space.nextElementSibling as HTMLElement;
    const main = bar.querySelector<HTMLElement>('.btn-primary') ?? (bar.firstElementChild as HTMLElement);
    const w = words?.current ?? (wrap.previousElementSibling as HTMLElement | null);
    const r = (steps && room?.current) || w;
    const s = sc.getBoundingClientRect();
    // What covers the bottom of the scroll area (a tab's bar): --floor, in px.
    const floor = parseFloat(getComputedStyle(sc).getPropertyValue('--floor')) || 0;
    const top = s.top + sc.clientTop;
    return { wrap, sc, space, bar, main, w, room: r, floor, view: { top, bottom: top + sc.clientHeight - floor } };
  };

  // Whether the main button is below the screen as it opened, and how far above its place the bar
  // may go (as high as the top of .main-action, which is moved to there, keeping the bar's place):
  // to 8px under the words before it, or less where that is what puts the main button whole on the
  // first screen; or, holding its place from step to step, the start of the steps' room.
  // True where it has just become held there.
  const lay = () => {
    const p = parts();
    if (!p) return;
    const { wrap, sc, space, bar, main, room: w, floor, view } = p;
    const s = st.current;
    // Where things are in the page (from the top of the scroll area at scroll 0).
    const y = (v: number) => v - view.top + sc.scrollTop;
    const barTop = bar.getBoundingClientRect().top;
    // Where the main button ends in its place in the page.
    const place = space.getBoundingClientRect().bottom - barTop + y(main.getBoundingClientRect().bottom);
    // (Where the page ends before `from` can reach the top of the screen, the screen opens where it
    // was scrolled to instead: an end screen, CompletionScreen, as near its top as nothing is cut.)
    const fromTop = from?.current ? Math.max(0, y(from.current.getBoundingClientRect().top)) : null;
    if (fromTop !== null && s.reach === undefined) s.reach = fromTop > sc.scrollHeight - sc.clientHeight + 1 ? sc.scrollTop : null;
    const openTop = fromTop === null ? s.openTop : s.reach ?? fromTop;
    const firstEnd = openTop + (view.bottom - view.top);
    const was = s.pinned;
    s.pinned = place > firstEnd + 1;
    wrap.toggleAttribute('data-pin', s.pinned);
    let lift = 0;
    if (s.pinned && w) {
      // Where the wrap would start with no lift, against the words.
      const natural = wrap.getBoundingClientRect().top + s.lift;
      const b = laid(w);
      let under = b.top, round = Math.floor;
      if (!steps) {
        // 8px under the words; less, down to none, where that puts the main button whole on the
        // first screen as it opens (rounded up, so it is whole).
        const end = y(b.bottom) + (main.getBoundingClientRect().bottom - barTop);
        const room = Math.floor(firstEnd - end);
        under = b.bottom + (room >= 0 && room < 8 ? room : 8);
        if (room >= 0 && room < 8) round = Math.ceil;
      }
      // (Below the words with no room between, it starts lower, in the room above the bar.)
      lift = Math.max(-gap, round(natural - under));
    }
    if (lift !== s.lift) {
      s.lift = lift;
      wrap.style.marginTop = lift ? `${-lift}px` : '';
      space.style.height = `${gap + lift}px`;
    }
    sc.style.scrollPaddingBottom = s.pinned ? `${bar.offsetHeight + floor}px` : '';
    if (s.pinned) sc.style.setProperty('--action-room', `${bar.offsetHeight}px`);
    else sc.style.removeProperty('--action-room');
    return s.pinned && !was;
  };

  // A step opens with its words in view above the bar, and the bar on the same spot as on every other
  // step. Where the screen is (the top of the exercise as it opens, its title whole), it stays, where
  // the steps' room (the longest's words) starts on the screen there and is whole above the bar held
  // at the bottom, or all but its end (48px at most, which goes on under the bar, and the bar says
  // so): as it always was at the normal text size, also on a short phone. Otherwise it is scrolled to
  // where the room is whole above the bar held at the bottom: with what goes with the words (The
  // Observer Self's dots), or else the words alone; or, where neither can be, to where the bar's own
  // place under the room has come up on the screen; or, where even that cannot be, from just above
  // the words' start with the bar held at the bottom (they go on under it). Each time to the nearest
  // place at or past that where nothing is cut through at the top of the screen (a title, a line, a
  // picture, a card: the top of a block, or between two). Where the step's own words are already
  // whole above the bar where the screen is, with nothing cut through at the top and the bar on that
  // same spot, it stays as it is (the first step opens where the exercise opens, its title whole,
  // where its words fit there).
  const bring = () => {
    const p = parts();
    if (!p || !st.current.pinned || !p.w || !p.room) return;
    const { wrap, sc, space, bar, w, room, view } = p;
    const now = sc.scrollTop;
    const y = (v: number) => v - view.top + now;
    const height = view.bottom - view.top, barH = bar.offsetHeight;
    const r = laid(room), own = ink(w), words = ink(room, true);
    // What a scroll position must not cut through: everything above the room.
    const stops = cleanStops(sc, room, wrap);
    const need = (b: number) => Math.max(0, y(b) - (height - barH));
    // Scrolled further than `held`, the bar's place comes up off the bottom of the screen.
    const place = y(space.getBoundingClientRect().bottom);
    const held = Math.max(0, Math.floor(place - (height - barH)));
    const last = Math.floor(Math.min(y(r.top) - 8, sc.scrollHeight - sc.clientHeight));
    const low = Math.min(last, held);
    // Whether the room reads where the screen is (where nothing is cut through at the top, with the bar
    // held at the bottom): it starts on the screen, and goes on under the bar by 48px at most (the end
    // of its last line or two at the normal text size; less than a line at large text).
    const reads = stops.clean(now) && now <= low && y(words.top) >= now - 0.5 && y(words.bottom) - now - (height - barH) <= 48;
    const to = reads ? now : stops.after(need(ink(room).bottom), low) ?? stops.after(need(words.bottom), low) ??
      stops.after(held, last) ?? stops.before(low);
    const barAt = (at: number) => Math.min(height - barH, place - at);
    if (stops.clean(now) && y(own.top) >= now && y(own.bottom) - now <= barAt(now) && ((now <= held && to <= held) || Math.abs(now - to) < 1)) return;
    if (Math.abs(to - now) >= 1) sc.scrollTop = to;
  };

  // The line that says the screen goes on: along the bottom of the screen while a button of the bar
  // (the main one, or the one after it: an end screen's 'Go again') is not whole on it, below it or
  // under the tab bar; along the bar's top while the step's words go on under it. Its fade reaches up
  // no further than the last line, picture, box or button whole on the screen above it (--fade), so
  // it never washes out what can be read; and it is solid only over the main button's cut label
  // (data-solid): over anything else it cuts, a ghost of that still shows that it goes on.
  const cue = () => {
    const p = parts();
    if (!p) return;
    const { wrap, sc, bar, main, w, view } = p;
    const s = st.current;
    const m = main.getBoundingClientRect();
    const more = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1;
    const barTop = bar.getBoundingClientRect().top;
    const shown = Array.from(bar.querySelectorAll('button, a')).filter(b => getComputedStyle(b).visibility === 'visible');
    const btns = shown.map(b => b.getBoundingClientRect());
    let say = '';
    if (more && btns.some(b => b.top > view.top && b.bottom > view.bottom + 1)) say = 'below';
    else if (s.pinned && steps && w && ink(w).bottom > barTop + 1) say = 'under';
    // (The main button's label: its letters, cut by the bottom of the screen or not.)
    const label = ink(main, true);
    const solid = say === 'below' && m.top < view.bottom && label.top < view.bottom - 0.5 && label.bottom > view.bottom + 0.5;
    if (say) {
      const edge = say === 'below' ? view.bottom : barTop;
      let whole = view.top;
      // (A button whole on the screen, or its label where only the room under it is cut, counts.)
      for (const t of [...things(sc, wrap, true), ...btns, ...shown.map(b => ink(b, true))]) if (t.bottom <= edge + 0.5 && t.bottom > whole) whole = t.bottom;
      // At most a line and a half (36px at least), so what the edge cuts still shows that it goes
      // on; but over all that shows of the main button where its label is what is cut, so the label
      // is not seen cut through.
      const most = solid ? Infinity : Math.max(36, 1.5 * parseFloat(getComputedStyle(wrap).fontSize));
      wrap.style.setProperty('--fade', `${Math.max(0, Math.floor(Math.min(edge - whole, most)))}px`);
      wrap.setAttribute('data-more', say);
    } else {
      wrap.removeAttribute('data-more');
      wrap.style.removeProperty('--fade');
    }
    wrap.toggleAttribute('data-solid', solid);
  };

  // The screen opens, or a step: where the bar is in its place, the step's start back into view if
  // it is above the screen; where it is held, the step's words into view above it.
  useLayoutEffect(() => {
    const p = parts();
    if (!p) return;
    const s = st.current;
    if (s.first) {
      s.first = false;
      // (A step that opens with its start above the screen opens from there.)
      const above = steps && start?.current ? Math.min(0, start.current.getBoundingClientRect().top - p.view.top) : 0;
      s.openTop = Math.max(0, p.sc.scrollTop + above);
    }
    lay();
    if (steps && !s.pinned && start?.current) {
      const above = start.current.getBoundingClientRect().top - p.view.top;
      if (above < 0) p.sc.scrollTop += above;
    }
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
    for (const r of [words?.current, room?.current]) if (r) ro.observe(r);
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
