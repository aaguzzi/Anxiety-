// The trusted contact's number is dialled exactly as it is written, or not at all.
//
// Until 1.16 the app read a number out of whatever the field held ('0412 345 678 (mobile)',
// '116 123 24/7', '1-800-FLOWERS', two numbers, opening hours before it). Each round's rules fixed the
// shapes it was shown and broke others, and a number cut short is found out in a crisis. The field is
// a phone-number field and notes belong in the Name field, so SOS now dials it only when it holds one
// phone number and nothing else. Otherwise Settings says what to change while the person is calm,
// and Get help offers no call. Nothing is guessed: no country rules, no rules for where a number
// ends. (The old reader is in git history.)
//
// The field is read after NFKC (full-width digits become plain), with format characters (soft
// hyphen, zero-width space) taken out, every space made ' ' and every dash '-', and trimmed. One
// number is:
// - an optional '+' at the very start ('(+44) 20 7946 0958' too), then digits, with ' ', '-', '.',
//   '(' and ')' anywhere between or around them. Brackets are matched, not nested, and hold only
//   digits and those. '/' only between two digits ('030/1234567', '06-30/123-4567').
// - Every digit is dialled, in order, but for a '(0)' after '+' or '00' and the country code
//   ('+44 (0)20 7946 0958' dials +442079460958): the trunk 0 written for people at home.
// - At least 3 digits; at most 15 after '+', and 19 otherwise (room for an exit code: 00, 011, 0011).
// - Then, if wanted, an extension: a run of ',' or ';', or 'ext', 'ext.', 'extn', 'extension' or 'x'
//   in any case (after a comma too, ', ext. 2041'), then ':' or '#' if wanted, then one group of
//   digits (',' inside it for menu choices: ',,2,1'), and nothing after it. It is sent after the
//   dialer's pause, tel:<number>,<extension>: a run of ',' as typed, ';' as ','.
// Anything else is not dialled (a word, '*', '#' but after an extension word, '&', a second '+', a
// '/' with a space beside it, anything after the extension), and dialProblem says what to change.
// tests/web/dial.cjs checks all of this.

export type Problem = 'letters' | 'two' | 'long' | 'short' | 'other';

export type Reading =
  | {
      ok: true;
      /** What is dialled before any extension: '+' if written, then the digits. */
      number: string;
      /** The pause before the extension: ',' (or ',,' and more, as typed), '' with no extension. */
      pause: string;
      /** The extension's digits (with any ',' inside it), or ''. */
      ext: string;
      /** The number as the person wrote it, normalised, without the '(0)' that is not dialled. */
      shown: string;
    }
  | {
      ok: false;
      problem: Problem;
      /** For 'letters': the first part that is not a number, as written. */
      part: string;
      /** For 'letters': the letters may be a number's keypad letters ('1-800-273-TALK'). */
      keypad: boolean;
    };

/** The field as it is read: NFKC, format characters out, every space ' ', every dash '-', trimmed. */
export function normalise(raw: string): string {
  return raw.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/[\s\u0085]/gu, ' ').replace(/[\p{Pd}\u2212]/gu, '-').trim();
}

// What a number is written with: digits, the formatting characters, '/' and '+'.
const NUMBER_CHAR = /[\d ().\/+-]/;
const EXT_WORD = String.raw`(?:ext(?:ension|n)?|x)\.?`;
// What may follow the number: the extension, and nothing after it.
const EXT_TAIL = new RegExp(String.raw`^ *(?:([,;]+) *(?:${EXT_WORD} *[:#]? *)?|${EXT_WORD} *[:#]? *)(\d(?:[\d,]*\d)?)$`, 'i');
// The same at the end of the field, wherever the number before it stops.
const EXT_END = new RegExp(String.raw`(?:[,;]+ *(?:${EXT_WORD} *[:#]? *)?|(?<!\p{L})${EXT_WORD} *[:#]? *)\d(?:[\d,]*\d)?$`, 'iu');
// An extension word, then its digits.
const EXT_AHEAD = new RegExp(String.raw`^${EXT_WORD} *[:#]? *\d`, 'i');

/** Reads the field: the number to dial, or why there is none. null when the field is empty. */
export function readDial(raw: string): Reading | null {
  const s = normalise(raw);
  if (!s) return null;
  let k = 0;
  while (k < s.length && NUMBER_CHAR.test(s[k])) k++;
  const tail = k < s.length ? s.slice(k).match(EXT_TAIL) : null;
  if (k > 0 && (k === s.length || tail)) {
    const n = readNumber(s.slice(0, k).trimEnd());
    if (n && n.digits >= 3 && n.digits <= (n.number[0] === '+' ? 15 : 19)) {
      return { ok: true, number: n.number, pause: tail ? (tail[1] || ',').replace(/;/g, ',') : '', ext: tail ? tail[2] : '', shown: n.shown };
    }
  }
  return { ok: false, ...why(s) };
}

/**
 * One number and nothing else, or null: its digits in order ('+' first if written), how many, and
 * how it is shown. A '(0)' after '+' or '00' and at least one digit of the country code is the trunk
 * 0 and is left out of both.
 */
function readNumber(p: string): { number: string; digits: number; shown: string } | null {
  const plus = /^\(? *\+/.test(p);
  let digits = '';
  let open = -1; // where the bracket now open starts
  let zero: { from: number; to: number; at: number } | null = null; // the '(0)' left out: where it is written, and which digit it is
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (/\d/.test(c)) digits += c;
    else if (c === '+') {
      if (i > 0 && !/^\( *$/.test(p.slice(0, i))) return null;
    } else if (c === '/') {
      if (!/\d/.test(p[i - 1] ?? '') || !/\d/.test(p[i + 1] ?? '') || open >= 0) return null;
    } else if (c === '(') {
      if (open >= 0) return null;
      open = i;
    } else if (c === ')') {
      if (open < 0) return null;
      const inside = p.slice(open + 1, i).replace(/^ *\+/, '').replace(/\D/g, '');
      if (!inside) return null;
      const before = digits.length - inside.length;
      if (!zero && inside === '0' && (plus ? before >= 1 : /^00/.test(digits) && before >= 3)) zero = { from: open, to: i + 1, at: before };
      open = -1;
    }
  }
  if (open >= 0) return null;
  let shown = p;
  if (zero) {
    // The '(0)' goes, and what kept it apart from the digits beside it stays: '+44 (0)20' and
    // '+44(0)20' show '+44 20', '+44-(0)20' shows '+44-20'.
    const left = p.slice(0, zero.from).match(/[ .-]*$/)![0], right = p.slice(zero.to).match(/^[ .-]*/)![0];
    shown = p.slice(0, zero.from - left.length) + (left[0] || right[0] || ' ') + p.slice(zero.to + right.length);
    digits = digits.slice(0, zero.at) + digits.slice(zero.at + 1);
  }
  return { number: (plus ? '+' : '') + digits, digits: digits.length, shown: shown.replace(/ +/g, ' ') };
}

/** Why the field is not one number: the first of these that applies. */
function why(s: string): { problem: Problem; part: string; keypad: boolean } {
  // Letters, other than an extension word before its digits.
  for (const m of s.matchAll(/\p{L}+/gu)) {
    if (!EXT_AHEAD.test(s.slice(m.index))) return { problem: 'letters', ...partAt(s, m.index, m[0]) };
  }
  // A second number: a '/' with a space beside it, a '+' after a digit, '&' or '|' between digits,
  // or a comma or semicolon (not an extension's) before a number written in groups.
  if (/\d.*(?: \/|\/ )|(?: \/|\/ ).*\d|\d.*\+|\d.*[&|].*\d|[,;]+ *[\d(+][\d,]*[ .()\/+-]+\(?\d/.test(s)) return { problem: 'two', part: '', keypad: false };
  // How many digits the number has: all in the field, but an extension's at the end and a '(0)'.
  const end = s.match(EXT_END);
  const body = end ? s.slice(0, end.index) : s;
  const plus = /^\(? *\+/.test(body);
  let count = body.replace(/\D/g, '').length;
  if ((plus || /^\D*0\D*0/.test(body)) && /\d\D*\( *0 *\)/.test(body)) count--;
  // (Digits of another script, which NFKC leaves as they are, are not dialled.)
  if (/[^\P{Nd}\d]/u.test(s)) return { problem: 'other', part: '', keypad: false };
  if (count > (plus ? 15 : 19)) return { problem: 'long', part: '', keypad: false };
  if (count < 3) return { problem: 'short', part: '', keypad: false };
  return { problem: 'other', part: '', keypad: false };
}

/**
 * The first part of the field that is not a number, as written, from the letters at `at`: the
 * words with letters from there on, a closing bracket and all ('(Mon-Fri 9-5)').
 * After a dash or a dot that follows digits, or after three digits, only the letters.
 */
function partAt(s: string, at: number, letters: string): { part: string; keypad: boolean } {
  let start = s.lastIndexOf(' ', at) + 1;
  const lead = s.slice(start, at);
  // ('TALK' in '1-800-273-TALK' and 'LIFELINE' in '0800LIFELINE', but '9am', '24hrs' and '2nd' whole.)
  const joined = /\d[.-]$|\d{3}$/.test(lead);
  if (joined) start = at;
  // Then each word after it with letters in it, but for an extension word before its digits. (In
  // 'tel:+14165550199' and 'Mum:0412 345 678', only the word: the number after it is a number.)
  let end = s.indexOf(' ', at);
  if (end < 0) end = s.length;
  if (/^[:,;]?[\d ().\/+-]*\d[\d ().\/+-]*$/.test(s.slice(at + letters.length, end))) end = at + letters.length;
  else while (end < s.length) {
    const next = s.slice(end + 1).match(/^[^ ]*/)![0];
    if (!/\p{L}/u.test(next) || EXT_AHEAD.test(s.slice(end + 1))) break;
    end += 1 + next.length;
  }
  let part = s.slice(start, end);
  // A bracket opened in it is closed in it, where the field closes it.
  if (/\([^)]*$/.test(part)) {
    const close = s.indexOf(')', end);
    if (close >= 0) part = s.slice(start, close + 1);
  }
  part = part.replace(/[ ,;:]+$/, '');
  // Letters that may be the number's own, on the keys of a keypad: joined to its digits
  // ('1-800-FLOWERS', '0800LIFELINE'), in capitals ('13YARN', '1 800 FLOWERS'), or the last word
  // after a toll-free start ('1 800 273 Talk', '0800 Lifeline', '1800 Respect').
  const before = s.slice(0, at).replace(/\D/g, '');
  const last = !/\p{L}/u.test(s.slice(at + letters.length));
  const keypad = letters.length >= 3 && (joined || (letters === letters.toUpperCase() && letters !== letters.toLowerCase())
    || (last && /^(?:1?8\d\d|0[58]0\d|1[38]00|13)/.test(before)));
  return { part, keypad };
}

/** True when the field holds one number that SOS can dial. */
export function canDial(raw: string): boolean {
  return !!readDial(raw)?.ok;
}

/** The tel: link that dials the contact, with the pause before the extension; '' when it cannot be dialled. */
export function telHref(raw: string): string {
  const r = readDial(raw);
  return r?.ok ? `tel:${r.number}${r.ext ? r.pause + r.ext : ''}` : '';
}

/** The number as the person wrote it, then ', then extension 2041' when there is one; '' when it cannot be dialled. */
export function showDial(raw: string): string {
  const r = readDial(raw);
  if (!r?.ok) return '';
  return r.ext ? `${r.shown}, then extension ${r.ext}` : r.shown;
}

/** What Settings says when the field holds something that is not one phone number; '' when it is one, or empty. */
export function dialProblem(raw: string): string {
  const r = readDial(raw);
  if (!r || r.ok) return '';
  switch (r.problem) {
    case 'letters':
      return `SOS can't call this yet: "${r.part}" isn't part of a phone number. Keep only the number here; notes such as opening hours can go in the Name field.`
        + (r.keypad ? ' If letters are part of the number (1-800-273-TALK), type their keypad digits instead.' : '');
    case 'two':
      return 'This looks like two numbers. Keep one number here.';
    case 'long':
      return 'This is longer than one phone number. Keep one number here.';
    case 'short':
      return 'A phone number needs at least 3 digits.';
    default:
      return "SOS can't call this yet: use only digits, spaces, dashes and brackets, with + at the start.";
  }
}
