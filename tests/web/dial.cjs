const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
// The trusted contact's number (src/lib/phone.ts) is dialled exactly as it is written, or not at all.
//
// The contract, from round 9 with round 10's changes (the parser that read a number out of free text
// is gone): after NFKC, with format characters taken out, every space ' ' and every dash '-' ('ー'
// between two digits too), trimmed, and the digits of every script read as 0-9, the field is one
// number when it is an optional '+' at the very start ('(+44) 20…' too), then digits, with ' ', '-',
// '.', '(' and ')' between or around them (brackets matched, not nested, holding only digits and
// those; one '/' between two digits, after at most 6 digits and before 3 or more), 3 to 15 digits
// after '+' or 3 to 19 otherwise, its first or last group not like hours ('9-5', '24-7', '9.5')
// beside another group, and then, if wanted, an extension: a run of ',' or ';' or 'ext', 'extn' or
// 'extension' (after a comma too), or 'x' after a group of 3 or more digits; after the word '.',
// 'no.' or '#', and ':' or '-', if wanted; one group of digits (',' allowed inside it) and a '.',
// and nothing after it; or all of it in brackets. Every digit is dialled, in order, but a '(0)'
// after '+' or '00' and the country code. The extension is sent after a pause:
// tel:<number>,<extension>, a run of ',' as typed, ';' as ','. 'Will dial' shows the number as
// written but the '(0)' and a ' ', '-' or '.' before the extension. Anything else is not dialled, and
// Settings says what to change: a note quoted as written, without the number's digits.
//
// Checked here:
// 1. A table of inputs that are one number: their exact tel: link and what 'Will dial' shows
//    (extensions in every form, '(0)', '/', full-width digits and other scripts' digits, every kind
//    of space and dash, soft hyphens and zero-width characters), and the digit limits.
// 2. The message Settings chooses for each kind of input that is not one number, with every input in
//    the round-10 report (r10-01): the part it quotes, what goes with it, the keypad and extension
//    sentences, hours, extensions it can't read.
// 3. Every way of writing a mobile and a landline in 31 countries, and the helplines, that the old
//    generator wrote (from abroad after '+', '00', '011', '0011', '010' or '001', at home with every
//    separator, the area code in brackets or not, the trunk 0 kept in every way), alone and with an
//    extension in each form, dials '+' (where written) and exactly the digits written; the only
//    digit taken out is the 0 of a '(0)' after '+' or '00'. The few that round 10 refuses (a group
//    like hours, an 'x' after fewer than 3 digits) say so. So does each with a '/' inside it.
// 4. Every other input is one of two things: not dialled at all, or, when it is made only of number
//    characters, dialled with exactly the digits written, in order (never some of them, never
//    reordered, nothing added). Over every input of the old corpus, all of the old generator's
//    (each number with every note after it, every note before it and a second number), every note
//    the old property test built (opening hours from their parts, counts, 24/7 in every form, names
//    and words, extension phrases, second numbers, before and after the number, with every joiner,
//    sampled over every shape of number), and every input in the round-8, round-9 and round-10
//    issue files. On each, phone.ts also agrees with the contract written here by hand, apart from
//    it: whether it dials, what it dials, what 'Will dial' shows and which message Settings shows.
//    And where a note is quoted, over every number with a note after or before it: taking out the
//    quoted part never takes a digit of the number; for a note in brackets or with its digits after
//    its words ('after 6', 'Mon 9-5'), it takes all of the note's digits; for one with a short group
//    before its words ('24 hours', '9 til 5'), the message names that group.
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
const AFTER_WORD = ' *\\.? *(?:(?:no\\.?|#) *)?(?:[:-] *)?';
const EXT_DIGITS = '(\\d[\\d,]*\\d|\\d)\\.?';
const COMMA_EXT = new RegExp(`^([,;]+) *(?:(?:ext|extn|extension|x)(?!\\p{L})${AFTER_WORD})?${EXT_DIGITS}$`, 'iu');
const WORD_EXT = new RegExp(`^(\\( *)?(ext|extn|extension|x)(?!\\p{L})${AFTER_WORD}${EXT_DIGITS}( *\\))?$`, 'iu');
// An 'x' marks an extension after a group of 3 or more digits (or a comma).
const X_BEFORE = /(?:\d{3} *(?:\( *)?|[,;] *)$/;
// The extension that is all of `t` from i to its end: { pause, ext } or null.
function extensionAt(t, i) {
  const rest = t.slice(i);
  let m = rest.match(COMMA_EXT);
  if (m) return { pause: m[1], ext: m[2] };
  m = rest.match(WORD_EXT);
  if (!m || !m[1] !== !m[4] || /\p{L}$/u.test(t.slice(0, i) + (m[1] || ''))) return null;
  if (m[2].toLowerCase() === 'x' && !X_BEFORE.test(t.slice(0, i) + (m[1] || ''))) return null;
  return { pause: ',', ext: m[3] };
}
// The number: '+' or '(+…)' first, then digits, formatting, brackets of digits and formatting, '/' between two digits.
const NUMBER = /^(?:\+|\( *\+[ .-]*\d[\d .-]*\))?(?:[\d .-]|\([ .-]*\d[\d .-]*\)|(?<=\d)\/(?=\d))*$/;
// Its '/': once at most, after at most 6 digits, and 3 digits straight after it.
const slashOk = num => {
  const at = [...num].flatMap((c, i) => (c === '/' ? [i] : []));
  return at.length === 0 || (at.length === 1 && num.slice(0, at[0]).replace(/\D/g, '').length <= 6 && /^\/\d{3}/.test(num.slice(at[0])));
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
  ext: "SOS can't call this yet: put the extension last, with nothing after it, like 416-555-0199 ext. 2041.",
  other: "SOS can't call this yet: use only digits, spaces, dashes and brackets, with + at the start.",
};
// A note: [the part quoted, the keypad sentence or not, the short group named with it or '', the extension sentence or not].
const noteMessage = (part, keypad, near = '', x = false) => `SOS can't call this yet: "${part}" isn't part of a phone number${near ? `, and nor is "${near}" if it goes with it` : ''}.`
  + ' Keep only the number here; notes such as opening hours can go in the Name field.'
  + (keypad ? ' If letters are part of the number (1-800-273-TALK), type their keypad digits instead.' : '')
  + (x ? " If it's an extension, write ext before it." : '');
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
// Extension words before their digits ('x' only after 3 digits or a comma).
const MARK = new RegExp(`(?<!\\p{L})(ext|extn|extension|x)(?!\\p{L})${AFTER_WORD}(?=\\d)`, 'giu');
const marks = t => [...t.matchAll(MARK)].filter(m => m[1].toLowerCase() !== 'x' || X_BEFORE.test(t.slice(0, m.index)));
const LAST_WORD = new RegExp(`^(?:ext|extn|extension|x)${AFTER_WORD}${EXT_DIGITS}(?: *\\))?$`, 'iu');
const LAST_COMMA = new RegExp(`^[,;]+ *(?:(?:ext|extn|extension|x)(?!\\p{L})${AFTER_WORD})?${EXT_DIGITS}$`, 'iu');
const COMMA_AHEAD = new RegExp(`^[,;]+ *(?:(?:ext|extn|extension|x)(?!\\p{L})${AFTER_WORD})?\\d`, 'iu');
// The first that applies: a note (letters but an extension word before its digits, or a '/' with
// fewer than 3 digits after it), an extension word that can't be read, two numbers, a comma's
// extension that can't be read, hours, too long, too short, anything else.
function problemByHand(t) {
  const ms = marks(t);
  let bare = t;
  for (const m of ms.reverse()) bare = bare.slice(0, m.index) + bare.slice(m.index + m[0].length);
  if (/\p{L}/u.test(bare)) return 'note';
  if (marks(t).some(m => !LAST_WORD.test(t.slice(m.index)))) return 'ext';
  if (/\d\/\d{1,2}(?!\d)/.test(t)) return 'note';
  const spaced = [...t].some((c, i) => c === '/' && (t[i - 1] === ' ' || t[i + 1] === ' '));
  const first = t.search(/\d/);
  const slashes = [...t].flatMap((c, i) => (c === '/' ? [i] : []));
  if ((spaced && first >= 0) || slashes.length > 1 || slashes.some(i => /\d/.test(t[i - 1] ?? '') && /\d/.test(t[i + 1] ?? '') && t.slice(0, i).replace(/\D/g, '').length > 6)
    || (first >= 0 && t.indexOf('+', first) > 0) || /\d[^&|]*[&|].*\d/.test(t) || /[,;] *[\d(+][\d,]*[ .()\/+-]+\(?\d/.test(t)) return 'two';
  for (const m of t.matchAll(/[,;]+/g)) if (COMMA_AHEAD.test(t.slice(m.index)) && !LAST_COMMA.test(t.slice(m.index))) return 'ext';
  // The number: the field but the extension at its end (the first place from which the rest is one).
  let body = t;
  for (const m of t.matchAll(/[,;(]|(?<!\p{L})(?:ext|x)/giu)) {
    if (extensionAt(t, m.index)) {
      body = t.slice(0, m.index).replace(/[ .-]+$/, '');
      break;
    }
  }
  if (hoursIn(body)) return 'hours';
  const plus = /^\(? *\+/.test(body);
  const count = body.replace(/\D/g, '').length - ((plus || /^\D*0\D*0/.test(body)) && /\d\D*\( *0 *\)/.test(body) ? 1 : 0);
  if (count > (plus ? 15 : 19)) return 'long';
  if (count < 3) return 'short';
  return 'other';
}

// ── Every input: phone.ts agrees with the contract, and a number is never some of the digits
// written, or reordered. Given the number it was made from and on which side the note is
// (`base`: [number, 'after' or 'before', the note's own text, how it is joined]), the part quoted
// is checked against them too.
const DUMP = process.env.DUMP;
const fam = {};
const loose = x => x.replace(/[ .-]/g, '');
function verify(id, input, base) {
  const F = fam[id] || (fam[id] = { inputs: 0, dialled: 0, fails: 0, quoted: 0, whole: 0, named: 0, examples: [], dump: [] });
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
  } else if (r.problem !== h.problem) bad = `says it is ${r.problem}, not ${h.problem}`;
  else if (r.problem === 'note' && base) bad = quoteProblem(F, input, r, base);
  if (bad) {
    F.fails++;
    if (F.examples.length < 12) F.examples.push(`${JSON.stringify(input)} ${bad}`);
    if (DUMP && F.dump.length < 20000) F.dump.push([input, bad]);
  }
}
// Taking out the quoted part never takes a digit of the number. A note in brackets, or one with its
// digits after its words, goes with all of its digits; a short group before its words is named.
function quoteProblem(F, input, r, [num, side, text, open]) {
  const t = norm(input), n = norm(num), q = r.part;
  // (The note is after the number or before it: so is the part quoted, unless it takes the number's digits.)
  const i = side === 'after' ? t.lastIndexOf(q) : t.indexOf(q);
  if (i < 0 || !q) return `quotes "${q}", which is not in the field as written`;
  const [a, b] = side === 'after' ? [0, n.length] : [t.length - n.length, t.length];
  if (side === 'after' ? !t.startsWith(n) : !t.endsWith(n)) return '';
  F.quoted++;
  const digitsIn = (x, y) => (t.slice(x, y).match(/\p{Nd}/gu) || []).length;
  if (digitsIn(Math.max(i, a), Math.min(i + q.length, b)) > 0) return `quotes "${q}", taking a digit of the number ${num}`;
  if (!text || /(?<!\p{L})(?:ext|extn|extension|x)(?!\p{L})/iu.test(text)) return '';
  const bracket = open.trim() === '(';
  const letters = [...text.matchAll(/[^ ]*\p{L}[^ ]*/gu)];
  if (!letters.length) return '';
  const last = letters[letters.length - 1];
  const tail = text.slice(last.index + last[0].length), tailDigits = tail.replace(/\D/g, '').length;
  const after = !bracket && !/\d/.test(text.slice(0, text.search(/\p{L}/u))) && /^[\d ().\/+-]*$/.test(tail)
    && (tailDigits <= 2 || /^ +\d{1,2}[-.:\/]\d{1,2}$/.test(tail))
    && !/\d{3}/.test(text.slice(letters[0].index, last.index)) && side === 'after';
  if (bracket && !/^[\d .\/:,;-]*\p{L}/u.test(text)) return '';
  if (bracket || after) {
    F.whole++;
    const [x, y] = side === 'after' ? [b, t.length] : [0, a];
    if (digitsIn(x, y) !== digitsIn(Math.max(i, x), Math.min(i + q.length, y))) return `quotes "${q}", leaving a digit of the note "${open}${text}"`;
  }
  const short = !bracket && side === 'after' && text.match(/^(\d{1,2}(?:[-\/:]\d{1,2})*) +\p{L}/u);
  if (short) {
    F.named++;
    if (r.near !== short[1]) return `quotes "${q}" and names "${r.near}", not "${short[1]}" before it`;
  }
  return '';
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
];
{
  const wrong = VALID.filter(([raw, href, shown]) => phone.telHref(raw) !== href || phone.showDial(raw) !== shown || !phone.canDial(raw) || phone.dialProblem(raw) !== '')
    .map(([raw]) => `${JSON.stringify(raw)} -> ${phone.telHref(raw)} "${phone.showDial(raw)}" "${phone.dialProblem(raw)}"`);
  check(`each of ${VALID.length} numbers written in every form dials its exact tel: link and shows 'Will dial' as written, with no warning`, wrong.length === 0, wrong.join('; '));
  const empty = ['', '   ', '\u200b', '\u00a0\u00ad'].filter(raw => phone.readDial(raw) !== null || phone.telHref(raw) !== '' || phone.showDial(raw) !== '' || phone.dialProblem(raw) !== '' || phone.canDial(raw));
  check('an empty field (or one with only spaces and invisible characters) is no number and says nothing', empty.length === 0, empty.map(e => JSON.stringify(e)).join(', '));
}

// ── 2. Not one number: nothing is dialled, and Settings says what to change, the first that
// applies: a note (quoting the first part that is not a number, as written, without the number's
// digits and with its own; naming a short group before it that may go with it; where the letters
// may be the number's own, how to type them; where an 'x' may be meant as an extension, to write
// ext), an extension that can't be read, two numbers, a group like hours, too long, too short, or
// anything else.
const INVALID = [
  // [as written, the message: a kind; 'hours:<group>'; or for a note [the part quoted, the keypad
  // sentence or not, the group named with it, the extension sentence or not]]
  ['Mum 0412 345 678', ['Mum', false]],
  ['Mum: 0412 345 678', ['Mum', false]],
  ['0412 345 678 Mum', ['Mum', false]],
  ['0412 345 678 ask for Dr Patel', ['ask for Dr Patel', false]],
  ['020 7946 0958 Harley St', ['Harley St', false]],
  ['416-555-0199 (Mon-Fri 9-5)', ['(Mon-Fri 9-5)', false]],
  ['0412 345 678 (mobile), 02 9876 5432', ['(mobile)', false]],
  ['9am-5pm 416 555 0199', ['9am-5pm', false]],
  ['416 555 0199 24hrs', ['24hrs', false]],
  ['Call or text 988, 24/7', ['Call or text', false]],
  ['211 (United Way)', ['(United Way)', false]],
  ['+1 416 555 0199 ext 2041 reception', ['reception', false]],
  ['416 555 0199 ext', ['ext', false]],
  ['416 555 0199 ext.', ['ext.', false]],
  ['Mum, 2 rings 0412 345 678', ['Mum, 2 rings', false]],
  ['0412 345 678 9am to 5pm', ['9am to 5pm', false]],
  ['tel:+14165550199', ['tel', false]],
  ['Mum:0412 345 678', ['Mum', false]],
  ['Mum', ['Mum', false]],
  ['1-800-273-TALK', ['TALK', true]],
  ['1-800-FLOWERS', ['FLOWERS', true]],
  ['1 800 273 Talk', ['Talk', true]],
  ['1800 Respect', ['Respect', true]],
  ['0800 LIFELINE', ['LIFELINE', true]],
  ['0800LIFELINE', ['LIFELINE', true]],
  ['13YARN', ['13YARN', true]],
  ['1-800-273-TALK (8255)', ['TALK', true]],
  ['1 800 273 TALK (8255)', ['TALK', true]],
  ['0412\u00a0345\u00a0678\u00a0Mum', ['Mum', false]],
  ['Mum / Dad 416 555 0199 / 647 555 0123', ['Mum / Dad', false]],
  // Round 10 (r10-01). A bare 'x' marks an extension only after a group of 3 or more digits; any
  // other is a note, quoted with all of its word, and, where it looks like the start of an
  // extension (a space before it, or 3 digits after it), with how to write one.
  ['416-555-0199 24x7', ['24x7', false]],
  ['1800-599-0019 24x7', ['24x7', false]],
  ['14416 24x7', ['24x7', false]],
  ['+91 98765 43210 24x7', ['24x7', false]],
  ['0800 123 4567 7x24', ['7x24', false]],
  ['416-555-0199 24X7', ['24X7', false]],
  ['416-555-0199 - 24x7', ['24x7', false]],
  ['416-555-0199  24x7', ['24x7', false]],
  ['416-555-0199 7x24', ['7x24', false]],
  ['416-555-0199 24 x 7', ['x 7', false, '24', true]],
  ['416-555-0199 - 24 x 7', ['x 7', false, '24', true]],
  ['416-555-0199 7 x 24', ['x 24', false, '7', true]],
  ['416-555-0199 24x365', ['24x365', false, '', true]],
  ['06 12 34 56 78 x12', ['x12', false, '78', true]],
  ['416-555-0199 -x2041', ['x2041', false, '', true]],
  ['416-555-0199 24/7 x2041', ['x2041', false, '24/7', true]],
  ['(416)x2041', ['x2041', false, '', true]],
  // '/': fewer than 3 digits after it is a note; after more than 6 digits, or a second one, two numbers.
  ['416-555-0199 24/7', ['24/7', false]],
  ['416-555-0199 7/24', ['7/24', false]],
  ['988, 24/7', ['24/7', false]],
  ['116 123 (24/7)', ['(24/7)', false]],
  ['416-555-0199,24/7', ['24/7', false]],
  ['416 555 0199 24/7 ext 2041', ['24/7', false]],
  ['(06/20) 123 4567', ['(06/20)', false]],
  ['04 72/12 34 56', ['72/12', false]],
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
  // The quoted part is the note as written: never the number's digits, and none of its own that can
  // be told apart: inside the bracket it is in, with digits after its words, after a ',', ';', ':' or
  // '/' that joins it, a short group before it named.
  ['0412 345 678 after 6', ['after 6', false]],
  ['0412 345 678 after 18:00', ['after 18:00', false]],
  ['0412 345 678 open 24/7', ['open 24/7', false]],
  ['116 123 24 hours', ['hours', false, '24']],
  ['988 press 1', ['press 1', false]],
  ['988 \u2013 press 1 for veterans', ['press 1 for veterans', false]],
  ['116 123 (24 hours)', ['(24 hours)', false]],
  ['0412 345 678 2 days a week', ['days a week', false, '2']],
  ['116 123 9 til 5', ['til 5', false, '9']],
  ['0412 345 678 Mon 9-5', ['Mon 9-5', false]],
  ['0412 345 678 bis 22 Uhr', ['bis 22 Uhr', false]],
  ['Room 112 - 0412 345 678', ['Room', false]],
  ['Suite 911 416 555 0199', ['Suite', false]],
  ['0412 345 678 room 911', ['room', false]],
  ['13 11 14 1 for counselling', ['for counselling', false, '1']],
  ['24/7 helpline: 116 123', ['helpline', false, '24/7']],
  ['24 hour line 13 11 14', ['hour line', false, '24']],
  ['0900-1700 hrs 116 123', ['hrs', false]],
  ['9 to 5 416 555 0199', ['to', false, '9']],
  ['(2 rings)', ['(2 rings)', false]],
  ['(5 mins)', ['(5 mins)', false]],
  ['741741 (9 - 5pm)', ['(9 - 5pm)', false]],
  ['116 123 (10 to 10pm)', ['(10 to 10pm)', false]],
  ['(1 for English)', ['(1 for English)', false]],
  ['416-555-0199 (24 hrs)', ['(24 hrs)', false]],
  ['416 555 0199 (9:00-17:00 Mon-Fri)', ['(9:00-17:00 Mon-Fri)', false]],
  ['(24 hours) 116 123', ['(24 hours)', false]],
  ['416 555 0199 (ext 2041 Sam)', ['Sam', false]],
  ['416-555-0199(cell)', ['(cell)', false]],
  ['416-555-0199(24hrs)', ['(24hrs)', false]],
  ['0412345678,mobile', ['mobile', false]],
  ['0412345678,MOBILE', ['MOBILE', false]],
  ['416-555-0199;Sam', ['Sam', false]],
  ['+44 20 7946 0958;home', ['home', false]],
  ['0412 345 678,mob', ['mob', false]],
  ['+14165550199;ext=2041', ['ext=2041', false]],
  ['416-555-0199/Sam', ['Sam', false]],
  ['0412345678:mobile', ['mobile', false]],
  ['416-555-0199,2041(Sam)', ['(Sam)', false]],
  ['1-800-(273)-talk', ['talk', true]],
  ['1 800 (273) talk', ['talk', true]],
  ['(800)FLOWERS', ['FLOWERS', true]],
  ['\u0664\u0661\u0666 \u0665\u0665\u0665 \u0660\u0661\u0669\u0669 \u0662\u0664 hours', ['hours', false, '\u0662\u0664']],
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
  ['988 #2041', 'other'],
  ['*67 416 555 0199', 'other'],
  ['416-555-0199,', 'other'],
  ['((416)) 555 0199', 'other'],
  ['(416 555 0199', 'other'],
  ['416) 555 0199', 'other'],
  ['(416)) 555 0199', 'other'],
  ['++1 416 555 0199', 'other'],
  ['416_555_0199', 'other'],
  ['416\u00b7555\u00b70199', 'other'],
  ['416:555:0199', 'other'],
  ['416/-555-0199', 'other'],
  ['416 555 0199 24*7', 'other'],
  ['416 555 0199 24\u00d77', 'other'],
];
const messageFor = kind => (Array.isArray(kind) ? noteMessage(...kind) : kind.startsWith('hours:') ? hoursMessage(kind.slice(6)) : MESSAGES[kind]);
{
  const wrong = [];
  for (const [raw, kind] of INVALID) {
    const want = messageFor(kind);
    const r = phone.readDial(raw);
    if (!r || r.ok || phone.dialProblem(raw) !== want || phone.canDial(raw) || phone.telHref(raw) !== '' || phone.showDial(raw) !== '') {
      wrong.push(`${JSON.stringify(raw)} -> ${phone.telHref(raw) || 'no link'}, "${phone.dialProblem(raw)}", not "${want}"`);
    }
  }
  check(`each of ${INVALID.length} inputs that are not one number is not dialled, and Settings says the first thing to change that applies`, wrong.length === 0, wrong.join('; '));
  check("the trusted contact seeded in the app's tests, '+1 (416) 555-0199 ext. 2041', is one number",
    phone.telHref('+1 (416) 555-0199 ext. 2041') === 'tel:+14165550199,2041' && phone.showDial('+1 (416) 555-0199 ext. 2041') === '+1 (416) 555-0199, then extension 2041');
  // Doing what the message says ends at the number meant. Taking out the quoted part (and the
  // group it names with it), writing 'ext' for an 'x' that is an extension, and taking out or
  // writing with a space a group like hours: each step leaves one number, or the next thing to
  // change, and never dials a note's digits.
  const esc = x => x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const steps = [
    // [as written, what is done: 'out' (the note goes) or 'ext' (the x is an extension) or 'space' (the hours group is the number's), the tel: link at the end]
    ['416-555-0199 24x7', 'out', 'tel:4165550199'], ['416-555-0199 24 x 7', 'out', 'tel:4165550199'], ['416-555-0199 7 x 24', 'out', 'tel:4165550199'],
    ['06 12 34 56 78 x12', 'ext', 'tel:0612345678,12'], ['416-555-0199 -x2041', 'ext', 'tel:4165550199,2041'], ['416-555-0199 24x365', 'out', 'tel:4165550199'],
    ['0412 345 678 after 6', 'out', 'tel:0412345678'], ['116 123 24 hours', 'out', 'tel:116123'], ['988 press 1', 'out', 'tel:988'],
    ['116 123 (24 hours)', 'out', 'tel:116123'], ['0412 345 678 2 days a week', 'out', 'tel:0412345678'], ['116 123 9 til 5', 'out', 'tel:116123'],
    ['0412 345 678 Mon 9-5', 'out', 'tel:0412345678'], ['13 11 14 1 for counselling', 'out', 'tel:131114'], ['416-555-0199(cell)', 'out', 'tel:4165550199'],
    ['+44 20 7946 0958;home', 'out', 'tel:+442079460958'], ['0412 345 678,mob', 'out', 'tel:0412345678'], ['416-555-0199,2041(Sam)', 'out', 'tel:4165550199,2041'],
    ['416-555-0199 (24 hrs)', 'out', 'tel:4165550199'], ['741741 (9 - 5pm)', 'out', 'tel:741741'], ['(2 rings) 0412 345 678', 'out', 'tel:0412345678'],
    ['416-555-0199 24/7', 'out', 'tel:4165550199'], ['416 555 0199 24/7 ext 2041', 'out', 'tel:4165550199,2041'], ['24/7 helpline: 116 123', 'out', 'tel:116123'],
    ['416-555-0199 9-5', 'out', 'tel:4165550199'], ['9-5 416 555 0199', 'out', 'tel:4165550199'], ['+7 495 123 12-12', 'space', 'tel:+74951231212'],
    ['416-555-0199 Mon 9-5 Sat', 'out', 'tel:4165550199']
  ];
  const went = [];
  for (const [raw, how, end] of steps) {
    let field = norm(raw);
    const path = [field];
    for (let n = 0; n < 4 && !phone.canDial(field); n++) {
      const r = phone.readDial(field);
      if (r.problem === 'note' && how === 'ext' && r.x) field = field.replace(r.part, r.part.replace(/^x/i, 'ext'));
      else if (r.problem === 'note') {
        field = field.replace(r.part, '');
        if (r.near) field = field.replace(new RegExp(`(^| )${esc(r.near)}(?= |$)`), '$1');
      } else if (r.problem === 'hours') field = field.replace(r.part, how === 'space' ? r.part.replace(/[-.]/, ' ') : '');
      // ('Use only digits, spaces, dashes and brackets': a ',' or ':' left at either end goes.)
      else if (r.problem === 'other') field = field.replace(/^[,;:\/ ]+|[,;:\/ ]+$/g, '');
      else break;
      field = field.replace(/ +/g, ' ').trim();
      path.push(field);
    }
    if (phone.telHref(field) !== end) went.push(`${path.map(f => JSON.stringify(f)).join(' -> ')} dials ${phone.telHref(field) || 'nothing'}, not ${end}`);
  }
  check(`doing what Settings says, step by step, takes each of ${steps.length} fields with a note, an 'x' or hours to the number meant`, went.length === 0, went.join('; '));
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
const dialledAsWritten = w => (/^\(?\+/.test(w) ? '+' : '') + (/^(?:\+|00)/.test(w) ? w.replace(/\(0\)/, '') : w).replace(/\D/g, '');
// Round 10 refuses a few of them, and says why: a first or last group like hours ('+7 495 123
// 12-12', '06-20 123 4567'), a '/' with fewer than 3 digits after it ('06/20 123 4567'), an 'x' after
// a group of fewer than 3 digits ('06 12 34 56 78 x12'). [problem, the part quoted or asked about], or null.
function refused10(w, note) {
  if (/^ x/.test(note) && !/\d{3}$/.test(w)) return ['note', note.trim()];
  const slash = w.split(' ').find(x => /\d\/\d{1,2}(?!\d)/.test(x));
  if (slash) return ['note', slash];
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
      const not = refused10(w, note);
      if (not) {
        no++;
        if (!r || r.ok || r.problem !== not[0] || r.part !== not[1]) wrong.push(`${JSON.stringify(w + note)} -> ${phone.telHref(w + note) || phone.dialProblem(w + note)}, not refused for "${not[1]}"`);
      } else if (!r || !r.ok || r.number !== dialledAsWritten(w) || r.ext !== ext || phone.telHref(w + note) !== `tel:${dialledAsWritten(w)}${ext ? ',' + ext : ''}`) {
        wrong.push(`${JSON.stringify(w + note)} -> ${phone.telHref(w + note) || phone.dialProblem(w + note)}, not tel:${dialledAsWritten(w)}${ext ? ',' + ext : ''}`);
      }
    }
  }
  check(`each of the old generator's ${FORMS.length} ways of writing a mobile or landline in ${PLACES.length} countries or a helpline, alone and with an extension in ${V_EXTS.length} forms (${n} inputs), dials '+' (where written) and exactly the digits written, but a '(0)' after '+' or '00'; the ${no} that round 10 refuses (a group like hours, a '/' before fewer than 3 digits, an 'x' after fewer than 3) say why`,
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
  else if (/^0(?:0|1[01])/.test(raw)) at = -1;
  else if (country === 'Hungary' && g[0] === '06') at = 3;
  else if (country === 'Russia' && g[0] === '8') at = 3;
  else if (country === 'Canada and the US') at = g[0] === '1' ? 3 : 1;
  else if (/^0[1-9]/.test(g[0]) && !/^01[01]$/.test(g[0])) at = 1;
  else return '';
  if (at < 0 || g.length <= at + 1) return '';
  g[at] = '/';
  return g.join('');
}
// Round 10 keeps those with at most 6 digits before the '/' and 3 or more straight after it, and
// refuses the rest: a note for fewer than 3 after it ('04 72/12 34 56'), two numbers otherwise.
const SLASH_ALL = [...new Set([...SLASH_GIVEN, ...FORMS.map(([w, c]) => slashForm(w, c)).filter(Boolean)])];
const SLASH = SLASH_ALL.filter(w => slashOk(w) && !hoursIn(w));
{
  const wrong = SLASH.filter(w => phone.telHref(w) !== `tel:${dialledAsWritten(w)}`).map(w => `${JSON.stringify(w)} -> ${phone.telHref(w) || phone.dialProblem(w)}`);
  check(`each of ${SLASH.length} numbers with a '/' between two of their digits, after at most 6 and before 3 or more ('06-30/123-4567', '030/1234567', '+43 664/1234567'), dials every digit written`, wrong.length === 0 && SLASH.length > 80, wrong.slice(0, 15).join('; '));
  const out = [...new Set([...SLASH_ALL, '04 72/12 34 56', '0412 9876/5432', '030/12 34 56', '7/24', '416 555/0199/0200', '06-30/123/4567', '416/555 0199/0200'])]
    .filter(w => !SLASH.includes(w) && !hoursIn(w));
  const kept = out.filter(w => phone.canDial(w) || phone.readDial(w).problem !== (/\d\/\d{1,2}(?!\d)/.test(w) ? 'note' : 'two')).map(w => `${JSON.stringify(w)} -> ${phone.telHref(w) || phone.dialProblem(w)}`);
  check(`each of ${out.length} others ('04 72/12 34 56', '0412 9876/5432', '06-30/123/4567') is not dialled: a note for fewer than 3 digits after the '/', two numbers for more than 6 before it or a second '/'`, kept.length === 0 && out.length >= 7, kept.slice(0, 15).join('; '));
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
  issues: 'every input in the round-8, round-9 and round-10 issue files',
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
};

function runAll() {
  for (const raw of CORPUS) verify('corpus', raw);
  for (const raw of ISSUES) verify('issues', raw);
  for (const raw of variants()) verify('variants', raw);
  // 1, 2 and 4 on every base.
  for (const P of BASES) {
    for (const [open, close] of AFTER) for (const n of [...HAND, ...EXTS]) verify(1, P + open + n + close, [P, 'after', n, open]);
    for (const n of COMMA_EXTS) verify(1, P + n, [P, 'after', '', '']);
    for (const n of [',2041 Sam', ', 2041 front desk', ' ext 2041 reception', ' x2041 (Sam)']) verify(2, P + n, [P, 'after', '', '']);
    for (const n of [...HAND, '06-20', '(06-20)', '06-22', '07-23', '09-17', '(09-17)', '08-20']) verify(4, n + ' ' + P, [P, 'before', n, '']);
    for (const n of LEADS) for (const j of [' - ', ' \u2013 ', ' \u2014 ']) verify(4, n + j + P, [P, 'before', n, '']);
  }
  // Sampled notes after the number.
  const after = (id, notes, count) => {
    const take = sampler(BASES);
    for (const text of notes) for (const [open, close] of AFTER) for (const base of take(count)) verify(id, base + open + text + close, [base, 'after', text, open]);
  };
  after('1h', RANGES, 10);
  after('1c', COUNTS, 700);
  after('1r', ROUND, 700);
  after('1k', [...CHECK_HOURS, ...CHECK_NOTES], 250);
  // An extension after ',' or ';', then a note.
  const extThen = (notes, count) => {
    const take = sampler(BASES);
    for (const text of notes) for (const e of [',2041', ', 2041', ';2041']) for (const [open, close] of [[' ', ''], [' (', ')'], [' \u00b7 ', '']]) {
      for (const base of take(count)) verify('2n', base + e + open + text + close, [base, 'after', '', '']);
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
    for (const q of qs) for (const sep of SEPS) verify(3, P + sep + q + (sep === ' (' ? ')' : ''), [P, 'after', '', '']);
    for (const e of [',2041', ', 2041', ';2041']) {
      for (const [j, close] of [[' (', ')'], [' \u00b7 ', ''], [' / ', ''], [' or ', ''], [', ', ''], ['\n', ''], [' ', '']]) {
        for (const q of [qs[0], qs[2 + (k % 4)], NA1[(k + 1) % NA1.length]]) verify('2s', P + e + j + q + close, [P, 'after', '', '']);
      }
    }
  });
  // Sampled notes before the number.
  const before = (notes, count, joins = BEFORE) => {
    const take = sampler(BASES);
    for (const text of notes) for (const [open, close] of joins) for (const base of take(count)) verify('4h', open + text + close + base, [base, 'before', text, open]);
  };
  before(RANGES, 8);
  before([...COUNTS, ...ROUND], 300);
  before(CHECK_HOURS, 150);
  before(HOURS, 300, BEFORE.slice(1));
  // A '/' inside the number, with notes and second numbers.
  const takeS = sampler(SLASH);
  for (const n of HAND) for (const [open, close] of AFTER) for (const base of takeS(12)) verify(5, base + open + n + close, [base, 'after', n, open]);
  for (const n of HAND) for (const base of takeS(12)) verify(5, n + ' ' + base, [base, 'before', n, '']);
  for (const r of RANGES) for (const base of takeS(1)) verify(5, base + ' ' + r, [base, 'after', r, ' ']);
  for (const base of SLASH) for (const q of [NA1[0], '0412 345 678']) for (const sep of [' / ', ' or ', ', ', ' (']) verify(5, base + sep + q + (sep === ' (' ? ')' : ''), [base, 'after', '', '']);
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
runAll();
{
  const total = Object.values(fam).reduce((a, f) => a + f.inputs, 0);
  check(`the base numbers: ${BASES.length} (${plainOnes.length} from the corpus and the reports, and every ${step}th of part 3's plain forms with an extension or none), in ${sampler(BASES).classes} shapes`, BASES.length > 3000);
  for (const [id, name] of Object.entries(FAMILIES)) {
    const f = fam[id] || { inputs: 0, dialled: 0, fails: 0, quoted: 0, whole: 0, named: 0, examples: [] };
    const quoted = f.quoted ? `; of ${f.quoted} with a note quoted, none takes a digit of the number${f.whole ? `, ${f.whole} take all of the note's digits` : ''}${f.named ? `, ${f.named} name the short group before the note` : ''}` : '';
    check(`${id}. ${name}: each is not dialled, or dialled with exactly the digits written, as the contract reads it (${f.inputs} inputs, ${f.dialled} dialled${quoted})`,
      f.fails === 0 && f.inputs > 0, f.fails ? `${f.fails} wrong: ${f.examples.join('; ')}` : '');
  }
  check(`${total} inputs in ${((Date.now() - started) / 1000).toFixed(0)}s`, true);
  if (DUMP) fs.writeFileSync(DUMP, JSON.stringify(Object.fromEntries(Object.entries(fam).map(([id, f]) => [id, f.dump])), null, 1));
}
console.log(results.join('\n'));
process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);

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
  ];
}
