import MainAction from './MainAction';

interface Props {
  onAccept: () => void;
}

export default function WelcomeSheet({ onAccept }: Props) {
  return (
    // A modal layer over the tabs, named by its title, which has focus as it opens (lib/layers.ts).
    <div className="exercise-overlay welcome-overlay" role="dialog" aria-modal="true" aria-labelledby="welcome-title" data-layer="welcome">
      {/* Holds the top-right corner for the SOS pill (App.tsx), as on every other screen, so the
          words never scroll under it. */}
      <div className="exercise-top-bar welcome-top-bar" />
      <div className="exercise-scroll welcome-scroll">
        <span className="welcome-icon" aria-hidden="true">🌿</span>
        <div className="exercise-title" id="welcome-title" data-layer-title>Welcome</div>
        <p className="welcome-text">
          Anxiety Companion offers short self-help practices drawn from mindfulness and acceptance-based approaches.
        </p>
        <p className="welcome-text">
          It is <strong>not</strong> a substitute for professional care, diagnosis or treatment.
        </p>
        <p className="welcome-text">Everything you enter stays on this device.</p>

        {/* Where it always was under the words. Where large text puts it below the screen, held at
            its bottom once the words are clear of it, with a sign that the screen goes on until then
            (MainAction). */}
        <MainAction gap={16}>
          <button className="btn btn-primary w-full" onClick={onAccept}>Get started</button>
        </MainAction>
      </div>
    </div>
  );
}
