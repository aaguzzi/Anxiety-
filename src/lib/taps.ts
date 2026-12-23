/** When a tap was made (its event's time, on performance.now()'s clock), not when it is handled: the
    phone can be busy a while just after a screen changes. */
export const tapTime = (e: { timeStamp: number }) => (e.timeStamp > 0 && e.timeStamp <= performance.now() ? e.timeStamp : performance.now());
