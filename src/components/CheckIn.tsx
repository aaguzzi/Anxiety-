import { useState, useRef, useLayoutEffect, useEffect, MutableRefObject, MouseEvent } from 'react';
import { Exercise, Category, CheckinEntry } from '../types';
import { questions } from '../data/questions';
import { exercises } from '../data/exercises';
import ExerciseCard from './ExerciseCard';
import { Reach988 } from './CrisisLines';
import SosSpace from './SosSpace';
import MainAction, { MoreBelow } from './MainAction';
import { NEAR_PX, STEP_AGAIN_MS, tapTime } from '../lib/taps';
import { focusQuietly } from '../lib/layers';

interface Props {
  onOpenSOS: () => void;
  onOpenExercise: (exercise: Exercise) => void;
  onSaveCheckin: (entry: CheckinEntry) => void;
  onUpdateNote: (id: string, note: string) => void;
  /** Where the check-in puts what the phone's Back does first (App.tsx): while a question shows, it
      steps back (to the question before, or from the first to the level) and says so (true). */
  backRef?: MutableRefObject<(() => boolean) | null>;
  /** Where an unfinished check-in is kept while another tab shows (App.tsx), so that coming back to
      the tab carries on where it was. */
  draft?: MutableRefObject<CheckinDraft | null>;
}

type Phase = 'intensity' | 'questions' | 'results';

/**
 * An unfinished check-in: the level, or the question showing, with the answers so far. Kept from the
 * first step until the check-in is saved (its last answer), and taken up again as the tab opens, so
 * that leaving it by the tab bar throws nothing away. 'Take the check-in again' starts a new one. The
 * results are saved, and not kept: the tab opens on a new check-in after them.
 */
export type CheckinDraft = { phase: 'intensity' | 'questions'; level: number; currentQ: number; answers: string[] };

// The top row of every step (beside its progress) and of the results ends in room for the SOS pill
// that floats over the tab's top-right corner (App.tsx), so the pill never sits on a step's words or
// buttons where the step opens, at any text size. The questions start where they did.
const SOS_SPACE = <SosSpace className="checkin-sos-space" />;

// An answer shows as chosen for a moment before the next step comes (ADVANCE_MS). Each step then takes
// no tap on what it offers (the level's scale and Continue, the answers, the results' practices and
// buttons) until it has been on screen for SETTLE_MS, counted from no sooner than ADVANCE_MS after the
// tap that moved on to it, so that Continue, 'Take the check-in again' and 'Do a check-in', whose
// steps show at once, get the same. The second tap of a double tap, or a tap again because the screen
// seemed not to change, lands where the first was, on what the next step has there, up to about 650ms
// later: it would answer a question the person has not read, set a level, or open a practice they did
// not choose. Nobody reads a step and picks from it that fast. Open SOS, Call 988 and Text 988 after a
// hard check-in are not held (a way to help is never delayed), but for a tap where the last answer
// was tapped (NEAR_PX), which can only be its second tap: it would take the person out of the app to
// the dialer or to messages, or into SOS, unasked. '← Back' is not held either, but for a tap on it
// just after a step was reached by it (STEP_AGAIN_MS): it is in the same place on every question,
// and a double tap on it would go back two steps. (Just after SOS closes, App holds every tap.)
const ADVANCE_MS = 220;
const SETTLE_MS = 450;

const LEVEL_WORDS = ['Calm', 'Calm', 'Mild', 'Mild', 'Noticeable', 'Moderate', 'Moderate', 'Strong', 'Strong', 'Intense', 'Overwhelming'];

export default function CheckIn({ onOpenSOS, onOpenExercise, onSaveCheckin, onUpdateNote, backRef, draft }: Props) {
  const [phase, setPhase] = useState<Phase>(() => draft?.current?.phase ?? 'intensity');
  const [level, setLevel] = useState(() => draft?.current?.level ?? 5);
  const [currentQ, setCurrentQ] = useState(() => draft?.current?.currentQ ?? 0);
  const [answers, setAnswers] = useState<string[]>(() => draft?.current?.answers ?? []);
  const [recommended, setRecommended] = useState<Exercise[]>([]);
  const [entryId, setEntryId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  // A note typed on the results is kept without a tap too: as the field is left, as the results go
  // (Back, another tab), and before 'Take the check-in again' starts a new one; where it has words
  // and is not what was last saved for this check-in. ('Save note' stays, and then reads 'Note
  // saved ✓'.) The latest of each, for what happens as the results go.
  const pending = useRef({ id: null as string | null, note: '', saved: '', update: onUpdateNote });
  pending.current.id = entryId;
  pending.current.note = note;
  pending.current.update = onUpdateNote;
  // Saves the note where it has something unsaved; says whether it is saved now.
  const keepNote = () => {
    const p = pending.current, words = p.note.trim();
    if (!p.id || !words) return false;
    if (words !== p.saved) {
      p.update(p.id, words);
      p.saved = words;
    }
    return true;
  };
  useEffect(() => () => { keepNote(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const submitted = useRef(false);
  const advancing = useRef(false);
  const advanceTimer = useRef(0);
  const [highDistress, setHighDistress] = useState(false);
  // When the step showing now came on screen, and when the tap was made that moved on to it (for the
  // first, the tap that opened the check-in, here or on Home: when it opened).
  const shownAt = useRef(0);
  const movedAt = useRef(performance.now());
  const settled = (e: { timeStamp: number }) => tapTime(e) - Math.max(shownAt.current, movedAt.current + ADVANCE_MS) >= SETTLE_MS;
  // Where the answer that moved on was tapped (far off when it was not tapped, but chosen by keyboard),
  // and when '← Back' was last tapped.
  const lastTap = useRef({ x: -1e4, y: -1e4 });
  const backAt = useRef(-Infinity);

  // The check-in as it is now, kept for when the tab opens again (until it is saved).
  useEffect(() => {
    if (draft && phase !== 'results' && !submitted.current) draft.current = { phase, level, currentQ, answers };
  }, [phase, level, currentQ, answers]); // eslint-disable-line react-hooks/exhaustive-deps
  // Left while an answer is on its way to the next question: kept as gone on to it.
  useEffect(() => () => {
    window.clearTimeout(advanceTimer.current);
    const d = draft?.current;
    if (d && advancing.current && !submitted.current) draft.current = { ...d, currentQ: Math.min(d.currentQ + 1, questions.length - 1) };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Every step (the level, each question, the results) opens at its own top, with its question
  // showing. The steps are swapped inside the tab's one scroller, which would otherwise keep the
  // scroll the person needed to reach the button they tapped (at large text, Continue and the lower
  // answers are further down than the screen), and the next question would open above the screen.
  const wrapRef = useRef<HTMLDivElement>(null);
  const answersRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    wrapRef.current?.closest('.screen')?.scrollTo(0, 0);
    shownAt.current = performance.now();
  }, [phase, currentQ]);

  // A screen reader's focus goes with the steps, as it does in the screens over the tabs
  // (lib/layers.ts): as each step comes, forward or back, to its question (the level's included), or
  // on the results to what they start with ('That sounds really hard right now' after a hard
  // check-in, else 'Here's what might help'), which TalkBack then reads. Only where focus was in the
  // step that went (the answer tapped, Continue, '← Back') or was lost with it, not where the person
  // is elsewhere (the tab bar, the SOS pill). Never the note's field. Nothing seen changes: no scroll
  // (the step opens at its top, above), no ring.
  // As the tab opens from what went with it ('Do a check-in' on Home), focus goes to the question of
  // the step it opens on, a kept check-in's too: App would give the tab's first words, which on a
  // question are '← Back'. (This runs before App's: a child's layout effects come first.) A tap on
  // the tab bar keeps focus on its button.
  useLayoutEffect(() => {
    const wrap = wrapRef.current, a = document.activeElement;
    if (!wrap || (a && a !== document.body && a.isConnected) || wrap.closest('[inert], [aria-hidden="true"]')) return;
    const to = wrap.querySelector<HTMLElement>('.q-text');
    if (to) focusQuietly(to);
  }, []);
  const stepShown = useRef(`${phase}-${currentQ}`);
  useLayoutEffect(() => {
    const now = `${phase}-${currentQ}`;
    if (stepShown.current === now) return;
    stepShown.current = now;
    const wrap = wrapRef.current, a = document.activeElement;
    if (!wrap || (a && a !== document.body && a.isConnected && !wrap.contains(a))) return;
    const to = wrap.querySelector<HTMLElement>(phase !== 'results' ? '.q-text' : highDistress ? '.distress-title' : '.results-title');
    if (!to) return;
    // (Already on the question, whose words have changed: given it again, so they are read.)
    if (to === a) to.blur();
    focusQuietly(to);
  }, [phase, currentQ]); // eslint-disable-line react-hooks/exhaustive-deps

  // The level's scale takes no touch until its step has settled, as the other steps' answers (a
  // second tap on 'Do a check-in' or 'Take the check-in again' can land on it, and set a level).
  const [scaleLive, setScaleLive] = useState(true);
  useLayoutEffect(() => {
    if (phase !== 'intensity') return;
    const wait = Math.max(shownAt.current, movedAt.current + ADVANCE_MS) + SETTLE_MS - performance.now();
    if (wait <= 0) return;
    setScaleLive(false);
    const t = window.setTimeout(() => setScaleLive(true), wait);
    return () => { window.clearTimeout(t); setScaleLive(true); };
  }, [phase]);

  function handleSelect(optionId: string, e: MouseEvent) {
    if (submitted.current || advancing.current || !settled(e)) return;
    movedAt.current = tapTime(e);
    lastTap.current = e.detail ? { x: e.clientX, y: e.clientY } : { x: -1e4, y: -1e4 };
    const newAnswers = [...answers];
    newAnswers[currentQ] = optionId;
    setAnswers(newAnswers);
    advancing.current = true;

    if (currentQ < questions.length - 1) {
      const next = currentQ + 1;
      advanceTimer.current = window.setTimeout(() => {
        setCurrentQ(next);
        advancing.current = false;
      }, ADVANCE_MS);
    } else {
      // The last answer: the check-in is saved now, and the results come as a question would.
      submitted.current = true;
      if (draft) draft.current = null;
      computeResults(newAnswers);
      advanceTimer.current = window.setTimeout(() => {
        setPhase('results');
        advancing.current = false;
      }, ADVANCE_MS);
    }
  }

  function computeResults(finalAnswers: string[]) {
    const scores: Partial<Record<Category, number>> = {};

    finalAnswers.forEach((answerId, qi) => {
      const opt = questions[qi].options.find(o => o.id === answerId);
      if (!opt) return;
      Object.entries(opt.scores).forEach(([cat, score]) => {
        const c = cat as Category;
        scores[c] = (scores[c] ?? 0) + (score ?? 0);
      });
    });

    const topCats = (Object.entries(scores) as [Category, number][])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([c]) => c);

    setRecommended(topCats.flatMap(cat => exercises.filter(e => e.category === cat).slice(0, 2)));

    const id = String(Date.now());
    onSaveCheckin({
      id,
      at: new Date().toISOString(),
      level,
      feeling: questions[0].options.find(o => o.id === finalAnswers[0])?.text,
      focus: topCats,
    });
    setEntryId(id);
    setHighDistress(level >= 8 || finalAnswers[0] === 'q1-overwhelmed');
  }

  // Back a step from a question: to the one before, or from the first to the level. Its answers are
  // kept (shown chosen). Taken back before the next question has come, it starts from the one showing.
  // Once the last answer is in, the check-in is saved and its results are on their way: no Back.
  function stepBack() {
    if (submitted.current) return;
    window.clearTimeout(advanceTimer.current);
    advancing.current = false;
    if (currentQ === 0) setPhase('intensity');
    else setCurrentQ(currentQ - 1);
  }

  // The phone's Back steps back the same way while a question shows; otherwise it leaves the tab
  // (App.tsx), as from the level, and from the results, which are saved.
  useLayoutEffect(() => {
    if (!backRef) return;
    const back = () => {
      if (phase !== 'questions' || submitted.current) return false;
      stepBack();
      return true;
    };
    backRef.current = back;
    return () => { if (backRef.current === back) backRef.current = null; };
  });

  function saveNote() {
    if (keepNote()) setNoteSaved(true);
  }

  function reset(e: MouseEvent) {
    movedAt.current = tapTime(e);
    keepNote();
    pending.current.saved = '';
    if (draft) draft.current = null;
    submitted.current = false;
    setHighDistress(false);
    setPhase('intensity');
    setLevel(5);
    setCurrentQ(0);
    setAnswers([]);
    setRecommended([]);
    setEntryId(null);
    setNote('');
    setNoteSaved(false);
  }

  if (phase === 'intensity') {
    return (
      <div className="checkin-wrap" ref={wrapRef}>
        <div className="checkin-top">
          <BackButton />
          <div className="progress-bar">
            {[0, ...questions].map((_, i) => (
              <div key={i} className={`progress-seg ${i === 0 ? 'done' : ''}`} />
            ))}
          </div>
          {SOS_SPACE}
        </div>
        <div className="q-text" role="heading" aria-level={1}>How strong is your anxiety right now?</div>
        <div className="q-sub">There's no right answer. Just notice.</div>

        <div className="intensity-display">
          <span className="intensity-num">{level}</span>
          <span className="intensity-word">{LEVEL_WORDS[level]}</span>
        </div>
        <input
          type="range"
          min={0}
          max={10}
          step={1}
          value={level}
          onChange={e => setLevel(Number(e.target.value))}
          className="intensity-slider"
          style={scaleLive ? undefined : { pointerEvents: 'none' }}
          aria-label="Anxiety level from 0 to 10"
        />
        <div className="intensity-ends">
          <span>0 · Calm</span>
          <span>10 · Overwhelming</span>
        </div>

        {/* 32px under the scale, as it always was. Where large text puts it under the tab bar, held
            just above the bar once the scale is clear of it, with a sign that the step goes on until
            then (MainAction). */}
        <MainAction gap={32} from={wrapRef}>
          <button className="btn btn-primary w-full" onClick={e => { if (!settled(e)) return; movedAt.current = tapTime(e); setPhase('questions'); }}>
            Continue
          </button>
        </MainAction>
      </div>
    );
  }

  if (phase === 'results') {
    // As the results open, a tap on their practices and buttons is held back (SETTLE_MS); one on Open
    // SOS, Call 988 or Text 988 only where the last answer was tapped (NEAR_PX), its link not followed.
    const holdEarlyTaps = (e: MouseEvent) => {
      if (settled(e)) return;
      if (!(e.target as Element).closest('.distress-card')) { e.stopPropagation(); return; }
      if (Math.hypot(e.clientX - lastTap.current.x, e.clientY - lastTap.current.y) < NEAR_PX) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    return (
      <div className={`results-wrap${highDistress ? ' results-distress' : ''}`} ref={wrapRef} onClickCapture={holdEarlyTaps}>
        {/* After a hard check-in, the way to help comes first: the results open at their top, and at
            large text the heading below would otherwise fill the first screen. Its card starts high
            enough for Open SOS and Call 988 to be on the first screen, with the SOS pill on its top
            corner, above its words (.results-distress). Otherwise the results have the steps' top row. */}
        {!highDistress && <div className="checkin-top">{SOS_SPACE}</div>}
        {highDistress && (
          <div className="card distress-card">
            <div className="distress-title" role="heading" aria-level={2}>That sounds really hard right now</div>
            <p className="distress-text">If it feels like too much, start with SOS, or talk to someone.</p>
            <button className="btn btn-sos w-full" onClick={onOpenSOS}>
              Open SOS
            </button>
            <Reach988 />
          </div>
        )}

        <div className="results-hero">
          <span className="results-icon" aria-hidden="true">🌿</span>
          <div className="results-title" role="heading" aria-level={1}>Here's what might help</div>
          <div className="results-sub">
            Based on your check-in, these practices fit what you're experiencing right now.
          </div>
        </div>

        <div className="home-section-title">Recommended for you</div>
        <div className="results-exercises">
          {recommended.map(ex => (
            <ExerciseCard key={ex.id} exercise={ex} onClick={onOpenExercise} />
          ))}
        </div>

        <div className="home-section-title" id="note-title">Add a note (optional)</div>
        <div className="card settings-card mb-6">
          <div className="settings-row-sub mb-4" id="note-help">Saved: anxiety {level}/10. What's on your mind, or what happened just before?</div>
          <textarea
            className="form-textarea w-full"
            placeholder="e.g. Big meeting this afternoon, didn't sleep well..."
            aria-labelledby="note-title"
            aria-describedby="note-help"
            value={note}
            onChange={e => { setNote(e.target.value); setNoteSaved(false); }}
            onBlur={() => { if (keepNote()) setNoteSaved(true); }}
          />
          <button
            className="btn btn-secondary w-full mt-4"
            disabled={!note.trim() || noteSaved}
            onClick={saveNote}
          >
            {noteSaved ? 'Note saved ✓' : 'Save note'}
          </button>
        </div>

        <div className="results-retake">
          <button className="btn btn-ghost" onClick={reset}>Take the check-in again</button>
        </div>
      </div>
    );
  }

  const q = questions[currentQ];
  const selectedId = answers[currentQ];

  return (
    <div className="checkin-wrap" ref={wrapRef}>
      <div className="checkin-top">
        <BackButton onClick={e => {
          if (tapTime(e) - backAt.current < STEP_AGAIN_MS) return;
          backAt.current = tapTime(e);
          stepBack();
        }} />
        <div className="progress-bar">
          {[0, ...questions].map((_, i) => (
            <div key={i} className={`progress-seg ${i <= currentQ + 1 ? 'done' : ''}`} />
          ))}
        </div>
        {SOS_SPACE}
      </div>

      {/* Which question this is, for a screen reader (the progress above it says so to the eye). */}
      <div className="q-text" role="heading" aria-level={1}>
        <span className="sr-only">Question {currentQ + 1} of {questions.length}. </span>{q.text}
      </div>
      <div className="q-sub">{q.subtitle}</div>

      {/* An answer's emoji is not read out. Back at a question already answered, its answers say
          which was chosen (pressed), as it shows; on a question not yet answered, none says it is not. */}
      <div className="options-stack" ref={answersRef}>
        {q.options.map(opt => (
          <button
            key={opt.id}
            className={`option-btn ${selectedId === opt.id ? 'selected' : ''}`}
            aria-pressed={selectedId ? selectedId === opt.id : undefined}
            onClick={e => handleSelect(opt.id, e)}
          >
            <span className="option-emoji" aria-hidden="true">{opt.emoji}</span>
            <span className="option-text">{opt.text}</span>
          </button>
        ))}
      </div>
      {/* At large text some answers can be under the tab bar as a question opens, where the screen can
          end between two of them and the list look finished: the screen then says it goes on, until
          the last answer is in view (the sign Continue has on the step before). */}
      <MoreBelow of={answersRef} at={currentQ} />
    </div>
  );
}

/**
 * Stepping back a question: '← Back', a quiet word at the start of each step's top row, so it is in
 * view as every question opens, at any text size (under the answers, large text put it below the
 * screen). A word, not a round button: the round button at the top left of other screens leaves them.
 * On the level step (`onClick` not given) its room is kept, unseen, not read out and not reachable,
 * so the progress beside it holds still from step to step.
 */
function BackButton({ onClick }: { onClick?: (e: MouseEvent) => void }) {
  return (
    <button
      type="button"
      className="btn btn-ghost checkin-back"
      onClick={onClick}
      aria-hidden={onClick ? undefined : true}
      tabIndex={onClick ? undefined : -1}
      disabled={!onClick}
    >
      <span className="checkin-back-arrow" aria-hidden="true">←</span>Back
    </button>
  );
}
