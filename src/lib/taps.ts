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
