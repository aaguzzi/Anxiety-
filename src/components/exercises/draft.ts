import { createContext, Dispatch, SetStateAction, useCallback, useContext, useRef, useState } from 'react';

/**
 * What the person has written or chosen in an exercise they left before its end (by the round button
 * at the top or the phone's back gesture), so that opening the same exercise again finds it as they
 * left it. Kept in memory only: it is gone when the app is closed, and what someone wrote about how
 * they feel is never saved to the phone. Reaching the exercise's closing screen, or 'Start again',
 * clears it ('Start again' with a short 'Undo', which puts it back: ExerciseModal).
 */
const drafts = new Map<string, Record<string, unknown>>();

/** One opening of one exercise: its kept answers, until the exercise reaches its end. */
export class Draft {
  private id: string;
  private ended = false;
  private values: Record<string, unknown>;
  private written?: () => void;
  /** Something was kept from an earlier opening. */
  readonly restored: boolean;

  /** `fresh`: started again, with nothing of before; `written`: called once, as its first answer is
      given ('Start again' can be undone until then: ExerciseModal). */
  constructor(id: string, fresh = false, written?: () => void) {
    this.id = id;
    if (fresh) drafts.delete(id);
    this.values = drafts.get(id) ?? {};
    this.restored = Object.keys(this.values).length > 0;
    this.written = written;
  }

  /** Everything this opening holds, as it is now (for 'Undo' after 'Start again'). */
  kept() {
    return { ...this.values };
  }

  has(field: string) {
    return !this.ended && field in this.values;
  }

  get(field: string) {
    return this.values[field];
  }

  put(field: string, value: unknown) {
    if (this.ended) return;
    this.values[field] = value;
    drafts.set(this.id, this.values);
    const first = this.written;
    this.written = undefined;
    first?.();
  }

  /** The field is back to how the exercise starts: there is nothing of it to keep. */
  drop(field: string) {
    if (this.ended) return;
    delete this.values[field];
    if (Object.keys(this.values).length > 0) drafts.set(this.id, this.values);
    else if (drafts.get(this.id) === this.values) drafts.delete(this.id);
  }

  /** The exercise reached its end, or is started again: nothing is kept from this opening any more. */
  end() {
    this.ended = true;
    if (drafts.get(this.id) === this.values) drafts.delete(this.id);
  }
}

/** What an opening held, kept again for the exercise ('Undo' after 'Start again'): the next opening
    finds it, as if it had never been cleared. */
export function keepAgain(id: string, values: Record<string, unknown>) {
  if (Object.keys(values).length > 0) drafts.set(id, { ...values });
}

export const DraftContext = createContext<Draft | null>(null);

/**
 * useState for an answer (or the step it was given at) that should still be there if the person
 * leaves the exercise and opens it again.
 */
export function useDraft<T>(field: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const draft = useContext(DraftContext);
  // How the exercise starts, also when it opens with a kept answer, so an answer changed and then
  // changed back (a value chosen and unchosen, a circle ticked and unticked, words typed and
  // deleted) is not something kept: the exercise then opens as new, without 'You're back where
  // you left off'.
  const [start] = useState<T>(() => (typeof initial === 'function' ? (initial as () => T)() : initial));
  const [value, setValue] = useState<T>(() => (draft?.has(field) ? draft.get(field) as T : start));
  // The latest value, so a change worked out from the one before is kept at once, in the handler.
  const latest = useRef(value);
  latest.current = value;
  const set = useCallback((next: SetStateAction<T>) => {
    const v = typeof next === 'function' ? (next as (prev: T) => T)(latest.current) : next;
    latest.current = v;
    if (sameAnswer(v, start)) draft?.drop(field);
    else draft?.put(field, v);
    setValue(v);
  }, [draft, field, start]);
  return [value, set];
}

/**
 * Whether two answers say the same: equal strings, numbers and booleans, lists with the same items
 * in the same places, and records with the same entries, where an entry that is empty ('') is the
 * same as none (an intention written and deleted again).
 */
function sameAnswer(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameAnswer(x, b[i]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const filled = (o: object) => Object.entries(o).filter(([, v]) => v !== '' && v !== undefined);
    const fa = filled(a), fb = new Map(filled(b));
    return fa.length === fb.size && fa.every(([k, v]) => fb.has(k) && sameAnswer(v, fb.get(k)));
  }
  return false;
}
