import { MouseEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Exercise } from '../types';
import { categoryMeta } from '../data/exercises';
import BoxBreathing from './exercises/BreathingExercise';
import { PhysiologicalSigh, Breathing478 } from './exercises/BreathingExercise';
import { Grounding54321, BodyScan } from './exercises/GroundingExercise';
import LeavesOnStream from './exercises/LeavesOnStream';
import { ThoughtLabeling, NameTheStory } from './exercises/ThoughtLabeling';
import { MakeRoom, SoftenAllow } from './exercises/AcceptanceExercise';
import ValuesCompass from './exercises/ValuesCompass';
import { ObserverSelf, PresentMoment } from './exercises/MindfulnessExercise';
import OneSmallStep from './exercises/CommittedAction';
import { PageEndContext, ReachedEndContext, SuspendedContext } from './exercises/CompletionScreen';
import { Draft, DraftContext, keepAgain } from './exercises/draft';
import { useHyphenated } from '../hooks/useHyphenated';
import { LONG_HOLD_MS, useTapHold } from '../lib/taps';
import { SayContext, useLiveNode } from '../lib/live';

type ExerciseComponent = React.FC<{ onComplete: () => void }>;

// How long 'Undo' stays after 'Start again' (unless an answer is given first).
const UNDO_MS = 10000;

const EXERCISE_MAP: Record<string, ExerciseComponent> = {
  BoxBreathing,
  PhysiologicalSigh,
  Breathing478,
  Grounding54321,
  BodyScan,
  LeavesOnStream,
  ThoughtLabeling,
  NameTheStory,
  MakeRoom,
  SoftenAllow,
  ValuesCompass,
  ObserverSelf,
  PresentMoment,
  OneSmallStep,
};

interface Props {
  exercise: Exercise;
  /** The round button at the top, the phone's back gesture and 'Finish' all just leave. */
  onClose: () => void;
  /** The exercise reached its closing screen: counted once per opening, before anything is tapped. */
  onReachedEnd: () => void;
  /** SOS is open over it: its clock (if it has one) stops, and it is hidden from screen readers. */
  suspended?: boolean;
}

export default function ExerciseModal({ exercise, onClose, onReachedEnd, suspended = false }: Props) {
  const meta = categoryMeta[exercise.category];
  const [titleRef, title] = useHyphenated<HTMLDivElement>(exercise.title);
  const titleId = useId();
  const Component = EXERCISE_MAP[exercise.component];
  const counted = useRef(false);
  // Leaving part way (the round button, the phone's back gesture) keeps what was written and chosen,
  // so opening the same exercise again carries on from there; 'Start again' clears it.
  const [opening, setOpening] = useState(() => ({ n: 0, draft: new Draft(exercise.id) }));
  const draft = useRef(opening.draft);
  draft.current = opening.draft;
  const [ended, setEnded] = useState(false);
  // The end of a breathing exercise's page, after the ACT card (PageEndContext).
  const [pageEnd, setPageEnd] = useState<HTMLDivElement | null>(null);
  // The note under the title ('You're back where you left off', 'Answers cleared.').
  const noteRef = useRef<HTMLDivElement>(null);
  // What the exercise says to a screen reader as it goes on (a breath's name, a step's words after
  // Continue, a leaf placed), in one node of this screen's own (lib/live.ts).
  const [liveNode, say] = useLiveNode();
  const reachedEnd = useCallback(() => {
    // From its closing screen on, nothing of this exercise is kept for next time. The note under the
    // title goes with the screen it was about, at once: the closing screen (CompletionScreen) calls
    // this before its opening place is worked out (MainAction), so that is worked out for the page
    // without the note, and nothing moves after it (the note's room would otherwise go in the next
    // render, scrolling the closing screen into its title).
    draft.current.end();
    if (noteRef.current) noteRef.current.style.display = 'none';
    setEnded(true);
    if (counted.current) return;
    counted.current = true;
    onReachedEnd();
  }, [onReachedEnd]);
  // 'Start again' clears what was kept at one tap, so a tap on it by mistake, as the exercise opens
  // with it first under the title, has a way back: in its place, 'Answers cleared.' with 'Undo' (what
  // was kept, `undo`), until UNDO_MS have passed or a new answer is given, whichever is first. Undo
  // puts every answer back as it was. The button is the same one, in the same place, with the room
  // of both labels and both sentences, so nothing moves and focus stays on it; where it goes while
  // focused, focus goes to the exercise's title. A quick second tap where the first was is not
  // taken: 'Undo' just after 'Start again' (STEP_AGAIN_MS), and 'Start again' just after 'Undo'
  // (LONG_HOLD_MS, as for what cannot be undone just after the tap that brought it).
  // Once Undo has gone (`cleared`, until Undo is used), the note keeps its room for the rest of this
  // opening, 'Answers cleared.' as it was (not read out again) and the button's room unseen, so
  // nothing below it moves up under the finger at the first answer or as the time runs out. It goes
  // with the closing screen (reachedEnd).
  const [undo, setUndo] = useState<Record<string, unknown> | null>(null);
  const [cleared, setCleared] = useState(false);
  const noteBtn = useRef<HTMLButtonElement>(null);
  const tapHold = useTapHold();
  const focusTitle = () => titleRef.current?.focus({ preventScroll: true });
  const startAgain = (e: MouseEvent) => {
    tapHold.moved(e);
    const kept = opening.draft.kept();
    opening.draft.end();
    setUndo(kept);
    setCleared(true);
    setOpening(o => ({ n: o.n + 1, draft: new Draft(exercise.id, true, () => setUndo(null)) }));
    noteBtn.current?.focus({ preventScroll: true });
  };
  const undoStartAgain = (e: MouseEvent) => {
    tapHold.moved(e);
    tapHold.longer(LONG_HOLD_MS);
    if (!undo) return;
    opening.draft.end();
    keepAgain(exercise.id, undo);
    setUndo(null);
    setCleared(false);
    setOpening(o => ({ n: o.n + 1, draft: new Draft(exercise.id) }));
    focusTitle();
  };
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => {
      if (noteBtn.current && noteBtn.current === document.activeElement) focusTitle();
      setUndo(null);
    }, UNDO_MS);
    return () => window.clearTimeout(t);
  }, [undo]); // eslint-disable-line react-hooks/exhaustive-deps
  // (A new answer given while 'Undo' is focused cannot be: it is given in the exercise.)
  // 'Finish' only appears at the end, so it counts too (once) in case an end screen did not.
  const finish = useCallback(() => { reachedEnd(); onClose(); }, [reachedEnd, onClose]);

  const rationale = (
    <div className="exercise-rationale">
      <strong>ACT principle:</strong> {exercise.actPrinciple} — {exercise.description}
    </div>
  );
  // A breathing exercise is something to start, so its circle and 'Begin' come first and the
  // explanation follows them.
  const rationaleFirst = exercise.category !== 'breathing';

  return (
    // A modal layer, named by its title, which has focus as it opens (lib/layers.ts).
    <div className="exercise-overlay exercise-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} data-layer="exercise" aria-hidden={suspended || undefined}>
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          {/* Leaving, drawn as the player's and SOS's close (an X): the arrow is 'Back', one step,
              under an exercise's main button. It is where 'Close SOS' is: App holds a quick second
              tap there just after SOS closes back onto the exercise. */}
          <button className="back-btn" onClick={onClose} aria-label="Close exercise">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
          <span
            className="exercise-cat-label"
            style={{ color: meta.ink }}
          >
            <span aria-hidden="true">{meta.emoji} </span>{meta.label}
          </span>
        </div>

        <div className="exercise-scroll">
          {/* A word wider than the screen at large text breaks with a hyphen. */}
          <div className="exercise-title" id={titleId} ref={titleRef} tabIndex={-1} data-layer-title>{title}</div>
          <div className="exercise-subtitle">{exercise.subtitle}</div>
          {/* Straight under the title and subtitle, so it is on the first screen at any text size: the
              person learns at once that their answers were kept, and can start again from there (and
              undo that, just after). Read out as it changes. */}
          {(opening.draft.restored || undo || cleared) && !ended && (
            <div className="draft-note" role="status" ref={noteRef} {...tapHold.hold}>
              <p className="steady-room" data-room={undo || cleared ? "You're back where you left off." : 'Answers cleared.'}>
                <span>{undo || cleared ? 'Answers cleared.' : "You're back where you left off."}</span>
              </p>
              {/* After Undo's time (or the first new answer), its room alone: unseen, not read out
                  and not reachable. */}
              <button
                type="button"
                className={`btn btn-ghost${cleared && !undo ? ' draft-note-spent' : ''}`}
                ref={noteBtn}
                data-irreversible={undo || cleared ? undefined : ''}
                aria-hidden={cleared && !undo ? true : undefined}
                tabIndex={cleared && !undo ? -1 : undefined}
                onClick={undo ? undoStartAgain : cleared ? undefined : startAgain}
              >
                <span className="steady-room" data-room={undo || cleared ? 'Start again' : 'Undo'}>
                  <span>{undo || cleared ? 'Undo' : 'Start again'}</span>
                </span>
              </button>
            </div>
          )}
          {rationaleFirst && rationale}

          <ReachedEndContext.Provider value={reachedEnd}>
            <SuspendedContext.Provider value={suspended}>
              <DraftContext.Provider value={opening.draft}>
                <PageEndContext.Provider value={pageEnd}>
                  <SayContext.Provider value={say}>
                    {Component ? (
                      <Component key={opening.n} onComplete={finish} />
                    ) : (
                      <div style={{ color: 'var(--text-3)', fontSize: 14 }}>Exercise coming soon.</div>
                    )}
                  </SayContext.Provider>
                </PageEndContext.Provider>
              </DraftContext.Provider>
            </SuspendedContext.Provider>
          </ReachedEndContext.Provider>

          {!rationaleFirst && (
            <>
              {rationale}
              {/* The end of the page, after the ACT card: where the exercise's bar goes where the page
                  scrolls (PageEndContext). */}
              <div className="exercise-page-end" ref={setPageEnd} />
            </>
          )}
        </div>
      </div>
      {liveNode}
    </div>
  );
}
