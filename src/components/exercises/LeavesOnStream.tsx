import { useState, useRef, useLayoutEffect, useEffect, useId } from 'react';
import { ExerciseProps } from '../../types';
import CompletionScreen from './CompletionScreen';
import { useDraft } from './draft';
import AnswerField from './AnswerField';
import { useSay } from '../../lib/live';

interface Leaf {
  id: number;
  text: string;
  duration: number;
  /** Where it floats, from the top (0) to the bottom (1) of the stream, always inside it. */
  place: number;
}

export default function LeavesOnStream({ onComplete }: ExerciseProps) {
  const [thought, setThought] = useDraft('thought', '');
  const [leaves, setLeaves] = useState<Leaf[]>([]);
  const [count, setCount] = useDraft('count', 0);
  const [done, setDone] = useState(false);
  const nextId = useRef(0);
  // A thought too long for the stream (more than five lines on its leaf) makes the stream taller,
  // so it is shown in full; it then stays that tall, so the field under it moves only that once.
  const streamRef = useRef<HTMLDivElement>(null);
  const [streamHeight, setStreamHeight] = useState(0);
  useLayoutEffect(() => {
    const stream = streamRef.current;
    if (!stream) return;
    const fit = () => {
      const tallest = Math.max(0, ...[...stream.querySelectorAll<HTMLElement>('.leaf')].map(l => l.offsetHeight));
      if (tallest + 24 > stream.clientHeight) setStreamHeight(h => Math.max(h, tallest + 24));
    };
    fit();
    // Its size can still change once on screen (the text size, fonts).
    const resized = new ResizeObserver(fit);
    stream.querySelectorAll('.leaf').forEach(l => resized.observe(l));
    return () => resized.disconnect();
  }, [leaves]);

  // Each leaf placed is said to a screen reader (focus stays on + or in the field), with how many so
  // far (lib/live.ts); not as the exercise opens with leaves placed before. Taken away at the end.
  const say = useSay();
  const placed = useRef(count);
  useEffect(() => {
    if (done) say('');
    else if (count > placed.current) say(`Placed on the stream. ${count} thought${count !== 1 ? 's' : ''} so far.`);
    placed.current = count;
  }, [count, done]); // eslint-disable-line react-hooks/exhaustive-deps
  // With nothing written, + waits, dimmed, and says what it needs (to a screen reader; the field's
  // example says it on the screen). It keeps its place and can still be reached, and does nothing.
  const blank = !thought.trim();
  const needId = useId();

  function addLeaf() {
    const text = thought.trim();
    if (!text) return;
    const leaf: Leaf = {
      id: nextId.current++,
      text,
      duration: 7 + Math.random() * 4,
      place: 0.2 + Math.random() * 0.6,
    };
    setLeaves(prev => [...prev, leaf]);
    setCount(c => c + 1);
    setThought('');

    setTimeout(() => {
      setLeaves(prev => prev.filter(l => l.id !== leaf.id));
    }, (leaf.duration + 0.5) * 1000);
  }

  if (done) {
    return (
      <CompletionScreen actions={<button className="btn btn-primary" onClick={onComplete}>Finish</button>}>
        <span className="completion-icon" aria-hidden="true">🍃</span>
        <div className="completion-title">Well practiced.</div>
        <div className="completion-msg">
          You placed {count} thought{count !== 1 ? 's' : ''} on leaves and watched them float away. You are not your thoughts — you are the observer.
        </div>
      </CompletionScreen>
    );
  }

  return (
    <div>
      <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 8 }}>
        Imagine you're sitting beside a gently flowing stream. Autumn leaves drift past on the surface.
      </p>
      <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 20 }}>
        Type each thought — worry, judgment, sensation, anything — and place it on a leaf. Watch it float away without holding on.
      </p>

      <div className="stream-wrap" ref={streamRef} style={streamHeight ? { minHeight: streamHeight } : undefined}>
        <div className="stream-line" />
        <div className="stream-line-2" />
        {leaves.map(leaf => (
          <div
            key={leaf.id}
            className="leaf"
            style={{
              '--p': leaf.place,
              '--leaf-dur': `${leaf.duration}s`,
            } as React.CSSProperties}
          >
            {leaf.text}
          </div>
        ))}
        {leaves.length === 0 && (
          <div style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 13,
            color: 'var(--text-2)', /* the quietest grey is too faint on the stream's blue */
            fontStyle: 'italic',
          }}>
            the stream is waiting...
          </div>
        )}
      </div>

      <div className="thought-input-row">
        {/* Wraps and grows at large text, so the thought and the example show whole (AnswerField);
            Enter places it on a leaf, and the keyboard stays up for the next. The example is short
            enough for one line on a 320px-wide phone at 200% text. */}
        <AnswerField
          className="thought-input"
          placeholder="A thought…"
          aria-label="A thought to place on a leaf"
          value={thought}
          onValue={setThought}
          onEnter={addLeaf}
        />
        <button
          className="thought-add-btn"
          onClick={addLeaf}
          aria-label="Add leaf"
          aria-disabled={blank || undefined}
          aria-describedby={blank ? needId : undefined}
        >
          <span aria-hidden="true">+</span>
        </button>
        {blank && <span id={needId} className="sr-only">Write a thought first.</span>}
      </div>

      {count > 0 && (
        <p style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 20 }}>
          {count} thought{count !== 1 ? 's' : ''} placed on the stream.
        </p>
      )}

      {count >= 1 && (
        <button
          className="btn btn-primary w-full"
          onClick={() => setDone(true)}
        >
          Complete practice
        </button>
      )}
    </div>
  );
}
