import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CheckinEntry } from '../types';
import { CategoryBadge } from './ExerciseCard';

interface Props {
  checkins: CheckinEntry[];
  onClose: () => void;
}

/** How many check-ins are drawn at first, and how many more each 'Show older' adds. */
const PAGE = 60;

interface Month {
  key: string;
  label: string;
  count: number;
  average: number;
  /** How many check-ins, newest first, go up to the end of this month. */
  end: number;
}

const monthKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`;

export default function HistoryView({ checkins, onClose }: Props) {
  const sorted = useMemo(() => [...checkins].sort((a, b) => b.at.localeCompare(a.at)), [checkins]);
  const [limit, setLimit] = useState(PAGE);

  // Each month's summary counts all of its check-ins, also those not shown yet.
  const months = useMemo(() => {
    const m = new Map<string, Month & { sum: number }>();
    sorted.forEach((c, i) => {
      const d = new Date(c.at);
      const key = monthKey(d);
      let e = m.get(key);
      if (!e) {
        e = { key, label: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), count: 0, average: 0, sum: 0, end: 0 };
        m.set(key, e);
      }
      e.count++;
      e.sum += c.level;
      e.end = i + 1;
    });
    for (const e of m.values()) e.average = Math.round((e.sum / e.count) * 10) / 10;
    return m;
  }, [sorted]);

  // The shown check-ins, in their months, newest first.
  const groups = useMemo(() => {
    const out: { month: Month; items: CheckinEntry[] }[] = [];
    for (const c of sorted.slice(0, limit)) {
      const month = months.get(monthKey(new Date(c.at)))!;
      if (out.length === 0 || out[out.length - 1].month !== month) out.push({ month, items: [] });
      out[out.length - 1].items.push(c);
    }
    return out;
  }, [sorted, limit, months]);

  const thisYear = new Date().getFullYear();
  const older = sorted.length - limit;

  // 'Go to a month': draws the check-ins down to the end of that month (if not drawn yet), then
  // brings its heading to the top, so an older month is one choice away rather than many screens.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [goTo, setGoTo] = useState<string | null>(null);
  function jump(key: string) {
    const month = months.get(key);
    if (!month) return;
    setLimit(l => Math.max(l, month.end));
    setGoTo(key);
  }
  useLayoutEffect(() => {
    if (!goTo) return;
    const sc = scrollRef.current;
    const head = document.getElementById(`month-${goTo}`);
    const section = head?.closest('section');
    if (sc && section) sc.scrollTop += section.getBoundingClientRect().top - sc.getBoundingClientRect().top;
    head?.focus({ preventScroll: true });
    setGoTo(null);
  }, [goTo]);

  // Once the month picker has scrolled away (after a jump, or a long way down), 'Go to a month' in
  // the top bar brings it back: to the top of the history, with the picker focused. Hidden while the
  // whole picker is in view.
  const pickerRef = useRef<HTMLSelectElement>(null);
  const [pickerAway, setPickerAway] = useState(false);
  const hasPicker = months.size > 1;
  useEffect(() => {
    const sc = scrollRef.current;
    const picker = pickerRef.current;
    if (!sc || !picker) return;
    const seen = new IntersectionObserver(([e]) => {
      setPickerAway(e.intersectionRatio < 1 && e.boundingClientRect.top < (e.rootBounds?.top ?? 0));
    }, { root: sc, threshold: [0, 1] });
    seen.observe(picker);
    return () => seen.disconnect();
  }, [hasPicker]);
  function backToPicker() {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    pickerRef.current?.focus({ preventScroll: true });
  }

  // The last 'Show older' goes once it has drawn the oldest check-ins: focus goes to the first of them
  // (or to its month's heading, where it starts a month), not back to the page's start, and the
  // history stays where it is.
  const [focusFrom, setFocusFrom] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (focusFrom === null) return;
    const item = scrollRef.current?.querySelectorAll<HTMLElement>('.history-item')[focusFrom];
    const starts = item && !item.previousElementSibling;
    (starts ? item.closest('section')?.querySelector<HTMLElement>('.history-month-title') : item)?.focus({ preventScroll: true });
    setFocusFrom(null);
  }, [focusFrom]);
  function showOlder() {
    if (older <= PAGE) setFocusFrom(limit);
    setLimit(l => l + PAGE);
  }

  return (
    // A modal layer, named by its title, which has focus as it opens (lib/layers.ts).
    <div className="exercise-overlay" role="dialog" aria-modal="true" aria-labelledby="history-title" data-layer="history">
      <div className="exercise-overlay-inner">
        <div className="exercise-top-bar">
          <button className="back-btn" onClick={onClose} aria-label="Go back">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M19 12H5M12 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {hasPicker && pickerAway && (
            <button type="button" className="bar-btn history-to-picker" onClick={backToPicker} aria-label="Go to a month">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
                <path d="M3.5 10h17M8 3v4M16 3v4" strokeLinecap="round" />
              </svg>
            </button>
          )}
          {/* Holds the corner free for the SOS pill that floats over it. */}
          <span className="sos-space player-sos-space history-sos-space" aria-hidden="true">SOS</span>
        </div>
        <div className="exercise-scroll" ref={scrollRef}>
          <div className="exercise-title" id="history-title" data-layer-title>Check-in history</div>
          <p className="exercise-subtitle">Noticing patterns, not judging them.</p>

          {months.size > 1 && (
            <div className="history-jump">
              <label className="settings-row-title" htmlFor="history-jump">Go to a month</label>
              <select
                id="history-jump"
                ref={pickerRef}
                className="form-input w-full mt-2"
                value=""
                onChange={e => jump(e.target.value)}
              >
                <option value="" disabled>Choose a month</option>
                {[...months.values()].map(m => (
                  <option key={m.key} value={m.key}>
                    {m.label} · {m.count} check-in{m.count !== 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {sorted.length === 0 && (
            <p className="settings-row-sub">No check-ins yet. Your entries will appear here.</p>
          )}

          {groups.map(({ month, items }) => (
            <section key={month.key} className="history-month" aria-labelledby={`month-${month.key}`}>
              <h2 className="section-label history-month-title" id={`month-${month.key}`} tabIndex={-1}>{month.label}</h2>
              <div className="history-month-summary">
                {month.count} check-in{month.count !== 1 ? 's' : ''} · average anxiety {month.average}/10
              </div>
              <div className="history-list">
                {items.map(c => {
                  const d = new Date(c.at);
                  return (
                    <div key={c.id} className="card history-item" tabIndex={-1}>
                      <div className="history-top">
                        <div>
                          <div className="history-date">
                            {d.toLocaleDateString(undefined, {
                              weekday: 'short', month: 'short', day: 'numeric',
                              ...(d.getFullYear() !== thisYear ? { year: 'numeric' } : {}),
                            })}
                          </div>
                          <div className="history-time">
                            {d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                          </div>
                        </div>
                        <div className="history-level">{c.level}<span>/10</span></div>
                      </div>
                      {c.feeling && <div className="history-feeling">{c.feeling}</div>}
                      {c.focus.length > 0 && (
                        <div className="exercise-card-footer">
                          {c.focus.map(f => <CategoryBadge key={f} category={f} />)}
                        </div>
                      )}
                      {c.note && <div className="history-note user-text">{c.note}</div>}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {older > 0 && (
            <button className="btn btn-secondary w-full mt-4" onClick={showOlder}>
              Show older check-ins ({older} more)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
