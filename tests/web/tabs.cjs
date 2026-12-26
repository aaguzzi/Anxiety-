const { chromium } = require('playwright');
const fs = require('fs');
// The tab screens and what they show of the person's own words:
// - typing on a tab: the bottom bar and the SOS pill step aside while the keyboard is up,
//   and the field and its button are in view; they come back when the keyboard is put away;
// - the person's own words (a link, an e-mail address) stay inside their cards at 320 wide;
// - meditations say in full when to use them, the person's own requests show three lines and
//   'Show more', and Delete/Keep get their own line; the person's own meditations come straight
//   after 'For right now' (the three newest, 'Show all'); the Voice & sounds card lines up;
// - check-in's first step and Welcome: at large text, Continue and 'Get started' show, or the screen
//   says it goes on below; scrolled to, they are held above the tab bar, never over the words; at
//   100% where they always were;
// - check-in: every step (each question, the results) opens at its top at large text, wherever the
//   step before was scrolled to; after a hard check-in, Open SOS and Call 988 are whole on the
//   results' first screen above the tab bar at 300-412 wide and 100-200% text; SOS is the pill in
//   the top-right corner there, on none of a step's words or controls as it opens, at any size; the
//   answers' words (and SOS's) stay inside their cards, unsplit, at 300-340 wide and 180-200% text,
//   going under the picture where the longest word does not fit beside it; a quick second tap (real
//   touchscreen taps 150-600ms apart) on Continue or an answer never answers the next question, nor
//   opens a practice from the results, nor one on Home's 'Do a check-in' sets a level, nor one on the
//   last answer after a hard check-in opens SOS, the dialer or messages from the help card that comes
//   there (every other tap on it is taken at once); '← Back' is in the top row, in view as each
//   question opens (a quick second tap on 'Close SOS' there does not take it, and a quick double tap
//   on it goes back one question); the phone's Back steps back a question, and from the first to the
//   level step, before it leaves; a check-in left part way by the tab bar is kept (the question it
//   was on, its answers and level) until it is saved or taken again; a note typed on the results is
//   saved without a tap as the field is left, as the results go and before 'Take the check-in again';
// - SOS on the four tabs: the same pill in the same top-right corner, on none of a tab's words or
//   controls as it opens at 100-200% text and 320-412 wide, and the tabs' first lines where they were
//   at normal size; a quick second tap on 'Close SOS' over a scrolled tab opens nothing;
// - Meditate: 'Show fewer' and 'Show less' leave their button where it was; a saved meditation's
//   delete X tapped twice quickly (real touchscreen taps) opens no player: Delete and Keep show, focus
//   on Keep, and Keep, Delete and its play button just after Keep each work at once; with
//   finger-sized touches (CDP, radius 16 and 1), the X's unseen room takes a second tap there after
//   the hold too, at its left edge as at its centre (no player); wherever the X was (85-200% text),
//   Delete and Keep come whole above the tab bar, and a second tap where it was, up to 1500ms later,
//   takes nothing ('Show more', Keep and the play button are not in the X's column); deleting the
//   only one, focus goes to the first meditation of the section now in its place, the screen staying
//   put, and deleting one near the screen's top makes no scroll-anchoring jump; the phone's Back
//   while Delete and Keep show is Keep;
// - Settings' 'Delete all my data' (85% and 90% text on 393-432 wide phones as well as 100-200% on
//   320-412): what it erases, 'Yes, delete everything' and Cancel whole on the screen, focus on
//   Cancel, its first line in view wherever it can be, and no part of 'Yes, delete everything' within
//   40px of where the finger was: a second tap there, up to 1500ms later, deletes nothing; the phone's
//   Back is Cancel; a deliberate tap on Yes, or Enter, deletes everything;
// - an exercise's 'Start again' under the tap that opened the exercise takes no second tap there for
//   1500ms;
// - a quick second tap where a first one has just changed the screen under the finger takes nothing:
//   Meditate's Keep, Delete, 'Show all' and 'Show more'; the Voice & sounds card, a meditation's play
//   button where it was left, 'Add API key', an exercise's round close button, Welcome's 'Get
//   started'; Box Breathing's Begin and Stop; a tap there later is taken;
// - Home: the featured practice before the update notice, whose link is only 'Update'; a week with
//   no check-ins says so and offers one, and still shows the week's practice; the day is chosen with
//   48px arrows, not the narrow bars;
// - no word split without a hyphen at 170-200% text on 320-360 wide phones: Home's greeting at each
//   time of day, its featured practice, a done practice's card (Home and the Toolbox), the titles of
//   the person's own meditations (with 's too, "Tomor-row's", at 320-393 wide and 150-200%), and the
//   player's title over the words; the Toolbox's count follows its filter ('3 of 14 practices'), its
//   line keeping one height, so the chips and the list never move under the finger as a filter is
//   tapped at large text; Meditate's 'Anything to include or leave out?' wraps and grows, its example
//   and a long note whole at 100-200% text on 320-412 wide phones;
// - the tab bar: four equal tabs at normal and 130% text; at 320-360 wide and 100-200% text its labels
//   6px or more apart, inside their tabs, on one line, drawn smaller only where four do not fit (by
//   just that), and a tap on each going to its tab;
// - Check-in history: by month, with a summary, 60 at a time; at 200% the part that stays at the top
//   is one short line; 'Go to a month' reaches an older month at once, and once the picker has
//   scrolled away, the same in the top bar brings it back; after the last 'Show older check-ins'
//   (touch or keyboard), focus is on the first check-in it drew (or its month's heading), not lost,
//   and the history stays where it was;
// - words readable (4.5:1), targets big enough, every control a button, every field named.
// Screenshots go to the folder given as the first argument, or to the system's temp folder.
const OUT = process.argv[2] || require('os').tmpdir();
const URL = process.env.APP_URL || 'http://localhost:4173/';
const ROOT = __dirname + '/../..';
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);

const day = 86400000;
const checkin = (msAgo, level, extra = {}) => {
  const at = new Date(Date.now() - msAgo);
  return { id: String(at.getTime()), at: at.toISOString(), level, feeling: 'Caught in anxious thoughts', focus: ['defusion', 'grounding'], ...extra };
};
const URL_NOTE = 'notes-from-therapist:https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefgh/edit?usp=sharing';
const EMAIL = 'appointments@greenfieldmedicalpractice.co.uk';
const meditation = (i, extra = {}) => ({
  id: `17900000000${String(i).padStart(2, '0')}`, title: `My meditation ${i}`, prompt: 'Stress about work', minutes: 5,
  createdAt: new Date(Date.UTC(2026, 10, i)).toISOString(), segments: [{ text: 'Let yourself settle.', pause: 3 }], ...extra,
});
const LONG_PROMPT = 'I keep replaying the conversation I need to have with my manager tomorrow morning about how much work I have been given since my colleague left. ' +
  'Every time I try to fall asleep my chest gets tight and I start rehearsing what I will say, then imagining every way it could go wrong.';

async function open(browser, { w = 360, h = 640, storage = {}, phone = false, update = false } = {}, errors) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(storage => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.clear();
      localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
      for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, JSON.stringify(v));
      sessionStorage.setItem('seeded', '1');
    }
    // Android's text size: every font size and fixed line height multiplied, once.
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
  }, storage);
  if (phone) {
    await page.addInitScript(fs.readFileSync(ROOT + '/tests/phone/fake-phone.js', 'utf8'));
    if (update) {
      // The update check's reply: a newer version.
      await page.addInitScript(() => {
        const fake = window.androidBridge;
        window.androidBridge = {
          postMessage(json) {
            const c = JSON.parse(json);
            if (`${c.pluginId}.${c.methodName}` !== 'CapacitorHttp.get') return fake.postMessage(json);
            const data = { status: 200, headers: {}, data: { versionCode: 99, versionName: '1.16', url: 'https://example.invalid/anxiety-companion.apk' } };
            setTimeout(() => window.Capacitor.fromNative({ callbackId: c.callbackId, pluginId: c.pluginId, methodName: c.methodName, success: true, data }), 0);
          },
        };
      });
    }
    await page.addInitScript(fs.readFileSync(ROOT + '/node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js', 'utf8'));
  }
  await page.goto(URL);
  await page.locator('.nav').waitFor();
  return page;
}

const tab = (page, name) => page.getByRole('button', { name, exact: true }).click();
// A check-in step takes no tap on what it offers until it has been on screen for 450ms, and 670ms
// after the tap that moved on to it (CheckIn.tsx, SETTLE_MS): a person reads a step before answering.
const READ_MS = 700;
const zoom = async (page, k) => { await page.evaluate(k => window.__zoom(k), k); await page.waitForTimeout(100); };
const shown = (page, sel) => page.evaluate(sel => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display !== 'none'; }, sel);

// Where an element is, against the screen.
const rect = (page, sel) => page.evaluate(sel => {
  const e = typeof sel === 'string' ? document.querySelector(sel) : null;
  if (!e) return null;
  const r = e.getBoundingClientRect();
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), vh: innerHeight, vw: innerWidth };
}, sel);

// The keyboard opening: the web view gets shorter. Then the app's own scroll has a frame to run.
async function keyboard(page, up) {
  await page.setViewportSize({ width: 360, height: up ? 340 : 640 });
  await page.waitForTimeout(250);
}

// Contrast of each element's own words against the solid colours behind it (WCAG ratio).
const lowContrast = page => page.evaluate(() => {
  const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el instanceof SVGElement || el.closest('svg')) continue;
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    if (!/[A-Za-z0-9]/.test(own)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.bottom < 0 || r.top > innerHeight) continue;
    if (el.closest('[disabled], .sos-step-num, .sos-fab')) continue; // disabled controls are exempt; the SOS colours are their own pass's
    let fg = parse(getComputedStyle(el).color), bg = [255, 255, 255, 1], layers = [], image = false, alpha = 1;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      alpha *= parseFloat(s.opacity);
      if (s.backgroundImage !== 'none') { image = true; break; }
      const b = parse(s.backgroundColor);
      if (b && b[3] > 0) { layers.push(b); if (b[3] >= 0.999) break; }
    }
    if (image) continue;
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    fg = over([fg[0], fg[1], fg[2], fg[3] * alpha], bg);
    const x = lum(fg), y = lum(bg);
    const ratio = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    const px = parseFloat(getComputedStyle(el).fontSize), bold = parseInt(getComputedStyle(el).fontWeight, 10) >= 700;
    const need = px >= 24 || (bold && px >= 18.66) ? 3 : 4.5;
    if (ratio < need) out.push(`${el.className || el.tagName} "${own.slice(0, 24)}" ${ratio.toFixed(2)}`);
  }
  return [...new Set(out)];
});

// Fields and clickable things on the screen as it is now.
const fieldsWithoutName = page => page.evaluate(() => [...document.querySelectorAll('input, textarea')]
  .filter(e => e.type !== 'hidden' && e.getClientRects().length)
  .filter(e => !(e.labels && e.labels.length) && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby'))
  .map(e => e.placeholder || e.className));

(async () => {
  const browser = await chromium.launch();
  const errors = [];

  // ── Typing on a tab: the bar and the SOS button step aside while the keyboard is up
  {
    const page = await open(browser, {}, errors);
    await tab(page, 'Check-In');
    await page.waitForTimeout(READ_MS);
    await page.getByRole('button', { name: 'Continue' }).click();
    for (const t of ['Caught in anxious thoughts', 'Racing or looping thoughts', 'To get distance from my thoughts']) {
      await page.waitForTimeout(READ_MS);
      await page.getByText(t).click();
    }
    await page.getByText("Here's what might help").waitFor();
    await page.waitForTimeout(READ_MS);
    const note = page.locator('.results-wrap textarea');
    // Tapped while in the middle of the screen, the natural place to tap.
    await note.evaluate(el => { const sc = el.closest('.screen'); sc.scrollTop += el.getBoundingClientRect().top - 250; });
    await note.tap();
    await page.waitForTimeout(100);
    check('focusing the note hides the bar and the SOS button', !(await shown(page, '.nav')) && !(await shown(page, '.sos-fab')));
    await keyboard(page, true);
    await note.fill('Big meeting this afternoon');
    const n = await rect(page, '.results-wrap textarea'), save = await rect(page, '.results-wrap .btn-secondary');
    check('with the keyboard up, the note and Save note are in view', n.top >= 0 && n.bottom <= n.vh && save.top >= 0 && save.bottom <= save.vh, { note: n, save });
    await page.screenshot({ path: `${OUT}/t01-checkin-note-keyboard.png` });
    await keyboard(page, false);
    check('putting the keyboard away (the field still focused) brings them back', await shown(page, '.nav') && await shown(page, '.sos-fab'));
    await keyboard(page, true);
    check('the keyboard up again hides them again', !(await shown(page, '.nav')) && !(await shown(page, '.sos-fab')));
    await page.locator('.results-title').click();
    await keyboard(page, false);
    check('leaving the field brings them back', await shown(page, '.nav') && await shown(page, '.sos-fab'));
    // The level slider is an input that opens no keyboard.
    await page.getByRole('button', { name: 'Take the check-in again' }).click();
    await page.locator('.intensity-slider').focus();
    check('the level slider leaves the bar and SOS in place', await shown(page, '.nav') && await shown(page, '.sos-fab'));
    await page.close();
  }
  {
    const page = await open(browser, { storage: { 'ac-settings': { onboarded: true, anthropicKey: 'sk-ant-test' } } }, errors);
    await tab(page, 'Meditate');
    for (const [sel, what] of [['#med-prompt', 'prompt'], ['#med-notes', 'notes']]) {
      const f = page.locator(sel);
      await f.evaluate(el => { const sc = el.closest('.screen'); sc.scrollTop += el.getBoundingClientRect().top - 280; });
      await f.tap();
      await keyboard(page, true);
      await f.fill(what === 'prompt' ? 'Stress about work' : 'mention the sea');
      const r = await rect(page, sel);
      const end = what === 'notes' ? await rect(page, '.home-section:has(#med-prompt) .btn-primary') : r;
      check(`Meditate ${what}: in view above the keyboard, bar and SOS out of the way`,
        r.top >= 0 && r.bottom <= r.vh && end.bottom <= end.vh && !(await shown(page, '.nav')) && !(await shown(page, '.sos-fab')), { field: r, button: end });
      if (what === 'notes') await page.screenshot({ path: `${OUT}/t02-meditate-notes-keyboard.png` });
      await page.locator('.toolbox-title').click();
      await keyboard(page, false);
    }
    check('back on the bar after typing', await shown(page, '.nav') && await shown(page, '.sos-fab'));
    const chips = await page.evaluate(() => [...document.querySelectorAll('.chip')].map(e => Math.round(e.getBoundingClientRect().height)));
    check('Meditate chips are 44px tall or more', chips.length > 10 && Math.min(...chips) >= 44, Math.min(...chips));
    await page.close();
  }

  // ── The person's own words stay inside their cards, 320 wide
  {
    const checkins = [checkin(2 * 3600e3, 6, { note: URL_NOTE }), checkin(day, 4, { note: `Email ${EMAIL} about Tuesday` })];
    const page = await open(browser, { w: 320, storage: { 'ac-checkins': checkins } }, errors);
    await page.getByRole('button', { name: 'View check-in history' }).click();
    await page.locator('.history-note').first().waitFor();
    const spill = await page.evaluate(() => [...document.querySelectorAll('.history-item')].map(c => c.scrollWidth - c.clientWidth).filter(x => x > 0));
    check('a link and an address in check-in notes stay inside their cards', spill.length === 0, spill);
    await page.screenshot({ path: `${OUT}/t03-history-link-320.png` });
    await page.close();
  }
  {
    const page = await open(browser, { w: 320 }, errors);
    await tab(page, 'Toolbox');
    await page.locator('.exercise-card', { hasText: 'One Small Step' }).click();
    await page.locator('#oss-step').fill(`Email ${EMAIL} and ask for a Tuesday slot`);
    await page.locator('#oss-when').fill(`Today, then forward it to ${EMAIL}`);
    await page.getByRole('button', { name: 'I commit to this step' }).click();
    await page.getByText('A step forward.').waitFor();
    const sc = await page.evaluate(() => { const s = document.querySelector('.exercise-modal .exercise-scroll'); return { sw: s.scrollWidth, cw: s.clientWidth }; });
    check('One Small Step: an e-mail address in the step wraps inside its card, nothing pans sideways', sc.sw <= sc.cw, sc);
    await page.screenshot({ path: `${OUT}/t04-one-small-step-email-320.png` });
    await page.getByRole('button', { name: 'Close exercise' }).click();
    await page.locator('.exercise-card', { hasText: 'Values Compass' }).click();
    await page.locator('.domain-card', { hasText: 'Health' }).click();
    await page.getByRole('button', { name: /^Continue with/ }).click();
    await page.getByLabel(/Health/).fill(`Book the check-up: ${EMAIL}`);
    await page.getByRole('button', { name: 'Set my compass' }).click();
    await page.getByText('Compass set.').waitFor();
    const msg = await page.evaluate(() => {
      const m = document.querySelector('.completion-msg'), col = m.parentElement.getBoundingClientRect(), r = m.getBoundingClientRect();
      const s = document.querySelector('.exercise-modal .exercise-scroll');
      return { left: Math.round(r.left), right: Math.round(r.right), colLeft: Math.round(col.left), colRight: Math.round(col.right), sw: s.scrollWidth, cw: s.clientWidth };
    });
    check('Values Compass: an address in an intention stays inside its column', msg.left >= msg.colLeft && msg.right <= msg.colRight && msg.sw <= msg.cw, msg);
    await page.close();
  }

  // ── Meditate: descriptions in full, the person's own near the top, the voice card lined up
  {
    const saved = Array.from({ length: 12 }, (_, i) => meditation(i + 1));
    saved[11] = meditation(12, { title: 'Before a Difficult Conversation', prompt: LONG_PROMPT });
    const page = await open(browser, { storage: { 'ac-meditations': saved } }, errors);
    await tab(page, 'Meditate');
    const vc = await page.evaluate(() => { const r = document.querySelector('.voice-card').getBoundingClientRect(), s = getComputedStyle(document.querySelector('.voice-card')); return { left: r.left, right: r.right, vw: innerWidth, border: s.borderTopWidth }; });
    check('the Voice & sounds card lines up with the cards below, with no button border', vc.left === 24 && vc.right === vc.vw - 24 && vc.border === '0px', vc);
    const order = await page.evaluate(() => [...document.querySelectorAll('.home-section-title')].map(t => t.textContent));
    check("the person's own meditations come straight after 'For right now'", order[0] === 'For right now' && order[1] === 'Your meditations', order);
    const yours = page.locator('.home-section', { hasText: 'Your meditations' });
    check('the three newest show, then Show all', await yours.locator('.saved-med').count() === 3 && await yours.locator('.saved-med').first().getByText('Before a Difficult Conversation').isVisible());
    const at = await page.evaluate(() => { const t = [...document.querySelectorAll('.home-section-title')].find(t => t.textContent === 'Your meditations'); return Math.round(t.getBoundingClientRect().top + document.querySelector('.screen').scrollTop); });
    check("'Your meditations' is within about a screen and a half of the top (it was 4.7 screens down)", at < 960, at);
    // Each control is scrolled to the same place before it is clicked, where Meditate holds a quick
    // second tap after one that moved what was under the finger (useTapHold): a person's pause first.
    const read = () => page.waitForTimeout(500);
    await yours.getByRole('button', { name: 'Show all 12' }).click();
    check('Show all shows every one', await yours.locator('.saved-med').count() === 12);
    await read();
    await yours.getByRole('button', { name: 'Show fewer' }).click();

    const first = yours.locator('.saved-med').first();
    const lines = () => first.locator('.saved-med-prompt').evaluate(e => ({ lines: Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)), hidden: e.scrollHeight - e.clientHeight }));
    const l1 = await lines();
    check('a long request shows three lines, and Show more', l1.lines === 3 && l1.hidden > 0 && await first.getByRole('button', { name: 'Show more' }).isVisible(), l1);
    await read();
    await first.getByRole('button', { name: 'Show more' }).click();
    const l2 = await lines();
    check('Show more shows all of it', l2.hidden <= 1 && l2.lines > 3 && await first.getByRole('button', { name: 'Show less' }).isVisible(), l2);
    await read();
    await first.getByRole('button', { name: 'Show less' }).click();

    const cut = async () => page.evaluate(() => [...document.querySelectorAll('.saved-med')].filter(c => !c.querySelector('.saved-med-remove') && !c.querySelector('.saved-med-confirm'))
      .map(c => c.querySelector('.saved-med-text .settings-row-sub')).filter(e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 || getComputedStyle(e).textOverflow === 'ellipsis').map(e => e.textContent));
    check('every ready-made meditation says in full when to use it (360, 100%)', (await cut()).length === 0, await cut());
    await zoom(page, 2);
    check('… and at 200% text', (await cut()).length === 0, await cut());
    await zoom(page, 1.3);
    await read();
    await first.getByRole('button', { name: /^Delete/ }).click();
    const c = await page.evaluate(() => {
      const row = document.querySelector('.saved-med:has(.saved-med-confirm)');
      const t = row.querySelector('.exercise-card-title').getBoundingClientRect(), d = row.querySelector('.saved-med-confirm').getBoundingClientRect();
      return { titleBottom: Math.round(t.bottom), titleRight: Math.round(t.right), confirmTop: Math.round(d.top) };
    });
    check('Delete and Keep get their own line, under the title (130%)', c.confirmTop >= c.titleBottom, c);
    await page.screenshot({ path: `${OUT}/t05-meditate-delete-confirm-130.png` });
    await page.close();
  }

  // ── Check-in: each step opens at its top, with its question, at large text; reaching a step's way on
  //    (Continue, the lower answers) needs a scroll there, which must not carry over to the next step
  for (const [w, k] of [[360, 1.3], [360, 2], [320, 2]]) {
    const page = await open(browser, { w }, errors);
    await tab(page, 'Check-In');
    await page.locator('.intensity-slider').fill('9');
    await zoom(page, k);
    const toEnd = () => page.evaluate(() => { const s = document.querySelector('.screen'); s.scrollTop = s.scrollHeight; });
    const opened = () => page.evaluate(() => {
      const s = document.querySelector('.screen'), first = document.querySelector('.q-text, .results-wrap > :not(.checkin-top)');
      return { scrollTop: Math.round(s.scrollTop), top: Math.round(first.getBoundingClientRect().top - s.getBoundingClientRect().top) };
    });
    const late = [];
    await toEnd();
    await page.waitForTimeout(READ_MS);
    await page.getByRole('button', { name: 'Continue' }).tap();
    for (const step of ['question 1', 'question 2', 'question 3', 'results']) {
      await page.waitForTimeout(READ_MS);
      await zoom(page, k);
      const o = await opened();
      if (o.scrollTop !== 0 || o.top < 0) late.push(`${step}: ${JSON.stringify(o)}`);
      if (step === 'results') break;
      await toEnd();
      await page.locator('.option-btn').last().tap();
    }
    check(`${w}x640, ${k * 100}% text: each check-in step opens at its top, its question on screen`, late.length === 0, late.join('; '));
    const sos = await page.evaluate(() => {
      const b = [...document.querySelectorAll('.results-wrap .btn-sos')][0].getBoundingClientRect(), nav = document.querySelector('.nav').getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), navTop: Math.round(nav.top) };
    });
    check(`${w}x640, ${k * 100}% text: after a hard check-in, Open SOS is on the results' first screen`, sos.top >= 0 && sos.bottom <= sos.navTop, sos);
    if (w === 360 && k === 2) await page.screenshot({ path: `${OUT}/t08-checkin-results-360-200.png` });
    await page.close();
  }

  // ── Check-in: a quick second tap answers nothing the person did not tap, and Back is in view as
  //    each question opens. Real touchscreen taps, twice at the same point 150-600ms apart (a double
  //    tap, or a tap again because the screen seemed not to change), on Continue and on an answer of
  //    each question: the second lands on the next step's answers (or the results' practices) where
  //    the first was, and must leave the next question unanswered, open no practice, and save the
  //    answers that were tapped. Each of the gaps on each step, over phones 320-412 wide and 640-915
  //    high at 100-200% text, in Android's fonts, with the layout capture's text size. Each tap a
  //    person makes once a step has been read for 0.7s is taken (else the check-in would not go on).
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const GAPS = [150, 300, 450, 600];
    const combos = [[360, 640, 1], [360, 640, 1.15], [360, 640, 2], [320, 640, 1], [320, 640, 1.3], [384, 640, 1], [360, 692, 1], [393, 851, 1], [393, 851, 1.3], [412, 915, 1], [412, 915, 2]];
    const wrong = [], hiddenBack = [], seconds = [];
    let tapsChecked = 0;
    for (const [j, [w, h, text]] of combos.entries()) {
      const c = await C.openScene(browser, { id: 'c', w, h, text }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x${h}, ${Math.round(text * 100)}%`;
      const now = () => page.evaluate(() => {
        const q = document.querySelector('.q-text');
        const nav = document.querySelector('.nav').getBoundingClientRect().top;
        const back = [...document.querySelectorAll('.checkin-wrap button')].find(b => b.textContent.replace('←', '').trim() === 'Back' && !b.closest('[aria-hidden]'));
        let b = null;
        if (back) {
          const r = back.getBoundingClientRect(), hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
          b = { top: Math.round(r.top), bottom: Math.round(r.bottom), nav: Math.round(nav), h: Math.round(r.height), hit: back.contains(hit), name: back.textContent.trim() };
        }
        return {
          // (The question as it shows: the 'Question N of 3.' said before it to a screen reader left out.)
          step: document.querySelector('.results-wrap') ? 'results' : q ? [...q.childNodes].filter(n => !n.classList?.contains('sr-only')).map(n => n.textContent).join('') : '?',
          chosen: [...document.querySelectorAll('.option-btn.selected')].map(o => o.querySelector('.option-text').textContent),
          scrolled: document.querySelector('.screen').scrollTop, back: b,
          exercise: !!document.querySelector('.exercise-modal'),
        };
      });
      // Where a finger would go: the middle of what of it is on screen above the tab bar.
      const point = loc => loc.evaluate(el => {
        const r = el.getBoundingClientRect(), nav = document.querySelector('.nav').getBoundingClientRect().top;
        const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, nav);
        return bottom - top >= 24 ? [Math.round((r.left + r.right) / 2), Math.round((top + bottom) / 2)] : null;
      });
      // Two taps at one point, `gap` ms apart from the start of the first; the gap the page saw between their clicks.
      const twice = async ([x, y], gap) => {
        await page.evaluate(() => { window.__clicks = []; });
        const t0 = Date.now();
        await page.touchscreen.tap(x, y);
        const rest = gap - (Date.now() - t0);
        if (rest > 0) await page.waitForTimeout(rest);
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(READ_MS);
        tapsChecked++;
        return page.evaluate(() => (window.__clicks.length === 2 ? Math.round(window.__clicks[1] - window.__clicks[0]) : `${window.__clicks.length} clicks`));
      };
      const answerAt = async which => {
        const all = page.locator('.option-btn');
        const n = await all.count();
        const order = which === 'last' ? [...Array(n).keys()].reverse() : [...Array(n).keys()];
        for (const i of order) { const p = await point(all.nth(i)); if (p) return [p, await all.nth(i).locator('.option-text').textContent()]; }
        throw new Error('no answer on screen');
      };
      const backSeen = (step, m) => {
        if (!m.back || m.back.top < 0 || m.back.bottom > m.back.nav || !m.back.hit || m.back.h < 48 || m.back.name.replace('←', '').trim() !== 'Back' || m.scrolled) hiddenBack.push(`${where}, ${step}: ${JSON.stringify(m.back)}, scrolled ${m.scrolled}`);
      };
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => document.addEventListener('click', e => window.__clicks && window.__clicks.push(e.timeStamp), true));
        await s.tab('Check-In');
        await page.waitForTimeout(READ_MS);
        const steps = ["Right now, I feel…", "What's showing up most?", 'What I need most right now…'];
        // Continue, the way a person reaches it (scrolled until it is whole where large text puts it lower).
        const cont = s.btn('Continue');
        await cont.evaluate(el => {
          const sc = el.closest('.screen'), floor = document.querySelector('.nav').getBoundingClientRect().top, r = el.getBoundingClientRect();
          if (r.bottom > floor) sc.scrollTop += r.bottom - floor + 4;
        });
        await page.waitForTimeout(150);
        let gap = GAPS[j % 4];
        let seen = await twice(await point(cont), gap);
        seconds.push(seen);
        let m = await now();
        if (m.step !== steps[0] || m.chosen.length) wrong.push(`${where}: Continue, then again ${gap}ms later (${seen}ms): now at '${m.step}', chosen ${JSON.stringify(m.chosen)}`);
        backSeen('question 1', m);
        const tapped = [];
        for (let q = 0; q < 3; q++) {
          gap = GAPS[(j + q + 1) % 4];
          const [p, words] = await answerAt(q === 1 ? 'first' : 'last');
          tapped.push(words);
          seen = await twice(p, gap);
          seconds.push(seen);
          m = await now();
          if (q < 2) {
            if (m.step !== steps[q + 1] || m.chosen.length) wrong.push(`${where}: '${words}' on question ${q + 1}, then again ${gap}ms later (${seen}ms): now at '${m.step}', chosen ${JSON.stringify(m.chosen)}`);
            else backSeen(`question ${q + 2}`, m);
          } else if (m.step !== 'results' || m.exercise) wrong.push(`${where}: '${words}' on question 3, then again ${gap}ms later (${seen}ms): ${m.exercise ? 'a practice opened' : `now at '${m.step}'`}`);
        }
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ac-checkins') || '[]'));
        if (saved.length !== 1 || saved[0].feeling !== tapped[0] || saved[0].level !== 5) wrong.push(`${where}: saved ${JSON.stringify(saved)}, tapped ${JSON.stringify(tapped)}`);
        if (c.blocked.length) wrong.push(`${where}: a tap did not reach ${JSON.stringify(c.blocked)}`);
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check(`Check-in, real touchscreen taps twice 150-600ms apart on Continue and on an answer of each question (${tapsChecked} double taps, 320-412 wide, 640-915 high, 100-200% text, Android's fonts): the next question is left unanswered, no practice opens from the results, and the answers saved are the ones tapped`,
      wrong.length === 0 && tapsChecked === combos.length * 4, wrong.join('; '));
    check('… the second taps reached the page as meant (each within 60ms of its gap)', seconds.every((g, i) => typeof g === 'number' && Math.abs(g - GAPS[(Math.floor(i / 4) + i % 4) % 4]) <= 60), seconds);
    check("… and '← Back' (or 'Back' where the row is narrow) is whole on screen above the tab bar as each question opens, 48px tall, taking its tap",
      hiddenBack.length === 0, hiddenBack.join('; '));
  }

  // ── After a hard check-in, the help card (Open SOS, Call 988, Text 988) comes where the last
  //    question's answers were, 220ms after the last answer. A quick second tap on that answer (real
  //    touchscreen taps 200-500ms apart, at the same point or 7,9px off), which lands on the card,
  //    opens none of it: not SOS, not the dialer, not messages to 988. Every other tap on the card is
  //    taken the moment it shows: Open SOS, Call 988 or Text 988 tapped 260 or 400ms after an answer
  //    lower down. A link counts as followed when its click comes back up to the window, after the
  //    app, with its way not held back. Level 9, in Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const sizes = [[360, 640, 1], [360, 640, 1.3], [320, 640, 1], [384, 640, 1], [393, 851, 1], [412, 915, 1]];
    const HELP = ['Open SOS', 'Call 988', 'Text 988'];
    const wrong = [], onCard = [];
    let doubles = 0, meantOnes = 0;
    const toLast = async (w, h, text) => {
      const c = await C.openScene(browser, { id: 'c', w, h, text }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
      await c.page.addInitScript(AF.init, AF.css);
      await c.page.addInitScript(() => {
        window.__clicks = [];
        window.__links = [];
        addEventListener('click', e => window.__clicks.push(e.timeStamp), true);
        addEventListener('click', e => {
          const a = e.target.closest && e.target.closest('a[href]');
          if (!a) return;
          if (!e.defaultPrevented) window.__links.push(a.getAttribute('href'));
          e.preventDefault();
        });
      });
      const s = C.sceneApi(c), page = c.page;
      await s.load();
      await page.evaluate(() => document.fonts.ready);
      await s.tab('Check-In');
      await page.locator('.intensity-slider').fill('9');
      await page.waitForTimeout(READ_MS);
      await s.btn('Continue').evaluate(e => e.click());
      for (const words of ['Caught in anxious thoughts', 'Racing or looping thoughts']) {
        await page.waitForTimeout(READ_MS);
        await page.locator('.option-btn', { hasText: words }).evaluate(e => e.click());
      }
      await page.waitForTimeout(READ_MS);
      await page.evaluate(() => { window.__clicks = []; });
      return { c, page };
    };
    // The middle of the n-th answer, where it is whole above the tab bar.
    const answerAt = (page, n) => page.locator('.option-btn').nth(n).evaluate(el => {
      const r = el.getBoundingClientRect(), nav = document.querySelector('.nav').getBoundingClientRect().top;
      return r.top >= 0 && r.bottom <= nav ? [Math.round((r.left + r.right) / 2), Math.round((r.top + r.bottom) / 2)] : null;
    });
    const after = page => page.evaluate(() => ({
      card: !!document.querySelector('.distress-card'), sos: !!document.querySelector('.sos-overlay'), exercise: !!document.querySelector('.exercise-modal'),
      links: window.__links, apart: window.__clicks.length === 2 ? Math.round(window.__clicks[1] - window.__clicks[0]) : `${window.__clicks.length} clicks`,
    }));
    const tries = async job => { let r; for (let i = 0; i < 3; i++) { r = await job(); if (!r || !r.slow) break; } return r; };
    const double = ([w, h, text, n, gap, off]) => tries(async () => {
      const { c, page } = await toLast(w, h, text);
      const where = `${w}x${h}, ${Math.round(text * 100)}%, answer ${n + 1}, ${gap}ms, ${off.join(',')}px off`;
      let r = null;
      try {
        const p = await answerAt(page, n);
        if (p) {
          const t0 = Date.now();
          await page.touchscreen.tap(...p);
          const rest = gap - (Date.now() - t0);
          if (rest > 0) await page.waitForTimeout(rest);
          const [x, y] = [p[0] + off[0], p[1] + off[1]];
          const on = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button, a')?.textContent.trim() || null, [x, y]);
          await page.touchscreen.tap(x, y);
          await page.waitForTimeout(700);
          const m = await after(page);
          r = { where, on, m, slow: typeof m.apart !== 'number' || m.apart > gap + 80 || m.apart >= 640 };
        }
      } catch (e) {
        r = { where, error: String(e.message).split('\n')[0] };
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
      return r;
    });
    const meant = ([w, h, text, name, gap]) => tries(async () => {
      const { c, page } = await toLast(w, h, text);
      const where = `${w}x${h}, ${Math.round(text * 100)}%, ${name} ${gap}ms after an answer`;
      let r = null;
      try {
        // The lowest answer whole on screen.
        let p = null;
        for (let n = await page.locator('.option-btn').count() - 1; n >= 0 && !p; n--) p = await answerAt(page, n);
        const t0 = Date.now();
        await page.touchscreen.tap(...p);
        await page.locator('.distress-card').waitFor();
        const rest = gap - (Date.now() - t0);
        if (rest > 0) await page.waitForTimeout(rest);
        const b = await page.evaluate(name => {
          const e = [...document.querySelectorAll('.distress-card .btn')].find(e => e.textContent.trim() === name), r = e.getBoundingClientRect();
          return [Math.round((r.left + r.right) / 2), Math.round((r.top + r.bottom) / 2)];
        }, name);
        if (Math.hypot(b[0] - p[0], b[1] - p[1]) < 60) r = { where, near: true };
        else {
          await page.touchscreen.tap(...b);
          await page.waitForTimeout(500);
          const m = await after(page);
          r = { where, name, m, slow: typeof m.apart !== 'number' || m.apart >= 640 };
        }
      } catch (e) {
        r = { where, error: String(e.message).split('\n')[0] };
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
      return r;
    });
    const jobs = [];
    for (const [j, [w, h, text]] of sizes.entries()) {
      [200, 350, 500].forEach((gap, i) => [0, 1].forEach(n => jobs.push(() => double([w, h, text, n, gap, (i + n) % 2 ? [7, 9] : [0, 0]]))));
      HELP.forEach((name, i) => jobs.push(() => meant([w, h, text, name, [260, 400][(i + j) % 2]])));
    }
    const got = [];
    for (let i = 0; i < jobs.length; i += 6) got.push(...await Promise.all(jobs.slice(i, i + 6).map(j => j())));
    for (const r of got.filter(Boolean)) {
      if (r.error) { wrong.push(`${r.where}: ${r.error}`); continue; }
      if (r.near) continue;
      if (r.slow) { wrong.push(`${r.where}: the taps came ${r.m.apart}ms apart`); continue; }
      if (r.name) {
        meantOnes++;
        const want = { 'Open SOS': r.m.sos && !r.m.links.length, 'Call 988': !r.m.sos && JSON.stringify(r.m.links) === '["tel:988"]', 'Text 988': !r.m.sos && JSON.stringify(r.m.links) === '["sms:988"]' }[r.name];
        if (!want || r.m.exercise) wrong.push(`${r.where} (${r.m.apart}ms): ${JSON.stringify(r.m)}`);
      } else {
        doubles++;
        if (HELP.includes(r.on)) onCard.push(r.on);
        if (!r.m.card || r.m.sos || r.m.exercise || r.m.links.length) wrong.push(`${r.where} (${r.m.apart}ms, the second on ${r.on}): ${r.m.sos ? 'SOS opened' : r.m.exercise ? 'a practice opened' : r.m.links.length ? 'followed ' + r.m.links : 'no help card'}`);
      }
    }
    check(`After a hard check-in, a quick second tap on the last answer (real touchscreen taps 200-500ms apart, same point or 7,9px off; ${doubles} double taps, ${onCard.length} of them on the help card, 320-412 wide, 100-130%, Android's fonts) opens neither SOS, the dialer nor messages; Open SOS, Call 988 and Text 988 tapped 260-400ms after an answer elsewhere are taken at once (${meantOnes} taps)`,
      wrong.length === 0 && doubles >= sizes.length * 4 && onCard.length >= sizes.length * 2 && meantOnes >= sizes.length * 2, wrong.join('; '));
  }

  // ── Check-in: '← Back' tapped twice quickly (real touchscreen taps 150 and 300ms apart, the second
  //    3,4px off) goes back one question, not two: it is in the same place on every question. 600ms
  //    apart, it goes back two. The phone's Back pressed twice quickly goes back two (it is not held).
  //    In Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const Q = ["Right now, I feel…", "What's showing up most?", 'What I need most right now…'];
    const wrong = [];
    const jobs = [[360, 640, 1], [360, 640, 2], [412, 915, 1]].flatMap(([w, h, text]) => [150, 300, 600, 'phone'].map(gap => async () => {
      const c = await C.openScene(browser, { id: 'c', w, h, text }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x${h}, ${Math.round(text * 100)}%, ${gap === 'phone' ? "the phone's Back" : gap + 'ms'}`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => { window.__clicks = []; addEventListener('click', e => window.__clicks.push(e.timeStamp), true); });
        await s.tab('Check-In');
        await page.waitForTimeout(READ_MS);
        await s.btn('Continue').evaluate(e => e.click());
        for (const words of ['Caught in anxious thoughts', 'Racing or looping thoughts']) {
          await page.waitForTimeout(READ_MS);
          await page.locator('.option-btn', { hasText: words }).evaluate(e => e.click());
        }
        await page.waitForTimeout(READ_MS);
        await page.evaluate(() => { window.__clicks = []; });
        if (gap === 'phone') {
          await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
          await page.waitForTimeout(150);
          await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
        } else {
          const b = await page.locator('.checkin-back').boundingBox();
          const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
          const t0 = Date.now();
          await page.touchscreen.tap(x, y);
          const rest = gap - (Date.now() - t0);
          if (rest > 0) await page.waitForTimeout(rest);
          await page.touchscreen.tap(x + 3, y + 4);
        }
        await page.waitForTimeout(400);
        const m = await page.evaluate(() => ({
          step: (q => (q ? [...q.childNodes].filter(n => !n.classList?.contains('sr-only')).map(n => n.textContent).join('') : undefined))(document.querySelector('.q-text')), chosen: [...document.querySelectorAll('.option-btn.selected')].map(o => o.querySelector('.option-text').textContent),
          apart: window.__clicks.length === 2 ? Math.round(window.__clicks[1] - window.__clicks[0]) : `${window.__clicks.length} clicks`,
        }));
        const two = gap === 'phone' || gap > 450;
        const want = two ? { step: Q[0], chosen: ['Caught in anxious thoughts'] } : { step: Q[1], chosen: ['Racing or looping thoughts'] };
        if (gap !== 'phone' && (typeof m.apart !== 'number' || (two ? m.apart < 470 : m.apart > 430))) wrong.push(`${where}: the taps came ${m.apart}ms apart`);
        else if (m.step !== want.step || JSON.stringify(m.chosen) !== JSON.stringify(want.chosen)) wrong.push(`${where} (${m.apart}): from question 3, now at '${m.step}', chosen ${JSON.stringify(m.chosen)}`);
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }));
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(j => j()));
    check("Check-in: '← Back' tapped twice 150-300ms apart (real touchscreen taps, 360x640 and 412x915, 100% and 200%, Android's fonts) goes back one question, keeping its answer; 600ms apart, two; the phone's Back twice quickly, two",
      wrong.length === 0, wrong.join('; '));
  }

  // ── Check-in: an unfinished check-in is kept while another tab shows. The level set to 8 and two
  //    questions answered (real touchscreen taps), then Home, the Toolbox or Meditate tapped in the tab
  //    bar, then Check-In again: the third question shows, nothing chosen on it, and '← Back' steps to
  //    the second with its answer marked, then the first with its answer, then the level, still 8; the
  //    check-in then saved has that level and the first answer. Left just after an answer, before the
  //    next question has come (220ms), it opens on that next question. Its results are saved and not
  //    kept: the tab opens on a new check-in after them (level 5), and after 'Take the check-in again'
  //    too. In Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const Q = ["Right now, I feel…", "What's showing up most?", 'What I need most right now…'];
    const LEVEL_Q = 'How strong is your anxiety right now?';
    const wrong = [];
    const runs = [[360, 640, 1, 'Home'], [360, 640, 2, 'Toolbox'], [412, 915, 2, 'Meditate'], [320, 640, 1.3, 'Home', 'quick']];
    await Promise.all(runs.map(async ([w, h, text, away, quick]) => {
      const c = await C.openScene(browser, { id: 'c', w, h, text }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x${h}, ${Math.round(text * 100)}%, by ${away}${quick ? ', left just after an answer' : ''}`;
      // A real tap on the middle of what is found, scrolled into view first (above the tab bar).
      const touch = async loc => {
        await loc.evaluate(el => {
          const sc = el.closest('.screen'), nav = document.querySelector('.nav');
          const b = el.getBoundingClientRect(), bottom = nav ? nav.getBoundingClientRect().top : innerHeight;
          if (sc && b.bottom > bottom) sc.scrollTop += b.bottom - bottom + 8;
          else if (sc && b.top < 0) sc.scrollTop += b.top - 8;
        });
        await page.waitForTimeout(120);
        const r = await loc.boundingBox();
        await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
      };
      const tab = name => touch(page.locator('.nav-tab', { hasText: name }));
      const at = () => page.evaluate(() => ({
        step: document.querySelector('.results-wrap') ? 'results' : (q => (q ? [...q.childNodes].filter(n => !n.classList?.contains('sr-only')).map(n => n.textContent).join('') : undefined))(document.querySelector('.q-text')),
        level: document.querySelector('.intensity-num')?.textContent || null,
        chosen: [...document.querySelectorAll('.option-btn.selected')].map(o => o.querySelector('.option-text').textContent),
        tab: document.querySelector('.nav-tab.active')?.textContent.trim(),
      }));
      const expect = async (what, want) => {
        const m = await at();
        if (Object.entries(want).some(([k, v]) => JSON.stringify(m[k]) !== JSON.stringify(v))) wrong.push(`${where}: ${what}: ${JSON.stringify(m)}`);
      };
      const answer = async words => { await page.waitForTimeout(READ_MS); await touch(page.locator('.option-btn', { hasText: words })); };
      const back = async () => { await page.waitForTimeout(READ_MS); await touch(page.locator('.checkin-back')); await page.waitForTimeout(300); };
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await tab('Check-In');
        await page.waitForTimeout(READ_MS);
        await page.locator('.intensity-slider').fill('8');
        await page.waitForTimeout(200);
        await touch(s.btn('Continue'));
        await answer('Caught in anxious thoughts');
        await page.waitForTimeout(300);
        if (quick) {
          // The tab tapped 100ms after the answer, while it shows as chosen (the taps' own times).
          const t = await page.locator('.nav-tab', { hasText: away }).boundingBox();
          await page.evaluate(() => { window.__taps = []; addEventListener('click', e => window.__taps.push(e.timeStamp), true); });
          await answer('Racing or looping thoughts');
          await page.waitForTimeout(100);
          await page.touchscreen.tap(t.x + t.width / 2, t.y + t.height / 2);
          const taps = await page.evaluate(() => window.__taps);
          if (taps.length !== 2 || taps[1] - taps[0] > 200) wrong.push(`${where}: the tab was not tapped before the next question came: ${JSON.stringify(taps)}`);
        } else {
          await answer('Racing or looping thoughts');
          await page.waitForTimeout(300);
          await expect('two answers', { step: Q[2], chosen: [] });
          await page.waitForTimeout(READ_MS);
          await tab(away);
        }
        await page.waitForTimeout(400);
        await expect(`the ${away} tab`, { tab: away, step: undefined });
        await tab('Check-In');
        await page.waitForTimeout(400);
        await expect('back on Check-In', { tab: 'Check-In', step: Q[2], chosen: [] });
        await back();
        await expect("'← Back' on the kept question 3", { step: Q[1], chosen: ['Racing or looping thoughts'] });
        await back();
        await expect("'← Back' on question 2", { step: Q[0], chosen: ['Caught in anxious thoughts'] });
        await back();
        await expect("'← Back' on question 1", { step: LEVEL_Q, level: '8' });
        await page.waitForTimeout(READ_MS);
        await touch(s.btn('Continue'));
        for (const a of ['Caught in anxious thoughts', 'Racing or looping thoughts', 'To get distance from my thoughts']) { await answer(a); await page.waitForTimeout(300); }
        await page.getByText("Here's what might help").waitFor();
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ac-checkins') || '[]'));
        if (saved.length !== 1 || saved[0].level !== 8 || saved[0].feeling !== 'Caught in anxious thoughts') wrong.push(`${where}: saved ${JSON.stringify(saved)}`);
        await page.waitForTimeout(READ_MS);
        await tab(away);
        await page.waitForTimeout(300);
        await tab('Check-In');
        await page.waitForTimeout(400);
        await expect('Check-In again after the results', { step: LEVEL_Q, level: '5' });
        if (!quick) {
          // Through to the results again, then 'Take the check-in again', a level set, and away and back.
          await page.waitForTimeout(READ_MS);
          await touch(s.btn('Continue'));
          for (const a of ['Caught in anxious thoughts', 'Racing or looping thoughts', 'To get distance from my thoughts']) { await answer(a); await page.waitForTimeout(300); }
          await page.getByText("Here's what might help").waitFor();
          await page.waitForTimeout(READ_MS);
          await touch(s.btn('Take the check-in again'));
          await page.waitForTimeout(300);
          await expect("'Take the check-in again'", { step: LEVEL_Q, level: '5' });
          await page.waitForTimeout(READ_MS);
          await tab(away);
          await page.waitForTimeout(300);
          await tab('Check-In');
          await page.waitForTimeout(400);
          await expect("Check-In again after 'Take the check-in again'", { step: LEVEL_Q, level: '5' });
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }));
    check("Check-in: left part way by the tab bar (Home, the Toolbox, Meditate; real touchscreen taps at 320-412 wide, 100-200%, Android's fonts), it is kept: back on Check-In the third question shows, and '← Back' steps to the second and the first with their answers marked, and the level is still 8, which is saved; left just after an answer, it opens on the next question; after its results, and after 'Take the check-in again', the tab opens on a new check-in at 5",
      wrong.length === 0, wrong.join('; '));
  }

  // ── Check-in from Home's 'Do a check-in': a quick second tap there (real touchscreen taps 150-600ms
  //    apart) lands on the level step's scale on a 393x851 phone, and must not set a level; once the
  //    step has been read, the scale takes a tap. In Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    const old = checkin(12 * day, 4);
    for (const gap of [150, 300, 450, 600]) {
      const c = await C.openScene(browser, { id: 'c', w: 393, h: 851, text: 1 }, { seed: { storage: { 'ac-settings': { onboarded: true }, 'ac-checkins': [old] } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        const b = page.getByRole('button', { name: 'Do a check-in' });
        await b.scrollIntoViewIfNeeded();
        await page.waitForTimeout(200);
        const r = await b.boundingBox();
        // Off the middle of the scale (which is 5, where the level starts).
        const [x, y] = [r.x + 16, r.y + r.height / 2];
        const t0 = Date.now();
        await page.touchscreen.tap(x, y);
        const onScale = await page.evaluate(([x, y]) => { const e = document.querySelector('.intensity-slider'); if (!e) return false; const q = e.getBoundingClientRect(); return x > q.left && x < q.right && y > q.top && y < q.bottom && Math.abs(x - (q.left + q.right) / 2) > q.width / 10; }, [x, y]);
        if (!onScale) wrong.push(`${gap}ms: 'Do a check-in' is not over the scale any more: this check no longer checks anything`);
        const rest = gap - (Date.now() - t0);
        if (rest > 0) await page.waitForTimeout(rest);
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(READ_MS);
        const level = await page.locator('.intensity-num').textContent();
        if (level !== '5') wrong.push(`'Do a check-in', then again ${gap}ms later: the level is ${level}`);
        if (gap === 600) {
          await page.touchscreen.tap(x, y);
          await page.waitForTimeout(200);
          const now = await page.locator('.intensity-num').textContent();
          if (now === '5') wrong.push(`a tap on the scale once the step has been read does not set the level`);
        }
      } catch (e) {
        wrong.push(`${gap}ms: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("Check-in from Home's 'Do a check-in' (393x851, Android's fonts): a second tap 150-600ms later, on the level step's scale, sets no level; a tap on the scale once the step has been read does",
      wrong.length === 0, wrong.join('; '));
  }

  // ── Check-in: stepping back. The phone's Back (as the phone sends it, through the stand-in phone)
  //    goes back a question, and from the first question to the level step, with the answers and
  //    the level kept; from there it leaves for Home. Over SOS it closes SOS first; on the results it
  //    leaves for Home. '← Back' in the top row does the same, also when tapped just after an answer,
  //    before the next question has come; it is where 'Close SOS' is, and a quick second tap there
  //    after SOS closes does not take it. On the level step it is not seen, not reachable and not
  //    read out, and its room keeps the progress where it is on every step.
  {
    const C = require('../layout/capture.cjs');
    const c = await C.openScene(browser, { id: 'c', w: 360, h: 640, text: 1 }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
    const s = C.sceneApi(c), page = c.page;
    const wrong = [];
    const at = () => page.evaluate(() => ({
      tab: document.querySelector('.nav-tab.active')?.textContent.trim(),
      step: document.querySelector('.results-wrap') ? 'results' : (q => (q ? [...q.childNodes].filter(n => !n.classList?.contains('sr-only')).map(n => n.textContent).join('') : undefined))(document.querySelector('.q-text')),
      level: document.querySelector('.intensity-num')?.textContent,
      chosen: [...document.querySelectorAll('.option-btn.selected')].map(o => o.querySelector('.option-text').textContent),
      sos: !!document.querySelector('.sos-overlay'),
      progress: (() => { const p = document.querySelector('.progress-bar'); if (!p) return null; const r = p.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; })(),
    }));
    const phoneBack = async () => { await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false })); await page.waitForTimeout(200); };
    const expect = async (what, want) => {
      const m = await at();
      const bad = Object.entries(want).filter(([k, v]) => JSON.stringify(m[k]) !== JSON.stringify(v));
      if (bad.length) wrong.push(`${what}: ${JSON.stringify(m)}`);
      return m;
    };
    const Q = ["Right now, I feel…", "What's showing up most?", 'What I need most right now…'];
    const answer = async words => { await page.waitForTimeout(READ_MS); await s.tap(page.locator('.option-btn', { hasText: words }), words); await page.waitForTimeout(300); };
    try {
      await s.load();
      await s.tab('Check-In');
      const level = await at();
      const lvlBack = await page.evaluate(() => { const b = document.querySelector('.checkin-back'); return b && { hidden: getComputedStyle(b).visibility === 'hidden', disabled: b.disabled, named: b.getAttribute('aria-hidden') !== 'true', tab: b.tabIndex }; });
      if (!lvlBack) wrong.push("the level step keeps no room for Back");
      else if (!lvlBack.hidden || !lvlBack.disabled || lvlBack.named || lvlBack.tab !== -1) wrong.push(`the level step's Back is seen or reachable: ${JSON.stringify(lvlBack)}`);
      if (await page.getByRole('button', { name: 'Back' }).count() !== 0) wrong.push('the level step has a Back button');
      await page.locator('.intensity-slider').fill('7');
      await page.waitForTimeout(READ_MS);
      await s.tap(s.btn('Continue'));
      const q1 = await expect('Continue', { step: Q[0] });
      if (JSON.stringify(q1.progress) !== JSON.stringify(level.progress)) wrong.push(`the progress moves from the level step to the first question: ${JSON.stringify([level.progress, q1.progress])}`);
      if (await page.getByRole('button', { name: 'Back' }).count() !== 1) wrong.push(`a question has ${await page.getByRole('button', { name: 'Back' }).count()} Back buttons`);
      const low = (await lowContrast(page)).filter(x => /checkin-back/.test(x));
      if (low.length) wrong.push(`Back is hard to read: ${low}`);
      await answer('Caught in anxious thoughts');
      await answer('Racing or looping thoughts');
      await expect('two answers', { step: Q[2], chosen: [] });
      await phoneBack();
      await expect("the phone's Back on question 3", { tab: 'Check-In', step: Q[1], chosen: ['Racing or looping thoughts'] });
      await phoneBack();
      await expect("the phone's Back on question 2", { tab: 'Check-In', step: Q[0], chosen: ['Caught in anxious thoughts'] });
      await phoneBack();
      await expect("the phone's Back on question 1", { tab: 'Check-In', step: 'How strong is your anxiety right now?', level: '7' });
      await phoneBack();
      await expect("the phone's Back on the level step", { tab: 'Home' });
      // Over SOS, opened from a question: SOS closes first, and the question is still there.
      await s.tab('Check-In');
      await page.waitForTimeout(READ_MS);
      await s.tap(s.btn('Continue'));
      await answer('Caught in anxious thoughts');
      await s.tap(page.locator('.sos-fab'), 'SOS');
      await page.locator('.sos-overlay').waitFor();
      await phoneBack();
      await page.waitForTimeout(300);
      await expect("the phone's Back over SOS", { tab: 'Check-In', step: Q[1], sos: false });
      // 'Close SOS' is where '← Back' is: a quick second tap on it (real touchscreen taps) leaves the question where it was.
      for (const gap of [150, 300, 500]) {
        await s.tap(page.locator('.sos-fab'), 'SOS');
        await page.locator('.sos-overlay').waitFor();
        await page.waitForTimeout(400);
        const r = await page.getByRole('button', { name: 'Close SOS' }).boundingBox();
        const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
        const onBack = await page.evaluate(([x, y]) => { const b = document.querySelector('.checkin-back').getBoundingClientRect(); return x > b.left && x < b.right && y > b.top && y < b.bottom; }, [x, y]);
        if (!onBack) wrong.push(`'Close SOS' (${x}, ${y}) is not where '← Back' is: this check no longer checks anything`);
        const t0 = Date.now();
        await page.touchscreen.tap(x, y);
        const rest = gap - (Date.now() - t0);
        if (rest > 0) await page.waitForTimeout(rest);
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(400);
        await expect(`'Close SOS' tapped twice ${gap}ms apart over question 2`, { step: Q[1], sos: false });
      }
      await phoneBack();
      await expect("… then on question 2", { step: Q[0], chosen: ['Caught in anxious thoughts'] });
      // '← Back', tapped.
      await answer('Caught in anxious thoughts');
      await page.waitForTimeout(READ_MS);
      await s.tap(s.btn('Back'));
      await page.waitForTimeout(200);
      await expect("'← Back' on question 2", { step: Q[0], chosen: ['Caught in anxious thoughts'] });
      // An answer, then Back before the next question has come (220ms): back from the question showing.
      await page.waitForTimeout(READ_MS);
      await page.locator('.option-btn', { hasText: 'Caught in anxious thoughts' }).click();
      await s.btn('Back').click();
      await page.waitForTimeout(500);
      await expect("'← Back' just after an answer on question 1", { step: 'How strong is your anxiety right now?' });
      // The results: Back leaves for Home; the check-in is saved.
      await page.waitForTimeout(READ_MS);
      await s.tap(s.btn('Continue'));
      for (const a of ['Caught in anxious thoughts', 'Racing or looping thoughts', 'To get distance from my thoughts']) await answer(a);
      await page.getByText("Here's what might help").waitFor();
      await phoneBack();
      await expect("the phone's Back on the results", { tab: 'Home' });
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ac-checkins') || '[]'));
      if (saved.length !== 1 || saved[0].feeling !== 'Caught in anxious thoughts') wrong.push(`saved: ${JSON.stringify(saved)}`);
      if (c.blocked.length) wrong.push(`a tap did not reach ${JSON.stringify(c.blocked)}`);
    } catch (e) {
      wrong.push(String(e.message).split('\n')[0]);
    }
    for (const e of c.errors) errors.push(e);
    await c.context.close();
    check("Check-in: the phone's Back steps back a question, and from the first to the level step, keeping the answers and the level, then leaves for Home; over SOS it closes SOS first; on the results it leaves for Home; '← Back' does the same, also tapped before the next question has come, but not with a quick second tap on 'Close SOS' (150-500ms); on the level step Back is unseen and unreachable, and the progress holds still",
      wrong.length === 0, wrong.join('; '));
  }

  // ── Check-in results: a note typed but not saved is kept (round 15: it was thrown away without a
  //    word on leaving). With real touchscreen taps and typing, at 360x640 100% and 412x915 200%: the
  //    note is saved as the field is left (a tap elsewhere, the SOS pill, a practice), as the results
  //    go (the phone's Back, with the keyboard put away first and the field still focused; another
  //    tab), and before 'Take the check-in again' starts a new one, which does not have it; 'Save
  //    note' then reads 'Note saved ✓'. Tapped, 'Save note' still saves. Nothing is saved for a field
  //    left empty.
  {
    const C = require('../layout/capture.cjs');
    const wrong = [];
    let runs = 0;
    const NOTE = 'Argument with my sister before work';
    for (const [w, h, k] of [[360, 640, 1], [412, 915, 2]]) {
      for (const how of ['Back', 'tab', 'tap elsewhere', 'SOS', 'practice', 'again', 'Save note', 'empty']) {
        const c = await C.openScene(browser, { id: 'c', w, h, text: k }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
        const s = C.sceneApi(c), page = c.page;
        const where = `${w}x${h} ${k * 100}%, ${how}`;
        const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('ac-checkins') || '[]'));
        const tapOn = async loc => {
          await loc.evaluate(el => el.scrollIntoView({ block: 'center' }));
          await page.waitForTimeout(150);
          const r = await loc.boundingBox();
          await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
        };
        try {
          await s.load();
          await s.tab('Check-In');
          await page.waitForTimeout(READ_MS);
          await tapOn(s.btn('Continue'));
          for (const a of ['Caught in anxious thoughts', 'Racing or looping thoughts', 'To get distance from my thoughts']) {
            await page.waitForTimeout(READ_MS);
            await tapOn(page.locator('.option-btn', { hasText: a }));
          }
          await page.getByText("Here's what might help").waitFor();
          await page.waitForTimeout(READ_MS);
          const field = page.locator('.results-wrap textarea');
          await tapOn(field);
          // The keyboard comes up (the web view gets shorter), the note is typed, and the keyboard is
          // put away (the phone's own Back, or its key), the field still focused.
          await page.setViewportSize({ width: w, height: Math.round(h * 0.55) });
          await page.waitForTimeout(250);
          if (how !== 'empty') await page.keyboard.type(NOTE, { delay: 5 });
          await page.waitForTimeout(150);
          runs++;
          if ((await saved())[0]?.note) wrong.push(`${where}: saved while still typing`);
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(300);
          if (!(await field.evaluate(el => el === document.activeElement))) wrong.push(`${where}: the field lost focus as the keyboard went (what this checks)`);
          const button = page.locator('.results-wrap .btn-secondary');
          if (how === 'Back') {
            await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
            await page.waitForTimeout(300);
            if (await page.locator('.nav-tab.active').textContent() !== 'Home') wrong.push(`${where}: the phone's Back did not leave for Home`);
          } else if (how === 'tab') {
            await tapOn(page.locator('.nav-tab', { hasText: 'Home' }));
            await page.waitForTimeout(300);
          } else if (how === 'tap elsewhere') {
            await tapOn(page.locator('.results-title'));
            await page.waitForTimeout(300);
            if ((await button.textContent()).trim() !== 'Note saved ✓' || !(await button.isDisabled())) wrong.push(`${where}: the button reads '${(await button.textContent()).trim()}'`);
          } else if (how === 'SOS') {
            await page.touchscreen.tap(...await page.locator('.sos-fab').boundingBox().then(r => [r.x + r.width / 2, r.y + r.height / 2]));
            await page.locator('.sos-overlay').waitFor();
            await page.waitForTimeout(300);
          } else if (how === 'practice') {
            await tapOn(page.locator('.results-exercises .exercise-card').first());
            await page.locator('.exercise-modal').waitFor();
            await page.waitForTimeout(300);
          } else if (how === 'again') {
            await tapOn(s.btn('Take the check-in again'));
            await page.waitForTimeout(300);
          } else if (how === 'Save note') {
            await tapOn(button);
            await page.waitForTimeout(300);
            if ((await button.textContent()).trim() !== 'Note saved ✓') wrong.push(`${where}: the button reads '${(await button.textContent()).trim()}'`);
          } else if (how === 'empty') {
            await tapOn(page.locator('.nav-tab', { hasText: 'Home' }));
            await page.waitForTimeout(300);
          }
          const all = await saved();
          const want = how === 'empty' ? undefined : NOTE;
          if (all.length !== 1 || all[0].note !== want) wrong.push(`${where}: saved ${JSON.stringify(all.map(e => e.note ?? null))}, not ${JSON.stringify(want ?? null)}`);
          if (how === 'again') {
            // The new check-in starts without the note, and its own results' field is empty.
            await page.waitForTimeout(READ_MS);
            await tapOn(s.btn('Continue'));
            for (const a of ['Caught in anxious thoughts', 'Racing or looping thoughts', 'To get distance from my thoughts']) {
              await page.waitForTimeout(READ_MS);
              await tapOn(page.locator('.option-btn', { hasText: a }));
            }
            await page.getByText("Here's what might help").waitFor();
            await page.waitForTimeout(300);
            const again = await saved();
            if (again.length !== 2 || again.filter(e => e.note === NOTE).length !== 1 || await field.inputValue() !== '') wrong.push(`${where}: after the second check-in ${JSON.stringify(again.map(e => e.note ?? null))}, field '${await field.inputValue()}'`);
          }
        } catch (e) {
          wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
        }
        for (const e of c.errors) errors.push(e);
        await c.context.close();
      }
    }
    check("Check-in results: a note typed and not saved is kept as the field is left (a tap elsewhere, then 'Note saved ✓'; the SOS pill; a practice), as the results go (the phone's Back, another tab) and before 'Take the check-in again' (the new one without it); 'Save note' still saves; an empty field saves nothing (360x640 100%, 412x915 200%, real touchscreen taps and typing)",
      wrong.length === 0 && runs === 16, `${runs} runs; ${wrong.join('; ')}`);
  }

  // ── Check-in: the SOS button is the pill in the top-right corner (a round one above the tab bar sat
  //    on Continue, the answers and the results' Open SOS and Call 988), and each step's top row keeps
  //    that corner free: as each step opens, the pill is on none of its words or controls, at any size, and the question
  //    starts where it did (64px down). Open SOS and Call 988 after a hard check-in take taps at both
  //    ends. With the layout capture's text size (multiplied as the page loads, as Android does).
  {
    const C = require('../layout/capture.cjs');
    const wrong = [];
    for (const [w, text] of [[360, 1], [320, 1], [412, 1], [360, 1.3], [320, 1.3], [360, 2], [320, 2], [300, 2]]) {
      const c = await C.openScene(browser, { id: 'c', w, h: 640, text }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x640, ${text * 100}%`;
      // Whatever of the step is under the pill, as it is now (nothing scrolled), and the pill itself.
      const look = (step, own = []) => page.evaluate(([step, own]) => {
        const pill = document.querySelector('.sos-fab');
        if (!pill) return `${step}: no SOS button`;
        const p = pill.getBoundingClientRect(), sc = document.querySelector('.screen');
        const out = [];
        if (p.height < 48 || p.width < 48 || Math.round(p.top) !== 10 || Math.round(innerWidth - p.right) !== 16 || parseFloat(getComputedStyle(pill).borderTopLeftRadius) < p.height / 2) out.push(`not the 48px pill at the top right: ${JSON.stringify([Math.round(p.width), Math.round(p.height), Math.round(p.top), Math.round(innerWidth - p.right)])}`);
        if (sc.scrollTop !== 0) out.push(`opened scrolled ${sc.scrollTop}`);
        const hit = document.elementFromPoint((p.left + p.right) / 2, (p.top + p.bottom) / 2);
        if (hit !== pill) out.push('the pill is not on top');
        const wrap = document.querySelector('.checkin-wrap, .results-wrap');
        const parts = 'button, a, input, textarea, .progress-bar, .q-text, .q-sub, .intensity-display, .intensity-ends span, .distress-title, .distress-text, .results-hero > *, .home-section-title, .option-text, .option-emoji';
        for (const e of wrap.querySelectorAll(parts)) {
          const r = e.getBoundingClientRect();
          if (r.width && r.height && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top) {
            out.push(`on '${(e.getAttribute('aria-label') || e.textContent || e.className).trim().slice(0, 24)}'`);
          }
        }
        const q = document.querySelector('.q-text');
        if (q && q.getBoundingClientRect().top - sc.getBoundingClientRect().top > 65) out.push(`question pushed down to ${Math.round(q.getBoundingClientRect().top)}`);
        // The given buttons take a tap at the middle of each side (3px in: they are rounded), wherever that
        // is on screen above the tab bar (at 200% text Call 988 can start below it, a scroll away).
        for (const name of own) {
          const b = [...wrap.querySelectorAll('button, a')].find(e => e.textContent.trim() === name);
          const r = b.getBoundingClientRect();
          const mx = (r.left + r.right) / 2, my = (r.top + r.bottom) / 2;
          const navTop = document.querySelector('.nav').getBoundingClientRect().top;
          const corners = [[r.left + 3, my], [r.right - 3, my], [mx, r.top + 3], [mx, r.bottom - 3]].filter(([, y]) => y < navTop);
          const missed = corners.filter(([x, y]) => { const h = document.elementFromPoint(x, y); return !h || !b.contains(h); });
          if (missed.length) out.push(`${name}: a tap at ${JSON.stringify(missed.map(m => m.map(Math.round)))} reaches ${missed.map(([x, y]) => { const h = document.elementFromPoint(x, y); return h && (h.closest('.sos-fab') ? 'SOS' : h.className); }).join(', ')}`);
        }
        return out.length ? `${step}: ${out.join('; ')}` : null;
      }, [step, own]);
      try {
        await s.load();
        await s.tab('Check-In');
        const found = [];
        const note = x => { if (x) found.push(x); };
        note(await look('level'));
        await page.locator('.intensity-slider').fill('9');
        await page.waitForTimeout(READ_MS);
        await s.tap(s.btn('Continue'));
        for (const [step, answer] of [['question 1', 'Overwhelmed or panicky'], ['question 2', 'Racing or looping thoughts'], ['question 3', 'To calm my body down']]) {
          await page.waitForTimeout(READ_MS);
          note(await look(step));
          await s.tap(page.locator('.option-btn', { hasText: answer }), answer);
        }
        await page.locator('.distress-card').waitFor();
        await page.waitForTimeout(READ_MS);
        note(await look('results after a hard check-in', ['Open SOS', 'Call 988']));
        if (w === 360 && text === 2) await page.screenshot({ path: `${OUT}/t11-checkin-results-pill-360-200.png` });
        await s.tap(s.btn('Take the check-in again'));
        await page.waitForTimeout(150);
        await page.locator('.intensity-slider').fill('3');
        await page.waitForTimeout(READ_MS);
        await s.tap(s.btn('Continue'));
        for (const answer of ['Caught in anxious thoughts', 'Racing or looping thoughts', 'To get distance from my thoughts']) {
          await page.waitForTimeout(READ_MS);
          await s.tap(page.locator('.option-btn', { hasText: answer }), answer);
        }
        await page.getByText("Here's what might help").waitFor();
        await page.waitForTimeout(150);
        note(await look('results'));
        if (c.blocked.length) found.push(`a tap did not reach ${JSON.stringify(c.blocked)}`);
        if (found.length) wrong.push(`${where}: ${found.join(' | ')}`);
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check('Check-in at 100%, 130% and 200% text, 300-412 wide: SOS is the 48px pill at the top right, and as each step and the results open it is on none of their words or controls; the questions start where they did; Open SOS and Call 988 take taps at both ends',
      wrong.length === 0, wrong.join('; '));
  }

  // ── After a hard check-in, Open SOS and Call 988 are whole on the results' first screen, above the
  //    tab bar, from 300 to 412 wide at every text size up to 200% (the card starts under the SOS
  //    pill's corner rather than under an empty row, and at large text on a short screen the line under
  //    its heading makes way). The line is there at the normal size and where there is room. With the
  //    layout capture's text size.
  {
    const C = require('../layout/capture.cjs');
    const wrong = [], kept = [];
    const sizes = [];
    for (const w of [300, 320, 340, 360, 412]) for (const text of [1, 1.3, 1.5, 1.7, 1.8, 1.9, 2]) sizes.push([w, 640, text]);
    sizes.push([320, 600, 2], [360, 600, 2], [360, 720, 2], [412, 915, 2]);
    for (const [w, h, text] of sizes) {
      const c = await C.openScene(browser, { id: 'c', w, h, text }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x${h}, ${Math.round(text * 100)}%`;
      try {
        await s.load();
        await s.tab('Check-In');
        await page.locator('.intensity-slider').fill('9');
        await page.waitForTimeout(READ_MS);
        await s.tap(s.btn('Continue'));
        for (const answer of ['Overwhelmed or panicky', 'Racing or looping thoughts', 'To calm my body down']) {
          await page.waitForTimeout(READ_MS);
          await s.tap(page.locator('.option-btn', { hasText: answer }), answer);
        }
        await page.locator('.distress-card').waitFor();
        await page.waitForTimeout(150);
        const m = await page.evaluate(() => {
          const nav = document.querySelector('.nav').getBoundingClientRect().top, sc = document.querySelector('.screen');
          const at = name => { const b = [...document.querySelectorAll('.distress-card .btn')].find(e => e.textContent.trim() === name).getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; };
          return { nav: Math.round(nav), scrolled: sc.scrollTop, sos: at('Open SOS'), call: at('Call 988'), line: getComputedStyle(document.querySelector('.distress-text')).display !== 'none' };
        });
        if (m.scrolled !== 0 || m.sos[0] < 0 || m.sos[1] > m.nav || m.call[1] > m.nav) wrong.push(`${where}: ${JSON.stringify(m)}`);
        if (m.line) kept.push(`${w}x${h}@${text}`);
        if (w === 320 && h === 640 && text === 2) await page.screenshot({ path: `${OUT}/t12-checkin-results-320-200.png` });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("After a hard check-in, Open SOS and Call 988 are whole on the results' first screen above the tab bar, 300-412 wide (640 high, and 320x600 to 412x915) at 100-200% text",
      wrong.length === 0, wrong.join('; '));
    const keep = ['300x640@1', '360x640@1', '412x640@1', '360x640@1.3', '320x640@1.5', '412x915@2'];
    check("… with the line under its heading ('If it feels like too much…') at the normal size, 130%, 150% and on a tall phone at 200%",
      keep.every(k => kept.includes(k)), { kept });
  }

  // ── The check-in's first step and Welcome at large text: where their main button (Continue, 'Get
  //    started') would be under the tab bar or below the screen as it opens, either it is whole above
  //    them, taking a tap, or the bottom of the screen says it goes on (a fade with a down arrow, just
  //    above the tab bar), and says so only then; scrolled until it is whole, it is held there (above
  //    the tab bar), taking its own tap, never over the words above it. At 100% on usual phones, where
  //    it always was (32px under the scale's ends, 28px under Welcome's words), with no bar. With the
  //    layout capture's text size. (main-action.cjs sweeps 192 sizes.)
  {
    const C = require('../layout/capture.cjs');
    const wrong = [];
    let cued = 0, held = 0;
    const look = (page, welcome) => page.evaluate(welcome => {
      const wrap = document.querySelector(welcome ? '.welcome-overlay .main-action' : '.checkin-wrap .main-action');
      const sc = wrap.closest('.exercise-scroll, .screen'), v = sc.getBoundingClientRect();
      const floor = welcome ? v.bottom : document.querySelector('.nav').getBoundingClientRect().top;
      const b = wrap.querySelector('.btn-primary'), r = b.getBoundingClientRect();
      const shown = Math.max(0, Math.min(r.bottom, floor) - Math.max(r.top, v.top));
      const y = (Math.max(r.top, v.top) + Math.min(r.bottom, floor)) / 2, hit = shown > 4 ? document.elementFromPoint((r.left + r.right) / 2, y) : null;
      const cue = wrap.querySelector('.more-below'), c = cue.getBoundingClientRect();
      const words = wrap.previousElementSibling.getBoundingClientRect(), bar = wrap.querySelector('.main-action-bar').getBoundingClientRect();
      return {
        top: Math.round(r.top), bottom: Math.round(r.bottom), floor: Math.round(floor), part: shown / r.height, taps: !!hit && b.contains(hit),
        whole: r.top >= v.top - 0.5 && r.bottom <= floor + 0.5, pinned: wrap.hasAttribute('data-pin'),
        cue: wrap.dataset.more === 'below' && getComputedStyle(cue).display !== 'none' && Math.abs(c.bottom - floor) < 1,
        under: Math.round(r.top - words.bottom), clear: words.bottom <= bar.top + 0.5,
      };
    }, welcome);
    const sizes = [[360, 568, 1.3], [360, 592, 1.3], [320, 640, 1.3], [360, 640, 1.5], [393, 780, 1.8], [412, 867, 2], [360, 640, 2], [412, 915, 2], [360, 640, 1], [320, 640, 1], [412, 915, 1], [360, 568, 1]];
    for (const welcome of [false, true]) for (const [w, h, text] of sizes) {
      const c = await C.openScene(browser, { id: 'c', w, h, text }, { mode: 'web', seed: { storage: { 'ac-settings': { onboarded: !welcome } } } });
      const s = C.sceneApi(c), page = c.page;
      const where = `${welcome ? 'Welcome' : 'check-in'} ${w}x${h}, ${Math.round(text * 100)}%`;
      try {
        await s.load();
        if (!welcome) await s.tab('Check-In');
        await page.waitForTimeout(300);
        const a = await look(page, welcome);
        if (text === 1 && h > 600) {
          if (a.pinned || a.cue || !a.whole || !a.taps || a.under !== (welcome ? 28 : 32)) wrong.push(`${where}: not where it was: ${JSON.stringify(a)}`);
        } else if (!a.whole || a.cue) {
          if (a.cue) cued++;
          if (a.whole ? a.cue : !a.cue) wrong.push(`${where} as it opens: ${JSON.stringify(a)}`);
        } else if (!a.taps) wrong.push(`${where}: whole but a tap misses it: ${JSON.stringify(a)}`);
        // Scrolled as a person does, until it is whole; then a tap on it.
        await page.evaluate(welcome => {
          const wrap = document.querySelector(welcome ? '.welcome-overlay .main-action' : '.checkin-wrap .main-action'), sc = wrap.closest('.exercise-scroll, .screen');
          const floor = welcome ? sc.getBoundingClientRect().bottom : document.querySelector('.nav').getBoundingClientRect().top;
          const r = wrap.querySelector('.btn-primary').getBoundingClientRect();
          if (r.bottom > floor) sc.scrollTop += r.bottom - floor + 4;
        }, welcome);
        await page.waitForTimeout(150);
        const b = await look(page, welcome);
        if (b.pinned) held++;
        if (!b.whole || !b.taps || b.cue || !b.clear) wrong.push(`${where} scrolled until it is whole: ${JSON.stringify(b)}`);
        await s.tap(s.btn(welcome ? 'Get started' : 'Continue'));
        if (welcome) await page.locator('.welcome-overlay').waitFor({ state: 'detached', timeout: 3000 });
        else await page.locator('.option-btn').first().waitFor({ timeout: 3000 });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("Check-in's first step and Welcome at 130-200% text on 320-412 wide phones: Continue and 'Get started' whole (taking a tap) or the screen says it goes on below, and only then; scrolled until whole, they are held above the tab bar or the screen's bottom, taking their tap, never over the words; at 100% where they always were",
      wrong.length === 0 && cued >= 6 && held >= 6, `${cued} cued, ${held} held; ${wrong.join(' | ')}`);
  }

  // ── SOS on the four tabs: the same pill in the same place (the top-right corner, as on Check-In and
  //    every screen over the tabs), and each tab's top row keeps that corner free: as a tab opens, the
  //    pill is on none of its words or controls at 100%, 130% and 200% text, 320 to 412 wide. Home's
  //    time of day and Meditate's and Toolbox's titles start where they did at the normal size (52px),
  //    and at any size no lower than under the pill (58px). Home's Settings sits just before the pill.
  //    In the afternoon, Home's longest 'Good afternoon'. With the layout capture's text size.
  {
    const C = require('../layout/capture.cjs');
    const off = (12 - new Date().getUTCHours() + 48 + 2) % 24; // a zone where it is about 2pm now
    const tz = off === 0 ? 'Etc/GMT' : off > 12 ? `Etc/GMT+${24 - off}` : `Etc/GMT-${off}`;
    const wrong = [];
    for (const w of [320, 360, 412]) for (const text of [1, 1.3, 2]) {
      const c = await C.openScene(browser, { id: 'c', w, h: 640, text }, { tz, seed: { demo: true, storage: { 'ac-settings': { onboarded: true } } } });
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x640, ${Math.round(text * 100)}%`;
      const look = (name, first) => page.evaluate(([name, first]) => {
        const pill = document.querySelector('.sos-fab'), sc = document.querySelector('.screen');
        if (!pill) return { name, out: ['no SOS button'] };
        const p = pill.getBoundingClientRect();
        const out = [];
        const meets = r => r.width > 0 && r.height > 0 && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top;
        if (sc.scrollTop !== 0) out.push(`opened scrolled ${sc.scrollTop}`);
        const hit = document.elementFromPoint((p.left + p.right) / 2, (p.top + p.bottom) / 2);
        if (hit !== pill) out.push('the pill is not on top');
        for (const e of sc.querySelectorAll('button, a, input, select, textarea')) {
          if (meets(e.getBoundingClientRect())) out.push(`on '${(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 24)}'`);
        }
        const walk = document.createTreeWalker(sc, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (!n.textContent.trim() || n.parentElement.closest('.sos-space')) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          for (const line of r.getClientRects()) if (meets(line)) { out.push(`on the words '${n.textContent.trim().slice(0, 24)}'`); break; }
        }
        // Where the first line starts: its element's top, or lower where the line is pushed down inside
        // it (its words then start further below the element's top than their line height puts them).
        const f = document.querySelector(first);
        let firstTop = null, lineTop = null;
        if (f) {
          const r = document.createRange();
          r.selectNodeContents(f);
          const words = r.getClientRects()[0], lh = parseFloat(getComputedStyle(f).lineHeight);
          firstTop = Math.round(f.getBoundingClientRect().top);
          lineTop = Math.round(words.top - (lh ? (lh - words.height) / 2 : 0));
          // No word of it broken across two lines (to fit beside the corner).
          for (const n of f.childNodes) {
            if (n.nodeType !== 3) continue;
            for (const m of n.textContent.matchAll(/\S+/g)) {
              const wr = document.createRange();
              wr.setStart(n, m.index);
              wr.setEnd(n, m.index + m[0].length);
              if (new Set([...wr.getClientRects()].map(x => Math.round(x.top))).size > 1) out.push(`'${m[0]}' broken across lines`);
            }
          }
        }
        const settings = document.querySelector('.settings-btn');
        let set = null;
        if (settings) {
          const r = settings.getBoundingClientRect();
          const h = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
          set = { w: Math.round(r.width), h: Math.round(r.height), gap: Math.round(p.left - r.right), own: !!h && settings.contains(h) };
        }
        return { name, pill: [Math.round(p.top), Math.round(innerWidth - p.right), Math.round(p.width), Math.round(p.height), parseFloat(getComputedStyle(pill).borderTopLeftRadius) >= p.height / 2], firstTop, lineTop, set, out };
      }, [name, first]);
      try {
        await s.load();
        const seen = [];
        seen.push(await look('Home', '.home-time-label'));
        await s.tab('Check-In');
        seen.push(await look('Check-In', '.q-text'));
        await s.tab('Meditate');
        seen.push(await look('Meditate', '.toolbox-title'));
        await s.tab('Toolbox');
        seen.push(await look('Toolbox', '.toolbox-title'));
        const found = [];
        const place = JSON.stringify(seen[0].pill);
        for (const t of seen) {
          const [top, right, , hh, round] = t.pill;
          if (top !== 10 || right !== 16 || hh < 48 || !round) found.push(`${t.name}: not the 48px pill 10px from the top and 16px from the right: ${JSON.stringify(t.pill)}`);
          if (JSON.stringify(t.pill) !== place) found.push(`${t.name}: SOS at ${JSON.stringify(t.pill)}, on Home at ${place}`);
          if (t.out.length) found.push(`${t.name}: ${t.out.join(', ')}`);
          const at = t.name === 'Check-In' ? 64 : 52;
          if (t.firstTop === null || t.lineTop > (t.name === 'Check-In' ? 65 : 59) || (text === 1 && (t.firstTop !== at || Math.abs(t.lineTop - at) > 1))) found.push(`${t.name}: its first line starts at ${t.lineTop} (its element at ${t.firstTop})`);
        }
        const set = seen[0].set;
        if (!set || set.w < 44 || set.h < 44 || set.gap < 8 || !set.own) found.push(`Home's Settings: ${JSON.stringify(set)}`);
        if (found.length) wrong.push(`${where}: ${found.join(' | ')}`);
        if (w === 320 && text === 2) await page.screenshot({ path: `${OUT}/t13-toolbox-sos-320-200.png` });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("SOS on Home, Check-In, Meditate and Toolbox: the same 48px pill in the same top-right corner, on none of a tab's words or controls as it opens, at 100%, 130% and 200% text, 320-412 wide; the tabs' first lines where they were at 100% (no lower than under the pill at any size, no word broken to fit beside it); Home's Settings 44px, just before it",
      wrong.length === 0, wrong.join('; '));
  }

  // ── SOS over a scrolled tab: a quick second tap on 'Close SOS' (real touchscreen taps 150-550ms
  //    apart, SOS opened with a real tap on the pill) lands on the card the tab has scrolled under
  //    it (Toolbox's Box Breathing, Meditate's 'Panic, Right Now' and Voice & sounds, Home's featured
  //    practice) and opens nothing: for 600ms after SOS closes the app takes no tap but on the pill.
  //    700ms apart the tap is meant, and opens the card. In Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    const cases = [['Toolbox', 260, 360, 640, 1], ['Toolbox', 330, 360, 640, 2], ['Toolbox', 200, 320, 568, 1], ['Meditate', 300, 360, 640, 1], ['Meditate', 160, 412, 915, 1.3], ['Home', 400, 360, 640, 1]];
    const jobs = cases.flatMap(([name, scroll, w, h, text]) => [150, 350, 550, 700].map(gap => async () => {
      const c = await C.openScene(browser, { id: 'c', w, h, text }, { seed: { demo: true, storage: { 'ac-settings': C.PHONE, 'ac-meditations': C.MEDITATIONS } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${name} scrolled ${scroll}, ${w}x${h}, ${Math.round(text * 100)}%, ${gap}ms`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => { window.__clicks = []; addEventListener('click', e => window.__clicks.push(e.timeStamp), true); });
        await s.tab(name);
        await page.evaluate(y => { document.querySelector('.screen').scrollTop = y; }, scroll);
        await page.waitForTimeout(300);
        const pill = await page.locator('.sos-fab').boundingBox();
        await page.touchscreen.tap(pill.x + pill.width / 2, pill.y + pill.height / 2);
        await page.getByText('This feeling will pass.').waitFor();
        await page.waitForTimeout(1000);
        const r = await page.getByRole('button', { name: 'Close SOS' }).boundingBox();
        const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
        await page.evaluate(() => { window.__clicks = []; });
        const t0 = Date.now();
        await page.touchscreen.tap(x, y);
        const rest = gap - (Date.now() - t0);
        if (rest > 0) await page.waitForTimeout(rest);
        const under = await page.evaluate(([x, y]) => { const b = document.elementFromPoint(x, y)?.closest('button, a, [role=button]'); return b ? (b.getAttribute('aria-label') || b.textContent.trim()).slice(0, 30) : null; }, [x, y]);
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(700);
        const m = await page.evaluate(() => ({
          opened: [...document.querySelectorAll('.exercise-overlay')].map(e => e.querySelector('.exercise-title, .player-title')?.textContent || e.className).join(', '),
          scrolled: document.querySelector('.screen').scrollTop,
          apart: window.__clicks.length === 2 ? Math.round(window.__clicks[1] - window.__clicks[0]) : `${window.__clicks.length} clicks`,
        }));
        if (!under) wrong.push(`${where}: nothing to tap under 'Close SOS': this check no longer checks anything`);
        if (typeof m.apart !== 'number' || (gap < 600 ? m.apart > 590 : m.apart < 610)) wrong.push(`${where}: the taps came ${m.apart}ms apart`);
        else if (gap < 600 && m.opened) wrong.push(`${where}: 'Close SOS' twice, ${m.apart}ms apart, opened ${m.opened} (under the finger: ${under})`);
        else if (gap > 600 && !m.opened) wrong.push(`${where}: a tap on ${under} ${m.apart}ms after SOS closed opened nothing`);
        if (m.scrolled < scroll - 2) wrong.push(`${where}: the tab is no longer scrolled (${m.scrolled})`);
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }));
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(j => j()));
    check("SOS over a scrolled tab (Toolbox, Meditate, Home; 320-412 wide, 100-200%, Android's fonts): 'Close SOS' tapped twice 150-550ms apart opens nothing of the card under it; 700ms apart, the card opens",
      wrong.length === 0, wrong.join('; '));
  }

  // ── Check-in and SOS answers at large text on narrow screens: the words stay inside their cards
  //    (where the longest word does not fit beside the picture, the words go under it), no word is
  //    split, and nothing pans sideways. At 100% and 130% the words stay beside the picture.
  {
    const C = require('../layout/capture.cjs');
    const wrong = [];
    // Each answer: its words' ink against the card's inside, words split across lines, and whether the
    // words are beside the picture or under it.
    const answers = page => page.evaluate(() => [...document.querySelectorAll('.option-btn')].filter(b => b.getClientRects().length).map(b => {
      const t = b.querySelector('.option-text'), em = b.querySelector('.option-emoji');
      const card = b.getBoundingClientRect(), cs = getComputedStyle(b);
      const inner = { left: card.left + parseFloat(cs.borderLeftWidth), right: card.right - parseFloat(cs.borderRightWidth) };
      const node = t.firstChild, r = document.createRange();
      let ink = [Infinity, -Infinity], split = [], lastTop = null;
      for (let i = 0; i < node.length; i++) {
        r.setStart(node, i); r.setEnd(node, i + 1);
        const rect = r.getClientRects()[0];
        if (!rect) continue;
        if (node.data[i] !== ' ') ink = [Math.min(ink[0], rect.left), Math.max(ink[1], rect.right)];
        if (lastTop !== null && Math.abs(rect.top - lastTop) > 3 && !/[\s\-—]/.test(node.data[i - 1]) && node.data[i] !== ' ') split.push(node.data.slice(Math.max(0, i - 6), i + 6));
        lastTop = rect.top;
      }
      const e = em && getComputedStyle(em).display !== 'none' ? em.getBoundingClientRect() : null;
      return { text: t.textContent, out: Math.round(Math.max(inner.left - ink[0], ink[1] - inner.right)), split, beside: !e || (e.right <= t.getBoundingClientRect().left && e.bottom > t.getBoundingClientRect().top) };
    }));
    const pans = page => page.evaluate(() => [...document.querySelectorAll('.screen, .exercise-scroll, .sos-overlay *')].some(e => e.scrollWidth > e.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowX)) || document.documentElement.scrollWidth > innerWidth);
    for (const [w, text] of [[300, 2], [320, 2], [340, 2], [300, 1.8], [320, 1.8], [340, 1.8], [360, 1.3], [320, 1.3], [360, 1], [320, 1]]) {
      const c = await C.openScene(browser, { id: 'o', w, h: 640, text }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x640, ${text * 100}%`;
      const large = text >= 1.8;
      const judge = (step, list) => {
        for (const a of list) {
          if (a.out > 0) wrong.push(`${where}, ${step}: '${a.text}' runs ${a.out}px out of its card`);
          if (a.split.length) wrong.push(`${where}, ${step}: '${a.text}' split at ${JSON.stringify(a.split)}`);
          if (!large && !a.beside) wrong.push(`${where}, ${step}: '${a.text}' is not beside its picture`);
        }
      };
      try {
        await s.load();
        await s.tab('Check-In');
        await page.waitForTimeout(READ_MS);
        await s.tap(s.btn('Continue'));
        for (const step of ['question 1', 'question 2', 'question 3']) {
          await page.waitForTimeout(READ_MS);
          judge(step, await answers(page));
          if (await pans(page)) wrong.push(`${where}, ${step}: pans sideways`);
          if (w === 320 && text === 2 && step === 'question 1') await page.screenshot({ path: `${OUT}/t12-checkin-answers-320-200.png` });
          await page.locator('.option-btn').last().evaluate(e => e.click());
        }
        await page.getByText("Here's what might help").waitFor();
        await s.tap(page.locator('.sos-fab'), 'SOS');
        // (Where a tap moved SOS on, the next step takes no tap for 450ms: each step is given a moment.)
        for (const b of ['Skip breathing', 'Skip grounding', 'Continue']) { await page.waitForTimeout(500); await s.tap(s.btn(b), b); }
        await page.getByText('How are you now?').waitFor();
        await page.waitForTimeout(300);
        judge('SOS, How are you now?', await answers(page));
        if (await pans(page)) wrong.push(`${where}, SOS: pans sideways`);
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("Check-in and SOS answers, 300-340 wide at 180% and 200% text: every answer's words inside its card, no word split, nothing panning sideways; at 100% and 130% the words beside the picture",
      wrong.length === 0, wrong.join('; '));
  }

  // ── Meditate: closing up the list or a long request leaves the button where it was
  for (const k of [1, 2]) {
    const saved = Array.from({ length: 12 }, (_, i) => meditation(i + 1));
    saved[11] = meditation(12, { title: 'Before a Difficult Conversation', prompt: LONG_PROMPT + ' ' + LONG_PROMPT });
    const page = await open(browser, { storage: { 'ac-meditations': saved } }, errors);
    await tab(page, 'Meditate');
    await zoom(page, k);
    const yours = page.locator('.home-section', { hasText: 'Your meditations' });
    // Brought to a spot on the screen by scrolling, the way a finger would, then tapped there.
    const placeAt = (loc, y) => loc.evaluate((el, y) => { const sc = el.closest('.screen'); sc.scrollTop += el.getBoundingClientRect().top - y; }, y);
    const topOf = loc => loc.evaluate(el => Math.round(el.getBoundingClientRect().top));
    // A person's pause between taps (Meditate holds a quick second tap where one moved what was under
    // the finger, and these are brought to where the last one was).
    const read = () => page.waitForTimeout(500);
    await yours.getByRole('button', { name: 'Show all 12' }).tap();
    await zoom(page, k);
    const toggle = yours.locator('button[aria-expanded]').last();
    await placeAt(toggle, 300);
    const before = await topOf(toggle);
    await read();
    await toggle.tap();
    const after = await topOf(toggle);
    const third = await yours.locator('.saved-med').nth(2).evaluate(e => Math.round(e.getBoundingClientRect().bottom));
    check(`${k * 100}% text: 'Show fewer' leaves its button where it was, the three newest just above it`,
      Math.abs(after - before) <= 2 && await toggle.textContent() === 'Show all 12' && third <= after && third > 0, { before, after, third });
    const first = yours.locator('.saved-med').first();
    await read();
    await first.getByRole('button', { name: 'Show more' }).tap();
    const less = first.getByRole('button', { name: 'Show less' });
    await placeAt(less, 200);
    const b2 = await topOf(less);
    await read();
    await less.tap();
    const a2 = await topOf(first.getByRole('button', { name: 'Show more' }));
    check(`${k * 100}% text: 'Show less' leaves its button where it was`, Math.abs(a2 - b2) <= 2, { before: b2, after: a2 });
    await page.close();
  }

  // ── Meditate: a saved meditation's delete X tapped twice quickly (real touchscreen taps 150, 300
  //    and 500ms apart, at 360x640 at 100% and 200%, 320x640 at 130% and 412x915 at 200%, in Android's
  //    fonts) opens no player: the X keeps its room while Delete and Keep show, unseen, so the play
  //    button stays as wide as it was and the second tap lands on that room (and is held). Delete and
  //    Keep show, with focus on Keep. Then Keep (focus back on the X), a deliberate tap on the play
  //    button 700ms after Keep (it plays) and Delete (the meditation goes; focus on the play button of
  //    the one now in its place) each work at once.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let doubles = 0;
    const center = b => [b.x + b.width / 2, b.y + b.height / 2];
    const jobs = [[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 2]].flatMap(([w, h, text]) => [150, 300, 500].map(gap => async () => {
      const c = await C.openScene(browser, { id: 'm', w, h, text }, { seed: { storage: { 'ac-settings': C.PHONE, 'ac-meditations': C.MEDITATIONS } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x${h}, ${Math.round(text * 100)}%, ${gap}ms`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tab('Meditate');
        await s.phone(() => { window.__phone.config.lineMs = 1e8; });
        await page.evaluate(() => { window.__clicks = []; addEventListener('click', e => window.__clicks.push(e.timeStamp), true); });
        const card = page.locator('.saved-med').filter({ hasText: 'Settling After Work' });
        // The third of them, a third of the way down the screen.
        await card.evaluate(el => { el.closest('.screen').scrollTop += el.getBoundingClientRect().top - innerHeight / 3; });
        await page.waitForTimeout(300);
        const [x, y] = center(await card.locator('.saved-med-remove').boundingBox());
        await page.evaluate(() => { window.__clicks = []; });
        const t0 = Date.now();
        await page.touchscreen.tap(x, y);
        const rest = gap - (Date.now() - t0);
        if (rest > 0) await page.waitForTimeout(rest);
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(700);
        const m = await page.evaluate(() => ({
          player: document.querySelectorAll('.player-overlay').length,
          sessions: window.__phone.sessionsStarted,
          asking: [...document.querySelectorAll('.saved-med')].filter(r => r.querySelector('.saved-med-confirm')).map(r => r.querySelector('.exercise-card-title').textContent.replace(/[\u00AD\u200B]/g, '')),
          focus: document.activeElement.textContent.trim(),
          focusInRow: !!document.activeElement.closest('.saved-med')?.textContent.includes('Settling'),
          apart: window.__clicks.length === 2 ? Math.round(window.__clicks[1] - window.__clicks[0]) : `${window.__clicks.length} clicks`,
        }));
        doubles++;
        if (typeof m.apart !== 'number' || Math.abs(m.apart - gap) > 150) wrong.push(`${where}: the taps came ${m.apart}ms apart`);
        if (m.player || m.sessions) wrong.push(`${where}: the X twice opened the player (${m.sessions} session)`);
        if (m.asking.join() !== 'Settling After Work') wrong.push(`${where}: Delete and Keep show for ${JSON.stringify(m.asking)}`);
        if (m.focus !== 'Keep' || !m.focusInRow) wrong.push(`${where}: focus is on '${m.focus}', not Keep`);
        if (gap === 500 && !wrong.some(x => x.startsWith(where))) {
          const [kx, ky] = center(await card.locator('.saved-med-confirm').getByRole('button', { name: /^Keep\b/ }).boundingBox());
          await page.touchscreen.tap(kx, ky);
          const keptAt = Date.now();
          await page.waitForTimeout(100);
          const k = await page.evaluate(() => ({ asking: document.querySelectorAll('.saved-med-confirm').length, focus: document.activeElement.getAttribute('aria-label') }));
          if (k.asking || k.focus !== 'Delete Settling After Work') wrong.push(`${where}: after Keep ${JSON.stringify(k)}`);
          const [px, py] = center(await card.locator('.saved-med-play').boundingBox());
          await page.waitForTimeout(Math.max(0, 700 - (Date.now() - keptAt)));
          await page.touchscreen.tap(px, py);
          await page.waitForTimeout(500);
          const played = await page.evaluate(() => ({ title: document.querySelector('.player-overlay .player-title')?.textContent.replace(/[\u00AD\u200B]/g, ''), status: window.__phone.session?.status }));
          if (played.title !== 'Settling After Work' || played.status !== 'playing') wrong.push(`${where}: its play button 700ms after Keep: ${JSON.stringify(played)}`);
          await page.getByRole('button', { name: 'Close meditation' }).click();
          await page.waitForTimeout(700);
          await page.touchscreen.tap(...center(await card.locator('.saved-med-remove').boundingBox()));
          await page.waitForTimeout(700);
          await page.touchscreen.tap(...center(await card.locator('.saved-med-confirm').getByRole('button', { name: /^Delete\b/ }).boundingBox()));
          await page.waitForTimeout(300);
          const d = await page.evaluate(() => ({
            left: [...document.querySelectorAll('.home-section')].find(e => e.querySelector('.saved-med-remove'))?.querySelectorAll('.saved-med-remove').length,
            kept: JSON.parse(localStorage.getItem('ac-meditations')).map(m => m.title),
            focus: document.activeElement.closest('.saved-med-main')?.querySelector('.exercise-card-title').textContent.replace(/[\u00AD\u200B]/g, ''),
          }));
          if (d.kept.includes('Settling After Work') || d.kept.length !== 3 || d.left !== 3 || d.focus !== 'Before Sleep') wrong.push(`${where}: after Delete ${JSON.stringify(d)}`);
        }
        if (w === 360 && text === 2 && gap === 300) await page.screenshot({ path: `${OUT}/t16-meditate-delete-twice-360-200.png` });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }));
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(j => j()));
    check(`Meditate: a saved meditation's delete X tapped twice (real touchscreen taps 150, 300 and 500ms apart; ${doubles} double taps at 360x640 100% and 200%, 320x640 130%, 412x915 200%, Android's fonts) opens no player: Delete and Keep show, focus on Keep; Keep (focus back on the X), its play button 700ms after Keep, and Delete (focus on the next one's play button) each work at once`,
      wrong.length === 0, wrong.join('; '));
  }

  // ── Meditate, deleting a saved meditation, with finger-sized touches (CDP touches of radius 16 and
  //    1, the reach of Chrome's touch adjustment, which moves a tap that lands on nothing onto the
  //    nearest button), in Android's fonts:
  //    - while Delete and Keep show, the X's room takes a second tap there 500-1200ms after the X (past
  //      the 450ms hold), 2-14px inside its left edge as at its centre, and does nothing: no player
  //      (the play button is just left of it), Delete and Keep still show, focus on Keep; an X tapped
  //      while a meditation above shows Delete and Keep stays where it was on the screen;
  //    - the X 20%-95% of the way down to the tab bar, the long titles and a request shown in full too,
  //      at 85-200% text: after a finger's tap on it, Delete and Keep are whole above the tab bar, focus
  //      on Keep, the finger on the X's unseen room (its column runs down the whole card, 'Show more'
  //      and Keep left of it), and a second tap where the X was or 4px off, 150-1500ms after it, plays
  //      nothing, deletes nothing, opens or closes no request and leaves Delete and Keep as they were;
  //    - the only saved meditation deleted (touch and keyboard): focus on the first meditation of the
  //      section now in its place, not the page; the screen does not move for it;
  //    - a meditation deleted with its row's top 60px above to 40px below the screen's top: no scroll
  //      anchoring jump, the screen moving only to bring the focused play button's top into view;
  //    - the phone's Back while Delete and Keep show is Keep: Meditate stays, focus on the X.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const touch = async (cdp, x, y, r = 16) => {
      const p = { x, y, radiusX: r, radiusY: r, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await new Promise(res => setTimeout(res, 40));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const center = b => [b.x + b.width / 2, b.y + b.height / 2];
    const scene = async (w, h, text, meds = C.MEDITATIONS) => {
      const c = await C.openScene(browser, { id: 'm', w, h, text }, { seed: { storage: { 'ac-settings': C.PHONE, 'ac-meditations': meds } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      await s.load();
      await page.evaluate(() => document.fonts.ready);
      await s.tab('Meditate');
      await s.phone(() => { window.__phone.config.lineMs = 1e8; });
      await page.evaluate(() => {
        window.__clicks = [];
        addEventListener('click', e => window.__clicks.push(e.target.closest('button')?.className.split(' ')[0] || e.target.className.split?.(' ')[0] || e.target.tagName), true);
      });
      return { c, s, page, cdp: await c.context.newCDPSession(page) };
    };
    const state = page => page.evaluate(() => {
      const cf = document.querySelector('.saved-med-confirm'), bar = document.querySelector('.nav').getBoundingClientRect();
      const r = cf?.getBoundingClientRect();
      return {
        sessions: window.__phone.sessionsStarted, player: document.querySelectorAll('.player-overlay').length,
        asking: [...document.querySelectorAll('.saved-med')].filter(e => e.querySelector('.saved-med-confirm')).map(e => e.querySelector('.exercise-card-title').textContent.replace(/[\u00AD\u200B]/g, '').slice(0, 24)),
        focus: document.activeElement === document.body ? 'BODY' : document.activeElement.textContent.trim().replace(/[\u00AD\u200B]/g, '').slice(0, 24),
        whole: !!r && r.top >= 0 && r.bottom <= bar.top - 0.5, row: r ? `${Math.round(r.top)}-${Math.round(r.bottom)} (bar ${Math.round(bar.top)})` : null,
      };
    });
    const keep = page => page.evaluate(() => document.querySelector('.saved-med-confirm .btn:last-child')?.click());
    const SIZES = [[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 2]];

    // The X's room, 500-1200ms after the X.
    {
      const wrong = [];
      let taps = 0;
      const jobs = SIZES.flatMap(([w, h, text]) => [16, 1].map(r => async () => {
        const where = `${w}x${h} ${Math.round(text * 100)}%, radius ${r}`;
        const { c, page, cdp } = await scene(w, h, text);
        try {
          const card = page.locator('.saved-med').filter({ hasText: 'Settling After Work' });
          let sessions = 0;
          for (const gap of [500, 600, 800, 1200]) for (const off of [2, 6, 10, 14, 'centre']) {
            await keep(page);
            await card.evaluate(el => { el.closest('.screen').scrollTop += el.getBoundingClientRect().top - innerHeight / 3; });
            await page.waitForTimeout(250);
            const b = await card.locator('.saved-med-remove').boundingBox();
            await touch(cdp, ...center(b), r);
            await page.waitForTimeout(gap);
            await page.evaluate(() => { window.__clicks = []; });
            await touch(cdp, off === 'centre' ? center(b)[0] : b.x + off, center(b)[1], r);
            await page.waitForTimeout(250);
            const m = await state(page), on = await page.evaluate(() => window.__clicks.join());
            taps++;
            const at = `${where}, ${gap}ms, ${off === 'centre' ? 'centre' : `${off}px in`}`;
            if (m.sessions !== sessions || m.player) wrong.push(`${at}: the player opened (the tap went to ${on})`);
            else if (m.asking.join() !== 'Settling After Work' || m.focus !== 'Keep') wrong.push(`${at}: ${JSON.stringify({ ...m, on })}`);
            else if (on !== 'saved-med-remove') wrong.push(`${at}: the tap went to ${on || 'nothing'}, not the X's room`);
            sessions = m.sessions;
            if (m.player) { await page.getByRole('button', { name: 'Close meditation' }).click(); await page.waitForTimeout(700); }
          }
          if (r === 16) {
            // An X tapped while a meditation above shows Delete and Keep: its row stays where it was.
            await keep(page);
            await page.locator('.saved-med-remove').first().evaluate(e => e.click());
            await page.waitForTimeout(100);
            await card.evaluate(el => { el.closest('.screen').scrollTop += el.getBoundingClientRect().top - innerHeight / 3; });
            await page.waitForTimeout(250);
            const top = await card.evaluate(e => e.getBoundingClientRect().top);
            const b = await card.locator('.saved-med-remove').boundingBox();
            await touch(cdp, ...center(b), r);
            await page.waitForTimeout(300);
            await touch(cdp, ...center(b), r);
            await page.waitForTimeout(300);
            const m = await state(page), now = await card.evaluate(e => e.getBoundingClientRect().top);
            if (Math.abs(now - top) > 1 || m.asking.join() !== 'Settling After Work' || m.focus !== 'Keep' || m.sessions !== sessions) wrong.push(`${where}, with the first one asking: its row from ${Math.round(top)} to ${Math.round(now)}, ${JSON.stringify(m)}`);
          }
          if (w === 360 && text === 2 && r === 16) await page.screenshot({ path: `${OUT}/t17-meditate-x-room-360-200.png` });
        } catch (e) {
          wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
        }
        for (const e of c.errors) errors.push(e);
        await c.context.close();
      }));
      for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(j => j()));
      check(`Meditate: while Delete and Keep show, a finger's second tap where the X was, 500-1200ms after it (${taps} CDP touches of radius 16 and 1, 2-14px inside the X's left edge and at its centre, 360x640 100% and 200%, 320x640 130%, 412x915 200%, Android's fonts), lands on the X's unseen room and does nothing: no player, Delete and Keep still show, focus on Keep; an X tapped while one above asks stays where it was`,
        wrong.length === 0 && taps === 160, wrong.slice(0, 6).join('; '));
    }

    // Delete and Keep in view above the tab bar, wherever the X was, and nothing the screen's going up
    // brings into the X's column takes a second tap there.
    {
      const wrong = [];
      let taps = 0;
      const GAPS = [150, 300, 500, 700, 1000, 1500];
      const SIZES = [[360, 640, 1], [360, 640, 1.3], [360, 640, 2], [412, 915, 1], [412, 915, 2], [320, 640, 1.3], [320, 640, 2], [412, 915, 0.85]];
      const jobs = SIZES.flatMap(([w, h, text]) => ['1', '2', '3', "1, its request shown in full"].map(row => async () => {
        const ix = parseInt(row, 10) - 1;
        const where = `${w}x${h} ${Math.round(text * 100)}%, row ${row}`;
        const { c, page, cdp } = await scene(w, h, text);
        try {
          if (row.length > 1) await page.locator('.saved-med-remove').first().evaluate(e => e.closest('.saved-med').querySelector('.saved-med-more').click());
          const look = (x, y) => page.evaluate(([x, y, ix]) => {
            const card = document.querySelectorAll('.saved-med-remove')[ix].closest('.saved-med');
            const cf = card.querySelector('.saved-med-confirm'), bar = document.querySelector('.nav').getBoundingClientRect(), r = cf?.getBoundingClientRect();
            const at = document.elementFromPoint(x, y);
            return {
              sessions: window.__phone.sessionsStarted, player: document.querySelectorAll('.player-overlay').length,
              asking: document.querySelectorAll('.saved-med-confirm').length === 1 && !!cf,
              focus: document.activeElement.textContent.trim().slice(0, 24),
              whole: !!r && r.top >= 0 && r.bottom <= bar.top - 0.5, row: r ? `${Math.round(r.top)}-${Math.round(r.bottom)} (bar ${Math.round(bar.top)})` : null,
              under: at?.closest('button')?.className.split(' ')[0] || at?.className || null,
              request: card.querySelector('.saved-med-more')?.getAttribute('aria-expanded') ?? 'none',
              kept: JSON.parse(localStorage.getItem('ac-meditations')).length,
            };
          }, [x, y, ix]);
          const request = (await look(0, 0)).request;
          let sessions = 0, last = 0;
          for (let n = 0; n < 22; n++) {
            const frac = 0.2 + 0.075 * Math.floor(n / 2), gap = GAPS[n % 6], off = Math.floor(n / 6) % 2 ? 4 : 0, r = n >= 12 ? 1 : 16;
            await keep(page);
            const x = page.locator('.saved-med-remove').nth(ix);
            const barTop = await page.evaluate(() => document.querySelector('.nav').getBoundingClientRect().top);
            await x.evaluate((e, y) => { e.closest('.screen').scrollTop += e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2 - y; }, barTop * frac);
            await page.waitForTimeout(150);
            const [px, py] = center(await x.boundingBox());
            await page.waitForTimeout(Math.max(0, 1600 - (Date.now() - last))); // past any hold on the last X there
            last = Date.now();
            if (n % 3 === 0) await page.touchscreen.tap(px, py); else await touch(cdp, px, py);
            await page.waitForTimeout(100);
            const m = await look(px, py);
            const at = `${where}, X at ${Math.round(py)} (${Math.round(frac * 100)}% down to the bar)`;
            if (!m.asking || !m.whole || m.focus !== 'Keep') wrong.push(`${at}: Delete and Keep ${m.row}, focus on '${m.focus}'`);
            else if (m.under !== 'saved-med-remove') wrong.push(`${at}: after the X, the finger is on ${m.under}, not the X's room`);
            await page.waitForTimeout(Math.max(0, gap - (Date.now() - last)));
            await touch(cdp, px - off, py + off, r);
            await page.waitForTimeout(300);
            const z = await look(px - off, py + off);
            taps++;
            const second = `${at}: a second tap ${gap}ms after${off ? ', 4px off,' : ''} (radius ${r})`;
            if (z.sessions !== sessions || z.player) wrong.push(`${second} played it`);
            else if (z.kept !== 4) wrong.push(`${second} deleted one`);
            else if (z.request !== request) wrong.push(`${second} ${request === 'true' ? 'closed' : 'opened'} its request`);
            else if (!z.asking || !z.whole || z.focus !== 'Keep') wrong.push(`${second}: Delete and Keep ${z.row}, focus on '${z.focus}'`);
            sessions = z.sessions;
            if (z.player) { await page.getByRole('button', { name: 'Close meditation' }).click(); await page.waitForTimeout(700); }
            if (z.request !== request) await page.locator('.saved-med-remove').nth(ix).evaluate(e => e.closest('.saved-med').querySelector('.saved-med-more').click());
            if (z.kept !== 4) break;
          }
          if (w === 320 && text === 2 && row === '1') await page.screenshot({ path: `${OUT}/t18-meditate-delete-in-view-320-200.png` });
        } catch (e) {
          wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
        }
        for (const e of c.errors) errors.push(e);
        await c.context.close();
      }));
      for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(j => j()));
      check(`Meditate: a saved meditation's X tapped 20%-95% of the way down to the tab bar (${taps} finger taps; the three rows, the first with its request shown in full too; 360x640 100%, 130% and 200%, 412x915 85%, 100% and 200%, 320x640 130% and 200%, Android's fonts): Delete and Keep whole above the tab bar, focus on Keep, the finger on the X's unseen room; a second tap 150-1500ms after, where the X was or 4px off (CDP touches of radius 16 and 1), plays nothing, deletes nothing, does not open or close its request, and leaves Delete and Keep showing, whole, focus on Keep`,
        wrong.length === 0 && taps === SIZES.length * 4 * 22, wrong.slice(0, 6).join('; '));
    }

    // The only saved meditation deleted.
    {
      const wrong = [];
      const jobs = SIZES.flatMap(([w, h, text]) => ['finger', 'CDP touch', 'keyboard'].map(how => async () => {
        const where = `${w}x${h} ${Math.round(text * 100)}%, ${how}`;
        const { c, page, cdp } = await scene(w, h, text, [C.MEDITATIONS[2]]);
        try {
          // Every focus() the app makes: where the screen was before and after it, and whether what
          // took focus was whole above the tab bar before it.
          await page.evaluate(() => {
            window.__focus = [];
            const focus = HTMLElement.prototype.focus;
            HTMLElement.prototype.focus = function (o) {
              const sc = document.querySelector('.screen'), r = this.getBoundingClientRect(), bar = document.querySelector('.nav').getBoundingClientRect();
              const before = sc.scrollTop, seen = r.top >= 0 && r.bottom <= bar.top;
              focus.call(this, o);
              window.__focus.push({ moved: Math.round(sc.scrollTop - before), seen });
            };
          });
          const card = page.locator('.saved-med').filter({ hasText: 'Settling After Work' });
          await card.evaluate(el => { el.closest('.screen').scrollTop += el.getBoundingClientRect().top - innerHeight / 3; });
          await page.waitForTimeout(250);
          const tapOn = async loc => { const [x, y] = center(await loc.boundingBox()); if (how === 'finger') await page.touchscreen.tap(x, y); else await touch(cdp, x, y); };
          if (how === 'keyboard') {
            await card.locator('.saved-med-remove').focus();
            await page.keyboard.press('Enter');
            await page.waitForTimeout(300);
            await page.keyboard.press('Shift+Tab');
          } else {
            await tapOn(card.locator('.saved-med-remove'));
            await page.waitForTimeout(700);
          }
          const before = await page.evaluate(() => { window.__focus = []; return document.querySelector('.screen').scrollTop; });
          if (how === 'keyboard') await page.keyboard.press('Enter'); else await tapOn(card.locator('.saved-med-confirm').getByRole('button', { name: /^Delete\b/ }));
          await page.waitForTimeout(400);
          const m = await page.evaluate(() => {
            const a = document.activeElement, bar = document.querySelector('.nav').getBoundingClientRect(), r = a.getBoundingClientRect();
            return {
              kept: JSON.parse(localStorage.getItem('ac-meditations')).length, yours: [...document.querySelectorAll('.home-section-title')].some(t => t.textContent === 'Your meditations'),
              focus: a === document.body ? 'BODY' : a.closest('.saved-med-main')?.querySelector('.exercise-card-title').textContent.replace(/[\u00AD\u200B]/g, '') || a.tagName,
              section: a.closest('.home-section')?.querySelector('.home-section-title').textContent, seen: r.top >= 0 && r.bottom <= bar.top,
              scroll: document.querySelector('.screen').scrollTop, calls: window.__focus,
            };
          });
          const call = m.calls[m.calls.length - 1];
          if (m.kept || m.yours) wrong.push(`${where}: not deleted ${JSON.stringify(m)}`);
          else if (m.focus !== 'Leaves on a Stream' || m.section !== 'Thoughts and feelings') wrong.push(`${where}: focus on ${m.focus} (${m.section})`);
          else if (!call || (call.moved !== 0 && (how !== 'keyboard' || call.seen))) wrong.push(`${where}: focusing it moved the screen ${JSON.stringify(m.calls)}`);
          else if (how !== 'keyboard' && Math.abs(m.scroll - before) > 1) wrong.push(`${where}: the screen moved from ${Math.round(before)} to ${Math.round(m.scroll)}`);
          else if (how === 'keyboard' && !m.seen) wrong.push(`${where}: what has focus is not in view`);
        } catch (e) {
          wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
        }
        for (const e of c.errors) errors.push(e);
        await c.context.close();
      }));
      for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(j => j()));
      check("Meditate: the only saved meditation deleted (real touchscreen taps, CDP touches and the keyboard; 360x640 100% and 200%, 320x640 130%, 412x915 200%): 'Your meditations' goes, and focus goes to the first meditation of the section now in its place ('Leaves on a Stream'), not the page; the screen does not move for it (by the keyboard, only to bring it into view)",
        wrong.length === 0, wrong.join('; '));
    }

    // Deleting a meditation near the screen's top (its row's top 60px above to 40px below it): the
    // screen keeps its scroll (no scroll anchoring), but to bring the top of the play button now
    // focused into view.
    {
      const wrong = [];
      let deletes = 0, lowered = 0;
      const jobs = [[360, 640, 1], [360, 640, 2], [320, 640, 2], [412, 915, 0.85]].flatMap(([w, h, text]) => [['the only one', [C.MEDITATIONS[2]]], ['the first of two', [C.MEDITATIONS[2], C.MEDITATIONS[3]]]]
        .flatMap(([which, meds]) => [-60, -40, -20, 0, 20, 40].map(top => async () => {
          const where = `${w}x${h} ${Math.round(text * 100)}%, ${which}, its top at ${top}px`;
          const { c, page, cdp } = await scene(w, h, text, meds);
          try {
            const card = page.locator('.saved-med').filter({ hasText: 'Settling After Work' });
            await card.locator('.saved-med-remove').evaluate(e => e.click());
            await page.waitForTimeout(200);
            await card.evaluate((el, top) => { el.closest('.screen').scrollTop += el.getBoundingClientRect().top - top; }, top);
            await page.waitForTimeout(600);
            const del = card.locator('.saved-med-confirm').getByRole('button', { name: /^Delete\b/ });
            const b = await del.boundingBox();
            const bar = await page.evaluate(() => document.querySelector('.nav').getBoundingClientRect().top);
            if (b.y < 0 || b.y + b.height > bar) throw new Error(`Delete is not on the screen (${Math.round(b.y)})`);
            const before = await page.evaluate(() => document.querySelector('.screen').scrollTop);
            await touch(cdp, ...center(b));
            await page.waitForTimeout(400);
            const m = await page.evaluate(() => {
              const a = document.activeElement, sc = document.querySelector('.screen'), r = a.getBoundingClientRect();
              return { scroll: sc.scrollTop, top: r.top - sc.getBoundingClientRect().top, bar: document.querySelector('.nav').getBoundingClientRect().top, focus: a.closest('.saved-med-main')?.querySelector('.exercise-card-title').textContent.replace(/[\u00AD\u200B]/g, '') || a.tagName, kept: JSON.parse(localStorage.getItem('ac-meditations')).length };
            });
            deletes++;
            const down = before - m.scroll; // how far the screen went down
            if (m.kept !== meds.length - 1) wrong.push(`${where}: not deleted`);
            else if (m.focus !== (meds.length > 1 ? 'Before Sleep' : 'Leaves on a Stream')) wrong.push(`${where}: focus on ${m.focus}`);
            else if (down < -1 || (down > 1 && Math.abs(m.top) > 1)) wrong.push(`${where}: the screen moved ${Math.round(down)}px down, ${m.focus}'s top now at ${Math.round(m.top)}`);
            else if (m.top < -1 || m.top > m.bar) wrong.push(`${where}: ${m.focus}'s top at ${Math.round(m.top)} (bar at ${Math.round(m.bar)})`);
            if (down > 1) lowered++;
          } catch (e) {
            wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
          }
          for (const e of c.errors) errors.push(e);
          await c.context.close();
        })));
      for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(j => j()));
      check(`Meditate: deleting a meditation whose row's top is 60px above to 40px below the screen's top (${deletes} finger-sized touches on Delete; the only one, and the first of two; 360x640 100% and 200%, 320x640 200%, 412x915 85%): the screen keeps its scroll, what was below coming up into the row's place, but to bring the top of the play button now focused just into view (${lowered} times)`,
        wrong.length === 0 && deletes === 48, wrong.slice(0, 6).join('; '));
    }

    // The phone's Back while Delete and Keep show: as Keep. Meditate stays, the screen where it was,
    // focus on the X.
    {
      const wrong = [];
      let backs = 0;
      const jobs = [[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 0.85]].map(([w, h, text]) => async () => {
        const where = `${w}x${h} ${Math.round(text * 100)}%`;
        const { c, page, cdp } = await scene(w, h, text);
        try {
          for (const ix of [0, 2]) for (const frac of [0.4, 0.85]) {
            const x = page.locator('.saved-med-remove').nth(ix);
            const barTop = await page.evaluate(() => document.querySelector('.nav').getBoundingClientRect().top);
            await x.evaluate((e, y) => { e.closest('.screen').scrollTop += e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2 - y; }, barTop * frac);
            await page.waitForTimeout(150);
            await touch(cdp, ...center(await x.boundingBox()));
            await page.waitForTimeout(600);
            const before = await page.evaluate(() => document.querySelector('.screen').scrollTop);
            await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
            await page.waitForTimeout(300);
            const m = await page.evaluate(() => ({
              tab: document.querySelector('.toolbox-title')?.textContent, asking: document.querySelectorAll('.saved-med-confirm').length,
              focus: document.activeElement.getAttribute('aria-label'), scroll: document.querySelector('.screen').scrollTop,
              kept: JSON.parse(localStorage.getItem('ac-meditations')).length,
            }));
            const title = await x.evaluate(e => e.closest('.saved-med').querySelector('.exercise-card-title').textContent.replace(/[\u00AD\u200B]/g, ''));
            backs++;
            const at = `${where}, row ${ix + 1}, X ${frac * 100}% down`;
            if (m.tab !== 'Meditate' || m.asking || m.kept !== 4) wrong.push(`${at}: after Back ${JSON.stringify(m)}`);
            else if (m.focus !== `Delete ${title}`) wrong.push(`${at}: focus on ${m.focus}`);
            else if (Math.abs(m.scroll - before) > 1) wrong.push(`${at}: the screen moved from ${Math.round(before)} to ${Math.round(m.scroll)}`);
            await page.waitForTimeout(500);
          }
          // With nothing asked, Back leaves the tab, as before.
          await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
          await page.waitForTimeout(300);
          if (await page.evaluate(() => document.querySelector('.toolbox-title')?.textContent) === 'Meditate') wrong.push(`${where}: Back with nothing asked stayed on Meditate`);
        } catch (e) {
          wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
        }
        for (const e of c.errors) errors.push(e);
        await c.context.close();
      });
      await Promise.all(jobs.map(j => j()));
      check(`Meditate: the phone's Back while Delete and Keep show (${backs} times; rows 1 and 3, the X 40% and 85% down; 360x640 100% and 200%, 320x640 130%, 412x915 85%) is Keep: Meditate stays, nothing deleted, focus on the X, the screen where it was; with nothing asked, Back leaves the tab`,
        wrong.length === 0 && backs === 16, wrong.slice(0, 6).join('; '));
    }

    // Keep (a finger-sized touch) and the phone's Back with the row's top near or above the screen's
    // top (the X 15-35% of the way down to the tab bar; rows 1-3): the screen keeps its scroll, the
    // row its place (no scroll-anchoring jump of the Delete and Keep row's height), focus on the X,
    // Meditate still there.
    {
      const wrong = [];
      let n = 0, nearTop = 0;
      const jobs = [[360, 640, 1], [360, 640, 2], [412, 915, 2], [320, 640, 1.3]].map(([w, h, text]) => async () => {
        const where = `${w}x${h} ${Math.round(text * 100)}%`;
        const { c, page, cdp } = await scene(w, h, text);
        try {
          for (const ix of [0, 1, 2]) for (const frac of [0.15, 0.25, 0.35]) for (const how of ['Keep', 'Back']) {
            const x = page.locator('.saved-med-remove').nth(ix);
            const barTop = await page.evaluate(() => document.querySelector('.nav').getBoundingClientRect().top);
            await x.evaluate((e, y) => { e.closest('.screen').scrollTop += e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2 - y; }, barTop * frac);
            await page.waitForTimeout(150);
            await touch(cdp, ...center(await x.boundingBox()));
            await page.waitForTimeout(700);
            const row = () => x.evaluate(e => ({ scroll: e.closest('.screen').scrollTop, top: e.closest('.saved-med').getBoundingClientRect().top - e.closest('.screen').getBoundingClientRect().top }));
            const before = await row();
            if (how === 'Keep') await touch(cdp, ...center(await page.locator('.saved-med-confirm .btn', { hasText: 'Keep' }).boundingBox()));
            else await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
            await page.waitForTimeout(400);
            const after = await row();
            const m = await page.evaluate(() => ({
              tab: document.querySelector('.toolbox-title')?.textContent, asking: document.querySelectorAll('.saved-med-confirm').length,
              focus: document.activeElement.getAttribute('aria-label'), kept: JSON.parse(localStorage.getItem('ac-meditations')).length,
            }));
            const title = await x.evaluate(e => e.closest('.saved-med').querySelector('.exercise-card-title').textContent.replace(/[\u00AD\u200B]/g, ''));
            n++;
            if (before.top <= 10) nearTop++;
            const at = `${where}, row ${ix + 1}, X ${frac * 100}% down (row's top at ${Math.round(before.top)}), ${how}`;
            if (m.tab !== 'Meditate' || m.asking || m.kept !== 4) wrong.push(`${at}: ${JSON.stringify(m)}`);
            else if (m.focus !== `Delete ${title}`) wrong.push(`${at}: focus on ${m.focus}`);
            else if (Math.abs(after.scroll - before.scroll) > 1 || Math.abs(after.top - before.top) > 1) wrong.push(`${at}: the screen went from ${Math.round(before.scroll)} to ${Math.round(after.scroll)}, the row's top from ${Math.round(before.top)} to ${Math.round(after.top)}`);
            await page.waitForTimeout(500);
          }
        } catch (e) {
          wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
        }
        for (const e of c.errors) errors.push(e);
        await c.context.close();
      });
      await Promise.all(jobs.map(j => j()));
      check(`Meditate: Keep (finger-sized touches) and the phone's Back with the row near the screen's top (${n} times, ${nearTop} with the row's top 10px or less below the screen's top; rows 1-3, the X 15-35% down; 360x640 100% and 200%, 412x915 200%, 320x640 130%): the screen keeps its scroll and the row its place, focus on the X, Meditate still there`,
        wrong.length === 0 && n === 72 && nearTop >= 12, wrong.slice(0, 6).join('; '));
    }
  }

  // ── Settings, 'Delete all my data': erasing everything never follows from a repeated tap. Finger-
  //    sized CDP touches (radius 16 and 12) and real touchscreen taps, in Android's fonts, at Android's
  //    Small text (85%) and 90% on 393x851, 412x892, 412x915 and 432x960, and at 100%, 130% and 200% on
  //    320x568, 320x640, 360x592, 360x640 and 412x915; Settings scrolled to its end (About below) and
  //    the button 15-92% down the screen; tapped 2, 6 and 10px above its bottom, in its middle and near
  //    its top:
  //    - what it erases, 'Yes, delete everything' and Cancel show, Yes and Cancel whole on the screen,
  //      focus on Cancel;
  //    - no part of 'Yes, delete everything' within 40px (NEAR_PX) of where the finger was;
  //    - the first line of what it erases at or below the screen's top wherever the screen could show
  //      it with Yes 40px from the finger (where it could not, at 200% on short screens, Cancel is
  //      under the finger and the first lines go above the top: counted);
  //    - a second tap at the same place or 4px higher or lower, 150-1500ms later, erases nothing;
  //    - Yes takes no finger's click at the place of the tap that opened the question, 1000ms and
  //      2600ms after (past round 14's 1500ms: the hold has no end while the finger touches nowhere
  //      else);
  //    - Cancel and the phone's Back bring 'Delete all my data' back, with focus on it, Settings open;
  //    - by the keyboard: focus on Cancel, the question in view, its first line too where it fits;
  //    - a deliberate tap on Yes 500ms after the question opened (away from the tap that opened it,
  //      it is taken at once), or Enter on it, erases everything.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const NEAR = 40;
    const touch = async (cdp, x, y, r = 16) => {
      const p = { x, y, radiusX: r, radiusY: r, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await new Promise(res => setTimeout(res, 40));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const wrong = [];
    let taps = 0, cut = 0, erases = 0;
    const KINDS = ['radius 16', 'radius 12', 'touchscreen'];
    const GAPS = [150, 300, 500, 700, 1000, 1200, 1500];
    const SIZES = [
      ...[[393, 851], [412, 892], [412, 915], [432, 960]].flatMap(([w, h]) => [0.85, 0.9].map(t => [w, h, t])),
      ...[[320, 568], [320, 640], [360, 592], [360, 640], [412, 915]].flatMap(([w, h]) => [1, 1.3, 2].map(t => [w, h, t])),
    ];
    const jobs = SIZES.map(([w, h, text], job) => async () => {
      const where = `${w}x${h} ${Math.round(text * 100)}%`;
      const c = await C.openScene(browser, { id: 's', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: '416 555 0199' }, 'ac-meditations': C.MEDITATIONS } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tap(page.getByRole('button', { name: 'Settings', exact: true }));
        await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
        await page.waitForTimeout(700);
        const cdp = await c.context.newCDPSession(page);
        const ask = page.getByRole('button', { name: 'Delete all my data' });
        // The question as it is: where its parts are against the screen and the finger, and whether
        // the screen could have shown its first line with Yes NEAR px from the finger.
        const look = (x, y) => page.evaluate(([x, y, NEAR]) => {
          const d = document.querySelector('.delete-confirm'), sc = document.querySelector('.settings-scroll').getBoundingClientRect();
          const focus = document.activeElement.textContent.trim().slice(0, 24);
          if (!d) return { asking: false, focus, open: !!document.querySelector('.settings-scroll') };
          const [p, yes, cancel] = [d.querySelector('#delete-what'), ...d.querySelectorAll('button')].map(e => e.getBoundingClientRect());
          const fits = cancel.bottom - p.top <= sc.bottom - 8 - sc.top;
          const above = sc.top + (yes.bottom - p.top) <= y - NEAR - 1, below = y + NEAR + 1 + (cancel.bottom - yes.top) <= sc.bottom;
          return {
            asking: true, focus, whole: yes.top >= sc.top && cancel.bottom <= sc.bottom,
            near: Math.hypot(Math.max(0, yes.left - x, x - yes.right), Math.max(0, yes.top - y, y - yes.bottom)),
            firstLine: Math.round(p.top - sc.top), fits, couldShow: fits && (above || below),
          };
        }, [x, y, NEAR]);
        const erased = () => page.evaluate(() => !JSON.parse(localStorage.getItem('ac-settings') || '{}').contactName);
        const cancel = () => page.evaluate(() => [...document.querySelectorAll('.delete-confirm button')][1]?.click());
        const place = pos => ask.evaluate((e, pos) => {
          const sc = e.closest('.settings-scroll');
          if (pos === 'end') sc.scrollTop = sc.scrollHeight;
          else sc.scrollTop += e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2 - (sc.getBoundingClientRect().top + sc.clientHeight * pos);
        }, pos);
        const onScreen = b => page.evaluate(([t, u]) => { const r = document.querySelector('.settings-scroll').getBoundingClientRect(); return t >= r.top && u <= r.bottom; }, [b.y, b.y + b.height]);
        const tapAt = (kind, x, y) => (kind === 'touchscreen' ? page.touchscreen.tap(x, y) : touch(cdp, x, y, kind === 'radius 12' ? 12 : 16));
        let i = job;
        taps: for (const pos of ['end', 0.15, 0.3, 0.5, 0.7, 0.92]) for (const off of [2, 6, 10, 'middle', 'top']) {
          await cancel();
          await place(pos);
          await page.waitForTimeout(150);
          const b = await ask.boundingBox();
          if (!(await onScreen(b))) continue; // the button is not on the screen there (at its end, at 200%)
          const x = b.x + b.width / 2;
          const y = off === 'middle' ? b.y + b.height / 2 : off === 'top' ? b.y + 3 : b.y + b.height - off;
          const kind = KINDS[i % 3], gap = GAPS[i % 7], dy = [0, 4, -4][Math.floor(i / 7) % 3];
          i++;
          const at = `${where}, ${pos === 'end' ? 'Settings at its end' : `button ${Math.round(pos * 100)}% down`}, tapped ${typeof off === 'number' ? `${off}px above its bottom` : `at its ${off}`} (${kind})`;
          await page.waitForTimeout(200); // past the hold on a last tap there
          const t0 = Date.now();
          await tapAt(kind, x, y);
          await page.waitForTimeout(100);
          const m = await look(x, y);
          if (!m.asking || !m.whole || m.focus !== 'Cancel') wrong.push(`${at}: ${JSON.stringify(m)}`);
          else if (m.near < NEAR) wrong.push(`${at}: 'Yes, delete everything' ${Math.round(m.near)}px from the finger`);
          else if (m.firstLine < 0) {
            if (m.couldShow) wrong.push(`${at}: the first line of what it erases ${-m.firstLine}px above the screen's top`);
            else cut++;
          }
          await page.waitForTimeout(Math.max(0, gap - (Date.now() - t0)));
          await tapAt(kind, x, y + dy);
          await page.waitForTimeout(300);
          taps++;
          if (await erased()) { wrong.push(`${at}: a second tap ${gap}ms later${dy ? `, ${Math.abs(dy)}px ${dy > 0 ? 'lower' : 'higher'},` : ''} erased everything`); break taps; }
        }
        if (await erased()) throw new Error('erased');
        // Yes takes no finger's click at the opening tap's place (as the phone's touch adjustment
        // would bring it there, wherever Yes is), 1000ms and 2600ms after.
        await cancel();
        await place(0.5);
        await page.waitForTimeout(700);
        const b = await ask.boundingBox();
        const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
        await touch(cdp, x, y);
        for (const after of [1000, 1600]) {
          await page.waitForTimeout(after);
          await page.evaluate(([x, y]) => document.querySelector('.delete-confirm .danger-border').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y })), [x, y]);
          await page.waitForTimeout(100);
          if (await erased()) throw new Error(`a finger's click on Yes at the opening tap's place, ${after === 1000 ? 1000 : 2600}ms after, erased everything`);
        }
        // The phone's Back: the question goes, Settings stays, focus on 'Delete all my data'.
        await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
        await page.waitForTimeout(300);
        const back = await look(0, 0);
        if (back.asking || !back.open || back.focus !== 'Delete all my data') wrong.push(`${where}: the phone's Back while it asks: ${JSON.stringify(back)}`);
        // The keyboard: Enter on it, focus on Cancel, the question in view, its first line too.
        for (const pos of [0.5, 0.85]) {
          await cancel();
          await place(pos);
          await page.waitForTimeout(200);
          await ask.focus();
          await page.keyboard.press('Enter');
          await page.waitForTimeout(200);
          const k = await look(-1e4, -1e4);
          if (!k.asking || !k.whole || k.focus !== 'Cancel' || (k.fits && k.firstLine < 0)) wrong.push(`${where}, by the keyboard (button ${pos * 100}% down): ${JSON.stringify(k)}`);
        }
        if (w === 412 && text === 0.85) await page.screenshot({ path: `${OUT}/t19-settings-delete-all-412-85.png` });
        if (w === 360 && h === 640 && text === 2) await page.screenshot({ path: `${OUT}/t19-settings-delete-all-360-200.png` });
        // And a deliberate tap on Yes 500ms after it opened (or Enter on it, by the keyboard) erases.
        await cancel();
        await place(0.5);
        await page.waitForTimeout(700);
        if (job % 2) {
          await ask.focus();
          await page.keyboard.press('Enter');
          await page.waitForTimeout(100);
          await page.keyboard.press('Shift+Tab');
          if (await page.evaluate(() => document.activeElement.textContent.trim()) !== 'Yes, delete everything') throw new Error('Shift+Tab from Cancel is not on Yes');
          await page.keyboard.press('Enter');
        } else {
          const a = await ask.boundingBox();
          await touch(cdp, a.x + a.width / 2, a.y + a.height / 2);
          await page.waitForTimeout(500);
          const yb = await page.locator('.delete-confirm .danger-border').boundingBox();
          await touch(cdp, yb.x + yb.width / 2, yb.y + yb.height / 2);
        }
        await page.waitForTimeout(1200);
        const gone = await page.evaluate(() => ({
          settings: JSON.parse(localStorage.getItem('ac-settings') || '{}'), meditations: JSON.parse(localStorage.getItem('ac-meditations') || '[]').length,
          welcome: /Get started/.test(document.body.innerText),
        }));
        if (gone.settings.contactName || gone.settings.onboarded || gone.meditations || !gone.welcome) wrong.push(`${where}: ${job % 2 ? 'Enter' : 'a deliberate tap 500ms after it opened'} on Yes did not erase everything ${JSON.stringify(gone)}`);
        else erases++;
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    });
    for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(j => j()));
    check(`Settings, 'Delete all my data' (${taps} double taps: CDP touches of radius 16 and 12 and touchscreen taps, Android's fonts; 393-432 wide at 85% and 90% text, 320x568-412x915 at 100%, 130% and 200%; Settings at its end and the button 15-92% down; tapped 2-10px above its bottom, in its middle, at its top): focus on Cancel, Yes and Cancel whole, no part of 'Yes, delete everything' within 40px of the finger, the first line of what it erases in view wherever that could be (${cut} taps at 200% on short screens where it could not); a second tap 150-1500ms later, at the same place or 4px off, erases nothing, nor a finger's click on Yes at the opening tap's place 1000ms and 2600ms after; the phone's Back and Cancel close the question; by the keyboard, Cancel focused, in view; a deliberate tap on Yes 500ms after it opened, or Enter on it, erases everything (${erases} sizes)`,
      wrong.length === 0 && taps >= 500 && erases === SIZES.length, wrong.slice(0, 6).join('; '));
  }

  // ── Settings, 'Delete all my data' tapped with the keyboard up (the trusted contact's phone field
  //    touched, the web view as short as the keyboard leaves it: 360x340, 393x540, 412x585, 412x570
  //    and 320x330), the button 35-95% down the screen, tapped in its middle and 4px above its bottom
  //    (CDP touches of radius 12 and 16, Android's fonts): the keyboard then goes (focus has left the
  //    field), the web view growing back to its full height 150ms later, at once or in 6 steps over
  //    240ms. As it grows, nothing of the question moves on any frame (within 1px), Yes stays 40px or
  //    more from the finger with Cancel focused, and a second touch where the first was, or 4px off,
  //    300, 1000, 1600, 2000, 2400 or 5000ms after the first, erases nothing. And a touch elsewhere
  //    first, then on Yes, erases everything; as does Enter on Yes.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const NEAR = 40;
    const touch = async (cdp, x, y, r = 16) => {
      const p = { x, y, radiusX: r, radiusY: r, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await new Promise(res => setTimeout(res, 40));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const wrong = [];
    let runs = 0, late = 0, erases = 0;
    const GAPS = [300, 1000, 1600, 2000, 2400, 5000];
    // [width, full height, keyboard-up height, text size]
    const SIZES = [[360, 640, 340, 1], [393, 851, 540, 0.85], [412, 915, 585, 0.85], [412, 915, 585, 1], [412, 892, 570, 0.9], [320, 640, 330, 1]];
    const jobs = SIZES.map(([w, h, kb, text], job) => async () => {
      const where = `${w}x${h} ${Math.round(text * 100)}% (keyboard up: ${w}x${kb})`;
      const c = await C.openScene(browser, { id: 'k', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: '416 555 0199' }, 'ac-meditations': C.MEDITATIONS } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tap(page.getByRole('button', { name: 'Settings', exact: true }));
        await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
        await page.waitForTimeout(700);
        const cdp = await c.context.newCDPSession(page);
        const ask = page.getByRole('button', { name: 'Delete all my data' });
        const field = page.locator('textarea[inputmode="tel"]');
        const erased = () => page.evaluate(() => !JSON.parse(localStorage.getItem('ac-settings') || '{}').contactName);
        const cancel = () => page.evaluate(() => [...document.querySelectorAll('.delete-confirm button')][1]?.click());
        // The phone field touched with the keyboard down, then the web view shortened (the keyboard up).
        const keyboardUp = async () => {
          await cancel();
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(150);
          await field.evaluate(e => e.scrollIntoView({ block: 'center' }));
          await page.waitForTimeout(150);
          const f = await field.boundingBox();
          await touch(cdp, f.x + f.width / 2, f.y + f.height / 2, 12);
          await page.waitForTimeout(150);
          await page.setViewportSize({ width: w, height: kb });
          await page.waitForTimeout(350);
          if (await page.evaluate(() => document.activeElement.tagName) !== 'TEXTAREA') throw new Error('the phone field does not have focus');
        };
        const place = pos => ask.evaluate((e, pos) => {
          const sc = e.closest('.settings-scroll');
          sc.scrollTop += e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2 - (sc.getBoundingClientRect().top + sc.clientHeight * pos);
        }, pos);
        // The keyboard going: the web view back to its full height, at once or in 6 steps over 240ms,
        // with the question's place recorded on every frame meanwhile.
        const keyboardDown = async steps => {
          await page.evaluate(() => {
            const yes = document.querySelector('.delete-confirm .danger-border');
            window.__frames = [];
            const at = () => { if (!window.__frames) return; const r = yes?.isConnected ? yes.getBoundingClientRect() : null; window.__frames.push(r ? r.top : null); requestAnimationFrame(at); };
            requestAnimationFrame(at);
          });
          for (let i = 1; i <= steps; i++) {
            await page.setViewportSize({ width: w, height: Math.round(kb + (h - kb) * i / steps) });
            if (steps > 1) await page.waitForTimeout(40);
          }
          await page.waitForTimeout(250);
          return page.evaluate(() => { const f = window.__frames; window.__frames = null; return f; });
        };
        const look = (x, y) => page.evaluate(([x, y]) => {
          const d = document.querySelector('.delete-confirm');
          if (!d) return { asking: false };
          const yes = d.querySelector('.danger-border').getBoundingClientRect(), sc = document.querySelector('.settings-scroll').getBoundingClientRect();
          return {
            asking: true, focus: document.activeElement.textContent.trim().slice(0, 24), top: yes.top,
            near: Math.hypot(Math.max(0, yes.left - x, x - yes.right), Math.max(0, yes.top - y, y - yes.bottom)),
            whole: yes.top >= sc.top && d.querySelectorAll('button')[1].getBoundingClientRect().bottom <= sc.bottom,
          };
        }, [x, y]);
        let i = job;
        runs: for (const pos of [0.35, 0.55, 0.75, 0.95]) for (const off of ['middle', 4]) for (const steps of [1, 6]) {
          await keyboardUp();
          await place(pos);
          await page.waitForTimeout(150);
          const b = await ask.boundingBox();
          const sc = await page.evaluate(() => document.querySelector('.settings-scroll').getBoundingClientRect().bottom);
          if (b.y < 0 || b.y + b.height > sc) continue;
          const x = b.x + b.width / 2, y = off === 'middle' ? b.y + b.height / 2 : b.y + b.height - 4;
          const r = i % 2 ? 12 : 16, gap = GAPS[i % GAPS.length], dy = [0, 4, -4][Math.floor(i / GAPS.length) % 3];
          i++;
          const at = `${where}, button ${pos * 100}% down, tapped ${off === 'middle' ? 'in its middle' : '4px above its bottom'}, the keyboard going ${steps > 1 ? 'in 6 steps' : 'at once'} (radius ${r})`;
          const t0 = Date.now();
          await touch(cdp, x, y, r);
          await page.waitForTimeout(150);
          const up = await look(x, y);
          const frames = await keyboardDown(steps);
          const down = await look(x, y);
          const moved = frames.filter(t => t !== null).reduce((m, t) => Math.max(m, Math.abs(t - up.top)), 0);
          runs++;
          if (!up.asking || !down.asking) wrong.push(`${at}: the question did not show ${JSON.stringify({ up, down })}`);
          else if (down.focus !== 'Cancel' || !down.whole) wrong.push(`${at}: after the keyboard went ${JSON.stringify(down)}`);
          else if (down.near < NEAR) wrong.push(`${at}: after the keyboard went, Yes ${Math.round(down.near)}px from the finger`);
          else if (moved > 1) wrong.push(`${at}: Yes moved ${Math.round(moved)}px on a frame as the keyboard went (${frames.length} frames)`);
          await page.waitForTimeout(Math.max(0, gap - (Date.now() - t0)));
          await touch(cdp, x, y + dy, r);
          if (gap > 1500) late++;
          await page.waitForTimeout(300);
          if (await erased()) { wrong.push(`${at}: a second touch ${gap}ms later${dy ? `, ${Math.abs(dy)}px off,` : ''} erased everything`); break runs; }
        }
        if (await erased()) throw new Error('erased');
        // Deliberately: a touch elsewhere (on what it erases), then on Yes; or Enter on Yes.
        await keyboardUp();
        await place(0.55);
        await page.waitForTimeout(150);
        const b = await ask.boundingBox();
        await touch(cdp, b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForTimeout(150);
        await keyboardDown(1);
        if (job % 2) {
          await page.keyboard.press('Shift+Tab');
          if (await page.evaluate(() => document.activeElement.textContent.trim()) !== 'Yes, delete everything') throw new Error('Shift+Tab from Cancel is not on Yes');
          await page.keyboard.press('Enter');
        } else {
          // The place on what it erases (in view, nothing over it) farthest from the tap that asked.
          const [ex, ey] = await page.evaluate(([ax, ay]) => {
            const p = document.getElementById('delete-what').getBoundingClientRect();
            const sc = document.querySelector('.settings-scroll').getBoundingClientRect();
            const at = [];
            for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
              const x = p.left + 4 + (p.width - 8) * i / 8, y = p.top + 4 + (p.height - 8) * j / 8;
              if (y < sc.top + 4 || y > sc.bottom - 4 || !document.getElementById('delete-what').contains(document.elementFromPoint(x, y))) continue;
              at.push([x, y]);
            }
            // (Or, where it is out of view, words of Settings with no control under them.)
            if (!at.some(([x, y]) => Math.hypot(x - ax, y - ay) >= 40)) {
              for (let i = 0; i <= 8; i++) for (let j = 0; j <= 16; j++) {
                const x = sc.left + 8 + (sc.width - 16) * i / 8, y = sc.top + 8 + (sc.height - 16) * j / 16;
                const e = document.elementFromPoint(x, y);
                if (e && e.closest('.settings-scroll') && !e.closest('button, a, input, textarea, select, label, [role="switch"], .delete-confirm') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) at.push([x, y]);
              }
            }
            return at.sort((u, v) => Math.hypot(v[0] - ax, v[1] - ay) - Math.hypot(u[0] - ax, u[1] - ay))[0] ?? [ax, ay];
          }, [b.x + b.width / 2, b.y + b.height / 2]);
          if (Math.hypot(ex - (b.x + b.width / 2), ey - (b.y + b.height / 2)) < NEAR) throw new Error('nowhere on what it erases in view is 40px from the tap');
          await touch(cdp, ex, ey);
          await page.waitForTimeout(400);
          const yb = await page.locator('.delete-confirm .danger-border').boundingBox();
          await touch(cdp, yb.x + yb.width / 2, yb.y + yb.height / 2);
        }
        await page.waitForTimeout(1200);
        const gone = await page.evaluate(() => ({ contact: JSON.parse(localStorage.getItem('ac-settings') || '{}').contactName, welcome: /Get started/.test(document.body.innerText) }));
        if (gone.contact || !gone.welcome) wrong.push(`${where}: ${job % 2 ? 'Enter' : 'a touch elsewhere, then a tap'} on Yes did not erase everything ${JSON.stringify(gone)}`);
        else erases++;
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    });
    await Promise.all(jobs.map(j => j()));
    check(`Settings, 'Delete all my data' tapped with the keyboard up (${runs} runs: the phone field touched, the web view 330-585 high on 320-412 wide phones at 85-100% text in Android's fonts; the button 35-95% down, tapped in its middle and 4px above its bottom, radius 12 and 16; the keyboard going 150ms later, at once or in 6 steps): nothing of the question moves as the web view grows, Yes stays 40px or more from the finger with focus on Cancel, and a second touch at the same place or 4px off, 300-5000ms after (${late} of them past 1.5s), erases nothing; a touch elsewhere and then on Yes, or Enter on it, erases everything (${erases} sizes)`,
      wrong.length === 0 && runs >= 80 && erases === SIZES.length, wrong.slice(0, 6).join('; '));
  }

  // ── Settings' daily reminder: the switch stays where it is when tapped (real touchscreen taps where
  //    it first was: on, off, on), whatever the line under 'Recentering reminder' then says ('Reminder
  //    set for 8:00 AM every day.', or, with notifications blocked, how to turn them on, the switch
  //    staying off); its track on the title's first line. The Time row under it may move down: that is
  //    the page's flow, not under the finger. At 320x640 130%, 360x640 100% and 200%, 412x915 200%, and
  //    393-432 wide at 85% and 90%, Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let n = 0;
    for (const blocked of [false, true]) for (const [w, h, text] of [[320, 640, 1.3], [360, 640, 1], [360, 640, 2], [412, 915, 2], [393, 851, 0.85], [412, 915, 0.9], [432, 960, 0.85]]) {
      const where = `${w}x${h} ${Math.round(text * 100)}%${blocked ? ', notifications blocked' : ''}`;
      const seed = { storage: { 'ac-settings': { ...C.PHONE } } };
      if (blocked) seed.replies = { 'LocalNotifications.checkPermissions': { data: { display: 'denied' } }, 'LocalNotifications.requestPermissions': { data: { display: 'denied' } } };
      const c = await C.openScene(browser, { id: 'r', w, h, text }, { seed });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tap(page.getByRole('button', { name: 'Settings', exact: true }));
        await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
        await page.waitForTimeout(700);
        const sw = page.getByRole('switch', { name: 'Daily reminder' });
        const at = () => sw.evaluate(b => {
          const r = b.getBoundingClientRect(), title = b.closest('.settings-row').querySelector('.settings-row-title');
          // The title's first line: its top, and its line's height; the switch's track centred on it, or
          // at its top where the switch is the taller.
          const lh = parseFloat(getComputedStyle(title).lineHeight), t = title.getBoundingClientRect().top;
          return { top: r.top, want: t + Math.max(0, (lh - r.height) / 2), on: b.getAttribute('aria-checked'),
            status: b.closest('.settings-row').textContent.replace(/\s+/g, ' ').trim() };
        });
        const first = await at(), box = await sw.boundingBox(), seen = [first];
        for (let k = 0; k < 3; k++) {
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
          await page.waitForTimeout(500);
          seen.push(await at());
        }
        n++;
        const states = seen.map(x => x.on).join();
        const moved = Math.max(...seen.map(x => Math.abs(x.top - first.top)));
        const onLine = seen.every(x => Math.abs(x.top - x.want) <= 1);
        const said = blocked ? /Notifications are blocked/.test(seen[1].status) : /Reminder set for 8:00 AM every day/.test(seen[1].status);
        if (moved > 0.5 || !onLine || !said || states !== (blocked ? 'false,false,false,false' : 'false,true,false,true'))
          wrong.push(`${where}: ${JSON.stringify({ states, moved: Math.round(moved * 10) / 10, onLine, said, tops: seen.map(x => Math.round(x.top * 10) / 10), status: seen[1].status.slice(0, 60) })}`);
        if (blocked && w === 360 && text === 2) await page.screenshot({ path: `${OUT}/t-settings-reminder-blocked-360-200.png` });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      } finally {
        for (const e of c.errors) errors.push(e);
        await c.context.close();
      }
    }
    check(`Settings' daily reminder (${n} sizes, notifications allowed and blocked; 320x640 130%, 360x640 100% and 200%, 412x915 200%, 393-432 wide at 85% and 90%, Android's fonts): tapped on, off and on where it first was, the switch does not move (within 0.5px), whatever the line under the title says; each tap takes (blocked: it stays off and says how to turn notifications on); its track on the title's first line`,
      n === 14 && wrong.length === 0, wrong.join(' | '));
  }

  // ── Coming back to Settings from Voice & sounds (its back button, tapped or by the keyboard, or the
  //    phone's Back): Settings is where it was (within 2px), with focus on 'Open Voice & sounds' (not
  //    scrolled to for a finger). At 360x640 and 412x915 at 200%, 320x640 at 130% and 360x640 at 100%,
  //    Android's fonts, the button 60% of the way down the screen.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let n = 0;
    for (const [w, h, text] of [[360, 640, 2], [412, 915, 2], [320, 640, 1.3], [360, 640, 1]]) for (const how of ['tap', 'keyboard', 'phone']) {
      const where = `${w}x${h} ${Math.round(text * 100)}%, ${how === 'tap' ? 'its back button tapped' : how === 'keyboard' ? 'its back button by the keyboard' : "the phone's Back"}`;
      const c = await C.openScene(browser, { id: 'v', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE } } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tap(page.getByRole('button', { name: 'Settings', exact: true }));
        await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
        await page.waitForTimeout(500);
        const open = page.getByRole('button', { name: 'Open Voice & sounds' });
        await open.evaluate(b => { const sc = b.closest('.settings-scroll'); sc.scrollTop += b.getBoundingClientRect().top - (sc.getBoundingClientRect().top + sc.clientHeight * 0.6); });
        await page.waitForTimeout(150);
        const place = () => page.evaluate(() => {
          const sc = document.querySelector('.settings-scroll'), b = sc && [...sc.querySelectorAll('button')].find(x => x.textContent.trim() === 'Open Voice & sounds');
          return sc && b ? { scroll: sc.scrollTop, top: b.getBoundingClientRect().top, focus: document.activeElement === b } : null;
        });
        const before = await place();
        if (how === 'keyboard') {
          await open.focus();
          await page.keyboard.press('Enter');
        } else await s.tap(open);
        await page.locator('.voice-panel').waitFor();
        await page.waitForTimeout(700);
        if (how === 'phone') await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
        else if (how === 'keyboard') {
          await page.locator('.voice-panel .back-btn').focus();
          await page.keyboard.press('Enter');
        } else await s.tap(page.locator('.voice-panel .back-btn'));
        await page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
        await page.waitForTimeout(400);
        const after = await place();
        n++;
        if (!after || Math.abs(after.scroll - before.scroll) > 2 || Math.abs(after.top - before.top) > 2 || !after.focus)
          wrong.push(`${where}: ${JSON.stringify({ before, after })}`);
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      } finally {
        for (const e of c.errors) errors.push(e);
        await c.context.close();
      }
    }
    check(`Coming back to Settings from Voice & sounds (${n} ways and sizes: its back button tapped or by the keyboard, the phone's Back; 360x640 and 412x915 at 200%, 320x640 at 130%, 360x640 at 100%, Android's fonts): Settings is where it was, within 2px, with focus on 'Open Voice & sounds'`,
      n === 12 && wrong.length === 0, wrong.join(' | '));
  }

  // ── A quick second tap where the screen has just changed under the finger takes nothing (real
  //    touchscreen taps 150 and 400ms apart, at 360x640 100% and 412x915 200%, Android's fonts):
  //    - Meditate: Keep (the next meditation's play button or 'Show all' comes under it), Delete (the
  //      next meditation's), 'Show all' (the fourth meditation's) and 'Show more' (the request's
  //      words, its play button): no player opens, nothing else is deleted, the list stays open;
  //    - an overlay that opens or closes: the Voice & sounds card (the voice 'Automatic' comes under
  //      it: the voice stays as chosen), a meditation's play button (its 'Start from the beginning':
  //      it carries on where it was), 'Add API key' (Settings' phone field: no keyboard), an
  //      exercise's round close button (another practice's card: none opens), Welcome's 'Get started'
  //      (Home's featured practice or the tab bar);
  //    - a Toolbox breathing exercise's Begin (Pause: it is not paused) and Stop (Begin: it does not
  //      begin again).
  //    A tap on the same spot 750ms after the first is taken (1650ms after, where what came there cannot
  //    be undone: the player's 'Start from the beginning').
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const MEDS = [...C.MEDITATIONS, { ...C.MEDITATIONS[3], id: '1790000000005', title: 'Fifth One', createdAt: '2026-11-08T22:10:00.000Z' }];
    const wrong = [];
    let doubles = 0, lastingTaps = 0;
    const center = b => [b.x + b.width / 2, b.y + b.height / 2];
    const state = page => page.evaluate(() => ({
      overlays: [...document.querySelectorAll('.exercise-overlay')].map(e => (e.querySelector('.exercise-title, .player-title')?.textContent || e.className).replace(/[\u00AD\u200B]/g, '')),
      sessions: window.__phone?.sessionsStarted,
      seeks: window.__phone?.count('NeuralVoice.seekSession'),
      settings: JSON.parse(localStorage.getItem('ac-settings') || '{}'),
      meds: JSON.parse(localStorage.getItem('ac-meditations') || '[]').map(m => m.title),
      rows: document.querySelectorAll('.saved-med-remove').length,
      asking: document.querySelectorAll('.saved-med-confirm').length,
      tab: document.querySelector('.nav-tab[aria-current="page"], .nav-tab.active')?.textContent.trim(),
      focus: document.activeElement.tagName + (document.activeElement.id ? '#' + document.activeElement.id : ''),
      text: document.body.innerText,
    }));
    const toMeditate = async (s, page) => { await s.tab('Meditate'); await s.phone(() => { window.__phone.config.lineMs = 1e8; }); };
    const atThird = (page, loc) => loc.evaluate(el => { el.closest('.screen, .exercise-scroll').scrollTop += el.getBoundingClientRect().top - innerHeight / 3; });
    // name, settings, set-up (to the moment before the first tap; returns what to tap), what must hold after
    const cases = [
      ['Meditate Keep', {}, async (s, page) => {
        await toMeditate(s, page);
        const card = page.locator('.saved-med').filter({ hasText: 'Settling After Work' });
        await atThird(page, card);
        await page.waitForTimeout(200);
        await page.touchscreen.tap(...center(await card.locator('.saved-med-remove').boundingBox()));
        await page.waitForTimeout(700);
        return card.locator('.saved-med-confirm').getByRole('button', { name: /^Keep\b/ });
      }, m => !m.overlays.length && !m.sessions && m.meds.length === 5 && m.rows === 3 && !m.asking],
      ['Meditate Delete', {}, async (s, page) => {
        await toMeditate(s, page);
        const card = page.locator('.saved-med').filter({ hasText: 'Settling After Work' });
        await atThird(page, card);
        await page.waitForTimeout(200);
        await page.touchscreen.tap(...center(await card.locator('.saved-med-remove').boundingBox()));
        await page.waitForTimeout(700);
        return card.locator('.saved-med-confirm').getByRole('button', { name: /^Delete\b/ });
      }, m => !m.overlays.length && !m.sessions && m.meds.length === 4 && !m.meds.includes('Settling After Work') && m.rows === 3 && !m.asking],
      ['Meditate Show all', {}, async (s, page) => {
        await toMeditate(s, page);
        const b = page.getByRole('button', { name: 'Show all 5' });
        await atThird(page, b);
        return b;
      }, m => !m.overlays.length && !m.sessions && m.rows === 5 && /Show fewer/.test(m.text)],
      ['Meditate Show more', {}, async (s, page) => {
        await toMeditate(s, page);
        const b = page.getByRole('button', { name: 'Show more' }).first();
        await atThird(page, b);
        return b;
      }, m => !m.overlays.length && !m.sessions && /Show less/.test(m.text)],
      ['the Voice & sounds card', {}, async (s, page) => {
        await toMeditate(s, page);
        return page.locator('.voice-card');
      }, m => m.overlays.length === 1 && m.settings.voiceChoice === 'ruth'],
      ["a meditation's play button, where it was left", {}, async (s, page) => {
        await toMeditate(s, page);
        const b = page.locator('.saved-med-main', { hasText: 'Leaves on a Stream' });
        await atThird(page, b);
        return b;
      }, m => m.overlays.length === 1 && m.sessions === 1 && !m.seeks && /Picking up where you left off/.test(m.text)],
      ["'Add API key'", { anthropicKey: '' }, async (s, page) => {
        await toMeditate(s, page);
        const b = page.getByRole('button', { name: 'Add API key' });
        await b.scrollIntoViewIfNeeded();
        return b;
      }, m => m.overlays.join() === 'Settings' && !/^(INPUT|TEXTAREA)\b/.test(m.focus)],
      ["an exercise's round close button", {}, async (s, page) => {
        await s.tab('Toolbox');
        await page.evaluate(() => { document.querySelector('.screen').scrollTop = 300; });
        await page.waitForTimeout(200);
        await s.tap(page.locator('.toolbox-list .exercise-card').nth(3));
        await page.waitForTimeout(700);
        return page.locator('.exercise-overlay .back-btn');
      }, m => !m.overlays.length],
      ["Welcome's 'Get started'", { onboarded: false }, async (s, page) => {
        const b = page.getByRole('button', { name: 'Get started' });
        await b.scrollIntoViewIfNeeded();
        return b;
      }, m => !m.overlays.length && m.settings.onboarded && m.tab === 'Home'],
      ['Box Breathing: Begin', {}, async (s, page) => {
        await s.openExercise('Box Breathing');
        await page.waitForTimeout(700);
        return page.getByRole('button', { name: 'Begin', exact: true });
      }, m => /Stop/.test(m.text) && !/Resume/.test(m.text)],
      ['Box Breathing: Stop', {}, async (s, page) => {
        await s.openExercise('Box Breathing');
        await page.waitForTimeout(700);
        await s.tap(page.getByRole('button', { name: 'Begin', exact: true }));
        await page.waitForTimeout(1200);
        return page.getByRole('button', { name: 'Stop', exact: true });
      }, m => /\bBegin\b/.test(m.text) && !/\bStop\b/.test(m.text)],
    ];
    const jobs = cases.flatMap(([name, extra, setUp, ok]) => [[360, 640, 1], [412, 915, 2]].flatMap(([w, h, text]) => [150, 400].map(gap => async () => {
      const storage = { 'ac-settings': { ...C.PHONE, anthropicKey: 'sk-ant-api03-test', ...extra }, 'ac-meditations': MEDS.map((m, i) => (i === 0 ? { ...m, prompt: LONG_PROMPT } : m)) };
      const c = await C.openScene(browser, { id: 't', w, h, text }, { seed: { storage, positions: { 'starter-leaves': 6 } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${name}, ${w}x${h}, ${Math.round(text * 100)}%, ${gap}ms`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        const target = await setUp(s, page);
        await page.waitForTimeout(300);
        const [x, y] = center(await target.boundingBox());
        // Every click (as it comes down), and those taken (that come back up to the window).
        await page.evaluate(() => { window.__clicks = []; window.__taken = 0; addEventListener('click', e => window.__clicks.push(e.timeStamp), true); addEventListener('click', () => window.__taken++); });
        const t0 = Date.now();
        await page.touchscreen.tap(x, y);
        const rest = gap - (Date.now() - t0);
        if (rest > 0) await page.waitForTimeout(rest);
        const under = await page.evaluate(([x, y]) => { const b = document.elementFromPoint(x, y)?.closest('button, a, input, textarea, [role=switch]'); return b ? (b.getAttribute('aria-label') || b.textContent || b.placeholder || b.tagName).trim().replace(/[\u00AD\u200B\s]+/g, ' ').slice(0, 30) : null; }, [x, y]);
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(600);
        const m = await state(page);
        const apart = await page.evaluate(() => window.__clicks.length >= 2 ? Math.round(window.__clicks[1] - window.__clicks[0]) : `${window.__clicks.length} clicks`);
        doubles++;
        if (typeof apart !== 'number' || Math.abs(apart - gap) > 150) wrong.push(`${where}: the taps came ${typeof apart === 'number' ? `${apart}ms apart` : `as ${apart}`}`);
        else if (!ok(m)) wrong.push(`${where}: the second tap (on ${under}) was taken: ${JSON.stringify({ ...m, text: undefined })}`);
        else {
          // The second is not taken, and a tap there 750ms after the first is.
          const taken = await page.evaluate(() => window.__taken);
          if (taken !== 1) wrong.push(`${where}: ${taken} of the two taps taken`);
          if (gap === 150) {
            // What cannot be undone ('Start from the beginning', [data-irreversible]) is held for 1500ms.
            const lasting = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-irreversible]'), [x, y]);
            await page.touchscreen.tap(x, y);
            await page.waitForTimeout(300);
            if (lasting) {
              lastingTaps++;
              if (await page.evaluate(() => window.__taken) !== 1) wrong.push(`${where}: a tap there 750ms after the first (on ${under}, which cannot be undone) was taken`);
              await page.waitForTimeout(Math.max(0, 1650 - (Date.now() - t0)));
              await page.touchscreen.tap(x, y);
              await page.waitForTimeout(300);
            }
            if (await page.evaluate(() => window.__taken) !== 2) wrong.push(`${where}: a tap there ${lasting ? 1650 : 750}ms after the first (on ${under}) was not taken`);
          }
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    })));
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(j => j()));
    check(`A quick second tap where the screen has just changed under the finger takes nothing (real touchscreen taps 150 and 400ms apart, ${doubles} double taps, 360x640 100% and 412x915 200%, Android's fonts): Meditate's Keep, Delete, 'Show all' and 'Show more'; the Voice & sounds card, a meditation's play button where it was left, 'Add API key', an exercise's round close button, Welcome's 'Get started'; Box Breathing's Begin and Stop. Later, the same spot takes the tap (750ms after the first; 1650ms where what came there cannot be undone: ${lastingTaps} times)`,
      wrong.length === 0, wrong.join('; '));
  }

  // ── What cannot be undone takes no second tap where the tap that opened its screen was, for 1500ms
  //    (App, [data-irreversible]): Thought Labeling opened again (its answer kept) by a tap where its
  //    'Start again' then is, and a second real touchscreen tap there 600, 1000 or 1400ms later: the
  //    answer stays; a tap there 1700ms after the first is taken (360x640 100% and 200%, 412x915 85%,
  //    Android's fonts).
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let doubles = 0;
    const center = b => [b.x + b.width / 2, b.y + b.height / 2];
    const jobs = [[360, 640, 1], [360, 640, 2], [412, 915, 0.85]].flatMap(([w, h, text]) => [600, 1000, 1400].map(gap => async () => {
      const where = `${w}x${h} ${Math.round(text * 100)}%, ${gap}ms`;
      const c = await C.openScene(browser, { id: 'i', w, h, text }, {});
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        const close = async () => { await page.getByRole('button', { name: 'Close exercise' }).click(); await page.waitForTimeout(700); };
        await s.openExercise('Thought Labeling');
        await page.locator('.exercise-overlay .answer-field').first().fill("I'm going to mess this up");
        await close();
        await s.openExercise('Thought Labeling');
        await page.waitForTimeout(800);
        const [sx, sy] = center(await page.getByRole('button', { name: 'Start again' }).boundingBox());
        await close();
        // The Thought Labeling card where 'Start again' will be.
        const card = page.locator('.toolbox-list .exercise-card').filter({ has: page.locator('.exercise-card-title', { hasText: 'Thought Labeling' }) }).first();
        await card.evaluate((el, y) => { el.closest('.screen').scrollTop += el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2 - y; }, sy);
        await page.waitForTimeout(300);
        const cb = await card.boundingBox();
        if (sy < cb.y || sy > cb.y + cb.height) throw new Error(`the card cannot be brought to ${Math.round(sy)}`);
        await page.evaluate(() => { window.__taken = 0; addEventListener('click', () => window.__taken++); });
        const t0 = Date.now();
        await page.touchscreen.tap(sx, sy);
        await page.waitForTimeout(Math.max(0, gap - (Date.now() - t0)));
        const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent.trim(), [sx, sy]);
        if (under !== 'Start again') throw new Error(`'${under}' came under the finger, not 'Start again'`);
        await page.touchscreen.tap(sx, sy);
        await page.waitForTimeout(300);
        doubles++;
        const answer = () => page.locator('.exercise-overlay .answer-field').first().inputValue().catch(() => null);
        if (await answer() !== "I'm going to mess this up") wrong.push(`${where}: a second tap where the card was took 'Start again'`);
        else {
          await page.waitForTimeout(Math.max(0, 1700 - (Date.now() - t0)));
          await page.touchscreen.tap(sx, sy);
          await page.waitForTimeout(300);
          if (await answer() !== '') wrong.push(`${where}: a tap on 'Start again' 1700ms after the first was not taken`);
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }));
    await Promise.all(jobs.map(j => j()));
    check(`An exercise's 'Start again', under the finger as the tap that opened it again lands (real touchscreen taps, ${doubles} double taps, 360x640 100% and 200%, 412x915 85%, Android's fonts): a second tap there 600, 1000 or 1400ms later clears nothing; one 1700ms after is taken`,
      wrong.length === 0 && doubles === 9, wrong.join('; '));
  }

  // ── Home: the practice first, then the update notice; a week with no check-ins
  {
    const page = await open(browser, { phone: true, update: true }, errors);
    await page.locator('.update-card').waitFor({ timeout: 4000 });
    const ord = await page.evaluate(() => {
      const f = document.querySelector('.featured-card'), u = document.querySelector('.update-card');
      return { featuredFirst: !!(f.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_FOLLOWING), cardTag: u.tagName, links: [...u.querySelectorAll('a')].map(a => a.textContent.trim()) };
    });
    check('Home: the featured practice comes before the update notice', ord.featuredFirst, ord);
    check('only Update opens the download, not the whole card', ord.cardTag !== 'A' && ord.links.length === 1 && ord.links[0] === 'Update', ord);
    const start = await rect(page, '.featured-action');
    check('the featured practice is on the first screen (360x640)', start.bottom <= start.vh - 67, start);
    await page.screenshot({ path: `${OUT}/t06-home-update.png` });
    await page.close();
  }
  {
    const page = await open(browser, { storage: { 'ac-checkins': [checkin(12 * day, 6), checkin(13 * day, 7)] } }, errors);
    const card = page.locator('.week-card');
    check('a week with no check-ins says so, without an empty chart', await card.locator('.week-chart').count() === 0 && await card.getByText('No check-ins in the last 7 days').isVisible());
    check('… and offers a check-in, and the history', await card.getByRole('button', { name: 'Do a check-in' }).isVisible() && await card.getByRole('button', { name: 'View check-in history' }).isVisible());
    await card.getByRole('button', { name: 'Do a check-in' }).click();
    check('Do a check-in opens the check-in', await page.locator('.intensity-slider').isVisible());
    await page.close();
  }
  {
    // Practice on each of the last 6 days, and check-ins only from before the week.
    const history = {};
    for (let i = 0; i < 6; i++) {
      const d = new Date(Date.now() - i * day);
      history[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`] = ['box-breathing', 'meditation'];
    }
    const page = await open(browser, { storage: { 'ac-checkins': [checkin(9 * day, 6)], 'ac-history': history } }, errors);
    const card = page.locator('.week-card');
    const dots = await card.locator('.week-labels .week-dot.on').count();
    check("a week with practice but no check-ins still shows the week's practice", await card.locator('.week-chart').isVisible() && dots === 6, `${dots} dots`);
    check('… says there were no check-ins, and offers one and the history', await card.getByText('No check-ins in the last 7 days').isVisible() &&
      await card.getByRole('button', { name: 'Do a check-in' }).isVisible() && await card.getByRole('button', { name: 'View check-in history' }).isVisible());
    await page.close();
  }
  {
    const page = await open(browser, { w: 320, storage: { 'ac-checkins': [checkin(0, 6), checkin(day, 3)] } }, errors);
    const card = page.locator('.week-card');
    const caption = () => card.locator('.week-caption').textContent();
    const prev = card.getByRole('button', { name: 'Previous day' }), next = card.getByRole('button', { name: 'Next day' });
    const sizes = await card.locator('.week-step').evaluateAll(bs => bs.map(b => [Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)]));
    check('the week chart: the bars are not buttons (too narrow to tap); the arrows that choose the day are 48x48',
      await card.locator('.week-bars button').count() === 0 && sizes.length === 2 && sizes.every(([w, h]) => w >= 48 && h >= 48), sizes);
    const today = await caption();
    await prev.tap();
    const yesterday = await caption();
    await next.tap();
    check('Previous day and Next day change the day shown, and Next stops at today',
      /anxiety 6\/10/.test(today) && /anxiety 3\/10/.test(yesterday) && yesterday !== today && await caption() === today && await next.isDisabled(), { today, yesterday });
    await page.close();
  }

  // ── The tab bar: four equal tabs, the icons evenly spaced, at normal and 130% text
  for (const [w, k] of [[360, 1], [320, 1], [412, 1], [360, 1.3], [320, 1.3]]) {
    const page = await open(browser, { w }, errors);
    if (k !== 1) await zoom(page, k);
    const m = await page.evaluate(() => [...document.querySelectorAll('.nav-tab')].map(t => {
      const r = t.getBoundingClientRect(), i = t.querySelector('svg').getBoundingClientRect();
      return { w: Math.round(r.width * 10) / 10, icon: Math.round((i.left + i.right) / 2) };
    }));
    const spacing = m.slice(1).map((t, i) => t.icon - m[i].icon);
    check(`${w} wide, ${k * 100}% text: the four tabs are equal and their icons evenly spaced`,
      Math.max(...m.map(t => t.w)) - Math.min(...m.map(t => t.w)) <= 1 && Math.max(...spacing) - Math.min(...spacing) <= 1, { widths: m.map(t => t.w), spacing });
    await page.close();
  }

  // ── The tab bar's labels at large text, in Android's fonts and the test browser's, at 320, 340 and
  //    360 wide and 100-200% text (the layout capture's text size): 6px or more between neighbours as
  //    drawn, each inside its own tab and the screen, on one line ('Check-In' not broken at its
  //    hyphen), drawn smaller only where the four with 6px between them would not fit, and then by
  //    just that, all alike; and at 190-200% a real tap on each label goes to its tab.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let n = 0, smaller = 0;
    for (const android of [true, false]) for (const w of [320, 340, 360]) for (const text of [1, 1.3, 1.7, 1.9, 2]) {
      const c = await C.openScene(browser, { id: 'n', w, h: 640, text }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
      if (android) await c.page.addInitScript(AF.init, AF.css);
      const page = c.page;
      const where = `${w} wide, ${Math.round(text * 100)}%, ${android ? "Android's fonts" : 'test fonts'}`;
      try {
        await C.sceneApi(c).load();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(100);
        const m = await page.evaluate(() => [...document.querySelectorAll('.nav-tab')].map(t => {
          const label = t.querySelector('.nav-label'), r = document.createRange();
          r.selectNodeContents(label);
          const ink = r.getBoundingClientRect(), tab = t.getBoundingClientRect();
          const tf = getComputedStyle(label).transform, scale = tf.startsWith('matrix(') ? parseFloat(tf.slice(7)) : 1;
          return { name: label.textContent, left: ink.left, right: ink.right, tabLeft: tab.left, tabRight: tab.right, scale, natural: ink.width / scale,
            lines: new Set([...r.getClientRects()].map(x => Math.round(x.top))).size, x: (ink.left + ink.right) / 2, y: (ink.top + ink.bottom) / 2 };
        }));
        const gaps = m.slice(1).map((l, i) => +(l.left - m[i].right).toFixed(1));
        const scales = m.map(l => l.scale);
        // Where the four as laid out, with 6px between them and 3px at the screen's edges, are wider than the bar.
        const need = m.reduce((s, l) => s + l.natural, 0) + 4 * 6;
        const fitted = scales[0] < 1;
        if (fitted) smaller++;
        const fails = [];
        if (gaps.some(g => g < 5.9)) fails.push('gaps');
        if (m.some(l => l.left < l.tabLeft - 0.5 || l.right > l.tabRight + 0.5)) fails.push('outside its tab');
        if (m[0].left < 0 || m[3].right > w) fails.push('outside the screen');
        if (m.some(l => l.lines !== 1)) fails.push('two lines');
        if (scales.some(s => s !== scales[0])) fails.push('not alike');
        if (fitted !== need > w + 0.5) fails.push(fitted ? 'smaller where it fits' : 'not smaller where it does not fit');
        if (fitted && Math.max(...gaps) > 7.5) fails.push('smaller than it needs');
        // At 190-200% (where they may be drawn smaller), a tap on each label, then the next, a moment apart.
        for (const l of text >= 1.9 ? [...m.slice(1), m[0]] : []) {
          await page.touchscreen.tap(l.x, l.y);
          await page.waitForTimeout(500);
          const active = await page.evaluate(() => document.querySelector('.nav-tab.active')?.textContent.trim());
          if (active !== l.name) fails.push(`a tap on ${l.name} went to ${active}`);
        }
        n++;
        if (fails.length) wrong.push(`${where}: ${fails.join(', ')} ${JSON.stringify({ gaps, scales, edges: [+m[0].left.toFixed(1), +(w - m[3].right).toFixed(1)], need: Math.round(need) })}`);
        if (android && w === 320 && text === 2) await page.screenshot({ path: `${OUT}/t08-tab-bar-320-200.png` });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      } finally {
        await c.context.close();
      }
    }
    check(`The tab bar at 320, 340 and 360 wide and 100-200% text (${n} cases, in Android's fonts and the test browser's): its labels 6px or more apart, each inside its tab and the screen, on one line, drawn smaller (in ${smaller}) only where four do not fit with their gaps, alike and by just that, and at 190-200% a tap on each going to its tab`,
      n === 30 && smaller > 0 && wrong.length === 0, wrong.join(' | '));
  }

  // ── Check-in history: by month, with a summary, 60 at a time
  {
    const many = Array.from({ length: 150 }, (_, i) => checkin(i * day / 2 + 3600e3, (i % 10) + 1, i % 3 ? {} : { note: 'A short note.' }));
    const page = await open(browser, { storage: { 'ac-checkins': many } }, errors);
    const t0 = Date.now();
    await page.getByRole('button', { name: 'View check-in history' }).click();
    await page.locator('.history-item').first().waitFor();
    const opened = Date.now() - t0;
    const h = () => page.evaluate(() => ({
      cards: document.querySelectorAll('.history-item').length,
      months: [...document.querySelectorAll('.history-month')].map(m => [m.querySelector('.history-month-title').textContent, m.querySelector('.history-month-summary').textContent, m.querySelectorAll('.history-item').length]),
    }));
    const h1 = await h();
    // Each month's summary counts all of its check-ins.
    const counts = await page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem('ac-checkins'));
      const m = {};
      for (const c of all) { const d = new Date(c.at); const k = d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); m[k] = (m[k] || 0) + 1; }
      return m;
    });
    const summariesRight = h1.months.every(([name, summary]) => summary.startsWith(`${counts[name]} check-in`) && /average anxiety [0-9.]+\/10/.test(summary));
    check('60 check-ins at first, under month headings with a year', h1.cards === 60 && h1.months.length >= 2 && h1.months.every(([name]) => /\d{4}/.test(name)), h1.months);
    check("each month's summary counts all of its check-ins and gives the average", summariesRight, { months: h1.months, counts });
    await page.getByRole('button', { name: 'Show older check-ins (90 more)' }).click();
    check('Show older adds 60 more', (await h()).cards === 120);
    check('history opens quickly', opened < 3000, `${opened} ms`);
    await page.screenshot({ path: `${OUT}/t07-history-months.png` });
    await page.close();
  }
  {
    const many = Array.from({ length: 300 }, (_, i) => checkin(i * day / 2 + 3600e3, (i % 10) + 1));
    const page = await open(browser, { storage: { 'ac-checkins': many } }, errors);
    await page.getByRole('button', { name: 'View check-in history' }).click();
    await page.locator('.history-item').first().waitFor();
    await page.waitForTimeout(400);
    const months = await page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem('ac-checkins')).map(c => new Date(c.at)).sort((a, b) => b - a);
      const out = [];
      for (const d of all) { const k = `${d.getFullYear()}-${d.getMonth()}`; if (!out.length || out[out.length - 1].key !== k) out.push({ key: k, label: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), n: 0 }); out[out.length - 1].n++; }
      return out;
    });
    const options = await page.locator('#history-jump option:not([disabled])').allTextContents();
    check("'Go to a month' at the top lists every month, newest first, with its count", await page.getByLabel('Go to a month').isVisible() &&
      options.length === months.length && options.every((o, i) => o.startsWith(months[i].label) && o.includes(`${months[i].n} check-in`)), options);
    // The oldest month whose start is past the first 60.
    let before = 0, target = null;
    for (const m of months) { if (before >= 60) { target = m; break; } before += m.n; }
    const scrollTop = () => page.evaluate(() => document.querySelector('.exercise-overlay .exercise-scroll').scrollTop);
    await page.locator('#history-jump').selectOption(target.key);
    await page.waitForTimeout(150);
    const landed = await page.evaluate(key => {
      const sc = document.querySelector('.exercise-overlay .exercise-scroll').getBoundingClientRect();
      const head = document.getElementById(`month-${key}`).getBoundingClientRect();
      return { headTop: Math.round(head.top - sc.top), focused: document.activeElement.id };
    }, target.key);
    check(`choosing ${target.label} brings its heading to the top, without scrolling through the months before it`,
      landed.headTop >= -1 && landed.headTop <= 10 && landed.focused === `month-${target.key}` && await scrollTop() > 0, landed);
    const drawn = await page.locator('.history-item').count();
    check('… with that whole month drawn, and Show older still there for the rest', drawn === before + target.n &&
      await page.getByRole('button', { name: `Show older check-ins (${300 - drawn} more)` }).isVisible(), { drawn, expected: before + target.n });
    await page.screenshot({ path: `${OUT}/t09-history-jumped.png` });
    await page.close();
  }

  // ── Check-in history: once the month picker has scrolled away (after a jump to an old month),
  //    'Go to a month' in the top bar, opposite the back arrow and clear of the SOS pill, brings it
  //    back (to the top, the picker focused); hidden while the picker is in view. Home keeps its place
  //    while the history is open, at 200% too. With the layout capture's text size (multiplied as the
  //    page loads, as Android does, so scroll positions are kept).
  {
    const C = require('../layout/capture.cjs');
    const many = Array.from({ length: 300 }, (_, i) => checkin(i * day / 2 + 3600e3, (i % 10) + 1, i % 3 ? {} : { note: 'A short note.' }));
    const wrong = [];
    for (const [w, text] of [[360, 1], [360, 2], [320, 2]]) {
      const c = await C.openScene(browser, { id: 'h', w, h: 640, text }, { seed: { storage: { 'ac-settings': { onboarded: true }, 'ac-checkins': many } } });
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x640, ${text * 100}%`;
      try {
        await s.load();
        await s.btn('View check-in history').scrollIntoViewIfNeeded();
        const home = () => page.evaluate(() => document.querySelector('.screen').scrollTop);
        const homeBefore = await home();
        await s.tap(s.btn('View check-in history'));
        await page.locator('.history-item').first().waitFor();
        await page.waitForTimeout(300);
        const button = page.locator('.exercise-top-bar').getByRole('button', { name: 'Go to a month' });
        if (await button.count() !== 0) wrong.push(`${where}: the button is there while the picker is in view`);
        const keys = await page.evaluate(() => [...document.querySelectorAll('#history-jump option')].filter(o => o.value).map(o => o.value));
        await page.locator('#history-jump').selectOption(keys[keys.length - 1]);
        await page.waitForTimeout(300);
        const bar = await page.evaluate(() => {
          const r = e => e && e.getBoundingClientRect();
          const b = r(document.querySelector('.exercise-top-bar [aria-label="Go to a month"]'));
          const back = r(document.querySelector('.exercise-top-bar .back-btn'));
          const sos = r(document.querySelector('.sos-fab'));
          const top = r(document.querySelector('.exercise-top-bar'));
          return b && { w: b.width, h: b.height, rightOfBack: b.left > back.right + 40, clearOfSos: b.right <= sos.left, inBar: b.top >= 0 && b.bottom <= top.bottom + 6, barH: Math.round(top.height) };
        });
        if (!bar || bar.w < 48 || bar.h < 48 || !bar.rightOfBack || !bar.clearOfSos || !bar.inBar || bar.barH !== 60) wrong.push(`${where}, after the jump: ${JSON.stringify(bar)}`);
        if (w === 360 && text === 2) await page.screenshot({ path: `${OUT}/t09b-history-go-to-a-month-200.png` });
        await s.tap(button, 'Go to a month');
        await page.waitForTimeout(300);
        const back = await page.evaluate(() => ({ top: document.querySelector('.exercise-overlay .exercise-scroll').scrollTop, focused: document.activeElement.id }));
        if (back.top !== 0 || back.focused !== 'history-jump' || await button.count() !== 0) wrong.push(`${where}, after 'Go to a month': ${JSON.stringify(back)}, button ${await button.count()}`);
        // Scrolled down by hand, it is there again.
        await page.evaluate(() => { document.querySelector('.exercise-overlay .exercise-scroll').scrollTop = 2000; });
        await page.waitForTimeout(300);
        if (await button.count() !== 1) wrong.push(`${where}: not there after scrolling down by hand`);
        if (c.blocked.length) wrong.push(`${where}: a tap did not reach ${JSON.stringify(c.blocked)}`);
        const homeOpen = await home();
        await page.locator('.exercise-top-bar .back-btn').click();
        await page.waitForTimeout(300);
        const homeAfter = await home();
        if (homeOpen !== homeBefore || homeAfter !== homeBefore) wrong.push(`${where}: Home moved ${homeBefore} -> ${homeOpen} -> ${homeAfter}`);
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("history at 100% and 200%: once the month picker has scrolled away, 'Go to a month' (48px, in the top bar opposite the back arrow, clear of SOS) takes it back to the top with the picker focused; not there while the picker is in view; Home keeps its place",
      wrong.length === 0, wrong.join('; '));
  }

  // ── Check-in history: once the last 'Show older check-ins' has drawn the oldest ones and gone, focus
  //    is on the first of them, or on its month's heading where it starts a month (not on the page's
  //    start), and the history has not moved. Pressed by touch (real touchscreen taps) and by the
  //    keyboard's Enter, at 360x640 100% and 200%; with the oldest 60 starting a month, and not.
  //    Before that, focus stays on the button.
  {
    const C = require('../layout/capture.cjs');
    const hour = 3600e3, minute = 60e3;
    // 300 check-ins a minute apart in the middle of last month (the oldest 60 go on its section), and
    // 240 in the last 240 hours with the oldest 60 three months before (their first starts a month).
    const now = new Date(), midLast = new Date(now.getFullYear(), now.getMonth() - 1, 15, 12).getTime();
    const mid = Array.from({ length: 300 }, (_, i) => checkin(Date.now() - midLast + i * minute, (i % 10) + 1));
    const apart = [...Array.from({ length: 240 }, (_, i) => checkin(i * hour + hour, (i % 10) + 1)), ...Array.from({ length: 60 }, (_, i) => checkin(95 * day + i * hour, (i % 10) + 1))];
    const wrong = [];
    const kinds = new Set();
    for (const [w, text] of [[360, 1], [360, 2]]) for (const [seed, many] of [['mid', mid], ['apart', apart]]) for (const how of ['touch', 'Enter']) {
      const c = await C.openScene(browser, { id: 'h', w, h: 640, text }, { seed: { storage: { 'ac-settings': { onboarded: true }, 'ac-checkins': many } } });
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x640, ${text * 100}%, ${seed}, ${how}`;
      try {
        await s.load();
        await s.btn('View check-in history').scrollIntoViewIfNeeded();
        await s.tap(s.btn('View check-in history'));
        await page.locator('.history-item').first().waitFor();
        await page.waitForTimeout(300);
        // What is to be focused: the 241st newest, or its month's heading if the 240th is of another month.
        const expected = await page.evaluate(() => {
          const all = JSON.parse(localStorage.getItem('ac-checkins')).map(c => new Date(c.at)).sort((a, b) => b - a);
          const key = d => `${d.getFullYear()}-${d.getMonth()}`;
          return key(all[239]) === key(all[240]) ? { kind: 'item', at: all[240].getTime() } : { kind: 'heading', id: `month-${key(all[240])}` };
        });
        kinds.add(`${seed}:${expected.kind}`);
        for (let press = 1; press <= 4; press++) {
          const older = page.getByRole('button', { name: /^Show older check-ins/ });
          await older.scrollIntoViewIfNeeded();
          if (how === 'Enter') await older.focus();
          await page.waitForTimeout(150);
          const before = await page.evaluate(() => document.querySelector('.exercise-overlay .exercise-scroll').scrollTop);
          if (how === 'touch') {
            const b = await older.boundingBox();
            await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
          } else {
            await page.keyboard.press('Enter');
          }
          await page.waitForTimeout(300);
          const m = await page.evaluate(() => {
            const a = document.activeElement, items = [...document.querySelectorAll('.history-item')];
            return {
              items: items.length,
              button: !!document.querySelector('.exercise-scroll > .btn-secondary'),
              scrollTop: document.querySelector('.exercise-overlay .exercise-scroll').scrollTop,
              focus: a === document.body ? 'BODY' : a.classList.contains('history-item') ? `item ${items.indexOf(a)}` : a.id || a.textContent.trim().slice(0, 30),
              heading: a.id,
            };
          });
          if (press < 4) {
            if (m.items !== 60 * (press + 1) || !m.button || !/^Show older/.test(m.focus)) wrong.push(`${where}, press ${press}: ${JSON.stringify(m)}`);
            continue;
          }
          const right = expected.kind === 'item' ? m.focus === 'item 240' : m.heading === expected.id;
          if (m.items !== 300 || m.button || !right || Math.abs(m.scrollTop - before) > 1) wrong.push(`${where}, the last press: ${JSON.stringify({ ...m, before, expected })}`);
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    if (!kinds.has('apart:heading') || !kinds.has('mid:item')) wrong.push(`the seeds did not give both cases: ${[...kinds]}`);
    check("Check-in history: after the last 'Show older check-ins' (by touch and by Enter, 360x640 at 100% and 200%), focus is on the first check-in it drew, or its month's heading where it starts a month, and the history stays where it was; before that, focus stays on the button",
      wrong.length === 0, wrong.join('; '));
  }

  for (const w of [360, 320]) {
    const many = Array.from({ length: 80 }, (_, i) => checkin(i * day / 2 + 3600e3, (i % 10) + 1));
    const page = await open(browser, { w, storage: { 'ac-checkins': many } }, errors);
    await page.getByRole('button', { name: 'View check-in history' }).click();
    await page.locator('.history-item').first().waitFor();
    await page.waitForTimeout(400);
    await zoom(page, 2);
    await page.evaluate(() => { document.querySelector('.exercise-overlay .exercise-scroll').scrollTop = 1500; });
    await page.waitForTimeout(100);
    const stuck = await page.evaluate(() => {
      const sc = document.querySelector('.exercise-overlay .exercise-scroll').getBoundingClientRect();
      const at = [...document.querySelectorAll('.history-month *')].filter(e => getComputedStyle(e).position === 'sticky')
        .map(e => e.getBoundingClientRect()).filter(r => Math.abs(r.top - sc.top) < 1);
      return { stuck: at.length, height: at.length ? Math.round(at[0].height) : 0, area: Math.round(sc.height) };
    });
    check(`${w}x640, 200% text: the month that stays at the top of the history is one short line (under a tenth of the list)`,
      stuck.stuck === 1 && stuck.height <= stuck.area / 10, stuck);
    if (w === 360) await page.screenshot({ path: `${OUT}/t10-history-200.png` });
    await page.close();
  }

  // ── Words readable, targets big enough, controls buttons, fields named
  {
    const checkins = [checkin(3600e3, 6, { note: 'A note' }), checkin(day, 3)];
    const history = { [new Date().toISOString().slice(0, 10)]: ['box-breathing'] };
    const page = await open(browser, { storage: { 'ac-checkins': checkins, 'ac-history': history, 'ac-meditations': [meditation(1)] } }, errors);
    const low = [];
    const note = async where => { for (const x of await lowContrast(page)) low.push(`${where}: ${x}`); };
    await note('Home');
    await page.evaluate(() => document.querySelector('.screen').scrollTo(0, 99999));
    await note('Home, end');
    await tab(page, 'Toolbox');
    await note('Toolbox');
    await tab(page, 'Meditate');
    await note('Meditate');
    await tab(page, 'Check-In');
    await note('Check-In');
    await tab(page, 'Home');
    await page.getByRole('button', { name: 'View check-in history' }).click();
    await page.locator('.history-item').first().waitFor();
    await page.waitForTimeout(400); // the overlay fades in
    await note('History');
    await page.getByRole('button', { name: 'Go back' }).click();
    for (const ex of ['Make Room', '5-4-3-2-1 Grounding', 'Thought Labeling', 'Values Compass', 'One Small Step', 'Leaves on a Stream']) {
      await tab(page, 'Toolbox');
      await page.locator('.exercise-card', { hasText: ex }).first().click();
      await page.waitForTimeout(350);
      await note(ex);
      check(`${ex}: every field has a name of its own, not only its placeholder`, (await fieldsWithoutName(page)).length === 0, await fieldsWithoutName(page));
      await page.getByRole('button', { name: 'Close exercise' }).click();
    }
    check('words are readable everywhere checked (4.5:1, 3:1 for large)', low.length === 0, low.slice(0, 12));

    await tab(page, 'Toolbox');
    const tags = await page.evaluate(() => ['.exercise-card', '.filter-chip'].map(s => [s, [...document.querySelectorAll(s)].every(e => e.tagName === 'BUTTON'), Math.min(...[...document.querySelectorAll(s)].map(e => e.getBoundingClientRect().height))]));
    check('exercise cards are buttons, and filter chips 44px tall or more', tags.every(([, b, h]) => b && h >= 44), tags);
    await tab(page, 'Home');
    const home = await page.evaluate(() => ({ featured: document.querySelector('.featured-card').tagName, quick: [...document.querySelectorAll('.quick-exercises .exercise-card')].every(e => e.tagName === 'BUTTON') }));
    check('the featured practice and the quick practices are buttons', home.featured === 'BUTTON' && home.quick, home);
    await page.getByRole('button', { name: 'View check-in history' }).click();
    const back = await rect(page, '.exercise-overlay .back-btn');
    check('the back button has a 48px target', back.w >= 48 && back.h >= 48, back);
    await page.getByRole('button', { name: 'Go back' }).click();
    await tab(page, 'Toolbox');
    await page.locator('.exercise-card', { hasText: '5-4-3-2-1 Grounding' }).click();
    const tick = await rect(page, '.sense-check');
    check('the 5-4-3-2-1 ticks have a 48px target', tick.w >= 48 && tick.h >= 48, tick);
    await page.getByRole('button', { name: 'Close exercise' }).click();
    await page.locator('.exercise-card', { hasText: 'Values Compass' }).click();
    check('the Values Compass areas are buttons that say whether they are chosen', await page.getByRole('button', { name: 'Health', pressed: false }).count() === 1);
    await page.getByRole('button', { name: 'Close exercise' }).click();
    await page.close();
  }

  // ── Headings at the same level look the same
  {
    const page = await open(browser, { storage: { 'ac-checkins': [checkin(3600e3, 6)] } }, errors);
    const style = sel => page.evaluate(sel => { const s = getComputedStyle(document.querySelector(sel)); return [s.fontSize, s.fontWeight, s.fontFamily, s.textTransform, s.color].join(' | '); }, sel);
    const homeSection = await style('.home-section-title');
    await tab(page, 'Check-In');
    await page.waitForTimeout(READ_MS);
    await page.getByRole('button', { name: 'Continue' }).click();
    for (const t of ['Caught in anxious thoughts', 'Racing or looping thoughts', 'To get distance from my thoughts']) {
      await page.waitForTimeout(READ_MS);
      await page.getByText(t).click();
    }
    await page.getByText('Recommended for you').waitFor();
    check("Check-in results' section headings look like Home's", await style('.results-wrap .home-section-title') === homeSection, await style('.results-wrap .home-section-title'));
    const badges = await page.evaluate(() => [...document.querySelectorAll('.results-wrap .badge-cat')].map(b => getComputedStyle(b).color));
    await tab(page, 'Home');
    await page.getByRole('button', { name: 'View check-in history' }).click();
    const histBadges = await page.evaluate(() => [...document.querySelectorAll('.history-item .badge')].map(b => b.className));
    check('History shows the categories as category pills, as elsewhere', histBadges.length > 0 && histBadges.every(c => c.includes('badge-cat')) && badges.length > 0, histBadges);
    await page.close();
  }

  // ── No word split without a hyphen on Home, the Toolbox and Meditate at large text on narrow
  //    phones (320, 340 and 360 wide at 170-200%, in Android's fonts, and at 200% in the test
  //    browser's): Home's greeting at each of the four times of day (the time zone sets the clock:
  //    'decom-press.', 'pres-ence.', not 'decomp|ress.' or 'presence|.'), its featured practice and
  //    its quick cards, a practice done today with its tick on the Toolbox and Home ('✓' then
  //    'Physiological' whole, not '✓Physiologic|al'), and the titles of the person's own meditations
  //    ('Conver-sation', not 'Conversatio|n'), also while one is being deleted. A word wider than its
  //    line breaks only with a hyphen drawn at the end of the line, or after a dash; a word that fits on
  //    a line of its own is never hyphenated. At 100% a done card's tick is 6px before its title, as before.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const { breaks } = require('./word-breaks.cjs');
    // A time zone in which it is now the given hour.
    const zoneAt = hour => {
      let off = (hour - new Date().getUTCHours() + 24) % 24;
      if (off > 14) off -= 24;
      return off === 0 ? 'Etc/GMT' : off > 0 ? `Etc/GMT-${off}` : `Etc/GMT+${-off}`;
    };
    const TIMES = { morning: 8, afternoon: 14, evening: 19, night: 23 };
    const GREETING = { morning: 'Start with presence.', afternoon: 'How are you doing?', evening: 'Time to decompress.', night: 'Ease into rest.' };
    const runs = [];
    for (const w of [320, 340, 360]) {
      for (const text of [1.7, 1.8, 1.9, 2]) for (const tod of Object.keys(TIMES)) runs.push({ w, text, tod, android: true });
      for (const tod of Object.keys(TIMES)) runs.push({ w, text: 2, tod, android: false });
    }
    runs.push({ w: 360, text: 1, tod: 'afternoon', android: true, gap: true });
    const split = [], over = [], wrongTime = [];
    let words = 0, hyphenated = 0, gap = null;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: 640, text: r.text }, {
        tz: zoneAt(TIMES[r.tod]), seed: { demo: true, storage: { 'ac-settings': C.PHONE, 'ac-meditations': C.MEDITATIONS } },
      });
      if (r.android) await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${r.w}x640 ${Math.round(r.text * 100)}% ${r.tod}${r.android ? ' (Android fonts)' : ''}`;
      const judge = (screen, list) => {
        for (const b of list) {
          words++;
          if (b.shown.includes('-|')) hyphenated++;
          if (b.bare) split.push(`${where}, ${screen}: '${b.shown}' (.${b.cls.split(' ')[0]}, a line ${b.line}px)`);
          if (b.fits) over.push(`${where}, ${screen}: '${b.shown}' hyphenated, but it fits on a line (${b.line}px)`);
        }
      };
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.wait(200);
        const greeting = await page.locator('.home-greeting').textContent();
        if (greeting !== GREETING[r.tod]) wrongTime.push(`${where}: '${greeting}'`);
        if (r.gap) {
          // The afternoon's quick cards have the Physiological Sigh, done today (seed.demo).
          gap = await page.locator('.exercise-card', { hasText: 'Physiological' }).first().evaluate(card => {
            const tick = card.querySelector('.exercise-card-tick'), title = card.querySelector('.exercise-card-title');
            const range = document.createRange();
            range.selectNodeContents(title.lastChild);
            return tick ? Math.round((range.getClientRects()[0].left - tick.getBoundingClientRect().right) * 10) / 10 : null;
          });
        } else {
          judge('Home', await page.evaluate(breaks, '.home-greeting, .featured-title, .exercise-card-title'));
          if (r.w === 320 && r.text === 2 && r.android && r.tod === 'evening') await page.locator('.home-hero').screenshot({ path: `${OUT}/t13-greeting-evening-320-200.png` });
          if (r.w === 320 && r.text === 2 && r.android && r.tod === 'night') await page.locator('.featured-card').screenshot({ path: `${OUT}/t13-featured-night-320-200.png` });
        }
        if (r.tod === 'night' && !r.gap) {
          await s.tab('Toolbox');
          await s.wait(250);
          judge('Toolbox', await page.evaluate(breaks, '.exercise-card-title'));
          await s.tab('Meditate');
          await s.wait(250);
          judge('Meditate', await page.evaluate(breaks, '.saved-med .exercise-card-title'));
          if (r.w === 360 && r.text === 2 && r.android) await page.locator('.home-section', { hasText: 'Your meditations' }).first().screenshot({ path: `${OUT}/t13-saved-titles-360-200.png` });
          await s.tap(page.locator('.saved-med-remove').first(), 'Delete');
          await s.wait(250);
          judge('Meditate, deleting', await page.evaluate(breaks, '.saved-med .exercise-card-title'));
        }
      } catch (e) {
        split.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check('Home shows the greeting of the time of day the clock is set to (morning, afternoon, evening, night)', wrongTime.length === 0, wrongTime.slice(0, 4).join('; '));
    check("320-360 wide at 170-200% text: no word split without a hyphen in Home's greeting (all four), its featured practice and quick cards, a done practice's card on Home and the Toolbox, or the titles of the person's own meditations ('decomp|ress.', 'presence|.', '✓Physiologic|al', 'Conversatio|n')",
      split.length === 0 && hyphenated >= 40, [`${words} words broken, ${hyphenated} with a hyphen`, ...split.slice(0, 5)].join('; '));
    check('… and a word that fits on a line of its own is not hyphenated', over.length === 0, over.slice(0, 4).join('; '));
    check("at 100% text a done practice's tick is 6px before its title, as before", gap !== null && Math.abs(gap - 6) < 0.6, `${gap}px`);
  }

  // ── The titles of the person's own meditations with a possessive ("Calm Before Tomorrow's
  //    Presentation", 'Yesterday’s' with a curly apostrophe) break with a hyphen, not 'Tomorrow'|s', on
  //    the Meditate list at 320-393 wide and 150-200% text in Android's fonts (all of them shown), and
  //    so does the player's title over the words ('Disap-pointment', not 'Disappointmen|t'): at 320x640
  //    and 360x780 at 150-200%, with the words scrolled to the top, and at 412x915 at 200%. A word
  //    that fits on a line of its own is never hyphenated. Titles with a slash between two words
  //    ('Before/After', 'Mind/Body', 'Work/Life') break after the '/' where the pair is wider than the
  //    line ('Before/' over 'After', not 'Before/Afte' over 'r'), on the list at 320-360 wide and in
  //    the player at 320x640 at 200%; and where the pair fits on a line of its own (393-412 wide at
  //    170-200%) it is not broken at the '/', but goes to the next line whole.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const { breaks } = require('./word-breaks.cjs');
    const TITLES = ["Calm Before Tomorrow's Presentation", 'Letting Go of Yesterday’s Argument', "Hearing Somebody's Criticism",
      "When Everything's Too Much", "Grandmother's Kitchen", 'Making Peace With Disappointment', 'Meeting Embarrassment Gently',
      'Finding Work/Life Balance', 'Before/After Work Reset', 'Mind/Body Check-In', 'Before/After Presentation Nerves'];
    const MEDS = TITLES.map((title, i) => meditation(30 + i, { title, createdAt: new Date(Date.UTC(2026, 10, 25 - i)).toISOString() }));
    const PLAYED = [TITLES[0], TITLES[1], TITLES[5], TITLES[6], C.MEDITATIONS[1].title];
    const runs = [];
    for (const w of [320, 340, 360, 393]) for (const text of [1.5, 1.6, 1.7, 1.8, 1.9, 2]) runs.push({ w, h: 640, text, list: true });
    for (const [w, h] of [[320, 640], [360, 780]]) for (const text of [1.5, 1.6, 1.7, 1.8, 1.9, 2]) runs.push({ w, h, text, played: PLAYED });
    runs.push({ w: 412, h: 915, text: 2, played: [TITLES[5]] });
    // The slash titles in the player, and on the list where 'Work/Life' fits on a line of its own.
    runs.push({ w: 320, h: 640, text: 2, played: [TITLES[8], TITLES[10]] });
    for (const w of [393, 400, 412]) for (const text of [1.7, 1.8, 1.9, 2]) runs.push({ w, h: 640, text, list: true, whole: true });
    const split = [], over = [], missed = [], whole = [];
    let words = 0, hyphenated = 0, possessive = 0, inPlayer = 0, slashed = 0, slashedInPlayer = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, { seed: { storage: { 'ac-settings': C.PHONE, 'ac-meditations': [...MEDS, ...C.MEDITATIONS] } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${r.w}x${r.h} ${Math.round(r.text * 100)}% (Android fonts)`;
      const judge = (screen, list) => {
        for (const b of list) {
          words++;
          if (b.shown.includes('-|')) hyphenated++;
          if (/['’]s/.test(b.shown) && b.shown.includes('-|')) possessive++;
          if (screen !== 'Meditate') inPlayer++;
          if (b.slash) { slashed++; if (screen !== 'Meditate') slashedInPlayer++; }
          if (b.bare) split.push(`${where}, ${screen}: '${b.shown}' (a line ${b.line}px)`);
          if (b.fits) over.push(`${where}, ${screen}: '${b.shown}' ${b.slash ? 'broken after its /' : 'hyphenated'}, but it fits on a line (${b.line}px)`);
          if (r.whole && /\/\|/.test(b.shown)) whole.push(`${where}, ${screen}: '${b.shown}' (a line ${b.line}px)`);
        }
      };
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tab('Meditate');
        await s.tap(page.getByRole('button', { name: /^Show all/ }), 'Show all');
        // (A meditation's play button, scrolled to where 'Show all' was, takes no tap just after it.)
        await s.wait(500);
        if (r.list) {
          const shown = await page.locator('.saved-med .exercise-card-title').count();
          if (shown < MEDS.length + C.MEDITATIONS.length) missed.push(`${where}: ${shown} titles on the list`);
          judge('Meditate', await page.evaluate(breaks, '.saved-med .exercise-card-title'));
          if (r.w === 320 && r.text === 1.8) await page.locator('.saved-med').first().screenshot({ path: `${OUT}/t15-possessive-320-180.png` });
          if (r.w === 320 && r.text === 2) await page.locator('.saved-med', { hasText: 'Mind/' }).screenshot({ path: `${OUT}/t15-slash-320-200.png` });
        }
        for (const t of r.played || []) {
          // The row by its title as written (the title shown may have soft hyphens and breaks after a '/' in it).
          const i = await page.locator('.saved-med-main').evaluateAll((rows, t) => rows.findIndex(e => e.textContent.replace(/[\u00AD\u200B]/g, '').includes(t)), t);
          await s.tap(page.locator('.saved-med-main').nth(i), t);
          await page.locator('.player-title').waitFor();
          await s.wait(300);
          await page.evaluate(() => { document.querySelector('.player-body').scrollTop = 0; });
          await s.wait(100);
          judge(`the player's title ('${t}')`, await page.evaluate(breaks, '.player-title'));
          if (r.w === 412 && t === TITLES[5]) await page.screenshot({ path: `${OUT}/t15-player-title-412-200.png` });
          await s.tap(page.getByRole('button', { name: 'Close meditation' }), 'Close meditation');
          await s.wait(300);
        }
      } catch (e) {
        split.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("the person's own meditation titles with 's (\"Tomorrow's\", 'Yesterday’s') or a slash ('Before/After', 'Mind/Body', 'Work/Life'), on the Meditate list at 320-412 wide and 150-200% text and in the player's title at 320x640, 360x780 (150-200%) and 412x915 (200%), in Android's fonts: no word split without a hyphen ('Tomorrow'|s', 'Disappointmen|t', 'Before/Afte|r', 'Mind/Bod|y'); a pair with a slash wider than its line breaks after the '/'",
      split.length === 0 && missed.length === 0 && possessive >= 20 && inPlayer >= 20 && slashed >= 20 && slashedInPlayer >= 1,
      [`${words} words broken, ${hyphenated} with a hyphen, ${possessive} with 's, ${slashed} after a '/' (${slashedInPlayer} in the player), ${inPlayer} in the player`, ...missed.slice(0, 2), ...split.slice(0, 5)].join('; '));
    check('… and a word that fits on a line of its own is not hyphenated or broken after its / there', over.length === 0, over.slice(0, 4).join('; '));
    check("… and at 393-412 wide (170-200%), where 'Work/Life' fits on a line of its own, it is not broken at the '/'", whole.length === 0, whole.slice(0, 4).join('; '));
  }

  // ── Meditate's 'Anything to include or leave out?' (with an API key saved) wraps and grows, as the
  //    exercises' short answers do: one line tall at normal text size as the text field it was, its
  //    example whole, a long note whole on as many lines as it takes, nothing out of sight sideways,
  //    at 320, 360 and 412 wide and 100%, 130% and 200% text, in Android's fonts and the test
  //    browser's, and where the browser cannot size a field to its words (sized by script). The first
  //    letter typed into it (with keys, as a person types), and taking it out again, change neither its
  //    height nor where what is under it is (at 170% and 200% on 320 and 360 wide phones its example
  //    takes two lines, and the letter one). The note is kept as written when the app is opened again;
  //    Enter puts the keyboard away and a pasted line break becomes a space.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const NOTE = 'no counting breaths; mention the sea and the sound of rain on a window, and no bells at the end';
    const runs = [];
    for (const [w, h] of [[320, 640], [360, 640], [412, 915]]) for (const text of [1, 1.3, 2]) for (const android of [true, false]) runs.push({ w, h, text, android });
    for (const w of [320, 360]) for (const android of [true, false]) runs.push({ w, h: 640, text: 1.7, android });
    runs.push({ w: 360, h: 640, text: 2, android: true, script: true }, { w: 320, h: 640, text: 1, android: false, script: true }, { w: 320, h: 640, text: 1.7, android: true, script: true });
    const wrong = [];
    let grown = 0, typed = 0, twoLines = 0;
    // The field's height and top, and the top of the next thing under it.
    const place = page => page.locator('#med-notes').evaluate(e => {
      let below = e.nextElementSibling;
      while (below && !below.getClientRects().length) below = below.nextElementSibling;
      const round = x => Math.round(x * 100) / 100;
      return { h: round(e.getBoundingClientRect().height), top: round(e.getBoundingClientRect().top), below: round(below.getBoundingClientRect().top) };
    });
    const field = page => page.locator('#med-notes').evaluate(e => {
      const r = e.getBoundingClientRect();
      const probe = document.createElement('input');
      probe.className = e.className.replace('answer-field', '');
      probe.style.cssText = 'position: absolute; visibility: hidden; left: 0; top: 0';
      e.parentElement.appendChild(probe);
      const one = probe.getBoundingClientRect().height;
      probe.remove();
      let sideways = e.scrollWidth > e.clientWidth + 1 || e.scrollLeft > 0, cut = e.scrollHeight > e.clientHeight + 1;
      if (!e.value) {
        // Its placeholder, as what is written in a copy of it the same size (a field's own scroll size
        // can leave its placeholder out).
        const copy = e.cloneNode();
        copy.value = e.placeholder;
        copy.style.cssText = `position: absolute; visibility: hidden; left: 0; top: 0; width: ${e.offsetWidth}px; height: ${e.offsetHeight}px; field-sizing: fixed`;
        e.parentElement.appendChild(copy);
        sideways = sideways || copy.scrollWidth > copy.clientWidth + 1;
        cut = cut || copy.scrollHeight > copy.clientHeight + 1;
        copy.remove();
      }
      return { tag: e.tagName, h: Math.round(r.height * 10) / 10, one: Math.round(one * 10) / 10, sideways, cut, right: Math.round(r.right), vw: innerWidth, value: e.value, hint: e.enterKeyHint };
    });
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, anthropicKey: 'sk-ant-api03-layout-test' } } } });
      if (r.android) await c.page.addInitScript(AF.init, AF.css);
      if (r.script) {
        await c.page.addInitScript(() => {
          const supports = CSS.supports.bind(CSS);
          CSS.supports = (...a) => (/field-sizing/.test(a.join(' ')) ? false : supports(...a));
          const add = () => { const st = document.createElement('style'); st.textContent = '.answer-field { field-sizing: fixed !important; }'; document.head.appendChild(st); };
          if (document.head) add(); else document.addEventListener('DOMContentLoaded', add);
        });
      }
      const s = C.sceneApi(c), page = c.page;
      const where = `${r.w}x${r.h} ${Math.round(r.text * 100)}%${r.android ? ' (Android fonts)' : ''}${r.script ? ' (sized by script)' : ''}`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tab('Meditate');
        await s.wait(150);
        const empty = await field(page);
        if (empty.tag !== 'TEXTAREA' || empty.hint !== 'done') wrong.push(`${where}: a ${empty.tag} (Enter key '${empty.hint}'), not a field that wraps`);
        if (empty.sideways || empty.cut) wrong.push(`${where}: its example is cut (${empty.sideways ? 'sideways' : 'below'})`);
        if (r.text === 1 && Math.abs(empty.h - empty.one) > 1) wrong.push(`${where}: empty, ${empty.h}px tall, not one line as a text field (${empty.one}px)`);
        // The first letter, and taking it out again.
        if (empty.h > empty.one + 4) twoLines++;
        await page.locator('#med-notes').evaluate(e => e.scrollIntoView({ block: 'center' }));
        await s.wait(80);
        const before = await place(page);
        await page.locator('#med-notes').focus();
        await page.keyboard.type('n');
        await s.wait(120);
        const letter = await place(page);
        await page.keyboard.press('Backspace');
        await s.wait(120);
        const cleared = await place(page);
        typed++;
        for (const [what, now] of [['the first letter', letter], ['taking it out again', cleared]]) {
          if (Math.abs(now.h - before.h) > 0.5 || Math.abs((now.below - now.top) - (before.below - before.top)) > 0.5) wrong.push(`${where}: ${what} made it ${before.h} -> ${now.h}px tall, what is under it moved ${Math.round((now.below - now.top - before.below + before.top) * 100) / 100}px`);
        }
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await page.locator('#med-notes').fill(NOTE);
        await s.wait(100);
        const full = await field(page);
        if (full.sideways || full.cut) wrong.push(`${where}: the note is cut (${full.sideways ? 'sideways' : 'below'}, ${full.h}px tall)`);
        if (full.right > full.vw) wrong.push(`${where}: runs off the screen (${full.right} > ${full.vw})`);
        if (full.h > empty.h + 1) grown++;
        else wrong.push(`${where}: a long note does not wrap onto more lines (${full.h}px, empty ${empty.h}px)`);
        if (r.w === 360 && r.text === 2 && r.android && !r.script) await page.locator('#med-notes').screenshot({ path: `${OUT}/t16-med-notes-360-200.png` });
        await s.wait(400); // the settings are saved
        await page.reload();
        await page.waitForSelector('.app');
        await s.tab('Meditate');
        await s.wait(150);
        const again = await field(page);
        if (again.value !== NOTE || again.cut || again.sideways || Math.abs(again.h - full.h) > 1) wrong.push(`${where}: opened again, '${again.value}', ${again.h}px tall (was ${full.h}px)`);
        if (r.w === 360 && r.text === 1 && r.android && !r.script) {
          const f = page.locator('#med-notes');
          await f.fill('no bells\nat the end');
          if (await f.inputValue() !== 'no bells at the end') wrong.push(`${where}: a pasted line break kept: ${JSON.stringify(await f.inputValue())}`);
          await f.focus();
          await page.keyboard.press('End');
          await page.keyboard.press('Enter');
          await s.wait(100);
          const after = await page.evaluate(() => ({ focused: document.activeElement && document.activeElement.id, value: document.getElementById('med-notes').value }));
          if (after.value !== 'no bells at the end' || after.focused === 'med-notes') wrong.push(`${where}: Enter: ${JSON.stringify(after)}`);
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("Meditate's 'Anything to include or leave out?' at 100-200% text on 320-412 wide phones (Android's fonts and the test browser's, and sized by script): one line tall at normal size, its example whole, the first letter typed (and taking it out again) changing neither its height nor what is under it, a long note whole on as many lines as it takes and nothing out of sight sideways, kept as written; Enter adds no line",
      wrong.length === 0 && grown === runs.length && typed === runs.length && twoLines >= 4, [`${runs.length} phones, ${grown} grew, ${typed} typed in, the example on two lines on ${twoLines}`, ...wrong.slice(0, 6)].join('; '));
  }

  // ── The Toolbox's count says how many practices the filter shows: '3 of 14 practices' with a
  //    filter on, '14 ACT-based practices' for All, as it is seen (not the unseen copy of the All
  //    text that keeps the line's height) and as it is read out (aria-live, the same words).
  {
    const page = await open(browser, {}, errors);
    await tab(page, 'Toolbox');
    const wrong = [];
    const all = await page.locator('.toolbox-list .exercise-card').count();
    const sub = async () => {
      const seen = (await page.locator('.toolbox-sub').innerText()).trim();
      const said = (await page.locator('.toolbox-sub [aria-live]').textContent()).trim();
      return seen === said ? seen : `seen '${seen}', read out '${said}'`;
    };
    if (await sub() !== `${all} ACT-based practices`) wrong.push(`All: '${await sub()}' over ${all}`);
    const chips = page.locator('.filter-chip');
    for (let i = 1; i < await chips.count(); i++) {
      await chips.nth(i).click();
      const n = await page.locator('.toolbox-list .exercise-card').count();
      const said = await sub();
      if (said !== `${n} of ${all} practices`) wrong.push(`${(await chips.nth(i).textContent()).trim()}: '${said}' over ${n} card${n === 1 ? '' : 's'}`);
    }
    await chips.first().click();
    if (await sub() !== `${all} ACT-based practices`) wrong.push(`All again: '${await sub()}'`);
    const live = await page.locator('.toolbox-sub [aria-live]').getAttribute('aria-live');
    const unseen = await page.locator('.toolbox-sub [aria-hidden="true"]').evaluateAll(els => els.every(e => getComputedStyle(e).visibility === 'hidden'));
    check("the Toolbox's count follows the filter: '3 of 14 practices' with one on, '14 ACT-based practices' for All, and is read out when it changes", wrong.length === 0 && all === 14 && live === 'polite' && unseen, wrong.join('; ') || `${all} cards, aria-live ${live}, copy hidden ${unseen}`);
    await page.close();
  }

  // ── The Toolbox's chips and list stay put when a filter is tapped: at large text on a narrow phone
  //    '14 ACT-based practices' takes two lines where '3 of 14 practices' takes one, and the line
  //    keeps the taller height, so the chip row's top and the first card's top do not move as each
  //    category is tapped and then All (real touchscreen taps), and a quick second tap 300ms after
  //    'Breathe', where All is, takes All, not the card that would have moved under it. 320, 340 and
  //    360 wide at 170-200% text in Android's fonts, and at 175% and 200% in the test browser's.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const runs = [];
    for (const w of [320, 340, 360]) {
      for (const text of [1.7, 1.75, 1.8, 1.9, 2]) runs.push({ w, text, android: true });
      for (const text of [1.75, 2]) runs.push({ w, text, android: false });
    }
    const moved = [];
    let taps = 0, twoLines = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: 640, text: r.text }, {});
      if (r.android) await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${r.w}x640 ${Math.round(r.text * 100)}%${r.android ? ' (Android fonts)' : ''}`;
      const at = () => page.evaluate(() => {
        const top = sel => Math.round(document.querySelector(sel).getBoundingClientRect().top * 10) / 10;
        const sub = document.querySelector('.toolbox-sub [aria-live]') || document.querySelector('.toolbox-sub');
        return { chips: top('.filter-scroll'), card: top('.toolbox-list .exercise-card'), said: sub.textContent, lines: Math.round(sub.getBoundingClientRect().height / parseFloat(getComputedStyle(sub).lineHeight)) };
      });
      const tapOn = async loc => { const b = await loc.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); return b; };
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tab('Toolbox');
        await s.wait(200);
        const start = await at();
        if (start.lines >= 2) twoLines++;
        const chips = page.locator('.filter-chip');
        const n = await chips.count();
        for (let i = 1; i <= n; i++) {
          const chip = chips.nth(i % n); // each category, then All
          await chip.scrollIntoViewIfNeeded();
          await tapOn(chip);
          await s.wait(150);
          taps++;
          const now = await at();
          if (Math.abs(now.chips - start.chips) > 0.5 || Math.abs(now.card - start.card) > 0.5) {
            moved.push(`${where}: after '${(await chip.textContent()).trim()}' ('${now.said}') the chips moved ${Math.round((now.chips - start.chips) * 10) / 10}px, the first card ${Math.round((now.card - start.card) * 10) / 10}px`);
          }
        }
        // A quick second tap where All was, just after 'Breathe'.
        await page.locator('.filter-scroll').evaluate(e => { e.scrollLeft = 0; });
        const allBox = await chips.first().boundingBox();
        await tapOn(chips.nth(1));
        await s.wait(300);
        await page.touchscreen.tap(allBox.x + allBox.width / 2, allBox.y + allBox.height / 2);
        await s.wait(400);
        const opened = await page.locator('.exercise-overlay').count();
        const back = await at();
        if (opened || back.said !== '14 ACT-based practices') moved.push(`${where}: a second tap where All was ${opened ? 'opened a practice' : `left '${back.said}'`}`);
        if (r.w === 320 && r.text === 2 && r.android) await page.screenshot({ path: `${OUT}/t14-toolbox-filter-320-200.png` });
      } catch (e) {
        moved.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("the Toolbox at 170-200% text on 320-360 wide phones (Android's fonts and the test browser's): tapping each category and then All moves neither the chips nor the first card, and a quick second tap where All was takes All",
      moved.length === 0 && taps >= runs.length * 8 && twoLines >= 8, [`${runs.length} phones, ${taps} taps, the All text on two lines on ${twoLines}`, ...moved.slice(0, 5)].join('; '));
  }

  check('no page errors', errors.length === 0, errors.join('; '));
  console.log(results.join('\n'));
  await browser.close();
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log('FAILED', e.message.split('\n')[0]); process.exit(1); });
