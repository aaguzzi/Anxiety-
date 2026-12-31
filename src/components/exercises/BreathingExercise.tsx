import { useState, useEffect, useId, useLayoutEffect, useRef, useContext, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ExerciseProps } from '../../types';
import CompletionScreen, { PageEndContext, useBottomBar, useStepStart, useSuspended } from './CompletionScreen';
import { useTapHold } from '../../lib/taps';
import { seconds, useSay } from '../../lib/live';

type Phase = 'ready' | 'inhale' | 'hold-in' | 'exhale' | 'hold-out' | 'done';

interface CycleConfig {
  label: string;
  phases: { phase: Phase; duration: number; label: string }[];
  cycles: number;
  color: string;
  /** A darker shade for the circle's edge, at least 3:1 against the page so the guide stays visible. */
  edge: string;
}

// The circle's smallest size (at rest and breathed out) and its largest, in the Toolbox exercises.
const CIRCLE_REST = 80;
const CIRCLE_FULL = 160;

function BreathingVisual({ phase, duration, color, edge, children }: { phase: Phase; duration: number; color: string; edge: string; children?: React.ReactNode }) {
  const isExpanding = phase === 'inhale';
  const isHeld = phase === 'hold-in' || phase === 'hold-out';
  const size = isExpanding ? CIRCLE_FULL : isHeld && phase === 'hold-in' ? CIRCLE_FULL : CIRCLE_REST;

  // `children`: the count, when it is over the circle (see useBreathingLayout), outside the ring's zoom.
  return (
    <div className="breathing-stage">
      <div className="breathing-ring-wrap">
        <div
          className="breathing-ring"
          style={{
            width: size + 40,
            height: size + 40,
            color,
            transition: `width ${duration}s ease-in-out, height ${duration}s ease-in-out`,
          }}
        />
        <div
          className="breathing-circle"
          style={{
            width: size,
            height: size,
            backgroundColor: color + '59', // a soft fill (35%) inside a solid edge
            boxShadow: `inset 0 0 0 2px ${edge}`,
            transition: `width ${duration}s ease-in-out, height ${duration}s ease-in-out`,
          }}
        />
      </div>
      {children}
    </div>
  );
}

/**
 * Words that change as the exercise goes on (what to do now, Ready, Paused), in a box as tall as
 * the longest of them at this width and text size, so nothing under them (Pause and Stop among it)
 * moves when they change. The others are there, unseen and unread, only to hold the room.
 */
function Steady({ className, shown, all }: { className: string; shown: string; all: string[] }) {
  // The same elements throughout, in the same order; only which one is seen changes. Spans, so it
  // can be a button's label too.
  return (
    <span className={`breathing-steady ${className}-box`}>
      {[...new Set([...all, shown])].map(t => t === shown
        ? <span key={t} className={className}>{t}</span>
        : <span key={t} className={`${className}-room`} aria-hidden="true">{t}</span>)}
    </span>
  );
}

/**
 * Pause, and Resume in its place while paused: as wide as the longer word the whole time, so Stop
 * beside it never moves sideways when one becomes the other, at any text size.
 */
function PauseButton({ paused, onClick }: { paused: boolean; onClick: () => void }) {
  return (
    <button className="btn btn-secondary" onClick={onClick}>
      <Steady className="breathing-pause" shown={paused ? 'Resume' : 'Pause'} all={['Pause', 'Resume']} />
    </button>
  );
}

// How much the circle and the spacing can give way (see useBreathingLayout): the circle to 60%, the
// gaps from 20px to 10px, the 8px above the circle.
const SQUEEZE = { ring: 0.4, gap: 10, top: 8 };
const gapAt = (s: number) => 20 - s * SQUEEZE.gap;
const topAt = (s: number) => 8 - s * SQUEEZE.top;

/**
 * How a Toolbox breathing exercise fits its screen, worked out before Begin from the screen as the
 * phone lays it out, and kept while it runs and after Stop, so nothing moves when it starts or stops.
 * The exercise is the circle, its words (before Begin: 'Ready', what it is, and what is needed to
 * start; once started: what to do now, the count and how far through), and one bar under them, as
 * tall before Begin as after, with Begin, and then Pause and Stop, in the same row. The words of
 * both moments take the room of the taller (see BreathingWords), so the bar is in one place. At the
 * normal text size it all fits as it always has. At large text, as little as is needed of these,
 * in turn, until it fits on the first screen:
 * - `squeeze`: the circle and the spacing give way (0 is the full size, 1 as small as it gets);
 * - `inRing`: the count is drawn in the middle of the circle, as in SOS, not under the words;
 * - level 1: 'Ready' and what it is wait for Begin, which brings the words in their place;
 * - level 2 (200% text on a short phone): the circle waits for Begin too. The bar is at the bottom
 *   of the screen (`foot`), the title and what is needed to start are above it, and Begin brings
 *   the circle to the top of the screen with the words under it, the title scrolled wholly out of
 *   view (see useStartScroll). Where that is still not enough (phones 600px high or less, at the
 *   largest text), the breath's name is set
 *   smaller (`small`, as SOS does), so what to do now, the count and how far through stay in view,
 *   and the subtitle is not shown (`bare`; still read by a screen reader; the title says which
 *   exercise it is, and what is needed to start says what it is). Where even then what is needed
 *   to start would reach under the bar (the largest text on a phone 300px wide), the exercise opens
 *   scrolled down by whole lines of the title (`lift`), never through them, so it is all above the
 *   bar.
 * Nothing that is needed, before Begin or once started, is under the bar or its fade, down to
 * phones 320px wide and 568px high at 200% text (on smaller ones, at the largest text, the Sigh's
 * 'Sigh 1 of 5' can be: there is not the room for it with the circle and the words).
 * Where the page goes on below the first screen at all (the ACT card under the exercise is longer
 * than the room left; always at level 2), the bar is at the very end of the page, after the ACT
 * card, held at the bottom of the screen (`foot`, see BreathingBar): there at every scroll position,
 * so Begin, and then Pause and Stop, never move however far the page is scrolled, and the scene is
 * at least as tall as the room above the bar once started (`room`), so the ACT card only comes up
 * from under the bar when scrolled to. Where nothing scrolls, the bar is under the words as it always
 * was, and the page ends with the ACT card.
 * `ring`: the circle's room at full size. `countGap`: the space above the count under the words.
 */
interface BreathingFit { squeeze: number; level: 0 | 1 | 2; inRing: boolean; small: boolean; bare: boolean; foot: boolean; room: number; lift: number }
const FIT_START: BreathingFit = { squeeze: 0, level: 0, inRing: false, small: false, bare: false, foot: false, room: 0, lift: 0 };
const sameFit = (a: BreathingFit, b: BreathingFit) =>
  (Object.keys(a) as (keyof BreathingFit)[]).every(k => a[k] === b[k]);
function useBreathingLayout(sceneRef: RefObject<HTMLDivElement>, shown: boolean, measuring: boolean, ring: number, countGap: number) {
  const [fit, setFit] = useState<BreathingFit>(FIT_START);
  const fitRef = useRef(fit);
  // While the exercise is on its page (not its closing screen), the page ends with it and the ACT
  // card, or with its bar where that is held at the end (.breathing-page, index.css): nothing more
  // to scroll to under them. First, so where it is once started (useStartScroll) is worked out on
  // the page as it is; and given back before the closing screen opens.
  useLayoutEffect(() => {
    const scroll = sceneRef.current?.closest<HTMLElement>('.exercise-scroll');
    if (!scroll || !shown) return;
    scroll.classList.add('breathing-page');
    return () => scroll.classList.remove('breathing-page');
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const scene = sceneRef.current;
    const scroll = scene?.closest<HTMLElement>('.exercise-scroll');
    if (!measuring || !scene || !scroll) return;
    const measure = () => {
      const q = (sel: string) => scene.querySelector<HTMLElement>(sel);
      // The bar: under the words, or at the end of the page (`foot`).
      const bar = scroll.querySelector<HTMLElement>('.breathing-controls'), ready = q('.breathing-ready'), running = q('.breathing-running');
      const countProbe = q('.breathing-count-probe'), nameProbe = q('.breathing-name-probe'), smallProbe = q('.breathing-name-probe.is-small');
      if (!bar || !ready || !running || !countProbe || !nameProbe || !smallProbe) return;
      // Heights as laid out, of what is seen and of what waits unseen (measured where it would be).
      const h = (el: Element | null | undefined) => (el ? el.getBoundingClientRect().height : 0);
      const now = fitRef.current;
      const H = scroll.clientHeight;
      // Where the scene starts in the scroll area, under the title, and the subtitle where it is.
      const sub = scroll.querySelector<HTMLElement>('.exercise-subtitle');
      const subH = sub ? sub.scrollHeight : 0;
      const T0 = scene.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop - (now.bare ? 0 : subH);
      const T = (bare: boolean) => T0 + (bare ? 0 : subH);
      const b = getComputedStyle(bar);
      const barH = bar.offsetHeight;
      // The bar's room in the layout (its margins reach over the gap above and the padding below).
      const barFlow = barH + parseFloat(b.marginTop) + parseFloat(b.marginBottom);
      const barBelow = -parseFloat(b.marginBottom);
      // Its fade, which follows the gap above it.
      const fadeOver = parseFloat(getComputedStyle(bar, '::before').height) - gapAt(now.squeeze);
      // What follows the exercise on its page (the ACT card), wherever the bar is.
      const sceneBox = scene.getBoundingClientRect();
      let end = sceneBox.bottom;
      for (let e = scene.nextElementSibling; e && !e.classList.contains('exercise-page-end'); e = e.nextElementSibling) {
        end = e.getBoundingClientRect().bottom + parseFloat(getComputedStyle(e).marginBottom);
      }
      const after = end - sceneBox.bottom;
      const padBottom = parseFloat(getComputedStyle(scene).paddingBottom);
      // Before Begin: what is needed to start, and the rest ('Ready' and what it is).
      const need = h(ready.querySelector('.breathing-need'));
      const rest = [...ready.children].filter(c => !c.classList.contains('breathing-need'));
      const restH = rest.reduce((t, c) => t + h(c), 0);
      // Once started: the breath's name and what to do now, the count under them, and how far
      // through; the name at its own size and set smaller.
      const count = h(countProbe) + countGap;
      const name = (small: boolean) => h(small ? smallProbe : nameProbe);
      const phase = h(running.querySelector('.breathing-phase')) + (now.inRing ? count : 0) - name(now.small);
      const cycle = h(running.querySelector('.breathing-cycle-info'));
      const A = (level: number, s: number) => (level >= 1 ? need : restH + need + rest.length * gapAt(s));
      const B = (s: number, r: boolean, small = false) => phase + name(small) - (r ? count : 0) + gapAt(s) + cycle;
      const stage = (s: number) => ring * (1 - s * SQUEEZE.ring);
      // Levels 0 and 1: the bar's bottom where the layout has it, on the first screen (and so, held
      // at the bottom, clear of the words with its fade).
      const wordsEnd = (level: number, s: number, r: boolean) =>
        T(false) + topAt(s) + stage(s) + gapAt(s) + Math.max(A(level, s), B(s, r)) + gapAt(s);
      const inFlow = (level: number, s: number, r: boolean) => wordsEnd(level, s, r) + barFlow + barBelow <= H + 0.5;
      // The page with the bar under the words and the ACT card after them (the page ends there):
      // where it is taller than the screen, the page scrolls, and the bar is held at its end.
      const scrolls = (level: number, s: number, r: boolean) => wordsEnd(level, s, r) + barFlow + padBottom + after > H - 0.5;
      // Level 2: above the bar and its fade, held at the bottom of the screen: before Begin, what is
      // needed under the title; once started, the circle from its top and the words under it.
      const clear = (s: number) => H - barH - (gapAt(s) + fadeOver) + 0.5;
      // Where what is needed to start would reach under the bar even without the subtitle, the
      // exercise opens scrolled down by as few whole lines of the title as bring it above the bar.
      const over = T(true) + topAt(1) + need - clear(1);
      let lift = 0;
      if (over > 0) {
        const title = scroll.querySelector('.exercise-title');
        const lines = document.createRange();
        if (title) lines.selectNodeContents(title);
        const top = scroll.getBoundingClientRect().top - scroll.scrollTop;
        const ends = title ? [...lines.getClientRects()].map(r => Math.ceil(r.bottom - top)).sort((x, y) => x - y) : [];
        lift = ends.find(e => e >= over) ?? Math.ceil(over);
      }
      const before = (s: number, bare: boolean) => T(bare) - lift + topAt(s) + need <= clear(s);
      const started = (s: number, r: boolean, small: boolean) => stage(s) + gapAt(s) + B(s, r, small) <= clear(s);
      const steps = Array.from({ length: 21 }, (_, i) => i / 20);
      // Where even the last does not fit, it comes closest.
      // At level 2, once started and scrolled to the circle's top, the scene reaches the bottom of the
      // screen (`room`).
      const room2 = (s: number) => Math.ceil(H + topAt(s));
      let next: BreathingFit = { squeeze: 1, level: 2, inRing: true, small: true, bare: !before(1, false), foot: true, room: room2(1), lift };
      search: {
        for (const [level, r] of [[0, false], [0, true], [1, false], [1, true]] as const) {
          const s = steps.find(x => inFlow(level, x, r));
          if (lift === 0 && s !== undefined) {
            // Held at the end of the page: the scene reaches the bottom of the screen.
            const foot = scrolls(level, s, r);
            next = { ...FIT_START, squeeze: s, level, inRing: r, foot, room: foot ? Math.ceil(H - T(false)) : 0 };
            break search;
          }
        }
        for (const [r, small] of [[false, false], [true, false], [false, true], [true, true]] as const) {
          for (const bare of [false, true]) {
            const s = steps.find(x => started(x, r, small) && before(x, bare));
            if (s !== undefined) { next = { squeeze: s, level: 2, inRing: r, small, bare, foot: true, room: room2(s), lift }; break search; }
          }
        }
      }
      if (sameFit(next, now)) return;
      fitRef.current = next;
      setFit(next);
    };
    measure();
    // Again where the screen, or what is on the page, changes size (the text size changed, say): the
    // words, and the title, the subtitle and the ACT card around the exercise (the scene itself can
    // keep its height, `room`, while what is in it grows).
    const resized = new ResizeObserver(measure);
    resized.observe(scroll);
    for (const el of [...scroll.children, scene.querySelector('.breathing-words')]) if (el) resized.observe(el);
    return () => resized.disconnect();
  }, [measuring]); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened scrolled down where it must be (`lift`), and back where that changes (the screen or the
  // text size changed), unless the person has scrolled since.
  const lifted = useRef(0);
  useLayoutEffect(() => {
    const scroll = sceneRef.current?.closest<HTMLElement>('.exercise-scroll');
    if (!scroll || !measuring) return;
    if (Math.abs(scroll.scrollTop - lifted.current) < 1) scroll.scrollTop = fit.lift;
    lifted.current = fit.lift;
  }, [fit.lift]); // eslint-disable-line react-hooks/exhaustive-deps
  // The subtitle, outside the exercise, is not shown where it must not be (`bare`).
  useLayoutEffect(() => {
    const scroll = sceneRef.current?.closest<HTMLElement>('.exercise-scroll');
    if (!scroll || !fit.bare) return;
    scroll.classList.add('breathing-bare');
    return () => scroll.classList.remove('breathing-bare');
  }, [fit.bare]); // eslint-disable-line react-hooks/exhaustive-deps
  return fit;
}

/**
 * Where a Toolbox breathing exercise is on its page once started, and after Stop (see
 * useBreathingLayout). Begin shows it as it is laid out to run, wherever the page had been scrolled
 * to (down to the ACT card, say), or the closing screen ('Go again'): where the circle waits for
 * Begin (level 2), scrolled so the circle's top is at the top of the screen, with the words under
 * it above the bar, and the title and subtitle wholly out of view, never cut through; otherwise as
 * it opens (`lift`), where the circle, the words and the bar are all on the screen. Stop puts it
 * back as it opens, however it was started. The bar does not move: where the page scrolls at all it
 * is held at the bottom of the screen, and elsewhere nothing scrolls. At the end, the closing screen
 * opens at its own top (CompletionScreen).
 */
function useStartScroll(sceneRef: RefObject<HTMLDivElement>, started: boolean, fit: BreathingFit) {
  const was = useRef(false);
  useLayoutEffect(() => {
    const stopped = was.current && !started;
    was.current = started;
    const scene = sceneRef.current;
    const sc = scene?.closest<HTMLElement>('.exercise-scroll');
    const ring = scene?.querySelector<HTMLElement>('.breathing-ring-wrap');
    if (!sc || !ring) return; // ended: the closing screen in its place
    if (started && fit.level >= 2) sc.scrollTop += ring.getBoundingClientRect().top - sc.getBoundingClientRect().top;
    else if (started || stopped) sc.scrollTop = fit.lift;
  }, [started]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * The bar of a Toolbox breathing exercise: Begin, and then Pause and Stop, in the same row (see
 * useBreathingLayout). Under the words where nothing on the page scrolls; where it does (`foot`),
 * at the very end of the page, after the ACT card, held at the bottom of the screen
 * (.breathing-end, index.css), so it is in the same place at every scroll position. Before Begin
 * (`idle`), while the ACT card is wholly under it, it says the page goes on under it, as a screen's
 * main action held over its words does (data-more="under", see useCardUnder).
 */
function BreathingBar({ fit, idle, barRef, children }: { fit: BreathingFit; idle: boolean; barRef: RefObject<HTMLDivElement>; children: React.ReactNode }) {
  const pageEnd = useContext(PageEndContext);
  const under = useCardUnder(barRef, fit.foot && idle && !!pageEnd);
  // Begin turns into Pause and Stop under the finger, and Stop into Begin (and focus goes with them,
  // to the first of them: data-focus-group, lib/layers.ts): a quick second tap there
  // (a double tap, or a tap again because the words had not yet changed) neither pauses nor stops
  // what has just begun, nor begins again what has just stopped (useTapHold).
  const tapHold = useTapHold();
  // The gap above it (and so its fade) as in the scene, wherever it is.
  const bar = (
    <div
      className="breathing-controls"
      ref={barRef}
      data-focus-group
      style={squeezed(fit.squeeze)}
      data-more={under ? 'under' : undefined}
      {...tapHold.hold}
      onClick={e => { if ((e.target as Element).closest('.breathing-start-btn, .breathing-stop')) tapHold.moved(e); }}
    >
      {children}
    </div>
  );
  if (!pageEnd) return bar;
  return (
    <>
      {!fit.foot && bar}
      {fit.foot && createPortal(<div className="breathing-end">{bar}</div>, pageEnd)}
    </>
  );
}

/**
 * Whether the ACT card after a Toolbox breathing exercise is wholly under its bar, held at the bottom
 * of the screen (`on`: where it is held there, before Begin): none of it above the bar's top, as it
 * opens and until it is scrolled to, where nothing on the screen would say there is more to read.
 * Worked out again as the page is scrolled and wherever something on it changes size.
 */
function useCardUnder(barRef: RefObject<HTMLDivElement>, on: boolean) {
  const [under, setUnder] = useState(false);
  useLayoutEffect(() => {
    const bar = barRef.current;
    const scroll = bar?.closest<HTMLElement>('.exercise-scroll');
    const card = scroll?.querySelector<HTMLElement>('.exercise-rationale');
    if (!on || !bar || !scroll || !card) return;
    const look = () => setUnder(card.getBoundingClientRect().top > bar.getBoundingClientRect().top - 0.5);
    look();
    const resized = new ResizeObserver(look);
    resized.observe(scroll);
    for (const el of [...scroll.children, bar]) resized.observe(el);
    scroll.addEventListener('scroll', look, { passive: true });
    return () => {
      resized.disconnect();
      scroll.removeEventListener('scroll', look);
      setUnder(false);
    };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return on && under;
}

/**
 * The words under a Toolbox exercise's circle: before Begin (`ready`) and once started
 * (`running`), one over the other, the other unseen and unread, so they take the room of the taller
 * of the two in both moments, and the bar under them stays in one place (like Steady). What is
 * needed to start ('.breathing-need') is at the bottom of its room, just above Begin. While it is
 * measured (before Begin), an unseen count and breath's name (`names`, at its own size and set
 * smaller) say how tall they are (see useBreathingLayout).
 */
function BreathingWords({ started, ready, running, names }: { started: boolean; ready: (room: boolean) => React.ReactNode; running: (room: boolean) => React.ReactNode; names: string[] }) {
  return (
    <div className="breathing-words">
      {started ? running(false) : ready(false)}
      <div className="breathing-words-room" aria-hidden="true">{started ? ready(true) : running(true)}</div>
      {!started && (
        <>
          <div className="breathing-countdown breathing-count-probe" aria-hidden="true">0</div>
          <div className="breathing-name-probe" aria-hidden="true"><Steady className="breathing-phase-label" shown={names[0]} all={names} /></div>
          <div className="breathing-name-probe is-small" aria-hidden="true"><Steady className="breathing-phase-label" shown={names[0]} all={names} /></div>
        </>
      )}
    </div>
  );
}

// The scene's class and style for a fit (see useBreathingLayout).
const fitClass = (f: BreathingFit, started: boolean) =>
  `breathing-scene${started ? ' is-running' : ''}${f.level >= 1 ? ' breathing-quiet' : ''}${f.level >= 2 ? ' breathing-compact' : ''}${f.small ? ' breathing-small' : ''}`;
const fitStyle = (f: BreathingFit) =>
  f.room > 0 ? { ...squeezed(f.squeeze), '--scene-room': `${f.room}px` } as React.CSSProperties : squeezed(f.squeeze);

/**
 * A count drawn in the middle of a circle whose sizes are fixed (SOS, and the Toolbox exercises at
 * large text on a short screen, see useBreathingLayout): the phone's text size makes the count bigger but
 * not the circle, so once the count's line (one em, at line-height 1) is taller than `room`, it is
 * drawn smaller, just enough to fit (the scale it returns, for a transform, which the text size
 * does not change). In SOS the room is the inside of the circle at its smallest; in the Toolbox,
 * the ring around the circle at rest, as drawn (see ringRoom). Measured on the count as the phone
 * lays it out, so it holds for any font and text size and any screen height. At the normal text
 * size it fits and is left as it is.
 */
function useFitInside(ref: RefObject<HTMLElement>, room: number, on: boolean) {
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    const measure = () => {
      const tall = el.offsetHeight;
      setFit(tall > room ? +(room / tall).toFixed(3) : 1);
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [on, room]); // eslint-disable-line react-hooks/exhaustive-deps
  return fit;
}

// The circle's and ring's zoom for a squeeze (see useBreathingLayout).
const ringZoom = (s: number) => +(1 - s * SQUEEZE.ring).toFixed(3);

/**
 * The room for the count over a Toolbox circle (`rest`: the circle at rest): the ring around it at
 * rest as drawn, at the ring's zoom, 2px clear of its 2px line. The count is outside the zoom (see
 * BreathingVisual), so only this fit makes it smaller, and never below its size at the normal text
 * size (52px): at the smallest zoom (0.6) this is 68px (56px for the Sigh). On the breath out the
 * digit may then cross the circle's edge, within the ring.
 */
const ringRoom = (rest: number, squeeze: number) => (rest + 40) * ringZoom(squeeze) - 4;

const squeezed = (s: number) => s > 0
  ? {
    '--ring-zoom': ringZoom(s),
    '--scene-gap': `${+gapAt(s).toFixed(1)}px`,
    '--scene-top': `${+topAt(s).toFixed(1)}px`,
  } as React.CSSProperties
  : undefined;

// The end of the Toolbox breathing exercises.
function BreathingDone({ onFinish, onAgain }: { onFinish: () => void; onAgain: () => void }) {
  return (
    <CompletionScreen
      actions={<>
        <button className="btn btn-primary" onClick={onFinish}>Finish</button>
        <button className="btn btn-ghost" onClick={onAgain}>Go again</button>
      </>}
    >
      <span className="completion-icon" aria-hidden="true">🌬️</span>
      <div className="completion-title">Nicely done.</div>
      <div className="completion-msg">
        Notice how your body feels now, whatever that is. You can come back to this breath any time.
      </div>
    </CompletionScreen>
  );
}

/**
 * What a screen reader hears as a breathing exercise goes on, where the eye follows the circle and
 * focus stays on Pause (lib/live.ts): each breath as it starts ('Breathe in, 4 seconds'; the Sigh's
 * 'First inhale'), then how far through where that changes ('Cycle 2 of 4', 'Sigh 2 of 3'; on Begin
 * too), 'Paused', and on Resume the breath again ('Hold, 2 seconds left') with how far through.
 * Never the count from second to second. Nothing while SOS is over the exercise (`suspended`); back
 * from it, 'Paused'. Nothing before Begin, and the words are taken away on Stop and at the end.
 * `breath`: which breath it is now (a new one each time one starts), or null before Begin and after
 * Stop; `words`: what to say of it, as it is when said; `round`: how far through, with its words.
 */
function useSpokenBreath(breath: string | null, words: () => string, round: number, roundWords: string, paused: boolean, suspended: boolean) {
  const say = useSay();
  const said = useRef({ round: 0, paused: false });
  useEffect(() => {
    if (suspended) return;
    const was = said.current;
    if (breath === null) {
      said.current = { round: 0, paused: false };
      say('');
    } else if (paused) {
      said.current = { ...was, paused: true };
      say('Paused');
    } else {
      const withRound = round !== was.round || was.paused;
      said.current = { round, paused: false };
      say(withRound ? `${words()}. ${roundWords}` : words());
    }
  }, [breath, round, paused, suspended]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => say(''), []); // eslint-disable-line react-hooks/exhaustive-deps
}

function BreathingEngine({ config, onComplete }: { config: CycleConfig; onComplete: () => void }) {
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [skipHolds, setSkipHolds] = useState(false);
  const [finished, setFinished] = useState(false);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [cycle, setCycle] = useState(1);
  const [count, setCount] = useState(0);

  const hasHolds = config.phases.some(p => p.phase.startsWith('hold'));
  const phases = skipHolds ? config.phases.filter(p => !p.phase.startsWith('hold')) : config.phases;
  const currentPhase = started ? phases[phaseIdx] : { phase: 'ready' as Phase, duration: 0, label: 'Ready' };

  // SOS opened over the exercise: the clock stops, and the person comes back to it paused.
  const suspended = useSuspended();
  useEffect(() => {
    if (suspended && started) setPaused(true);
  }, [suspended]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!started || paused || suspended) return;
    const t = setInterval(() => setCount(c => c - 1), 1000);
    return () => clearInterval(t);
  }, [started, paused, suspended]);

  useEffect(() => {
    if (!started || count > 0) return;
    const next = phaseIdx + 1;
    if (next < phases.length) {
      setPhaseIdx(next);
      setCount(phases[next].duration);
    } else if (cycle < config.cycles) {
      setCycle(cycle + 1);
      setPhaseIdx(0);
      setCount(phases[0].duration);
    } else {
      setStarted(false);
      setFinished(true);
    }
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  function begin() {
    setPhaseIdx(0);
    setCycle(1);
    setCount(phases[0].duration);
    setPaused(false);
    setStarted(true);
  }

  // Each breath with its length ('Hold, 7 seconds'); on Resume, with what is left of it.
  useSpokenBreath(
    started ? `${cycle}-${phaseIdx}` : null,
    () => {
      const p = phases[phaseIdx];
      const left = count > 0 && count < p.duration ? count : p.duration;
      return `${p.label}, ${seconds(left)}${left < p.duration ? ' left' : ''}`;
    },
    cycle,
    `Cycle ${cycle} of ${config.cycles}`,
    paused,
    suspended,
  );

  function stop() {
    setStarted(false);
    setPaused(false);
  }

  const sceneRef = useRef<HTMLDivElement>(null);
  const fit = useBreathingLayout(sceneRef, !finished, !started && !finished, CIRCLE_FULL + 40, 0);
  // Begin and Stop show it as it is laid out, wherever it was scrolled to.
  useStartScroll(sceneRef, started, fit);
  const barRef = useRef<HTMLDivElement>(null);
  useBottomBar(barRef, !finished, fit.foot);
  const holdNote = useId();
  // Where there is no room for the count under the words, it is in the middle of the circle (see
  // useBreathingLayout), inside the ring around it at rest.
  const ringCountRef = useRef<HTMLDivElement>(null);
  const countFit = useFitInside(ringCountRef, ringRoom(CIRCLE_REST, fit.squeeze), started && fit.inRing);

  if (finished) {
    return <BreathingDone onFinish={onComplete} onAgain={() => { setFinished(false); begin(); }} />;
  }

  // Held in place for the whole exercise (the number only hidden between phases).
  const countdown = (inside: boolean) => (
    <div
      ref={inside ? ringCountRef : undefined}
      className={`breathing-countdown${count > 0 ? '' : ' is-hidden'}${inside ? ' breathing-count-halo' : ''}`}
      style={inside ? { '--circle-color': config.color, ...(countFit < 1 ? { '--count-fit': countFit } : {}) } as React.CSSProperties : undefined}
    >
      {Math.max(count, 0)}
    </div>
  );

  // Before Begin: 'Ready', what it is, and the choice to skip the breath-holds with what it is for,
  // just above Begin. (`room`: the unseen copy that holds their room once started.)
  const ready = (room: boolean) => (
    <div className="breathing-ready">
      <div className="breathing-phase">
        <span className="breathing-phase-label">Ready</span>
      </div>
      <div className="breathing-cycle-info">{`${config.cycles} cycles · ${phases.map(p => p.duration).join('-')}`}</div>
      {hasHolds && (
        <div className="hold-option breathing-need">
          <label className="hold-toggle">
            <input
              type="checkbox"
              checked={skipHolds}
              onChange={e => setSkipHolds(e.target.checked)}
              aria-describedby={room ? undefined : holdNote}
              disabled={room}
              tabIndex={room ? -1 : undefined}
            />
            Skip the breath-holds
          </label>
          <p className="caption-text" id={room ? undefined : holdNote}>
            Dizzy or uncomfortable? Just breathe in and out.
          </p>
        </div>
      )}
    </div>
  );
  // Once started: what to do now, with the count under it (in the circle where there is no room),
  // and how far through.
  const running = (room: boolean) => (
    <div className="breathing-running">
      <div className="breathing-phase">
        <Steady
          className="breathing-phase-label"
          shown={room ? phases[0].label : paused ? 'Paused' : currentPhase.label}
          all={['Paused', ...config.phases.map(p => p.label)]}
        />
        {!fit.inRing && (room ? <div className="breathing-countdown">0</div> : countdown(false))}
      </div>
      <div className="breathing-cycle-info">{`Cycle ${room ? 1 : cycle} of ${config.cycles}`}</div>
    </div>
  );

  return (
    <div className={fitClass(fit, started)} ref={sceneRef} style={fitStyle(fit)}>
      <BreathingVisual
        phase={paused ? 'ready' : currentPhase.phase}
        duration={currentPhase.duration}
        color={config.color}
        edge={config.edge}
      >
        {started && fit.inRing && countdown(true)}
      </BreathingVisual>

      <BreathingWords started={started} ready={ready} running={running} names={['Paused', ...config.phases.map(p => p.label)]} />

      {/* Begin, and then Pause and Stop in the same row: one bar, as tall in both, in its place
          under the words, or held at the bottom of the screen wherever the page scrolls. */}
      <BreathingBar fit={fit} idle={!started} barRef={barRef}>
        {started ? (
          <>
            <PauseButton paused={paused} onClick={() => setPaused(p => !p)} />
            <button className="btn btn-ghost breathing-stop" onClick={stop}>Stop</button>
          </>
        ) : (
          <button className="btn btn-primary breathing-start-btn" onClick={begin}>Begin</button>
        )}
      </BreathingBar>
    </div>
  );
}

// ─── Box Breathing (4-4-4-4) ─────────────────────────
export default function BoxBreathing({ onComplete }: ExerciseProps) {
  const config: CycleConfig = {
    label: 'Box Breathing',
    color: '#5B8FA8',
    edge: '#3F6F84',
    cycles: 4,
    phases: [
      { phase: 'inhale',   duration: 4, label: 'Breathe in' },
      { phase: 'hold-in',  duration: 4, label: 'Hold' },
      { phase: 'exhale',   duration: 4, label: 'Breathe out' },
      { phase: 'hold-out', duration: 4, label: 'Hold' },
    ],
  };
  return <BreathingEngine config={config} onComplete={onComplete} />;
}

// ─── 4-7-8 Breathing ──────────────────────────────────
export function Breathing478({ onComplete }: ExerciseProps) {
  const config: CycleConfig = {
    label: '4-7-8 Breathing',
    color: '#7A9EB8',
    edge: '#4A7390',
    cycles: 4,
    phases: [
      { phase: 'inhale',  duration: 4, label: 'Breathe in' },
      { phase: 'hold-in', duration: 7, label: 'Hold' },
      { phase: 'exhale',  duration: 8, label: 'Breathe out slowly' },
    ],
  };
  return <BreathingEngine config={config} onComplete={onComplete} />;
}

// ─── Physiological Sigh ───────────────────────────────
const SIGH_STEPS = [
  { label: 'First inhale', detail: 'Breathe in deeply through your nose — fill your lungs about 80%.', duration: 3 },
  { label: 'Top-up inhale', detail: 'Take a short second inhale through your nose to fully expand your lungs.', duration: 2 },
  { label: 'Long exhale', detail: 'Slowly breathe out through your mouth — take twice as long as the inhale.', duration: 6 },
];
// What the breaths are, said just above Begin before it starts.
const SIGH_READY = 'Two breaths in through your nose, then one long breath out.';
const SIGH_PAUSED = 'Resume when you\'re ready. It starts again from the first inhale.';
// The Sigh's green (Grounding's), for its circle, its ring and the halo of the count over them.
const SIGH_COLOR = '#6B9E7A';
// The circle at rest and breathed out, after the first inhale (about 80%), and full after the top-up,
// so each of the two inhales visibly fills it.
const SIGH_SIZES = [104, 128, 60];
const SIGH_REST = 60;
/** The room the circle and the ring around it take at their largest (128 + 40). */
export const SIGH_BOX = 168;

/**
 * The circle's and the ring's sizes (the ring 40px wider than the circle) for each breath, in a box
 * smaller than SIGH_BOX (SOS at large text on a short phone, see SOSFlow): the circle at rest and
 * breathed out keeps its 60px, so the count in it keeps its size, and how far it swings out, and the
 * ring around it, give way in step. In the full box, the sizes as they are.
 */
export function sighSizes(box = SIGH_BOX) {
  const swing = Math.min(1, Math.max(0, (box - SIGH_REST) / (SIGH_BOX - SIGH_REST)));
  const circle = (size: number) => +(SIGH_REST + (size - SIGH_REST) * swing).toFixed(1);
  return { circle, ring: (size: number) => +(circle(size) + 40 * swing).toFixed(1) };
}

// In SOS (autoStart) it starts at once and moves on by itself when done; in the Toolbox it waits
// for Begin, can be paused, and ends on its own closing screen.
// `guide` (SOS) is said under the circle the whole time, in place of each breath's own words.
// `box` (SOS): the room for the circle, where large text on a short phone needs some of it (see
// sighSizes). `ready` (SOS): that room has been worked out from the screen as laid out; until then
// the circle waits at rest and the first breath does not start.
export function PhysiologicalSigh({ onComplete, autoStart = false, reps = 5, guide, box = SIGH_BOX, ready = true }: ExerciseProps & { autoStart?: boolean; reps?: number; guide?: React.ReactNode; box?: number; ready?: boolean }) {
  const [running, setRunning] = useState(autoStart);
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [step, setStep] = useState(0);
  const [rep, setRep] = useState(1);
  const [count, setCount] = useState(SIGH_STEPS[0].duration);
  const totalReps = reps;

  // SOS opened over the exercise (the Toolbox one): the clock stops, and it is paused on return.
  const suspended = useSuspended();
  useEffect(() => {
    if (suspended && running) setPaused(true);
  }, [suspended]); // eslint-disable-line react-hooks/exhaustive-deps

  // SOS: the circle is drawn at rest, in the room it will keep, before the first breath starts (two
  // frames after its room is settled), so the first inhale grows it from rest to its size in that
  // room, and nothing shrinks it on the way. The clock starts with that breath.
  const [primed, setPrimed] = useState(!autoStart);
  useEffect(() => {
    if (primed || !ready) return;
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setPrimed(true)); });
    return () => cancelAnimationFrame(frame);
  }, [ready, primed]);
  // The room as last drawn. Where it changes after that (the window resized), the circle and the
  // ring take their sizes in the new room at once, with the rest of the screen, not over a breath.
  const [drawnBox, setDrawnBox] = useState(box);
  const reroomed = box !== drawnBox;
  const circleRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!reroomed) return;
    void circleRef.current?.offsetWidth; // laid out in the new room, untransitioned, first
    setDrawnBox(box);
  }, [reroomed, box]);

  useEffect(() => {
    if (!running || paused || suspended || !primed) return;
    const t = setInterval(() => setCount(c => c - 1), 1000);
    return () => clearInterval(t);
  }, [running, paused, suspended, primed]);

  useEffect(() => {
    if (!running || count > 0) return;
    if (step + 1 < SIGH_STEPS.length) {
      setStep(step + 1);
      setCount(SIGH_STEPS[step + 1].duration);
    } else if (rep < totalReps) {
      setRep(rep + 1);
      setStep(0);
      setCount(SIGH_STEPS[0].duration);
    } else {
      setRunning(false);
      if (autoStart) onComplete();
      else setFinished(true);
    }
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  function begin() {
    setStep(0);
    setRep(1);
    setCount(SIGH_STEPS[0].duration);
    setPaused(false);
    setRunning(true);
  }

  // A pause starts the sigh again from its first inhale: the two inhales belong together.
  function togglePause() {
    if (paused) { setStep(0); setCount(SIGH_STEPS[0].duration); }
    setPaused(p => !p);
  }

  // Each breath's name as it starts (in SOS, from the first breath, once its room is settled), and
  // which sigh it is where that changes (see useSpokenBreath).
  useSpokenBreath(
    running && primed ? `${rep}-${step}` : null,
    () => SIGH_STEPS[step].label,
    rep,
    `Sigh ${rep} of ${totalReps}`,
    paused,
    suspended,
  );

  // SOS: where the step was scrolled to, the circle is brought back into view.
  const sosStageRef = useStepStart<HTMLDivElement>(running);
  const sceneRef = useRef<HTMLDivElement>(null);
  // The Toolbox: how it fits the screen (see useBreathingLayout), and where it is once started and
  // after Stop (useStartScroll). SOS has its own layout.
  const layout = useBreathingLayout(sceneRef, !autoStart && !finished, !autoStart && !running && !finished, SIGH_BOX, 8);
  useStartScroll(sceneRef, running && !autoStart, layout);
  const barRef = useRef<HTMLDivElement>(null);
  useBottomBar(barRef, !autoStart && !finished, layout.foot);
  // SOS, and the Toolbox where there is no room for it under the words: the count is in the middle
  // of the circle. In SOS inside its 2px edge when it is smallest; in the Toolbox inside the ring
  // around it at rest.
  const countInRing = running && (autoStart || layout.inRing);
  const ringCountRef = useRef<HTMLDivElement>(null);
  const countFit = useFitInside(ringCountRef, autoStart ? SIGH_REST - 4 : ringRoom(SIGH_REST, layout.squeeze), countInRing);

  if (finished) {
    return <BreathingDone onFinish={onComplete} onAgain={() => { setFinished(false); begin(); }} />;
  }

  const moving = running && !paused && primed;
  const current = SIGH_STEPS[step];
  const size = moving ? SIGH_SIZES[step] : SIGH_REST;
  const fit = sighSizes(box);
  const ease = `${moving ? current.duration : 0.8}s ease-in-out`;
  const transition = !primed || reroomed ? 'none' : `width ${ease}, height ${ease}`;
  const label = !running ? 'Ready' : paused ? 'Paused' : current.label;
  const detail = !running ? SIGH_READY : paused ? SIGH_PAUSED : current.detail;
  const countdown = <div className={`breathing-countdown${moving && count > 0 ? '' : ' is-hidden'}`}>{Math.max(count, 0)}</div>;

  const stage = (
    <div className="breathing-stage" ref={autoStart ? sosStageRef : undefined}>
      <div className="breathing-ring-wrap sigh-ring-wrap" style={box < SIGH_BOX ? { width: box, height: box } : undefined}>
        <div
          className="breathing-ring"
          style={{
            width: fit.ring(size),
            height: fit.ring(size),
            color: SIGH_COLOR,
            transition,
          }}
        />
        <div
          ref={circleRef}
          className="breathing-circle"
          style={{
            width: fit.circle(size),
            height: fit.circle(size),
            backgroundColor: SIGH_COLOR + '59', // a soft fill (35%) inside a solid edge (3.98:1 on the page)
            boxShadow: 'inset 0 0 0 2px #4E7F5C',
            transition,
          }}
        />
      </div>
      {/* The count in the middle of the circle (outside the ring's zoom): in SOS, so nothing under
          it moves when it comes and goes, and in the Toolbox where there is no room for it under
          the words. */}
      {countInRing && (
        <div
          ref={ringCountRef}
          className={`breathing-countdown${moving && count > 0 ? '' : ' is-hidden'}${autoStart ? '' : ' breathing-count-halo'}`}
          style={{ ...(autoStart ? {} : { '--circle-color': SIGH_COLOR }), ...(countFit < 1 ? { '--count-fit': countFit } : {}) } as React.CSSProperties}
        >
          {Math.max(count, 0)}
        </div>
      )}
    </div>
  );

  if (autoStart) {
    // SOS: its own layout, the words under the circle the same the whole time, and the breath's name
    // as tall as the longest of the three, so nothing under it moves when one wraps. It moves on by
    // itself.
    return (
      <div className="breathing-scene">
        {stage}
        <div className="breathing-phase">
          <Steady className="breathing-phase-label" shown={label} all={SIGH_STEPS.map(s => s.label)} />
          <div className="breathing-phase-detail">{guide ?? detail}</div>
        </div>
        <div className="breathing-cycle-info">
          {running ? `Sigh ${rep} of ${totalReps}` : `${totalReps} sighs · about ${totalReps * 11} seconds`}
        </div>
      </div>
    );
  }

  // The Toolbox. Before Begin: 'Ready', how long it is, and what the breaths are, just above Begin.
  const readyWords = () => (
    <div className="breathing-ready">
      <div className="breathing-phase">
        <span className="breathing-phase-label">Ready</span>
      </div>
      <div className="breathing-cycle-info">{`${totalReps} sighs · about ${totalReps * 11} seconds`}</div>
      <p className="breathing-ready-words breathing-need">{SIGH_READY}</p>
    </div>
  );
  // Once started: each breath's name and words (each as tall as the longest of them, so nothing
  // under them moves), the count under them (in the circle where there is no room), and how far
  // through.
  const runningWords = (room: boolean) => (
    <div className="breathing-running">
      <div className="breathing-phase">
        <Steady className="breathing-phase-label" shown={room ? SIGH_STEPS[0].label : label} all={['Paused', ...SIGH_STEPS.map(s => s.label)]} />
        <Steady className="breathing-phase-detail" shown={room ? SIGH_STEPS[0].detail : detail} all={[SIGH_PAUSED, ...SIGH_STEPS.map(s => s.detail)]} />
        {!layout.inRing && (room ? <div className="breathing-countdown">0</div> : countdown)}
      </div>
      <div className="breathing-cycle-info">{`Sigh ${room ? 1 : rep} of ${totalReps}`}</div>
    </div>
  );

  return (
    <div className={fitClass(layout, running)} ref={sceneRef} style={fitStyle(layout)}>
      {stage}
      <BreathingWords started={running} ready={readyWords} running={runningWords} names={['Paused', ...SIGH_STEPS.map(s => s.label)]} />
      {/* Begin, and then Pause and Stop in the same row: one bar, as tall in both, in its place
          under the words, or held at the bottom of the screen wherever the page scrolls. */}
      <BreathingBar fit={layout} idle={!running} barRef={barRef}>
        {running ? (
          <>
            <PauseButton paused={paused} onClick={togglePause} />
            <button className="btn btn-ghost breathing-stop" onClick={() => { setRunning(false); setPaused(false); }}>Stop</button>
          </>
        ) : (
          <button className="btn btn-primary breathing-start-btn" onClick={begin}>Begin</button>
        )}
      </BreathingBar>
    </div>
  );
}
