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
// hyphen, zero-width space) taken out, every space made ' ' and every dash '-' (and 'ー', a Japanese
// keyboard's dash, between two digits), and trimmed; the digits of every script count as 0-9. One
// number is:
// - an optional '+' at the very start ('(+44) 20 7946 0958' too), then digits, with ' ', '-', '.',
//   '(' and ')' anywhere between or around them. Brackets are matched, not nested, and hold only
//   digits and those. One '/' between two digits, with at most 6 digits before it and 3 or more
//   straight after it ('030/1234567', '+43 664/1234567'; never '24/7').
// - Every digit is dialled, in order, but for a '(0)' after '+' or '00' and the country code
//   ('+44 (0)20 7946 0958' dials +442079460958): the trunk 0 written for people at home.
// - At least 3 digits; at most 15 after '+', and 19 otherwise (room for an exit code: 00, 011, 0011).
// - Its first or last group is not like hours ('9-5', '24-7', '9.5') beside another group.
// - Then, if wanted, an extension: a run of ',' or ';', or 'ext', 'extn' or 'extension' in any case
//   (after a comma too, ', ext. 2041'), or 'x' after a group of 3 or more digits or a comma
//   ('0199 x22', not '24x7'); after the word '.', 'no.' or '#', and ':' or '-', if wanted ('Ext. #: 2041',
//   'ext-2041'); then one group of digits (',' inside it for menu choices: ',,2,1') and a '.' if
//   wanted, and nothing after it; or all of that in brackets ('(ext. 2041)'). It is sent after the
//   dialer's pause, tel:<number>,<extension>: a run of ',' as typed, ';' as ','.
// 'Will dial' shows the number as written, but for the '(0)' and a ' ', '-' or '.' before the
// extension. Anything else is not dialled (a word, '*', '#' but after an extension word, '&', a
// second '+', a '/' with a space beside it, anything after the extension), and dialProblem says what
// to change: a note is quoted as written, without the number's digits and with its own ('(24
// hours)', 'after 6'). tests/web/dial.cjs checks all of this.

export type Problem = 'note' | 'hours' | 'ext' | 'two' | 'long' | 'short' | 'other';

export type Reading =
  | {
      ok: true;
      /** What is dialled before any extension: '+' if written, then the digits. */
      number: string;
      /** The pause before the extension: ',' (or ',,' and more, as typed), '' with no extension. */
      pause: string;
      /** The extension's digits (with any ',' inside it), or ''. */
      ext: string;
      /** What 'Will dial' shows: the number as written, normalised, without the '(0)' that is not
       * dialled, then ', then extension 2041' when there is one. */
      shown: string;
    }
  | {
      ok: false;
      problem: Problem;
      /** For 'note': the first part that is not a number, as written; for 'hours', the group. */
      part: string;
      /** For 'note': a short group just before it that may go with it ('24' in '116 123 24 hours'), or ''. */
      near: string;
      /** For 'note': the letters may be a number's keypad letters ('1-800-273-TALK'). */
      keypad: boolean;
      /** For 'note': an 'x' that may be meant as an extension ('06 12 34 56 78 x12'). */
      x: boolean;
    };

/** The field as it is read: NFKC, format characters out, every space ' ', every dash '-', trimmed. */
export function normalise(raw: string): string {
  // (Printable ASCII has nothing to change but its ends.)
  if (/^[ -~]*$/.test(raw)) return raw.trim();
  return raw.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/[\s\u0085]/gu, ' ').replace(/[\p{Pd}\u2212]/gu, '-')
    .replace(/(?<=\p{Nd})\u30fc(?=\p{Nd})/gu, '-').trim();
}

/** The digits of every script as 0-9: each script's ten are in a row, from its 0. */
function plain(s: string): string {
  return s.replace(/[^\P{Nd}0-9]/gu, d => {
    const c = d.codePointAt(0)!;
    let z = c;
    while (/\p{Nd}/u.test(String.fromCodePoint(z - 1))) z--;
    return String((c - z) % 10);
  });
}

/** The text with the field's own digits back, as written, in order from the k-th. */
function written(text: string, own: string[], k = 0): string {
  return text.replace(/\d/g, () => own[k++]);
}

// An extension word ('x' only after 3 digits, or a comma), then '.', 'no.' or '#', and ':' or '-', as wanted.
const WORD = String.raw`(?:(?<!\p{L})ext(?:ension|n)?|(?<=\d{3} *(?:\( *)?|[,;] *)x)(?!\p{L}) *\.? *(?:(?:no\.?|#) *)?(?:[:-] *)?`;
const DIGITS = String.raw`(\d(?:[\d,]*\d)?)\.?`;
// The extension: after a run of ',' or ';' or a word, or all in brackets.
const TAIL = String.raw`(?:([,;]+) *(?:${WORD})?|${WORD})${DIGITS}|\( *${WORD}${DIGITS} *\)`;
const FIELD = new RegExp(String.raw`^([\d ().\/+-]*?) *(?:${TAIL})?$`, 'iu');
// The extension at the end of the field, wherever the number before it stops.
const EXT_END = new RegExp(String.raw`(?:${TAIL})$`, 'iu');
// An extension word before its digits, and one that is all that is left of the field.
const MARKS = new RegExp(String.raw`${WORD}(?=\d)`, 'giu');
const LAST_MARK = new RegExp(String.raw`${WORD}${DIGITS}(?: *\))?$`, 'iuy');
const COMMAS = new RegExp(String.raw`[,;]+ *(?:${WORD})?(?=\d)`, 'giu');
const LAST_COMMA = new RegExp(String.raw`[,;]+ *(?:${WORD})?${DIGITS}$`, 'iuy');

/** Reads the field: the number to dial, or why there is none. null when the field is empty. */
export function readDial(raw: string): Reading | null {
  const s = normalise(raw);
  if (!s) return null;
  const t = plain(s), own = s.match(/\p{Nd}/gu) ?? [];
  const m = t.match(FIELD);
  const ext = m ? m[3] ?? m[4] ?? '' : '';
  const p = m ? (ext ? m[1].replace(/[ .-]+$/, '') : m[1]) : '';
  const n = m && readNumber(p);
  if (n && n.digits >= 3 && n.digits <= (n.number[0] === '+' ? 15 : 19) && !hours(p)) {
    if (n.zero >= 0) own.splice(n.zero, 1);
    return { ok: true, number: n.number, pause: ext ? (m![2] || ',').replace(/;/g, ',') : '', ext,
      shown: written(n.shown + (ext ? `, then extension ${ext}` : ''), own) };
  }
  const w = why(t);
  const at = ([a, b]: number[]) => written(t.slice(a, b), own, t.slice(0, a).replace(/\D/g, '').length);
  return { ok: false, problem: w.problem, part: at(w.part), near: at(w.near), keypad: w.keypad, x: w.x };
}

/**
 * One number and nothing else, or null: its digits in order ('+' first if written), how many, how
 * it is shown, and which digit is the '(0)' left out (-1 for none): a '(0)' after '+' or '00' and at
 * least one digit of the country code.
 */
function readNumber(p: string): { number: string; digits: number; shown: string; zero: number } | null {
  const plus = /^\(? *\+/.test(p);
  let digits = '';
  let open = -1; // where the bracket now open starts
  let slash = false;
  let zero: { from: number; to: number; at: number } | null = null; // the '(0)' left out: where it is written, and which digit it is
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (/\d/.test(c)) digits += c;
    else if (c === '+') {
      if (i > 0 && !/^\( *$/.test(p.slice(0, i))) return null;
    } else if (c === '/') {
      // Once, between two digits, after at most 6 and before 3 or more ('030/1234567', not '24/7').
      if (slash || open >= 0 || !/\d/.test(p[i - 1] ?? '') || digits.length > 6 || !/^\d{3}/.test(p.slice(i + 1))) return null;
      slash = true;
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
  return { number: (plus ? '+' : '') + digits, digits: digits.length, shown: shown.replace(/ +/g, ' '), zero: zero ? zero.at : -1 };
}

/** The number's first or last group when it is like hours ('9-5', '24-7', '9.5') and there is another; or ''. */
function hours(p: string): string {
  const g = p.trim().split(/ +/);
  return g.length < 2 ? '' : [g[0], g[g.length - 1]].find(x => /^\d{1,2}[-.]\d{1,2}$/.test(x)) ?? '';
}

type Why = { problem: Problem; part: number[]; near: number[]; keypad: boolean; x: boolean };

/** Why the field is not one number: the first of these that applies. */
function why(t: string): Why {
  const just = (problem: Problem, part = [0, 0]): Why => ({ problem, part, near: [0, 0], keypad: false, x: false });
  // A note: letters, but for an extension word before its digits ('ext no. 2041', '0199 x22').
  const w = t.replace(MARKS, m => m.replace(/\p{L}/gu, '_'));
  const letters = w.match(/\p{L}+/u);
  if (letters) return { problem: 'note', ...partAt(t, w, letters.index!, letters[0]) };
  // An extension word with something after it, or a second one.
  if ([...t.matchAll(MARKS)].some(m => (LAST_MARK.lastIndex = m.index!, !LAST_MARK.test(t)))) return just('ext');
  // A '/' with fewer than 3 digits after it ('24/7', '9/5'): a note.
  const slash = t.search(/\d+\/\d{1,2}(?!\d)/);
  if (slash >= 0) return { problem: 'note', ...partAt(t, w, slash, '') };
  // A second number: a '/' with a space beside it, a second '/' or one after more than 6 digits, a
  // '+' after a digit, '&' or '|' between digits, or a comma or semicolon (not an extension's)
  // before a number written in groups.
  if (/\d.*(?: \/|\/ )|(?: \/|\/ ).*\d|\/.*\/|\d.*\+|\d.*[&|].*\d|[,;]+ *[\d(+][\d,]*[ .()\/+-]+\(?\d/.test(t)
    || [...t.matchAll(/(?<=\d)\/(?=\d)/g)].some(m => t.slice(0, m.index).replace(/\D/g, '').length > 6)) return just('two');
  // A comma's extension with something after it, or a second one.
  if ([...t.matchAll(COMMAS)].some(m => (LAST_COMMA.lastIndex = m.index!, !LAST_COMMA.test(t)))) return just('ext');
  // The number: all of the field but an extension at the end.
  const end = t.match(EXT_END);
  const body = end ? t.slice(0, end.index).replace(/[ .-]+$/, '') : t;
  const h = hours(body);
  if (h) {
    const a = /^\d{1,2}[-.]\d{1,2} /.test(body) ? body.indexOf(h) : body.lastIndexOf(h);
    return just('hours', [a, a + h.length]);
  }
  const plus = /^\(? *\+/.test(body);
  let count = body.replace(/\D/g, '').length;
  if ((plus || /^\D*0\D*0/.test(body)) && /\d\D*\( *0 *\)/.test(body)) count--;
  if (count > (plus ? 15 : 19)) return just('long');
  if (count < 3) return just('short');
  return just('other');
}

/**
 * The note that starts at `at` (the first letters, or a '/' with fewer than 3 digits after it),
 * as written: the words with letters from there on and short groups between them, a bracket it opens
 * closed. It starts at its word, or after a ',', ';', ':' or '/' that joins it to the number's
 * digits ('0412345678,mobile', not '8:30am'), or at the bracket it is in ('(24 hours)'); letters
 * joined to 3 digits or more, after them or a '-', '.' or ')' and outside a bracket, are a keypad's
 * ('1-800-273-TALK', not '24-hour' or '(9-17h)'). Digits after it to
 * the end are its own when they are too few to be the number ('after 6', 'Mon 9-5'). A short group
 * just before it may be its own too ('24' in '24 hours'): `near`.
 */
function partAt(t: string, w: string, at: number, letters: string): Omit<Why, 'problem'> {
  // A bare 'x' that is not an extension's: all of its word ('24x7', 'x12').
  const x = /^x$/i.test(letters);
  let start = t.lastIndexOf(' ', at) + 1;
  const lead = t.slice(start, at);
  const joined = !x && /^[+\d().-]*(?:\d[.-]?|\)-?)$/.test(lead) && /(?:\d\D*){3}/.test(lead) && !/\([^)]*$/.test(lead);
  const cut = joined || x ? null : lead.match(/^(.*\d)(?:[,;:\/](?!\d)|(?=\())/);
  if (joined) start = at;
  else if (x) start = at - lead.match(/\d*$/)![0].length;
  else if (cut) start += cut[0].length;
  if (!joined) {
    // Inside a bracket opened before it, with only digits and their marks between: from the bracket,
    // unless that is the number's own ('(24 hours)', not '(416 555 0199 Mum)').
    const open = t.lastIndexOf('(', start - 1), between = t.slice(open + 1, start);
    if (open >= 0 && open < start && /^[\d .\/:,;-]*$/.test(between)) {
      const close = t.indexOf(')', start);
      const outside = (t.slice(0, open) + (close < 0 ? '' : t.slice(close + 1))).replace(/\D/g, '').length;
      if (between.replace(/\D/g, '').length <= 2 || outside >= 3) start = open;
    }
  }
  let end = t.indexOf(' ', at);
  if (end < 0) end = t.length;
  // (In 'tel:+14165550199' and 'Mum:0412 345 678', only the word: the number after it is a number;
  // 'h24' and '24h/24' whole.)
  if (letters && !x && /^[:,;]?[\d ().\/+-]*(?:\d[\d ().\/+-]*){3}$/.test(t.slice(at + letters.length, end))) end = at + letters.length;
  else {
    const from = end;
    for (const g of t.slice(from).matchAll(/[^ ]+/g)) {
      const a = from + g.index!, b = a + g[0].length;
      if (/\p{L}/u.test(w.slice(a, b))) end = b;
      else if (/\p{L}|\d{3}/u.test(g[0])) break;
    }
    const rest = t.slice(end), d = rest.replace(/\D/g, '').length;
    if (letters && !joined && /\d/.test(t.slice(0, start))
      && ((d === 1 || d === 2) && /^[\d ().\/+-]*$/.test(rest) || /^ +\d{1,2}[-.:\/]\d{1,2}$/.test(rest))) end = t.length;
  }
  if (/\([^)]*$/.test(t.slice(start, end))) {
    const close = t.indexOf(')', end);
    if (close >= 0) end = close + 1;
  }
  let part = t.slice(start, end).replace(/[ ,;:]+$/, '');
  if (part.endsWith(')') && !part.includes('(')) part = part.slice(0, -1).replace(/[ ,;:]+$/, '');
  end = start + part.length;
  const near = !letters || part[0] === '(' ? null : t.slice(0, start).match(/(?:^| )(\d{1,2}(?:[-\/:]\d{1,2})*) +$/);
  const n = near ? start - near[0].length + near[0].indexOf(near[1]) : 0;
  // Letters that may be the number's own, on the keys of a keypad: joined to its digits
  // ('1-800-FLOWERS', '0800LIFELINE'), in capitals ('13YARN', '1 800 FLOWERS'), or the last word
  // after a toll-free start ('1 800 273 Talk', '0800 Lifeline', '1800 Respect').
  const last = !/\p{L}/u.test(w.slice(at + letters.length));
  const keypad = letters.length >= 3 && !cut && (joined || (letters === letters.toUpperCase() && letters !== letters.toLowerCase())
    || (last && /^(?:1?8\d\d|0[58]0\d|1[38]00|13)/.test(t.slice(0, at).replace(/\D/g, ''))));
  return { part: [start, end], near: near ? [n, n + near[1].length] : [0, 0], keypad,
    x: x && (t[at - 1] === ' ' || /^.\.? *\d{3}/.test(t.slice(at))) };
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
  return r?.ok ? r.shown : '';
}

/** What Settings says when the field holds something that is not one phone number; '' when it is one, or empty. */
export function dialProblem(raw: string): string {
  const r = readDial(raw);
  if (!r || r.ok) return '';
  switch (r.problem) {
    case 'note':
      return `SOS can't call this yet: "${r.part}" isn't part of a phone number${r.near ? `, and nor is "${r.near}" if it goes with it` : ''}.`
        + ' Keep only the number here; notes such as opening hours can go in the Name field.'
        + (r.keypad ? ' If letters are part of the number (1-800-273-TALK), type their keypad digits instead.' : '')
        + (r.x ? " If it's an extension, write ext before it." : '');
    case 'hours':
      return `SOS can't call this yet: is "${r.part}" part of the number? If it's opening hours or a note, it can go in the Name field.`
        + ` If it's part of the number, write it with a space: ${r.part.replace(/[-.]/, ' ')}.`;
    case 'ext':
      return "SOS can't call this yet: put the extension last, with nothing after it, like 416-555-0199 ext. 2041.";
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
