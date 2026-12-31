import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';

/**
 * The screens that cover the tabs (App.tsx: an exercise, the player, SOS, Settings, the history,
 * Voice & sounds, Welcome) are each a modal layer for a screen reader: a dialog (role="dialog",
 * aria-modal, named by its title), the last one in the app the one on top. While one shows, what is
 * under it (the tab, the tab bar, and a layer under it: an exercise or the player under SOS or Voice &
 * sounds) is inert and aria-hidden (aria-hidden for WebViews without inert), so TalkBack neither reads
 * it nor can act on it; the SOS pill is not (it is above every layer but SOS itself), and is read as
 * part of the layer on top (aria-owns), so it stays in reach even where the phone hides all that is
 * outside a modal dialog: in its top bar, after its Close or Back and before its title, as it is seen
 * (first on the page, App.tsx, it is read first on a tab too).
 *
 * Focus goes with the layers, for a screen reader, and so that a keyboard's Tab stays in the layer:
 * - a layer opening: to its title ([data-layer-title]; SOS: the step's heading), unless something in
 *   it already has focus (Settings back from Voice & sounds, on 'Open Voice & sounds');
 * - a layer closing: back to the control that opened it (the SOS pill, an exercise's card, a
 *   meditation's play button, 'Open Voice & sounds', Settings' button), found again if it was drawn
 *   anew (the SOS pill), also where focus is on the SOS pill only because SOS closed over the layer;
 *   where it is gone, to the title of what is now on top, or the tab's first words. A layer that took
 *   another's place (Voice & sounds opened from Settings, SOS from Welcome's pill) gives that one back
 *   as it closes: drawn again, it keeps who opened it first, and focus goes back as at a close;
 *   nothing else is kept of a layer once it has gone;
 * - inside the layer on top, where what had focus goes or can no longer have it (it is taken away,
 *   disabled or hidden) and focus would fall to the page: to what took its place. In its own bar
 *   ([data-focus-group]: Begin to Pause, Stop to Begin), the first control there; else an end
 *   screen's title (the last step's button, 'A little calmer'); else the step's heading
 *   ([data-step-heading]: SOS's steps, a StepBar step's words); else the start of the step
 *   ([data-step-start]: its title); else the first words of what came in its place ('Notice it' to
 *   the thought as a thought); else the layer's title.
 * Nothing a sighted person sees changes: focus is moved without scrolling (but back to the opener
 * after a keyboard's use, which may bring it into view: Tab, Enter, Space or the arrows, but not what
 * is typed into a text field, nor the phone's Back), and shows no ring: a heading or words given focus
 * ([tabindex="-1"]:focus, index.css), and a control given focus while no keyboard is in use (marked
 * data-quiet-focus until it loses focus or the keyboard's Tab or an arrow is pressed: Chrome rings
 * what a script focuses after any key, a soft keyboard's too; not when only the app went to the
 * background, as another app or the lock screen came, which gives it focus back as it returns). A text
 * field is never given focus this way (that would put the keyboard up).
 */

const LAYER = '.exercise-overlay';
const CONTROL = 'button:not(:disabled), a[href], [role="button"]:not([aria-disabled="true"])';
const FIELD = 'input, textarea, select, [contenteditable]';

const layersOf = (app: HTMLElement) => [...app.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e.matches(LAYER));

/** The SOS pill read in the top bar of the layer on top (Close or Back, then the pill, then the title:
    as it is seen), and in no other (see above). Again whenever the page changes, should the bar be
    drawn anew. */
function ownPill(app: HTMLElement) {
  const now = layersOf(app), top = now[now.length - 1];
  const pill = app.querySelector<HTMLElement>(':scope > .sos-fab');
  const owner = top && pill?.id ? top.querySelector<HTMLElement>('.exercise-top-bar') ?? top : null;
  for (const el of app.querySelectorAll('[aria-owns]')) if (el !== owner) el.removeAttribute('aria-owns');
  if (owner && pill && owner.getAttribute('aria-owns') !== pill.id) owner.setAttribute('aria-owns', pill.id);
}

/** Drawn, not hidden from a screen reader, and (for a control) able to take focus. */
function shown(el: Element) {
  if (!(el instanceof HTMLElement) || !el.isConnected || el.closest('[aria-hidden="true"], [inert]')) return false;
  if (el.getClientRects().length === 0) return false;
  return getComputedStyle(el).visibility === 'visible';
}
const usable = (el: Element) => shown(el) && !el.matches(':disabled');
const first = (els: Iterable<Element>) => { for (const e of els) if (shown(e)) return e as HTMLElement; return null; };

/** The first words in `root` (an element with words of its own), or the control they are in. */
function firstWords(root: Element): HTMLElement | null {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  for (let el: Node | null = root; el; el = walk.nextNode()) {
    const e = el as HTMLElement;
    if (e.matches(FIELD) || e.closest(FIELD)) continue;
    const own = [...e.childNodes].some(n => n.nodeType === Node.TEXT_NODE && !!n.textContent?.trim());
    if (!own || !shown(e)) continue;
    const control = e.closest<HTMLElement>('button, a[href]');
    if (control) { if (usable(control)) return control; continue; }
    return e;
  }
  return null;
}

/** Focus without scrolling (unless `scroll`), and without a ring where it is not a control or `quiet` (index.css). */
function focusOn(el: HTMLElement, quiet: boolean, scroll = false) {
  if (!el.matches(`${CONTROL}, [tabindex]`)) el.setAttribute('tabindex', '-1');
  if (quiet) el.setAttribute(QUIET, '');
  else el.removeAttribute(QUIET);
  el.focus({ preventScroll: !scroll });
}
const QUIET = 'data-quiet-focus';

/** The layer's title, for it opening or where nothing else is left. */
const titleOf = (layer: HTMLElement) => first(layer.querySelectorAll('[data-layer-title]')) ?? layer;

/** Where focus goes inside a layer when what had it goes (see above). */
function replacement(layer: HTMLElement, group: Element | null, added: Element[]): HTMLElement {
  if (group?.isConnected && layer.contains(group)) {
    for (const c of group.querySelectorAll(CONTROL)) if (usable(c)) return c as HTMLElement;
  }
  const end = first(layer.querySelectorAll('.completion-title'));
  if (end) return end;
  const heading = first(layer.querySelectorAll('[data-step-heading]'));
  if (heading) return heading;
  const start = first(layer.querySelectorAll('[data-step-start]'));
  const begins = start && (first(start.querySelectorAll('.step-title')) ?? firstWords(start));
  if (begins) return begins;
  for (const n of added) {
    const words = layer.contains(n) ? firstWords(n) : null;
    if (words) return words;
  }
  return titleOf(layer);
}

/** The tab's first words, for when nothing else is left (a layer closed whose opener is gone, the
    tab changed from what had focus in it: App.tsx). */
export const tabStart = (app: HTMLElement) => {
  const screen = app.querySelector('.screen');
  return screen ? firstWords(screen) : null;
};

/** Focus put on words (or a control) by the app for a screen reader, not by a keyboard: no scroll,
    no ring (see above). A tab's steps (the check-in) and the tab coming (App.tsx). */
export const focusQuietly = (el: HTMLElement) => focusOn(el, true);

/**
 * In App, with the app's element and what changes when a layer opens or closes (`layers`): keeps
 * the layers modal and focus with them (see above). Returns what the phone's Back calls first: it is
 * not a keyboard's, so focus going back with it neither scrolls nor shows a ring.
 */
export function useModalLayers(appRef: RefObject<HTMLElement>, layers: string): () => void {
  const st = useRef({
    top: null as HTMLElement | null,
    shown: [] as HTMLElement[],
    // Who opened each layer (by its data-layer), to go back to as it closes; and the layer each one
    // took the place of (Settings for Voice & sounds opened from it), to be drawn again as it closes.
    // Only for layers shown or still to come back (nothing stale makes an opening look like a return).
    openers: new Map<string, Element>(),
    replaced: new Map<string, string>(),
    // The last controls used or focused, latest last (the opener of a layer opening now: the latest
    // not in it, as the layer may have given focus to something of its own as it was drawn), and
    // whether a keyboard was used last (focus going back may then scroll it into view).
    trail: [] as Element[],
    keyed: false,
    // What has focus in the layer on top, its layer and its bar.
    focus: null as Element | null,
    focusLayer: null as Element | null,
    focusGroup: null as Element | null,
  });

  useEffect(() => {
    const s = st.current;
    const used = (t: Element) => {
      if (s.trail[s.trail.length - 1] !== t) s.trail = [...s.trail.slice(-4), t];
    };
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof Element) || t === document.body) return;
      used(t);
      s.focus = t;
      s.focusLayer = t.closest(LAYER);
      s.focusGroup = t.closest('[data-focus-group]');
    };
    const onClick = (e: MouseEvent) => {
      const t = e.target instanceof Element ? e.target.closest(`button, a, [role="button"], [tabindex], ${FIELD}`) : null;
      if (t) used(t);
    };
    // Focus put away by the person (a tap on no control): nothing to put back if what had it goes.
    // Focus gone from what was marked quiet: the mark with it, unless only the app went to the
    // background (it keeps focus there, and has it again as it comes back: still no ring).
    const onFocusOut = (e: FocusEvent) => {
      const t = e.target;
      window.setTimeout(() => {
        const a = document.activeElement;
        if (t instanceof Element && a !== t) t.removeAttribute(QUIET);
        if (s.focus === t && (!a || a === document.body) && t instanceof Element && usable(t)) s.focus = null;
      }, 0);
    };
    // A keyboard's keys, but not what is typed into a text field (Enter, the soft keyboard's cursor
    // arrows; and every key while a soft keyboard composes, keyCode 229): Tab out of one is.
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key !== 'Tab' && e.target instanceof Element && e.target.closest(FIELD)) return;
      if (/^(Tab|Enter| |Arrow|Home|End|Page)/.test(e.key)) s.keyed = true;
      if (/^(Tab|Arrow)/.test(e.key)) document.querySelectorAll(`[${QUIET}]`).forEach(q => q.removeAttribute(QUIET));
    };
    const onPointer = () => { s.keyed = false; };
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);

  // A layer opening or closing: what is under the top one made inert, and focus moved.
  useLayoutEffect(() => {
    const app = appRef.current;
    if (!app) return;
    const s = st.current;
    const now = layersOf(app);
    const top = now[now.length - 1] ?? null;
    const under: Element[] = top ? [...app.querySelectorAll(':scope > .screen, :scope > .nav'), ...now.slice(0, -1)] : [];
    const kind = (el: Element | null) => el?.getAttribute('data-layer') ?? '';
    // What is no longer under the top one first, so that focus can go back to it.
    for (const el of app.children) {
      if (!under.includes(el) && el.hasAttribute('inert')) {
        el.removeAttribute('inert');
        el.removeAttribute('aria-hidden');
      }
    }
    const pill = app.querySelector<HTMLElement>(':scope > .sos-fab');
    ownPill(app);
    if (top !== s.top) {
      const before = s.shown;
      const opened = top && !before.includes(top);
      const gone = before.filter(el => !el.isConnected);
      const a = document.activeElement;
      const where = top ?? app.querySelector<HTMLElement>(':scope > .screen');
      const focused = !!a && a !== document.body && a.isConnected && (top ? top.contains(a) : !a.closest(LAYER));
      // Back to who opened the layer that went (found again where it was drawn anew), if it is there.
      const back = () => {
        const opener = s.openers.get(kind(s.top));
        if (!(opener instanceof HTMLElement)) return false;
        const to = opener.isConnected ? opener
          : opener.matches('.sos-fab') ? pill
          : opener.id ? document.getElementById(opener.id) : null;
        if (!to || !usable(to) || !(to === pill || where?.contains(to))) return false;
        focusOn(to, !s.keyed, s.keyed);
        return true;
      };
      const wentTop = !!s.top && gone.includes(s.top);
      if (opened && top) {
        // Opened: its title. But a layer drawn again as the one that took its place goes (Settings
        // after Voice & sounds, Welcome after SOS), or drawn anew in its own place, keeps who opened it
        // first, and focus goes back to who opened the one that went, as at a close.
        const k = kind(top);
        const opener = [...s.trail].reverse().find(t => !top.contains(t)) ?? null;
        const returning = wentTop && (s.replaced.get(kind(s.top)) === k || kind(s.top) === k);
        if (!returning) {
          s.openers.set(k, opener ?? document.body);
          if (wentTop) s.replaced.set(k, kind(s.top));
          else s.replaced.delete(k);
        }
        if (!focused && !(returning && back())) focusOn(titleOf(top), !s.keyed);
      } else if (pill && a === pill && kind(s.top) !== 'sos') {
        // Closed with focus on the SOS pill, there only because SOS closed over the layer: back to who
        // opened the layer, if it is there; else it stays on the pill.
        back();
      } else if (!focused && !back()) {
        // Closed, and what opened it is gone: the title of what is now on top, or the tab's first words.
        const fallback = top ? titleOf(top) : tabStart(app);
        if (fallback) focusOn(fallback, !s.keyed);
      }
      // Nothing is kept of a layer that has gone, unless it may yet be drawn again: one a layer shown
      // took the place of (and so on).
      const keep = new Set(now.map(kind));
      for (const k of [...keep]) for (let r = s.replaced.get(k); r && !keep.has(r); r = s.replaced.get(r)) keep.add(r);
      for (const m of [s.openers, s.replaced]) for (const k of [...m.keys()]) if (!keep.has(k)) m.delete(k);
      s.top = top;
    }
    s.shown = now;
    // Then what is under the top one, made inert (focus has left it).
    for (const el of under) {
      el.setAttribute('inert', '');
      el.setAttribute('aria-hidden', 'true');
    }
  }, [layers]); // eslint-disable-line react-hooks/exhaustive-deps

  // Inside the layer on top, what had focus going (or no longer able to have it): focus to what took
  // its place, before the phone puts it on the page.
  useEffect(() => {
    const app = appRef.current;
    if (!app) return;
    const s = st.current;
    const watch = new MutationObserver(records => {
      ownPill(app);
      const lost = s.focus, layer = s.focusLayer as HTMLElement | null;
      if (!lost || !layer || !layer.isConnected) return;
      const now = layersOf(app);
      if (layer !== now[now.length - 1]) return;
      const a = document.activeElement;
      const none = !a || a === document.body;
      let rescue = false;
      if (!lost.isConnected) rescue = none;
      else if ((a === lost || none) && records.some(r => r.type === 'attributes' && r.target.contains(lost))) rescue = !usable(lost);
      if (!rescue) return;
      const added = records.flatMap(r => [...r.addedNodes]).filter((n): n is Element => n instanceof Element && n.isConnected);
      focusOn(replacement(layer, s.focusGroup, added), !s.keyed);
    });
    watch.observe(app, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'style', 'class', 'aria-hidden'] });
    return () => watch.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return useRef(() => { st.current.keyed = false; }).current;
}

/** A click on what is under the layer on top (inert): taken by nothing (a screen reader's or a
    script's click reaches it even where the phone honours inert). */
export const underTopLayer = (target: EventTarget | null) => target instanceof Element && !!target.closest('[inert]');
