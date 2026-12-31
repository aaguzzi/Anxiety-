import { useRef, useState } from 'react';
import { ExerciseProps } from '../../types';
import MainAction from '../MainAction';
import CompletionScreen, { StepBar } from './CompletionScreen';
import { useDraft } from './draft';
import AnswerField from './AnswerField';

// ─── 5-4-3-2-1 Grounding ──────────────────────────────
const SENSES = [
  { count: 5, sense: 'SEE', prompt: 'Name 5 things you can see right now.' },
  { count: 4, sense: 'FEEL', prompt: 'Name 4 things you can physically feel.' },
  { count: 3, sense: 'HEAR', prompt: 'Name 3 things you can hear.' },
  { count: 2, sense: 'SMELL', prompt: 'Name 2 things you can smell (or imagine).' },
  { count: 1, sense: 'TASTE', prompt: 'Name 1 thing you can taste right now.' },
];

export function Grounding54321({ onComplete }: ExerciseProps) {
  const [inputs, setInputs] = useDraft<string[][]>('inputs', () =>
    SENSES.map(s => Array(s.count).fill(''))
  );
  const [done, setDone] = useState(false);

  function handleChange(si: number, ii: number, val: string) {
    setInputs(prev => {
      const next = prev.map(row => [...row]);
      next[si][ii] = val;
      return next;
    });
  }

  const [ticked, setTicked] = useDraft<boolean[][]>('ticked', () => SENSES.map(s => Array(s.count).fill(false)));
  const isDone = (si: number, ii: number) => ticked[si][ii] || inputs[si][ii].trim().length > 0;
  const doneCount = SENSES.reduce((n, s, si) => n + Array.from({ length: s.count }, (_, ii) => isDone(si, ii)).filter(Boolean).length, 0);

  function toggleTick(si: number, ii: number) {
    setTicked(prev => {
      const next = prev.map(row => [...row]);
      next[si][ii] = !next[si][ii];
      return next;
    });
  }

  if (done) {
    return (
      <CompletionScreen actions={<button className="btn btn-primary" onClick={onComplete}>Finish</button>}>
        <span className="completion-icon" aria-hidden="true">🌿</span>
        <div className="completion-title">You're here.</div>
        <div className="completion-msg">
          You just anchored yourself in the present moment through your senses. Whatever you notice now is fine, just as it is.
        </div>
      </CompletionScreen>
    );
  }

  return (
    <div>
      <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 24 }}>
        Tap the circle for each thing you notice. You can type it as well, if that helps.
      </p>
      {SENSES.map((s, si) => (
        <div className="sense-block" key={s.sense}>
          <div className="sense-heading">
            <span className="sense-num">{s.count}</span>
            <div>
              <div className="sense-name">things I can {s.sense.toLowerCase()}</div>
              <div className="sense-prompt">{s.prompt}</div>
            </div>
          </div>
          <div className="sense-inputs">
            {Array.from({ length: s.count }, (_, ii) => {
              // The next thing's field: the keyboard's key goes on to it, and is Done on the last.
              const next = ii + 1 < s.count ? `sense-${si}-${ii + 1}` : si + 1 < SENSES.length ? `sense-${si + 1}-0` : null;
              return (
                <div className="sense-input-row" key={ii}>
                  <button
                    type="button"
                    className={`sense-check ${isDone(si, ii) ? 'done' : ''}`}
                    onClick={() => toggleTick(si, ii)}
                    aria-label={`Mark ${s.sense.toLowerCase()} item ${ii + 1} as noticed`}
                    aria-pressed={isDone(si, ii)}
                  />
                  {/* Wraps and grows at large text, so what is written and the example show whole. The
                      example is short enough for one line on a 320px-wide phone at 200% text (that
                      typing it is optional is said above, and read out with the field's name). */}
                  <AnswerField
                    id={`sense-${si}-${ii}`}
                    className={`sense-input ${inputs[si][ii].trim() ? 'filled' : ''}`}
                    placeholder="Type it…"
                    aria-label={`Something you can ${s.sense.toLowerCase()}, ${ii + 1} of ${s.count} (optional)`}
                    value={inputs[si][ii]}
                    onValue={v => handleChange(si, ii, v)}
                    enterKeyHint={next ? 'next' : 'done'}
                    onEnter={next ? () => document.getElementById(next)?.focus() : undefined}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <button className="btn btn-primary w-full mt-4" onClick={() => setDone(true)}>
        {doneCount === 15 ? 'Complete grounding' : "I'm done noticing"}
      </button>
      <div style={{ height: 16 }} />
    </div>
  );
}

// ─── Body Scan ────────────────────────────────────────
const BODY_REGIONS = [
  { area: 'Feet & legs', prompt: 'Bring your attention to your feet and legs. Notice any sensations — warmth, pressure, tingling, heaviness. You don\'t need to change anything. Just notice.' },
  { area: 'Hips & belly', prompt: 'Shift your attention to your hips, lower back, and belly. Notice the rise and fall of your breath here. If there\'s tension, breathe space around it without trying to fix it.' },
  { area: 'Chest & shoulders', prompt: 'Bring awareness to your chest and shoulders. This is where anxiety often lives. Notice tightness or restriction. Breathe gently into it — softening rather than releasing.' },
  { area: 'Arms & hands', prompt: 'Notice your arms, elbows, forearms, and hands. Allow them to be heavy. Let gravity hold them.' },
  { area: 'Neck & jaw', prompt: 'Bring attention to your neck, throat, and jaw. The jaw especially holds a lot. Let your teeth part slightly if they\'re clenched. Soften.' },
  { area: 'Face & head', prompt: 'Gently notice your scalp, forehead, eyes, and cheeks. Let the muscles around your eyes soften. Imagine tension dissolving like morning fog.' },
  { area: 'Whole body', prompt: 'Now hold your whole body in awareness. You don\'t need to fix anything you found. Your body is doing its best. Thank it for carrying you today.' },
];

export function BodyScan({ onComplete }: ExerciseProps) {
  const [regionIdx, setRegionIdx] = useState(-1);
  const [done, setDone] = useState(false);
  const stepRef = useRef<HTMLDivElement>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<HTMLDivElement>(null);

  if (done) {
    return (
      <CompletionScreen actions={<button className="btn btn-primary" onClick={onComplete}>Finish</button>}>
        <span className="completion-icon" aria-hidden="true">🌊</span>
        <div className="completion-title">Well done.</div>
        <div className="completion-msg">
          You just practiced acceptance with your body — meeting sensation with curiosity instead of struggle.
        </div>
      </CompletionScreen>
    );
  }

  if (regionIdx === -1) {
    return (
      <div>
        <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 28 }}>
          A body scan helps you check in with physical sensation using curiosity instead of judgment. You won't be trying to relax — just to notice.
        </p>
        <p style={{ fontSize: 14, color: 'var(--text-3)', lineHeight: 1.7, marginBottom: 32 }}>
          Find a comfortable position. You can close your eyes or soften your gaze.
        </p>
        <MainAction>
          <button className="btn btn-primary w-full" onClick={() => setRegionIdx(0)}>
            Begin body scan
          </button>
        </MainAction>
      </div>
    );
  }

  const region = BODY_REGIONS[regionIdx];
  const isLast = regionIdx === BODY_REGIONS.length - 1;

  return (
    <div ref={stepRef}>
      <div className="body-scan-progress">
        {BODY_REGIONS.map((_, i) => (
          <div
            key={i}
            style={{
              flex: 1,
              height: 4,
              borderRadius: 99,
              background: i <= regionIdx ? 'var(--cat-grounding)' : 'var(--border)',
              transition: 'background 0.3s ease',
            }}
          />
        ))}
      </div>

      <div className="body-scan-count">
        {regionIdx + 1} of {BODY_REGIONS.length}
      </div>

      {/* Every region's name and words take the room of the longest, so Continue and Back stay in
          one place from the first region to the last (StepBar). */}
      <div className="steady-words body-scan-words" ref={roomRef}>
        {BODY_REGIONS.map((r, i) => (
          <div key={`room-${i}`} className="steady-words-room" aria-hidden="true">
            <div className="body-scan-area">{r.area}</div>
            <div className="body-scan-prompt">{r.prompt}</div>
          </div>
        ))}
        <div ref={wordsRef} className="steady-words-now">
          <div className="body-scan-area">{region.area}</div>
          <div key={regionIdx} className="body-scan-prompt body-scan-prompt-now">{region.prompt}</div>
        </div>
      </div>

      <StepBar
        step={regionIdx}
        start={stepRef}
        words={wordsRef}
        room={roomRef}
        gap={0}
        label={isLast ? 'Complete' : 'Continue'}
        labels={['Continue', 'Complete']}
        onClick={() => {
          if (isLast) setDone(true);
          else setRegionIdx(i => i + 1);
        }}
        onBack={regionIdx > 0 ? () => setRegionIdx(i => i - 1) : undefined}
      />
    </div>
  );
}
