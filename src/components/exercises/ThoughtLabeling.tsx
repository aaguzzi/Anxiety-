import { useState } from 'react';
import { ExerciseProps } from '../../types';
import CompletionScreen, { WaitingButton } from './CompletionScreen';
import { useDraft } from './draft';
import AnswerField from './AnswerField';

// Keep the thought verbatim ("…the thought that I'm worthless"); only soften a leading capital
// on ordinary words so the sentence reads naturally.
export function asEmbeddedThought(raw: string): string {
  const t = raw.trim().replace(/[.!?…]+$/, '');
  if (/^I\b/.test(t) || /^[A-Z]{2,}\b/.test(t)) return t;
  return t.charAt(0).toLowerCase() + t.slice(1);
}

// ─── Thought Labeling ─────────────────────────────────
export function ThoughtLabeling({ onComplete }: ExerciseProps) {
  const [thought, setThought] = useDraft('thought', '');
  const [submitted, setSubmitted] = useDraft('submitted', false);
  const [count, setCount] = useDraft('count', 0);
  const [finished, setFinished] = useState(false);

  function submit() {
    if (!thought.trim()) return;
    setSubmitted(true);
    setCount(c => c + 1);
  }

  function nextThought() {
    setThought('');
    setSubmitted(false);
  }

  if (finished) {
    return (
      <CompletionScreen actions={<button className="btn btn-primary" onClick={onComplete}>Finish</button>}>
        <span className="completion-icon" aria-hidden="true">🍃</span>
        <div className="completion-title">Nicely done.</div>
        <div className="completion-msg">
          Each time you say "I notice I'm having the thought that…" you create a moment of space between you and your mind. That space is freedom.
        </div>
      </CompletionScreen>
    );
  }

  return (
    <div>
      <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 24 }}>
        When we fuse with a thought, it feels like fact. This exercise creates distance by labeling thoughts <em>as thoughts</em> — not truths.
      </p>

      <div className="label-input-group">
        <label htmlFor="thought" style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)', display: 'block', marginBottom: 8 }}>
          Write a current anxious thought:
        </label>
        {/* Enter (the keyboard's Done) notices it, as 'Notice it' does. */}
        <AnswerField
          id="thought"
          className="label-input"
          placeholder="e.g. I'll fail this…"
          value={thought}
          onValue={v => { setThought(v); setSubmitted(false); }}
          onEnter={submit}
          disabled={submitted}
        />
        {!submitted && (
          <WaitingButton className="mt-4" ready={!!thought.trim()} need="Write a thought first." onClick={submit}>
            Notice it
          </WaitingButton>
        )}
      </div>

      {submitted && thought && (
        <div className="label-transform">
          <div className="label-box">
            <div className="label-box-tag">Step 1 — Defusion</div>
            <div className="label-box-text user-text">
              I'm having the thought that <em>{asEmbeddedThought(thought)}</em>.
            </div>
          </div>
          <div className="label-box">
            <div className="label-box-tag">Step 2 — Deeper defusion</div>
            <div className="label-box-text user-text">
              I notice I'm having the thought that <em>{asEmbeddedThought(thought)}</em>.
            </div>
          </div>
          <div className="label-box" style={{ borderColor: 'var(--cat-grounding)' }}>
            <div className="label-box-tag" style={{ color: 'var(--cat-grounding-ink)' }}>Notice</div>
            <div className="label-box-text" style={{ fontSize: 14, fontStyle: 'normal', fontFamily: 'inherit' }}>
              How does it feel different to observe the thought rather than be inside it?
            </div>
          </div>

          <button className="btn btn-secondary w-full mt-4" onClick={nextThought}>
            Notice another thought
          </button>
          <button className="btn btn-primary w-full mt-4" onClick={() => setFinished(true)}>
            Finish ({count} noticed)
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Name the Story ───────────────────────────────────

/**
 * The story as the practice phrase names it: "Oh, there goes the <this> again." Written as the field
 * suggests ('The I can't cope story') or as the thought alone ("I'm not good enough", 'I can't
 * cope.'), it is named as a story ("the I'm not good enough story"). The phrase gives its own 'the'
 * (one typed at the start is left out) and its own full stop (a . ! ? or the like typed at the end
 * is left out), and calls it a story unless the words already do, anywhere in them ('the story where
 * I fail', 'the same old stories').
 */
export function namedStory(raw: string): string {
  const body = raw.trim().replace(/[\s.!?…,;:]+$/u, '').replace(/^the(?:\s+|$)/i, '');
  if (!body) return 'story';
  return /\bstor(?:y|ies)\b/i.test(body) ? body : `${body} story`;
}

export function NameTheStory({ onComplete }: ExerciseProps) {
  const [storyName, setStoryName] = useDraft('storyName', '');
  const [practiced, setPracticed] = useState(false);
  const story = storyName.trim();
  // The same phrase on the practice and on the closing screen.
  const phrase = (
    <div className="label-box">
      <div className="label-box-tag">Your practice phrase</div>
      <div className="label-box-text user-text" style={{ fontSize: 18 }}>
        "Oh, there goes the {namedStory(story)} again."
      </div>
    </div>
  );

  // Its closing screen, as the other written exercises have: the phrase practised, and what to do
  // with it, with Finish held at the bottom or the screen saying it goes on (CompletionScreen, which
  // counts the practice).
  if (practiced) {
    return (
      <CompletionScreen actions={<button className="btn btn-primary" onClick={onComplete}>Finish</button>}>
        <span className="completion-icon" aria-hidden="true">📖</span>
        <div className="completion-title">Nicely done.</div>
        <div className="completion-phrase">{phrase}</div>
        <div className="completion-msg">
          Whenever that story shows up — in an anxious moment, a hard conversation, or lying awake at night — you can simply notice: <em>"There it goes again."</em> No need to argue with it or push it away.
        </div>
      </CompletionScreen>
    );
  }

  return (
    <div>
      <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 20 }}>
        Our minds tell familiar stories — the same worries, self-doubts, and predictions on repeat. These stories feel urgent and real, but they're just your mind doing what minds do.
      </p>

      <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 24 }}>
        Naming the story creates distance. Instead of being swept up in it, you can notice: <em>"There it goes again."</em>
      </p>

      <div style={{ marginBottom: 24 }}>
        <label htmlFor="story-name" style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)', display: 'block', marginBottom: 8 }}>
          What is your mind's recurring anxiety story?
        </label>
        <p id="story-examples" style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 12 }}>
          Examples: "The I'm not good enough story", "The Something bad will happen story", "The I can't cope story"
        </p>
        <AnswerField
          id="story-name"
          aria-describedby="story-examples"
          className="label-input"
          placeholder='The "___" story'
          value={storyName}
          onValue={setStoryName}
        />
      </div>

      {story && (
        <div>
          <div style={{ marginBottom: 20 }}>{phrase}</div>

          <p style={{ fontSize: 14, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 20 }}>
            Say it out loud a few times. Notice how naming the story changes your relationship to it. You're not the story — you're the one who notices it.
          </p>

          <button className="btn btn-primary w-full" onClick={() => setPracticed(true)}>
            I practiced the phrase
          </button>
        </div>
      )}
    </div>
  );
}

export default ThoughtLabeling;
