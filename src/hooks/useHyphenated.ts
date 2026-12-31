import { RefObject, useLayoutEffect, useRef, useState } from 'react';

/**
 * A title's or a card's name's long words, so that one wider than its line at large text on a narrow
 * phone breaks with a hyphen. Blink, and so Android's WebView, does not hyphenate a word that starts
 * with a capital letter, even with `hyphens: auto`; it breaks it anywhere instead (overflow-wrap),
 * with no hyphen ('Relationship|s', 'Physiologic|al'). Each such word gets soft hyphens (U+00AD, not
 * read out), and only while it is wider than its line: a soft hyphen is taken wherever a word reaches
 * the end of a line, so a word that fits on a line of its own keeps going there whole ('Box' over
 * 'Breathing', not 'Box Breath-' over 'ing'). What is measured is each part of the text no line can
 * break inside (CHUNK: "Tomorrow's", 'Unwinding-', 'Before/After'), and every word in a part wider
 * than the line gets them, so a long word with 's breaks with a hyphen too ('Tomor-row's', not
 * 'Tomorrow'|s'). A part wider than the line with a '/' between two words ('Before/After',
 * 'Work/Life') may break after that '/' instead (a zero-width space, U+200B, after it), and only
 * then: 'Before/' over 'After', not 'Before/Afte' over 'r'; each piece is then measured as a part of
 * its own. The app's own words break where a dictionary breaks them (BREAKS); any other word, such as
 * one in the title of a person's own meditation, at places that read like the joins between its
 * syllables (syllableBreaks). A piece that is still wider than the line breaks anywhere (the
 * element's overflow-wrap), as before. Worked out again where the element's size changes (the text
 * size, the screen) or a font comes in. For what is shown only: the names and titles are kept, stored
 * and matched without them, and they are read out the same.
 */
const BREAKS = [
  // Exercise titles (ExerciseModal, the cards, Home's featured practice).
  'Physio·logical', 'Breath·ing', 'Ground·ing', 'Ob·serv·er', 'Com·pass', 'Label·ing',
  // The Values Compass's areas.
  'Rela·tion·ships', 'Com·mu·nity', 'Crea·tiv·ity', 'Per·sonal', 'Mean·ing',
];
const SOFT = new Map(BREAKS.map(w => [w.replace(/·/g, ''), w.replace(/·/g, '\u00AD')]));
const WORD = /\p{L}+/gu;
// The parts of a text no line can break inside, each as wide as it is drawn on one line: up to the next
// space, or up to and including a run of dashes ('Unwinding-', 'after-'), after which a line may
// break. What is written on to a word goes with it ('Physiological"', 'presence.'), an apostrophe and
// the letters after it too ("Tomorrow's", 'Yesterday’s': no line breaks there), and so does a '/'
// ('Before/After': Blink breaks a line after a dash, but not after a '/' between letters or digits,
// so a part wider than the line is given a place to break after its '/': AFTER_SLASH).
// A no-break space and the non-breaking hyphen (U+2011) are inside a part.
const CHUNK = /[\S\u00A0\u2007\u202F]+?(?:[-‐–—]+|(?=[^\S\u00A0\u2007\u202F])|$)/gu;
// Just after a '/' with no space on either side of it ('Before/|After', 'Work/|Life').
const AFTER_SLASH = /(?<=\S\/)(?=\S)/u;
// Where a line may break, but nothing is drawn or read out.
const ZERO_WIDTH_SPACE = '\u200B';

// The fewest letters a word keeps on either side of a break.
const SIDE = 3;
// Two consonants said as one sound: the next syllable starts with them ('Mo-ther', 'Wa-shing'), or,
// for those no syllable starts with, the one before ends with them ('Pick-ing', 'Laugh-ing').
const ONE_SOUND = new Set(['ch', 'sh', 'th', 'ph', 'wh', 'qu']);
const ENDS_SYLLABLE = new Set(['ck', 'gh']);
// How a syllable can start, where three or more consonants come between two vowels.
const STARTS = new Set([...ONE_SOUND, 'bl', 'br', 'cl', 'cr', 'dl', 'dr', 'fl', 'fr', 'gl', 'gr', 'kn', 'pl', 'pr',
  'sc', 'sk', 'sl', 'sm', 'sn', 'sp', 'st', 'sw', 'tl', 'tr', 'tw', 'wr']);
const STARTS_3 = new Set(['chr', 'sch', 'scr', 'shr', 'spl', 'spr', 'squ', 'str', 'thr']);

/**
 * Where a word may break with a hyphen when no dictionary has it, between the consonants that come
 * between two vowels: before a lone one ('Conversa-tion', 'extraordi-narily'), between two
 * ('Conver-sation', 'Wed-nesday'; not through 'th', 'ch' and the like), and before those of three or
 * more that can start a syllable ('Relation-ship', 'Work-load', 'Con-struction'); and before an
 * '-ing' ending ('overwhelm-ing', 'Unwind-ing'). At least three letters stay on either side. A word
 * with letters that are not Latin gets no breaks. Returns the word with soft hyphens at those places.
 */
export function syllableBreaks(word: string): string {
  const ch = Array.from(word);
  const n = ch.length;
  if (n < SIDE * 2) return word;
  const base = ch.map(c => c.normalize('NFD').charAt(0).toLowerCase());
  if (!base.every(b => b >= 'a' && b <= 'z')) return word;
  const vowel: boolean[] = [];
  base.forEach((b, i) => {
    // 'y' is a vowel after a consonant ('Every', 'rhythm'), not at the start or after a vowel ('day');
    // 'u' after 'q' is not.
    vowel[i] = 'aeiou'.includes(b) ? !(b === 'u' && base[i - 1] === 'q') : b === 'y' && i > 0 && !vowel[i - 1];
  });
  const at = new Set<number>(); // a break before letter i
  let i = 0;
  while (i < n && !vowel[i]) i++;
  while (i < n) {
    while (i < n && vowel[i]) i++;
    const start = i;
    while (i < n && !vowel[i]) i++;
    if (i >= n) break; // the last syllable
    const run = base.slice(start, i).join('');
    if (run.length === 1) at.add(run === 'x' ? i : start);
    else if (run.length === 2) at.add(ONE_SOUND.has(run) ? start : ENDS_SYLLABLE.has(run) ? i : start + 1);
    else at.add(run.length >= 4 && STARTS_3.has(run.slice(-3)) ? i - 3 : STARTS.has(run.slice(-2)) ? i - 2 : i - 1);
  }
  // '-ing': its own syllable ('Wash-ing', 'Unwind-ing'), but not in 'some-thing' or 'set-tling'. A
  // break before it stays, for a line too short for the stem ('Unwin-' over 'ding').
  const j = n - 3;
  const stem = base.slice(0, j).join('');
  if (base.slice(j).join('') === 'ing' && !/^(some|every|any|no)th$/.test(stem) && !/[^aeiouy][lr]$/.test(stem)) {
    at.delete(j + 1);
    at.add(j);
  }
  return ch.map((c, k) => (at.has(k) && k >= SIDE && n - k >= SIDE ? '\u00AD' : '') + c).join('');
}

// A word's breakable form: the dictionary's, or one worked out from its letters (unchanged if none).
const cache = new Map<string, string>();
function breakable(word: string): string {
  let soft = SOFT.get(word) ?? cache.get(word);
  if (soft === undefined) cache.set(word, (soft = syllableBreaks(word)));
  return soft;
}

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
  // The text as shown, as now laid out: with breaks in the parts wider than the line.
  const [wide, setWide] = useState({ text: '', shown: '' });
  useLayoutEffect(() => {
    const el = ref.current;
    // Each part that can break: with a word in it that can, or a '/' between words.
    const chunks = [...text.matchAll(CHUNK)].filter(([chunk]) => AFTER_SLASH.test(chunk) || [...chunk.matchAll(WORD)].some(([w]) => breakable(w) !== w));
    const found = (shown: string) => setWide(was => (was.text === text && was.shown === shown ? was : { text, shown }));
    if (!el || !chunks.length) {
      found(text);
      return;
    }
    const measure = () => {
      const cs = getComputedStyle(el);
      const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      // The line's width as laid out, not rounded to a whole pixel as clientWidth is.
      const box = parseFloat(cs.width);
      const line = Number.isFinite(box)
        ? box - (cs.boxSizing === 'border-box' ? pad + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) : 0)
        : el.clientWidth - pad;
      // Wider than the line as Blink measures it, to the 64th of a pixel above: a part that fits
      // exactly keeps its line whole ('Embarrassment' in 303.5px of 304).
      const wider = (part: string) => Math.ceil(lineWidth(part, cs) * 64) / 64 > line;
      // A part wider than the line: a break after each '/' between words, then, in each piece that is
      // still wider than the line, every word that can break gets its breaks.
      const parts = new Map<number, string>();
      for (const m of chunks) {
        if (!wider(m[0])) continue;
        const pieces = m[0].split(AFTER_SLASH);
        parts.set(m.index!, pieces.map(p => (wider(p) ? p.replace(WORD, w => breakable(w)) : p)).join(ZERO_WIDTH_SPACE));
      }
      found(parts.size ? text.replace(CHUNK, (chunk: string, i: number) => parts.get(i) ?? chunk) : text);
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
  return [ref, wide.text === text ? wide.shown : text];
}
