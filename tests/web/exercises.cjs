const { chromium } = require('playwright');
// The Toolbox exercises: the breathing exercises open ready to start, with 'Begin' on the first
// screen (at 130% text too), and once started keep Pause and Stop on screen and in one place (at
// 200% too), with the circle, what to do now and the count in view above them in every phase (at
// 150-200% text, the count in the circle where there is no room for it under the words); Leaves on
// a Stream shows the whole thought on its leaf; no exercise slides sideways at large text or on a
// narrow phone; a closing screen opens at its top and counts the practice as soon as it appears (so
// the round button counts it too); steps can be stepped back through without losing what was typed;
// leaving part way (the round button, drawn as a close X) keeps what was written for the next
// opening, with 'Start again', until the closing screen is reached, and an answer taken back again
// is not kept; a button that waits for an answer says what it needs; and every main button is the
// same navy.
// Screenshots go to the folder given as the first argument, or to the system's temp folder.
const OUT = process.argv[2] || require('os').tmpdir();
const URL = process.env.APP_URL || 'http://localhost:4173/';
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
const NAVY = 'rgb(42, 50, 64)';

async function open(browser, w, h, errors) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.clear();
      localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true }));
      sessionStorage.setItem('seeded', '1');
    }
    // The exercises' one-second clocks, run faster when asked.
    const SI = window.setInterval.bind(window);
    window.__speed = 1;
    window.setInterval = (fn, ms, ...args) => {
      if (ms !== 1000) return SI(fn, ms, ...args);
      let acc = 0;
      return SI(() => { acc += 50 * window.__speed; if (acc >= 1000) { acc -= 1000; fn(...args); } }, 50);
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
  });
  await page.goto(URL);
  await page.locator('.nav').waitFor();
  return page;
}

const zoom = async (page, k) => { if (k !== 1) { await page.evaluate(k => window.__zoom(k), k); await page.waitForTimeout(100); } };
const ov = page => page.locator('.exercise-modal');
const btn = (page, name) => ov(page).getByRole('button', { name, exact: true });

async function openExercise(page, title, k = 1) {
  await page.locator('.nav-tab', { hasText: 'Toolbox' }).click();
  await page.locator('.toolbox-list .exercise-card', { has: page.locator('.exercise-card-title', { hasText: title }) }).first().click();
  await ov(page).locator('.exercise-title', { hasText: title }).waitFor();
  await page.waitForTimeout(350); // the overlay slides in
  await zoom(page, k);
}

// Where an element is against the visible part of the exercise's scroll area.
const place = (page, sel) => page.evaluate(sel => {
  const sc = document.querySelector('.exercise-modal .exercise-scroll');
  const el = document.querySelector(sel);
  if (!sc || !el) return null;
  const s = sc.getBoundingClientRect(), r = el.getBoundingClientRect();
  return { top: Math.round(r.top - s.top), bottom: Math.round(r.bottom - s.top), height: Math.round(s.height), scrollTop: Math.round(sc.scrollTop) };
}, sel);

// A tap the way a person makes it: scroll only until the whole button is on screen, then tap.
async function tapAfterScrolling(page, loc) {
  await loc.evaluate(el => {
    const sc = el.closest('.exercise-scroll');
    const s = sc.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.bottom > s.bottom) sc.scrollTop += r.bottom - s.bottom + 4;
    else if (r.top < s.top) sc.scrollTop -= s.top - r.top + 4;
  });
  await page.waitForTimeout(60);
  await loc.tap();
}

const practised = (page, id) => page.evaluate(id => Object.values(JSON.parse(localStorage.getItem('ac-history') || '{}')).flat().filter(x => x === id).length, id);

// Main buttons with a colour of their own, on the screen as it is now.
const offColour = page => page.evaluate(navy => [...document.querySelectorAll('.exercise-modal .btn-primary')]
  .filter(b => b.style.backgroundColor || b.style.opacity || getComputedStyle(b).backgroundColor !== navy)
  .map(b => `${b.textContent.trim()}: ${getComputedStyle(b).backgroundColor}`), NAVY);

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const colours = [];
  const noteColours = async (page, where) => { for (const c of await offColour(page)) colours.push(`${where}: ${c}`); };

  // ── The breathing exercises open ready to start, with Begin on the first screen
  for (const [w, h, k] of [[360, 640, 1], [320, 640, 1], [360, 740, 1.3], [360, 640, 1.3], [320, 640, 1.3]]) {
    const page = await open(browser, w, h, errors);
    const late = [];
    for (const title of ['Physiological Sigh', 'Box Breathing', '4-7-8 Breathing']) {
      await openExercise(page, title, k);
      const begin = await place(page, '.exercise-modal .breathing-start-btn');
      const hold = await place(page, '.exercise-modal .hold-toggle');
      if (!begin || begin.bottom > begin.height) late.push(`${title}: Begin at ${JSON.stringify(begin)}`);
      if (hold && (hold.bottom > begin.top || hold.bottom > hold.height)) late.push(`${title}: 'Skip the breath-holds' not above Begin on screen`);
      const label = await ov(page).locator('.breathing-phase-label').textContent();
      if (label !== 'Ready') late.push(`${title}: says '${label}' before Begin`);
      if (w === 360 && k === 1) await noteColours(page, title);
      if (w === 360 && k === 1 && title === 'Physiological Sigh') await page.screenshot({ path: `${OUT}/e01-sigh-ready-360.png` });
      await ov(page).locator('.back-btn').click();
      await page.waitForTimeout(150);
    }
    check(`${w}x${h}, ${k * 100}% text: each breathing exercise says 'Ready', with Begin (and the breath-hold choice) on the first screen`, late.length === 0, late.join('; '));
    await page.close();
  }

  // ── Once started, Pause and Stop are on screen without scrolling, take their own taps, and stay in
  //    one place from breath to breath and when paused (Resume where Pause was)
  for (const [w, h, k] of [[360, 640, 1], [360, 640, 1.3], [320, 640, 1.3], [360, 640, 2], [320, 640, 2]]) {
    const page = await open(browser, w, h, errors);
    const off = [], moved = [];
    for (const title of ['Physiological Sigh', 'Box Breathing', '4-7-8 Breathing']) {
      await openExercise(page, title, k);
      await tapAfterScrolling(page, btn(page, 'Begin'));
      await page.waitForTimeout(100);
      await zoom(page, k); // what starting brought (Pause, Stop, the count) at the same text size
      await page.evaluate(() => { window.__speed = 6; });
      const spots = new Set();
      for (let i = 0; i < 12; i++) {
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => {
          const sc = document.querySelector('.exercise-modal .exercise-scroll').getBoundingClientRect();
          return ['.btn-secondary', '.btn-ghost'].map(sel => {
            const el = document.querySelector(`.exercise-modal .breathing-controls ${sel}`);
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            return { name: el.textContent, top: Math.round(r.top), seen: r.top >= sc.top && r.bottom <= sc.bottom + 0.5 && !!hit && (hit === el || el.contains(hit)) };
          });
        });
        if (m.some(b => !b.seen)) off.push(`${title}: ${JSON.stringify(m)}`);
        spots.add(m[0].top);
        if (i === 7) await ov(page).locator('.breathing-controls .btn-secondary').tap(); // Pause
      }
      await page.evaluate(() => { window.__speed = 1; });
      if (spots.size > 1) moved.push(`${title}: ${[...spots].join(', ')}`);
      if (w === 360 && k === 2 && title === 'Physiological Sigh') await page.screenshot({ path: `${OUT}/e05-sigh-running-360-200.png` });
      await ov(page).locator('.back-btn').click();
      await page.waitForTimeout(150);
    }
    check(`${w}x${h}, ${k * 100}% text: once started, Pause and Stop are on screen and take their own taps`, off.length === 0, off.slice(0, 3).join('; '));
    check(`${w}x${h}, ${k * 100}% text: Pause stays in one place from breath to breath, and Resume is where Pause was`, moved.length === 0, moved.join('; '));
    await page.close();
  }

  // ── Once started, at every phase of a whole cycle and when paused: the circle (from its top), what
  //    to do now and the count (in the circle where there is no room under the words), and the
  //    Sigh's instructions, together in view above Pause and Stop, which stay in one place. With the
  //    layout capture's text size (multiplied as the page loads, as Android does, so scroll positions
  //    are kept), whether Begin was scrolled to and tapped or activated where it was (TalkBack).
  {
    const C = require('../layout/capture.cjs');
    const PHASES = {
      'Box Breathing': ['Breathe in', 'Hold', 'Breathe out', 'Hold'],
      '4-7-8 Breathing': ['Breathe in', 'Hold', 'Breathe out slowly'],
      'Physiological Sigh': ['First inhale', 'Top-up inhale', 'Long exhale'],
    };
    const look = () => {
      const q = sel => document.querySelector(`.exercise-modal ${sel}`);
      const view = q('.exercise-scroll').getBoundingClientRect();
      const bar = q('.breathing-controls').getBoundingClientRect();
      const clear = Math.min(view.bottom, bar.top); // above Pause and Stop's bar
      const whole = sel => { const r = q(sel)?.getBoundingClientRect(); return !!r && r.top >= view.top - 1 && r.bottom <= clear + 1; };
      const count = q('.breathing-countdown'), wrap = q('.breathing-ring-wrap');
      const inRing = wrap.contains(count);
      // In the circle: inside it at its smallest (80px, the Sigh's 60px), within its 2px edge, at the ring's size.
      const zoom = parseFloat(getComputedStyle(wrap).zoom) || 1;
      const rest = ((wrap.classList.contains('sigh-ring-wrap') ? 60 : 80) - 4) * zoom + 0.5;
      const c = count.getBoundingClientRect();
      return {
        label: q('.breathing-phase-label').textContent,
        ringTop: wrap.getBoundingClientRect().top >= view.top - 1,
        words: whole('.breathing-phase-label-box') && (!q('.breathing-phase-detail-box') || whole('.breathing-phase-detail-box')),
        count: whole('.breathing-countdown') && (!inRing || (c.height <= rest && c.width <= rest)),
        inRing,
        bar: [Math.round(bar.top), Math.round(bar.bottom)],
        barSeen: bar.top >= view.top && bar.bottom <= view.bottom + 0.5,
        scrollTop: Math.round(q('.exercise-scroll').scrollTop),
      };
    };
    const runs = [];
    for (const title of Object.keys(PHASES)) {
      for (const [w, h] of [[360, 640], [320, 640], [360, 760], [412, 915]]) {
        runs.push({ title, w, h, text: 1.5, scrolled: w === 320 }, { title, w, h, text: 1.7, scrolled: w !== 320 });
        runs.push({ title, w, h, text: 2, scrolled: false }, { title, w, h, text: 2, scrolled: true });
      }
      runs.push({ title, w: 360, h: 640, text: 1, scrolled: false, still: true }, { title, w: 360, h: 640, text: 1.3, scrolled: false, still: true });
    }
    const hidden = [], moved = [], scrolledAtSmall = [];
    let inRingSeen = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      const s = C.sceneApi(c);
      const where = `${r.title} ${r.w}x${r.h} ${Math.round(r.text * 100)}%${r.scrolled ? ' (Begin scrolled to)' : ''}`;
      try {
        await s.load();
        await s.openExercise(r.title);
        await s.wait(400);
        if (r.scrolled) await tapAfterScrolling(s.page, s.btn('Begin', s.ov()));
        else await s.btn('Begin', s.ov()).evaluate(e => e.click());
        const want = PHASES[r.title];
        const spots = new Set();
        for (let i = 0; i < want.length; i++) {
          await s.ticks({ frozen: false, scale: 8 });
          await s.until(([lab, prev]) => {
            const l = document.querySelector('.exercise-modal .breathing-phase-label');
            const n = document.querySelector('.exercise-modal .breathing-countdown');
            return l && l.textContent === lab && n && !n.classList.contains('is-hidden') && (window.__ph || 0) === prev;
          }, [want[i], i], 20000);
          await s.ticks({ frozen: true });
          await s.wait(150);
          const m = await s.page.evaluate(look);
          await s.page.evaluate(() => { window.__ph = (window.__ph || 0) + 1; });
          if (!m.ringTop || !m.words || !m.count || !m.barSeen) hidden.push(`${where}, ${m.label}: ${JSON.stringify(m)}`);
          if (m.inRing) inRingSeen++;
          spots.add(m.bar.join('-'));
          if (r.still && m.scrollTop !== 0) scrolledAtSmall.push(`${where}: ${m.scrollTop}`);
          await s.ticks({ frozen: false, scale: 8 });
          await s.until(lab => document.querySelector('.exercise-modal .breathing-phase-label').textContent !== lab, want[i], 20000);
        }
        await s.ticks({ frozen: true });
        await s.btn('Pause', s.ov()).evaluate(e => e.click());
        await s.wait(150);
        const p = await s.page.evaluate(look);
        if (!p.ringTop || !p.words || !p.barSeen) hidden.push(`${where}, paused: ${JSON.stringify(p)}`);
        spots.add(p.bar.join('-'));
        if (spots.size > 1) moved.push(`${where}: ${[...spots].join(', ')}`);
        if (r.title === 'Physiological Sigh' && r.w === 360 && r.h === 640 && r.text === 2) await s.page.screenshot({ path: `${OUT}/e05b-sigh-paused-360-200.png` });
      } catch (e) {
        hidden.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check('150-200% text at 360x640, 320x640, 360x760 and 412x915: once started, in every phase and paused, the circle (from its top), what to do now, the count and the Sigh\'s instructions are in view together, above Pause and Stop',
      hidden.length === 0, hidden.slice(0, 4).join('; '));
    check('… where there is no room for the count under the words (the Sigh at 200% on 640px), it is in the circle, inside it at its smallest', inRingSeen > 0, `${inRingSeen} phases`);
    check('… and Pause and Stop stay in one place through the cycle and when paused', moved.length === 0, moved.join('; '));
    check('at 100% and 130% text, starting does not scroll the exercise (all of it was already in view)', scrolledAtSmall.length === 0, scrolledAtSmall.join('; '));
  }

  // ── Leaves on a Stream: the whole thought is on its leaf, wrapping, inside the stream
  for (const [w, k] of [[360, 1], [320, 1], [360, 2], [320, 2]]) {
    const page = await open(browser, w, 640, errors);
    await openExercise(page, 'Leaves on a Stream', k);
    const cut = [];
    for (const t of ['I will mess this up', 'Everyone noticed how nervous I was in the meeting this morning',
      'My heart is racing and I keep thinking that something terrible is about to happen to my family while I am away, and that I will not cope']) {
      await ov(page).locator('.thought-input').fill(t);
      await btn(page, 'Add leaf').tap();
      await page.waitForTimeout(100);
      await zoom(page, k);
      await page.waitForTimeout(600);
      const leaf = await page.evaluate(t => {
        const s = document.querySelector('.stream-wrap').getBoundingClientRect();
        const l = [...document.querySelectorAll('.leaf')].find(x => x.textContent === t);
        const r = l.getBoundingClientRect(), cs = getComputedStyle(l);
        return { whole: l.scrollWidth <= l.clientWidth + 1 && l.scrollHeight <= l.clientHeight + 1 && cs.textOverflow !== 'ellipsis' && cs.whiteSpace !== 'nowrap',
          inside: r.top >= s.top - 8 && r.bottom <= s.bottom + 8, size: `${l.offsetWidth}x${l.offsetHeight} in ${Math.round(s.height)}` };
      }, t);
      if (!leaf.whole || !leaf.inside) cut.push(`'${t.slice(0, 24)}…': ${JSON.stringify(leaf)}`);
    }
    if (w === 360 && k === 2) await page.screenshot({ path: `${OUT}/e06-leaves-360-200.png` });
    check(`${w} wide, ${k * 100}% text: Leaves on a Stream shows the whole thought on its leaf, inside the stream`, cut.length === 0, cut.join('; '));
    await page.close();
  }

  // ── The Toolbox Sigh: a still circle until Begin, Pause starts the sigh again, and it ends on
  //    a closing screen that has already counted it
  {
    const page = await open(browser, 360, 640, errors);
    await openExercise(page, 'Physiological Sigh');
    const size = () => ov(page).locator('.breathing-circle').evaluate(e => e.getBoundingClientRect().width);
    const idle = await size();
    await btn(page, 'Begin').tap();
    await page.waitForTimeout(3300);
    const inhaled = await size();
    check('the Sigh\'s circle grows on the first inhale (it starts small)', inhaled > idle + 30, `${idle} -> ${inhaled}`);
    await btn(page, 'Pause').tap();
    const paused = await ov(page).locator('.breathing-phase-label').textContent();
    await btn(page, 'Resume').tap();
    const resumed = await ov(page).locator('.breathing-phase-label').textContent();
    check('the Sigh can be paused, and resumes from its first inhale', paused === 'Paused' && resumed === 'First inhale', `${paused} / ${resumed}`);
    await page.evaluate(() => { window.__speed = 40; });
    await page.getByText('Nicely done.').waitFor({ timeout: 10000 });
    await page.evaluate(() => { window.__speed = 1; });
    check('the Sigh ends on a closing screen and is counted before Finish', await practised(page, 'physiological-sigh') === 1);
    await btn(page, 'Finish').tap();
    check('Finish closes it without counting it twice', await ov(page).count() === 0 && await practised(page, 'physiological-sigh') === 1);
    await page.close();
  }

  // ── No sideways panning, and Leaves on a Stream's + stays on screen
  for (const [w, k] of [[320, 1], [320, 2], [360, 2]]) {
    const page = await open(browser, w, 640, errors);
    const wide = [];
    for (const [title, field] of [['5-4-3-2-1 Grounding', '.sense-input'], ['Leaves on a Stream', '.thought-input']]) {
      await openExercise(page, title, k);
      await ov(page).locator(field).first().tap();
      await ov(page).locator(field).first().fill('The lamp on the bedside table');
      await page.waitForTimeout(100);
      const m = await page.evaluate(() => {
        const sc = document.querySelector('.exercise-modal .exercise-scroll');
        const add = document.querySelector('.thought-add-btn');
        const r = add && add.getBoundingClientRect();
        return { wider: sc.scrollWidth - sc.clientWidth, panned: sc.scrollLeft, add: r && { left: Math.round(r.left), right: Math.round(r.right) } };
      });
      if (m.wider > 0 || m.panned > 0 || (m.add && (m.add.left < 0 || m.add.right > w))) wide.push(`${title}: ${JSON.stringify(m)}`);
      if (w === 360 && title === 'Leaves on a Stream') await page.screenshot({ path: `${OUT}/e02-leaves-360-200.png` });
      await ov(page).locator('.back-btn').click();
      await page.waitForTimeout(150);
    }
    check(`${w} wide, ${k * 100}% text: 5-4-3-2-1 and Leaves on a Stream fit the width (the + on screen)`, wide.length === 0, wide.join('; '));
    await page.close();
  }

  // ── Closing screens open at their top and count the practice; the round button keeps it.
  //    (A short screen stands in for large text without the simulated zoom, which is applied after
  //    each screen has already been laid out.)
  for (const [w, h, k] of [[360, 640, 1], [320, 640, 1], [360, 420, 1], [360, 640, 2]]) {
    const page = await open(browser, w, h, errors);
    const hidden = [];
    const landed = async name => {
      await page.locator('.exercise-modal .completion-screen').waitFor();
      await page.waitForTimeout(100);
      const p = await place(page, '.exercise-modal .completion-title');
      const icon = await place(page, '.exercise-modal .completion-icon');
      if (!p || p.top < 0 || icon.top < 0) hidden.push(`${name}: ${JSON.stringify({ icon, title: p })}`);
    };

    await openExercise(page, 'One Small Step', k);
    const t = ov(page).locator('.form-textarea');
    await t.nth(0).fill('Calling the clinic to book the appointment I keep putting off');
    await t.nth(1).fill('Because I value looking after my health so I can be there for my family');
    await ov(page).locator('.form-input').fill('Tomorrow at 9:30, at the kitchen table, before checking email');
    await zoom(page, k);
    const commit = ov(page).getByRole('button', { name: 'I commit to this step' });
    const need = ov(page).locator('.btn-need');
    const waiting = await commit.isDisabled() && /one small step/.test(await need.textContent());
    if (w === 360 && h === 640 && k === 1) {
      const describedBy = await commit.getAttribute('aria-describedby');
      check('One Small Step says what it is waiting for (the step) while its button is disabled', waiting && !!describedBy && await need.getAttribute('id') === describedBy);
      check('the waiting button looks disabled the shared way (navy, faded)', await commit.evaluate(b => getComputedStyle(b).opacity) === '0.4' && (await offColour(page)).length === 0);
    }
    await t.nth(2).fill('Write down what I want to say, then call before 10am');
    await zoom(page, k);
    if (w === 360 && h === 640 && k === 1) check('...and stops saying it once the step is written', await commit.isEnabled() && await need.count() === 0);
    await tapAfterScrolling(page, commit);
    await landed('One Small Step');
    if (w === 360 && h === 640 && k === 1) await page.screenshot({ path: `${OUT}/e03-one-small-step-done-360.png` });
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    if (w === 360 && h === 640 && k === 1) check('leaving a closing screen by the round button keeps the practice', await practised(page, 'one-small-step') === 1);

    await openExercise(page, '5-4-3-2-1 Grounding', k);
    if (w === 360 && h === 640 && k === 1) check("5-4-3-2-1 has one 'Finish' (the form's button says I'm done noticing)", await btn(page, "I'm done noticing").count() === 1 && await btn(page, 'Finish').count() === 0);
    await tapAfterScrolling(page, btn(page, "I'm done noticing"));
    await landed('5-4-3-2-1');
    const before = await practised(page, '5-4-3-2-1');
    await btn(page, 'Finish').tap();
    if (w === 360 && h === 640 && k === 1) check('Finish closes a closing screen without counting it twice', before === 1 && await practised(page, '5-4-3-2-1') === 1, `${before}`);

    await openExercise(page, 'Coming Back to Now', k);
    const a = ov(page).locator('.anchor-textarea');
    await a.nth(0).fill('Lying in bed with the light off, phone in my hand');
    await a.nth(1).fill('Heart beating fast, the fridge humming, cold feet');
    await a.nth(2).fill('Be gentle with myself and put the phone down');
    await zoom(page, k);
    await tapAfterScrolling(page, btn(page, 'Anchor complete'));
    await landed('Coming Back to Now');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    await openExercise(page, 'Brief Body Scan', k);
    await tapAfterScrolling(page, btn(page, 'Begin body scan'));
    for (let i = 0; i < 6; i++) {
      await zoom(page, k);
      await tapAfterScrolling(page, btn(page, 'Continue'));
      const step = await place(page, '.exercise-modal .exercise-scroll > :last-child');
      if (step.top < 0) hidden.push(`Body Scan region ${i + 2} opened ${-step.top}px below its start`);
    }
    await zoom(page, k);
    await tapAfterScrolling(page, btn(page, 'Complete scan'));
    await landed('Body Scan');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    check(`${w}x${h}, ${k * 100}% text: closing screens and new steps open at their top (icon and heading on screen)`, hidden.length === 0, hidden.join('; '));
    await page.close();
  }

  // ── Stepping back within an exercise keeps what was written; the round button leaves
  {
    const page = await open(browser, 360, 640, errors);
    const kept = [];
    await openExercise(page, 'Make Room');
    check('Make Room has no Back on its first step', await btn(page, 'Back').count() === 0);
    await ov(page).locator('.step-reflection').fill('My mind keeps saying I will panic on the train.');
    await noteColours(page, 'Make Room N');
    await tapAfterScrolling(page, ov(page).getByRole('button', { name: /^Next: Allow/ }));
    await ov(page).locator('.step-reflection').fill('Tight chest');
    await noteColours(page, 'Make Room A');
    await tapAfterScrolling(page, btn(page, 'Back'));
    if (await ov(page).locator('.step-reflection').inputValue() !== 'My mind keeps saying I will panic on the train.') kept.push('Make Room step N');
    await tapAfterScrolling(page, ov(page).getByRole('button', { name: /^Next: Allow/ }));
    if (await ov(page).locator('.step-reflection').inputValue() !== 'Tight chest') kept.push('Make Room step A');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    await openExercise(page, 'Soften and Allow');
    const input = ov(page).locator('.label-input');
    check('Soften and Allow says what "I found it" is waiting for', await btn(page, 'I found it').isDisabled() && await ov(page).locator('.btn-need').count() === 1);
    await input.fill('A tight band across my chest');
    await tapAfterScrolling(page, btn(page, 'I found it'));
    await page.getByText('Describe it', { exact: true }).waitFor();
    await tapAfterScrolling(page, btn(page, 'Back'));
    if (await input.inputValue() !== 'A tight band across my chest') kept.push('Soften and Allow: where');
    await tapAfterScrolling(page, btn(page, 'I found it'));
    await input.fill('Heavy, grey');
    await tapAfterScrolling(page, btn(page, 'Continue'));
    await noteColours(page, 'Soften and Allow, soften');
    await tapAfterScrolling(page, btn(page, 'Back'));
    if (await input.inputValue() !== 'Heavy, grey') kept.push('Soften and Allow: describe');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    await openExercise(page, 'Values Compass');
    check('Values Compass says what it is waiting for before an area is chosen', await btn(page, 'Continue').isDisabled() && /area/.test(await ov(page).locator('.btn-need').textContent()));
    for (const d of ['Relationships', 'Health']) await ov(page).locator('.domain-card', { hasText: d }).click();
    await tapAfterScrolling(page, ov(page).getByRole('button', { name: /^Continue with 2 areas/ }));
    await ov(page).locator('.intention-input').first().fill('Listen properly');
    await tapAfterScrolling(page, btn(page, 'Back'));
    const chosen = await ov(page).locator('.domain-card.selected').count();
    await tapAfterScrolling(page, ov(page).getByRole('button', { name: /^Continue with 2 areas/ }));
    if (chosen !== 2 || await ov(page).locator('.intention-input').first().inputValue() !== 'Listen properly') kept.push('Values Compass');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    await openExercise(page, 'Brief Body Scan');
    await btn(page, 'Begin body scan').tap();
    await tapAfterScrolling(page, btn(page, 'Continue'));
    await noteColours(page, 'Body Scan');
    await tapAfterScrolling(page, btn(page, 'Back'));
    if (!/1 of 7/.test(await ov(page).textContent())) kept.push('Body Scan');
    await page.screenshot({ path: `${OUT}/e04-body-scan-back-360.png` });
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    check('Back (under the main button) steps back within Make Room, Soften and Allow, Values Compass and Body Scan, keeping what was written', kept.length === 0, kept.join('; '));
    check('the round button leaves an exercise in the middle, and counts nothing', await ov(page).count() === 0 && await practised(page, 'dare-response') === 0 && await practised(page, 'body-scan') === 0);

    await openExercise(page, 'Leaves on a Stream');
    await ov(page).locator('.thought-input').fill('What if');
    await btn(page, 'Add leaf').tap();
    await noteColours(page, 'Leaves on a Stream');
    const add = await ov(page).locator('.thought-add-btn').evaluate(b => getComputedStyle(b).backgroundColor);
    if (add !== NAVY) colours.push(`Add leaf: ${add}`);
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    for (const title of ['The Observer Self', 'Thought Labeling', 'One Small Step']) {
      await openExercise(page, title);
      await noteColours(page, title);
      await ov(page).locator('.back-btn').click();
      await page.waitForTimeout(150);
    }
    check('every main button in the exercises is the same navy, with no colour or fading of its own', colours.length === 0, colours.join('; '));
    await page.close();
  }

  // ── Leaving an exercise part way keeps what was written: opened again, it carries on where it was
  //    and says so, with 'Start again'; once its closing screen is reached it starts afresh
  {
    const page = await open(browser, 360, 640, errors);
    await openExercise(page, 'Soften and Allow');
    const arrow = await ov(page).locator('.back-btn path').getAttribute('d');
    check("the round button that leaves an exercise is drawn as a close X, not Back's arrow", arrow === 'M18 6L6 18M6 6l12 12', arrow);
    const input = ov(page).locator('.label-input');
    await input.fill('A tight band across my chest');
    await tapAfterScrolling(page, btn(page, 'I found it'));
    await input.fill('Heavy, grey');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    check('the round button still leaves at once, with nothing to answer', await ov(page).count() === 0);
    await openExercise(page, 'Soften and Allow');
    const note = ov(page).locator('.draft-note');
    const back = await ov(page).getByText('Describe it', { exact: true }).isVisible() && await input.inputValue() === 'Heavy, grey';
    check("opened again, it is at the same step with what was written, and says it carries on", back && await note.isVisible() && /where you left off/.test(await note.textContent()));
    await tapAfterScrolling(page, btn(page, 'Back'));
    check('… and the step before still has its answer', await input.inputValue() === 'A tight band across my chest');
    await page.screenshot({ path: `${OUT}/e07-soften-allow-kept-360.png` });
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, 'Soften and Allow');
    await ov(page).getByRole('button', { name: 'Start again' }).click();
    check("'Start again' clears it: the first step, empty, and the note gone", await ov(page).getByText('Locate the feeling', { exact: true }).isVisible() && await input.inputValue() === '' && await note.count() === 0);
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, 'Soften and Allow');
    check("… and stays cleared when it is opened again", await input.inputValue() === '' && await note.count() === 0);
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    // Values Compass, kept part way through, then finished: the next opening starts afresh.
    await openExercise(page, 'Values Compass');
    await ov(page).locator('.domain-card', { hasText: 'Health' }).click();
    await tapAfterScrolling(page, ov(page).getByRole('button', { name: /^Continue with/ }));
    await ov(page).locator('.intention-input').first().fill('Walk after lunch');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, 'Values Compass');
    check('Values Compass opened again keeps the area and the intention', await ov(page).locator('.intention-input').first().inputValue() === 'Walk after lunch');
    await tapAfterScrolling(page, btn(page, 'Set my compass'));
    await page.getByText('Compass set.').waitFor();
    check('reaching the end still counts the practice once', await practised(page, 'values-compass') === 1);
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, 'Values Compass');
    check('after its closing screen, it opens afresh (nothing chosen, no note)', await ov(page).locator('.domain-card.selected').count() === 0 && await ov(page).locator('.draft-note').count() === 0);
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    // An exercise opened and left without an answer opens as new, without the note.
    await openExercise(page, 'Make Room');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, 'Make Room');
    check('an exercise left with nothing written opens as new, without the note', await ov(page).locator('.draft-note').count() === 0);
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    // An answer given and taken back again is not something kept: chosen then unchosen, ticked then
    // unticked, typed then cleared, the exercise opens as new, without the note.
    const undone = [];
    const reopened = async (title, what, blank) => {
      await ov(page).locator('.back-btn').click();
      await page.waitForTimeout(150);
      await openExercise(page, title);
      const note = await ov(page).locator('.draft-note').count();
      const isBlank = await blank();
      if (note !== 0 || !isBlank) undone.push(`${what}: note ${note}, blank ${isBlank}`);
    };
    await openExercise(page, 'Values Compass');
    const health = ov(page).locator('.domain-card', { hasText: 'Health' });
    await health.click();
    await health.click();
    await reopened('Values Compass', 'Values Compass, Health chosen and unchosen', async () => await ov(page).locator('.domain-card.selected').count() === 0);
    await tapAfterScrolling(page, health);
    await tapAfterScrolling(page, ov(page).getByRole('button', { name: /^Continue with/ }));
    await ov(page).locator('.intention-input').first().fill('Walk after lunch');
    await ov(page).locator('.intention-input').first().fill('');
    await tapAfterScrolling(page, btn(page, 'Back'));
    await tapAfterScrolling(page, health);
    await reopened('Values Compass', 'Values Compass, an intention written and deleted, then back and Health unchosen', async () => await ov(page).locator('.domain-card.selected').count() === 0);
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, '5-4-3-2-1 Grounding');
    const circle = ov(page).locator('button.sense-check').first();
    await circle.click();
    await circle.click();
    await reopened('5-4-3-2-1 Grounding', '5-4-3-2-1, a circle ticked and unticked', async () => await ov(page).locator('button.sense-check[aria-pressed="true"]').count() === 0);
    const field = ov(page).locator('.sense-input').first();
    await field.fill('lamp');
    await field.fill('');
    await reopened('5-4-3-2-1 Grounding', '5-4-3-2-1, a thing typed and cleared', async () => await field.inputValue() === '');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, 'Make Room');
    const reflection = ov(page).locator('.step-reflection');
    await reflection.fill('my chest');
    await reflection.fill('');
    await tapAfterScrolling(page, ov(page).getByRole('button', { name: /^Next:/ }));
    await tapAfterScrolling(page, btn(page, 'Back'));
    await reopened('Make Room', 'Make Room, typed and cleared, a step on and back', async () =>
      await reflection.inputValue() === '' && await ov(page).locator('.step-num.current').textContent() === 'N');
    check('an answer given and taken back (chosen and unchosen, ticked and unticked, typed and cleared, a step on and back) opens as new, without the note', undone.length === 0, undone.join('; '));
    // … while one still there is kept, and said so.
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, '5-4-3-2-1 Grounding');
    await circle.click();
    await circle.click();
    await ov(page).locator('button.sense-check').nth(1).click();
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, '5-4-3-2-1 Grounding');
    check('… while a circle still ticked is kept, with the note', await ov(page).locator('.draft-note').count() === 1 &&
      await ov(page).locator('button.sense-check[aria-pressed="true"]').count() === 1 && await circle.getAttribute('aria-pressed') === 'false');
    await page.close();
  }

  check('no page errors', errors.length === 0, errors.join('; '));
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log('FAILED', e.message.split('\n')[0]); process.exit(1); });
