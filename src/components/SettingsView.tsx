import { MouseEvent, MutableRefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Settings } from '../types';
import { applyReminder, remindersSupported, ReminderResult } from '../lib/reminders';
import { formatTime12 } from '../lib/dates';
import CrisisLines from './CrisisLines';
import { dialProblem, dialUnfinished, readDial, showDial } from '../lib/phone';
import MeditationSettings from './MeditationSettings';
import AnswerField from './exercises/AnswerField';
import { AppUpdate } from '../lib/update';
import { APP_VERSION_NAME } from '../version';
import { NEAR_PX, NO_TAP, TapAt, tapAt, useTapHold } from '../lib/taps';

export const PRIVACY_URL = 'https://d2l5gmsioco5hq.cloudfront.net/privacy.html';

/** Where Settings was when it opened Voice & sounds: 'Open Voice & sounds' that far below the top of
    the screen, and whether a finger (or a mouse) pressed it. */
export interface SettingsPlace { top: number; finger: boolean }

// How long typing in the phone field stops before what is wrong with the number is said of what more
// typing may still make one number.
const TYPING_PAUSE_MS = 1000;

interface Props {
  settings: Settings;
  onChange: (update: (prev: Settings) => Settings) => void;
  onDeleteAll: () => void;
  /** Scroll straight to the API key field. */
  focusKey?: boolean;
  update?: AppUpdate | null;
  onOpenVoice: (place: SettingsPlace) => void;
  /** Coming back from Voice & sounds: where Settings was then (taken, once, as Settings opens). */
  returnTo?: MutableRefObject<SettingsPlace | null>;
  onClose: () => void;
  /** What Settings does first with the phone's Back, if anything (returns true): while 'Delete all my
      data' asks, Back is Cancel. Otherwise Back closes Settings (App.tsx). */
  backRef?: MutableRefObject<(() => boolean) | null>;
}

export default function SettingsView({ settings, onChange, onDeleteAll, focusKey, update, onOpenVoice, returnTo, onClose, backRef }: Props) {
  const [status, setStatus] = useState<ReminderResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const supported = remindersSupported();

  useEffect(() => {
    if (focusKey) document.getElementById('custom-meditations')?.scrollIntoView();
  }, [focusKey]);

  // Back from Voice & sounds, Settings is where it was, 'Open Voice & sounds' where it was on the
  // screen and focused (as Settings is drawn again, what is above it may have changed: the reminder's
  // status), so the person goes on from there; a screen reader, from that button.
  const scrollRef = useRef<HTMLDivElement>(null);
  const openVoice = (e: MouseEvent<HTMLButtonElement>) => {
    const scroller = scrollRef.current;
    onOpenVoice({ top: scroller ? e.currentTarget.getBoundingClientRect().top - scroller.getBoundingClientRect().top : 0, finger: e.detail > 0 });
  };
  useLayoutEffect(() => {
    const place = returnTo?.current, scroller = scrollRef.current, button = document.getElementById('open-voice');
    if (!returnTo || !place || !scroller || !button) return;
    returnTo.current = null;
    scroller.scrollTop += button.getBoundingClientRect().top - scroller.getBoundingClientRect().top - place.top;
    button.focus({ preventScroll: place.finger });
  }, []);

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
  // (the person changes it; nothing is put in the field for them). The field shows all of it, a line
  // more for each line it wraps onto (AnswerField), so a note written after the number is in view.
  const dial = readDial(settings.contactPhone);
  const phoneRef = useRef<HTMLTextAreaElement | null>(null);
  // While the number is typed, what is wrong is not said of what more typing may still make one
  // number ('(416', '416-555-0199 ex', a 2-digit start), until the typing stops for TYPING_PAUSE_MS
  // or the field is left.
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(typingTimer.current), []);
  const typePhone = (v: string) => {
    window.clearTimeout(typingTimer.current);
    setTyping(true);
    typingTimer.current = window.setTimeout(() => setTyping(false), TYPING_PAUSE_MS);
    onChange(prev => ({ ...prev, contactPhone: v }));
  };
  const leavePhone = () => {
    window.clearTimeout(typingTimer.current);
    setTyping(false);
  };
  // For a screen reader, what the card now says of the number (the warning, or 'Will dial: …'; nothing
  // for an empty field), in one status node there from the start: written as the warning shows, when
  // typing stops for TYPING_PAUSE_MS or the field is left, never at each key (TalkBack says each key
  // as it is typed), and only when it says something new. Not as Settings opens: nothing has changed.
  const [cardSays, setCardSays] = useState('');
  const wasTyping = useRef(false);
  useEffect(() => {
    const was = wasTyping.current;
    wasTyping.current = typing;
    if (typing || !was) return;
    setCardSays(!dial ? '' : dial.ok ? `Will dial: ${showDial(settings.contactPhone)}` : dialProblem(settings.contactPhone));
  }, [typing]); // eslint-disable-line react-hooks/exhaustive-deps
  // The keyboard is up while the number is typed or pasted, and the warning comes under the field:
  // when it first shows (it did not before this change), its first line is brought into view above
  // the keyboard, by as little as that takes, the field's top kept under the top bar. Not the rest of
  // it (at large text it can't be in view with the field): it is there once the keyboard is put away.
  // Later changes, while it shows, move nothing.
  const warned = !!dial && !dial.ok && !(typing && dialUnfinished(settings.contactPhone));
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
  // Cancel, all in view (when they would come below the screen's bottom or the keyboard, the screen
  // goes up as far as that takes, but not so far that the first line of what it erases goes above the
  // screen's top, unless the question is taller than the screen), and focus on Cancel, the way out,
  // which says what it is for (the words above). After a finger's tap, no part of 'Yes, delete
  // everything' is ever within NEAR_PX of where the finger was, wherever the button was and however
  // the words wrap: where it would be, the screen goes up until Cancel is under the finger and Yes is
  // NEAR_PX above it, or, where that would take the first line off the top, down until Yes is NEAR_PX
  // below it; where neither fits (a short screen at large text), Cancel under the finger, and the
  // first lines go above the top. If the screen cannot go up that far (the end of Settings), it is
  // given the room at its end while the question shows. And so it stays while the question shows,
  // whatever happens to the screen's size: the keyboard going down (the web view growing back, which
  // would bring the end of Settings up and the question down with it) or the phone turned, it keeps
  // its scroll, given room at its end for that, before anything is drawn, so nothing moves; and should
  // Yes come within NEAR_PX of the finger's place anyway, the question is placed again as above.
  // A quick second tap there takes nothing anyway (useTapHold), nor one where Cancel was, as 'Delete
  // all my data' comes back above it; focus goes back to it. And whatever comes where the finger was,
  // and however long after, Yes takes no finger's tap at all until a finger has touched the screen
  // NEAR_PX or more from that place since the question opened (`asked`, cleared then): a tap again
  // where the first was, however late, because the first seemed only to put the keyboard away or
  // nothing seemed to happen, never erases; a tap on Yes itself, away from there, is taken at once.
  // A keyboard's or a screen reader's is never held. The phone's Back while it asks is Cancel.
  const deleteRef = useRef<HTMLButtonElement>(null);
  const askRef = useRef<HTMLDivElement>(null);
  const whatRef = useRef<HTMLParagraphElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const deleteTap = useRef<{ finger: boolean; y: number } | null>(null);
  const asked = useRef<TapAt>(NO_TAP);
  const roomMade = useRef<HTMLElement | null>(null);
  const tapHold = useTapHold();
  const askDelete = (e: MouseEvent | null, ask: boolean) => {
    if (e) tapHold.moved(e);
    deleteTap.current = { finger: !!e && e.detail > 0, y: e ? e.clientY : 0 };
    asked.current = ask && e ? tapAt(e) : NO_TAP;
    setConfirmDelete(ask);
  };
  // A finger's tap on Yes is held while the finger has touched nowhere else since the question opened.
  const yesHeld = (e: MouseEvent) => e.detail > 0 && asked.current !== NO_TAP;
  useEffect(() => {
    if (!confirmDelete || !backRef) return;
    const back = () => { askDelete(null, false); return true; };
    backRef.current = back;
    return () => { if (backRef.current === back) backRef.current = null; };
  });
  // Where the question goes (see above), from the screen as it is laid out now: after a finger's tap
  // at `tap.y`, Yes NEAR_PX or more from it.
  const placeQuestion = (tap: { finger: boolean; y: number }) => {
    const ask = askRef.current, what = whatRef.current, yes = yesRef.current, cancel = cancelRef.current;
    const scroller = ask?.closest<HTMLElement>('.settings-scroll');
    if (!ask || !what || !yes || !cancel || !scroller) return;
    const view = scroller.getBoundingClientRect();
    const vv = window.visualViewport;
    const floor = Math.min(view.bottom, vv ? vv.offsetTop + vv.height : window.innerHeight) - 8;
    const w = what.getBoundingClientRect(), y = yes.getBoundingClientRect(), c = cancel.getBoundingClientRect();
    // How far the screen goes up (down, below 0): at least `least`, for Cancel above the floor; at most
    // `most`, for the first line at or below the screen's top (when the whole question fits).
    const least = c.bottom - floor;
    const fits = c.bottom - w.top <= floor - view.top;
    const most = fits ? w.top - view.top : Infinity;
    const room = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
    const down = -scroller.scrollTop;
    let up = fits ? Math.min(Math.max(0, least), most) : least;
    // NEAR_PX, and the pixel the click's place may have been rounded by.
    const near = NEAR_PX + 1;
    const clear = (u: number) => !tap.finger || y.bottom - u <= tap.y - near || y.top - u >= tap.y + near;
    if (!clear(up)) {
      // Cancel under the finger, Yes NEAR_PX or more above it: Cancel's middle under the finger, or
      // (where that would take the first line off the top) as little higher as puts Yes NEAR_PX above.
      const above = Math.max(up, y.bottom + near - tap.y);
      const middle = Math.max(above, c.top + c.height / 2 - tap.y);
      // Yes NEAR_PX below the finger (Cancel then down to the screen's very bottom, if need be).
      const below = y.top - near - tap.y;
      const fine = (u: number) => u <= most && u <= room && y.top - u >= view.top;
      if (fine(middle)) up = middle;
      else if (fine(above)) up = above;
      else if (below >= least - 8 && below >= down) up = below;
      else up = above;
    }
    if (up > room) {
      // The end of Settings (or all of it fits on the screen): room after it for the screen to go up
      // that far, while the question shows.
      const last = scroller.lastElementChild;
      if (last) {
        const end = last.getBoundingClientRect().bottom + parseFloat(getComputedStyle(last).marginBottom) - view.top - scroller.clientTop + scroller.scrollTop;
        const pad = Math.ceil(scroller.scrollTop + up + scroller.clientHeight - end);
        if (pad > parseFloat(getComputedStyle(scroller).paddingBottom)) {
          scroller.style.paddingBottom = `${pad}px`;
          roomMade.current = scroller;
        }
      }
    }
    // Whole pixels, rounded away from the finger.
    if (up !== 0) scroller.scrollTop += up > 0 ? Math.ceil(up) : Math.floor(up);
  };
  useLayoutEffect(() => {
    const tap = deleteTap.current;
    deleteTap.current = null;
    if (!tap) return;
    if (!confirmDelete) {
      if (roomMade.current) roomMade.current.style.paddingBottom = '';
      roomMade.current = null;
      deleteRef.current?.focus({ preventScroll: tap.finger });
      return;
    }
    cancelRef.current?.focus({ preventScroll: true });
    placeQuestion(tap);
  }, [confirmDelete]);
  // While it asks: a finger touching the screen NEAR_PX or more from where the question was opened
  // lets Yes take a finger's tap (see above); and the screen keeps its scroll as it changes size.
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!confirmDelete || !scroller) return;
    const touched = (e: PointerEvent) => {
      const a = asked.current;
      if (a !== NO_TAP && Math.hypot(e.clientX - a.x, e.clientY - a.y) >= NEAR_PX) asked.current = NO_TAP;
    };
    // The scroll it has at its height (a scroll that comes with a change of height is the screen's,
    // not the person's).
    let height = scroller.clientHeight;
    let kept = scroller.scrollTop;
    const resized = () => {
      const h = scroller.clientHeight;
      if (h === height) return;
      height = h;
      const pad = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
      const short = kept + h - scroller.scrollHeight;
      if (short > 0) {
        scroller.style.paddingBottom = `${Math.ceil(pad + short)}px`;
        roomMade.current = scroller;
      }
      if (scroller.scrollTop !== kept) scroller.scrollTop = kept;
      // Yes kept clear of the finger's place (were it brought there anyway: the words wrapping anew).
      const a = asked.current, yes = yesRef.current?.getBoundingClientRect();
      if (a !== NO_TAP && yes && yes.bottom > a.y - NEAR_PX - 1 && yes.top < a.y + NEAR_PX + 1) placeQuestion({ finger: true, y: a.y });
      kept = scroller.scrollTop;
    };
    const scrolled = () => {
      if (scroller.clientHeight !== height) resized();
      else kept = scroller.scrollTop;
    };
    // Before anything is drawn at the new size (a ResizeObserver's turn), and from the window's and
    // the visual viewport's resize where that comes first.
    const observer = new ResizeObserver(resized);
    observer.observe(scroller);
    const vv = window.visualViewport;
    window.addEventListener('pointerdown', touched, true);
    window.addEventListener('resize', resized);
    vv?.addEventListener('resize', resized);
    scroller.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('pointerdown', touched, true);
      window.removeEventListener('resize', resized);
      vv?.removeEventListener('resize', resized);
      scroller.removeEventListener('scroll', scrolled);
    };
  }, [confirmDelete]);

  return (
    // A modal layer, named by its title, which has focus as it opens (lib/layers.ts).
    <div className="exercise-overlay" role="dialog" aria-modal="true" aria-labelledby="settings-title" data-layer="settings" {...tapHold.hold}>
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          <button className="back-btn" onClick={onClose} aria-label="Go back">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M19 12H5M12 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        <div ref={scrollRef} className="exercise-scroll settings-scroll">
          <div className="exercise-title mb-6" id="settings-title" data-layer-title>Settings</div>

          <div className="settings-section">
            <div className="section-label">Daily reminder</div>
            <div className="card settings-card">
              {supported ? (
                <>
                  <div className="settings-row settings-row-switch">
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

          <MeditationSettings settings={settings} onChange={onChange} onOpenVoice={openVoice} />

          <div className="settings-section">
            <div className="section-label">Trusted contact</div>
            <div className="card settings-card">
              <div className="settings-row-sub mb-4">Someone you can call from the SOS screen.</div>
              {/* As the phone field, all of the name shows, a line taller for each line it wraps onto:
                  the warning sends notes here. Enter goes on to the number. */}
              <AnswerField
                className="form-input w-full mb-4"
                placeholder="Name"
                aria-label="Name"
                enterKeyHint="next"
                maxLength={60}
                value={settings.contactName}
                onValue={v => onChange(prev => ({ ...prev, contactName: v }))}
                onEnter={() => phoneRef.current?.focus()}
              />
              <AnswerField
                fieldRef={phoneRef}
                inputMode="tel"
                autoComplete="tel"
                spellCheck={false}
                className="form-input w-full"
                placeholder="Phone number"
                aria-label="Phone number"
                aria-describedby={dial?.ok ? 'contact-dial' : warned ? 'contact-warn' : undefined}
                maxLength={48}
                value={settings.contactPhone}
                onValue={typePhone}
                onBlur={leavePhone}
              />
              {/* What SOS will dial, as it is written, so it is checked now and not in a crisis. */}
              {dial?.ok && (
                <div id="contact-dial" className="settings-row-sub mt-2 contact-dial">
                  Will dial: <strong>{showDial(settings.contactPhone)}</strong>
                </div>
              )}
              {/* Anything but one phone number is not dialled: say what to change, plainly (never a part
                  to delete). The person's own edit then shows in 'Will dial'. */}
              {warned && <p id="contact-warn" ref={warnRef} className="contact-warn">{dialProblem(settings.contactPhone)}</p>}
              <p className="sr-only" role="status" aria-atomic="true">{cardSays}</p>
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
                  <p id="delete-what" ref={whatRef} className="settings-row-sub mb-4">
                    This permanently erases your check-ins, notes, practice history, saved meditations, API key and settings. It can't be undone.
                  </p>
                  <button
                    ref={yesRef}
                    className="btn btn-outline w-full danger-text danger-border"
                    aria-describedby="delete-what"
                    onMouseDown={e => { if (yesHeld(e)) e.preventDefault(); }}
                    onClick={e => { if (!yesHeld(e)) onDeleteAll(); }}
                  >
                    Yes, delete everything
                  </button>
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
