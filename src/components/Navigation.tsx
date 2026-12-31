import { useLayoutEffect, useRef } from 'react';
import { Tab } from '../types';

interface Props {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
}

export default function Navigation({ activeTab, onTabChange }: Props) {
  const ref = useRef<HTMLElement>(null);

  // The bar is as tall as its labels, which grow with the phone's text size. The space at the end of
  // each tab is placed from its real height (--nav-h on .app).
  // Where the four labels and the room beside each (.nav-tab's padding) are wider than the bar (the
  // largest text on a narrow phone), the labels are drawn smaller, all four alike, just enough to fit
  // (--nav-fit, a transform, which the phone's text size does not undo): they keep a gap between them
  // and 'Check-In' keeps to one line. Measured on the labels as the phone lays them out, so it holds
  // for any font; wherever they fit, they are left as they are.
  useLayoutEffect(() => {
    const nav = ref.current;
    const app = nav?.parentElement;
    if (!nav || !app) return;
    const labels = [...nav.querySelectorAll<HTMLElement>('.nav-label')];
    const measure = () => {
      const h = nav.offsetHeight;
      if (h > 0) app.style.setProperty('--nav-h', `${h}px`); // 0 while hidden: keep the last height
      let fit = 1;
      for (const label of labels) {
        const tab = label.parentElement as HTMLElement;
        const s = getComputedStyle(tab);
        const room = tab.getBoundingClientRect().width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
        // Its width as laid out: as drawn, less the scale it is drawn at now.
        const t = getComputedStyle(label).transform;
        const wide = label.getBoundingClientRect().width / (t.startsWith('matrix(') ? parseFloat(t.slice(7)) || 1 : 1);
        if (room > 0 && wide > room) fit = Math.min(fit, room / wide);
      }
      if (fit < 1) nav.style.setProperty('--nav-fit', `${Math.floor(fit * 1000) / 1000}`);
      else nav.style.removeProperty('--nav-fit');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav, { box: 'border-box' });
    for (const label of labels) observer.observe(label);
    return () => observer.disconnect();
  }, []);

  return (
    <nav className="nav" ref={ref}>
      <button
        className={`nav-tab ${activeTab === 'home' ? 'active' : ''}`}
        onClick={() => onTabChange('home')}
        aria-current={activeTab === 'home' ? 'page' : undefined}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path d="M3 9.5L12 3l9 6.5V20a1 1 0 01-1 1H4a1 1 0 01-1-1V9.5z" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M9 21V12h6v9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="nav-label">Home</span>
      </button>

      <button
        className={`nav-tab ${activeTab === 'checkin' ? 'active' : ''}`}
        onClick={() => onTabChange('checkin')}
        aria-current={activeTab === 'checkin' ? 'page' : undefined}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="nav-label">Check-In</span>
      </button>

      <button
        className={`nav-tab ${activeTab === 'meditate' ? 'active' : ''}`}
        onClick={() => onTabChange('meditate')}
        aria-current={activeTab === 'meditate' ? 'page' : undefined}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="nav-label">Meditate</span>
      </button>

      <button
        className={`nav-tab ${activeTab === 'toolbox' ? 'active' : ''}`}
        onClick={() => onTabChange('toolbox')}
        aria-current={activeTab === 'toolbox' ? 'page' : undefined}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <rect x="3" y="3" width="7" height="7" rx="1" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="14" y="3" width="7" height="7" rx="1" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="3" y="14" width="7" height="7" rx="1" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="14" y="14" width="7" height="7" rx="1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="nav-label">Toolbox</span>
      </button>
    </nav>
  );
}
