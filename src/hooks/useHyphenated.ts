import { RefObject, useLayoutEffect, useRef, useState } from 'react';

/**
 * A title's or a card's name's long words, so that one wider than its line at large text on a narrow
 * phone breaks with a hyphen. Blink, and so Android's WebView, does not hyphenate a word that starts
 * with a capital letter, even with `hyphens: auto`; it breaks it anywhere instead (overflow-wrap),
 * with no hyphen ('Relationship|s', 'Physiologic|al'). Each such word gets soft hyphens (U+00AD, not
 * read out) at places a dictionary breaks it, and only while it is wider than its line: a soft hyphen
 * is taken wherever a word reaches the end of a line, so a word that fits on a line of its own keeps
 * going there whole ('Box' over 'Breathing', not 'Box Breath-' over 'ing'). Worked out again where
 * the element's size changes (the text size, the screen) or a font comes in. For what is shown only:
 * the names and titles are kept, stored and matched without them.
 */
const BREAKS = [
  // Exercise titles (ExerciseModal).
  'Physio·logical', 'Breath·ing', 'Ground·ing', 'Ob·serv·er', 'Com·pass', 'Label·ing',
  // The Values Compass's areas.
  'Rela·tion·ships', 'Com·mu·nity', 'Crea·tiv·ity', 'Per·sonal', 'Mean·ing',
];
const SOFT = new Map(BREAKS.map(w => [w.replace(/·/g, ''), w.replace(/·/g, '\u00AD')]));
const WORD = /\p{L}+/gu;

// A word's width on one line in an element's font (as the element's text is drawn).
let pen: CanvasRenderingContext2D | null | undefined;
function lineWidth(word: string, cs: CSSStyleDeclaration) {
  if (pen === undefined) pen = document.createElement('canvas').getContext('2d');
  if (!pen) return 0;
  pen.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  return pen.measureText(word).width;
}

/** The text to show in the element `ref` is put on (a block), with its long words breakable where they must be. */
export function useHyphenated<T extends HTMLElement>(text: string): [RefObject<T>, string] {
  const ref = useRef<T>(null);
  // The words wider than the line, as now laid out.
  const [wide, setWide] = useState('');
  useLayoutEffect(() => {
    const el = ref.current;
    const words = [...new Set(text.match(WORD) ?? [])].filter(w => SOFT.has(w));
    if (!el || !words.length) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const line = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      setWide(words.filter(w => lineWidth(w, cs) > line - 0.5).join(' '));
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    document.fonts?.addEventListener('loadingdone', measure);
    return () => {
      resized.disconnect();
      document.fonts?.removeEventListener('loadingdone', measure);
    };
  }, [text]);
  const soft = new Set(wide.split(' '));
  return [ref, text.replace(WORD, w => (soft.has(w) && SOFT.get(w)) || w)];
}
