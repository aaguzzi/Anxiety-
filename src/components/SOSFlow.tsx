import { useEffect, useRef, useState } from 'react';
import { PhysiologicalSigh } from './exercises/BreathingExercise';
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
          {step !== 'support' && (
            <button className="btn sos-help-btn" onClick={() => setStep('support')}>Get help</button>
          )}
        </div>

        <div className="exercise-scroll" ref={scrollRef}>
          {step === 'breathe' && (
            <>
              <div className="sos-heading sos-breathe-heading">This feeling will pass.</div>
              {/* The circle comes first, so it is on the first screen even with large text. What to do
                  stays the same under it the whole time (the count is inside the circle, the breath's
                  name keeps the room of the longest), so nothing under it ever moves. */}
              <PhysiologicalSigh
                onComplete={() => setStep('ground')}
                autoStart
                reps={3}
                guide="Breathe with the circle. Two breaths in through your nose, one long breath out."
              />
              {/* What breathing cannot help, and the way on from breathing, stay in view together like a
                  step's main button, above 'Call 988', at any text size: whatever the screen has no
                  room for scrolls under them. */}
              <div className="sos-main-bar sos-skip-bar">
                <a className="sos-911" href="tel:911"><span>Chest pain or not safe? <span className="sos-911-call">Call 911</span></span></a>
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
