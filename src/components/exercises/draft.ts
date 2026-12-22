import { createContext, Dispatch, SetStateAction, useCallback, useContext, useRef, useState } from 'react';

/**
 * What the person has written or chosen in an exercise they left before its end (by the round button
 * at the top or the phone's back gesture), so that opening the same exercise again finds it as they
 * left it. Kept in memory only: it is gone when the app is closed, and what someone wrote about how
 * they feel is never saved to the phone. Reaching the exercise's closing screen, or 'Start again',
 * clears it.
 */
const drafts = new Map<string, Record<string, unknown>>();

/** One opening of one exercise: its kept answers, until the exercise reaches its end. */
export class Draft {
  private id: string;
  private ended = false;
  private values: Record<string, unknown>;
  /** Something was kept from an earlier opening. */
  readonly restored: boolean;

  constructor(id: string, fresh = false) {
    this.id = id;
    if (fresh) drafts.delete(id);
    this.values = drafts.get(id) ?? {};
    this.restored = Object.keys(this.values).length > 0;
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
  }

  /** The exercise reached its end, or is started again: nothing is kept from this opening any more. */
  end() {
    this.ended = true;
    if (drafts.get(this.id) === this.values) drafts.delete(this.id);
  }
}

export const DraftContext = createContext<Draft | null>(null);

/**
 * useState for an answer (or the step it was given at) that should still be there if the person
 * leaves the exercise and opens it again.
 */
export function useDraft<T>(field: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const draft = useContext(DraftContext);
  const [value, setValue] = useState<T>(() => {
    if (draft?.has(field)) return draft.get(field) as T;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  // The latest value, so a change worked out from the one before is kept at once, in the handler.
  const latest = useRef(value);
  latest.current = value;
  const set = useCallback((next: SetStateAction<T>) => {
    const v = typeof next === 'function' ? (next as (prev: T) => T)(latest.current) : next;
    latest.current = v;
    draft?.put(field, v);
    setValue(v);
  }, [draft, field]);
  return [value, set];
}
