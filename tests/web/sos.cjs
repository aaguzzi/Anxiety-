const { chromium } = require('playwright');
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
// SOS and the ways to it: the trusted contact dials the number that was meant (parseDial, checked
// directly: extensions however they are written, letters, any kind of dash or space, two numbers),
// every SOS step fits the screen at 200% text on a 320/360-wide phone (no sideways panning, the
// breathing circle and 988 on the first screen, 'Get help' a full-size target apart from 'Skip', each
// step's way on in full view above the one-line 988 footer, Next in one place from 5 to 1), the
// breathing step's words and 'Skip breathing' on the first screen at normal size, 988 pinned on 'Get
// help' too, the round SOS button clears the tab bar at any text size, the SOS pill is on Welcome,
// Settings, Check-in history and Voice & sounds, opening SOS from them closes them cleanly, and
// opening it from an exercise pauses the exercise instead of letting it finish unseen.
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
const DIALS = [
  ['+1 (416) 555-0199 ext. 2041', '+14165550199', '2041'],
  ['416-555-0199 x123', '4165550199', '123'],
  ['416 555 0199 x2041', '4165550199', '2041'],
  ['416-555-0199,2041', '4165550199', '2041'], // the dialer's own pause
  ['416-555-0199;2041', '4165550199', '2041'], // and wait
  ['416-555-0199 #2041', '4165550199', '2041'],
  ['514 555 0199 poste 12', '5145550199', '12'],
  ['+44 (0)20 7946 0958', '+442079460958', ''], // the trunk 0 is not dialled after +44
  ['+44 (0)7700 900123', '+447700900123', ''],
  ['+39 06 6982 1234', '+390669821234', ''], // a plain 0 is part of the number
  ['0412 345 678, 02 9876 5432', '0412345678', ''], // two numbers: the first
  ['0412 345 678 (mobile), 02 9876', '0412345678', ''],
  ['416-555-0199 or 905-555-0123', '4165550199', ''],
  ['416-555-0199 / 905-555-0123', '4165550199', ''],
  ['030/1234567', '0301234567', ''],
  ['(416) 555-0199', '4165550199', ''],
  ['+1 416 555 0199', '+14165550199', ''],
  ['Mum', '', ''],
  // An extension written out, however it is spelled
  ['416 555 0199 extension 2041', '4165550199', '2041'],
  ['416 555 0199 Extension2041', '4165550199', '2041'],
  ['416 555 0199 extn 2041', '4165550199', '2041'],
  ['416 555 0199 Ext #2041', '4165550199', '2041'],
  ['416 555 0199 ext-2041', '4165550199', '2041'],
  ['416 555 0199 ext no. 2041', '4165550199', '2041'],
  ['416 555 0199 x. 2041', '4165550199', '2041'],
  ['416 555 0199 Ext: 2041', '4165550199', '2041'],
  ['(416) 555-0199, ext. 22', '4165550199', '22'],
  ['+1 (416) 555-0199 extension 2041', '+14165550199', '2041'], // longer than the field's old 30 characters
  // Letters: the keys they are on, as the phone's dialer reads them; a word after a whole number is a note
  ['1-800-FLOWERS', '18003569377', ''],
  ['+1-800-FLOWERS', '+18003569377', ''],
  ['0800 FLOWERS', '08003569377', ''],
  ['1-800-GOT-JUNK', '18004685865', ''],
  ['0412 345 678 mob', '0412345678', ''],
  // Any dash or space from an e-mail signature, a web page or a document
  ['416\u2011555\u20110199', '4165550199', ''], // non-breaking hyphen
  ['416\u2013555\u20130199', '4165550199', ''], // en dash
  ['416\u2014555\u20140199', '4165550199', ''], // em dash
  ['(416) 555\u20120199', '4165550199', ''], // figure dash
  ['416\u2212555\u22120199', '4165550199', ''], // minus sign
  ['416\u00a0555\u00a00199', '4165550199', ''], // non-breaking spaces
  ['+1\u00a0416\u2011555\u20110199', '+14165550199', ''],
  ['416\u00ad555\u00ad0199', '4165550199', ''], // soft hyphens
  ['416\u200b555\u200b0199', '4165550199', ''], // zero-width spaces
  ['416_555_0199', '4165550199', ''],
  ['\uff14\uff11\uff16 555 0199', '4165550199', ''], // full-width digits
  ['+44\u2013(0)20 7946 0958', '+442079460958', ''],
  ['+61 (0)4 1234 5678', '+61412345678', ''],
  // Two numbers with only a space (or a spaced dash) between them
  ['07700900123 07700900124', '07700900123', ''],
  ['416-555-0199 416-555-0200', '4165550199', ''],
  ['0412 345 678 02 9876 5432', '0412345678', ''],
  ['416-555-0199 \u2013 905-555-0123', '4165550199', ''],
  ['416-555-0199 & 905-555-0123', '4165550199', ''],
];
const wrong = DIALS.filter(([raw, number, ext]) => { const d = phone.parseDial(raw); return d.number !== number || d.ext !== ext; })
  .map(([raw]) => `${raw} -> ${JSON.stringify(phone.parseDial(raw))}`);
check(`parseDial reads ${DIALS.length} ways of writing a number`, wrong.length === 0, wrong.join('; '));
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

  // ── At normal text size: the breathing step's words, the 911 warning and 'Skip breathing' on the
  // first screen, staying put from one breath to the next
  for (const w of [360, 320]) {
    const page = await open(browser, w, 640, errors);
    await page.locator('.sos-fab').click();
    await page.getByText('This feeling will pass.').waitFor();
    await page.waitForTimeout(400);
    const at = () => page.evaluate(() => {
      const box = s => document.querySelector(s).getBoundingClientRect();
      const skip = [...document.querySelectorAll('.sos-overlay button')].find(b => b.textContent.trim() === 'Skip breathing').getBoundingClientRect();
      return {
        footer: Math.round(box('.sos-footer').top), words: document.querySelector('.sos-overlay .breathing-phase-detail').textContent,
        wordsEnd: Math.round(box('.sos-overlay .breathing-phase-detail').bottom), caveatEnd: Math.round(box('.sos-caveat').bottom), skip: [Math.round(skip.top), Math.round(skip.bottom)],
        label: document.querySelector('.sos-overlay .breathing-phase-label').textContent,
      };
    });
    const first = await at();
    if (w === 360) await page.screenshot({ path: `${OUT}/s00-sos-breathe-360-100.png` });
    check(`${w} wide, 100%: 'Breathe with the circle…', the 911 warning and 'Skip breathing' are on the first screen, above 988`,
      /Breathe with the circle/.test(first.words) && first.wordsEnd <= first.footer && first.caveatEnd <= first.footer && first.skip[1] <= first.footer, JSON.stringify(first));
    await page.getByText('Top-up inhale').waitFor({ timeout: 6000 });
    const later = await at();
    check(`${w} wide, 100%: the words and 'Skip breathing' stay in place from one breath to the next`, later.skip[0] === first.skip[0] && later.words === first.words, `${JSON.stringify(first)} then ${JSON.stringify(later)}`);
    await page.close();
  }

  // ── 'Get help' at 200% with a trusted contact: 988 still pinned, the contact's card shows what is
  // dialled, and 911 comes straight after 988
  {
    const page = await open(browser, 360, 640, errors);
    await zoom(page, 2);
    await page.locator('.sos-fab').click();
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
      return { pill: b.classList.contains('sos-pill'), w: Math.round(r.width), h: Math.round(r.height), onTop: hit === b, clearOfWords: r.bottom <= words.top };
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

  // ── The round SOS button and the tab bar, at 100% and 200%
  for (const [w, k] of [[360, 1], [360, 2], [320, 2]]) {
    const page = await open(browser, w, 640, errors);
    await zoom(page, k);
    const m = await page.evaluate(() => {
      const fab = document.querySelector('.sos-fab');
      const f = fab.getBoundingClientRect();
      const nav = document.querySelector('.nav').getBoundingClientRect();
      // Each tab label's own ink, from its text node.
      const labels = [...document.querySelectorAll('.nav-tab')].map(t => {
        const r = document.createRange();
        r.selectNodeContents([...t.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()));
        const rects = [...r.getClientRects()];
        return { left: Math.min(...rects.map(x => x.left)), right: Math.max(...rects.map(x => x.right)), lines: rects.length };
      });
      const gaps = labels.slice(1).map((l, i) => Math.round(l.left - labels[i].right));
      return { above: Math.round(nav.top - f.bottom), w: Math.round(f.width), h: Math.round(f.height), fits: fab.scrollWidth <= fab.clientWidth, gaps, lines: labels.map(l => l.lines), navH: Math.round(nav.height) };
    });
    if (k === 2 && w === 360) await page.screenshot({ path: `${OUT}/s03-home-${w}-200.png` });
    check(`${w} wide, ${k * 100}%: the SOS circle sits clear above the tab bar and 'SOS' fits inside it`, m.above >= 12 && m.fits && m.w >= 58 && m.h >= 58, JSON.stringify(m));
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
      return { pill: b.classList.contains('sos-pill'), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), onTop: hit === b };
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
    await page.getByRole('button', { name: 'Get help' }).click();
    const contact = page.locator('.support-btn', { hasText: 'Call Sam' });
    check('the trusted contact is dialled with a pause before the extension', await contact.getAttribute('href') === 'tel:+14165550199,2041', await contact.getAttribute('href'));
    await page.screenshot({ path: `${OUT}/s05-sos-support.png` });
    await page.getByRole('button', { name: 'Close SOS' }).click();
    p = await pill();
    check('closing SOS lands on the tab, with the round SOS button back', p && !p.pill && await page.locator('.exercise-overlay').count() === 0, JSON.stringify(p));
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
