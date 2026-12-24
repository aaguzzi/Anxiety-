// The layout capture's large text (tests/layout/capture.cjs, variants d and e), which stands in for
// Android's system text size:
// - every element's font size, and every line height in px, is its size at 100% text times the
//   text scale, at 130% and 200%: sizes from the style sheet, sizes the app writes on elements (an
//   exercise's steps, including one drawn after a tap), the browser's own sizes for fields and
//   switches (Settings, the history's month picker), the player and SOS (where large text on a short
//   phone has the breathing step's heading and breath's name set smaller, and on a 600px-high one the
//   heading smaller again, each is compared with its own size at 100% set the same way);
// - the page is never laid out at 100% text on the way, so a scroll position set by the app or by a
//   tap stays where a phone would have it: the Toolbox's chip row keeps 'Mindful' in view once it
//   is tapped, and the player places a line where it should at 320x568 (a line taller than the
//   words' area, from its start) and at 360x640 (a line that fits, with as little above it scrolled
//   away as shows it all without cutting through the title or what else is above it);
// - every font size and line height in the style sheet is one it knows how to multiply, and the
//   sheet is multiplied before the app draws anything.
// Screenshots go to the folder given as the first argument, or to the system's temp folder.
const { chromium } = require('playwright');
const path = require('path');
const C = require('./capture.cjs');
const OUT = process.argv[2] || require('os').tmpdir();
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
const V = (w, h, text) => ({ id: `${w}x${h}@${text}`, w, h, text });

// Each element's font size and line height, keyed by its tag, classes, own words and place among
// elements with the same, so the same element can be found at another text size. SOS's breathing
// step sets its heading and the breath's name smaller where large text on a short phone needs the
// room (.sos-tight, and .sos-tighter and .sos-tightest where it needs more, from the layout, with the
// classes that say whether a step goes on under its bar left out of the key): `tight` lays the screen
// out that way at 100% too (1: .sos-tight, 2: and .sos-tighter, 3: and .sos-tightest), so each
// element is compared with its own size at 100% in the same state.
const STATE = /^sos-(tight|tighter|tightest|more)$/;
const sizes = (page, tight = 0) => page.evaluate(({ tight, state }) => {
  const STATE = new RegExp(state);
  const scroll = document.querySelector('.sos-overlay .exercise-scroll');
  const had = scroll && scroll.className;
  if (tight && scroll) scroll.classList.add(...['sos-tight', 'sos-tighter', 'sos-tightest'].slice(0, tight));
  const seen = new Map();
  const out = {};
  for (const el of document.querySelectorAll('html, body, body *')) {
    if (el instanceof SVGElement || /^(SCRIPT|STYLE|LINK|META|TITLE|NOSCRIPT|TEMPLATE|BR)$/.test(el.tagName)) continue;
    const words = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join('').trim().slice(0, 30);
    const base = `${el.tagName.toLowerCase()}.${(el.getAttribute('class') || '').trim().split(/\s+/).filter(c => !STATE.test(c)).join('.')}|${words}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    const cs = getComputedStyle(el);
    out[`${base}#${n}`] = { fs: parseFloat(cs.fontSize), lh: cs.lineHeight, own: !!(el.getAttribute('style') || '').match(/font-size/), tight: el.closest('.sos-tightest') ? 3 : el.closest('.sos-tighter') ? 2 : el.closest('.sos-tight') ? 1 : 0 };
  }
  if (tight && scroll) scroll.className = had;
  return out;
}, { tight, state: STATE.source });

const SCREENS = [
  ['Home', { seed: { demo: true } }, async s => { await s.load(); }],
  ['Toolbox', {}, async s => { await s.load(); await s.tab('Toolbox'); }],
  ["Soften and Allow's first step", {}, async s => {
    await s.load();
    await s.openExercise('Soften and Allow');
    await s.ov().locator('.label-input').waitFor();
  }],
  ["Soften and Allow's third step, drawn after two taps", {}, async s => {
    await s.load();
    await s.openExercise('Soften and Allow');
    await s.ov().locator('.label-input').fill('A tight band across my chest');
    await s.tap(s.btn('I found it', s.ov()));
    await s.text('Describe it');
    await s.ov().locator('.label-input').fill('Heavy, like a stone');
    await s.tap(s.btn('Continue', s.ov()));
    await s.text('Breathe space around it');
  }],
  ['Settings', { seed: { storage: { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: '555 0199', reminderEnabled: true, reminderTime: '21:30' } } } }, async s => {
    await s.load();
    await s.tap(s.page.getByRole('button', { name: 'Settings', exact: true }), 'Settings');
    await s.page.locator('.exercise-title', { hasText: 'Settings' }).waitFor();
  }],
  ['Check-in history', { seed: { demo: true } }, async s => {
    await s.load();
    await s.tap(s.btn('View check-in history'));
    await s.text('Check-in history');
  }],
  ['SOS', {}, async s => {
    await s.load();
    await s.ticks({ frozen: true });
    await s.tap(s.page.locator('.sos-fab'), 'SOS');
    await s.text('This feeling will pass.');
  }],
  // A 600px-high phone: at 200% the breathing step's heading is set smaller again.
  ['SOS on a 360x600 phone', {}, async s => {
    await s.load();
    await s.ticks({ frozen: true });
    await s.tap(s.page.locator('.sos-fab'), 'SOS');
    await s.text('This feeling will pass.');
  }, [360, 600]],
  ['the player', { seed: { storage: { 'ac-settings': C.PHONE, 'ac-meditations': C.MEDITATIONS } } }, async s => {
    await s.load();
    await s.tab('Meditate');
    await s.phone(() => { window.__phone.config.lineMs = 1e8; });
    await s.tap(s.page.locator('.saved-med-main', { hasText: 'Settling After Work' }), 'meditation');
    await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
  }],
];

async function open(browser, v, sc, go) {
  const c = await C.openScene(browser, v, sc);
  const s = C.sceneApi(c);
  await go(s);
  await s.wait(500);
  await c.page.evaluate(() => window.__lay.settle());
  return { c, s, page: c.page };
}

(async () => {
  const browser = await chromium.launch();

  // 1. Every element's size is its 100% size times the scale.
  await Promise.all(SCREENS.map(async ([name, sc, go, [w, h] = [360, 640]]) => {
    const at = {};
    const errors = [];
    let stats = null;
    let tight = {}, tighter = {}, tightest = {};
    for (const k of [1, 1.3, 2]) {
      const { c, page } = await open(browser, V(w, h, k), sc, go);
      at[k] = await sizes(page);
      if (k === 1) { tight = await sizes(page, 1); tighter = await sizes(page, 2); tightest = await sizes(page, 3); }
      if (k === 2) stats = await page.evaluate(() => window.__textZoom);
      errors.push(...c.errors);
      await c.context.close();
    }
    for (const k of [1.3, 2]) {
      let compared = 0;
      let own = 0;
      let smaller = 0, smallest = 0;
      const wrong = [];
      for (const [key, x] of Object.entries(at[k])) {
        const base = [at[1], tight, tighter, tightest][x.tight][key];
        if (!base) continue;
        compared++;
        if (x.own) own++;
        if (x.tight) smaller++;
        if (x.tight >= 2) smallest++;
        const fsOk = Math.abs(x.fs - base.fs * k) <= 0.02;
        const lhOk = base.lh === 'normal' ? x.lh === 'normal' : Math.abs(parseFloat(x.lh) - parseFloat(base.lh) * k) <= 0.05;
        if (!fsOk || !lhOk) wrong.push(`${key}: ${base.fs}/${base.lh} -> ${x.fs}/${x.lh}`);
      }
      const needOwn = /Soften/.test(name);
      // SOS at 200% on these phones has its breathing step's heading and name set smaller, and on the
      // 600px-high one the heading smaller again.
      const needSmaller = /^SOS/.test(name) && k === 2;
      const needSmallest = /360x600/.test(name) && k === 2;
      check(`${name} at ${k * 100}% text: every font size and px line height is the 100% one times ${k}`,
        wrong.length === 0 && compared > 40 && (!needOwn || own > 0) && (!needSmaller || smaller > 0) && (!needSmallest || smallest > 0),
        { compared, withTheAppsOwnSize: own, setSmaller: smaller, smallerAgain: smallest, wrong: wrong.slice(0, 4) });
    }
    if (name === 'Home') {
      check("the style sheet's sizes are all ones the capture can multiply, and it was multiplied before the app drew",
        stats && stats.sheets >= 1 && stats.rules > 100 && stats.lateSheets === 0 && stats.unhandled.length === 0, stats);
    }
    check(`${name}: no page errors`, errors.length === 0, errors.join('; '));
  }));

  // 2. Scroll positions are not cut down to a 100% layout. The chip row scrolls the tapped chip
  //    into view; at 130% and 200% the row is longer than at 100%, and the chip is further along.
  for (const k of [1.3, 2]) {
    const { c, s, page } = await open(browser, V(360, 640, k), {}, async s => { await s.load(); await s.tab('Toolbox'); });
    const chip = page.locator('.filter-chip', { hasText: 'Mindful' });
    await s.tap(chip, 'Mindful');
    await s.wait(600);
    const m = await chip.evaluate(e => {
      const r = e.getBoundingClientRect();
      const row = e.parentElement.getBoundingClientRect();
      return { chip: [Math.round(r.left), Math.round(r.right)], row: [Math.round(Math.max(row.left, 0)), Math.round(Math.min(row.right, innerWidth))], scrollLeft: Math.round(e.parentElement.scrollLeft), active: e.classList.contains('active') || e.getAttribute('aria-pressed') === 'true' };
    });
    await page.screenshot({ path: path.join(OUT, `text-zoom-chips-${k * 100}.png`) });
    check(`Toolbox at ${k * 100}% text: 'Mindful', once tapped, is in view in its row`, m.chip[0] >= m.row[0] - 1 && m.chip[1] <= m.row[1] + 1 && m.scrollLeft > 0, m);
    await c.context.close();
  }
  //    The player shows a new line with as little above it scrolled away as shows it all without
  //    cutting through what is above it (the long title here does not fit with it at 200%), and a line
  //    taller than its words' area from its start. (The first line at 360x640 used to be left at the
  //    top of the words by the scroll that the long 'Preparing the voice…' before it had needed; it is
  //    now placed as any line is, from the top.)
  for (const v of [V(320, 568, 2), V(360, 640, 2)]) {
    const { c, s, page } = await open(browser, v, { seed: { storage: { 'ac-settings': C.PHONE, 'ac-meditations': C.MEDITATIONS } } }, async s => {
      await s.load();
      await s.tab('Meditate');
      await s.phone(() => { window.__phone.config.lineMs = 1e8; });
      await s.tap(s.page.locator('.saved-med-main', { hasText: 'A Gentle Practice' }), 'long-titled meditation');
      await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
    });
    await s.wait(800);
    const m = await page.evaluate(() => {
      const body = document.querySelector('.player-body');
      const line = document.querySelector('.player-caption > *');
      const b = body.getBoundingClientRect();
      const l = line.getBoundingClientRect();
      // The least scroll that shows the whole line without cutting through what is above it: where the
      // line ends at the bottom of the words, or on to where the next of the title, 'Read by…' and the
      // orb starts if that cuts through one of them.
      const start = line.offsetTop, need = start + line.offsetHeight - body.clientHeight;
      const blocks = [...body.children];
      let least = need;
      for (let i = 0; i < blocks.length && blocks[i].offsetTop < start; i++) {
        const next = Math.min(blocks[i + 1] ? blocks[i + 1].offsetTop : start, start);
        if (blocks[i].offsetTop < need && need < next) { least = next; break; }
      }
      const cut = blocks.filter(e => e.offsetTop < start && e.offsetTop < body.scrollTop && body.scrollTop < e.offsetTop + e.offsetHeight).map(e => e.className);
      return { wordsArea: [Math.round(b.top), Math.round(b.bottom)], line: [Math.round(l.top), Math.round(l.bottom)], scrollTop: Math.round(body.scrollTop), least: Math.round(least), cut };
    });
    await page.screenshot({ path: path.join(OUT, `text-zoom-player-${v.w}.png`) });
    // At 320x568 the first line is taller than the words' area; at 360x640 it fits.
    const taller = v.w === 320;
    check(`the player at ${v.w}x${v.h} and 200% text: ${taller ? 'a line taller than the words\' area is shown from its start, at their top' : 'a line that fits is shown in full, the title scrolled away only as far as that needs without cutting through it or anything else above the line'}`,
      m.scrollTop > 0 && taller === (m.line[1] - m.line[0] > m.wordsArea[1] - m.wordsArea[0]) &&
      (taller ? Math.abs(m.line[0] - m.wordsArea[0]) <= 2 : m.line[0] >= m.wordsArea[0] - 2 && m.line[1] <= m.wordsArea[1] + 2 && Math.abs(m.scrollTop - m.least) <= 1 && m.cut.length === 0), m);
    await c.context.close();
  }

  console.log(results.join('\n'));
  await browser.close();
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log('FAILED', e.message.split('\n')[0]); process.exit(1); });
