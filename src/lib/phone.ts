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
//   dialled and an exit code at the very start, '00' or '011' before a 1-9, bare or in brackets,
//   aside: '0032 470/…', '(0049) 6221/…', '(00) 49 6221/…', '(00-351) 912/…'), and 3 or more
//   straight after it ('030/1234567', '+43 664/1234567') or a group of 3 or more before it and 4
//   more digits after it ('0470/12.34.56', '089/12 34 56 78'); never '24/7'.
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
// never names a part to delete, and nothing is put in the field's place: which digits are a note's
// can't be told from the text, so the person edits the field, and 'Will dial' shows what it then
// dials. (So a bracket with no partner is never to be closed, unless it is the number's own: closing
// a note's would dial the note.) While it is typed, dialUnfinished says when more typing may still
// make it one number ('(416', '416-555-0199 ex'), and Settings waits for a pause before saying what
// is wrong. tests/web/dial.cjs checks all of this.

export type Problem = 'bracket' | 'stray' | 'blank' | 'note' | 'hours' | 'slash' | 'ext' | 'two' | 'long' | 'short' | 'other';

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
      /** For 'hours': the group, as written ('9-5'); for 'blank', the extension's mark ('#', ',', 'ext.'); for
       * 'stray', the bracket with no partner ('(' or ')'), or '' where more than one has none. */
      group: string;
      /** The letters may be the number's keypad letters ('1-800-273-TALK', '1 800 4 A CHILD'). */
      keypad: boolean;
      /** After a number of 7 digits or more, the field ends with digits after a word or a mark, as
       * an extension may ('ramal 2041', 'x12'). */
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
// An extension's mark at the end, with no digits after it: '416-555-0199,', '416-555-0199 ext.'; or,
// as it is typed, the start of an extension word: 'e', 'ex', 'exte', 'ext n'.
const BLANK = new RegExp(String.raw`(?:[,;]+ *(?:${WORD})?|${WORD})$`, 'iu');
const TYPED = new RegExp(String.raw`(?:[,;]+ *)?(?:(?<!\p{L})e(?:x(?:t(?:e(?:n(?:s(?:i(?:on?)?)?)?)?)?)?)?|(?<!\p{L})ext(?:ension|n)?(?: *\.? *x)? *\.? *n)$`, 'iu');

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
      if (slash || open >= 0 || !fits(p, i, digits.length - (zero ? 1 : 0) - lead(p.slice(0, i)))) return null;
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
/**
 * How many digits an exit code at the very start of p takes up, for the 6 before a '/': '00' or '011'
 * before a 1-9, bare or in brackets, with the country's first digit in them or after them, ' ', '-'
 * or '.' between ('0032 470/…', '(0049) 6221/…', '(00) 49 6221/…', '(00-351) 912/…', '(011-49) 6221/…';
 * not '(011) 4567/…', a number that starts 011).
 */
const lead = (p: string) => ((/^0|^\( *0[ .-]*(?:0|1[ .-]*1)[ .-]*[1-9]|^\( *0[ .-]*0 *\)[ .-]*[1-9]/.test(p) && p.replace(/\D/g, '').match(/^(?:00|011)(?=[1-9])/)) || [''])[0].length;
/** The digits before a '/', as its 6 count them: but a '(0)' after '+' or '00', and an exit code. */
const upTo = (p: string) => count(p) - lead(p);

/** The number's first or last group when it is like hours ('9-5', '24-7', '9.5') and there is another; or ''. */
function hours(p: string): string {
  const g = p.trim().split(/ +/);
  return g.length < 2 ? '' : [g[0], g[g.length - 1]].find(x => /^\d{1,2}[-.]\d{1,2}$/.test(x)) ?? '';
}

type Why = Omit<Extract<Reading, { ok: false }>, 'ok'>;

/** Why the field is not one number, and what the sentence for it adds. */
function why(t: string, at: (a: number, b: number) => string): Why {
  // (An extension word before its digits is the number's: '\u0001'.)
  const mk = t.replace(MARKS, m => '\u0001'.repeat(m.length));
  const [kindOf, a, b] = kind(t, mk);
  if (kindOf === 'slash') return { problem: kindOf, group: '', keypad: false, extension: false };
  if (kindOf === 'stray') return stray(t);
  const { found, all } = candidates(t, mk);
  // (Marks and digits only, but a number among them: the rest is a note, '416 555 0199 (9:00)',
  // '211 (8:00-20:00)', '988 24*7'; not a mark inside the number, '416_555_0199', '*988', nor one
  // mark, the same each time, between every two groups of the number, which ends in 3 digits or
  // more: '1_800_273_8255', '+1·416·555·0199', '+44 · 20 · 7946 · 0958'; not '1737*24*7'.)
  const p = bodyOf(t), sep = /\d{3}$/.test(p) && p.match(/^\+?\d+( ?[^\d\s().,;:\/+-] ?)\d/u);
  const marked = !!sep && p.split(sep[1]).every(g => /^\+?\d+$/.test(g));
  const problem = kindOf === 'other' && (found.some(f => f.digits >= 7) || found.length && !all && !marked) ? 'note' : kindOf;
  // (Left as 'other', a field that is one number but for brackets that do not pair up, and not
  // the number's own (kind): each piece is a number of fewer than 7 digits, '416-555-(0199', '116 123)'.)
  if (problem === 'other' && brackets(t) && one(t.replace(/[()]/g, ''))) return stray(t);
  return { problem, group: at(a, b), keypad: kindOf === 'note' && keys(t, mk), extension: problem === 'note' && extEnd(mk, found) };
}

/** Brackets that do not pair up, named: the one with no partner, or '' where more than one has none. */
function stray(t: string): Why {
  const open: string[] = [], lone: string[] = [];
  for (const c of t) if (c === '(') open.push(c); else if (c === ')' && !open.pop()) lone.push(c);
  const all = [...lone, ...open];
  return { problem: 'stray', group: all.length === 1 ? all[0] : '', keypad: false, extension: false };
}

/** The '/' between two digits at i of the number p, when it looks like a number's: once it is held. */
const looks = (p: string, i: number) => /^\d{3}/.test(p.slice(i + 1)) || /(?:\d-?){3}$/.test(p.slice(0, i)) && /^\d(?:\D*\d){3}/.test(p.slice(i + 1));
// A note's '/', with the rest of its group: '24/7', '7/24', '24/24', '365/24', '9/5', '(24/7', '24/7,'.
const NOTE_SLASH = /^\(?(?:(?:24|7|365)\/(?:24|7|365)|\d\/\d)\)?[,;.]?$/;

/** The number: all of the field but an extension at the end. */
function bodyOf(t: string): string {
  const end = t.match(EXT_END);
  return end ? t.slice(0, end.index).replace(/[ .-]+$/, '') : t;
}

/** How many '(' are still open at the field's end; -1 when a ')' comes with none open. */
function brackets(t: string): number {
  let open = 0;
  for (const c of t) if ((open += c === '(' ? 1 : c === ')' ? -1 : 0) < 0) break;
  return open;
}

/** One number, and after it an extension's mark (BLANK) or the start of one (TYPED), and no digits after that: the mark, or null. */
function blank(t: string, mark: RegExp): RegExpMatchArray | null {
  const m = t.match(mark), n = m && one(t.slice(0, m.index).replace(/[ .-]+$/, ''));
  return n && !n.ext ? m : null;
}

// An extension's word just after a '(' at lastIndex, its digits after it: '(ext 2041', '(x2041'.
const OPENS = new RegExp(String.raw` *${WORD}\d`, 'iuy');

/**
 * The bracket with no partner (the first) is the number's own: a '(' with nothing before it, or only
 * a country or exit code ('+1 (416 555 0199', '+44 (0 20…', '0049 (6221…', '8 (495…'), with nothing
 * after it, or opening an extension ('(ext 2041'); a ')' after only the first group ('416)
 * 555-0199'), after a pair ('+1 (416) 555-0199)') or closing an extension ('ext. 2041)'). Not a
 * note's, whose digits closing it would dial ('416-555-0199 (0900-1700', '988 (24', '9.00-17.00)').
 */
function ownBracket(t: string): boolean {
  const open: number[] = [];
  let at = -1;
  for (let i = 0; i < t.length && at < 0; i++) {
    if (t[i] === '(') open.push(i);
    else if (t[i] === ')' && open.pop() === undefined) at = i;
  }
  if (at < 0) at = open[0];
  const before = t.slice(0, at).trim();
  if (t[at] === ')') return /^\+? *\d+$|^\+ *\d{1,3} +\d+$/.test(before) || before.includes('(') || EXT_END.test(before);
  OPENS.lastIndex = at + 1;
  return /^(?:\d?|\+ *\d{0,3}|(?:00|011)[ .-]*\d{1,3})$/.test(before) || !t.slice(at + 1).trim() || OPENS.test(t);
}

// Opening hours: from one time to another, on the quarter hour, '9.00-17.00', '0900-1700', '8.30-16.30)';
// not a number's groups, '555-0199', '0800-1111', '0800-0113', '2234-1050'.
const TIME = String.raw`(?:(?:[01]\d|2[0-4])|(?:[01]?\d|2[0-4])\.)(?:00|15|30|45)`;
const TIMES = new RegExp(String.raw`^${TIME}-${TIME}\)?$`);

/** Why the field is not one number, the first of these that applies; for 'hours', where its group is. */
function kind(t: string, mk: string): [Problem, number, number] {
  // Brackets that do not pair up, the field one number without them and the bracket the number's:
  // '(416 555-0199', '416) 555-0199'.
  // (A space the bracket leaves at an end goes: '( +44 20 7946 0958', '416-555-0199 ext. 2041 )'.)
  if (brackets(t) && one(t.replace(/[()]/g, '').trim()) && ownBracket(t)) return ['bracket', 0, 0];
  // One ')' last and no '(', after one number, but not the number's own: '416-555-0199)', '06221 12345)',
  // '0800-1111)'; not after opening hours, a note's ('9.00-17.00)', '416-555-0199 0900-1700)').
  if (/^[^()]*\)$/.test(t) && one(t.slice(0, -1).trimEnd()) && !t.split(' ').some(g => TIMES.test(g))) return ['stray', 0, 0];
  // An extension's mark with no digits after it, after one number: '416-555-0199,', '416-555-0199 x';
  // the mark is its group.
  const end = blank(t, BLANK);
  if (end) return ['blank', end.index!, t.length];
  // A note: letters, but for an extension word before its digits ('ext no. 2041', '0199 x22').
  if (/\p{L}/u.test(mk)) return ['note', 0, 0];
  // An extension word with something after it, or a second one.
  if ([...t.matchAll(MARKS)].some(m => (LAST_MARK.lastIndex = m.index!, !LAST_MARK.test(t)))) return ['ext', 0, 0];
  const body = bodyOf(t);
  // A '/' between two digits that the number can't hold: one inside it, after at most 6 digits
  // ('0 61 51/12 34 56', '06/20 123 4567': digits before and after it, or a 0 first), but not a
  // note's ('24/7', '9/5', '988 24/7 116 123').
  const sl = [...body.matchAll(/(?<=\d)\/(?=\d)/g)].map(m => m.index!);
  if (sl.length === 1 && !/ \/|\/ /.test(t) && !fits(body, sl[0], upTo(body.slice(0, sl[0])))) {
    const i = sl[0], from = body.lastIndexOf(' ', i) + 1, to = body.indexOf(' ', i) < 0 ? body.length : body.indexOf(' ', i);
    if (upTo(body.slice(0, i)) <= 6 && !NOTE_SLASH.test(body.slice(from, to))
      && (/^\(?0/.test(body.slice(from)) || /\d/.test(body.slice(0, from)) && /\d/.test(body.slice(to)))) return ['slash', 0, 0];
  }
  if (sl.some(i => !looks(body, i) && /^\/\d{1,2}(?!\d)/.test(body.slice(i)))) return ['note', 0, 0];
  // A second number: a '/' with a space beside it, a second '/' or one after more than 6 digits, a
  // '+' after a digit, '&' or '|' between digits, or a comma or semicolon (not an extension's)
  // before a number written in groups.
  if (/\d.*(?: \/|\/ )|(?: \/|\/ ).*\d|\/.*\/|\d.*\+|\d.*[&|].*\d|[,;]+ *[\d(+][\d,]*[ .()\/+-]+\(?\d/.test(t)
    || [...t.matchAll(/(?<=\d)\/(?=\d)/g)].some(m => upTo(t.slice(0, m.index)) > 6)) return ['two', 0, 0];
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

// On a keypad's keys: 'Talk' is 8255.
const KEYPAD = '22233344455566677778889999';
const pad = (w: string) => w.toUpperCase().replace(/[^A-Z]/g, '').replace(/[A-Z]/g, c => KEYPAD[c.charCodeAt(0) - 65]);

/**
 * Letters that may be the number's own, on a keypad's keys (then the sentence says to type their
 * digits), unless a digit and '(', ',', ';', ':' or '/' come just before them ('416-555-0199(cell)',
 * '0412345678,mobile'): a word of 3 letters or more joined to 3 digits or more by nothing, '-', '.'
 * or ')' ('1-800-FLOWERS', '0800LIFELINE', '1-800-(273)-talk'); words in capitals with 3 letters or
 * more, right after the digits ('1 800 4 A CHILD', '1-866-4-U-TREVOR', '0800 A LIFE'); or the last
 * words, after a toll-free start of fewer than 8 digits with no other number after them but their
 * own keypad digits ('1 800 273 Talk (8255)', '0800 Lifeline', '1 800 273 Talk (Lifeline)', '0800
 * (LIFELINE)', '13 Yarn'; not a whole 13 number, '13 11 14 Lifeline'). Letters with no case (CJK)
 * are not a keypad's.
 */
function keys(t: string, mk: string): boolean {
  const runs = [...mk.matchAll(/\p{L}+(?:[ -]+\p{L}+)*/gu)];
  return runs.some((r, k) => {
    const i = r.index!, lead = t.slice(t.lastIndexOf(' ', i - 1) + 1, i), before = t.slice(0, i).replace(/\D/g, '');
    if (/\d[,;:\/(]$/.test(lead) || r[0].toLowerCase() === r[0].toUpperCase()) return false;
    // (Joined: the word and those joined to it by '-', 'U-TREVOR'; not 'x Sam'.)
    if (r[0].match(/^\p{L}+(?:-+\p{L}+)*/u)![0].replace(/-/g, '').length >= 3 && /^[+\d().-]*(?:\d[.-]?|\)-?)$/.test(lead)
      && /(?:\d\D*){3}/.test(lead) && !/\([^)]*$/.test(lead)) return true;
    // (In capitals: the words first in the run, each in capitals, 'A CHILD', 'I-AM-SAFE'.)
    let caps = 0;
    if (/\d[ .)-]*$/.test(t.slice(0, i))) for (const w of r[0].split(/[ -]+/)) if (w !== w.toUpperCase() || w === w.toLowerCase() || (caps += w.length) >= 3) break;
    if (caps >= 3) return true;
    // (After the words, their own keypad digits are theirs: 'Talk (8255)'.)
    const after = t.slice(i + r[0].length), own = after.match(/^[ .-]*\(?[ .-]*(\d+)[ .-]*\)?/);
    return k === runs.length - 1 && before.length < 8 && !(before.length === 6 && /^13(?!00)/.test(before))
      && /^(?:1?8(?:00|33|44|55|66|77|88)|0[58]0\d|1[38]00|13)/.test(before) && !/\d{3}/.test(own && own[1] === pad(r[0]) ? after.slice(own[0].length) : after);
  });
}

type Found = { a: number; b: number; digits: number };

/**
 * The runs of number characters, [from, to): digits, ' ', '-', '.', '(', ')', '+', '/', ',', ';'
 * and extension words before their digits; anything else ends one, and so does a bracket with no
 * partner in it ('13 11 14 (9:00)' has '13 11 14'). Each without what can't start or end a number:
 * ' ', '-', '.', ',', ';', '/', an extension word with nothing before it, a '+' that is not first.
 */
function runs(mk: string): number[][] {
  const out: number[][] = [];
  for (const r of mk.matchAll(/[\d ().\/+,;\u0001-]+/g)) {
    const cut: number[] = [], open: number[] = [];
    for (let i = 0; i < r[0].length; i++) {
      if (r[0][i] === '(') open.push(i);
      else if (r[0][i] === ')') {
        if (open.length) open.pop();
        else cut.push(i);
      }
    }
    let x = r.index!;
    for (const c of [...cut, ...open].sort((p, q) => p - q).map(c => r.index! + c).concat(r.index! + r[0].length)) {
      const piece = trim(mk, x, c);
      if (piece[0] < piece[1]) out.push(piece);
      x = c + 1;
    }
  }
  return out;
}
function trim(mk: string, a: number, b: number): number[] {
  while (a < b && /[ ,;.\/\u0001-]/.test(mk[a])) a++;
  while (b > a && /[ ,;.\/+-]/.test(mk[b - 1])) b--;
  return [a, b];
}

/**
 * The numbers among the field, for its sentence: each run that reads as one number (with its
 * extension, if it has one), or else the parts it splits into at a '/' with a space beside it, a ','
 * or ';' before a space or a dash with spaces round it, each read as one (else that run gives none).
 * `all`: every digit of the field is in one of them.
 */
function candidates(t: string, mk: string): { found: Found[]; all: boolean } {
  const found: Found[] = [];
  let all = true;
  for (const [a, b] of runs(mk)) {
    const parts = [[a, b]];
    if (!one(t.slice(a, b))) {
      parts.length = 0;
      let x = a;
      for (const c of mk.slice(a, b).matchAll(/ +\/ *| *\/ +|[,;]+ +| +- +/g)) (parts.push(trim(mk, x, a + c.index!)), x = a + c.index! + c[0].length);
      parts.push(trim(mk, x, b));
    }
    const read = parts.map(([x, y]) => ({ a: x, b: y, n: one(t.slice(x, y)) }));
    if (read.every(p => p.n)) found.push(...read.map(p => ({ a: p.a, b: p.b, digits: p.n!.digits })));
    else if (/\d/.test(t.slice(a, b))) all = false;
  }
  return { found, all };
}

/**
 * The field ends with digits after a word or a mark ('ramal 2041', 'x12', '内線204'; not '24x7', nor
 * an extension word that is read as one, nor the word's own keypad digits, 'Talk 8255'), after a
 * number of 7 digits or more.
 */
function extEnd(mk: string, found: Found[]): boolean {
  const m = mk.replace(/[ ).]+$/, '').match(/(\S*)([^\d\s()+,;\u0001-]) *(\d+)$/u);
  return !!m && (!/^[,;(]*\d/.test(m[1] + m[2]) || m[3].length >= 3) && pad(m[1] + m[2]) !== m[3]
    && found.some(f => f.b <= m.index! + m[1].length && f.digits >= 7);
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
    case 'bracket':
      return "SOS can't call this yet: a bracket is missing or extra. Check the ( and ) in the number.";
    case 'stray':
      // (Never 'add the other one': that would invite closing a note's bracket, which dials the note.)
      return `SOS can't call this yet: ${r.group ? `the ${r.group} has no ${r.group === '(' ? ')' : '('} to go with it` : "its brackets don't pair up"}.`
        + ' Check the number, and put any note, such as opening hours, in the Name field.';
    case 'blank': {
      // (Named as it is written, and the example with it: the phone keypad has ',' and '#'.)
      const [mark, like] = /ext/i.test(r.group) ? ['the ext', '416-555-0199 ext 2041'] : /x/i.test(r.group) ? ['the x', '416-555-0199 x2041']
        : r.group.includes('#') ? ['the #', '416-555-0199 #2041'] : /;$/.test(r.group) ? ['the semicolon', '416-555-0199;2041'] : ['the comma', '416-555-0199,2041'];
      return `SOS can't call this yet: nothing comes after ${mark} at the end. If there is an extension, put its digits after ${mark}, like ${like}. If not, take ${mark} out.`;
    }
    case 'note':
      return "SOS can't call this yet: keep only the phone number here. Notes such as opening hours can go in the Name field."
        + (r.extension ? " If it has an extension, put a comma before the extension's digits, like 416-555-0199,2041." : '')
        + (r.keypad ? ' If letters are part of the number (1-800-273-TALK), type their keypad digits instead.' : '');
    case 'hours':
      return `SOS can't call this yet: is "${r.group}" part of the number? If it's opening hours or a note, it can go in the Name field.`
        + ` If it's part of the number, write it with a space: ${r.group.replace(/[-.]/, ' ')}.`;
    case 'slash':
      return "SOS can't call this yet: write the number with a space in place of the /.";
    case 'ext':
      return "SOS can't call this yet: put the extension last, with nothing after it, like 416-555-0199,2041.";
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

/**
 * The field is not one number yet, but more typing may make it one (Settings waits for a pause in the
 * typing before it says what is wrong): fewer than 3 digits; a '(' still open ('(416'); a few more
 * digits would make it one ('030/', '416-555-0199,', '416-555-0199 ext', '03ー'); or an extension word
 * is being typed after one ('416-555-0199 ex', '416-555-0199 ext n').
 */
export function dialUnfinished(raw: string): boolean {
  const r = readDial(raw);
  if (!r || r.ok) return false;
  const t = plain(normalise(raw));
  return r.problem === 'short' || brackets(t) > 0 || !!readDial(raw + '0000')?.ok || !!blank(t, TYPED);
}
