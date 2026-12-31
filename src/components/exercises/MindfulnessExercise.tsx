import { useRef, useState } from 'react';
import { ExerciseProps } from '../../types';
import CompletionScreen, { StepBar, WaitingButton } from './CompletionScreen';
import { useDraft } from './draft';

// ─── Observer Self ────────────────────────────────────
const OBSERVER_SLIDES = [
  {
    icon: '☁️',
    text: 'Close your eyes for a moment, or soften your gaze. Take a slow breath.',
  },
  {
    icon: '🌤️',
    text: 'You have had thousands of thoughts today. Worries, plans, memories, judgments. Notice: you have been watching all of them.',
  },
  {
    icon: '🌥️',
    text: 'There is a part of you that has been present for every experience in your life — every emotion, every thought, every sensation. That part is always here.',
  },
  {
    icon: '⛅',
    text: 'Thoughts are like weather. They appear, they pass. Emotions are like weather. They arise, they move on. But you — the observer — are the sky.',
  },
  {
    icon: '🌈',
    text: 'The sky doesn\'t become the storm. It holds the storm. No matter how dark the clouds get, the sky remains. You are that sky.',
  },
  {
    icon: '✨',
    text: 'From this place of observing — not judging, not fixing — you can watch anxiety arise without being swept away by it. You are bigger than your anxiety.',
  },
  {
    icon: '🌅',
    text: 'Take a breath. You are the observer. You always have been. Anxiety is weather. You are the sky.',
  },
];

export function ObserverSelf({ onComplete }: ExerciseProps) {
  const [idx, setIdx] = useState(0);
  const [done, setDone] = useState(false);
  const stepRef = useRef<HTMLDivElement>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<HTMLDivElement>(null);

  if (done) {
    return (
      <CompletionScreen actions={<button className="btn btn-primary" onClick={onComplete}>Finish</button>}>
        <span className="completion-icon" aria-hidden="true">☁️</span>
        <div className="completion-title">The sky remains.</div>
        <div className="completion-msg">
          No matter what weather passes through, the observer in you is always here — steady, spacious, and free.
        </div>
      </CompletionScreen>
    );
  }

  const slide = OBSERVER_SLIDES[idx];
  const isLast = idx === OBSERVER_SLIDES.length - 1;

  return (
    <div ref={stepRef}>
      <div className="meditation-scene">
        <div key={idx + '-icon'} className="meditation-icon">{slide.icon}</div>
        {/* Every slide's words take the room of the longest, so Continue and Back stay in one place
            from the first slide to the last (StepBar), which keeps the dots in view with them. */}
        <div className="meditation-slide">
          <div className="meditation-words" ref={roomRef}>
            <div className="steady-words">
              {OBSERVER_SLIDES.map((s, i) => <div key={`room-${i}`} className="meditation-text steady-words-room" aria-hidden="true">{s.text}</div>)}
              <div key={idx + '-text'} ref={wordsRef} className="meditation-text steady-words-now">{slide.text}</div>
            </div>
            <div className="meditation-progress">
              {OBSERVER_SLIDES.map((_, i) => (
                <div
                  key={i}
                  className={`meditation-dot ${i === idx ? 'active' : ''}`}
                />
              ))}
            </div>
          </div>
          <StepBar
            step={idx}
            start={stepRef}
            words={wordsRef}
            room={roomRef}
            gap={48}
            label={isLast ? 'Complete' : 'Continue'}
            labels={['Continue', 'Complete']}
            onClick={() => {
              if (isLast) setDone(true);
              else setIdx(i => i + 1);
            }}
            onBack={idx > 0 ? () => setIdx(i => i - 1) : undefined}
          />
        </div>
      </div>
    </div>
  );
}

// ─── Coming Back to Now ───────────────────────────────
export function PresentMoment({ onComplete }: ExerciseProps) {
  const [answers, setAnswers] = useDraft('answers', { doing: '', noticing: '', intention: '' });
  const [done, setDone] = useState(false);

  function update(key: keyof typeof answers, val: string) {
    setAnswers(a => ({ ...a, [key]: val }));
  }

  const anyAnswered = Object.values(answers).some(v => v.trim().length > 0);

  if (done) {
    return (
      <CompletionScreen gap={16} actions={<button className="btn btn-primary" onClick={onComplete}>Finish</button>}>
        <span className="completion-icon" aria-hidden="true">🌿</span>
        <div className="completion-title">You're here.</div>
        <div className="completion-msg">
          You just landed in the present moment. Carry your intention forward — not as pressure, but as a gentle compass.
        </div>
        <div className="user-text" style={{ width: '100%', background: 'var(--surface)', borderRadius: 'var(--radius)', padding: '16px 20px', fontSize: 14, color: 'var(--text-2)', lineHeight: 1.7, textAlign: 'left' }}>
          {answers.doing.trim() && <><strong>Right now:</strong> {answers.doing}<br /></>}
          {answers.noticing.trim() && <><strong>Noticing:</strong> {answers.noticing}<br /></>}
          {answers.intention.trim() && <><strong>Intention:</strong> {answers.intention}</>}
        </div>
      </CompletionScreen>
    );
  }

  return (
    <div>
      <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 28 }}>
        Three questions to anchor you in this moment. Keep answers short — even a few words is enough.
      </p>

      <div className="anchor-questions">
        <div className="anchor-q">
          <label className="anchor-q-label" htmlFor="anchor-doing">1. What am I doing right now?</label>
          <div className="anchor-q-sub">Describe the activity, not the worry.</div>
          <textarea
            id="anchor-doing"
            className="anchor-textarea"
            placeholder="e.g. sitting at my desk, on the bus, at home..."
            value={answers.doing}
            onChange={e => update('doing', e.target.value)}
          />
        </div>

        <div className="anchor-q">
          <label className="anchor-q-label" htmlFor="anchor-noticing">2. What do I notice right now?</label>
          <div className="anchor-q-sub">Sights, sounds, sensations, emotions — just as they are.</div>
          <textarea
            id="anchor-noticing"
            className="anchor-textarea"
            placeholder="e.g. traffic outside, tension in my shoulders, afternoon light..."
            value={answers.noticing}
            onChange={e => update('noticing', e.target.value)}
          />
        </div>

        <div className="anchor-q">
          <label className="anchor-q-label" htmlFor="anchor-intention">3. What is my intention for the next hour?</label>
          <div className="anchor-q-sub">Not a goal — a way of being. How do you want to show up?</div>
          <textarea
            id="anchor-intention"
            className="anchor-textarea"
            placeholder="e.g. be present with what I'm doing, be kind to myself..."
            value={answers.intention}
            onChange={e => update('intention', e.target.value)}
          />
        </div>
      </div>

      <WaitingButton ready={anyAnswered} need="Answer any one of the questions to continue." onClick={() => setDone(true)}>
        Anchor complete
      </WaitingButton>
    </div>
  );
}
