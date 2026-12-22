import { useState, useEffect, useId, useLayoutEffect, useRef, RefObject } from 'react';
import { ExerciseProps } from '../../types';
import CompletionScreen, { useBottomBar, useStepStart, useSuspended } from './CompletionScreen';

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

function BreathingVisual({ phase, duration, color, edge, stageRef, children }: { phase: Phase; duration: number; color: string; edge: string; stageRef?: RefObject<HTMLDivElement>; children?: React.ReactNode }) {
  const isExpanding = phase === 'inhale';
  const isHeld = phase === 'hold-in' || phase === 'hold-out';
  const size = isExpanding ? CIRCLE_FULL : isHeld && phase === 'hold-in' ? CIRCLE_FULL : CIRCLE_REST;

  // `children`: the count, when it is over the circle (see useStartView), outside the ring's zoom.
  return (
    <div className="breathing-stage" ref={stageRef}>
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

// How much the circle and the spacing can give way (see useFirstScreen): the circle to 60%, the
// gaps from 20px to 10px, the 8px above the circle.
const SQUEEZE = { ring: 0.4, gap: 10, top: 8 };

/**
 * At large text on a short screen, the circle and the spacing around it give way, only as much as
 * needed, so that 'Begin' is on the first screen where the exercise lays it out, and once started,
 * Pause and Stop in its place (`after`: how much taller starting makes what is above them, such as
 * the count). Where even that is not enough (200% text on a short phone), Begin's bar, like Pause
 * and Stop's, is pinned to the bottom of the screen over what is under it, with all that is needed
 * to start in it (see StartBar). Worked out before Begin and kept while breathing, so the circle
 * keeps one size and nothing moves when it starts. At the normal text size it all fits and nothing
 * changes. 0 is the full size, 1 as small as it gets.
 */
function useFirstScreen(sceneRef: RefObject<HTMLDivElement>, ready: boolean, ring: number, after?: () => number) {
  const [squeeze, setSqueeze] = useState(0);
  const squeezeRef = useRef(0);
  useLayoutEffect(() => {
    const scene = sceneRef.current;
    const scroll = scene?.closest<HTMLElement>('.exercise-scroll');
    if (!ready || !scene || !scroll) return;
    const measure = () => {
      const bar = scene.querySelector<HTMLElement>('.breathing-controls');
      if (!bar) return;
      // What each step of giving way saves: the circle, every gap between the scene's parts (those
      // laid out in it, not an unseen copy over it), the top.
      const parts = [...scene.children].filter(c => getComputedStyle(c).position !== 'absolute').length;
      const perStep = ring * SQUEEZE.ring + (parts - 1) * SQUEEZE.gap + SQUEEZE.top;
      // Where Begin's bottom is in the layout, not where it is drawn: its bar is pinned, so it is
      // drawn on the screen even where the layout has it below. The bar is the scene's last part:
      // in the layout it ends where the scene's content does, and Begin ends above that by the
      // bar's bottom margin and padding.
      const s = getComputedStyle(scene), b = getComputedStyle(bar);
      const end = scene.getBoundingClientRect().bottom - parseFloat(s.paddingBottom) - parseFloat(b.marginBottom) - parseFloat(b.paddingBottom);
      // Where Begin's bottom would be at full size (and Pause's, with what starting adds), against
      // the bottom of the first screen.
      const bottom = end - scroll.getBoundingClientRect().top + scroll.scrollTop;
      const added = Math.max(0, after ? after() : 0);
      // 12px under it: the room Pause and Stop keep below them.
      const over = bottom + squeezeRef.current * perStep + added + 12 - scroll.clientHeight;
      const next = Math.min(1, Math.max(0, Math.ceil((over / perStep) * 20) / 20));
      if (Math.abs(next - squeezeRef.current) < 0.01) return;
      squeezeRef.current = next;
      setSqueeze(next);
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(scene);
    resized.observe(scroll);
    return () => resized.disconnect();
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return squeeze;
}

/**
 * Before Begin, Begin's bar holds all that is needed to start, above Begin: the choice to skip the
 * breath-holds and what it is for (Box and 4-7-8), or what the breaths are (the Sigh). Wherever
 * Begin is, on the first screen or pinned to its bottom at large text, they are there with it, and
 * they go when it starts. At the normal text size the bar is in its place under the rest, and it
 * reads as it always has.
 */
function StartBar({ children, onBegin }: { children?: React.ReactNode; onBegin: () => void }) {
  return (
    <>
      {children}
      <button className="btn btn-primary breathing-start-btn" onClick={onBegin}>Begin</button>
    </>
  );
}

/**
 * Scrolls the exercise, if it needs to, so that the circle (from its top) and everything under it
 * down to the bottom of `end` are in view together, clear of Pause and Stop where they are pinned
 * to the bottom of the screen. It scrolls as little as it can, so what is already in view stays (at
 * the normal text size, nothing moves). When they do not fit together, it returns false and does
 * not scroll; `anyway` then puts the circle's top at the top of the screen, which shows as much
 * under it as there is room for.
 */
function bringIntoView(scene: HTMLElement, end: HTMLElement | null, anyway = false) {
  const sc = scene.closest<HTMLElement>('.exercise-scroll');
  const ring = scene.querySelector<HTMLElement>('.breathing-ring-wrap');
  const controls = scene.querySelector<HTMLElement>('.breathing-controls');
  if (!sc || !ring || !controls || !end) return true;
  const view = sc.getBoundingClientRect();
  // As far down as it can go with the circle's top still in view (up, if it is above the screen).
  const most = ring.getBoundingClientRect().top - view.top;
  // As far down as it must go for `end` to be 4px clear of Pause and Stop's bar, where it is pinned.
  const least = end.getBoundingClientRect().bottom - (view.bottom - controls.offsetHeight - 4);
  const fits = least <= most;
  const by = fits ? Math.min(Math.max(0, least), most) : anyway ? most : 0;
  if (by) sc.scrollTop += by;
  return fits;
}

/**
 * As a Toolbox breathing exercise starts: the circle, what to do now and the count, together in view
 * above Pause and Stop, with one scroll if the text is large (see bringIntoView). Where even with
 * the circle at the top of the screen there is no room for the count under the words (large text on
 * a short phone), the count goes into the middle of the circle, as in SOS, and `words` (the label,
 * or the Sigh's instructions under it) come into view, as far as they fit. Worked out as it starts,
 * before anything is drawn, and kept until it stops: Steady keeps everything in its place from then
 * on, so this one scroll holds for every breath, and nothing moves.
 */
function useStartView(sceneRef: RefObject<HTMLDivElement>, started: boolean, words: string) {
  const [inRing, setInRing] = useState(false);
  useLayoutEffect(() => {
    if (!started) {
      setInRing(false);
      return;
    }
    const scene = sceneRef.current;
    if (!scene) return;
    if (!inRing) {
      // The count under the words (under the Sigh's instructions too, so they come into view with it).
      const count = scene.querySelector<HTMLElement>('.breathing-phase > .breathing-countdown');
      if (!bringIntoView(scene, count)) setInRing(true); // drawn again first, and then here again
      return;
    }
    bringIntoView(scene, scene.querySelector<HTMLElement>(words), true);
  }, [started, inRing]); // eslint-disable-line react-hooks/exhaustive-deps
  return inRing;
}

/**
 * A count drawn in the middle of a circle whose sizes are fixed (SOS, and the Toolbox exercises at
 * large text on a short screen, see useStartView): the phone's text size makes the count bigger but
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

// The circle's and ring's zoom for a squeeze (see useFirstScreen).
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
    '--scene-gap': `${+(20 - s * SQUEEZE.gap).toFixed(1)}px`,
    '--scene-top': `${+(8 - s * SQUEEZE.top).toFixed(1)}px`,
  } as React.CSSProperties
  : undefined;

// The end of the Toolbox breathing exercises.
function BreathingDone({ onFinish, onAgain }: { onFinish: () => void; onAgain: () => void }) {
  return (
    <CompletionScreen>
      <span className="completion-icon">🌬️</span>
      <div className="completion-title">Nicely done.</div>
      <div className="completion-msg">
        Notice how your body feels now, whatever that is. You can come back to this breath any time.
      </div>
      <button className="btn btn-primary mt-6" onClick={onFinish}>Finish</button>
      <button className="btn btn-ghost" onClick={onAgain}>Go again</button>
    </CompletionScreen>
  );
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

  function stop() {
    setStarted(false);
    setPaused(false);
  }

  // Begin may have been scrolled to at large text: starting brings the circle back into view.
  const stageRef = useStepStart<HTMLDivElement>(started);
  const sceneRef = useRef<HTMLDivElement>(null);
  const squeeze = useFirstScreen(sceneRef, !started && !finished, CIRCLE_FULL + 40);
  const barRef = useRef<HTMLDivElement>(null);
  useBottomBar(barRef, !finished);
  const holdNote = useId();
  // At large text on a short screen, the count is in the middle of the circle (see useStartView),
  // inside the ring around it at rest.
  const inRing = useStartView(sceneRef, started, '.breathing-phase-label-box');
  const ringCountRef = useRef<HTMLDivElement>(null);
  const countFit = useFitInside(ringCountRef, ringRoom(CIRCLE_REST, squeeze), started && inRing);

  if (finished) {
    return <BreathingDone onFinish={onComplete} onAgain={() => { setFinished(false); begin(); }} />;
  }

  // Held in place for the whole exercise (the number only hidden between phases).
  const countdown = (inside: boolean) => (
    <div
      ref={inside ? ringCountRef : undefined}
      className={`breathing-countdown${count > 0 ? '' : ' is-hidden'}`}
      style={inside && countFit < 1 ? { '--count-fit': countFit } as React.CSSProperties : undefined}
    >
      {Math.max(count, 0)}
    </div>
  );

  return (
    <div className="breathing-scene" ref={sceneRef} style={squeezed(squeeze)}>
      <BreathingVisual
        phase={paused ? 'ready' : currentPhase.phase}
        duration={currentPhase.duration}
        color={config.color}
        edge={config.edge}
        stageRef={stageRef}
      >
        {started && inRing && countdown(true)}
      </BreathingVisual>

      <div className="breathing-phase">
        {/* Before Begin, 'Ready' alone: starting takes away the breath-hold choice in Begin's bar,
            which then holds Pause and Stop, so a longer word to come need not take room yet. */}
        {started ? (
          <Steady
            className="breathing-phase-label"
            shown={paused ? 'Paused' : currentPhase.label}
            all={['Paused', ...config.phases.map(p => p.label)]}
          />
        ) : (
          <span className="breathing-phase-label">Ready</span>
        )}
        {started && !inRing && countdown(false)}
      </div>

      <div className="breathing-cycle-info">
        {started ? `Cycle ${cycle} of ${config.cycles}` : `${config.cycles} cycles · ${phases.map(p => p.duration).join('-')}`}
      </div>

      {/* Begin, with the breath-hold choice above it, and then Pause and Stop in its place: one bar,
          pinned to the bottom of the screen where large text would put it below. */}
      <div className={`breathing-controls${started ? '' : ' breathing-start-bar'}`} ref={barRef}>
        {started ? (
          <>
            <PauseButton paused={paused} onClick={() => setPaused(p => !p)} />
            <button className="btn btn-ghost" onClick={stop}>Stop</button>
          </>
        ) : (
          <StartBar onBegin={begin}>
            {hasHolds && (
              <div className="hold-option">
                <label className="hold-toggle">
                  <input type="checkbox" checked={skipHolds} onChange={e => setSkipHolds(e.target.checked)} aria-describedby={holdNote} />
                  Skip the breath-holds
                </label>
                <p className="caption-text" id={holdNote}>
                  If holding your breath makes you dizzy or uncomfortable, just breathe in and out.
                </p>
              </div>
            )}
          </StartBar>
        )}
      </div>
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
// What the breaths are, said with Begin before it starts (see StartBar).
const SIGH_READY = 'Two breaths in through your nose, then one long breath out.';
const SIGH_PAUSED = 'Resume when you\'re ready. It starts again from the first inhale.';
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

  const stageRef = useStepStart<HTMLDivElement>(running);
  const sceneRef = useRef<HTMLDivElement>(null);
  // Starting puts each breath's name, its words and the count above Pause and Stop, where 'Ready'
  // was, and takes what the breaths are out of the bar: an unseen copy of what starting brings says
  // how much taller that makes it.
  const phaseRef = useRef<HTMLDivElement>(null);
  const comingRef = useRef<HTMLDivElement>(null);
  const readyRef = useRef<HTMLParagraphElement>(null);
  const startAdds = () => {
    const phase = phaseRef.current, coming = comingRef.current, ready = readyRef.current, bar = ready?.parentElement;
    if (!phase || !coming || !ready || !bar) return 0;
    return coming.offsetHeight - phase.offsetHeight - ready.offsetHeight - parseFloat(getComputedStyle(bar).rowGap || '0');
  };
  const squeeze = useFirstScreen(sceneRef, !autoStart && !running && !finished, 168, startAdds);
  const barRef = useRef<HTMLDivElement>(null);
  useBottomBar(barRef, !autoStart && !finished);
  // SOS, and the Toolbox at large text on a short screen (see useStartView): the count is in the
  // middle of the circle. In SOS inside its 2px edge when it is smallest; in the Toolbox inside the
  // ring around it at rest.
  const inRing = useStartView(sceneRef, running && !autoStart, '.breathing-phase-detail-box');
  const countInRing = running && (autoStart || inRing);
  const ringCountRef = useRef<HTMLDivElement>(null);
  const countFit = useFitInside(ringCountRef, autoStart ? SIGH_REST - 4 : ringRoom(SIGH_REST, squeeze), countInRing);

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
  // Once it runs (the Toolbox): each breath's name and words, each as tall as the longest of them,
  // so nothing under them moves.
  const breathWords = (name: string, words: string) => (
    <>
      <Steady className="breathing-phase-label" shown={name} all={['Paused', ...SIGH_STEPS.map(s => s.label)]} />
      <Steady className="breathing-phase-detail" shown={words} all={[SIGH_PAUSED, ...SIGH_STEPS.map(s => s.detail)]} />
    </>
  );

  return (
    <div className="breathing-scene" ref={sceneRef} style={squeezed(squeeze)}>
      <div className="breathing-stage" ref={stageRef}>
        <div className="breathing-ring-wrap sigh-ring-wrap" style={box < SIGH_BOX ? { width: box, height: box } : undefined}>
          <div
            className="breathing-ring"
            style={{
              width: fit.ring(size),
              height: fit.ring(size),
              color: '#6B9E7A',
              transition,
            }}
          />
          <div
            ref={circleRef}
            className="breathing-circle"
            style={{
              width: fit.circle(size),
              height: fit.circle(size),
              backgroundColor: '#6B9E7A59', // a soft fill (35%) inside a solid edge (3.98:1 on the page)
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
            className={`breathing-countdown${moving && count > 0 ? '' : ' is-hidden'}`}
            style={countFit < 1 ? { '--count-fit': countFit } as React.CSSProperties : undefined}
          >
            {Math.max(count, 0)}
          </div>
        )}
      </div>

      <div className="breathing-phase" ref={phaseRef}>
        {autoStart ? (
          // SOS: its own layout, the words under the circle the same the whole time, and the breath's
          // name as tall as the longest of the three, so nothing under it moves when one wraps.
          <>
            <Steady className="breathing-phase-label" shown={label} all={SIGH_STEPS.map(s => s.label)} />
            <div className="breathing-phase-detail">{guide ?? detail}</div>
          </>
        ) : running ? (
          breathWords(label, detail)
        ) : (
          // Before Begin, 'Ready' alone: what the breaths are is in Begin's bar.
          <span className="breathing-phase-label">Ready</span>
        )}
        {/* While it runs the count keeps its place, paused or not, so Pause and Stop stay put. */}
        {running && !countInRing && (
          <div className={`breathing-countdown${moving && count > 0 ? '' : ' is-hidden'}`}>{Math.max(count, 0)}</div>
        )}
      </div>
      {!running && !autoStart && (
        <div className="breathing-phase breathing-measure" ref={comingRef} aria-hidden="true">
          {breathWords(SIGH_STEPS[0].label, SIGH_STEPS[0].detail)}
          <div className="breathing-countdown">0</div>
        </div>
      )}

      <div className="breathing-cycle-info">
        {running ? `Sigh ${rep} of ${totalReps}` : `${totalReps} sighs · about ${totalReps * 11} seconds`}
      </div>

      {/* The Toolbox: Begin, with what the breaths are above it, and then Pause and Stop in its place,
          in one bar pinned to the bottom of the screen where large text would put it below. (SOS
          moves on by itself.) */}
      {!autoStart && (
        <div className={`breathing-controls${running ? '' : ' breathing-start-bar'}`} ref={barRef}>
          {running ? (
            <>
              <PauseButton paused={paused} onClick={togglePause} />
              <button className="btn btn-ghost" onClick={() => { setRunning(false); setPaused(false); }}>Stop</button>
            </>
          ) : (
            <StartBar onBegin={begin}>
              <p className="breathing-ready-words" ref={readyRef}>{SIGH_READY}</p>
            </StartBar>
          )}
        </div>
      )}
    </div>
  );
}
