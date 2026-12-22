// What the trusted-contact field holds is whatever the person typed or pasted: '+1 (416) 555-0199 ext. 2041',
// '+44 (0)20 7946 0958', '0412 345 678 (mobile), 02 9876 5432', '1-800-FLOWERS', '116 123 (24/7)', or a
// number copied from an e-mail signature with its non-breaking hyphens. Joining every digit of that
// makes a number nobody has, and stopping at the first odd character dials three digits, so the first
// number is read on its own, through any kind of dash or space, and an extension is sent after a
// pause, the way the phone's own dialer writes it (',').
// The rules, checked against the ways people write numbers in tests/web/dial-corpus.cjs:
// 1. A whole number is never made longer by what follows it when that reads as a note: opening hours
//    ('24/7', '24 hrs', '9-5'), a name, 'mob', 'Apt 4', or a group of digits past the length numbers
//    of that kind have ('416 555 0199 2041').
// 2. Letters are keys only where they finish a vanity number of a known shape, in any case
//    (finishSpelling).
// 3. When unsure, the plain digits are dialled, and Settings says what was left out (dialNote). A
//    longer number than was meant is never dialled without a word.

export interface Dial {
  /** Digits to dial, with a leading '+' if the number was written with one. '' if there are none. */
  number: string;
  /** Extension to send once the call connects, or ''. */
  ext: string;
  /** Letters in the number were read as the keys of a phone keypad ('1-800-FLOWERS'). */
  letters: boolean;
  /** Letters past the end of a spelled number were left out ('1-800-CONTACTS' has one too many). */
  pastEnd: boolean;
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
// The most digits a number has after its country code, where that is fixed. More than that after a
// space is something else: an extension written without 'ext', or a second number.
const AFTER_CODE: Record<string, number> = {
  1: 10, 30: 10, 31: 11, 32: 9, 33: 9, 34: 9, 41: 9, 44: 10, 45: 8, 47: 8, 48: 9, 61: 10, 64: 10, 351: 9, 353: 10,
};
// Countries whose numbers can start with 0 after the country code: Italy, San Marino, the Vatican,
// Côte d'Ivoire, Gabon and the Congo. Everywhere else a 0 there is the trunk 0 ('+44 (0)20',
// '+44 07700'), which is not dialled with the country code.
const KEEPS_0 = /^(?:39|378|379|225|241|242)$/;
// A toll-free or shared-cost start that is not yet a number: 1 800 (and 1 888, 1 877…, with or
// without the exchange), 0800, 0808, 0508, 1300. Settings warns when this is all there is to dial.
const ONLY_START = /^\+?(?:1?8(?:00|33|44|55|66|77|88)(?:[2-9]\d\d)?|0800|0808|0508|1300)$/;

// Opening hours and other notes that start with digits, as written after a number: '24/7', '24-7',
// '24x7', '24/7/365', '24h/24', '7j/7', '24h', '24 hrs', '24-hour', '7 days', '9-5', '9am-5pm',
// '8:30am - 4:30pm', '9:00-17:00', '9.30-5', '9h-17h', '9 to 5', '6pm', '2nd'. A range is hours only
// when both ends could be (24 or less): '+49 30 12-34-56' is a number.
const HOUR = String.raw`(\d{1,2})(?:[:.h]\d\d)?(?:\s*[ap]\.?\s?m\.?|h)?`;
const HOURS_RANGE = new RegExp(String.raw`^${HOUR}\s*(?:[\p{Pd}\u2212\/]|to|till|until)\s*${HOUR}(?![\d\p{L}]|[\p{Pd}\u2212\/.:]\d)`, 'iu');
const NOTES = [
  /^24\s*[\/x\u00d7\p{Pd}\u2212]\s*7(?:\s*[\/\p{Pd}\u2212]\s*365)?(?![\d\p{L}])/iu,
  /^(\d{1,2})\s*[hj]\s*\/\s*\d{1,2}(?![\d\p{L}])/iu,
  /^(\d{1,2})(?:h|\s*[\p{Pd}\u2212]?\s*(?:hrs?|hours?|days?))(?!\p{L})/iu,
  /^(\d{1,2})(?:[:.]\d\d)?\s*[ap]\.?\s?m(?!\p{L})\.?/iu,
  /^\d{1,3}(?:st|nd|rd|th)(?!\p{L})/iu,
];
/** How long the note that starts `t` is, or 0 when `t` does not start with one. */
function noteAt(t: string): number {
  const range = t.match(HOURS_RANGE);
  if (range && +range[1] <= 24 && +range[2] <= 24) return range[0].length;
  for (const re of NOTES) {
    const m = t.match(re);
    if (m && !(m[1] && +m[1] > 24)) return m[0].length;
  }
  return 0;
}

/**
 * Whether `next`, a group of digits written after a space, cannot belong to `number`: a North
 * American number already has its ten digits (eleven with the 1); a number with its country code has
 * as many as numbers there have; a national number with its 0 would pass twelve, or it has nine and
 * another number starts with 0 ('0412 345 678 02 9876 5432').
 */
function whole(number: string, next: string): boolean {
  const d = onlyDigits(number);
  if (number.startsWith('+') || d.startsWith('00')) {
    const rest = d.replace(/^00/, '');
    const code = [1, 2, 3].map(k => rest.slice(0, k)).find(k => k in AFTER_CODE);
    return !!code && rest.length + next.length > code.length + AFTER_CODE[code];
  }
  if (/^(?:1[2-9]\d\d[2-9]\d{6}|[2-9]\d\d[2-9]\d{6})$/.test(d)) return true;
  if (/^0[1-9]/.test(d)) return d.length + next.length > 12 || (next[0] === '0' && d.length >= 9);
  return false;
}

/**
 * How many digits a spelled number has, or 0 when the letters do not finish one. `start` is the
 * digits before the letters, `total` how many there are once the letters are keys. The letters must
 * finish a vanity number of a shape that is written that way, to exactly its length:
 * - North America, ten digits (eleven with the 1): a toll-free code ('1 800 FLOWERS', '800 Flowers',
 *   '1-800-4-A-CHILD') or an area code and exchange written apart ('1 800 273 Talk', '416 555 HELP');
 *   a six-digit run is a text code ('741741 text'). An exchange alone, attached: '555-HELP'.
 * - Freephone and shared-cost 0800, 0808, 0508, 1800 and 1300, ten or eleven ('0800 flowers',
 *   '1800 Respect', '0800 TAUTOKO').
 * - Australia's 13 numbers, six ('13 Yarn').
 * In capitals or attached, the letters may run past the end, as vanity numbers often do
 * ('1-800-CONTACTS', '13 HEALTH', '0800 LIFELINE'), and the ones past it are not dialled. A word in
 * any other case that runs past the end may be a name ('0800 Childline'). After any other number the
 * word is a note, whatever its case ('116 123 Samaritans', '211 United Way', '988 Lifeline').
 */
function finishSpelling(start: string, total: number, apart: number[], attached: boolean, loose: boolean): number {
  const one = start[0] === '1' ? 1 : 0;
  const core = start.slice(one);
  // [fewest, most, whether the letters may run past the end]
  const lengths: [number, number, boolean][] = [];
  if (/^8(?:00|33|44|55|66|77|88)$/.test(core)) lengths.push([10 + one, 10 + one, true]);
  if (attached && /^8(?:00|33|44|55|66|77|88)\d{1,2}$/.test(core)) lengths.push([10 + one, 10 + one, false]);
  if (/^[2-9]\d\d[2-9]\d\d$/.test(core) && apart.includes(one + 3)) lengths.push([10 + one, 10 + one, false]);
  if (attached && /^[2-9]\d\d$/.test(start) && !/^(?:[2-9]11|988)$/.test(start)) lengths.push([7, 7, false]);
  if (/^(?:0800|0808|0508|1800|1300)$/.test(start)) lengths.push([10, 11, true]);
  if (start === '13') lengths.push([6, 6, true]);
  if (lengths.some(([lo, hi]) => total >= lo && total <= hi)) return total;
  const over = lengths.filter(([, hi, past]) => past && total > hi).map(([, hi]) => hi);
  return loose && over.length ? Math.max(...over) : 0;
}

// The number runs through digits and whatever people write between them. It ends at ',', ';', '#',
// '&', '+', ':', a word, '/' or '(' once there is a whole number before it ('030/1234567' is one
// number; '416 555 0199 (2041)' is a number and something else), a note ('988 (24/7)',
// '0412 345 678 24 hrs'), or a group of digits after a space that the number has no room for
// ('416 555 0199 2041'). Letters are read as keypad digits where they spell the number, the way the
// phone's dialer reads them: attached by a digit or a dash ('1-800-Flowers'), or after a space
// ('1 800 Suicide'), when finishSpelling says they finish a vanity number; otherwise the number ends
// before them (or, attached to a group of digits written after a space, '2b', before that group).
// 'ext', 'x', 'p' and 'poste' start an extension, and a word in brackets is a note. Once letters are
// read, a space and digits end the number ('1-800-FLOWERS 24/7').
function readNumber(s: string, start: number) {
  let number = s[start] === '+' ? '+' : '';
  let i = number ? start + 1 : start;
  let end = i; // just past the last digit or letter read
  let gaps: number[] = []; // how many digits come before each space inside the number
  const apart: number[] = []; // and before each mark between digits ('416 555', '(416) 555')
  // Where the latest group of digits started, to leave it out when letters attached to it are a note.
  let group = { number, end, spaced: false };
  // Letters read as keys, until it is known whether they spell the number.
  let spelling: null | {
    before: { number: string; i: number; gaps: number[]; group: typeof group };
    start: string;
    attached: boolean;
    caps: boolean;
    ends: { number: string; i: number; caps: boolean }[];
  } = null;
  for (; i < s.length; i++) {
    const c = s[i];
    const n = digits(number);
    if (c >= '0' && c <= '9') {
      if (!/\d/.test(s[i - 1] || '') && i > start) {
        const between = s.slice(end, i);
        if (spelling && /\s/.test(between)) break;
        const spaced = /[\s(]/.test(between);
        if (spaced && n >= 3 && noteAt(s.slice(i))) { i = end; break; }
        if (/\s/.test(between) && !spelling && whole(number, s.slice(i).match(/^\d+/)![0])) { i = end; break; }
        group = { number, end, spaced };
      }
      number += c;
      end = i + 1;
      if (spelling && !/\d/.test(s[i + 1] || '')) spelling.ends.push({ number, i: end, caps: spelling.caps });
      continue;
    }
    if (/\p{L}/u.test(c)) {
      const word = s.slice(i).match(/^\p{L}+/u)![0];
      const prev = s[i - 1] || '';
      const attached = /\d/.test(prev) || DASH.test(prev);
      if (!/^[a-z]+$/i.test(word) || EXT_WORD.test(word) || /\(/.test(s.slice(end, i))) break;
      if (!spelling) spelling = { before: { number, i, gaps: [...gaps], group }, start: onlyDigits(number), attached, caps: true, ends: [] };
      for (const ch of word) number += keyOf(ch);
      spelling.caps &&= word === word.toUpperCase();
      i += word.length - 1;
      end = i + 1;
      spelling.ends.push({ number, i: end, caps: spelling.caps });
      continue;
    }
    if ((c === '/' || c === '(') && n >= 7) break;
    if (!INSIDE.test(c)) break;
    if (/\d/.test(s[i - 1] || '')) {
      apart.push(n);
      if (/\s/.test(c)) gaps.push(n);
    }
  }

  let letters = false;
  let pastEnd = false;
  if (spelling) {
    const sp = spelling;
    // The first place where the letters finish a number exactly, else the first where they run past one.
    const fits = sp.ends.map(e => ({ e, keep: finishSpelling(sp.start, digits(e.number), apart, sp.attached, sp.attached || e.caps) }));
    const pick = fits.find(f => f.keep && f.keep === digits(f.e.number)) || fits.find(f => f.keep);
    if (pick) {
      const plus = number.startsWith('+') ? '+' : '';
      number = plus + onlyDigits(pick.e.number).slice(0, pick.keep);
      i = pick.e.i;
      letters = true;
      pastEnd = pick.keep < digits(pick.e.number);
    } else {
      ({ number, i, gaps } = sp.before);
      // Letters straight after a group of digits written after a space ('0412 345 678 4B'): a note, digits and all.
      const g = sp.before.group;
      if (/\d/.test(s[i - 1] || '') && g.spaced && digits(g.number) >= 3) {
        number = g.number;
        i = g.end;
        gaps = gaps.filter(k => k < digits(number));
      }
    }
  }
  return { number, i, letters, pastEnd, gaps };
}

// '(0)' after the country code is the trunk 0, which is not dialled with it ('+44 (0)20 7946 0958');
// so is a 0 written there by mistake ('+44 07700 900123', '+44 (020) 7946 0958'), except where
// numbers start with 0 ('+39 06 6982 1234').
function dropTrunk0(t: string): string {
  const m = t.match(/^((?:\+|00)[\s\p{Cf}]*(\d{1,3}))([\s.\p{Pd}\u2212\p{Cf}]*)(\(0\)|\(0(?=\d+\s*\))|0(?=\d))/u);
  if (!m) return t;
  const [all, head, code, between, zero] = m;
  if (zero === '(0)') return head + ' ' + t.slice(all.length);
  if (KEEPS_0.test(code) || (zero === '0' && !between)) return t;
  return head + between + (zero === '(0' ? '(' : '') + t.slice(all.length);
}

export function parseDial(raw: string): Dial {
  // NFKC turns full-width digits and brackets into plain ones.
  let s = raw.normalize('NFKC');
  const start = s.search(/[+\d]/);
  if (start < 0) return { number: '', ext: '', letters: false, pastEnd: false, unused: '', after: s };
  s = s.slice(0, start) + dropTrunk0(s.slice(start));

  // Opening hours before the number ('24/7 helpline: 116 123', 'Mon-Fri 9-5: 416-555-0199').
  const lead = s[start] === '+' ? 0 : noteAt(s.slice(start));
  if (lead && /\d/.test(s.slice(start + lead))) return parseDial(s.slice(start + lead));

  const read = readNumber(s, start);
  let { number } = read;
  const { i, letters, pastEnd, gaps } = read;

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
      return { number, ext: '', letters, pastEnd, unused: all.slice(cut) + onlyDigits(s.slice(i)), after: s.slice(i) };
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
  return { number, ext, letters, pastEnd, unused: onlyDigits(after), after };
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
 * What Settings says under 'Will dial' when the number was not written plainly, so the person can
 * see exactly what is dialled and what is not: letters read as keypad digits (and any past the end of
 * the number), a number that stops at a word with only a toll-free start to dial ('1 800 Contacts'),
 * a second number, or digits after the number that are not dialled. '' when there is nothing to say.
 * Writing 'ext' is suggested only when what follows the number is one plain group of digits, on its
 * own, in brackets or after a slash ('2041', '(2041)', '/ 2041'): digits in a note (opening hours,
 * '24/7', '(9-5)', 'after 6pm', 'Apt 4') are not an extension, and sending them as one would dial
 * tones nobody asked for. Digits that only repeat a spelled number ('1-800-273-TALK (8255)') are not
 * mentioned.
 */
export function dialNote(raw: string): string {
  const { number, letters, pastEnd, unused, after } = parseDial(raw);
  const notes: string[] = [];
  if (letters) notes.push('Letters are dialled as the keys they are on.');
  if (pastEnd) notes.push('The letters past the end of the number are not dialled.');
  if (ONLY_START.test(number)) {
    const word = after.match(/^[\s(\p{Pd}\u2212]*(\p{L}+)/u);
    notes.push(word
      ? `The number looks incomplete: "${word[1]}" is not dialled as keys. Write it in digits.`
      : 'The number looks incomplete. Write it in digits.');
  }
  // Digits that only write a spelled number again: all of it, its last group ('(8255)'), or the
  // number its letters run past ('0800 LIFELINE (0800 543 354)').
  const dialled = onlyDigits(number);
  const repeats = letters && (unused === dialled || (unused.length >= 4 && dialled.endsWith(unused)) || (pastEnd && unused.length >= 7 && dialled.startsWith(unused)));
  if (unused && !repeats) {
    const second = parseDial(after);
    if (/\d(?:[\s\p{Pd}\u2212.()\p{Cf}]*\d){5}/u.test(after) || (second.letters && digits(second.number) >= 7)) notes.push('Only the first number is dialled.');
    else if (/^\s*(?:\(\s*\d+\s*\)|\/\s*\d+|\d+)\s*$/.test(after)) notes.push(`The ${unused} after it is not dialled. For an extension, write "ext ${unused}".`);
    else notes.push('The digits after it are not dialled.');
  }
  return notes.join(' ');
}
