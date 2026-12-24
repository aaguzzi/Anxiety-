import { ExerciseProps } from '../../types';
import CompletionScreen, { StepBack, useStepStart, WaitingButton } from './CompletionScreen';
import { useDraft } from './draft';
import { useHyphenated } from '../../hooks/useHyphenated';
import AnswerField from './AnswerField';

const DOMAINS = [
  { id: 'relationships', emoji: '💞', name: 'Relationships' },
  { id: 'health', emoji: '🏃', name: 'Health' },
  { id: 'work', emoji: '💼', name: 'Work & Career' },
  { id: 'growth', emoji: '📚', name: 'Personal Growth' },
  { id: 'fun', emoji: '🎨', name: 'Fun & Creativity' },
  { id: 'community', emoji: '🤝', name: 'Community' },
  { id: 'family', emoji: '🏠', name: 'Family' },
  { id: 'spirit', emoji: '✨', name: 'Meaning & Spirit' },
];

// An area's name on its card: where a word in it is wider than the card at large text on a narrow
// phone, it breaks with a hyphen.
function DomainName({ name }: { name: string }) {
  const [ref, shown] = useHyphenated<HTMLSpanElement>(name);
  return <span className="domain-name" ref={ref}>{shown}</span>;
}

export default function ValuesCompass({ onComplete }: ExerciseProps) {
  const [phase, setPhase] = useDraft<'select' | 'intend' | 'done'>('phase', 'select');
  const [selected, setSelected] = useDraft<string[]>('selected', []);
  const [intentions, setIntentions] = useDraft<Record<string, string>>('intentions', {});
  const stepRef = useStepStart<HTMLDivElement>(phase);

  function toggleDomain(id: string) {
    setSelected(prev =>
      prev.includes(id)
        ? prev.filter(d => d !== id)
        : prev.length < 3 ? [...prev, id] : prev
    );
  }

  function setIntention(id: string, val: string) {
    setIntentions(prev => ({ ...prev, [id]: val }));
  }

  const anyIntention = selected.some(id => intentions[id]?.trim());

  if (phase === 'done') {
    const selectedDomains = DOMAINS.filter(d => selected.includes(d.id) && intentions[d.id]?.trim());
    return (
      <CompletionScreen gap={16} actions={<button className="btn btn-primary" onClick={onComplete}>Finish</button>}>
        <span className="completion-icon">🧭</span>
        <div className="completion-title">Compass set.</div>
        <div className="completion-msg user-text">
          {selectedDomains.map(d => (
            <div key={d.id} style={{ marginBottom: 12, textAlign: 'left' }}>
              <strong>{d.emoji} {d.name}:</strong>{' '}
              <span style={{ color: 'var(--text-2)' }}>{intentions[d.id]}</span>
            </div>
          ))}
        </div>
        <p style={{ fontSize: 14, color: 'var(--text-3)', maxWidth: 300, lineHeight: 1.6 }}>
          Let these intentions orient you today — not as pressure, but as a compass.
        </p>
      </CompletionScreen>
    );
  }

  if (phase === 'intend') {
    const selectedDomains = DOMAINS.filter(d => selected.includes(d.id));
    return (
      <div ref={stepRef}>
        <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-1)', marginBottom: 8 }}>Set an intention</div>
        <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 24 }}>
          For each area, write one small intention — not a goal, not a to-do. A direction. Something that reflects what you want to stand for.
        </p>

        <div className="values-intentions">
          {selectedDomains.map((d, i) => {
            // The keyboard's key goes on to the next area's intention, and is Done on the last.
            const next = selectedDomains[i + 1];
            return (
              <div className="intention-row" key={d.id}>
                <label className="intention-label" htmlFor={`intention-${d.id}`}>{d.emoji} {d.name}</label>
                <AnswerField
                  id={`intention-${d.id}`}
                  className="intention-input"
                  placeholder="I value…"
                  value={intentions[d.id] ?? ''}
                  onValue={v => setIntention(d.id, v)}
                  enterKeyHint={next ? 'next' : 'done'}
                  onEnter={next ? () => document.getElementById(`intention-${next.id}`)?.focus() : undefined}
                />
              </div>
            );
          })}
        </div>

        <WaitingButton ready={anyIntention} need="Write at least one intention to continue." onClick={() => setPhase('done')}>
          Set my compass
        </WaitingButton>
        <StepBack onClick={() => setPhase('select')} />
      </div>
    );
  }

  return (
    <div ref={stepRef}>
      <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-1)', marginBottom: 8 }}>Choose up to 3 areas</div>
      <p style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.6, marginBottom: 20 }}>
        Select the life areas that matter most to you right now — or that anxiety is most affecting.
      </p>

      <div className="values-domains">
        {DOMAINS.map(d => (
          <button
            type="button"
            key={d.id}
            className={`domain-card ${selected.includes(d.id) ? 'selected' : ''}`}
            aria-pressed={selected.includes(d.id)}
            onClick={() => toggleDomain(d.id)}
          >
            <span className="domain-emoji" aria-hidden="true">{d.emoji}</span>
            <DomainName name={d.name} />
          </button>
        ))}
      </div>

      <WaitingButton ready={selected.length > 0} need="Choose at least one area to continue." onClick={() => setPhase('intend')}>
        {selected.length > 0 ? `Continue with ${selected.length} area${selected.length !== 1 ? 's' : ''}` : 'Continue'}
      </WaitingButton>
    </div>
  );
}
