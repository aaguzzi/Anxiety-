import { useState, useCallback, useEffect, useRef } from 'react';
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
import CheckIn from './components/CheckIn';
import Toolbox from './components/Toolbox';
import ExerciseModal from './components/ExerciseModal';
import SOSFlow, { SECOND_TAP_MS } from './components/SOSFlow';
import { tapTime } from './lib/taps';
import SettingsView from './components/SettingsView';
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

type Overlay = 'none' | 'sos' | 'settings' | 'history' | 'voice';

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [activeExercise, setActiveExercise] = useState<Exercise | null>(null);
  const [overlay, setOverlay] = useState<Overlay>('none');
  const [checkins, setCheckins] = useLocalStorage<CheckinEntry[]>('ac-checkins', []);
  const [history, setHistory] = useLocalStorage<PracticeHistory>('ac-history', {});
  const [settings, setSettings] = useLocalStorage<Settings>('ac-settings', defaultSettings);
  const [meditations, setMeditations] = useLocalStorage<Meditation[]>('ac-meditations', []);
  const [activeMeditation, setActiveMeditation] = useState<Meditation | null>(null);
  const [writing, setWriting] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [focusKey, setFocusKey] = useState(false);
  // Voice & sounds can be opened from Settings; closing it goes back there.
  const [voiceFromSettings, setVoiceFromSettings] = useState(false);
  // The meditation behind Voice & sounds has lines queued for the voice that a sample must not cancel.
  // Only the player knows; the other ways in (reachable under it by keyboard) assume there are.
  const [voiceKeepsQueue, setVoiceKeepsQueue] = useState(false);
  const screenRef = useRef<HTMLDivElement>(null);
  const [update, setUpdate] = useState<AppUpdate | null>(null);
  // When SOS was last closed: the round close button of the exercise it closes back onto is where
  // 'Close SOS' was, and takes no tap for a moment after (SECOND_TAP_MS); so is the check-in's Back.
  const sosClosedAt = useRef(-Infinity);
  const closeSOS = useCallback(() => {
    sosClosedAt.current = performance.now();
    setOverlay('none');
  }, []);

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
    setOverlay(voiceFromSettings ? 'settings' : 'none');
    setVoiceFromSettings(false);
  }, [voiceFromSettings]);
  const closeVoiceRef = useRef(closeVoice);
  closeVoiceRef.current = closeVoice;

  // What the tab showing does first with the phone's Back, if anything: the check-in steps back a
  // question (CheckIn), and says so by returning true. Otherwise Back leaves the tab for Home.
  const tabBack = useRef<(() => boolean) | null>(null);

  const navRef = useRef({ tab, activeExercise, overlay, activeMeditation });
  navRef.current = { tab, activeExercise, overlay, activeMeditation };

  useEffect(() => {
    const listener = CapApp.addListener('backButton', () => {
      const { tab: t, activeExercise: ex, overlay: o, activeMeditation: med } = navRef.current;
      if (o === 'voice') closeVoiceRef.current();
      else if (o === 'sos') closeSOS();
      else if (o !== 'none') setOverlay('none');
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
      setOverlay('none');
      setVoiceFromSettings(false);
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
        if (nav.tab === 'meditate' && nav.overlay === 'none' && !nav.activeExercise && !nav.activeMeditation) {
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
  const sosOverTab = !activeExercise && !activeMeditation && overlay === 'none' && settings.onboarded;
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
    <div className={`app${typing ? ' kb-open' : ''}`}>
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
            onOpenSOS={() => setOverlay('sos')}
            onOpenExercise={setActiveExercise}
            onSaveCheckin={saveCheckin}
            onUpdateNote={updateNote}
            backRef={tabBack}
            clearOfSOS={e => tapTime(e) - sosClosedAt.current >= SECOND_TAP_MS}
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
          onCloseTap={e => { if (tapTime(e) - sosClosedAt.current >= SECOND_TAP_MS) setActiveExercise(null); }}
          onReachedEnd={() => recordPractice(activeExercise.id)}
          suspended={overlay === 'sos'}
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

      {/* SOS is on every screen but its own (sosClass above says in which form). Opening it closes the
          player and the panels; an exercise stays underneath, paused, and is there again when SOS is
          closed. */}
      {overlay !== 'sos' && (
        <button
          className={sosClass}
          onClick={() => {
            setActiveMeditation(null);
            setVoiceFromSettings(false);
            setFocusKey(false);
            setOverlay('sos');
          }}
          aria-label="SOS: I need help calming down now"
        >
          SOS
        </button>
      )}

      {overlay === 'sos' && (
        <SOSFlow
          settings={settings}
          onClose={closeSOS}
          onComplete={() => recordPractice('sos')}
        />
      )}
      {overlay === 'settings' && (
        <SettingsView
          settings={settings}
          onChange={setSettings}
          onDeleteAll={deleteAllData}
          focusKey={focusKey}
          update={update}
          onOpenVoice={() => { setFocusKey(false); setVoiceFromSettings(true); setVoiceKeepsQueue(true); setOverlay('voice'); }}
          onClose={() => { setFocusKey(false); setOverlay('none'); }}
        />
      )}
      {overlay === 'voice' && (
        <VoicePanel
          settings={settings}
          onChange={setSettings}
          duringMeditation={!!activeMeditation}
          keepQueued={!!activeMeditation && voiceKeepsQueue}
          onClose={closeVoice}
        />
      )}
      {overlay === 'history' && (
        <HistoryView checkins={checkins} onClose={() => setOverlay('none')} />
      )}

      {/* SOS opened from the welcome screen takes its place; closing SOS comes back to it. */}
      {!settings.onboarded && overlay !== 'sos' && (
        <WelcomeSheet onAccept={() => setSettings(prev => ({ ...prev, onboarded: true }))} />
      )}
    </div>
  );
}
