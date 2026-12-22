// What the trusted-contact field holds is whatever the person typed or pasted: '+1 (416) 555-0199 ext. 2041',
// '+44 (0)20 7946 0958', '0412 345 678 (mobile), 02 9876 5432', '1-800-FLOWERS', '116 123 (24/7)',
// '011 44 20 7946 0958', or a number copied from an e-mail signature with its non-breaking hyphens.
// Joining every digit of that makes a number nobody has, and stopping at the first odd character
// dials three digits, so the first number is read on its own, through any kind of dash or space, and
// an extension is sent after a pause, the way the phone's own dialer writes it (',').
// The rules, checked against the ways people write numbers in tests/web/dial-corpus.cjs and against
// every way of writing a mobile and a landline in each country it covers (tests/web/dial-variants.cjs):
// 1. Leaving out digits that belong to the number is the worst thing that can happen, worse than
//    dialling a note: a number is cut by its length only where the numbering plan fixes it (North
//    America, and the countries in AFTER_CODE); other numbers' groups run on until what follows reads
//    as a note (opening hours, '24/7', '24 hrs', '9-5', a name, 'mob', 'Apt 4') or as a second number.
// 2. Letters are keys only where they finish a vanity number of a known shape, in any case
//    (finishSpelling), or where the digits written beside them say so ('0800 LIFELINE (0800 543 354)').
// 3. Whatever is not dialled is said in Settings (dialNote): digits before the number, the trunk 0
//    after a country code, digits after it. Nothing in the field is left out without a word.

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
  /** Digits written before the number that are not dialled ('Apt 4, 604-555-0147'), or ''. */
  before: string;
  /** A 0 written after the country code was left out ('+44 (0)20 7946 0958'). */
  trunk: boolean;
  /** The number as it was written, up to where it ends. */
  written: string;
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
// The longest number there is (E.164), not counting the exit code. More digits than this are two
// numbers written with a space.
const LONGEST = 15;
// The most digits a number has after its country code, where that is fixed. More than that after a
// space is something else: an extension written without 'ext', or a second number.
const AFTER_CODE: Record<string, number> = {
  1: 10, 7: 10, 30: 10, 31: 11, 32: 9, 33: 9, 34: 9, 41: 9, 44: 10, 45: 8, 47: 8, 48: 9, 61: 10, 64: 10, 351: 9, 353: 10,
};
// What is dialled before a country code from abroad, longest first: '+', 00 (most of the world),
// 011 (North America), 0011 and 0014-0019 (Australia), 010 (Japan), 001-009 (Indonesia, Korea,
// Thailand and others).
const EXIT_CODES = ['0011', '0014', '0015', '0018', '0019', '011', '010', '001', '002', '005', '006', '007', '008', '009', '00'];
const EXIT = String.raw`\+|${EXIT_CODES.join('|')}`;
// Countries whose numbers can start with 0 after the country code: Italy, San Marino, the Vatican,
// Côte d'Ivoire, Gabon and the Congo. Everywhere else a 0 there is the trunk 0 ('+44 (0)20',
// '+44 07700'), which is not dialled with the country code.
const KEEPS_0 = /^(?:39|378|379|225|241|242)$/;
// A toll-free or shared-cost start that is not yet a number: 1 800 (and 1 888, 1 877…, with or
// without the exchange, or with the first digits of a spelled one: '1 800 4'), 0800, 0808, 0508,
// 1300. Settings warns when this is all there is to dial.
const ONLY_START = /^\+?(?:1?8(?:00|33|44|55|66|77|88)(?:[2-9]\d\d|\d{1,2})?|0800|0808|0508|1300)$/;

// Opening hours and other notes that start with digits, as written after a number: '24/7', '24-7',
// '24x7', '24/7/365', '24h/24', '7j/7', '24h', '24 h', '24 hrs', '24-hour', '24 horas', '7 days',
// '9-5', '9am-5pm', '8:30am - 4:30pm', '9:00-17:00', '9.30-5', '9h-17h', '9 to 5', '6pm', '2nd'. A
// range is hours only when both ends could be (24 or less): '+49 30 12-34-56' is a number.
const HOUR = String.raw`(\d{1,2})(?:[:.h]\d\d)?(?:\s*[ap]\.?\s?m\.?|h)?`;
const HOURS_RANGE = new RegExp(String.raw`^${HOUR}\s*(?:[\p{Pd}\u2212\/]|to|till|until)\s*${HOUR}(?![\d\p{L}]|[\p{Pd}\u2212\/.:]\d)`, 'iu');
const NOTES = [
  /^24\s*[\/x\u00d7\p{Pd}\u2212]\s*7(?:\s*[\/\p{Pd}\u2212]\s*365)?(?![\d\p{L}])/iu,
  /^(\d{1,2})\s*[hj]\s*\/\s*\d{1,2}(?![\d\p{L}])/iu,
  /^(\d{1,2})(?:\s?h|\s*[\p{Pd}\u2212]?\s*(?:hrs?|hours?|days?|horas|heures|std\.?|stunden|ore|uur))(?!\p{L})/iu,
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
// Two digits, a dash and two digits: hours ('10-12') or the last pairs of a number ('123 12-12').
const PAIRS = /^\d\d[\p{Pd}\u2212]\d\d$/u;

/**
 * The digits after the exit code, for each way the start of the number can be read as one: '+44…'
 * is 44…, '0011 44…' is 44… (or 00 and 11 44…, or 001 and 1 44…), '011 44…' is 44…. None for a
 * number written as at home ('0412…').
 */
function abroad(number: string): string[] {
  const d = onlyDigits(number);
  if (number.startsWith('+')) return [d];
  return EXIT_CODES.filter(e => d.startsWith(e)).map(e => d.slice(e.length));
}
/** How many digits of `number` are an exit code (the longest it can be, or the shortest): not counted in its length. */
function exitLength(number: string, shortest = false): number {
  if (number.startsWith('+')) return 0;
  const d = onlyDigits(number);
  const all = EXIT_CODES.filter(e => d.startsWith(e)).map(e => e.length);
  return all.length ? (shortest ? Math.min(...all) : Math.max(...all)) : 0;
}
/** Whether `extra` more digits would not fit after the country code `rest` starts with, where that is known. */
function codeFull(rest: string, extra: number): boolean {
  const code = [1, 2, 3].map(k => rest.slice(0, k)).find(k => k in AFTER_CODE);
  return !!code && rest.length + extra > code.length + AFTER_CODE[code];
}

/**
 * Whether `next`, a group of digits written after a space, cannot belong to `number`, which may be
 * read more than one way ('011 44…' from North America, or a number in Leeds; '001…' as 00 then 1 or
 * as 001): only when no reading has room for it. A North American number has its ten digits (eleven
 * with the 1); a number with its country code has as many as numbers there have; a national number
 * with its 0 would pass thirteen, or `run`, the digits from `next` on, is a second number that starts
 * with 0 ('0412 345 678 02 9876 5432', but not '089 123 456 07').
 */
function whole(number: string, next: string, run: string): boolean {
  const d = onlyDigits(number);
  const readings = abroad(number).map(rest => codeFull(rest, next.length));
  if (!number.startsWith('+') && !d.startsWith('00')) {
    readings.push(/^(?:1[2-9]\d\d[2-9]\d{6}|[2-9]\d\d[2-9]\d{6})$/.test(d)
      || (/^0[1-9]/.test(d) && (d.length + next.length > 13 || (next[0] === '0' && d.length >= 9 && run.length >= 7))));
  }
  return readings.length > 0 && readings.every(Boolean);
}

/** The digits of the groups that start at `i`, through spaces, dashes, dots and brackets. */
function runAt(s: string, i: number): string {
  const m = s.slice(i).match(/^\d+(?:[\s\p{Pd}\u2212\p{Cf}().]*\d+)*/u);
  return m ? onlyDigits(m[0]) : '';
}

/**
 * How many digits a spelled number has, or 0 when the letters do not finish one. `start` is the
 * digits before the letters, `total` how many there are once the letters are keys. The letters must
 * finish a vanity number of a shape that is written that way, to exactly its length:
 * - North America, ten digits (eleven with the 1): a toll-free code ('1 800 FLOWERS', '800 Flowers',
 *   with a digit or two of the number: '1-800-4-A-CHILD', '1 800 4 A Child') or an area code and
 *   exchange written apart ('1 800 273 Talk', '416 555 HELP'); a six-digit run is a text code
 *   ('741741 text'). An exchange alone, attached: '555-HELP'.
 * - Freephone and shared-cost numbers: 0800 and 1800, ten or eleven digits ('0800 flowers',
 *   '1800 Respect', where 1-800 is North American too); 0508 and 1300, ten; 0808, eleven.
 * - Australia's 13 numbers, six ('13 Yarn'), unless the word is written apart and a whole number
 *   comes after it ('13 Park Rd, 0412 345 678': an address).
 * In capitals or attached, the letters may run past the end, as vanity numbers often do
 * ('1-800-CONTACTS', '13 HEALTH', '0800 LIFELINE'), and the ones past it are not dialled; so may a
 * 13 number's word in any case when nothing else in the field could be dialled ('13 Health'). A word
 * in any other case that runs past the end may be a name ('0800 Childline'). After any other number
 * the word is a note, whatever its case ('116 123 Samaritans', '211 United Way', '988 Lifeline').
 */
function finishSpelling(start: string, total: number, apart: number[], attached: boolean, loose: boolean, later: boolean): number {
  const one = start[0] === '1' ? 1 : 0;
  const core = start.slice(one);
  // [fewest, most, whether the letters may run past the end]
  const lengths: [number, number, boolean][] = [];
  if (/^8(?:00|33|44|55|66|77|88)$/.test(core)) lengths.push([10 + one, 10 + one, true]);
  if (/^8(?:00|33|44|55|66|77|88)\d{1,2}$/.test(core)) lengths.push([10 + one, 10 + one, false]);
  if (/^[2-9]\d\d[2-9]\d\d$/.test(core) && apart.includes(one + 3)) lengths.push([10 + one, 10 + one, false]);
  if (attached && /^[2-9]\d\d$/.test(start) && !/^(?:[2-9]11|988)$/.test(start)) lengths.push([7, 7, false]);
  if (/^(?:0800|1800)$/.test(start)) lengths.push([10, 11, true]);
  if (/^(?:0508|1300)$/.test(start)) lengths.push([10, 10, true]);
  if (start === '0808') lengths.push([11, 11, true]);
  if (start === '13' && (attached || !later)) lengths.push([6, 6, true]);
  if (lengths.some(([lo, hi]) => total >= lo && total <= hi)) return total;
  const over = lengths.filter(([, hi, past]) => past && total > hi).map(([, hi]) => hi);
  return (loose || (start === '13' && !later)) && over.length ? Math.max(...over) : 0;
}

// The number runs through digits and whatever people write between them. It ends at ',', ';', '#',
// '&', '+', ':', a word, '/' or '(' once there is a whole number before it ('030/1234567' is one
// number; '416 555 0199 (2041)' is a number and something else), a note ('988 (24/7)',
// '0412 345 678 24 hrs'), or a group of digits after a space that the number has no room for
// ('416 555 0199 2041'). Letters are read as keypad digits where they spell the number, the way the
// phone's dialer reads them: attached by a digit or a dash ('1-800-Flowers'), or after a space
// ('1 800 Suicide'), when finishSpelling says they finish a vanity number, or when the same number
// is written in digits after them; otherwise the number ends before them (or, attached to a group of
// digits written after a space, '2b', before that group). 'ext', 'x', 'p' and 'poste' start an
// extension, and a word in brackets is a note. Once letters are read, a space and digits end the
// number ('1-800-FLOWERS 24/7').
function readNumber(s: string, start: number): { number: string; i: number; letters: boolean; pastEnd: boolean; gaps: number[] } {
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
        const next = s.slice(i).match(/^\d+/)![0];
        // A note after the number ends it, except two pairs of digits the number still has room for
        // ('+7 495 123 12-12', '8 495 123 12-12'), which are its last digits.
        const note = spaced && n >= 3 ? noteAt(s.slice(i)) : 0;
        const pairs = note && PAIRS.test(s.slice(i, i + note)) && n - exitLength(number, true) >= 7 && !whole(number, '0000', '');
        if (note && !pairs) { i = end; break; }
        if (/\s/.test(between) && !spelling && whole(number, next, runAt(s, i))) { i = end; break; }
        // One or two digits, then a whole number with its trunk 0: a flat or a line before it ('Flat 2 0412 345 678').
        if (/\s/.test(between) && !spelling && /^[1-9]\d?$/.test(number) && next[0] === '0' && digits(readNumber(s, i).number) >= 9) { i = end; break; }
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
    // '/' or '(' after a number that may be whole: something else follows.
    if ((c === '/' || c === '(') && n - exitLength(number) >= 7) break;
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
    const plus = number.startsWith('+') ? '+' : '';
    const last = sp.ends[sp.ends.length - 1];
    // The same number written in digits after the letters ('0800 LIFELINE (0800 543 354)',
    // '1800 Respect (1800 737 732)'): the letters spell it, as far as it goes.
    const beside = readNumber(s, last.i + s.slice(last.i).search(/[+\d]|$/));
    const again = beside.letters ? '' : onlyDigits(beside.number);
    const later = /\d(?:[\s\p{Pd}\u2212().]*\d){6}/u.test(s.slice(sp.before.i));
    // The first place where the letters finish a number exactly, else the first where they run past one.
    const fits = sp.ends.map(e => ({ e, keep: finishSpelling(sp.start, digits(e.number), apart, sp.attached, sp.attached || e.caps, later) }));
    const pick = fits.find(f => f.keep && f.keep === digits(f.e.number)) || fits.find(f => f.keep);
    if (again.length >= 7 && again.length > sp.start.length && again.startsWith(sp.start) && onlyDigits(last.number).startsWith(again)
      && /^[\s\p{Pd}\u2212\p{Cf}(\/:=]*\+?\d/u.test(s.slice(last.i))) {
      number = plus + again;
      i = last.i;
      letters = true;
      pastEnd = again.length < digits(last.number);
    } else if (pick) {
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

// '(0)' after the country code is the trunk 0, which is not dialled with it ('+44 (0)20 7946 0958',
// '011 44 (0)20 7946 0958'); so is a 0 written there by mistake ('+44 07700 900123',
// '+44 (020) 7946 0958'), except where numbers start with 0 ('+39 06 6982 1234'). Returns the number
// without it, and how many characters went at which place.
const TRUNK = new RegExp(String.raw`^((?:${EXIT})[\s.\p{Pd}\u2212\p{Cf}]*(\d{1,3}))([\s.\p{Pd}\u2212\p{Cf}]*)(\(0\)|\(0(?=\d+\s*\))|0(?=\d|[\s.\p{Pd}\u2212\p{Cf}]+\d))`, 'u');
function dropTrunk0(t: string): { t: string; at: number; gone: number } {
  const m = t.match(TRUNK);
  const none = { t, at: 0, gone: 0 };
  if (!m) return none;
  const [all, head, code, between, zero] = m;
  let rest: string;
  if (zero === '(0)') rest = head + ' ';
  else if (KEEPS_0.test(code) || (zero === '0' && !between)) return none;
  else rest = head + between + (zero === '(0' ? '(' : '');
  return { t: rest + t.slice(all.length), at: rest.length, gone: all.length - rest.length };
}

// Opening hours before the number ('24/7 helpline: 116 123', 'Mon-Fri 9-5: 416-555-0199',
// '09-17: 020 7946 0958'), not a number that starts like a range: its trunk prefix and area code
// ('(06-20) 123-4567', '06/1 234 5678'), which the rest of the number follows straight on.
function leadNote(s: string, start: number): number {
  if (s[start] === '+') return 0;
  const lead = noteAt(s.slice(start));
  if (!lead || !/\d/.test(s.slice(start + lead))) return 0;
  if (s[start] === '0' && /^\d+\s*[\p{Pd}\u2212\/]\s*\d+$/u.test(s.slice(start, start + lead))
    && /^[\s\p{Pd}\u2212)]*[1-9]/u.test(s.slice(start + lead))) return 0;
  return lead;
}

export function parseDial(raw: string): Dial {
  // NFKC turns full-width digits and brackets into plain ones.
  return read(raw.normalize('NFKC'), '');
}

/** The number in `text`, with `skipped`, the digits before it that are not dialled. */
function read(text: string, skipped: string): Dial {
  const start = text.search(/[+\d]/);
  if (start < 0) return { number: '', ext: '', letters: false, pastEnd: false, unused: '', after: text, before: skipped, trunk: false, written: '' };
  const lead = leadNote(text, start);
  if (lead) return read(text.slice(start + lead), skipped + onlyDigits(text.slice(0, start + lead)));

  const head = dropTrunk0(text.slice(start));
  const s = text.slice(0, start) + head.t;
  // Where a place in `s` is in `text`.
  const back = (k: number) => (head.gone && k >= start + head.at ? k + head.gone : k);
  const r = readNumber(s, start);
  let { number } = r;
  const { i, letters, pastEnd, gaps } = r;
  const trunk = head.gone > 0 && i > start + head.at;
  const written = text.slice(start, back(i));

  // One or two digits before a word are not the number ('Flat 2b: 0412 345 678'): read on from there.
  const total = digits(number);
  if (total < 3 && /\d/.test(s.slice(i))) return read(text.slice(back(i)), skipped + onlyDigits(text.slice(0, back(i))));

  // Two numbers with only a space between them ('07700900123 07700900124'): more digits than any
  // number has. Keep the first, split where the two parts are closest to the same length.
  // Failing that, at the last space that leaves a number no longer than any ('+49 30 12345678 2041').
  const exit = exitLength(number);
  if (total - exit > LONGEST) {
    const cut = gaps.filter(k => k >= 7 && total - k >= 7).sort((a, b) => Math.abs(total - 2 * a) - Math.abs(total - 2 * b))[0]
      || Math.max(0, ...gaps.filter(k => k >= 7 && k - exit <= LONGEST));
    if (cut) {
      const plus = number.startsWith('+') ? '+' : '';
      number = plus + onlyDigits(number).slice(0, cut);
      // Where the digits left out start.
      let at = start;
      for (let k = 0; k < cut; at++) if (/\d/.test(s[at])) k++;
      const after = s.slice(at);
      return { number, ext: '', letters, pastEnd, unused: onlyDigits(after), after, before: skipped, trunk, written: text.slice(start, back(at)) };
    }
  }

  // What follows may be an extension: 'ext. 2041', 'extension 2041', 'Ext #2041', 'x123', 'poste 12',
  // '#2041', ', ext 22', '(ext 2041)', or ',2041' / ';2041' (the dialer's own pause and wait). After
  // ',' or ';' on their own, seven digits or more are a second number, and a note is not an
  // extension ('988, 24/7', '416-555-0199, 9-5').
  const rest = s.slice(i);
  const m = rest.match(/^\s*(?:[,;(]\s*(?=[a-z#]))?(ext(?:ension|n)?\.?|x\.?|poste|p\.?|#|[,;]+)\s*(?:no\.?\s*|#\s*|:\s*|[\p{Pd}\u2212]\s*)?(\d[\d\s.\p{Pd}\u2212\p{Cf}]*\d|\d)/iu);
  let ext = '';
  let after = rest;
  if (m) {
    const run = m[2].replace(/\D/g, '');
    if (/^[,;]/.test(m[1])) {
      if (run.length < 7 && !noteAt(rest.slice(m[0].length - m[2].length))) { ext = run; after = rest.slice(m[0].length); }
    } else if (!noteAt(rest.slice(m[0].length - m[2].length))) {
      // After a word, the extension is its first group of digits: anything after a space is not it.
      const first = m[2].match(/^[\d.\p{Pd}\u2212\p{Cf}]+/u)![0];
      ext = onlyDigits(first);
      after = rest.slice(m[0].length - m[2].length + first.length);
    }
  }
  return { number, ext, letters, pastEnd, unused: onlyDigits(after), after, before: skipped, trunk, written };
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

/**
 * The number as the person can check it: North American numbers grouped, others as dialled. A
 * spelled number written '1800…' may be Australian or Irish ('1800 Respect'): it is not grouped.
 */
export function showDial(raw: string): string {
  const { number, ext, letters, written } = parseDial(raw);
  const na = number.match(/^(\+?1)?([2-9]\d\d)([2-9]\d\d)(\d{4})$/);
  const shown = na && !(letters && na[1] && /^\+?1\d/.test(written)) ? [na[1], na[2], na[3], na[4]].filter(Boolean).join(' ') : number;
  return ext ? `${shown}, then extension ${ext}` : shown;
}

/**
 * What Settings says under 'Will dial' when the number was not written plainly, so the person can
 * see exactly what is dialled and what is not: letters read as keypad digits (and any past the end of
 * the number), a number that stops at a word with only a toll-free start to dial ('1 800 Contacts'),
 * digits before the number, the trunk 0 after the country code, a second number, the same number
 * written again in digits, or digits after the number that are not dialled. '' when there is nothing
 * to say: every digit in the field is dialled, in order.
 * Writing 'ext' is suggested only when what follows the number is one plain group of digits, on its
 * own, in brackets or after a slash ('2041', '(2041)', '/ 2041'): digits in a note (opening hours,
 * '24/7', '(9-5)', 'after 6pm', 'Apt 4') are not an extension, and sending them as one would dial
 * tones nobody asked for. A spelled number's last group written again in digits
 * ('1-800-273-TALK (8255)') is dialled, so it is not mentioned.
 */
export function dialNote(raw: string): string {
  const { number, letters, pastEnd, unused, after, before, trunk } = parseDial(raw);
  const notes: string[] = [];
  if (letters) notes.push('Letters are dialled as the keys they are on.');
  if (pastEnd) notes.push('The letters past the end of the number are not dialled.');
  if (ONLY_START.test(number)) {
    const word = after.match(/^[\s(\p{Pd}\u2212]*(\p{L}+)/u);
    notes.push(word
      ? `The number looks incomplete: "${word[1]}" is not dialled as keys. Write it in digits.`
      : 'The number looks incomplete. Write it in digits.');
  }
  if (before) notes.push('The digits before it are not dialled.');
  if (trunk) notes.push('The 0 after the country code is not dialled.');
  const dialled = onlyDigits(number);
  if (unused && letters && unused === dialled) notes.push('The digits after it are the same number.');
  else if (unused && !(letters && unused.length >= 4 && dialled.endsWith(unused))) {
    const second = parseDial(after);
    if (/\d(?:[\s\p{Pd}\u2212.()\p{Cf}]*\d){5}/u.test(after) || (second.letters && digits(second.number) >= 7)) notes.push('Only the first number is dialled.');
    else if (/^\s*(?:\(\s*\d+\s*\)|\/\s*\d+|\d+)\s*$/.test(after)) notes.push(`The ${unused} after it is not dialled. For an extension, write "ext ${unused}".`);
    else notes.push('The digits after it are not dialled.');
  }
  return notes.join(' ');
}

/**
 * What Settings says when the field has nothing that can be dialled: how to write the number, and,
 * when it stopped at a word, which word ('12 Health').
 */
export function noDialNote(raw: string): string {
  const { number, after } = parseDial(raw);
  const word = after.match(/^[\s\p{Pd}\u2212(]*(\p{L}{2,})/u);
  return digits(number) && word
    ? `No number to dial yet: only "${number}" can be read, and "${word[1]}" is not dialled as keys. Write the number in digits.`
    : 'No number to dial yet: type it with its digits.';
}
