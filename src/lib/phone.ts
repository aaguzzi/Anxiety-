// What the trusted-contact field holds is whatever the person typed or pasted: '+1 (416) 555-0199 ext. 2041',
// '+44 (0)20 7946 0958', '0412 345 678 (mobile), 02 9876 5432', '1-800-FLOWERS', or a number copied
// from an e-mail signature with its non-breaking hyphens. Joining every digit of that makes a number
// nobody has, and stopping at the first odd character dials three digits, so the first number is read
// on its own, through any kind of dash or space, and an extension is sent after a pause, the way the
// phone's own dialer writes it (',').

export interface Dial {
  /** Digits to dial, with a leading '+' if the number was written with one. '' if there are none. */
  number: string;
  /** Extension to send once the call connects, or ''. */
  ext: string;
  /** Letters in the number were read as the keys of a phone keypad ('1-800-FLOWERS'). */
  letters: boolean;
  /** Digits written after the number (and its extension) that are not dialled, or ''. */
  unused: string;
  /** What is written after the number (and its extension), as it was written. */
  after: string;
}

const digits = (s: string) => s.replace(/\D/g, '').length;
const onlyDigits = (s: string) => s.replace(/\D/g, '');

// Written between the digits of one number: spaces of every kind (\s has the non-breaking ones),
// every dash (\p{Pd}: hyphen, non-breaking hyphen, figure, en and em dash), the minus sign, invisible
// formatting characters (\p{Cf}: soft hyphen, zero-width space, direction marks), brackets, dots,
// '/', '_', '*' and '·'.
const DASH = /[\p{Pd}\u2212]/u;
const INSIDE = /[\s\p{Pd}\p{Cf}\u2212().\/_*\u00b7]/u;
// Words that start an extension rather than spell the number.
const EXT_WORD = /^(?:ext(?:ension|n)?|poste|x|p)$/i;
const KEYPAD = ['abc', 'def', 'ghi', 'jkl', 'mno', 'pqrs', 'tuv', 'wxyz'];
const keyOf = (c: string) => String(KEYPAD.findIndex(k => k.includes(c.toLowerCase())) + 2);
// The longest number there is (E.164). More digits than this are two numbers written with a space.
const LONGEST = 15;

/**
 * Whether a word written after a space finishes a vanity number: `start` is the digits before it,
 * `total` how many there are once the letters are keys. Only where such numbers are written that way,
 * and only when the letters make a whole number of that kind: North America's toll-free codes or an
 * area code and exchange, to ten digits, eleven with the 1 ('800 FLOWERS', '1 800 GOT JUNK',
 * '1 800 356 WAVE'); freephone and shared-cost 0800, 0808, 0508, 1800 and 1300, to ten or eleven
 * ('0800 FLOWERS', '1300 FLOWERS'); Australia's six-digit 13 numbers ('13 YARN'). After any other
 * number the word is a note, whatever its case ('116 123 Samaritans', '211 United Way', '111 NHS',
 * '999 POLICE'): dialling the number as written is the safe side, since Settings shows it, while a
 * word wrongly read as keys silently dials a number nobody has.
 */
function finishesVanity(start: string, total: number): boolean {
  const na = start.match(/^(1?)(?:8(?:00|33|44|55|66|77|88)|[2-9]\d\d[2-9]\d\d)$/);
  return (!!na && total === (na[1] ? 11 : 10))
    || (/^(?:0800|0808|0508|1800|1300)$/.test(start) && (total === 10 || total === 11))
    || (start === '13' && total === 6);
}

// The number runs through digits and whatever people write between them. It ends at ',', ';', '#',
// '&', '+', a word, or '/' or '(' once there is a whole number before it ('030/1234567' is one
// number; '416 555 0199 (2041)' is a number and something else).
// Letters are read as keypad digits where they spell the number, the way the phone's dialer reads
// them: before there are enough digits for a whole number, straight after a digit or a dash
// ('1-800-FLOWERS', '1-800-Flowers', '555-HELP'), or after a space in capitals when `afterSpace`
// (parseDial reads again without it where finishesVanity says no). A word after a whole number is a
// note ('0412 345 678 mobile'), so is a word in brackets, and 'ext', 'x', 'p' and 'poste' start an
// extension. Once letters are read, a space ends the number unless more letters follow
// ('1 800 GOT JUNK', but '1-800-FLOWERS 24/7').
function readNumber(s: string, start: number, afterSpace: boolean) {
  let number = s[start] === '+' ? '+' : '';
  let i = s[start] === '+' ? start + 1 : start;
  let letters = false;
  // Letters read after a space: the digits before them, and how many there are with them.
  let spaced: { start: string; total: number } | null = null;
  const gaps: number[] = []; // how many digits come before each space inside the number
  for (; i < s.length; i++) {
    const c = s[i];
    const n = digits(number);
    if (c >= '0' && c <= '9') {
      if (letters && /\s/.test(s[i - 1])) break;
      number += c;
      continue;
    }
    if (/\p{L}/u.test(c)) {
      const word = s.slice(i).match(/^\p{L}+/u)![0];
      const prev = s[i - 1] || '';
      const attached = /\d/.test(prev) || DASH.test(prev);
      const caps = word === word.toUpperCase();
      // Not yet a whole number, or a North American number the letters complete ('1 800 356 WAVE').
      const short = n < 7 || (/^\+?1/.test(number) && n + word.length === 11);
      const spells = /^[a-z]+$/i.test(word) && !EXT_WORD.test(word) && (letters
        ? attached || caps // the rest of a spelled number: '1-800-GOT-JUNK', '1 800 GOT JUNK'
        : short && (attached
          ? word.length >= 3 || (word.length >= 2 && caps)
          : afterSpace && caps && word.length >= 3 && !/\(\s*$/.test(s.slice(start, i))));
      if (!spells) break;
      if (!letters && !attached) spaced = { start: onlyDigits(number), total: 0 };
      for (const ch of word) number += keyOf(ch);
      letters = true;
      if (spaced) spaced.total = digits(number);
      i += word.length - 1;
      continue;
    }
    if ((c === '/' || c === '(') && n >= 7) break;
    if (!INSIDE.test(c)) break;
    if (/\s/.test(c) && /\d/.test(s[i - 1] || '')) gaps.push(n);
  }
  return { number, i, letters, spaced, gaps };
}

export function parseDial(raw: string): Dial {
  // NFKC turns full-width digits and brackets into plain ones. '(0)' after an international prefix
  // is the trunk 0, which is left out when the country code is dialled. Only the bracketed form: a
  // plain 0 after +39 (Italy) is part of the number.
  const s = raw.normalize('NFKC').replace(/^(\s*(?:\+|00)\s*\d{1,3})[\s.\p{Pd}\u2212]*\(0\)/u, '$1 ');
  const start = s.search(/[+\d]/);
  if (start < 0) return { number: '', ext: '', letters: false, unused: '', after: s };

  let read = readNumber(s, start, true);
  // Letters after a space that do not finish a vanity number: the number ends before them.
  if (read.spaced && !finishesVanity(read.spaced.start, read.spaced.total)) read = readNumber(s, start, false);
  let { number } = read;
  const { i, letters, gaps } = read;

  // One or two digits before a word are not the number ('Flat 2b: 0412 345 678'): read on from there.
  const total = digits(number);
  if (total < 3 && /\d/.test(s.slice(i))) return parseDial(s.slice(i));

  // Two numbers with only a space between them ('07700900123 07700900124'): more digits than any
  // number has. Keep the first, split where the two parts are closest to the same length.
  if (total > LONGEST) {
    const cut = gaps.filter(k => k >= 7 && total - k >= 7).sort((a, b) => Math.abs(total - 2 * a) - Math.abs(total - 2 * b))[0];
    if (cut) {
      const plus = number.startsWith('+') ? '+' : '';
      const all = onlyDigits(number);
      number = plus + all.slice(0, cut);
      return { number, ext: '', letters, unused: all.slice(cut) + onlyDigits(s.slice(i)), after: s.slice(i) };
    }
  }

  // What follows may be an extension: 'ext. 2041', 'extension 2041', 'Ext #2041', 'x123', 'poste 12',
  // '#2041', ', ext 22', '(ext 2041)', or ',2041' / ';2041' (the dialer's own pause and wait). After
  // ',' or ';' on their own, seven digits or more are a second number.
  const rest = s.slice(i);
  const m = rest.match(/^\s*(?:[,;(]\s*(?=[a-z#]))?(ext(?:ension|n)?\.?|x\.?|poste|p\.?|#|[,;]+)\s*(?:no\.?\s*|#\s*|:\s*|[\p{Pd}\u2212]\s*)?(\d[\d\s.\p{Pd}\u2212\p{Cf}]*\d|\d)/iu);
  let ext = '';
  let after = rest;
  if (m) {
    const run = m[2].replace(/\D/g, '');
    if (/^[,;]/.test(m[1])) {
      if (run.length < 7) { ext = run; after = rest.slice(m[0].length); }
    } else {
      // After a word, the extension is its first group of digits: anything after a space is not it.
      const first = m[2].match(/^[\d.\p{Pd}\u2212\p{Cf}]+/u)![0];
      ext = onlyDigits(first);
      after = rest.slice(m[0].length - m[2].length + first.length);
    }
  }
  return { number, ext, letters, unused: onlyDigits(after), after };
}

/** The tel: link that dials the contact, with ',' (a pause) before the extension. */
export function telHref(raw: string): string {
  const { number, ext } = parseDial(raw);
  return `tel:${number}${ext ? ',' + ext : ''}`;
}

/** True when the field holds something that can be dialled. */
export function canDial(raw: string): boolean {
  return digits(parseDial(raw).number) >= 3;
}

/** The number as the person can check it: North American numbers grouped, others as dialled. */
export function showDial(raw: string): string {
  const { number, ext } = parseDial(raw);
  const na = number.match(/^(\+?1)?([2-9]\d\d)([2-9]\d\d)(\d{4})$/);
  const shown = na ? [na[1], na[2], na[3], na[4]].filter(Boolean).join(' ') : number;
  return ext ? `${shown}, then extension ${ext}` : shown;
}

/**
 * What Settings says under 'Will dial' when the number was not written plainly: letters read as
 * keypad digits, or digits after the number that will not be dialled. '' when there is nothing to say.
 * Writing 'ext' is suggested only when what follows the number is one plain group of digits, on its
 * own, in brackets or after a slash ('(2041)', '/ 2041'): digits in a note (opening hours, '24/7',
 * '(9-5)', 'after 6pm', 'Apt 4') are not an extension, and sending them as one would dial tones
 * nobody asked for.
 */
export function dialNote(raw: string): string {
  const { letters, unused, after } = parseDial(raw);
  const notes: string[] = [];
  if (letters) notes.push('Letters are dialled as the keys they are on.');
  if (unused.length >= 6) notes.push('Only the first number is dialled.');
  else if (unused && /^\s*(?:\(\s*\d+\s*\)|\/\s*\d+|\d+)\s*$/.test(after)) notes.push(`The ${unused} after it is not dialled. For an extension, write "ext ${unused}".`);
  else if (unused) notes.push('The digits after it are not dialled.');
  return notes.join(' ');
}
