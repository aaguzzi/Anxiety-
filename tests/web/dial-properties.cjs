const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
// Properties of reading the trusted contact's number (src/lib/phone.ts), checked over whole families
// of inputs rather than one example at a time. Each round of hand-made examples fixed one way of
// writing and broke another ('N days' read the last group of 'Samaritans 116 123 day or night' as
// a note); here every rule meets every base number.
//
// Base numbers: every entry of tests/web/dial-corpus.cjs that is one plain phone number, and an
// evenly spread, fixed sample of the plain ones in tests/web/dial-variants.cjs, from every country
// it has. For each base P, with D what P dials (number and extension):
//   1. A note after the number: P, a joiner (' ', ', ', ' - ', ' (…)', ' / ', ' – ') and a note
//      (opening hours in every form the parser knows, foreign hour words, names and words) dials D.
//      An extension phrase as the note ('ext 2041', 'x 2041', and ',2041' straight after the
//      number) dials D with that extension.
//   2. An extension, then a word: ',2041 Sam', ', 2041 front desk', ' ext 2041 reception',
//      ' x2041 (Sam)' dial D with extension 2041.
//   3. A second number: P, then ' / ', ' or ', ' and ', ', ', ' | ' or a line break, then another
//      plain number from the same country and from others, dials D.
//   4. A note before the number: a word, a name or opening hours, a space and P dials D.
//   5. Whatever is not D fails, unless it is one of the few inputs listed below that are truly
//      ambiguous, each with its reason; those must still name in Settings every digit not dialled.
// And over all of them: Settings warns for every input that is more than one plain number (all but
// the extension phrases), and no digit is left out without Settings saying so.
// PHONE_TS=<file> checks another copy of phone.ts (an older one, to see what it got wrong).
const ROOT = path.join(__dirname, '..', '..');
const SRC = process.env.PHONE_TS || path.join(ROOT, 'src/lib/phone.ts');
const started = Date.now();

function loadPhone() {
  const { code } = esbuild.transformSync(fs.readFileSync(SRC, 'utf8'), { loader: 'ts', format: 'cjs' });
  const m = { exports: {} };
  new Function('module', 'exports', code)(m, m.exports);
  return m.exports;
}
const phone = loadPhone();
const CORPUS = require('./dial-corpus.cjs');
const VARIANTS = require('./dial-variants.cjs');
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);

// One plain phone number, as tests/web/sos.cjs writes it from the settled description: an optional
// + (or '(+44)'), digits, spaces, dashes, dots, one pair of brackets round one group, an optional
// (0) after the country code, an optional extension after 'ext', 'x', 'poste', ',' or ';'; every
// digit dialled. Spaces, dashes and dots at either end do not count.
function plainByHand(raw, code = '') {
  let t = raw.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/^[\s\p{Pd}\u2212.]+|[\s\p{Pd}\u2212.]+$/gu, '');
  const ext = t.match(/^(.*\d\)?)(?:\s*[,;]+\s*|,?\s*(?:ext|extn|extension|x|poste)\.?\s*)\d+$/i);
  if (ext) t = ext[1];
  t = t.replace(/^\(\s*\+(\d{1,3})\s*\)/, '$1').replace(/^\+/, '').replace(/(\d\s*)\(\s*0\s*\)/, '$1 ');
  const opens = (t.match(/\(/g) || []).length, closes = (t.match(/\)/g) || []).length;
  const inside = t.match(/\(([^()]*)\)/);
  const ok = opens === closes && opens <= 1 && (!inside || /^\s*\d+(?:[\s\p{Pd}\u2212.]+\d+)*\s*$/u.test(inside[1]))
    && /^[\d\s\p{Pd}\u2212.()]*\d[\d\s\p{Pd}\u2212.()]*$/u.test(t);
  return ok && !code.split('+').some(c => /^(?:before|start|left|first|ext=)/.test(c));
}

// No digit left out silently (as tests/web/sos.cjs checks it): the field's digits are matched in
// order to the digits dialled, and any left out must sit where Settings' note says digits were.
function unnamed(raw, d = phone.parseDial(raw), said = phone.dialNote(raw)) {
  const F = raw.normalize('NFKC').replace(/\D/g, '');
  const N = d.number.replace(/\D/g, '').length;
  const D = d.number.replace(/\D/g, '') + d.ext;
  const keys = /Letters are dialled as the keys/.test(said);
  const named = { before: /before it|at the start/.test(said), inside: /0 after the country code/.test(said), after: /after it|first number/.test(said) };
  const can = allow => {
    const memo = new Map();
    const go = (i, j, st) => {
      const key = (i * 256 + j) * 4 + st;
      if (memo.has(key)) return memo.get(key);
      let ok = false;
      if (i === F.length && j === D.length) ok = st !== 2 || allow.after;
      else {
        if (i < F.length && j < D.length && F[i] === D[j] && (st !== 2 || allow.inside || (allow.after && j === N))) ok = go(i + 1, j + 1, 1);
        if (!ok && i < F.length && (st !== 0 || allow.before)) ok = go(i + 1, j, st === 0 ? 0 : 2);
        if (!ok && j < D.length && keys) ok = go(i, j + 1, st);
      }
      memo.set(key, ok);
      return ok;
    };
    return go(0, 0, 0);
  };
  if (!can({ before: true, inside: true, after: true })) return 'dials digits that are not in it';
  return can(named) ? '' : `says "${said}": digits left out are not named`;
}

// ── The base numbers
const digitsOf = s => s.replace(/\D/g, '');
const dialOf = raw => { const d = phone.parseDial(raw); return d.number + (d.ext ? ',' + d.ext : ''); };
// Every plain corpus entry that dials something, but a toll-free start that is not yet a number
// ('1 800 4'): the letters of a word after it spell the rest of it ('1 800 4 A Child'), by design.
const corpusBases = CORPUS.filter(([raw, number, , code]) => number && plainByHand(raw, code) && !/incomplete/.test(code))
  .map(([raw, number, ext]) => ({ raw, want: number + (ext ? ',' + ext : ''), country: 'corpus' }));
// The generated plain entries, every k-th (k prime to the small periods of the generator's loops),
// at least 3,000 of them, from every country.
const plainVariants = VARIANTS.filter(v => v[4]);
let step = Math.floor(plainVariants.length / 3000);
while ([2, 3, 5, 7].some(p => step % p === 0)) step--;
const variantBases = plainVariants.filter((_, k) => k % step === 0)
  .map(([raw, number, ext, , , country]) => ({ raw, want: number + (ext ? ',' + ext : ''), country }));
const BASES = [...corpusBases, ...variantBases];
const countries = new Set(VARIANTS.countries);
const missing = [...countries, 'helplines'].filter(c => !variantBases.some(b => b.country === c));
check(`the base numbers: ${corpusBases.length} plain corpus entries and ${variantBases.length} generated ones (every ${step}th), from all ${countries.size} countries and the helplines`,
  variantBases.length >= 3000 && missing.length === 0, missing.length ? `none from ${missing.join(', ')}` : '');
// Each base dials what the corpus or the generator says it does (sos.cjs checks the same).
const wrongBase = BASES.filter(b => dialOf(b.raw) !== b.want);
check('each base number dials what its entry says', wrongBase.length === 0, wrongBase.slice(0, 10).map(b => `${JSON.stringify(b.raw)} -> ${dialOf(b.raw)}, not ${b.want}`).join('; '));

// ── What is written after a number: opening hours in every form the parser knows (and some it
// does not need to know: words), foreign hour words, names and other words.
const HOURS = ['9-5', '9 - 5', '9\u20135', '09:00-17:00', '9:00-17:00', '9:00 - 17:00', '9am-5pm', '9 am - 5 pm', '9am to 5pm', '9 to 5',
  '8:30am - 4:30pm', '8:30-4:30', '8.30-4.30', '9.30-5', '9h-17h', '9h30-17h', '10-12', '09-17', '08-20', '9/5', 'Mon-Fri 9-5',
  'Mon-Fri 9am-5pm', 'Mon - Fri 9-5', 'Mon to Fri 9-5', 'weekdays 9-5', 'Sat 10-2', 'Mon-Sat 8-8', '24/7', '24-7', '24x7', '24 x 7',
  '24\u00d77', '7 x 24', '7x24', '24/7/365', '24/7 365', '24h/24', '7j/7', '24h/24, 7j/7', '24h', '24 h', '24 hrs', '24hrs', '24 hr',
  '24 hours', '24-hour', '24 hour line', '24 Std.', '24 Stunden', '24 horas', '24 heures', '24 uur', '24 ore', '7 days', '7 days a week',
  '365 days', '365 days a year', 'day or night', 'day and night', 'days', 'nights', 'weekends', 'evenings', 'evenings and weekends',
  'after 6pm', 'after 6 pm', 'after 18:00', 'until 10pm', 'till 10pm', 'from 9am', 'before 9am', '6pm-10pm', '6pm', '9:00', 'open 24/7',
  'open 7 x 24', 'any time', 'anytime', 'any time, day or night'];
const WORDS = ['Sam', 'Mum', "Mum's mobile", 'Mum\u2019s mobile', 'Dad', 'front desk', 'reception', 'text or call', 'call or text', 'text only',
  'free', 'toll free', 'toll-free', 'freephone', 'mobile', 'mob', 'cell', 'home', 'work', 'office', 'landline', 'ask for Sam', 'crisis line',
  'helpline', 'Samaritans', 'Lifeline', 'Dr Patel', 'GP', 'out of hours', 'after hours', 'urgent', 'voicemail', 'leave a message',
  'WhatsApp', 'my sister', 'partner', 'neighbour', 'Apt 4', 'Flat 2b', '2nd line', 'main line', 'line 2'];
// Extension phrases: sent as extension 2041.
const EXTS = ['ext 2041', 'ext. 2041', 'Ext 2041', 'EXT 2041', 'extension 2041', 'extn 2041', 'ext: 2041', 'ext #2041', 'ext. no. 2041',
  'x 2041', 'x2041', 'X 2041', 'x. 2041', 'poste 2041'];
// The dialer's own pause before an extension: straight after the number, never after a joiner.
const COMMA_EXTS = [',2041', ', 2041', ' ,2041', ';2041', '; 2041', ',,2041'];
const JOINERS = [[' ', ''], [', ', ''], [' - ', ''], [' (', ')'], [' / ', ''], [' \u2013 ', '']];

// ── The few inputs that are truly ambiguous, and why. Each still names in Settings every digit it
// does not dial, and gets the warning.
const EXCEPTIONS = [
  {
    // A last group of one or two digits, then a spaced dash (or 'until', 'till') and an hour, after
    // a number written at home with its trunk 0 and nine digits or more: '089 123 456 07 - 6pm' and
    // '010 6552 0988 12 - 6pm' are written as '020 7946 0958 10 - 6pm' is, the hours 10 to 6pm
    // after a London number. Read as hours; Settings names the digits not dialled.
    name: "a national number's last group of one or two digits, then ' - ' and an hour ('089 123 456 07 - 6pm')",
    test: (family, note, base, input) => {
      const m = base.raw.match(/^(0[1-9][\d\s]*\d)\s+(\d{1,2})$/);
      return family === 1 && !!m && /^0[1-9]\d{7,}$/.test(digitsOf(m[1])) && +m[2] <= 24
        && /^\s*(?:[-\u2013]|until|till)\s+\d{1,2}(?::\d\d\s*(?:[ap]m|h)?|\s*(?:[ap]m|h))$/i.test(input.slice(base.raw.length));
    },
  },
  {
    // One or two digits after ', ', then a word: '988, 24 Sam' is written as '988, 1 for veterans'
    // and '0412 345 678, 2 Smith St' are, where the digits are not an extension. Read as a note;
    // Settings names the digits. (',24 Sam', without the space, and ', 2041 Sam' send the extension.)
    name: "one or two digits after ', ', then a word ('988, 24 Sam')",
    test: (family, note, base, input) => (family === 1 || family === 3) && /,\s+\d{1,2}$/.test(base.raw)
      && /^\s+\p{L}/u.test(input.slice(base.raw.length)),
  },
  {
    // Digits after ', ' that make a note with what follows: '988, 24 - 6pm' is written as
    // '988, 10 - 6pm' is, and '416 555 0199, 365 days' as '416 555 0199, 365 days a year'. Read as
    // the note; Settings names the digits.
    name: "digits after ', ' that make a note with what follows ('988, 24 - 6pm', '416 555 0199, 365 days')",
    test: (family, note, base, input) => {
      const m = base.raw.match(/,\s+(\d{1,3})$/);
      const added = input.slice(base.raw.length);
      return family === 1 && !!m && ((/^(?:[5-7]|365)$/.test(m[1]) && /^\s+(?:[-\u2013]\s+)?(?:days?|day (?:or|and) night)$/i.test(added))
        || (+m[1] <= 24 && /^\s+[-\u2013]\s+\d{1,2}(?::\d\d)?\s*(?:[ap]m|h)?$/i.test(added)));
    },
  },
  {
    // Hungary's trunk prefix 06 and an area code, then a subscriber number of seven digits, or six
    // from 2 to 9: '(06-20) 123-4567' is a Hungarian mobile, and so, to the letter, is
    // '06-20 555-0199' (hours 6 to 8 before a number of seven digits). The shape is kept as
    // Hungary's (every digit dialled).
    name: "Hungary's '06-NN' before a number of 6-7 digits",
    test: (family, note, base) => family === 4 && /^\(?06\s*[\p{Pd}\u2212\/]\s*\d{1,2}\)?$/u.test(note)
      && (/^\d{7}$/.test(digitsOf(base.want.split(',')[0])) || /^[2-9]\d{5}$/.test(digitsOf(base.want.split(',')[0]))),
  },
];

const fails = new Map(); // family -> [input, got, want]
const excepted = new Map();
const warnMissing = [];
const silent = [];
let inputs = 0;
const familyNames = {
  1: '1. a note after the number dials it as written alone',
  2: '2. an extension then a word sends the extension',
  3: '3. a second number after it is not dialled on the end of it',
  4: '4. a note before the number is not dialled',
};
// Every input is dialled and compared with its base. The warning and the named digits are checked
// on every third input (and on every one that is excepted), which keeps the run near a minute.
function expect(family, input, want, { note = '', base } = {}) {
  inputs++;
  const got = dialOf(input);
  const added = family === 4 ? input.slice(0, input.length - base.raw.length) : input.slice(base.raw.length);
  let ex = null;
  if (got !== want) {
    ex = EXCEPTIONS.find(e => e.test(family, note, base, input));
    if (!ex) { if (!fails.has(family)) fails.set(family, []); fails.get(family).push([input, got, want, added, base.country]); return; }
    if (!excepted.has(ex.name)) excepted.set(ex.name, []);
    excepted.get(ex.name).push(input);
  }
  if (!ex && inputs % 3) return;
  const u = unnamed(input);
  if (u) silent.push(`${JSON.stringify(input)} ${u}`);
  // The warning: for anything but one plain number, and for no plain number dialled whole.
  const d = phone.parseDial(input);
  const plain = plainByHand(input) && !d.before && !d.unused;
  if (!!phone.dialWarning(input) === plain) warnMissing.push(`${JSON.stringify(input)} ${plain ? 'warns' : 'does not warn'}`);
}

for (const base of BASES) {
  const P = base.raw, D = base.want;
  const hasExt = D.includes(',');
  // 1. A note after the number.
  for (const [open, close] of JOINERS) {
    for (const n of [...HOURS, ...WORDS]) expect(1, P + open + n + close, D, { note: n, base });
    // An extension phrase: sent, where the base has none of its own (a second extension after one is
    // not a way of writing a number).
    if (!hasExt) for (const n of EXTS) expect(1, P + open + n + close, D + ',2041', { note: n, base });
  }
  if (!hasExt) for (const n of COMMA_EXTS) expect(1, P + n, D + ',2041', { note: n, base });
  // 2. An extension, then a word.
  if (!hasExt) for (const n of [',2041 Sam', ', 2041 front desk', ' ext 2041 reception', ' x2041 (Sam)']) expect(2, P + n, D + ',2041', { note: n, base });
}

// 3. A second number: from the same country and four others, each a plain number with no extension
// of its own. After ', ' only a number of seven digits or more: ', ' and fewer digits is the
// dialer's own way of writing an extension (',2041').
const byCountry = new Map();
for (const b of variantBases) {
  if (b.want.includes(',')) continue;
  if (!byCountry.has(b.country)) byCountry.set(b.country, []);
  byCountry.get(b.country).push(b);
}
const places = [...byCountry.keys()];
const SEPS = [' / ', ' or ', ' and ', ', ', ' | ', '\n'];
BASES.forEach((base, k) => {
  const P = base.raw, D = base.want;
  const own = byCountry.get(base.country) || byCountry.get(places[k % places.length]);
  const others = [1, 2, 3, 4].map(j => places[(places.indexOf(base.country) + 1 + ((k + j * 7) % (places.length - 1)) + places.length) % places.length]);
  const qs = [own[(k * 7) % own.length], own[(k * 13 + 3) % own.length], ...others.map((c, j) => { const l = byCountry.get(c); return l[(k * 11 + j * 5) % l.length]; })]
    .filter(q => digitsOf(q.want) !== digitsOf(D));
  for (const q of qs) {
    for (const sep of SEPS) {
      if (sep === ', ' && digitsOf(q.want).length < 7) continue;
      expect(3, P + sep + q.raw, D, { note: q.raw, base });
    }
  }
});

// 4. A note before the number: each word and name, and opening hours.
for (const base of BASES) {
  for (const n of [...WORDS, ...HOURS, '06-20', '(06-20)', '06-22', '07-23', '09-17', '(09-17)', '08-20']) expect(4, n + ' ' + base.raw, base.want, { note: n, base });
}

for (const f of [1, 2, 3, 4]) {
  const list = fails.get(f) || [];
  // Grouped by what was written with the base (for a second number, by what is between them), so a
  // family of failures reads as one: how many, and one example.
  const by = new Map();
  for (const [input, got, want, added] of list) {
    const key = f === 3 ? SEPS.find(sep => added.startsWith(sep)) : added;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(`${JSON.stringify(input)} -> ${got}, not ${want}`);
  }
  const groups = [...by].sort((x, y) => y[1].length - x[1].length);
  check(familyNames[f], list.length === 0, list.length ? `${list.length} wrong, ${groups.length} kinds: ${groups.slice(0, 15).map(([k, l]) => `${JSON.stringify(k)} ${l.length} (${l[0]})`).join('; ')}` : '');
}
check(`Settings warns for each of these inputs that is more than one plain number, and for none that is (every third, and all excepted)`, warnMissing.length === 0,
  warnMissing.length ? `${warnMissing.length}: ${warnMissing.slice(0, 12).join('; ')}` : '');
check(`digits not dialled are always named in Settings, over every third of the ${inputs} inputs and all that are excepted`, silent.length === 0,
  silent.length ? `${silent.length}: ${silent.slice(0, 12).join('; ')}` : '');
const exceptedCount = [...excepted.values()].reduce((a, l) => a + l.length, 0);
check(`the only inputs not dialled as their base are the ${EXCEPTIONS.length} listed kinds (${exceptedCount} inputs: ${[...excepted].map(([n, l]) => `${n}: ${l.length}, e.g. ${JSON.stringify(l[0])}`).join('; ') || 'none'})`, true);
check(`${inputs} inputs over ${BASES.length} base numbers in ${((Date.now() - started) / 1000).toFixed(0)}s`, true);

if (process.env.DUMP) {
  const out = {};
  for (const [f, list] of fails) out[f] = list;
  fs.writeFileSync(process.env.DUMP, JSON.stringify({ fails: out, excepted: Object.fromEntries(excepted), warnMissing, silent }, null, 1));
}
console.log(results.join('\n'));
process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
