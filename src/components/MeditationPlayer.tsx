import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Meditation, Settings, VoiceBench } from '../types';
import MainAction, { lastWhole, letters } from './MainAction';
import {
  BackgroundSession, chooseEngine, fallbackEngine, keepScreenAwake, SessionState, VoiceEngine, voiceSettingsKey,
} from '../lib/voice';
import { DEFAULT_SOUND_VOLUME, playSounds, SOUND_LAYERS } from '../lib/sounds';
import { clearPosition, savedPosition, savePosition } from '../lib/positions';
import { estimateSeconds, splitSentences } from '../lib/meditationScript';
import { useHyphenated } from '../hooks/useHyphenated';
import { useLiveNode } from '../lib/live';

interface Props {
  meditation: Meditation;
  settings: Settings;
  /** The Voice & sounds screen is open on top of the player. */
  voicePanelOpen: boolean;
  /** linesQueued: this screen still has lines waiting to be generated that a sample must not cancel. */
  onOpenVoice: (linesQueued: boolean) => void;
  onChangeSettings: (update: (prev: Settings) => Settings) => void;
  onSaveBench: (bench: VoiceBench) => void;
  onClose: () => void;
  /** The meditation has been listened to the end (counts as practice; the player stays open). */
  onComplete: () => void;
}

type Status = 'preparing' | 'playing' | 'paused' | 'done' | 'error';

/** The meditation's title over its words: a word wider than the line at large text breaks with a
 *  hyphen ('Disap-pointment', 'Tomor-row's'), as on its row in the Meditate list; a piece still too
 *  wide breaks anywhere (overflow-wrap). Its own element, made afresh with the words' area. */
function PlayerTitle({ title }: { title: string }) {
  const [ref, shown] = useHyphenated<HTMLDivElement>(title);
  // Where focus goes as the player opens, and when what had it goes ('Play again', 'Start from the
  // beginning'): lib/layers.ts.
  return <div className="player-title" id="player-title" ref={ref} data-layer-title data-step-heading>{shown}</div>;
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Where the sounds are on the screen: their top, from the top of the words' area (as drawn, to the
// fraction of a pixel, wherever the words are scrolled to).
function soundsTop(body: HTMLElement, sounds: HTMLElement) {
  return sounds.getBoundingClientRect().top - body.getBoundingClientRect().top;
}

export default function MeditationPlayer({
  meditation, settings, voicePanelOpen, onOpenVoice, onChangeSettings, onSaveBench, onClose, onComplete,
}: Props) {
  const segments = useMemo(() => splitSentences(meditation.segments), [meditation.segments]);
  const [resumeFrom] = useState(() => savedPosition(meditation.id, segments.length));
  const [status, setStatus] = useState<Status>('preparing');
  const [index, setIndexState] = useState(resumeFrom);
  const [voiceName, setVoiceName] = useState<string | null>(null);
  const [slowStart, setSlowStart] = useState(false);
  const [showResumed, setShowResumed] = useState(resumeFrom > 0);
  // Where the listener is dragging the position slider to, in seconds, until it settles.
  const [scrub, setScrub] = useState<number | null>(null);
  const [, setTick] = useState(0);
  // What is below the words' area, out of view: the rest of the line on screen ('line': a fade and
  // a chevron above the controls say so), or only the sounds ('below': a softer fade over the row
  // of sounds its bottom cuts, with a down arrow at its right end).
  const [below, setBelow] = useState<'line' | 'below' | ''>('');
  const speed = settings.speechSpeed;
  const pauseScale = settings.pauseScale;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const panelOpenRef = useRef(voicePanelOpen);
  panelOpenRef.current = voicePanelOpen;
  const engineRef = useRef<VoiceEngine | null>(null);
  // Set while the phone itself is playing the meditation (natural voices), so it survives screen-off.
  const backgroundRef = useRef<BackgroundSession | null>(null);
  // False until the playback service has confirmed it started; a "stopped" before then is a failed start.
  const backgroundLiveRef = useRef(false);
  // Bumped to abandon a start that is still getting ready.
  const startRef = useRef(0);
  const runRef = useRef(0);
  const statusRef = useRef<Status>('preparing');
  const indexRef = useRef(resumeFrom);
  // The voice settings the current playback was started with.
  const voiceKeyRef = useRef('');
  // Where playback is, so a pause in the silence after a line resumes with the rest of that silence
  // instead of repeating the line.
  const posRef = useRef({ index: 0, gapEndsAt: 0 });
  const resumeRef = useRef({ index: 0, delayMs: 0 });
  // Time spent on the current sentence, for the clock: seconds banked, plus since when it's running.
  const lineClockRef = useRef<{ banked: number; since: number | null }>({ banked: 0, since: null });
  // What to do when the Voice & sounds screen closes.
  const afterPanelRef = useRef<'resume' | 'restart' | 'nothing' | null>(null);
  const scrubTimer = useRef<number | undefined>(undefined);
  const bodyRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const resumedRef = useRef<HTMLDivElement>(null);
  const soundsRef = useRef<HTMLDivElement>(null);
  const transportRef = useRef<HTMLDivElement>(null);
  // The listener has scrolled the words themselves (or touched them) since the line began, and
  // whether that took them on past the line, down to the sounds.
  const userScrolledRef = useRef(false);
  const atSoundsRef = useRef(false);
  // Where the sounds were on the screen (their top, from the top of the words' area) as last placed
  // or scrolled: gone on down to them, the listener finds them there as the line changes.
  const soundsAtRef = useRef<number | null>(null);
  // Which line (and whether the "picking up" note was with it) the words were last placed for, and
  // where they were last scrolled to for it.
  const placedRef = useRef('');
  const aimRef = useRef<number | null>(null);
  // Empty room added below the words (after the sounds) for the line on screen, so that the words can
  // stay clear of the title where they would otherwise not reach far enough down (see placeWords).
  const padRef = useRef(0);
  // Empty room added above the sounds (under the words) for the line on screen, so that the sounds can
  // stay where the listener found them when the words above them are shorter than that place needs.
  const liftRef = useRef(0);
  // Reaching the end counts once per opening.
  const countedRef = useRef(false);

  const lineId = (i: number) => `${meditation.id}-${i}`;

  function lineSeconds(): number {
    const c = lineClockRef.current;
    return c.banked + (c.since === null ? 0 : (Date.now() - c.since) / 1000);
  }

  function show(next: Status) {
    const c = lineClockRef.current;
    if (next === 'playing' && c.since === null) c.since = Date.now();
    if (next !== 'playing' && c.since !== null) lineClockRef.current = { banked: lineSeconds(), since: null };
    statusRef.current = next;
    setStatus(next);
  }

  function moveTo(i: number) {
    if (i !== indexRef.current) setShowResumed(false);
    indexRef.current = i;
    lineClockRef.current = { banked: 0, since: statusRef.current === 'playing' ? Date.now() : null };
    setIndexState(i);
  }

  const { totalSeconds, startsAt, lengths, spoken } = useMemo(() => {
    const starts: number[] = [];
    const each: number[] = [];
    // How long the voice takes to say each line, without the silence after it.
    const saying: number[] = [];
    let t = 0;
    segments.forEach(s => {
      const seconds = estimateSeconds([s], speed, pauseScale);
      starts.push(t);
      each.push(seconds);
      saying.push(Math.max(1, estimateSeconds([{ ...s, pause: 0 }], speed, pauseScale)));
      t += seconds;
    });
    return { totalSeconds: Math.max(1, t), startsAt: starts, lengths: each, spoken: saying };
  }, [segments, speed, pauseScale]);

  async function run(from: number, delayMs = 0) {
    const token = ++runRef.current;
    const live = () => token === runRef.current;
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    show('playing');

    if (delayMs > 0) {
      posRef.current = { index: from - 1, gapEndsAt: Date.now() + delayMs };
      await wait(delayMs);
    }

    for (let i = from; i < segments.length; i++) {
      if (!live()) return;
      posRef.current = { index: i, gapEndsAt: 0 };
      moveTo(i);
      const text = segments[i].text;
      const pause = segments[i].pause * settingsRef.current.pauseScale * engineRef.current!.pauseStretch;
      try {
        await engineRef.current!.speak(lineId(i), text);
      } catch {
        if (!live()) return;
        if (engineRef.current!.voice.id === 'system') {
          show('error');
          return;
        }
        // The natural voice failed on this device: carry on with the phone's own voice.
        await engineRef.current!.stop();
        engineRef.current = fallbackEngine(settingsRef.current.speechSpeed);
        setVoiceName(engineRef.current.voice.label);
        try {
          await engineRef.current.speak(lineId(i), text);
        } catch {
          if (live()) show('error');
          return;
        }
      }
      if (!live()) return;
      posRef.current = { index: i, gapEndsAt: Date.now() + pause * 1000 };
      await wait(pause * 1000);
    }
    if (!live()) return;
    engineRef.current?.halt(); // hands the speaker back to whatever was playing before
    show('done');
  }

  function onBackgroundState(state: SessionState) {
    if (!backgroundRef.current) return;
    if (state.status === 'stopped' || state.status === 'none') {
      // Stopped from the notification.
      if (backgroundLiveRef.current && statusRef.current !== 'done') onClose();
      return;
    }
    const at = Math.max(0, Math.min(state.index, segments.length - 1));
    if (at !== indexRef.current) {
      moveTo(at);
    } else if (state.lineStart) {
      // The same sentence again from its start (resumed part-way through it, or "previous" on the first).
      lineClockRef.current = { banked: 0, since: statusRef.current === 'playing' ? Date.now() : null };
    }
    if (state.status === 'error') {
      // The natural voice failed part-way: carry on from here with the phone's own voice.
      // The phone has already ended that session; this stops listening to it.
      backgroundRef.current.stop().catch(() => {});
      backgroundRef.current = null;
      engineRef.current = fallbackEngine(settingsRef.current.speechSpeed);
      setVoiceName(engineRef.current.voice.label);
      resumeRef.current = { index: at, delayMs: 0 };
      posRef.current = { index: at, gapEndsAt: 0 };
      if (statusRef.current === 'paused' || panelOpenRef.current || document.visibilityState === 'hidden') {
        // Paused, in Voice & sounds, or off screen (where this screen can't keep time): don't
        // start speaking unasked. Resume carries on from this sentence.
        show('paused');
        return;
      }
      // The session that kept the sounds playing and the phone awake is gone.
      keepScreenAwake(true);
      playSounds(true);
      run(at);
    } else {
      show(state.status);
    }
  }

  /** Hands playback to the phone. False if the start was abandoned while it was being set up. */
  async function startInBackground(session: BackgroundSession, from: number, wanted: () => boolean): Promise<boolean> {
    backgroundLiveRef.current = false;
    show('preparing');
    await session.start(
      meditation.title,
      segments.map((s, i) => ({
        key: lineId(i),
        text: s.text,
        pauseSeconds: s.pause * settingsRef.current.pauseScale * engineRef.current!.pauseStretch,
      })),
      onBackgroundState,
      from,
    );
    if (!wanted()) {
      // Closed or restarted meanwhile (the notification permission prompt can take a while).
      session.stop();
      return false;
    }
    // Only now is there something for the controls to act on.
    backgroundRef.current = session;
    backgroundLiveRef.current = true;
    // From here the phone plays the background sounds along with the session.
    playSounds(false);
    // Whatever it reported while starting went unheard; ask where it is.
    session.sync().then(state => {
      if (backgroundRef.current === session) onBackgroundState(state);
    }, () => {});
    return true;
  }

  /** Starts (or restarts) playback from a sentence, with the voice settings as they are now. */
  async function start(from: number) {
    const mine = ++startRef.current;
    const current = () => mine === startRef.current;
    runRef.current++;
    const previous = backgroundRef.current;
    backgroundRef.current = null;
    await previous?.stop();
    await engineRef.current?.stop();
    if (!current()) return;
    moveTo(from);
    show('preparing');

    const engine = await chooseEngine(settingsRef.current, onSaveBench);
    if (!current()) return;
    engineRef.current = engine;
    voiceKeyRef.current = voiceSettingsKey(settingsRef.current);
    setVoiceName(engine.voice.label);
    setSlowStart(engine.slowToPrepare);
    if (engine.background) {
      try {
        await startInBackground(engine.background, from, current);
        return;
      } catch {
        // The playback service couldn't start: fall back to timing the lines from this screen.
        backgroundRef.current = null;
      }
      if (!current()) return;
    }
    engine.preload(segments.slice(from).map((s, i) => ({ key: lineId(from + i), text: s.text })));
    // Slower voices get a longer head start so the first minute isn't full of waits.
    const lead = engine.slowToPrepare ? 4 : 2;
    await engine.whenReady(segments.slice(from, from + lead).map((_, i) => lineId(from + i)));
    if (current()) run(from);
  }

  function pause() {
    if (backgroundRef.current) return backgroundRef.current.pause();
    if (statusRef.current !== 'playing') return;
    const { index: i, gapEndsAt } = posRef.current;
    resumeRef.current = gapEndsAt > 0
      ? { index: i + 1, delayMs: Math.max(0, gapEndsAt - Date.now()) }
      : { index: i, delayMs: 0 };
    runRef.current++;
    engineRef.current?.halt();
    show('paused');
  }

  function resume() {
    if (backgroundRef.current) return backgroundRef.current.resume();
    const { index: i, delayMs } = resumeRef.current;
    run(i, delayMs);
  }

  /** Jumps to a sentence; past the last one finishes. Stays paused if paused. */
  function seek(target: number) {
    const to = Math.max(0, target);
    if (backgroundRef.current) {
      backgroundRef.current.seek(to);
      if (to < segments.length) moveTo(to);
      return;
    }
    const token = ++runRef.current;
    if (to >= segments.length) {
      engineRef.current?.halt();
      show('done');
      return;
    }
    posRef.current = { index: to, gapEndsAt: 0 };
    resumeRef.current = { index: to, delayMs: 0 };
    moveTo(to);
    if (statusRef.current === 'paused') {
      engineRef.current?.halt();
      return;
    }
    engineRef.current?.halt().then(() => {
      if (token === runRef.current) run(to);
    });
  }

  function skip(by: number) {
    if (backgroundRef.current) return backgroundRef.current.skip(by);
    // Paused inside the silence after a line: that line is still the current one.
    const paused = resumeRef.current;
    const current = statusRef.current === 'paused'
      ? (paused.delayMs > 0 ? paused.index - 1 : paused.index)
      : posRef.current.index;
    seek(current + by);
  }

  /** Back to the first sentence. Before anything is playing, that means starting afresh. */
  function startOver() {
    if (statusRef.current === 'preparing' && !backgroundRef.current) start(0);
    else seek(0);
  }

  function onScrub(seconds: number) {
    setScrub(seconds);
    window.clearTimeout(scrubTimer.current);
    // Jump once the slider has settled, however it was moved (drag, tap or keys).
    scrubTimer.current = window.setTimeout(() => {
      let target = 0;
      while (target < segments.length - 1 && startsAt[target + 1] <= seconds) target++;
      seek(target);
      setScrub(null);
    }, 300);
  }

  function openVoice() {
    const now = statusRef.current;
    if (now === 'playing') {
      afterPanelRef.current = 'resume';
      pause();
    } else if (now === 'preparing') {
      if (backgroundRef.current) {
        afterPanelRef.current = 'resume';
        backgroundRef.current.pause();
      } else {
        // Still getting ready on this screen: drop that and start again afterwards.
        afterPanelRef.current = 'restart';
        startRef.current++;
        runRef.current++;
        engineRef.current?.stop();
        show('paused');
      }
    } else if (now === 'error') {
      // The voice couldn't start: try again from the same sentence once a voice has been chosen.
      afterPanelRef.current = 'restart';
    } else {
      afterPanelRef.current = 'nothing';
    }
    // Only when this screen is timing a natural voice itself are there lines queued on the phone
    // that stopping a sample would cancel. (After 'restart' everything is queued again anyway.)
    onOpenVoice(!backgroundRef.current && afterPanelRef.current !== 'restart'
      && !!engineRef.current && engineRef.current.voice.id !== 'system');
  }

  function toggleSound(id: string) {
    onChangeSettings(prev => {
      const current = prev.sounds[id] ?? { on: false, volume: DEFAULT_SOUND_VOLUME };
      return { ...prev, sounds: { ...prev.sounds, [id]: { ...current, on: !current.on } } };
    });
  }

  useEffect(() => {
    start(resumeFrom);
    // The spoken lines are timed from the app, which Android suspends in the background.
    const listener = CapApp.addListener('appStateChange', state => {
      if (backgroundRef.current) {
        if (state.isActive) backgroundRef.current.sync().then(onBackgroundState);
      } else if (!state.isActive) {
        pause();
      }
    });
    return () => {
      startRef.current++;
      runRef.current++;
      window.clearTimeout(scrubTimer.current);
      backgroundRef.current?.stop();
      backgroundRef.current = null;
      engineRef.current?.stop();
      keepScreenAwake(false);
      // Voice & sounds, if it is still open (Stop pressed in the notification meanwhile), is
      // previewing the sounds itself and switches them off when it closes.
      if (!panelOpenRef.current) playSounds(false);
      listener.then(l => l.remove());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Back from Voice & sounds: carry on from the same sentence, with the new voice if it changed.
  // After the voice failed to start, try again whether or not it changed.
  useEffect(() => {
    if (voicePanelOpen || afterPanelRef.current === null) return;
    const then = afterPanelRef.current;
    afterPanelRef.current = null;
    if (statusRef.current === 'done') return;
    if (voiceSettingsKey(settingsRef.current) !== voiceKeyRef.current || then === 'restart') start(indexRef.current);
    else if (then === 'resume') resume();
  }, [voicePanelOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const active = status === 'preparing' || status === 'playing';
    // Background playback doesn't need the screen, and plays the background sounds itself;
    // in-app timing needs both done from here.
    if (backgroundRef.current) {
      keepScreenAwake(false);
      return;
    }
    keepScreenAwake(active);
    // Not while a start is still being set up: until the phone has been asked to play, nothing has
    // asked other apps to be quiet, and the speed test or the notification prompt can take a while.
    // A meditation the phone plays switches its own sounds on once it has the speaker.
    if (!voicePanelOpen) playSounds(status === 'playing');
  }, [status, voicePanelOpen]);

  useEffect(() => {
    if (status === 'done') clearPosition(meditation.id);
    else if (status === 'playing' || status === 'paused') savePosition(meditation.id, index);
  }, [status, index, meditation.id]);

  // Reaching the end counts as practice once per opening, however the player is left afterwards
  // (Finish, ✕ or Back); a replay with 'Play again' does not count again, as in exercises and SOS.
  // (Each opening is a new player: App keys it by the meditation and unmounts it on closing.)
  useEffect(() => {
    if (status !== 'done' || countedRef.current) return;
    countedRef.current = true;
    onComplete();
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const busy = status === 'preparing';

  /**
   * What is below the words' area (`bottom`, where its bottom is or is about to be, in the words'
   * own place, like `end`, where the line ends): the rest of the line on screen, or only the sounds
   * (a row of them, or their heading; not the empty room under the last row). Where it is only the
   * sounds, the soft fade over them reaches up from the area's bottom over the row its bottom cuts
   * from that row's top, where the bottom cuts through letters in it; where it cuts only the pills
   * under whole letters, from the last thing whole above it (those letters), so nothing that can be
   * read is washed out. A line and a half at most, and only so far, so a ghost of the sounds still
   * shows that they go on (--fade, on the controls).
   */
  function showBelow(end: number, bottom: number) {
    const body = bodyRef.current, transport = transportRef.current;
    const b = body?.getBoundingClientRect(), top = b && body ? b.top + body.clientTop : 0;
    const sounds = body ? Array.from(body.querySelectorAll('.player-sounds-label, .player-sounds .chip')) : [];
    const last = body ? Math.max(0, ...sounds.map(e => e.getBoundingClientRect().bottom - top + body.scrollTop)) : 0;
    const what = end > bottom + 1 ? 'line' : last > bottom + 1 ? 'below' : '';
    setBelow(what);
    if (!body || !transport) return;
    if (what === 'below') {
      const edge = top + body.clientHeight;
      const across = (r: { top: number; bottom: number }) => r.top < edge - 0.5 && r.bottom > edge + 0.5;
      const cut = sounds.filter(e => across(e.getBoundingClientRect()));
      const from = cut.some(e => across(letters(e))) ? Math.min(...cut.map(e => e.getBoundingClientRect().top)) : lastWhole(body, edge, top);
      const most = 1.5 * parseFloat(getComputedStyle(transport).fontSize);
      transport.style.setProperty('--fade', `${Math.max(0, Math.floor(Math.min(edge - from, most)))}px`);
    } else {
      transport.style.removeProperty('--fade');
    }
  }

  /**
   * Keeps the words in view in their own area above the controls (which never move). A new line
   * opens with its start in view (the "picking up where you left off" note above it, when shown),
   * the title making way if needed: what is above the line (the title, 'Read by…', the orb) is
   * then whole or out of view, never cut through. A line taller than the area then moves up a row
   * at a time as it is spoken, so the row being said stays in view, and while more of it is below,
   * the bottom of the area fades. When the listener scrolls the words, they are left where the
   * listener put them until the next line, which again opens at its start, unless they have gone on
   * down to the sounds: then the sounds stay where they are on the screen from line to line (the
   * words scrolled by as much as the new line moves them, with empty room after the sounds where the
   * words would otherwise not reach that far down, and empty room above the sounds, under the words,
   * where a shorter line would need them scrolled back past their top), so a finger on its way to one
   * does not find the words, or another sound, there instead.
   */
  function placeWords() {
    const body = bodyRef.current, caption = captionRef.current;
    const text = caption?.firstElementChild as HTMLElement | null | undefined;
    if (!body || !caption || !text) return;
    const note = resumedRef.current;
    // Layout positions within the words (offsetTop), not the fading-in line's drawn box.
    const start = (note ?? text).offsetTop;
    const end = text.offsetTop + text.offsetHeight;
    const room = body.clientHeight;
    const line = `${busy ? 'busy' : index}${note ? '+note' : ''}`;
    const fresh = line !== placedRef.current;
    // The first line after 'Preparing the voice…', whose long form ('This one takes up to a minute…')
    // can need the words scrolled on a small screen at large text.
    const afterPreparing = fresh && !busy && placedRef.current.startsWith('busy');
    placedRef.current = line;
    // Each line starts without the room the last one may have needed below the words (or above the
    // sounds).
    if (fresh && padRef.current) {
      padRef.current = 0;
      body.style.paddingBottom = '';
    }
    if (fresh && liftRef.current) {
      liftRef.current = 0;
      soundsRef.current?.style.removeProperty('--lift');
    }
    // Where the words are now: after a line shorter than the last, the phone has already scrolled
    // them back as far as the shorter words need, which can be to a place inside the title.
    const top = body.scrollTop;

    if (fresh) aimRef.current = null;

    let target = top;
    if (fresh && !atSoundsRef.current) userScrolledRef.current = false;
    const sounds = soundsRef.current;
    if (fresh && atSoundsRef.current && sounds && soundsAtRef.current !== null) {
      // At the sounds: the words go up or down by as much as the new line moves the sounds. (Where the
      // words below do not reach far enough down for that, empty room after the sounds; the words'
      // own spare room, which the sounds sit under where everything fits, gives way to it first, so
      // the sounds' place is taken again from it. Where the new line is shorter than the last by more
      // than the words are scrolled, they cannot go back far enough: empty room above the sounds, as
      // much as is short, keeps the sounds where they were.)
      const at = soundsAtRef.current;
      let to = top + soundsTop(body, sounds) - at;
      if (to < -0.5) {
        // Where everything fits, the words' area grows to take the spare room (its flex growth, above
        // its own lines or its least height), and gives that up first as room is added above the
        // sounds: so that much again, all at once. (The 'picking up' note is outside the words' area.)
        const least = parseFloat(getComputedStyle(caption).minHeight) || 0;
        const grown = Math.max(0, caption.getBoundingClientRect().height - Math.max(least, text.getBoundingClientRect().height));
        liftRef.current += Math.ceil(-to + grown);
        sounds.style.setProperty('--lift', `${liftRef.current}px`);
        to = top + soundsTop(body, sounds) - at;
      }
      // (What is left after rounding: again until done.)
      for (let i = 0; i < 3 && to < -0.5; i++) {
        liftRef.current += Math.ceil(-to);
        sounds.style.setProperty('--lift', `${liftRef.current}px`);
        to = top + soundsTop(body, sounds) - at;
      }
      const max = body.scrollHeight - room;
      if (to > max + 0.5) {
        padRef.current += Math.ceil(to - max);
        body.style.paddingBottom = `${padRef.current}px`;
        to = top + soundsTop(body, sounds) - at;
      }
      target = Math.max(0, Math.min(Math.round(to), body.scrollHeight - room));
      if (Math.abs(target - top) > 0.5) body.scrollTop = target;
    }
    if (!userScrolledRef.current) {
      let onWithVoice = false;
      if (end - start <= room) {
        // It fits: scroll as little as needed to show it all. The first line after the message is
        // placed as if the scroll were at the top, so the title (and 'Read by') is in view again
        // whenever it fits with the line, rather than left where the message needed it; from line to
        // line the words only move as much as the new line needs, so the title does not come and go.
        const from = afterPreparing ? 0 : top;
        if (start < from) target = start;
        else if (end > from + room) target = end - room;
        else target = from;
        // Scrolled past part of the title (or 'Read by…', or the orb, with the space below it), the
        // words go on to where the next of them starts, so the top of the area never cuts through
        // one; no further than the line's start, so the line stays whole in view. Checked wherever
        // the words are to be, where the phone has just put them included, so they stay where the
        // last line had them rather than stopping in the title.
        const blocks = Array.from(body.children) as HTMLElement[];
        for (let i = 0; i < blocks.length && blocks[i].offsetTop < start; i++) {
          const next = Math.min(blocks[i + 1]?.offsetTop ?? start, start);
          if (blocks[i].offsetTop < target && target < next) { target = next; break; }
        }
        // Where the words below do not reach far enough down for that, empty room after the sounds
        // lets them (the phone would otherwise scroll them back into the title).
        const max = body.scrollHeight - room;
        if (target > max) {
          padRef.current += Math.ceil(target - max);
          body.style.paddingBottom = `${padRef.current}px`;
        }
      } else {
        // Taller than the area: its start first, then on with the voice, a row at a time, keeping
        // the row being said about two thirds of the way down.
        const row = parseFloat(getComputedStyle(text).lineHeight) || text.offsetHeight;
        const c = lineClockRef.current;
        const said = c.banked + (c.since === null ? 0 : (Date.now() - c.since) / 1000);
        const progress = busy ? 0 : Math.min(1, said / (spoken[index] ?? 1));
        const reached = text.offsetTop - start + progress * text.offsetHeight;
        const ahead = Math.ceil(Math.max(0, reached - room * 0.65) / row) * row;
        target = start + Math.min(ahead, end - start - room);
        onWithVoice = ahead > 0;
      }
      // Only when the place to be changes (a step already on its way is left to finish).
      if (target !== aimRef.current && Math.abs(target - top) > 1) {
        // A step on with the voice glides; a new line, or a size that changed, is placed at once.
        const glide = onWithVoice && aimRef.current !== null && target > aimRef.current
          && !matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (glide) {
          body.scrollTo({ top: target, behavior: 'smooth' });
        } else {
          body.scrollTop = target;
          // A glide still under way can add one last frame after this: put it back.
          requestAnimationFrame(() => {
            if (placedRef.current === line && aimRef.current === target && !userScrolledRef.current) body.scrollTop = target;
          });
        }
      }
      aimRef.current = target;
    }
    if (sounds) noteSounds(body, sounds);
    showBelow(end, target + room);
  }

  // Where the sounds are on the screen now, kept where it is within a pixel (where the words are held
  // so the sounds stay put, a fraction of a pixel off each time would otherwise add up).
  function noteSounds(body: HTMLElement, sounds: HTMLElement) {
    const at = soundsTop(body, sounds);
    if (soundsAtRef.current === null || Math.abs(at - soundsAtRef.current) > 1) soundsAtRef.current = at;
  }

  // After every change on screen (a new line, the clock moving on through it, the note going).
  useLayoutEffect(placeWords);
  const placeRef = useRef(placeWords);
  placeRef.current = placeWords;

  // Sizes that change without a render here (the text size, fonts arriving), and the listener's
  // own scrolling: a scroll by touch, wheel or keys (not a tap) hands the words to them until the
  // next line.
  const ended = status === 'done' || status === 'error';
  useEffect(() => {
    const body = bodyRef.current, caption = captionRef.current;
    if (ended || !body || !caption) return;
    const mine = () => { userScrolledRef.current = true; };
    const onScroll = () => {
      const text = caption.firstElementChild as HTMLElement | null;
      if (!text) return;
      const bottom = body.scrollTop + body.clientHeight;
      const end = text.offsetTop + text.offsetHeight;
      showBelow(end, bottom);
      const sounds = soundsRef.current;
      if (sounds) noteSounds(body, sounds);
      if (userScrolledRef.current && sounds) atSoundsRef.current = end <= bottom && sounds.offsetTop < bottom - 24;
    };
    const resized = new ResizeObserver(() => placeRef.current());
    resized.observe(body);
    resized.observe(caption);
    // The title too: its lines can change after a render here (its long words given their breaks).
    const title = body.querySelector('.player-title');
    if (title) resized.observe(title);
    const events = ['touchmove', 'wheel', 'keydown'] as const;
    events.forEach(e => body.addEventListener(e, mine, { passive: true }));
    body.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      resized.disconnect();
      events.forEach(e => body.removeEventListener(e, mine));
      body.removeEventListener('scroll', onScroll);
      // The words' area is going (the end screen): 'Play again' starts it afresh.
      userScrolledRef.current = false;
      atSoundsRef.current = false;
      soundsAtRef.current = null;
      placedRef.current = '';
      padRef.current = 0;
      liftRef.current = 0;
    };
  }, [ended]);

  // Keeps the clock moving through each sentence and the silence after it.
  useEffect(() => {
    if (status !== 'playing') return;
    const timer = window.setInterval(() => setTick(t => t + 1), 500);
    return () => window.clearInterval(timer);
  }, [status]);

  // 'Preparing the voice…' (and its long form) is said to a screen reader from a node of the player's
  // own, there from the start (lib/live.ts); the words on the screen are not read out a second time.
  // The lines themselves are not: the app speaks each one, and a screen reader must not read it over
  // the voice (the caption is not live), though it can be swiped to.
  const [liveNode, say] = useLiveNode();
  const preparing = status === 'preparing'
    ? slowStart
      ? 'Preparing the voice… This one takes up to a minute the first time; replays start straight away.'
      : 'Preparing the voice…'
    : '';
  useEffect(() => { say(preparing); }, [preparing]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeButton = (
    <button className="back-btn" onClick={onClose} aria-label="Close meditation">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
      </svg>
    </button>
  );

  if (status === 'done' || status === 'error') {
    return (
      <div className="exercise-overlay player-overlay" role="dialog" aria-modal="true" aria-labelledby="player-end-title" data-layer="player">
        <div className="exercise-overlay-inner">
          <div className="exercise-top-bar">{closeButton}</div>
          {/* Keyed so it is a new element, not the scrolled player body reused. */}
          {/* Its buttons in their place under the words, or, where large text puts them below the
              screen, held at its bottom once the words are clear of them, with a sign that the
              screen goes on until then (MainAction). */}
          <div className="player-end" key="end">
            {status === 'done' ? (
              <div className="completion-screen">
                <span className="completion-icon" aria-hidden="true">🌿</span>
                <div className="completion-title" id="player-end-title">Welcome back.</div>
                <div className="completion-msg">
                  Take a moment before you move on. This meditation is saved, so you can return to it any time.
                </div>
                <MainAction className="completion-actions" gap={24}>
                  <button className="btn btn-primary" onClick={onClose}>Finish</button>
                  <button className="btn btn-ghost" onClick={() => start(0)}>Play again</button>
                </MainAction>
              </div>
            ) : (
              <div className="completion-screen">
                <div className="completion-title" id="player-end-title">The voice couldn't start</div>
                <div className="completion-msg">
                  Your phone didn't speak the meditation. Check that a text-to-speech voice is installed
                  (Android Settings → Accessibility → Text-to-speech), or choose a different voice.
                </div>
                <MainAction className="completion-actions" gap={24}>
                  <button className="btn btn-primary" onClick={openVoice}>Choose another voice</button>
                  <button className="btn btn-ghost" onClick={onClose}>Close</button>
                </MainAction>
              </div>
            )}
          </div>
        </div>
        {liveNode}
      </div>
    );
  }

  const elapsed = Math.min(totalSeconds, (startsAt[index] ?? 0) + Math.min(lengths[index] ?? 0, lineSeconds()));
  const shown = scrub ?? elapsed;

  return (
    // A modal layer, named by its title, which has focus as it opens (lib/layers.ts); the same
    // element on its closing screen, named by that screen's title.
    <div className="exercise-overlay player-overlay" role="dialog" aria-modal="true" aria-labelledby="player-title" data-layer="player">
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          {closeButton}
          {/* Its icon alone where its name would not fit on one line (large text): .player-voice-btn. */}
          <button className="player-voice-btn" onClick={openVoice} aria-label="Voice & sounds">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M4 7h10M18 7h2M4 17h4M12 17h8" strokeLinecap="round" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="10" cy="17" r="2" />
            </svg>
            <span>Voice &amp; sounds</span>
          </button>
          {/* Keeps the corner free for the SOS button that floats there, at any text size. */}
          <span className="sos-space player-sos-space" aria-hidden="true">SOS</span>
        </div>

        {/* The words scroll in their own area; the controls are below it and never move. */}
        <div className="player-body" key="body" ref={bodyRef}>
          <PlayerTitle title={meditation.title} />
          <div className="player-voice">
            {status === 'paused' ? 'Paused' : voiceName ? `Read by ${voiceName}` : '\u00a0'}
          </div>

          <div className={`player-orb ${status === 'playing' ? 'breathing' : ''}`} />

          {/* Above the line, so it opens in view with it whatever the line's length. */}
          {showResumed && (
            <div className="player-resumed" ref={resumedRef}>
              Picking up where you left off.{' '}
              <button data-irreversible onClick={startOver}>Start from the beginning</button>
            </div>
          )}

          <div className="player-caption" ref={captionRef}>
            {busy ? (
              <span className="player-status" aria-hidden="true">{preparing}</span>
            ) : (
              <span key={index}>{segments[index].text}</span>
            )}
          </div>

          <div className="player-sounds" ref={soundsRef}>
            <div className="player-sounds-label">Background sounds</div>
            <div className="player-sounds-row">
              {SOUND_LAYERS.map(layer => {
                const on = !!settings.sounds[layer.id]?.on;
                return (
                  <button
                    key={layer.id}
                    className={`chip ${on ? 'selected' : ''}`}
                    aria-pressed={on}
                    onClick={() => toggleSound(layer.id)}
                  >
                    {layer.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Seek bar, clock and buttons: a fixed footer, so Pause is in one place for every line.
            While the line goes on below the words' area, a fade above it says so. */}
        <div className={`player-transport ${below}`.trim()} ref={transportRef}>
          <input
            type="range"
            className="slider player-seek"
            aria-label="Position in the meditation"
            aria-valuetext={`${clock(shown)} of ${clock(totalSeconds)}`}
            min={0}
            max={Math.round(totalSeconds)}
            step={1}
            value={Math.round(shown)}
            disabled={busy}
            onChange={e => onScrub(Number(e.target.value))}
          />
          <div className="player-time">
            <span>{clock(shown)}</span>
            <button className="player-restart" data-irreversible onClick={startOver} disabled={busy || (index === 0 && status === 'paused')}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Start over
            </button>
            <span>{clock(totalSeconds)}</span>
          </div>

          <div className="player-controls">
            <button className="player-btn" onClick={() => skip(-1)} disabled={busy} aria-label="Previous line">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
            </button>
            {status === 'paused' ? (
              <button className="player-btn player-btn-main" onClick={resume} aria-label="Resume">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z" /></svg>
              </button>
            ) : (
              <button className="player-btn player-btn-main" onClick={pause} disabled={busy} aria-label="Pause">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>
              </button>
            )}
            <button className="player-btn" onClick={() => skip(1)} disabled={busy} aria-label="Next line">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
            </button>
          </div>
        </div>
      </div>
      {liveNode}
    </div>
  );
}
