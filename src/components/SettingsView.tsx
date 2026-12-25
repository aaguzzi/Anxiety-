import { MouseEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Settings } from '../types';
import { applyReminder, remindersSupported, ReminderResult } from '../lib/reminders';
import { formatTime12 } from '../lib/dates';
import CrisisLines from './CrisisLines';
import { dialProblem, readDial, showDial } from '../lib/phone';
import MeditationSettings from './MeditationSettings';
import { AppUpdate } from '../lib/update';
import { APP_VERSION_NAME } from '../version';
import { NEAR_PX, useTapHold } from '../lib/taps';

export const PRIVACY_URL = 'https://d2l5gmsioco5hq.cloudfront.net/privacy.html';

interface Props {
  settings: Settings;
  onChange: (update: (prev: Settings) => Settings) => void;
  onDeleteAll: () => void;
  /** Scroll straight to the API key field. */
  focusKey?: boolean;
  update?: AppUpdate | null;
  onOpenVoice: () => void;
  onClose: () => void;
}

export default function SettingsView({ settings, onChange, onDeleteAll, focusKey, update, onOpenVoice, onClose }: Props) {
  const [status, setStatus] = useState<ReminderResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const supported = remindersSupported();

  useEffect(() => {
    if (focusKey) document.getElementById('custom-meditations')?.scrollIntoView();
  }, [focusKey]);

  async function updateReminder(enabled: boolean, time: string) {
    setBusy(true);
    try {
      const result = await applyReminder(enabled, time);
      setStatus(result);
      onChange(prev => ({ ...prev, reminderEnabled: result === 'scheduled', reminderTime: time }));
    } finally {
      setBusy(false);
    }
  }

  const statusText =
    status === 'denied' ? 'Notifications are blocked. Turn them on in Android Settings → Apps → Anxiety Companion → Notifications.'
    : settings.reminderEnabled ? `Reminder set for ${formatTime12(settings.reminderTime)} every day.`
    : 'Off';
  // The contact's number: dialled as written when it is one number, or what to change when it is not
  // (the person changes it; nothing is put in the field for them).
  const dial = readDial(settings.contactPhone);
  const phoneRef = useRef<HTMLInputElement>(null);
  // The keyboard is up while the number is typed or pasted, and the warning comes under the field:
  // when it first shows (it did not before this change), its first line is brought into view above
  // the keyboard, by as little as that takes, the field's top kept under the top bar. Not the rest of
  // it (at large text it can't be in view with the field): it is there once the keyboard is put away.
  // Later changes, while it shows, move nothing.
  const warned = !!dial && !dial.ok;
  const warnRef = useRef<HTMLParagraphElement>(null);
  const wasWarned = useRef(warned);
  useLayoutEffect(() => {
    const before = wasWarned.current;
    wasWarned.current = warned;
    const field = phoneRef.current, warn = warnRef.current;
    if (!warned || before || !field || !warn || document.activeElement !== field) return;
    const scroller = field.closest<HTMLElement>('.settings-scroll');
    if (!scroller) return;
    const lines = document.createRange();
    lines.selectNodeContents(warn);
    const first = lines.getClientRects()[0];
    if (!first) return;
    const vv = window.visualViewport;
    const view = scroller.getBoundingClientRect();
    const bottom = Math.min(view.bottom, vv ? vv.offsetTop + vv.height : window.innerHeight);
    const need = first.bottom + 4 - bottom; // with a little of the warning's own padding under it
    const room = field.getBoundingClientRect().top - view.top; // the field's top stays under the top bar
    if (need > 0 && room > 0) scroller.scrollTop += Math.min(need, room);
  }, [warned]);

  // 'Delete all my data' asks first, in its place: what it erases, then 'Yes, delete everything' and
  // Cancel, in view (when they would come below the screen's bottom or the keyboard, the screen goes
  // up as far as that takes), and focus on Cancel, the way out, which says what it is for (the words
  // above). The screen never brings 'Yes, delete everything' where the finger was: when going up just
  // enough would, it goes up until Cancel is there. A quick second tap there takes nothing anyway
  // (useTapHold), nor one where Cancel was, as 'Delete all my data' comes back above it; focus goes
  // back to it.
  const deleteRef = useRef<HTMLButtonElement>(null);
  const askRef = useRef<HTMLDivElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const deleteTap = useRef<{ finger: boolean; y: number } | null>(null);
  const tapHold = useTapHold();
  const askDelete = (e: MouseEvent, ask: boolean) => {
    tapHold.moved(e);
    deleteTap.current = { finger: e.detail > 0, y: e.clientY };
    setConfirmDelete(ask);
  };
  useLayoutEffect(() => {
    const tap = deleteTap.current;
    deleteTap.current = null;
    if (!tap) return;
    if (!confirmDelete) {
      deleteRef.current?.focus({ preventScroll: tap.finger });
      return;
    }
    const ask = askRef.current, yes = yesRef.current, cancel = cancelRef.current;
    const scroller = ask?.closest<HTMLElement>('.settings-scroll');
    if (!ask || !yes || !cancel || !scroller) return;
    cancel.focus({ preventScroll: tap.finger });
    const vv = window.visualViewport;
    const floor = Math.min(scroller.getBoundingClientRect().bottom, vv ? vv.offsetTop + vv.height : window.innerHeight) - 8;
    let up = ask.getBoundingClientRect().bottom - floor;
    if (up <= 0) return;
    if (tap.finger && tap.y + up > yes.getBoundingClientRect().top - NEAR_PX) {
      const c = cancel.getBoundingClientRect();
      up = Math.max(up, c.top + c.height / 2 - tap.y);
    }
    scroller.scrollTop += Math.ceil(up);
  }, [confirmDelete]);

  return (
    <div className="exercise-overlay" {...tapHold.hold}>
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          <button className="back-btn" onClick={onClose} aria-label="Go back">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M19 12H5M12 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        <div className="exercise-scroll settings-scroll">
          <div className="exercise-title mb-6">Settings</div>

          <div className="settings-section">
            <div className="section-label">Daily reminder</div>
            <div className="card settings-card">
              {supported ? (
                <>
                  <div className="settings-row">
                    <div>
                      <div className="settings-row-title">Recentering reminder</div>
                      <div className="settings-row-sub">{statusText}</div>
                    </div>
                    <button
                      role="switch"
                      aria-checked={settings.reminderEnabled}
                      aria-label="Daily reminder"
                      className={`switch ${settings.reminderEnabled ? 'on' : ''}`}
                      disabled={busy}
                      onClick={() => updateReminder(!settings.reminderEnabled, settings.reminderTime)}
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>
                  <div className="settings-row settings-row-wrap">
                    <label className="settings-row-title" htmlFor="reminder-time">Time</label>
                    <input
                      id="reminder-time"
                      type="time"
                      className="time-input"
                      value={settings.reminderTime}
                      disabled={busy}
                      onChange={e => e.target.value && updateReminder(settings.reminderEnabled, e.target.value)}
                    />
                  </div>
                </>
              ) : (
                <div className="settings-row-sub">Daily reminders are available in the Android app.</div>
              )}
            </div>
          </div>

          <MeditationSettings settings={settings} onChange={onChange} onOpenVoice={onOpenVoice} />

          <div className="settings-section">
            <div className="section-label">Trusted contact</div>
            <div className="card settings-card">
              <div className="settings-row-sub mb-4">Someone you can call from the SOS screen.</div>
              <input
                type="text"
                className="form-input w-full mb-4"
                placeholder="Name"
                aria-label="Name"
                maxLength={60}
                value={settings.contactName}
                onChange={e => { const v = e.target.value; onChange(prev => ({ ...prev, contactName: v })); }}
              />
              <input
                ref={phoneRef}
                type="tel"
                className="form-input w-full"
                placeholder="Phone number"
                aria-label="Phone number"
                aria-describedby={dial ? (dial.ok ? 'contact-dial' : 'contact-warn') : undefined}
                maxLength={48}
                value={settings.contactPhone}
                onChange={e => { const v = e.target.value; onChange(prev => ({ ...prev, contactPhone: v })); }}
              />
              {/* What SOS will dial, as it is written, so it is checked now and not in a crisis. */}
              {dial?.ok && (
                <div id="contact-dial" className="settings-row-sub mt-2 contact-dial">
                  Will dial: <strong>{showDial(settings.contactPhone)}</strong>
                </div>
              )}
              {/* Anything but one phone number is not dialled: say what to change, plainly (never a part
                  to delete). The person's own edit then shows in 'Will dial'. */}
              {dial && !dial.ok && <p id="contact-warn" ref={warnRef} className="contact-warn">{dialProblem(settings.contactPhone)}</p>}
            </div>
          </div>

          <div className="settings-section">
            <div className="section-label">Crisis support</div>
            <CrisisLines />
          </div>

          <div className="settings-section">
            <div className="section-label">Your data</div>
            <div className="card settings-card">
              <p className="settings-row-sub mb-4">
                Everything you enter stays on this device and is not included in cloud backups.
              </p>
              <a className="btn btn-outline w-full mb-4" href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">
                Privacy policy
              </a>
              {!confirmDelete ? (
                <button ref={deleteRef} className="btn btn-ghost w-full danger-text" onClick={e => askDelete(e, true)}>
                  Delete all my data
                </button>
              ) : (
                <div ref={askRef} className="delete-confirm">
                  <p id="delete-what" className="settings-row-sub mb-4">
                    This permanently erases your check-ins, notes, practice history, saved meditations, API key and settings. It can't be undone.
                  </p>
                  <button ref={yesRef} className="btn btn-outline w-full danger-text danger-border" aria-describedby="delete-what" onClick={onDeleteAll}>Yes, delete everything</button>
                  <button ref={cancelRef} className="btn btn-ghost w-full mt-4" aria-describedby="delete-what" onClick={e => askDelete(e, false)}>Cancel</button>
                </div>
              )}
            </div>
          </div>

          <div className="settings-section">
            <div className="section-label">About</div>
            <div className="card settings-card">
              <p className="settings-row-sub">
                Anxiety Companion offers self-help practices inspired by mindfulness and acceptance-based approaches.
                It is not a substitute for professional care, diagnosis, or treatment.
              </p>
              <p className="settings-row-sub mt-4">Version {APP_VERSION_NAME}</p>
              {update && (
                <a className="btn btn-primary w-full mt-4" href={update.url} target="_blank" rel="noopener noreferrer">
                  Download version {update.versionName}
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
