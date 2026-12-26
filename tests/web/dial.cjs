const esbuild = require('esbuild');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
// The trusted contact's number (src/lib/phone.ts) is dialled exactly as it is written, or not at all.
//
// The contract, from round 9 with rounds 10 to 14's changes (the parser that read a number out of
// free text is gone): after NFKC, with format characters taken out, every space ' ' and every dash
// '-' ('ー' between two digits too), trimmed, and the digits of every script read as 0-9, the field
// is one number when it is an optional '+' at the very start ('(+44) 20…' too), then digits, with
// ' ', '-', '.', '(' and ')' between or around them (brackets matched, not nested, holding only
// digits and those; one '/' between two digits, after at most 6 digits (a '(0)' not dialled and an
// exit code at the very start, '00' or '011' before a 1-9, bare or in a bracket with the country
// code's first digit or closed before it (' ', '-' or '.' in or after it), aside: '0032 470/12.34.56',
// '(0049) 6221/12345', '(00) 49 6221/12345', '(00-351) 912/345 678'), and before 3 or more, or
// after a group of 3 or more ('-' inside it too) and before 4 or more: '0470/12.34.56'), 3 to 15
// digits after '+' or 3 to 19 otherwise, its first or last group not like hours ('9-5', '24-7',
// '9.5') beside another group, and then, if wanted, an extension: a run of ',' or ';' or 'ext',
// 'extn' or 'extension' (after a comma too; 'ext x' too), or 'x' or '#' after a group of 3 or more
// digits ('x' after a comma too); after the word '.', 'no.', 'nr.' or '#', and ':' or '-', if
// wanted; one group of digits (',' allowed inside it) and a '.', and nothing after it; or all of it
// in brackets. Every digit is dialled, in order, but a '(0)' after '+' or '00' and the country code.
// The extension is sent after a pause: tel:<number>,<extension>, a run of ',' as typed, ';' as ','.
// 'Will dial' shows the number as written but the '(0)' and a ' ', '-' or '.' before the extension.
//
// Anything else is not dialled, and Settings says in one sentence what is wrong, never naming a part
// to delete, and offers nothing in the field's place (round 13: no 'Keep only …' or 'Use …'; the
// person edits the field, and 'Will dial' shows the result). Where the sentence would be 'use only
// digits…', it is the note's when a number is among the marks and digits (a run of number
// characters, digits, ' ', '-', '.', '(', ')', '+', '/', ',', ';' and extension words before their
// digits, a bracket with no partner ending one, that reads as one number, or splits into parts that
// each do at a spaced '/', a ',' or ';' before a space or a spaced dash) and it has 7 digits or more
// or a digit of the field is in no such number ('211 (8:00-20:00)', '988 24*7'; not '416_555_0199'
// or '*988'). The keypad sentence is added where the letters may be the number's own, in or right
// before a bracket too ('1 800 273 Talk (Lifeline)', '0800 (LIFELINE)'), but not after a digit and
// a mark ('416-555-0199(cell)').
// Round 14: brackets that do not pair up, in a field that is one number without them, say a bracket
// is missing or extra ('(416 555-0199', '+1 (416) 555-0199)'); an extension's mark with no digits
// after it, after one number, says the extension has none ('416-555-0199,', '416-555-0199 ext.',
// '416 555 0199 #'); and where one mark, the same each time, is all that is between every two groups
// of one number ending in 3 digits or more ('1_800_273_8255', '+1·416·555·0199'), it is 'use only
// digits…', not the note's. While the field is typed in, Settings holds the sentence for a value more
// typing may still make one number (dialUnfinished: fewer than 3 digits, '(' open, a '/' or an
// extension's mark waiting for its digits, the start of an extension word) until a pause or blur.
// Round 15: the bracket's sentence only where the bracket with no partner is the number's own (a '('
// at the start or after a country or exit code alone, last, or opening an extension; a ')' after the
// first group alone, after a pair, or closing an extension); a note of digits in a bracket left open
// or closing one never opened ('416-555-0199 (0900-1700', '988 (24', '9.00-17.00)') has the sentence
// it had before round 14 (closing it would dial the note with the number). The mark with nothing after
// it is named as written, whatever is before it ('416-555-0199 2041#': 'nothing comes after the # at
// the end … like 416-555-0199 #2041'). And the extension advice names a mark the phone keypad has: 'put
// a comma before the extension's digits, like 416-555-0199,2041'; 'ext' only where it is in the field.
// Round 16: brackets that do not pair up get a sentence that names the bracket with no partner ('the (
// has no ) to go with it', 'the ) has no ( …', or where more than one has none or both kinds do, 'its
// brackets don't pair up'), never asking for the other one (closing a note's would dial the note): where
// the sentence was 'use only digits…' but the field is one number without its brackets ('416-555-(0199',
// '116 123)', '911 988)'), and where one ')' ends the field, with no '(', after one number that is not
// opening hours ('416-555-0199)', '06221 12345)'; not '9.00-17.00)' or '416-555-0199 0900-1700)', the
// note's). Every other input keeps its sentence, the bracket's for the number's own bracket too.
// Round 17: opening hours are times on the quarter hour ('0900-1700', '8.30-16.30'), so a ')' after a
// number's dashed groups that only look like times ('0800-1111)', '+55 21 2234-1050)') names the
// bracket too; and a space the brackets leave at an end does not stop the field being one number
// without them ('416-555-0199 ext. 2041 )', '( +44 20 7946 0958': the bracket's sentence).
//
// Checked here:
// 1. A table of inputs that are one number: their exact tel: link and what 'Will dial' shows
//    (extensions in every form, '(0)', '/', full-width digits and other scripts' digits, every kind
//    of space and dash, soft hyphens and zero-width characters), and the digit limits.
// 2. The sentence Settings shows for each kind of input that is not one number, with every input in
//    the round-11 to round-17 reports (r11-01, r12-01, r13-01, r14-03, r15-04, r16-01, r17-04) and every
//    example in the round-12 to round-17 notes; that phone.ts has nothing to offer in the field's place; and which
//    values Settings holds its sentence for while they are typed.
// 3. Every way of writing a mobile and a landline in 31 countries, and the helplines, that the old
//    generator wrote (from abroad after '+', '00', '011', '0011', '010' or '001', at home with every
//    separator, the area code in brackets or not, the trunk 0 kept in every way), alone and with an
//    extension in each form, dials '+' (where written) and exactly the digits written; the only
//    digit taken out is the 0 of a '(0)' after '+' or '00'. The few that are refused (a group like
//    hours, an 'x' after fewer than 3 digits, a '/' the number can't hold) say so. So does each with
//    a '/' inside it, the exit code and country code in brackets too ('(0049) 6221/12345').
// 4. Every other input is one of two things: not dialled at all, or, when it is made only of number
//    characters, dialled with exactly the digits written, in order (never some of them, never
//    reordered, nothing added). Over every input of the old corpus, all of the old generator's
//    (each number with every note after it, every note before it and a second number), every note
//    the old property test built (opening hours from their parts, counts, 24/7 in every form, names
//    and words, extension phrases, second numbers, before and after the number, with every joiner,
//    sampled over every shape of number), toll-free starts with keypad words and a note after them,
//    and every input in the round-8 to round-16 issue files. On each, phone.ts also agrees with the
//    contract written here by hand, apart from it: whether it dials, what it dials, what 'Will dial'
//    shows, which sentence Settings shows, whether it says how to write an extension and whether the
//    letters may be keypad letters.
// The inputs are shared among threads, one for each processor up to 4 (about 2 minutes on 4).
// PHONE_TS=<file> checks another copy of phone.ts; DUMP=<file> writes every failure to a file.
const ROOT = path.join(__dirname, '..', '..');
const SRC = process.env.PHONE_TS || path.join(ROOT, 'src/lib/phone.ts');
const started = Date.now();
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' \u2014 ' + detail : ''}`);

function loadPhone() {
  const { code } = esbuild.transformSync(fs.readFileSync(SRC, 'utf8'), { loader: 'ts', format: 'cjs' });
  const m = { exports: {} };
  new Function('module', 'exports', code)(m, m.exports);
  return m.exports;
}
const phone = loadPhone();

// ── The contract, written here from its description, apart from phone.ts
const norm = raw => /^[ -~]*$/.test(raw) ? raw.trim() : raw.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/[\s\u0085]/gu, ' ').replace(/[\p{Pd}\u2212]/gu, '-')
  .replace(/(\p{Nd})\u30fc(?=\p{Nd})/gu, '$1-').trim();
// Every decimal digit of another script and its value: they come in runs of ten from 0.
const DIGIT = new Map();
for (let c = 0x80, zero = -1; c <= 0x1ffff; c++) {
  if (!/\p{Nd}/u.test(String.fromCodePoint(c))) zero = -1;
  else DIGIT.set(String.fromCodePoint(c), String((c - (zero < 0 ? (zero = c) : zero)) % 10));
}
const ascii = t => (/[^\x00-\x7f]/.test(t) ? [...t].map(c => DIGIT.get(c) ?? c).join('') : t);
const AFTER_WORD = ' *\\.? *(?:(?:no\\.?|nr\\.?|#) *)?(?:[:-] *)?';
// The extension words: 'ext', 'extn' or 'extension' (an 'x' after it is part of it: 'ext x12'), or 'x'.
const WORDS_EXT = '(ext(?:ension|n)?(?: *\\.? *x)?|x)';
const EXT_DIGITS = '(\\d[\\d,]*\\d|\\d)\\.?';
const COMMA_EXT = new RegExp(`^([,;]+) *(?:${WORDS_EXT}(?!\\p{L})${AFTER_WORD})?${EXT_DIGITS}$`, 'iu');
const WORD_EXT = new RegExp(`^(\\( *)?${WORDS_EXT}(?!\\p{L})${AFTER_WORD}${EXT_DIGITS}( *\\))?$`, 'iu');
// A '#' after a group of 3 or more digits, then the digits, to the end: '416-555-0199 #2041'.
const HASH_EXT = new RegExp(`^# *${EXT_DIGITS}$`);
// An 'x' marks an extension after a group of 3 or more digits (or a comma).
const X_BEFORE = /(?:\d{3} *(?:\( *)?|[,;] *)$/;
// The extension that is all of `t` from i to its end: { pause, ext } or null.
function extensionAt(t, i) {
  const rest = t.slice(i);
  let m = rest.match(COMMA_EXT);
  if (m) return { pause: m[1], ext: m[3] };
  m = rest.match(HASH_EXT);
  if (m) return /\d{3} *$/.test(t.slice(0, i)) ? { pause: ',', ext: m[1] } : null;
  m = rest.match(WORD_EXT);
  if (!m || !m[1] !== !m[4] || /\p{L}$/u.test(t.slice(0, i) + (m[1] || ''))) return null;
  if (m[2].toLowerCase() === 'x' && !X_BEFORE.test(t.slice(0, i) + (m[1] || ''))) return null;
  return { pause: ',', ext: m[3] };
}
// The number: '+' or '(+…)' first, then digits, formatting, brackets of digits and formatting, '/' between two digits.
const NUMBER = /^(?:\+|\( *\+[ .-]*\d[\d .-]*\))?(?:[\d .-]|\([ .-]*\d[\d .-]*\)|(?<=\d)\/(?=\d))*$/;
// Its '/': once at most, after at most 6 digits (the '(0)' that is not dialled aside), and either
// 3 digits straight after it, or after a group of 3 or more (digits since the last space, '.' or
// bracket, single '-' between them: '06-30/12-34-567') and before 4 or more.
const slashFits = (num, i) => {
  const before = num.slice(0, i), after = num.slice(i + 1);
  const group = (before.match(/\d(?:-?\d)*$/) || [''])[0].replace(/-/g, '');
  return beforeSlash(before) <= 6 && (/^\d{3}/.test(after) || group.length >= 3 && after.replace(/\D/g, '').length >= 4);
};
// The digits before a '/', as its 6 count them: not a '(0)' that is not dialled, nor an exit code
// at the very start ('00' or '011' before a 1-9: '0032 470/12.34.56' counts 5), bare or in a bracket
// with the country code's first digit, or with the bracket closed before it, ' ', '-' or '.' between
// ('(0049) 6221/12345' counts 4, '(00 32) 470/…' 3, '(00) 49 6221/…' 6, '(00-351) 912/…' 6,
// '(011-1) 416/…' 4; not the 011 that starts a number, '(011) 4567/…').
const exitCode = num => {
  if (num[0] !== '0' && !/^\( *0[ .-]*(?:0|1[ .-]*1)[ .-]*[1-9]/.test(num) && !/^\( *0[ .-]*0 *\)[ .-]*[1-9]/.test(num)) return 0;
  const d = num.replace(/\D/g, '');
  return /^00[1-9]/.test(d) ? 2 : /^011[1-9]/.test(d) ? 3 : 0;
};
const beforeSlash = before => before.replace(/\D/g, '').length - (trunkZero(before) >= 0 ? 1 : 0) - exitCode(before);
const slashOk = num => {
  const at = [...num].flatMap((c, i) => (c === '/' ? [i] : []));
  return at.length === 0 || (at.length === 1 && slashFits(num, at[0]));
};
// A first or last group like hours, beside another group.
const HOURS_GROUP = /^\d{1,2}[-.]\d{1,2}$/;
const hoursIn = num => {
  const g = num.split(' ').filter(Boolean);
  return g.length < 2 ? '' : HOURS_GROUP.test(g[0]) ? g[0] : HOURS_GROUP.test(g[g.length - 1]) ? g[g.length - 1] : '';
};
const MESSAGES = {
  two: 'This looks like two numbers. Keep one number here.',
  long: 'This is longer than one phone number. Keep one number here.',
  short: 'A phone number needs at least 3 digits.',
  ext: "SOS can't call this yet: put the extension last, with nothing after it, like 416-555-0199,2041.",
  other: "SOS can't call this yet: use only digits, spaces, dashes and brackets, with + at the start.",
};
MESSAGES.slash = "SOS can't call this yet: write the number with a space in place of the /.";
MESSAGES.bracket = "SOS can't call this yet: a bracket is missing or extra. Check the ( and ) in the number.";
// Round 16: brackets that do not pair up, not the number's own: the one with no partner named.
const strayMessage = which => `SOS can't call this yet: ${which === 'both' ? "its brackets don't pair up" : `the ${which} has no ${which === '(' ? ')' : '('} to go with it`}. Check the number, and put any note, such as opening hours, in the Name field.`;
// Which bracket has no partner: '(' or ')', or 'both' where more than one has none (of either kind or
// both); '' where they pair up.
function strayName(t) {
  let open = 0, lone = 0;
  for (const c of t) {
    if (c === '(') open++;
    else if (c === ')') { if (open) open--; else lone++; }
  }
  return open + lone > 1 ? 'both' : open ? '(' : lone ? ')' : '';
}
// Opening hours: a group that is from one time to another ('0900-1700', '9.00-17.00', '8.30-16.30'), each
// time 4 digits (hours 00-24) or hours, '.' and 2 digits, its minutes on the quarter hour (00, 15, 30,
// 45; round 17: '0800-1111', '2234-1050' and '1012-0456' are a number's groups); a ')' after it too.
const TIME_RANGE = /^((?:[01]\d|2[0-4])(?:00|15|30|45)|(?:[01]?\d|2[0-4])\.(?:00|15|30|45))-((?:[01]\d|2[0-4])(?:00|15|30|45)|(?:[01]?\d|2[0-4])\.(?:00|15|30|45))\)?$/;
// Round 15: an extension's mark with nothing after it, named as written, with an example the phone keypad can type.
const BLANK_NAMES = { '#': ['the #', '416-555-0199 #2041'], comma: ['the comma', '416-555-0199,2041'], semicolon: ['the semicolon', '416-555-0199;2041'],
  x: ['the x', '416-555-0199 x2041'], ext: ['the ext', '416-555-0199 ext 2041'] };
const blankMessage = which => { const [mark, like] = BLANK_NAMES[which]; return `SOS can't call this yet: nothing comes after ${mark} at the end. If there is an extension, put its digits after ${mark}, like ${like}. If not, take ${mark} out.`; };
// A note: one sentence, then, where it applies, how to write an extension and how to type keypad letters.
const noteMessage = (ext = false, keypad = false) => "SOS can't call this yet: keep only the phone number here. Notes such as opening hours can go in the Name field."
  + (ext ? " If it has an extension, put a comma before the extension's digits, like 416-555-0199,2041." : '')
  + (keypad ? ' If letters are part of the number (1-800-273-TALK), type their keypad digits instead.' : '');
const hoursMessage = g => `SOS can't call this yet: is "${g}" part of the number? If it's opening hours or a note, it can go in the Name field. If it's part of the number, write it with a space: ${g.replace(/[-.]/, ' ')}.`;
// The '(0)' that is not dialled: the first bracket holding only a 0, after '+' and a digit, or
// after '00' and a digit more. Its place in the number's digits, or -1.
function trunkZero(num) {
  const plus = /^\(? *\+/.test(num);
  if (!plus && !/^[^\d]*0[^\d]*0/.test(num)) return -1;
  for (const m of num.matchAll(/\([ .-]*0[ .-]*\)/g)) {
    const before = num.slice(0, m.index).replace(/\D/g, '').length;
    if (plus ? before >= 1 : before >= 3) return before;
  }
  return -1;
}
// What the contract says of the field: { ok, number, pause, ext, num, zero } or { ok: false, problem }, or null when empty.
function byHand(raw) {
  const t = ascii(norm(raw));
  if (!t) return null;
  // The number is the number characters at the start; the extension, if any, starts where they
  // stop, or at a bracket just before that.
  const k = t.search(/[^\d ().\/+-]/);
  let num = t, e = null;
  if (k >= 0) {
    num = null;
    const b = t.slice(0, k).search(/\( *$/);
    for (const i of b >= 0 ? [b, k] : [k]) {
      if ((e = extensionAt(t, i))) {
        num = t.slice(0, i).replace(/[ .-]+$/, '');
        break;
      }
    }
  }
  if (num !== null && NUMBER.test(num) && slashOk(num) && !hoursIn(num)) {
    const zero = trunkZero(num);
    let digits = num.replace(/\D/g, '');
    if (zero >= 0) digits = digits.slice(0, zero) + digits.slice(zero + 1);
    const plus = /^\(? *\+/.test(num);
    if (digits.length >= 3 && digits.length <= (plus ? 15 : 19)) {
      return { ok: true, number: (plus ? '+' : '') + digits, pause: e ? e.pause.replace(/;/g, ',') : '', ext: e ? e.ext : '', num, zero };
    }
  }
  return { ok: false, problem: problemByHand(t) };
}
// Extension words before their digits ('x' only after 3 digits or a comma), and a '#' after 3 digits.
const MARK = new RegExp(`(?:(?<!\\p{L})${WORDS_EXT}(?!\\p{L})${AFTER_WORD}|(#) *)(?=\\d)`, 'giu');
const marks = t => [...t.matchAll(MARK)].filter(m => (m[2] ? /\d{3} *$/ : m[1].toLowerCase() === 'x' ? X_BEFORE : /^/).test(t.slice(0, m.index)));
const LAST_WORD = new RegExp(`^(?:${WORDS_EXT}${AFTER_WORD}|# *)${EXT_DIGITS}(?: *\\))?$`, 'iu');
const LAST_COMMA = new RegExp(`^[,;]+ *(?:${WORDS_EXT}(?!\\p{L})${AFTER_WORD})?${EXT_DIGITS}$`, 'iu');
const COMMA_AHEAD = new RegExp(`^[,;]+ *(?:${WORDS_EXT}(?!\\p{L})${AFTER_WORD})?\\d`, 'iu');
// The first that applies: brackets that do not pair up where the field is one number without them
// ('(416 555-0199', '416) 555-0199'), an extension's mark with no digits after it after one number
// ('416-555-0199,', '416-555-0199 ext.'), a note (letters but an extension word before its digits), an extension
// word that can't be read, a '/' the number can't hold (inside it, after at most 6 digits: digits
// before and after its group, or a 0 first: '0 61 51/12 34 56', '06/20 123 4567'; not a group like
// 24/7), a note's '/' (1-2 digits after it: '24/7'), two numbers, a comma's extension that can't be
// read, hours, too long, too short, anything else. (Anything else with a number among it is a note:
// that is for settingsByHand below to say.)
function problemByHand(t) {
  // (Round 14: brackets that do not pair up, where the field is one number without them; an
  // extension's mark at the end with no digits after it, after one number with no extension.)
  let depth = 0;
  for (const c of t) {
    if (c === '(') depth++;
    else if (c === ')' && --depth < 0) break;
  }
  if (depth !== 0) {
    // (One number with its brackets out, and the space they leave at either end (round 17): '( +44 20
    // 7946 0958', '416-555-0199 ext. 2041 )', '… ext 12 ('.)
    const without = byHand(t.replace(/[()]/g, ''));
    if (without && without.ok && ownBracketByHand(t)) return 'bracket';
  }
  // (Round 16: one ')' at the end, no '(', after one number (a space before the ')' too), but not after
  // opening hours.)
  if (/^[^()]*\)$/.test(t) && !t.split(' ').some(g => TIME_RANGE.test(g))) {
    const rest = byHand(t.slice(0, -1));
    if (rest && rest.ok) return 'stray';
  }
  const mark = blankMark(t);
  if (mark >= 0) {
    const before = byHand(t.slice(0, mark).replace(/[ .-]+$/, ''));
    if (before && before.ok && !before.ext) return 'blank';
  }
  const ms = marks(t);
  let bare = t;
  for (const m of ms.reverse()) bare = bare.slice(0, m.index) + bare.slice(m.index + m[0].length);
  if (/\p{L}/u.test(bare)) return 'note';
  if (marks(t).some(m => !LAST_WORD.test(t.slice(m.index)))) return 'ext';
  const body = bodyByHand(t);
  const between = [...body].flatMap((c, i) => (c === '/' && /\d/.test(body[i - 1] ?? '') && /\d/.test(body[i + 1] ?? '') ? [i] : []));
  if (between.length === 1 && !/ \/|\/ /.test(t) && !slashFits(body, between[0])) {
    const i = between[0], from = body.lastIndexOf(' ', i) + 1, to = body.indexOf(' ', i) < 0 ? body.length : body.indexOf(' ', i);
    // (Not a note's, like 24/7: '988 24/7 116 123', '999 (24/7 365)'.)
    const token = body.slice(from, to).replace(/^\(|[,;.]$/g, '').replace(/\)$/, ''), [x, y] = token.split('/');
    const noteLike = /^\d\/\d$/.test(token) || ['24', '7', '365'].includes(x) && ['24', '7', '365'].includes(y);
    if (beforeSlash(body.slice(0, i)) <= 6 && !noteLike && (/^\(?0/.test(body.slice(from)) || /\d/.test(body.slice(0, from)) && /\d/.test(body.slice(to)))) return 'slash';
  }
  if (between.some(i => !slashLooks(body, i) && /^\/\d{1,2}(?!\d)/.test(body.slice(i)))) return 'note';
  const spaced = [...t].some((c, i) => c === '/' && (t[i - 1] === ' ' || t[i + 1] === ' '));
  const first = t.search(/\d/);
  const slashes = [...t].flatMap((c, i) => (c === '/' ? [i] : []));
  if ((spaced && first >= 0) || slashes.length > 1 || slashes.some(i => /\d/.test(t[i - 1] ?? '') && /\d/.test(t[i + 1] ?? '') && beforeSlash(t.slice(0, i)) > 6)
    || (first >= 0 && t.indexOf('+', first) > 0) || /\d[^&|]*[&|].*\d/.test(t) || /[,;] *[\d(+][\d,]*[ .()\/+-]+\(?\d/.test(t)) return 'two';
  for (const m of t.matchAll(/[,;]+/g)) if (COMMA_AHEAD.test(t.slice(m.index)) && !LAST_COMMA.test(t.slice(m.index))) return 'ext';
  if (hoursIn(body)) return 'hours';
  const plus = /^\(? *\+/.test(body);
  const count = body.replace(/\D/g, '').length - ((plus || /^\D*0\D*0/.test(body)) && /\d\D*\( *0 *\)/.test(body) ? 1 : 0);
  if (count > (plus ? 15 : 19)) return 'long';
  if (count < 3) return 'short';
  return 'other';
}
// Round 15: the bracket with no partner (the first ')' with none open, or else the first '(' never
// closed) is the number's own, so the bracket's sentence: a '(' at the start, or after a country or
// exit code alone ('+1 (416 555 0199', '+44 (0 20 7946 0958', '0049 (6221 12345', '8 (495 123-45-67'),
// a '(' with nothing after it, or one just before an extension's word and its digits ('(ext. 2041',
// '(x2041'); a ')' after the first group alone ('416) 555-0199', '+1 416) 555 0199'), after a pair
// ('+1 (416) 555-0199)', '(416)) 555 0199') or after an extension ('ext. 2041)'). Otherwise it is a
// note's, whose digits closing it would dial with the number ('416-555-0199 (0900-1700', '988 (24',
// '416.555.0199 9.00-17.00)'), and the sentence is as it was before round 14.
const EXT_OPENS = new RegExp(`^( *)${WORDS_EXT}(?!\\p{L})${AFTER_WORD}\\d`, 'iu');
function ownBracketByHand(t) {
  let i = -1, depth = 0;
  const opened = [];
  for (let k = 0; k < t.length && i < 0; k++) {
    if (t[k] === '(') opened.push(k), depth++;
    else if (t[k] === ')') {
      if (depth === 0) i = k;
      else opened.pop(), depth--;
    }
  }
  if (i < 0) i = opened[0];
  const lead = t.slice(0, i).trim().replace(/^\+ */, '+'), rest = t.slice(i + 1);
  if (t[i] === ')') {
    const g = lead.split(/ +/);
    return (g.length === 1 && /^\+?\d+$/.test(g[0])) || (g.length === 2 && /^\+\d{1,3}$/.test(g[0]) && /^\d+$/.test(g[1]))
      || lead.includes('(') || bodyByHand(lead) !== lead;
  }
  if (lead === '' || /^\d$/.test(lead) || /^\+\d{0,3}$/.test(lead) || /^(?:00|011)[ .-]*\d{1,3}$/.test(lead) || !rest.trim()) return true;
  const w = rest.match(EXT_OPENS);
  return !!w && (w[2].toLowerCase() !== 'x' || X_BEFORE.test(t.slice(0, i + 1) + w[1]));
}
// The number: the field but the extension at its end (the first place from which the rest is one).
function bodyByHand(t) {
  for (const m of t.matchAll(/[,;(#]|(?<!\p{L})(?:ext|x)/giu)) if (extensionAt(t, m.index)) return t.slice(0, m.index).replace(/[ .-]+$/, '');
  return t;
}
// Where an extension's mark with nothing after it ends the field, or -1: a run of ',' or ';' (and an
// extension word after it, if wanted), an extension word ('x' after a group of 3 digits or more),
// '.', 'no.', 'nr.' or '#', and ':' or '-' after it, as wanted; or a '#' after a group of 3 or more.
const BLANK_COMMA = new RegExp(`^[,;]+ *(?:${WORDS_EXT}(?!\\p{L})${AFTER_WORD})?$`, 'iu');
const BLANK_WORD = new RegExp(`^${WORDS_EXT}(?!\\p{L})${AFTER_WORD}$`, 'iu');
function blankMark(t) {
  for (let i = 0; i < t.length; i++) {
    const rest = t.slice(i), before = t.slice(0, i);
    if (/^[,;]/.test(rest) && !/[,;] *$/.test(before) && BLANK_COMMA.test(rest)) return i;
    const w = rest.match(BLANK_WORD);
    if (w && !/\p{L}$/u.test(before) && (w[1].toLowerCase() !== 'x' || X_BEFORE.test(before))) return i;
    if (/^# *$/.test(rest) && /\d{3} *$/.test(before)) return i;
  }
  return -1;
}
// Round 15: how the sentence names that mark: by its word ('ext', or 'x'), else '#', else the last of
// its ',' and ';'.
function blankName(t) {
  const mark = t.slice(blankMark(t));
  return /ext/i.test(mark) ? 'ext' : /x/i.test(mark) ? 'x' : mark.includes('#') ? '#' : /;\s*$/.test(mark) ? 'semicolon' : 'comma';
}
// A '/' that looks like a number's, whether or not there are too many digits before it.
const slashLooks = (num, i) => /^\d{3}/.test(num.slice(i + 1)) || (num.slice(0, i).match(/\d(?:-?\d)*$/) || [''])[0].replace(/-/g, '').length >= 3 && num.slice(i + 1).replace(/\D/g, '').length >= 4;

// ── What Settings says beyond the kind, written apart from phone.ts.
// A word on a keypad's keys: 'Talk' is 8255 (letters that are not A-Z have no key).
const KEYPAD = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ' };
const keypadDigits = w => [...w.toUpperCase()].map(c => Object.keys(KEYPAD).find(d => KEYPAD[d].includes(c)) ?? '').join('');
// Letters that may be the number's own, on a keypad (the keypad sentence then), unless after a digit
// and '(', ',', ';', ':' or '/' ('416-555-0199(cell)'; '1 800 273 Talk (Lifeline)' is a keypad's): a word of 3 letters or more joined to 3 digits or more by nothing, '-', '.' or ')'; the
// capital words first in a run of words right after a digit, 3 letters or more; or the last words,
// after a toll-free start of fewer than 8 digits (but a whole 13 number, 6 digits: '13 11 14
// Lifeline'), with no group of 3 digits after them but the words' own keypad digits ('Talk (8255)').
function keypadByHand(t) {
  const bare = masked(t);
  const runs = [...bare.matchAll(/\p{L}+(?:[ -]+\p{L}+)*/gu)];
  return runs.some((r, k) => {
    const before = t.slice(0, r.index), token = before.slice(before.lastIndexOf(' ') + 1), digits = before.replace(/\D/g, '');
    if (/\d[,;:\/(]$/.test(token) || r[0].toLowerCase() === r[0].toUpperCase()) return false;
    const joined = r[0].match(/^\p{L}+(?:-+\p{L}+)*/u)[0].replace(/-/g, '');
    if (joined.length >= 3 && /^[+\d().-]*$/.test(token) && /(?:\d[.-]?|\)-?)$/.test(token) && token.replace(/\D/g, '').length >= 3 && !/\([^)]*$/.test(token)) return true;
    if (/\d[ .)-]*$/.test(before)) {
      let caps = 0;
      for (const w of r[0].split(/[ -]+/)) {
        if (w !== w.toUpperCase() || w === w.toLowerCase()) break;
        caps += w.length;
      }
      if (caps >= 3) return true;
    }
    if (k !== runs.length - 1 || digits.length >= 8 || digits.length === 6 && digits.startsWith('13') && !digits.startsWith('1300')) return false;
    let after = t.slice(r.index + r[0].length);
    const own = after.match(/^[ .-]*\(?[ .-]*(\d+)[ .-]*\)?/);
    if (own && own[1] === keypadDigits(r[0])) after = after.slice(own[0].length);
    return /^(?:1?8(?:00|33|44|55|66|77|88)|0[58]0\d|1[38]00|13)/.test(digits) && !/\d{3}/.test(after);
  });
}
// Extension words before their digits, each letter of them made '\u0001' (part of the number).
function masked(t) {
  let mk = t;
  for (const m of marks(t).reverse()) mk = mk.slice(0, m.index) + '\u0001'.repeat(m[0].length) + mk.slice(m.index + m[0].length);
  return mk;
}
// The runs of number characters, [from, to) in the field: digits, ' ', '-', '.', '(', ')',
// '+', '/', ',', ';' and extension words before their digits; a bracket with no partner in the run
// ends it too. From each end, what can't start or end a number is taken off.
const NUMBER_CHAR = /[\d ().\/+,;\u0001-]/;
const CANT_START = ' ,;./-\u0001', CANT_END = ' ,;./-+';
function trimByHand(mk, a, b) {
  while (a < b && CANT_START.includes(mk[a])) a++;
  while (b > a && CANT_END.includes(mk[b - 1])) b--;
  return a < b ? [a, b] : null;
}
function runsByHand(mk) {
  const out = [];
  for (let i = 0; i < mk.length;) {
    if (!NUMBER_CHAR.test(mk[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < mk.length && NUMBER_CHAR.test(mk[j])) j++;
    const opened = [], lone = [];
    for (let k = i; k < j; k++) {
      if (mk[k] === '(') opened.push(k);
      else if (mk[k] === ')' && !opened.length) lone.push(k);
      else if (mk[k] === ')') opened.pop();
    }
    let from = i;
    for (const k of [...lone, ...opened].sort((x, y) => x - y).concat(j)) {
      const p = trimByHand(mk, from, k);
      if (p) out.push(p);
      from = k + 1;
    }
    i = j;
  }
  return out;
}
// How many digits one stretch of the field dials when it reads as one number by the contract, or 0
// (the same few come up again and again).
const readsAs = new Map();
function readOf(x) {
  if (!readsAs.has(x)) {
    const h = byHand(x);
    if (readsAs.size >= 200000) readsAs.clear();
    readsAs.set(x, h && h.ok ? h.number.replace('+', '').length : 0);
  }
  return readsAs.get(x);
}
// The numbers among the field: each run that reads as one, or the parts it splits into at a '/' with
// a space beside it, a ',' or ';' before a space, a dash with spaces round it, each read as one (else
// none from it). [from, to, digits]; and whether every digit of the field is in one.
function foundByHand(t, mk) {
  const found = [];
  let all = true;
  for (const [a, b] of runsByHand(mk)) {
    if (readOf(t.slice(a, b))) {
      found.push([a, b, readOf(t.slice(a, b))]);
      continue;
    }
    const parts = [];
    let x = a;
    for (const c of mk.slice(a, b).matchAll(/ +\/ *| *\/ +|[,;]+ +| +- +/g)) {
      parts.push(trimByHand(mk, x, a + c.index));
      x = a + c.index + c[0].length;
    }
    parts.push(trimByHand(mk, x, b));
    if (parts.length > 1 && parts.every(q => q && readOf(t.slice(q[0], q[1])))) found.push(...parts.map(([y, z]) => [y, z, readOf(t.slice(y, z))]));
    else if (/\d/.test(t.slice(a, b))) all = false;
  }
  return { found, all };
}
// The field ends with digits after a word or a mark ('ramal 2041', 'x12'), not after a group of
// digits unless 3 or more ('24x7', '24/7'), nor after an extension word read as one ('… or +1 416 555
// 0199 ext. 2041'), nor the word's own keypad digits ('Talk 8255'); and a number of 7 digits or more
// comes before it.
function extensionByHand(mk, found) {
  const m = mk.replace(/[ ).]+$/, '').match(/(\S*)([^\d\s()+,;-]) *(\d+)$/u);
  if (m && m[2] === '\u0001') return false;
  if (!m || /^[,;(]*\d/.test(m[1] + m[2]) && m[3].length < 3 || keypadDigits(m[1] + m[2]) === m[3]) return false;
  return found.some(f => f[1] <= m.index + m[1].length && f[2] >= 7);
}
// What Settings shows for a field that is not one number, by the contract: the sentence's kind (a
// kind that would be 'other' is a note when there is a number among it of 7 digits or more, or one
// with a digit of the field in none: '416 555 0199 (9:00)', '211 (8:00-20:00)'; not '416_555_0199',
// '*988'), whether the letters may be keypad letters, and whether it says how to write an extension.
function settingsByHand(input, kind) {
  if (kind === 'slash' || kind === 'stray') return { problem: kind, keypad: false, extension: false };
  const t = ascii(norm(input)), mk = masked(t), f = foundByHand(t, mk);
  // (Round 14: not when one mark, the same each time, other than ':', is all that is between every two
  // groups of the number, and its last group has 3 digits or more: '1_800_273_8255', '+1·416·555·0199',
  // '+44 · 20 · 7946 · 0958', '+1·416·555·0199 ext 12'; not '1737*24*7'.)
  const body = bodyByHand(t), between = body.replace(/^\+/, '').split(/\d+/).slice(1, -1);
  const marked = /^\+?\d/.test(body) && /\d{3}$/.test(body) && between.length > 0 && between.every(x => x === between[0])
    && /^ ?[^\d\s().,;:\/+-] ?$/u.test(between[0]);
  const problem = kind === 'other' && f.found.length > 0 && (f.found.some(x => x[2] >= 7) || !f.all && !marked) ? 'note' : kind;
  // (Round 16: still 'other', the field one number without its brackets, which do not pair up: they
  // are what is wrong, '416-555-(0199', '116 123)'.)
  if (problem === 'other' && strayName(t)) {
    const without = byHand(t.replace(/[()]/g, ''));
    if (without && without.ok) return { problem: 'stray', keypad: false, extension: false };
  }
  return { problem, keypad: kind === 'note' && keypadByHand(t), extension: problem === 'note' && extensionByHand(mk, f.found) };
}

// ── Every input: phone.ts agrees with the contract, and a number is never some of the digits
// written, or reordered. Where it is not dialled, what Settings says is checked too, and that
// nothing is offered in the field's place.
const DUMP = process.env.DUMP;
const fam = {};
const loose = x => x.replace(/[ .-]/g, '');
const blank = () => ({ inputs: 0, dialled: 0, fails: 0, notes: 0, keypad: 0, examples: [], dump: [] });
// What phone.ts gives for a field that is not one number: the kind, its group, and the two flags
// for what the sentence adds; nothing to put in the field's place.
const READING_KEYS = 'extension,group,keypad,ok,problem';
// (The inputs are shared out among threads, one for each processor up to 4: every n-th input each,
// all of them in all.)
const THREADS = isMainThread ? Math.max(1, Math.min(4, os.availableParallelism ? os.availableParallelism() : os.cpus().length)) : workerData.threads;
const MINE = isMainThread ? 0 : workerData.mine;
let turn = 0;
function verify(id, input) {
  if (turn++ % THREADS !== MINE) return;
  const F = fam[id] || (fam[id] = blank());
  F.inputs++;
  const r = phone.readDial(input);
  const h = byHand(input);
  let bad = '';
  if (!h) bad = r === null ? '' : `reads ${JSON.stringify(r)}, but the field is empty`;
  else if (!r) bad = 'reads as empty';
  else if (h.ok !== r.ok) bad = r.ok ? `dials ${r.number}${r.pause}${r.ext}, but it is not one number (${h.problem})` : `is not dialled (${r.problem}), but it is one number: ${h.number}${h.pause}${h.ext}`;
  else if (r.ok) {
    const own = norm(input).match(/\p{Nd}/gu) || [];
    const written = ascii(own.join(''));
    const dialled = (r.number + r.ext).replace(/\D/g, '');
    const want = h.zero >= 0 ? written.slice(0, h.zero) + written.slice(h.zero + 1) : written;
    F.dialled++;
    // 'Will dial': as written, spaces made one, the digits in the field's own script; with the
    // '(0)' taken out, only what was around it differs.
    const left = h.zero >= 0 ? own.filter((_, i) => i !== h.zero) : own;
    let k = 0;
    const shown = ((h.zero < 0 ? h.num : h.num.replace(/\([ .-]*0[ .-]*\)/, '')).replace(/ +/g, ' ') + (h.ext ? `, then extension ${h.ext}` : '')).replace(/\d/g, () => left[k++]);
    if (dialled !== want) bad = `dials the digits ${dialled}, not ${want} as written`;
    else if (r.number !== h.number || r.ext !== h.ext || r.pause !== h.pause) bad = `dials ${r.number}${r.pause}${r.ext}, not ${h.number}${h.pause}${h.ext}`;
    else if (r.number.startsWith('+') !== /^\(? *\+/.test(norm(input))) bad = "has a '+' where none is written, or none where one is";
    else if (!/^[\d ().\/+-]*$/.test(h.num)) bad = 'dials a number written with more than number characters';
    else if (h.zero < 0 ? r.shown !== shown : loose(r.shown) !== loose(shown)) bad = `shows "${r.shown}", not "${shown}" as written`;
  } else {
    const s = settingsByHand(input, h.problem);
    if (r.problem !== s.problem) bad = `says it is ${r.problem}, not ${s.problem}`;
    else if (r.problem === 'blank' && phone.dialProblem(input) !== blankMessage(blankName(ascii(norm(input))))) bad = `says "${phone.dialProblem(input)}", naming the mark at its end otherwise than as written (${blankName(ascii(norm(input)))})`;
    else if (r.problem === 'stray' && phone.dialProblem(input) !== strayMessage(strayName(ascii(norm(input))))) bad = `says "${phone.dialProblem(input)}", not naming the bracket with no partner (${strayName(ascii(norm(input)))})`;
    else if (r.keypad !== s.keypad) bad = `${r.keypad ? 'reads' : "doesn't read"} its letters as keypad letters`;
    else if (r.extension !== s.extension) bad = `${r.extension ? 'adds' : "doesn't add"} how to write an extension`;
    else if (Object.keys(r).sort().join() !== READING_KEYS) bad = `reads as ${JSON.stringify(r)}: more than what is wrong`;
    else {
      if (r.problem === 'note') F.notes++;
      if (r.keypad) F.keypad++;
    }
  }
  if (bad) {
    F.fails++;
    if (F.examples.length < 12) F.examples.push(`${JSON.stringify(input)} ${bad}`);
    if (DUMP && F.dump.length < 20000) F.dump.push([input, bad]);
  }
}
// ── 1. One number: its tel: link and what 'Will dial' shows (and, for the trusted contact seeded in
// the app's tests, the same on Get help).
const VALID = [
  // [as written, tel: link, 'Will dial: …']
  ['+1 (416) 555-0199 ext. 2041', 'tel:+14165550199,2041', '+1 (416) 555-0199, then extension 2041'],
  ['416-555-0199', 'tel:4165550199', '416-555-0199'],
  ['(416) 555-0199', 'tel:4165550199', '(416) 555-0199'],
  ['416.555.0199', 'tel:4165550199', '416.555.0199'],
  ['+14165550199', 'tel:+14165550199', '+14165550199'],
  ['988', 'tel:988', '988'],
  ['9-8-8', 'tel:988', '9-8-8'],
  ['  911  ', 'tel:911', '911'],
  ['116 123', 'tel:116123', '116 123'],
  ['416  555   0199', 'tel:4165550199', '416 555 0199'],
  // Extensions in every form: the word in any case, '.', ':' or '#' after it, after a comma too
  ['416-555-0199 ext 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 EXT 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 Ext.2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext. 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 extn 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 extension 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 Extension: 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext: 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext #2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext.#2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 x2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 X 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199x2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199, ext. 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199,ext 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  // The dialer's own pause: ',' or ';', a run of them kept as typed (a longer pause), ',' inside
  // the extension for menu choices
  ['416-555-0199,2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199, 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 , 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199;2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199,,2041', 'tel:4165550199,,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199;;2041', 'tel:4165550199,,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199,,2,1', 'tel:4165550199,,2,1', '416-555-0199, then extension 2,1'],
  ['416-555-0199 ext 2,1', 'tel:4165550199,2,1', '416-555-0199, then extension 2,1'],
  // '(0)' after '+' or '00' and the country code is not dialled, and not shown; anywhere else every digit is
  ['+44 (0)20 7946 0958', 'tel:+442079460958', '+44 20 7946 0958'],
  ['+44 (0) 20 7946 0958', 'tel:+442079460958', '+44 20 7946 0958'],
  ['+44(0)20 7946 0958', 'tel:+442079460958', '+44 20 7946 0958'],
  ['+44-(0)20-7946-0958', 'tel:+442079460958', '+44-20-7946-0958'],
  ['+44 ( 0 ) 20 7946 0958', 'tel:+442079460958', '+44 20 7946 0958'],
  ['(+44) (0)20 7946 0958', 'tel:+442079460958', '(+44) 20 7946 0958'],
  ['(+44) 20 7946 0958', 'tel:+442079460958', '(+44) 20 7946 0958'],
  ['0044 (0)20 7946 0958', 'tel:00442079460958', '0044 20 7946 0958'],
  ['00 44 (0) 20 7946 0958', 'tel:00442079460958', '00 44 20 7946 0958'],
  ['0011 61 (0)2 9876 5432', 'tel:001161298765432', '0011 61 2 9876 5432'],
  ['+44 (0)20 7946 0958 ext 12', 'tel:+442079460958,12', '+44 20 7946 0958, then extension 12'],
  ['+44 020 7946 0958', 'tel:+4402079460958', '+44 020 7946 0958'],
  ['+44 0 20 7946 0958', 'tel:+4402079460958', '+44 0 20 7946 0958'],
  ['+44 (020) 7946 0958', 'tel:+4402079460958', '+44 (020) 7946 0958'],
  ['011 44 (0)20 7946 0958', 'tel:0114402079460958', '011 44 (0)20 7946 0958'],
  ['(0)20 7946 0958', 'tel:02079460958', '(0)20 7946 0958'],
  ['(020) 7946 0958', 'tel:02079460958', '(020) 7946 0958'],
  ['(06-20) 123 4567', 'tel:06201234567', '(06-20) 123 4567'],
  // '/' between two digits
  ['030/1234567', 'tel:0301234567', '030/1234567'],
  ['06-30/123-4567', 'tel:06301234567', '06-30/123-4567'],
  ['1 416/555-0199', 'tel:14165550199', '1 416/555-0199'],
  ['+49 30/1234 5678', 'tel:+493012345678', '+49 30/1234 5678'],
  // Full-width digits, '+' and brackets
  ['\uff0b\uff11 \uff08\uff14\uff11\uff16\uff09 \uff15\uff15\uff15\uff0d\uff10\uff11\uff19\uff19', 'tel:+14165550199', '+1 (416) 555-0199'],
  ['\uff10\uff14\uff11\uff12 \uff13\uff14\uff15 \uff16\uff17\uff18', 'tel:0412345678', '0412 345 678'],
  ['\uff14\uff11\uff16 555 0199', 'tel:4165550199', '416 555 0199'],
  // Every kind of space: no-break, narrow no-break, thin, figure, ideographic, a tab
  ['416\u00a0555\u00a00199', 'tel:4165550199', '416 555 0199'],
  ['416\u202f555\u202f0199', 'tel:4165550199', '416 555 0199'],
  ['416\u2009555\u20090199', 'tel:4165550199', '416 555 0199'],
  ['416\u2007555\u20070199', 'tel:4165550199', '416 555 0199'],
  ['416\u3000555\u30000199', 'tel:4165550199', '416 555 0199'],
  ['416\t555\t0199', 'tel:4165550199', '416 555 0199'],
  ['+1\u00a0416\u00a0555\u00a00199\u00a0ext\u00a02041', 'tel:+14165550199,2041', '+1 416 555 0199, then extension 2041'],
  // Every kind of dash: non-breaking hyphen (U+2011), hyphen, figure, en and em dash, the minus sign
  ['416\u2011555\u20110199', 'tel:4165550199', '416-555-0199'],
  ['416\u2010555\u20100199', 'tel:4165550199', '416-555-0199'],
  ['416\u2012555\u20120199', 'tel:4165550199', '416-555-0199'],
  ['416\u2013555\u20130199', 'tel:4165550199', '416-555-0199'],
  ['416\u2014555\u20140199', 'tel:4165550199', '416-555-0199'],
  ['416\u2212555\u22120199', 'tel:4165550199', '416-555-0199'],
  ['+1 416\u2011555\u20110199', 'tel:+14165550199', '+1 416-555-0199'],
  // Soft hyphens, zero-width spaces, word joiners, a byte-order mark and direction marks: taken out
  ['416\u00ad555\u00ad0199', 'tel:4165550199', '4165550199'],
  ['416\u200b555\u200b0199', 'tel:4165550199', '4165550199'],
  ['416 \u200b555 \u200b0199', 'tel:4165550199', '416 555 0199'],
  ['416\u2060555\u20600199', 'tel:4165550199', '4165550199'],
  ['\ufeff416 555 0199', 'tel:4165550199', '416 555 0199'],
  ['\u200e+1 416 555 0199', 'tel:+14165550199', '+1 416 555 0199'],
  ['\u202a+44 20 7946 0958\u202c', 'tel:+442079460958', '+44 20 7946 0958'],
  ['416\u00ad-555-0199\u200b', 'tel:4165550199', '416-555-0199'],
  // The digit limits: 3 at least, 15 after '+', 19 otherwise
  ['123', 'tel:123', '123'],
  ['+123', 'tel:+123', '+123'],
  ['+123456789012345', 'tel:+123456789012345', '+123456789012345'],
  ['1234567890123456789', 'tel:1234567890123456789', '1234567890123456789'],
  ['0011 44 7700 900123', 'tel:0011447700900123', '0011 44 7700 900123'],
  // Digits and formatting only are dialled as written, all of them: 'Will dial' shows them
  ['416 555 0199 2041', 'tel:41655501992041', '416 555 0199 2041'],
  ['416-555-0199 9 - 5', 'tel:416555019995', '416-555-0199 9 - 5'],
  // Round 10: more ways of writing an extension. After the word '.', 'no.', 'no' or '#', and ':' or
  // '-'; a '.' after its digits; all of it in brackets; an 'x' after a group of 3 or more digits.
  ['416-555-0199 ext-2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext\u20122041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 Ext #: 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 Ext. #: 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 EXT#2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext no. 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext no 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext. no. 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext. - 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 extension: 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext. 2041.', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199,2041.', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 (ext. 2041)', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416 555 0199 (ext 2041)', 'tel:4165550199,2041', '416 555 0199, then extension 2041'],
  ['416-555-0199 ( Ext. 2041 )', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 (x2041)', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199(x 2041)', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416 555 0199x2041', 'tel:4165550199,2041', '416 555 0199, then extension 2041'],
  ['416 555 0199 x 2041', 'tel:4165550199,2041', '416 555 0199, then extension 2041'],
  ['555-0199 x22', 'tel:5550199,22', '555-0199, then extension 22'],
  ['(416) 555-0199 X.2041', 'tel:4165550199,2041', '(416) 555-0199, then extension 2041'],
  ['416-555-0199, x 22', 'tel:4165550199,22', '416-555-0199, then extension 22'],
  ['06 12 34 56 78 ext 12', 'tel:0612345678,12', '06 12 34 56 78, then extension 12'],
  // 'Will dial' leaves out a ' ', '-' or '.' written just before the extension
  ['416-555-0199 - ext 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 -ext2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199. ext 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 - , 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  // '/' once, after at most 6 digits, before 3 or more
  ['+49 30/1234567', 'tel:+49301234567', '+49 30/1234567'],
  ['0221/123456', 'tel:0221123456', '0221/123456'],
  ['+43 664/1234567', 'tel:+436641234567', '+43 664/1234567'],
  ['+36 30/123-4567', 'tel:+36301234567', '+36 30/123-4567'],
  ['0800/111 0 111', 'tel:08001110111', '0800/111 0 111'],
  // Round 11: or after a group of 3 or more and before 4 digits or more; a '(0)' not dialled is not counted
  ['0470/12.34.56', 'tel:0470123456', '0470/12.34.56'],
  ['0486/12.34.56', 'tel:0486123456', '0486/12.34.56'],
  ['0470/12 34 56', 'tel:0470123456', '0470/12 34 56'],
  ['+32 470/12.34.56', 'tel:+32470123456', '+32 470/12.34.56'],
  ['089/12 34 56 78', 'tel:08912345678', '089/12 34 56 78'],
  ['030/12 34 56 78', 'tel:03012345678', '030/12 34 56 78'],
  ['0171/12 34 567', 'tel:01711234567', '0171/12 34 567'],
  ['0664/12 34 567', 'tel:06641234567', '0664/12 34 567'],
  ['06-30/12-34-567', 'tel:06301234567', '06-30/12-34-567'],
  ['+49 (0)6221/12345', 'tel:+49622112345', '+49 6221/12345'],
  ['+49 (0)6221/123456', 'tel:+496221123456', '+49 6221/123456'],
  // Round 12: an exit code at the very start, '00' or '011' before a 1-9, is not counted before the '/'
  ['0049 6221/12345', 'tel:0049622112345', '0049 6221/12345'],
  ['0032 470/12.34.56', 'tel:0032470123456', '0032 470/12.34.56'],
  ['0032 (0)470/12.34.56', 'tel:0032470123456', '0032 470/12.34.56'],
  ['0043 664/1234567', 'tel:00436641234567', '0043 664/1234567'],
  ['0049 30/1234567', 'tel:0049301234567', '0049 30/1234567'],
  ['011 49 6221/12345', 'tel:01149622112345', '011 49 6221/12345'],
  ['0049 (0)6221/12345', 'tel:0049622112345', '0049 6221/12345'],
  // Round 13: so is one in a bracket with the country code, as '(+49) 6221/12345' always was; not the
  // 011 that starts a Buenos Aires number, '(011) 4567-8901'
  ['(0049) 6221/12345', 'tel:0049622112345', '(0049) 6221/12345'],
  ['(0032) 470/12.34.56', 'tel:0032470123456', '(0032) 470/12.34.56'],
  ['(0043) 664/1234567', 'tel:00436641234567', '(0043) 664/1234567'],
  ['(00 49) 6221/12345', 'tel:0049622112345', '(00 49) 6221/12345'],
  ['(011 49) 6221/12345', 'tel:01149622112345', '(011 49) 6221/12345'],
  ['(0049) (0)6221/12345', 'tel:0049622112345', '(0049) 6221/12345'],
  ['(+49) 6221/12345', 'tel:+49622112345', '(+49) 6221/12345'],
  ['(0049) 30/1234567', 'tel:0049301234567', '(0049) 30/1234567'],
  ['(011) 4567-8901', 'tel:01145678901', '(011) 4567-8901'],
  // (Digits that only look like hours, or a person's edit of a note into digits: one number, in full view.)
  ['030 1234567 900-1700', 'tel:03012345679001700', '030 1234567 900-1700'],
  ['416 555 0199 (900)', 'tel:4165550199900', '416 555 0199 (900)'],
  ['13 11 14 365', 'tel:131114365', '13 11 14 365'],
  // Round 11's extensions: an 'x' after the word, 'nr', a '#' after a group of 3 or more digits
  ['06 12 34 56 78 ext x12', 'tel:0612345678,12', '06 12 34 56 78, then extension 12'],
  ['416 555 0199 ext. x 2041', 'tel:4165550199,2041', '416 555 0199, then extension 2041'],
  ['06 12 34 56 78 extx12', 'tel:0612345678,12', '06 12 34 56 78, then extension 12'],
  ['416-555-0199 -ext x2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext nr 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 ext. nr. 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 #2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199#2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['416-555-0199 # 2041', 'tel:4165550199,2041', '416-555-0199, then extension 2041'],
  ['988 #2041', 'tel:988,2041', '988, then extension 2041'],
  ['06 12 34 56 78 ,x12', 'tel:0612345678,12', '06 12 34 56 78, then extension 12'],
  // Digits of other scripts are dialled as 0-9 and shown as written: Arabic-Indic, Persian,
  // Devanagari, Bengali, Thai, and Adlam (two UTF-16 units each)
  ['\u0664\u0661\u0666 \u0665\u0665\u0665 \u0660\u0661\u0669\u0669', 'tel:4165550199', '\u0664\u0661\u0666 \u0665\u0665\u0665 \u0660\u0661\u0669\u0669'],
  ['\u06f4\u06f1\u06f6 \u06f5\u06f5\u06f5 \u06f0\u06f1\u06f9\u06f9', 'tel:4165550199', '\u06f4\u06f1\u06f6 \u06f5\u06f5\u06f5 \u06f0\u06f1\u06f9\u06f9'],
  ['\u096a\u0967\u096c \u096b\u096b\u096b \u0966\u0967\u096f\u096f', 'tel:4165550199', '\u096a\u0967\u096c \u096b\u096b\u096b \u0966\u0967\u096f\u096f'],
  ['\u09ea\u09e7\u09ec-\u09eb\u09eb\u09eb-\u09e6\u09e7\u09ef\u09ef', 'tel:4165550199', '\u09ea\u09e7\u09ec-\u09eb\u09eb\u09eb-\u09e6\u09e7\u09ef\u09ef'],
  ['\u0e54\u0e51\u0e56 \u0e55\u0e55\u0e55 \u0e50\u0e51\u0e59\u0e59', 'tel:4165550199', '\u0e54\u0e51\u0e56 \u0e55\u0e55\u0e55 \u0e50\u0e51\u0e59\u0e59'],
  ['\u{1e954}\u{1e951}\u{1e956} 555 \u{1e950}\u{1e951}\u{1e959}\u{1e959}', 'tel:4165550199', '\u{1e954}\u{1e951}\u{1e956} 555 \u{1e950}\u{1e951}\u{1e959}\u{1e959}'],
  ['\u0664\u0661\u0666 \u0665\u0665\u0665 \u0660\u0661\u0669\u0669 ext \u0662\u0660\u0664\u0661', 'tel:4165550199,2041', '\u0664\u0661\u0666 \u0665\u0665\u0665 \u0660\u0661\u0669\u0669, then extension \u0662\u0660\u0664\u0661'],
  ['+\u0664\u0664 (\u0660)\u0662\u0660 \u0667\u0669\u0664\u0666 \u0660\u0669\u0665\u0668', 'tel:+442079460958', '+\u0664\u0664 \u0662\u0660 \u0667\u0669\u0664\u0666 \u0660\u0669\u0665\u0668'],
  // A Japanese keyboard's long-vowel mark between two digits, as written and half-width, is a dash
  ['03\u30fc1234\u30fc5678', 'tel:0312345678', '03-1234-5678'],
  ['090\u30fc1234\u30fc5678', 'tel:09012345678', '090-1234-5678'],
  ['03\uff701234\uff705678', 'tel:0312345678', '03-1234-5678'],
  // Round 14: a bracketed exit code with ')' straight after the 00, or '-' or '.' in or after it, is
  // not counted before the '/' either, as with the bare one: '(00) 49 6221/12345' as '00 49 6221/12345'.
  ['(00) 49 6221/12345', 'tel:0049622112345', '(00) 49 6221/12345'],
  ['(00)44 7700/900123', 'tel:00447700900123', '(00)44 7700/900123'],
  ['(00) 32 470/12.34.56', 'tel:0032470123456', '(00) 32 470/12.34.56'],
  ['(00-351) 912/345 678', 'tel:00351912345678', '(00-351) 912/345 678'],
  ['(00.44) 7700/900123', 'tel:00447700900123', '(00.44) 7700/900123'],
  ['(011-1) 416/555-0199', 'tel:01114165550199', '(011-1) 416/555-0199'],
  ['(011-49) 6221/12345', 'tel:01149622112345', '(011-49) 6221/12345'],
  ['(00)49 (0)6221/12345', 'tel:0049622112345', '(00)49 6221/12345'],
  ['(00)43 664/1234567', 'tel:00436641234567', '(00)43 664/1234567'],
  ['(0 0 49) 6221/12345', 'tel:0049622112345', '(0 0 49) 6221/12345'],
  ['(0118) 496/0000', 'tel:01184960000', '(0118) 496/0000'],
];
{
  const wrong = VALID.filter(([raw, href, shown]) => phone.telHref(raw) !== href || phone.showDial(raw) !== shown || !phone.canDial(raw) || phone.dialProblem(raw) !== '')
    .map(([raw]) => `${JSON.stringify(raw)} -> ${phone.telHref(raw)} "${phone.showDial(raw)}" "${phone.dialProblem(raw)}"`);
  check(`each of ${VALID.length} numbers written in every form dials its exact tel: link and shows 'Will dial' as written, with no warning`, wrong.length === 0, wrong.join('; '));
  const empty = ['', '   ', '\u200b', '\u00a0\u00ad'].filter(raw => phone.readDial(raw) !== null || phone.telHref(raw) !== '' || phone.showDial(raw) !== '' || phone.dialProblem(raw) !== '' || phone.canDial(raw));
  check('an empty field (or one with only spaces and invisible characters) is no number and says nothing', empty.length === 0, empty.map(e => JSON.stringify(e)).join(', '));
}

// ── 2. Not one number: nothing is dialled, and Settings says in one sentence what is wrong, the
// first that applies (a note, an extension that can't be read, a '/' it can't hold, two numbers, a
// group like hours, too long, too short, anything else), never naming a part to delete, and nothing
// is offered in the field's place (round 13).
const INVALID = [
  // [as written, the sentence: 'note' (with ' ext' for how to write an extension, ' keypad' for how to
  // type keypad letters), 'hours:<group>', 'slash' or another kind]
  ['Mum 0412 345 678', 'note'],
  ['Mum: 0412 345 678', 'note'],
  ['0412 345 678 Mum', 'note'],
  ['0412 345 678 ask for Dr Patel', 'note'],
  ['020 7946 0958 Harley St', 'note'],
  ['416-555-0199 (Mon-Fri 9-5)', 'note'],
  ['0412 345 678 (mobile), 02 9876 5432', 'note'],
  ['9am-5pm 416 555 0199', 'note'],
  ['416 555 0199 24hrs', 'note'],
  ['Call or text 988, 24/7', 'note'],
  ['211 (United Way)', 'note'],
  ['+1 416 555 0199 ext 2041 reception', 'note'],
  ['416 555 0199 ext', 'blank:ext'],
  ['416 555 0199 ext.', 'blank:ext'],
  ['Mum, 2 rings 0412 345 678', 'note'],
  ['0412 345 678 9am to 5pm', 'note'],
  ['tel:+14165550199', 'note'],
  ['Mum:0412 345 678', 'note'],
  ['Mum', 'note'],
  ['1-800-273-TALK', 'note keypad'],
  ['1-800-FLOWERS', 'note keypad'],
  ['1 800 273 Talk', 'note keypad'],
  ['1800 Respect', 'note keypad'],
  ['0800 LIFELINE', 'note keypad'],
  ['0800LIFELINE', 'note keypad'],
  ['13YARN', 'note keypad'],
  ['1-800-273-TALK (8255)', 'note keypad'],
  ['1 800 273 TALK (8255)', 'note keypad'],
  ['0412\u00a0345\u00a0678\u00a0Mum', 'note'],
  ['Mum / Dad 416 555 0199 / 647 555 0123', 'note'],
  // A bare 'x' marks an extension only after a group of 3 or more digits; any other is a note's,
  // and where digits end the field after it, the sentence says how to write an extension.
  ['416-555-0199 24x7', 'note'],
  ['1800-599-0019 24x7', 'note'],
  ['14416 24x7', 'note'],
  ['+91 98765 43210 24x7', 'note'],
  ['0800 123 4567 7x24', 'note'],
  ['416-555-0199 24X7', 'note'],
  ['416-555-0199 - 24x7', 'note'],
  ['416-555-0199  24x7', 'note'],
  ['416-555-0199 7x24', 'note'],
  ['416-555-0199 24 x 7', 'note ext'],
  ['416-555-0199 - 24 x 7', 'note ext'],
  ['416-555-0199 7 x 24', 'note ext'],
  ['416-555-0199 24x365', 'note ext'],
  ['06 12 34 56 78 x12', 'note ext'],
  ['416-555-0199 -x2041', 'note ext'],
  ['416-555-0199 24/7 x2041', 'note'],
  ['(416)x2041', 'note'],
  // '/': a note's with 1-2 digits after it ('24/7'); one inside the number it can't hold (write it
  // with a space); after more than 6 digits (an exit code not counted) or a second one, two numbers.
  ['416-555-0199 24/7', 'note'],
  ['416-555-0199 7/24', 'note'],
  ['988, 24/7', 'note'],
  ['116 123 (24/7)', 'note'],
  ['416-555-0199,24/7', 'note'],
  ['416 555 0199 24/7 ext 2041', 'note'],
  ['(06/20) 123 4567', 'slash'],
  ['04 72/12 34 56', 'slash'],
  ['416 555 0199/0200', 'two'],
  ['416 555 0199/2041', 'two'],
  ['06-30/123/4567', 'two'],
  // A first or last group like hours beside another group: asked about, with the person's own group.
  ['416-555-0199 9-5', 'hours:9-5'],
  ['9-5 416 555 0199', 'hours:9-5'],
  ['416-555-0199 24-7', 'hours:24-7'],
  ['416-555-0199 10-6', 'hours:10-6'],
  ['416-555-0199 9.5', 'hours:9.5'],
  ['+7 495 123 12-12', 'hours:12-12'],
  ['416-555-0199 9-5 ext 2041', 'hours:9-5'],
  ['416-555-0199 9-5,2041', 'hours:9-5'],
  ['09-17 020 7946 0958', 'hours:09-17'],
  ['416 555 0199 647 555 0123 9-5', 'hours:9-5'],
  // A note with digits ('24 hours', '9 til 5', 'Room 112 - 0412…'): the sentence says to keep only the number.
  ['0412 345 678 after 6', 'note ext'],
  ['0412 345 678 after 18:00', 'note'],
  ['0412 345 678 open 24/7', 'note'],
  ['116 123 24 hours', 'note'],
  ['988 press 1', 'note'],
  ['988 \u2013 press 1 for veterans', 'note'],
  ['116 123 (24 hours)', 'note'],
  ['0412 345 678 2 days a week', 'note'],
  ['116 123 9 til 5', 'note ext'],
  ['0412 345 678 Mon 9-5', 'note'],
  ['0412 345 678 bis 22 Uhr', 'note'],
  ['Room 112 - 0412 345 678', 'note'],
  ['Suite 911 416 555 0199', 'note'],
  ['0412 345 678 room 911', 'note ext'],
  ['13 11 14 1 for counselling', 'note keypad'],
  ['24/7 helpline: 116 123', 'note'],
  ['24 hour line 13 11 14', 'note'],
  ['0900-1700 hrs 116 123', 'note'],
  ['9 to 5 416 555 0199', 'note'],
  ['(2 rings)', 'note'],
  ['(5 mins)', 'note'],
  ['741741 (9 - 5pm)', 'note'],
  ['116 123 (10 to 10pm)', 'note'],
  ['(1 for English)', 'note'],
  ['416-555-0199 (24 hrs)', 'note'],
  ['416 555 0199 (9:00-17:00 Mon-Fri)', 'note'],
  ['(24 hours) 116 123', 'note'],
  ['416 555 0199 (ext 2041 Sam)', 'note'],
  ['416-555-0199(cell)', 'note'],
  ['416-555-0199(24hrs)', 'note'],
  ['0412345678,mobile', 'note'],
  ['0412345678,MOBILE', 'note'],
  ['416-555-0199;Sam', 'note'],
  ['+44 20 7946 0958;home', 'note'],
  ['0412 345 678,mob', 'note'],
  ['+14165550199;ext=2041', 'note ext'],
  ['416-555-0199/Sam', 'note'],
  ['0412345678:mobile', 'note'],
  ['416-555-0199,2041(Sam)', 'note'],
  ['1-800-(273)-talk', 'note keypad'],
  ['1 800 (273) talk', 'note keypad'],
  ['(800)FLOWERS', 'note keypad'],
  ['\u0664\u0661\u0666 \u0665\u0665\u0665 \u0660\u0661\u0669\u0669 \u0662\u0664 hours', 'note'],
  // An extension that can't be read: something after it, a second one, a ',' after it, a space in it.
  ['416-555-0199 ext 2041 24/7', 'ext'],
  ['416-555-0199 ext. 2041/2042', 'ext'],
  ['416 555 0199 ext 2041 ext 2042', 'ext'],
  ['416 555 0199 ext 2,,1,', 'ext'],
  ['416 555 0199 ext 20 41', 'ext'],
  ['416 555 0199 x 22 24/7', 'ext'],
  ['416-555-0199 (ext. 2041) 9', 'ext'],
  ['416-555-0199 (ext. 2041).', 'ext'],
  ['416-555-0199,2041,', 'ext'],
  ['416-555-0199,2041#', 'ext'],
  ['030 / 1234567', 'two'],
  ['030/ 1234567', 'two'],
  ['030 /1234567', 'two'],
  ['0412 345 678 / 02 9876 5432', 'two'],
  ['416 555 0199 +1 647 555 0123', 'two'],
  ['416 555 0199+44 20 7946 0958', 'two'],
  ['0412 345 678, 02 9876 5432', 'two'],
  ['0412 345 678; 02 9876 5432', 'two'],
  ['416-555-0199,2041 (416 555 0123)', 'two'],
  ['0412 345 678 & 02 9876 5432', 'two'],
  ['0412 345 678 | 02 9876 5432', 'two'],
  ['416 555 0199 / 647 555 0123 4567 8901', 'two'],
  ['416 555 0199 647 555 0123', 'long'],
  ['0412 345 678 02 9876 5432', 'long'],
  ['+44 20 7946 0958 1234', 'long'],
  ['+1234567890123456', 'long'],
  ['12345678901234567890', 'long'],
  ['+44 (0)20 7946 0958 1234 5', 'long'],
  ['416 555 0199 647 555 0123 ext 2041', 'long'],
  ['41', 'short'],
  ['+1', 'short'],
  ['1-2', 'short'],
  ['12,345', 'short'],
  ['()', 'short'],
  ['+(0)', 'short'],
  ['*988', 'other'],
  ['988*', 'other'],
  ['#988', 'other'],
  ['*67 416 555 0199', 'note'],
  ['416-555-0199,', 'blank:comma'],
  ['((416)) 555 0199', 'other'],
  ['(416 555 0199', 'bracket'],
  ['416) 555 0199', 'bracket'],
  ['(416)) 555 0199', 'bracket'],
  ['++1 416 555 0199', 'other'],
  ['416_555_0199', 'other'],
  ['416\u00b7555\u00b70199', 'other'],
  ['416:555:0199', 'other'],
  ['416/-555-0199', 'other'],
  ['416 555 0199 24*7', 'note'],
  ['416 555 0199 24\u00d77', 'note'],
  // Round 11 (r11-01): words before an extension's digits, keypad letters in capitals, '/', pairs
  // ('*988' and '#2041' 'other' again in round 13: their note sentence came from a button).
  ['(11) 3456-7890 ramal 2041', 'note ext'],
  ['01 23 45 67 89 poste 2041', 'note ext'],
  ['+7 495 123-45-67 \u0434\u043e\u0431. 2041', 'note ext'],
  ['030 1234567 Durchwahl 204', 'note ext'],
  ['02 1234 5678 interno 204', 'note ext'],
  ['+81 3-1234-5678 \u5185\u7dda204', 'note ext'],
  ['416-555-0199 then dial 2041', 'note ext'],
  ['416-555-0199 2041#', 'blank:#'],
  ['2041#', 'blank:#'],
  ['#2041', 'other'],
  ['*', 'short'],
  ['ext/2041', 'note'],
  ['1 800 4 A CHILD', 'note keypad'],
  ['1-800-4-A-CHILD', 'note keypad'],
  ['1 866 4 U TREVOR', 'note keypad'],
  ['1-866-4-U-TREVOR', 'note keypad'],
  ['1-800-A-CHILD', 'note keypad'],
  ['1 800 A CHILD', 'note keypad'],
  ['1-877-I-AM-SAFE', 'note keypad'],
  ['1 888 I AM SAFE', 'note keypad'],
  ['0800 A LIFE', 'note keypad'],
  ['1-800-SUICIDE', 'note keypad'],
  ['1-800-4-A-CHILD (1-800-422-4453)', 'note keypad'],
  ['0 61 51/12 34 56', 'slash'],
  ['24/7', 'note'],
  ['7/24', 'note'],
  ['9/5', 'note'],
  ['365/24', 'note'],
  ['24/7 116 123', 'note'],
  ['9/5 0412 345 678', 'note'],
  ['06-12-34-56-78 Maman', 'note'],
  ['06-12-34-56-78 mobile', 'note'],
  ['06-12-34-56-78 after 6', 'note ext'],
  ['06-12-34-56-78 24h/24', 'note'],
  ['12-34-56-78 mobil', 'note'],
  ['22-33-44-55 hjem', 'note'],
  ['06/12/34/56/78 Maman', 'note'],
  ['06 12 34 56 78 Maman', 'note'],
  ['416 555 0199x', 'blank:x'],
  ['0412345678x', 'blank:x'],
  ['416-555-0199x Sam', 'note'],
  ['416-555-0199 24 hours', 'note'],
  ['Mon 9-5 416 555 0199', 'note'],
  ['988 (24/7)', 'note'],
  ['911 room 112', 'note'],
  ['416 555 0199 / 416 555 0200', 'two'],
  ['416 555 0199 or 416 555 0200', 'note'],
  ['0900-1700 hrs 988', 'note ext'],
  ['116 12324/7', 'note'],
  ['06-12 34 56 78', 'hours:06-12'],
  ['416 555 0199 MOBILE', 'note keypad'],
  ['0412 345 678 365 days', 'note'],
  ['13 11 14 24 hrs', 'note'],
  ['06/20 123 4567', 'slash'],
  ['416-555-0199 \u2013 905-555-0123', 'long'],
  // Round 12 (r12-01 and the notes' examples), each with its sentence (round 12 offered buttons for
  // some of these; round 13 offers none).
  ['Mum 416-555-0199', 'note'],
  ['Mum (02) 9876 5432', 'note'],
  ['Mãe (11) 93456-7890', 'note'],
  ['Home: (09) 123 4567', 'note'],
  ['Cell #416-555-0199', 'note'],
  ['Ph#416-555-0199', 'note'],
  ['Mum 02 9876 5432', 'note'],
  ['416 555 0199 Mum', 'note'],
  ['416-555-0199 ext 2041 Mum', 'note'],
  ['416-555-0199 ext 2041#', 'ext'],
  ['416-555-0199 #2041 (work)', 'note'],
  ['0412 345 678#', 'blank:#'],
  ['0412 345 678 ✓', 'note'],
  ['📞 416 555 0199', 'note'],
  ['Lifeline 13 11 14', 'note'],
  ['13 11 14 Lifeline', 'note'],
  ['13 92 76 Yarn', 'note'],
  ['116 123 Samaritans', 'note'],
  ['Crisis line 988', 'note'],
  ['Tel. 030/1234567', 'note'],
  ['0470/12.34.56 Maman', 'note'],
  ['Phone: (02) 9876 5432 Mobile: 0412 345 678', 'note'],
  ['416 555 0199 Mum / 416 555 0200 Dad', 'note'],
  ['416 555 0199 24 hours', 'note'],
  ['Lifeline 13 11 14 (24/7, 365 days)', 'note'],
  ['13 11 14 365 days a year', 'note'],
  ['Room 112 0412 345 678', 'note'],
  ['13 11 14 - room 112', 'note'],
  ['416 555 0199 ramal 2041', 'note ext'],
  ['13 11 14 poste 2041', 'note'],
  ['#31#416 555 0199', 'note'],
  ['*31#416-555-0199', 'note'],
  ['[416] 555 0199', 'note'],
  ['1 800 273 Talk (8255)', 'note keypad'],
  ['1 800 799 Safe (7233)', 'note keypad'],
  ['0 61 51/12 34 56 Maman', 'note'],
  ['Tel. 0 61 51/12 34 56', 'note'],
  ['04 72/12 34 56 privat', 'note'],
  ['Mama 06/12 34 56 78', 'note'],
  ['988 24/7 116 123', 'note'],
  ['416-555-0199,2041 365 days', 'note'],
  ['030 1234567 9:00-17:00', 'note'],
  ['416 555 0199 (9:00)', 'note'],
  ['Mum 91 123 45 67', 'note'],
  ['988 24/7 365', 'note'],
  ['999 (24/7 365)', 'note'],
  ['416 555 0199 !', 'note'],
  ['0800 Lifeline (0800 543 354)', 'note'],
  ['1800 Respect (1800 737 732)', 'note'],
  ['13 Yarn', 'note keypad'],
  ['13 92 Yarn', 'note keypad'],
  ['13 YARN', 'note keypad'],
  ['1300 Mum', 'note keypad'],
  ['116 123 24 hours, 365 days', 'note'],
  ['1-800-273 Talk (8255)', 'note keypad'],
  ['1 800 273 talk (8255)', 'note keypad'],
  ['1 800 273 Talk 8255', 'note keypad'],
  ['1-800-273-Talk (8255)', 'note keypad'],
  ['1 800 656 Hope (4673)', 'note keypad'],
  ['0800, 24 x 7 x 365', 'note'],
  ['800 24x7x365', 'note'],
  ['0 61 51/12 34 56 (Büro)', 'note'],
  ['0 61 51/12 34 56 privat', 'note'],
  ['0 61 51/12 34 56 ab 18 Uhr', 'note'],
  ['0 61 51/12 34 56 x12', 'note'],
  ['0 61 51/12 34 56 (mobil)', 'note'],
  ['04 72/12 34 56 Maman', 'note'],
  ['02 45/12 34 56 (Büro)', 'note'],
  ['0 89/12 34 56 Maman', 'note'],
  ['+49 30/22 33 44 55 Maman', 'note'],
  ['06 64/12 34 567 Maman', 'note'],
  ['0 61 51/12 34 56 ramal 2041', 'note'],
  ['04 72/12 34 56 (Büro)', 'note'],
  ['112 24/7 0412 345 678', 'note'],
  ['911 9/5 416 555 0199', 'note'],
  ['0800 24/7 1111', 'note'],
  ['+44 24/7 20 7946 0958', 'note'],
  ['1 800 24/7 273 8255', 'note'],
  ['911 - 24/7 365', 'note'],
  ['131114 Lifeline', 'note'],
  ['13 11 14 - Lifeline', 'note'],
  ['13 11 14 Lifeline Australia', 'note'],
  ['13 11 14 (Lifeline)', 'note'],
  ['1800 55 1800 Kids Helpline', 'note'],
  ['0800 543 354 Lifeline', 'note'],
  ['416 555 0199 9:00', 'note'],
  ['8:30 416 555 0199', 'note'],
  ['📱 416 555 0199', 'note'],
  ['416 555 0199 ?', 'note'],
  ['{416} 555 0199', 'note'],
  ['<416> 555 0199', 'note'],
  ['#31#0412 345 678', 'note'],
  ['#31# 0412 345 678', 'note'],
  ['+44 20 7946 0958#', 'blank:#'],
  ['06 12 34 56 78#', 'note'],
  ['*416 555 0199', 'note'],
  ['(02) 9876 5432 Mum', 'note'],
  ['Mamá (55) 1234-5678', 'note'],
  ['Mama (22) 123-45-67', 'note'],
  ['Tel (01) 234 5678', 'note'],
  ['Ph (02) 9876 5432', 'note'],
  ['Mum (416) 555-0199', 'note'],
  ['13 11 14 – 24 hours a day, 365 days a year', 'note'],
  ['Lifeline: 13 11 14 – available 365 days a year', 'note'],
  ['13 11 14 [365 days a year]', 'note'],
  ['13 92 76 (24/7, 365 days)', 'note'],
  ['50808 · 0900 – 1700', 'note'],
  ['Phone #416-555-0199', 'note'],
  ['Mom #416-555-0199', 'note'],
  ['#416-555-0199', 'note'],
  ['*416-555-0199', 'note'],
  ['#31#416-555-0199', 'note'],
  ['Ph# (02) 9876 5432', 'note'],
  ['Phone # 416-555-0199', 'note'],
  ['Cell# 416-555-0199', 'note'],
  ['Cell #4165550199', 'note'],
  ['416-555-0199,,2041#', 'ext'],
  ['416-555-0199 x2041#', 'ext'],
  ['416-555-0199 #2041#', 'ext'],
  ['416-555-0199 ext. 2041 #', 'ext'],
  ['Mum 416-555-0199 ext 2041#', 'note'],
  ['0 61 51/12 34 56 mobil', 'note'],
  ['02/12 34 56 78 Maman', 'note'],
  ['0 30/12 34 56 78 (Büro)', 'note'],
  ['06/12 34 56 78', 'slash'],
  ['24/7 416 555 0199', 'note'],
  ['416 555 0199 (24/7)', 'note'],
  // Round 13 (r13-01 and the notes): no button for any of them. Keypad words in or right before a
  // bracket after a toll-free start get the keypad sentence; a note joined to a digit by a mark does not.
  ['1 800 273 Talk (Lifeline)', 'note keypad'],
  ['1 800 273 talk (lifeline)', 'note keypad'],
  ['Call 1 800 273 Talk (Lifeline)', 'note keypad'],
  ['1 800 273 Talk (US)', 'note keypad'],
  ['1 800 273 Talk/Lifeline', 'note keypad'],
  ['1 800 799 Safe (hotline)', 'note keypad'],
  ['1 800 656 Hope (RAINN)', 'note keypad'],
  ['1800 Respect (DV)', 'note keypad'],
  ['0800 Lifeline (NZ)', 'note keypad'],
  ['0800 (LIFELINE)', 'note keypad'],
  ['1 800 273 (TALK)', 'note keypad'],
  ['1-800-273 (TALK)', 'note keypad'],
  ['1-800-273-(TALK)', 'note keypad'],
  ['1 800 273 Talk, Lifeline', 'note keypad'],
  ['1 800 273 TALK (Lifeline)', 'note keypad'],
  ['1 800 273 [TALK]', 'note keypad'],
  ['1 800 273 Talk (', 'note keypad'],
  ['0800 Lifeline', 'note keypad'],
  ['416 555 0199 (MOBILE)', 'note'],
  ['0800 543 354 (Lifeline)', 'note'],
  ['416-555 (HELP)', 'note'],
  ['1 800 273/Talk', 'note'],
  // A short helpline with a time or '*' note: the note's sentence (some digit is in no number).
  ['211 (8:00-20:00)', 'note'],
  ['211 8:30-4:30', 'note'],
  ['311 (9:00-17:00)', 'note'],
  ['116 111 (14:00-20:00)', 'note'],
  ['116 123 (9:00)', 'note'],
  ['13 11 14 (9:00)', 'note'],
  ['988 (9:00-17:00)', 'note'],
  ['988 24*7', 'note'],
  ['988 24\u00d77', 'note'],
  ['1737 (24*7)', 'note'],
  ['911 (24*7)', 'note'],
  ['\ud83d\udcde988 24*7', 'note'],
  ['116 123 24*7', 'note'],
  ['416*555*0199', 'other'],
  ['(011) 4567-8901 365 days', 'note'],
  ['room 112 (011) 4567-8901', 'note'],
  // Round 12 offered a button for these (some wrong: '988 24 hours' gave 'Keep only 988 24'); now the
  // sentence alone. '*67 988' and the like go back to 'other', as '*988' does.
  ['988 24 hours', 'note'],
  ['988 24hrs', 'note'],
  ['988 24 h', 'note'],
  ['988 24 Std.', 'note'],
  ['988 24 ore', 'note'],
  ['211 24 hrs', 'note'],
  ['Crisis line 988 24 hours', 'note'],
  ['911 24 hrs', 'note'],
  ['111 24 hours', 'note'],
  ['1737 24 hours', 'note'],
  ['113 24 uur', 'note'],
  ['142 24 Stunden', 'note'],
  ['988 7 days', 'note'],
  ['911 2 rings', 'note'],
  ['Apt 4 988', 'note'],
  ['Apt 4 - 988', 'note'],
  ['Room 12 911', 'note'],
  ['Room 112 - 988', 'note'],
  ['Room 112 - 011 123 4567', 'note'],
  ['Room 112 612 345 678', 'note'],
  ['116 123 - 365 days', 'note'],
  ['*67741741', 'note'],
  ['*67 988', 'other'],
  ['*67 911', 'other'],
  ['*67988', 'other'],
  ['416-555-0199, 24 hours', 'note'],
  ['416-555-0199, 2nd line', 'note'],
  ['416-555-0199, 2 rings', 'note'],
  ['211, 24 hrs', 'note'],
  ['116 123, 24 hours', 'note'],
  ['Lifeline 13 11 14, 24 hours', 'note'],
  ['0800 1111, 24 hours', 'note'],
  ['(02) 9876 5432; 2 rings', 'note'],
  ['416 555 0199, 3rd floor', 'note'],
  ['(416) 555-0199, 24 hrs', 'note'],
  ['416-555-0199, 1 for English', 'note'],
  ['416-555-0199, 2041 Mum', 'note'],
  ['9.00-17.00: 416 555 0199', 'note'],
  ['0900-1700: 020 7946 0958', 'note'],
  ['Mo-Fr 0800-2000: 030 1234567', 'note'],
  ['030 1234567 [9.00-17.00]', 'note'],
  ['020 7946 0958 \u00b7 9.00-17.00', 'note'],
  ['416.555.0199 9.00-17.00)', 'note'],
  ['416 555 0199 open 9.00-17.00', 'note'],
  ['Mon-Fri 0900-1700 - 3114', 'note'],
  ['Mum 2121-1500', 'note'],
  ['416 555 0199 / 9.00-17.00', 'two'],
  ['020 7946 0958; 0900-1700', 'two'],
  ['0800 111 0 111, 0800-2000', 'two'],
  ['0900-1700: +44 20 7946 0958', 'two'],
  // A bracket with no partner between two numbers, or with hours.
  ['0412 345 678 (02 9876 5432', 'long'],
  ['416 555 0199 (0412 345 678', 'long'],
  ['416 555 0199) 416 555 0200', 'long'],
  ['416 555 0199 (', 'bracket'],
  ['(0049) 62211/12345', 'two'],
  ['(0044) 20 7946 0958/0959', 'two'],
  ['(0049 6221/12345', 'bracket'],
  ['(Mon-Fri 0900-1700) 416 555 0199', 'note'],
  ['416-555-0199 (0900-1700 hours)', 'note'],
  ['+(44 20 7946 0958', 'bracket'],
  ['011 44 20 (7946 0958 Mum', 'note'],
  ['Mum 416 555 0199 (mobile', 'note'],
  ['416-555-0199 (9-5', 'note'],
  ['+1 (416) 555-0199 (988', 'note'],
  // Round 14 (r14-03). One mark, the same each time (not ':'), between every two groups of one number
  // that ends in a group of 3 or more: what to change is the marks ('other'), not a note; with an
  // extension after it too. Not where the last group is shorter ('1737*24*7': a note, 24*7).
  ['1_800_273_8255', 'other'],
  ['+1\u00b7416\u00b7555\u00b70199', 'other'],
  ['+44 \u00b7 20 \u00b7 7946 \u00b7 0958', 'other'],
  ['02*9876*5432', 'other'],
  ['+61\u2022412\u2022345\u2022678', 'other'],
  ['1\u2022800\u2022273\u20228255', 'other'],
  ['+1\u00b7416\u00b7555\u00b70199 ext 12', 'other'],
  ['+1\u2022416\u2022555\u20220199', 'other'],
  ['+353\u00b71\u00b7234\u00b75678', 'other'],
  ['+31\u00b720\u00b7123\u00b74567', 'other'],
  ['0044 \u00b7 20 \u00b7 7946 \u00b7 0958', 'other'],
  ['089*12*34*56*78', 'note'],
  ['+44_20_7946_0958', 'other'],
  ['416\u2022555\u20220199', 'other'],
  ['06\u00b712\u00b734\u00b756\u00b778', 'other'],
  ['1737*24*7', 'note'],
  ['90101*24*7', 'note'],
  ['173724 * 7', 'note'],
  ['9:001393', 'note'],
  ['1700:0', 'note'],
  ['4165550199*2041', 'note ext'],
  ['+49\u00b730\u00b71234567', 'note'],
  // Brackets that do not pair up, where the field is one number without them: say so.
  ['(416 555-0199', 'bracket'],
  ['416) 555-0199', 'bracket'],
  ['+1 (416 555 0199', 'bracket'],
  ['+1 (416) 555-0199)', 'bracket'],
  ['+44 (0 20 7946 0958', 'bracket'],
  ['(02) 9876 5432)', 'bracket'],
  ['(416', 'bracket'],
  ['+1 (416', 'bracket'],
  ['416-555-0199 (ext. 2041', 'bracket'],
  ['416-555-0199 ext. 2041)', 'bracket'],
  ['((416) 555 0199', 'bracket'],
  // (Not where it would not be one number even so: a note, or brackets that pair up, nested.)
  ['Mum 416 555 0199 (mobile', 'note'],
  ['416-555-0199 (9-5', 'note'],
  ['((416)) 555 0199', 'other'],
  // An extension's mark at the end with no digits after it, after one number: say the extension has none.
  ['416-555-0199,', 'blank:comma'],
  ['416 555 0199;', 'blank:semicolon'],
  ['416-555-0199 x', 'blank:x'],
  ['416-555-0199 ext', 'blank:ext'],
  ['416-555-0199 ext.', 'blank:ext'],
  ['416 555 0199 #', 'blank:#'],
  ['416-555-0199,,', 'blank:comma'],
  ['416-555-0199, ext.', 'blank:ext'],
  ['416-555-0199 Ext #:', 'blank:ext'],
  ['416-555-0199 extension', 'blank:ext'],
  ['416-555-0199 ext no.', 'blank:ext'],
  ['416-555-0199 X.', 'blank:x'],
  ['988,', 'blank:comma'],
  // (Not after an extension, or after something that is not one number.)
  ['416-555-0199 ext 2041#', 'ext'],
  ['416-555-0199,2041#', 'ext'],
  ['416-555-0199 ext 2041,', 'ext'],
  ['24 x', 'note'],
  ['416-555-0199, ,', 'note'],
  ['416 555 0199 Mum,', 'note'],
  // Round 15 (r15-04, the notes' R1). The bracket's sentence only where the bracket with no partner is
  // the number's own: at the start or after a country or exit code alone, last, opening an extension,
  // after the first group alone, after a pair, closing an extension.
  ['+1 416 555 0199 (', 'bracket'],
  ['416-555-0199 (x2041', 'bracket'],
  ['8 (495 123-45-67', 'bracket'],
  ['0049 (6221 12345', 'bracket'],
  ['+1 416) 555 0199', 'bracket'],
  ['(416)) 555 0199', 'bracket'],
  ['416-555-0199,2041)', 'bracket'],
  // (A note's, of digits alone, in a bracket left open or closing one never opened: the note's sentence,
  // as before round 14; closing it would dial the note with the number.)
  ['416-555-0199 (0900-1700', 'note'],
  ['416-555-0199 (2041', 'note'],
  ['0412 345 678 (9.00-17.00', 'note'],
  ['416-555-0199 (24', 'note'],
  ['988 (24', 'note'],
  ['13 11 14 (24', 'note'],
  ['(416) 555-0199 (24', 'note'],
  ['116 123 (24', 'note'],
  ['116 123 (24 ', 'note'],
  ['416 555 0199 (1', 'note'],
  ['416 555 0199 (0900-1700', 'note'],
  ['0800 1111 (24', 'note'],
  // (R2) An extension's mark at the end with nothing after it: named as written, whatever is before it.
  ['416-555-0199 2041 #', 'blank:#'],
  ['416-555-0199 2041x', 'blank:x'],
  ['416-555-0199 2041,', 'blank:comma'],
  ['+44 20 7946 0958 123;', 'blank:semicolon'],
  ['+44 20 7946 0958 #', 'blank:#'],
  ['416-555-0199 ext x', 'blank:ext'],
  ['416-555-0199;;', 'blank:semicolon'],
  ['416-555-0199,;', 'blank:semicolon'],
  ['416-555-0199, x', 'blank:x'],
  ['416-555-0199 X.#', 'blank:x'],
  // Round 16 (r16-01, the notes' X1). Brackets that do not pair up, where the field is one number
  // without them but the bracket is not the number's own: the bracket with no partner named, never
  // asked to be closed. (a) What said 'use only digits…', each piece a number of fewer than 7 digits.
  ['416-555-(0199', 'stray:('],
  ['416 555) 0199', 'stray:)'],
  ['0412 (345 678', 'stray:('],
  ['0800 (1111', 'stray:('],
  ['116 123)', 'stray:)'],
  ['13 11 14)', 'stray:)'],
  ['911 988)', 'stray:)'],
  ['988 24)', 'stray:)'],
  ['416 555 (0199', 'stray:('],
  ['416-555)-0199', 'stray:)'],
  ['416 555) (0199', 'stray:both'],
  ['0412 (345 (678', 'stray:both'],
  ['116 123))', 'stray:both'],
  // (b) One ')' at the end, no '(', after one number (what said 'keep only the phone number'), but not
  // after opening hours: those keep the note's sentence ('9.00-17.00)', '416-555-0199 0900-1700)').
  ['416-555-0199)', 'stray:)'],
  ['0412 345 678)', 'stray:)'],
  ['06221 12345)', 'stray:)'],
  ['+55-11-93456-7890)', 'stray:)'],
  ['02-8123-4567)', 'stray:)'],
  ['416-555-0199 )', 'stray:)'],
  ['416-555-0199 2041)', 'stray:)'],
  ['416-555-0199 24)', 'stray:)'],
  ['070-123) 45 67)', 'stray:both'],
  ['416-555-0199 0900-1700)', 'note'],
  ['9.00-17.00)', 'note'],
  ['416-555-0199 8.30-16.30)', 'note'],
  // (Every other input as before: the bracket's sentence for the number's own, the note's for a note's.)
  ['416-555-(0199))', 'bracket'],
  ['416) 555-0199', 'bracket'],
  ['4165550199)', 'bracket'],
  ['+1 416)', 'bracket'],
  ['416*555)', 'other'],
  // Round 17 (r17-04, the notes' AI). Opening hours are times on the quarter hour: a ')' after a
  // number's dashed groups that only look like times names the bracket, as after any number.
  ['0800-1111)', 'stray:)'],
  ['0800-0113)', 'stray:)'],
  ['+55 21 2234-1050)', 'stray:)'],
  ['2234-1050)', 'stray:)'],
  ['00 31 1012-0456)', 'stray:)'],
  ['0800-1111 )', 'stray:)'],
  // (Times on the quarter hour keep the note's sentence: closing their bracket would dial the hours.)
  ['0900-1700)', 'note'],
  ['8.30-16.30)', 'note'],
  ['416-555-0199 0815-1645)', 'note'],
  // A space the bracket leaves at the end, after an extension, or at the start before a '+': the field
  // is one number without it, and the bracket closes the extension, or opens the field, so it is the
  // number's own: the bracket's sentence, as without the space.
  ['416-555-0199 ext. 2041 )', 'bracket'],
  ['416-555-0199 x123 )', 'bracket'],
  ['416-555-0199 #2041 )', 'bracket'],
  ['+49 0151 12345678 ext 12 )', 'bracket'],
  ['416-555-0199 ext 12 (', 'bracket'],
  ['( +44 20 7946 0958', 'bracket'],
];
const messageFor = kind => (kind.startsWith('note') ? noteMessage(/ ext/.test(kind), / keypad/.test(kind)) : kind.startsWith('hours:') ? hoursMessage(kind.slice(6))
  : kind.startsWith('blank:') ? blankMessage(kind.slice(6)) : kind.startsWith('stray:') ? strayMessage(kind.slice(6)) : MESSAGES[kind]);
{
  const wrong = [];
  for (const [raw, kind] of INVALID) {
    const want = messageFor(kind);
    const r = phone.readDial(raw);
    if (!r || r.ok || phone.dialProblem(raw) !== want || phone.canDial(raw) || phone.telHref(raw) !== '' || phone.showDial(raw) !== ''
      || Object.keys(r).sort().join() !== READING_KEYS) {
      wrong.push(`${JSON.stringify(raw)} -> ${phone.telHref(raw) || 'no link'}, "${phone.dialProblem(raw)}" ${JSON.stringify(r)}, not "${want}"`);
    }
  }
  check(`each of ${INVALID.length} inputs that are not one number is not dialled, and Settings says the first thing wrong in one sentence, with nothing to put in the field's place`, wrong.length === 0, wrong.join('; '));
  // Round 13: phone.ts has nothing for Settings to offer ('Keep only …', 'Use …'): no such function,
  // and nothing in a reading but what is wrong.
  const offers = Object.keys(phone).filter(k => !['normalise', 'readDial', 'canDial', 'telHref', 'showDial', 'dialProblem', 'dialUnfinished'].includes(k));
  check("phone.ts offers nothing in the field's place: it exports only normalise, readDial, canDial, telHref, showDial, dialProblem and (round 14, for Settings' pause while typing) dialUnfinished (no dialKeep)", offers.length === 0, offers.join(', '));
  // The sentence never names a part of the field to delete: no quote, but the hours question's own group.
  const quoting = INVALID.filter(([raw, kind]) => !kind.startsWith('hours:') && /["\u201c\u201d]/.test(phone.dialProblem(raw))).map(([raw]) => JSON.stringify(raw));
  check('no sentence quotes a part of the field (the hours question names only its group)', quoting.length === 0, quoting.join(', '));
  // The round-12 notes' examples (B4, B5), each with its sentence.
  const examples = [
    ['Mum 416-555-0199', 'note'], ['Mum (02) 9876 5432', 'note'], ['Mãe (11) 93456-7890', 'note'],
    ['Home: (09) 123 4567', 'note'], ['Cell #416-555-0199', 'note'], ['Ph#416-555-0199', 'note'],
    ['Mum 02 9876 5432', 'note'], ['416 555 0199 Mum', 'note'], ['416-555-0199 ext 2041 Mum', 'note'],
    ['416-555-0199 ext 2041#', 'ext'], ['416-555-0199,2041#', 'ext'],
    ['416-555-0199 #2041 (work)', 'note'], ['0412 345 678#', 'blank:#'], ['0412 345 678 \u2713', 'note'],
    ['\ud83d\udcde 416 555 0199', 'note'], ['Lifeline 13 11 14', 'note'], ['13 11 14 Lifeline', 'note'],
    ['13 92 76 Yarn', 'note'], ['116 123 Samaritans', 'note'], ['Tel. 030/1234567', 'note'],
    ['0470/12.34.56 Maman', 'note'], ['Phone: (02) 9876 5432 Mobile: 0412 345 678', 'note'],
    ['416 555 0199 Mum / 416 555 0200 Dad', 'note'], ['416 555 0199 / 416 555 0200', 'two'],
    ['416 555 0199 24 hours', 'note'], ['988 (24/7)', 'note'], ['Lifeline 13 11 14 (24/7, 365 days)', 'note'], ['13 11 14 365 days a year', 'note'],
    ['13 11 14 24 hrs', 'note'], ['0412 345 678 365 days', 'note'], ['Room 112 0412 345 678', 'note'], ['13 11 14 - room 112', 'note'],
    ['911 room 112', 'note'], ['416 555 0199 ramal 2041', 'note ext'], ['13 11 14 poste 2041', 'note'], ['#31#416 555 0199', 'note'],
    ['*31#416-555-0199', 'note'], ['[416] 555 0199', 'note'], ['*67 416 555 0199', 'note'], ['1 800 273 Talk (8255)', 'note keypad'],
    ['1 800 799 Safe (7233)', 'note keypad'], ['1 800 4 A CHILD', 'note keypad'], ['1-866-4-U-TREVOR', 'note keypad'],
    ['0 61 51/12 34 56 Maman', 'note'], ['Tel. 0 61 51/12 34 56', 'note'], ['04 72/12 34 56 privat', 'note'], ['Mama 06/12 34 56 78', 'note'],
    ['988 24/7 116 123', 'note'], ['416-555-0199,2041 365 days', 'note'], ['030 1234567 9:00-17:00', 'note'], ['416 555 0199 (9:00)', 'note'],
    ['416 555 0199 24*7', 'note'], ['06 12 34 56 78 Maman', 'note'], ['Mum 91 123 45 67', 'note'], ['0 61 51/12 34 56', 'slash'],
    ['988 24/7 365', 'note'], ['999 (24/7 365)', 'note'], ['416 555 0199 !', 'note'], ['((416)) 555 0199', 'other'],
    ['++1 416 555 0199', 'other'], ['416_555_0199', 'other'], ['1-800-273 Talk (8255)', 'note keypad'], ['1 800 273 talk (8255)', 'note keypad'],
    ['1 800 273 Talk 8255', 'note keypad'], ['1 800 656 Hope (4673)', 'note keypad'], ['0800 Lifeline (0800 543 354)', 'note'],
    ['1800 Respect (1800 737 732)', 'note'], ['13 Yarn', 'note keypad'], ['13 92 Yarn', 'note keypad'], ['13 YARN', 'note keypad'],
    ['1300 Mum', 'note keypad'], ['13 11 14 1 for counselling', 'note keypad'], ['(11) 3456-7890 ramal 2041', 'note ext'],
    ['+81 3-1234-5678 \u5185\u7dda204', 'note ext'], ['416-555-0199 then dial 2041', 'note ext'], ['0412 345 678 room 911', 'note ext']];
  const missing = examples.filter(e => !INVALID.some(row => JSON.stringify(row) === JSON.stringify(e))).map(([raw]) => JSON.stringify(raw));
  check("the round-12 notes' examples are in the table with their sentences ('1 800 273 Talk (8255)' with the keypad one)", missing.length === 0, missing.join(', '));
  // The round-13 notes' and r13-01's inputs (C1, C2, C3 and the round-12 button inputs), each with its sentence.
  const r13 = [
    ['1 800 273 Talk (Lifeline)', 'note keypad'], ['1 800 273 talk (lifeline)', 'note keypad'], ['Call 1 800 273 Talk (Lifeline)', 'note keypad'],
    ['1 800 273 Talk (US)', 'note keypad'], ['1 800 799 Safe (hotline)', 'note keypad'], ['1 800 656 Hope (RAINN)', 'note keypad'], ['1800 Respect (DV)', 'note keypad'],
    ['0800 Lifeline (NZ)', 'note keypad'], ['0800 (LIFELINE)', 'note keypad'], ['1 800 273 (TALK)', 'note keypad'], ['1-800-273 (TALK)', 'note keypad'],
    ['1-800-273-(TALK)', 'note keypad'], ['416-555-0199(cell)', 'note'], ['416 555 0199 (MOBILE)', 'note'], ['13 11 14 (Lifeline)', 'note'],
    ['0800 543 354 (Lifeline)', 'note'], ['1 800 273 TALK (Lifeline)', 'note keypad'], ['0800 Lifeline (0800 543 354)', 'note'], ['416-555 (HELP)', 'note'],
    ['211 (8:00-20:00)', 'note'], ['211 8:30-4:30', 'note'], ['311 (9:00-17:00)', 'note'], ['116 111 (14:00-20:00)', 'note'], ['116 123 (9:00)', 'note'],
    ['13 11 14 (9:00)', 'note'], ['988 (9:00-17:00)', 'note'], ['988 24*7', 'note'], ['988 24\u00d77', 'note'], ['1737 (24*7)', 'note'], ['911 (24*7)', 'note'],
    ['\ud83d\udcde988 24*7', 'note'], ['416_555_0199', 'other'], ['416*555*0199', 'other'], ['((416)) 555 0199', 'other'], ['++1 416 555 0199', 'other'],
    ['*988', 'other'], ['#988', 'other'], ['2041#', 'blank:#'], ['#2041', 'other'],
    ['988 24 hours', 'note'], ['211 24 hrs', 'note'], ['Apt 4 988', 'note'], ['*67 988', 'other'], ['Room 112 - 988', 'note'], ['116 123 - 365 days', 'note'],
    ['416-555-0199, 24 hours', 'note'], ['416-555-0199, 2nd line', 'note'], ['211, 24 hrs', 'note'], ['9.00-17.00: 416 555 0199', 'note'],
    ['0900-1700: 020 7946 0958', 'note'], ['020 7946 0958; 0900-1700', 'two'], ['Mon-Fri 0900-1700 - 3114', 'note'], ['0412 345 678 (02 9876 5432', 'long'],
    ['416 555 0199) 416 555 0200', 'long'], ['(Mon-Fri 0900-1700) 416 555 0199', 'note'], ['Mum (02) 9876 5432', 'note']];
  const missing13 = r13.filter(e => !INVALID.some(row => JSON.stringify(row) === JSON.stringify(e))).map(([raw]) => JSON.stringify(raw));
  check("the round-13 notes' inputs are in the table with their sentences: keypad words in or before a bracket ('1 800 273 Talk (Lifeline)', '0800 (LIFELINE)') the keypad one; a short helpline with a time note ('211 (8:00-20:00)', '988 24*7') the note's; '*988' and '*67 988' 'other'; round 12's button inputs ('988 24 hours', '9.00-17.00: 416 555 0199') the sentence alone",
    missing13.length === 0, missing13.join(', '));
  // Round 14 (r14-03 and the notes' I2-I4), each with its sentence.
  const r14 = [
    ['1_800_273_8255', 'other'], ['+1\u00b7416\u00b7555\u00b70199', 'other'], ['+44 \u00b7 20 \u00b7 7946 \u00b7 0958', 'other'], ['02*9876*5432', 'other'],
    ['+61\u2022412\u2022345\u2022678', 'other'], ['1\u2022800\u2022273\u20228255', 'other'], ['+1\u00b7416\u00b7555\u00b70199 ext 12', 'other'], ['1737*24*7', 'note'],
    ['(416 555-0199', 'bracket'], ['416) 555-0199', 'bracket'], ['+1 (416 555 0199', 'bracket'], ['+1 (416) 555-0199)', 'bracket'], ['+44 (0 20 7946 0958', 'bracket'],
    ['(02) 9876 5432)', 'bracket'], ['416-555-0199,', 'blank:comma'], ['416 555 0199;', 'blank:semicolon'], ['416-555-0199 x', 'blank:x'], ['416-555-0199 ext', 'blank:ext'],
    ['416-555-0199 ext.', 'blank:ext'], ['416 555 0199 #', 'blank:#'], ['(0049) 62211/12345', 'two'], ['(0044) 20 7946 0958/0959', 'two']];
  const missing14 = r14.filter(e => !INVALID.some(row => JSON.stringify(row) === JSON.stringify(e))).map(([raw]) => JSON.stringify(raw));
  check("round 14's inputs are in the table with their sentences: one mark between every two groups of one number ('1_800_273_8255', '+1\u00b7416\u00b7555\u00b70199', with an extension too) 'other', '1737*24*7' still the note's; brackets that do not pair up where the field is one number without them ('(416 555-0199', '+1 (416) 555-0199)') 'a bracket is missing or extra'; an extension's mark with no digits after one number ('416-555-0199,', '416-555-0199 ext.', '416 555 0199 #') a sentence of its own (since round 15 naming the mark: 'nothing comes after the comma at the end'); '(0049) 62211/12345' and '(0044) 20 7946 0958/0959' still two numbers",
    missing14.length === 0, missing14.join(', '));
  // Round 15 (r15-04 and the notes' R1-R3), each with its sentence.
  const r15 = [
    ['416-555-0199 (0900-1700', 'note'], ['416-555-0199 (2041', 'note'], ['988 (24', 'note'], ['13 11 14 (24', 'note'], ['(416) 555-0199 (24', 'note'],
    ['116 123 (24', 'note'], ['+1 (416) 555-0199 (988', 'note'], ['416.555.0199 9.00-17.00)', 'note'], ['416 555 0199 (1', 'note'],
    ['0412 345 678 (9.00-17.00', 'note'], ['416-555-0199 (24', 'note'],
    ['(416 555-0199', 'bracket'], ['416) 555-0199', 'bracket'], ['+1 (416 555 0199', 'bracket'], ['+1 (416) 555-0199)', 'bracket'], ['+44 (0 20 7946 0958', 'bracket'],
    ['(02) 9876 5432)', 'bracket'], ['416 555 0199 (', 'bracket'], ['416-555-0199 (ext. 2041', 'bracket'], ['416-555-0199 (x2041', 'bracket'], ['416-555-0199 ext. 2041)', 'bracket'],
    ['(416)) 555 0199', 'bracket'], ['+(44 20 7946 0958', 'bracket'],
    ['416-555-0199 2041#', 'blank:#'], ['416-555-0199 2041 #', 'blank:#'], ['416-555-0199 2041x', 'blank:x'], ['416-555-0199 2041,', 'blank:comma'],
    ['+44 20 7946 0958 123;', 'blank:semicolon'], ['0412 345 678#', 'blank:#'], ['+44 20 7946 0958 #', 'blank:#'], ['416-555-0199,', 'blank:comma'],
    ['416-555-0199 ext.', 'blank:ext'], ['2041#', 'blank:#'],
    ['416 555 0199 ramal 2041', 'note ext'], ['(11) 3456-7890 ramal 2041', 'note ext'], ['416-555-0199 then dial 2041', 'note ext']];
  const missing15 = r15.filter(e => !INVALID.some(row => JSON.stringify(row) === JSON.stringify(e))).map(([raw]) => JSON.stringify(raw));
  check("round 15's inputs are in the table with their sentences: a note of digits in a bracket left open or closing one never opened ('416-555-0199 (0900-1700', '988 (24', '416.555.0199 9.00-17.00)') the note's, the bracket's only for the number's own bracket (round 14's examples, '416 555 0199 (', '(ext. 2041', 'ext. 2041)'); an extension's mark with nothing after it named as written, with digits before it too ('416-555-0199 2041#': 'nothing comes after the # at the end'); the extension advice with a comma ('416-555-0199,2041')",
    missing15.length === 0, missing15.join(', '));
  // Round 16 (r16-01 and the notes' X1-X3), each with its sentence. ('416-555-0199 24)', the note's in
  // round 15, is now X1 (b)'s, as '988 24)' is.)
  const r16 = [
    ['416-555-(0199', 'stray:('], ['416 555) 0199', 'stray:)'], ['0412 (345 678', 'stray:('], ['0800 (1111', 'stray:('], ['116 123)', 'stray:)'],
    ['13 11 14)', 'stray:)'], ['911 988)', 'stray:)'], ['988 24)', 'stray:)'],
    ['416-555-0199)', 'stray:)'], ['0412 345 678)', 'stray:)'], ['06221 12345)', 'stray:)'], ['+55-11-93456-7890)', 'stray:)'], ['02-8123-4567)', 'stray:)'],
    ['416-555-0199 0900-1700)', 'note'], ['416-555-0199 2041)', 'stray:)'],
    ['416-555-0199 (0900-1700', 'note'], ['988 (24', 'note'], ['9.00-17.00)', 'note'],
    ['(416 555-0199', 'bracket'], ['(02) 9876 5432)', 'bracket'], ['+1 (416) 555-0199)', 'bracket'], ['416) 555-0199', 'bracket']];
  const missing16 = r16.filter(e => !INVALID.some(row => JSON.stringify(row) === JSON.stringify(e))).map(([raw]) => JSON.stringify(raw));
  check("round 16's inputs are in the table with their sentences: brackets that do not pair up, the field one number without them, where the sentence was 'use only digits…' ('416-555-(0199', '116 123)', '911 988)') or one ')' ends one number ('416-555-0199)', '06221 12345)'), say which bracket has no partner ('the ) has no ( to go with it'); a note's bracket ('416-555-0199 (0900-1700', '988 (24', '9.00-17.00)', '416-555-0199 0900-1700)') the note's sentence, and the number's own ('(416 555-0199', '416) 555-0199') the bracket's, as before",
    missing16.length === 0, missing16.join(', '));
  // Round 17 (r17-04 and the notes' AI1-AI3), each with its sentence.
  const r17 = [
    ['0800-1111)', 'stray:)'], ['0800-0113)', 'stray:)'], ['+55 21 2234-1050)', 'stray:)'], ['2234-1050)', 'stray:)'], ['00 31 1012-0456)', 'stray:)'],
    ['416-555-0199 ext. 2041 )', 'bracket'], ['416-555-0199 x123 )', 'bracket'], ['416-555-0199 #2041 )', 'bracket'], ['+49 0151 12345678 ext 12 )', 'bracket'],
    ['9.00-17.00)', 'note'], ['0900-1700)', 'note'], ['8.30-16.30)', 'note'], ['416-555-0199 0900-1700)', 'note'], ['416.555.0199 9.00-17.00)', 'note']];
  const missing17 = r17.filter(e => !INVALID.some(row => JSON.stringify(row) === JSON.stringify(e))).map(([raw]) => JSON.stringify(raw));
  check("round 17's inputs are in the table with their sentences: a ')' after a number whose dashed groups only look like times ('0800-1111)', '0800-0113)', '+55 21 2234-1050)', '00 31 1012-0456)') names the bracket ('the ) has no ( to go with it'); a ' )' after an extension ('416-555-0199 ext. 2041 )', '+49 0151 12345678 ext 12 )') the bracket's sentence, as without the space; opening hours on the quarter hour ('9.00-17.00)', '0900-1700)', '8.30-16.30)', '416-555-0199 0900-1700)') the note's, as before",
    missing17.length === 0, missing17.join(', '));
  // (X1) The sentence never asks for the bracket's partner: doing so would invite closing a note's.
  const partner = [...new Set(INVALID.filter(([, kind]) => kind.startsWith('stray:')).map(([raw]) => phone.dialProblem(raw)))]
    .filter(t => { const rest = t.replace(/the [()] has no [()] to go with it/, ''); return /[()]/.test(rest) || /\b(?:add|close|closing)\b/i.test(rest); });
  check("(round 16) the sentence for brackets that do not pair up names the one with no partner and never asks to add the other ('the ( has no ) to go with it. Check the number, and put any note, such as opening hours, in the Name field.')",
    partner.length === 0 && INVALID.filter(([, kind]) => kind.startsWith('stray:')).length >= 20, partner.join(' | '));
  // (R3) No sentence asks for letters the phone keypad can't type: none but the keypad one (about
  // letters already in the field) and the blank one for a word already there names a word to type.
  const letters = [...new Set(INVALID.map(([raw]) => phone.dialProblem(raw)))]
    .map(t => t.replace(' If letters are part of the number (1-800-273-TALK), type their keypad digits instead.', '').replace(/nothing comes after the (?:ext|x) at the end.*$/, ''))
    .filter(t => /\b(?:ext|x)\b|\d\s*(?:ext|x)\s*\d/i.test(t));
  check("(round 15) no sentence's example or advice needs letters the phone keypad can't type ('like 416-555-0199,2041', 'put a comma before the extension's digits'), but where the word is in the field already", letters.length === 0, letters.join(' | '));
  // (R2) Doing what the sentence says gives a number that dials with the extension after the pause, or
  // without it.
  const follow = [];
  for (const n of ['416-555-0199', '+1 416 555 0199', '0412 345 678', '988']) for (const e of ['2041', '123']) {
    for (const [which, mark, fix] of [['#', '#', ' #'], ['#', ' #', ' #'], ['comma', ',', ','], ['semicolon', ';', ';'], ['x', 'x', ' x'], ['x', ' x', ' x'], ['ext', ' ext', ' ext '], ['ext', ' ext.', ' ext. ']]) {
      const raw = `${n} ${e}${mark}`, want = `tel:${n.replace(/[^\d+]/g, '')},${e}`;
      if (phone.dialProblem(raw) !== blankMessage(which)) follow.push(`${JSON.stringify(raw)} says "${phone.dialProblem(raw)}"`);
      else if (phone.telHref(`${n}${fix}${e}`) !== want) follow.push(`${JSON.stringify(`${n}${fix}${e}`)} dials ${phone.telHref(`${n}${fix}${e}`) || 'nothing'}, not ${want}`);
      else if (phone.telHref(n) !== `tel:${n.replace(/[^\d+]/g, '')}`) follow.push(`${JSON.stringify(n)} does not dial`);
    }
  }
  check("(round 15) an extension's digits written before a mark at the end ('416-555-0199 2041#', '0412 345 678 123;', '988 2041 ext.') are told to go after it, and so written they dial after the pause, and without the mark the number dials", follow.length === 0, follow.join('; '));
  const dialled = ['0032 470/12.34.56', '0032 (0)470/12.34.56', '0049 6221/12345', '0043 664/1234567', '(0049) 6221/12345', '(0032) 470/12.34.56', '(0043) 664/1234567',
    '(00 49) 6221/12345', '(011 49) 6221/12345', '(011) 4567-8901', '(00) 49 6221/12345', '(00)44 7700/900123', '(00) 32 470/12.34.56', '(00-351) 912/345 678',
    '(00.44) 7700/900123', '(011-1) 416/555-0199', '(011-49) 6221/12345', '(00)49 (0)6221/12345', '(00)43 664/1234567', '(0118) 496/0000']
    .filter(w => !VALID.some(([raw, tel]) => raw === w && phone.telHref(w) === tel));
  check("the round-12 to round-14 '/' numbers after an exit code, bare or in brackets ('0032 470/12.34.56', '(0049) 6221/12345', '(011 49) 6221/12345', '(00) 49 6221/12345', '(00-351) 912/345 678', '(011-49) 6221/12345'), are in the table of numbers dialled, and '(011) 4567-8901' and '(0118) 496/0000' as they were", dialled.length === 0, dialled.join(', '));
  // Round 14 (I5): while the field is typed in, Settings holds the sentence for what more typing may
  // still make one number. Typing any of the numbers above that dial, a character at a time, never
  // comes to a value that is neither one number nor such a start; and these hold, or not, as listed.
  const onTheWay = [];
  for (const [raw] of VALID) {
    const cps = [...raw];
    for (let i = 1; i < cps.length; i++) {
      const p = cps.slice(0, i).join(''), r = phone.readDial(p);
      if (r && !r.ok && !phone.dialUnfinished(p)) {
        onTheWay.push(`${JSON.stringify(raw)} at ${JSON.stringify(p)} (${r.problem})`);
        break;
      }
    }
  }
  check(`typing each of the ${VALID.length} numbers that dial, a character at a time, Settings says nothing is wrong on the way: each value before the last is one number, empty, or one that more typing may still make one (dialUnfinished)`,
    onTheWay.length === 0, onTheWay.slice(0, 12).join('; '));
  const UNFINISHED = ['4', '41', '+', '+4', '(', '(4', '(41', '(416', '(416 555-0199', '+1 (', '+1 (41', '+1 (416', '+1 (416) 555-0199 (', '+44 (0', '+44 (0)', '416-555-0199 (ext. 20',
    '416-555-0199,', '416-555-0199,,2,', '416-555-0199 e', '416-555-0199 ex', '416-555-0199 ext', '416-555-0199 ext.', '416-555-0199 ext n', '416-555-0199 exte', '416-555-0199 extensio',
    '416-555-0199 x', '416-555-0199 #', '416-555-0199, e', '030/', '0470/12.3', '0032 470/', '+49 (0)6221/1', '03\u30fc', ')', 'Mum (', 'Mum 416 555 0199 (mobile'];
  const FINISHED = ['416 555 0199 Mum', '416) 555-0199', '+1 (416) 555-0199)', '(02) 9876 5432)', '416 555 0199 / 416 555 0200', 'Mum', 'M', '416_555_0199', '1-800-273-TALK',
    '416-555-0199 ext 2041 Mum', '416-555-0199 ext 2041#', '+1\u00b7416\u00b7555\u00b70199', '416-555-0199 24/7', '0 61 51/12 34 56', '1234567890123456789012', '416 555 0199 home',
    '416-555-0199 (Mon-Fri)', '((416)) 555 0199', '*988', '416 555 0199 / 4'];
  const wrongHold = [...UNFINISHED.filter(v => !phone.dialUnfinished(v)).map(v => `${JSON.stringify(v)} not held`),
    ...FINISHED.filter(v => phone.dialUnfinished(v)).map(v => `${JSON.stringify(v)} held`),
    ...[...VALID.map(([raw]) => raw), '', '  '].filter(v => phone.dialUnfinished(v)).map(v => `${JSON.stringify(v)} held, but it dials or is empty`)];
  check(`while typing, Settings holds the sentence for ${UNFINISHED.length} values more typing may still make one number (fewer than 3 digits, a '(' still open, a '/' or an extension's mark waiting for its digits, the start of an extension word: '(416', '+44 (0', '416-555-0199,', '416-555-0199 ex', '030/'), not for ${FINISHED.length} it can't ('416 555 0199 Mum', '416) 555-0199', two numbers), nor for any that dials`,
    wrongHold.length === 0, wrongHold.join('; '));
  check("the trusted contact seeded in the app's tests, '+1 (416) 555-0199 ext. 2041', is one number",
    phone.telHref('+1 (416) 555-0199 ext. 2041') === 'tel:+14165550199,2041' && phone.showDial('+1 (416) 555-0199 ext. 2041') === '+1 (416) 555-0199, then extension 2041');
}

// ── 3. The old generator of every way of writing a person's mobile and landline in 31 countries,
// and the helplines (tests/web/dial-variants.cjs until round 9), as inputs. Each number is written:
// - at home: groups apart by spaces, dashes, dots or nothing, the area code (with the trunk 0 or 1,
//   where there is one) in brackets or not;
// - from abroad: after '+', '00', or another country's exit code (011, 0011, 010, 001), with
//   spaces, dashes, dots, brackets round the area code or none, and, where numbers have a trunk 0,
//   that 0 written after the country code as people do ('+44 (0)20', '+44 (0) 20', '+44 020',
//   '+44 0 20', '+44 (020)').
// Then each is followed by a note: opening hours after a comma, a semicolon, a dash, in brackets or
// on their own, a name, a word in brackets, or an extension; each has every one of those hours
// before it, or a name or an address. Then two numbers in one field, after a space, a comma, a
// slash, 'or', '&' or ';'. So are the helplines and short codes.
// [country, country code, trunk prefix ('' where there is none, '-' where numbers keep their 0 after
// the country code), [mobile, landline]]. A number is [area (or first group), [other groups], other
// ways its groups are written].
const PLACES = [
  ['Canada and the US', '1', '1', [['416', ['555', '0199']], ['647', ['555', '0123']]]],
  ['United Kingdom', '44', '0', [['7700', ['900123'], [['900', '123']]], ['20', ['7946', '0958']],
    ['113', ['496', '0000']], ['114', ['496', '0000']], ['115', ['496', '0000']], ['116', ['496', '0000']]]],
  ['Ireland', '353', '0', [['87', ['123', '4567']], ['1', ['234', '5678']]]],
  ['Australia', '61', '0', [['412', ['345', '678']], ['2', ['9876', '5432']]]],
  ['New Zealand', '64', '0', [['21', ['123', '4567']], ['9', ['123', '4567']]]],
  ['France', '33', '0', [['6', ['12', '34', '56', '78']], ['1', ['23', '45', '67', '89']]]],
  ['Germany', '49', '0', [['151', ['12345678'], [['1234', '5678']]], ['30', ['12345678'], [['1234', '5678']]], ['89', ['123', '456', '07']]]],
  ['Netherlands', '31', '0', [['6', ['12345678']], ['20', ['123', '4567']], ['10', ['412', '0456']]]],
  ['Spain', '34', '', [['612', ['34', '56', '78'], [['345', '678']]], ['91', ['123', '45', '67']]]],
  ['Italy', '39', '-', [['333', ['123', '4567']], ['06', ['6982', '1234']]]],
  ['Belgium', '32', '0', [['470', ['12', '34', '56']], ['2', ['123', '45', '67']], ['10', ['12', '03', '45']]]],
  ['Switzerland', '41', '0', [['79', ['123', '45', '67']], ['44', ['123', '45', '67']]]],
  ['Austria', '43', '0', [['664', ['1234567']], ['1', ['234', '5678']]]],
  ['Sweden', '46', '0', [['70', ['123', '45', '67']], ['8', ['123', '456', '78']]]],
  ['Norway', '47', '', [['412', ['34', '567']], ['22', ['12', '34', '56']]]],
  ['Denmark', '45', '', [['20', ['12', '34', '56']], ['33', ['12', '34', '56']]]],
  ['Finland', '358', '0', [['40', ['123', '4567']], ['9', ['1234', '5678']]]],
  ['Poland', '48', '', [['512', ['345', '678']], ['22', ['123', '45', '67']]]],
  ['Portugal', '351', '', [['912', ['345', '678']], ['21', ['123', '4567']]]],
  ['Greece', '30', '', [['694', ['123', '4567']], ['21', ['0123', '4567']]]],
  ['Hungary', '36', '06', [['20', ['123', '4567']], ['1', ['234', '5678']]]],
  ['Russia', '7', '8', [['912', ['345', '67', '89']], ['495', ['123', '12', '12'], [['123', '12-12']]]]],
  ['Mexico', '52', '', [['55', ['1234', '5678']], ['33', ['1234', '5678']]]],
  ['Japan', '81', '0', [['90', ['1234', '5678']], ['3', ['1234', '5678']], ['11', ['234', '0567']]]],
  ['Indonesia', '62', '0', [['812', ['3456', '78901']], ['21', ['1234', '5678']]]],
  ['South Korea', '82', '0', [['10', ['1234', '5678']], ['2', ['1234', '5678']]]],
  ['Egypt', '20', '0', [['10', ['1234', '5678']], ['11', ['2345', '6789']], ['2', ['1234', '5678']]]],
  ['China', '86', '0', [['10', ['6552', '0988']], ['21', ['6123', '4567']]]],
  ['South Africa', '27', '0', [['82', ['123', '4567']], ['11', ['482', '0123']]]],
  ['India', '91', '0', [['98765', ['43210']], ['11', ['2345', '6789']]]],
  ['Argentina', '54', '0', [['11', ['4123', '4567']]]],
];
const EXITS = [['+', ['']], ['00', ['', ' ']], ['011', [' ', '-']], ['0011', [' ']], ['010', [' ']], ['001', [' ']]];
const V_HOURS = ['24/7', '(24/7)', '24-7', '(24-7)', '24x7', '24/7/365', '24 hrs', '24hrs', '24h', '24 h', '(24h)', '24 hours',
  '(24 hours)', '(24 horas)', '(24 heures)', '24 Std.', '24 ore', '24h/24', '(24h/24, 7j/7)', '9-5', '(9-5)', '(9 - 5)', '9/5',
  '(Mon-Fri 9-5)', 'Mon-Fri 9-5', '9am-5pm', '9am to 5pm', '(8:30am - 4:30pm)', '8:30-4:30', '(9:00-17:00)', '9.30-5', '10-12',
  '09-17', '(09-17)', '08-20', '(7 days)', '365 days a year', '(365 days a year)'];
// What is written after the number. The extensions that are one number with it: [text, extension].
const V_EXTS = [[' ext 12', '12'], [' x12', '12'], [', ext 12', '12'], [',12', '12']];
const V_NOTES = ['', ...V_HOURS.map(h => ` ${h}`), ', 24/7', '; 24/7', ' - 24/7', ' \u2013 24/7', ', 9-5', ', 09:00', ', 365 days a year',
  ' after 6pm', ' Apt 4', ' day or night', ' days', ' 365 days', ' (7 x 24)', ' open 7 x 24', ' 7x24', ', 2nd line', ' or text 234',
  ' Mum', ' (Mum)', ', Mum', ' - Mum', ' (mobile)', ...V_EXTS.map(([t]) => t), ' (ext 12)', ',2041 Sam', ', 2041 front desk',
  ' 24/7 ext 12', ', 24/7, ext 12', ' (24 hrs), ext 12'];
const V_HELPLINES = ['988', '9-8-8', '911', '211', '811', '741741', '686868', '1-800-273-8255', '1 800 668 6868', '116 123', '111', '999',
  '0800 1111', '0800 58 58 58', '85258', '0300 123 3393', '1800 247 247', '50808', '13 11 14', '1300 22 4636', '1800 55 1800', '000',
  '1737', '0800 543 354', '0508 828 865', '3114', '0800 111 0 111', '113', '0800-0113', '024', '717 003 717', '143', '142', '90101', '112'];
const V_CALL = ['Call ', 'Text ', 'Helpline: '];
const V_BEFORE = ['Mum ', 'Mum: ', 'Dad - ', 'Apt 4, ', 'Flat 2b: ', '24/7: ', ...V_HOURS.map(h => `${h} `), '9-5: ', '09-17: ', '24/7, ', '24/7 - '];

function* ways(cc, trunk, [area, rest, others = []]) {
  const groupings = [rest, ...others];
  const national = trunk === '-' ? '' : trunk;
  const heads = cc === '1' ? [['', area], ['1', area]] : [[national, area]];
  for (const g of groupings) {
    for (const [t, a] of heads) {
      const lead = t === '0' ? [t + a] : t ? [t, a] : [a];
      for (const sep of [' ', '-', '.', '']) yield [...lead, ...g].join(sep);
      const br = t === '0' || !t ? `(${t}${a})` : t === '06' ? `(06-${a})` : `${t} (${a})`;
      yield `${br} ${g.join(' ')}`;
      yield `${br} ${g.join('-')}`;
      yield `${br}${g.join('-')}`;
      if (cc === '36') yield `06/${a} ${g.join(' ')}`;
    }
  }
  for (const [exit, joins] of EXITS) {
    for (const j of joins) {
      const head = exit + j + cc;
      for (const g of groupings) {
        for (const sep of [' ', '-', '.']) yield `${head}${sep}${[area, ...g].join(sep)}`;
        yield `${head} ${area} ${g.join('-')}`;
        yield `${head} (${area}) ${g.join(' ')}`;
        yield `${head} (${area}) ${g.join('-')}`;
        if (exit === '+') yield head + area + g.join('');
        if (trunk === '0') {
          yield `${head} (0)${area} ${g.join(' ')}`;
          yield `${head} (0) ${area} ${g.join(' ')}`;
          yield `${head} 0${area} ${g.join(' ')}`;
          yield `${head} 0 ${area} ${g.join(' ')}`;
          yield `${head} (0${area}) ${g.join(' ')}`;
          yield `${head}-(0)${area}-${g.join('-')}`;
        }
      }
    }
  }
}
// The plain forms: [as written, country].
const FORMS = [];
for (const [country, cc, trunk, numbers] of PLACES) for (const n of numbers) for (const w of ways(cc, trunk, n)) FORMS.push([w, country]);
for (const w of V_HELPLINES) FORMS.push([w, 'helplines']);
// Two numbers in one field.
const V_SECOND = ['416 555 0123', '07700 900124', '0412 345 679', '+1 416 555 0123', '+44 7700 900124'];
const V_BETWEEN = [' ', ', ', ' / ', ' or ', ' & ', '; '];
function* written2(cc, trunk, [area, rest]) {
  const national = trunk === '-' ? '' : trunk;
  const t = cc === '1' ? '' : national;
  const head = t === '0' ? [t + area] : t ? [t, area] : [area];
  yield [...head, ...rest].join(' ');
  yield [...head, ...rest].join('-');
  yield [...head, ...rest].join('');
  yield `+${cc} ${[area, ...rest].join(' ')}`;
  yield `00${cc} ${[area, ...rest].join(' ')}`;
}
function* variants() {
  for (const [w, country] of FORMS) {
    for (const note of V_NOTES) yield w + note;
    for (const before of country === 'helplines' ? V_CALL : V_BEFORE) yield before + w;
  }
  for (const [, cc, trunk, numbers] of PLACES) {
    const forms = numbers.map(n => [...written2(cc, trunk, n)]);
    for (let a = 0; a < forms.length; a++) {
      const others = [...forms.filter((_, b) => b !== a).flat(), ...V_SECOND];
      for (const first of forms[a]) for (const second of others) for (const between of V_BETWEEN) yield first + between + second;
    }
  }
}
// What the contract dials for a plain form: '+' if written, then every digit written, but the 0 of
// a '(0)' after '+' or '00'.
const dialledAsWritten = w => (/^\(?\+/.test(w) ? '+' : '') + (/^\(?(?:\+|00)/.test(w) ? w.replace(/\(0\)/, '') : w).replace(/\D/g, '');
// A few are refused, and say why: a first or last group like hours ('+7 495 123 12-12', '06-20 123
// 4567'), a '/' the number can't hold ('06/20 123 4567': the sentence says to write a space for it),
// an 'x' after a group of fewer than 3 digits ('06 12 34 56 78 x12'). [problem, the group asked about], or null.
function refused(w, note) {
  if (/^ x/.test(note) && !/\d{3}$/.test(w)) return ['note', ''];
  if (/\d\/\d/.test(w) && !slashOk(w)) return ['slash', ''];
  const g = hoursIn(w);
  return g ? ['hours', g] : null;
}
{
  const wrong = [];
  let n = 0, no = 0;
  for (const [w] of FORMS) {
    for (const [note, ext] of [['', ''], ...V_EXTS]) {
      n++;
      const r = phone.readDial(w + note);
      const not = refused(w, note);
      if (not) {
        no++;
        if (!r || r.ok || r.problem !== not[0] || not[0] === 'hours' && r.group !== not[1]) wrong.push(`${JSON.stringify(w + note)} -> ${phone.telHref(w + note) || phone.dialProblem(w + note)}, not refused (${not[0]} ${not[1]})`);
      } else if (!r || !r.ok || r.number !== dialledAsWritten(w) || r.ext !== ext || phone.telHref(w + note) !== `tel:${dialledAsWritten(w)}${ext ? ',' + ext : ''}`) {
        wrong.push(`${JSON.stringify(w + note)} -> ${phone.telHref(w + note) || phone.dialProblem(w + note)}, not tel:${dialledAsWritten(w)}${ext ? ',' + ext : ''}`);
      }
    }
  }
  check(`each of the old generator's ${FORMS.length} ways of writing a mobile or landline in ${PLACES.length} countries or a helpline, alone and with an extension in ${V_EXTS.length} forms (${n} inputs), dials '+' (where written) and exactly the digits written, but a '(0)' after '+' or '00'; the ${no} refused (a group like hours, a '/' the number can't hold, an 'x' after fewer than 3 digits) say why`,
    wrong.length === 0 && FORMS.length > 6000 && no < n / 4, wrong.length ? `${wrong.length} wrong: ${wrong.slice(0, 15).join('; ')}` : '');
}

// ── 4. Every other input: not dialled, or dialled with exactly the digits written.
// The notes the old property test (tests/web/dial-properties.cjs until round 9) built, after and
// before the number with every joiner, and second numbers after it, over base numbers sampled by
// their shape; and notes from the round-8 and round-9 reports.
const HOURS = ['9-5', '9 - 5', '9\u20135', '09:00-17:00', '9:00-17:00', '9:00 - 17:00', '9am-5pm', '9 am - 5 pm', '9am to 5pm', '9 to 5',
  '8:30am - 4:30pm', '8:30-4:30', '8.30-4.30', '9.30-5', '9h-17h', '9h30-17h', '10-12', '09-17', '08-20', '9/5', 'Mon-Fri 9-5',
  'Mon-Fri 9am-5pm', 'Mon - Fri 9-5', 'Mon to Fri 9-5', 'weekdays 9-5', 'Sat 10-2', 'Mon-Sat 8-8', '24/7', '24-7', '24x7', '24 x 7',
  '24\u00d77', '7 x 24', '7x24', '24/7/365', '24/7 365', '24h/24', '7j/7', '24h/24, 7j/7', '24h', '24 h', '24 hrs', '24hrs', '24 hr',
  '24 hours', '24-hour', '24 hour line', '24 Std.', '24 Stunden', '24 horas', '24 heures', '24 uur', '24 ore', '7 days', '7 days a week',
  '365 days', '365 days a year', 'day or night', 'day and night', 'days', 'nights', 'weekends', 'evenings', 'evenings and weekends',
  'after 6pm', 'after 6 pm', 'after 18:00', 'until 10pm', 'till 10pm', 'from 9am', 'before 9am', '6pm-10pm', '6pm', '9:00', 'open 24/7',
  'open 7 x 24', 'any time', 'anytime', 'any time, day or night',
  '9 - 5pm', '9 to 5pm', '9 till 5pm', '9 until 5pm', '10 to 10pm', '9 \u2013 17:00', '9 - 5 pm', '8 to 8pm', '12 - 6pm',
  // round 9's reports
  'until midnight', '- midnight', 'to noon', '\u00e0 22h', 'bis 22 Uhr', 'bis 17', '9 til 5', '9 thru 5', '9 through 5pm', '12 noon - 8pm',
  '0900-1700', '0900-1700 hrs', '0900hrs-1700hrs', '0800hrs-1700hrs', 'daily', '- 6pm', '- 22h', '- 18:00'];
const WORDS = ['Sam', 'Mum', "Mum's mobile", 'Mum\u2019s mobile', 'Dad', 'front desk', 'reception', 'text or call', 'call or text', 'text only',
  'free', 'toll free', 'toll-free', 'freephone', 'mobile', 'mob', 'cell', 'home', 'work', 'office', 'landline', 'ask for Sam', 'crisis line',
  'helpline', 'Samaritans', 'Lifeline', 'Dr Patel', 'GP', 'out of hours', 'after hours', 'urgent', 'voicemail', 'leave a message',
  'WhatsApp', 'my sister', 'partner', 'neighbour', 'Apt 4', 'Flat 2b', '2nd line', 'main line', 'line 2',
  // round 9's reports
  'ask for Dr Patel', 'see Dr Lee', 'call Dr Patel', 'my GP Dr Lee', 'Harley St', 'George St', 'Main Rd', 'Church Lane', 'Oxford Rd',
  'High St branch', 'no way', 'one way', 'family court', 'room 911', 'suite 112', 'unit 000'];
const HAND = [...HOURS, ...WORDS];
const EXTS = ['ext 2041', 'ext. 2041', 'Ext 2041', 'EXT 2041', 'extension 2041', 'extn 2041', 'ext: 2041', 'ext #2041', 'ext. no. 2041',
  'x 2041', 'x2041', 'X 2041', 'x. 2041', 'poste 2041', 'ask for ext 2041'];
const COMMA_EXTS = [',2041', ', 2041', ' ,2041', ';2041', '; 2041', ',,2041'];
const AFTER = [[' ', ''], [', ', ''], [' - ', ''], [' (', ')'], [' / ', ''], [' \u2013 ', ''], [' \u00b7 ', '']];
const START = ['9', '09', '9am', '9 am', '9:00', '9.00', '9h', '0900', '21', '8:30'];
const TO = ['-', '\u2013', ' - ', ' \u2013 ', ' to ', ' till ', ' until ', ' \u00e0 ', ' bis ', ' til ', ' thru '];
const END = ['5', '17', '5pm', '5 pm', '17:00', '17.00', '17h', '1700', '6pm', '10pm', 'midnight', 'noon', '22 Uhr'];
const DAYS = ['', 'Mon-Fri ', 'Mon\u2013Fri ', 'weekdays ', 'weekends ', 'Lun\u2013Ven ', 'Mo-Fr '];
const RANGES = [];
for (const day of DAYS) for (const s of START) for (const t of TO) for (const e of END) RANGES.push(day + s + t + e);
const COUNTS = [...[1, 2, 3, 4, 5, 6, 7, 10, 14, 30].flatMap(n => [`${n} ${n === 1 ? 'day' : 'days'} a week`, `${n} ${n === 1 ? 'day' : 'days'}`]),
  '3 days/week', '2 rings', '5 mins', '1 for English'];
const ROUND = ['24/7', '24x7', '24 x 7', '24x7x365', '24 x 7 x 365', '7x24', '7 x 24', '7 x 24 x 365', '24/7/365', '24/365'];
const CHECK_HOURS = ['3 days a week', '2 days a week', '4 days a week', '1 day a week', '2 days', '3 days', '4 days', '10 days', '14 days', '30 days',
  '3 days/week', '5 days a week', '6 days', '24x7x365', '24 x 7 x 365', '7 x 24 x 365', '24/7 x 365', '24/7x365', '24-7-365', '24 / 7 / 365',
  '24/7/365 days', 'open 24x7x365', '3 nights a week', '12 hours a day', '8 hours', '24 hours a day', '24 hours a day, 7 days a week',
  'Mon, Wed, Fri', 'Mon-Thu', 'Tue & Thu', 'weekdays', 'office hours', 'open 9-5', '9-5 weekdays', '9-5 Mon-Fri', '10am-4pm', 'until 8',
  'after 5', 'from 8', '8-8', '8am-8pm', '7am - 11pm', 'noon-midnight', '12-6', '12 - 6', '12-6pm', '1-5', '1pm-5pm', '2-4', '08:30-16:30',
  '8.30am-5pm', '9h-18h', '9 h - 18 h', '9 \u00e0 17 h', 'de 9 \u00e0 17 h', '9-17 Uhr', 'Mo-Fr 9-17', 'lun-ven 9-18', '24 ore su 24', 'h24',
  'H24', '24/24', '24h/24 7j/7', '7/7', '7j/7 24h/24', 'Mon 9-5', 'Tues-Thurs 10-4', 'weekdays only', 'Sat & Sun', 'not Sundays',
  'closed Sun', 'closes 5pm', 'until 5', 'till 9', 'open till 10', 'from 6', 'from 18:00', '18:00-08:00', 'after 11pm', 'between 9 and 5',
  '9 till 5', 'nine to five', 'free 24/7', '24/7 free'];
const CHECK_NOTES = ['1 for English', 'press 1', 'option 2', '2 rings', '2 rings then hang up', 'let it ring 10 times', '5 mins',
  'wait 5 seconds', '4 digits', '2nd floor', 'room 12', 'no. 2', '12 Smith St', 'Unit 3', 'Flat 12', '1 Main St', 'code 1234', 'PIN 1234',
  'box 4', 'free from mobiles', 'texts only', 'WhatsApp only', 'Mum (mobile)', 'Mum - mobile', 'mobile 2', 'work 2', 'home #2',
  '2nd number', "Sam's work", 'Mum, 2 rings', 'or 999', 'or 112', 'or 911', 'or text 85258', 'text 741741',
  'text HOME to 741741', 'text SHOUT to 85258'];
const BEFORE = [['', ' '], ['', ': '], ['', ' - '], ['', ' \u2013 '], ['', ' \u2014 '], ['(', ') ']];
const LEADS = ['9 - 5', '9:00 - 17:00', '8am - 8pm', '10:00 - 22:00', 'Mon-Fri 9 - 5', 'Mon\u2013Fri 9:00 \u2013 17:00', '9h - 17h', '9.00 - 17.00',
  '22.00 - 06.00', '9 - 5pm', '9am - 5pm'];
const SEPS = [' / ', ' or ', ' and ', ', ', ' | ', '\n', ' - ', ' \u2013 ', '; ', ' (', ' ', ' mobile ', ' or text ', ' / mobile ', ' or mobile ', ',',
  ' or call ', ' \u00b7 ', ' & ', ' ou ', ' oder ', ' o '];
// A number with a '/' inside it, as Hungarian, Russian, German, Austrian, Swiss and North American
// numbers are written: one number, every digit dialled (checked in part 3's way below).
const SLASH_GIVEN = ['06-30/123-4567', '06-1/234-5678', '06 30/123 4567', '06-80/820-111', '06-20/123-4567', '1 416/555-0199', '0 6221/123456',
  '030/1234567', '8 495/123-45-67', '8 495/123 12 12', '04 72/12 34 56', '02 9876/5432'];
function slashForm(raw, country) {
  if (!/^[+\d][\d \-]*\d$/.test(raw)) return '';
  if (!['Germany', 'Austria', 'Switzerland', 'Hungary', 'Russia', 'Canada and the US'].includes(country)) return '';
  const g = raw.split(/([ -])/);
  let at;
  if (raw[0] === '+') at = /^[1-9]\d*$/.test(g[2] || '') ? 3 : -1;
  else if (/^(?:00|011)[ -]?[1-9]/.test(raw)) {
    // (From abroad after '00' or '011': after the area code, which round 12 counts without the exit code.)
    const i = /^(?:00|011)$/.test(g[0]) ? 4 : 2;
    at = /^[1-9]\d*$/.test(g[i] || '') ? i + 1 : -1;
  } else if (/^0(?:0|1[01])/.test(raw)) at = -1;
  else if (country === 'Hungary' && g[0] === '06') at = 3;
  else if (country === 'Russia' && g[0] === '8') at = 3;
  else if (country === 'Canada and the US') at = g[0] === '1' ? 3 : 1;
  else if (/^0[1-9]/.test(g[0]) && !/^01[01]$/.test(g[0])) at = 1;
  else return '';
  if (at < 0 || g.length <= at + 1) return '';
  g[at] = '/';
  return g.join('');
}
// Those with at most 6 digits before the '/' and 3 or more straight after it, or a group of 3 before
// it and 4 more digits after it ('0470/12.34.56', '089/12 34 56 78'), are dialled. The rest are not:
// a '/' inside the number ('04 72/12 34 56', '0 61 51/12 34 56'), the sentence saying to write a space
// for it; a note's '/' ('7/24'); two numbers for more than 6 digits before it or a second '/'. Those
// from abroad after '00' or '011' are written with the exit code and country code in brackets too
// ('(0049) 6221/12345', '(011 49) 6221/12345'), counted as the bare ones are (round 13).
const SLASH_FROM = FORMS.map(([w, c]) => slashForm(w, c)).filter(Boolean);
const SLASH_ALL = [...new Set([...SLASH_GIVEN, ...SLASH_FROM, ...SLASH_FROM.filter(w => /^(?:00|011)[ -]?[1-9]\d*[ -]/.test(w)).map(w => w.replace(/^((?:00|011)[ -]?[1-9]\d*)([ -])/, '($1)$2'))])];
const SLASH = SLASH_ALL.filter(w => slashOk(w) && !hoursIn(w));
// Those it can't hold, with the round-12 reports' ('0 61 51/12 34 56', '04 72/12 34 56', '06/12 34 56 78').
const SLASH_REFUSED = [...new Set([...SLASH_ALL.filter(w => !slashOk(w) && !hoursIn(w)), '0 61 51/12 34 56', '04 72/12 34 56', '02 45/12 34 56', '0 89/12 34 56',
  '+49 30/22 33 44 55', '06 64/12 34 567', '06/12 34 56 78', '02/12 34 56 78', '0 30/12 34 56 78', '0412 9876/5432', '0049 06221/123456', '0011 49 6221/12345'])];
{
  const wrong = SLASH.filter(w => phone.telHref(w) !== `tel:${dialledAsWritten(w)}`).map(w => `${JSON.stringify(w)} -> ${phone.telHref(w) || phone.dialProblem(w)}`);
  check(`each of ${SLASH.length} numbers with a '/' between two of their digits, after at most 6 and before 3 or more, or after a group of 3 and before 4 ('06-30/123-4567', '030/1234567', '+43 664/1234567', '0470/12.34.56'), dials every digit written`, wrong.length === 0 && SLASH.length > 80, wrong.slice(0, 15).join('; '));
  const A1 = ['0470/12.34.56', '0486/12.34.56', '0470/12 34 56', '+32 470/12.34.56', '089/12 34 56 78', '030/12 34 56 78', '0171/12 34 567', '0664/12 34 567',
    '06-30/12-34-567', '+49 (0)6221/12345', '+49 (0)6221/123456', '0 6221/123456', '050/12 34 56', '089/12 34 56', '+32 470/12 34 56'];
  const notA1 = A1.filter(w => phone.telHref(w) !== `tel:${dialledAsWritten(w)}`).map(w => `${JSON.stringify(w)} -> ${phone.telHref(w) || phone.dialProblem(w)}`);
  check(`each of round 11's ${A1.length} numbers with a group of 3 or more before the '/' and 4 digits or more after it, or a '(0)' that is not dialled before it ('0470/12.34.56', '089/12 34 56 78', '+49 (0)6221/12345'), dials every digit written`, notA1.length === 0, notA1.join('; '));
  const A = ['0032 470/12.34.56', '0032 (0)470/12.34.56', '0049 6221/12345', '0043 664/1234567', '0049 30/1234567', '011 49 6221/12345', '0049 (0)6221/12345',
    '00 49 6221/12345', '011 1 416/555-0199', '0049 6221/123456', '0043 1/234 5678'];
  const notA = A.filter(w => phone.telHref(w) !== `tel:${dialledAsWritten(w)}`).map(w => `${JSON.stringify(w)} -> ${phone.telHref(w) || phone.dialProblem(w)}`);
  const fromAbroad = SLASH.filter(w => /^(?:00|011)/.test(w));
  check(`each of round 12's ${A.length} numbers with an exit code before a '/' that the 6 digits don't count ('0032 470/12.34.56', '0049 6221/12345', '0043 664/1234567'), and the ${fromAbroad.length} the generator writes so, dials every digit written`, notA.length === 0 && fromAbroad.length > 20, notA.join('; '));
  // Round 13: the exit code in a bracket with the country code is not counted either, as the '+' of
  // '(+49) 6221/12345' never was; a number that starts 011 ('(011) 4567-8901') reads as it did.
  const A13 = ['(0049) 6221/12345', '(0032) 470/12.34.56', '(0043) 664/1234567', '(00 49) 6221/12345', '(011 49) 6221/12345', '(0049) (0)6221/12345', '(0032) (0)470/12.34.56',
    '( 0049 ) 6221/12345', '(0049)6221/12345', '(00 32) 470/12 34 56', '(011 1) 416/555-0199', '(0049) 30/1234567', '(+49) 6221/12345'];
  const notA13 = A13.filter(w => phone.telHref(w) !== `tel:${dialledAsWritten(w)}`).map(w => `${JSON.stringify(w)} -> ${phone.telHref(w) || phone.dialProblem(w)}`);
  const bracketed = SLASH.filter(w => /^\((?:00|011)/.test(w));
  // (C4 of the notes, 'the slash sentence, never two', is for these when they can't be read: none is
  // left. A '/' after more than 6 digits but the exit code stays two numbers, bracketed or not, as
  // with '+': '(0044) 20 7946 0958/0959' is a number and another ending, and a space for the '/'
  // would dial both as one.)
  const still = ['(011) 4567-8901', '(011) 4567/8901', '(0049) 62211/12345', '(0044) 20 7946 0958/0959', '(0011 49) 6221/12345']
    .map(w => [w, phone.readDial(w)]);
  const stillOk = still[0][1].ok && phone.telHref('(011) 4567-8901') === 'tel:01145678901' && still.slice(1).every(([w, r]) => !r.ok && r.problem === 'two');
  check(`each of round 13's ${A13.length} numbers with the exit code in a bracket before a '/' ('(0049) 6221/12345', '(011 49) 6221/12345', '(0049) (0)6221/12345'), and the ${bracketed.length} the generator writes so, dials every digit written, but a '(0)' after 00; '(011) 4567-8901' dials as it did, and '(011) 4567/8901', '(0049) 62211/12345' (7 digits after the exit code), '(0044) 20 7946 0958/0959' (as '+44 20 7946 0958/0959'), '(0011 49) 6221/12345' (as '0011 49 6221/12345') are still two numbers`,
    notA13.length === 0 && bracketed.length > 10 && stillOk, `${notA13.join('; ')} ${stillOk ? '' : JSON.stringify(still)}`);
  // Round 14 (I1): nor with the bracket closed straight after the 00, or '-' or '.' in or after the
  // exit code: these dial every digit written, but a '(0)' after 00; '(011) 4567/8901' and '(0118)
  // 496/0000' (a number that starts 011, read as it was) do not change.
  const A14 = ['(00) 49 6221/12345', '(00)44 7700/900123', '(00) 32 470/12.34.56', '(00-351) 912/345 678', '(00.44) 7700/900123', '(011-1) 416/555-0199',
    '(011-49) 6221/12345', '(00)49 (0)6221/12345', '(00)43 664/1234567', '(0 0 49) 6221/12345', '(00 -49) 6221/12345', '(0-0) 49 6221/12345'];
  const notA14 = A14.filter(w => phone.telHref(w) !== `tel:${dialledAsWritten(w)}`).map(w => `${JSON.stringify(w)} -> ${phone.telHref(w) || phone.dialProblem(w)}`);
  const as13 = [['(011) 4567-8901', 'tel:01145678901'], ['(011) 4567/8901', ''], ['(0118) 496/0000', 'tel:01184960000'], ['(0049) 62211/12345', ''], ['(0044) 20 7946 0958/0959', '']]
    .filter(([w, tel]) => phone.telHref(w) !== tel).map(([w]) => `${JSON.stringify(w)} -> ${phone.telHref(w) || phone.dialProblem(w)}`);
  check(`each of round 14's ${A14.length} numbers with ')' straight after a bracketed 00, or '-' or '.' in or after the exit code, before a '/' ('(00) 49 6221/12345', '(00-351) 912/345 678', '(011-49) 6221/12345', '(00)49 (0)6221/12345'), dials every digit written, but a '(0)' after 00; '(011) 4567/8901', '(0118) 496/0000', '(0049) 62211/12345' and '(0044) 20 7946 0958/0959' read as in round 13`,
    notA14.length === 0 && as13.length === 0, [...notA14, ...as13].join('; '));
  const out = [...new Set([...SLASH_ALL, '04 72/12 34 56', '0 61 51/12 34 56', '0412 9876/5432', '7/24', '24/7', '9/5', '365/24', '416 555/0199/0200', '06-30/123/4567', '416/555 0199/0200',
    '0049 6221 1/2345', '0049 06221/123456', '0011 49 6221/12345', '010 49 6221/12345', '(0049) 06221/123456', '(0049) 6221 1/2345', '(0049) 62/1'])]
    .filter(w => !SLASH.includes(w) && !hoursIn(w));
  const why = w => (w.match(/\//g).length > 1 || beforeSlash(w.slice(0, w.indexOf('/'))) > 6 ? 'two'
    : /^\(?0/.test(w.slice(w.lastIndexOf(' ', w.indexOf('/')) + 1)) || /\d/.test(w.slice(0, w.lastIndexOf(' ', w.indexOf('/')) + 1)) && /\d/.test(w.slice(w.indexOf('/')).replace(/^\S*/, '')) ? 'slash' : 'note');
  const kept = out.filter(w => phone.canDial(w) || phone.readDial(w).problem !== why(w))
    .map(w => `${JSON.stringify(w)} -> ${phone.telHref(w) || phone.dialProblem(w)}`);
  check(`each of ${out.length} others is not dialled: a '/' inside the number ('04 72/12 34 56', '0 61 51/12 34 56'), saying to write a space for it; a note's ('7/24', '365/24'); two numbers for more than 6 digits before it, an exit code not counted ('0049 06221/123456', '0011 49 6221/12345', '(0049) 06221/123456'), or a second '/'`, kept.length === 0 && out.length >= 7, kept.slice(0, 15).join('; '));
}

// The base numbers: every input of the old corpus and of the reports that is one number, and an
// evenly spread sample of the plain forms of part 3, from every country.
const ISSUES = issueInputs();
const CORPUS = corpusInputs();
const plainOnes = [...CORPUS, ...ISSUES].filter(raw => phone.canDial(raw));
// (Every k-th, k prime to the small periods of the generator's loops: about 3,000.)
const WITH_EXT = FORMS.flatMap(([w, c]) => [['', ''], ...V_EXTS].map(([e]) => [w + e, c]));
let step = Math.floor(WITH_EXT.length / 3000);
while ([2, 3, 5, 7].some(p => step % p === 0)) step--;
const SAMPLE = WITH_EXT.filter((_, k) => k % step === 0);
const BASES = [...new Set([...plainOnes, ...SAMPLE.map(([w]) => w).filter(w => byHand(w).ok), ...V_HELPLINES])];
// Sampling by shape: each group of digits by its length, whether it starts with 0 ('z') or could be
// an hour ('h'); words; the marks between. Each sampled note meets the next few classes in turn, a
// different member each time: every note meets every kind of number, in the same order each run.
const classOf = b => b.replace(/\d+/g, m => (m[0] === '0' ? 'z' : m.length <= 2 && +m <= 24 ? 'h' : 'n') + m.length).replace(/\p{L}+/gu, 'w').replace(/\s+/g, ' ');
const mix = x => {
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
};
function sampler(bases) {
  const by = new Map();
  for (const b of bases) {
    const k = classOf(b);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(b);
  }
  const classes = [...by.values()];
  let p = 0;
  const take = count => {
    const out = new Set();
    for (let t = 0; t < count; t++) {
      const c = classes[(p * count + t) % classes.length];
      out.add(c[mix(p * 1009 + t) % c.length]);
    }
    p++;
    return [...out];
  };
  take.classes = classes.length;
  return take;
}

const FAMILIES = {
  corpus: 'every input of the old corpus',
  issues: 'every input in the round-8 to round-16 issue files',
  variants: "all of the old generator's inputs: each number with every note after it, every note before it, and a second number after it",
  1: 'a note after the number, with every joiner (every base)',
  '1h': 'opening hours built from parts (days, a start, a joiner, an end) after the number',
  '1c': "counts after the number ('3 days a week', '2 rings', '1 for English')",
  '1r': "24/7 in every form after the number ('24x7x365', '7 x 24 x 365', '24/365')",
  '1k': "the round-7 checkers' notes after the number ('3 nights a week', 'code 1234', 'or 999')",
  2: "an extension, then a word (',2041 Sam', ' ext 2041 reception')",
  '2n': 'a comma or semicolon extension, then any note, bare, in brackets or after a dot',
  '2s': 'a comma or semicolon extension, then a second number',
  3: 'a second number after the number, with every joiner',
  4: 'a note before the number (every base)',
  '4h': "hours built from parts, counts and 24/7 before the number, after ' ', ': ', a dash or in brackets",
  5: "a number with a '/' inside it, with a note after or before it, or a second number",
  '5r': "a '/' the number can't hold, with a note after or before it ('0 61 51/12 34 56 Maman', 'Tel. 0 61 51/12 34 56')",
  6: "a toll-free start, a word and a note after it, bare, in brackets or after a mark ('1 800 273 Talk (Lifeline)', '0800 (LIFELINE)', '1-800-273-(TALK)')",
  7: "a time or a mark beside the number, with every joiner ('211 (8:00-20:00)', '988 24*7', '*67 988', '116 123 (9:00)')",
  8: "(round 15) a bracket with no partner, the number's own ('(416 555-0199', '416) 555-0199', '+1 (416) 555-0199)', '… (ext. 2041') or a note's of digits ('416-555-0199 (0900-1700', '988 (24', '9.00-17.00)'), and an extension's mark with nothing after it, digits before it or not ('416-555-0199 2041#', '0412 345 678 123;', '416-555-0199 ext.')",
};
// For 8: notes of digits alone, how a bracket with no partner sits with them, and marks at the end.
const DIGIT_NOTES = ['24', '0900-1700', '9.00-17.00', '2041', '365', '1', '988', '9-5', '12', '0', '24 7', '8.30-4.30', '555 0200'];
const STRAY = [[' (', ''], ['(', ''], [' ', ')'], ['', ')'], [' ((', ')'], [' (', '))'], [' (', ' ('], [' ', ' (']];
const END_MARKS = [',', ';', '#', ' #', 'x', ' x', ' X.', ' ext', ' ext.', ',,', ', ext.', ' Ext #:', ';;', ' extension'];
// For 6: toll-free starts, words (keypad letters or not), what joins the note, and the notes.
const TOLL_FREE = ['1 800 273', '1-800-273', '1-800-273-', '1 800', '1800', '1 800 799', '1 800 656', '1-866-4', '1 888', '1-877', '0800', '0508', '13', '1300', '1 800 4', '1800 273', '0800 543'];
const TOLL_WORDS = ['Talk', 'talk', 'TALK', 'Safe', 'Hope', 'Respect', 'Lifeline', 'LIFELINE', 'A CHILD', 'U-TREVOR', 'Yarn', 'Mum', 'Mum (mobile)', '(TALK)', '(Talk)'];
const TOLL_JOIN = [' (', '(', ' [', ', ', ' ', ' - ', '/', '-(', ': '];
const TOLL_NOTES = ['Lifeline', 'lifeline', 'US', 'NZ', 'DV', 'RAINN', 'hotline', 'Mum', 'TALK', '8255', '7233', '4673', '0800 543 354', '24/7', '24 hours', '9:00', ''];
// For 7: times and marks, after the number (with every joiner) and before it.
const MARK_NOTES = ['8:00-20:00', '(8:00-20:00)', '9:00-17:00', '(9:00-17:00)', '14:00-20:00', '9:00', '(9:00)', '8:30-4:30', '24*7', '(24*7)', '24\u00d77', '24 * 7', '*', '#', '*67', '#31#',
  '!', '?', '\u2713', '\ud83d\udcde', '9.00-17.00', '0900-1700', '24/7*', '(*)', '[9:00]', '_', '24:00'];

function runAll() {
  for (const raw of CORPUS) verify('corpus', raw);
  for (const raw of ISSUES) verify('issues', raw);
  for (const raw of variants()) verify('variants', raw);
  // 1, 2 and 4 on every base.
  for (const P of BASES) {
    for (const [open, close] of AFTER) for (const n of [...HAND, ...EXTS]) verify(1, P + open + n + close);
    for (const n of COMMA_EXTS) verify(1, P + n);
    for (const n of [',2041 Sam', ', 2041 front desk', ' ext 2041 reception', ' x2041 (Sam)']) verify(2, P + n);
    for (const n of [...HAND, '06-20', '(06-20)', '06-22', '07-23', '09-17', '(09-17)', '08-20']) verify(4, n + ' ' + P);
    for (const n of LEADS) for (const j of [' - ', ' \u2013 ', ' \u2014 ']) verify(4, n + j + P);
  }
  // Sampled notes after the number.
  const after = (id, notes, count) => {
    const take = sampler(BASES);
    for (const text of notes) for (const [open, close] of AFTER) for (const base of take(count)) verify(id, base + open + text + close);
  };
  after('1h', RANGES, 10);
  after('1c', COUNTS, 700);
  after('1r', ROUND, 700);
  after('1k', [...CHECK_HOURS, ...CHECK_NOTES], 250);
  // An extension after ',' or ';', then a note.
  const extThen = (notes, count) => {
    const take = sampler(BASES);
    for (const text of notes) for (const e of [',2041', ', 2041', ';2041']) for (const [open, close] of [[' ', ''], [' (', ')'], [' \u00b7 ', '']]) {
      for (const base of take(count)) verify('2n', base + e + open + text + close);
    }
  };
  extThen(HAND, 60);
  extThen([...COUNTS, ...ROUND], 150);
  extThen([...CHECK_HOURS, ...CHECK_NOTES], 50);
  extThen(RANGES, 3);
  // Second numbers: from the same country and four others, a North American number written with
  // its 1, a helpline; after the number, and after a comma extension.
  const byCountry = new Map();
  SAMPLE.forEach(([w, c]) => {
    if (!byCountry.has(c)) byCountry.set(c, []);
    byCountry.get(c).push(w);
  });
  const places = [...byCountry.keys()];
  const NA1 = ['1 800 273 8255', '1 (416) 555 0123', '1-416-555-0123', '1 416 555 0123', '1.800.273.8255'];
  const HELP = ['988', '116 123', '13 11 14', '0800 1111', '741741', '1737', '911', '999', '211', '85258'];
  BASES.forEach((P, k) => {
    const own = byCountry.get(places[k % places.length]);
    const others = [1, 2, 3, 4].map(j => byCountry.get(places[(k + j * 7) % places.length]));
    const qs = [own[(k * 7) % own.length], own[(k * 13 + 3) % own.length], ...others.map((l, j) => l[(k * 11 + j * 5) % l.length]), NA1[k % NA1.length], HELP[k % HELP.length]];
    for (const q of qs) for (const sep of SEPS) verify(3, P + sep + q + (sep === ' (' ? ')' : ''));
    for (const e of [',2041', ', 2041', ';2041']) {
      for (const [j, close] of [[' (', ')'], [' \u00b7 ', ''], [' / ', ''], [' or ', ''], [', ', ''], ['\n', ''], [' ', '']]) {
        for (const q of [qs[0], qs[2 + (k % 4)], NA1[(k + 1) % NA1.length]]) verify('2s', P + e + j + q + close);
      }
    }
  });
  // Sampled notes before the number.
  const before = (notes, count, joins = BEFORE) => {
    const take = sampler(BASES);
    for (const text of notes) for (const [open, close] of joins) for (const base of take(count)) verify('4h', open + text + close + base);
  };
  before(RANGES, 8);
  before([...COUNTS, ...ROUND], 300);
  before(CHECK_HOURS, 150);
  before(HOURS, 300, BEFORE.slice(1));
  // A '/' inside the number, with notes and second numbers.
  const takeS = sampler(SLASH);
  for (const n of HAND) for (const [open, close] of AFTER) for (const base of takeS(12)) verify(5, base + open + n + close);
  for (const n of HAND) for (const base of takeS(12)) verify(5, n + ' ' + base);
  for (const r of RANGES) for (const base of takeS(1)) verify(5, base + ' ' + r);
  for (const base of SLASH) for (const q of [NA1[0], '0412 345 678']) for (const sep of [' / ', ' or ', ', ', ' (']) verify(5, base + sep + q + (sep === ' (' ? ')' : ''));
  // A '/' the number can't hold, with a note after or before it. (' x12' is a note's only after a
  // group of 1-2 digits.)
  // Toll-free starts with words and a note after them (sampled starts and words, every join and note).
  {
    let k = 0;
    for (const start of TOLL_FREE) for (const w of TOLL_WORDS) for (const j of TOLL_JOIN) for (const n of TOLL_NOTES) {
      const close = j.includes('(') ? [')', ''][k % 2] : j.includes('[') ? ']' : '';
      if (k++ % 3 === 0) verify(6, (k % 11 === 0 ? 'Call ' : '') + start + [' ', '', '-'][k % 3] + w + (n ? j + n + close : ''));
    }
  }
  // Times and marks beside the number, after it with every joiner and before it.
  {
    const take = sampler(BASES);
    for (const n of MARK_NOTES) {
      for (const [open, close] of [...AFTER, ['', ''], [':', ''], ['*', ''], ['(', ')']]) for (const base of take(60)) verify(7, base + open + n + close);
      for (const [open, close] of [['', ' '], ['', ''], ['', ': '], ['(', ') ']]) for (const base of take(60)) verify(7, open + n + close + base);
    }
  }
  // Brackets with no partner, the number's own or a note's, and an extension's mark with nothing after it.
  {
    const take = sampler(BASES);
    for (const n of DIGIT_NOTES) {
      for (const [open, close] of STRAY) for (const base of take(40)) verify(8, base + open + n + close);
      for (const [open, close] of [['(', ' '], ['', ') '], ['(', ') ('], ['(', '']]) for (const base of take(40)) verify(8, open + n + close + base);
      for (const m of END_MARKS) for (const base of take(30)) verify(8, base + ' ' + n + m);
    }
    for (const base of take(4000)) {
      // (Each bracket of the number taken out in turn; one added at its start, its end, after its first group.)
      [...base].forEach((c, i) => { if (c === '(' || c === ')') verify(8, base.slice(0, i) + base.slice(i + 1)); });
      const first = base.indexOf(' ');
      for (const v of ['(' + base, base + ')', base + ' (', base + ' (ext. 2041', base + ' (x2041', base + ' ext. 2041)', ...(first > 0 ? [base.slice(0, first) + ')' + base.slice(first), base.slice(0, first) + ' (' + base.slice(first + 1)] : [])]) verify(8, v);
      for (const m of END_MARKS) verify(8, base + m);
    }
  }
  for (const base of SLASH_REFUSED) {
    for (const n of [' Maman', ' (B\u00fcro)', ' privat', ' ab 18 Uhr', ' (mobil)', ' ramal 2041', ' mobil', ', Mum', ' - Mum', ' Mum 24/7', ...(/\D\d{1,2}$/.test(base) ? [' x12'] : [])]) verify('5r', base + n);
    for (const n of ['Tel. ', 'Mama ', 'B\u00fcro: ', 'Mum - ', '(Mum) ', '24/7 Mum ']) verify('5r', n + base);
  }
}

// Saved values are not changed: whatever an earlier version saved, Settings and Get help read it
// without an error, each function agreeing with readDial (a link and 'Will dial' for a number,
// what to change for anything else).
{
  const bad = [];
  for (const raw of [...CORPUS, ...ISSUES, ...VALID.map(([raw]) => raw), ...INVALID.map(([raw]) => raw)]) {
    try {
      const r = phone.readDial(raw), href = phone.telHref(raw), shown = phone.showDial(raw), says = phone.dialProblem(raw);
      if (r && r.ok ? !href || !shown || says : href || shown || (r ? !says : says)) bad.push(JSON.stringify(raw));
    } catch (e) {
      bad.push(`${JSON.stringify(raw)} throws ${e.message}`);
    }
  }
  check(`each of the old corpus's and the reports' ${CORPUS.length + ISSUES.length} inputs, as a saved value, reads without an error: a link and 'Will dial', or what to change`, bad.length === 0, bad.slice(0, 10).join('; '));
}
function summary() {
  const total = Object.values(fam).reduce((a, f) => a + f.inputs, 0);
  check(`the base numbers: ${BASES.length} (${plainOnes.length} from the corpus and the reports, and every ${step}th of part 3's plain forms with an extension or none), in ${sampler(BASES).classes} shapes`, BASES.length > 3000);
  for (const [id, name] of Object.entries(FAMILIES)) {
    const f = fam[id] || blank();
    check(`${id}. ${name}: each is not dialled, or dialled with exactly the digits written, as the contract reads it, and Settings says what the contract says and offers nothing in the field's place (${f.inputs} inputs, ${f.dialled} dialled, ${f.notes} with the note's sentence, ${f.keypad} with the keypad one)`,
      f.fails === 0 && f.inputs > 0, f.fails ? `${f.fails} wrong: ${f.examples.join('; ')}` : '');
  }
  check(`${total} inputs in ${((Date.now() - started) / 1000).toFixed(0)}s, on ${THREADS} thread${THREADS > 1 ? 's' : ''}`, true);
  if (DUMP) fs.writeFileSync(DUMP, JSON.stringify(Object.fromEntries(Object.entries(fam).map(([id, f]) => [id, f.dump])), null, 1));
  console.log(results.join('\n'));
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
}
if (!isMainThread) {
  runAll();
  parentPort.postMessage(fam);
} else {
  const others = Array.from({ length: THREADS - 1 }, (_, k) => new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { mine: k + 1, threads: THREADS } });
    w.once('message', resolve);
    w.once('error', reject);
  }));
  runAll();
  Promise.all(others).then(parts => {
    // (Each thread's counts added to this one's.)
    for (const part of parts) for (const [id, f] of Object.entries(part)) {
      const F = fam[id] || (fam[id] = blank());
      for (const [key, v] of Object.entries(f)) F[key] = Array.isArray(v) ? [...F[key], ...v].slice(0, key === 'dump' ? 20000 : 12) : F[key] + v;
    }
    summary();
  }, e => {
    check('every thread checks its share of the inputs', false, e.message);
    summary();
  });
}

// ── The inputs of the old corpus (tests/web/dial-corpus.cjs until round 9): ways people write a
// trusted contact's or a helpline's number, typed or pasted, with notes, letters, two numbers,
// every kind of dash and space.
function corpusInputs() {
  return [
    '416-555-0199', '(416) 555-0199', '416.555.0199', '416 555 0199', '4165550199', '(416)555-0199', '416/555-0199',
    '+1 416 555 0199', '+1 (416) 555-0199', '+1-416-555-0199', '+14165550199', '1-416-555-0199', '1 (416) 555-0199',
    '1.416.555.0199', '555-0199', '555 0199', 'Mom cell 416-555-0199', 'Mum: 416-555-0199', 'Dad - (604) 555-0147',
    'Sarah 604 555 0147', '604-555-0147 (cell)', '604-555-0147 cell', '604-555-0147 Mom', '604 555 0147 mom',
    '604-555-0147 (Mom)', '604-555-0147 MOM', '(604) 555-0147 work', '+1 416 555 0199 (Mom - cell)',
    '416 555 0199 Mom\'s cell', 'tel:+14165550199', 'Apt 4, 604-555-0147', 'Mon-Fri 9-5: 416-555-0199', 'Mum',
    '12345 mob', '416 555 0199 Apt 4', '416-555-0199 2nd line', '416-555-0199 after 6pm', '416-555-0199 (Mon-Fri 9-5)',
    '416-555-0199 9-5', '416-555-0199 9am-5pm', '416-555-0199 (8:30am - 4:30pm)', '416-555-0199 24/7',
    '416-555-0199 (24/7)', '416-555-0199 24-7', '416-555-0199 24/7/365', '416 555 0199 24x7', '416-555-0199 24 hrs',
    '416-555-0199 24hrs', '416-555-0199 (24 hours)', '416-555-0199 9/5', '416-555-0199 (9-5)', '416-555-0199 (24-7)',
    '416-555-0199 (9 - 5)', '416 555 0199 2041', '416 555 0199 (2041)', '416 555 0199 / 2041', '416 555 0199/2041',
    '1 416 555 0199 2041', '+1 416 555 0199 2041', '+1 (416) 555-0199 ext. 2041', '416-555-0199 x123',
    '416 555 0199 x2041', '416-555-0199,2041', '416-555-0199;2041', '416-555-0199 #2041', '514 555 0199 poste 12',
    '514-555-0199 poste 4021 (bureau)', '416 555 0199 extension 2041', '416 555 0199 Extension2041',
    '416 555 0199 extn 2041', '416 555 0199 Ext #2041', '416 555 0199 ext-2041', '416 555 0199 ext no. 2041',
    '416 555 0199 x. 2041', '416 555 0199 Ext: 2041', '(416) 555-0199, ext. 22', '416 555 0199 (ext 2041)',
    '+1 (416) 555-0199 extension 2041', '416-555-0199 ext 2041 (reception)', '416-555-0199 ext. 22 (9-5)',
    '+1 416 555 0199 x 2041 (Mon-Fri)', '604-555-0147 home, 604-555-0148 cell', '604-555-0147 / 604-555-0148',
    '416-555-0199 or 905-555-0123', '416-555-0199 / 905-555-0123', '416-555-0199 416-555-0200',
    '416-555-0199 \u2013 905-555-0123', '416-555-0199 & 905-555-0123', '988', '9-8-8', 'tel:988', 'Call or text 988',
    '988 (24/7)', '988 24/7', '988 24-7', '988 24hrs', '988 (24 hrs)', '988 24 hours', '988 Lifeline',
    '988 Lifeline (24/7)', '988 Suicide & Crisis Lifeline', '988 (call or text 24/7)', '988 call or text',
    '988 \u2013 press 1 for veterans', '911', '911 (emergency)', '211', '211 United Way', '211 (United Way)',
    '211 (24 hrs)', '211 24 hrs', '211 24/7', '211 (9am-5pm)', '211 9am to 5pm', '211 9-5', '211 Mon-Fri 9-5',
    '211-HELP', '811', '811 Health Link', '811 (24/7, free)', '811 Health Link (24/7)', '1-800-273-8255',
    '1 800 273 8255', '1 (800) 273-8255', '800-273-8255', '1-866-488-7386', '1-800-668-6868', '1-833-456-4566',
    '1-855-242-3310', '1-877-565-8860', '1-888-628-9454', '686868', 'Text CONNECT to 686868', '686868 (text only)',
    '686868 text', '741741', '741-741', 'Text HOME to 741741', '741741 (24/7)', '741741 24/7',
    '741741 Crisis Text Line', '741741 HOME', '741741 text HOME', '1-800-273-TALK', '1-800-273-Talk', '1-800-273-talk',
    '1 800 273 TALK', '1 800 273 Talk', '1 800 273 talk', '1.800.273.Talk', '+1 800 273 Talk', '(800) 273-TALK',
    '1-800-273-TALK (8255)', '1-800-273-TALK 24/7', '1-800-SUICIDE', '1-800-Suicide', '1 800 SUICIDE', '1 800 Suicide',
    '1 800 suicide', '+1 800 Suicide', '1-800-SUICIDE (1-800-784-2433)', '1-800-662-HELP', '1 800 662 Help',
    '1-800-799-SAFE', '1 800 799 Safe', '1-800-656-HOPE', '1-800-950-NAMI', '1-800-4-A-CHILD', '1-866-4-U-TREVOR',
    '1 866 4 U TREVOR', '1-866-4U-TREVOR', '1 866 4U Trevor', 'Trevor Project 1-866-4-U-TREVOR',
    '1-866-4-U-TREVOR (1-866-488-7386)', '1-800-FLOWERS', '+1-800-FLOWERS', '+1 800 FLOWERS', '1-800-Flowers',
    '1-800-flowers', '1800FLOWERS', '1800flowers', '1 800 FLOWERS', '1 800 Flowers', '1 800 flowers', '1.800.FLOWERS',
    '1 (800) FLOWERS', '800 FLOWERS', '(800) FLOWERS', '(800) flowers', '1-800-FLOWERS 24/7', '1-800-FLOWERS (Mum)',
    '1-800-FLOWERS ext 22', '1 800 FLOWERS x22', '1-800-GOT-JUNK', '1-800-Got-Junk', '1 800 GOT JUNK',
    '1 800 Got Junk', '1 800 got junk', '1 800 Got-Junk', '1 800 356 WAVE', '1 800 356 Wave', '416 555 HELP',
    '416-555-Help', '555-HELP', '555-Help', '1-800-CONTACTS', '1 800 CONTACTS', '1-800-Contacts', '1-800-MATTRESS',
    '1 800 Contacts', '1 800 Mattress', '1 866 4 U Trevor', '07700 900123', '07700900123', '07700 900 123',
    '07700-900-123', '(07700) 900123', '+44 7700 900123', '+447700900123', '+44 (0)7700 900123', '+44 (0) 7700 900123',
    '+44 07700 900123', '0044 7700 900123', '020 7946 0958', '(020) 7946 0958', '+44 20 7946 0958',
    '+44 (0)20 7946 0958', '+44 (020) 7946 0958', '+44 020 7946 0958', 'Phone: +44 (0) 20 7946 0958', '0161 496 0000',
    '+44 (0)161 496 0000', '01632 960123', '07700 900123 Mum', '07700 900123 (Mum)', 'Mob: 07700 900123',
    'M: 07700 900123', '07700 900123 mob', '07700 900123 (any time)', '+44 7700 900123 (WhatsApp)',
    '07700 900123 24/7', '020 7946 0958 (9:00-17:00)', '020 7946 0958 9.30-5', '020 7946 0958 Mon-Fri 9-5',
    'Tel 020 7946 0958 ext 214', '020 7946 0958 x214', '020 7946 0958 2041', '+44 20 7946 0958 2041',
    '07700 900123 07700 900124', '07700900123 07700900124', '116 123', '116123', '116-123', 'Samaritans 116 123',
    '116 123 Samaritans', '116 123 (Samaritans)', '116 123 SAMARITANS', '116 123 (24/7)', '116 123 24/7',
    '116 123 24-7', '116 123 (24 hours)', '116 123 24hrs', '116 123 (free, 24/7)', 'Samaritans: 116 123 (free, 24/7)',
    '111', '111 NHS', '111 (option 2)', 'NHS 111, option 2', '111 (24 hours a day)', '999', '999 POLICE', '112',
    '0800 1111', 'Childline 0800 1111', '0800 1111 Childline', '0800 1111 CHILDLINE', '0800 1111 (free, 24/7)',
    '0800 1111 24/7', '0800 Childline', '0300 123 3393', '0800 58 58 58', '0800 068 4141', '0808 808 4994',
    '0300 304 7000', '85258', 'Text SHOUT to 85258', '0800 FLOWERS', '0800 Flowers', '0800 flowers', '0800-FLOWERS',
    '0800FLOWERS', '0800 (FLOWERS)', '087 123 4567', '(087) 123 4567', '+353 87 123 4567', '+353 (0)87 123 4567',
    '+353 087 123 4567', '01 234 5678', '+353 1 234 5678', '+353 (0)1 234 5678', '021 123 4567', '1800 247 247',
    '1800 247 247 24/7', 'Pieta 1800 247 247 (24/7)', '50808', 'Text HELLO to 50808', '50808 (text, 24/7)',
    '1800 66 66 66', '1800 80 48 48', '116 123 (Samaritans Ireland)', '0412 345 678', '0412345678', '0412-345-678',
    '04 1234 5678', '+61 412 345 678', '+61 (0)412 345 678', '+61 (0)4 1234 5678', '+61 0412 345 678',
    '(02) 9876 5432', '02 9876 5432', '+61 2 9876 5432', '+61 (2) 9876 5432', '+61 (02) 9876 5432', 'Mum 0412 345 678',
    '0412 345 678 Mum', '0412 345 678 MUM', '0412 345 678 mob', '0412 345 678 (mobile)', 'Flat 2b: 0412 345 678',
    '0412 345 678 (24/7)', '0412 345 678 24/7', '0412 345 678 24 hrs', '0412 345 678 (7 days)',
    '0412 345 678 after 5pm', '0412 345 678 9am-5pm', '0412 345 678 2041', '0412 345 678, 02 9876 5432',
    '0412 345 678 (mobile), 02 9876 5432', '0412 345 678 (mobile), 02 9876', '0412 345 678 02 9876 5432', '13 11 14',
    '131114', 'Lifeline 13 11 14', '13 11 14 Lifeline', '13 11 14 (24/7)', '13 11 14 24/7', '13 11 14 24 hrs',
    'Lifeline: 13 11 14 (24 hours)', '13 YARN', '13 Yarn', '13 yarn', '13YARN', '13 92 76', '13 HEALTH',
    '1300 22 4636', '1300 22 4636 24-7', 'Beyond Blue 1300 22 4636 (24/7)', '1300 659 467', '1300 78 99 78',
    '1800 55 1800', 'Kids Helpline 1800 55 1800', '1800 55 1800 Kids Helpline', '1800 55 1800 (24/7)', '1800 184 527',
    '1800 737 732', '1800 RESPECT', '1800 Respect', '1800 respect', '1800RESPECT', '000', '000 (emergency)',
    '027 123 4567', '+64 21 123 4567', '+64 (0)21 123 4567', '+64 021 123 4567', '09 123 4567', '(09) 123 4567',
    '+64 9 123 4567', '1737', '1737 Need to talk', '1737 NEED TO TALK', 'Free call or text 1737', '1737 (24/7)',
    '1737 24/7', '1737 free call or text 24/7', '0800 543 354', 'Lifeline 0800 543 354', '0800 LIFELINE',
    '0800 LIFELINE (0800 543 354)', '0800 TAUTOKO', '0508 TAUTOKO', '0508 828 865', '0800 WHATSUP', '0800 376 633',
    'Youthline 0800 376 633 or text 234', '0800 611 116', '06 12 34 56 78', '06.12.34.56.78', '06-12-34-56-78',
    '+33 6 12 34 56 78', '+33 (0)6 12 34 56 78', '+33 06 12 34 56 78', '+33 6 12 34 56 78 24h/24',
    '+33 6 12 34 56 78 / +33 6 12 34 56 79', '01 23 45 67 89', '+33 1 23 45 67 89', 'Mobile\u00a0: 06 12 34 56 78',
    '3114', '3114 (24h/24, 7j/7)', '09 72 39 40 50', '0 800 235 236', '0800 111 0 111', '0800 111 0 222',
    '0800/111 0 111', 'Telefonseelsorge 0800 111 0 111 (24/7)', '030 12345678', '030/1234567', '(030) 1234 5678',
    '+49 30 12345678', '+49 (0)30 12345678', '+49 030 12345678', 'Tel.: +49 (0)30 12345678', '+49 30 12345678 (24/7)',
    '+49 30 12-34-56', '0151 12345678', '0151/1234 5678', '+49 151 12345678', '116 111', '116 117', '06 12345678',
    '06-12345678', '+31 6 12345678', '+31 (0)6 12345678', '+31 06 12345678', '020 123 4567', '113', '113 (24/7)',
    '0800-0113', '0800 0113 (gratis, 24/7)', '612 34 56 78', '+34 612 34 56 78', '+34 612 345 678', '024',
    '717 003 717', '+39 06 6982 1234', '+39 (06) 6982 1234', '06 6982 1234', '+39 333 123 4567', '333 123 4567',
    '+32 470 12 34 56', '0470 12 34 56', '1813', '079 123 45 67', '+41 79 123 45 67', '143', '143 (24h)',
    '0664 1234567', '+43 664 1234567', '142', '070-123 45 67', '+46 70 123 45 67', '90101', '+47 412 34 567',
    '412 34 567', '+45 12 34 56 78', '70 201 201', '+358 40 123 4567', '040 123 4567', '09 2525 0111',
    '+48 512 345 678', '+351 912 345 678', '+30 694 123 4567', 'Call or text 988, 24/7', '116 123, 24/7',
    'Samaritans 116 123, 24/7', 'Lifeline 13 11 14, 24/7', '1737, 24/7', '416-555-0199, 24/7', '416-555-0199; 24/7',
    '416-408-4357, 24/7', '1-800-668-6868, 24/7', '1 800 Suicide, 24/7', '211, 24 hrs', '416-555-0199, 9-5',
    '416-555-0199, 2nd line', '416 555 0199 x 24/7', '416-555-0199,24', '416-555-0199, 2041', '988 24 h',
    '0412 345 678 24 h', '024 (24 horas)', '988 (24 horas)', 'Llama al 988 (24 horas)', '988 (24 heures)',
    '988 24 Std.', '988 24 ore', '988 24 ore su 24', '988, 9am-5pm', '988, 24x7', '988\uff0c24/7', '988,, 24/7',
    '416-555-0199, 8:30-4:30', '416-555-0199, 24h/24, 7j/7', '416-555-0199,,2041', '416-555-0199, 09:00',
    '416-555-0199, 2 rings', '416-555-0199 9:00', '0412 345 678 9:00', '116 123 (365 days a year)',
    '116 123, 365 days a year', '988, 365 days a year', 'Samaritans 116 123 (24 hours a day, 365 days a year)',
    '416 555 0199 24/7 ext 2041', '416-555-0199, 24/7, ext 2041', '416-555-0199 (24 hrs), ext 2041',
    '416-555-0199 or 416-555-0200 ext 2041', '13 Park Rd, 0412 345 678', 'Mum, 13 Park Rd, 0412 345 678',
    'Apt 13 Park St 604-555-0147', 'Unit 13 King St 0412 345 678', '13 High St, 07700 900123',
    'Flat 13 High St, 07700 900123', 'Flat 13 High Street 07700 900123', '13 Main St: 416-555-0199',
    '13 West St 416-555-0199', 'Room 13 Ward B 020 7946 0958', '13 Oak Ave 416-555-0199', 'Flat 2 0412 345 678',
    '21 0123 4567', '9-5 416-555-0199', '09-17: 020 7946 0958', '09-17 020 7946 0958', '09-17 416-555-0199',
    'Dr Patel 09-17 416-555-0199', 'Mon-Fri 09-17 416-555-0199', '(09-17) 416 555 0199', '08-20 416 555 0199',
    '08-20: 416 555 0199', '09-17 116 123', '(08-20) 116 123', '07-23 988', '09-17 988', '09-17 1-800-668-6868',
    '09-17 13 11 14', '08/20 412 345 678', '09-17 9876 5432', '09-17 70 201 201', '08-20 98765 43210',
    '09-17 8 912 345 67 89', '13YARN 0412 345 678', '13 Yarn (13 92 76)', '13 yarn 24/7', '13 Health', '13 health',
    '13 Health 24/7', '13 HEALTH (13 43 25 84)', '12 Health', '1 800 4 A Child', '1 800 4 a child', '1 800 4 A CHILD',
    '1800 4 A Child', '1-800-4-A-Child', '1 800 4-A-Child', '1 800 4 A Child (1-800-422-4453)', '1 800 4',
    '1800 Respect (1800 737 732)', '1 800 Contacts (1 800 266 8228)', '1-800-273-TALK (1-800-273-8255)',
    '1300 FLOWERS', '0808 FLOWERS', '011 44 20 7946 0958', '011 44 7700 900123', '011 1 416 555 0199',
    '011 52 55 1234 5678', '011 81 90 1234 5678', '011 49 30 12345678', '011 (44) 20 7946 0958',
    '011 44 (0)20 7946 0958', '011 44 20 7946 0958 2041', '011442079460958', '011 44 020 7946 0958',
    '011 39 06 6982 1234', '011 49 30/1234567', '011 82 10 1234 5678', '011 82 010 1234 5678', '010 82 10 1234 5678',
    '011 27 0 11 482 0123', '0011 1 416 555 0199', '0011 44 7700 900123', '0011 44 20 7946 0958',
    '0011 64 21 123 4567', '001 44 20 7946 0958', '001 416 555 0199', '010 44 20 7946 0958', '00 44 0 20 7946 0958',
    '+44 0 20 7946 0958', '+33 0 800 235 236', '+62 812 3456 78901', '0062 812 3456 78901', '+49 30 12345678 2041',
    '+49 30 12345678 030 12345679', '011 482 0123', '011 482-0123', '011-482-0123', '(011) 482-0123',
    'Johannesburg office 011 482 0123', '011-208-0123', '011 482 0000', '+27 11 482 0123', 'Rotterdam 010 412 0456',
    '010-412 04 56', '010 412 04 56', '010-412 0456', '010-4120456', '010-123-0456', 'Wavre 010 12 03 45',
    '010 20 01 23', '011-20 01 23', 'Sapporo 011-234-0567', '011 234 0567 (24/7)', '010 6552 0988', '011 2345 0678',
    '0113 496 0123', '0114 496 0000 2041', '011 2345 6789 2041', '011-12 34 56 (2041)', '010 12 34 56 (2041)',
    '010 12 34 56 / 2041', '010 1234 5678 010 8765 4321', '010 1234 5678 02 1234 5678', '010 123 4567 06 12345678',
    '011 123 4567 090 1234 5678', '0113 496 0000 020 7946 0958', '0114 496 0000 0114 496 0001',
    '0116 496 0000 0116 496 0001', '0114 496 0000 416 555 0199', '0113 496 0000 612 34 56 78',
    '011 482 1234 0412 345 678', '010 123 4567 0412 345 678', '011 234 0567 416 555 0123',
    '010 12 34 56 / 0412 345 678', '010 12 34 56 / 416 555 0100', '010 12 34 56 / 0475 12 34 56',
    '010/12.34.56 - 0475/12.34.56', '010 45 67 89 0475 12 34 56', '02/123.45.67 - 0475/12.34.56',
    '081/12.34.56 - 0475/12.34.56', '0412 345 678 416 555 0199', '0412345678 416 555 0123',
    '089 123 456 07 0151 12345678', '+49 89 123 456 07 030 12345678', '21 0123 4567 694 123 4567',
    '20 12 34 56 33 12 34 56', '+45 20 12 34 56 33 12 34 56', '612 34 56 78 91 123 45 67',
    '8 495 123 12 12 / 8 912 345 67 89', '(06-1) 234-5678', '(06-20) 123-4567', '(06-20)123-4567', '06-20 123-4567',
    '06/20 123 4567', '06/1 234 5678', '06-46 123 456', 'Dad 06-20 123 4567', '+36 20 123 4567', '0-22 123 45 67',
    '(0-22) 123 45 67', '01-23 45 67 89', '02-12 34 56', '08-20 62 08 64', '07-12 34 56 78', '0-12 345 67 89',
    '(08-20) 123 4567', '01-23 45 67 89 ext 12', '0 22 123 45 67', '02 12 34 56', '01-23-45-67-89', '01.23.45.67.89',
    'Mum 09-17 416-555-0199', '9-5 416 555 0199', '089 123 456 07', '0151 234 567 01', '0711 123 456 0',
    '0812 3456 78901', '0812-3456-78901', '+7 495 123 12-12', '+7 495 123-12-12', '8 495 123 12-12',
    '8 (495) 123-12-12', '116 123 10-12', '416 555 0199 10-12', '+7 495 123 12-12 9-5', '+7 495 123 12-12 10-12',
    '8 495 123 12-12 09-17', '0011 7 495 123 12-12', '007 495 123 12-12', '+375 17 123 12-12', '8 017 123 12-12',
    '00375 17 123 12-12', '+380 44 123 12-12', '717 003 717 10-14', '8 912 345 67 89 10-12', '612 34 56 78 10-12',
    '333 123 4567 10-12', '1800 55 1800 10-12', '0118 496 0000 10-12', '70 201 201 11-05',
    'Livslinien 70 201 201 11-05', 'Livslinien 70 201 201 (11-05)', 'Livslinien 70 201 201 kl. 11-05',
    '22 40 00 40 10-14', '6123 4567 10-18', 'Telefono Amico +39 02 2327 2327 10-24', '+39 333 123 4567 09-18',
    '+81 90 1234 5678 10-12', '+52 55 1234 5678 09-18', '+91 98765 43210 09-17', '0049 151 12345678 08-20',
    'Beyond Blue 1300 22 4636 08-20', 'Kids Helpline 1800 55 1800 08-20', 'Pieta 1800 247 247 08-20',
    '089 123 456 10-12', '+49 30 1234567 10-18', '0800-0113 10-22', '030 1234567 08-20', '0412 345 678 09-17',
    '06 77 20 24 ore 9-18', 'Tel. 06 44 23 11 ore 9-13', '0471 22 33 18 ore 8-12', '03 88 22 33 12 h 9-18',
    '03 88 22 33 12 h24', '01 45 39 40 24 h 24', '116 123 24 h', '13 11 14 24 h', '416\u2011555\u20110199',
    '416\u2013555\u20130199', '416\u2014555\u20140199', '(416) 555\u20120199', '416\u2212555\u22120199',
    '416\u2015555\u20150199', '0412\u2010345\u2010678', '416\u00a0555\u00a00199', '+1\u00a0416\u2011555\u20110199',
    '416\u00ad555\u00ad0199', '416\u200b555\u200b0199', '416\u2060555\u20600199', '416_555_0199',
    '\uff14\uff11\uff16 555 0199', '\uff10\uff14\uff11\uff12 \uff13\uff14\uff15 \uff16\uff17\uff18',
    '\ufeff416 555 0199', '\u200e+1 416 555 0199', '\u202a+44 20 7946 0958\u202c', '(416)\u00a0555\u20110199',
    '+44\u2013(0)20 7946 0958', '+44\u00a0(0)\u00a020\u00a07946\u00a00958', '+61\u00a0412\u00a0345\u00a0678',
    '116\u00a0123', '116\u202f123', '13\u00a011\u00a014', '0412\u2009345\u2009678', '9\u20118\u20118',
    '1\u2011800\u2011273\u20118255', '1\u2011800\u2011273\u2011TALK', '1\u2013800\u2013FLOWERS', '0800\u00a0FLOWERS',
    '13\u00a0YARN', '988\u00a0(24/7)', '116\u00a0123\u00a0(24/7)', '0412\u00a0345\u00a0678\u00a024/7',
    '416\u2013555\u20130199 (24/7)', '416-555-0199 24\u20137', '416-555-0199 (9am\u20135pm)',
    '416-555-0199\u00a0ext.\u00a02041', '07700\u00a0900\u00a0123 (mob)', '24/7 helpline: 116 123', '+998 71 123 12-12',
    '+995 32 212 12-12', '+374 10 12 12-12', '+373 22 12 12-12', '+994 12 123 12-12', '+996 312 12 12-12',
    '+993 12 12 12-12', '+992 37 221 12-12', '00998 71 123 12-12', '+998 71 123 45 67 10-12', '+39 02 2327 2327 10-24',
    '+34 91 084 00-24', '116 123 7x24', '416 555 0199 24 x 7 x 2041', '(+44) (0)20 7946 0958',
    '(+33) (0)1 23 45 67 89', '(+44) 20 7946 0958 ext 12', '0049 89 123 456 07 030 12345678',
    '+49 89 123 456 07 0049 151 12345678', '089 123 456 07 0049 30 12345678', '011 49 30 12345678 2041',
    '011 49 151 12345678 2041', '0900-1700 416 555 0199', '0830 - 1630 0412 345 678', '0900-1700: +44 20 7946 0958',
    '0800-1111', 'line 2 612 34 56 78', 'crisis line 13 11 14', 'main line 8 495 123 12-12', '24 hour line 13 11 14',
    '416-555-0199,2041 9-5', '416-555-0199,24 / 7 days', '13 11 14 - 9 - 5', '13 11 14 - 7 days', '116 123 24/7 365',
    'Samaritans 116 123, 24 hours a day, 365 days a year', '116 123 24 hours a day 365 days a year',
    '416-555-0199 24/7 x 2041', '416-555-0199 24/7 x2041', '416-555-0199 24/7 poste 2041',
    '416-555-0199 (9-5) ext. 2041', '416-555-0199 9am-5pm ext 2041', '416-555-0199 Mon-Fri ext 2041',
    '416-555-0199 (office) ext 2041', '416-555-0199 24/7 extension 2041', '416-555-0199 24/7 Ext. #2041',
    '416-555-0199 24/7 ext: 2041', '416-555-0199 24/7 ext-2041', '416-555-0199, 24/7; ext 2041',
    '416-555-0199 24/7, 416-555-0200 ext 2041', '416-555-0199 24/7 then 416-555-0200 x 2041',
    '416-555-0199 24/7 fax 416 555 0200 ext 2041', '416-555-0199 24/7 text 741741 ext 22', '988 24/7 ext 2041',
    '416 555 0199 24/7 ext 2041 (Mon-Fri)', '416 555 0199 24/7 ext 20 41', '416 555 0199 24/7 ext 2041 or 2042',
    '416-555-0199, 9-5, ext 2041', '416-555-0199, 9:00, ext 2041', '416-555-0199 open 365 days ext 2041',
    '416 555 0199 365 days', '416 555 0199 (365)', '416 555 0199, 365', '988, 7 days a week', '988 7 days',
    '988, 1 ring', '988, 3 rings', '988, 09:30', '988, 9:30', '988, 12:00', '988,9', '988,24', '988, 24', '988, 24 h',
    '988; 365 days', '116 123 365 days', '116 123 365-days', '116 123 (365 days)', '116 123 \u2013 365 days a year',
    '116 123 open 365 days', '0800 1111, 365 days a year', '116 111 365 days a year', '+44 116 123 365 days',
    '416 555 0199 x 22 24/7', '416-555-0199 ext 2041 24/7', '416 555 0199 24/7 ext. 2041.', '416 555 0199 24/7 x 9',
    '416 555 0199 24/7 x 99', '416 555 0199 24/7 xt 2041', '416 555 0199 (24/7) (ext 2041)',
    '416 555 0199, 24/7 ext.2041', '416 555 0199 hours 9-5 ext 2041', '416 555 0199 open 7 x 24', '416 555 0199 7x24',
    '416 555 0199 (7 x 24)', '988 7 x 24', '416 555 0199 7 x 24 hours', '416 555 0199, 7x24', '416 555 0199 24 x 7',
    '416 555 0199 365 x 24', '416 555 0199 365x24', '416 555 0199 24/7, x 24', '416 555 0199 open 24 hrs x 7 days',
    '0412 345 678 (mon-fri) x 12', '416 555 0199 24/7 (x 12)', '416 555 0199 24/7 ext 1234567',
    '416 555 0199 24/7 ext 12345', '988 (24/7) ext 1', '988 24/7 x 1', '416 555 0199 24/7 p 2041',
    '416 555 0199 24/7 #2041', '416 555 0199 24/7, 2041', '416 555 0199 24/7; 2041', '416 555 0199 (24/7), 2041',
    '0412 345 678 day or night', '0412 345 678 days, 0412 345 679 nights', 'Call 1300 659 467 day or night',
    '1300 659 467 day or night', '02 9876 543 day or night', '0800 543 354 day or night', '116 123 day or night',
    '416 555 0199 day or night', '13 11 14 day or night', '+61 412 345 678 day or night', '0412 345 678 (day)',
    '0412 345 678 day', '0412 345 678 days', '1800 650 890 day or night', '0800 678 1602 day or night',
    '800 274 274 days', '0412 345 678 every day', '0412 345 678 7 days', '0412 345 678 365 days',
    'Call 116 123 day or night', '116 123, day or night', '116 123 - day or night', '116 123 (day or night)',
    '116 123 any time day or night', 'Samaritans 116 123 day or night',
    'Suicide Call Back Service 1300 659 467 day or night', 'Lifeline 13 11 14 day or night',
    'Kids Helpline 1800 55 1800 day or night', 'Beyond Blue 1300 22 4636 day or night', '0800 1111 day or night',
    '1800 247 247 day or night', '116 111 day and night', '116 123 days a week', '0800 678 1602 day and night',
    '08457 90 90 90 day or night', '988 day or night', '741741 day or night', '416-555-0199, 2041 front desk',
    '416-555-0199,2041 Sam', '416-555-0199;2041 reception', '416-555-0199, 2041 (front desk)',
    '0412 345 678, 2 Smith St', '416-555-0199, 2 rings then hang up', '416-555-0199,,2041 then #',
    '988, 1 for veterans', '988, press 1', '988,1 veterans', '01144 20 7946 0958', '010 82 010 1234 5678',
    '011 49 30 1234567', '011 33 1 23 45 67 89', '011 61 2 9876 5432', '011-44-20-7946-0958', '011.44.20.7946.0958',
    '010 1 416 555 0199', '01144 7700 900123', '011447700900123', '011 7 495 123 45 67', '011 86 10 6552 0988',
    '010 86 10 6552 0988', '01144-20-7946-0958', '01144 207 946 0958', '011 4420 7946 0958', '01133 1 23 45 67 89',
    '0114420 7946 0958', '01149 30 1234567', '01161 2 9876 5432', '01139 06 6982 1234', '01181 3 1234 5678',
    '01082 10 1234 5678', '01086 10 6552 0988', '01127 11 482 0123', '01131 20 123 4567', '011 27 11 482 0123',
    '010-1234-5678', '010 1234 5678', '010.1234.5678', '(010) 1234 5678', '011 2345 6789', '011-2345-6789',
    '011 4567-8901', '011 15 1234-5678', '011 15 4567 8901', '(011) 4567-8901', '011 482 0123 416 555 0199',
    '011 482 0123 0412 345 678', '011 482 0123, 0412 345 678', '011 482 0123 / 082 123 4567',
    '011 482 0123 082 123 4567', '010 1234 5678 / 02 1234 5678', '010 1234 5678 (mobile)', '010 1234 5678 24/7',
    '010 1234 5678 9-18', '010 1234 5678 09-18', '011 2345 6789 10-12', '010 412 0456 09-17', '0113 496 0000 09-17',
    '011 482 0123 08-17', '011 482 0123 ext 22', '011 482 0123 x22', '011 482 0123, 22', '010 6552 0988 2041',
    '010 6552 0988 12', '010 6552 0988 0412 345 678', '010 6552 0988 010 6552 0989', '011 2345 6789 011 2345 6790',
    '0113 496 0000 0113 496 0001', '0115 496 0000 0115 496 0001', '0115 496 0000', '0116 496 0000',
    '011 82 2 123 4567', '010 1 800 273 8255', '011 54 9 11 1234 5678', '011 54 11 4567 8901', '011 91 11 2345 6789',
    '011 20 10 1234 5678', '011 86 10 6552 0988 ext 12', '011 44 20 7946 0958 0412 345 678',
    '011 44 20 7946 0958, 0412 345 678', '011 44 20 7946 0958 24/7', '011 49 30 1234567 2041',
    '+44 20 7946 0958 0412 345 678', '+44 20 7946 0958 07700 900123', '+44 20 7946 0958 020 7946 0959',
    '0044 20 7946 0958 07700 900123', '+44 7700 900 012 07700 900123', '+61 2 9876 0543 0412 345 678',
    '+61 412 345 078 02 9876 5432', '+64 9 123 0456 021 123 4567', '+353 1 234 0567 087 123 4567',
    '+39 06 6982 0123 333 123 4567', '+33 1 23 45 67 89 06 12 34 56 78', '+31 20 123 0456 06 12345678',
    '+49 30 1234 0567 0151 12345678', '+27 11 482 0123 082 123 4567', '020 7946 0958 07700 900123',
    '020 7946 0958 0412 345 678', '0412 345 078 02 9876 5432', '02 9876 0543 0412 345 678',
    '01 23 45 67 89 06 12 34 56 78', '+1 416 555 0199 0412 345 678', '1 416 555 0199 0412 345 678',
    '+44 20 7946 0958, 07700 900123', '0044 20 7946 0958 / 07700 900123', '00 44 20 7946 0958 07700 900123',
    '0044 113 496 0000 / 07700 900123', '001 416 555 0199 / 0412 345 678', '00 1 416 555 0199 / 416 555 0123',
    '0011 1 416 555 0199 416 555 0123', '011 44 20 7946 0958 / 07700 900123', '00 33 1 23 45 67 89 / 06 12 34 56 78',
    '00 49 30 1234 0567 / 0151 12345678', '0049 30 1234 0567 0151 12345678', '00 61 2 9876 0543 / 0412 345 678',
    '00 61 412 345 078 / 02 9876 5432', '08-20 Uhr 416 555 0199', 'Mon-Fri 08-20 416 555 0199', '06-30 123 4567',
    '06-70 123 4567', '(06 20) 123 4567', '06 20 123 4567', '06-20-123-4567', '06-1-234-5678', '06-20 1234567',
    '06-1 2345678', '06-20 123 456', '06 1 234 5678', '06-09 416 555 0199', '06-18 416 555 0199', '06-18 116 123',
    '06-22 988', '(06-18) 116 123', '10-18 416 555 0199', '10-18 0412 345 678', '24/7 416 555 0199',
    '24/7 0412 345 678', '9am-5pm 416 555 0199', '09:00-17:00 416 555 0199', '09.00-17.00 416 555 0199',
    '9-17 416 555 0199', '8-20 0412 345 678', '06-20 116 123', '06-22 116 123', '06-24 116 123', '(06-22) 116 111',
    '06-22 116 111', '06-12 116 123', '06-14 116 006', '06-22 211 234', '06-22 13 11 14', '06-22 1 800 273 8255',
    '06-20 1-800-273-8255', '06-24 0800 1111', '06-22 0412 345 678', '06-22 020 7946 0958', '06-23 70 201 201',
    '06-22 612 34 56 78', '06-22 9876 5432', '06-22 212 345', '06-22 123 4567', '09h-17h 416 555 0199',
    '09-17h 416 555 0199', '08:00-20:00 116 123', '08.00-20.00 116 123', 'Mon-Fri 09-17: 116 123',
    '09 - 17 416 555 0199', '09 \u2013 17 416 555 0199', '09-17, 416 555 0199', '09-17 - 416 555 0199',
    '09-17 / 416 555 0199', '09-17 +44 20 7946 0958', '09-17 0044 20 7946 0958', '09-17 1 416 555 0199',
    '07-19 07700 900123', '+7 495 123 45 67', '+7 495 123-45-67', '8 495 123-45-67', '8 (495) 123-45-67',
    '+7 (495) 123-45-67', '+7 912 345-67-89', '8 912 345-67-89', '+7 495 123 12-12 10-18', '8 495 123 12-12 09-21',
    '+7 495 123 10-18', '8 495 123 10-18', '8 800 200-01-22', '8 800 2000 122', '8-800-2000-122', '8 800 200 01 22',
    '+7 727 123 12-12', '+380 44 123 45 67', '+380 44 123-45-67', '+375 17 123-45-67', '+375 29 123-45-67',
    '0 44 123 12-12', '044 123 12-12', '044 123-45-67', '8 044 123 12-12', '988 10-12', '24 ore su 24',
    '06 77 20 24 24 ore su 24', '06 77 20 24, 24 ore su 24', '02 2327 2327 24 ore', '02 2327 2327 24 ore su 24',
    '02 2327 2327 (24 ore)', '02 2327 2327 ore 10-24', '03 88 22 33 12 24h/24', '03 88 22 33 12 24 h/24',
    '03 88 22 33 12 H24', '03 88 22 33 12 h 24', '03 88 22 33 12 24h', '03 88 22 33 12 24 h',
    '01 45 39 40 00 24h/24 7j/7', '06 77 20 24 ore 9', '06 77 20 24 ore 09:00-18:00', '06 77 20 24 h 9h-18h',
    '06 77 20 24 h9-18', '0471 22 33 18 ore 8.30-12.30', '06 77 20 12 ore', '06 77 20 12 ore pasti', '06 77 20 24 h',
    '06 77 20 24 h.', '06 77 20 24 h,', '06 77 20 24 h (Mon)', '06 77 20 24 h/24', '06 77 20 24 ore,',
    '0471 22 33 18 ore: 8-12', '0471 22 33 18 ore 8 - 12', '0471 22 33 18 dalle ore 8 alle 12', '800 86 00 22 h24',
    '800 86 00 22 H 24', '02 48 01 07 24 h 24', '01 45 39 40 24 24h/24', '01 45 39 40 12 24 h/24',
    '09 72 39 40 50 24h/24', '09 72 39 40 50 24 h/24 7j/7', '01 45 39 40 12 24h/24, 7j/7', '01 45 39 40 12 (24h/24)',
    '01 45 39 40 12 de 9h \u00e0 18h', '01 45 39 40 12 9h-18h', '01 45 39 40 12 h 9-18',
    '02 2327 2327 tutti i giorni ore 10-24', '02 2327 2327 dalle 10 alle 24', '06 77 20 24 orario 9-18',
    '800 274 274 ore 9-20', '0471 22 33 18 Ore 8-12', '0471 22 33 18 ORE 8-12', '0471 22 33 18 ore 8\u201312',
    '0471 22 33 18 ore 8,30-12', '0471 22 33 18 h. 8-12', '0471 22 33 18 h: 8-12', '0471 22 33 18 hrs 8-12',
    '0471 22 33 18 Std. 8-12', '0471 22 33 18 uur 8-12', '0471 22 33 18 Uhr', '0471 22 33 18 Uhr 8-12',
    '030 12 34 56 Uhr', '1-866-4-U-Trevor', '1-866-4-u-trevor', '1-888-4-SAFE-ME', '1-800-4-ANOTHER',
    '1-877-4-HELP-NOW', '1-800-9-FLOWERS', '866-4-U-TREVOR', '+1 866 4 U TREVOR', '1-866-4-U-TREVOR 24/7',
    '1-866-4-U-TREVOR text START to 678678', 'Call 1-866-4-U-TREVOR or text 678-678', '(+44) 20 7946 0958',
    '(+1) 416-555-0199', '+44 (0) 20 7946 0958', '+44(0)20 7946 0958', '+44 (0)20 7946 0958 ext 12', '(0)20 7946 0958',
    '416 555 0199x2041', '416 555 0199 , 2041', '416 555 0199 ext2041', '416 555 0199 Ext. 2041',
    '416 555 0199 EXT 2041', '416 555 0199 extension: 2041', '416 555 0199 ext. no. 2041', '416 555 0199 X 2041',
    '416 555 0199 poste 2041', '416 555 0199 ext 2041.', '+1 416 555 0199 ext 20 41', '416 555 0199 2',
    '1 416 555 0199 2', '416 555 0199 12', '0412 345 678 9', '  416 555 0199  ', '08 9123 4567', '(08) 9123 4567',
    '+33 (0)1 23 45 67 89', '8 (800) 200-01-22', '116 123 7 days', '116 123 day',
    'Samaritans 116 123 any time day or night', '116 123 any time, day or night', '116 123 24 hours a day',
    '116 123 open every day', '07700 900 123 day or night', '+32 470 12 34 56 day or night',
    '0044 20 7946 0958, 07700 900123', '0044 20 7946 0958 or 07700 900123', '0044 20 7946 0958',
    '0044 20 7946 0958 / 0412 345 678', '0044 20 7946 1958 / 07700 900123', '+49 89 123 456 07 / 612 34 56 78',
    '+49 89 123 456 07', '089 123 456 07 / 0612 34 56 78', '00 49 89 123 456 07 / 0151 12345678',
    '0044 7700 900123 / 0044 20 7946 0958', '0061 2 9876 0543 / 0412 345 678', '06-22 416 555 0199', '06-1 234 567',
    '06-30 123 456', '06-30 234 5678', 'Open 06-22: 116 123', '06-22h 116 123', '6-22 116 123', '06:00-22:00 116 123',
    '416-555-0199, 12 Smith St', '416-555-0199,2041 Dr Patel', '416-555-0199 ext 2041 Sam',
    '416-555-0199, ext 2041 Sam', '416-555-0199,2041 ask for Sam', '416 555 0199 open 24 x 7', '116 123 open 7 x 24',
    '0412 345 678 7 x 24', '416 555 0199 open 7 \u00d7 24', '416 555 0199 24/7 x 2041', '416 555 0199 24/7 x 20',
    '416 555 0199 (24/7) x2041', '416 555 0199 Mon-Fri 9-5 x 41', '988 press 1', '(+61) 412 345 678',
    '(+44)20 7946 0958', '0900-1700 988', '0900-1700 555-0199', '0900-1700 (416) 555-0199', '0900 to 1700 988',
    'Mon-Fri 0900-1700 - 3114', '0900-1230 24/7', '0800-1230 24/7', '020 7946 0958 3 days a week',
    '416 555 0199 14 days', '988 2 rings', '988 5 mins', '988 1 for English', '13 11 14 days', '13 11 14 14 days',
    '116 123 24x7x365', '116 123 24 x 7 x 365', '116 123 7 x 24 x 365', '116 123 24/365', '24x7x365 416-555-0199',
    '24 ore su 24 555-0199', '988 (9 - 5pm)', '116 123 9 till 5pm', '988 9 bis 17', '988 9 \u00e0 17h',
    '988 9 to midnight', '416 555 0199 09 to 17:00', '+49 30 12345678 09 to 5 pm', '+31 6 12345678 21 \u2013 10pm',
    '0161 496 0000 - 6pm', '1800 55 1800 - 9:00', '8 (495) 123-12-12 09 to 17:00', '00998 71 123 12-12 09 to 17:00',
    '011 44 0114 496 0000 - 6pm', '9 - 5 - 13 11 14', '9 - 13 11 14', 'until 10pm \u2014 13 11 14',
    '6pm \u2014 1 800 273 8255', '6pm \u2014 0800 1111', 'from 9am - 1300 22 4636', 'until 5 - 00 47 412 34 567',
    'from 6 \u2013 8 (912) 345-67-89', 'until 8 \u2014 8 495 123 10-18', 'from 8 \u2013 22 12 34 56',
    '9am - 1700 0044 113 496 0000', '06-30/123-4567', '06-1/234-5678', '06 30/123 4567', 'Mum: 06-30/123-4567',
    '1 416/555-0199', '0 6221/123456', '8 495/123-45-67', '8 495/123 12-12 09:00-17:00', '024 / 1 (416) 555 0123',
    '024 / 116 123', '416-555-0199,2041 (1 for English)', '416-555-0199,2041 (416 555 0123)',
    '416-555-0199,2041 \u00b7 0412 345 678', '416-555-0199,2041 (9 - 5pm)', '416-555-0199,2041 (24/365)',
    '416-555-0199,2041 \u00b7 24*7', '416-555-0199,2041 1 (416) 555 0123',
    '416-555-0199,2041 \u2013 001 82 10 1234 5678', '800-273-8255;2041 0044 (07700) 900123',
    '416-555-0199, 1 416 555 0123', '416-555-0199,12 till 9', '416-555-0199 ask for ext 2041',
    '+1 (416) 555-0199,12 (912-345-678)', '00358 (40) 123 4567, no. 2', '0061 2 9876 5432 1 800 273 8255',
    '+61 2 9876 5432 1 800 273 8255', '555-0199 011-46 (08) 123 456 78', '988 (001 86 021 6123 4567)',
    '988 0412 345 678', '911 \u00b7 85258', '3114 \u2013 00 31 10 412 0456', '3114 (0031 10 412 0456)',
    '1813 (551 234 5678)', '85258 (211)', '000 (912-345-678)', '000 \u2013 011-64 (21) 123-4567',
    '1800 247 247 001 353 (0)1 234 5678', '06-20 1234567 021 1234 5678',
  ];
}

// ── Every input in the round-8 dialling issue files and in round 9's (r9-01): the reports' own
// examples, as they wrote them.
function issueInputs() {
  return [
    '3 days a week', '2 days', '14 days', '0412 345 678 2 days a week', '07700 900123 4 days a week',
    '030 1234567 3 days a week', '+49 30 1234567 3 days a week', '02 9876 5432 4 days', '0800 1111 2 days a week',
    '116 123 3 days a week', 'Samaritans 116 123 (3 days a week)', '0412 345 678 10 days', '13 11 14 1 day',
    ' 3 days a week', '4 days', '1 day a week', '3 days/week', '10 days', '30 days', '(07700)900123 3 days a week',
    '01.23.45.67.89 3 days a week', '7 days', '7 days a week', '365 days', '020 7946 0958 - 3 days a week',
    '2 days a week', '1 day', '10/14/30 days', '13 11 14 days a week', '0900-1700', '0900-1700 116 123',
    '0900-1700 13 11 14', '0900-1700 555 0199', '0800-2000 555 0199', '0900-1700: 116 123', '0830-1630 0412 345 678',
    '1111', '0800-1200 24 uur', '0800-2000 (9-17)', '0800-2000, 2041', '0800-0000 116 123', '1800-1200 1234',
    '(2 rings)', '(5 mins)', '(3 days a week)', '(9 \u00e0 17 h)', '(24x7x365)', '(12 Smith St)',
    ', 2041 (416 555 0123)', ';2041 (416 555 0123)', '020 7946 0958,2041 (07700 900123)',
    '800-273-8255, 0044 (07700) 900123', ' (1 for English)', ' (416 555 0123)', ',2041', ',2041 (416 555 0123)',
    ',2041 \u00b7 0412 345 678', ', 0044 (07700) 900123', ' 900123', ',0044 (07700) 900123',
    '416-555-0199, 020 (7946) 0958', ',2041 (1 for English)', '416-555-0199,2041 (2 rings then hang up)',
    '0412 345 678,12 (2024)', '020 7946 0958,2041 \u00b7 24*7', '416-555-0199,2041 (010-123-0456)', ' ext 2041',
    '(9 - 5pm)', '(24/365)', '(2024)', ',2041 (24/365)', ',2041 (2 rings then hang up)', ',2041 (2024)', '9', ',0044',
    ',2041 (9 - 5pm)', ',2041 \u00b7 24*7', '7 x 24', '7 x 24 hours', '(7 x 24)', '365 x 24', '7 X 24',
    '020 7946 0958 7 x 24', '7 x 24 416 555 0199', '24/7 x 2041', '416 555 0199 x 24', '416 555 0199 7 x 24 x 365',
    'open 7 x 24 x 365', '116 123 7x24x365', '416 555 0199 24 x 7 x 365', '(24 x 7 x 365)', '24/7 x 365',
    '13 11 14 24x7x365', '0412 345 678 24x7x365', '24 x 7 x 365: 116 123', '7 x 24 x 365', '24 x 7 x 365', '24x7x365',
    'x 24', ',365', '0061 412 345 678 1 416 555 0199', '0049 30 1234567 1 416 555 0199',
    '001 82 2 1234 5678 1 (416) 555 0199', '0412 345 678 - 1 416 555 0199', '1', '0412 345 678 1 416 555 0199',
    '9 - 5pm', '988 \u2013 9 till 5pm', '116 123 (9 - 5 pm)', '116 123 (10 to 10pm)', '13 11 14 (9 to 5pm)',
    '741741 (9 - 5pm)', '0800 1111 9 till 5pm', '555-0199 9 to 5pm', '+49 30 12345678 9 - 5pm',
    '+61 412 345 678 9 - 5pm', '333 123 4567 9 - 5pm', '(06-1) 234-5678 9 till 5pm', '9 to 5pm', '9 till 5pm',
    '9 until 5pm', '10 to 10pm', '9 \u2013 17:00', '9 - 5 pm', '8 to 8pm', '12 - 6pm', '13 11 14 - 6pm',
    '+49 89 123 456 07 - 6pm', '001 7 (495) 123 12 12 - 6pm', '1323', '1393', '8 612 34567', 'Y - 06', '9.00 - 17.00',
    '22.00 - 06.00', 'Mon\u2013Fri 9:00 \u2013 17:00 \u2013 06 12 34 56 78',
    'Lun\u2013Ven 9h \u2013 17h \u2013 01 45 39 40 00', '9am - 5pm - 1 800 273 8255', '9 - 17 - 8 800 2000 122',
    '9:00 - 17:00 - 00 44 20 7946 0958', '8am - 8pm - 02 9876 5432', '9.00 - 17.00 - 08 9876 5432',
    '22.00 - 06.00 \u2013 02 9876 5432', '22.00 - 06.00 - 1 (416) 555-0199', '9 - 5', '5 - 13', '17:00 \u2013 06',
    '9:00 - 17:00', '8am - 8pm', 'Mon\u2013Fri 9:00 \u2013 17:00', '9h - 17h', '9am - 5pm', '06-20/123-4567',
    '06-80/820-111', '04 72/12 34 56', '02 9876/5432', '0412 345 678 ask for Dr Patel', '116 123 ask for Dr Lee',
    '020 7946 0958 see Dr Smith', '0412 345 678 my GP Dr Lee', '020 7946 0958 Harley St', '+44 20 7946 0958 Harley St',
    '13 11 14 Main Rd', '0800 1111 Church Lane', '416 555 0199 Main St', '0161 496 0000 Oxford Rd',
    '0412 345 678 no way', '0412 345 678 family court', '12 Smith St', '2 Smith St', '1 Main St',
    '0412 345 678 George St', '116 123 one way', '678 ask for Dr', '0800', '+64 (9) 123-4567 12 Smith St',
    '0412 345 678 12 Smith St', '01 45 39 40 12 until 10pm', '01 45 39 40 12 - 6pm', '01 45 39 40 12 - 22h',
    '06 12 34 56 12 until 10pm', '+33 6 12 34 56 12 - 6pm', '+41 44 123 45 12 - 6pm', '+45 12 34 56 12 - 6pm',
    '13 11 14 until midnight', '8 495 123 12 12 until midnight', '8 800 200 01 22 until midnight',
    '+7 495 123 12 12 until midnight', '+49 30 1234 1200 - 6pm', '+61 2 9876 1200 - 6pm', '+353 1 234 1000 till 10pm',
    '555 1200 to 5pm', '1300 22 1200 - 6pm', '- 6pm', 'to 6pm', 'until 10pm', '- 18:00', '\u00e0 22h', 'bis 22 Uhr',
    'bis 17', ' - 6pm', '02 12 34 56 10 to 10pm', '22 Uhr', '01 45 39 40 12', '+33 6 12 34 56 00', '044 123 45 12',
    '+49 30 1234 1200', '+61 2 9876 1200', 'bis 17 Uhr', '044 123 45 12 until 6pm', '+61 2 9876 1200 till 10pm',
    '+353 1 234 1000 until 6pm', '555 1200 until 6pm', '089 123 456 07 - 6pm', '06 12 34 56', '024 0900 - midnight',
    '22 33 44 12', '02 12 34 56 12 - 6pm', '06 12 34 56 12', '+33 6 12 34 56 12', '00',
    '01 45 39 40 00 (416) 555-0199', '06 12 34 56 00 (1-800-273-8255)', 'Mum 06 12 34 56 00 (1 800 273 8255)',
    '02 345 67 00 (416) 555-0199', '010 123 45 00 (416) 555-0199', '+47 22 33 44 00 416 555 0199',
    '+45 12 34 56 00 (1 800 273 8255)', '01 45 39 40 00, 44 20 7946 0958', '02 12 34 56 00 82 (2) 1234-5678',
    '912 34 56 00', '22 33 44 00', ' 00', '01 45 39 40 00', '+33 1 45 39 40 00', '01 45 39 40 00 44 20 7946 0958',
    '00 416 555 0199', '00 41 65550199', '000 800 440 2038', '800 440 2038', '000 800 919 1694', '000 800 9191694',
    '(000) 800 919 1694', '000-800-440-2038', '000 800 100 9009', 'Microsoft 000 800 440 2038', '800', '9 til 5',
    '116 123 9 til 5', '020 7946 0958 9 til 5', '0412 345 678 9 til 5', '988 9 til 5pm', '13 11 14 9 til 5',
    '0800 1111 9 til 5', '116 123 9 thru 5', '9 through 5pm', '116 123 12 noon - 8pm', '9am til 5pm', 'til 10pm',
    '(9 til 5)', ', 9 til 5', '9 thru 5', '12 noon', 'til 5', '12 noon - 8pm', '0900-1700 hrs: 116 123',
    'Open 0900-1700 hrs: 116 123', '0900-1700 hrs 020 7946 0958', 'GP 0900-1700 hrs 0161 496 0000',
    '0900-1700 hrs 416 555 0199', '0800-2000 hrs 0800 1111', '0900-1700 Uhr 030 1234567', '0900-1700 daily: 116 123',
    '0900-1700 Mon-Fri: 116 123', '0900-1700 (Mon-Fri) 116 123', '0900hrs-1700hrs 0161 496 0000', '988 0900-1700hrs',
    '0900-1700 h 116 123', 'Mo-Fr 0900-1700 116 123', '0900-1700 hrs ', '0900-1700 hrs: ', '0800-2000 hrs - ',
    '0900-1700 hrs', '116 123 0900-1700hrs', '-0', '089 1200-0', '+49 89 1200-0', '+49 30 2000-0', '+43 1 1200-0',
    '(030) 1200-0', '030 1200-1500', '01 2130-0', '(11) 2130-1500', '+55 11 2345-1200', '+54 11 2130-1500',
    '+81 3 1200-1500', '+82 2 1200-1500', '+886 2 2130-1500', '03-2130 5051', '+60 3-1745 0754', '089 HHMM-0',
    '(11) HHMM-2345', '+49 89 HHMM-0', '(11) HHMM-HHMM', '+81 3 HHMM-HHMM', '03-HHMM 5051', '+60 3-2130 5051',
    '0711 1200-0', '089 1215-0', '089 1234-0', '089 2101-0', '+49 89 1201-0', '+55 11 3456-7890', '03-1200-1500',
    '+81 3-1200-1500', '03-2130', '020 7946 0958 see Dr Khan', '0161 496 0000 Harley St', '416 555 0199 on the way',
    '0958 see Dr', '0199 on the way', '+44 20 7946 0958 see Dr Khan', '0412 345 678 Dr Patel',
    '+33 1 45 67 89 14 until 10pm', '01 45 67 89 10 till 22:00', '+45 70 20 12 14 until 22:00',
    '+32 2 649 95 14 to 10pm', '06 12 34 56 14 - 18:00', '01 45 67 89 10 till midnight', '14', '10',
    '01 45 67 12 30 day or night', '06 12 34 56 30 day or night', '+46 8 626 694 30 day or night',
    '01 45 67 89 14 days a week', '07 21 17 30 nights only', '02 74 75 06 00 1200-1400', '416 555 0011 0900-1700',
    '281 220 001 0900-1700', '020 7946 0011 0900-1700', '+34 918 537 010 1200-1400', '+966 56 680 0055 0830\u20131630',
    '+358 9 805 0033 0900-1700', '012-995 0062 \u2014 03-7627 2929', '0011 0900-1700', '+44 20 7946 0011 0900-1700',
    '03-7627 0062 \u2014 012-995 2929', '9am-5pm', '(0900-1700)', ', 0900-1700', ', 0800hrs-1700hrs',
    '416 555 0199, 0800hrs-1700hrs', '416 555 0199, then extension 0800', '416 555 0199; 0800hrs-1700hrs',
    ', 0900h-1700h', ', 0900hrs', '0800hrs-1700hrs', '0800h', ', 0800 hrs - 1700 hrs', '; 0900hrs-1700hrs',
    'then extension 0800', '020 7946 0958, 0800hrs-1700hrs', '0800 hrs - 1700 hrs', '0900-1700:020 7946 0958',
    'Weekdays 0900-1700:0917 640 4797', '0900-1700:416 555 0199', 'Mon-Fri 0900-1700:020 7946 0958', '1700:0',
    '9-5:30', 'Room 112 - 0412 345 678', 'Suite 911 416 555 0199', 'Room 999 - 020 7946 0958',
    'Unit 000 - 0412 345 678', 'Bed 112 020 7946 0958', 'Office 120 - 416 555 0199', 'Room 112 0412 345 678',
    'Room 214 - 0412 345 678', '<room word> <1-4 digits incl. 112/911/999/000/1xx>', '1 800 (273) talk',
    '1-800-(273)-talk', '0800 (123) help', '1 800 (273) Talk', '1 800 (273) TALK', '(800) 273-talk',
    '1 (800) 273-talk', '85258 (211) text',
    // round 10 (r10-01)
    '416-555-0199 24x7', '1800-599-0019 24x7', '14416 24x7', '+91 98765 43210 24x7', '0800 123 4567 7x24', '416-555-0199 24 x 7',
    '416-555-0199 24X7', '416-555-0199 7x24', '416-555-0199 7 x 24', '416-555-0199 - 24x7', '416-555-0199  24x7', '416-555-0199 - 24 x 7',
    '416-555-0199 24x365', '06 12 34 56 78 x12', '06 12 34 56 78 ext 12', '0199x2041', '0199 x 2041', '555-0199 x22', '(416) 555-0199 X.2041',
    '123 x 2', '416-555-0199 24/7', '416-555-0199 9-5', '1800-599-0019 24/7', '0412 345 678 after 6', '116 123 24 hours', '988 press 1',
    '116 123 (24 hours)', '116 123 (24', '0412 345 678 2 days a week', '116 123 9 til 5', '0412 345 678 Mon 9-5', 'Room 112 - 0412 345 678',
    'Suite 911 416 555 0199', '13 11 14 1 for counselling', '(2 rings)', '(5 mins)', '741741 (9 - 5pm)', '116 123 (10 to 10pm)', '(1 for English)',
    '0412 345 678 6', '116 123 24', '9881', '416-555-0199(cell)', '0412345678,mobile', '416-555-0199;Sam', '+44 20 7946 0958;home',
    '0412 345 678,mob', '+14165550199;ext=2041', '416-555-0199/Sam', '0412345678:mobile', '416-555-0199,2041(Sam)', '416-555-0199 (24 hrs)',
    '+44 20 7946', '0412 345', '416-555-0199 (ext. 2041)', '416-555-0199 ext. 2041.', '416-555-0199 ext 2041 24/7', '416-555-0199 ext. 2041/2042',
    '416 555 0199 ext 2041 ext 2042', '416 555 0199 ext 2,,1,', '416-555-0199 ( 2041)', '416-555-0199 (2041)', '416-555-0199 ext-2041',
    '416-555-0199 ext\u20122041', '416-555-0199 Ext #: 2041', '416-555-0199 Ext. #: 2041', '416-555-0199 ext no. 2041', '416-555-0199 -2041',
    '\u0664\u0661\u0666 \u0665\u0665\u0665 \u0660\u0661\u0669\u0669', '\u06f4\u06f1\u06f6 \u06f5\u06f5\u06f5 \u06f0\u06f1\u06f9\u06f9',
    '\u096a\u0967\u096c \u096b\u096b\u096b \u0966\u0967\u096f\u096f', '416-555-0199 - ext 2041', '416-555-0199 -x2041', '416-555-0199. ext 2041',
    '1-800-(273)-talk', '1 800 (273) talk', '03\u30fc1234\u30fc5678', '090\u30fc1234\u30fc5678', '416-555-0199 24/7', '416-555-0199 9-5',
    '416-555-0199 (24/7)', '416 555 0199 x 22 24/7', '+1 (416) 555-0199 ext. 2041', '1-800-273-TALK (8255)', '0412 345 678 Mon 9-5 Sat',
    '416-555-0199 (2 rings)', '416-555-0199 (9 - 5pm)', '416-555-0199 (1 for English)', '0412345678,mobile', '416-555-0199 24 x 7 x 365',
    '030/1234567', '+49 30/1234567', '0221/123456', '+43 664/1234567', '06-30/123-4567', '+36 30/123-4567', '416 555 0199/0200', '24/7 416 555 0199',
    '7/24', '416-555-0199 7/24', '06-30/123/4567', '416-555-0199 10-6', '416-555-0199 9.5', '9-5 416 555 0199', '416-555-0199 9 - 5',
    // round 11 (r11-01)
    '(11) 3456-7890 ramal 2041', '01 23 45 67 89 poste 2041', '+7 495 123-45-67 \u0434\u043e\u0431. 2041', '030 1234567 Durchwahl 204',
    '02 1234 5678 interno 204', '+81 3-1234-5678 \u5185\u7dda204', '0412 345 678 room 911', '416-555-0199 then dial 2041',
    '416-555-0199 ext nr 2041', '416-555-0199 ext. nr. 2041', '0900-1700 hrs 988', '416-555-0199 #2041', '416-555-0199#2041',
    '416-555-0199 # 2041', '416-555-0199 2041#', '2041#', '#2041', '*', 'ext/2041', '+14165550199;ext=2041', '1 800 4 A CHILD',
    '1-800-4-A-CHILD', '1 866 4 U TREVOR', '1-866-4-U-TREVOR', '1-800-A-CHILD', '1 800 A CHILD', '1-877-I-AM-SAFE', '1 888 I AM SAFE',
    '0800 A LIFE', '1-800-SUICIDE', '1-800-4-A-CHILD (1-800-422-4453)', '0470/12.34.56', '0486/12.34.56', '0470/12 34 56',
    '+32 470/12.34.56', '+32 470/12 34 56', '089/12 34 56 78', '030/12 34 56 78', '0171/12 34 567', '0664/12 34 567', '06-30/12-34-567',
    '050/12 34 56', '24/7', '7/24', '9/5', '365/24', '0 61 51/12 34 56', '24/7 116 123', '9/5 0412 345 678', '04 72/12 34 56',
    '+49 (0)6221/12345', '+49 6221/12345', '0049 6221/12345', '0 6221/123456', '+49 (0)6221/123456', '0043 664/1234567', '06-12 34 56 78',
    '06-12-34-56-78 Maman', '06-12-34-56-78 mobile', '06-12-34-56-78 after 6', '06-12-34-56-78 24h/24', '12-34-56-78 mobil',
    '22-33-44-55 hjem', '06/12/34/56/78 Maman', '06 12 34 56 78 Maman', '416 555 0199x', '0412345678x', '416-555-0199x Sam',
    '06 12 34 56 78 x12', '06 12 34 56 78 ext x12', '416-555-0199 -x2041', '416-555-0199 -ext x2041', 'ext. x 2041', '06 12 34 56 78 extx12',
    '416-555-0199 24x7', '416-555-0199 24 hours', '9 to 5 416 555 0199', 'Mon 9-5 416 555 0199', '988 (24/7)', '116 123 (24 hours)',
    '911 room 112', '416 555 0199 / 416 555 0200', '416 555 0199 or 416 555 0200', '116 12324/7', 'Room 112 - 0412 345 678',
    '416 555 0199 365x24', '416 555 0199 MOBILE', '06 12 34 56 78 ,x12',
    // round 12 (r12-01, and the notes' examples)
    'Mum 416-555-0199', 'Mum (02) 9876 5432', 'M\u00e3e (11) 93456-7890', 'Home: (09) 123 4567', 'Cell #416-555-0199', 'Ph#416-555-0199',
    '0412 345 678 Mum', 'Mum 0412 345 678', 'Mum 02 9876 5432', '416 555 0199 Mum', '416-555-0199 ext 2041 Mum', '416-555-0199 ext 2041#',
    '416-555-0199,2041#', '416-555-0199 #2041 (work)', '0412 345 678#', '0412 345 678 \u2713', '\ud83d\udcde 416 555 0199', 'Lifeline 13 11 14',
    '13 11 14 Lifeline', '13 92 76 Yarn', '116 123 Samaritans', 'Crisis line 988', 'Tel. 030/1234567', '0470/12.34.56 Maman',
    'Phone: (02) 9876 5432 Mobile: 0412 345 678', '416 555 0199 Mum / 416 555 0200 Dad', '416 555 0199 24 hours',
    'Lifeline 13 11 14 (24/7, 365 days)', '13 11 14 365 days a year', '13 11 14 24 hrs', '0412 345 678 365 days', '13 11 14 - room 112',
    '416 555 0199 ramal 2041', '13 11 14 poste 2041', '#31#416 555 0199', '*31#416-555-0199', '[416] 555 0199', '*67 416 555 0199',
    '1 800 273 Talk (8255)', '1 800 799 Safe (7233)', '0 61 51/12 34 56 Maman', 'Tel. 0 61 51/12 34 56', '04 72/12 34 56 privat',
    'Mama 06/12 34 56 78', '988 24/7 116 123', '416-555-0199,2041 365 days', '030 1234567 9:00-17:00', '416 555 0199 (9:00)', '416 555 0199 24*7',
    'Mum 91 123 45 67', '988 24/7 365', '999 (24/7 365)', '416 555 0199 !', '0032 470/12.34.56', '0032 (0)470/12.34.56',
    '0800 Lifeline (0800 543 354)', '1800 Respect (1800 737 732)', '13 Yarn', '13 92 Yarn', '13 YARN', '1300 Mum', '416 555 0199 ext. x 2041',
    '116 123 24 hours, 365 days', '1-800-273 Talk (8255)', '1 800 273 talk (8255)', '1 800 273 Talk 8255', '1 800 273 Talk', '1 800 273 TALK (8255)',
    '1-800-273-Talk (8255)', '1 800 656 Hope (4673)', '0800, 24 x 7 x 365', '800 24x7x365', '0 61 51/12 34 56 (B\u00fcro)', '0 61 51/12 34 56 privat',
    '0 61 51/12 34 56 ab 18 Uhr', '0 61 51/12 34 56 x12', '0 61 51/12 34 56 (mobil)', '04 72/12 34 56 Maman', '02 45/12 34 56 (B\u00fcro)',
    '0 89/12 34 56 Maman', '+49 30/22 33 44 55 Maman', '06 64/12 34 567 Maman', '0 61 51/12 34 56 ramal 2041', '04 72/12 34 56 (B\u00fcro)',
    '112 24/7 0412 345 678', '911 9/5 416 555 0199', '0800 24/7 1111', '+44 24/7 20 7946 0958', '1 800 24/7 273 8255', '911 - 24/7 365',
    '131114 Lifeline', '13 11 14 - Lifeline', '13 11 14 Lifeline Australia', '13 11 14 (Lifeline)', '1800 55 1800 Kids Helpline',
    '0800 543 354 Lifeline', '416 555 0199 9:00', '8:30 416 555 0199', '416 555 0199 24\u00d77', '\ud83d\udcf1 416 555 0199', '416 555 0199 ?',
    '((416)) 555 0199', '++1 416 555 0199', '030 1234567 900-1700', '416 555 0199 (900)', '0049 30/1234567', '{416} 555 0199', '<416> 555 0199',
    '#31#0412 345 678', '#31# 0412 345 678', '+44 20 7946 0958#', '06 12 34 56 78#', '*416 555 0199', '(02) 9876 5432 Mum',
    'Mam\u00e1 (55) 1234-5678', 'Mama (22) 123-45-67', 'Tel (01) 234 5678', 'Ph (02) 9876 5432', 'Mum (416) 555-0199',
    '13 11 14 \u2013 24 hours a day, 365 days a year', 'Lifeline: 13 11 14 \u2013 available 365 days a year', '13 11 14 [365 days a year]',
    '13 92 76 (24/7, 365 days)', '50808 \u00b7 0900 \u2013 1700', '13 11 14 365', 'Phone #416-555-0199', 'Mom #416-555-0199', '#416-555-0199',
    '*416-555-0199', '#31#416-555-0199', 'Ph# (02) 9876 5432', 'Phone # 416-555-0199', 'Cell# 416-555-0199', '*988', '#988', 'Cell #4165550199',
    '416-555-0199,,2041#', '416-555-0199 x2041#', '416-555-0199 #2041#', '416-555-0199 ext. 2041 #', 'Mum 416-555-0199 ext 2041#',
    '0 61 51/12 34 56 mobil', '02/12 34 56 78 Maman', '0 30/12 34 56 78 (B\u00fcro)', '06/12 34 56 78', '416 555 0199 (24/7)',
    // round 13 (r13-01, and the notes' examples)
    '988 24 hours', '416-555-0199, 24 hours', '9.00-17.00: 416 555 0199', '1 800 273 Talk (Lifeline)', '1 800 273', '211 (8:00-20:00)',
    '(0049) 6221/12345', 'Mum (02) 9876 5432', '(02) 9876 5432', 'Cell #416-555-0199', '416-555-0199', '416-555-0199 ext 2041#', '13 11 14 Lifeline',
    '13 11 14', '1 800 273 Talk (8255)', '988 24/7 116 123', '0 61 51/12 34 56 Maman', '0032 470/12.34.56', '0049 6221/12345', '0043 664/1234567',
    '011 49 6221/12345', '((416)) 555 0199', '416_555_0199', '(0)', 'Room 112 612 345 678', '1 800 273 (TALK)', '0800 Lifeline (NZ)',
    '1 800 273 talk (lifeline)', 'Call 1 800 273 Talk (Lifeline)', '1 800 273 Talk (US)', '1 800 273 Talk/Lifeline', '1 800 799 Safe (hotline)',
    '1 800 656 Hope (RAINN)', '1800 Respect (DV)', '0800 (LIFELINE)', '1-800-273 (TALK)', '1-800-273-(TALK)', '1-800-273', '416-555 (HELP)',
    '1 800 273 Talk, Lifeline', '1 800 273 TALK (Lifeline)', '1 800 273 [TALK]', '1 800 273 Talk (', '0800 Lifeline', '416-555-0199(cell)',
    '0800 Lifeline (0800 543 354)', '1 800 273/Talk', '416 555 0199 (MOBILE)', '13 11 14 (Lifeline)', '0800 543 354 (Lifeline)', '988 24*7',
    '13 11 14 (9:00)', '211 8:30-4:30', '311 (9:00-17:00)', '116 111 (14:00-20:00)', '116 123 (9:00)', '988 (9:00-17:00)', '988 24\u00d77',
    '1737 (24*7)', '911 (24*7)', '\ud83d\udcde988 24*7', '030 1234567 9:00-17:00', '416 555 0199 (9:00)', '416 555 0199 24*7', '116 123 24*7',
    '116 123 24', '211 (800-2000)', '(9:00)', '24*7', '416*555*0199', '++1 416 555 0199', '(0032) 470/12.34.56', '(+49) 6221/12345',
    '(0043) 664/1234567', '(00 49) 6221/12345', '(0049) 30/1234567', '(0049)', '00', '011', '(011 49) 6221/12345', '(+49)',
    '(011) 4567-8901 365 days', 'room 112 (011) 4567-8901', '(011) 4567-8901', '0412 345 678 (02 9876 5432', '416 555 0199 (0412 345 678',
    '416 555 0199) 416 555 0200', '(416 555 0199', '416 555 0199 (', '416 555 0199', '(Mon-Fri 0900-1700) 416 555 0199',
    '416-555-0199 (0900-1700 hours)', '0900-1700', '+(44 20 7946 0958', '011 44 20 (7946 0958 Mum', 'Mum 416 555 0199 (mobile', '416-555-0199 (9-5',
    '+1 (416) 555-0199 (988', 'Apt 4 988', '*67 988', '988 24hrs', '988 24 h', '988 24 Std.', '988 24 ore', '211 24 hrs', 'Crisis line 988 24 hours',
    '911 24 hrs', '111 24 hours', '1737 24 hours', '113 24 uur', '142 24 Stunden', '988 7 days', '911 2 rings', '4 988', 'Room 12 911', '12 911',
    '67 988', '*67 911', '67 911', 'Room 112 - 011 123 4567', '112 - 011 123 4567', '011 123 4567', '*67988', '67988', '*67741741', '67741741',
    'Room 112 - 988', '112 - 988', '116 123 - 365 days', '116 123 - 365', '988 24', 'Apt 4 - 988', '988', '911', '116 123', 'Lifeline 13 11 14',
    '211 24', '911 24', '1737 24', '113 24', '142 24', '988 7', '911 2', '24', '13 11 14 24 hrs', '13 92 76 Yarn', 'Crisis line 988',
    '116 123 Samaritans', '0412 345 678 Mum', '416-555-0199, 2nd line', '416-555-0199, 2 rings', '211, 24 hrs', '116 123, 24 hours', '116 123, 24',
    'Lifeline 13 11 14, 24 hours', '13 11 14, 24', '0800 1111, 24 hours', '0800 1111, 24', '(02) 9876 5432; 2 rings', '416 555 0199, 3rd floor',
    '(416) 555-0199, 24 hrs', '24 hours', '416-555-0199, 2', '211, 24', '(02) 9876 5432; 2', '416 555 0199, 3', '416-555-0199, 1',
    '416-555-0199,2041#', '416-555-0199 ext 2041 Mum', '416-555-0199 #2041 (work)', '416-555-0199, 2041 Mum', '9.00-17.00',
    '0900-1700: 020 7946 0958', 'Mo-Fr 0800-2000: 030 1234567', '416 555 0199 / 9.00-17.00', '020 7946 0958; 0900-1700', '0800 111 0 111, 0800-2000',
    '030 1234567 [9.00-17.00]', '020 7946 0958 \u00b7 9.00-17.00', '416.555.0199 9.00-17.00)', '9:00-17:00', '0900-1700: +44 20 7946 0958',
    '416 555 0199 open 9.00-17.00', 'Mon-Fri 0900-1700 - 3114', '3114', 'Mum 2121-1500', '*988', '#988', '2041#', '#2041', '(0049) (0)6221/12345',
    '(0118) 496/0000', '(0011 49) 6221/12345', '(00) 49 6221/12345', '(0 0 49) 6221/12345', '(011) 4567/8901', '(0049) 62211/12345',
    // Round 14 (r14-03, r14-04 and the notes' I1-I5).
    '(00)44 7700/900123', '(00) 32 470/12.34.56', '(00-351) 912/345 678', '(00.44) 7700/900123', '(011-1) 416/555-0199', '(011-49) 6221/12345',
    '(00)49 (0)6221/12345', '(00)43 664/1234567', '(011) 4567-8901', '(0044) 20 7946 0958/0959', '1_800_273_8255', '+1\u00b7416\u00b7555\u00b70199',
    '+44 \u00b7 20 \u00b7 7946 \u00b7 0958', '02*9876*5432', '+61\u2022412\u2022345\u2022678', '1\u2022800\u2022273\u20228255', '+1\u00b7416\u00b7555\u00b70199 ext 12',
    '1737*24*7', '(416 555-0199', '416) 555-0199', '+1 (416 555 0199', '+1 (416) 555-0199)', '+44 (0 20 7946 0958', '(02) 9876 5432)', '416-555-0199,',
    '416 555 0199;', '416-555-0199 x', '416-555-0199 ext', '416-555-0199 ext.', '416 555 0199 #', '(416', '416-555-0199 ext 12', '(416) 555-0199',
    // Round 15 (r15-04 and the notes' R1-R3), with the twins the reports tried: closed, and the bracket out.
    '416-555-0199 (0900-1700', '416-555-0199 (2041', '0412 345 678 (9.00-17.00', '416-555-0199 (24', '988 (24', '416-555-0199 24)', '13 11 14 (24',
    '(416) 555-0199 (24', '116 123 (24', '116 123 (24 ', '416 555 0199 (1', '416 555 0199 (0900-1700', '+1 416 555 0199 (', '0800 1111 (24',
    '416-555-0199 (0900-1700)', '416.555.0199 9.00-17.00', '416-555-0199 (2041)', '988 (24)', '116 123 (24)', '+1 (416) 555-0199 (988)',
    '416.555.0199 (9.00-17.00)', '416 555 0199 (0900-1700)', '116 123 24', '116 123 (24h', '0800 1111 (free', '+1 416 555 0199 (cell',
    '416-555-0199 (ext 2041', '416-555-0199 (x2041', '416-555-0199 ext. 2041)', '(416)) 555 0199',
    '416-555-0199 2041#', '416-555-0199 2041 #', '416-555-0199 2041x', '416-555-0199 2041,', '+44 20 7946 0958 123;', '0412 345 678#',
    '+44 20 7946 0958 #', '0412 345 678 #', '+1 416 555 0199 #', '020 7946 0958 x', '416-555-0199 2041 ext', '416-555-0199 #2041', '416-555-0199,2041',
    '416-555-0199 ramal 2041', '01 23 45 67 89 poste 2041', '(11) 3456-7890 ramal 2041', '416-555-0199 , 2041', '416-555-0199 2041',
    // Round 16 (r16-01 and the notes' X1-X3): brackets that do not pair up in a number, and the twins.
    '416-555-(0199', '416 555 (0199', '416-555)-0199', '416 555) 0199', '0412 (345 678', '116 123)', '13 11 14)', '911 988)', '0800 (1111', '988 24)',
    '416-555-0199)', '0412 345 678)', '+61 412 345 678)', '07700 900123)', '+44 7700 900123)', '06221 12345)', '+55-11-93456-7890)', '02-8123-4567)',
    '+55 021 3456 7890)', '1-800-273-8255,,2041)', '+353 1 234 5678 ext12)', '416-555-0199 0900-1700)', '416.555.0199 9.00-1700)', '416-555-0199 2041)',
    '416-555-0199 24)', '9.00-17.00)', '(416-555-0199', '(416-555-0199)', '416-555-0199 )', '08-1 )', '116 123 )',
    // Round 17 (r17-04 and the notes' AI): a ')' after dashed groups that only look like times, and a space
    // before a ')' after an extension; and the twins the reports tried (without the ')', without the space).
    '0800-1111)', '0800-0113)', '+55 21 2234-1050)', '2234-1050)', '00 31 1012-0456)', '416-555-0199 ext. 2041 )', '416-555-0199 x123 )',
    '416-555-0199 #2041 )', '+49 0151 12345678 ext 12 )', '0800-1111', '0800-0113', '+55 21 2234-1050', '00 31 1012-0456', '416-555-0199 x123)',
    '416-555-0199 #2041)', '+49 0151 12345678 ext 12)', '+49 0151 12345678 ext 12', '0900-1700)', '8.30-16.30)', '416-555-0199 0900-1700)',
    '416.555.0199 9.00-17.00)', '416-555-0199 9-5)', '416-555-0199 9-17)', '416-555-0199 ext 12 (', '( +44 20 7946 0958', '0800-1111 )',
  ];
}
