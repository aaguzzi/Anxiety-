import { useCallback, useRef, useState } from 'react';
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
import { Draft, DraftContext } from './exercises/draft';
import { useHyphenated } from '../hooks/useHyphenated';

type ExerciseComponent = React.FC<{ onComplete: () => void }>;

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
  /** A tap on the round button at the top (onClose where not given). App leaves out one that comes
      just after SOS closed back onto the exercise: 'Close SOS' is in the same place, and a quick
      second tap on it is not meant for the exercise. */
  onCloseTap?: (e: React.MouseEvent) => void;
  /** The exercise reached its closing screen: counted once per opening, before anything is tapped. */
  onReachedEnd: () => void;
  /** SOS is open over it: its clock (if it has one) stops, and it is hidden from screen readers. */
  suspended?: boolean;
}

export default function ExerciseModal({ exercise, onClose, onCloseTap = onClose, onReachedEnd, suspended = false }: Props) {
  const meta = categoryMeta[exercise.category];
  const [titleRef, title] = useHyphenated<HTMLDivElement>(exercise.title);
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
  const reachedEnd = useCallback(() => {
    // From its closing screen on, nothing of this exercise is kept for next time.
    draft.current.end();
    setEnded(true);
    if (counted.current) return;
    counted.current = true;
    onReachedEnd();
  }, [onReachedEnd]);
  const startAgain = () => {
    opening.draft.end();
    setOpening(o => ({ n: o.n + 1, draft: new Draft(exercise.id, true) }));
  };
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
    <div className="exercise-overlay exercise-modal" aria-hidden={suspended || undefined}>
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          {/* Leaving, drawn as the player's and SOS's close (an X): the arrow is 'Back', one step,
              under an exercise's main button. */}
          <button className="back-btn" onClick={onCloseTap} aria-label="Close exercise">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
          <span
            className="exercise-cat-label"
            style={{ color: meta.ink }}
          >
            {meta.emoji} {meta.label}
          </span>
        </div>

        <div className="exercise-scroll">
          {/* A word wider than the screen at large text breaks with a hyphen. */}
          <div className="exercise-title" ref={titleRef}>{title}</div>
          <div className="exercise-subtitle">{exercise.subtitle}</div>
          {/* Straight under the title and subtitle, so it is on the first screen at any text size: the
              person learns at once that their answers were kept, and can start again from there. */}
          {opening.draft.restored && !ended && (
            <div className="draft-note">
              <p>You're back where you left off.</p>
              <button type="button" className="btn btn-ghost" onClick={startAgain}>Start again</button>
            </div>
          )}
          {rationaleFirst && rationale}

          <ReachedEndContext.Provider value={reachedEnd}>
            <SuspendedContext.Provider value={suspended}>
              <DraftContext.Provider value={opening.draft}>
                <PageEndContext.Provider value={pageEnd}>
                  {Component ? (
                    <Component key={opening.n} onComplete={finish} />
                  ) : (
                    <div style={{ color: 'var(--text-3)', fontSize: 14 }}>Exercise coming soon.</div>
                  )}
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
    </div>
  );
}
