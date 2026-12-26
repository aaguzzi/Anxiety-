const { chromium } = require('playwright');
// The meditation player's layout on small screens and with the phone's text size at 200%: the words
// never cover a control, the controls stay on screen and in one place from line to line (a tap where
// Pause just was is still Pause), a line too long for the screen shows that it goes on and moves up as
// it is spoken, the "picking up where you left off" offer is in view, every background sound is in
// view, the SOS button keeps clear of 'Voice & sounds', the finish and voice-error screens scroll,
// after a slow voice's long 'Preparing the voice…' the first line opens with the title in view again,
// the top bar stays one line at large text ('Voice & sounds' as its icon where its name does not fit),
// and the title (and 'Read by…', and the orb) is never cut through by the top of the words' area: as
// a meditation opens, from line to line and after 'Play again', each is whole or out of view (on
// taller phones at 130-200% too); where only the background sounds are below the words' area, a soft
// fade over the row it cuts, with a down arrow in the right-hand margin; the finish and voice-error
// screens at 200% say they go on below, and hold Finish and Play again at the bottom once their words
// have ended; and once the listener has scrolled down to the background sounds, they stay where they
// are on the screen from line to line, also when only nudged there and the next line is shorter.
// Screenshots go to the folder given as the first argument, or to the system's temp folder.
const OUT = process.argv[2] || require('os').tmpdir();
const URL = process.env.APP_URL || 'http://localhost:4173/';
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);

// 25 words, the longest line the meditation prompt allows.
const LONG = 'When the rehearsing starts again, notice it kindly, let the words go quiet, and come back to the weight of your body resting here tonight.';
const MED = {
  id: '1790000000001', title: 'A Gentle Practice for the Night Before a Difficult Conversation', prompt: 'x', minutes: 2,
  createdAt: '2026-11-19T21:40:00.000Z',
  segments: [{ text: LONG, pause: 3 }, { text: 'Let yourself settle.', pause: 3 }, { text: LONG.replace('tonight', 'now'), pause: 3 }],
};

// Android's text size: every font size and fixed line height multiplied, once, on what is on screen.
const zoom = (page, k) => page.evaluate(k => {
  const els = [...document.querySelectorAll('body, body *')].filter(e => !(e instanceof SVGElement));
  const natural = els.map(e => { const s = getComputedStyle(e); return [parseFloat(s.fontSize), s.lineHeight]; });
  els.forEach((e, i) => {
    const [fs, lh] = natural[i];
    e.style.fontSize = `${fs * k}px`;
    if (/px$/.test(lh)) e.style.lineHeight = `${parseFloat(lh) * k}px`;
  });
}, k);

// What the player looks like now.
const inspect = page => page.evaluate(() => {
  const q = s => document.querySelector(s);
  const box = el => el.getBoundingClientRect();
  const reached = el => {
    const r = box(el);
    const h = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return !!h && (h === el || el.contains(h));
  };
  const controls = { seek: '.player-seek', startOver: '.player-restart', previous: '[aria-label="Previous line"]', pause: '.player-btn-main', next: '[aria-label="Next line"]' };
  const missed = Object.entries(controls).filter(([, s]) => { const el = q(s); const r = box(el); return r.top < 0 || r.bottom > innerHeight || !reached(el); }).map(([n]) => n);
  const words = q('.player-caption span');
  const body = box(q('.player-body'));
  return {
    missed,
    seekHeight: Math.round(box(q('.player-seek')).height),
    wordsBottom: Math.round(words.getBoundingClientRect().top + words.offsetHeight), wordsTop: Math.round(box(words).top),
    seekTop: Math.round(box(q('.player-seek')).top), transportTop: Math.round(box(q('.player-transport')).top), bodyTop: Math.round(body.top),
    voiceToSOS: Math.round(box(q('.sos-fab')).left - box(q('.player-voice-btn')).right),
    chipsOutside: [...document.querySelectorAll('.player-sounds .chip')].filter(c => { const r = box(c); return r.left < 0 || r.right > innerWidth; }).map(c => c.textContent),
    chips: document.querySelectorAll('.player-sounds .chip').length,
    wider: document.documentElement.scrollWidth > innerWidth,
  };
});

async function open(browser, w, h, o = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
  page.on('pageerror', e => o.errors.push(e.message));
  await page.addInitScript(({ med, fails, positions }) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.clear();
      localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true, sounds: { white: { on: true, volume: 0.5 } } }));
      localStorage.setItem('ac-meditations', JSON.stringify([med]));
      if (positions) localStorage.setItem('ac-med-positions', JSON.stringify(positions));
      sessionStorage.setItem('seeded', '1');
    }
    // Each line is spoken until the test moves on; or the phone's voice fails.
    window.speechSynthesis.speak = u => {
      if (fails) setTimeout(() => u.onerror && u.onerror(Object.assign(new Event('error'), { error: 'synthesis-failed' })), 50);
    };
    window.speechSynthesis.cancel = () => {};
    // The clock, moved on when asked (how far into a line the voice is).
    const now = Date.now;
    window.__later = 0;
    Date.now = () => now() + window.__later;
  }, { med: MED, fails: !!o.fails, positions: o.positions && Object.fromEntries(Object.entries(o.positions).map(([id, index]) => [id, { index, at: Date.now() }])) });
  await page.goto(URL);
  await page.getByRole('button', { name: 'Meditate', exact: true }).click();
  await page.locator('.saved-med-main', { hasText: o.title || 'A Gentle Practice' }).click();
  return page;
}

// Where Pause is, what a tap where it was a moment ago now reaches, and where the line is against
// the words' area (its start and end in view or not), with the cue that it goes on.
const lineAndPause = (page, wasAt) => page.evaluate(wasAt => {
  const q = s => document.querySelector(s);
  const pause = q('.player-btn-main').getBoundingClientRect();
  const body = q('.player-body'), v = body.getBoundingClientRect(), text = q('.player-caption span');
  const top = v.top + text.offsetTop - body.scrollTop;
  let reached = null;
  if (wasAt) {
    const hit = document.elementFromPoint(wasAt[0], wasAt[1]);
    const b = hit && hit.closest('button, input');
    reached = b ? (b.getAttribute('aria-label') || b.textContent.trim() || b.className) : (hit ? hit.className || hit.tagName : null);
  }
  return {
    at: [Math.round((pause.left + pause.right) / 2), Math.round((pause.top + pause.bottom) / 2)], reached,
    startInView: top >= v.top - 1, endInView: top + text.offsetHeight <= v.bottom + 1,
    goesOn: q('.player-transport').classList.contains('line'), line: text.textContent.slice(0, 30),
  };
}, wasAt);

(async () => {
  const browser = await chromium.launch();
  const errors = [];

  // ── 320 wide (a large display size), normal text, the longest line
  let page = await open(browser, 320, 640, { errors });
  await page.locator('.player-caption span:not(.player-status)').waitFor({ timeout: 5000 });
  await page.waitForTimeout(900);
  let m = await inspect(page);
  await page.screenshot({ path: `${OUT}/p01-player-320.png` });
  check('320 wide: every control is on screen and takes its own taps', m.missed.length === 0, JSON.stringify(m.missed));
  check('320 wide: the line ends above the seek bar', m.wordsBottom <= m.seekTop, `${m.wordsBottom} vs ${m.seekTop}`);
  check('the seek bar keeps a 44px touch area', m.seekHeight >= 44, String(m.seekHeight));
  check('every background sound is in view, the one playing included', m.chips === 9 && m.chipsOutside.length === 0 && !m.wider, JSON.stringify(m.chipsOutside));
  await page.close();

  // ── 360x640 with text at 200%
  page = await open(browser, 360, 640, { errors });
  await page.locator('.player-caption span:not(.player-status)').waitFor({ timeout: 5000 });
  await page.waitForTimeout(900);
  await zoom(page, 2);
  await page.waitForTimeout(100);
  m = await inspect(page);
  check('200%: Pause and the other controls stay on screen and take their own taps', m.missed.length === 0, JSON.stringify(m.missed));
  check('200%: the SOS button keeps clear of Voice & sounds', m.voiceToSOS >= 8, String(m.voiceToSOS));
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  check('200%: a tap on Pause pauses', await page.getByRole('button', { name: 'Resume', exact: true }).isVisible());
  await page.getByRole('button', { name: 'Next line' }).click();
  await page.getByRole('button', { name: 'Next line' }).click();
  await page.waitForTimeout(900);
  m = await inspect(page);
  await page.screenshot({ path: `${OUT}/p02-player-200.png` });
  check('200%: a new line is scrolled into view above the controls', m.wordsTop >= m.bodyTop - 1 && m.wordsTop < m.transportTop - 60, JSON.stringify(m));
  check('200%: still nothing covered', m.missed.length === 0, JSON.stringify(m.missed));
  await page.getByRole('button', { name: 'Next line' }).click();
  await page.getByText('Welcome back.').waitFor({ timeout: 3000 });
  await zoom(page, 2);
  const finish = page.getByRole('button', { name: 'Finish', exact: true });
  await finish.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/p03-finish-200.png` });
  check('200%: the finish screen scrolls to Finish and Play again', await finish.isVisible() && await finish.evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.bottom <= innerHeight && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === el;
  }));
  check('200%: the finish screen has its close button', await page.getByRole('button', { name: 'Close meditation' }).isVisible());
  await page.close();

  // ── the voice fails, 360x640 with text at 200%
  page = await open(browser, 360, 640, { errors, fails: true });
  await page.getByText("The voice couldn't start").waitFor({ timeout: 5000 });
  await zoom(page, 2);
  const choose = page.getByRole('button', { name: 'Choose another voice' });
  await choose.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/p04-voice-error-200.png` });
  check('200%: the voice-error screen scrolls to Choose another voice', await choose.evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.bottom <= innerHeight && r.right <= innerWidth && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === el;
  }));
  check('200%: the voice-error screen has its close button', await page.getByRole('button', { name: 'Close meditation' }).isVisible());
  await page.close();

  // ── Pause in one place for the whole meditation, at large text and at the normal size: a tap where
  //    it was on the line before is still Pause, never 'Start over', the seek bar or a sound
  for (const [w, h, k] of [[360, 640, 2], [320, 640, 2], [360, 640, 1.3], [360, 640, 1]]) {
    page = await open(browser, w, h, { errors, title: 'Panic, Right Now' });
    await page.locator('.player-caption span:not(.player-status)').waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
    await zoom(page, k);
    await page.waitForTimeout(200);
    const spots = new Set(), missed = [];
    let was = null;
    for (let i = 0; i < 17; i++) {
      const p = await lineAndPause(page, was);
      spots.add(p.at.join(','));
      if (was && p.reached !== 'Pause') missed.push(`line ${i}: ${p.reached}`);
      if (!p.startInView) missed.push(`line ${i} opens with its start out of view`);
      was = p.at;
      if (w === 320 && k === 2 && i === 4) await page.screenshot({ path: `${OUT}/p05-player-320-200-long-line.png` });
      await page.getByRole('button', { name: 'Next line' }).click();
      await page.waitForTimeout(120);
      if (await page.getByText('Welcome back.').count()) break;
    }
    check(`${w}x${h}, ${k * 100}% text: Pause stays in one place from line to line, where the last tap found it`, spots.size === 1 && missed.length === 0, `${[...spots].join(' ')} ${missed.join('; ')}`);
    await page.close();
  }

  // ── A line too long for the words' area: it opens at its start, says it goes on, and moves up as
  //    it is spoken until its end is in view. Scrolled back by the listener, the next line still
  //    opens at its start.
  for (const [w, h] of [[360, 640], [320, 640]]) {
    page = await open(browser, w, h, { errors });
    await page.locator('.player-caption span:not(.player-status)').waitFor({ timeout: 5000 });
    await zoom(page, 2);
    await page.waitForTimeout(300);
    const first = await lineAndPause(page);
    check(`${w}x${h}, 200%: a line taller than the words' area opens at its start, with the cue that it goes on`, first.startInView && !first.endInView && first.goesOn, JSON.stringify(first));
    if (w === 320) await page.screenshot({ path: `${OUT}/p06-long-line-goes-on-320-200.png` });
    await page.evaluate(() => { window.__later += 60000; }); // the voice has said it all
    await page.waitForTimeout(1200);
    const said = await lineAndPause(page);
    check(`${w}x${h}, 200%: as it is spoken it moves up until its end is in view, and the cue goes`, said.endInView && !said.goesOn, JSON.stringify(said));
    const body = await page.locator('.player-body').boundingBox();
    await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Next line' }).click();
    await page.getByRole('button', { name: 'Next line' }).click();
    await page.waitForTimeout(300);
    const next = await lineAndPause(page);
    check(`${w}x${h}, 200%: after the listener scrolls back, the next long line still opens at its start`, next.startInView && /When the rehearsing/.test(next.line), JSON.stringify(next));
    await page.close();
  }

  // ── Picking up where they left off: the note and 'Start from the beginning' are in view above the
  //    line, never under the controls
  for (const [w, h, k] of [[360, 640, 2], [320, 640, 2], [360, 640, 1]]) {
    page = await open(browser, w, h, { errors, title: 'Panic, Right Now', positions: { 'starter-panic': 8 } });
    await page.locator('.player-resumed').waitFor({ timeout: 5000 });
    await page.locator('.player-caption span:not(.player-status)').waitFor({ timeout: 5000 });
    await zoom(page, k);
    await page.waitForTimeout(300);
    const offer = await page.locator('.player-resumed button').evaluate(el => {
      const r = el.getBoundingClientRect(), v = document.querySelector('.player-body').getBoundingClientRect();
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), area: [Math.round(v.top), Math.round(v.bottom)], own: hit === el };
    });
    if (w === 320) await page.screenshot({ path: `${OUT}/p07-resumed-320-200.png` });
    check(`${w}x${h}, ${k * 100}% text: 'Start from the beginning' is in view above the controls and takes its own tap`, offer.own && offer.top >= offer.area[0] && offer.bottom <= offer.area[1], JSON.stringify(offer));
    await page.close();
  }

  // ── A natural voice that is slow to prepare shows the long 'Preparing the voice… This one takes up
  //    to a minute…', which at 320 wide and 130% text needs the words scrolled. The first spoken line
  //    is then placed so the title shows again (it fits with the line there), rather than left half
  //    scrolled away for the whole meditation; from line to line after that, the words only move as
  //    much as a new line needs. With the layout capture's text size and the stand-in phone.
  {
    const C = require('../layout/capture.cjs');
    for (const [w, k] of [[320, 1.3], [360, 1.3], [320, 1]]) {
      const c = await C.openScene(browser, { id: 'p', w, h: 640, text: k }, {});
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x640, ${k * 100}% text`;
      const state = () => page.evaluate(() => {
        const body = document.querySelector('.player-body'), v = body.getBoundingClientRect();
        const title = document.querySelector('.player-title').getBoundingClientRect();
        const line = document.querySelector('.player-caption > span').getBoundingClientRect();
        return {
          scrollTop: Math.round(body.scrollTop), titleShown: title.top >= v.top - 1, lineShown: line.top >= v.top - 1 && line.bottom <= v.bottom + 1,
          // the title and the line fit in the words' area together
          fitsTogether: line.bottom - title.top <= v.height + 1, status: document.querySelector('.player-caption').textContent.slice(0, 40),
        };
      });
      try {
        await s.load();
        await s.tab('Meditate');
        await s.phone(() => { window.__phone.config.lineMs = 1e8; });
        await s.hold('NeuralVoice.startSession');
        await s.tap(page.locator('.saved-med-main', { hasText: 'Three-Minute Breathing Space' }), 'Three-Minute Breathing Space');
        await s.text('This one takes up to a minute');
        await page.waitForTimeout(300);
        const preparing = await state();
        if (w === 320 && k === 1.3) await page.screenshot({ path: `${OUT}/p08-preparing-320-130.png` });
        await s.release('NeuralVoice.startSession');
        await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
        await page.waitForTimeout(400);
        const first = await state();
        if (w === 320 && k === 1.3) await page.screenshot({ path: `${OUT}/p09-first-line-320-130.png` });
        if (w === 320 && k === 1.3) check(`${where}: the long 'Preparing the voice…' needs the words scrolled (what this checks)`, preparing.scrollTop > 0, JSON.stringify(preparing));
        check(`${where}: after 'Preparing the voice…', the first line and the meditation's title are both in view`,
          first.lineShown && (first.titleShown || !first.fitsTogether) && !/Preparing/.test(first.status), JSON.stringify({ preparing, first }));
        // An ordinary change of line, with the words scrolled a little (as a longer line before it would
        // leave them): they stay, rather than jumping back to the top each time.
        await page.locator('.player-body').evaluate(b => { b.scrollTop = Math.min(24, b.scrollHeight - b.clientHeight); });
        await page.waitForTimeout(150);
        const scrolled = await state();
        await s.tap(s.btn('Next line'));
        await page.waitForTimeout(400);
        const next = await state();
        check(`${where}: from one line to the next, the words stay where they were when the new line fits there`,
          next.lineShown && Math.abs(next.scrollTop - scrolled.scrollTop) <= 1, JSON.stringify({ scrolled, next }));
      } catch (e) {
        check(`${where}: the slow voice's first line`, false, String(e.message).split('\n')[0]);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
  }

  // ── The top bar is one line at any text size: 'Voice & sounds' with its name where it fits between
  //    the close button and the SOS pill, and its icon alone (still named 'Voice & sounds', 44px, its
  //    own tap) where it does not, rather than wrapping and taking the words' room. With the layout
  //    capture's text size.
  {
    const C = require('../layout/capture.cjs');
    const wrong = [];
    for (const [w, k, named] of [[360, 1, true], [320, 1, true], [412, 1.3, true], [360, 1.3, true], [320, 1.3, false], [412, 2, false], [360, 2, false], [320, 2, false]]) {
      const c = await C.openScene(browser, { id: 'p', w, h: 640, text: k }, {});
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x640, ${k * 100}% text`;
      try {
        await s.load();
        await s.tab('Meditate');
        await s.phone(() => { window.__phone.config.lineMs = 1e8; });
        await s.tap(page.locator('.saved-med-main', { hasText: 'Panic, Right Now' }), 'Panic, Right Now');
        await page.locator('.player-voice-btn').waitFor();
        await page.waitForTimeout(300);
        const m = await page.evaluate(() => {
          const bar = document.querySelector('.player-overlay .exercise-top-bar').getBoundingClientRect();
          const b = document.querySelector('.player-voice-btn'), r = b.getBoundingClientRect();
          const close = document.querySelector('.player-overlay .back-btn').getBoundingClientRect();
          const sos = document.querySelector('.sos-fab').getBoundingClientRect();
          const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
          const label = b.querySelector('span');
          return { bar: Math.round(bar.height), named: getComputedStyle(label).display !== 'none', w: Math.round(r.width), h: Math.round(r.height),
            own: !!hit && b.contains(hit), toSOS: Math.round(sos.left - r.right), oneRow: r.top >= close.top - 6 && r.bottom <= close.bottom + 6 };
        });
        const button = page.getByRole('button', { name: 'Voice & sounds', exact: true });
        const ok = m.bar <= 68 && m.oneRow && m.named === named && m.w >= 44 && m.h >= 44 && m.own && m.toSOS >= 8 && await button.isVisible();
        if (!ok) wrong.push(`${where}: ${JSON.stringify(m)}`);
        if (w === 320 && k === 1.3) await page.screenshot({ path: `${OUT}/p10-top-bar-320-130.png` });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("the player's top bar is one line (68px) at 100-200% text, 320-412 wide: 'Voice & sounds' named where it fits (at the normal size, and 130% from 360 wide), its icon alone, 44px and still named, where it does not; clear of SOS and taking its own tap",
      wrong.length === 0, wrong.join('; '));
  }

  // ── The title is never cut through: where the words have to scroll for a line, what is above the line
  //    (the title, 'Read by…', the orb) is whole or out of view, as a meditation opens, from line to line,
  //    and after 'Play again'. With the stand-in phone and the layout capture's text size.
  {
    const C = require('../layout/capture.cjs');
    const wrong = [];
    let scrolled = 0;
    for (const [w, k] of [[360, 2], [320, 2], [320, 1.3]]) for (const med of ['Panic, Right Now', 'Before a Hard Moment', 'Three-Minute Breathing Space']) {
      const c = await C.openScene(browser, { id: 'p', w, h: 640, text: k }, {});
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x640, ${k * 100}% text, ${med}`;
      // Each block above the line that the top of the words' area cuts through, as drawn now.
      const cut = () => page.evaluate(() => {
        const body = document.querySelector('.player-body'), v = body.getBoundingClientRect();
        const line = document.querySelector('.player-resumed, .player-caption');
        const out = [];
        for (const el of body.children) {
          if (el === line) break;
          const r = el.getBoundingClientRect();
          if (r.top < v.top - 0.5 && r.bottom > v.top + 0.5) out.push(`${el.className.split(' ')[0]} at ${Math.round(r.top - v.top)}..${Math.round(r.bottom - v.top)}`);
        }
        return { scrollTop: Math.round(body.scrollTop), out };
      });
      try {
        await s.load();
        await s.tab('Meditate');
        await s.phone(() => { window.__phone.config.lineMs = 1e8; });
        await s.tap(page.locator('.saved-med-main', { hasText: med }), med);
        await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
        await page.waitForTimeout(400);
        const found = [];
        const note = (when, x) => { if (x.scrollTop > 0) scrolled++; if (x.out.length) found.push(`${when} (scrolled ${x.scrollTop}): ${x.out.join(', ')}`); };
        note('opening', await cut());
        if (w === 360 && k === 2 && med === 'Panic, Right Now') await page.screenshot({ path: `${OUT}/p11-title-out-of-view-360-200.png` });
        for (let i = 1; i < 40; i++) {
          await s.tap(s.btn('Next line'));
          await page.waitForTimeout(150);
          if (await page.getByText('Welcome back.').count()) break;
          note(`line ${i}`, await cut());
        }
        await page.getByText('Welcome back.').waitFor({ timeout: 4000 });
        await s.tap(s.btn('Play again'));
        await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
        await page.waitForTimeout(400);
        note("after 'Play again'", await cut());
        if (found.length) wrong.push(`${where}: ${found.join('; ')}`);
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("320-360 wide at 200% and 320 wide at 130% text, three meditations: what is above the line (the title, 'Read by…', the orb) is whole or out of view as it opens, from line to line and after 'Play again', never cut through",
      wrong.length === 0 && scrolled > 10, `${scrolled} times scrolled; ${wrong.join(' | ')}`);
  }

  // ── The same on taller phones, where a short line after a long one lets the words' area scroll back
  //    less far than the line was placed (the browser keeps it within what there is to scroll): the
  //    title is still never cut through its letters, nor 'Read by…' or the orb (by where they are laid
  //    out, not the orb's breathing). 360x640, 360x780, 393x851 and 412x915 at 130%, 150% and 200%,
  //    two meditations; 'Making Room for Anxiety' at 393x800 and a 50-letter title of the person's own
  //    at 393x873, both at 200%. Every line, with the layout capture's text size.
  {
    const C = require('../layout/capture.cjs');
    const OWN = 'Settling Before the Meeting With My Manager Today';
    const own = {
      id: '1790000000009', title: OWN, prompt: 'x', minutes: 5, createdAt: '2026-11-19T21:40:00.000Z',
      segments: Array.from({ length: 12 }, (_, i) => ({ text: ['Let yourself settle into whatever is holding you up right now.', 'Breathe.', 'If your mind runs ahead to tomorrow, that is what minds do; gently come back to the weight of your body here.', 'Rest.'][i % 4], pause: 3 })),
    };
    const runs = [];
    for (const [w, h] of [[360, 640], [360, 780], [393, 851], [412, 915]]) {
      for (const k of [1.3, 1.5, 2]) for (const med of ['Making Room for Anxiety', 'Panic, Right Now']) runs.push({ w, h, k, med });
    }
    runs.push({ w: 393, h: 800, k: 2, med: 'Making Room for Anxiety' }, { w: 393, h: 873, k: 2, med: OWN });
    const wrong = [];
    let seen = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'p', w: r.w, h: r.h, text: r.k }, r.med === OWN ? { seed: { storage: { 'ac-settings': C.PHONE, 'ac-meditations': [own] } } } : {});
      const s = C.sceneApi(c), page = c.page;
      const where = `${r.w}x${r.h}, ${Math.round(r.k * 100)}%, ${r.med}`;
      // The title's rows, and each block above the line where it is laid out, that the top of the
      // words' area cuts through now.
      const cut = () => page.evaluate(() => {
        const body = document.querySelector('.player-body'), v = body.getBoundingClientRect(), top = body.scrollTop;
        const line = document.querySelector('.player-resumed, .player-caption');
        const out = [];
        for (const el of body.children) {
          if (el === line) break;
          if (el.offsetTop < top - 0.5 && el.offsetTop + el.offsetHeight > top + 0.5) out.push(`${el.className.split(' ')[0]} at ${el.offsetTop - top}..${el.offsetTop + el.offsetHeight - top}`);
        }
        const rg = document.createRange();
        rg.selectNodeContents(document.querySelector('.player-title'));
        const rows = [...rg.getClientRects()].filter(q => q.top < v.top - 0.5 && q.bottom > v.top + 0.5).length;
        if (rows) out.push(`${rows} of the title's rows`);
        return out;
      });
      try {
        await s.load();
        await s.tab('Meditate');
        await s.phone(() => { window.__phone.config.lineMs = 1e8; });
        await s.tap(page.locator('.saved-med-main', { hasText: r.med }).first(), r.med);
        await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
        await page.waitForTimeout(300);
        const found = [];
        const note = (when, out) => { seen++; if (out.length) found.push(`${when}: ${out.join(', ')}`); };
        note('opening', await cut());
        for (let i = 1; i < 45; i++) {
          await s.tap(s.btn('Next line'));
          await page.waitForTimeout(120);
          if (await page.getByText('Welcome back.').count()) break;
          note(`line ${i}`, await cut());
        }
        if (found.length) wrong.push(`${where}: ${found.slice(0, 3).join('; ')}`);
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("360-412 wide, 640-915 high, at 130%, 150% and 200% text (and a long title of the person's own): the title is never cut through its letters, nor 'Read by…' or the orb, from line to line",
      wrong.length === 0 && seen > 300, `${seen} lines seen; ${wrong.slice(0, 4).join(' | ')}`);
  }

  // ── Only the background sounds below the words' area: the soft fade above the controls is over the
  //    row of sounds the area's bottom cuts through its letters (from that row's top, a line and a half
  //    at most) and over nothing whole on the screen besides, and fades only to 3/4, so a ghost of the
  //    sounds shows; with the down arrow at its right end, in the area's right-hand margin (28px), as
  //    large as half the text's height (10-16px), on no letter. Where no sound is below (only the
  //    room under the last row), no fade and no arrow. Line after line of two meditations, 320-412
  //    wide at 100-200% text, with the layout capture's text size, in the test fonts and in
  //    Android's (android-fonts.cjs).
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const look = page => page.evaluate(() => {
      const body = document.querySelector('.player-body'), tr = document.querySelector('.player-transport');
      const b = body.getBoundingClientRect(), top = b.top + body.clientTop, bottom = top + body.clientHeight;
      const state = tr.classList.contains('line') ? 'line' : tr.classList.contains('below') ? 'below' : '';
      const af = getComputedStyle(tr, '::after');
      // (The lowest of the sounds, their heading included, against the area's bottom: below it by
      // more than 1px, or not.)
      const lowest = Math.max(...[...body.querySelectorAll('.player-sounds-label, .player-sounds .chip')].map(e => e.getBoundingClientRect().bottom));
      if (state === '') return { state, out: [...(af.content !== 'none' ? ['an arrow with nothing below'] : []), ...(lowest > bottom + 1 ? [`a sound below the words' area (${Math.round(lowest - bottom)}px) with no sign of it`] : [])] };
      if (state !== 'below') return { state, out: [] };
      const out = [];
      if (lowest <= bottom + 1) out.push(`the sounds are said to go on below, though they are all whole above its bottom (${Math.round(lowest - bottom)}px)`);
      const r1 = v => Math.round(v);
      // Each line of words in the area, with its letters as drawn (the font's outline sizes for the
      // words on that line alone, gathered a character at a time, in a canvas in the same font).
      const ctx = document.createElement('canvas').getContext('2d'), rg = document.createRange(), ch = document.createRange(), lines = [];
      for (let n, w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT); (n = w.nextNode());) {
        const cs = getComputedStyle(n.parentElement);
        if (!n.textContent.trim() || cs.visibility !== 'visible') continue;
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const on = [];
        for (let i = 0; i < n.data.length; i++) {
          ch.setStart(n, i); ch.setEnd(n, i + 1);
          const c = [...ch.getClientRects()].find(c => c.height > 0);
          if (c) on.push({ ch: n.data[i], mid: (c.top + c.bottom) / 2 });
        }
        rg.selectNodeContents(n);
        for (const r of rg.getClientRects()) {
          if (r.width <= 0) continue;
          const t = on.filter(c => c.mid > r.top && c.mid < r.bottom).map(c => c.ch).join('').trim() || n.data.trim();
          const f = ctx.measureText(cs.textTransform === 'uppercase' ? t.toUpperCase() : t);
          const u = r.height / (f.fontBoundingBoxAscent + f.fontBoundingBoxDescent), base = r.top + f.fontBoundingBoxAscent * u;
          lines.push({ text: t.slice(0, 20), el: n.parentElement, left: r.left, right: r.right, l0: base - f.actualBoundingBoxAscent * u, l1: base + f.actualBoundingBoxDescent * u });
        }
      }
      const bf = getComputedStyle(tr, '::before'), fade = parseFloat(bf.height) || 0, em = parseFloat(getComputedStyle(tr).fontSize);
      const end = (bf.backgroundImage.match(/rgba?\([^)]*\)/g) || []).pop() || '';
      if (!/,\s*0\.75\)$/.test(end)) out.push(`the fade ends ${end}, not 3/4 of the page colour`);
      if (fade > 1.5 * em + 1) out.push(`the fade is ${fade}px, more than a line and a half (${1.5 * em}px)`);
      // The row the bottom cuts (a row of sounds, or their heading), and whether through letters.
      const row = [...body.querySelectorAll('.player-sounds-label, .player-sounds .chip')].filter(e => { const r = e.getBoundingClientRect(); return r.top < bottom - 0.5 && r.bottom > bottom + 0.5; });
      const sliced = lines.filter(l => row.some(e => e.contains(l.el)) && l.l0 < bottom - 0.5 && l.l1 > bottom + 0.5);
      if (sliced.length) {
        const rowTop = Math.min(...row.map(e => e.getBoundingClientRect().top));
        if (bottom - fade > Math.max(rowTop, bottom - 1.5 * em) + 1) out.push(`'${sliced[0].text}' is cut through its letters and the fade (${fade}px) is not over its row (from ${r1(bottom - rowTop)}px up)`);
      }
      for (const l of lines) {
        if (row.some(e => e.contains(l.el)) || l.l0 < top - 0.5 || l.l1 > bottom + 0.5) continue;
        if (l.l1 > bottom - fade + 0.5) out.push(`the fade (${fade}px) is over the letters of '${l.text}', whole on the screen`);
      }
      // The arrow: its turned box, and the V drawn of it.
      const t = tr.getBoundingClientRect(), w = parseFloat(af.width), h = parseFloat(af.height), right = parseFloat(af.right), bot = parseFloat(af.bottom);
      if (af.content === 'none') out.push('no arrow');
      else {
        const grow = (Math.SQRT2 - 1) * w / 2, mid = t.bottom - bot - h / 2;
        const a = { left: t.right - right - w - grow, right: t.right - right + grow, top: mid - parseFloat(af.borderRightWidth), bottom: mid + Math.SQRT1_2 * h };
        const size = Math.min(16, Math.max(10, 0.5 * em));
        if (Math.abs(w - size) > 0.5) out.push(`the arrow is ${w}px, not ${size}px`);
        if (a.left < b.right - 28 || a.right > b.right) out.push(`the arrow is out of the right-hand margin (${r1(a.left - b.right)} to ${r1(a.right - b.right)})`);
        if (a.bottom > bottom + 0.5 || a.top < bottom - fade - 9 - size) out.push(`the arrow (${r1(a.top - bottom)} to ${r1(a.bottom - bottom)}) is not at the bottom of the words' area`);
        for (const l of lines) if (l.right > a.left && l.left < a.right && l.l1 > a.top && l.l0 < a.bottom) out.push(`the arrow is on '${l.text}'`);
      }
      return { state, out, sliced: sliced.length > 0, fade };
    });
    const runs = [];
    for (const [w, h, k] of [[320, 640, 1.3], [360, 640, 1.3], [412, 915, 2], [360, 640, 2], [360, 640, 1], [320, 568, 1], [393, 851, 1.5], [393, 786, 1.5], [320, 690, 1.5], [412, 915, 1.7]]) {
      for (const android of [false, true]) runs.push({ w, h, k, android });
    }
    const wrong = [];
    let below = 0, sliced = 0, seen = 0, none = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'p', w: r.w, h: r.h, text: r.k }, {});
      if (r.android) await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${r.w}x${r.h}, ${Math.round(r.k * 100)}%${r.android ? ' (Android fonts)' : ''}`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tab('Meditate');
        await s.phone(() => { window.__phone.config.lineMs = 1e8; });
        for (const med of ['Panic, Right Now', 'Before a Hard Moment']) {
          await s.tap(page.locator('.saved-med-main', { hasText: med }), med);
          await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
          for (let i = 0; i < 8; i++) {
            await page.waitForTimeout(i ? 150 : 400);
            const m = await look(page);
            seen++;
            if (m.state === 'below') below++;
            if (m.state === '') none++;
            if (m.sliced) sliced++;
            if (m.out.length) wrong.push(`${where}, ${med}, line ${i + 1}: ${m.out.slice(0, 2).join('; ')}`);
            if (r.w === 412 && r.k === 2 && !r.android && med === 'Panic, Right Now' && i === 0) await page.screenshot({ path: `${OUT}/p12-sounds-below-412-200.png` });
            await s.tap(s.btn('Next line'));
          }
          await s.tap(page.getByRole('button', { name: 'Close meditation' }));
          await page.locator('.player-overlay').waitFor({ state: 'detached' });
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("320-412 wide at 100-200% text, line after line: where only the background sounds are below the words' area, the soft fade is over the row its bottom cuts through its letters (a line and a half at most) and over nothing whole besides, only to 3/4, with the down arrow (10-16px) at its right end, in the right-hand margin, on no letter; where no sound is below, neither",
      wrong.length === 0 && below >= 40 && sliced >= 10 && none >= 5, `${seen} lines seen, ${below} with only the sounds below, ${sliced} with a row cut through its letters, ${none} with nothing below; ${wrong.slice(0, 4).join(' | ')}`);
  }

  // ── Gone on down to the background sounds by hand (round 14: the sounds sat under the line and
  //    moved with every new one, up to 320px at 200% text, out of view or with the words where a
  //    finger on its way to a sound came down): from line to line (lines 1-12 of 'Panic, Right
  //    Now'), every sound stays where it was on the screen, within 1px, scrolled to the end (each
  //    whole in the words' area) and part way (the sounds' heading a third of the way down the
  //    area); and a tap where 'Ocean' was, 250ms after the line changes, turns Ocean on. At 360x640
  //    200%, 412x915 200%, 320x640 130%, 360x640 100%, and 393x851 and 432x960 at 85%, in Android's
  //    fonts. Not scrolled, the line still comes first (the checks above).
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let held = 0, moved = 0, scrolled = 0;
    const chips = page => page.evaluate(() => {
      const body = document.querySelector('.player-body'), v = body.getBoundingClientRect();
      return { scrollTop: body.scrollTop, line: document.querySelector('.player-caption').textContent.slice(0, 30),
        chips: [...body.querySelectorAll('.player-sounds .chip')].map(c => { const r = c.getBoundingClientRect(); return { name: c.textContent, top: r.top, inside: r.top >= v.top - 0.5 && r.bottom <= v.bottom + 0.5, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }; }) };
    });
    for (const [w, h, k] of [[360, 640, 2], [412, 915, 2], [320, 640, 1.3], [360, 640, 1], [393, 851, 0.85], [432, 960, 0.85]]) {
      for (const how of ['to the end', 'part way']) {
        const c = await C.openScene(browser, { id: 'p', w, h, text: k }, {});
        await c.page.addInitScript(AF.init, AF.css);
        const s = C.sceneApi(c), page = c.page;
        const where = `${w}x${h} ${Math.round(k * 100)}%, scrolled ${how}`;
        try {
          await s.load();
          await page.evaluate(() => document.fonts.ready);
          await s.tab('Meditate');
          await s.phone(() => { window.__phone.config.lineMs = 1e8; });
          await s.tap(page.locator('.saved-med-main', { hasText: 'Panic, Right Now' }), 'Panic, Right Now');
          await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
          await page.waitForTimeout(400);
          // The listener's own scroll (a wheel over the words), down to the sounds.
          const by = await page.evaluate(how => {
            const body = document.querySelector('.player-body'), sounds = document.querySelector('.player-sounds');
            const max = body.scrollHeight - body.clientHeight;
            return Math.max(0, Math.min(max, how === 'to the end' ? max : sounds.offsetTop - body.clientHeight / 3)) - body.scrollTop;
          }, how);
          // (Where all of it fits on the first line, as at 85%, nothing scrolls: the sounds sit at the
          // bottom of the area, and must stay there.)
          if (by >= 1) {
            const box = await page.locator('.player-body').boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + 40);
            await page.mouse.wheel(0, by);
            await page.waitForTimeout(400);
            scrolled++;
          }
          const first = await chips(page);
          if (how === 'to the end') for (const ch of first.chips) if (!ch.inside) wrong.push(`${where}: '${ch.name}' not whole in the words' area once scrolled to the end`);
          for (let i = 1; i < 12; i++) {
            await s.phone(i => window.__phone.session.seek(i), i);
            await page.waitForTimeout(250);
            const now = await chips(page);
            const off = now.chips.map((ch, j) => ({ ch, d: ch.top - first.chips[j].top })).filter(x => Math.abs(x.d) > 1 || (first.chips.find(f => f.name === x.ch.name).inside && !x.ch.inside));
            if (off.length) { moved++; wrong.push(`${where}, line ${i + 1} ('${now.line}'): '${off[0].ch.name}' moved ${Math.round(off[0].d)}px${off[0].ch.inside ? '' : ', out of the words\' area'}`); }
            else held++;
          }
          // A tap where Ocean was, just after the line changes: Ocean, not the words.
          const ocean = first.chips.find(ch => ch.name === 'Ocean');
          const was = await page.locator('.player-sounds .chip', { hasText: 'Ocean' }).getAttribute('aria-pressed');
          await s.phone(() => window.__phone.session.seek(4));
          await page.waitForTimeout(250);
          if (ocean.inside) {
            await page.touchscreen.tap(ocean.x, ocean.y);
            await page.waitForTimeout(250);
            const is = await page.locator('.player-sounds .chip', { hasText: 'Ocean' }).getAttribute('aria-pressed');
            if (is === was) wrong.push(`${where}: a tap where Ocean was, 250ms after the line changed, did not turn it ${was === 'true' ? 'off' : 'on'}`);
          }
          if (w === 360 && k === 2 && how === 'to the end') await page.screenshot({ path: `${OUT}/p14-sounds-held-360-200.png` });
        } catch (e) {
          wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
        }
        for (const e of c.errors) errors.push(e);
        await c.context.close();
      }
    }
    check("gone on down to the background sounds by hand (to the end, and part way), they stay where they are on the screen from line to line, within 1px (whole in the words' area when scrolled to the end), and a tap where Ocean was 250ms after the line changes takes Ocean: 360x640 and 412x915 at 200%, 320x640 at 130%, 360x640 at 100%, 393x851 and 432x960 at 85%, in Android's fonts",
      wrong.length === 0 && held >= 100 && scrolled >= 8, `${scrolled} scrolled to the sounds, ${held} line changes held, ${moved} moved; ${wrong.slice(0, 4).join(' | ')}`);
  }

  // ── Only nudged down to the background sounds (round 15: a finger drag of 45-60px while the first
  //    line plays, which the words follow by 30-45px past the touch slop, enough to bring the lower
  //    rows in view; the next, shorter line could not scroll the words back that far, so the sounds
  //    jumped up 19-108px and a tap aimed at Ocean turned on 'Singing bowls'). At the phone's own
  //    pace (3.5s a line and its real pauses, the clock running), with real CDP touch drags of 45 and
  //    60px during line 0: every sound stays where it was after the drag, within 1px, those whole in
  //    the words' area staying whole, through at least 5 line changes; and a CDP tap where Ocean was
  //    (its middle in view), 250ms after the next line change, turns Ocean on. 'Panic, Right Now' and 'Body Scan' at
  //    412x915 and 393x851 200%, 360x780 170% and 150%, 320x640 130%, in Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let runs = 0, nudged = 0, changes = 0, taps = 0;
    const look = page => page.evaluate(() => {
      const body = document.querySelector('.player-body');
      if (!body) return null;
      const v = body.getBoundingClientRect();
      return { scrollTop: body.scrollTop, line: window.__phone.session ? window.__phone.session.index : -1,
        chips: [...body.querySelectorAll('.player-sounds .chip')].map(c => { const r = c.getBoundingClientRect(); return { name: c.textContent, top: r.top, inside: r.top >= v.top - 0.5 && r.bottom <= v.bottom + 0.5, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, reached: (r.top + r.bottom) / 2 < v.bottom - 4, on: c.getAttribute('aria-pressed') === 'true' }; }) };
    });
    const jobs = [];
    for (const [w, h, k] of [[412, 915, 2], [393, 851, 2], [360, 780, 1.7], [360, 780, 1.5], [320, 640, 1.3]])
      for (const med of ['Panic, Right Now', 'Body Scan']) for (const dy of [45, 60]) jobs.push({ w, h, k, med, dy });
    const one = async ({ w, h, k, med, dy }) => {
      const c = await C.openScene(browser, { id: 'p', w, h, text: k }, {});
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${w}x${h} ${Math.round(k * 100)}%, '${med}', a ${dy}px drag`;
      try {
        const cdp = await c.context.newCDPSession(page);
        const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, radiusX: 12, radiusY: 12 }] });
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.tab('Meditate');
        await s.phone(() => { window.__phone.config.lineMs = 3500; window.__phone.config.gapScale = 1; });
        await page.locator('.saved-med-main', { hasText: med }).first().evaluate(b => { b.scrollIntoView({ block: 'center' }); b.click(); });
        await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
        await page.waitForTimeout(600);
        runs++;
        // A finger drag up over the words, during the first line.
        const box = await page.locator('.player-body').boundingBox();
        const x = w / 2 - 40, y0 = box.y + box.height * 0.6;
        await touch('touchStart', x, y0);
        for (let i = 1; i <= 12; i++) { await touch('touchMove', x, y0 - dy * i / 12); await page.waitForTimeout(16); }
        await page.waitForTimeout(80);
        await touch('touchEnd');
        await page.waitForTimeout(250);
        const first = await look(page);
        if (first.line !== 0) throw new Error(`the first line had already gone by the end of the drag (line ${first.line})`);
        if (first.scrollTop < 1) throw new Error('the drag did not scroll the words (what this checks)');
        nudged++;
        const ocean = first.chips.find(ch => ch.name === 'Ocean');
        if (!ocean.reached) throw new Error('Ocean not to be tapped after the drag (what this checks)');
        // Every 100ms through 5 line changes.
        let line = first.line, seen = 0, worst = null;
        const end = Date.now() + 60000;
        while (seen < 5 && Date.now() < end) {
          await page.waitForTimeout(100);
          const now = await look(page);
          if (!now) throw new Error('the player went');
          for (const [j, ch] of now.chips.entries()) {
            const d = ch.top - first.chips[j].top;
            if ((Math.abs(d) > 1 || (first.chips[j].inside && !ch.inside)) && !worst) worst = `line ${now.line + 1}: '${ch.name}' moved ${Math.round(d)}px${ch.inside ? '' : ", out of the words' area"}`;
          }
          if (now.line !== line) { seen++; changes++; line = now.line; }
        }
        if (seen < 5) wrong.push(`${where}: only ${seen} line changes seen`);
        if (worst) wrong.push(`${where}, ${worst}`);
        // A tap where Ocean was, 250ms after the next line change.
        await s.until(l => window.__phone.session.index !== l, line, 20000);
        await page.waitForTimeout(250);
        await touch('touchStart', ocean.x, ocean.y);
        await page.waitForTimeout(70);
        await touch('touchEnd');
        await page.waitForTimeout(300);
        const after = await look(page);
        const on = after.chips.filter(ch => ch.on).map(ch => ch.name);
        const was = first.chips.filter(ch => ch.on).map(ch => ch.name);
        taps++;
        if (!on.includes('Ocean') || on.length !== was.length + 1) wrong.push(`${where}: a tap where Ocean was, 250ms after a line change, left on ${JSON.stringify(on)} (before: ${JSON.stringify(was)})`);
        if (w === 412 && med === 'Panic, Right Now' && dy === 45) await page.screenshot({ path: `${OUT}/p15-sounds-nudged-412-200.png` });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 5 }, async () => { while (next < jobs.length) await one(jobs[next++]); }));
    check("nudged down to the background sounds by a finger drag of 45-60px during the first line, at the phone's own pace: every sound stays where it was, within 1px, through 5 line changes, and a tap where Ocean was 250ms after a line change turns Ocean on ('Panic, Right Now' and 'Body Scan' at 412x915 and 393x851 200%, 360x780 170% and 150%, 320x640 130%, in Android's fonts)",
      wrong.length === 0 && nudged === jobs.length && changes >= 5 * jobs.length && taps === jobs.length, `${runs} runs, ${nudged} nudged, ${changes} line changes, ${taps} taps; ${wrong.slice(0, 4).join(' | ')}`);
  }

  // ── Scrolled to just short of the end (round 16, r16-04: a drag that stopped 5-20px before the end
  //    of line 0 left the words' area growing into the room added above the sounds, so at the first
  //    later line short enough for everything to fit, the sounds still rose by the shortfall, and a
  //    low tap on Ocean turned on 'Singing bowls'). The room above the sounds now takes the words'
  //    area's spare growth too, all at once.
  //    a. At 412x915 and 412x890 200% and 393x851 185%, a finger drag during line 0 to 5, 12 and 20px
  //       short of the end: 'Body Scan' through 8 line changes, and 'Leaves on a Stream': every sound
  //       within 1px of where it was after the drag.
  //    b. At 412x915 200%, 'Body Scan' at the phone's own pace, finger drags of 135, 140 and 150px
  //       during line 0: 250ms after the 4th line (index 3) begins, a tap 80% of the way down Ocean turns
  //       Ocean on.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let runs = 0, held = 0, taps = 0;
    const look = page => page.evaluate(() => {
      const body = document.querySelector('.player-body');
      if (!body) return null;
      const v = body.getBoundingClientRect();
      const caption = body.querySelector('.player-caption'), text = caption.firstElementChild, sounds = body.querySelector('.player-sounds');
      const bottom = body.scrollTop + body.clientHeight;
      return {
        scrollTop: body.scrollTop, max: body.scrollHeight - body.clientHeight, line: window.__phone.session ? window.__phone.session.index : -1, top: v.top, bottom: v.bottom,
        atSounds: !!text && text.offsetTop + text.offsetHeight <= bottom && sounds.offsetTop < bottom - 24,
        chips: [...body.querySelectorAll('.player-sounds .chip')].map(c => { const r = c.getBoundingClientRect(); return { name: c.textContent, top: r.top, x: (r.left + r.right) / 2, y80: r.top + r.height * 0.8, on: c.getAttribute('aria-pressed') === 'true' }; }),
      };
    });
    const start = async (w, h, k, med, lineMs, gapScale) => {
      const c = await C.openScene(browser, { id: 'p', w, h, text: k }, {});
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const cdp = await c.context.newCDPSession(page);
      await s.load();
      await page.evaluate(() => document.fonts.ready);
      await s.tab('Meditate');
      await s.phone(([a, g]) => { window.__phone.config.lineMs = a; window.__phone.config.gapScale = g; }, [lineMs, gapScale]);
      await page.locator('.saved-med-main', { hasText: med }).first().evaluate(b => { b.scrollIntoView({ block: 'center' }); b.click(); });
      await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
      await page.waitForTimeout(400);
      // A finger drag up over the words by dy (down where dy < 0), with no fling.
      const drag = async (x, y0, dy) => {
        const t = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, radiusX: 12, radiusY: 12 }] });
        await t('touchStart', y0);
        for (let i = 1; i <= 10; i++) { await t('touchMove', y0 - dy * i / 10); await page.waitForTimeout(16); }
        await page.waitForTimeout(80);
        await t('touchEnd');
        await page.waitForTimeout(150);
      };
      const tap = async (x, y) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 12, radiusY: 12 }] });
        await page.waitForTimeout(80);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      return { c, s, page, drag, tap };
    };
    const jobs = [];
    for (const [w, h, k] of [[412, 915, 2], [412, 890, 2], [393, 851, 1.85]])
      for (const med of ['Body Scan', 'Leaves on a Stream']) for (const d of [5, 12, 20]) jobs.push({ kind: 'short', w, h, k, med, d });
    for (const dy of [135, 140, 150]) jobs.push({ kind: 'tap', w: 412, h: 915, k: 2, med: 'Body Scan', dy });
    const one = async job => {
      const { w, h, k, med } = job;
      const where = `${w}x${h} ${Math.round(k * 100)}%, '${med}', ${job.kind === 'short' ? `${job.d}px short of the end` : `a ${job.dy}px drag`}`;
      let c;
      try {
        const natural = job.kind === 'tap';
        const r = await start(w, h, k, med, natural ? 3500 : 1500, natural ? 1 : 0.3);
        c = r.c;
        const { page, drag, tap } = r;
        runs++;
        let first = await look(page);
        const x = w / 2 - 40, y0 = first.top + (first.bottom - first.top) * 0.75;
        if (job.kind === 'short') {
          // (Past the touch slop, the words follow the finger.)
          await drag(x, y0, first.max - job.d + 15);
          for (let i = 0; i < 3; i++) {
            const n = await look(page);
            const off = (n.max - n.scrollTop) - job.d;
            if (Math.abs(off) <= 1) break;
            await drag(x, y0 - 100, off + Math.sign(off) * 15);
          }
        } else await drag(x, first.top + (first.bottom - first.top) * 0.6, job.dy);
        first = await look(page);
        if (first.line !== 0) throw new Error(`the first line had already gone by the end of the drag (line ${first.line})`);
        if (!first.atSounds) throw new Error(`not down at the sounds after the drag (scrolled ${Math.round(first.scrollTop)} of ${Math.round(first.max)}: what this checks)`);
        if (job.kind === 'short' && Math.abs(first.max - first.scrollTop - job.d) > 1.5) throw new Error(`the drag stopped ${Math.round(first.max - first.scrollTop)}px short, not ${job.d}`);
        const ocean = first.chips.find(ch => ch.name === 'Ocean');
        let line = 0, seen = 0, worst = null;
        const until = job.kind === 'short' ? 8 : 3;
        const end = Date.now() + 90000;
        while (seen < until && Date.now() < end) {
          await page.waitForTimeout(80);
          const now = await look(page);
          if (!now) throw new Error('the player went');
          for (const [j, ch] of now.chips.entries()) {
            const dd = ch.top - first.chips[j].top;
            if (Math.abs(dd) > 1 && !worst) worst = `line ${now.line + 1}: '${ch.name}' moved ${Math.round(dd * 10) / 10}px`;
          }
          if (now.line !== line) { seen++; line = now.line; }
        }
        if (seen < until) wrong.push(`${where}: only ${seen} line changes seen`);
        if (worst) wrong.push(`${where}, ${worst}`);
        else if (job.kind === 'short') held++;
        if (job.kind === 'tap') {
          // (The 4th line has begun: 250ms on, a tap low on Ocean, where it was.)
          await page.waitForTimeout(250);
          await tap(ocean.x, ocean.y80);
          await page.waitForTimeout(300);
          const after = await look(page);
          const on = after.chips.filter(ch => ch.on).map(ch => ch.name), was = first.chips.filter(ch => ch.on).map(ch => ch.name);
          taps++;
          if (!on.includes('Ocean') || on.length !== was.length + 1) wrong.push(`${where}: a tap 80% of the way down Ocean, 250ms after the 4th line began, left on ${JSON.stringify(on)} (before: ${JSON.stringify(was)})`);
          if (job.dy === 135) await page.screenshot({ path: `${OUT}/p16-sounds-short-412-200.png` });
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      if (c) { for (const e of c.errors) errors.push(e); await c.context.close(); }
    };
    let next = 0;
    await Promise.all(Array.from({ length: 5 }, async () => { while (next < jobs.length) await one(jobs[next++]); }));
    check("scrolled down to the background sounds by a finger drag that stops 5, 12 or 20px short of the end during the first line ('Body Scan' through 8 line changes, and 'Leaves on a Stream', at 412x915 and 412x890 200% and 393x851 185%): every sound stays within 1px of where it was; and at 412x915 200% after drags of 135, 140 and 150px, at the phone's own pace, a tap 80% of the way down Ocean 250ms after the 4th line begins turns Ocean on",
      wrong.length === 0 && runs === jobs.length && held === 18 && taps === 3, `${runs} runs, ${held} held, ${taps} taps; ${wrong.slice(0, 5).join(' | ')}`);
  }

  // ── The finish and voice-error screens at 200% on 360x640: Finish (or 'Choose another voice') is
  //    below the first screen, and the screen says it goes on (a fade with a down arrow at its bottom).
  //    Scrolled until they are whole, Finish and Play again are held at the bottom, taking their own
  //    taps, never over the words. At 100%, as they were (no bar).
  {
    const C = require('../layout/capture.cjs');
    const wrong = [];
    const look = page => page.evaluate(() => {
      const wrap = document.querySelector('.player-end .main-action'), sc = wrap.closest('.player-end'), v = sc.getBoundingClientRect();
      const btns = [...wrap.querySelectorAll('button')].map(b => {
        const r = b.getBoundingClientRect(), hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        return { name: b.textContent.trim(), top: Math.round(r.top - v.top), whole: r.top >= v.top - 0.5 && r.bottom <= v.bottom + 0.5 && !!hit && b.contains(hit) };
      });
      const cue = wrap.querySelector('.more-below'), c = cue.getBoundingClientRect();
      const words = wrap.previousElementSibling.getBoundingClientRect(), bar = wrap.querySelector('.main-action-bar').getBoundingClientRect();
      return {
        pinned: wrap.hasAttribute('data-pin'), btns,
        cue: wrap.dataset.more === 'below' && getComputedStyle(cue).display !== 'none' && Math.abs(c.bottom - v.bottom) < 1,
        clear: words.bottom <= bar.top + 0.5,
      };
    });
    for (const [k, fails] of [[2, false], [2, true], [1, false], [1, true]]) {
      const c = await C.openScene(browser, { id: 'p', w: 360, h: 640, text: k }, fails ? { mode: 'web', seed: { storage: { 'ac-settings': { onboarded: true } }, ttsFails: true } } : {});
      const s = C.sceneApi(c), page = c.page;
      const where = `${k * 100}% ${fails ? 'voice error' : 'finish'}`;
      try {
        await s.load();
        await s.tab('Meditate');
        if (!fails) await s.phone(() => { window.__phone.config.lineMs = 1e8; });
        await s.tap(page.locator('.saved-med-main', { hasText: 'Panic, Right Now' }), 'Panic, Right Now');
        if (fails) await s.text("The voice couldn't start", 15000);
        else {
          await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
          await s.phone(() => window.__phone.session.seek(999));
          await s.text('Welcome back.');
        }
        await page.waitForTimeout(400);
        const a = await look(page);
        if (k === 1) {
          if (a.pinned || a.cue || !a.btns.every(b => b.whole)) wrong.push(`${where}: not as it was ${JSON.stringify(a)}`);
        } else {
          if (a.btns[0].whole || !a.cue) wrong.push(`${where} as it opens: ${JSON.stringify(a)}`);
          // Scrolled as a person does, until the last button is whole; then a little further, and back.
          const by = d => page.evaluate(d => { document.querySelector('.player-end').scrollTop += d; }, d);
          await page.evaluate(() => { const sc = document.querySelector('.player-end'), b = [...sc.querySelectorAll('.main-action button')].pop(); sc.scrollTop += b.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom + 4; });
          await page.waitForTimeout(150);
          const b = await look(page);
          if (!b.pinned || b.cue || !b.clear || !b.btns.every(x => x.whole)) wrong.push(`${where} scrolled until its buttons are whole: ${JSON.stringify(b)}`);
          await by(40);
          await page.waitForTimeout(150);
          const b2 = await look(page);
          await by(-40);
          await page.waitForTimeout(150);
          const b3 = await look(page);
          if (!b2.clear || !b3.clear || JSON.stringify(b3.btns) !== JSON.stringify(b.btns)) wrong.push(`${where} scrolled on and back: ${JSON.stringify([b2, b3])}`);
          if (!fails) {
            await page.screenshot({ path: `${OUT}/p12-finish-held-200.png` });
            await s.tap(s.btn('Play again'));
            await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
          }
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("360x640, 200%: the finish and voice-error screens say they go on below; scrolled until they are whole, Finish and Play again (Choose another voice and Close) are held there, taking their taps, never over the words; at 100% as they were",
      wrong.length === 0, wrong.join(' | '));
  }

  check('no page errors', errors.length === 0, errors.join('; '));
  console.log(results.join('\n'));
  await browser.close();
})().catch(e => { console.log(results.join('\n')); console.error('SCRIPT FAILED:', e.message.split('\n')[0]); process.exit(1); });
