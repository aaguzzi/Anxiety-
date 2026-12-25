import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';

/**
 * The screens that cover the tabs (App.tsx: an exercise, the player, SOS, Settings, the history,
 * Voice & sounds, Welcome) are each a modal layer for a screen reader: a dialog (role="dialog",
 * aria-modal, named by its title), the last one in the app the one on top. While one shows, what is
 * under it (the tab, the tab bar, and a layer under it: an exercise or the player under SOS or Voice &
 * sounds) is inert and aria-hidden (aria-hidden for WebViews without inert), so TalkBack neither reads
 * it nor can act on it; the SOS pill is not (it is above every layer but SOS itself), and is read as
 * part of the layer on top (aria-owns), so it stays in reach even where the phone hides all that is
 * outside a modal dialog.
 *
 * Focus goes with the layers, for a screen reader, and so that a keyboard's Tab stays in the layer:
 * - a layer opening: to its title ([data-layer-title]; SOS: the step's heading), unless something in
 *   it already has focus (Settings back from Voice & sounds, on 'Open Voice & sounds');
 * - a layer closing: back to the control that opened it (the SOS pill, an exercise's card, a
 *   meditation's play button, 'Open Voice & sounds', Settings' button), found again if it was drawn
 *   anew (the SOS pill); where it is gone, to the title of what is now on top, or the tab's first
 *   words;
 * - inside the layer on top, where what had focus goes or can no longer have it (it is taken away,
 *   disabled or hidden) and focus would fall to the page: to what took its place. In its own bar
 *   ([data-focus-group]: Begin to Pause, Stop to Begin), the first control there; else an end
 *   screen's title (the last step's button, 'A little calmer'); else the step's heading
 *   ([data-step-heading]: SOS's steps, a StepBar step's words); else the start of the step
 *   ([data-step-start]: its title); else the first words of what came in its place ('Notice it' to
 *   the thought as a thought); else the layer's title.
 * Nothing a sighted person sees changes: focus is moved without scrolling (but back to the opener
 * after a keyboard's use, which may bring it into view), and a heading or words given focus show no
 * ring ([tabindex="-1"]:focus, index.css). A text field is never given focus this way (that would put
 * the keyboard up).
 */

const LAYER = '.exercise-overlay';
const CONTROL = 'button:not(:disabled), a[href], [role="button"]:not([aria-disabled="true"])';
const FIELD = 'input, textarea, select, [contenteditable]';

const layersOf = (app: HTMLElement) => [...app.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e.matches(LAYER));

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

/** Focus without scrolling, and without a ring where it is not a control (index.css). */
function focusOn(el: HTMLElement, preventScroll = true) {
  if (!el.matches(`${CONTROL}, [tabindex]`)) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll });
}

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

/** The tab's first words, for when nothing else is left (a layer closed whose opener is gone). */
const tabStart = (app: HTMLElement) => {
  const screen = app.querySelector('.screen');
  return screen ? firstWords(screen) : null;
};

/**
 * In App, with the app's element and what changes when a layer opens or closes (`layers`): keeps
 * the layers modal and focus with them (see above).
 */
export function useModalLayers(appRef: RefObject<HTMLElement>, layers: string) {
  const st = useRef({
    top: null as HTMLElement | null,
    shown: [] as HTMLElement[],
    // Who opened each layer (by its data-layer), to go back to as it closes.
    openers: new Map<string, Element>(),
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
    const onFocusOut = (e: FocusEvent) => {
      const t = e.target;
      window.setTimeout(() => {
        const a = document.activeElement;
        if (s.focus === t && (!a || a === document.body) && t instanceof Element && usable(t)) s.focus = null;
      }, 0);
    };
    const onKey = (e: KeyboardEvent) => { if (/^(Tab|Enter| |Arrow|Home|End|Page)/.test(e.key)) s.keyed = true; };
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
    for (const el of now) {
      if (el === top && pill?.id) el.setAttribute('aria-owns', pill.id);
      else el.removeAttribute('aria-owns');
    }
    if (top !== s.top) {
      const before = s.shown;
      const opened = top && !before.includes(top);
      const gone = before.filter(el => !el.isConnected);
      const insideGone = (el: Element | null) => !!el && gone.some(g => g.contains(el));
      const a = document.activeElement;
      const where = top ?? app.querySelector<HTMLElement>(':scope > .screen');
      const focused = !!a && a !== document.body && a.isConnected && (top ? top.contains(a) : !a.closest(LAYER));
      // Back to who opened the layer that went (found again where it was drawn anew), if it is there.
      const back = () => {
        const k = kind(s.top);
        const opener = s.openers.get(k);
        s.openers.delete(k);
        if (!(opener instanceof HTMLElement)) return false;
        const to = opener.isConnected ? opener
          : opener.matches('.sos-fab') ? pill
          : opener.id ? document.getElementById(opener.id) : null;
        if (!to || !usable(to) || !(to === pill || where?.contains(to))) return false;
        focusOn(to, !s.keyed);
        return true;
      };
      if (opened && top) {
        // Opened: its title. But a layer drawn again as the one that took its place goes (Settings
        // after Voice & sounds, Welcome after SOS) keeps who opened it first, and focus goes back to
        // who opened the one that went, as at a close.
        const k = kind(top);
        const opener = [...s.trail].reverse().find(t => !top.contains(t)) ?? null;
        const returning = insideGone(opener) && s.openers.has(k);
        if (!returning) s.openers.set(k, opener ?? document.body);
        if (!focused && !(returning && back())) focusOn(titleOf(top));
      } else if (!focused && !back()) {
        // Closed, and what opened it is gone: the title of what is now on top, or the tab's first words.
        const fallback = top ? titleOf(top) : tabStart(app);
        if (fallback) focusOn(fallback);
      }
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
      focusOn(replacement(layer, s.focusGroup, added));
    });
    watch.observe(app, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'style', 'class', 'aria-hidden'] });
    return () => watch.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A click on what is under the layer on top (inert): taken by nothing (a screen reader's or a
    script's click reaches it even where the phone honours inert). */
export const underTopLayer = (target: EventTarget | null) => target instanceof Element && !!target.closest('[inert]');
