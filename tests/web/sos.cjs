const { chromium } = require('playwright');
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
// SOS and the ways to it: the trusted contact dials the number that was meant, and Settings says
// what is left out (parseDial and dialNote, checked directly on every way of writing a number in
// dial-corpus.cjs: extensions however they are written, letters in any case, a helpline's name or
// hours after its number, any kind of dash or space, two numbers, an address before it, exit codes;
// on every generated way of writing a person's mobile and landline in each country it covers, with
// every kind of note after it or hours before it, and two numbers in one field (dial-variants.cjs);
// that no digit is ever left out without Settings saying so, over both; that Settings warns plainly
// whenever the field holds anything but one plain phone number, and never for one; and on 'Get help'
// (which just dials, with no warning) and in Settings for contacts saved as '211 (United Way)',
// '116 123 (24/7)', '1 800 273 Talk', 'Call or text 988, 24/7', '011 44 (0)20 7946 0958' and
// '13 Park Rd, 0412 345 678'), the warning under 'Will dial' inside its card at 320 and 360 wide at
// 100% and 200% text,
// every SOS step fits the screen at 200% text on a 320/360-wide phone (no sideways panning, the
// breathing circle and 988 on the first screen, 'Get help' a full-size target apart from 'Skip', each
// step's way on in full view above the one-line 988 footer, Next in one place from 5 to 1), the
// breathing step's words, 'Call 911' and 'Skip breathing' on the first screen at normal size, 'Chest
// pain, trouble breathing, or not safe? Call 911' (a 48px tel:911 link) in full view with 'Skip
// breathing' 8px under it and 988 on the first screen of thirteen phones from 320x568 to 412x915 (the
// 570-620px-high ones among them) at every text size from 100% to 200%, in the test browser's fonts
// and in Android's, with the breath's name clear above them, what the sigh is above them everywhere
// (the 320- and 340-wide phones 568-590px high at 180-200% among them), nothing under them moving
// from breath to breath, the ring at its largest clear of the heading's letters, and a line (3:1 on
// the page, in a dark colour scheme too) with a down arrow at its right end along their top where
// words cannot be read for them, and only there, the arrow on no word on any step, the breathing
// circle through the first two sighs (at rest until its room is settled, each inhale only growing
// it, the same sizes in both, its ring inside its room, clear of the heading and the breath's name
// and on none of the heading's letters; and a window resized puts it in its new room at once),
// 'Close SOS' in one place on every step, 'Get help'
// included, the count inside the
// breathing circle through a whole sigh at any text size, 988 pinned on 'Get
// help' too, the SOS pill is in the top-right corner of the tabs (clear of Home's Settings, 'SOS'
// inside it at any text size) and on Welcome, Settings, Check-in history and Voice & sounds, the tab
// labels keep apart at large text, opening SOS from those screens closes them cleanly, and
// opening it from an exercise pauses the exercise instead of letting it finish unseen. 'Sigh 1 of 3'
// is where it was before round 7 (that build, made from git) wherever the heading needs no room under
// its letters for the ring, and can be read wherever it could then. A quick second tap (real
// touchscreen taps, 80-500ms apart) on the SOS pill does not skip the breathing for 'Get help', nor
// one on 'Close SOS' close the exercise under it; 700ms apart, each does what it says; and 'Close
// SOS', 'Call 988' and 'Call 911' take the first tap at once.
// Screenshots go to the folder given as the first argument, or to the system's temp folder.
const OUT = process.argv[2] || require('os').tmpdir();
const URL = process.env.APP_URL || 'http://localhost:4173/';
const ROOT = path.join(__dirname, '..', '..');
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);

// ── parseDial, straight from src/lib/phone.ts
function loadPhone() {
  const { code } = esbuild.transformSync(fs.readFileSync(path.join(ROOT, 'src/lib/phone.ts'), 'utf8'), { loader: 'ts', format: 'cjs' });
  const m = { exports: {} };
  new Function('module', 'exports', code)(m, m.exports);
  return m.exports;
}
const phone = loadPhone();
// Every way of writing a number in tests/web/dial-corpus.cjs: what is dialled, and what Settings says.
const DIALS = require('./dial-corpus.cjs');
// The parts of Settings' note, as the corpus writes them.
const NOTE_PART = (code) => {
  const [k, v, w] = code.split('=');
  return {
    keys: 'Letters are dialled as the keys they are on.',
    past: 'The letters past the end of the number are not dialled.',
    incomplete: v ? `The number looks incomplete: "${v}" is not dialled as keys. Write it in digits.` : 'The number looks incomplete. Write it in digits.',
    ext: `The ${v} after it is not dialled. For an extension, write "ext ${v}".`,
    left: 'The digits after it are not dialled.',
    first: 'Only the first number is dialled.',
    before: 'The digits before it are not dialled.',
    start: `The "${v}" at the start is read as opening hours and is not dialled. If it is part of the number, write it with a space instead of the dash (${w}).`,
    trunk: 'The 0 after the country code is not dialled.',
    same: 'The digits after it are the same number.',
  }[k];
};
const noteText = code => code ? code.split('+').map(NOTE_PART).join(' ') : '';

const wrong = DIALS.filter(([raw, number, ext]) => { const d = phone.parseDial(raw); return d.number !== number || d.ext !== ext; })
  .map(([raw]) => `${JSON.stringify(raw)} -> ${JSON.stringify(phone.parseDial(raw))}`);
check(`parseDial reads ${DIALS.length} ways of writing a number`, wrong.length === 0, wrong.join('; '));
const wrongSaid = DIALS.filter(([raw, , , note]) => phone.dialNote(raw) !== noteText(note))
  .map(([raw, , , note]) => `${JSON.stringify(raw)} -> "${phone.dialNote(raw)}", not "${noteText(note)}"`);
check(`Settings says what is left out, for each of the ${DIALS.length}`, wrongSaid.length === 0, wrongSaid.join('; '));

// Every way of writing a mobile and a landline in each country the corpus covers (at home, from
// abroad after '+', 00, 011, 0011, 010 or 001, with the trunk 0 after the country code or not, in
// any grouping), and the corpus's helplines, each followed by every kind of note the corpus has, or
// with something before it (tests/web/dial-variants.cjs): what is dialled, and what Settings says. A rule written for one way
// of writing numbers is checked here against all the others.
const VARIANTS = require('./dial-variants.cjs');
{
  const bad = [], badSaid = [];
  for (const [raw, number, ext, note] of VARIANTS) {
    const d = phone.parseDial(raw);
    if (d.number !== number || d.ext !== ext) bad.push(`${JSON.stringify(raw)} -> ${d.number}${d.ext ? ',' + d.ext : ''}, not ${number}${ext ? ',' + ext : ''}`);
    else if (phone.dialNote(raw) !== noteText(note)) badSaid.push(`${JSON.stringify(raw)} -> "${phone.dialNote(raw)}", not "${noteText(note)}"`);
  }
  check(`parseDial dials every digit of ${VARIANTS.length} ways of writing a person's mobile or landline in ${VARIANTS.countries.length} countries, or a helpline, with a note after it or not`,
    bad.length === 0, bad.length ? `${bad.length} wrong: ${bad.slice(0, 20).join('; ')}` : '');
  check(`Settings says what is left out, for each of the ${VARIANTS.length}`, badSaid.length === 0, badSaid.length ? `${badSaid.length} wrong: ${badSaid.slice(0, 20).join('; ')}` : '');
}

// Nothing in the field is left out without a word: whenever the digits dialled (number, then
// extension) are not every digit in the field in order, Settings' note says what was left out:
// digits before the number, the trunk 0 after its country code, or digits after it. The digits of
// the field are matched in order to the digits dialled; a digit dialled that matches none must be a
// letter read as a key (and the note says letters are), and a digit of the field matching none must
// sit where the note says digits were left out. Over the corpus and every generated way. Digits left
// out after the number may come before its extension ('416 555 0199 24/7 ext 2041').
function unnamed(raw, d = phone.parseDial(raw), said = phone.dialNote(raw)) {
  const F = raw.normalize('NFKC').replace(/\D/g, '');
  const N = d.number.replace(/\D/g, '').length;
  const D = d.number.replace(/\D/g, '') + d.ext;
  const keys = /Letters are dialled as the keys/.test(said);
  const named = { before: /before it|at the start/.test(said), inside: /0 after the country code/.test(said), after: /after it|first number/.test(said) };
  // st: 0 before any digit is matched, 1 just after a match, 2 after a match with digits left out since.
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
  if (!can({ before: true, inside: true, after: true })) return `${JSON.stringify(raw)} dials ${D}, digits that are not in it`;
  return can(named) ? '' : `${JSON.stringify(raw)} dials ${d.number}${d.ext ? ',' + d.ext : ''} and says "${said}": digits left out are not named`;
}
{
  const silent = [...DIALS, ...VARIANTS].map(([raw]) => unnamed(raw)).filter(Boolean);
  check(`digits not dialled are always named in Settings, over ${DIALS.length + VARIANTS.length} ways of writing a number`, silent.length === 0, silent.length ? `${silent.length}: ${silent.slice(0, 20).join('; ')}` : '');
  // The check itself finds what it is for: a number dialled without its area code, or without the
  // digits after a comma, and said nothing about.
  const fake = (raw, number, said) => unnamed(raw, { ...phone.parseDial(raw), number, ext: '' }, said);
  const fakeExt = (raw, said) => unnamed(raw, { ...phone.parseDial(raw), number: '4165550199', ext: '2041' }, said);
  check('the check finds digits left out silently', !!fake('(06-20) 123-4567', '1234567', '') && !!fake('416-555-0199, 24/7', '4165550199', '')
    && !fake('416-555-0199, 24/7', '4165550199', 'The digits after it are not dialled.') && !!fake('+44 (0)20 7946 0958', '+442079460958', '')
    && !!fake('09-17 416-555-0199', '4165550199', '') && !!fakeExt('416 555 0199 24/7 ext 2041', '')
    && !fakeExt('416 555 0199 24/7 ext 2041', 'The digits after it are not dialled.') && !!fakeExt('416 555 0199 24/7 ext 2041 9', 'The digits before it are not dialled.'));
}

// Settings warns whenever the field holds anything but one plain phone number: an optional + (or
// the country code in brackets with its +, '(+44) 20 7946 0958'), digits, spaces, dashes, dots, one
// pair of brackets around one part of it, an optional (0) after the country code, and an optional
// extension after 'ext', 'x' (or 'poste'), ',' or ';'; and every digit of it dialled (the trunk 0
// after the country code aside). Spaces, dashes and dots at either end do not count. Letters,
// slashes, colons, hours, a name, a second number all count as more. Written here from that
// description, apart from phone.ts. With nothing to dial, Settings says so instead.
const WARNING = 'This has more than a phone number in it. Check that the number above is the one to call. Notes such as opening hours can go in the Name field.';
function plainByHand(raw, code) {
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
{
  const wrongWarn = DIALS.filter(([raw, , , code]) => (phone.dialWarning(raw) === WARNING) !== (phone.canDial(raw) && !plainByHand(raw, code)))
    .map(([raw, , , code]) => `${JSON.stringify(raw)} ${phone.dialWarning(raw) ? 'warns' : 'does not warn'}, but it is ${plainByHand(raw, code) ? '' : 'not '}one plain number`);
  check(`Settings warns for each of the ${DIALS.length} that is not one plain number, and for none that is (${DIALS.filter(([raw, , , c]) => plainByHand(raw, c)).length} plain)`,
    wrongWarn.length === 0, wrongWarn.join('; '));
  const plainCount = VARIANTS.filter(v => v[4]).length;
  const badWarn = VARIANTS.filter(([raw, , , code, plain]) => (phone.dialWarning(raw) === WARNING) === plain || plainByHand(raw, code) !== plain)
    .map(([raw, , , code, plain]) => `${JSON.stringify(raw)}: ${phone.dialWarning(raw) ? 'warns' : 'no warning'}, by hand ${plainByHand(raw, code) ? 'plain' : 'more'}, but it is ${plain ? 'plain' : 'more'}`);
  check(`Settings warns for every one of the ${VARIANTS.length} generated ways that is not one plain number, and for none of the ${plainCount} that are`,
    badWarn.length === 0, badWarn.length ? `${badWarn.length} wrong: ${badWarn.slice(0, 20).join('; ')}` : '');
  const plainOnes = ['+1 (416) 555-0199 ext. 2041', '416-555-0199 x12', '416.555.0199;2041', '416 555 0199, 2041', '+44 (0)20 7946 0958', '011 44 (0)20 7946 0958', '(06-20) 123 4567',
    '0412 345 678', '(02) 9876 5432', '+61 2 9876 5432', '\uff10\uff14\uff11\uff12 345 678', '416\u2013555\u20130199', ' 988 ', '911', '(+44) 20 7946 0958',
    '(+1) 416 555 0199', '01 23 45 67 89', '+998 71 123 12-12'];
  const moreOnes = ['Call or text 988, 24/7', '416-555-0199 (Mon-Fri 9-5)', '0412 345 678, 02 9876 5432', '0412 345 678 02 9876 5432', '089/1234567', 'Mum 0412 345 678',
    '1-800-FLOWERS', '416 555 0199 2041', '9:00 416 555 0199', '09-17 416-555-0199', '(9-5) 416 555 0199', '416 555 0199 24/7 ext 2041', '(416) (555) 0199', '416 555 0199 #2041',
    '13 Park Rd, 0412 345 678', '(08-20) 123 4567', '01-23 45 67 89', '(+44) 20 7946 0958 / 07700 900123'];
  const spot = [...plainOnes.filter(r => phone.dialWarning(r) !== ''), ...moreOnes.filter(r => phone.dialWarning(r) !== WARNING)];
  check('Settings warns for hours, a name, letters, a slash, a colon or a second number, and not for one number with its extension or (0)',
    spot.length === 0 && phone.dialWarning('Mum') === '' && phone.dialWarning('') === '', spot.join('; '));
  // A 0-led range first in the field is read as hours; Settings says how to write it if it is part of the number.
  const leading = [['01-23 45 67 89', '456789', '01-23', '01 23 45 67 89'], ['(0-22) 123 45 67', '1234567', '0-22', '0 22 123 45 67'], ['02-12 34 56', '3456', '02-12', '02 12 34 56']]
    .filter(([raw, number, range, spaced]) => phone.parseDial(raw).number !== number || phone.dialWarning(raw) !== WARNING
      || phone.dialNote(raw) !== `The "${range}" at the start is read as opening hours and is not dialled. If it is part of the number, write it with a space instead of the dash (${spaced}).`
      || phone.parseDial(spaced).number !== spaced.replace(/\D/g, '') || phone.dialNote(spaced) !== '' || phone.dialWarning(spaced) !== '')
    .map(([raw]) => `${JSON.stringify(raw)}: ${phone.parseDial(raw).number} "${phone.dialNote(raw)}"`);
  check("a range such as '01-23' first in the field: Settings names it as hours and says to write it with a space, and written that way it is one number with no note and no warning",
    leading.length === 0, leading.join('; '));
}
check('a number spelled with the same number in digits beside it shows those digits, not grouped as North American',
  phone.showDial('1800 Respect (1800 737 732)') === '1800737732' && phone.showDial('1800 Respect') === '18007377328' && phone.showDial('1 800 Suicide') === '1 800 784 2433' && phone.showDial('+14165550199') === '+1 416 555 0199',
  [phone.showDial('1800 Respect (1800 737 732)'), phone.showDial('1800 Respect'), phone.showDial('1 800 Suicide'), phone.showDial('+14165550199')].join(' | '));
check('with nothing to dial, Settings says which word stopped the number',
  phone.noDialNote('12 Health') === 'No number to dial yet: only "12" can be read, and "Health" is not dialled as keys. Write the number in digits.'
  && phone.noDialNote('Mum') === 'No number to dial yet: type it with its digits.' && phone.noDialNote('41') === 'No number to dial yet: type it with its digits.',
  [phone.noDialNote('12 Health'), phone.noDialNote('Mum'), phone.noDialNote('41')].join(' | '));
check('the link pauses before the extension', phone.telHref('+1 (416) 555-0199 ext. 2041') === 'tel:+14165550199,2041', phone.telHref('+1 (416) 555-0199 ext. 2041'));
check('a field with no digits is not offered as a call', !phone.canDial('Mum') && phone.canDial('911'));
check('Settings shows the number grouped, with the extension', phone.showDial('+1 (416) 555-0199 ext. 2041') === '+1 416 555 0199, then extension 2041', phone.showDial('+1 (416) 555-0199 ext. 2041'));
{
  const notes = {
    letters: phone.dialNote('1-800-FLOWERS'),
    second: phone.dialNote('0412 345 678, 02 9876 5432'),
    left: phone.dialNote('416 555 0199 (2041)'),
    plain: phone.dialNote('+1 (416) 555-0199 ext. 2041'),
  };
  check('Settings says when letters are dialled as keys, when only the first number is dialled, and when digits are left out',
    /keys/.test(notes.letters) && /first number/.test(notes.second) && /2041.*not dialled.*ext 2041/.test(notes.left) && notes.plain === '' && phone.showDial('1-800-FLOWERS') === '1 800 356 9377',
    JSON.stringify(notes));
  // 'ext' is suggested only for one plain group of digits after the number, alone, in brackets or
  // after a slash; digits in a note (hours, times, a flat) get a plain note.
  const tip = ['416 555 0199 (2041)', '416 555 0199 / 2041', '416 555 0199/2041'];
  const plainNote = ['416-555-0199 (Mon-Fri 9-5)', '0412 345 678 (24/7)', '416-555-0199 after 6pm', '416 555 0199 Apt 4',
    '416-555-0199 (24/7)', '416-555-0199 (9-5)', '416-555-0199 (24-7)', '416-555-0199 (9 - 5)', '1-800-FLOWERS 24/7',
    // hours without brackets, and after a short helpline number
    '0412 345 678 24/7', '416-555-0199 24/7', '07700 900123 24/7', '416-555-0199 9/5', '416-555-0199 24-7', '0412 345 678 24 hrs',
    '416-555-0199 24hrs', '988 (24/7)', '988 24/7', '988 24hrs', '116 123 (24/7)', '13 11 14 (24/7)', '1737 (24/7)', '211 (24 hrs)'];
  const wrongNote = [
    ...tip.filter(r => !/^The 2041 after it is not dialled\. For an extension, write "ext 2041"\.$/.test(phone.dialNote(r))),
    ...plainNote.filter(r => /ext/.test(phone.dialNote(r)) || !/The digits after it are not dialled\.$/.test(phone.dialNote(r))),
    ...(phone.dialNote('416 555 0199 (ext 2041)') === '' ? [] : ['416 555 0199 (ext 2041)']),
  ].map(r => `${r} -> ${phone.dialNote(r)}`);
  check(`Settings suggests 'ext' only for a plain group of digits after the number, not for hours, times or a flat (${tip.length + plainNote.length + 1} ways)`, wrongNote.length === 0, wrongNote.join('; '));
}

// ── the app
const CONTACT = { contactName: 'Sam', contactPhone: '+1 (416) 555-0199 ext. 2041' };

async function open(browser, w, h, errors, { settings = { onboarded: true, ...CONTACT }, fast = 1 } = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
  page.on('pageerror', e => errors.push(e.message));
  // fast: the exercises' one-second clocks run that many times faster.
  await page.addInitScript(fast => {
    if (fast === 1) return;
    const SI = window.setInterval.bind(window);
    window.setInterval = (fn, ms, ...args) => SI(fn, ms === 1000 ? 1000 / fast : ms, ...args);
  }, fast);
  await page.addInitScript(settings => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.clear();
      localStorage.setItem('ac-settings', JSON.stringify(settings));
      sessionStorage.setItem('seeded', '1');
    }
    window.speechSynthesis.speak = () => {};
    window.speechSynthesis.cancel = () => {};
    // The SOS button's one form: a pill at least 48px tall, 10px from the top and 16px from the right.
    window.isPill = b => {
      const r = b.getBoundingClientRect();
      return r.height >= 48 && Math.round(r.top) === 10 && Math.round(innerWidth - r.right) === 16 && parseFloat(getComputedStyle(b).borderTopLeftRadius) >= r.height / 2;
    };
    // Android's text size: every font size and fixed line height multiplied, once. Call again after
    // the screen changes: it starts from each element's own size each time.
    const orig = new WeakMap();
    window.__zoom = k => {
      const els = [...document.querySelectorAll('body, body *')].filter(e => !(e instanceof SVGElement));
      for (const e of els) {
        if (!orig.has(e)) orig.set(e, [e.style.fontSize, e.style.lineHeight]);
        const [fs, lh] = orig.get(e);
        e.style.fontSize = fs;
        e.style.lineHeight = lh;
      }
      const natural = els.map(e => { const s = getComputedStyle(e); return [parseFloat(s.fontSize), s.lineHeight]; });
      els.forEach((e, i) => {
        const [fs, lh] = natural[i];
        e.style.fontSize = `${fs * k}px`;
        if (/px$/.test(lh)) e.style.lineHeight = `${parseFloat(lh) * k}px`;
      });
    };
  }, settings);
  await page.goto(URL);
  await page.locator('.nav').waitFor();
  return page;
}

const zoom = async (page, k) => { if (k !== 1) { await page.evaluate(k => window.__zoom(k), k); await page.waitForTimeout(150); } };
// The top 'Get help' takes no tap for 600ms after SOS opens (where the SOS pill was, a quick second
// tap on it is not meant for 'Get help': see the double taps below), so a tap meant for it comes after.
const HELP_READY = 650;

// Letters as drawn, and the 'more below' arrow, in the page.
// __glyphs(root): each letter of the words shown under root (not those kept unseen for room),
// its ink (from the font's own outline sizes, on its line as laid out), and its baseline.
// __into(g, x, y, r): how far a circle reaches into a letter's ink (above 0: over it).
// __vee(bar): the arrow, the bar's ::after (a square's right and bottom borders, turned 45deg),
// and __onVee(g, vee) whether a letter's ink is on it.
const GLYPHS = () => {
  const ctx = document.createElement('canvas').getContext('2d');
  window.__glyphs = root => {
    const out = [];
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t; (t = tw.nextNode());) {
      if (!t.textContent.trim()) continue;
      const cs = getComputedStyle(t.parentElement);
      if (cs.visibility !== 'visible') continue;
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      for (let i = 0; i < t.textContent.length; i++) {
        const ch = t.textContent[i];
        if (/\s/.test(ch)) continue;
        const r = document.createRange();
        r.setStart(t, i);
        r.setEnd(t, i + 1);
        const m = ctx.measureText(ch);
        for (const l of r.getClientRects()) {
          const base = l.bottom - m.fontBoundingBoxDescent;
          out.push({ ch, el: t.parentElement, base, l: l.left - m.actualBoundingBoxLeft, r: l.left + m.actualBoundingBoxRight, t: base - m.actualBoundingBoxAscent, b: base + m.actualBoundingBoxDescent });
        }
      }
    }
    return out;
  };
  window.__into = (g, x, y, r) => r - Math.hypot(Math.max(g.l, Math.min(x, g.r)) - x, Math.max(g.t, Math.min(y, g.b)) - y);
  window.__vee = bar => {
    const a = getComputedStyle(bar, '::after');
    if (a.content === 'none' || a.display === 'none' || !(parseFloat(a.borderBottomWidth) > 0)) return null;
    const b = bar.getBoundingClientRect();
    const w = parseFloat(a.width), h = parseFloat(a.height), th = parseFloat(a.borderBottomWidth);
    const cx = b.left + parseFloat(a.left) + w / 2, cy = b.top + parseFloat(a.top) + h / 2;
    const m = a.transform.match(/matrix\(([^)]+)\)/);
    const [A, B, Cc, D] = m ? m[1].split(',').map(Number) : [1, 0, 0, 1];
    const det = A * D - B * Cc;
    // A point on it: in the square (turned back), within the borders' width of its right or bottom edge.
    const on = (x, y) => {
      const dx = x - cx, dy = y - cy;
      const u = (D * dx - Cc * dy) / det, v = (-B * dx + A * dy) / det;
      return Math.abs(u) <= w / 2 && Math.abs(v) <= h / 2 && (u >= w / 2 - th || v >= h / 2 - th);
    };
    return { cx, cy, reach: Math.hypot(w, h) / 2, on };
  };
  window.__onVee = (g, vee) => {
    if (g.r < vee.cx - vee.reach || g.l > vee.cx + vee.reach || g.b < vee.cy - vee.reach || g.t > vee.cy + vee.reach) return false;
    for (let x = g.l; x <= g.r + 0.01; x += 0.5) for (let y = g.t; y <= g.b + 0.01; y += 0.5) if (vee.on(x, y)) return true;
    return false;
  };
};
// What a person sees of the SOS step on its first screen.
const sosStep = page => page.evaluate(() => {
  const q = s => document.querySelector(s);
  const box = s => { const e = q(s); return e ? e.getBoundingClientRect() : null; };
  const scroll = q('.sos-overlay .exercise-scroll');
  const footer = box('.sos-footer');
  const help = box('.sos-help-btn');
  const ring = box('.sos-overlay .breathing-ring-wrap');
  const label = box('.sos-overlay .breathing-phase-label');
  const visibleTop = footer ? footer.top : innerHeight;
  const call = q('.sos-footer-btn');
  const label988 = q('.sos-footer-btn > span');
  const sc = scroll.getBoundingClientRect();
  const inView = r => r.height > 0 && r.top >= sc.top - 0.5 && r.bottom <= sc.bottom + 0.5;
  // The step's way on (Next, Continue, Done, 'Skip breathing'), and any of its buttons that the bottom
  // of the scrolling area (the 988 footer) cuts across.
  const way = q('.sos-main-bar .btn');
  const cut = [...scroll.querySelectorAll('button, a')].filter(b => {
    const r = b.getBoundingClientRect();
    return r.height > 0 && r.top < sc.bottom - 0.5 && r.bottom > sc.bottom + 0.5;
  }).map(b => b.textContent.trim());
  return {
    way: way && { text: way.textContent, inView: inView(way.getBoundingClientRect()), top: Math.round(way.getBoundingClientRect().top) },
    cut,
    options: [...scroll.querySelectorAll('.option-btn')].map(o => inView(o.getBoundingClientRect())),
    footerOneLine: !!label988 && label988.getBoundingClientRect().height < 1.5 * parseFloat(getComputedStyle(label988).lineHeight),
    pans: scroll.scrollWidth - scroll.clientWidth,
    pageWider: document.documentElement.scrollWidth - innerWidth,
    footerOnScreen: !!footer && footer.top >= 0 && footer.bottom <= innerHeight + 0.5,
    callFits: !!call && call.scrollWidth <= call.clientWidth + 1 && call.getBoundingClientRect().left >= 0 && call.getBoundingClientRect().right <= innerWidth,
    callText: call ? call.textContent : '',
    help: help && { w: Math.round(help.width), h: Math.round(help.height), inside: help.left >= 0 && help.right <= innerWidth },
    skipInTopBar: !!q('.exercise-top-bar .sos-skip'),
    circleOnFirstScreen: ring ? ring.top >= 0 && ring.top + ring.height * 0.75 <= visibleTop : null,
    labelOnFirstScreen: label ? label.bottom <= visibleTop : null,
  };
});

(async () => {
  const browser = await chromium.launch();
  const errors = [];

  // ── Every SOS step at 200%, on a 360- and a 320-wide phone, and at 130% on a 360-wide one
  for (const [w, k] of [[360, 2], [320, 2], [360, 1.3]]) {
    const pc = `${w} wide, ${k * 100}%`;
    const page = await open(browser, w, 640, errors);
    await zoom(page, k);
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    await page.waitForTimeout(400); // the overlay slides in
    await zoom(page, k);
    let m = await sosStep(page);
    const steps = []; // a step whose way on is not in full view, whose buttons the footer cuts, or whose footer wraps
    const look = (name, m) => {
      if (m.way && !m.way.inView) steps.push(`${name}: '${m.way.text}' not in full view`);
      if (m.cut.length) steps.push(`${name}: cut by the footer: ${m.cut.join(', ')}`);
      if (!m.footerOneLine) steps.push(`${name}: the 988 footer takes more than one line`);
    };
    look('breathe', m);
    if (k === 2) {
      await page.screenshot({ path: `${OUT}/s01-sos-breathe-${w}-200.png` });
      check(`${pc}: the breathing step does not pan sideways`, m.pans <= 0 && m.pageWider <= 0, JSON.stringify(m));
      check(`${pc}: the breathing circle and its instruction are on the first screen`, m.circleOnFirstScreen && m.labelOnFirstScreen, JSON.stringify(m));
      check(`${pc}: 'Call 988' is on screen and its whole label fits its button`, m.footerOnScreen && m.callFits && /Call 988/.test(m.callText), JSON.stringify(m));
      check(`${pc}: 'Get help' is at least 48x48, on screen, with 'Skip' away from it`, m.help && m.help.w >= 48 && m.help.h >= 48 && m.help.inside && !m.skipInTopBar, JSON.stringify(m.help));
    }
    await page.getByRole('button', { name: 'Skip breathing' }).click();
    const panned = [];
    const nextAt = [];
    for (const n of [5, 4, 3, 2, 1]) {
      // At large text the big number makes way (each prompt says it): it is in the page, seen or not.
      await page.locator('.sos-step-num', { hasText: String(n) }).waitFor({ state: 'attached' });
      await zoom(page, k);
      m = await sosStep(page);
      look(`grounding ${n}`, m);
      nextAt.push(m.way && m.way.top);
      if (m.pans > 0 || m.pageWider > 0 || !m.footerOnScreen || !m.callFits) panned.push(`${n}: ${JSON.stringify(m)}`);
      if (n === 5 && k === 2) await page.screenshot({ path: `${OUT}/s02-sos-ground-${w}-200.png` });
      const atTop = await page.evaluate(() => document.querySelector('.sos-overlay .exercise-scroll').scrollTop);
      if (atTop > 0) panned.push(`${n} opened scrolled down by ${atTop}`);
      if (n > 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
    }
    check(`${pc}: Next stays in one place from grounding 5 to 1`, nextAt.every(y => y !== null && y === nextAt[0]), JSON.stringify(nextAt));
    await page.getByRole('button', { name: 'Skip grounding' }).click();
    await page.getByText('Make room for it').waitFor();
    await zoom(page, k);
    m = await sosStep(page);
    look('accept', m);
    if (k === 2) await page.screenshot({ path: `${OUT}/s03-sos-accept-${w}-200.png` });
    if (m.pans > 0 || !m.footerOnScreen) panned.push(`accept: ${JSON.stringify(m)}`);
    if (k === 2) check(`${pc}: grounding and 'Make room' fit the screen, with 988 in reach`, panned.length === 0, panned.join('; '));
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByText('How are you now?').waitFor();
    await zoom(page, k);
    m = await sosStep(page);
    look('how are you now', m);
    check(`${pc}: all three answers to 'How are you now?' are in full view above the 988 footer`, m.options.length === 3 && m.options.every(Boolean), JSON.stringify(m.options));
    await page.locator('.option-btn', { hasText: 'A little calmer' }).click();
    await page.getByText('You rode the wave.').waitFor();
    await page.waitForTimeout(300);
    await zoom(page, k);
    m = await sosStep(page);
    look('calmer', m);
    check(`${pc}: on every step the way on (Skip breathing, Next, Continue, Done) is in full view, nothing is cut by the one-line 988 footer`, steps.length === 0, steps.join('; '));
    if (w === 360 && k === 2) {
      const counted = await page.evaluate(() => (localStorage.getItem('ac-history') || '').includes('"sos"'));
      check('reaching "You rode the wave" counts it, before Done', counted);
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      const once = await page.evaluate(() => (localStorage.getItem('ac-history') || '').split('"sos"').length - 1);
      check('Done closes SOS without counting it twice', once === 1 && await page.locator('.sos-overlay').count() === 0, String(once));
    }
    await page.close();
  }

  // ── At normal text size: the breathing step's words (what the sigh is first), 'Call 911' and
  // 'Skip breathing' 8px under it on the first screen, staying put from one breath to the next
  for (const w of [360, 320]) {
    const page = await open(browser, w, 640, errors);
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    await page.waitForTimeout(400);
    const at = () => page.evaluate(() => {
      const box = s => document.querySelector(s).getBoundingClientRect();
      const skip = [...document.querySelectorAll('.sos-overlay button')].find(b => b.textContent.trim() === 'Skip breathing').getBoundingClientRect();
      const call = document.querySelector('.sos-overlay a[href="tel:911"]');
      return {
        footer: Math.round(box('.sos-footer').top), words: document.querySelector('.sos-overlay .breathing-phase-detail').textContent,
        wordsEnd: Math.round(box('.sos-overlay .breathing-phase-detail').bottom), skip: [Math.round(skip.top), Math.round(skip.bottom)],
        call: call && [Math.round(call.getBoundingClientRect().top), Math.round(call.getBoundingClientRect().bottom)],
        label: document.querySelector('.sos-overlay .breathing-phase-label').textContent,
      };
    });
    const first = await at();
    if (w === 360) await page.screenshot({ path: `${OUT}/s00-sos-breathe-360-100.png` });
    check(`${w} wide, 100%: 'Two breaths in, one long breath out…', 'Call 911' and 'Skip breathing' (8px under it) are on the first screen, above 988`,
      /^Two breaths in, one long breath out\. .*with the circle\.$/.test(first.words) && first.wordsEnd <= first.call[0] && first.call[1] + 8 <= first.skip[0] && first.skip[1] <= first.footer, JSON.stringify(first));
    await page.getByText('Top-up inhale').waitFor({ timeout: 6000 });
    const later = await at();
    check(`${w} wide, 100%: the words, 'Call 911' and 'Skip breathing' stay in place from one breath to the next`,
      later.skip[0] === first.skip[0] && later.call[0] === first.call[0] && later.words === first.words, `${JSON.stringify(first)} then ${JSON.stringify(later)}`);
    await page.close();
  }

  // ── The first SOS screen at every text size from 100% to 200%, the phone's own way (every font size
  // and px line height multiplied as the style sheet loads, tests/layout/capture.cjs), on thirteen
  // phones from 320x568 and 360x560 to 412x915, the 570-620px-high ones among them:
  // - when to call 911 instead, by name (chest pain, trouble breathing, not safe), as a tel:911 link
  //   at least 48px tall, in full view and not covered, with 'Skip breathing' at least 8px under it
  //   and 'Call 988' pinned below;
  // - the breath's name clear of 911, 'Skip breathing' and their fade: 'First inhale', and
  //   'Top-up inhale' too when it comes, with nothing under it moving;
  // - what the sigh is ('Two breaths in, one long breath out.') in full view above their fade
  //   everywhere, the shortest phones (320x568, 360x560) at 200% included;
  // - the circle's full room (168px) at 100% text, and never less than 100px; at its largest, its
  //   ring clear of the heading's letters (their ink, the tails of 'g' and 'p' included);
  // - the heading on one line where it is set smallest (.sos-tightest);
  // - a line along the top of the bar, a real colour (3:1 on the page) with a down arrow at its right
  //   end, wherever words cannot be read for the bar (a line of them under it, or more than half way
  //   down its fade), neither where every line can be read (a box's padding or the tail of a 'g'
  //   under it is not something to read), kept up to date as it scrolls: gone at the end, back at the
  //   top; the arrow on no word's ink; the same contrast in a dark colour scheme.
  // All of it in the test browser's fonts, and in Android's (Roboto and Noto Serif, whose serif is
  // wider: tests/web/android-fonts.cjs), on the 320- and 340-wide phones 568-590px high at 180-200%
  // among them.
  // Then a 360x640 phone at 200% made 412x915 and back (a window resized): the circle's room and the
  // line follow, the circle at its size in the new room at once.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    // With the 570-620px-high phones that 200% text users often have (a 1080p phone at its largest
    // display size, with 3-button navigation).
    const PHONES = [[320, 568], [320, 600], [320, 610], [320, 620], [320, 640], [340, 600], [360, 560], [360, 570], [360, 580], [360, 600], [360, 640], [393, 851], [412, 915]];
    const TEXT = [1, 1.15, 1.3, 1.5, 1.75, 2];
    const RUNS = [];
    for (const [w, h] of PHONES) for (const k of TEXT) RUNS.push([w, h, k, 'test']);
    // In Android's fonts: the same phones at 100%, 130%, 175% and 200%, and the 320- and 340-wide
    // phones 568-590px high at 180-200%, where its serif heading takes more room; those phones at
    // 185-200% in the test browser's fonts too.
    for (const [w, h] of [...PHONES, [360, 800], [393, 640]]) for (const k of [1, 1.3, 1.75, 2]) RUNS.push([w, h, k, 'android']);
    for (const w of [320, 340]) for (const h of [568, 570, 580, 590]) {
      for (const k of [1.8, 1.85, 1.9, 2]) if (!RUNS.some(r => r[0] === w && r[1] === h && r[2] === k && r[3] === 'android')) RUNS.push([w, h, k, 'android']);
      for (const k of [1.85, 1.9, 2]) if (!RUNS.some(r => r[0] === w && r[1] === h && r[2] === k && r[3] === 'test')) RUNS.push([w, h, k, 'test']);
    }
    for (const k of [1.8, 1.85, 1.9]) RUNS.push([360, 560, k, 'android']);
    // Where a box of the breathing's words reaches a little under the bar but every line of them can
    // be read (no 'more below' line there: 320x915 and 340x915 at 200%), and where the last line
    // stands two thirds of the way down the fade (a line: 360x800 at 180%).
    RUNS.push([320, 915, 2, 'android'], [340, 915, 2, 'android'], [360, 800, 1.8, 'android']);
    const firstScreen = page => page.evaluate(() => {
      const q = s => document.querySelector(s);
      const scroll = q('.sos-overlay .exercise-scroll');
      const sc = scroll.getBoundingClientRect();
      const footer = q('.sos-footer').getBoundingClientRect();
      const call = q('.sos-overlay a[href="tel:911"]');
      const skip = [...document.querySelectorAll('.sos-overlay button')].find(b => b.textContent.trim() === 'Skip breathing');
      const bar = call && call.closest('.sos-main-bar');
      const fade = bar && getComputedStyle(bar, '::before');
      const r = call ? call.getBoundingClientRect() : null;
      const k = skip.getBoundingClientRect();
      const inView = b => b.height > 0 && b.top >= sc.top - 0.5 && b.bottom <= sc.bottom + 0.5 && b.left >= -0.5 && b.right <= innerWidth + 0.5;
      // Not covered: what a tap at the middle of each of its lines (and of 'Call 911') reaches.
      const hits = el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return [...range.getClientRects()].map(l => document.elementFromPoint((l.left + l.right) / 2, (l.top + l.bottom) / 2)).every(e => e && el.contains(e) || e === el.closest('a, button'));
      };
      // The breath's name as drawn: the bottom of its words' ink (not the room kept for the longest
      // name, nor the font's descent under letters that have none), word by word.
      const label = q('.sos-overlay .breathing-phase-label');
      const ls = getComputedStyle(label);
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = `${ls.fontWeight} ${ls.fontSize} ${ls.fontFamily}`;
      const node = label.firstChild;
      let inkBottom = -Infinity;
      for (const m of node.textContent.matchAll(/\S+/g)) {
        const wr = document.createRange();
        wr.setStart(node, m.index);
        wr.setEnd(node, m.index + m[0].length);
        const t = ctx.measureText(m[0]);
        for (const l of wr.getClientRects()) inkBottom = Math.max(inkBottom, l.bottom - t.fontBoundingBoxDescent + t.actualBoundingBoxDescent);
      }
      const fadeH = fade ? parseFloat(fade.height) : 0;
      const top = bar ? bar.getBoundingClientRect().top : sc.bottom;
      // What the sigh is: its words, as laid out.
      const howto = q('.sos-overlay .sos-howto');
      const hr = document.createRange();
      if (howto) hr.selectNodeContents(howto);
      const hb = howto && hr.getBoundingClientRect();
      // What is under the bar: the breathing's words (their lines, not the space under them), or its
      // boxes at all.
      const scene = q('.sos-overlay .breathing-scene');
      const texts = document.createTreeWalker(scene, NodeFilter.SHOW_TEXT);
      let wordsEnd = -Infinity;
      for (let t; (t = texts.nextNode());) {
        if (!t.textContent.trim() || getComputedStyle(t.parentElement).visibility !== 'visible') continue;
        const tr = document.createRange();
        tr.selectNodeContents(t);
        for (const l of tr.getClientRects()) wordsEnd = Math.max(wordsEnd, l.bottom);
      }
      // The heading's letters (their ink) and the ring at its largest (as big as the circle's room,
      // in its middle): how far the ring reaches into the nearest letter (above 0: over it).
      const heading = q('.sos-overlay .sos-breathe-heading');
      const hrange = document.createRange();
      hrange.selectNodeContents(heading);
      const wrap = q('.sos-overlay .breathing-ring-wrap').getBoundingClientRect();
      const ringOver = Math.max(...window.__glyphs(heading).map(g => window.__into(g, wrap.left + wrap.width / 2, wrap.top + wrap.height / 2, wrap.height / 2)));
      // Words that cannot be read for the bar: a line before it whose letters stand (by their
      // baseline) under it or more than half way down its fade.
      const lines = window.__glyphs(scroll).filter(g => !bar || !bar.contains(g.el));
      const base = Math.max(-Infinity, ...lines.filter(g => !bar || g.el.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).map(g => g.base - (top - fadeH / 2)));
      // The arrow (the bar's ::after) and the letters it is drawn on, the bar's own included.
      const vee = bar && window.__vee(bar);
      const onWords = vee ? window.__glyphs(scroll).filter(g => window.__onVee(g, vee)).map(g => g.ch).join('') : '';
      const R = n => Math.round(n);
      return {
        tight: (scroll.className.match(/sos-tight\w*/g) || []).length,
        heading: { lines: hrange.getClientRects().length, ringOver: Math.round(ringOver * 10) / 10 },
        base: Math.round(base * 10) / 10, onWords, arrow: !!vee,
        text: call ? call.textContent.replace(/\s+/g, ' ').trim() : null,
        call: r && { top: R(r.top), bottom: R(r.bottom), h: R(r.height), inView: inView(r), hit: hits(call) && hits(call.querySelector('.sos-911-call') || call) },
        skip: { top: R(k.top), bottom: R(k.bottom), h: R(k.height), inView: inView(k), hit: hits(skip) },
        gap: Math.round((k.top - r.bottom) * 10) / 10,
        footer: { top: R(footer.top), bottom: R(footer.bottom), onScreen: footer.top >= sc.bottom - 0.5 && footer.bottom <= innerHeight + 0.5, call988: /Call 988/.test(q('.sos-footer').textContent) },
        bar: R(top), fade: fade && /gradient/.test(fade.backgroundImage) ? fadeH : 0,
        // Its ink above the bar, and above the fade too.
        name: { text: label.textContent, ink: R(inkBottom), aboveBar: inkBottom <= top + 0.5, clear: inkBottom <= top - fadeH + 0.5 },
        howto: howto && { text: howto.textContent, bottom: R(hb.bottom), clear: hb.bottom <= top - fadeH + 0.5 },
        room: R(q('.sos-overlay .breathing-ring-wrap').getBoundingClientRect().height),
        guideTop: R(q('.sos-overlay .breathing-phase-detail').getBoundingClientRect().top),
        wordsUnder: wordsEnd > top + 0.5,
        nothingUnder: scene.getBoundingClientRect().bottom <= top + 0.5,
        line: !!bar && /inset/.test(getComputedStyle(bar).boxShadow) && !/rgba\(0, 0, 0, 0\)/.test(getComputedStyle(bar).boxShadow),
        // The line's and the down arrow's contrast with the bar they are drawn on (0 where not drawn).
        lineContrast: bar && /inset/.test(getComputedStyle(bar).boxShadow) ? window.__contrast(getComputedStyle(bar).boxShadow, bar) : 0,
        arrowContrast: bar && getComputedStyle(bar, '::after').content !== 'none' && parseFloat(getComputedStyle(bar, '::after').borderBottomWidth) >= 2
          ? window.__contrast(getComputedStyle(bar, '::after').borderBottomColor, bar) : 0,
        runsOn: scroll.scrollHeight > scroll.clientHeight,
      };
    });
    // A colour's contrast with the page colour of an element (its own, or what is behind it), each
    // made solid over what is behind it first.
    const CONTRAST = () => {
      const rgba = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return [r, g, b, a]; };
      const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3])).concat(1);
      const behind = el => {
        const layers = [];
        for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } }
        return layers.reverse().reduce((acc, c) => over(c, acc), [255, 255, 255, 1]);
      };
      const lum = c => c.slice(0, 3).map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      window.__contrast = (color, el) => {
        const bg = behind(el), c = rgba(color);
        if (!c) return 0;
        const [a, b] = [lum(over(c, bg)), lum(bg)].sort((x, y) => y - x);
        return Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100;
      };
    };
    // The line along the bar's top, at the end of the scroll and back at its top.
    const lineAt = (page, where) => page.evaluate(async where => {
      const scroll = document.querySelector('.sos-overlay .exercise-scroll');
      scroll.scrollTop = where === 'end' ? scroll.scrollHeight : 0;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise(r => setTimeout(r, 50));
      const bar = document.querySelector('.sos-skip-bar');
      return /inset/.test(getComputedStyle(bar).boxShadow);
    }, where);
    const one = async ([w, h, k, fonts]) => {
      const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
        window.speechSynthesis.speak = () => {};
        window.speechSynthesis.cancel = () => {};
      });
      await page.addInitScript(C.textZoomInit, k);
      if (fonts === 'android') await page.addInitScript(AF.init, AF.css);
      await page.addInitScript(CONTRAST);
      await page.addInitScript(GLYPHS);
      await page.goto(URL);
      await page.locator('.nav').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.locator('.sos-fab').click();
      await page.getByText('This feeling will pass.').waitFor();
      await page.waitForTimeout(400); // the overlay slides in
      const first = await firstScreen(page);
      const tag = `${w}x${h}-${Math.round(k * 100)}${fonts === 'android' ? '-android' : ''}`;
      await page.screenshot({ path: `${OUT}/s07-sos-911-${tag}.png` });
      await page.getByText('Top-up inhale', { exact: true }).waitFor({ timeout: 8000 });
      const later = await firstScreen(page);
      if (k === 2) await page.screenshot({ path: `${OUT}/s07-sos-911-${tag}-topup.png` });
      const scrolled = first.line ? { end: await lineAt(page, 'end'), top: await lineAt(page, 'top') } : null;
      await page.close();
      return { w, h, k, fonts, first, later, scrolled };
    };
    const runs = [];
    for (let i = 0; i < RUNS.length; i += 14) runs.push(...await Promise.all(RUNS.slice(i, i + 14).map(one)));
    const unseen = [], lines = [], ring = [];
    for (const { w, h, k, fonts, first: m, later, scrolled } of runs) {
      const pc = `${w}x${h}, ${Math.round(k * 100)}%${fonts === 'android' ? ", Android's fonts" : ''}`;
      check(`${pc}: 'Chest pain, trouble breathing, or not safe? Call 911' (tel:911, at least 48px tall) is in full view on the first SOS screen, not covered, with 'Skip breathing' at least 8px under it and 'Call 988' pinned below`,
        m.text === 'Chest pain, trouble breathing, or not safe? Call 911' && m.call && m.call.inView && m.call.hit && m.call.h >= 48 &&
        m.skip.inView && m.skip.hit && m.skip.h >= 48 && m.gap >= 8 && m.footer.onScreen && m.footer.call988, JSON.stringify(m));
      check(`${pc}: 'First inhale' is clear above 911 and 'Skip breathing' (and their fade), and the circle has ${k === 1 ? 'its full room (168px)' : 'at least 100px of room'}`,
        m.name.text === 'First inhale' && m.name.clear && m.fade >= 8 && (k === 1 ? m.room === 168 : m.room >= 100), JSON.stringify({ name: m.name, bar: m.bar, fade: m.fade, room: m.room }));
      check(`${pc}: when 'Top-up inhale' comes, it is clear above 911 and 'Skip breathing' (and their fade), and nothing under it moves`,
        later.name.text === 'Top-up inhale' && later.name.clear && later.guideTop === m.guideTop && later.call.top === m.call.top && later.skip.top === m.skip.top && later.room === m.room,
        JSON.stringify({ first: { name: m.name, guide: m.guideTop, call: m.call.top, skip: m.skip.top, room: m.room }, later: { name: later.name, guide: later.guideTop, call: later.call.top, skip: later.skip.top, bar: later.bar, room: later.room } }));
      if (!(m.howto && m.howto.text === 'Two breaths in, one long breath out.' && m.howto.clear)) unseen.push(`${pc}: ${JSON.stringify(m.howto)} bar ${m.bar} fade ${m.fade} room ${m.room} tight ${m.tight}`);
      if (m.tight === 3 && m.heading.lines !== 1) unseen.push(`${pc}: the heading set smallest takes ${m.heading.lines} lines`);
      // The ring at its largest, clear of the heading's letters.
      if (!(m.heading.ringOver <= 0)) ring.push(`${pc}: ${m.heading.ringOver}px into the heading (tight ${m.tight}, room ${m.room})`);
      // Words that cannot be read for the bar (their letters' foot more than half way down its fade,
      // or under it): the line, and none once scrolled to the end. Every line readable (none past the
      // fade's middle), and nothing under it at all: no line.
      if (m.base > 1 && !(m.line && scrolled && !scrolled.end && scrolled.top)) lines.push(`${pc}: words that cannot be read (${m.base}px past the fade's middle), line ${m.line}, scrolled ${JSON.stringify(scrolled)}`);
      if (m.base <= 0 && m.line) lines.push(`${pc}: every line can be read (${m.base}px), but a line`);
      if (m.nothingUnder && m.line) lines.push(`${pc}: nothing under the bar, but a line`);
      // The line a real colour (3:1 on the page at least), with the down arrow, both or neither, the
      // arrow on no letter.
      if (m.line && !(m.lineContrast >= 3 && m.arrowContrast >= 3)) lines.push(`${pc}: the line ${m.lineContrast}:1, the arrow ${m.arrowContrast}:1`);
      if (!m.line && (m.arrowContrast || m.arrow)) lines.push(`${pc}: an arrow without the line`);
      if (m.onWords) lines.push(`${pc}: the arrow is on '${m.onWords}'`);
    }
    const shortest = [[320, 568], [320, 570], [320, 580], [320, 590], [340, 568], [340, 570], [340, 580], [340, 590]];
    check("What the sigh is ('Two breaths in, one long breath out.') is in full view on the first SOS screen above 911 and 'Skip breathing' at every text size on every phone (560-620px high among them), in the test browser's fonts and in Android's, and where the heading is set smallest it is one line",
      unseen.length === 0 && [[360, 640], [320, 640], [360, 600], [340, 600], [320, 600], [360, 570], [320, 568], [360, 560]].every(([w, h]) => runs.some(r => r.w === w && r.h === h && r.k === 2 && r.fonts === 'test'))
      && shortest.every(([w, h]) => [1.85, 1.9, 2].every(k => ['android', 'test'].every(f => runs.some(r => r.w === w && r.h === h && r.k === k && r.fonts === f)))), unseen.join('; '));
    check("In Android's fonts, the 320- and 340-wide phones 568-590px high have what the sigh is in full view at 180-200%, and at 200% (where its serif keeps the heading at the size before on two lines on a 320-wide one, or leaves no room for it) they set the heading smallest, on one line",
      shortest.every(([w, h]) => [1.8, 1.85, 1.9, 2].every(k => runs.some(r => r.w === w && r.h === h && r.k === k && r.fonts === 'android' && r.first.howto.clear
        && (k < 2 || (r.first.tight === 3 && r.first.heading.lines === 1))))),
      JSON.stringify(runs.filter(r => r.fonts === 'android' && shortest.some(([w, h]) => r.w === w && r.h === h)).map(r => [r.w, r.h, r.k, r.first.tight, r.first.heading.lines, r.first.howto.bottom, r.first.bar - r.first.fade])));
    check('The breathing ring at its largest (as big as the circle\'s room) is clear of the heading\'s letters, their tails included, at every size and level, in both sets of fonts',
      ring.length === 0, ring.join('; '));
    check('A line along the top of 911 and Skip breathing (3:1 on the page, with a down arrow at its right end on no word) says there is more where words cannot be read for them, none where every line can be read or nothing is under them, and it goes at the end of the scroll and comes back at its top',
      lines.length === 0 && runs.filter(r => r.first.base > 1).length >= 10 && runs.filter(r => r.first.nothingUnder).length >= 10
      && runs.filter(r => !r.first.nothingUnder && r.first.base <= 0).length >= 1,
      `${lines.join('; ')} | cannot be read on ${runs.filter(r => r.first.base > 1).length}, nothing under on ${runs.filter(r => r.first.nothingUnder).length}, a box under but every line readable on ${runs.filter(r => !r.first.nothingUnder && r.first.base <= 0).length}`);
    // The line and the arrow in a dark colour scheme too (the phone's dark theme).
    {
      const page = await browser.newPage({ viewport: { width: 360, height: 600 }, hasTouch: true, colorScheme: 'dark' });
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
        window.speechSynthesis.speak = () => {};
        window.speechSynthesis.cancel = () => {};
      });
      await page.addInitScript(C.textZoomInit, 2);
      await page.addInitScript(CONTRAST);
      await page.addInitScript(GLYPHS);
      await page.goto(URL);
      await page.locator('.nav').waitFor();
      await page.locator('.sos-fab').click();
      await page.getByText('This feeling will pass.').waitFor();
      await page.waitForTimeout(400);
      const m = await firstScreen(page);
      await page.screenshot({ path: `${OUT}/s07-sos-911-360x600-200-dark.png` });
      await page.close();
      check('In a dark colour scheme, the line and the down arrow over 911 and Skip breathing are 3:1 or more on what they are drawn on',
        m.wordsUnder && m.line && m.lineContrast >= 3 && m.arrowContrast >= 3, JSON.stringify({ line: m.line, lineContrast: m.lineContrast, arrowContrast: m.arrowContrast }));
    }

    // A window resized while breathing: the circle's room and the line follow it, and the circle and
    // its ring take their sizes in the new room at once, with the rest of the screen, not over a
    // breath (the first frame in the new room has them at the sizes they are set to).
    const page = await browser.newPage({ viewport: { width: 360, height: 640 }, hasTouch: true });
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
      window.speechSynthesis.speak = () => {};
      window.speechSynthesis.cancel = () => {};
    });
    await page.addInitScript(C.textZoomInit, 2);
    await page.addInitScript(CONTRAST);
    await page.addInitScript(GLYPHS);
    await page.goto(URL);
    await page.locator('.nav').waitFor();
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    await page.waitForTimeout(1400); // into the first inhale
    const seen = [await firstScreen(page)];
    // Every frame from just before each resize: the first one in the new room.
    const watch = () => page.evaluate(() => {
      const q = s => document.querySelector(`.sos-overlay ${s}`);
      const room = () => q('.breathing-ring-wrap').getBoundingClientRect().height;
      const was = room();
      window.__newRoom = new Promise(done => {
        const t0 = performance.now();
        const frame = () => {
          if (room() !== was) {
            const c = q('.breathing-circle'), r = q('.breathing-ring');
            done({ room: room(), circle: c.getBoundingClientRect().width, set: parseFloat(c.style.width), ring: r.getBoundingClientRect().width, ringSet: parseFloat(r.style.width) });
          } else if (performance.now() - t0 < 1000) requestAnimationFrame(frame);
          else done(null);
        };
        requestAnimationFrame(frame);
      });
    });
    const jumps = [];
    await watch();
    await page.setViewportSize({ width: 412, height: 915 });
    jumps.push(await page.evaluate(() => window.__newRoom));
    await page.waitForTimeout(300);
    seen.push(await firstScreen(page));
    await watch();
    await page.setViewportSize({ width: 360, height: 640 });
    jumps.push(await page.evaluate(() => window.__newRoom));
    await page.waitForTimeout(300);
    seen.push(await firstScreen(page));
    await page.close();
    const [a, b, c] = seen;
    check('360x640 at 200% made 412x915 and back: the circle gets back its full room and the line goes where everything fits, and both come back as they were',
      a.line && a.room < 168 && a.howto.clear && !b.line && b.nothingUnder && b.room === 168 && c.line && c.room === a.room && c.howto.clear && c.name.clear,
      JSON.stringify(seen.map(m => ({ room: m.room, line: m.line, howto: m.howto, name: m.name.clear }))));
    check('… and in each new room the circle and its ring are at their sizes there at once, not shrinking or growing to them over the breath',
      jumps.every(j => j && Math.abs(j.circle - j.set) <= 0.5 && Math.abs(j.ring - j.ringSet) <= 0.5), JSON.stringify(jumps));
  }

  // ── 'Sigh 1 of 3' where it was before round 7 (the build of 787cb7c, made here from git and served
  // beside this one), on a grid of phones (320-412 wide, 568-851 high) and text sizes (100-200%), in
  // Android's fonts and in the test browser's: the heading has room under its letters only where the
  // ring at its largest would otherwise come within 0.1em of their ink, so wherever it does not, and
  // the words are set at the size they were then, everything under the heading is where it was then
  // ('Sigh 1 of 3' at the same height, the circle's room the same); and wherever 'Sigh 1 of 3' could
  // be read then (its baseline no more than half way down the fade of 911 and 'Skip breathing'), it
  // can be read now, with no 'more below' line. Among them the phones where the room under the
  // heading had put it under the bar's fade: 320x568 and 320x570 at 100%, 320-360x590 at 115%,
  // 384-412x640 at 150%, 412x660 at 160%, 360-412x760 at 175%, 330-360x800 at 180% and 360-393x851 at
  // 200%, where the ring needs that room the circle's room giving it back.
  {
    const http = require('http');
    const os = require('os');
    const { execSync } = require('child_process');
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const BEFORE = '787cb7c';
    const dir = path.join(os.tmpdir(), `anxiety-companion-${BEFORE}`);
    const dist = path.join(dir, 'dist');
    if (!fs.existsSync(path.join(dist, 'index.html'))) {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      execSync(`git archive --format=tar ${BEFORE} index.html src public vite.config.ts tsconfig.json tsconfig.node.json package.json | tar -x -C "${dir}"`, { cwd: ROOT });
      fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
      execSync('npx vite build --logLevel error', { cwd: dir, stdio: 'ignore' });
    }
    const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
    const server = http.createServer((req, res) => {
      let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]));
      if (file.endsWith(path.sep) || file === dist) file = path.join(dist, 'index.html');
      if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const OLD = `http://127.0.0.1:${server.address().port}/`;
    const ISSUE = [[320, 568, 1], [320, 570, 1], [320, 590, 1.15], [330, 590, 1.15], [340, 590, 1.15], [350, 590, 1.15], [360, 590, 1.15], [384, 640, 1.5], [393, 640, 1.5],
      [412, 640, 1.5], [412, 660, 1.6], [330, 800, 1.8], [340, 800, 1.8], [350, 800, 1.8], [360, 800, 1.8], [360, 760, 1.75], [384, 760, 1.75], [393, 760, 1.75], [412, 760, 1.75],
      [360, 851, 2], [384, 851, 2], [393, 851, 2]];
    const RUNS = [];
    for (const w of [320, 340, 360, 393, 412]) for (const h of [568, 590, 640, 660, 760, 800, 851]) for (const k of [1, 1.15, 1.5, 1.75, 1.8, 2]) RUNS.push([w, h, k, 'android']);
    for (const [w, h, k] of ISSUE) if (!RUNS.some(r => r[0] === w && r[1] === h && r[2] === k)) RUNS.push([w, h, k, 'android']);
    for (const w of [320, 360, 412]) for (const h of [568, 590, 640, 800, 851]) for (const k of [1, 1.15, 1.5, 1.75, 2]) RUNS.push([w, h, k, 'test']);
    // 'Sigh 1 of 3' as laid out (its baseline, from the font's own sizes), against the bar's fade; and
    // the words' size, the circle's room and whether the heading has room under it.
    const sighAt = page => page.evaluate(() => {
      const sc = document.querySelector('.sos-overlay .exercise-scroll');
      const bar = sc.querySelector('.sos-skip-bar').getBoundingClientRect();
      const fade = parseFloat(getComputedStyle(sc.querySelector('.sos-skip-bar'), '::before').height);
      const info = sc.querySelector('.breathing-cycle-info');
      const ctx = document.createElement('canvas').getContext('2d');
      const cs = getComputedStyle(info);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const r = document.createRange();
      r.selectNodeContents(info);
      const base = Math.max(...[...r.getClientRects()].filter(l => l.width).map(l => l.bottom)) - ctx.measureText('x').fontBoundingBoxDescent;
      const R = n => Math.round(n * 10) / 10;
      return { text: info.textContent, base: R(base), past: R(base - (bar.top - fade / 2)), tight: (sc.className.match(/sos-tight\w*/g) || []).length,
        room: R(sc.querySelector('.breathing-ring-wrap').getBoundingClientRect().height), headRoom: sc.classList.contains('sos-head-room'), more: sc.classList.contains('sos-more') };
    });
    const one = async ([w, h, k, fonts], url) => {
      const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
        window.speechSynthesis.speak = () => {};
        window.speechSynthesis.cancel = () => {};
      });
      await page.addInitScript(C.textZoomInit, k);
      if (fonts === 'android') await page.addInitScript(AF.init, AF.css);
      await page.goto(url);
      await page.locator('.nav').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.locator('.sos-fab').click();
      await page.getByText('This feeling will pass.').waitFor();
      await page.getByText('Sigh 1 of 3').waitFor();
      await page.waitForTimeout(400); // the overlay slides in
      const m = await sighAt(page);
      await page.close();
      return m;
    };
    const runs = [];
    for (let i = 0; i < RUNS.length; i += 14) {
      runs.push(...await Promise.all(RUNS.slice(i, i + 14).map(async r => ({ w: r[0], h: r[1], k: r[2], fonts: r[3], then: await one(r, OLD), now: await one(r, URL) }))));
    }
    server.close();
    const pc = r => `${r.w}x${r.h}, ${Math.round(r.k * 100)}%${r.fonts === 'android' ? ", Android's fonts" : ''}`;
    const readable = m => m.past <= 0.5;
    const moved = [], lost = [], issue = [];
    const same = runs.filter(r => !r.now.headRoom && r.now.tight === r.then.tight);
    for (const r of same) if (Math.abs(r.now.base - r.then.base) > 0.5 || r.now.room !== r.then.room) moved.push(`${pc(r)}: then ${JSON.stringify(r.then)}, now ${JSON.stringify(r.now)}`);
    for (const r of runs) if (readable(r.then) && !(readable(r.now) && !r.now.more)) lost.push(`${pc(r)}: then ${r.then.past}px past the fade's middle, now ${r.now.past}px${r.now.more ? ', with the line' : ''} (room ${r.now.room}, under the heading ${r.now.headRoom})`);
    for (const [w, h, k] of ISSUE) {
      const r = runs.find(r => r.w === w && r.h === h && r.k === k && r.fonts === 'android');
      if (!r || !(readable(r.now) && !r.now.more && r.now.text === 'Sigh 1 of 3')) issue.push(r ? `${pc(r)}: ${JSON.stringify(r.now)}` : `${w}x${h}@${k} not run`);
    }
    check(`'Sigh 1 of 3' sits where it did before round 7 (${BEFORE}) wherever the heading needs no room under its letters for the ring and its words are set as then (${same.length} of ${runs.length} phone and text sizes, in Android's fonts and the test browser's), the circle's room the same`,
      moved.length === 0 && same.length >= runs.length / 2 && same.some(r => r.fonts === 'test') && same.some(r => r.fonts === 'android'), moved.slice(0, 12).join('; '));
    check(`Wherever 'Sigh 1 of 3' could be read before round 7 (${runs.filter(r => readable(r.then)).length} of them), it can be read now, with no 'more below' line, the room under the heading where the ring needs it included (${runs.filter(r => r.now.headRoom && readable(r.then)).length})`,
      lost.length === 0 && runs.filter(r => r.now.headRoom && readable(r.then)).length >= 5, lost.slice(0, 12).join('; '));
    check("… among them 320x568 and 320x570 at 100%, 320-360x590 at 115%, 384-412x640 at 150%, 412x660 at 160%, 360-412x760 at 175%, 330-360x800 at 180% and 360-393x851 at 200% in Android's fonts: 'Sigh 1 of 3' above the middle of the fade, no 'more below' line",
      issue.length === 0, issue.join('; '));
  }

  // ── The 'more below' line and its arrow on every step with a bar (breathing, grounding, 'Make
  // room', 'You rode the wave'), over a grid of phones (320-412 wide, 568-915 high) and text sizes
  // (100-200%), in the test browser's fonts and in Android's, as each step opens and at every point
  // as it is scrolled to its end: the arrow is on no letter's ink (the step's words, the bar's own
  // and the breath's name, which reaches a little into the side margins, included), and the line and
  // the arrow are there where some words cannot be read for the bar (a line of them under it, or more
  // than half way down its fade, or after it below the screen), and not where every line can be read.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const RUNS = [];
    for (const w of [320, 360, 393, 412]) for (const h of [568, 640, 800, 915]) {
      for (const k of [1, 1.5, 1.75, 2]) RUNS.push([w, h, k, 'android']);
      for (const k of [1.3, 1.75, 2]) RUNS.push([w, h, k, 'test']);
    }
    // What the bar does on this step at this scroll: the arrow on letters, the line, and how far the
    // lowest-standing line of words before the bar is past the fade's middle (above 0: cannot be
    // read), or after it, past the screen's bottom.
    const look = (page, at) => page.evaluate(async at => {
      const sc = document.querySelector('.sos-overlay .exercise-scroll');
      if (at !== null) {
        sc.scrollTop = at;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      }
      const bar = sc.querySelector('.sos-main-bar');
      const b = bar.getBoundingClientRect(), end = sc.getBoundingClientRect().bottom;
      const fade = parseFloat(getComputedStyle(bar, '::before').height) || 0;
      const all = window.__glyphs(sc);
      const words = all.filter(g => !bar.contains(g.el));
      const before = g => g.el.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING;
      const past = Math.max(-Infinity, ...words.map(g => (before(g) ? g.base - (b.top - fade / 2) : g.base - end)));
      const vee = window.__vee(bar);
      // On the arrow: any letter, as the step opens; scrolled, those not cut by the bar.
      const on = vee ? all.filter(g => (at === null || g.b <= b.top + 0.5 || bar.contains(g.el)) && window.__onVee(g, vee)).map(g => g.ch).join('') : '';
      return { line: /inset/.test(getComputedStyle(bar).boxShadow), arrow: !!vee, past: Math.round(past * 10) / 10, on, max: sc.scrollHeight - sc.clientHeight, top: sc.scrollTop };
    }, at);
    const one = async ([w, h, k, fonts]) => {
      const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
        window.speechSynthesis.speak = () => {};
        window.speechSynthesis.cancel = () => {};
      });
      await page.addInitScript(C.textZoomInit, k);
      if (fonts === 'android') await page.addInitScript(AF.init, AF.css);
      await page.addInitScript(GLYPHS);
      await page.goto(URL);
      await page.locator('.nav').waitFor();
      await page.evaluate(() => document.fonts.ready);
      const ov = page.locator('.sos-overlay');
      await page.locator('.sos-fab').click();
      await page.getByText('This feeling will pass.').waitFor();
      await page.waitForTimeout(400);
      const seen = [];
      const step = async name => {
        const first = await look(page, null);
        seen.push({ step: name, at: 'opening', ...first });
        // Then down to the end and back, a little at a time.
        for (let y = 23; y < first.max + 23; y += 23) seen.push({ step: name, at: Math.min(y, first.max), ...await look(page, Math.min(y, first.max)) });
        await look(page, 0);
      };
      await step('breathing');
      await ov.getByRole('button', { name: 'Skip breathing' }).click();
      await page.locator('.sos-step-num', { hasText: '5' }).waitFor({ state: 'attached' });
      await page.waitForTimeout(100);
      await step('grounding');
      await ov.getByRole('button', { name: 'Skip grounding' }).click();
      await page.getByText('Make room for it').waitFor();
      await page.waitForTimeout(1900); // its lines come in
      await step('make room');
      await ov.getByRole('button', { name: 'Continue', exact: true }).click();
      await ov.locator('.option-btn', { hasText: 'A little calmer' }).click();
      await page.getByText('You rode the wave.').waitFor();
      await page.waitForTimeout(700);
      await step('you rode the wave');
      await page.close();
      return { w, h, k, fonts, seen };
    };
    const runs = [];
    for (let i = 0; i < RUNS.length; i += 14) runs.push(...await Promise.all(RUNS.slice(i, i + 14).map(one)));
    const onWords = [], wrongLine = [];
    let shown = 0, readable = 0, looks = 0;
    for (const { w, h, k, fonts, seen } of runs) {
      const pc = `${w}x${h}, ${Math.round(k * 100)}%${fonts === 'android' ? ", Android's fonts" : ''}`;
      for (const m of seen) {
        looks++;
        const where = `${pc}, ${m.step}${m.at === 'opening' ? ' as it opens' : ` scrolled to ${m.at}`}`;
        if (m.on) onWords.push(`${where}: on '${m.on}'`);
        if (m.line !== m.arrow) wrongLine.push(`${where}: the line ${m.line}, the arrow ${m.arrow}`);
        if (m.past > 1 && !m.line) wrongLine.push(`${where}: words cannot be read (${m.past}px past), no line`);
        if (m.past <= 0 && m.line) wrongLine.push(`${where}: every line can be read (${m.past}px), a line`);
        if (m.at === 'opening' && m.line) shown++;
        if (m.at === 'opening' && !m.line) readable++;
      }
    }
    check(`On every SOS step with a bar, as it opens and scrolled, over ${runs.length} phone and text sizes in both sets of fonts, the 'more below' arrow is on no letter (${looks} looks)`,
      onWords.length === 0 && shown >= 100, `${onWords.length}: ${onWords.slice(0, 12).join('; ')} | the line shown on ${shown} openings`);
    check(`… and the line with its arrow is there where some words cannot be read for the bar, and only there`,
      wrongLine.length === 0 && shown >= 100 && readable >= 50, `${wrongLine.length}: ${wrongLine.slice(0, 12).join('; ')} | shown ${shown}, not ${readable}`);
  }

  // ── The breathing circle through the first two sighs (every frame, real time, from the moment SOS
  // opens), as the phone lays it out at large text on short phones (where the circle's room is less
  // than its full 168px) and at 100%: it starts at rest, in the room it keeps, and only then does the
  // first breath start; each inhale only grows it (the first from rest) and the long exhale only
  // shrinks it; each breath takes it to the same size in both sighs, in a room that never changes; and
  // the ring around it stays inside that room, which is clear of the heading above it and of the
  // breath's name under it, and the ring is on none of the heading's letters (their ink, the tails of
  // 'g' and 'p' included), at its largest too. In Android's fonts too, on the phones where the heading
  // is set smaller, on one line, just above the ring (360x600 and 360x570 at 200%, and 320x590 at 200%
  // where it is set smallest).
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const RUNS = [[360, 600, 2], [360, 640, 2], [320, 600, 1.85], [320, 568, 2], [360, 640, 1],
      [360, 600, 2, 'android'], [360, 570, 2, 'android'], [320, 590, 2, 'android'], [360, 640, 1, 'android']];
    const runs = await Promise.all(RUNS.map(async ([w, h, k, fonts]) => {
      const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
        window.speechSynthesis.speak = () => {};
        window.speechSynthesis.cancel = () => {};
      });
      await page.addInitScript(C.textZoomInit, k);
      if (fonts === 'android') await page.addInitScript(AF.init, AF.css);
      await page.addInitScript(GLYPHS);
      await page.goto(URL);
      await page.locator('.nav').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => {
        window.__frames = [];
        const q = s => document.querySelector(`.sos-overlay ${s}`);
        const t0 = performance.now();
        const frame = () => {
          const c = q('.breathing-circle');
          if (c) {
            const R = n => Math.round(n * 10) / 10;
            const box = s => q(s).getBoundingClientRect();
            const ring = box('.breathing-ring'), wrap = box('.breathing-ring-wrap');
            const letters = window.__glyphs(q('.sos-breathe-heading'));
            const into = Math.max(...letters.map(g => window.__into(g, ring.left + ring.width / 2, ring.top + ring.height / 2, ring.width / 2)));
            window.__frames.push({
              t: Math.round(performance.now() - t0), name: q('.breathing-phase-label').textContent, sigh: q('.breathing-cycle-info').textContent,
              circle: R(c.getBoundingClientRect().width), set: c.style.width, room: R(wrap.height), ring: R(ring.width), into: R(into),
              ringIn: ring.top >= wrap.top - 0.5 && ring.bottom <= wrap.bottom + 0.5 && ring.left >= wrap.left - 0.5 && ring.right <= wrap.right + 0.5,
              clear: box('.sos-breathe-heading').bottom <= wrap.top + 0.5 && wrap.bottom <= box('.breathing-phase-label-box').top + 0.5,
            });
          }
          if (performance.now() - t0 < 23000) requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      await page.locator('.sos-fab').click();
      await page.waitForTimeout(23200);
      const frames = await page.evaluate(() => window.__frames);
      await page.close();
      return { w, h, k, fonts, frames };
    }));
    for (const { w, h, k, fonts, frames: all } of runs) {
      const pc = `${w}x${h}, ${Math.round(k * 100)}%${fonts === 'android' ? ", Android's fonts" : ''}`;
      // At rest until the first breath starts (the circle set to its size in it), then each breath in
      // each sigh: its frames, in order.
      const start = all.findIndex(f => f.set !== '60px');
      const rest = all.slice(0, Math.max(0, start)), frames = all.slice(Math.max(0, start));
      const breaths = [];
      for (const f of frames) {
        const key = `${f.sigh} ${f.name}`;
        if (!breaths.length || breaths[breaths.length - 1].key !== key) breaths.push({ key, name: f.name, sigh: f.sigh, frames: [] });
        breaths[breaths.length - 1].frames.push(f);
      }
      const bad = [];
      if (!rest.length || start < 0 || rest.some(f => Math.abs(f.circle - 60) > 0.5 || f.name !== 'First inhale')) bad.push(`before the first breath: ${JSON.stringify(rest.slice(0, 4))}`);
      const two = breaths.filter(b => /^Sigh [12] of/.test(b.sigh));
      if (two.length < 6) bad.push(`only ${two.length} breaths seen: ${breaths.map(b => b.key).join(', ')}`);
      for (const b of two) {
        const grows = b.name !== 'Long exhale';
        for (let i = 1; i < b.frames.length; i++) {
          const d = b.frames[i].circle - b.frames[i - 1].circle;
          if (grows ? d < -0.05 : d > 0.05) { bad.push(`${b.key}: ${grows ? 'shrinks' : 'grows'} ${b.frames[i - 1].circle} -> ${b.frames[i].circle} at ${b.frames[i].t}ms`); break; }
        }
        const sets = new Set(b.frames.slice(1).map(f => f.set));
        if (sets.size > 1) bad.push(`${b.key}: set to ${[...sets].join(', ')}`);
      }
      // The first inhale visibly grows the circle from rest.
      const fi = two[0];
      if (!fi || fi.name !== 'First inhale' || fi.frames[fi.frames.length - 1].circle - fi.frames[0].circle < 10) bad.push(`the first inhale goes ${fi && fi.frames[0].circle} -> ${fi && fi.frames[fi.frames.length - 1].circle}`);
      // The same sizes in both sighs.
      for (const name of ['First inhale', 'Top-up inhale', 'Long exhale']) {
        const set = new Set(two.filter(b => b.name === name).map(b => b.frames[b.frames.length - 1].set));
        if (set.size !== 1) bad.push(`${name} set to ${[...set].join(' then ')}`);
      }
      const rooms = new Set(all.map(f => f.room));
      const out = all.filter(f => !f.ringIn).length, over = all.filter(f => !f.clear).length;
      // The ring on the heading's letters, on any frame; and at its largest it fills the room.
      const onLetters = all.filter(f => f.into > 0);
      const largest = all.reduce((a, f) => (!a || f.ring > a.ring ? f : a), null);
      check(`${pc}: through the first two sighs the circle starts at rest, each inhale only grows it and the exhale only shrinks it, to the same sizes in both, in a room that never changes${k > 1 ? ' (less than 168px here)' : ''}`,
        bad.length === 0 && rooms.size === 1 && frames.length > 600 && (k === 1 || [...rooms][0] < 168), `${bad.slice(0, 6).join('; ')} | rooms ${[...rooms].join(', ')} | ${rest.length} frames at rest, then ${frames.length}`);
      check(`${pc}: on every frame the ring stays inside the circle's room, and the room is clear of the heading and of the breath's name`,
        out === 0 && over === 0 && all.length > 600, `ring outside on ${out} frames, overlapping on ${over}`);
      check(`${pc}: on every frame the ring is on none of the heading's letters, at its largest (as big as its room) too`,
        onLetters.length === 0 && largest && Math.abs(largest.ring - largest.room) <= 1 && all.length > 600,
        `on them on ${onLetters.length} frames (${JSON.stringify(onLetters.slice(0, 2))}); largest ${JSON.stringify(largest)}`);
    }
  }

  // ── 'Close SOS' (the X) and the 'SOS' beside it in one place on every step: breathing, 'Get help'
  // (where its own button is not needed), back to breathing, grounding 5 to 1, 'Make room', 'How are
  // you now?', 'Get help' from there, and 'You rode the wave', as the phone lays them out at 100%,
  // 130% and 200%.
  {
    const C = require('../layout/capture.cjs');
    const RUNS = [[360, 640, 1], [320, 568, 1.3], [360, 640, 2], [320, 640, 2]];
    const runs = await Promise.all(RUNS.map(async ([w, h, k]) => {
      const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
        window.speechSynthesis.speak = () => {};
        window.speechSynthesis.cancel = () => {};
      });
      await page.addInitScript(C.textZoomInit, k);
      await page.goto(URL);
      await page.locator('.nav').waitFor();
      await page.locator('.sos-fab').click();
      await page.getByText('This feeling will pass.').waitFor();
      await page.waitForTimeout(400); // the overlay slides in
      const ov = page.locator('.sos-overlay');
      const at = [];
      const look = async step => {
        await page.waitForTimeout(50);
        at.push(await page.evaluate(step => {
          const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(n => Math.round(n * 10) / 10).join(','); };
          return { step, x: r('.sos-overlay [aria-label="Close SOS"]'), sos: r('.sos-overlay .sos-label') };
        }, step));
      };
      const tap = name => ov.getByRole('button', { name, exact: true }).click();
      await look('breathe');
      await page.waitForTimeout(HELP_READY);
      await tap('Get help');
      await page.getByText("You don't have to do this alone").waitFor();
      await look('get help');
      // Its room kept, the button itself not seen, read out or reached.
      const unseen = await ov.getByRole('button', { name: 'Get help' }).count() === 0 && await page.evaluate(() => {
        const b = [...document.querySelectorAll('.sos-overlay .sos-help-btn')];
        return b.length === 1 && getComputedStyle(b[0]).visibility === 'hidden' && b[0].tabIndex < 0 && b[0].getAttribute('aria-hidden') === 'true';
      });
      await tap('Breathe again');
      await page.getByText('This feeling will pass.').waitFor();
      await look('breathe again');
      await tap('Skip breathing');
      for (const n of [5, 4, 3, 2, 1]) {
        await page.locator('.sos-step-num', { hasText: String(n) }).waitFor({ state: 'attached' });
        await look(`grounding ${n}`);
        await tap('Next');
      }
      await page.getByText('Make room for it').waitFor();
      await look('make room');
      await tap('Continue');
      await page.getByText('How are you now?').waitFor();
      await look('how are you now');
      await ov.locator('.option-btn', { hasText: "I'm still really struggling" }).click();
      await page.getByText("You don't have to do this alone").waitFor();
      await look('get help, struggling');
      await tap('Breathe again');
      await tap('Skip breathing');
      await tap('Skip grounding');
      await tap('Continue');
      await ov.locator('.option-btn', { hasText: 'A little calmer' }).click();
      await page.getByText('You rode the wave.').waitFor();
      await look('you rode the wave');
      await page.close();
      return { w, h, k, at, unseen };
    }));
    for (const { w, h, k, at, unseen } of runs) {
      const moved = at.filter(a => a.x !== at[0].x || a.sos !== at[0].sos);
      check(`${w}x${h}, ${Math.round(k * 100)}%: 'Close SOS' and 'SOS' stay in one place on every step, 'Get help' included (${at.length} steps), where the 'Get help' button keeps its room unseen, not read out or reached`,
        moved.length === 0 && at.length === 12 && unseen, `at ${at[0].x} / ${at[0].sos}; moved: ${JSON.stringify(moved)}; unseen ${unseen}`);
    }
  }

  // ── The count in the middle of the breathing circle, through one whole sigh (11 seconds, real
  // time, every frame): at 100% as it was (52px, full size, centred); at 150%, 175% and 200%, on a
  // short and a tall phone, and at 200% on the two shortest (where the circle gives way), the digit's
  // ink (its outline from the font, as drawn, transform and all) stays inside the circle's 2px edge,
  // the circle at its smallest included, and is drawn no smaller than at 100%.
  {
    const RUNS = [[360, 640, 1], [360, 640, 1.5], [360, 640, 1.75], [360, 640, 2], [412, 915, 1.75], [412, 915, 2], [320, 568, 2], [360, 560, 2]];
    const runs = await Promise.all(RUNS.map(async ([w, h, k]) => {
      const page = await open(browser, w, h, errors);
      await zoom(page, k);
      await page.locator('.sos-fab').click();
      await page.getByText('This feeling will pass.').waitFor();
      await zoom(page, k);
      const xs = await page.evaluate(() => new Promise(done => {
        const out = [];
        const t0 = performance.now();
        const ctx = document.createElement('canvas').getContext('2d');
        const frame = () => {
          const cnt = document.querySelector('.sos-overlay .breathing-countdown');
          const circle = document.querySelector('.sos-overlay .breathing-circle');
          if (cnt && circle && !cnt.classList.contains('is-hidden')) {
            const cs = getComputedStyle(cnt);
            ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const m = ctx.measureText(cnt.textContent);
            const drawn = cnt.getBoundingClientRect(); // with its transform
            const w = cnt.offsetWidth, h = cnt.offsetHeight; // without
            const s = drawn.height / h;
            // The ink in the count's own box: one line, the font's ascent and descent centred on it.
            const base = (h - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
            const x0 = (w - m.width) / 2;
            const ink = [x0 - m.actualBoundingBoxLeft, base - m.actualBoundingBoxAscent, x0 + m.actualBoundingBoxRight, base + m.actualBoundingBoxDescent];
            const cx = drawn.left + drawn.width / 2, cy = drawn.top + drawn.height / 2;
            const X = x => cx + (x - w / 2) * s, Y = y => cy + (y - h / 2) * s;
            const c = circle.getBoundingClientRect();
            const ccx = c.left + c.width / 2, ccy = c.top + c.height / 2;
            const far = Math.max(...[[ink[0], ink[1]], [ink[2], ink[1]], [ink[0], ink[3]], [ink[2], ink[3]]].map(([x, y]) => Math.hypot(X(x) - ccx, Y(y) - ccy)));
            out.push({ t: performance.now() - t0, d: cnt.textContent, fs: parseFloat(cs.fontSize), s, circle: c.width,
              margin: c.width / 2 - 2 - far, off: Math.hypot(X((ink[0] + ink[2]) / 2) - ccx, Y((ink[1] + ink[3]) / 2) - ccy) });
          }
          if (performance.now() - t0 < 11500) requestAnimationFrame(frame); else done(out);
        };
        requestAnimationFrame(frame);
      }));
      await page.close();
      const worst = xs.reduce((a, x) => (!a || x.margin < a.margin ? x : a), null);
      const r = n => Math.round(n * 10) / 10;
      return { w, h, k, n: xs.length, digits: [...new Set(xs.map(x => x.d))].sort().join(''), fs: xs[0] && xs[0].fs, scale: xs[0] && Math.round(xs[0].s * 100) / 100,
        worst: worst && { digit: worst.d, margin: r(worst.margin), circle: r(worst.circle) }, off: r(Math.max(...xs.map(x => x.off))), smallest: r(Math.min(...xs.map(x => x.circle))) };
    }));
    for (const m of runs) {
      const pc = `${m.w}x${m.h}, ${m.k * 100}%`;
      const whole = m.n >= 100 && m.digits === '123456' && m.smallest <= 62; // every count shown, the circle at its smallest
      if (m.k === 1) {
        check(`${pc}: the count in the breathing circle is as before (52px, full size, centred) and inside the circle through a whole sigh`,
          whole && m.fs === 52 && m.scale === 1 && m.off <= 2 && m.worst.margin >= 0, JSON.stringify(m));
      } else {
        // Where the circle gives way on a short phone, it keeps its size at rest, and the count its size.
        check(`${pc}: through a whole sigh, the count's digit stays inside the circle's edge, the circle at its smallest included, and is drawn no smaller than at 100%`,
          whole && m.worst.margin >= 0 && m.off <= 2 && m.fs * m.scale >= 52 - 0.5, JSON.stringify(m));
      }
    }
  }

  // ── 'Get help' at 200% with a trusted contact: 988 still pinned, the contact's card shows what is
  // dialled, and 911 comes straight after 988
  {
    const page = await open(browser, 360, 640, errors);
    await zoom(page, 2);
    await page.locator('.sos-fab').click();
    await page.waitForTimeout(HELP_READY);
    await page.getByRole('button', { name: 'Get help' }).click();
    await page.getByText("You don't have to do this alone").waitFor();
    await page.waitForTimeout(300);
    await zoom(page, 2);
    const m = await sosStep(page);
    const cards = await page.locator('.sos-overlay .support-btn .support-title').allTextContents();
    const detail = await page.locator('.support-btn', { hasText: 'Call Sam' }).locator('.support-detail').textContent();
    await page.screenshot({ path: `${OUT}/s04-sos-help-360-200.png` });
    check("'Get help' keeps 'Call 988' pinned, on one line, on screen", m.footerOnScreen && m.footerOneLine && /Call 988/.test(m.callText), JSON.stringify(m));
    check("'Get help' lists Call 911 straight after Call 988 and Text 988", cards.indexOf('Call 911') === 3 && cards.indexOf('Text 988') === 2, JSON.stringify(cards));
    check("the trusted contact's card shows the number as it is dialled", detail === '+1 416 555 0199, then extension 2041', detail);
    await page.close();
  }

  // ── A helpline saved with its name after the number, as an earlier version kept it, straight to
  // 'Get help' without opening Settings: it dials the line, not the name as keys
  {
    const page = await open(browser, 360, 640, errors, { settings: { onboarded: true, contactName: 'Help line', contactPhone: '211 (United Way)' } });
    await page.locator('.sos-fab').click();
    await page.waitForTimeout(HELP_READY);
    await page.getByRole('button', { name: 'Get help' }).click();
    const card = page.locator('.support-btn', { hasText: 'Call Help line' });
    await card.waitFor();
    const got = { href: await card.getAttribute('href'), detail: await card.locator('.support-detail').textContent() };
    check("a contact saved as '211 (United Way)' dials tel:211 from SOS > Get help", got.href === 'tel:211' && got.detail === '211', JSON.stringify(got));
    // Settings says the same, and digits in a note after a number are not offered as an extension.
    await page.getByRole('button', { name: 'Close SOS' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    const dial = page.locator('#contact-dial');
    const said = [(await dial.textContent()).trim()];
    await page.getByRole('textbox', { name: 'Phone number' }).fill('416-555-0199 (Mon-Fri 9-5)');
    said.push((await dial.textContent()).trim());
    check("Settings: '211 (United Way)' will dial 211, and '416-555-0199 (Mon-Fri 9-5)' is not offered 'ext 95'",
      said[0] === 'Will dial: 211' && said[1] === 'Will dial: 416 555 0199 · The digits after it are not dialled.', JSON.stringify(said));
    // With nothing that can be dialled, it says which word stopped the number, not to type digits already typed.
    await page.getByRole('textbox', { name: 'Phone number' }).fill('12 Health');
    const stopped = (await dial.textContent()).trim();
    check("Settings: '12 Health' says the word was not dialled as keys", stopped === 'No number to dial yet: only "12" can be read, and "Health" is not dialled as keys. Write the number in digits.', stopped);
    await page.close();
  }

  // ── A helpline saved with its hours after it, and one spelled in title case after a space: 'Get
  // help' dials the line itself (not the hours as digits, not the spelled number's first digits), at
  // normal and 200% text, with no warning, and Settings says what it dials and what it leaves out,
  // and warns when there is more than one plain number, inside its card.
  for (const [saved, href, detail, said, warns] of [
    ['116 123 (24/7)', 'tel:116123', '116123', 'Will dial: 116123 · The digits after it are not dialled.', true],
    ['1 800 273 Talk', 'tel:18002738255', '1 800 273 8255', 'Will dial: 1 800 273 8255 · Letters are dialled as the keys they are on.', true],
    // hours after a comma are not sent as tones after the pause; a number from abroad after 011 is
    // dialled whole; an address before the number is not dialled, and said so
    ['Call or text 988, 24/7', 'tel:988', '988', 'Will dial: 988 · The digits after it are not dialled.', true],
    ['011 44 (0)20 7946 0958', 'tel:011442079460958', '011442079460958', 'Will dial: 011442079460958 · The 0 after the country code is not dialled.', false],
    ['13 Park Rd, 0412 345 678', 'tel:0412345678', '0412345678', 'Will dial: 0412345678 · The digits before it are not dialled.', true],
    // hours before a number, and a national number that starts 011
    ['09-17 416-555-0199', 'tel:4165550199', '416 555 0199', 'Will dial: 416 555 0199 · The digits before it are not dialled.', true],
    ['011 482 0123', 'tel:0114820123', '0114820123', 'Will dial: 0114820123', false],
  ]) {
    for (const k of [1, 2]) {
      const page = await open(browser, 360, 640, errors, { settings: { onboarded: true, contactName: 'Help line', contactPhone: saved } });
      await zoom(page, k);
      await page.locator('.sos-fab').click();
      await page.waitForTimeout(HELP_READY);
      await page.getByRole('button', { name: 'Get help' }).click();
      const card = page.locator('.support-btn', { hasText: 'Call Help line' });
      await card.waitFor();
      await zoom(page, k);
      const got = { href: await card.getAttribute('href'), detail: (await card.locator('.support-detail').textContent()).trim(),
        warned: await page.locator('.sos-overlay').evaluate(o => /more than a phone number/.test(o.textContent) || !!document.querySelector('#contact-warn')) };
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${OUT}/s06-gethelp-${saved.replace(/\W+/g, '_')}-${k * 100}.png` });
      check(`a contact saved as '${saved}' dials ${href} from SOS > Get help at ${k * 100}%, with no warning`, got.href === href && got.detail === detail && !got.warned, JSON.stringify(got));
      await page.getByRole('button', { name: 'Close SOS' }).click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
      await zoom(page, k);
      await page.locator('#contact-dial').scrollIntoViewIfNeeded();
      const m = await page.evaluate(() => {
        const d = document.querySelector('#contact-dial'), w = document.querySelector('#contact-warn');
        const c = d.closest('.card').getBoundingClientRect();
        const inCard = e => { const r = e.getBoundingClientRect(); return r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.bottom <= c.bottom + 0.5; };
        return { text: d.textContent.trim(), inCard: inCard(d) && (!w || inCard(w)), warn: w ? w.textContent : '', pageWider: document.documentElement.scrollWidth - innerWidth };
      });
      await page.screenshot({ path: `${OUT}/s06-settings-${saved.replace(/\W+/g, '_')}-${k * 100}.png` });
      check(`Settings at ${k * 100}%: '${saved}' says "${said}"${warns ? ', warns' : ''}, inside its card`,
        m.text === said && m.inCard && m.pageWider <= 0 && (m.warn === (warns ? WARNING : '')), JSON.stringify(m));
      await page.close();
    }
  }

  // ── The warning under 'Will dial', at 320 and 360 wide, at 100% and 200% text: inside the card's
  // padding, under 'Will dial', none of its words cut off, the page not wider than the screen, read
  // out with the field; gone as soon as the field holds one plain number.
  for (const [w, k] of [[320, 1], [320, 2], [360, 1], [360, 2]]) {
    const saved = '416-555-0199 or 416-555-0200 ext 2041';
    const page = await open(browser, w, 640, errors, { settings: { onboarded: true, contactName: 'Sam', contactPhone: saved } });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    await zoom(page, k);
    await page.locator('#contact-warn').scrollIntoViewIfNeeded();
    const measure = () => page.evaluate(() => {
      const d = document.querySelector('#contact-dial'), x = document.querySelector('#contact-warn');
      const card = d.closest('.card'), c = card.getBoundingClientRect(), cs = getComputedStyle(card);
      const box = { left: c.left + parseFloat(cs.paddingLeft), right: c.right - parseFloat(cs.paddingRight), bottom: c.bottom - parseFloat(cs.paddingBottom) };
      const inside = e => { const r = e.getBoundingClientRect(); return r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.bottom <= box.bottom + 0.5; };
      const whole = e => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1;
      const input = document.querySelector('input[aria-label="Phone number"]');
      return {
        dial: d.textContent.trim(), warn: x ? x.textContent : '', dialInside: inside(d), warnInside: !x || inside(x), whole: !x || whole(x),
        under: !x || x.getBoundingClientRect().top >= d.getBoundingClientRect().bottom - 0.5,
        lines: x ? Math.round(x.getBoundingClientRect().height / parseFloat(getComputedStyle(x).lineHeight)) : 0,
        describedBy: input.getAttribute('aria-describedby'), pageWider: document.documentElement.scrollWidth - innerWidth,
      };
    });
    const m = await measure();
    await page.screenshot({ path: `${OUT}/s07-settings-warning-${w}-${k * 100}.png` });
    check(`Settings at ${w} wide, ${k * 100}%: '${saved}' warns under 'Will dial', inside its card, none of it cut off`,
      m.dial === 'Will dial: 416 555 0199 · Only the first number is dialled.' && m.warn === WARNING && m.dialInside && m.warnInside && m.whole && m.under
      && m.describedBy === 'contact-dial contact-warn' && m.pageWider <= 0, JSON.stringify(m));
    await page.getByRole('textbox', { name: 'Phone number' }).fill('+1 (416) 555-0199 ext. 2041');
    await zoom(page, k);
    const p = await measure();
    check(`Settings at ${w} wide, ${k * 100}%: one plain number with its extension has no warning`,
      p.warn === '' && p.dial === 'Will dial: +1 416 555 0199, then extension 2041' && p.dialInside && p.describedBy === 'contact-dial' && p.pageWider <= 0, JSON.stringify(p));
    await page.close();
  }

  // ── Opening SOS from an exercise pauses it: it does not run on, finish and count unseen
  {
    const page = await open(browser, 360, 640, errors, { fast: 20 });
    await page.getByRole('button', { name: 'Toolbox', exact: true }).click();
    await page.getByText('Box Breathing').first().click();
    await page.getByRole('button', { name: 'Begin', exact: true }).click();
    await page.waitForTimeout(300);
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    await page.waitForTimeout(4500); // 90 seconds of the exercise's clock: it would have finished
    const under = await page.evaluate(() => ({
      history: localStorage.getItem('ac-history') || '',
      done: !!document.querySelector('.exercise-modal .completion-screen'),
      hidden: document.querySelector('.exercise-modal')?.getAttribute('aria-hidden'),
      sos: !!document.querySelector('.sos-overlay'),
    }));
    check('an exercise under SOS stops: it does not finish or count unseen, and SOS stays open', !under.history.includes('box-breathing') && !under.done && under.sos && under.hidden === 'true', JSON.stringify(under));
    await page.getByRole('button', { name: 'Close SOS' }).click();
    const back = await page.evaluate(() => document.querySelector('.exercise-modal')?.textContent || '');
    check('closing SOS goes back to the exercise, paused, ready to resume', /Paused/.test(back) && /Resume/.test(back) && !/Nicely done/.test(back), back.slice(0, 120));
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    await page.getByText('Nicely done.').waitFor({ timeout: 10000 });
    const count = await page.evaluate(() => (localStorage.getItem('ac-history') || '').split('box-breathing').length - 1);
    check('resumed, it finishes and counts once', count === 1, String(count));
    await page.close();
  }

  // ── A quick second tap, as in a panic, with real touchscreen taps in Android's fonts. On the SOS
  // pill (tapped a little off its centre, as a finger does) it lands on SOS's own 'Get help', which
  // takes no tap for 600ms after SOS opens, so the breathing is not skipped for the list of crisis
  // lines; on 'Close SOS' it lands on the round close button of the exercise SOS closes back onto,
  // which takes no tap for 600ms after, so the exercise (running Box Breathing, or Thought Labeling)
  // stays open. 80 to 500ms between the taps; at 700ms apart the second tap is meant, and does what it
  // says. And 'Close SOS', 'Call 988' and 'Call 911' take the first tap at once, 80ms after SOS opens
  // (still sliding in): SOS closes (back onto the exercise it was opened from), and the calls' links
  // are followed, not held back.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const GAPS = [80, 150, 300, 500, 700];
    const GUARD = 600;
    const scene = async (w, h, k) => {
      const c = await C.openScene(browser, { id: 'x', w, h, text: k }, { seed: { storage: { 'ac-settings': C.PHONE } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c);
      await s.load();
      await c.page.evaluate(() => document.fonts.ready);
      // When each click lands, and on what, and whether a link's was held back (the link not followed
      // here, after that is known, so the page stays).
      await c.page.evaluate(() => {
        window.__clicks = [];
        addEventListener('click', e => {
          const b = e.target.closest && e.target.closest('button, a');
          window.__clicks.push({ at: e.timeStamp, what: b ? b.getAttribute('aria-label') || b.textContent.trim() : null, href: b && b.getAttribute('href'), held: e.defaultPrevented });
          if (b && b.matches('a[href^="tel:"]')) e.preventDefault();
        });
      });
      return { c, s, page: c.page, done: async () => { errors.push(...c.errors); await c.context.close(); } };
    };
    const under = (page, x, y) => page.evaluate(([x, y]) => {
      const b = document.elementFromPoint(x, y)?.closest('button, a');
      return b ? b.getAttribute('aria-label') || b.textContent.trim() : null;
    }, [x, y]);
    const state = page => page.evaluate(() => ({
      heading: document.querySelector('.sos-overlay .sos-heading')?.textContent || null,
      exercise: document.querySelector('.exercise-modal .exercise-title')?.textContent || null,
      clicks: window.__clicks,
    }));
    const pillTwice = async ([w, h, k, gap]) => {
      const { page, done } = await scene(w, h, k);
      const r = await page.locator('.sos-fab').boundingBox();
      const x = r.x + r.width * 0.6, y = r.y + r.height * 0.55;
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(gap);
      const finger = await under(page, x, y);
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(400);
      const m = await state(page);
      await done();
      return { w, h, k, gap, finger, ...m, apart: m.clicks.length === 2 ? Math.round(m.clicks[1].at - m.clicks[0].at) : null };
    };
    const closeTwice = async ([w, h, k, ex, gap]) => {
      const { s, page, done } = await scene(w, h, k);
      await s.openExercise(ex);
      if (ex === 'Box Breathing') { await s.tap(s.btn('Begin', s.ov()), 'Begin'); await s.wait(600); }
      await page.locator('.sos-fab').evaluate(e => e.click());
      await page.getByText('This feeling will pass.').waitFor();
      await s.wait(400); // SOS slides in
      const r = await page.getByRole('button', { name: 'Close SOS' }).boundingBox();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      await page.evaluate(() => { window.__clicks = []; });
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(gap);
      const finger = await under(page, x, y);
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(400);
      const m = await state(page);
      await done();
      return { w, h, k, ex, gap, finger, ...m, apart: m.clicks.length === 2 ? Math.round(m.clicks[1].at - m.clicks[0].at) : null };
    };
    // The first tap on 'Close SOS', 'Call 988' or 'Call 911', 80ms after the pill (from Home, or from
    // a running Box Breathing).
    const firstTap = async ([w, h, k, what, from]) => {
      const { s, page, done } = await scene(w, h, k);
      if (from) { await s.openExercise(from); await s.tap(s.btn('Begin', s.ov()), 'Begin'); await s.wait(600); }
      const r = await page.locator('.sos-fab').boundingBox();
      await page.evaluate(() => { window.__clicks = []; });
      await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
      await page.waitForTimeout(80);
      const sel = { close: '.sos-overlay [aria-label="Close SOS"]', 988: '.sos-footer a[href="tel:988"]', 911: '.sos-overlay a[href="tel:911"]' }[what];
      const t = await page.evaluate(sel => {
        const b = document.querySelector(sel).getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2, opacity: +getComputedStyle(document.querySelector('.sos-overlay')).opacity };
      }, sel);
      await page.touchscreen.tap(t.x, t.y);
      await page.waitForTimeout(30);
      const m = await state(page);
      const sos = await page.locator('.sos-overlay').count();
      await done();
      const last = m.clicks[m.clicks.length - 1] || {};
      return { w, h, k, what, from, opacity: Math.round(t.opacity * 100) / 100, sos, exercise: m.exercise, last, after: last.at - m.clicks[0].at };
    };
    const SIZES = [[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 2], [393, 851, 1]];
    // The two taps as far apart as meant (measured from the clicks themselves), on the side of 600ms
    // meant; tried again (twice at most) where the browser was too slow to keep to it.
    const kept = r => r.apart !== null && (r.gap < GUARD ? r.apart < GUARD - 10 : r.apart > GUARD + 10);
    const again = job => async () => { let r; for (let i = 0; i < 3 && !(r && kept(r)); i++) r = await job(); return r; };
    const jobs = [
      ...SIZES.flatMap(([w, h, k]) => GAPS.map(gap => again(() => pillTwice([w, h, k, gap]).then(r => ({ kind: 'pill', ...r }))))),
      ...[[360, 640, 1], [360, 640, 2], [412, 915, 1.3]].flatMap(([w, h, k]) => [
        ...GAPS.map(gap => again(() => closeTwice([w, h, k, 'Box Breathing', gap]).then(r => ({ kind: 'close', ...r })))),
        ...(k === 1.3 ? [] : [150, 700]).map(gap => again(() => closeTwice([w, h, k, 'Thought Labeling', gap]).then(r => ({ kind: 'close', ...r })))),
      ]),
      ...[[360, 640, 1], [360, 640, 2], [320, 568, 1.3]].flatMap(([w, h, k]) => [['close'], ['close', 'Box Breathing'], ['988'], ['911']]
        .map(([what, from]) => () => firstTap([w, h, k, what, from]).then(r => ({ kind: 'first', ...r })))),
    ];
    const got = [];
    for (let i = 0; i < jobs.length; i += 8) got.push(...await Promise.all(jobs.slice(i, i + 8).map(j => j())));
    const pc = r => `${r.w}x${r.h}, ${Math.round(r.k * 100)}%`;
    const badPill = [], badClose = [];
    for (const r of got.filter(r => r.kind === 'pill')) {
      const quickOne = r.gap < GUARD;
      // 80ms after the first tap, SOS is still sliding up into place: 'Get help' may not be there yet.
      if (r.finger !== 'Get help' && !(r.gap < 100 && r.finger === null)) badPill.push(`${pc(r)}, ${r.gap}ms: under the finger at the second tap: ${r.finger}`);
      if (!kept(r)) badPill.push(`${pc(r)}, ${r.gap}ms: the taps came ${r.apart}ms apart`);
      if (quickOne && r.heading !== 'This feeling will pass.') badPill.push(`${pc(r)}: SOS pill twice, ${r.apart}ms apart: '${r.heading}'`);
      if (!quickOne && r.heading !== "You don't have to do this alone") badPill.push(`${pc(r)}: a tap on 'Get help' ${r.apart}ms after SOS opened: '${r.heading}'`);
    }
    for (const r of got.filter(r => r.kind === 'close')) {
      const quickOne = r.gap < GUARD;
      if (r.finger !== 'Close exercise') badClose.push(`${pc(r)}, ${r.ex}, ${r.gap}ms: under the finger at the second tap: ${r.finger}`);
      if (!kept(r)) badClose.push(`${pc(r)}, ${r.ex}, ${r.gap}ms: the taps came ${r.apart}ms apart`);
      if (r.heading) badClose.push(`${pc(r)}, ${r.ex}: SOS still open after 'Close SOS'`);
      if (quickOne && r.exercise !== r.ex) badClose.push(`${pc(r)}: 'Close SOS' twice, ${r.apart}ms apart, over ${r.ex}: ${r.exercise}`);
      if (!quickOne && r.exercise) badClose.push(`${pc(r)}: a tap on 'Close exercise' ${r.apart}ms after SOS closed: ${r.ex} still open`);
    }
    check(`A second tap on the SOS pill 80-500ms after the first (real taps, ${SIZES.length} phone and text sizes, Android's fonts) lands on 'Get help' and does not skip the breathing; 700ms after, 'Get help' opens`,
      badPill.length === 0 && got.filter(r => r.kind === 'pill').length === SIZES.length * GAPS.length && got.filter(r => r.kind === 'pill' && r.gap < GUARD && r.finger === 'Get help').length >= SIZES.length * 3,
      badPill.join('; '));
    check("A second tap on 'Close SOS' 80-500ms after the first lands on the exercise's 'Close exercise' and leaves the exercise open (running Box Breathing, Thought Labeling); 700ms after, it closes the exercise",
      badClose.length === 0 && got.filter(r => r.kind === 'close').length === 19, badClose.join('; '));
    const first = got.filter(r => r.kind === 'first');
    const late = first.filter(r => {
      if (r.what === 'close') return !(r.sos === 0 && r.last.what === 'Close SOS' && !r.last.held && r.exercise === (r.from || null));
      return !(r.sos === 1 && r.last.href === `tel:${r.what}` && !r.last.held);
    }).map(r => `${pc(r)}: ${r.what}${r.from ? ' from ' + r.from : ''} ${JSON.stringify(r)}`);
    check("'Close SOS', 'Call 988' and 'Call 911' take the first tap at once, 80ms after SOS opens (still sliding in): SOS closes, back onto the exercise it was opened from, and the calls' links are followed",
      late.length === 0 && first.length === 12, late.join('; '));
  }

  // ── The welcome screen (first run) has the SOS pill too
  {
    const page = await open(browser, 360, 640, errors, { settings: { onboarded: false } });
    await page.locator('.welcome-overlay').waitFor();
    const p = await page.evaluate(() => {
      const b = document.querySelector('.sos-fab');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      const words = document.querySelector('.welcome-scroll').getBoundingClientRect();
      return { pill: isPill(b), w: Math.round(r.width), h: Math.round(r.height), onTop: hit === b, clearOfWords: r.bottom <= words.top };
    });
    await page.screenshot({ path: `${OUT}/s05-welcome.png` });
    check('Welcome has the SOS pill, at least 48x48, on top, clear of its words', p && p.pill && p.w >= 48 && p.h >= 48 && p.onTop && p.clearOfWords, JSON.stringify(p));
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    check('SOS from Welcome opens over it, with Call 988', await page.locator('.welcome-overlay').count() === 0 && await page.locator('.sos-footer-btn').isVisible());
    await page.getByRole('button', { name: 'Close SOS' }).click();
    check('closing SOS goes back to Welcome', await page.locator('.welcome-overlay').isVisible() && await page.getByRole('button', { name: 'Get started' }).isVisible());
    await page.close();
  }

  // ── The SOS pill over the tabs, and the tab bar, at 100% and 200% (the pill on each tab, and on none
  //    of a tab's words or controls, is tabs.cjs's)
  for (const [w, k] of [[360, 1], [360, 2], [320, 2]]) {
    const page = await open(browser, w, 640, errors);
    await zoom(page, k);
    const m = await page.evaluate(() => {
      const fab = document.querySelector('.sos-fab');
      const f = fab.getBoundingClientRect();
      const nav = document.querySelector('.nav').getBoundingClientRect();
      const set = document.querySelector('.settings-btn').getBoundingClientRect();
      const hit = document.elementFromPoint((f.left + f.right) / 2, (f.top + f.bottom) / 2);
      // Each tab label's own ink, from its text node.
      const labels = [...document.querySelectorAll('.nav-tab')].map(t => {
        const r = document.createRange();
        r.selectNodeContents([...t.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()));
        const rects = [...r.getClientRects()];
        return { left: Math.min(...rects.map(x => x.left)), right: Math.max(...rects.map(x => x.right)), lines: rects.length };
      });
      const gaps = labels.slice(1).map((l, i) => Math.round(l.left - labels[i].right));
      return { pill: isPill(fab), onTop: hit === fab, w: Math.round(f.width), h: Math.round(f.height), fits: fab.scrollWidth <= fab.clientWidth,
        toSettings: Math.round(f.left - set.right), settingsBelow: set.top >= f.top - 1 && set.bottom <= f.bottom + 1, gaps, lines: labels.map(l => l.lines), navH: Math.round(nav.height) };
    });
    if (k === 2 && w === 360) await page.screenshot({ path: `${OUT}/s03-home-${w}-200.png` });
    check(`${w} wide, ${k * 100}%: over the tabs SOS is the pill in the top-right corner, on top, with 'SOS' inside it and Settings just before it`, m.pill && m.onTop && m.fits && m.w >= 48 && m.toSettings >= 8 && m.settingsBelow, JSON.stringify(m));
    // At 320 wide and 200% the four labels need nearly the whole width (in this machine's font; Android's
    // Roboto is narrower): they must not run into each other. Where there is room, they keep a gap.
    check(`${w} wide, ${k * 100}%: the tab labels ${w === 320 ? 'do not overlap' : 'keep apart'}`, m.gaps.every(g => g >= (w === 320 ? 0 : 6)), JSON.stringify(m));
    if (w === 360) check(`360 wide, ${k * 100}%: each tab label stays on one line`, m.lines.every(n => n === 1), JSON.stringify(m.lines));
    await page.close();
  }

  // ── The SOS pill on the overlays, and what opening SOS from them does
  {
    const page = await open(browser, 360, 640, errors);
    const pill = async () => page.evaluate(() => {
      const b = document.querySelector('.sos-fab');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return { pill: isPill(b), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), onTop: hit === b };
    });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    let p = await pill();
    check('Settings has the SOS pill, 48px tall, on top', p && p.pill && p.h >= 48 && p.w >= 48 && p.onTop, JSON.stringify(p));
    const dial = page.locator('#contact-dial');
    await dial.scrollIntoViewIfNeeded();
    check("Settings shows what SOS will dial under the contact's number", (await dial.textContent()).trim() === 'Will dial: +1 416 555 0199, then extension 2041', await dial.textContent());
    await page.screenshot({ path: `${OUT}/s04-settings-contact.png` });
    await page.getByRole('button', { name: 'Open Voice & sounds' }).click();
    await page.locator('.exercise-title', { hasText: 'Voice & sounds' }).waitFor();
    p = await pill();
    check('Voice & sounds has the SOS pill, on top', p && p.pill && p.onTop, JSON.stringify(p));
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    check('SOS from Voice & sounds closes it (and Settings behind it)', await page.locator('.exercise-overlay').count() === 1);
    await page.waitForTimeout(HELP_READY);
    await page.getByRole('button', { name: 'Get help' }).click();
    const contact = page.locator('.support-btn', { hasText: 'Call Sam' });
    check('the trusted contact is dialled with a pause before the extension', await contact.getAttribute('href') === 'tel:+14165550199,2041', await contact.getAttribute('href'));
    await page.screenshot({ path: `${OUT}/s05-sos-support.png` });
    await page.getByRole('button', { name: 'Close SOS' }).click();
    p = await pill();
    check('closing SOS lands on the tab, with the SOS pill back in its corner', p && p.pill && p.onTop && await page.locator('.exercise-overlay').count() === 0, JSON.stringify(p));
    await page.getByRole('button', { name: 'Meditate', exact: true }).click();
    await page.locator('.voice-card').click();
    await page.locator('.exercise-title', { hasText: 'Voice & sounds' }).waitFor();
    await page.getByRole('button', { name: 'Go back' }).click();
    check('Voice & sounds opened from Meditate afterwards goes back to Meditate, not Settings',
      await page.locator('.exercise-overlay').count() === 0 && await page.locator('.nav-tab.active', { hasText: 'Meditate' }).count() === 1);
    // 'Add API key' opens Settings at the key field; SOS from there, then Settings from Home: at its top.
    await page.getByRole('button', { name: 'Add API key' }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    await page.waitForTimeout(200);
    const atKey = await page.evaluate(() => document.querySelector('.exercise-overlay .exercise-scroll').scrollTop);
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    await page.getByRole('button', { name: 'Close SOS' }).click();
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    await page.waitForTimeout(200);
    const top = await page.evaluate(() => document.querySelector('.exercise-overlay .exercise-scroll').scrollTop);
    check('after SOS from Settings-at-the-key-field, Settings from Home opens at its top', atKey > 0 && top === 0, `${atKey} then ${top}`);
    await page.getByRole('button', { name: 'Go back' }).click();
    await page.evaluate(() => {
      localStorage.setItem('ac-checkins', JSON.stringify([{ id: '1', at: new Date().toISOString(), level: 9, focus: ['grounding'] }]));
    });
    await page.reload();
    await page.getByRole('button', { name: 'View check-in history' }).click();
    await page.locator('.exercise-title', { hasText: 'Check-in history' }).waitFor();
    p = await pill();
    check('Check-in history has the SOS pill, on top', p && p.pill && p.onTop, JSON.stringify(p));
    await page.close();
  }

  check('no page errors', errors.length === 0, errors.join('; '));
  console.log(results.join('\n'));
  await browser.close();
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log('FAILED', e.message.split('\n')[0]); process.exit(1); });
