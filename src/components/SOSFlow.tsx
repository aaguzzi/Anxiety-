import { RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PhysiologicalSigh, SIGH_BOX } from './exercises/BreathingExercise';
import { Settings } from '../types';
import CrisisLines, { PhoneIcon, SupportLink } from './CrisisLines';
import { canDial, showDial, telHref } from '../lib/phone';

type Step = 'breathe' | 'ground' | 'accept' | 'after' | 'support' | 'calmer';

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
// heading and the breath's name (.sos-tight); 2 the heading more (.sos-tight.sos-tighter).
type Tight = 0 | 1 | 2;
const TIGHT_CLASSES = ['sos-tight', 'sos-tighter'];
const tightClass = (tight: Tight) => TIGHT_CLASSES.slice(0, tight).map(c => ` ${c}`).join('');

/**
 * The breathing step at large text on a short phone, where not everything fits above 911 and 'Skip
 * breathing' (pinned to the bottom of the screen) and their fade: room is made, only as much as
 * needed, so that what the sigh is (the guide's first sentence, .sos-howto) is on the first screen,
 * or where even that is not enough, the breath's name (as tall as the longest of the three). The
 * circle's room gives way first (to no less than BOX_EASY); beyond that, the heading and the breath's
 * name are set smaller (.sos-tight), and the circle gives way again as needed (to no less than
 * BOX_LEAST); beyond that (a 570-620px-high phone at 175-200%), the heading is set smaller again
 * (.sos-tighter), and the circle gives way as needed, to no less than BOX_LEAST. Measured as the
 * phone lays it out, each way, so it holds for any font, text size and screen; worked out before
 * anything is drawn (`settled` then) and kept from breath to breath, so nothing moves: the first
 * breath waits for it (see PhysiologicalSigh's `ready`). At the normal text size it all fits as it is.
 */
function useBreatheRoom(scrollRef: RefObject<HTMLDivElement>, on: boolean) {
  const [room, setRoom] = useState<{ box: number; tight: Tight; settled: boolean }>({ box: SIGH_BOX, tight: 0, settled: false });
  const roomRef = useRef(room);
  useLayoutEffect(() => {
    const sc = scrollRef.current;
    if (!on || !sc) return;
    const keep = (next: typeof room) => {
      if (next.box === roomRef.current.box && next.tight === roomRef.current.tight && next.settled === roomRef.current.settled) return;
      roomRef.current = next;
      setRoom(next);
    };
    const measure = () => {
      const q = (sel: string) => sc.querySelector<HTMLElement>(sel);
      const bar = q('.sos-skip-bar'), ring = q('.breathing-ring-wrap'), name = q('.breathing-phase-label-box');
      if (!bar || !ring || !name) { keep({ ...roomRef.current, settled: true }); return; }
      const howto = q('.sos-howto');
      const set = (tight: Tight) => TIGHT_CLASSES.forEach((c, i) => sc.classList.toggle(c, i < tight));
      // How far below the clear part of the first screen (above the bar where it is pinned to the
      // bottom, and above its fade) what the sigh is (its words, not the space under their last line)
      // and the breath's name would end with the circle in its full room: with the heading and the
      // name at their size, or smaller. Laid out each way in turn, and put back, before anything is
      // drawn.
      const over = (tight: Tight) => {
        set(tight);
        const fade = parseFloat(getComputedStyle(bar, '::before').height) || 0;
        const clear = sc.clientHeight - bar.offsetHeight - fade;
        const top = sc.getBoundingClientRect().top - sc.scrollTop;
        const below = (r: DOMRect) => r.bottom - top + SIGH_BOX - ring.offsetHeight - clear;
        const words = document.createRange();
        if (howto) words.selectNodeContents(howto);
        return { how: howto ? below(words.getBoundingClientRect()) : Infinity, name: below(name.getBoundingClientRect()) };
      };
      const was = TIGHT_CLASSES.filter(c => sc.classList.contains(c)).length as Tight;
      const at = ([0, 1, 2] as Tight[]).map(over);
      set(was);
      // The circle's room that leaves room for this, or 0 where it cannot give that much.
      const boxFor = (need: number) => need <= SIGH_BOX - BOX_LEAST ? Math.floor(SIGH_BOX - Math.max(0, need)) : 0;
      const first = (tries: [number, Tight][]): [number, Tight] => tries.find(([box]) => box) ?? [BOX_LEAST, 2];
      const [box, tight] = first([
        [boxFor(at[0].how) >= BOX_EASY ? boxFor(at[0].how) : 0, 0],
        [boxFor(at[1].how), 1],
        [boxFor(at[2].how), 2],
        [boxFor(at[0].name) >= BOX_EASY ? boxFor(at[0].name) : 0, 0],
        [boxFor(at[1].name), 1],
        [boxFor(at[2].name), 2],
      ]);
      keep({ box, tight, settled: true });
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(sc);
    for (const el of sc.children) resized.observe(el);
    return () => resized.disconnect();
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return room;
}

/**
 * Whether a step goes on under its pinned bar (or below the screen, under it), kept up to date as it
 * scrolls, as anything in it changes size and as its lines come in: the bar then has a line along its
 * top, so a screen that goes on does not look complete where the words happen to be cut between two
 * lines (the fade then has nothing to fade). At the end of the scroll, or where it all fits, no line.
 */
function useMoreBelow(scrollRef: RefObject<HTMLDivElement>, key: string) {
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    const check = () => {
      const bar = sc.querySelector<HTMLElement>('.sos-main-bar');
      let under = false;
      if (bar && bar.parentElement) {
        const b = bar.getBoundingClientRect();
        const end = sc.getBoundingClientRect().bottom;
        for (const el of bar.parentElement.children) {
          if (el === bar) continue;
          const r = el.getBoundingClientRect();
          // What comes before the bar, reaching under it; what comes after it, below the screen.
          if (r.height > 0 && r.bottom > b.top + 1 && (r.top < b.top || r.bottom > end + 1)) under = true;
        }
      }
      setMore(under);
    };
    check();
    const resized = new ResizeObserver(check);
    resized.observe(sc);
    for (const el of sc.children) resized.observe(el);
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
  onClose: () => void;
  /** The person reached 'You rode the wave': counts as a practice, once per visit. */
  onComplete: () => void;
}

export default function SOSFlow({ settings, onClose, onComplete }: Props) {
  const [step, setStep] = useState<Step>('breathe');
  const [groundIdx, setGroundIdx] = useState(0);
  const hasContact = canDial(settings.contactPhone);
  const counted = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Each step (and each grounding prompt) starts at its top, not where the last one was scrolled to.
  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [step, groundIdx]);
  const room = useBreatheRoom(scrollRef, step === 'breathe');
  const more = useMoreBelow(scrollRef, `${step}-${groundIdx}`);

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
    <button className="btn btn-ghost w-full sos-skip" onClick={() => setStep(to)}>{label}</button>
  );

  // A step's own main button (Next, Continue, Done) follows its words. Where the words are longer than
  // the screen (large text), it stays in view at the bottom of the step, just above 'Call 988', and
  // the words scroll under it: neither the footer nor the text can push it out of sight.
  const mainBar = (label: string, go: () => void) => (
    <div className="sos-main-bar">
      <button className="btn btn-primary w-full" onClick={go}>{label}</button>
    </div>
  );

  return (
    <div className="exercise-overlay sos-overlay">
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          <button className="back-btn" onClick={onClose} aria-label="Close SOS">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
          <span className="exercise-cat-label sos-label">SOS</span>
          {/* On 'Get help' itself the button is not needed, but its room is kept (unseen, not read
              out, not reached by Tab), so the bar keeps its height at any text size and 'Close SOS'
              stays in one place on every step. */}
          {step !== 'support' ? (
            <button className="btn sos-help-btn" onClick={() => setStep('support')}>Get help</button>
          ) : (
            <button className="btn sos-help-btn" style={{ visibility: 'hidden' }} aria-hidden="true" tabIndex={-1} disabled>Get help</button>
          )}
        </div>

        <div className={`exercise-scroll${more ? ' sos-more' : ''}${step === 'breathe' ? tightClass(room.tight) : ''}`} ref={scrollRef}>
          {step === 'breathe' && (
            <>
              <div className="sos-heading sos-breathe-heading">This feeling will pass.</div>
              {/* The circle comes first, so it is on the first screen even with large text. What to do
                  stays the same under it the whole time (the count is inside the circle, the breath's
                  name keeps the room of the longest), so nothing under it ever moves. What the sigh is
                  comes first in the guide, short enough to be on the first screen at large text with
                  the breath's name (see useBreatheRoom). */}
              <PhysiologicalSigh
                onComplete={() => setStep('ground')}
                autoStart
                reps={3}
                box={room.box}
                ready={room.settled}
                guide={<><span className="sos-howto">Two breaths in, one long breath out.</span> In through your nose, with the circle.</>}
              />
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
                <div key={`now-${groundIdx}`} className="meditation-text">{GROUND_PROMPTS[groundIdx].text}</div>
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
              <div className="sos-heading">Make room for it</div>
              <div className="sos-lines">
                {ACCEPT_LINES.map(line => <p key={line} className="sos-line">{line}</p>)}
              </div>
              {mainBar('Continue', () => setStep('after'))}
            </div>
          )}

          {step === 'after' && (
            <div className="sos-center">
              <div className="sos-heading">How are you now?</div>
              <div className="options-stack w-full mt-6 sos-options">
                <button className="option-btn" onClick={() => setStep('calmer')}>
                  <span className="option-emoji">🌿</span>
                  <span className="option-text">A little calmer</span>
                </button>
                <button className="option-btn" onClick={restart}>
                  <span className="option-emoji">🔁</span>
                  <span className="option-text">About the same — go again</span>
                </button>
                <button className="option-btn" onClick={() => setStep('support')}>
                  <span className="option-emoji">🤝</span>
                  <span className="option-text">I'm still really struggling</span>
                </button>
              </div>
            </div>
          )}

          {step === 'calmer' && (
            <div className="completion-screen sos-done">
              <span className="completion-icon">🌊</span>
              <div className="completion-title">You rode the wave.</div>
              <div className="completion-msg">
                You didn't have to make the anxiety disappear — you made room for it, and it moved. That's a skill, and you just practiced it.
              </div>
              {mainBar('Done', onClose)}
            </div>
          )}

          {step === 'support' && (
            <div>
              <div className="sos-heading">You don't have to do this alone</div>
              <p className="sos-sub sos-support-sub">Reaching out is a strong, values-based step.</p>
              {hasContact && (
                <div className="support-list">
                  <SupportLink
                    href={telHref(settings.contactPhone)}
                    title={`Call ${settings.contactName.trim() || 'my trusted contact'}`}
                    detail={showDial(settings.contactPhone)}
                  />
                </div>
              )}
              <div className="mt-4"><CrisisLines /></div>
              {!hasContact && (
                <p className="caption-text mt-4">Tip: add a trusted contact in Settings so they're one tap away here.</p>
              )}
              <button className="btn btn-secondary w-full mt-6" onClick={restart}>Breathe again</button>
            </div>
          )}
        </div>

        {/* Outside the scrolling area, on every step including 'Get help', so a person can always reach
            someone in one tap. One line at any text size ('Call 988' alone when the rest would wrap), so
            it takes as little as it can from the step above it. */}
        <div className="sos-footer">
          <a className="btn btn-outline w-full sos-footer-btn" href="tel:988">
            <span><PhoneIcon />Call 988<span className="sos-footer-more"> · talk to someone now</span></span>
          </a>
        </div>
      </div>
    </div>
  );
}
