const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
// SOS and the ways to it. The trusted contact on 'Get help' (src/lib/phone.ts, whose contract
// tests/web/dial.cjs checks): a number written as one number is dialled as written, with the same
// 'as written' text as Settings' 'Will dial'; anything else in the field gives no call link, only
// "Your trusted contact's number can't be called from here yet. Fix it in Settings." and no other
// warning; with no number, the tip to add one. In Settings, 'Will dial' or what to change, read out
// with the field, and nothing to put in the field's place (no 'Keep only …' or 'Use …' button, round
// 13: which digits are a note's can't be told from the text): the person types the number, the
// warning goes, 'Will dial' shows it, the focus stays in the field, and Get help then calls it. All
// inside the card at 320 and 360 wide at 100% and 200% text, a long number and the longest message
// included; with the keyboard up, the warning's first line comes into view above it as a number with
// a note is pasted. Also:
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
// help' too (with the same 'more below' line along its top, and its arrow, while the list of ways to
// reach someone goes on below it, and only then), the SOS pill is in the top-right corner of the tabs (clear of Home's Settings, 'SOS'
// inside it at any text size) and on Welcome, Settings, Check-in history and Voice & sounds, the tab
// labels keep apart at large text, opening SOS from those screens closes them cleanly, and
// opening it from an exercise pauses the exercise instead of letting it finish unseen. 'Sigh 1 of 3'
// is where it was before round 7 (that build, made from git) wherever the heading needs no room under
// its letters for the ring, and can be read wherever it could then. A quick second tap (real
// touchscreen taps, 80-500ms apart) on the SOS pill does not skip the breathing for 'Get help', nor
// one on 'Close SOS' close the exercise under it, nor one on 'Done' change anything in the exercise
// under it or give a text field focus; 700ms apart, each does what it says; and 'Close SOS', 'Call
// 988' and 'Call 911' take the first tap at once, also with SOS opened again at once. A quick second
// tap on 'I'm still really struggling' (150-400ms) follows none of the call or text links of 'Get
// help' that come under it, with a trusted contact and without, while 'Call 988' below and a link
// away from the answer, tapped 300ms after it, are followed at once; a quick double tap on grounding's
// Next goes on one prompt (700ms apart, two), and one on 'Skip breathing' or on the Continue of 'Make
// room for it' one step, at 200% text on short phones where the next step's 'Skip grounding' or 'I'm
// still really struggling' comes under the finger. A window made
// narrower while breathing, where only the room under the heading changes, has the 'more below' line
// as SOS opened at that size has it.
// Screenshots go to the folder given as the first argument, or to the system's temp folder.
const OUT = process.argv[2] || require('os').tmpdir();
const URL = process.env.APP_URL || 'http://localhost:4173/';
const ROOT = path.join(__dirname, '..', '..');
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);

// The message Settings shows for each kind of input that is not one number (tests/web/dial.cjs checks the choice).
const DIAL_SAYS = {
  two: 'This looks like two numbers. Keep one number here.',
  long: 'This is longer than one phone number. Keep one number here.',
  other: "SOS can't call this yet: use only digits, spaces, dashes and brackets, with + at the start.",
  ext: "SOS can't call this yet: put the extension last, with nothing after it, like 416-555-0199,2041.",
  slash: "SOS can't call this yet: write the number with a space in place of the /.",
  bracket: "SOS can't call this yet: a bracket is missing or extra. Check the ( and ) in the number.",
  short: 'A phone number needs at least 3 digits.',
};
// An extension's mark at the end with nothing after it (round 15): named as written, with an example
// the phone keypad can type.
const blankSay = (mark, like) => `SOS can't call this yet: nothing comes after ${mark} at the end. If there is an extension, put its digits after ${mark}, like ${like}. If not, take ${mark} out.`;
DIAL_SAYS.blankHash = blankSay('the #', '416-555-0199 #2041');
DIAL_SAYS.blankComma = blankSay('the comma', '416-555-0199,2041');
DIAL_SAYS.blankExt = blankSay('the ext', '416-555-0199 ext 2041');
// A note (words, letters, other marks): one sentence, then how to write an extension where digits
// end the field after a word or a mark, and how to type keypad letters where they may be the number's.
const noteSay = (ext = false, keypad = false) => "SOS can't call this yet: keep only the phone number here. Notes such as opening hours can go in the Name field."
  + (ext ? " If it has an extension, put a comma before the extension's digits, like 416-555-0199,2041." : '')
  + (keypad ? ' If letters are part of the number (1-800-273-TALK), type their keypad digits instead.' : '');
// Brackets that do not pair up, not the number's own (round 16): the one with no partner named, or
// 'its brackets', never asking for the other one.
const straySay = which => `SOS can't call this yet: ${which === 'both' ? "its brackets don't pair up" : `the ${which} has no ${which === '(' ? ')' : '('} to go with it`}. Check the number, and put any note, such as opening hours, in the Name field.`;
const hoursSay = g => `SOS can't call this yet: is "${g}" part of the number? If it's opening hours or a note, it can go in the Name field. If it's part of the number, write it with a space: ${g.replace(/[-.]/, ' ')}.`;
const CANT_CALL = "Your trusted contact's number can't be called from here yet. Fix it in Settings.";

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
// And for 600ms after SOS closes, the screen it closes back onto takes no tap but on the SOS pill (a
// quick second tap on 'Close SOS' or 'Done' is not meant for what is under it: see below), so a tap
// meant for that screen comes after.
const AFTER_CLOSE = 650;
// A step's buttons take no tap where the tap that moved SOS on to it was made for 450ms (a quick
// second tap is not meant for what comes there: see the double taps below), so a tap meant for the
// next step comes after.
const STEP_READY = 500;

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
      if (n > 1) { await page.waitForTimeout(STEP_READY); await page.getByRole('button', { name: 'Next', exact: true }).click(); }
    }
    check(`${pc}: Next stays in one place from grounding 5 to 1`, nextAt.every(y => y !== null && y === nextAt[0]), JSON.stringify(nextAt));
    await page.waitForTimeout(STEP_READY);
    await page.getByRole('button', { name: 'Skip grounding' }).click();
    await page.getByText('Make room for it').waitFor();
    await zoom(page, k);
    m = await sosStep(page);
    look('accept', m);
    if (k === 2) await page.screenshot({ path: `${OUT}/s03-sos-accept-${w}-200.png` });
    if (m.pans > 0 || !m.footerOnScreen) panned.push(`accept: ${JSON.stringify(m)}`);
    if (k === 2) check(`${pc}: grounding and 'Make room' fit the screen, with 988 in reach`, panned.length === 0, panned.join('; '));
    await page.waitForTimeout(STEP_READY);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByText('How are you now?').waitFor();
    await zoom(page, k);
    m = await sosStep(page);
    look('how are you now', m);
    check(`${pc}: all three answers to 'How are you now?' are in full view above the 988 footer`, m.options.length === 3 && m.options.every(Boolean), JSON.stringify(m.options));
    await page.waitForTimeout(STEP_READY);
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
    // (On the screen: SOS's unseen live node says the breath's name too, for a screen reader.)
    await page.locator('.sos-overlay > .exercise-overlay-inner').getByText('Top-up inhale').waitFor({ timeout: 6000 });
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
      await page.locator('.sos-overlay > .exercise-overlay-inner').getByText('Top-up inhale', { exact: true }).waitFor({ timeout: 8000 });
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

  // ── A window made narrower while breathing, where only the room under the heading's letters changes
  // (its padding, no content box): the 'more below' line is as on a fresh open at the new size (none,
  // 'Sigh 1 of 3' can be read), not left from the size before. 393x570 and 360x568 at 100%, made
  // 320 wide, in Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const breathe = async (w, h) => {
      const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
        window.speechSynthesis.speak = () => {};
        window.speechSynthesis.cancel = () => {};
      });
      await page.addInitScript(C.textZoomInit, 1);
      await page.addInitScript(AF.init, AF.css);
      await page.goto(URL);
      await page.locator('.nav').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.locator('.sos-fab').click();
      await page.locator('.sos-overlay > .exercise-overlay-inner').getByText('Sigh 1 of 3').waitFor();
      await page.waitForTimeout(700);
      return page;
    };
    const look = page => page.evaluate(() => {
      const sc = document.querySelector('.sos-overlay .exercise-scroll');
      return { room: sc.classList.contains('sos-head-room'), more: sc.classList.contains('sos-more'), ring: Math.round(sc.querySelector('.breathing-ring-wrap').getBoundingClientRect().height) };
    });
    const bad = [];
    for (const [from, to] of [[[393, 570], [320, 570]], [[360, 568], [320, 568]]]) {
      const page = await breathe(...from);
      const was = await look(page);
      await page.setViewportSize({ width: to[0], height: to[1] });
      await page.waitForTimeout(600);
      const now = await look(page);
      await page.close();
      const p2 = await breathe(...to);
      const fresh = await look(p2);
      await p2.close();
      if (!was.room || now.room) bad.push(`${from.join('x')} to ${to.join('x')}: the room under the heading did not change (${JSON.stringify([was, now])}): this check no longer checks anything`);
      if (JSON.stringify(now) !== JSON.stringify(fresh) || now.more) bad.push(`${from.join('x')} to ${to.join('x')}: ${JSON.stringify(now)}, opened at that size ${JSON.stringify(fresh)}`);
    }
    check("A window made narrower while breathing (393x570 and 360x568 to 320 wide, 100%, Android's fonts), where only the room under the heading changes: no 'more below' line, as when SOS is opened at that size",
      bad.length === 0, bad.join('; '));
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
      await page.locator('.sos-overlay > .exercise-overlay-inner').getByText('Sigh 1 of 3').waitFor();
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
      await page.waitForTimeout(STEP_READY);
      await ov.getByRole('button', { name: 'Skip grounding' }).click();
      await page.getByText('Make room for it').waitFor();
      await page.waitForTimeout(1900); // its lines come in
      await step('make room');
      await page.waitForTimeout(STEP_READY);
      await ov.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.waitForTimeout(STEP_READY);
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
      const tap = async name => { await page.waitForTimeout(STEP_READY); await ov.getByRole('button', { name, exact: true }).click(); };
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
      await page.waitForTimeout(STEP_READY);
      await ov.locator('.option-btn', { hasText: "I'm still really struggling" }).click();
      await page.getByText("You don't have to do this alone").waitFor();
      await look('get help, struggling');
      // Where that answer was, 'Get help' takes no tap for 670ms (see the double taps below), and
      // 'Breathe again', scrolled to, can come there.
      await page.waitForTimeout(300);
      await tap('Breathe again');
      await tap('Skip breathing');
      await tap('Skip grounding');
      await tap('Continue');
      await page.waitForTimeout(STEP_READY);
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

  // ── 'Get help' at 200% with a trusted contact: 988 still pinned, the contact's card shows the
  // number as it is written, and 911 comes straight after 988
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
    check("the trusted contact's card shows the number as it is written, then its extension", detail === '+1 (416) 555-0199, then extension 2041', detail);
    await page.close();
  }

  // ── 'Get help' says when its list goes on below (round 15: at 360x640 100% it ended between two
  //    cards with Hope for Wellness, the tip and 'Breathe again' below, and nothing said so): the
  //    same line as on the other steps, along the top of the 988 footer (3:1 on the page), with the
  //    down arrow at its right end on no letter, while a card, a button or a line of the list is not
  //    whole above the footer, and only then; gone at the end of the scroll. As it opens and scrolled
  //    to its end a little at a time, with a trusted contact and without, 320-432 wide, 85-200% text,
  //    in Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let shown = 0, none = 0, looks = 0;
    const look = (page, at) => page.evaluate(async at => {
      const sc = document.querySelector('.sos-overlay .exercise-scroll'), f = document.querySelector('.sos-overlay .sos-footer');
      if (at !== null) {
        sc.scrollTop = at;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      }
      const edge = sc.getBoundingClientRect().bottom;
      const atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1;
      const cut = [...sc.querySelectorAll('a, button')].filter(b => getComputedStyle(b).visibility === 'visible' && b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().bottom > edge + 1).map(b => b.textContent.trim().slice(0, 16));
      const all = window.__glyphs(sc);
      const lines = all.filter(g => g.base > edge + 0.5).map(g => g.ch).join('').slice(0, 16);
      const vee = window.__vee(f);
      const on = vee ? all.filter(g => g.b <= edge + 0.5 && window.__onVee(g, vee)).map(g => g.ch).join('') : '';
      const parse = c => c.match(/[\d.]+/g).map(Number);
      const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const line = parse(getComputedStyle(f).borderTopColor), bg = parse(getComputedStyle(f).backgroundColor);
      const contrast = line.length > 3 && line[3] < 1 ? 1 : (Math.max(lum(line), lum(bg)) + 0.05) / (Math.min(lum(line), lum(bg)) + 0.05);
      return { cue: f.classList.contains('sos-more'), contrast: Math.round(contrast * 100) / 100, arrow: !!vee, on, cut, lines, atEnd, max: sc.scrollHeight - sc.clientHeight };
    }, at);
    const RUNS = [];
    for (const [w, h, k] of [[360, 640, 1], [360, 740, 1], [393, 851, 1], [412, 915, 1], [320, 568, 1], [320, 640, 1.3], [360, 640, 2], [412, 915, 2], [393, 851, 0.85], [412, 915, 0.85], [432, 960, 0.9]])
      for (const contact of [false, true]) RUNS.push({ w, h, k, contact });
    const one = async ({ w, h, k, contact }) => {
      const storage = { 'ac-settings': { onboarded: true, ...(contact ? { contactName: 'Sam', contactPhone: '416-555-0199' } : {}) } };
      const c = await C.openScene(browser, { id: 'g', w, h, text: k }, { seed: { storage } });
      await c.page.addInitScript(AF.init, AF.css);
      await c.page.addInitScript(GLYPHS);
      const page = c.page, where = `${w}x${h} ${Math.round(k * 100)}%${contact ? ', with a contact' : ''}`;
      try {
        await page.goto(URL);
        await page.locator('.nav').waitFor();
        await page.evaluate(() => document.fonts.ready);
        await page.locator('.sos-fab').click();
        await page.waitForTimeout(HELP_READY);
        await page.locator('.sos-overlay .sos-help-btn').click();
        await page.getByText("You don't have to do this alone").waitFor();
        await page.waitForTimeout(400);
        const first = await look(page, null);
        if (w === 360 && h === 640 && k === 1 && !contact) await page.screenshot({ path: `${OUT}/s15-get-help-more-360-100.png` });
        const seen = [{ at: 'as it opens', ...first }];
        for (let y = 23; y < first.max + 23; y += 23) seen.push({ at: `scrolled to ${Math.min(y, first.max)}`, ...await look(page, Math.min(y, first.max)) });
        if (first.cue) shown++; else none++;
        for (const m of seen) {
          looks++;
          const want = !m.atEnd && (m.cut.length > 0 || m.lines.length > 0);
          if (m.cue !== want) wrong.push(`${where}, ${m.at}: the line ${m.cue}, but ${m.atEnd ? 'at the end' : `below: ${JSON.stringify([...m.cut, m.lines])}`}`);
          if (m.cue !== m.arrow) wrong.push(`${where}, ${m.at}: the line ${m.cue}, the arrow ${m.arrow}`);
          if (m.cue && m.contrast < 3) wrong.push(`${where}, ${m.at}: the line is ${m.contrast}:1 on the page`);
          if (m.on) wrong.push(`${where}, ${m.at}: the arrow is on '${m.on}'`);
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    for (let i = 0; i < RUNS.length; i += 6) await Promise.all(RUNS.slice(i, i + 6).map(one));
    check(`'Get help' says its list goes on below: the line along the 988 footer's top (3:1) with its down arrow on no letter while a card, a button or a line is not whole above the footer, and only then, gone at the end of the scroll (${RUNS.length} phones and text sizes, with a contact and without, ${looks} looks)`,
      wrong.length === 0 && shown >= 12 && none >= 4, `shown as it opens on ${shown}, not on ${none}; ${wrong.slice(0, 8).join('; ')}`);
  }

  // ── The trusted contact as saved, straight to 'Get help' without opening Settings, then in
  // Settings, at 100% and 200% text. A field that holds one number is dialled as written, with the
  // same text on 'Get help' as in 'Will dial'. Anything else (a name, hours, letters, a slash with
  // spaces, two numbers), saved by an earlier version or not, is not dialled: 'Get help' has no call
  // link for it and only says to fix it in Settings (988 and 911 as they are, no other warning), and
  // Settings shows no 'Will dial' but what is wrong, read out with the field, and no button in the
  // card ('Keep only …' and 'Use …' are gone, round 13, round 12's inputs that had one included).
  // Typing the number alone in the field then takes the warning away and 'Will dial' shows it, the
  // focus staying in the field, and Get help calls it. With no number, the tip.
  const GET_HELP_TIP = "Tip: add a trusted contact in Settings so they're one tap away here.";
  for (const [saved, href, said, plain = null, zooms = [1, 2]] of [
    // [as saved, tel: link (null: not dialled), 'Will dial: …' or what Settings says, the number then
    // typed in its place, the text sizes (100% and 200%, or 100% alone)]
    ['211 (United Way)', null, noteSay(), '211'],
    ['Mum (02) 9876 5432', null, noteSay(), '(02) 9876 5432'],
    ['9.00-17.00: 416 555 0199', null, noteSay(), '416 555 0199'],
    ['Cell #416-555-0199', null, noteSay(), '416-555-0199'],
    ['Lifeline 13 11 14', null, noteSay()],
    ['416-555-0199 ext 2041#', null, DIAL_SAYS.ext, '416-555-0199 ext 2041'],
    ['988 24 hours', null, noteSay(), '988'],
    ['416-555-0199, 24 hours', null, noteSay()],
    ['1 800 273 Talk (Lifeline)', null, noteSay(false, true), '1 800 273 8255'],
    ['211 (8:00-20:00)', null, noteSay()],
    ['*67 988', null, DIAL_SAYS.other],
    ['*988', null, DIAL_SAYS.other],
    ['(0049) 6221/12345', 'tel:0049622112345', 'Will dial: (0049) 6221/12345'],
    ['(011) 4567-8901', 'tel:01145678901', 'Will dial: (011) 4567-8901'],
    ['116 123 (24/7)', null, noteSay()],
    ['416-555-0199 24x7', null, noteSay()],
    ['06 12 34 56 78 Maman', null, noteSay()],
    ['416 555 0199 24 hours', null, noteSay()],
    ['06 12 34 56 78 x12', null, noteSay(true)],
    ['(11) 3456-7890 ramal 2041', null, noteSay(true)],
    ['416-555-0199 9-5', null, hoursSay('9-5')],
    ['416-555-0199 ext 2041 24/7', null, DIAL_SAYS.ext],
    ['1 800 273 Talk', null, noteSay(false, true)],
    ['1 800 4 A CHILD', null, noteSay(false, true)],
    ['1 800 273 Talk (8255)', null, noteSay(false, true)],
    ['Call or text 988, 24/7', null, noteSay()],
    ['13 Park Rd, 0412 345 678', null, noteSay()],
    ['0 61 51/12 34 56 Maman', null, noteSay()],
    ['0412 345 678, 02 9876 5432', null, DIAL_SAYS.two, '0412 345 678'],
    ['0 61 51/12 34 56', null, DIAL_SAYS.slash, '0 61 51 12 34 56'],
    ['416 555 0199 647 555 0123', null, DIAL_SAYS.long],
    // Round 14: a bracket missing or extra, an extension with no digits, one mark between the groups.
    ['(416 555-0199', null, DIAL_SAYS.bracket, '(416) 555-0199'],
    ['+1 (416) 555-0199)', null, DIAL_SAYS.bracket],
    ['416-555-0199 ext.', null, DIAL_SAYS.blankExt, '416-555-0199 ext 2041'],
    ['416 555 0199 #', null, DIAL_SAYS.blankHash],
    // Round 15: a note of digits in a bracket left open, the note's sentence (closing it would dial the
    // note too); an extension's digits before a mark at the end, told to put them after it.
    ['416-555-0199 (0900-1700', null, noteSay(), '416-555-0199'],
    ['988 (24', null, noteSay(), '988'],
    ['416.555.0199 9.00-17.00)', null, noteSay()],
    ['416-555-0199 2041#', null, DIAL_SAYS.blankHash, '416-555-0199 #2041'],
    ['416-555-0199 2041,', null, DIAL_SAYS.blankComma, '416-555-0199,2041'],
    ['+1\u00b7416\u00b7555\u00b70199', null, DIAL_SAYS.other],
    // Round 16: brackets that do not pair up in what is one number without them, not the number's own
    // (a bracket inside it, or one ')' after it): the bracket with no partner named. Opening hours
    // before a ')' keep the note's sentence, and the number's own bracket its own.
    ['416-555-(0199', null, straySay('('), '416-555-0199'],
    ['116 123)', null, straySay(')'), '116 123'],
    ['416-555-0199)', null, straySay(')'), '416-555-0199'],
    ['416 555) (0199', null, straySay('both'), null, [1]],
    ['416 555) 0199', null, straySay(')'), null, [1]],
    ['0412 (345 678', null, straySay('('), null, [1]],
    ['0800 (1111', null, straySay('('), null, [1]],
    ['13 11 14)', null, straySay(')'), null, [1]],
    ['911 988)', null, straySay(')'), null, [1]],
    ['988 24)', null, straySay(')'), null, [1]],
    ['0412 345 678)', null, straySay(')'), null, [1]],
    ['06221 12345)', null, straySay(')'), null, [1]],
    ['+55-11-93456-7890)', null, straySay(')'), null, [1]],
    ['02-8123-4567)', null, straySay(')'), null, [1]],
    ['416-555-0199 2041)', null, straySay(')'), null, [1]],
    ['416-555-0199 0900-1700)', null, noteSay(), null, [1]],
    ['9.00-17.00)', null, noteSay(), null, [1]],
    ['416) 555-0199', null, DIAL_SAYS.bracket, null, [1]],
    // Round 17: opening hours are times on the quarter hour, so a ')' after a number's dashed groups that
    // only look like times names the bracket too; a space before a ')' after an extension changes nothing
    // (the bracket's sentence, as without it). Hours on the quarter hour keep the note's sentence.
    ['0800-1111)', null, straySay(')'), '0800-1111'],
    ['0800-0113)', null, straySay(')'), null, [1]],
    ['+55 21 2234-1050)', null, straySay(')'), null, [1]],
    ['2234-1050)', null, straySay(')'), null, [1]],
    ['00 31 1012-0456)', null, straySay(')'), null, [1]],
    ['416-555-0199 ext. 2041 )', null, DIAL_SAYS.bracket, '416-555-0199 ext. 2041'],
    ['416-555-0199 x123 )', null, DIAL_SAYS.bracket, null, [1]],
    ['416-555-0199 #2041 )', null, DIAL_SAYS.bracket, null, [1]],
    ['+49 0151 12345678 ext 12 )', null, DIAL_SAYS.bracket, null, [1]],
    ['0900-1700)', null, noteSay(), null, [1]],
    ['8.30-16.30)', null, noteSay(), null, [1]],
    ['(00) 49 6221/12345', 'tel:0049622112345', 'Will dial: (00) 49 6221/12345'],
    ['(00-351) 912/345 678', 'tel:00351912345678', 'Will dial: (00-351) 912/345 678'],
    ['0470/12.34.56', 'tel:0470123456', 'Will dial: 0470/12.34.56'],
    ['0032 470/12.34.56', 'tel:0032470123456', 'Will dial: 0032 470/12.34.56'],
    ['0049 6221/12345', 'tel:0049622112345', 'Will dial: 0049 6221/12345'],
    ['416-555-0199 #2041', 'tel:4165550199,2041', 'Will dial: 416-555-0199, then extension 2041'],
    ['011 44 (0)20 7946 0958', 'tel:0114402079460958', 'Will dial: 011 44 (0)20 7946 0958'],
    ['+44 (0)20 7946 0958', 'tel:+442079460958', 'Will dial: +44 20 7946 0958'],
    ['011 482 0123', 'tel:0114820123', 'Will dial: 011 482 0123'],
    ['416-555-0199,,2,1', 'tel:4165550199,,2,1', 'Will dial: 416-555-0199, then extension 2,1'],
    ['416-555-0199 (ext. 2041)', 'tel:4165550199,2041', 'Will dial: 416-555-0199, then extension 2041'],
    ['\u0664\u0661\u0666 \u0665\u0665\u0665 \u0660\u0661\u0669\u0669', 'tel:4165550199', 'Will dial: \u0664\u0661\u0666 \u0665\u0665\u0665 \u0660\u0661\u0669\u0669'],
    ['\uff10\uff14\uff11\uff12\u00a0345\u2011678', 'tel:0412345678', 'Will dial: 0412 345-678'],
    ['', null, ''],
  ]) {
    for (const k of zooms) {
      const page = await open(browser, 360, 640, errors, { settings: { onboarded: true, contactName: 'Help line', contactPhone: saved } });
      await zoom(page, k);
      await page.locator('.sos-fab').click();
      await page.waitForTimeout(HELP_READY);
      await page.getByRole('button', { name: 'Get help' }).click();
      await page.getByText("You don't have to do this alone").waitFor();
      await zoom(page, k);
      const got = await page.locator('.sos-overlay').evaluate(o => {
        const card = [...o.querySelectorAll('.support-btn')].find(a => /Call Help line/.test(a.textContent));
        const captions = [...o.querySelectorAll('.caption-text')].map(c => c.textContent.trim());
        const links = [...o.querySelectorAll('a[href^="tel:"], a[href^="sms:"]')].map(a => a.getAttribute('href'));
        return { href: card ? card.getAttribute('href') : null, detail: card ? card.querySelector('.support-detail').textContent.trim() : null, captions, links,
          warned: /can't call this|isn't part of|part of the number|extension last|two numbers|longer than|use only digits|more than a phone number/.test(o.textContent) || !!document.querySelector('#contact-warn') };
      });
      await page.locator('.sos-overlay .support-list, .sos-overlay .caption-text').last().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${OUT}/s06-gethelp-${saved.replace(/\W+/g, '_') || 'none'}-${k * 100}.png` });
      const lines = ['tel:988', 'sms:988', 'tel:911'];
      check(href
        ? `a contact saved as '${saved}' dials ${href} from SOS > Get help at ${k * 100}%, its card showing what 'Will dial' shows, with no warning`
        : `a contact saved as '${saved || '(nothing)'}' has no call link on Get help at ${k * 100}%, ${saved ? 'only the line to fix it in Settings' : 'only the tip to add one'}, 988 and 911 as they are`,
      href ? got.href === href && `Will dial: ${got.detail}` === said && !got.captions.includes(CANT_CALL) && !got.captions.includes(GET_HELP_TIP) && !got.warned
        : got.href === null && JSON.stringify(got.captions) === JSON.stringify([saved ? CANT_CALL : GET_HELP_TIP]) && !got.warned && lines.every(l => got.links.includes(l))
          && got.links.every(l => lines.includes(l) || /^tel:1(?:800|855)/.test(l)),
      JSON.stringify(got));
      await page.getByRole('button', { name: 'Close SOS' }).click();
      await page.waitForTimeout(AFTER_CLOSE);
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
      await zoom(page, k);
      await page.getByRole('textbox', { name: 'Phone number' }).scrollIntoViewIfNeeded();
      const settingsNow = () => page.evaluate(() => {
        const d = document.querySelector('#contact-dial'), w = document.querySelector('#contact-warn');
        const input = document.querySelector('[aria-label="Phone number"]');
        const c = input.closest('.card').getBoundingClientRect();
        const inCard = e => { const r = e.getBoundingClientRect(); return r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.bottom <= c.bottom + 0.5; };
        const card = input.closest('.card');
        return { dial: d ? d.textContent.trim() : null, warn: w ? w.textContent : null, value: input.value,
          buttons: [...card.querySelectorAll('button, [role="button"]')].map(b => b.textContent.trim()), offers: /Keep only|\bUse\b/.test(card.textContent),
          inCard: (!d || inCard(d)) && (!w || inCard(w)), shown: d ? d.querySelector('strong').textContent : null,
          focused: document.activeElement === input, describedBy: input.getAttribute('aria-describedby'), pageWider: document.documentElement.scrollWidth - innerWidth };
      });
      const m = await settingsNow();
      await page.screenshot({ path: `${OUT}/s06-settings-${saved.replace(/\W+/g, '_') || 'none'}-${k * 100}.png` });
      check(`Settings at ${k * 100}%: '${saved || '(nothing)'}' ${!saved ? 'says nothing under the field' : href ? `says "${said}", no warning` : 'shows no "Will dial", says what is wrong'}, inside its card, read out with the field, and offers nothing in its place (no button in the card)`,
        (!saved ? m.dial === null && m.warn === null && m.describedBy === null
          : href ? m.dial === said && m.warn === null && m.describedBy === 'contact-dial'
            : m.dial === null && m.warn === said && m.describedBy === 'contact-warn')
        && m.buttons.length === 0 && !m.offers && m.inCard && m.pageWider <= 0, JSON.stringify(m));
      if (plain) {
        // The person types the number alone in the field: the warning goes, 'Will dial' shows it, the
        // focus stays in the field (nothing moves it), and Get help then calls it.
        const field = page.getByRole('textbox', { name: 'Phone number' });
        await field.click();
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.insertText(plain);
        await page.waitForTimeout(100);
        const after = await settingsNow();
        check(`Settings at ${k * 100}%: typing '${plain}' in place of '${saved}' takes the warning away and 'Will dial' shows it, the focus still in the field, no button in the card`,
          after.value === plain && after.dial === `Will dial: ${after.shown}` && after.warn === null && after.buttons.length === 0
            && after.focused && after.describedBy === 'contact-dial' && after.pageWider <= 0, JSON.stringify(after));
        await page.getByRole('button', { name: 'Go back' }).click();
        await page.locator('.sos-fab').click();
        await page.waitForTimeout(HELP_READY);
        await page.getByRole('button', { name: 'Get help' }).click();
        await page.getByText("You don't have to do this alone").waitFor();
        const call = await page.locator('.sos-overlay').evaluate(o => {
          const card = [...o.querySelectorAll('.support-btn')].find(a => /Call Help line/.test(a.textContent));
          return { href: card ? card.getAttribute('href') : null, detail: card ? card.querySelector('.support-detail').textContent.trim() : null,
            captions: [...o.querySelectorAll('.caption-text')].map(c => c.textContent.trim()) };
        });
        const digits = plain.replace(/ ?(?:ext|#) ?/, ',').replace(/[^\d,]/g, '');
        check(`after that, SOS > Get help at ${k * 100}% calls '${plain}' (tel:${digits}, its card showing what 'Will dial' showed), with no line to fix it`,
          call.href === `tel:${digits}` && call.detail === after.shown && !call.captions.includes(CANT_CALL), JSON.stringify(call));
      }
      await page.close();
    }
  }

  // ── Round 15 (r15-04): the extension advice names a mark the phone keypad has ('ext' it has not).
  // With '416-555-0199 ramal 2041' saved, Settings says to put a comma before the extension's digits;
  // typing ',' in place of 'ramal ' (the word and its space selected, then the key) gives 'Will dial:
  // 416-555-0199, then extension 2041', and Get help calls tel:4165550199,2041.
  for (const k of [1, 2]) {
    const page = await open(browser, 360, 640, errors, { settings: { onboarded: true, contactName: 'Help line', contactPhone: '416-555-0199 ramal 2041' } });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    await zoom(page, k);
    const field = page.getByRole('textbox', { name: 'Phone number' });
    await field.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => document.querySelector('#contact-warn')?.textContent ?? null);
    await field.click();
    await field.evaluate(el => { const i = el.value.indexOf('ramal '); el.setSelectionRange(i, i + 'ramal '.length); });
    await page.keyboard.type(',');
    await page.waitForTimeout(150);
    const after = await page.evaluate(() => ({ value: document.querySelector('[aria-label="Phone number"]').value,
      dial: document.querySelector('#contact-dial')?.textContent.trim() ?? null, warn: document.querySelector('#contact-warn')?.textContent ?? null }));
    await page.getByRole('button', { name: 'Go back' }).click();
    await page.locator('.sos-fab').click();
    await page.waitForTimeout(HELP_READY);
    await page.getByRole('button', { name: 'Get help' }).click();
    await page.getByText("You don't have to do this alone").waitFor();
    const call = await page.locator('.sos-overlay').evaluate(o => {
      const card = [...o.querySelectorAll('.support-btn')].find(a => /Call Help line/.test(a.textContent));
      return card ? { href: card.getAttribute('href'), detail: card.querySelector('.support-detail').textContent.trim() } : null;
    });
    check(`Settings at ${k * 100}%: '416-555-0199 ramal 2041' is told to put a comma before the extension's digits (a key the phone keypad has); typing ',' in place of 'ramal ' gives 'Will dial: 416-555-0199, then extension 2041', and Get help then calls tel:4165550199,2041`,
      before === noteSay(true) && after.value === '416-555-0199 ,2041' && after.dial === 'Will dial: 416-555-0199, then extension 2041' && after.warn === null
        && !!call && call.href === 'tel:4165550199,2041' && call.detail === '416-555-0199, then extension 2041', JSON.stringify({ before, after, call }));
    await page.close();
  }

  // ── Typing in Settings: 'Will dial' and what to change follow the field as it changes, and so does
  // what the field is read out with; the Name field is not touched. (Round 14: '41', which more typing
  // may still make one number, says nothing while it is typed, and what is wrong a second after.)
  {
    const page = await open(browser, 360, 640, errors);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    const field = page.getByRole('textbox', { name: 'Phone number' });
    const seen = [];
    for (const [typed, wait] of [['416-555-0199 (Mon-Fri 9-5)', 0], ['416-555-0199 (Mon-Fri)', 0], ['12 Health', 0], ['41', 0], ['41', 1100], ['416-555-0199', 0], ['', 0], ['+1 (416) 555-0199 ext. 2041', 0]]) {
      if (wait) await page.waitForTimeout(wait);
      else await field.fill(typed);
      seen.push(await page.evaluate(() => ({
        dial: document.querySelector('#contact-dial')?.textContent.trim() ?? null, warn: document.querySelector('#contact-warn')?.textContent ?? null,
        buttons: [...document.querySelector('[aria-label="Phone number"]').closest('.card').querySelectorAll('button')].map(b => b.textContent),
        describedBy: document.querySelector('[aria-label="Phone number"]').getAttribute('aria-describedby'),
        name: document.querySelector('[aria-label="Name"]').value,
      })));
    }
    const want = [
      { dial: null, warn: noteSay(), describedBy: 'contact-warn' },
      { dial: null, warn: noteSay(), describedBy: 'contact-warn' },
      { dial: null, warn: noteSay(), describedBy: 'contact-warn' },
      { dial: null, warn: null, describedBy: null },
      { dial: null, warn: 'A phone number needs at least 3 digits.', describedBy: 'contact-warn' },
      { dial: 'Will dial: 416-555-0199', warn: null, describedBy: 'contact-dial' },
      { dial: null, warn: null, describedBy: null },
      { dial: 'Will dial: +1 (416) 555-0199, then extension 2041', warn: null, describedBy: 'contact-dial' },
    ];
    check("Settings: as the number is typed, 'Will dial' or what is wrong follows it ('41' saying nothing while it is typed, and that it needs 3 digits a second later), and the field is read out with whichever shows; no button comes up in the card ('416-555-0199 (Mon-Fri)' had 'Keep only 416-555-0199' in round 12); nothing changes the field but typing; the Name field stays as it was",
      seen.every((s, i) => s.dial === want[i].dial && s.warn === want[i].warn && s.buttons.length === 0 && s.describedBy === want[i].describedBy && s.name === 'Sam'), JSON.stringify(seen));
    await page.close();
  }

  // ── Round 14: typing a number a key at a time, Settings says nothing is wrong on the way where more
  // typing may still make it one number (fewer than 3 digits, a '(' still open, an extension's mark or
  // word waiting for its digits): not until a second goes by with no typing, or the field is left.
  // What more typing can't mend ('416 555 0199 M…') shows at once. Enter puts the keyboard away, and
  // a line break pasted in is a space.
  {
    const page = await open(browser, 360, 640, errors, { settings: { onboarded: true, contactName: 'Sam', contactPhone: '' } });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    const field = page.getByRole('textbox', { name: 'Phone number' });
    await field.scrollIntoViewIfNeeded();
    // Each sentence of what is wrong as it comes up (or goes: null), with the field's value then.
    await page.evaluate(() => {
      window.__said = [];
      let last = null;
      new MutationObserver(() => {
        const w = document.querySelector('#contact-warn'), say = w ? w.textContent : null;
        if (say !== last) window.__said.push({ say, value: document.querySelector('[aria-label="Phone number"]').value });
        last = say;
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    const now = () => page.evaluate(() => {
      const f = document.querySelector('[aria-label="Phone number"]');
      return { said: window.__said.splice(0), value: f.value, focused: document.activeElement === f, describedBy: f.getAttribute('aria-describedby'),
        warn: document.querySelector('#contact-warn')?.textContent ?? null, dial: document.querySelector('#contact-dial')?.textContent.trim() ?? null };
    });
    const clear = async () => {
      await field.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('Backspace');
      await page.waitForTimeout(1200);
      await now();
    };
    const wrong = [];
    for (const [typed, delay, dial] of [['(416) 555-0199', 150, 'Will dial: (416) 555-0199'], ['416-555-0199 ext 12', 150, 'Will dial: 416-555-0199, then extension 12'],
      ['+44 (0)20 7946 0958', 400, 'Will dial: +44 20 7946 0958'], ['+1 (416) 555-0199, 2041', 150, 'Will dial: +1 (416) 555-0199, then extension 2041'],
      ['0470/12.34.56', 150, 'Will dial: 0470/12.34.56'], ['(00) 49 6221/12345', 150, 'Will dial: (00) 49 6221/12345']]) {
      await clear();
      await page.keyboard.type(typed, { delay });
      await page.waitForTimeout(1300);
      const m = await now();
      if (m.said.length || m.value !== typed || m.dial !== dial || !m.focused) wrong.push(`${typed} (a key every ${delay}ms): ${JSON.stringify(m)}`);
    }
    check("Settings, typing a number a key at a time ('(416) 555-0199', '416-555-0199 ext 12', '+44 (0)20 7946 0958' slowly, '+1 (416) 555-0199, 2041', '0470/12.34.56', '(00) 49 6221/12345'): nothing is said to be wrong on the way, and 'Will dial' shows it at the end, the focus in the field",
      wrong.length === 0, wrong.join(' | '));
    const held = [];
    for (const [typed, say] of [['(416', DIAL_SAYS.bracket], ['416-555-0199 ext', DIAL_SAYS.blankExt], ['416-555-0199,', DIAL_SAYS.blankComma], ['41', DIAL_SAYS.short]]) {
      await clear();
      await page.keyboard.type(typed, { delay: 120 });
      await page.waitForTimeout(500);
      const soon = await now();
      await page.waitForTimeout(700);
      const later = await now();
      if (soon.said.length || soon.warn !== null || later.warn !== say || later.describedBy !== 'contact-warn' || !later.focused) held.push(`${typed}: ${JSON.stringify({ soon, later })}`);
    }
    // Typing on from there: the sentence goes while more typing may still mend it, and the number shows.
    await clear();
    await page.keyboard.type('(416', { delay: 120 });
    await page.waitForTimeout(1200);
    await now();
    await page.keyboard.type(') 555-0199', { delay: 120 });
    await page.waitForTimeout(300);
    const mended = await now();
    if (mended.warn !== null || mended.dial !== 'Will dial: (416) 555-0199') held.push(`'(416' then ') 555-0199': ${JSON.stringify(mended)}`);
    // Leaving the field says it at once.
    await clear();
    await page.keyboard.type('41', { delay: 120 });
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
    const left = await now();
    if (left.warn !== DIAL_SAYS.short || left.focused) held.push(`'41' then Tab: ${JSON.stringify(left)}`);
    check("Settings, typing: '(416', '416-555-0199 ext', '416-555-0199,' and '41' say nothing for half a second, and a second after the last key say what is wrong (a bracket missing, the extension's digits, 3 digits), read out with the field; typing ') 555-0199' after '(416' takes it away again and 'Will dial' shows the number; leaving the field with '41' in it says it at once",
      held.length === 0, held.join(' | '));
    await clear();
    await page.keyboard.type('416 555 0199 Mum', { delay: 120 });
    await page.waitForTimeout(200);
    const note = await now();
    check("Settings, typing '416 555 0199 Mum' a key at a time: what is wrong shows as soon as the 'M' is typed (more typing can't make it one number), not a second later",
      note.said.length === 1 && note.said[0].say === noteSay() && note.said[0].value === '416 555 0199 M' && note.warn === noteSay(), JSON.stringify(note));
    await clear();
    await page.keyboard.insertText('416 555\n0199');
    await page.waitForTimeout(100);
    const pasted = await now();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    const entered = await now();
    check("Settings: a line break pasted into the phone field is a space ('416 555 0199'), and Enter puts the keyboard away (the field is left, with no line break in it)",
      pasted.value === '416 555 0199' && pasted.dial === 'Will dial: 416 555 0199' && !entered.focused && entered.value === '416 555 0199', JSON.stringify({ pasted, entered }));
    await page.close();
  }

  // ── Round 17 (r17-05, the notes' AJ1): what the contact card says of the number reaches a screen
  // reader. One unseen status node (role status, aria-atomic) in the card, there from the start and the
  // same node throughout, says nothing as Settings opens; it is written as the warning shows, when the
  // typing stops for a second or the field is left, never at a key: the warning sentence, 'Will dial: …'
  // once the number can be called, nothing for an empty field; and only when it says something new.
  // At 360x640 at 100% and 200% text.
  for (const k of [1, 2]) {
    const page = await open(browser, 360, 640, errors, { settings: { onboarded: true, contactName: 'Sam', contactPhone: '416-555-0199' } });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    await zoom(page, k);
    const field = page.getByRole('textbox', { name: 'Phone number' });
    await field.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    // Every write to the status, with the time, the field's value and the visible warning then.
    const first = await page.evaluate(() => {
      const card = document.querySelector('[aria-label="Phone number"]').closest('.card');
      const all = card.querySelectorAll('[role="status"]'), st = all[0];
      window.__status = { node: st, writes: [], t0: performance.now(), lastKey: 0 };
      document.querySelector('[aria-label="Phone number"]').addEventListener('input', () => { window.__status.lastKey = Math.round(performance.now() - window.__status.t0); });
      if (st) new MutationObserver(() => window.__status.writes.push({ at: Math.round(performance.now() - window.__status.t0), text: st.textContent,
        value: document.querySelector('[aria-label="Phone number"]').value, warn: document.querySelector('#contact-warn')?.textContent ?? null,
        dial: document.querySelector('#contact-dial')?.textContent.trim() ?? null })).observe(st, { childList: true, characterData: true, subtree: true });
      const r = st ? st.getBoundingClientRect() : null;
      return { count: all.length, atomic: st && st.getAttribute('aria-atomic'), text: st ? st.textContent : null, hidden: !!r && r.width <= 1 && r.height <= 1 };
    });
    const writes = () => page.evaluate(() => window.__status.writes.splice(0));
    const now = () => page.evaluate(() => window.__status.node.textContent);
    const wrong = [];
    if (first.count !== 1 || first.atomic !== 'true' || first.text !== '' || !first.hidden) wrong.push(`as Settings opens: ${JSON.stringify(first)}`);
    const clear = async () => {
      await field.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('Backspace');
      await page.waitForTimeout(1300);
    };
    // Typed a key at a time (every 150ms): nothing written on the way; a second after the last key,
    // the warning, written as it shows.
    // (Emptied first: nothing to say, as at the start, so nothing is written.)
    await clear();
    let w = await writes();
    if (w.length) wrong.push(`clearing the field: ${JSON.stringify(w)}`);
    await page.keyboard.type('416-555-0199 mobile', { delay: 150 });
    const typedAt = await page.evaluate(() => window.__status.lastKey);
    const during = await writes();
    if (during.length) wrong.push(`while '416-555-0199 mobile' was typed: ${JSON.stringify(during)}`);
    await page.waitForTimeout(1300);
    w = await writes();
    if (w.length !== 1 || w[0].text !== noteSay() || w[0].warn !== noteSay() || w[0].at - typedAt < 950) wrong.push(`a second after '416-555-0199 mobile': ${JSON.stringify(w)} (the last key at ${typedAt})`);
    // Mended, by taking ' mobile' away a key at a time: nothing at the keys; 'Will dial' after the pause.
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press('Backspace');
      await page.waitForTimeout(120);
    }
    const mid = await writes();
    if (mid.length) wrong.push(`while ' mobile' was taken away: ${JSON.stringify(mid)}`);
    await page.waitForTimeout(1300);
    w = await writes();
    if (w.length !== 1 || w[0].text !== 'Will dial: 416-555-0199' || w[0].dial !== 'Will dial: 416-555-0199') wrong.push(`a second after '416-555-0199': ${JSON.stringify(w)}`);
    // A key typed and taken away again: the same thing to say, so nothing is written.
    await page.keyboard.type('5', { delay: 0 });
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(1300);
    w = await writes();
    if (w.length) wrong.push(`a key typed and taken away: ${JSON.stringify(w)}`);
    // Left before the pause: written at once.
    await page.keyboard.type(' (24', { delay: 100 });
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
    w = await writes();
    if (w.length !== 1 || w[0].text !== noteSay() || w[0].warn !== noteSay()) wrong.push(`' (24' typed, then Tab at once: ${JSON.stringify(w)}`);
    // Emptied: nothing to say.
    await clear();
    w = await writes();
    if (w.length !== 1 || w[0].text !== '') wrong.push(`the field emptied: ${JSON.stringify(w)}`);
    const same = await page.evaluate(() => window.__status.node.isConnected && document.querySelector('[aria-label="Phone number"]').closest('.card').querySelector('[role="status"]') === window.__status.node);
    if (!same || (await now()) !== '') wrong.push(`the status node was replaced, or not empty at the end (${await now()})`);
    check(`Settings at ${k * 100}% (r17-05): one unseen status node in the contact card, there from the start, says nothing as Settings opens or at any key; a second after '416-555-0199 mobile' is typed it says the warning as the warning shows, 'Will dial: 416-555-0199' a second after it is mended, nothing new for a key typed and taken away, the warning at once when the field is left, and nothing once it is empty`,
      wrong.length === 0, wrong.join(' | '));
    await page.close();
  }

  // ── Round 14: the phone field shows all of what it holds, 1.15's saved notes too: a field that grows
  // a line at a time (no part of the value scrolled out of sight sideways or below), still asking for
  // the phone keypad, at 320, 360 and 412 wide and 100%, 130% and 200% text, in Android's fonts; the
  // empty field as high as the Name field (44px at 100%).
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const VALUES = ['+44 20 7946 0958 (mobile, evenings)', '1-800-273-TALK ask for Dr Montgomery-Fitzgerald', '416 555 0199 mobile', '416-555-0199 ramal 2041',
      '+1 (416) 555-0199 ext. 2041', '0011442079460958123,,20412041 Mum', 'Mum 416-555-0199, Dad 416-555-0200', '13 11 14 Lifeline (24/7, 365 days)', '06 12 34 56 78 Maman (soir)'];
    const wrong = [], names = [];
    let n = 0, nn = 0;
    // (Round 17, r17-05 and the notes' AJ2: the Name field, where the warning sends notes, shows all it
    // holds too, a line taller for each line it wraps onto; a short name as high as before, 44px at 100%.)
    const NAMES = ['Sam (mobile, evenings) ask for Dr Montgomery', 'Alexandra Montgomery-Fitzgerald'];
    for (const [w, h] of [[320, 640], [360, 640], [412, 915]]) for (const text of [1, 1.3, 2]) {
      const where = `${w}x${h} ${text * 100}%`;
      const c = await C.openScene(browser, { id: 'f', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: VALUES[0] } } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tap(page.getByRole('button', { name: 'Settings', exact: true }));
        await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
        await page.waitForTimeout(300);
        const field = page.getByRole('textbox', { name: 'Phone number' });
        const measure = () => page.evaluate(() => {
          const f = document.querySelector('[aria-label="Phone number"]'), name = document.querySelector('[aria-label="Name"]');
          const card = f.closest('.card').getBoundingClientRect(), r = f.getBoundingClientRect();
          return { tag: f.tagName, inputMode: f.inputMode, autocomplete: f.getAttribute('autocomplete'), enterKeyHint: f.enterKeyHint, maxLength: f.maxLength, value: f.value,
            sideways: f.scrollWidth - f.clientWidth, below: f.scrollHeight - f.clientHeight, h: Math.round(r.height * 10) / 10, nameH: Math.round(name.getBoundingClientRect().height * 10) / 10,
            inCard: r.left >= card.left - 0.5 && r.right <= card.right + 0.5, pageWider: document.documentElement.scrollWidth - innerWidth };
        });
        for (const v of VALUES) {
          if (v !== VALUES[0]) {
            await field.fill(v);
            await page.keyboard.press('Tab');
            await page.waitForTimeout(100);
          }
          const m = await measure();
          n++;
          if (m.tag !== 'TEXTAREA' || m.inputMode !== 'tel' || m.autocomplete !== 'tel' || m.enterKeyHint !== 'done' || m.maxLength !== 48 || m.value !== v
            || m.sideways > 0 || m.below > 1 || !m.inCard || m.pageWider > 0) wrong.push(`${where} '${v}'${v === VALUES[0] ? ' (as saved)' : ''}: ${JSON.stringify(m)}`);
        }
        await field.fill('');
        await page.keyboard.press('Tab');
        await page.waitForTimeout(100);
        const empty = await measure();
        if (Math.abs(empty.h - empty.nameH) > 0.5 || (text === 1 && Math.round(empty.h) !== 44)) wrong.push(`${where} empty: ${JSON.stringify(empty)}`);
        const name = page.getByRole('textbox', { name: 'Name', exact: true });
        for (const v of [...NAMES, 'Mum']) {
          await name.fill(v);
          await page.keyboard.press('Tab');
          await page.waitForTimeout(100);
          const m = await page.evaluate(() => {
            const f = document.querySelector('[aria-label="Name"]'), card = f.closest('.card').getBoundingClientRect(), r = f.getBoundingClientRect();
            return { tag: f.tagName, value: f.value, maxLength: f.maxLength, enterKeyHint: f.enterKeyHint, placeholder: f.placeholder,
              sideways: f.scrollWidth - f.clientWidth, below: f.scrollHeight - f.clientHeight, h: Math.round(r.height * 10) / 10,
              inCard: r.left >= card.left - 0.5 && r.right <= card.right + 0.5, pageWider: document.documentElement.scrollWidth - innerWidth };
          });
          nn++;
          if (m.tag !== 'TEXTAREA' || m.value !== v || m.maxLength !== 60 || m.enterKeyHint !== 'next' || m.placeholder !== 'Name' || m.sideways > 0 || m.below > 1
            || !m.inCard || m.pageWider > 0 || (v === 'Mum' && (Math.abs(m.h - empty.h) > 0.5 || (text === 1 && Math.round(m.h) !== 44)))) names.push(`${where} '${v}': ${JSON.stringify(m)}`);
          if (w === 360 && text === 2 && v === NAMES[0]) {
            await name.scrollIntoViewIfNeeded();
            await page.screenshot({ path: `${OUT}/s07-settings-name-whole-360-200.png` });
          }
        }
        if (w === 360 && text === 2) {
          await field.fill(VALUES[0]);
          await page.keyboard.press('Tab');
          await field.scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${OUT}/s07-settings-field-whole-360-200.png` });
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      } finally {
        await c.context.close();
      }
    }
    check(`Settings' phone field shows all it holds (${n} values: 1.15's saved notes such as '+44 20 7946 0958 (mobile, evenings)', '1-800-273-TALK ask for Dr Montgomery-Fitzgerald', '416-555-0199 ramal 2041'; at 320, 360 and 412 wide, 100%, 130% and 200% text, Android's fonts): it grows a line at a time, nothing scrolled out of sight sideways or below, inside its card; it still asks for the phone keypad (inputmode tel, autocomplete tel, Enter 'done', 48 characters at most); empty, it is as high as the Name field, 44px at 100%`,
      n === 81 && wrong.length === 0, wrong.join(' | '));
    check(`Settings' Name field shows all it holds (r17-05: ${nn} values, '${NAMES.join("' and '")}' and 'Mum', at 320, 360 and 412 wide, 100%, 130% and 200% text, Android's fonts): a field that grows a line at a time, nothing out of sight sideways or below, inside its card, 60 characters at most, Enter 'next'; 'Mum' as high as the empty phone field, 44px at 100%`,
      nn === 27 && names.length === 0, names.join(' | '));
  }

  // ── Round 17 (AJ2): Enter in the Name field goes on to the phone number; a line break pasted into it is
  // a space; the name is kept as typed.
  {
    const page = await open(browser, 360, 640, errors, { settings: { onboarded: true, contactName: '', contactPhone: '416-555-0199' } });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    const name = page.getByRole('textbox', { name: 'Name', exact: true });
    await name.scrollIntoViewIfNeeded();
    await name.click();
    await page.keyboard.insertText('Sam\nmobile');
    await page.waitForTimeout(100);
    const pasted = await name.inputValue();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    const after = await page.evaluate(() => ({ focused: document.activeElement.getAttribute('aria-label'), name: document.querySelector('[aria-label="Name"]').value,
      saved: JSON.parse(localStorage.getItem('ac-settings')).contactName }));
    check("Settings: a line break pasted into the Name field is a space ('Sam mobile'), Enter goes on to the phone number with no line break added, and the name is saved as typed",
      pasted === 'Sam mobile' && after.focused === 'Phone number' && after.name === 'Sam mobile' && after.saved === 'Sam mobile', JSON.stringify({ pasted, after }));
    await page.close();
  }

  // ── Typing in Settings with the keyboard up. The stand-in for the keyboard: the field tapped (a real
  //    touchscreen tap) where it is, the window then made 53% as high, the field brought into view as
  //    Chrome does (centred if it is out of view); or the field left just above the keyboard, as a
  //    phone that brings it only just into view does. Then '416 555 0199 mobile' is pasted. The
  //    warning's first line is in view above the keyboard and the field's top is still under the top
  //    bar; more typing then moves nothing (round 14: but where the field, which grows with what is in
  //    it, takes a new line, the phone shows that line, the field's bottom staying where it was: the
  //    screen moves up by just the new line, and the app adds nothing). Also on a phone whose own scrolling leaves no room under the
  //    field (the scroller's scroll-padding taken away): the app brings that line into view itself,
  //    by just what it takes. At 360x640 at 100% and 200% text, the field tapped near the bottom, in
  //    the middle and near the top of the screen, and just above the keyboard at 412x915 and 320x568
  //    at 200%, in Android's fonts. (The rest of the warning is not asked for: at large text it can't
  //    be in view with the field; it is there once the keyboard is put away.)
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let n = 0;
    const cases = [];
    for (const [w, h, text] of [[360, 640, 1], [360, 640, 2]]) for (const at of ['bottom', 'middle', 'top', 'edge']) cases.push([w, h, text, at]);
    for (const [w, h, text] of [[412, 915, 2], [320, 568, 2]]) cases.push([w, h, text, 'edge']);
    for (const [w, h, text, at] of cases) for (const room of [true, false]) {
      const c = await C.openScene(browser, { id: 'k', w, h, text }, { seed: { storage: { 'ac-settings': { onboarded: true, contactName: 'Mum' } } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x${h}, ${text * 100}%, the field ${at === 'edge' ? 'just above the keyboard' : `tapped at the ${at}`}${room ? '' : ', no room left by the phone'}`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        if (!room) await page.addStyleTag({ content: '.settings-scroll { scroll-padding-bottom: 0 !important; }' });
        await s.tap(page.getByRole('button', { name: 'Settings', exact: true }));
        await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
        await page.waitForTimeout(300);
        await page.evaluate(at => {
          const f = document.querySelector('[aria-label="Phone number"]'), sc = f.closest('.exercise-scroll');
          const r = f.getBoundingClientRect(), v = sc.getBoundingClientRect();
          const want = at === 'bottom' ? v.bottom - 8 - r.height : at === 'top' ? v.top + 12 : (v.top + v.bottom - r.height) / 2;
          sc.scrollTop += r.top - want;
        }, at);
        await page.waitForTimeout(100);
        const box = await page.getByRole('textbox', { name: 'Phone number' }).boundingBox();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(100);
        await page.setViewportSize({ width: w, height: Math.round(h * 0.53) });
        await page.waitForTimeout(200);
        await page.evaluate(edge => {
          const f = document.activeElement;
          if (edge) f.closest('.exercise-scroll').scrollTop += f.getBoundingClientRect().bottom - (innerHeight - 2);
          else f.scrollIntoViewIfNeeded(true);
        }, at === 'edge');
        await page.waitForTimeout(100);
        const fieldAt = () => page.evaluate(() => document.querySelector('[aria-label="Phone number"]').getBoundingClientRect().top);
        const before = await fieldAt();
        await page.keyboard.insertText('416 555 0199 mobile');
        await page.waitForTimeout(200);
        const m = await page.evaluate(() => {
          const f = document.querySelector('[aria-label="Phone number"]'), warn = document.querySelector('#contact-warn');
          const r = document.createRange();
          if (warn) r.selectNodeContents(warn);
          const first = warn ? r.getClientRects()[0] : null;
          return { focused: document.activeElement === f, value: f.value, field: Math.round(f.getBoundingClientRect().top * 10) / 10,
            height: f.getBoundingClientRect().height, fieldBottom: f.getBoundingClientRect().bottom,
            bar: Math.round(document.querySelector('.exercise-top-bar').getBoundingClientRect().bottom * 10) / 10,
            line: first ? Math.round(first.bottom * 10) / 10 : null, view: Math.min(innerHeight, visualViewport.height), scroll: f.closest('.exercise-scroll').scrollTop };
        });
        await page.keyboard.insertText(', evenings');
        await page.waitForTimeout(200);
        const after = await page.evaluate(() => {
          const r = document.querySelector('[aria-label="Phone number"]').getBoundingClientRect();
          return { scroll: document.querySelector('.settings-scroll').scrollTop, height: r.height, bottom: r.bottom };
        });
        const later = after.scroll, grew = after.height - m.height;
        n++;
        const moved = before - m.field;
        // More typing: nothing moves, or, where the field took a new line, the screen goes up by no more
        // than that line, the field's bottom where it was.
        const typedOn = later === m.scroll || (grew > 1 && later - m.scroll > 0 && later - m.scroll <= grew + 0.5 && Math.abs(after.bottom - m.fieldBottom) <= 1);
        if (!m.focused || m.value !== '416 555 0199 mobile' || m.line === null || m.line > m.view + 0.5 || m.field < m.bar - 0.5 || !typedOn
          || (!room && moved > 1 && m.line < m.view - 12)) wrong.push(`${where}: ${JSON.stringify({ ...m, moved: Math.round(moved), later, grew, after })}`);
        if (at === 'edge' && room && w === 360) await page.screenshot({ path: `${OUT}/s07-settings-keyboard-${text * 100}.png` });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      } finally {
        await c.context.close();
      }
    }
    check(`Settings with the keyboard up (${n} cases: 360x640 at 100% and 200%, the field tapped near the bottom, middle and top, or left just above the keyboard, also at 412x915 and 320x568 at 200%; with the phone leaving room under the field and without): pasting '416 555 0199 mobile' brings the warning's first line into view above the keyboard, by just what that takes where the app does it, the field's top still under the top bar, and more typing moves nothing (where the field takes a new line, just that line, its bottom staying put)`,
      n === cases.length * 2 && wrong.length === 0, wrong.join(' | '));
  }

  // ── The card at 320 and 360 wide, at 100% and 200% text: the longest message (letters, with the
  // keypad sentence), a note with the extension sentence, an extension that can't be read, two
  // numbers, a long number with a note, the hours question, and the longest 'Will dial', inside the
  // card's padding, under the field, none of their words cut off, the page not wider than the
  // screen, and no button in the card (round 12 had one or two for some of these).
  for (const [w, k] of [[320, 1], [320, 2], [360, 1], [360, 2]]) {
    // [as saved, what shows]
    for (const [saved, kind] of [['1-800-273-TALK ask for Dr Montgomery-Fitzgerald', 'warn'], ['06 12 34 56 78 x12', 'warn'],
      ['416-555-0199 ext 2041#', 'warn'], ['+7 495 123 12-12', 'warn'], ['+44 (0) 20 7946 0958 or +1 (416) 555-0199 ext. 2041', 'warn'],
      ['0011442079460958123,,20412041 Mum', 'warn'], ['1 800 273 Talk (Lifeline)', 'warn'], ['0011442079460958123,,20412041', 'dial'], ['+1 (416) 555-0199 ext. 2041', 'dial']]) {
      const page = await open(browser, w, 640, errors, { settings: { onboarded: true, contactName: 'Alexandra Montgomery-Fitzgerald', contactPhone: saved } });
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
      await zoom(page, k);
      await page.locator(kind === 'warn' ? '#contact-warn' : '#contact-dial').scrollIntoViewIfNeeded();
      const m = await page.evaluate(() => {
        const x = document.querySelector('#contact-warn') || document.querySelector('#contact-dial');
        const input = document.querySelector('[aria-label="Phone number"]');
        const card = input.closest('.card'), c = card.getBoundingClientRect(), cs = getComputedStyle(card);
        const box = { left: c.left + parseFloat(cs.paddingLeft), right: c.right - parseFloat(cs.paddingRight), bottom: c.bottom - parseFloat(cs.paddingBottom) };
        const r = x.getBoundingClientRect();
        // Each line's box inside the element's: no word runs out past its right edge.
        const range = document.createRange();
        range.selectNodeContents(x);
        const runsOut = [...range.getClientRects()].some(l => l.right > r.right + 0.5 || l.left < r.left - 0.5);
        const buttons = [...card.querySelectorAll('button, [role="button"]')].map(b => b.textContent.trim());
        return { id: x.id, text: x.textContent, inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.bottom <= box.bottom + 0.5,
          whole: x.scrollWidth <= x.clientWidth + 1 && x.scrollHeight <= x.clientHeight + 1 && !runsOut,
          under: r.top >= input.getBoundingClientRect().bottom - 0.5, pageWider: document.documentElement.scrollWidth - innerWidth,
          describedBy: input.getAttribute('aria-describedby'), buttons };
      });
      await page.screenshot({ path: `${OUT}/s07-settings-contact-${kind}-${saved.length}-${w}-${k * 100}.png` });
      check(`Settings at ${w} wide, ${k * 100}%: '${saved}' ${kind === 'warn' ? 'says what to change' : "shows 'Will dial'"} under the field, inside its card, none of it cut off, and no button in the card`,
        m.id === (kind === 'warn' ? 'contact-warn' : 'contact-dial') && m.describedBy === m.id && m.inside && m.whole && m.under && m.pageWider <= 0
          && m.buttons.length === 0, JSON.stringify(m));
      await page.close();
    }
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
    await page.waitForTimeout(AFTER_CLOSE);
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
  // and for 600ms after SOS closes the app takes no tap but on the SOS pill, so the exercise (running
  // Box Breathing, or Thought Labeling) stays open; on SOS's 'Done' it lands on the exercise (Brief
  // Body Scan's 'Begin body scan', The Observer Self's Continue, a life area of Values Compass, a text
  // field of Coming Back to Now and of 5-4-3-2-1 Grounding), and nothing in it changes, and no field
  // takes focus (the keyboard would come up). 80 to 500ms between the taps; at 700ms apart the second
  // tap is meant, and does what it says. And 'Close SOS', 'Call 988' and 'Call 911' take the first
  // tap at once, 80ms after SOS opens (still sliding in): SOS closes (back onto the exercise it was
  // opened from), and the calls' links are followed, not held back; also with SOS opened again from
  // the pill 150ms after it closed (the pill taking that tap at once).
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const GAPS = [80, 150, 300, 500, 700];
    const GUARD = 600;
    const scene = async (w, h, k, settings = C.PHONE) => {
      const c = await C.openScene(browser, { id: 'x', w, h, text: k }, { seed: { storage: { 'ac-settings': settings } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c);
      await s.load();
      await c.page.evaluate(() => document.fonts.ready);
      // When each click lands, and on what (as it comes, before the app sees it); and whether it got
      // through the app (reached the window again, as it bubbles) with its link's way not held back
      // (the link not followed here, after that is known, so the page stays).
      await c.page.evaluate(() => {
        window.__clicks = [];
        addEventListener('click', e => {
          const b = e.target.closest && e.target.closest('button, a');
          window.__clicks.push({ at: e.timeStamp, what: b ? b.getAttribute('aria-label') || b.textContent.trim() : null, href: b && b.getAttribute('href'), reached: false, held: null });
        }, true);
        addEventListener('click', e => {
          const last = window.__clicks[window.__clicks.length - 1];
          if (last) Object.assign(last, { reached: true, held: e.defaultPrevented });
          const b = e.target.closest && e.target.closest('a');
          if (b && b.matches('a[href^="tel:"], a[href^="sms:"]')) e.preventDefault();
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
    // SOS's Done tapped twice, over an exercise: the exercise as it is just before the second tap,
    // and after it.
    const exerciseNow = page => page.evaluate(() => {
      const ov = document.querySelector('.exercise-modal'), f = document.activeElement;
      const sc = ov && ov.querySelector('.exercise-scroll');
      return {
        sos: !!document.querySelector('.sos-overlay'),
        exercise: ov?.querySelector('.exercise-title')?.textContent || null,
        words: sc ? sc.innerText.replace(/\s+/g, ' ') : null,
        chosen: ov ? [...ov.querySelectorAll('[aria-pressed=true], .selected')].map(e => e.textContent.trim()) : [],
        focus: f && f !== document.body ? `${f.tagName}${f.placeholder ? ': ' + f.placeholder : ''}` : null,
      };
    });
    const doneTwice = async ([w, h, k, ex, gap]) => {
      const { s, page, done } = await scene(w, h, k);
      await s.openExercise(ex);
      await s.wait(500);
      // Through SOS to 'You rode the wave.' (its own taps, made directly).
      const ov = page.locator('.sos-overlay');
      await page.locator('.sos-fab').evaluate(e => e.click());
      await s.text('This feeling will pass.'); await s.wait(HELP_READY);
      await s.btn('Skip breathing', ov).evaluate(e => e.click()); await s.wait(300);
      await s.btn('Skip grounding', ov).evaluate(e => e.click());
      await s.text('Make room for it'); await s.wait(2100);
      await s.btn('Continue', ov).evaluate(e => e.click());
      await s.text('How are you now?'); await s.wait(300);
      await ov.locator('.option-btn', { hasText: 'A little calmer' }).evaluate(e => e.click());
      await s.text('You rode the wave.'); await s.wait(700);
      const r = await s.btn('Done', ov).boundingBox();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      await page.evaluate(() => { window.__clicks = []; });
      const t0 = Date.now();
      await page.touchscreen.tap(x, y);
      const rest = gap - (Date.now() - t0);
      if (rest > 0) await page.waitForTimeout(rest);
      const before = await exerciseNow(page);
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(600);
      const after = await exerciseNow(page);
      const clicks = await page.evaluate(() => window.__clicks);
      await done();
      return { w, h, k, ex, gap, before, after, apart: clicks.length === 2 ? Math.round(clicks[1].at - clicks[0].at) : null };
    };
    // The first tap on 'Close SOS', 'Call 988' or 'Call 911', 80ms after the pill (from Home, or from
    // a running Box Breathing); with `again`, the pill tapped 150ms after 'Close SOS' was.
    const firstTap = async ([w, h, k, what, from, again]) => {
      const { s, page, done } = await scene(w, h, k);
      if (from) { await s.openExercise(from); await s.tap(s.btn('Begin', s.ov()), 'Begin'); await s.wait(600); }
      const r = await page.locator('.sos-fab').boundingBox();
      if (again) {
        await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
        await page.getByText('This feeling will pass.').waitFor();
        await s.wait(700);
        const x = await page.getByRole('button', { name: 'Close SOS' }).boundingBox();
        await page.touchscreen.tap(x.x + x.width / 2, x.y + x.height / 2);
        await page.waitForTimeout(150);
      }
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
      return { w, h, k, what, from, again: !!again, opacity: Math.round(t.opacity * 100) / 100, sos, exercise: m.exercise, pill: m.clicks[0], last, after: last.at - m.clicks[0].at };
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
      ...[[360, 640, 1], [360, 640, 2]].flatMap(([w, h, k]) => [['close'], ['close', 'Box Breathing'], ['988'], ['911']]
        .map(([what, from]) => () => firstTap([w, h, k, what, from, true]).then(r => ({ kind: 'first', ...r })))),
      ...[[360, 640, 1, 'Brief Body Scan'], [360, 640, 1.3, 'The Observer Self'], [360, 640, 1, 'Values Compass'], [360, 640, 1, 'Coming Back to Now'], [360, 640, 1, '5-4-3-2-1 Grounding']]
        .flatMap(([w, h, k, ex]) => [150, 300, 500, 700].map(gap => again(() => doneTwice([w, h, k, ex, gap]).then(r => ({ kind: 'done', ...r }))))),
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
    const badDone = [];
    for (const r of got.filter(r => r.kind === 'done')) {
      const quickOne = r.gap < GUARD, same = JSON.stringify(r.after) === JSON.stringify(r.before);
      if (!kept(r)) badDone.push(`${pc(r)}, ${r.ex}, ${r.gap}ms: the taps came ${r.apart}ms apart`);
      if (r.before.sos || r.before.exercise !== r.ex) badDone.push(`${pc(r)}, ${r.ex}: Done did not close SOS back onto the exercise: ${JSON.stringify(r.before)}`);
      if (quickOne && !same) badDone.push(`${pc(r)}: Done twice, ${r.apart}ms apart, over ${r.ex}: ${JSON.stringify(r.before)} became ${JSON.stringify(r.after)}`);
      if (!quickOne && (same || r.after.exercise !== r.ex)) badDone.push(`${pc(r)}: a tap on ${r.ex} ${r.apart}ms after SOS closed did nothing there (this check no longer checks anything): ${JSON.stringify(r.after)}`);
    }
    check("A second tap on SOS's 'Done' 150-500ms after the first changes nothing in the exercise it closes back onto (Brief Body Scan's 'Begin body scan', The Observer Self's Continue at 130%, Values Compass's life areas), and gives no text field focus (Coming Back to Now, 5-4-3-2-1 Grounding: no keyboard); 700ms after, it does what it says there",
      badDone.length === 0 && got.filter(r => r.kind === 'done').length === 20, badDone.join('; '));
    const first = got.filter(r => r.kind === 'first');
    const late = first.filter(r => {
      if (r.again && !(r.pill && r.pill.what && /^SOS/.test(r.pill.what) && r.pill.reached)) return true;
      if (r.what === 'close') return !(r.sos === 0 && r.last.what === 'Close SOS' && r.last.reached && !r.last.held && r.exercise === (r.from || null));
      return !(r.sos === 1 && r.last.href === `tel:${r.what}` && r.last.reached && !r.last.held);
    }).map(r => `${pc(r)}: ${r.what}${r.from ? ' from ' + r.from : ''}${r.again ? ', SOS opened again' : ''} ${JSON.stringify(r)}`);
    check("'Close SOS', 'Call 988' and 'Call 911' take the first tap at once, 80ms after SOS opens (still sliding in): SOS closes, back onto the exercise it was opened from, and the calls' links are followed; also when SOS is opened again from the pill 150ms after it closed, which takes that tap at once",
      late.length === 0 && first.length === 20, late.join('; '));

    // 'I'm still really struggling' tapped twice (the second tap on the same point, or 3,4px off), on
    // 'Get help' as it comes: whatever is then under the finger (Call 988, Text 988, the trusted
    // contact) is not followed, so neither the dialler nor messages opens unasked. With a trusted
    // contact and without one. 'Call 988' below, and a link of the list well away from where the
    // answer was, tapped 300ms after it, are followed at once.
    const SAM = { ...C.PHONE, contactName: 'Sam', contactPhone: '416-555-0199' };
    // Through SOS to 'How are you now?' (its own taps, made directly: no finger's tap to hold after).
    const toHowNow = async (s, page) => {
      const ov = page.locator('.sos-overlay');
      await page.locator('.sos-fab').evaluate(e => e.click());
      await s.text('This feeling will pass.'); await s.wait(HELP_READY);
      await s.btn('Skip breathing', ov).evaluate(e => e.click()); await s.wait(300);
      await s.btn('Skip grounding', ov).evaluate(e => e.click());
      await s.text('Make room for it'); await s.wait(300);
      await s.btn('Continue', ov).evaluate(e => e.click());
      await s.text('How are you now?'); await s.wait(700);
    };
    const linkAt = (page, x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('a')?.getAttribute('href') || null, [x, y]);
    const struggleTwice = async ([w, h, k, contact, gap, off]) => {
      const { s, page, done } = await scene(w, h, k, contact ? SAM : C.PHONE);
      await toHowNow(s, page);
      const r = await page.locator('.sos-overlay .option-btn', { hasText: "I'm still really struggling" }).boundingBox();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      await page.evaluate(() => { window.__clicks = []; });
      const t0 = Date.now();
      await page.touchscreen.tap(x, y);
      const rest = gap - (Date.now() - t0);
      if (rest > 0) await page.waitForTimeout(rest);
      const finger = await linkAt(page, x + off, y + off * 4 / 3);
      await page.touchscreen.tap(x + off, y + off * 4 / 3);
      await page.waitForTimeout(400);
      const m = await state(page);
      await done();
      return { w, h, k, contact, gap, finger, ...m, apart: m.clicks.length === 2 ? Math.round(m.clicks[1].at - m.clicks[0].at) : null };
    };
    // The answer, then 300ms later a call elsewhere: 'Call 988' below, or the list's link farthest from
    // where the answer was (and on screen above 'Call 988').
    const struggleThenCall = async ([w, h, k, contact, what]) => {
      const { s, page, done } = await scene(w, h, k, contact ? SAM : C.PHONE);
      await toHowNow(s, page);
      const r = await page.locator('.sos-overlay .option-btn', { hasText: "I'm still really struggling" }).boundingBox();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      await page.evaluate(() => { window.__clicks = []; });
      const t0 = Date.now();
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(150);
      const t = await page.evaluate(([what, x, y]) => {
        const mid = e => { const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, href: e.getAttribute('href') }; };
        if (what === 'footer') return mid(document.querySelector('.sos-footer a'));
        const foot = document.querySelector('.sos-footer').getBoundingClientRect().top;
        const top = document.querySelector('.sos-overlay .exercise-scroll').getBoundingClientRect().top;
        const all = [...document.querySelectorAll('.sos-overlay .exercise-scroll a')].map(mid).filter(m => m.y > top + 10 && m.y < foot - 10);
        all.sort((a, b) => Math.hypot(b.x - x, b.y - y) - Math.hypot(a.x - x, a.y - y));
        return all[0] ? { ...all[0], away: Math.round(Math.hypot(all[0].x - x, all[0].y - y)) } : null;
      }, [what, x, y]);
      const rest = 300 - (Date.now() - t0);
      if (rest > 0) await page.waitForTimeout(rest);
      if (t) await page.touchscreen.tap(t.x, t.y);
      await page.waitForTimeout(200);
      const m = await state(page);
      await done();
      return { w, h, k, contact, what, target: t, last: m.clicks[m.clicks.length - 1] || {}, after: m.clicks.length > 1 ? Math.round(m.clicks[m.clicks.length - 1].at - m.clicks[0].at) : null, count: m.clicks.length };
    };
    // A quick double tap on what moves SOS on a step: grounding's Next (it stays in one place from 5 to
    // 1), and, at large text on short phones, 'Skip breathing' (where 'Skip grounding' or Next comes)
    // and the Continue of 'Make room for it' (where 'I'm still really struggling' comes). One step,
    // not two; 700ms apart, Next goes on two prompts.
    const stepNow = page => page.evaluate(() => ({
      heading: document.querySelector('.sos-overlay .sos-heading')?.textContent || null,
      num: document.querySelector('.sos-overlay .sos-step-num')?.textContent || null,
    }));
    const stepTwice = async ([w, h, k, what, gap]) => {
      const { s, page, done } = await scene(w, h, k);
      const ov = page.locator('.sos-overlay');
      await page.locator('.sos-fab').evaluate(e => e.click());
      await s.text('This feeling will pass.'); await s.wait(HELP_READY);
      let b;
      if (what === 'skip') b = s.btn('Skip breathing', ov);
      else {
        await s.btn('Skip breathing', ov).evaluate(e => e.click()); await s.wait(400);
        if (what === 'next') b = s.btn('Next', ov);
        else {
          await s.btn('Skip grounding', ov).evaluate(e => e.click());
          await s.text('Make room for it'); await s.wait(600);
          b = s.btn('Continue', ov);
        }
      }
      const r = await b.boundingBox();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      await page.evaluate(() => { window.__clicks = []; });
      const t0 = Date.now();
      await page.touchscreen.tap(x, y);
      const rest = gap - (Date.now() - t0);
      if (rest > 0) await page.waitForTimeout(rest);
      const finger = await under(page, x, y);
      const between = await stepNow(page);
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(400);
      const m = await stepNow(page);
      const clicks = await page.evaluate(() => window.__clicks);
      await done();
      return { w, h, k, what, gap, finger, between, ...m, apart: clicks.length === 2 ? Math.round(clicks[1].at - clicks[0].at) : null };
    };
    const STEP_GUARD = 450, STRUGGLE_GUARD = 670;
    const keptBy = guard => r => r.apart !== null && (r.gap < guard ? r.apart < guard - 10 : r.apart > guard + 10);
    const again2 = (job, ok) => async () => { let r; for (let i = 0; i < 3 && !(r && ok(r)); i++) r = await job(); return r; };
    const jobs2 = [
      ...[[360, 640, 1], [412, 915, 2], [360, 640, 2], [320, 640, 1.3]].flatMap(([w, h, k]) => [true, false].flatMap(contact =>
        [[150, 0], [400, 0], [250, 3]].map(([gap, off]) => again2(() => struggleTwice([w, h, k, contact, gap, off]).then(r => ({ kind: 'struggle', ...r })), keptBy(STRUGGLE_GUARD))))),
      ...[[360, 640, 1], [412, 915, 2]].flatMap(([w, h, k]) => [true, false].flatMap(contact => ['footer', 'list']
        .map(what => () => struggleThenCall([w, h, k, contact, what]).then(r => ({ kind: 'call', ...r }))))),
      ...[[360, 640, 1], [360, 640, 2], [412, 915, 2], [320, 640, 1.3]].flatMap(([w, h, k]) => [150, 300, 700]
        .map(gap => again2(() => stepTwice([w, h, k, 'next', gap]).then(r => ({ kind: 'step', ...r })), keptBy(STEP_GUARD)))),
      ...[[320, 568, 2], [360, 592, 2]].flatMap(([w, h, k]) => ['skip', 'continue'].flatMap(what => [150, 300]
        .map(gap => again2(() => stepTwice([w, h, k, what, gap]).then(r => ({ kind: 'step', ...r })), keptBy(STEP_GUARD))))),
    ];
    const got2 = [];
    for (let i = 0; i < jobs2.length; i += 8) got2.push(...await Promise.all(jobs2.slice(i, i + 8).map(j => j())));
    const badStruggle = [];
    let onLink = 0;
    for (const r of got2.filter(r => r.kind === 'struggle')) {
      const where = `${pc(r)}, ${r.contact ? 'a contact' : 'no contact'}, ${r.gap}ms`;
      if (!keptBy(STRUGGLE_GUARD)(r)) badStruggle.push(`${where}: the taps came ${r.apart}ms apart`);
      if (r.heading !== "You don't have to do this alone") badStruggle.push(`${where}: 'I'm still really struggling' did not open Get help: '${r.heading}'`);
      if (/^(tel|sms):/.test(r.finger || '')) onLink++;
      const out = r.clicks.filter(c => /^(tel|sms):/.test(c.href || '') && c.reached && !c.held);
      if (out.length) badStruggle.push(`${where}: the second tap (on ${r.finger}) followed ${out.map(c => c.href).join(', ')}`);
    }
    check(`'I'm still really struggling' tapped twice 150-400ms apart (real touchscreen taps, the same point or 3,4px off; 360x640, 320x640 and 412x915 at 100-200%, with a trusted contact and without, Android's fonts): Get help opens, and the second tap, on ${onLink} of them on a call or text link, follows none (no dialler, no messages)`,
      badStruggle.length === 0 && got2.filter(r => r.kind === 'struggle').length === 24 && onLink >= 16, badStruggle.join('; '));
    const badCall = got2.filter(r => r.kind === 'call').filter(r => !(r.target && r.last.href === r.target.href && r.last.reached && !r.last.held && r.count === 2 && r.after < STRUGGLE_GUARD - 10 && (r.what === 'footer' || r.target.away >= 60)))
      .map(r => `${pc(r)}, ${r.contact ? 'a contact' : 'no contact'}, ${r.what}: ${JSON.stringify(r)}`);
    check("… and 'Call 988' below, or a call or text link of 'Get help' 60px or more from where the answer was, tapped 300ms after it, is followed at once", badCall.length === 0 && got2.filter(r => r.kind === 'call').length === 8, badCall.join('; '));
    const badStep = [];
    for (const r of got2.filter(r => r.kind === 'step')) {
      const where = `${pc(r)}, ${r.what}, ${r.gap}ms`;
      if (!keptBy(STEP_GUARD)(r)) { badStep.push(`${where}: the taps came ${r.apart}ms apart`); continue; }
      const want = r.what === 'next' ? { heading: null, num: r.gap < STEP_GUARD ? '4' : '3' }
        : r.what === 'skip' ? { heading: null, num: '5' } : { heading: 'How are you now?', num: null };
      if (r.heading !== want.heading || r.num !== want.num) badStep.push(`${where}: under the finger at the second tap ${r.finger}, then ${JSON.stringify({ heading: r.heading, num: r.num })}`);
      if (r.what === 'next' && r.finger !== 'Next') badStep.push(`${where}: under the finger at the second tap: ${r.finger} (this check no longer checks anything)`);
    }
    const covered = got2.filter(r => r.kind === 'step' && r.what !== 'next' && r.finger);
    check(`SOS: grounding's Next tapped twice 150-300ms apart goes on one prompt (5 to 4), 700ms apart two (real touchscreen taps, 320-412 wide, 100-200%, Android's fonts); a quick double tap on 'Skip breathing' or on the Continue of 'Make room for it' (320x568 and 360x592 at 200%, where the second lands on ${[...new Set(covered.map(r => r.finger))].join(', ')}) goes on one step`,
      badStep.length === 0 && got2.filter(r => r.kind === 'step').length === 20 && covered.length >= 4, badStep.join('; '));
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
      // Each tab label's own ink, as drawn (smaller where four do not fit, see tabs.cjs).
      const labels = [...document.querySelectorAll('.nav-tab')].map(t => {
        const r = document.createRange();
        r.selectNodeContents(t.querySelector('.nav-label'));
        const rects = [...r.getClientRects()];
        return { left: Math.min(...rects.map(x => x.left)), right: Math.max(...rects.map(x => x.right)), lines: rects.length };
      });
      const gaps = labels.slice(1).map((l, i) => Math.round(l.left - labels[i].right));
      return { pill: isPill(fab), onTop: hit === fab, w: Math.round(f.width), h: Math.round(f.height), fits: fab.scrollWidth <= fab.clientWidth,
        toSettings: Math.round(f.left - set.right), settingsBelow: set.top >= f.top - 1 && set.bottom <= f.bottom + 1, gaps, lines: labels.map(l => l.lines), navH: Math.round(nav.height) };
    });
    if (k === 2 && w === 360) await page.screenshot({ path: `${OUT}/s03-home-${w}-200.png` });
    check(`${w} wide, ${k * 100}%: over the tabs SOS is the pill in the top-right corner, on top, with 'SOS' inside it and Settings just before it`, m.pill && m.onTop && m.fits && m.w >= 48 && m.toSettings >= 8 && m.settingsBelow, JSON.stringify(m));
    // At 320 wide and 200% the four labels are wider than the bar with their gaps (in this machine's
    // font and in Android's): they are drawn smaller to keep apart, and 'Check-In' keeps to one line.
    check(`${w} wide, ${k * 100}%: the tab labels keep apart, 6px or more`, m.gaps.every(g => g >= 6), JSON.stringify(m));
    check(`${w} wide, ${k * 100}%: each tab label stays on one line`, m.lines.every(n => n === 1), JSON.stringify(m.lines));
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
    check("Settings shows what SOS will dial under the contact's number, as it is written", (await dial.textContent()).trim() === 'Will dial: +1 (416) 555-0199, then extension 2041', await dial.textContent());
    await page.screenshot({ path: `${OUT}/s04-settings-contact.png` });
    await page.getByRole('button', { name: 'Open Voice & sounds' }).click();
    await page.locator('.exercise-title', { hasText: 'Voice & sounds' }).waitFor();
    p = await pill();
    check('Voice & sounds has the SOS pill, on top', p && p.pill && p.onTop, JSON.stringify(p));
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    // (Round 17: SOS no longer closes Voice & sounds opened from Settings; it is kept under SOS.)
    const under = () => page.evaluate(() => {
      const layers = [...document.querySelectorAll('.app > .exercise-overlay')];
      const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      return { layers: layers.map(e => e.dataset.layer).join(','), onTop: !!hit && layers[layers.length - 1].contains(hit) };
    });
    let u = await under();
    check('SOS from Voice & sounds (opened from Settings) is over it, Voice & sounds kept under it, SOS seen on top', u.layers === 'voice,sos' && u.onTop, JSON.stringify(u));
    await page.waitForTimeout(HELP_READY);
    await page.getByRole('button', { name: 'Get help' }).click();
    const contact = page.locator('.support-btn', { hasText: 'Call Sam' });
    check('the trusted contact is dialled with a pause before the extension', await contact.getAttribute('href') === 'tel:+14165550199,2041', await contact.getAttribute('href'));
    await page.screenshot({ path: `${OUT}/s05-sos-support.png` });
    await page.getByRole('button', { name: 'Close SOS' }).click();
    p = await pill();
    u = await under();
    check('closing SOS shows Voice & sounds again, with the SOS pill back in its corner', p && p.pill && p.onTop && u.layers === 'voice' && u.onTop, JSON.stringify({ p, u }));
    await page.waitForTimeout(AFTER_CLOSE);
    await page.getByRole('button', { name: 'Go back' }).click();
    u = await under();
    check('back from it, Settings', u.layers === 'settings', JSON.stringify(u));
    // (A second tap where the first changed the screen is not taken at once: App.tsx.)
    await page.waitForTimeout(AFTER_CLOSE);
    await page.getByRole('button', { name: 'Go back' }).click();
    check('and back from that, the tab', await page.locator('.exercise-overlay').count() === 0);
    await page.getByRole('button', { name: 'Meditate', exact: true }).click();
    await page.locator('.voice-card').click();
    await page.locator('.exercise-title', { hasText: 'Voice & sounds' }).waitFor();
    await page.getByRole('button', { name: 'Go back' }).click();
    check('Voice & sounds opened from Meditate afterwards goes back to Meditate, not Settings',
      await page.locator('.exercise-overlay').count() === 0 && await page.locator('.nav-tab.active', { hasText: 'Meditate' }).count() === 1);
    // 'Add API key' opens Settings at the key field; SOS from there, closed: Settings again, still at
    // the key field; closed, then Settings from Home: at its top.
    await page.getByRole('button', { name: 'Add API key' }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    await page.waitForTimeout(200);
    const atKey = await page.evaluate(() => document.querySelector('.exercise-overlay .exercise-scroll').scrollTop);
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    await page.getByRole('button', { name: 'Close SOS' }).click();
    await page.waitForTimeout(AFTER_CLOSE);
    const stillAtKey = await page.evaluate(() => [...document.querySelectorAll('.app > .exercise-overlay')].map(e => `${e.dataset.layer}:${e.querySelector('.exercise-scroll').scrollTop}`).join(','));
    check('SOS from Settings-at-the-key-field, closed: Settings again, still at the key field', stillAtKey === `settings:${atKey}`, `${atKey} then ${stillAtKey}`);
    await page.getByRole('button', { name: 'Go back' }).click();
    await page.waitForTimeout(AFTER_CLOSE);
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
    await page.waitForTimeout(200);
    const top = await page.evaluate(() => document.querySelector('.exercise-overlay .exercise-scroll').scrollTop);
    check('after Settings-at-the-key-field (and SOS over it), Settings from Home opens at its top', atKey > 0 && top === 0, `${atKey} then ${top}`);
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
