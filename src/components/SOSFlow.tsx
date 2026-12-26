import { MouseEvent, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PhysiologicalSigh, SIGH_BOX } from './exercises/BreathingExercise';
import { Settings } from '../types';
import CrisisLines, { PhoneIcon, SupportLink } from './CrisisLines';
import { readDial, showDial, telHref } from '../lib/phone';
import { NO_TAP, SECOND_TAP_MS, STEP_AGAIN_MS, secondTap, tapAt, tapTime } from '../lib/taps';
import { SayContext, useLiveNode } from '../lib/live';

type Step = 'breathe' | 'ground' | 'accept' | 'after' | 'support' | 'calmer';

// How long the place where 'I'm still really struggling' was tapped takes no second tap on 'Get help'
// (where Call 988, Text 988 or the trusted contact comes): it would take the person out of the app,
// to the dialler or to messages, unasked. Up to about 650ms apart, as the check-in's last answer.
const STRUGGLE_AGAIN_MS = SECOND_TAP_MS + 70;

const GROUND_PROMPTS = [
  { n: 5, text: 'Look around. Silently name 5 things you can see.' },
  { n: 4, text: 'Notice 4 things you can feel — your feet, your clothes, the chair.' },
  { n: 3, text: 'Listen for 3 sounds, near or far.' },
  { n: 2, text: 'Find 2 things you can smell, or recall a smell you like.' },
  { n: 1, text: 'Notice 1 taste in your mouth.' },
];

const ACCEPT_LINES = [
  'Name it gently: "This is a wave of anxiety."',
  'It is uncomfortable, and like every wave before it, it will pass.',
  'You don\'t have to push it away. Let it rise and fall, like a wave.',
  'Feel your feet on the floor. You are still here, and so is the ground.',
];

// The least room the breathing circle is given on a short phone at large text (see sighSizes): its
// swing narrows to about a third of the full one, and it keeps its size at rest. And the room it keeps
// before the heading and the breath's name are set smaller instead (its swing about three quarters).
const BOX_LEAST = 100;
const BOX_EASY = 140;

// How much smaller the breathing step's words are set (see useBreatheRoom): 0 as they are; 1 the
// heading and the breath's name (.sos-tight); 2 the heading more (.sos-tighter); 3 the heading more
// again (.sos-tightest), one line on a 320-wide phone at 200%. Each with the ones before it.
type Tight = 0 | 1 | 2 | 3;
const TIGHTS: Tight[] = [0, 1, 2, 3];
const TIGHT_CLASSES = ['sos-tight', 'sos-tighter', 'sos-tightest'];
const tightClass = (tight: Tight) => TIGHT_CLASSES.slice(0, tight).map(c => ` ${c}`).join('');
// Room under the breathing step's heading for the ring at its largest (see useBreatheRoom).
const HEAD_ROOM = 'sos-head-room';

/**
 * The breathing step at large text on a short phone, where not everything fits above 911 and 'Skip
 * breathing' (pinned to the bottom of the screen) and their fade: room is made, only as much as
 * needed, so that what the sigh is (the guide's first sentence, .sos-howto) is on the first screen,
 * or where even that is not enough, the breath's name (as tall as the longest of the three). The
 * circle's room gives way first (to no less than BOX_EASY); beyond that, the heading and the breath's
 * name are set smaller (.sos-tight), and the circle gives way again as needed (to no less than
 * BOX_LEAST); beyond that (a 570-620px-high phone at 175-200%), the heading is set smaller again
 * (.sos-tighter), and the circle gives way as needed, to no less than BOX_LEAST; and only where that
 * is still not enough (a 320- or 340-wide phone 560-590px high at 185-200%, where Android's serif
 * keeps that heading on two lines), the heading is set smaller once more (.sos-tightest), on one
 * line. Only where even that leaves no room for what the sigh is does the breath's name have the
 * room instead, the words as large as that allows.
 *
 * Under the heading's letters, room for the ring at its largest (.sos-head-room: 0.1em more under its
 * close-set lines) only where the ring, as big as the room it would have, would otherwise come within
 * that of their ink, decided for each size of the heading; elsewhere everything under the heading is
 * where it was without it. And where only that room would put 'Sigh 1 of 3', the last line, more
 * than half way down the bar's fade (so that it could not be read, and the 'more below' line came),
 * the circle's room gives that back, a few px, as far as its least.
 *
 * Measured as the phone lays it out, each way, so it holds for any font, text size and screen; worked
 * out before anything is drawn (`settled` then) and kept from breath to breath, so nothing moves: the
 * first breath waits for it (see PhysiologicalSigh's `ready`). At the normal text size it all fits as
 * it is.
 */
function useBreatheRoom(scrollRef: RefObject<HTMLDivElement>, on: boolean) {
  const [room, setRoom] = useState<{ box: number; tight: Tight; headRoom: boolean; settled: boolean }>({ box: SIGH_BOX, tight: 0, headRoom: false, settled: false });
  const roomRef = useRef(room);
  useLayoutEffect(() => {
    const sc = scrollRef.current;
    if (!on || !sc) return;
    const keep = (next: typeof room) => {
      const now = roomRef.current;
      if (next.box === now.box && next.tight === now.tight && next.headRoom === now.headRoom && next.settled === now.settled) return;
      roomRef.current = next;
      setRoom(next);
    };
    const measure = () => {
      const q = (sel: string) => sc.querySelector<HTMLElement>(sel);
      const bar = q('.sos-skip-bar'), ring = q('.breathing-ring-wrap'), name = q('.breathing-phase-label-box');
      if (!bar || !ring || !name) { keep({ ...roomRef.current, settled: true }); return; }
      const howto = q('.sos-howto'), heading = q('.sos-breathe-heading'), count = q('.breathing-cycle-info');
      const set = (tight: Tight, headRoom: boolean) => {
        TIGHT_CLASSES.forEach((c, i) => sc.classList.toggle(c, i < tight));
        sc.classList.toggle(HEAD_ROOM, headRoom);
      };
      // How far below the clear part of the first screen (above the bar where it is pinned to the
      // bottom, and above its fade) what the sigh is (its words, not the space under their last line)
      // and the breath's name would end with the circle in its full room, and how far past the middle
      // of the fade the baseline of 'Sigh 1 of 3' would be: with the heading and the name at their
      // size, or smaller; and each of those without room under the heading's letters and with it. And
      // whether the ring at its largest in a room of a given size would be clear of the heading's
      // letters by 0.1em without that room. Laid out each way in turn, and put back, before anything
      // is drawn.
      const place = () => {
        const fade = parseFloat(getComputedStyle(bar, '::before').height) || 0;
        const clear = sc.clientHeight - bar.offsetHeight - fade;
        const top = sc.getBoundingClientRect().top - sc.scrollTop;
        const full = SIGH_BOX - ring.offsetHeight;
        const below = (r: DOMRect) => r.bottom - top + full - clear;
        const words = document.createRange();
        if (howto) words.selectNodeContents(howto);
        return {
          how: howto ? below(words.getBoundingClientRect()) : Infinity,
          name: below(name.getBoundingClientRect()),
          sighs: count ? lastBaseline(count) - top + full - (clear + fade / 2) : -Infinity,
        };
      };
      const over = (tight: Tight) => {
        set(tight, false);
        const w = ring.getBoundingClientRect();
        const ink = heading ? inkOf(heading) : [];
        const em = heading ? parseFloat(getComputedStyle(heading).fontSize) : 0;
        const plain = place();
        set(tight, true);
        const roomy = place();
        return { plain, roomy, clearAt: (box: number) => ringClear(ink, w.left + w.width / 2, w.top + box / 2, box / 2) >= 0.1 * em };
      };
      const was = TIGHT_CLASSES.filter(c => sc.classList.contains(c)).length as Tight;
      const wasRoom = sc.classList.contains(HEAD_ROOM);
      const at = TIGHTS.map(over);
      set(was, wasRoom);
      // The circle's room that leaves room for this, or 0 where it cannot give that much.
      const boxFor = (need: number) => need <= SIGH_BOX - BOX_LEAST ? Math.floor(SIGH_BOX - Math.max(0, need)) : 0;
      // With the words at this size, the room that leaves room for what is needed, no less than the
      // least: as it is where the ring at its largest there is clear of the heading's letters, or
      // else with room under them.
      type Pick = { box: number; tight: Tight; headRoom: boolean; least: number };
      const pick = (need: 'how' | 'name', tight: Tight, least: number): Pick | null => {
        const box = boxFor(at[tight].plain[need]);
        if (box >= least && at[tight].clearAt(box)) return { box, tight, headRoom: false, least };
        const roomy = boxFor(at[tight].roomy[need]);
        return roomy >= least ? { box: roomy, tight, headRoom: true, least } : null;
      };
      const tries: ['how' | 'name', Tight, number][] = [
        ['how', 0, BOX_EASY], ['how', 1, BOX_LEAST], ['how', 2, BOX_LEAST], ['how', 3, BOX_LEAST],
        ['name', 0, BOX_EASY], ['name', 1, BOX_LEAST], ['name', 2, BOX_LEAST], ['name', 3, BOX_LEAST],
      ];
      let chosen: Pick | null = null;
      for (const [need, tight, least] of tries) if ((chosen = pick(need, tight, least))) break;
      const { box, tight, headRoom, least } = chosen ?? { box: BOX_LEAST, tight: 3 as Tight, headRoom: !at[3].clearAt(BOX_LEAST), least: BOX_LEAST };
      // 'Sigh 1 of 3' with the circle in that room: where the room under the heading is all that puts
      // it past the middle of the fade, the circle's room gives that back (and half a px more).
      const past = (m: { sighs: number }) => m.sighs - (SIGH_BOX - box);
      const now = past(at[tight].roomy), less = box - Math.ceil(now + 0.5);
      const back = headRoom && now > 0.5 && past(at[tight].plain) <= 0.5 && less >= least;
      keep({ box: back ? less : box, tight, headRoom, settled: true });
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(sc);
    for (const el of sc.children) resized.observe(el);
    return () => resized.disconnect();
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return room;
}

// The font's descent under the baseline, for each font in use (from a canvas, which lays text out
// in the same font), so a line's baseline can be found from its box.
let probe: CanvasRenderingContext2D | null | undefined;
const fontOf = (cs: CSSStyleDeclaration) => `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
function canvasIn(font: string) {
  if (probe === undefined) probe = document.createElement('canvas').getContext('2d');
  if (probe) probe.font = font;
  return probe;
}
const descents = new Map<string, number>();
document.fonts?.addEventListener?.('loadingdone', () => descents.clear());
function descent(cs: CSSStyleDeclaration) {
  const font = fontOf(cs);
  let d = descents.get(font);
  if (d === undefined) {
    const m = canvasIn(font)?.measureText('x');
    d = m && Number.isFinite(m.fontBoundingBoxDescent) ? m.fontBoundingBoxDescent : 0.25 * parseFloat(cs.fontSize);
    descents.set(font, d);
  }
  return d;
}

// The baseline of an element's last line of words.
function lastBaseline(el: HTMLElement) {
  const words = document.createRange();
  words.selectNodeContents(el);
  const bottom = Math.max(...[...words.getClientRects()].filter(l => l.width > 0).map(l => l.bottom));
  return bottom - descent(getComputedStyle(el));
}

/** The ink of each of an element's letters, from the font's own outline sizes, on its line as laid
 * out; none where the font's sizes cannot be had (see ringClear). */
type Ink = { l: number; r: number; t: number; b: number };
function inkOf(el: HTMLElement): Ink[] | null {
  const out: Ink[] = [];
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t: Node | null; (t = texts.nextNode());) {
    const s = t.textContent ?? '';
    const ctx = t.parentElement && canvasIn(fontOf(getComputedStyle(t.parentElement)));
    if (!ctx) return null;
    for (let i = 0; i < s.length; i++) {
      if (/\s/.test(s[i])) continue;
      const m = ctx.measureText(s[i]);
      if (![m.fontBoundingBoxDescent, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent].every(Number.isFinite)) return null;
      const letter = document.createRange();
      letter.setStart(t, i);
      letter.setEnd(t, i + 1);
      for (const l of letter.getClientRects()) {
        if (!l.width) continue;
        const base = l.bottom - m.fontBoundingBoxDescent;
        out.push({ l: l.left - m.actualBoundingBoxLeft, r: l.left + m.actualBoundingBoxRight, t: base - m.actualBoundingBoxAscent, b: base + m.actualBoundingBoxDescent });
      }
    }
  }
  return out;
}

/** How far a circle (the breathing ring at its largest) is from the nearest of these letters' ink
 * (below 0: over it); -Infinity where their ink is not known, so the heading has the room. */
function ringClear(ink: Ink[] | null, cx: number, cy: number, r: number) {
  if (!ink) return -Infinity;
  let clear = Infinity;
  for (const g of ink) clear = Math.min(clear, Math.hypot(Math.max(g.l, Math.min(cx, g.r)) - cx, Math.max(g.t, Math.min(cy, g.b)) - cy) - r);
  return clear;
}

/**
 * Whether some of a step's words cannot be read for its pinned bar: a line before the bar standing
 * under it, or more than half way down into its fade (its letters' foot, the baseline, past the
 * fade's middle, where the page colour over it is the stronger), or a line after the bar below the
 * screen. Lines, not boxes: the padding or line spacing of a box that reaches under the bar, or the
 * tail of a 'g' at the fade's foot, is not something to read. Words not shown (the room kept for the
 * longest of several) do not count. A step with no bar ('Get help', 'How are you now?'): a line below
 * the screen, under the 988 footer (and see useMoreBelow).
 */
function unread(sc: HTMLElement, bar: HTMLElement | null) {
  const b = bar?.getBoundingClientRect();
  const fade = bar ? parseFloat(getComputedStyle(bar, '::before').height) || 0 : 0;
  const end = sc.getBoundingClientRect().bottom;
  const texts = document.createTreeWalker(sc, NodeFilter.SHOW_TEXT);
  for (let t: Node | null; (t = texts.nextNode());) {
    const el = t.parentElement;
    if (!el || bar?.contains(el) || !t.textContent?.trim()) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible') continue;
    const before = !!bar && !!(el.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING);
    const edge = before && b ? b.top - fade / 2 : end;
    const words = document.createRange();
    words.selectNodeContents(t);
    const down = descent(cs);
    for (const line of words.getClientRects()) {
      if (line.width > 0 && line.bottom - down > edge + 0.5) return true;
    }
  }
  return false;
}

/**
 * Whether a step goes on under its pinned bar (or below the screen, under it) in words that cannot be
 * read there (see unread), kept up to date as it scrolls, as anything in it changes size and as its
 * lines come in: the bar then has a line along its top ('bar'), so a screen that goes on does not
 * look complete where the words happen to be cut between two lines (the fade then has nothing to
 * fade). A step with no bar, whose list (Get help's ways to reach someone, or the answers to 'How are
 * you now?') can end between two cards with more below, the same along the top of the 988 footer
 * ('footer'), while a line of it cannot be read there or a card or button of it is not whole above the
 * footer, as for the check-in's answers (MainAction's MoreBelow). At the end of the scroll, or where
 * every line can be read (and, with no bar, every card and button is whole), no line ('').
 */
function useMoreBelow(scrollRef: RefObject<HTMLDivElement>, key: string) {
  const [more, setMore] = useState<'' | 'bar' | 'footer'>('');
  useLayoutEffect(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    const check = () => {
      const bar = sc.querySelector<HTMLElement>('.sos-main-bar');
      if (bar) { setMore(unread(sc, bar) ? 'bar' : ''); return; }
      const end = sc.getBoundingClientRect().bottom;
      const atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1;
      const cut = Array.from(sc.querySelectorAll('a, button')).some(b => {
        const r = b.getBoundingClientRect();
        return r.height > 0 && r.bottom > end + 1 && getComputedStyle(b).visibility === 'visible';
      });
      setMore(!atEnd && (cut || unread(sc, null)) ? 'footer' : '');
    };
    check();
    // Border boxes: a change of padding alone (the breathing step's .sos-head-room as the window
    // changes size) moves what is under it without changing any content box.
    const resized = new ResizeObserver(check);
    resized.observe(sc, { box: 'border-box' });
    for (const el of sc.children) resized.observe(el, { box: 'border-box' });
    sc.addEventListener('scroll', check, { passive: true });
    sc.addEventListener('animationend', check);
    return () => {
      resized.disconnect();
      sc.removeEventListener('scroll', check);
      sc.removeEventListener('animationend', check);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return more;
}

interface Props {
  settings: Settings;
  /** 'Close SOS' or 'Done' (with the tap that closed it: App holds a quick second tap after it). */
  onClose: (tap?: { timeStamp: number }) => void;
  /** The person reached 'You rode the wave': counts as a practice, once per visit. */
  onComplete: () => void;
}

export default function SOSFlow({ settings, onClose, onComplete }: Props) {
  const [step, setStep] = useState<Step>('breathe');
  const [groundIdx, setGroundIdx] = useState(0);
  // The trusted contact's number: null when there is none, not ok when it is not one number.
  const contact = readDial(settings.contactPhone);
  const counted = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const openedAt = useRef(performance.now());

  // A tap that moves SOS on (a step, or a grounding prompt) brings the next one's buttons and links
  // under the finger: a quick second tap, as in a panic, or made because the new words had not yet
  // faded in and nothing seemed to change, would go on two steps (Next past a prompt unread; at large
  // text on a short phone 'Skip breathing' onto 'Skip grounding', Continue onto 'I'm still really
  // struggling'), or, after 'I'm still really struggling', open the dialler or messages. So within
  // NEAR_PX of where the finger's tap that moved on was made, the new step takes no tap until
  // STEP_AGAIN_MS after it (STRUGGLE_AGAIN_MS on 'Get help'). Every other tap is taken at once;
  // 'Close SOS', 'Call 988' below and the breathing step's 'Call 911' always are (only the step's own
  // scroll area holds a tap, and never on that 911). A keyboard's or a screen reader's click is
  // never held.
  const moved = useRef({ at: NO_TAP, hold: 0 });
  const moveOn = (e: MouseEvent, hold = STEP_AGAIN_MS) => { moved.current = { at: tapAt(e), hold }; };
  const holdSecondTap = (e: MouseEvent) => {
    const { at, hold } = moved.current;
    if (!secondTap(e, at, hold) || (e.target as Element).closest('.sos-911')) return;
    e.preventDefault();
    e.stopPropagation();
  };

  // Each step (and each grounding prompt) starts at its top, not where the last one was scrolled to.
  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [step, groundIdx]);
  const room = useBreatheRoom(scrollRef, step === 'breathe');
  const more = useMoreBelow(scrollRef, `${step}-${groundIdx}`);

  // What SOS says to a screen reader where focus stays put (lib/live.ts): each breath's name (the
  // breathing step, PhysiologicalSigh), and after each Next in the grounding, the prompt that came
  // (focus stays on Next). Not the first prompt: focus goes to it, and it is read there. A new step
  // takes away what was said, as focus goes to its heading.
  const [liveNode, say] = useLiveNode();
  useEffect(() => {
    say(step === 'ground' && groundIdx > 0 ? GROUND_PROMPTS[groundIdx].text : '');
  }, [step, groundIdx]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (step === 'calmer' && !counted.current) {
      counted.current = true;
      onComplete();
    }
  }, [step, onComplete]);

  function restart() {
    setGroundIdx(0);
    setStep('breathe');
  }

  // Skipping is a step forward, so it sits under the step's own content as a quiet text button,
  // away from 'Get help'.
  const skip = (label: string, to: Step) => (
    <button className="btn btn-ghost w-full sos-skip" onClick={e => { moveOn(e); setStep(to); }}>{label}</button>
  );

  // A step's own main button (Next, Continue, Done) follows its words. Where the words are longer than
  // the screen (large text), it stays in view at the bottom of the step, just above 'Call 988', and
  // the words scroll under it: neither the footer nor the text can push it out of sight.
  const mainBar = (label: string, go: (tap: { timeStamp: number }) => void) => (
    <div className="sos-main-bar">
      <button className="btn btn-primary w-full" onClick={e => { moveOn(e); go(e); }}>{label}</button>
    </div>
  );

  // A modal layer (lib/layers.ts): as it opens, and as each step comes, focus is on the step's heading
  // (`heading`), which a screen reader then reads.
  const heading = { 'data-layer-title': '', 'data-step-heading': '' };
  return (
    <div className="exercise-overlay sos-overlay" role="dialog" aria-modal="true" aria-labelledby="sos-label" data-layer="sos">
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          <button className="back-btn" onClick={onClose} aria-label="Close SOS">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
          <span className="exercise-cat-label sos-label" id="sos-label">SOS</span>
          {/* On 'Get help' itself the button is not needed, but its room is kept (unseen, not read
              out, not reached by Tab), so the bar keeps its height at any text size and 'Close SOS'
              stays in one place on every step. It is where the SOS pill was: a second tap on the
              pill, just after the first, does not skip the breathing (SECOND_TAP_MS). */}
          {step !== 'support' ? (
            <button className="btn sos-help-btn" onClick={e => { if (tapTime(e) - openedAt.current >= SECOND_TAP_MS) setStep('support'); }}>Get help</button>
          ) : (
            <button className="btn sos-help-btn" style={{ visibility: 'hidden' }} aria-hidden="true" tabIndex={-1} disabled>Get help</button>
          )}
        </div>

        <div className={`exercise-scroll${more === 'bar' ? ' sos-more' : ''}${step === 'breathe' ? tightClass(room.tight) + (room.headRoom ? ` ${HEAD_ROOM}` : '') : ''}`} ref={scrollRef} onClickCapture={holdSecondTap}>
          {step === 'breathe' && (
            <>
              <div className="sos-heading sos-breathe-heading" {...heading}>This feeling will pass.</div>
              {/* The circle comes first, so it is on the first screen even with large text. What to do
                  stays the same under it the whole time (the count is inside the circle, the breath's
                  name keeps the room of the longest), so nothing under it ever moves. What the sigh is
                  comes first in the guide, short enough to be on the first screen at large text with
                  the breath's name (see useBreatheRoom). */}
              <SayContext.Provider value={say}>
                <PhysiologicalSigh
                  onComplete={() => setStep('ground')}
                  autoStart
                  reps={3}
                  box={room.box}
                  ready={room.settled}
                  guide={<><span className="sos-howto">Two breaths in, one long breath out.</span> In through your nose, with the circle.</>}
                />
              </SayContext.Provider>
              {/* When to call 911 instead (what breathing cannot help), and the way on from breathing,
                  stay in view together like a step's main button, above 'Call 988', at any text size:
                  whatever the screen has no room for scrolls under them. */}
              <div className="sos-main-bar sos-skip-bar">
                <a className="sos-911" href="tel:911"><span>Chest pain, trouble breathing, or not safe? <span className="sos-911-call">Call 911</span></span></a>
                {skip('Skip breathing', 'ground')}
              </div>
            </>
          )}

          {step === 'ground' && (
            <div className="sos-center">
              <div className="sos-step-num">{GROUND_PROMPTS[groundIdx].n}</div>
              {/* Every prompt takes the room of the longest, so Next stays in one place from 5 to 1. */}
              <div className="sos-prompts">
                {GROUND_PROMPTS.map(p => <div key={`room-${p.n}`} className="meditation-text sos-prompt-room" aria-hidden="true">{p.text}</div>)}
                <div key={`now-${groundIdx}`} className="meditation-text" {...heading}>{GROUND_PROMPTS[groundIdx].text}</div>
              </div>
              {mainBar('Next', () => {
                if (groundIdx < GROUND_PROMPTS.length - 1) setGroundIdx(i => i + 1);
                else setStep('accept');
              })}
              {skip('Skip grounding', 'accept')}
            </div>
          )}

          {step === 'accept' && (
            <div>
              <div className="sos-heading" {...heading}>Make room for it</div>
              <div className="sos-lines">
                {ACCEPT_LINES.map(line => <p key={line} className="sos-line">{line}</p>)}
              </div>
              {mainBar('Continue', () => setStep('after'))}
            </div>
          )}

          {step === 'after' && (
            <div className="sos-center">
              <div className="sos-heading" {...heading}>How are you now?</div>
              <div className="options-stack w-full mt-6 sos-options">
                <button className="option-btn" onClick={e => { moveOn(e); setStep('calmer'); }}>
                  <span className="option-emoji" aria-hidden="true">🌿</span>
                  <span className="option-text">A little calmer</span>
                </button>
                <button className="option-btn" onClick={e => { moveOn(e); restart(); }}>
                  <span className="option-emoji" aria-hidden="true">🔁</span>
                  <span className="option-text">About the same — go again</span>
                </button>
                <button className="option-btn" onClick={e => { moveOn(e, STRUGGLE_AGAIN_MS); setStep('support'); }}>
                  <span className="option-emoji" aria-hidden="true">🤝</span>
                  <span className="option-text">I'm still really struggling</span>
                </button>
              </div>
            </div>
          )}

          {step === 'calmer' && (
            <div className="completion-screen sos-done">
              <span className="completion-icon" aria-hidden="true">🌊</span>
              <div className="completion-title" {...heading}>You rode the wave.</div>
              <div className="completion-msg">
                You didn't have to make the anxiety disappear — you made room for it, and it moved. That's a skill, and you just practiced it.
              </div>
              {mainBar('Done', onClose)}
            </div>
          )}

          {step === 'support' && (
            <div>
              <div className="sos-heading" {...heading}>You don't have to do this alone</div>
              <p className="sos-sub sos-support-sub">Reaching out is a strong, values-based step.</p>
              {contact?.ok && (
                <div className="support-list">
                  <SupportLink
                    href={telHref(settings.contactPhone)}
                    title={`Call ${settings.contactName.trim() || 'my trusted contact'}`}
                    detail={showDial(settings.contactPhone)}
                  />
                </div>
              )}
              <div className="mt-4"><CrisisLines /></div>
              {!contact && (
                <p className="caption-text mt-4">Tip: add a trusted contact in Settings so they're one tap away here.</p>
              )}
              {contact && !contact.ok && (
                <p className="caption-text mt-4">Your trusted contact's number can't be called from here yet. Fix it in Settings.</p>
              )}
              <button className="btn btn-secondary w-full mt-6" onClick={e => { moveOn(e); restart(); }}>Breathe again</button>
            </div>
          )}
        </div>

        {/* Outside the scrolling area, on every step including 'Get help', so a person can always reach
            someone in one tap. One line at any text size ('Call 988' alone when the rest would wrap), so
            it takes as little as it can from the step above it. */}
        <div className={`sos-footer${more === 'footer' ? ' sos-more' : ''}`}>
          <a className="btn btn-outline w-full sos-footer-btn" href="tel:988">
            <span><PhoneIcon />Call 988<span className="sos-footer-more"> · talk to someone now</span></span>
          </a>
        </div>
      </div>
      {liveNode}
    </div>
  );
}
