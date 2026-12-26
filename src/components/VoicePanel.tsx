import { useEffect, useRef, useState } from 'react';
import { Settings } from '../types';
import {
  automaticVoice, benchVerdict, chooseEngine, installedModels, MIN_RAM_MB, MIN_STUDIO_SPEED, PACES,
  PAUSE_RANGE, SPEED_RANGE, VOICE_GROUPS, VoiceDevice, VoiceEngine, VoiceOption, voiceOption, VOICES,
} from '../lib/voice';
import { DEFAULT_SOUND_VOLUME, playSounds, SOUND_LAYERS, soundsSupported } from '../lib/sounds';

const SAMPLE = 'Take a slow breath in, and let it go. There is nothing you need to fix right now.';

const PREPARING = 'Preparing the sample…';
const FAILED = "That voice couldn't start on this device. Try another one.";
// Every label the sample button has: laid unseen in the same place as the one shown, they keep it as
// tall as the tallest, so nothing below it moves as a sample is prepared, starts or ends.
const SAMPLE_LABELS = ['Play a sample', PREPARING, 'Stop the sample'];
const AUTO_UNTESTED = 'Automatic picks a voice the first time it speaks.';
const AUTO_LOW_MEMORY = "This device doesn't have enough memory for the natural voices, so Automatic uses the phone voice.";
const autoUses = (v: VoiceOption) => `On this device Automatic uses ${v.label}.`;
// What Automatic can say it uses once it has tried this device (it tries the first time it speaks).
// On a phone, only what it can say there (NeuralVoice.info()): with too little memory, that, or the
// phone voice; with enough, the phone voice, Jenny where her model is installed (the test that tries
// the device needs it), and Ruth where hers is too. All of it, where the phone's memory is not known.
const AUTO_TRIED = [AUTO_LOW_MEMORY, ...['ruth', 'jenny', 'system'].map(id => autoUses(voiceOption(id)))];
function autoCanSay(device: VoiceDevice): string[] {
  if (device.ramMb === null) return AUTO_TRIED;
  if (device.ramMb < MIN_RAM_MB) return [AUTO_LOW_MEMORY, autoUses(voiceOption('system'))];
  const natural = device.piper ? ['jenny', ...(device.supertonic ? ['ruth'] : [])] : [];
  return [...natural, 'system'].map(id => autoUses(voiceOption(id)));
}

interface Props {
  settings: Settings;
  onChange: (update: (prev: Settings) => Settings) => void;
  /** Opened over a meditation that is waiting to carry on. */
  duringMeditation?: boolean;
  /** That meditation has lines queued for the voice, which stopping a sample must not cancel. */
  keepQueued?: boolean;
  /** SOS is over this screen (kept under it: App.tsx): nothing of it plays meanwhile. */
  suspended?: boolean;
  onClose: () => void;
}

interface SliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** What a value means, beside the label ('Medium · 50%'). */
  text: (value: number) => string;
  /** For a sound's volume: the sound is off, so the slider shows 'Off', dimmed, and takes no input. */
  off?: boolean;
  onChange: (value: number) => void;
  /** Called when the listener lets go of the slider. */
  onCommit?: () => void;
}

/**
 * Every text the slider can show beside its label, one of each shape (the figures are all one width):
 * laid unseen in the same place as the one shown, they keep the head as tall as the tallest of them,
 * so the slider never moves a line while it is dragged or its sound is switched on or off.
 */
function texts(min: number, max: number, step: number, text: (value: number) => string, canBeOff: boolean): string[] {
  const shapes = new Map<string, string>(canBeOff ? [['Off', 'Off']] : []);
  for (let i = 0; i <= Math.round((max - min) / step); i++) {
    const t = text(Math.round((min + i * step) * 1e6) / 1e6);
    if (!shapes.has(t.replace(/\d/g, '0'))) shapes.set(t.replace(/\d/g, '0'), t);
  }
  return [...shapes.values()];
}

function Slider({ id, label, value, min, max, step, text, off, onChange, onCommit }: SliderProps) {
  const shown = off ? 'Off' : text(value);
  return (
    <div className="slider-row">
      <div className="slider-head">
        <label htmlFor={id}>{label}</label>
        <span className="slider-value">
          {texts(min, max, step, text, off !== undefined).map(t => <span key={t} className="slider-value-room" aria-hidden="true">{t}</span>)}
          <span>{shown}</span>
        </span>
      </div>
      <input
        id={id}
        type="range"
        className="slider"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={off}
        aria-disabled={off || undefined}
        aria-valuetext={shown}
        onChange={e => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={e => { if (/^(Arrow|Home|End|Page)/.test(e.key)) onCommit?.(); }}
      />
    </div>
  );
}

const percent = (v: number) => `${Math.round(v * 100)}%`;

function amount(v: number): string {
  if (v <= 0) return 'Off';
  return v < 0.35 ? `A little · ${percent(v)}` : v < 0.7 ? `Medium · ${percent(v)}` : `A lot · ${percent(v)}`;
}

/** Voice, pace and background sounds in one place, reachable from the Meditate tab and the player. */
export default function VoicePanel({ settings, onChange, duringMeditation, keepQueued, suspended, onClose }: Props) {
  const [installed, setInstalled] = useState<VoiceDevice | null>(null);
  // The voice whose sample is under way (from the tap until it has been said), and whether it is still
  // being prepared (a natural voice at its best takes a few seconds before it speaks).
  const [listening, setListening] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  // The last sample couldn't start: said under the voices until the next sample. Its line keeps its
  // room until another voice is picked, so a sample after it moves nothing below.
  const [failed, setFailed] = useState(false);
  const [failRoom, setFailRoom] = useState(false);
  // Whether Automatic had tried this device when this screen opened or a voice was last picked: if
  // not, the sample may try it, and the line saying what it uses may then say any of autoCanSay().
  const [tried, setTried] = useState(() => benchVerdict(settings.voiceBench) !== 'untested');
  // Which voice Automatic uses, for a screen reader (the line under the voices says it to the eye),
  // once a sample that may have changed it is over: after Automatic was picked, or tried the device
  // for the first time (a slider's replay, or the sample button's, says nothing new). Not while the
  // sample plays: TalkBack would talk over the voice. Gone when another voice is picked.
  const [autoSaid, setAutoSaid] = useState(false);
  const autoSays = useRef(false); // the sample under way is one of those
  const engineRef = useRef<VoiceEngine | null>(null);
  const requestRef = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // stop() drops everything queued on the phone, not only this screen's sample: that is what makes
  // tapping through several voices quick. When the meditation behind this screen has lines of its
  // own queued, halt() is used instead, which leaves the queue alone.
  const keepQueuedRef = useRef(!!keepQueued);
  keepQueuedRef.current = !!keepQueued;
  const silence = () => (keepQueuedRef.current ? engineRef.current?.halt() : engineRef.current?.stop());

  useEffect(() => {
    installedModels().then(setInstalled);
    // The chosen sounds play while this screen is open, so they can be set by ear.
    playSounds(true);
    return () => {
      requestRef.current++;
      silence();
      playSounds(false);
    };
  }, []);

  const chosen = voiceOption(settings.voiceChoice);
  // A voice this build doesn't include behaves as Automatic, so show it that way.
  const shownAs = (v: VoiceOption) => (installed && v.model && !installed[v.model] ? 'auto' : v.id);
  const selected = shownAs(chosen);
  const listeningRow = listening === null ? null : shownAs(voiceOption(listening));
  const available = VOICES.filter(v => !v.model || installed?.[v.model]);
  const hasNatural = available.some(v => v.model);
  const pace = PACES.find(p => p.speed === settings.speechSpeed && p.pauseScale === settings.pauseScale);

  async function stopSample(said = true) {
    requestRef.current++;
    setListening(null);
    setPreparing(false);
    if (said && autoSays.current) setAutoSaid(true);
    autoSays.current = false;
    await silence();
  }

  // SOS over this screen: a sample under way stops (as if its Stop were tapped), and the sounds with
  // it; they play again as this screen shows again.
  const wasSuspended = useRef(false);
  useEffect(() => {
    if (!!suspended === wasSuspended.current) return;
    wasSuspended.current = !!suspended;
    if (suspended) stopSample(false);
    playSounds(!suspended);
  }, [suspended]); // eslint-disable-line react-hooks/exhaustive-deps

  // Everything here is chosen by ear: picking a voice or letting go of a slider plays the sample.
  // What it is doing shows where it takes no room of its own (the playing voice's Stop, in the place
  // every row keeps for it, and the sample button's label), so nothing on the screen moves while it is
  // prepared, starts, plays or ends.
  async function playSample(using: Settings, picked = false) {
    await silence();
    const request = ++requestRef.current;
    setListening(using.voiceChoice);
    setPreparing(false);
    setFailed(false);
    setAutoSaid(false);
    autoSays.current = shownAs(voiceOption(using.voiceChoice)) === 'auto' && (picked || benchVerdict(using.voiceBench) === 'untested');
    try {
      const engine = await chooseEngine(using, bench => onChange(prev => ({ ...prev, voiceBench: bench })));
      if (request !== requestRef.current) return;
      engineRef.current = engine;
      if (engine.slowToPrepare) {
        // 'Preparing the sample…' until it is ready to be said, then not while it is.
        setPreparing(true);
        engine.preload([{ key: 'sample', text: SAMPLE }]);
        await engine.whenReady(['sample']);
        if (request !== requestRef.current) return;
        setPreparing(false);
      }
      await engine.speak('sample', SAMPLE);
    } catch {
      if (request === requestRef.current) {
        setFailed(true);
        setFailRoom(true);
      }
    } finally {
      if (request === requestRef.current) {
        setListening(null);
        setPreparing(false);
        if (autoSays.current) setAutoSaid(true);
        autoSays.current = false;
        // Hand the speaker back, so music that went quiet for the sample comes up again.
        engineRef.current?.halt();
      }
    }
  }

  function choose(voiceId: string) {
    setFailRoom(false);
    setTried(benchVerdict(settingsRef.current.voiceBench) !== 'untested');
    onChange(prev => ({ ...prev, voiceChoice: voiceId }));
    playSample({ ...settingsRef.current, voiceChoice: voiceId }, true);
  }

  const set = (patch: Partial<Settings>) => onChange(prev => ({ ...prev, ...patch }));
  const replay = () => playSample(settingsRef.current);

  function voiceRow(v: VoiceOption) {
    const isSelected = selected === v.id;
    const playing = listeningRow === v.id;
    return (
      // (Its Stop going, focus goes to the voice: lib/layers.ts.)
      <div key={v.id} className={`voice-row ${isSelected ? 'selected' : ''}`} data-focus-group>
        <button className="voice-pick" aria-pressed={isSelected} aria-describedby={v.id === 'auto' && autoShown ? 'auto-line' : undefined} onClick={() => choose(v.id)}>
          <span className="voice-name">{v.label}</span>
          <span className="voice-detail">{v.detail}</span>
          {/* The row's right end, beside the name's first line: the chosen voice's ✓, or the place
              of the Stop shown while this voice's sample plays. The same in every row, whether its
              sample plays or not, so the words wrap the same either way and no row moves (a tap
              meant for the next voice never picks this one again); a tap there picks the voice. */}
          <span className="voice-end" aria-hidden="true">
            <span className="voice-mark">{isSelected && !playing ? '✓' : ''}</span>
          </span>
        </button>
        {playing && (
          <button className="voice-listen" onClick={() => stopSample()} aria-label={`Stop the ${v.label} sample`}>
            <span className="voice-listen-dot">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect width="10" height="10" rx="1.5" fill="currentColor" /></svg>
            </span>
          </button>
        )}
      </div>
    );
  }

  const bench = settings.voiceBench;
  // Under the voices while Automatic is chosen (where there are natural voices to choose from): what
  // it uses on this device. As tall as the tallest it can say until another voice is picked (all it
  // can say on this phone once it has tried the device, if a sample may try it; that a sample couldn't
  // start, once one hasn't), so a sample's start or end changes its words, never its height.
  const autoShown = selected === 'auto' && !!installed && hasNatural;
  const autoText = !autoShown
    ? ''
    : benchVerdict(bench) === 'untested'
      ? AUTO_UNTESTED
      : benchVerdict(bench) === 'low-memory'
        ? AUTO_LOW_MEMORY
        : autoUses(automaticVoice(bench, installed!));
  const footRoom = [...(autoShown ? (tried ? [autoText] : [AUTO_UNTESTED, ...autoCanSay(installed!)]) : []), ...(failRoom ? [FAILED] : [])];

  function setLayer(id: string, patch: { on?: boolean; volume?: number }) {
    onChange(prev => {
      const current = prev.sounds[id] ?? { on: false, volume: DEFAULT_SOUND_VOLUME };
      return { ...prev, sounds: { ...prev.sounds, [id]: { ...current, ...patch } } };
    });
  }

  const anySound = SOUND_LAYERS.some(l => settings.sounds[l.id]?.on);

  return (
    // A modal layer, named by its title, which has focus as it opens (lib/layers.ts).
    <div className="exercise-overlay voice-panel" role="dialog" aria-modal="true" aria-labelledby="voice-title" data-layer="voice">
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          <button className="back-btn" onClick={onClose} aria-label={duringMeditation ? 'Back to the meditation' : 'Go back'}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M19 12H5M12 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        <div className="exercise-scroll">
          <div className="exercise-title" id="voice-title" data-layer-title>Voice &amp; sounds</div>
          <p className="settings-row-sub mt-2 mb-6">
            {duringMeditation
              ? 'Your meditation is paused. It carries on from the same sentence, with these settings, when you go back.'
              : 'Set by ear: tap a voice or move a slider to hear it.'}
          </p>

          <div className="settings-section">
            <div className="section-label">Voice</div>
            <div className="card settings-card">
              {VOICE_GROUPS.map(group => {
                const voices = available.filter(v => v.group === group);
                if (voices.length === 0) return null;
                return (
                  <div key={group} className="voice-group">
                    {group !== 'Recommended' && <div className="voice-group-title">{group}</div>}
                    <div className="voice-list">{voices.map(voiceRow)}</div>
                  </div>
                );
              })}
              {footRoom.length > 0 && (
                <p className="settings-row-sub mt-2 steady-words">
                  {footRoom.map(t => <span key={t} className="steady-words-room" aria-hidden="true">{t}</span>)}
                  <span className="steady-words-now" id="auto-line">{failed ? FAILED : autoText}</span>
                </p>
              )}
              {/* What the sample is doing, for a screen reader: there from the start, so it is read. And,
                  once it is over, which voice Automatic uses (autoSaid). */}
              <p className="sr-only" role="status">{preparing ? PREPARING : failed ? FAILED : autoSaid && autoText !== AUTO_UNTESTED ? autoText : ''}</p>
              {installed && !hasNatural && (
                <p className="settings-row-sub mt-2">Natural voices are available in the Android app.</p>
              )}
            </div>
          </div>

          <div className="settings-section">
            <div className="section-label">Fine-tune the voice</div>
            <div className="card settings-card">
              <Slider
                id="voice-softness"
                label="Softness"
                value={settings.voiceSoftness}
                min={0}
                max={1}
                step={0.05}
                text={amount}
                onChange={v => set({ voiceSoftness: v })}
                onCommit={replay}
              />
              <p className="settings-row-sub">Takes the edge off the voice and makes it warmer.</p>

              <Slider
                id="voice-speed"
                label="Speaking speed"
                value={settings.speechSpeed}
                min={SPEED_RANGE.min}
                max={SPEED_RANGE.max}
                step={SPEED_RANGE.step}
                text={v => `${percent(v)} of natural`}
                onChange={v => set({ speechSpeed: v })}
                onCommit={replay}
              />
              {hasNatural && settings.speechSpeed < MIN_STUDIO_SPEED && (
                <p className="settings-row-sub">
                  The natural voices stay clear by not speaking slower than 75%. Below that they leave longer silences instead.
                </p>
              )}

              <Slider
                id="voice-pauses"
                label="Silences between lines"
                value={settings.pauseScale}
                min={PAUSE_RANGE.min}
                max={PAUSE_RANGE.max}
                step={PAUSE_RANGE.step}
                text={v => (v === 1 ? 'As written' : `${v.toFixed(1)}× as long`)}
                onChange={v => set({ pauseScale: v })}
              />

              <Slider
                id="voice-space"
                label="Room echo"
                value={settings.voiceSpace}
                min={0}
                max={1}
                step={0.05}
                text={amount}
                onChange={v => set({ voiceSpace: v })}
                onCommit={replay}
              />
              <p className="settings-row-sub">Off by default. Adds the echo of a quiet room around the voice.</p>

              <div className="settings-row-title mt-4">Quick pace</div>
              <div className="chip-row">
                {PACES.map(p => (
                  <button
                    key={p.id}
                    className={`chip ${pace?.id === p.id ? 'selected' : ''}`}
                    aria-pressed={pace?.id === p.id}
                    onClick={() => set({ speechSpeed: p.speed, pauseScale: p.pauseScale })}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {installed?.supertonic && (
                <>
                  <div className="settings-row-title mt-4">Sound quality</div>
                  <div className="chip-row">
                    {([['best', 'Best sound'], ['fast', 'Start sooner']] as const).map(([value, label]) => (
                      <button
                        key={value}
                        className={`chip ${settings.voiceQuality === value ? 'selected' : ''}`}
                        aria-pressed={settings.voiceQuality === value}
                        onClick={() => set({ voiceQuality: value })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="settings-row-sub mt-2">
                    "Start sooner" prepares a new meditation about three times faster, with a slightly rougher voice.
                  </p>
                </>
              )}

              <button className="btn btn-outline w-full mt-4" onClick={listening ? () => stopSample() : replay}>
                <span className="steady-label">
                  {SAMPLE_LABELS.map(t => (t === (preparing ? PREPARING : listening ? 'Stop the sample' : 'Play a sample')
                    ? <span key={t}>{t}</span>
                    : <span key={t} className="steady-words-room" aria-hidden="true">{t}</span>))}
                </span>
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="section-label">Background sounds</div>
            <div className="card settings-card">
              <p className="settings-row-sub">
                Switch on any mix of sounds to play under the voice. They keep playing with the screen off and fade out when the meditation ends.
              </p>
              {!soundsSupported() && (
                <p className="settings-row-sub mt-2">Background sounds play in the Android app.</p>
              )}
              <div className="sound-list">
                {SOUND_LAYERS.map(layer => {
                  const state = settings.sounds[layer.id] ?? { on: false, volume: DEFAULT_SOUND_VOLUME };
                  return (
                    <div key={layer.id} className={`sound-row ${state.on ? 'on' : ''}`}>
                      <div className="settings-row">
                        <div>
                          <div className="settings-row-title">{layer.label}</div>
                          <div className="settings-row-sub">{layer.detail}</div>
                        </div>
                        <button
                          role="switch"
                          aria-checked={state.on}
                          aria-label={layer.label}
                          className={`switch ${state.on ? 'on' : ''}`}
                          onClick={() => setLayer(layer.id, { on: !state.on })}
                        >
                          <span className="switch-knob" />
                        </button>
                      </div>
                      {/* Always laid out, so switching a sound on or off moves nothing below it
                          (a tap meant for the next switch never lands on this slider). */}
                      <Slider
                        id={`sound-${layer.id}`}
                        label="Volume"
                        value={state.volume}
                        min={0.05}
                        max={1}
                        step={0.05}
                        text={percent}
                        off={!state.on}
                        onChange={v => setLayer(layer.id, { volume: v })}
                      />
                    </div>
                  );
                })}
              </div>
              {/* (There with no sound on too, dimmed: its going would move the rows above it at the
                  end of the scroll.) */}
              <button
                className="btn btn-ghost w-full mt-4"
                disabled={!anySound}
                onClick={() => onChange(prev => ({
                  ...prev,
                  sounds: Object.fromEntries(Object.entries(prev.sounds).map(([id, s]) => [id, { ...s, on: false }])),
                }))}
              >
                Turn all sounds off
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
