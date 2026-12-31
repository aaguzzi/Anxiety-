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
  /** An end screen: as it appears, it is scrolled to the top of what the main action is in (the end screen), or as near it as the page and what is above it allow (open). */
  opens?: boolean;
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

// The characters of a text node that are on one of its lines (`r`, the node's box on that line),
// found by their place in the text: a range over one character at a time, searched for the line's
// first and its last (a text runs down its lines in order).
const one = document.createRange();
function lineText(n: Text, r: { top: number; height: number }) {
  const s = n.data, mid = r.top + r.height / 2;
  // Whether the i-th character is above the line (-1), on it (0) or below it (1); one that is not
  // drawn (a space a line's end takes in) as the next one that is.
  const side = (i: number) => {
    for (; i < s.length; i++) {
      one.setStart(n, i);
      one.setEnd(n, i + 1);
      for (const c of Array.from(one.getClientRects())) if (c.height > 0) return c.bottom <= mid ? -1 : c.top >= mid ? 1 : 0;
    }
    return 1;
  };
  if (side(0) === 0 && side(s.length - 1) === 0) return s;
  // The first character on the line or below it (`at` 0), or below it (1).
  const first = (at: number) => {
    let lo = 0, hi = s.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (side(m) >= at) hi = m;
      else lo = m + 1;
    }
    return lo;
  };
  return s.slice(first(0), first(1));
}

// The letters of a line of words as drawn, from the top of the tallest to the bottom of the lowest
// (not the room the line keeps above and under them: a line's box can be cut by the edge of the
// screen while all its letters are whole above it): from the font's own sizes for the words on that
// line alone (a line with no 'g', 'p' or 'y' ends higher than one with), in a canvas in the same
// font, against the line's box as laid out (a text node's box on that line, `r`). Null where the
// font's sizes cannot be had.
let probe: CanvasRenderingContext2D | null | undefined;
const sizes = new Map<string, { ascent: number; descent: number; top: number; bottom: number } | null>();
document.fonts?.addEventListener?.('loadingdone', () => sizes.clear());
const cased = (s: string, tt: string) =>
  tt === 'uppercase' ? s.toUpperCase() : tt === 'lowercase' ? s.toLowerCase() : tt === 'capitalize' ? s.replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase()) : s;
function lineLetters(n: Text, r: { top: number; height: number }) {
  const cs = getComputedStyle(n.parentElement!);
  const text = cased(lineText(n, r).trim() || n.data.trim(), cs.textTransform);
  const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const key = `${font}|${text}`;
  let m = sizes.get(key);
  if (m === undefined) {
    if (probe === undefined) probe = document.createElement('canvas').getContext('2d');
    m = null;
    if (probe) {
      probe.font = font;
      const t = probe.measureText(text);
      if (t.fontBoundingBoxAscent + t.fontBoundingBoxDescent > 0) m = { ascent: t.fontBoundingBoxAscent, descent: t.fontBoundingBoxDescent, top: t.actualBoundingBoxAscent, bottom: t.actualBoundingBoxDescent };
    }
    if (sizes.size > 500) sizes.clear();
    sizes.set(key, m);
  }
  if (!m) return null;
  // (The line's box is the font's height: its ascent and descent, as drawn, at the size it is drawn.)
  const u = r.height / (m.ascent + m.descent), base = r.top + m.ascent * u;
  return { top: base - m.top * u, bottom: base + m.bottom * u };
}

// The letters of an element's words that are seen, from the top of the tallest to the bottom of the
// lowest (lineLetters); its lines' boxes (ink) where the font's sizes cannot be had.
export function letters(el: Element) {
  let top = Infinity, bottom = -Infinity;
  const range = document.createRange();
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n: Node | null; (n = walk.nextNode());) {
    if (!n.textContent!.trim() || getComputedStyle(n.parentElement!).visibility !== 'visible') continue;
    range.selectNodeContents(n);
    for (const r of Array.from(range.getClientRects())) {
      if (r.width <= 0) continue;
      const l = lineLetters(n as Text, r);
      if (!l) return ink(el, true);
      top = Math.min(top, l.top);
      bottom = Math.max(bottom, l.bottom);
    }
  }
  return top <= bottom ? { top, bottom } : ink(el, true);
}

// How tall the last line of an element's words is (its line-height, where its words end).
function lineOf(el: Element) {
  let last: Element = el;
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n: Node | null; (n = walk.nextNode());) if (n.textContent!.trim()) last = n.parentElement!;
  const cs = getComputedStyle(last);
  return parseFloat(cs.lineHeight) || 1.2 * parseFloat(cs.fontSize);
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
// (`lines`: each line of words on its own, the box of the font's height it is drawn in, instead of
// the box, with the text node it is of; `boxes` false: no box for its background, border or shadow
// alone, only its lines; 'words': such a box from its top to the bottom of its last line of words, so
// that what is under that, its padding and border, may be cut, and nothing between two of its lines).
// A picture that floats up (--float-up) counts with the room it floats into.
type Thing = { top: number; bottom: number; el: Element; line?: { n: Text; top: number; height: number } };
function things(sc: HTMLElement, skip: Element | null, lines: boolean, boxes: boolean | 'words' = true) {
  const out: Thing[] = [];
  const range = document.createRange();
  for (const el of Array.from(sc.querySelectorAll('*'))) {
    if (skip?.contains(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || cs.display === 'contents') continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
    const pic = PICTURE.test(el.tagName) || cs.backgroundImage !== 'none';
    const box = boxes && !pic && drawn(el, cs);
    if (!text.length && !pic && !box) continue;
    const up = parseFloat(cs.getPropertyValue('--float-up')) || 0;
    if (pic || (box && boxes === true) || !lines) {
      const r = laid(el);
      if (r.bottom > r.top) out.push({ top: r.top - up, bottom: r.bottom, el });
    } else if (box) {
      const r = laid(el), w = ink(el, true);
      if (r.bottom > r.top) out.push({ top: r.top - up, bottom: Math.min(r.bottom, w.bottom), el });
    }
    if (lines) for (const n of text) {
      range.selectNodeContents(n);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width > 0 && r.height > 0) out.push({ top: r.top - up, bottom: r.bottom, el, line: { n: n as Text, top: r.top, height: r.height } });
      }
    }
  }
  return out;
}

/**
 * Where a fade along the bottom of a screen (`edge`, on the screen) may reach up to, so it washes
 * out nothing that can be read: the bottom of the last line of words, picture, box or button whole on
 * the screen above the edge, in the scroll area outside `skip`, and of `also` (each as a whole, by
 * its lines and by its letters); a line, or a button's label, counts where its letters are whole,
 * though the room its line keeps under them is cut. `from` where nothing is.
 */
export function lastWhole(sc: HTMLElement, edge: number, from: number, skip: Element | null = null, also: Element[] = []) {
  const ends = (t: Thing) => t.bottom > edge + 0.5 && t.line && t.top < edge ? lineLetters(t.line.n, t.line)?.bottom ?? t.bottom : t.bottom;
  const all = things(sc, skip, true);
  let whole = from;
  for (const b of [...all.map(ends), ...also.flatMap(e => [e.getBoundingClientRect().bottom, ink(e, true).bottom, letters(e).bottom])]) {
    if (b <= edge + 0.5 && b > whole) whole = b;
  }
  // A line whole above the edge whose letters reach a little below its box (an emoji's picture, in a
  // line no taller than its size: the check-in's answers): where they are whole above the edge too,
  // to their foot. (Only a line that ends within its own height of that bottom can reach past it.)
  for (const t of all) {
    if (!t.line || t.bottom > edge + 0.5 || t.bottom <= whole - (t.bottom - t.top)) continue;
    const l = lineLetters(t.line.n, t.line);
    if (l && l.bottom <= edge + 0.5 && l.bottom > whole) whole = l.bottom;
  }
  return whole;
}

/**
 * Where a scroll area can be scrolled to without cutting through anything above `limit` at the top
 * of the screen (a title, a line, a picture, a card, outside `skip`), in px from its top: whether a
 * place is clean; the first clean place at or past `from` and up to `to` (the top of a block, or
 * between two), if there is one; and the last clean place at or before `to`. (`edges`: a card may be
 * cut through its edge under its last line of words, its padding and border, where no line in it
 * is and none of it is hidden above a line that shows: lines of words, pictures, and cards from
 * their top to their last line count.)
 */
export function cleanStops(sc: HTMLElement, limit: Element, skip: Element | null = null, edges = false) {
  const top = sc.getBoundingClientRect().top + sc.clientTop, now = sc.scrollTop;
  const lim = laid(limit).top;
  const cuts = things(sc, skip, edges, edges ? 'words' : true).filter(t => t.top < lim - 0.5 && !t.el.contains(limit)).map(t => [t.top - top + now, t.bottom - top + now]);
  const clean = (at: number) => cuts.every(([a, b]) => !(a < at - 0.5 && b > at + 0.5));
  const after = (from: number, to: number) =>
    [from, ...cuts.map(c => c[1])].map(Math.ceil).filter(v => v >= from && v <= to).sort((a, b) => a - b).find(clean);
  const before = (to: number) =>
    [to, ...cuts.map(c => c[0]), ...cuts.map(c => c[1])].map(Math.floor).filter(v => v <= to && v >= 0).sort((a, b) => b - a).find(clean) ?? 0;
  return { clean, after, before };
}

// The part of a scroll area a person sees: from its top to its bottom, or to the top of what covers
// its bottom (a tab's bar: --floor, in px).
function viewOf(sc: HTMLElement) {
  const s = sc.getBoundingClientRect();
  const floor = parseFloat(getComputedStyle(sc).getPropertyValue('--floor')) || 0;
  const top = s.top + sc.clientTop;
  return { top, bottom: top + sc.clientHeight - floor, floor };
}

/**
 * The line that says the screen goes on, on `wrap` (data-more, index.css), the same on every screen
 * that has one (a main action, MainAction; a list of answers to choose from, MoreBelow): `say`
 * 'below', along the bottom of the screen (`edge`), while what must be seen is not whole on it, below
 * it or under the tab bar; 'under', along a held bar's top (`edge`), while the step's words go on
 * under it; '' nothing. Its fade reaches up no further than the last line, picture, box or button
 * whole on the screen above it, in the scroll area outside `wrap`, and of `also` (the bar's buttons)
 * (--fade), so it never washes out what can be read (a line, or a button's label, counts as whole
 * where its letters are, though the room its line keeps under them is cut); and it is solid only over
 * the main button's label (`main`) where its letters are cut (data-solid): over anything else it
 * cuts, a ghost of that still shows that it goes on. Where that fade is shorter than the arrow, which
 * would then reach up beside the last line whole on the screen and end it like a caret on its last
 * word, a line runs across the bottom of the screen, as along a held bar's top, and the arrow ends
 * that (data-short).
 */
function sayMore(wrap: HTMLElement, sc: HTMLElement, say: '' | 'below' | 'under', edge: number, top: number, also: Element[] = [], main: HTMLElement | null = null) {
  // (The main button's label: its letters, cut by the bottom of the screen or not.)
  const label = say === 'below' && main && main.getBoundingClientRect().top < edge ? letters(main) : null;
  const solid = !!label && label.top < edge - 0.5 && label.bottom > edge + 0.5;
  const em = parseFloat(getComputedStyle(wrap).fontSize);
  let short = false;
  if (say) {
    // (A button of the bar whole on the screen, or its label where only the room under it is cut,
    // counts.)
    const whole = lastWhole(sc, edge, top, wrap, also);
    // At most a line and a half (36px at least), so what the edge cuts still shows that it goes
    // on; but over all that shows of the main button where its label is what is cut, so the label
    // is not seen cut through.
    const most = solid ? Infinity : Math.max(36, 1.5 * em);
    const fade = Math.max(0, Math.floor(Math.min(edge - whole, most)));
    wrap.style.setProperty('--fade', `${fade}px`);
    wrap.setAttribute('data-more', say);
    // (The arrow, --arrow in index.css, reaches up about its own size from 1px above the edge.)
    short = say === 'below' && fade < Math.min(16, Math.max(10, 0.5 * em)) + 1;
  } else {
    wrap.removeAttribute('data-more');
    wrap.style.removeProperty('--fade');
  }
  wrap.toggleAttribute('data-solid', solid);
  wrap.toggleAttribute('data-short', short);
}

/**
 * Keeps what a screen says up to date: `resized` as its scroll area, what is in it or `also` change
 * size, and as a web font comes in (its letters measured afresh in it: the app loads none of its own,
 * so on a phone this never happens; the checks put in Android's); `scrolled` as it scrolls and as an
 * animation in it ends. Returns the way to stop.
 */
function watch(sc: HTMLElement, also: (Element | null | undefined)[], resized: () => void, scrolled: () => void) {
  const ro = new ResizeObserver(resized);
  ro.observe(sc);
  for (const c of Array.from(sc.children)) ro.observe(c);
  for (const e of also) if (e) ro.observe(e);
  sc.addEventListener('scroll', scrolled, { passive: true });
  sc.addEventListener('animationend', scrolled);
  const fonts = () => { sizes.clear(); resized(); };
  document.fonts?.addEventListener?.('loadingdone', fonts);
  return () => {
    ro.disconnect();
    document.fonts?.removeEventListener?.('loadingdone', fonts);
    sc.removeEventListener('scroll', scrolled);
    sc.removeEventListener('animationend', scrolled);
  };
}

/**
 * The same sign on a screen whose action is a list of answers to choose from, not one button (the
 * check-in's questions, `of`: what holds them): while any of them is not whole on the screen, below
 * it or under the tab bar, the bottom of the screen fades, with the down arrow at its right end, or,
 * where the screen happens to end between two answers (where the list would look finished), a line
 * runs across its bottom and the arrow ends that; gone once the last of them is whole on it. Measured
 * afresh as the screen scrolls, as anything on it changes size, and for each question (`at`). The
 * fade covers only what the screen's edge already cuts (never a line, an answer's words included,
 * that is whole on the screen), and the arrow is in the margin beside the answers, where no words go.
 */
export function MoreBelow({ of, at }: { of: RefObject<HTMLElement>; at: unknown }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const wrap = ref.current, list = of.current;
    const sc = wrap?.closest<HTMLElement>(SCROLLER);
    if (!wrap || !list || !sc) return;
    const cue = () => {
      const view = viewOf(sc);
      const more = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1;
      const below = more && Array.from(list.querySelectorAll('button')).some(b => {
        const r = laid(b);
        return r.bottom > r.top && r.top > view.top && r.bottom > view.bottom + 1;
      });
      sayMore(wrap, sc, below ? 'below' : '', view.bottom, view.top);
    };
    cue();
    return watch(sc, [list, wrap.parentElement], cue, cue);
  }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="more-cue" ref={ref}>
      <div className="more-below" aria-hidden="true" />
    </div>
  );
}

export function useMainAction(wrapRef: RefObject<HTMLElement>, gap: number, { words, room, from, opens, step, start }: Options) {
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
    // (What covers the bottom of the scroll area, a tab's bar: its floor.)
    const { top, bottom, floor } = viewOf(sc);
    return { wrap, sc, space, bar, main, w, room: r, floor, view: { top, bottom } };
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

  // An end screen (`opens`, CompletionScreen: what the main action is in) opens at its own top (its
  // icon and heading first), not wherever the screen before it had been scrolled to. Where the page
  // ends before that top can reach the top of the screen, it opens as near it as nothing above it is
  // cut through at the top (cleanStops: the exercise's title, subtitle and ACT card), with its bar
  // laid out there (held at the bottom where its place is below the screen). Only where its buttons
  // are then not all whole on the first screen does it open as far as the page goes instead, and
  // only where nothing is cut through there but a card's padding and border under its last line
  // (cleanStops' edges: no line of words, no picture, and no card with some of its lines hidden above
  // the screen while others show).
  const open = () => {
    const p = parts(), f = p?.wrap.parentElement;
    if (!p || !f) return;
    const { sc, view } = p, s = st.current;
    // Where something else on the page changes in the same frame after this (it shrinks, and the
    // browser takes the scroll back as far as it then can), the place it leaves cutting through what
    // is above the end screen (a scroll smaller than the exercise's title is tall, into it) goes on
    // back to where nothing is cut (its top), before the screen is drawn.
    const settle = () => {
      const placed = sc.scrollTop;
      requestAnimationFrame(() => {
        const now = sc.scrollTop;
        if (!f.isConnected || Math.abs(now - placed) < 1) return;
        const stops = cleanStops(sc, f);
        if (!stops.clean(now)) sc.scrollTop = stops.before(now);
      });
    };
    const to = Math.round(sc.scrollTop + f.getBoundingClientRect().top - view.top);
    const max = Math.floor(sc.scrollHeight - sc.clientHeight);
    if (to <= max) {
      sc.scrollTop = to;
      s.reach = null;
      settle();
      return;
    }
    // (Laid out as it would open there: `from` is not there to tell yet as the screen first appears.)
    const at = (top: number) => { sc.scrollTop = top; s.reach = s.openTop = sc.scrollTop; lay(); };
    at(cleanStops(sc, f).before(max));
    const whole = Array.from(p.bar.querySelectorAll('button, a')).filter(b => getComputedStyle(b).visibility === 'visible')
      .every(b => { const r = b.getBoundingClientRect(); return r.top >= view.top - 0.5 && r.bottom <= view.bottom + 0.5; });
    if (!whole && sc.scrollTop < max && cleanStops(sc, f, null, true).clean(max)) at(max);
    settle();
  };

  // A step opens with its words in view above the bar, and the bar on the same spot as on every other
  // step. Where the screen is (the top of the exercise as it opens, its title whole), it stays, where
  // the steps' room (the longest's words) starts on the screen there and is whole above the bar held
  // at the bottom, or all but its end, which goes on under the bar (and the bar says so): at the
  // normal text size 48px at most, the end of its last line or so, as it always was, also on a short
  // phone; at a larger text size less than half a line, so no line of the words is hidden under the
  // bar as the step opens. Otherwise it is scrolled to where the room is whole above the bar held at
  // the bottom: with what goes with the words (The Observer Self's dots), or else the words alone;
  // or, where neither can be, to where the bar's own place under the room has come up on the screen;
  // or, where even that cannot be, from just above the words' start with the bar held at the bottom
  // (they go on under it). Each time to the nearest place at or past that where nothing is cut
  // through at the top of the screen (a title, a line, a picture, a card: the top of a block, or
  // between two). Where the step's own words are already whole above the bar where the screen is,
  // with nothing cut through at the top and the bar on that same spot, it stays as it is (the first
  // step opens where the exercise opens, its title whole, where its words fit there).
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
    // held at the bottom): it starts on the screen, and goes on under the bar by 48px at most at the
    // normal text size (the phone's text size, as the root's font size against its 16px, 105% at
    // most), the end of its last line or so; at a larger one by less than half its last line.
    const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    const allow = scale <= 1.05 ? 48 : 0.5 * lineOf(room);
    const reads = stops.clean(now) && now <= low && y(words.top) >= now - 0.5 && y(words.bottom) - now - (height - barH) <= allow;
    const to = reads ? now : stops.after(need(ink(room).bottom), low) ?? stops.after(need(words.bottom), low) ??
      stops.after(held, last) ?? stops.before(low);
    const barAt = (at: number) => Math.min(height - barH, place - at);
    if (stops.clean(now) && y(own.top) >= now && y(own.bottom) - now <= barAt(now) && ((now <= held && to <= held) || Math.abs(now - to) < 1)) return;
    if (Math.abs(to - now) >= 1) sc.scrollTop = to;
  };

  // The line that says the screen goes on (sayMore): along the bottom of the screen while a button of
  // the bar (the main one, or the one after it: an end screen's 'Go again') is not whole on it, below
  // it or under the tab bar; along the bar's top while the step's words go on under it.
  const cue = () => {
    const p = parts();
    if (!p) return;
    const { wrap, sc, bar, main, w, view } = p;
    const more = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1;
    const barTop = bar.getBoundingClientRect().top;
    const shown = Array.from(bar.querySelectorAll('button, a')).filter(b => getComputedStyle(b).visibility === 'visible');
    const btns = shown.map(b => b.getBoundingClientRect());
    let say: '' | 'below' | 'under' = '';
    if (more && btns.some(b => b.top > view.top && b.bottom > view.bottom + 1)) say = 'below';
    else if (st.current.pinned && steps && w && ink(w).bottom > barTop + 1) say = 'under';
    sayMore(wrap, sc, say, say === 'under' ? barTop : view.bottom, view.top, shown, main);
  };

  // The screen opens, or a step: where the bar is in its place, the step's start back into view if
  // it is above the screen; where it is held, the step's words into view above it.
  useLayoutEffect(() => {
    const p = parts();
    if (!p) return;
    const s = st.current;
    if (s.first) {
      s.first = false;
      if (opens) open();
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
    const stop = watch(sc, [wrap, wrap.parentElement, words?.current, room?.current], resized, cue);
    return () => {
      stop();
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
