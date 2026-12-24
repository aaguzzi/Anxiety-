// The trusted contact's number is dialled exactly as it is written, or not at all.
//
// Until 1.16 the app read a number out of whatever the field held ('0412 345 678 (mobile)',
// '116 123 24/7', '1-800-FLOWERS', two numbers, opening hours before it). Each round's rules fixed the
// shapes it was shown and broke others, and a number cut short is found out in a crisis. The field is
// a phone-number field and notes belong in the Name field, so SOS now dials it only when it holds one
// phone number and nothing else. Otherwise Settings says what to change while the person is calm,
// and Get help offers no call. Nothing is dialled on a guess: no country rules, no rules for where a
// number ends. (The old reader is in git history.)
//
// The field is read after NFKC (full-width digits become plain), with format characters (soft
// hyphen, zero-width space) taken out, every space made ' ' and every dash '-' (and 'ー', a Japanese
// keyboard's dash, between two digits), and trimmed; the digits of every script count as 0-9. One
// number is:
// - an optional '+' at the very start ('(+44) 20 7946 0958' too), then digits, with ' ', '-', '.',
//   '(' and ')' anywhere between or around them. Brackets are matched, not nested, and hold only
//   digits and those. One '/' between two digits, with at most 6 digits before it (a '(0)' not
//   dialled aside), and 3 or more straight after it ('030/1234567', '+43 664/1234567') or a group of
//   3 or more before it and 4 more digits after it ('0470/12.34.56', '089/12 34 56 78'); never '24/7'.
// - Every digit is dialled, in order, but for a '(0)' after '+' or '00' and the country code
//   ('+44 (0)20 7946 0958' dials +442079460958): the trunk 0 written for people at home.
// - At least 3 digits; at most 15 after '+', and 19 otherwise (room for an exit code: 00, 011, 0011).
// - Its first or last group is not like hours ('9-5', '24-7', '9.5') beside another group.
// - Then, if wanted, an extension: a run of ',' or ';', or 'ext', 'extn' or 'extension' in any case
//   (after a comma too, ', ext. 2041'; 'ext x12' too), or 'x' or '#' after a group of 3 or more
//   digits ('0199 x22', '0199 #2041', not '24x7'; 'x' after a comma too); after the word '.', 'no.',
//   'nr.' or '#', and ':' or '-', if wanted ('Ext. #: 2041', 'ext-2041'); then one group of digits
//   (',' inside it for menu choices: ',,2,1') and a '.' if wanted, and nothing after it; or all of
//   that in brackets ('(ext. 2041)'). It is sent after the dialer's pause, tel:<number>,<extension>:
//   a run of ',' as typed, ';' as ','.
// 'Will dial' shows the number as written, but for the '(0)' and a ' ', '-' or '.' before the
// extension. Anything else is not dialled, and dialProblem says in one sentence what is wrong. It
// never names a part to delete: where the field holds a number and something else, Settings offers
// that number, whole, to keep in the field's place (`keep`): a stretch of the field as written that
// is read as one number, crossing no other letter or mark, so a wrong guess is seen before it is
// used. Only there are there rules for where a number ends (an extension's digits end it; a short
// group, opening hours or 24/7 beside a note are the note's; numbers() and edges() say which), and
// none is offered where the letters may be the number's own. tests/web/dial.cjs checks all of this.

export type Problem = 'note' | 'hours' | 'slash' | 'ext' | 'two' | 'long' | 'short' | 'other';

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
      /** For 'hours': the group, as written ('9-5'). */
      group: string;
      /** What Settings offers to put in the field's place, each read as one number: for 'slash', the
       * field with its '/' made a space; otherwise the numbers in the field, as written (at most two,
       * in order), and none where its letters may be the number's own. */
      keep: string[];
      /** The letters may be the number's keypad letters ('1-800-273-TALK', '1 800 4 A CHILD'). */
      keypad: boolean;
      /** After the number kept, the field ends with digits after a word or a mark, as an extension
       * may ('ramal 2041', 'x12'). */
      extension: boolean;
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

// An extension word ('x' only after 3 digits or a comma; 'ext x' too), then '.', 'no.', 'nr.' or '#',
// and ':' or '-', as wanted; or a '#' after 3 digits.
const WORD = String.raw`(?:(?:(?<!\p{L})ext(?:ension|n)?(?: *\.? *x)?|(?<=\d{3} *(?:\( *)?|[,;] *)x)(?!\p{L}) *\.? *(?:(?:n[or]\.?|#) *)?(?:[:-] *)?|(?<=\d{3} *)# *)`;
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
  const r = one(t);
  if (r) {
    if (r.zero >= 0) own.splice(r.zero, 1);
    return { ok: true, number: r.number, pause: r.pause, ext: r.ext, shown: written(r.shown + (r.ext ? `, then extension ${r.ext}` : ''), own) };
  }
  return { ok: false, ...why(t, (a, b) => written(t.slice(a, b), own, t.slice(0, a).replace(/\D/g, '').length)) };
}

/** The field (normalised, its digits 0-9) when it is one number: what is dialled and shown; or null. */
function one(t: string) {
  // (Only number characters: no extension to look for.)
  const m = /^[\d ().\/+-]*$/.test(t) ? [t, t.trimEnd()] : t.match(FIELD);
  if (!m) return null;
  const ext = m[3] ?? m[4] ?? '';
  const p = ext ? m[1].replace(/[ .-]+$/, '') : m[1];
  const n = readNumber(p);
  if (!n || n.digits < 3 || n.digits > (n.number[0] === '+' ? 15 : 19) || hours(p)) return null;
  return { ...n, ext, pause: ext ? (m[2] || ',').replace(/;/g, ',') : '' };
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
      if (slash || open >= 0 || !fits(p, i, digits.length - (zero ? 1 : 0))) return null;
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

/**
 * Whether the '/' at i of the number p, with n digits before it, is one it can hold (once is the
 * caller's to check): 3 digits straight after it, or 4 after it and a group of 3 before it, '-' inside
 * the group ('06-30/12-34-567').
 */
function fits(p: string, i: number, n: number): boolean {
  const before = p.slice(0, i), after = p.slice(i + 1);
  return /\d$/.test(before) && n <= 6
    && (/^\d{3}/.test(after) || /(?:\d-?){3}$/.test(before) && /^\d(?:\D*\d){3}/.test(after));
}

/** The digits written, but a '(0)' after '+' or '00' (near enough for saying why). */
function count(p: string): number {
  return p.replace(/\D/g, '').length - ((/^\(? *\+|^\D*0\D*0/.test(p)) && /\d\D*\( *0 *\)/.test(p) ? 1 : 0);
}

/** The number's first or last group when it is like hours ('9-5', '24-7', '9.5') and there is another; or ''. */
function hours(p: string): string {
  const g = p.trim().split(/ +/);
  return g.length < 2 ? '' : [g[0], g[g.length - 1]].find(x => /^\d{1,2}[-.]\d{1,2}$/.test(x)) ?? '';
}

type Why = Omit<Extract<Reading, { ok: false }>, 'ok'>;

/** Why the field is not one number, and what Settings can offer in its place. */
function why(t: string, at: (a: number, b: number) => string): Why {
  // (An extension word before its digits is the number's: '\u0001'.)
  const mk = t.replace(MARKS, m => '\u0001'.repeat(m.length));
  const [problem, a, b] = kind(t, mk);
  const keypad = problem === 'note' && keys(t, mk);
  if (problem === 'slash') {
    const use = at(0, t.length).replace('/', ' ');
    return { problem, group: '', keep: one(plain(use)) ? [use] : [], keypad, extension: false };
  }
  const keep: string[] = [];
  let end = -1;
  // ('24x7', '7 x 24 x 365', '24/7/365', '24-7-365', and times with a ':', '8:30-17.00', are a note's.)
  const times = mk.replace(/(?<![,;\u0001] *)(?<![\d\/.-])(?:24|7|365)(?: *[x\u00d7\/-] *(?:24|7|365))+(?: +365)?(?![\d\/.-])/gi, x => 'x'.repeat(x.length))
    .replace(CLOCK, x => 'x'.repeat(x.length));
  for (const [x, y] of keypad || problem === 'hours' ? [] : numbers(t, times)) {
    const n = at(x, y).replace(/ +/g, ' ');
    if (keep.length < 2 && !keep.includes(n)) (keep.push(n), end = y);
  }
  return { problem, group: at(a, b), keep, keypad, extension: problem === 'note' && end >= 0 && extAfter(t.slice(end)) };
}

/** The '/' between two digits at i of the number p, when it looks like a number's: once it is held. */
const looks = (p: string, i: number) => /^\d{3}/.test(p.slice(i + 1)) || /(?:\d-?){3}$/.test(p.slice(0, i)) && /^\d(?:\D*\d){3}/.test(p.slice(i + 1));

/** Why the field is not one number, the first of these that applies; for 'hours', where its group is. */
function kind(t: string, mk: string): [Problem, number, number] {
  // A note: letters, but for an extension word before its digits ('ext no. 2041', '0199 x22').
  if (/\p{L}/u.test(mk)) return ['note', 0, 0];
  // An extension word with something after it, or a second one.
  if ([...t.matchAll(MARKS)].some(m => (LAST_MARK.lastIndex = m.index!, !LAST_MARK.test(t)))) return ['ext', 0, 0];
  // The number: all of the field but an extension at the end.
  const end = t.match(EXT_END);
  const body = end ? t.slice(0, end.index).replace(/[ .-]+$/, '') : t;
  // A '/' between two digits that the number can't hold: one inside it, after at most 6 digits
  // ('0 61 51/12 34 56', '06/20 123 4567': digits before and after it, or a 0 first), or a note's
  // ('24/7', '9/5', '988 24/7').
  const sl = [...body.matchAll(/(?<=\d)\/(?=\d)/g)].map(m => m.index!);
  if (sl.length === 1 && !/ \/|\/ /.test(t) && !fits(body, sl[0], count(body.slice(0, sl[0])))) {
    const i = sl[0], from = body.lastIndexOf(' ', i) + 1, to = body.indexOf(' ', i) < 0 ? body.length : body.indexOf(' ', i);
    if (count(body.slice(0, i)) <= 6 && (/^\(?0/.test(body.slice(from)) || /\d/.test(body.slice(0, from)) && /\d/.test(body.slice(to)))) return ['slash', 0, 0];
  }
  if (sl.some(i => !looks(body, i) && /^\/\d{1,2}(?!\d)/.test(body.slice(i)))) return ['note', 0, 0];
  // A second number: a '/' with a space beside it, a second '/' or one after more than 6 digits, a
  // '+' after a digit, '&' or '|' between digits, or a comma or semicolon (not an extension's)
  // before a number written in groups.
  if (/\d.*(?: \/|\/ )|(?: \/|\/ ).*\d|\/.*\/|\d.*\+|\d.*[&|].*\d|[,;]+ *[\d(+][\d,]*[ .()\/+-]+\(?\d/.test(t)
    || [...t.matchAll(/(?<=\d)\/(?=\d)/g)].some(m => count(t.slice(0, m.index)) > 6)) return ['two', 0, 0];
  // A comma's extension with something after it, or a second one.
  if ([...t.matchAll(COMMAS)].some(m => (LAST_COMMA.lastIndex = m.index!, !LAST_COMMA.test(t)))) return ['ext', 0, 0];
  const h = hours(body);
  if (h) {
    const a = /^\d{1,2}[-.]\d{1,2} /.test(body) ? body.indexOf(h) : body.lastIndexOf(h);
    return ['hours', a, a + h.length];
  }
  const c = count(body);
  return [c > (/^\(? *\+/.test(body) ? 15 : 19) ? 'long' : c < 3 ? 'short' : 'other', 0, 0];
}

/**
 * Letters that may be the number's own, on a keypad's keys (then no number is offered), unless
 * they come after '(', ',', ';', ':' or '/': a word of 3 letters or more joined to 3 digits or more
 * by nothing, '-', '.' or ')' ('1-800-FLOWERS', '0800LIFELINE', '1-800-(273)-talk'); words in
 * capitals with 3 letters or more, right after the digits ('1 800 4 A CHILD', '1-866-4-U-TREVOR',
 * '0800 A LIFE'); or the last words, after a toll-free start of fewer than 8 digits with no other
 * number after them ('1 800 273 Talk', '0800 Lifeline', '13 Yarn'). Letters with no case (CJK) are
 * not a keypad's.
 */
function keys(t: string, mk: string): boolean {
  const runs = [...mk.matchAll(/\p{L}+(?:[ -]+\p{L}+)*/gu)];
  return runs.some((r, k) => {
    const i = r.index!, lead = t.slice(t.lastIndexOf(' ', i - 1) + 1, i), before = t.slice(0, i).replace(/\D/g, '');
    if (/[,;:\/(]$/.test(lead) || r[0].toLowerCase() === r[0].toUpperCase()) return false;
    // (Joined: the word and those joined to it by '-', 'U-TREVOR'; not 'x Sam'.)
    if (r[0].match(/^\p{L}+(?:-+\p{L}+)*/u)![0].replace(/-/g, '').length >= 3 && /^[+\d().-]*(?:\d[.-]?|\)-?)$/.test(lead)
      && /(?:\d\D*){3}/.test(lead) && !/\([^)]*$/.test(lead)) return true;
    // (In capitals: the words first in the run, each in capitals, 'A CHILD', 'I-AM-SAFE'.)
    let caps = 0;
    if (/\d[ .)-]*$/.test(t.slice(0, i))) for (const w of r[0].split(/[ -]+/)) if (w !== w.toUpperCase() || w === w.toLowerCase() || (caps += w.length) >= 3) break;
    if (caps >= 3) return true;
    return k === runs.length - 1 && before.length < 8 && /^(?:1?8(?:00|33|44|55|66|77|88)|0[58]0\d|1[38]00|13)/.test(before)
      && !/\d{3}/.test(t.slice(i + r[0].length));
  });
}

/**
 * The numbers the field holds, as stretches [from, to) of it: each read as one number, with at
 * least 7 digits, or 3 to 6 where the rest of the field has no group of 3 or more ('988 (24/7)'). A
 * stretch is a run of number characters (and extension words): it never crosses another letter or
 * mark, nor starts with an extension's digits ('ext/2041').
 */
function numbers(t: string, mk: string): number[][] {
  // ('#' or '*' with the digits joined to it is a code's or an extension's: '*67', '2041#'.)
  const m = mk.replace(/\d*[#*]+\d*/g, x => '\u0002'.repeat(x.length));
  const out: number[][] = [];
  for (const g of m.matchAll(/[\d ().\/+,;\u0001-]+/g)) {
    const a = g.index!, b = a + g[0].length;
    // (Not the digits after an extension word that is not read as one: 'ext: 2041'.)
    if (!/(?<!\p{L})(?:ext(?:ension|n)?|(?<!\d)x)\W*$/iu.test(t.slice(0, a))) out.push(...stretches(t, m, a, b, a > 0, b < t.length));
  }
  // (Opening hours, '0900-1700', '9-5', are not a number; nor are they a group of 3 digits, nor is a
  // time, '9:30'. A number of 3 to 6 digits only where there is none of 7.)
  const rest = (a: number, b: number) => `${t.slice(0, a)} ${t.slice(b)}`.replace(TIMES, ' ').replace(/(?<!\d)\d{1,2}:\d\d(?!\d)/g, ' ');
  const found = out.filter(([a, b]) => !ONLY_TIMES.test(t.slice(a, b)) && !SHORT.test(t.slice(a, b)));
  return found.some(n => n[2] >= 7) ? found.filter(n => n[2] >= 7) : found.filter(([a, b]) => !/\d{3}/.test(rest(a, b)));
}
// (Two times: '0900-1700', '8.30-12.30', '9h-17h'; or a time and an hour: '9-17.00', '9.30-5',
// '9-1700'.)
const H = '(?:[01]?\\d|2[0-4])', T = `${H}(?:[.:h](?:[03]0|[14]5)|h)`, TT = `(?:${T}|${H}(?:[03]0|[14]5))`;
const TIMES = new RegExp(`(?<!\\d)(?:${TT} *- *(?:${TT}|${H})|${H} *- *${TT})(?!\\d)`, 'g');
const ONLY_TIMES = new RegExp(`^(?:${TIMES.source})$`);
// (A time with a ':', with the hour or time before or after it, '9-17:00', '9:00 - 17'.)
const CLOCK = new RegExp(`(?<![\\d.,;\\/\\u0001-])(?:${H}(?:\\.\\d\\d)?-)?\\d{1,2}:\\d\\d(?: *- *(?:${H}[:.](?:[03]0|[14]5)(?!\\d)|(?:(?:[01]\\d|2[0-4])(?:[03]0|[14]5)|${H})(?![\\d.\\/:-]| *\\d)))?(?!\\d)`, 'g');

// Where a stretch that is not one number is cut, in turn: a '/' between two digits that is a
// note's ('24/7', with all of its group), a second '+' (with its bracket), a dash with spaces round
// it, a '/' with a space beside it, a ',' or ';' between two numbers.
const CUTS = [/[^\s,;]*\d\/\d[^\s,;]*/g, /(?<=\d\D*)(?<!\( *)(?=\(? *\+)/g, / +- +/g, /(?<!\d)\/|\/(?!\d)/g, /[,;]+/g];

/**
 * The numbers in the stretch [a, b), each [start, end, how many digits it dials before any
 * extension]: itself, or what it is cut into. L and R: a note is beside it. (Before the first ','
 * or ';' that cuts it there is a number, and before a '/' one of 7 digits, or a note's short group:
 * '12,345' and '030 / 1234567' are not cut; 'Apt 4, 604…' is.)
 */
function stretches(t: string, m: string, a: number, b: number, L: boolean, R: boolean): number[][] {
  [a, b] = edges(t, m, a, b, L, R);
  if (a >= b) return [];
  const n = one(t.slice(a, b));
  if (n) return [[a, b, n.digits]];
  // (A number ends with its extension's digits: '416 555 0199 ext 2041 (9-5)', '… x123 365 days',
  // '…,12 / 365 days'; not where they go on in a group of 1-2 digits, '… ext 20 41', nor after a ','
  // where 7 digits or more go on, as a second number does, '…, 02 9876 5432'.)
  const e = m.slice(a, b).match(/(\u0001|[,;]+ *\u0001*)\d(?:[\d,]*\d)?( *\))?/);
  const y = e ? a + e.index! + e[0].length : b, rest = t.slice(y, b);
  if (y < b && !/^\/\d/.test(rest) && (e![2] || !/^ *\d{1,2} *$/.test(rest)
    && (e![1] === '\u0001' || (e![0] + rest).replace(/\D/g, '').length < 7 && !/^[-.]/.test(rest)))) {
    return [...stretches(t, m, a, y, L, false), ...stretches(t, m, y, b, true, R)];
  }
  // (Hours at an edge are a note, with no letters: '… 8.30-4.30', '… (9-5)', '24/7 …'; not '… 12-12',
  // which may be the number's.)
  const s = t.slice(a, b), lead = s.match(HOURS_LEAD), tail = s.match(HOURS_TAIL);
  if (lead || tail) return stretches(t, m, a + (lead ? lead[0].length : 0), b - (tail ? tail[0].length : 0), L || !!lead, R || !!tail);
  for (const [k, re] of CUTS.entries()) {
    const at = [...m.slice(a, b).matchAll(re)].filter(c => k > 0 || !looks(t.slice(a, b), c.index! + c[0].indexOf('/')));
    if (!at.length) continue;
    const out: number[][] = [];
    let x = a;
    for (const c of at) {
      // (Beside a note's '/', or a dash with spaces round it, is a note.)
      const y = a + c.index!, pre = stretches(t, m, x, y, x === a ? L : k === 0 || k === 2, k === 0 || k === 2), last = pre[pre.length - 1];
      const note = SHORT.test(t.slice(x, y).trim()) && (k === 3 || L);
      if (k > 2 && x === a && !note && (!last || k === 3 && last[2] < 7)) return [];
      out.push(...pre);
      x = y + c[0].length;
    }
    return [...out, ...stretches(t, m, x, b, x === a ? L : k === 0 || k === 2, R)];
  }
  return [];
}

// A group that may be a note's: 1-2 digits, or two runs of them ('9-5', '24/7', '8.30'), or two
// times ('0900-1700', '8.30-12.30'), in a bracket or not.
const SHORT = new RegExp(`^\\(?(?:\\d{1,2}(?:[-.\\/]\\d{1,2})?|${TIMES.source})\\)?$`);
const PAIR = /^\(?\d{1,2}\)?$/, TIME = new RegExp(`^${TT}$`);
const HOURS = `\\(\\d{1,2} *[-.\\/] *\\d{1,2}\\)|\\(?(?:\\d{1,2}\\/\\d{1,2}|${TIMES.source})\\)?`;
const HOURS_LEAD = new RegExp(`^(?:${HOURS}) +`), HOURS_TAIL = new RegExp(` +(?:${HOURS})$`);

/**
 * The stretch without what can't start or end a number (a bracket a note opens or closes is the
 * note's: '(24 hours)'), and without a group at an edge beside a note that is the note's: a short
 * one (SHORT: '24' in '24 hours', '5' in '9 to 5 416…', '9-5' in 'Mon 9-5'), one set off by a dash
 * with spaces round it ('… - 365 days'), and two runs after an extension's digits ('…, 22 9-5').
 * But not where the number is written in pairs (the group beside it 1-2 digits too, but a first 1:
 * '06 12 34 56 78 Maman', '0470 12 34 56 Maman', not '24h/24 1 (416)…'), unless it is two runs or
 * joined to the note's letters ('24h'); nor an extension's digits, a first group that starts with 0
 * ('Mum 02 9876 5432') or a first 1 ('Mum 1 416 555 0199').
 */
function edges(t: string, m: string, a: number, b: number, L: boolean, R: boolean): [number, number] {
  // (One group at each end, and one more after a dash: '9 - 5 416…'.)
  let left = L, right = R, after = true;
  for (;;) {
    const a0 = a, b0 = b;
    for (; a < b && /[ ,;.\/)-]/.test(m[a]); a++) if (m[a] === '-') left ||= L;
    for (; b > a && /[ ,;.\/(+\u0001-]/.test(m[b - 1]); b--) if (m[b - 1] === '-') right ||= R;
    // (A bracket not closed in the stretch is the note's, and all after it; one that a note opened
    // before the stretch closes is the note's, and all before it: '(9-17:00) 011…'.)
    const s = m.slice(a, b), open = s.lastIndexOf('('), close = s.indexOf(')');
    if (open >= 0 && !s.slice(open).includes(')')) (b = a + open, right = R = true);
    else if (close >= 0 && !s.slice(0, close).includes('(')) {
      if (/\d/.test(s.slice(0, close)) && !/\([^)]*$/.test(t.slice(0, a))) return [a, a];
      (a = a + close + 1, left = L = true);
    }
    const g = t.slice(a, b).split(/ +/), x = g[0], y = g[g.length - 1], set = (e: string) => e === '-' && g.length > 2;
    // (Joined: with no space between, to the note's letters or a time's ':' ('24h', '24x7', '24-hour',
    // '09:00', '17:00 416…', '24h/24 1 416…'); then a time is the note's too, '9am-1700'.)
    const note = (e: string, pairs: boolean, joined: boolean, off: boolean, first = false) => off && /^\(?\d+\)?$/.test(e)
      || joined && TIME.test(e) || SHORT.test(e) && !/^[^(]*\)|\([^)]*$/.test(e) && (/\d\D+\d/.test(e) || joined || off || !(first && e[0] === '0') && !pairs);
    const ext = /(?:[,;] *|\u0001)\d(?:[\d,]*\d)? +$/.test(m.slice(a, b - y.length));
    if (g.length > 1 && left && x !== '1' && note(x, PAIR.test(g[1]) && g[1] !== '1', /(?:\d:|\p{L}[\/-]?)$/u.test(m.slice(0, a)), set(g[1]), true)) (a += x.length, left = false);
    else if (g.length > 1 && (right || ext && after && /\d\D+\d/.test(y)) && !/\u0001 *$/.test(m.slice(a, b - y.length))
      && note(y, !ext && PAIR.test(g[g.length - 2]), /^(?:[\/-]?\p{L}|:\d)/u.test(m.slice(b)), set(g[g.length - 2]))) (b -= y.length, right = after = false);
    if (a === a0 && b === b0) return [a, b];
  }
}

/** What follows the number kept ends with digits after a word or a mark ('ramal 2041', 'x12', '内線204'; not '24x7'). */
function extAfter(rest: string): boolean {
  const m = rest.replace(/[ ).]+$/, '').match(/(\S*)([^\d\s()+,;-]) *(\d+)$/u);
  return !!m && (!/^[,;(]*\d/.test(m[1] + m[2]) || m[3].length >= 3);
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
      return "SOS can't call this yet: keep only the phone number here. Notes such as opening hours can go in the Name field."
        + (r.extension ? " If it has an extension, write ext before the extension's digits." : '')
        + (r.keypad ? ' If letters are part of the number (1-800-273-TALK), type their keypad digits instead.' : '');
    case 'hours':
      return `SOS can't call this yet: is "${r.group}" part of the number? If it's opening hours or a note, it can go in the Name field.`
        + ` If it's part of the number, write it with a space: ${r.group.replace(/[-.]/, ' ')}.`;
    case 'slash':
      return "SOS can't call this yet: write the number with a space in place of the /.";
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

/** The buttons under Settings' sentence: what each says before the number, and the number it puts in the field. */
export function dialKeep(raw: string): { verb: 'Keep only' | 'Use'; value: string }[] {
  const r = readDial(raw);
  return !r || r.ok ? [] : r.keep.map(value => ({ verb: r.problem === 'slash' ? 'Use' : 'Keep only', value }));
}
