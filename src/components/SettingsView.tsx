import { useEffect, useState } from 'react';
import { Settings } from '../types';
import { applyReminder, remindersSupported, ReminderResult } from '../lib/reminders';
import { formatTime12 } from '../lib/dates';
import CrisisLines from './CrisisLines';
import { canDial, dialNote, dialWarning, noDialNote, showDial } from '../lib/phone';
import MeditationSettings from './MeditationSettings';
import { AppUpdate } from '../lib/update';
import { APP_VERSION_NAME } from '../version';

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
  const warning = settings.contactPhone.trim() ? dialWarning(settings.contactPhone) : '';

  return (
    <div className="exercise-overlay">
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          <button className="back-btn" onClick={onClose} aria-label="Go back">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M19 12H5M12 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        <div className="exercise-scroll">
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
                type="tel"
                className="form-input w-full"
                placeholder="Phone number"
                aria-label="Phone number"
                aria-describedby={settings.contactPhone.trim() ? `contact-dial${warning ? ' contact-warn' : ''}` : undefined}
                maxLength={48}
                value={settings.contactPhone}
                onChange={e => { const v = e.target.value; onChange(prev => ({ ...prev, contactPhone: v })); }}
              />
              {/* What SOS will dial, so a number written with an extension or two numbers is checked now, not in a crisis. */}
              {settings.contactPhone.trim() && (
                <div id="contact-dial" className="settings-row-sub mt-2">
                  {canDial(settings.contactPhone)
                    ? <>Will dial: <strong>{showDial(settings.contactPhone)}</strong>{dialNote(settings.contactPhone) && <> · {dialNote(settings.contactPhone)}</>}</>
                    : noDialNote(settings.contactPhone)}
                </div>
              )}
              {/* Anything but one plain number (hours, a name, a second number) may not dial as meant: say so, plainly. */}
              {warning && <p id="contact-warn" className="contact-warn">{warning}</p>}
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
                <button className="btn btn-ghost w-full danger-text" onClick={() => setConfirmDelete(true)}>
                  Delete all my data
                </button>
              ) : (
                <div className="delete-confirm">
                  <p className="settings-row-sub mb-4">
                    This permanently erases your check-ins, notes, practice history, saved meditations, API key and settings. It can't be undone.
                  </p>
                  <button className="btn btn-outline w-full danger-text danger-border" onClick={onDeleteAll}>Yes, delete everything</button>
                  <button className="btn btn-ghost w-full mt-4" onClick={() => setConfirmDelete(false)}>Cancel</button>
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
