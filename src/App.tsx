import { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Tab, Exercise, CheckinEntry, PracticeHistory, Settings, Meditation, MeditationSetup } from './types';
import { useLocalStorage } from './hooks/useLocalStorage';
import { localDateKey } from './lib/dates';
import { cancelReminder } from './lib/reminders';
import { clearVoiceCache, dropOutdatedVoiceCache, InstalledModels, installedModels, voiceOption } from './lib/voice';
import { activeSounds, applySounds } from './lib/sounds';
import { clearPosition } from './lib/positions';
import { AppUpdate, checkForUpdate } from './lib/update';
import { DEFAULT_SETUP, generateMeditation, ScriptError } from './lib/meditationScript';
import Navigation from './components/Navigation';
import Home from './components/Home';
import CheckIn, { CheckinDraft } from './components/CheckIn';
import Toolbox from './components/Toolbox';
import ExerciseModal from './components/ExerciseModal';
import SOSFlow from './components/SOSFlow';
import { LONG_HOLD_MS, NEAR_PX, NO_TAP, SECOND_TAP_MS, STEP_AGAIN_MS, TapAt, tapTime } from './lib/taps';
import { focusQuietly, tabStart, underTopLayer, useModalLayers } from './lib/layers';
import SettingsView, { SettingsPlace } from './components/SettingsView';
import HistoryView from './components/HistoryView';
import WelcomeSheet from './components/WelcomeSheet';
import Meditate from './components/Meditate';
import MeditationPlayer from './components/MeditationPlayer';
import VoicePanel from './components/VoicePanel';

const STORAGE_KEYS = [
  'anxiety-companion', 'ac-checkins', 'ac-history', 'ac-settings', 'ac-meditations', 'ac-med-positions', 'ac-voice-engine',
];

const defaultSettings: Settings = {
  reminderEnabled: false,
  reminderTime: '08:00',
  contactName: '',
  contactPhone: '',
  onboarded: false,
  anthropicKey: '',
  voiceChoice: 'auto',
  voiceBench: null,
  speechSpeed: 0.75,
  pauseScale: 1,
  voiceQuality: 'best',
  voiceSoftness: 0.3,
  voiceSpace: 0,
  sounds: {},
  meditationSetup: DEFAULT_SETUP,
};

type Overlay = 'none' | 'settings' | 'history' | 'voice';

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [activeExercise, setActiveExercise] = useState<Exercise | null>(null);
  const [overlay, setOverlay] = useState<Overlay>('none');
  // SOS, over whatever shows: a tab, an exercise (paused under it), Settings, the history, Voice & sounds
  // (kept under it as they were: their scroll, their state, what was typed), each there again as SOS
  // closes. Not over the player, nor Voice & sounds opened from it: SOS closes them, as their voice and
  // sounds cannot go on under it. Nor over Welcome, whose place it takes (as it closes, Welcome again).
  const [sos, setSOS] = useState(false);
  const [checkins, setCheckins] = useLocalStorage<CheckinEntry[]>('ac-checkins', []);
  const [history, setHistory] = useLocalStorage<PracticeHistory>('ac-history', {});
  const [settings, setSettings] = useLocalStorage<Settings>('ac-settings', defaultSettings);
  const [meditations, setMeditations] = useLocalStorage<Meditation[]>('ac-meditations', []);
  const [activeMeditation, setActiveMeditation] = useState<Meditation | null>(null);
  const [writing, setWriting] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [focusKey, setFocusKey] = useState(false);
  // Voice & sounds can be opened from Settings; closing it goes back there, to where Settings was
  // (settingsReturn, taken by Settings as it opens again).
  const [voiceFromSettings, setVoiceFromSettings] = useState<SettingsPlace | null>(null);
  const settingsReturn = useRef<SettingsPlace | null>(null);
  // The meditation behind Voice & sounds has lines queued for the voice that a sample must not cancel.
  // Only the player knows; the other ways in (Meditate's card, Settings: out of reach under the player,
  // as what is under a screen is inert, lib/layers.ts) assume there are.
  const [voiceKeepsQueue, setVoiceKeepsQueue] = useState(false);
  const screenRef = useRef<HTMLDivElement>(null);
  const [update, setUpdate] = useState<AppUpdate | null>(null);
  // SOS closes at once, and what it closes back onto is under the finger: a quick second tap on 'Close
  // SOS' or 'Done', as in a panic or because the screen seemed not to change, would open a card of a
  // scrolled tab (an exercise, a meditation that starts to speak), close the exercise or go on in it,
  // put a text field's keyboard up, or step the check-in back. So for a moment after SOS closes
  // (SECOND_TAP_MS, from the tap that closed it; from the phone's Back, from when it is handled) the
  // app takes no tap anywhere but on the SOS pill, which opens SOS again at once. A tap is taken or not
  // as a whole, by when it began: its touch (pointerdown) and the focus a text field would take from it
  // (mousedown) as well as its click, which comes when the finger lifts. Nothing else waits: SOS's own
  // 'Close SOS', 'Call 988' and 'Call 911' are not under this (SOS is closed while it holds, and opening
  // it again ends it), and scrolling is never held. A scale (the check-in's level) moves with the touch
  // itself, before any of those: it takes no touch meanwhile (.tap-hold).
  const sosClosedAt = useRef(-Infinity);
  const touchAt = useRef(-Infinity);
  const [tapHold, setTapHold] = useState(false);
  const tapHoldTimer = useRef(0);
  const closeSOS = useCallback((tap?: { timeStamp: number }) => {
    const at = sosClosedAt.current = tap ? tapTime(tap) : performance.now();
    setSOS(false);
    setTapHold(true);
    window.clearTimeout(tapHoldTimer.current);
    tapHoldTimer.current = window.setTimeout(() => setTapHold(false), Math.max(0, at + SECOND_TAP_MS - performance.now()));
  }, []);
  const openSOS = useCallback(() => {
    sosClosedAt.current = -Infinity;
    window.clearTimeout(tapHoldTimer.current);
    setTapHold(false);
    setSOS(true);
  }, []);
  useEffect(() => () => window.clearTimeout(tapHoldTimer.current), []);
  // In the same way, a finger's tap that opens or closes a screen over the tabs (an exercise, the
  // player, Voice & sounds, Settings, the history; Welcome's 'Get started') brings that screen's
  // controls, or the tab's beneath, under the finger, where a quick second tap would take one the
  // person never saw: the voice 'Automatic' under the Voice & sounds card, a meditation's 'Start from
  // the beginning' under its play button, another practice's card under an exercise's round close
  // button or its Finish, Home's featured practice under 'Get started'. So within STEP_AGAIN_MS and
  // NEAR_PX of that tap, the next finger's tap is not taken either (a tap taken elsewhere first ends
  // this); on what cannot be undone ([data-irreversible]: an exercise's 'Start again', the player's
  // 'Start from the beginning' and 'Start over'), not within LONG_HOLD_MS either, for a second tap
  // made because nothing seemed to happen. SOS keeps its own rules (SOSFlow), and the SOS pill is
  // never held.
  const fingerTap = useRef<TapAt | null>(null);
  const changedAt = useRef<TapAt>(NO_TAP);
  const layer = `${settings.onboarded}|${overlay}|${sos}|${activeExercise?.id ?? ''}|${activeMeditation?.id ?? ''}`;
  useLayoutEffect(() => {
    if (fingerTap.current) changedAt.current = fingerTap.current;
  }, [layer]);
  // Each screen over the tabs is a modal layer for a screen reader, and focus goes with the layers:
  // to a layer's title as it opens, back to what opened it as it closes, and to what takes the place
  // of what had it inside it (lib/layers.ts).
  const appRef = useRef<HTMLDivElement>(null);
  const layersBack = useModalLayers(appRef, layer);
  // The tab changed from what it showed ('Do a check-in', the phone's Back to Home): what had focus has
  // gone with it, and focus goes to the new tab's first words (as when a screen over the tabs closes
  // and what opened it is gone), which a screen reader then reads, with no scroll and no ring. A tap
  // on the tab bar keeps focus on its button.
  const tabShown = useRef(tab);
  useLayoutEffect(() => {
    if (tabShown.current === tab) return;
    tabShown.current = tab;
    const app = appRef.current, a = document.activeElement;
    if (!app || (a && a !== document.body && a.isConnected) || app.querySelector(':scope > .exercise-overlay')) return;
    const start = tabStart(app);
    if (start) focusQuietly(start);
  }, [tab]);
  const holdSecondTap = (e: React.PointerEvent | React.MouseEvent) => {
    // What is under the screen on top takes nothing (useModalLayers): a screen reader's or a script's
    // click can reach it where a finger cannot.
    if (underTopLayer(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const t = tapTime(e);
    if (e.type === 'pointerdown') touchAt.current = t;
    // Its touch: the latest pointerdown, unless that was too long ago to be this tap's (a keyboard's
    // or a screen reader's click has none of its own).
    const began = e.type !== 'pointerdown' && t - touchAt.current < 1000 ? touchAt.current : t;
    const soon = (at: number) => at > sosClosedAt.current && at - sosClosedAt.current < SECOND_TAP_MS;
    const c = changedAt.current;
    const lasting = e.target instanceof Element && !!e.target.closest('[data-irreversible]') ? LONG_HOLD_MS : STEP_AGAIN_MS;
    const there = (e.type === 'pointerdown' || e.detail > 0) && began - c.t < lasting && Math.hypot(e.clientX - c.x, e.clientY - c.y) < NEAR_PX;
    if (!soon(t) && !soon(began) && !there) {
      // A finger's tap taken: the person has gone on, and only what this tap changes, it changes
      // under the finger (until React has drawn it).
      if (e.type === 'click' && e.detail > 0) {
        changedAt.current = NO_TAP;
        const tap = fingerTap.current = { x: e.clientX, y: e.clientY, t };
        window.setTimeout(() => { if (fingerTap.current === tap) fingerTap.current = null; }, 0);
      }
      return;
    }
    if (e.target instanceof Element && e.target.closest('.sos-fab, .sos-overlay')) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const [installed, setInstalled] = useState<InstalledModels | null>(null);

  useEffect(() => {
    checkForUpdate().then(setUpdate);
    dropOutdatedVoiceCache();
    installedModels().then(setInstalled);
  }, []);

  // The phone mixes the background sounds itself; keep it told which ones are on.
  useEffect(() => {
    applySounds(settings.sounds);
  }, [settings.sounds]);

  const closeVoice = useCallback(() => {
    settingsReturn.current = voiceFromSettings;
    setOverlay(voiceFromSettings ? 'settings' : 'none');
    setVoiceFromSettings(null);
  }, [voiceFromSettings]);
  const closeVoiceRef = useRef(closeVoice);
  closeVoiceRef.current = closeVoice;

  // What the tab showing does first with the phone's Back, if anything: the check-in steps back a
  // question (CheckIn), Meditate's Delete and Keep go as Keep (Meditate), and says so by returning
  // true. Otherwise Back leaves the tab for Home. Settings likewise: while 'Delete all my data' asks,
  // Back is Cancel (SettingsView); otherwise it closes Settings.
  const tabBack = useRef<(() => boolean) | null>(null);
  const settingsBack = useRef<(() => boolean) | null>(null);
  // An unfinished check-in, kept while another tab shows: the check-in tab is not kept on the page
  // meanwhile (its phone's Back and its scrolling are for while it shows), so it starts from this.
  const checkinDraft = useRef<CheckinDraft | null>(null);

  const navRef = useRef({ tab, activeExercise, overlay, sos, activeMeditation });
  navRef.current = { tab, activeExercise, overlay, sos, activeMeditation };

  useEffect(() => {
    const listener = CapApp.addListener('backButton', () => {
      layersBack(); // (no keyboard's: focus going back with it neither scrolls nor shows a ring)
      const { tab: t, activeExercise: ex, overlay: o, sos: inSOS, activeMeditation: med } = navRef.current;
      // One screen at a time: SOS first, then what it was over.
      if (inSOS) closeSOS();
      else if (o === 'voice') closeVoiceRef.current();
      else if (o === 'settings' && settingsBack.current?.()) return;
      else if (o !== 'none') { setFocusKey(false); setOverlay('none'); }
      else if (med) setActiveMeditation(null);
      else if (ex) setActiveExercise(null);
      else if (tabBack.current?.()) return;
      else if (t !== 'home') setTab('home');
      else CapApp.exitApp();
    });
    return () => { listener.then(l => l.remove()); };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = LocalNotifications.addListener('localNotificationActionPerformed', () => {
      setSOS(false);
      setOverlay('none');
      setVoiceFromSettings(null);
      setActiveExercise(null);
      setActiveMeditation(null);
      setTab('home');
    });
    return () => { listener.then(l => l.remove()); };
  }, []);

  useEffect(() => {
    screenRef.current?.scrollTo(0, 0);
  }, [tab]);

  // While a text field on a tab is being typed in, the bottom bar and the SOS pill step aside
  // (.app.kb-open), so they cannot sit over the field or its button above the keyboard. They come back
  // when the field loses focus, and also when the keyboard is put away (Android's Back) while the
  // field keeps focus: that is seen as the web view growing back to its height without the keyboard.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const TEXT_FIELD = 'textarea, input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=time])';
    const KEYBOARD = 150; // the web view this much shorter than without the keyboard: the keyboard is up
    let fullHeight = window.innerHeight;
    let keyboardSeen = false; // the keyboard has been seen up since the field got focus
    let timer = 0;
    const update = (resized: boolean) => {
      const el = document.activeElement;
      const field = el instanceof HTMLElement && el.matches(TEXT_FIELD) && !!el.closest('.screen');
      const h = window.innerHeight;
      if (!field) {
        if (resized) fullHeight = h; // the latest height with no keyboard asked for
        keyboardSeen = false;
        setTyping(false);
        return;
      }
      fullHeight = Math.max(fullHeight, h);
      const keyboardUp = h < fullHeight - KEYBOARD;
      if (keyboardUp) keyboardSeen = true;
      // The keyboard has just come up: make sure the field is in view, clear of the screen's bottom
      // (.screen's scroll-padding), if the phone has not already scrolled it there.
      if (resized && keyboardUp) requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }));
      // Before the keyboard is seen (it may cover the web view rather than shrink it), focus alone counts.
      setTyping(keyboardUp || !keyboardSeen);
    };
    // Focus moves between fields as focusout then focusin: decide once it has landed.
    const later = () => { window.clearTimeout(timer); timer = window.setTimeout(() => update(false), 0); };
    const onFocusIn = () => { keyboardSeen = window.innerHeight < fullHeight - KEYBOARD; later(); };
    const onResize = () => update(true);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', later);
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', later);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Lives here, not in the Meditate tab, so leaving the tab can't lose (or double-charge for) a script in flight.
  const createMeditation = useCallback(async (prompt: string, setup: MeditationSetup): Promise<boolean> => {
    if (writing.busy) return false;
    setWriting({ busy: true, error: null });
    try {
      const meditation = await generateMeditation(settings.anthropicKey.trim(), prompt, setup, settings.speechSpeed);
      setMeditations(prev => [...prev, meditation]);
      setWriting({ busy: false, error: null });
      const open = () => {
        const nav = navRef.current;
        if (nav.tab === 'meditate' && nav.overlay === 'none' && !nav.sos && !nav.activeExercise && !nav.activeMeditation) {
          setActiveMeditation(meditation);
        }
      };
      // Writing takes a while, and the phone may have been locked or the app left meanwhile.
      // The phone only lets an app that is on screen start playing, so wait until it is back.
      let waiting = true;
      const whenBack = CapApp.addListener('appStateChange', state => {
        if (!state.isActive || !waiting) return;
        waiting = false;
        whenBack.then(l => l.remove());
        open();
      });
      const { isActive } = await CapApp.getState().catch(() => ({ isActive: true }));
      if (isActive && waiting) {
        waiting = false;
        whenBack.then(l => l.remove());
        open();
      }
      return true;
    } catch (e) {
      setWriting({ busy: false, error: e instanceof ScriptError ? e.message : 'Something went wrong. Try again.' });
      return false;
    }
  }, [writing.busy, settings.anthropicKey, settings.speechSpeed, setMeditations]);

  const sounds = activeSounds(settings.sounds);
  const chosenVoice = voiceOption(settings.voiceChoice);
  // A voice this build doesn't include behaves as Automatic.
  const voiceLabel = chosenVoice.model && installed && !installed[chosenVoice.model] ? 'Automatic' : chosenVoice.label;
  const voiceSummary = `${voiceLabel} · ${sounds.length ? sounds.join(', ') : 'no background sounds'}`;

  const today = localDateKey();
  const completedToday = history[today] ?? [];
  const monthPrefix = today.slice(0, 7);
  const practicesThisMonth = Object.entries(history)
    .filter(([day]) => day.startsWith(monthPrefix))
    .reduce((n, [, ids]) => n + ids.filter(id => id !== 'sos').length, 0);

  // SOS is on every screen but its own, always the same pill in the top-right corner: over the four
  // tabs as over everything that covers them (exercises, the player, Settings, Check-in history,
  // Voice & sounds, Welcome). Every screen's top row keeps that corner free (.sos-space). Over a tab
  // it steps aside while a field is typed in (.app.kb-open), as the tab's words scroll under it.
  const sosOverTab = !activeExercise && !activeMeditation && overlay === 'none' && !sos && settings.onboarded;
  const sosClass = `sos-fab${sosOverTab ? ' sos-on-tab' : ''}${settings.onboarded ? '' : ' sos-over-welcome'}`;

  const recordPractice = useCallback((exerciseId: string) => {
    // Read the date at completion time, not render time, so a session that crosses midnight lands on the right day.
    const day = localDateKey();
    setHistory(prev => ({ ...prev, [day]: [...(prev[day] ?? []), exerciseId] }));
  }, [setHistory]);

  const saveCheckin = useCallback((entry: CheckinEntry) => {
    setCheckins(prev => [...prev, entry]);
  }, [setCheckins]);

  const updateNote = useCallback((id: string, note: string) => {
    setCheckins(prev => prev.map(c => (c.id === id ? { ...c, note } : c)));
  }, [setCheckins]);

  const deleteAllData = useCallback(async () => {
    await cancelReminder();
    clearVoiceCache();
    STORAGE_KEYS.forEach(k => localStorage.removeItem(k));
    window.location.reload();
  }, []);

  return (
    <div
      ref={appRef}
      className={`app${typing ? ' kb-open' : ''}${tapHold ? ' tap-hold' : ''}`}
      onPointerDownCapture={holdSecondTap}
      onMouseDownCapture={holdSecondTap}
      onClickCapture={holdSecondTap}
    >
      {/* SOS is on every screen but its own (sosClass above says in which form). First on the page, so
          a screen reader comes to it first on a tab; over a screen, it is read in that screen's top bar,
          after its Close or Back (lib/layers.ts). Being fixed in its corner, where it is on the page
          moves nothing. Opening it closes the player (and Voice & sounds over it); what else shows stays
          under it, an exercise paused, and is there again when SOS is closed. */}
      {!sos && (
        <button
          id="sos-pill"
          className={sosClass}
          onClick={() => {
            if (activeMeditation) {
              setActiveMeditation(null);
              setOverlay('none');
            }
            openSOS();
          }}
          aria-label="SOS: I need help calming down now"
        >
          SOS
        </button>
      )}

      <div className="screen" ref={screenRef}>
        {tab === 'home' && (
          <Home
            completedToday={completedToday}
            practicesThisMonth={practicesThisMonth}
            checkins={checkins}
            history={history}
            settings={settings}
            update={update}
            onOpenExercise={setActiveExercise}
            onOpenSettings={() => setOverlay('settings')}
            onOpenHistory={() => setOverlay('history')}
            onStartCheckin={() => setTab('checkin')}
          />
        )}
        {tab === 'checkin' && (
          <CheckIn
            onOpenSOS={openSOS}
            onOpenExercise={setActiveExercise}
            onSaveCheckin={saveCheckin}
            onUpdateNote={updateNote}
            backRef={tabBack}
            draft={checkinDraft}
          />
        )}
        {tab === 'meditate' && (
          <Meditate
            hasKey={settings.anthropicKey.trim().length > 0}
            speechSpeed={settings.speechSpeed}
            pauseScale={settings.pauseScale}
            voiceSummary={voiceSummary}
            meditations={meditations}
            setup={{ ...DEFAULT_SETUP, ...settings.meditationSetup }}
            busy={writing.busy}
            error={writing.error}
            onSetup={setup => setSettings(prev => ({ ...prev, meditationSetup: setup }))}
            onCreate={createMeditation}
            onPlay={setActiveMeditation}
            onDelete={id => {
              clearVoiceCache(`${id}-`);
              clearPosition(id);
              setMeditations(prev => prev.filter(m => m.id !== id));
            }}
            onOpenVoice={() => { setVoiceKeepsQueue(true); setOverlay('voice'); }}
            onOpenKey={() => { setFocusKey(true); setOverlay('settings'); }}
            backRef={tabBack}
          />
        )}
        {tab === 'toolbox' && (
          <Toolbox onOpenExercise={setActiveExercise} completedToday={completedToday} />
        )}
      </div>

      <Navigation activeTab={tab} onTabChange={setTab} />

      {activeExercise && (
        <ExerciseModal
          key={activeExercise.id}
          exercise={activeExercise}
          onClose={() => setActiveExercise(null)}
          onReachedEnd={() => recordPractice(activeExercise.id)}
          suspended={sos}
        />
      )}

      {activeMeditation && (
        <MeditationPlayer
          key={activeMeditation.id}
          meditation={activeMeditation}
          settings={settings}
          voicePanelOpen={overlay === 'voice'}
          onOpenVoice={linesQueued => { setVoiceKeepsQueue(linesQueued); setOverlay('voice'); }}
          onChangeSettings={setSettings}
          onSaveBench={bench => setSettings(prev => ({ ...prev, voiceBench: bench }))}
          onClose={() => setActiveMeditation(null)}
          onComplete={() => recordPractice('meditation')}
        />
      )}

      {overlay === 'settings' && (
        <SettingsView
          settings={settings}
          onChange={setSettings}
          onDeleteAll={deleteAllData}
          focusKey={focusKey}
          update={update}
          onOpenVoice={place => { setFocusKey(false); setVoiceFromSettings(place); setVoiceKeepsQueue(true); setOverlay('voice'); }}
          returnTo={settingsReturn}
          onClose={() => { setFocusKey(false); setOverlay('none'); }}
          backRef={settingsBack}
        />
      )}
      {overlay === 'voice' && (
        <VoicePanel
          settings={settings}
          onChange={setSettings}
          duringMeditation={!!activeMeditation}
          keepQueued={!!activeMeditation && voiceKeepsQueue}
          suspended={sos}
          onClose={closeVoice}
        />
      )}
      {overlay === 'history' && (
        <HistoryView checkins={checkins} onClose={() => setOverlay('none')} />
      )}

      {/* Over everything it shows over (above): the last screen on the page is the one on top. */}
      {sos && (
        <SOSFlow
          settings={settings}
          onClose={closeSOS}
          onComplete={() => recordPractice('sos')}
        />
      )}

      {/* SOS opened from the welcome screen takes its place; closing SOS comes back to it. */}
      {!settings.onboarded && !sos && (
        <WelcomeSheet onAccept={() => setSettings(prev => ({ ...prev, onboarded: true }))} />
      )}
    </div>
  );
}
