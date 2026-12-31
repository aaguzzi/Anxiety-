import { useMemo, useRef } from 'react';

/** When a tap was made (its event's time, on performance.now()'s clock), not when it is handled: the
    phone can be busy a while just after a screen changes. */
export const tapTime = (e: { timeStamp: number }) => (e.timeStamp > 0 && e.timeStamp <= performance.now() ? e.timeStamp : performance.now());

/**
 * How long a screen that has just come where the finger is takes no tap there: a second tap, quick, as
 * in a panic, or made because the screen seemed not to change, lands on what came under the finger,
 * and is not meant for it. After SOS opens, its top 'Get help' (where the SOS pill was: it would skip
 * the breathing for the list of crisis lines; SOSFlow). After SOS closes, whatever it closes back
 * onto, all but the SOS pill (App): a card of a scrolled tab, the exercise's round close button or its
 * controls and text fields, the check-in's '← Back'. 'Close SOS', 'Call 988' and 'Call 911' take the
 * first tap at once, always.
 */
export const SECOND_TAP_MS = 600;

/**
 * How long, after a finger's tap that moved on a step, what is then where it was takes no tap again
 * (a keyboard's or a screen reader's click is never held): a double tap, or a tap again because the
 * new step's words had not yet faded in and nothing seemed to change, would go on (or back) two
 * steps, the one between unseen. The exercises' Continue and 'Complete' (StepBar) and the check-in's
 * '← Back', in the same place on every step; in SOS, whatever the next step has where the tap was
 * (its Next, a skip, an answer: SOSFlow). Two taps as far apart as a person reading a step makes go
 * on two steps.
 */
export const STEP_AGAIN_MS = 450;

/**
 * How near where a tap moved on a step a second tap is taken to be that tap's second (within this, in
 * px, of it: a finger's taps land a few px apart, and the phone moves a tap that falls between two
 * targets onto the nearer).
 */
export const NEAR_PX = 40;

/**
 * How long, after a finger's tap that opened a question or a screen, what cannot be undone takes no
 * finger's tap where that tap was (within NEAR_PX of it): an exercise's 'Start again' and the
 * player's 'Start from the beginning' and 'Start over' after the tap that opened them (App); and, on
 * Meditate, the place a delete X was tapped, when the screen's going up to show Delete and Keep has
 * taken the X from under the finger. A person reading what came there and then choosing it is slower
 * than this; a second tap made because nothing seemed to happen is not. (Settings' 'Yes, delete
 * everything' is held with no end: until a finger has touched the screen elsewhere; SettingsView.)
 */
export const LONG_HOLD_MS = 1500;

/** Where and when a finger's tap was made (far off and long ago for a keyboard's or a screen reader's
    click, which has no place of its own: e.detail is 0). */
export type TapAt = { x: number; y: number; t: number };
export const NO_TAP: TapAt = { x: -1e4, y: -1e4, t: -Infinity };
type Click = { timeStamp: number; detail: number; clientX: number; clientY: number };
export const tapAt = (e: Click): TapAt => (e.detail > 0 ? { x: e.clientX, y: e.clientY, t: tapTime(e) } : NO_TAP);

/** Whether a click is a finger's second tap where `first` was, within `ms` of it. */
export const secondTap = (e: Click, first: TapAt, ms: number) =>
  e.detail > 0 && tapTime(e) - first.t < ms && Math.hypot(e.clientX - first.x, e.clientY - first.y) < NEAR_PX;

/**
 * A screen's hold on a finger's quick second tap where its first tap took away or moved what was under
 * the finger and left another control there: Meditate's delete X (its play button comes there), Keep
 * and Delete (the next meditation's, or 'Show all'), 'Show all' and 'Show more'; the breathing bar's
 * Begin and Stop (Pause, Begin).
 * Within STEP_AGAIN_MS and NEAR_PX of such a tap (`moved`), the next finger's tap on the screen (`hold`,
 * its capture-phase handlers) is not taken: neither its click nor its mousedown, which would take
 * focus from where it has gone (Keep). Every other tap is taken at once (and one taken elsewhere ends
 * the hold), and a keyboard's or a screen reader's click is never held.
 */
export function useTapHold(ms = STEP_AGAIN_MS) {
  const at = useRef<TapAt>(NO_TAP);
  const span = useRef(ms);
  return useMemo(() => {
    const held = (e: Click & { type: string; preventDefault(): void; stopPropagation(): void }) => {
      if (secondTap(e, at.current, span.current)) {
        e.preventDefault();
        e.stopPropagation();
      } else if (e.type === 'click' && e.detail > 0) {
        // A tap taken elsewhere: the person has gone on.
        at.current = NO_TAP;
      }
    };
    return {
      moved: (e: Click) => { at.current = tapAt(e); span.current = ms; },
      /** The last tap's place is held for `longer` ms from that tap instead (LONG_HOLD_MS). */
      longer: (longer: number) => { span.current = Math.max(span.current, longer); },
      hold: { onMouseDownCapture: held, onClickCapture: held },
    };
  }, [ms]);
}
