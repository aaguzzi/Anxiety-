const esbuild = require('esbuild');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
// Properties of reading the trusted contact's number (src/lib/phone.ts), checked over whole families
// of inputs rather than one example at a time. Each round of hand-made examples fixed one way of
// writing and broke another ('N days' read the last group of 'Samaritans 116 123 day or night' as
// a note; '9 - 5pm' after '988' dialled 9889; '3 days a week' dialled the 3); here every rule meets
// every base number, and the notes are built from their parts, so a shape nobody listed is still
// written.
//
// Base numbers: every entry of tests/web/dial-corpus.cjs that is one plain phone number, and an
// evenly spread, fixed sample of the plain ones in tests/web/dial-variants.cjs, from every country
// it has. For each base P, with D what P dials (number and extension):
//   1. A note after the number: P, a joiner (' ', ', ', ' - ', ' (…)', ' / ', ' – ', ' · ') and a
//      note dials D. On every base: opening hours in every form the parser knows, foreign hour words,
//      names and words, and extension phrases ('ext 2041', 'x 2041', and ',2041' straight after the
//      number), which dial D with that extension. Sampled (below): opening hours built from parts
//      (1h), counts (1c), 24/7 in every form (1r) and the notes of the round-7 checkers' fuzzers (1k).
//   2. An extension, then a word: ',2041 Sam', ', 2041 front desk', ' ext 2041 reception',
//      ' x2041 (Sam)' dial D with extension 2041. Sampled: ',2041', ', 2041' or ';2041', then any
//      note above, bare, in brackets or after ' · ' (2n), or a second number (2s), sends the
//      extension and dials nothing of what follows.
//   3. A second number: P, then one of 22 ways of joining two numbers (' / ', ' or ', ', ', ' (…)',
//      ' · ', ' - ', a line break…), then another plain number from the same country and from
//      others, a North American number with its 1, or a helpline, dials D.
//   4. A note before the number: a word, a name or opening hours, a space and P dials D (every base);
//      hours before it with ' - ', ' – ' and ' — ' (every base); and, sampled, hours built from
//      parts, counts and 24/7 before it with ' ', ': ', ' - ', ' – ', ' — ' or in brackets (4h).
//   5. A number with a '/' inside it, the way Hungarian, Russian, German, Austrian, Swiss and North
//      American numbers are written ('06-30/123-4567', '8 495/123-45-67', '030/1234567',
//      '1 416/555-0199', '+49 30/1234 5678'), dials whole, alone, with a note after it or before
//      it, and with a second number after it.
//   Whatever is not D fails, unless it is one of the few inputs listed below that are truly
//   ambiguous, each with its reason; those must still name in Settings every digit not dialled.
// And over all of them: Settings warns for every input that is more than one plain number (all but
// the extension phrases), and no digit is left out without Settings saying so.
//
// Sampling: the bases are put in classes by their shape (each group of digits by its length,
// whether it starts with 0 and whether it could be an hour; the marks between; a short code), and
// each sampled note, in each place, meets the next few classes in turn, a different member each
// time. So every note meets every kind of number, and every class every part, in a fixed order:
// the same inputs on every run. The work is shared between worker threads (DIAL_WORKERS=<n>; 1 runs
// it all here); what is checked does not depend on how many.
// PHONE_TS=<file> checks another copy of phone.ts (an older one, to see what it got wrong).
// DUMP=<file> writes every failure to a file.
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

// ── What is written after a number: opening hours in every form the parser knows (and some it
// does not need to know: words), foreign hour words, names and other words. Also, from round 7's
// checkers, ranges whose first end is a bare hour and whose second is a time ('9 - 5pm', '9 till
// 5pm'), which once lengthened '988' to 9889.
const HOURS = ['9-5', '9 - 5', '9\u20135', '09:00-17:00', '9:00-17:00', '9:00 - 17:00', '9am-5pm', '9 am - 5 pm', '9am to 5pm', '9 to 5',
  '8:30am - 4:30pm', '8:30-4:30', '8.30-4.30', '9.30-5', '9h-17h', '9h30-17h', '10-12', '09-17', '08-20', '9/5', 'Mon-Fri 9-5',
  'Mon-Fri 9am-5pm', 'Mon - Fri 9-5', 'Mon to Fri 9-5', 'weekdays 9-5', 'Sat 10-2', 'Mon-Sat 8-8', '24/7', '24-7', '24x7', '24 x 7',
  '24\u00d77', '7 x 24', '7x24', '24/7/365', '24/7 365', '24h/24', '7j/7', '24h/24, 7j/7', '24h', '24 h', '24 hrs', '24hrs', '24 hr',
  '24 hours', '24-hour', '24 hour line', '24 Std.', '24 Stunden', '24 horas', '24 heures', '24 uur', '24 ore', '7 days', '7 days a week',
  '365 days', '365 days a year', 'day or night', 'day and night', 'days', 'nights', 'weekends', 'evenings', 'evenings and weekends',
  'after 6pm', 'after 6 pm', 'after 18:00', 'until 10pm', 'till 10pm', 'from 9am', 'before 9am', '6pm-10pm', '6pm', '9:00', 'open 24/7',
  'open 7 x 24', 'any time', 'anytime', 'any time, day or night',
  '9 - 5pm', '9 to 5pm', '9 till 5pm', '9 until 5pm', '10 to 10pm', '9 \u2013 17:00', '9 - 5 pm', '8 to 8pm', '12 - 6pm'];
const WORDS = ['Sam', 'Mum', "Mum's mobile", 'Mum\u2019s mobile', 'Dad', 'front desk', 'reception', 'text or call', 'call or text', 'text only',
  'free', 'toll free', 'toll-free', 'freephone', 'mobile', 'mob', 'cell', 'home', 'work', 'office', 'landline', 'ask for Sam', 'crisis line',
  'helpline', 'Samaritans', 'Lifeline', 'Dr Patel', 'GP', 'out of hours', 'after hours', 'urgent', 'voicemail', 'leave a message',
  'WhatsApp', 'my sister', 'partner', 'neighbour', 'Apt 4', 'Flat 2b', '2nd line', 'main line', 'line 2'];
const HAND = [...HOURS, ...WORDS];
// Extension phrases: sent as extension 2041.
const EXTS = ['ext 2041', 'ext. 2041', 'Ext 2041', 'EXT 2041', 'extension 2041', 'extn 2041', 'ext: 2041', 'ext #2041', 'ext. no. 2041',
  'x 2041', 'x2041', 'X 2041', 'x. 2041', 'poste 2041', 'ask for ext 2041'];
// The dialer's own pause before an extension: straight after the number, never after a joiner.
const COMMA_EXTS = [',2041', ', 2041', ' ,2041', ';2041', '; 2041', ',,2041'];
const AFTER = [[' ', ''], [', ', ''], [' - ', ''], [' (', ')'], [' / ', ''], [' \u2013 ', ''], [' \u00b7 ', '']];

// ── Notes built from their parts. Opening hours: a start, a joiner and an end, each optionally
// after the days they are for.
const START = ['9', '09', '9am', '9 am', '9:00', '9.00', '9h', '0900', '21', '8:30'];
const TO = ['-', '\u2013', ' - ', ' \u2013 ', ' to ', ' till ', ' until ', ' \u00e0 ', ' bis '];
const END = ['5', '17', '5pm', '5 pm', '17:00', '17.00', '17h', '1700', '6pm', '10pm', 'midnight'];
const DAYS = ['', 'Mon-Fri ', 'Mon\u2013Fri ', 'weekdays ', 'weekends ', 'Lun\u2013Ven ', 'Mo-Fr '];
const RANGES = [];
for (const day of DAYS) for (const s of START) for (const t of TO) for (const e of END) RANGES.push({ text: day + s + t + e, kind: s + t + e });
// Counts: how many days a week, how long to wait, which option to press.
const COUNTS = [...[1, 2, 3, 4, 5, 6, 7, 10, 14, 30].flatMap(n => [`${n} ${n === 1 ? 'day' : 'days'} a week`, `${n} ${n === 1 ? 'day' : 'days'}`]),
  '3 days/week', '2 rings', '5 mins', '1 for English'];
// 24/7 in every form.
const ROUND = ['24/7', '24x7', '24 x 7', '24x7x365', '24 x 7 x 365', '7x24', '7 x 24', '7 x 24 x 365', '24/7/365', '24/365'];
// The notes of the round-7 checkers' fuzzers (props-ext with its two lists of notes): hours and
// days (CHECK_HOURS, also before the number) and other notes with digits in them (CHECK_NOTES).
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
// Before the number: a space, a colon, a dash with spaces (any of three) or brackets.
const BEFORE = [['', ' '], ['', ': '], ['', ' - '], ['', ' \u2013 '], ['', ' \u2014 '], ['(', ') ']];
// Round 7's checker's hours before a number with spaced dashes, on every base.
const LEADS = ['9 - 5', '9:00 - 17:00', '8am - 8pm', '10:00 - 22:00', 'Mon-Fri 9 - 5', 'Mon\u2013Fri 9:00 \u2013 17:00', '9h - 17h', '9.00 - 17.00',
  '22.00 - 06.00', '9 - 5pm', '9am - 5pm'];

// ── Numbers with a '/' inside: one number, every digit dialled. Hungary's trunk prefix 06 and
// area code, Russia's 8 and area code, North America's 1 and area code, a trunk 0 and an area code,
// then '/' and the rest; the same after a country code. From the generator, and as people send them.
const SLASH_GIVEN = [['06-30/123-4567', '06301234567'], ['06-1/234-5678', '0612345678'], ['06 30/123 4567', '06301234567'],
  ['06-80/820-111', '0680820111'], ['06-20/123-4567', '06201234567'], ['1 416/555-0199', '14165550199'], ['0 6221/123456', '06221123456'],
  ['030/1234567', '0301234567'], ['8 495/123-45-67', '84951234567'], ['8 495/123 12 12', '84951231212'], ['Mum: 06-30/123-4567', '06301234567']];
function slashForm(raw, country) {
  if (!/^[+\d][\d \-]*\d$/.test(raw)) return '';
  const g = raw.split(/([ -])/);
  // [group, sep, group, sep, …]: the '/' goes after the area code.
  let at;
  // Only where people write one: Germany, Austria, Switzerland, Hungary, Russia, North America.
  if (!['Germany', 'Austria', 'Switzerland', 'Hungary', 'Russia', 'Canada and the US'].includes(country)) return '';
  // From abroad only with a '+' and the area code straight after the country code: an exit code
  // written as its own group, or a trunk 0 kept after the country code, is not where people put one.
  if (raw[0] === '+') at = /^[1-9]\d*$/.test(g[2] || '') ? 3 : -1; // '+49 30/1234 5678', '+1 416/555 0199'
  else if (/^0(?:0|1[01])/.test(raw)) at = -1;
  else if (country === 'Hungary' && g[0] === '06') at = 3; // '06-30/123-4567'
  else if (country === 'Russia' && g[0] === '8') at = 3; // '8 495/123 12 12'
  else if (country === 'Canada and the US') at = g[0] === '1' ? 3 : 1; // '1 416/555-0199', '416/555-0199'
  else if (/^0[1-9]/.test(g[0]) && !/^01[01]$/.test(g[0])) at = 1; // '030/1234 5678', '020/7946 0958'
  else return '';
  if (at < 0 || g.length <= at + 1) return '';
  g[at] = '/';
  return g.join('');
}
const slashSeen = new Set();
const slashGenerated = [];
for (const [raw, number, ext, , plain, country] of VARIANTS) {
  if (!plain || ext) continue;
  const s = slashForm(raw, country);
  if (!s || slashSeen.has(s)) continue;
  slashSeen.add(s);
  slashGenerated.push({ raw: s, want: number, country });
}
// Every k-th, at most about 400 of them.
const slashStep = Math.max(1, Math.floor(slashGenerated.length / 400));
const SLASH = [...SLASH_GIVEN.map(([raw, want]) => ({ raw, want, country: 'given' })), ...slashGenerated.filter((_, k) => k % slashStep === 0)];

// ── The few inputs that are truly ambiguous, and why. Each still names in Settings every digit it
// does not dial, and gets the warning.
const EXCEPTIONS = [
  {
    // A last group of one or two digits, then a spaced dash (or 'until', 'till') and an hour, after
    // a number written at home with its trunk 0 and nine digits or more: '089 123 456 07 - 6pm' and
    // '010 6552 0988 12 - 6pm' are written as '020 7946 0958 10 - 6pm' is, the hours 10 to 6pm
    // after a London number. So, with 'till' and a bare hour, after the same number from abroad:
    // '00 49 89 123 456 07 till 9' is written as hours 7 till 9 are. Read as hours; Settings names
    // the digits not dialled.
    name: "a national number's last group of one or two digits, then ' - ' and an hour ('089 123 456 07 - 6pm')",
    test: (family, note, base, input) => {
      const added = input.slice(base.raw.length);
      const m = base.raw.match(/^(0[1-9][\d\s\/]*\d)\s+(\d{1,2})$/);
      const abroad = base.raw.match(/^((?:00|01[01]|0011|001)[\s\-]?[\d\s()\-]*\d)\s+(0\d)$/);
      return ((family === 1 || family === 5) && !!m && /^0[1-9]\d{7,}$/.test(digitsOf(m[1])) && +m[2] <= 24
        && /^\s*(?:[-\u2013]|until|till)\s+\d{1,2}(?::\d\d\s*(?:[ap]m|h)?|\s*(?:[ap]m|h))$/i.test(added))
        || (family === 1 && !!abroad && /^\s+(?:until|till)\s+\d{1,2}$/i.test(added));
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
  {
    // 010, 011 and 0011 start numbers at home too (Beijing, Rotterdam, Johannesburg, Sapporo, Leeds):
    // after one written as a group of its own, a second number after a space alone or in brackets
    // leaves two readings, and the first number may end early ('011 44 20 7946 0958 0412 345 678'
    // in the corpus, '010 44 20 7946 0958 011 81 3 1234 5678'). Nothing of the second number is
    // dialled; Settings names what is not.
    name: "an exit code that also starts numbers at home, then two numbers ('011 44 20 7946 0958 0412 345 678')",
    test: (family, note, base, input, got) => family === 3 && /^(?:01[01]|0011)[\s\-.(]/.test(base.raw)
      && /^ (?:[-\u2013] )?\(?[+\d]/.test(input.slice(base.raw.length)) && (base.want.startsWith(got) || digitsOf(base.raw).startsWith(got)) && got.length >= 7,
  },
  {
    // An exit code, a country code and a number too short to be whole, with its 0 after the country
    // code ('011-20 01 23', '010 20 01 23'): whether that 0 is a trunk 0 depends on how many digits
    // come after it, so with more digits after it (hours, a second number) it is dropped. Settings
    // names it.
    name: "a number from abroad too short to be whole, its 0 after the country code ('011-20 01 23')",
    test: (family, note, base) => (family === 1 || family === 3) && /^01[01][\s\-]\d{2} 0\d \d\d$/.test(base.raw),
  },
  {
    // A range's end of two digits before a number of seven digits or more: '6pm - 21 0123 4567' is
    // written as '6pm - 21' then a number of eight, or '6pm', then a Greek number of ten. Read as
    // hours; Settings names the digits not dialled.
    name: "a range's end of two digits before the number ('6pm - 21 0123 4567')",
    test: (family, note, base, input) => family === 4 && /^[2-9]\d [\d ]{7,}\d(?:,| ext| x|$)/.test(base.raw)
      && /(?:[ap]m|\d|h)\s+[-\u2013\u2014]\s+$/i.test(input.slice(0, input.length - base.raw.length)),
  },
];

const FAMILIES = {
  1: '1. a note after the number dials it as written alone (every base, every joiner)',
  '1h': '1h. opening hours built from parts (days, a start, a joiner, an end) after the number',
  '1c': "1c. counts after the number ('3 days a week', '14 days', '2 rings', '1 for English')",
  '1r': "1r. 24/7 in every form after the number ('24x7x365', '7 x 24 x 365', '24/365')",
  '1k': "1k. the round-7 checkers' notes after the number ('3 nights a week', 'code 1234', 'or 999')",
  2: '2. an extension then a word sends the extension',
  '2n': "2n. a comma or semicolon extension, then a note (bare, in brackets, after ' \u00b7 '), sends the extension",
  '2s': '2s. a comma or semicolon extension, then a second number, sends the extension and nothing of the second number',
  3: '3. a second number after it is not dialled on the end of it',
  4: '4. a note before the number is not dialled (every base)',
  '4h': "4h. hours built from parts, counts and 24/7 before the number, after ' ', ': ', ' - ', ' \u2013 ', ' \u2014 ' or in brackets",
  5: "5. a number with a '/' inside it ('06-30/123-4567', '030/1234567') dials whole, alone and with a note",
};

// ── Sampling by shape. A base's class: each group of digits by its length, and whether it starts
// with 0 ('z') or could be an hour ('h'); words; the marks between; whether it is a short code.
const SHORT = /^(?:1\d\d|116\d{3}|13\d{4}|1737|[2-9]11|988|999|741741)$/;
const classOf = b => b.raw.replace(/\d+/g, m => (m[0] === '0' ? 'z' : m.length <= 2 && +m <= 24 ? 'h' : 'n') + m.length)
  .replace(/\p{L}+/gu, 'w').replace(/\s+/g, ' ') + (SHORT.test(digitsOf(b.want.split(',')[0])) ? ' S' : '');
const mix = x => {
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
};
// Each call: `count` bases, from the next `count` classes in turn, a different member each time.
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

// ── Running every input
const W = isMainThread ? 1 : workerData.count;
const IDX = isMainThread ? 0 : workerData.index;
let seq = 0;
const out = { families: {}, excepted: {}, warnMissing: [], warnCount: 0, silent: [], silentCount: 0, inputs: 0, dump: {} };
const DUMP = process.env.DUMP;
function fam(id) {
  return out.families[id] || (out.families[id] = { inputs: 0, fails: 0, kinds: {} });
}
// Every input is dialled and compared with its base. The warning and the named digits are checked
// on every third input (and on every one that is excepted), which keeps the run near a minute.
function expect(id, input, want, base, note, kind) {
  const n = seq++;
  if (n % W !== IDX) return;
  const F = fam(id);
  F.inputs++;
  out.inputs++;
  const d = phone.parseDial(input);
  const got = d.number + (d.ext ? ',' + d.ext : '');
  let ex = null;
  if (got !== want) {
    ex = EXCEPTIONS.find(e => e.test(parseInt(id, 10), note, base, input, got));
    if (!ex) {
      F.fails++;
      const k = F.kinds[kind] || (F.kinds[kind] = [0, `${JSON.stringify(input)} -> ${got}, not ${want}`]);
      k[0]++;
      if (DUMP) (out.dump[id] || (out.dump[id] = [])).length < 50000 && out.dump[id].push([input, got, want, kind, base.country]);
      return;
    }
    const e = out.excepted[ex.name] || (out.excepted[ex.name] = [0, input]);
    e[0]++;
  }
  if (!ex && n % 3) return;
  const said = phone.dialNote(input);
  const u = unnamed(input, d, said);
  if (u) {
    out.silentCount++;
    if (out.silent.length < 12) out.silent.push(`${JSON.stringify(input)} ${u}`);
  }
  // The warning: for anything but one plain number, and for no plain number dialled whole.
  const plain = plainByHand(input) && !d.before && !d.unused;
  if (!!phone.dialWarning(input) === plain) {
    out.warnCount++;
    if (out.warnMissing.length < 12) out.warnMissing.push(`${JSON.stringify(input)} ${plain ? 'warns' : 'does not warn'}`);
  }
}

function runAll() {
  const noExt = BASES.filter(b => !b.want.includes(','));
  // 1, 2 and 4 on every base.
  for (const base of BASES) {
    const P = base.raw, D = base.want;
    const hasExt = D.includes(',');
    for (const [open, close] of AFTER) {
      for (const n of HAND) expect(1, P + open + n + close, D, base, n, open + n + close);
      // An extension phrase: sent, where the base has none of its own (a second extension after one
      // is not a way of writing a number).
      if (!hasExt) for (const n of EXTS) expect(1, P + open + n + close, D + ',2041', base, n, open + n + close);
    }
    if (!hasExt) for (const n of COMMA_EXTS) expect(1, P + n, D + ',2041', base, n, n);
    if (!hasExt) for (const n of [',2041 Sam', ', 2041 front desk', ' ext 2041 reception', ' x2041 (Sam)']) expect(2, P + n, D + ',2041', base, n, n);
    for (const n of [...HAND, '06-20', '(06-20)', '06-22', '07-23', '09-17', '(09-17)', '08-20']) expect(4, n + ' ' + P, D, base, n, n + ' ');
    for (const n of LEADS) for (const j of [' - ', ' \u2013 ', ' \u2014 ']) expect(4, n + j + P, D, base, n, n + j);
  }

  // 1h, 1c, 1r, 1k: sampled notes after the number.
  const after = (id, notes, count) => {
    const take = sampler(BASES);
    for (const nt of notes) {
      const { text, kind } = typeof nt === 'string' ? { text: nt, kind: nt } : nt;
      for (const [open, close] of AFTER) for (const base of take(count)) expect(id, base.raw + open + text + close, base.want, base, text, open + kind + close);
    }
  };
  after('1h', RANGES, 10);
  after('1c', COUNTS, 700);
  after('1r', ROUND, 700);
  after('1k', [...CHECK_HOURS, ...CHECK_NOTES], 250);

  // 2n: an extension after ',' or ';', then a note.
  const EXT_FORMS = [',2041', ', 2041', ';2041'];
  const EXT_THEN = [[' ', ''], [' (', ')'], [' \u00b7 ', '']];
  const extThen = (notes, count) => {
    const take = sampler(noExt);
    for (const nt of notes) {
      const { text, kind } = typeof nt === 'string' ? { text: nt, kind: nt } : nt;
      for (const e of EXT_FORMS) for (const [open, close] of EXT_THEN) for (const base of take(count)) {
        expect('2n', base.raw + e + open + text + close, base.want + ',2041', base, text, e + open + kind + close);
      }
    }
  };
  extThen(HAND, 60);
  extThen([...COUNTS, ...ROUND], 150);
  extThen([...CHECK_HOURS, ...CHECK_NOTES], 50);
  extThen(RANGES, 3);

  // 3 and 2s: second numbers. From the same country and four others, each a plain number with no
  // extension of its own; a North American number written with its 1; a helpline.
  const byCountry = new Map();
  for (const b of variantBases) {
    if (b.want.includes(',')) continue;
    if (!byCountry.has(b.country)) byCountry.set(b.country, []);
    byCountry.get(b.country).push(b);
  }
  const places = [...byCountry.keys()];
  const NA1 = ['1 800 273 8255', '1 (416) 555 0123', '1-416-555-0123', '1 416 555 0123', '1.800.273.8255'].map(raw => ({ raw, want: digitsOf(raw) }));
  const HELP = ['988', '116 123', '13 11 14', '0800 1111', '741741', '1737', '911', '999', '211', '85258'].map(raw => ({ raw, want: digitsOf(raw) }));
  // A number that stands on its own: with its trunk 0 and nine digits or more, with + or 00 and its
  // country code, or North American in full. After only a space or a dash, only such a number is
  // a second one: other groups after a number of no fixed length may be its own ('030 1234567 988').
  const alone = q => /^00?[1-9]\d{7,}$/.test(digitsOf(q.want)) || (q.raw.startsWith('+') && digitsOf(q.want).length >= 8)
    // North American in full, grouped as North American numbers are ('33.1234.5678' is not).
    || /^(?:\+?1[\s.\-]*)?\(?[2-9]\d\d\)?[\s.\-]*[2-9]\d\d[\s.\-]*\d{4}$/.test(q.raw);
  const SEPS = [' / ', ' or ', ' and ', ', ', ' | ', '\n', ' - ', ' \u2013 ', '; ', ' (', ' ', ' mobile ', ' or text ', ' / mobile ', ' or mobile ', ',',
    ' or call ', ' \u00b7 ', ' & ', ' ou ', ' oder ', ' o '];
  // After ',' or ';' (with a space or not), a number of fewer than seven digits is the dialer's own
  // way of writing an extension (',2041').
  const COMMA = /^[,;]\s?$/;
  const BARE = /^ (?:\p{Pd} )?$/u;
  // (Not a bracket straight before one: '988 ((02) 1234 5678)' is not how anyone writes two numbers.)
  const fits = (sep, q) => (!COMMA.test(sep) || digitsOf(q.want).length >= 7) && (!BARE.test(sep) || alone(q)) && !(sep.endsWith('(') && q.raw[0] === '(');
  BASES.forEach((base, k) => {
    const P = base.raw, D = base.want;
    const own = byCountry.get(base.country) || byCountry.get(places[k % places.length]);
    const others = [1, 2, 3, 4].map(j => places[(places.indexOf(base.country) + 1 + ((k + j * 7) % (places.length - 1)) + places.length) % places.length]);
    const qs = [own[(k * 7) % own.length], own[(k * 13 + 3) % own.length], ...others.map((c, j) => { const l = byCountry.get(c); return l[(k * 11 + j * 5) % l.length]; }),
      NA1[k % NA1.length], HELP[k % HELP.length]].filter(q => digitsOf(q.want) !== digitsOf(D));
    for (const q of qs) {
      for (const sep of SEPS) {
        if (!fits(sep, q)) continue;
        expect(3, P + sep + q.raw + (sep === ' (' ? ')' : ''), D, base, q.raw, sep);
      }
    }
    // 2s: after an extension.
    if (base.want.includes(',')) return;
    for (const e of [',2041', ', 2041', ';2041']) {
      for (const [j, close] of [[' (', ')'], [' \u00b7 ', ''], [' / ', ''], [' or ', ''], [', ', ''], ['\n', ''], [' ', '']]) {
        for (const q of [qs[0], qs[2 + (k % 4)], NA1[(k + 1) % NA1.length]]) {
          if (!q || !fits(j, q)) continue;
          expect('2s', P + e + j + q.raw + close, D + ',2041', base, q.raw, e + j + '…' + close);
        }
      }
    }
  });

  // 4h: sampled notes before the number.
  const before = (notes, count, joins = BEFORE) => {
    const take = sampler(BASES);
    for (const nt of notes) {
      const { text, kind } = typeof nt === 'string' ? { text: nt, kind: nt } : nt;
      for (const [open, close] of joins) for (const base of take(count)) expect('4h', open + text + close + base.raw, base.want, base, text, open + kind + close);
    }
  };
  before(RANGES, 8);
  before([...COUNTS, ...ROUND], 300);
  before(CHECK_HOURS, 150);
  before(HOURS, 300, BEFORE.slice(1));

  // 5: a '/' inside the number.
  const takeS = sampler(SLASH);
  for (const base of SLASH) expect(5, base.raw, base.want, base, '', 'alone');
  for (const n of HAND) for (const [open, close] of AFTER) for (const base of takeS(12)) expect(5, base.raw + open + n + close, base.want, base, n, open + '…' + close);
  for (const n of HAND) for (const base of takeS(12)) expect(5, n + ' ' + base.raw, base.want, base, n, '… before');
  for (const r of RANGES) for (const base of takeS(1)) expect(5, base.raw + ' ' + r.text, base.want, base, r.text, '… ' + r.kind);
  for (const base of SLASH) for (const q of [NA1[0], { raw: '0412 345 678', want: '0412345678' }]) {
    for (const sep of [' / ', ' or ', ', ', ' (']) expect(5, base.raw + sep + q.raw + (sep === ' (' ? ')' : ''), base.want, base, q.raw, sep + '2nd');
  }
}

function merge(all, part) {
  for (const [id, f] of Object.entries(part.families)) {
    const F = all.families[id] || (all.families[id] = { inputs: 0, fails: 0, kinds: {} });
    F.inputs += f.inputs;
    F.fails += f.fails;
    for (const [k, [c, ex]] of Object.entries(f.kinds)) {
      if (F.kinds[k]) F.kinds[k][0] += c;
      else F.kinds[k] = [c, ex];
    }
  }
  for (const [n, [c, ex]] of Object.entries(part.excepted)) {
    if (all.excepted[n]) all.excepted[n][0] += c;
    else all.excepted[n] = [c, ex];
  }
  all.warnCount += part.warnCount;
  all.warnMissing.push(...part.warnMissing);
  all.silentCount += part.silentCount;
  all.silent.push(...part.silent);
  all.inputs += part.inputs;
  for (const [id, l] of Object.entries(part.dump)) (all.dump[id] || (all.dump[id] = [])).push(...l);
}

function report(all) {
  const results = [];
  const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' \u2014 ' + detail : ''}`);
  const countries = new Set(VARIANTS.countries);
  const missing = [...countries, 'helplines'].filter(c => !variantBases.some(b => b.country === c));
  const shapes = sampler(BASES).classes;
  check(`the base numbers: ${corpusBases.length} plain corpus entries and ${variantBases.length} generated ones (every ${step}th), from all ${countries.size} countries and the helplines, in ${shapes} shapes; ${SLASH.length} with a '/' inside`,
    variantBases.length >= 3000 && missing.length === 0 && SLASH.length >= 80, missing.length ? `none from ${missing.join(', ')}` : '');
  // Each base dials what the corpus or the generator says it does (sos.cjs checks the same).
  const wrongBase = BASES.filter(b => dialOf(b.raw) !== b.want);
  check('each base number dials what its entry says', wrongBase.length === 0, wrongBase.slice(0, 10).map(b => `${JSON.stringify(b.raw)} -> ${dialOf(b.raw)}, not ${b.want}`).join('; '));
  for (const id of Object.keys(FAMILIES)) {
    const f = all.families[id] || { inputs: 0, fails: 0, kinds: {} };
    // Grouped by what was written with the base, so a family of failures reads as one: how many,
    // and one example.
    const kinds = Object.entries(f.kinds).sort((x, y) => y[1][0] - x[1][0]);
    check(`${FAMILIES[id]} (${f.inputs} inputs)`, f.fails === 0 && f.inputs > 0,
      f.fails ? `${f.fails} wrong, ${kinds.length} kinds: ${kinds.slice(0, 15).map(([k, [c, ex]]) => `${JSON.stringify(k)} ${c} (${ex})`).join('; ')}` : '');
  }
  check('Settings warns for each of these inputs that is more than one plain number, and for none that is (every third, and all excepted)', all.warnCount === 0,
    all.warnCount ? `${all.warnCount}: ${all.warnMissing.slice(0, 12).join('; ')}` : '');
  check(`digits not dialled are always named in Settings, over every third of the ${all.inputs} inputs and all that are excepted`, all.silentCount === 0,
    all.silentCount ? `${all.silentCount}: ${all.silent.slice(0, 12).join('; ')}` : '');
  const exceptedCount = Object.values(all.excepted).reduce((a, [c]) => a + c, 0);
  check(`the only inputs not dialled as their base are the ${EXCEPTIONS.length} listed kinds (${exceptedCount} inputs: ${Object.entries(all.excepted).map(([n, [c, ex]]) => `${n}: ${c}, e.g. ${JSON.stringify(ex)}`).join('; ') || 'none'})`, true);
  check(`${all.inputs} inputs over ${BASES.length} base numbers in ${((Date.now() - started) / 1000).toFixed(0)}s`, true);
  if (DUMP) fs.writeFileSync(DUMP, JSON.stringify({ fails: all.dump, excepted: all.excepted, warnMissing: all.warnMissing, silent: all.silent }, null, 1));
  console.log(results.join('\n'));
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
}

if (!isMainThread) {
  runAll();
  parentPort.postMessage(out);
} else {
  const count = Math.max(1, Math.min(+(process.env.DIAL_WORKERS || 0) || os.cpus().length, 8));
  if (count === 1) {
    runAll();
    report(out);
  } else {
    const all = { families: {}, excepted: {}, warnMissing: [], warnCount: 0, silent: [], silentCount: 0, inputs: 0, dump: {} };
    let left = count;
    for (let index = 0; index < count; index++) {
      const w = new Worker(__filename, { workerData: { index, count } });
      w.on('message', part => merge(all, part));
      w.on('error', e => { console.log(`FAIL  a worker stopped: ${e.stack || e}`); process.exit(1); });
      w.on('exit', () => { if (--left === 0) report(all); });
    }
  }
}
