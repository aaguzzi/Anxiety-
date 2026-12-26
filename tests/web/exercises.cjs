const { chromium } = require('playwright');
// The Toolbox exercises: the breathing exercises open ready to start, with 'Begin' on the first
// screen at every text size up to 200% on four phones (pinned to the bottom of the screen where
// there is no room for it, in the place Pause takes over; 180px wide, with the breath-hold choice,
// the note on dizziness and the Sigh's words on what to do on that screen with it), and once
// started keep Pause and Stop on screen and in one place (at 200% too; Stop does not move sideways
// when Pause becomes Resume), with the circle, what to do now and the count in view above them in
// every phase (at 150-200% text, the count in the circle where there is no room for it under the
// words, never drawn smaller than at 100% text); their bar is one bar from before Begin to after
// Stop (the same top and height, Begin in the row Pause and Stop take and back there after Stop),
// with nothing needed under it or its fade, and the title never shown cut through; wherever their
// page scrolls before Begin, that bar is held at the bottom of the screen at every scroll position,
// so Begin turns into Pause and Stop under the finger however far the page is scrolled, and Stop
// (also after 'Go again') puts the page back where it opens, and before Begin it says the page goes
// on under it while the ACT card is wholly under it; no word of an exercise's title or a Values
// Compass area's name is split without a hyphen at large text; Make Room's questions are words above their boxes,
// in full at 200% text, and the written exercises' boxes are three lines tall at any text size; their short
// answers (a thought, a story, where a feeling is, an intention) wrap and grow, one line tall at normal size,
// the placeholder whole, and Enter adds no line (in Thought Labeling it notices the thought), and so do
// One Small Step's when and where, Grounding's things noticed and the thought for a leaf; no answer
// field of the written exercises scrolls sideways with its placeholder or a long answer;
// Leaves on a Stream shows the whole thought on its leaf; no exercise slides sideways at large text
// or on a narrow phone; a closing screen opens at its top and counts the practice as soon as it
// appears (so the round button counts it too), and at large text its Finish shows or the screen says
// it goes on below, then is held at the bottom; The Observer Self's and the Brief Body Scan's
// Continue and Back stay in one place on the screen from the first step to the last, never over a
// step's words as it opens, and a quick double tap on that Continue (real touchscreen taps 150-300ms
// apart), or on 'Begin body scan' where it comes, goes on one step, not two (700ms apart, or from the
// keyboard, two; '← Back' just after it is taken); steps can be stepped back through without
// losing what was typed; leaving part way (the round button, drawn as a close X) keeps what was
// written for the next opening, with 'Start again' on its first screen (and, once tapped, an Undo
// for 10 seconds or until a new answer), until the closing screen is reached, and an answer taken
// back again is not kept; Values Compass says why a fourth area is not chosen; Name the Story ends on
// a closing screen, and its phrase names the story as a story however it is written; a button that waits for an answer says what it needs; and every main button is
// the same navy.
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
      // The words shown before Begin (not the unseen copy keeping the room of the words once started).
      const label = await ov(page).locator('.breathing-words > .breathing-ready .breathing-phase-label').textContent();
      if (label !== 'Ready') late.push(`${title}: says '${label}' before Begin`);
      if (w === 360 && k === 1) await noteColours(page, title);
      if (w === 360 && k === 1 && title === 'Physiological Sigh') await page.screenshot({ path: `${OUT}/e01-sigh-ready-360.png` });
      await ov(page).locator('.back-btn').click();
      await page.waitForTimeout(150);
    }
    check(`${w}x${h}, ${k * 100}% text: each breathing exercise says 'Ready', with Begin (and the breath-hold choice) on the first screen`, late.length === 0, late.join('; '));
    await page.close();
  }

  // ── Begin on the first screen at every text size up to 200%, on four phones, as the exercise
  //    opens (nothing scrolled), whole and taking its own tap; where there is no room for it under
  //    the rest (200% text on a 640px phone) it is held at the bottom of the screen, in the bar
  //    Pause and Stop then use. With the layout capture's text size (multiplied as the page loads,
  //    as Android does).
  {
    const C = require('../layout/capture.cjs');
    const runs = [];
    for (const title of ['Physiological Sigh', 'Box Breathing', '4-7-8 Breathing']) {
      for (const [w, h] of [[320, 640], [360, 640], [360, 780], [412, 915]]) {
        for (const text of [1, 1.3, 1.5, 2]) runs.push({ title, w, h, text });
      }
    }
    const late = [], unpinned = [];
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      const s = C.sceneApi(c);
      const where = `${r.title} ${r.w}x${r.h} ${Math.round(r.text * 100)}%`;
      try {
        await s.load();
        await s.openExercise(r.title);
        await s.wait(400);
        const b = await s.page.evaluate(() => {
          const sc = document.querySelector('.exercise-modal .exercise-scroll');
          const v = sc.getBoundingClientRect();
          const begin = document.querySelector('.exercise-modal .breathing-start-btn');
          const r = begin.getBoundingClientRect();
          const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
          // Held: its bar at the very bottom of the screen, with the page going on under it.
          const bar = begin.closest('.breathing-controls').getBoundingClientRect();
          return {
            top: Math.round(r.top - v.top), bottom: Math.round(r.bottom - v.top), screen: Math.round(v.height), scrollTop: sc.scrollTop,
            whole: r.top >= v.top && r.bottom <= v.bottom + 0.5, ownTap: !!hit && (hit === begin || begin.contains(hit)),
            label: document.querySelector('.exercise-modal .breathing-phase-label').textContent,
            pinned: Math.abs(bar.bottom - v.bottom) <= 1 && sc.scrollHeight > sc.clientHeight,
          };
        });
        if (!b.whole || !b.ownTap || b.scrollTop !== 0 || b.label !== 'Ready') late.push(`${where}: ${JSON.stringify(b)}`);
        if (r.h === 640 && r.text === 2 && !b.pinned) unpinned.push(where);
      } catch (e) {
        late.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("100-200% text at 320x640, 360x640, 360x780 and 412x915: each breathing exercise opens with Begin whole on the first screen, taking its own tap", late.length === 0, late.slice(0, 4).join('; '));
    check('… at 200% text on a 640px phone, where the exercise lays it out below the screen, by being pinned to its bottom', unpinned.length === 0, unpinned.join('; '));
  }

  // ── Before Begin, all there is to choose and read to start is on the first screen with it, as the
  //    exercise opens: 'Skip the breath-holds' (whole, its box taking its own tap) with the note on
  //    dizziness under it, and the Physiological Sigh's words on what to do, all in Begin's bar, which
  //    is pinned to the bottom of the screen where the exercise lays them out below it. Begin is 180px
  //    wide at every text size. Where the bar is pinned, the scroll area keeps the bar's height free at
  //    its bottom (so what is focused is brought into view above it, never under it), and moving
  //    between the choice and Begin with a keyboard scrolls nothing. With the layout capture's text
  //    size, at 100-200% on five phones.
  {
    const C = require('../layout/capture.cjs');
    const runs = [];
    for (const title of ['Box Breathing', '4-7-8 Breathing', 'Physiological Sigh']) {
      for (const [w, h] of [[320, 570], [320, 640], [360, 568], [360, 640], [412, 915]]) {
        for (const text of [1, 1.3, 1.5, 2]) runs.push({ title, w, h, text });
      }
    }
    const hidden = [], wide = [], room = [], scrolled = [];
    let pinnedRuns = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      const s = C.sceneApi(c);
      const where = `${r.title} ${r.w}x${r.h} ${Math.round(r.text * 100)}%`;
      try {
        await s.load();
        await s.openExercise(r.title);
        await s.wait(400);
        const m = await s.page.evaluate(sigh => {
          const sc = document.querySelector('.exercise-modal .exercise-scroll');
          const v = sc.getBoundingClientRect();
          const begin = [...sc.querySelectorAll('button')].find(b => b.textContent.trim() === 'Begin');
          const bar = begin.parentElement;
          const box = sc.querySelector('input[type="checkbox"]');
          const note = box && document.getElementById(box.getAttribute('aria-describedby'));
          const words = [...sc.querySelectorAll('p')].find(p => p.textContent.trim() === sigh);
          // Whole on the screen, and what is drawn at its middle is it (for the box, it or its label).
          const seen = el => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            const own = !!hit && (hit === el || el.contains(hit) || [...(el.labels || [])].some(l => l.contains(hit)));
            return r.top >= v.top - 0.5 && r.bottom <= v.bottom + 0.5 && own;
          };
          const label = box && box.labels[0];
          // Pinned: its bar held at the very bottom of the screen, with the page going on under it.
          const pinned = Math.abs(bar.getBoundingClientRect().bottom - v.bottom) <= 1 && sc.scrollHeight > sc.clientHeight;
          return {
            scrollTop: sc.scrollTop, pinned, width: begin.getBoundingClientRect().width,
            begin: seen(begin), box: box ? seen(box) : null, label: label ? seen(label) : null,
            note: note ? seen(note) : null, words: words ? seen(words) : null,
            pad: parseFloat(getComputedStyle(sc).scrollPaddingBottom) || 0, barHeight: bar.offsetHeight,
          };
        }, 'Two breaths in through your nose, then one long breath out.');
        const sigh = r.title === 'Physiological Sigh';
        const missing = [];
        if (m.scrollTop !== 0) missing.push(`opened scrolled ${m.scrollTop}px`);
        if (!m.begin) missing.push('Begin');
        if (!sigh && !m.box) missing.push("'Skip the breath-holds' box");
        if (!sigh && !m.label) missing.push("its words");
        if (!sigh && !m.note) missing.push('the note on dizziness');
        if (sigh && !m.words) missing.push('the words on what to do');
        if (missing.length) hidden.push(`${where}${m.pinned ? ' (pinned)' : ''}: ${missing.join(', ')}`);
        if (Math.abs(m.width - 180) > 0.5) wide.push(`${where}: ${m.width}`);
        if (m.pinned) {
          pinnedRuns++;
          if (Math.abs(m.pad - m.barHeight) > 1) room.push(`${where}: keeps ${m.pad}px for a ${m.barHeight}px bar`);
          // With a keyboard: to Begin, back to the choice before it, and on to Begin again.
          const at = () => s.page.evaluate(() => {
            const sc = document.querySelector('.exercise-modal .exercise-scroll');
            const a = document.activeElement;
            return { st: sc.scrollTop, on: a.tagName === 'INPUT' ? 'box' : a.textContent.trim() };
          });
          const moves = [];
          await s.btn('Begin', s.ov()).focus();
          await s.wait(100);
          moves.push(await at());
          if (!sigh) {
            for (const key of ['Shift+Tab', 'Tab']) {
              await s.page.keyboard.press(key);
              await s.wait(120);
              moves.push(await at());
            }
          }
          const expected = sigh ? ['Begin'] : ['Begin', 'box', 'Begin'];
          if (moves.some((x, i) => x.st !== 0 || x.on !== expected[i])) scrolled.push(`${where}: ${JSON.stringify(moves)}`);
        }
      } catch (e) {
        hidden.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("100-200% text at 320x570, 320x640, 360x568, 360x640 and 412x915: before Begin, 'Skip the breath-holds' (its box taking its own tap) and the note on dizziness, and the Physiological Sigh's words on what to do, are whole on the first screen with Begin, pinned with it where it is pinned", hidden.length === 0 && pinnedRuns >= 6, [`${pinnedRuns} pinned`, ...hidden.slice(0, 4)].join('; '));
    check('… Begin is 180px wide at every text size', wide.length === 0, wide.slice(0, 4).join('; '));
    check("… where Begin's bar is pinned, the scroll area keeps the bar's height free at its bottom", room.length === 0, room.slice(0, 4).join('; '));
    check('… and moving to Begin and the breath-hold choice with a keyboard scrolls nothing', scrolled.length === 0, scrolled.slice(0, 3).join('; '));
  }

  // ── Once started, Pause and Stop are on screen without scrolling, take their own taps, and stay in
  //    one place from breath to breath and when paused (Resume where Pause was, and Stop beside it
  //    where it was: Pause is as wide as Resume)
  for (const [w, h, k] of [[360, 640, 1], [360, 640, 1.3], [320, 640, 1.3], [360, 640, 2], [320, 640, 2], [412, 915, 2]]) {
    const page = await open(browser, w, h, errors);
    const off = [], moved = [], sideways = [];
    for (const title of ['Physiological Sigh', 'Box Breathing', '4-7-8 Breathing']) {
      await openExercise(page, title, k);
      await tapAfterScrolling(page, btn(page, 'Begin'));
      await page.waitForTimeout(100);
      await zoom(page, k); // what starting brought (Pause, Stop, the count) at the same text size
      await page.evaluate(() => { window.__speed = 6; });
      const spots = new Set(), stops = new Set();
      for (let i = 0; i < 12; i++) {
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => {
          const sc = document.querySelector('.exercise-modal .exercise-scroll').getBoundingClientRect();
          return ['.btn-secondary', '.btn-ghost'].map(sel => {
            const el = document.querySelector(`.exercise-modal .breathing-controls ${sel}`);
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            return { name: el.textContent, top: Math.round(r.top), left: Math.round(r.left), seen: r.top >= sc.top && r.bottom <= sc.bottom + 0.5 && !!hit && (hit === el || el.contains(hit)) };
          });
        });
        if (m.some(b => !b.seen)) off.push(`${title}: ${JSON.stringify(m)}`);
        spots.add(m[0].top);
        stops.add(m[1].left);
        if (i === 7) await ov(page).locator('.breathing-controls .btn-secondary').tap(); // Pause
      }
      await page.evaluate(() => { window.__speed = 1; });
      const resumed = await btn(page, 'Resume').count();
      if (spots.size > 1) moved.push(`${title}: ${[...spots].join(', ')}`);
      if (stops.size > 1 || resumed !== 1) sideways.push(`${title}: Stop's left ${[...stops].join(', ')}${resumed !== 1 ? ', no Resume' : ''}`);
      if (w === 360 && k === 2 && title === 'Physiological Sigh') await page.screenshot({ path: `${OUT}/e05-sigh-running-360-200.png` });
      await ov(page).locator('.back-btn').click();
      await page.waitForTimeout(150);
    }
    check(`${w}x${h}, ${k * 100}% text: once started, Pause and Stop are on screen and take their own taps`, off.length === 0, off.slice(0, 3).join('; '));
    check(`${w}x${h}, ${k * 100}% text: Pause stays in one place from breath to breath, and Resume is where Pause was`, moved.length === 0, moved.join('; '));
    check(`${w}x${h}, ${k * 100}% text: Stop's left edge stays where it was when Pause becomes Resume`, sideways.length === 0, sideways.join('; '));
    await page.close();
  }

  // ── Once started, at every phase of a whole cycle and when paused: the circle (from its top), what
  //    to do now and the count (in the circle where there is no room under the words, inside the
  //    ring around it at rest, and never drawn smaller than at 100% text), and the Sigh's
  //    instructions, together in view above Pause and Stop, which stay in one place. With the
  //    layout capture's text size (multiplied as the page loads, as Android does, so scroll positions
  //    are kept), whether Begin was tapped after scrolling down to where the exercise lays it out
  //    (under the breath-hold choice) or activated where it was (TalkBack).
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
      const inRing = !count.closest('.breathing-phase');
      // In the circle: inside the ring around it at rest (120px, the Sigh's 100px) as drawn, at the
      // ring's zoom, 2px clear of its 2px line.
      const zoom = parseFloat(getComputedStyle(wrap).zoom) || 1;
      const rest = (wrap.classList.contains('sigh-ring-wrap') ? 100 : 120) * zoom - 4 + 0.5;
      const c = count.getBoundingClientRect();
      // Its size at 100% text: one line (line-height 1) of its font size before the text size.
      const normal = parseFloat(getComputedStyle(count).fontSize) / (window.__textScale || 1);
      return {
        label: q('.breathing-phase-label').textContent,
        ringTop: wrap.getBoundingClientRect().top >= view.top - 1,
        words: whole('.breathing-phase-label-box') && (!q('.breathing-phase-detail-box') || whole('.breathing-phase-detail-box')),
        count: whole('.breathing-countdown') && (!inRing || (c.height <= rest && c.width <= rest)),
        countSize: [Math.round(c.height), normal],
        inRing,
        stop: Math.round(q('.breathing-controls .btn-ghost').getBoundingClientRect().left),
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
    const hidden = [], moved = [], scrolledAtSmall = [], smaller = [];
    let inRingSeen = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      const s = C.sceneApi(c);
      const where = `${r.title} ${r.w}x${r.h} ${Math.round(r.text * 100)}%${r.scrolled ? ' (Begin scrolled to)' : ''}`;
      try {
        await s.load();
        await s.openExercise(r.title);
        await s.wait(400);
        if (r.scrolled) {
          // Down to where the exercise lays Begin out (its bar is pinned in view before that), as
          // a person reading the breath-hold choice does, then a tap.
          await s.page.evaluate(() => {
            const sc = document.querySelector('.exercise-modal .exercise-scroll');
            const scene = document.querySelector('.exercise-modal .breathing-scene');
            sc.scrollTop += Math.max(0, scene.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom);
          });
          await tapAfterScrolling(s.page, s.btn('Begin', s.ov()));
        } else await s.btn('Begin', s.ov()).evaluate(e => e.click());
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
          if (m.countSize[0] < m.countSize[1] - 0.5) smaller.push(`${where}, ${m.label}${m.inRing ? ' (in the circle)' : ''}: ${m.countSize[0]}px, ${m.countSize[1]}px at 100%`);
          if (m.inRing) inRingSeen++;
          spots.add(`${m.bar.join('-')} stop ${m.stop}`);
          if (r.still && m.scrollTop !== 0) scrolledAtSmall.push(`${where}: ${m.scrollTop}`);
          await s.ticks({ frozen: false, scale: 8 });
          await s.until(lab => document.querySelector('.exercise-modal .breathing-phase-label').textContent !== lab, want[i], 20000);
        }
        await s.ticks({ frozen: true });
        await s.btn('Pause', s.ov()).evaluate(e => e.click());
        await s.wait(150);
        const p = await s.page.evaluate(look);
        if (!p.ringTop || !p.words || !p.barSeen) hidden.push(`${where}, paused: ${JSON.stringify(p)}`);
        spots.add(`${p.bar.join('-')} stop ${p.stop}`);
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
    check('… where there is no room for the count under the words (the Sigh at 200% on 640px), it is in the circle, inside the ring around it at rest', inRingSeen > 0, `${inRingSeen} phases`);
    check('… the count is never drawn smaller than at 100% text, in the circle or under the words', smaller.length === 0, smaller.slice(0, 4).join('; '));
    check('… and Pause and Stop stay in one place through the cycle and when paused (Stop not moving sideways)', moved.length === 0, moved.join('; '));
    check('at 100% and 130% text, starting does not scroll the exercise (all of it was already in view)', scrolledAtSmall.length === 0, scrolledAtSmall.join('; '));
  }

  // ── One bar for Begin, and then for Pause and Stop, from before Begin to after Stop, at 100-200%
  //    text on four phones and at 200% on two short ones (with the layout capture's text size):
  //    drawn at the same top and the same height before Begin, in every phase of a whole cycle,
  //    paused and after Stop; Begin in the row Pause and Stop then take (the same top and height,
  //    centred where they are centred), and back in the same place after Stop. Nothing the bar's
  //    fade reaches over: before Begin, what is needed to start (the breath-hold choice and its
  //    note, the Sigh's words on what to do); once started and paused, the breath's name, what to do
  //    now, the count and how far through ('Cycle 1 of 4'), all in view between the top of the
  //    screen and the fade above the bar. The title and the subtitle are never shown cut through
  //    their lines, before Begin, once started, paused or after Stop (at large text they may be
  //    scrolled wholly out of view once started).
  {
    const C = require('../layout/capture.cjs');
    const PHASES = {
      'Box Breathing': ['Breathe in', 'Hold', 'Breathe out', 'Hold'],
      '4-7-8 Breathing': ['Breathe in', 'Hold', 'Breathe out slowly'],
      'Physiological Sigh': ['First inhale', 'Top-up inhale', 'Long exhale'],
    };
    // The screen as it is now: the bar, its buttons, and each line of the words against the top of
    // the screen and the top of the bar's fade.
    const snap = () => {
      const q = sel => document.querySelector(`.exercise-modal ${sel}`);
      const sc = q('.exercise-scroll');
      const view = sc.getBoundingClientRect();
      const bar = q('.breathing-controls');
      const b = bar.getBoundingClientRect();
      const fadeTop = Math.min(b.top, view.bottom) - (parseFloat(getComputedStyle(bar, '::before').height) || 0);
      const R = x => Math.round(x);
      const rect = el => { if (!el) return null; const r = el.getBoundingClientRect(); return [R(r.left), R(r.top), R(r.right), R(r.bottom)]; };
      const button = name => [...bar.querySelectorAll('button')].find(x => x.textContent.trim() === name);
      // The lines of an element's text, as drawn (each line once, less what a box around it that
      // clips what overflows it leaves out: the subtitle where it is not shown).
      const lines = el => {
        const out = [];
        if (!el) return out;
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (!n.textContent.trim() || getComputedStyle(n.parentElement).visibility === 'hidden') continue;
          const clips = [];
          for (let a = n.parentElement; a && a !== sc; a = a.parentElement) if (getComputedStyle(a).overflowY !== 'visible') clips.push(a.getBoundingClientRect());
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) {
            const t = Math.max(r.top, ...clips.map(c => c.top)), bt = Math.min(r.bottom, ...clips.map(c => c.bottom));
            if (r.width >= 1 && bt - t >= 1 && !out.some(o => Math.abs(o[0] - t) < 1)) out.push([t, bt]);
          }
        }
        return out;
      };
      // Whole between the top of the screen and the bar's fade (1px for rounding).
      const clear = el => { const ls = lines(el); return ls.length > 0 && ls.every(([t, bt]) => t >= view.top - 1 && bt <= fadeTop + 1); };
      const words = q('.breathing-words > :is(.breathing-ready, .breathing-running)');
      const shown = sel => words && words.querySelector(sel);
      const count = [...document.querySelectorAll('.exercise-modal .breathing-countdown')].find(e => !e.closest('.breathing-words-room, .breathing-count-probe'));
      const c = count && count.getBoundingClientRect();
      // Cut: a line partly above the top of the screen.
      const cut = el => lines(el).some(([t, bt]) => t < view.top - 1 && bt > view.top + 1);
      return {
        bar: [R(b.top), R(b.height)],
        begin: rect(button('Begin')), pause: rect(bar.querySelector('.btn-secondary')), stop: rect(button('Stop')),
        need: [...(words ? words.querySelectorAll('.breathing-need') : [])].map(clear),
        name: clear(shown('.breathing-phase-label')), detail: shown('.breathing-phase-detail') ? clear(shown('.breathing-phase-detail')) : null,
        cycle: clear(shown('.breathing-cycle-info')),
        count: !!c && c.top >= view.top - 1 && c.bottom <= fadeTop + 1,
        cut: [cut(q('.exercise-title')) && 'title', cut(q('.exercise-subtitle')) && 'subtitle'].filter(Boolean),
      };
    };
    const runs = [];
    for (const title of Object.keys(PHASES)) {
      for (const [w, h] of [[320, 640], [360, 640], [360, 780], [412, 915]]) {
        for (const text of [1, 1.3, 1.5, 2]) runs.push({ title, w, h, text });
      }
      runs.push({ title, w: 320, h: 570, text: 2 }, { title, w: 360, h: 568, text: 2 });
    }
    const moved = [], row = [], back = [], covered = [], cut = [];
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      const s = C.sceneApi(c);
      const where = `${r.title} ${r.w}x${r.h} ${Math.round(r.text * 100)}%`;
      try {
        await s.load();
        await s.openExercise(r.title);
        // (Begin can come where the exercise's card was tapped, as at 360x780: a tap there within
        // STEP_AGAIN_MS of that one is held, so it comes well after.)
        await s.wait(600);
        const shots = [['before Begin', await s.page.evaluate(snap)]];
        const first = shots[0][1];
        if (!first.need.length || first.need.some(x => !x)) covered.push(`${where}, before Begin: what is needed to start`);
        // A person's tap on Begin where it is drawn.
        await s.btn('Begin', s.ov()).tap();
        const want = PHASES[r.title];
        for (let i = 0; i < want.length; i++) {
          await s.ticks({ frozen: false, scale: 8 });
          await s.until(lab => {
            const l = document.querySelector('.exercise-modal .breathing-words > .breathing-running .breathing-phase-label');
            const n = [...document.querySelectorAll('.exercise-modal .breathing-countdown')].find(e => !e.closest('.breathing-words-room'));
            return l && l.textContent === lab && n && !n.classList.contains('is-hidden');
          }, want[i], 20000);
          await s.ticks({ frozen: true });
          await s.wait(150);
          shots.push([want[i], await s.page.evaluate(snap)]);
          await s.ticks({ frozen: false, scale: 8 });
          await s.until(lab => document.querySelector('.exercise-modal .breathing-words > .breathing-running .breathing-phase-label').textContent !== lab, want[i], 20000);
        }
        await s.ticks({ frozen: true });
        await s.btn('Pause', s.ov()).tap();
        await s.wait(150);
        shots.push(['paused', await s.page.evaluate(snap)]);
        await s.btn('Stop', s.ov()).tap();
        await s.wait(400);
        shots.push(['after Stop', await s.page.evaluate(snap)]);
        for (const [when, m] of shots) {
          if (m.bar[0] !== first.bar[0] || m.bar[1] !== first.bar[1]) moved.push(`${where}, ${when}: bar at ${m.bar.join('+')}, ${first.bar.join('+')} before Begin`);
          if (m.cut.length) cut.push(`${where}, ${when}: ${m.cut.join(', ')}`);
          if (when === 'after Stop' && first.begin.some((x, i) => Math.abs(x - m.begin[i]) > 1)) back.push(`${where}: Begin at ${m.begin}, ${first.begin} before`);
          if (m.pause) {
            // Begin in the row Pause and Stop take: the same top and height, centred where they are.
            const [bl, bt, br, bb] = first.begin, [pl, pt, , pb] = m.pause, [, st, sr, sb] = m.stop;
            if (Math.abs(bt - pt) > 1 || Math.abs(bb - pb) > 1 || Math.abs(bt - st) > 1 || Math.abs(bb - sb) > 1 || Math.abs((bl + br) - (pl + sr)) > 2) row.push(`${where}, ${when}: Begin ${first.begin}, Pause ${m.pause}, Stop ${m.stop}`);
            const hidden = ['name', 'detail', 'count', 'cycle'].filter(k => m[k] === false && !(k === 'count' && when === 'paused'));
            if (hidden.length) covered.push(`${where}, ${when}: ${hidden.join(', ')}`);
          }
        }
        if (r.title === 'Physiological Sigh' && r.w === 360 && r.h === 640 && r.text === 2) await s.page.screenshot({ path: `${OUT}/e05c-sigh-stopped-360-200.png` });
      } catch (e) {
        covered.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check('100-200% text at 320x640, 360x640, 360x780 and 412x915, and 200% at 320x570 and 360x568: the breathing exercises\' bar is drawn at the same top and height before Begin, in every phase, paused and after Stop', moved.length === 0, moved.slice(0, 4).join('; '));
    check('… Begin is in the row Pause and Stop take (same top and height, centred where they are)', row.length === 0, row.slice(0, 4).join('; '));
    check('… and is back in the same place after Stop', back.length === 0, back.slice(0, 4).join('; '));
    check("… nothing is under the bar or its fade: before Begin what is needed to start; once started and paused the breath's name, what to do now, the count and how far through", covered.length === 0, covered.slice(0, 4).join('; '));
    check('… and the title and subtitle are never shown cut through their lines, before Begin, once started, paused or after Stop', cut.length === 0, cut.slice(0, 4).join('; '));
  }

  // ── Begin, Pause and Stop under the same finger at every scroll position, and Stop back where the
  //    exercise opens. At 100-200% text on four phones (and at 200% on three short ones, one of
  //    which opens scrolled by whole lines of the title), with the layout capture's text size:
  //    wherever the page scrolls at all before Begin (the ACT card under the exercise), the bar is
  //    held at the very bottom of the screen as it opens, scrolled half way and scrolled to the end;
  //    where nothing scrolls, it is under the words as it always was. Begin tapped where it is
  //    drawn, scrolled to the top and scrolled to the end (having read the ACT card), is in the same
  //    place each time, and turns into Pause and Stop in its place (the same top and height, centred
  //    where they are centred), with the exercise shown as when it is started from where it opens
  //    (the circle from its top in view); Stop puts Begin back in that place and the page where it
  //    opens. After the closing screen's 'Go again' (scrolled to, as a person does), Pause and Stop
  //    are in that place too, shown the same way, and Stop puts the page back where it opens, the
  //    title where it was. Before Begin, wherever the bar is held at the bottom, the page says it
  //    goes on under the bar while the ACT card is wholly under it (the line along the bar's top and
  //    the down arrow of a screen's main action held over its words, data-more="under", the arrow in
  //    the right-hand margin, clear of every word), and not once any of the card is in view above
  //    the bar (scrolled to it, or to the end), nor once started; Stop brings it back; where nothing
  //    scrolls, it is never shown.
  {
    const C = require('../layout/capture.cjs');
    const look = () => {
      const sc = document.querySelector('.exercise-modal .exercise-scroll');
      const v = sc.getBoundingClientRect();
      const bar = sc.querySelector('.breathing-controls');
      const R = x => Math.round(x - v.top);
      const rect = el => { if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.left), R(r.top), Math.round(r.right), R(r.bottom)]; };
      const button = name => [...bar.querySelectorAll('button')].find(x => x.textContent.trim() === name);
      const title = sc.querySelector('.exercise-title').getBoundingClientRect();
      // The 'goes on under the bar' cue on the breathing bar: whether it is set, whether the ACT card is
      // wholly under the bar (none of it above the bar's top), and what is wrong with how it is drawn:
      // the line along the bar's top and the arrow (in the screen's right-hand 24px margin, above the
      // bar, over no word), the same as a screen's main action's (MainAction).
      const cue = () => {
        const card = sc.querySelector('.exercise-rationale').getBoundingClientRect();
        const b = bar.getBoundingClientRect();
        const on = bar.getAttribute('data-more') === 'under';
        const bad = [];
        if (on) {
          const cs = getComputedStyle(bar), a = getComputedStyle(bar, '::after');
          // The line: 1px of --more-line along the bar's top, inside it.
          const probe = document.createElement('i');
          probe.style.color = 'var(--more-line)';
          document.body.appendChild(probe);
          const line = getComputedStyle(probe).color;
          probe.remove();
          if (!cs.boxShadow.includes(`${line} 0px 1px 0px`) || !/inset/.test(cs.boxShadow)) bad.push(`line ${cs.boxShadow}, not ${line} along its top`);
          const w = parseFloat(a.width), right = parseFloat(a.right), bottom = parseFloat(a.bottom);
          if (a.content === 'none' || !(w >= 10)) bad.push(`arrow ${a.content} ${a.width}`);
          // Turned 45 degrees: as wide and as tall as its diagonal, about its middle.
          const half = w * Math.SQRT1_2, cx = b.right - right - w / 2, cy = b.bottom - bottom - w / 2;
          const box = { left: cx - half, right: cx + half, top: cy - half, bottom: cy + half };
          if (box.right > v.right + 0.5 || box.left < v.right - 24 - 0.5) bad.push(`arrow ${Math.round(box.left)}-${Math.round(box.right)}, outside the right-hand margin ${Math.round(v.right - 24)}-${Math.round(v.right)}`);
          if (box.bottom > b.top + 0.5 || box.top < v.top) bad.push(`arrow ${Math.round(box.top)}-${Math.round(box.bottom)} not just above the bar's top ${Math.round(b.top)}`);
          const range = document.createRange();
          const tw = document.createTreeWalker(sc, NodeFilter.SHOW_TEXT);
          while (tw.nextNode()) {
            const n = tw.currentNode, el = n.parentElement;
            if (!n.textContent.trim() || bar.contains(el) || getComputedStyle(el).visibility !== 'visible') continue;
            range.selectNodeContents(n);
            for (const r of range.getClientRects()) {
              if (r.width > 0 && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top) bad.push(`arrow over '${n.textContent.trim().slice(0, 20)}'`);
            }
          }
        }
        return { on, under: card.top > b.top - 0.5, cardTop: Math.round(card.top - v.top), barTop: Math.round(b.top - v.top), bad };
      };
      return {
        scroll: Math.round(sc.scrollTop), max: sc.scrollHeight - sc.clientHeight, screen: Math.round(v.height),
        bar: rect(bar), inScene: !!bar.closest('.breathing-scene'),
        begin: rect(button('Begin')), pause: rect(bar.querySelector('.btn-secondary')), stop: rect(button('Stop')),
        ringTop: R(sc.querySelector('.breathing-ring-wrap').getBoundingClientRect().top), title: [R(title.top), R(title.bottom)],
        cue: cue(),
      };
    };
    const to = (page, where) => page.evaluate(where => {
      const sc = document.querySelector('.exercise-modal .exercise-scroll');
      sc.scrollTop = where === 'end' ? sc.scrollHeight : where === 'half' ? (sc.scrollHeight - sc.clientHeight) / 2 : 0;
    }, where);
    const same = (a, b) => !!a && !!b && a.every((x, i) => Math.abs(x - b[i]) <= 1);
    // Begin's row: Pause and Stop at its top and height, centred where it is centred.
    const inRow = (begin, m) => {
      if (!m.pause || !m.stop) return false;
      const [bl, bt, br, bb] = begin, [pl, pt, , pb] = m.pause, [, st, sr, sb] = m.stop;
      return Math.abs(bt - pt) <= 1 && Math.abs(bb - pb) <= 1 && Math.abs(bt - st) <= 1 && Math.abs(bb - sb) <= 1 && Math.abs((bl + br) - (pl + sr)) <= 2;
    };
    const runs = [];
    for (const title of ['Box Breathing', '4-7-8 Breathing', 'Physiological Sigh']) {
      for (const [w, h] of [[320, 640], [360, 640], [360, 780], [412, 915]]) {
        for (const text of [1, 1.3, 1.5, 2]) runs.push({ title, w, h, text });
      }
      runs.push({ title, w: 320, h: 570, text: 2 }, { title, w: 360, h: 568, text: 2 }, { title, w: 300, h: 600, text: 2 });
    }
    const unheld = [], moved = [], notBack = [], shown = [], again = [], cues = [];
    let held = 0, still = 0, lifted = 0, cued = 0, uncued = 0;
    // The cue as it should be: set exactly while the ACT card is wholly under the bar held at the
    // bottom before Begin (`idle`), and drawn as it should be.
    const cueRight = (where, m, idle) => {
      const want = idle && m.max > 0 && m.cue.under;
      if (m.cue.on !== want) cues.push(`${where}: the cue ${m.cue.on ? 'shown' : 'not shown'}, the ACT card's top at ${m.cue.cardTop}, the bar's at ${m.cue.barTop}${idle ? '' : ', started'}`);
      for (const b of m.cue.bad) cues.push(`${where}: ${b}`);
      if (m.cue.on) cued++;
      else if (idle && m.max > 0) uncued++;
    };
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      const s = C.sceneApi(c);
      const where = `${r.title} ${r.w}x${r.h} ${Math.round(r.text * 100)}%`;
      try {
        await s.load();
        await s.openExercise(r.title);
        await s.wait(400);
        const o = await s.page.evaluate(look);
        if (o.scroll > 0) lifted++;
        cueRight(`${where}, as it opens`, o, true);
        if (o.max > 0 && !o.cue.on && o.cue.under) cues.push(`${where}: as it opens, the page goes on under the bar with nothing to say so`);
        // Where the page scrolls, the bar is at the bottom of the screen at every scroll position.
        if (o.max > 0) {
          held++;
          // Scrolled a little (the card still under the bar), to just where it comes up from under
          // the bar, half way and to the end.
          const comes = o.scroll + Math.max(0, o.cue.cardTop - o.cue.barTop);
          for (const [pos, at] of [['a little', o.scroll + 20], ['where the card comes up', comes - 1], ['just past it', comes + 2]]) {
            if (at > o.max || at < 0) continue;
            await s.page.evaluate(at => { document.querySelector('.exercise-modal .exercise-scroll').scrollTop = at; }, at);
            await s.wait(80);
            cueRight(`${where}, scrolled ${pos} (${at})`, await s.page.evaluate(look), true);
          }
          for (const pos of ['half', 'end']) {
            await to(s.page, pos);
            await s.wait(80);
            const m = await s.page.evaluate(look);
            if (!same(m.bar, o.bar) || Math.abs(m.bar[3] - m.screen) > 1) unheld.push(`${where}: bar at ${o.bar} as it opens, ${m.bar} scrolled to ${pos} (${m.scroll}), the screen ${m.screen} high`);
            cueRight(`${where}, scrolled to the ${pos}`, m, true);
            if (pos === 'end' && m.cue.on) cues.push(`${where}: scrolled to the end, the cue still shown`);
          }
          if (Math.abs(o.bar[3] - o.screen) > 1) unheld.push(`${where}: the page scrolls ${o.max}px, the bar at ${o.bar} as it opens, the screen ${o.screen} high`);
        } else {
          still++;
          if (!o.inScene) unheld.push(`${where}: nothing scrolls, but the bar is not under the words`);
        }
        let started = null;
        for (const pos of ['top', 'end']) {
          await to(s.page, pos === 'top' ? 'start' : 'end');
          await s.wait(100);
          const a = await s.page.evaluate(look);
          if (!same(a.begin, o.begin)) moved.push(`${where}, scrolled to the ${pos}: Begin at ${a.begin}, ${o.begin} as it opens`);
          await s.btn('Begin', s.ov()).tap();
          await s.wait(250);
          const b = await s.page.evaluate(look);
          cueRight(`${where}, started scrolled to the ${pos}`, b, false);
          if (!inRow(a.begin, b)) moved.push(`${where}, Begin tapped scrolled to the ${pos}: Begin ${a.begin}, then Pause ${b.pause}, Stop ${b.stop}`);
          if (b.ringTop < -1) shown.push(`${where}, started scrolled to the ${pos}: the circle's top at ${b.ringTop}`);
          if (started === null) started = b.scroll;
          else if (Math.abs(b.scroll - started) > 1) shown.push(`${where}, started scrolled to the end: shown at ${b.scroll}, at ${started} started from where it opens`);
          await s.btn('Stop', s.ov()).tap();
          await s.wait(250);
          const e = await s.page.evaluate(look);
          cueRight(`${where}, stopped, started scrolled to the ${pos}`, e, true);
          if (e.cue.on !== o.cue.on) cues.push(`${where}, stopped, started scrolled to the ${pos}: the cue ${e.cue.on ? 'shown' : 'not shown'}, ${o.cue.on ? 'shown' : 'not shown'} as it opens`);
          if (!same(e.begin, o.begin) || Math.abs(e.scroll - o.scroll) > 1) notBack.push(`${where}, started scrolled to the ${pos}: after Stop Begin at ${e.begin} and the page at ${e.scroll}; ${o.begin} and ${o.scroll} as it opens`);
        }
        // To the end, and 'Go again' from the closing screen.
        await s.btn('Begin', s.ov()).tap();
        await s.ticks({ frozen: false, scale: 40 });
        await s.text('Nicely done.', 30000);
        await s.ticks({ frozen: true, scale: 1 });
        await s.wait(300);
        const go = s.btn('Go again', s.ov());
        await go.evaluate(el => {
          const sc = el.closest('.exercise-scroll'), v = sc.getBoundingClientRect(), b = el.getBoundingClientRect();
          if (b.bottom > v.bottom) sc.scrollTop += b.bottom - v.bottom + 4;
        });
        await s.wait(100);
        await go.tap();
        await s.wait(300);
        const g = await s.page.evaluate(look);
        if (!inRow(o.begin, g)) again.push(`${where}, after Go again: Pause ${g.pause}, Stop ${g.stop}; Begin was at ${o.begin}`);
        if (g.ringTop < -1 || Math.abs(g.scroll - started) > 1) again.push(`${where}, after Go again: shown at ${g.scroll} (the circle's top at ${g.ringTop}), at ${started} started from where it opens`);
        await s.btn('Stop', s.ov()).tap();
        await s.wait(300);
        const e = await s.page.evaluate(look);
        if (!same(e.begin, o.begin) || Math.abs(e.scroll - o.scroll) > 1 || !same(e.title, o.title)) again.push(`${where}, Go again then Stop: Begin at ${e.begin}, the page at ${e.scroll}, the title at ${e.title}; ${o.begin}, ${o.scroll} and ${o.title} as it opens`);
        if (r.title === 'Box Breathing' && r.w === 360 && r.h === 640 && r.text === 2) await s.page.screenshot({ path: `${OUT}/e05d-box-again-stopped-360-200.png` });
        if (r.title === 'Box Breathing' && r.w === 360 && r.h === 640 && r.text === 1) {
          await to(s.page, 'start');
          await s.wait(100);
          await s.page.screenshot({ path: `${OUT}/e05e-box-card-under-cue-360.png` });
        }
      } catch (e) {
        moved.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check(`100-200% text at 320x640, 360x640, 360x780 and 412x915, and 200% at 320x570, 360x568 and 300x600: wherever a breathing exercise's page scrolls before Begin, its bar is held at the bottom of the screen at every scroll position; where nothing scrolls, it is under the words`,
      unheld.length === 0 && held >= 40 && still >= 6, [`${held} held, ${still} still`, ...unheld.slice(0, 4)].join('; '));
    check('… Begin is in the same place scrolled to the top and to the end, and turns into Pause and Stop in its place either way', moved.length === 0, moved.slice(0, 4).join('; '));
    check('… started from the end of the page, it is shown as when started from where it opens (the circle from its top in view)', shown.length === 0, shown.slice(0, 4).join('; '));
    check('… Stop puts Begin back in its place and the page where it opens, however it was scrolled', notBack.length === 0, notBack.slice(0, 4).join('; '));
    check("… after the closing screen's 'Go again', Pause and Stop are in Begin's place, and Stop puts the page back where it opens (also where it opens scrolled by whole lines of the title)", again.length === 0 && lifted > 0, [`${lifted} opened lifted`, ...again.slice(0, 4)].join('; '));
    check("… before Begin, where the bar is held at the bottom, the page says it goes on under the bar (its line and down arrow, in the right-hand margin over no word) while the ACT card is wholly under it, as it opens and scrolled a little; not once any of the card is above the bar, nor once started; back after Stop; never where nothing scrolls",
      cues.length === 0 && cued >= 40, [`${cued} cued, ${uncued} held with the card in view`, ...cues.slice(0, 4)].join('; '));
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
    // The words shown (not the unseen copy keeping the room of the words before Begin).
    const said = ov(page).locator('.breathing-words > .breathing-running .breathing-phase-label');
    const paused = await said.textContent();
    await btn(page, 'Resume').tap();
    const resumed = await said.textContent();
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

    // Each region opens at its start (its progress and 'N of 7'), or with the region's words from
    // their start on the screen, from the third region on where the one before opened (every region
    // where the room of the longest is: see The Observer Self and the Brief Body Scan below).
    // Continue takes no tap again just after one, nor just as the first region comes (STEP_AGAIN_MS:
    // see the double taps below), so each region is given a moment.
    await openExercise(page, 'Brief Body Scan', k);
    await tapAfterScrolling(page, btn(page, 'Begin body scan'));
    let was = null;
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(500);
      await zoom(page, k);
      await tapAfterScrolling(page, btn(page, 'Continue'));
      const step = await place(page, '.exercise-modal .exercise-scroll > :last-child');
      const words = await place(page, '.exercise-modal .steady-words-now');
      const now = await page.evaluate(() => document.querySelector('.exercise-modal .exercise-scroll').scrollTop);
      if (step.top < 0 && !(words.top >= 0 && (was === null || Math.abs(now - was) < 1))) hidden.push(`Body Scan region ${i + 2} opened ${-step.top}px below its start (its words at ${words.top}-${words.bottom}, scrolled ${now} after ${was})`);
      was = now;
    }
    await page.waitForTimeout(500);
    await zoom(page, k);
    await tapAfterScrolling(page, btn(page, 'Complete'));
    await landed('Body Scan');
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);

    check(`${w}x${h}, ${k * 100}% text: closing screens and new steps open at their top (icon and heading on screen)`, hidden.length === 0, hidden.join('; '));
    await page.close();
  }

  // ── Make Room: each step's question is words above its box (the box's label, its name), in full
  //    and uncovered at 200% text on three phones and at 100%, and still there once something is
  //    written in the box, whose short placeholder fits it. The written exercises' boxes (Make Room,
  //    Coming Back to Now, One Small Step) are three lines tall at any text size. With the layout
  //    capture's text size.
  {
    const C = require('../layout/capture.cjs');
    const QUESTIONS = [/^What thought is your mind currently running\?/, /^What sensations are you feeling/, /^What is anxiety trying to warn you about\?/, /^What is one thing you can do right now/];
    const question = () => {
      const t = document.querySelector('.exercise-modal .step-reflection');
      const lab = t.labels && t.labels.length === 1 ? t.labels[0] : null;
      if (!lab) return { label: null };
      lab.scrollIntoView({ block: 'center' });
      const sc = document.querySelector('.exercise-modal .exercise-scroll').getBoundingClientRect();
      const r = lab.getBoundingClientRect(), cs = getComputedStyle(lab);
      // Nothing over it: its middle and its four corners (2px in) are the label itself.
      const spots = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2]];
      const uncovered = spots.every(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && (e === lab || lab.contains(e)); });
      return {
        label: lab.textContent,
        whole: cs.visibility === 'visible' && cs.opacity === '1' && r.height > 0 && lab.scrollHeight <= lab.clientHeight + 1 &&
          lab.scrollWidth <= lab.clientWidth + 1 && r.left >= sc.left && r.right <= sc.right && r.top >= sc.top && r.bottom <= sc.bottom,
        uncovered,
        size: `${Math.round(r.width)}x${Math.round(r.height)} in ${Math.round(sc.width)}x${Math.round(sc.height)}`,
      };
    };
    // Each box: whether it is three lines tall, and whether its placeholder fits it (a copy of the
    // box with the placeholder as what was written).
    const boxes = sel => [...document.querySelectorAll(`.exercise-modal ${sel}`)].map(t => {
      const ts = getComputedStyle(t);
      const lines = (t.clientHeight - parseFloat(ts.paddingTop) - parseFloat(ts.paddingBottom)) / parseFloat(ts.lineHeight);
      const copy = t.cloneNode();
      copy.value = t.placeholder;
      copy.style.cssText = `position: absolute; visibility: hidden; width: ${t.offsetWidth}px`;
      t.parentNode.appendChild(copy);
      const fits = copy.scrollHeight <= copy.clientHeight + 1;
      copy.remove();
      return { lines: Math.round(lines * 100) / 100, fits };
    });
    const cut = [], short = [], misfit = [];
    for (const [w, h, text] of [[320, 640, 2], [360, 640, 2], [412, 915, 2], [360, 640, 1]]) {
      const c = await C.openScene(browser, { id: 'x', w, h, text }, {});
      const s = C.sceneApi(c);
      const where = `${w}x${h} ${Math.round(text * 100)}%`;
      try {
        await s.load();
        await s.openExercise('Make Room');
        await s.wait(300);
        for (let i = 0; i < 4; i++) {
          const [box] = await s.page.evaluate(boxes, '.step-reflection');
          if (box.lines < 2.95) short.push(`${where} Make Room step ${i + 1}: ${box.lines} lines`);
          if (i === 0 && !box.fits) misfit.push(`${where}: Make Room's placeholder`);
          const before = await s.page.evaluate(question);
          await s.ov().locator('.step-reflection').fill('My chest is tight, my hands are shaking a little and I keep thinking about tomorrow');
          const after = await s.page.evaluate(question);
          const named = before.label && await s.ov().getByRole('textbox', { name: before.label, exact: true }).count() === 1;
          for (const [m, when] of [[before, 'before writing'], [after, 'after writing']]) {
            if (!m.label || !QUESTIONS[i].test(m.label) || !m.whole || !m.uncovered || !named) cut.push(`${where} step ${i + 1} ${when}: ${JSON.stringify({ ...m, named })}`);
          }
          if (i < 3) await s.ov().getByRole('button', { name: /^Next:/ }).evaluate(e => e.click());
          await s.wait(150);
        }
        if (w === 360 && text === 2) await s.page.screenshot({ path: `${OUT}/e08-make-room-question-360-200.png` });
        for (const [title, sel] of [['Coming Back to Now', '.anchor-textarea'], ['One Small Step', '.form-textarea']]) {
          await s.ov().locator('.back-btn').click();
          await s.wait(200);
          await s.openExercise(title);
          await s.wait(300);
          const all = await s.page.evaluate(boxes, sel);
          if (all.length < 3 || all.some(b => b.lines < 2.95)) short.push(`${where} ${title}: ${all.map(b => b.lines).join(', ')} lines`);
        }
      } catch (e) {
        cut.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("Make Room: each step's question is the box's label, in full and uncovered on the screen at 200% text (320, 360 and 412 wide) and at 100%, before and after something is written", cut.length === 0, cut.slice(0, 3).join('; '));
    check("… with a short placeholder that fits the box", misfit.length === 0, misfit.join('; '));
    check('the written exercises\' boxes (Make Room, Coming Back to Now, One Small Step) are three lines tall at 100% and 200% text', short.length === 0, short.slice(0, 4).join('; '));
  }

  // ── The Observer Self and the Brief Body Scan: Continue (and 'Complete' on the last step) with Back
  //    beside it on its left, in one row one button tall, stay in one place from the first step to the
  //    last: every step's words take the room of the longest, and where that puts them below the
  //    screen they are held at its bottom, from the first step on. Tapping through as a person does
  //    (scrolling only until the whole button is on screen), Continue is on the same spot on the
  //    screen on every step, whole and taking its own tap without scrolling, and Back, from the second
  //    step, the same beside it (on the first its room is kept, unseen and out of reach); Continue and
  //    'Complete' one line tall. As each step opens, its words are never under them: whole above them,
  //    or going on under them from their start on the screen, with a line on the bar's top saying so
  //    (where they cannot be whole without cutting through what is above them at the top of the
  //    screen, or where the screen stays at the top of the exercise with all but their end, 48px at
  //    most, above the bar); and nothing is cut through at the top of the screen (the title, the
  //    subtitle, the ACT line, the picture, the progress). A step opens where the one before it left
  //    the screen, or, where its words would not be whole there, scrolled once to where the room of
  //    the longest is: from the first step to the last at most two places, the later never above the
  //    earlier. At 100% on every phone here, from 320x568 up, every step opens at the top of the
  //    exercise with the title whole, as it always did (and The Observer Self's dots in view on 360
  //    wide phones 640px high and taller), in the test browser's fonts and in Android's (Roboto and
  //    Noto Serif, android-fonts.cjs). With the layout capture's text size, 100-200% on eleven phones
  //    in the test fonts (320x568-600 and 360x568-600 are 320x640 and 360x640 less their system bars
  //    or display cut-outs); in Android's fonts at 100% on nine of them and at large text on some.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const runs = [];
    for (const title of ['The Observer Self', 'Brief Body Scan']) {
      for (const [w, h] of [[320, 570], [360, 568], [320, 640], [360, 640], [360, 752], [412, 867], [412, 915]]) {
        for (const text of [1, 1.3, 1.5, 2]) runs.push({ title, w, h, text });
      }
      for (const [w, h] of [[320, 568], [320, 592], [360, 592], [360, 600]]) for (const text of [1, 1.3]) runs.push({ title, w, h, text });
      for (const [w, h] of [[320, 568], [320, 592], [320, 640], [360, 568], [360, 592], [360, 600], [360, 640], [360, 752], [412, 915]]) runs.push({ title, w, h, text: 1, android: true });
      for (const [w, h, text] of [[320, 568, 1.3], [360, 640, 1.3], [320, 640, 2], [360, 640, 2], [393, 851, 1.7], [412, 915, 1.5]]) runs.push({ title, w, h, text, android: true });
    }
    // Where the Body Scan's Continue once took two lines: 300-340 wide at 160-200%.
    for (const [w, h, text] of [[300, 600, 1.6], [300, 600, 1.9], [340, 620, 1.9], [320, 568, 2]]) runs.push({ title: 'Brief Body Scan', w, h, text, android: true });
    // Where a step once opened at the top with a whole line of its words under Continue (115-150%).
    for (const title of ['The Observer Self', 'Brief Body Scan']) {
      for (const [w, h, text] of [[360, 640, 1.15], [320, 640, 1.15], [360, 752, 1.3], [393, 851, 1.5]]) runs.push({ title, w, h, text, android: true, lines: true });
    }
    const moved = [], unseen = [], covered = [], first = [], cut = [], crept = [], asItWas = [], tall = [], twoLines = [], lineUnder = [];
    let large = 0;
    let held = 0, under = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      if (r.android) await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c);
      const where = `${r.title} ${r.w}x${r.h} ${Math.round(r.text * 100)}%${r.android ? ' (Android fonts)' : ''}`;
      try {
        await s.load();
        await s.page.evaluate(() => document.fonts.ready);
        await s.openExercise(r.title);
        await s.wait(400);
        const main = s.ov().locator('.step-action .btn-primary');
        const tap = async loc => {
          await loc.evaluate(el => {
            const sc = el.closest('.exercise-scroll');
            const v = sc.getBoundingClientRect(), b = el.getBoundingClientRect();
            if (b.bottom > v.bottom) sc.scrollTop += b.bottom - v.bottom + 4;
            else if (b.top < v.top) sc.scrollTop -= v.top - b.top + 4;
          });
          await s.wait(60);
          await loc.tap();
        };
        if (r.title === 'Brief Body Scan') await tap(s.btn('Begin body scan', s.ov()));
        const steps = [];
        for (let i = 0; i < 7; i++) {
          await s.wait(700);
          steps.push(await main.evaluate(b => {
            const sc = b.closest('.exercise-scroll'), wrap = b.closest('.main-action'), bar = wrap.querySelector('.main-action-bar');
            const v = sc.getBoundingClientRect(), br = bar.getBoundingClientRect();
            // Where it is on the screen; whole and taking a tap.
            const at = e => {
              const r = e.getBoundingClientRect();
              const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
              return { spot: `${Math.round(r.left)},${Math.round(r.top - v.top)}-${Math.round(r.bottom - v.top)}`, top: r.top, bottom: r.bottom, left: r.left, right: r.right,
                ok: r.top >= v.top - 0.5 && r.bottom <= v.bottom + 0.5 && !!hit && e.contains(hit) };
            };
            const back = wrap.querySelector('.step-back');
            // The step's own words, as laid out (not the copies that keep the room of the longest):
            // their letters, from the first line's top to the last line's bottom (not the room a line
            // keeps under its letters).
            const rg = document.createRange();
            const now = sc.querySelector('.steady-words-now'), tw = document.createTreeWalker(now, NodeFilter.SHOW_TEXT);
            const w = { top: Infinity, bottom: -Infinity };
            for (let n; (n = tw.nextNode());) {
              if (!n.textContent.trim()) continue;
              rg.selectNodeContents(n);
              for (const l of rg.getClientRects()) if (l.width > 0) { w.top = Math.min(w.top, l.top); w.bottom = Math.max(w.bottom, l.bottom); }
            }
            const isHeld = wrap.hasAttribute('data-pin');
            // How much of the step's own words is under the bar, and how many of their lines are
            // wholly under it, against how tall a line of them is.
            const tops = new Map();
            for (let n, t2 = document.createTreeWalker(now, NodeFilter.SHOW_TEXT); (n = t2.nextNode());) {
              if (!n.textContent.trim()) continue;
              rg.selectNodeContents(n);
              for (const l of rg.getClientRects()) if (l.width > 0) tops.set(Math.round(l.top), Math.max(l.bottom, tops.get(Math.round(l.top)) || -Infinity));
            }
            const lastLine = [...now.querySelectorAll('*')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).pop() || now;
            const lineH = parseFloat(getComputedStyle(lastLine).lineHeight);
            const linesUnder = [...tops.keys()].filter(t => t >= br.top - 0.5).length;
            // Whether the screen could be scrolled on by `by` or more, no further than the words'
            // start at its top (`wordsTop`) and as far as the page goes, to a place where nothing
            // above the steps' room is cut through at the top: a line of words, a picture or a box
            // drawn with a background, a border or a shadow.
            const clearable = (by, wordsTop) => {
              const roomEl = now.closest('.meditation-words') || now.closest('.steady-words'), rTop = roomEl.getBoundingClientRect().top;
              const at = q => q - v.top + sc.scrollTop, spans = [];
              for (const e of sc.querySelectorAll('*')) {
                const q = e.getBoundingClientRect(), cs = getComputedStyle(e);
                if (e.contains(roomEl) || q.top >= rTop - 0.5 || cs.visibility !== 'visible') continue;
                const up = parseFloat(cs.getPropertyValue('--float-up')) || 0;
                if (/^(IMG|svg|BUTTON|INPUT|PROGRESS)$/.test(e.tagName) || cs.backgroundImage !== 'none' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0 || cs.boxShadow !== 'none') {
                  if (q.height > 0) spans.push([at(q.top) - up, at(q.bottom)]);
                }
                for (const n of e.childNodes) {
                  if (n.nodeType !== 3 || !n.textContent.trim()) continue;
                  rg.selectNodeContents(n);
                  for (const l of rg.getClientRects()) if (l.width > 0) spans.push([at(l.top) - up, at(l.bottom)]);
                }
              }
              const from = sc.scrollTop + by, to = Math.min(sc.scrollHeight - sc.clientHeight, at(wordsTop));
              return [from, ...spans.map(x => x[1])].map(Math.ceil).filter(p => p >= from - 0.5 && p <= to + 0.5)
                .some(p => spans.every(([a, b]) => !(a < p - 0.5 && b > p + 0.5)));
            };
            // Anything cut through at the top of the screen: a line's letters (the middle 70% of its
            // box; the picture with the 8px it floats up), or a box drawn with a background.
            const cuts = [];
            for (const el of sc.querySelectorAll('*')) {
              const cs = getComputedStyle(el);
              if (cs.visibility !== 'visible') continue;
              const up = parseFloat(cs.getPropertyValue('--float-up')) || 0;
              for (const n of el.childNodes) {
                if (n.nodeType !== 3 || !n.textContent.trim()) continue;
                rg.selectNodeContents(n);
                for (const l of rg.getClientRects()) {
                  const g0 = l.top + 0.15 * l.height - up, g1 = l.bottom - 0.15 * l.height;
                  if (l.width > 0 && g0 < v.top - 0.5 && g1 > v.top + 0.5) cuts.push(n.textContent.trim().slice(0, 24));
                }
              }
              const e = el.getBoundingClientRect();
              if (!/rgba\([^)]*,\s*0\)|transparent/.test(cs.backgroundColor) && e.height < v.height / 2 && e.top < v.top - 1 && e.bottom > v.top + 1) cuts.push(el.className || el.tagName);
            }
            const title = sc.querySelector('.exercise-title').getBoundingClientRect();
            const dots = sc.querySelector('.meditation-progress');
            let dotsSeen = null;
            if (dots) {
              const d = dots.getBoundingClientRect(), hit = document.elementFromPoint(d.left + 3, (d.top + d.bottom) / 2);
              dotsSeen = !!hit && dots.contains(hit);
            }
            // How many lines its label takes.
            const said = [...b.querySelectorAll('span:not([aria-hidden])')].filter(x => !x.children.length)[0] || b;
            rg.selectNodeContents(said);
            const labelLines = new Set([...rg.getClientRects()].filter(l => l.width > 0).map(l => Math.round(l.top))).size;
            return {
              labelLines,
              // What it says (not the unseen longer label that holds its room).
              label: [...b.querySelectorAll('span:not([aria-hidden])')].filter(x => !x.children.length).map(x => x.textContent).join('') || b.textContent.trim(),
              main: at(b), back: back.hasAttribute('aria-hidden') ? null : at(back), backAt: at(back),
              backHidden: back.hasAttribute('aria-hidden') && getComputedStyle(back).visibility === 'hidden' && back.tabIndex < 0 && back.disabled,
              barH: br.height,
              held: isHeld, under: wrap.dataset.more === 'under',
              clear: !isHeld || w.bottom <= br.top + 0.5 || (w.top >= v.top - 0.5 && wrap.dataset.more === 'under'),
              words: `${Math.round(w.top - v.top)}-${Math.round(w.bottom - v.top)} under a bar at ${Math.round(br.top - v.top)}`,
              scrolled: Math.round(sc.scrollTop), cuts, titleWhole: title.top >= v.top - 0.5, dotsSeen,
              underBy: isHeld ? Math.max(0, w.bottom - br.top) : 0, linesUnder: isHeld ? linesUnder : 0, lineH,
              // (Whether the step's words fit above the bar held at the bottom at all, and whether a
              // place further down would show them so, with nothing above them cut through at the top.)
              fits: w.bottom - w.top <= v.bottom - v.top - bar.offsetHeight + 0.5, canClear: isHeld && clearable(Math.max(0, w.bottom - br.top), w.top),
            };
          }));
          await tap(main);
        }
        const same = xs => new Set(xs).size === 1;
        const later = steps.slice(1);
        if (!same(steps.map(x => x.main.spot)) || !same(later.map(x => x.back && x.back.spot)) || !/^Complete/.test(steps[6].label)) {
          moved.push(`${where}: Continue ${steps.map(x => x.main.spot).join(' ')}; Back ${steps.map(x => x.back && x.back.spot).join(' ')}`);
        }
        // Back beside Continue, on its left, in the same row; the bar one button tall (its 8px above
        // and 12px under the button).
        if (steps.some(x => Math.abs(x.backAt.top - x.main.top) > 0.5 || Math.abs(x.backAt.bottom - x.main.bottom) > 0.5 || x.backAt.right > x.main.left || x.barH > x.main.bottom - x.main.top + 21)) {
          tall.push(`${where}: Back ${steps[1].backAt.spot}, Continue ${steps[1].main.spot}, bar ${Math.round(steps[1].barH)}px`);
        }
        if (steps.some(x => x.labelLines !== 1)) twoLines.push(`${where}: ${steps.map(x => x.labelLines).join('')} lines, the button ${Math.round(steps[6].main.bottom - steps[6].main.top)}px`);
        if (steps.some(x => !x.main.ok) || later.some(x => !x.back || !x.back.ok)) unseen.push(`${where}: Continue ${steps.map(x => x.main.ok ? 1 : 0).join('')}, Back ${later.map(x => x.back && x.back.ok ? 1 : 0).join('')}`);
        if (!steps[0].backHidden || steps[0].back) first.push(where);
        if (steps.some(x => !x.clear)) covered.push(`${where}: ${steps.map((x, i) => x.clear ? null : `step ${i + 1} ${x.words}`).filter(Boolean).join(', ')}`);
        if (steps.some(x => x.cuts.length)) cut.push(`${where}: ${steps.map((x, i) => x.cuts.length ? `step ${i + 1} (scrolled ${x.scrolled}) ${x.cuts.join(', ')}` : null).filter(Boolean).join('; ')}`);
        const places = steps.map(x => x.scrolled);
        if (new Set(places).size > 2 || places.some((p, i) => i && p < places[i - 1])) crept.push(`${where}: ${places.join(', ')}`);
        if (r.text === 1) {
          if (steps.some(x => x.scrolled !== 0 || !x.titleWhole || (r.w >= 360 && r.h >= 640 && x.dotsSeen === false))) {
            asItWas.push(`${where}: scrolled ${places.join(', ')}${steps[0].dotsSeen === null ? '' : `, dots seen ${steps.map(x => x.dotsSeen ? 1 : 0).join('')}`}`);
          }
        }
        // Above the normal text size, never a whole line of the step's words under the bar as it
        // opens, nor half a line or more, where they fit above it and the screen could be scrolled to
        // show them so without cutting through what is above them (where not, they start on the
        // screen and say they go on under it: above); at the normal size, the end of its last line or
        // so, 48px at most, as it always was.
        const over = x => x.fits && x.canClear && (x.linesUnder > 0 || x.underBy >= 0.5 * x.lineH);
        if (r.text > 1.05) {
          if (steps.some(x => x.fits && (x.canClear || !x.underBy))) large++;
          if (steps.some(over)) lineUnder.push(`${where}: ${steps.map((x, i) => over(x) ? `step ${i + 1} ${x.linesUnder} lines, ${Math.round(x.underBy)}px of a ${Math.round(x.lineH)}px line under the bar (scrolled ${x.scrolled})` : null).filter(Boolean).join(', ')}`);
        } else if (steps.some(x => x.fits && x.canClear && x.underBy > 48.5)) lineUnder.push(`${where}: ${steps.map(x => Math.round(x.underBy)).join(', ')}px under the bar`);
        if (steps[0].held) held++;
        if (steps.some(x => x.under)) under++;
      } catch (e) {
        moved.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check('The Observer Self and the Brief Body Scan at 100-200% text on seven phones (320x570 to 412x915): Continue (then Complete) is on the same spot on the screen on every step, from the first, and Back beside it on every step it is there', moved.length === 0 && held >= 30, `${held} held from the first step; ${moved.slice(0, 3).join('; ')}`);
    check('… Back on the left of Continue in the same row, and the bar one button tall', tall.length === 0, tall.slice(0, 3).join('; '));
    check("… Continue and 'Complete' one line tall on every step, also 300-340 wide at 160-200% text", twoLines.length === 0, twoLines.slice(0, 4).join('; '));
    check('… Continue and Back whole on the screen, taking their own taps, without scrolling', unseen.length === 0, unseen.slice(0, 4).join('; '));
    check("… with Back's room kept on the first step, unseen and out of reach", first.length === 0, first.slice(0, 4).join('; '));
    check('… and as each step opens, its words are whole above them, or go on under them from their start on the screen and say so', covered.length === 0 && under >= 4, `${under} with words going on under; ${covered.slice(0, 3).join('; ')}`);
    check('… nothing cut through at the top of the screen as a step opens (title, subtitle, ACT line, picture, progress)', cut.length === 0, cut.slice(0, 3).join(' | '));
    check("… and above the normal text size (115-200%, Android's fonts included: The Observer Self at 320x640 and 360x640 115% and 360x752 130%, the Body Scan at 360x640 115% and 393x851 150%), no line of a step's words under the bar as it opens, and less than half a line, where the screen can show them whole above it with nothing cut through at its top; at 100%, 48px at most",
      lineUnder.length === 0 && large >= 30, `${large} runs above 100% where a step's words fit above the bar; ${lineUnder.slice(0, 4).join(' | ')}`);
    check('… each step opening where the last one left it or, once, where the room of the longest is: at most two places, never back up', crept.length === 0, crept.slice(0, 4).join(' | '));
    check("… at 100% as they always were, in the test fonts and in Android's: every step at the top with the title whole on every phone from 320x568 up (The Observer Self's dots in view on 360-wide phones 640px high and taller)",
      asItWas.length === 0, asItWas.slice(0, 4).join(' | '));
  }

  // ── The Observer Self and the Brief Body Scan: Continue is in one place on every step, so a quick
  //    double tap on it (real touchscreen taps 150 and 300ms apart, the second 3,4px off) lands on the
  //    next step's Continue while its words fade in: it goes on one step, not two; 700ms apart, two.
  //    A quick double tap on 'Begin body scan' where the first step's Continue comes (320x568) begins
  //    at the first region. '← Back' tapped 150ms after Continue steps back at once, and Continue
  //    pressed twice from the keyboard goes on two steps (neither is held). In Android's fonts.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const AGAIN = 450;
    const stepOf = (page, title) => page.evaluate(title => {
      const o = document.querySelector('.exercise-modal');
      if (!o) return 'closed';
      if (o.querySelector('.completion-screen')) return 'end';
      if (title === 'The Observer Self') return [...o.querySelectorAll('.meditation-dot')].findIndex(d => d.classList.contains('active')) + 1;
      const n = o.querySelector('.body-scan-count');
      return n ? parseInt(n.textContent, 10) : 0;
    }, title);
    const run = async ([title, w, h, text, how, gap]) => {
      const c = await C.openScene(browser, { id: 'x', w, h, text }, {});
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const r = { title, w, h, text, how, gap };
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.openExercise(title);
        await s.wait(700);
        await page.evaluate(() => { window.__clicks = []; addEventListener('click', e => { if (e.detail) window.__clicks.push(e.timeStamp); }, true); });
        const main = s.ov().locator('.step-action .btn-primary');
        // In view (as a person scrolls to it), then the middle of it, or for 'Begin body scan' its foot.
        const point = async (loc, foot) => {
          await loc.evaluate(el => {
            const sc = el.closest('.exercise-scroll'), v = sc.getBoundingClientRect(), b = el.getBoundingClientRect();
            if (b.bottom > v.bottom) sc.scrollTop += b.bottom - v.bottom + 4;
          });
          await s.wait(300);
          const b = await loc.boundingBox();
          return [b.x + b.width / 2, foot ? b.y + b.height - 6 : b.y + b.height / 2];
        };
        const twice = async (x, y, gap) => {
          const t0 = Date.now();
          await page.touchscreen.tap(x, y);
          const rest = gap - (Date.now() - t0);
          if (rest > 0) await page.waitForTimeout(rest);
          // What is under the finger: a button's name, as it shows (not the room kept for 'Complete').
          r.finger = await page.evaluate(([x, y]) => {
            const b = document.elementFromPoint(x, y)?.closest('button');
            if (!b) return null;
            const shown = [...b.querySelectorAll('.steady-label > span')].find(t => !t.classList.contains('steady-words-room'));
            return b.getAttribute('aria-label') || (shown || b).textContent.trim();
          }, [x + 3, y + 4]);
          await page.touchscreen.tap(x + 3, y + 4);
          await s.wait(500);
        };
        if (how === 'begin') {
          const [x, y] = await point(s.btn('Begin body scan', s.ov()), true);
          await twice(x, y, gap);
          r.after = await stepOf(page, title);
        } else {
          if (title === 'Brief Body Scan') { await s.btn('Begin body scan', s.ov()).evaluate(e => e.click()); await s.wait(700); }
          r.before = await stepOf(page, title);
          if (how === 'double') {
            const [x, y] = await point(main);
            await twice(x, y, gap);
          } else if (how === 'back') {
            const [x, y] = await point(main);
            await page.touchscreen.tap(x, y);
            await s.wait(150);
            const b = await s.ov().locator('.step-back').boundingBox();
            r.finger = 'Back';
            await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
            await s.wait(500);
          } else {
            await main.focus();
            await page.keyboard.press('Enter');
            await s.wait(100);
            await page.keyboard.press('Enter');
            await s.wait(500);
          }
          r.after = await stepOf(page, title);
        }
        const clicks = await page.evaluate(() => window.__clicks);
        r.apart = clicks.length === 2 ? Math.round(clicks[1] - clicks[0]) : null;
      } catch (e) {
        r.error = String(e.message).split('\n')[0];
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
      return r;
    };
    const SIZES = [[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 2]];
    const jobs = [];
    for (const title of ['The Observer Self', 'Brief Body Scan']) {
      for (const [w, h, text] of SIZES) for (const gap of [150, 300, 700]) jobs.push([title, w, h, text, 'double', gap]);
      jobs.push([title, 360, 640, 1, 'back'], [title, 360, 640, 1, 'keys']);
    }
    for (const gap of [150, 300]) jobs.push(['Brief Body Scan', 320, 568, 1, 'begin', gap]);
    // The two taps as far apart as meant, on the side of 450ms meant; tried again (twice at most)
    // where the browser was too slow to keep to it.
    const kept = r => !r.gap || (r.apart !== null && (r.gap < AGAIN ? r.apart < AGAIN - 10 : r.apart > AGAIN + 10));
    const got = [];
    for (let i = 0; i < jobs.length; i += 8) got.push(...await Promise.all(jobs.slice(i, i + 8).map(async j => { let r; for (let k = 0; k < 3 && !(r && !r.error && kept(r)); k++) r = await run(j); return r; })));
    const wrong = [];
    for (const r of got) {
      const where = `${r.title} ${r.w}x${r.h} ${Math.round(r.text * 100)}%, ${r.how}${r.gap ? ' ' + r.gap + 'ms' : ''}`;
      if (r.error) { wrong.push(`${where}: ${r.error}`); continue; }
      if (!kept(r)) { wrong.push(`${where}: the taps came ${r.apart}ms apart`); continue; }
      const want = r.how === 'begin' ? 1 : r.how === 'back' ? r.before : r.how === 'keys' || r.gap > AGAIN ? r.before + 2 : r.before + 1;
      if (r.after !== want) wrong.push(`${where}: from step ${r.before ?? 'the start'} to ${r.after} (the second tap on ${r.finger})`);
      if ((r.how === 'double' || r.how === 'begin') && !/^(Continue|Complete)$/.test(r.finger || '')) wrong.push(`${where}: under the finger at the second tap: ${r.finger} (this check no longer checks anything)`);
    }
    check("The Observer Self and the Brief Body Scan: Continue tapped twice 150-300ms apart (real touchscreen taps, the second 3,4px off; 320-412 wide, 100-200%, Android's fonts) goes on one step, 700ms apart two; a quick double tap on 'Begin body scan' where Continue comes begins at the first region; '← Back' 150ms after Continue steps back; Continue pressed twice from the keyboard goes on two",
      wrong.length === 0 && got.length === jobs.length, wrong.join('; '));
  }

  // ── Closing screens at large text (Box Breathing's and the Physiological Sigh's, with Finish and Go
  //    again; The Observer Self's): as one opens at its top, Finish and Go again are whole on the
  //    screen, taking their taps, or the bottom of the screen says it goes on (a fade with a down
  //    arrow), and says so only then; Finish and Go again side by side, one button tall, where both
  //    labels fit (at 100%, and at 130-150% on 320-360 wide phones); scrolled until Go again is whole,
  //    both are held at the bottom, taking their taps, never over the words. At 100%, where they always
  //    were (40px under the words), with no bar. With the layout capture's text size, in the test
  //    browser's fonts and, where Go again was once cut through with nothing saying so, in Android's.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const wrong = [];
    let cued = 0, held = 0, paired = 0;
    const look = page => page.evaluate(() => {
      const wrap = document.querySelector('.exercise-modal .completion-actions'), sc = wrap.closest('.exercise-scroll'), v = sc.getBoundingClientRect();
      const btns = [...wrap.querySelectorAll('button')].map(b => {
        const r = b.getBoundingClientRect(), shown = Math.max(0, Math.min(r.bottom, v.bottom) - Math.max(r.top, v.top));
        const hit = shown > 4 ? document.elementFromPoint((r.left + r.right) / 2, (Math.max(r.top, v.top) + Math.min(r.bottom, v.bottom)) / 2) : null;
        return { name: b.textContent.trim(), top: Math.round(r.top - v.top), part: shown / r.height, whole: r.top >= v.top - 0.5 && r.bottom <= v.bottom + 0.5, taps: !!hit && b.contains(hit) };
      });
      const cue = wrap.querySelector('.more-below'), c = cue.getBoundingClientRect();
      const words = wrap.previousElementSibling.getBoundingClientRect(), bar = wrap.querySelector('.main-action-bar').getBoundingClientRect();
      return {
        pinned: wrap.hasAttribute('data-pin'), btns, under: Math.round(btns[0].top + v.top - words.bottom),
        cue: wrap.dataset.more === 'below' && getComputedStyle(cue).display !== 'none' && Math.abs(c.bottom - v.bottom) < 1, clear: words.bottom <= bar.top + 0.5,
      };
    });
    const RUNS = [];
    for (const title of ['Box Breathing', 'The Observer Self']) for (const [w, h, text] of [[360, 640, 1], [412, 915, 1], [320, 640, 1.3], [360, 640, 1.5], [360, 640, 2], [320, 640, 2], [412, 915, 2], [360, 568, 1.3]]) RUNS.push([title, w, h, text, false]);
    for (const title of ['Box Breathing', 'Physiological Sigh']) for (const [w, h, text] of [[320, 640, 1.3], [360, 640, 1.5], [320, 690, 1.5], [320, 732, 1.5], [360, 640, 2]]) RUNS.push([title, w, h, text, true]);
    for (const [title, w, h, text, android] of RUNS) {
      const c = await C.openScene(browser, { id: 'x', w, h, text }, {});
      if (android) await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${title} ${w}x${h} ${Math.round(text * 100)}%${android ? ' (Android fonts)' : ''}`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await s.openExercise(title);
        await s.wait(300);
        if (title !== 'The Observer Self') {
          await s.ticks({ scale: 60 });
          await s.tap(s.ov().getByRole('button', { name: /^Begin/ }));
        } else {
          // Each slide given a moment: Continue takes no tap again just after one (STEP_AGAIN_MS).
          for (let i = 0; i < 7; i++) {
            await s.wait(500);
            const b = s.ov().locator('.step-action .btn-primary');
            await b.evaluate(el => { const sc = el.closest('.exercise-scroll'), v = sc.getBoundingClientRect(), r = el.getBoundingClientRect(); if (r.bottom > v.bottom) sc.scrollTop += r.bottom - v.bottom + 4; });
            await b.tap();
          }
        }
        await page.locator('.exercise-modal .completion-screen').waitFor({ timeout: 30000 });
        await s.wait(400);
        const a = await look(page);
        const [f] = a.btns;
        const all = a.btns.every(b => b.whole);
        if (a.btns.length === 2) {
          if (a.btns[0].top === a.btns[1].top) paired++;
          else if (text <= 1.5) wrong.push(`${where}: Finish and Go again not side by side though both fit: ${JSON.stringify(a.btns)}`);
        }
        if (text === 1) {
          if (a.pinned || a.cue || !a.btns.every(b => b.whole && b.taps) || a.under !== 40) wrong.push(`${where}: not where it was: ${JSON.stringify(a)}`);
        } else if (!all || a.cue) {
          if (a.cue) cued++;
          if (all ? a.cue : !a.cue) wrong.push(`${where} as it opens: ${JSON.stringify(a)}`);
        } else if (!a.btns.every(b => b.taps)) wrong.push(`${where} as it opens: whole but a tap misses one: ${JSON.stringify(a)}`);
        // Scrolled as a person does, until the last button is whole.
        await page.evaluate(() => {
          const wrap = document.querySelector('.exercise-modal .completion-actions'), sc = wrap.closest('.exercise-scroll');
          const r = [...wrap.querySelectorAll('button')].pop().getBoundingClientRect(), v = sc.getBoundingClientRect();
          if (r.bottom > v.bottom) sc.scrollTop += r.bottom - v.bottom + 4;
        });
        await s.wait(150);
        const b = await look(page);
        if (b.pinned) held++;
        if (b.cue || !b.clear || !b.btns.every(x => x.whole && x.taps)) wrong.push(`${where} scrolled until its buttons are whole: ${JSON.stringify(b)}`);
        if (w === 360 && h === 640 && text === 2 && title === 'Box Breathing') await page.screenshot({ path: `${OUT}/e10-box-done-held-360-200.png` });
        await s.tap(s.btn('Finish', s.ov()));
        await page.locator('.exercise-modal').waitFor({ state: 'detached', timeout: 3000 });
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("Closing screens (Box Breathing's, the Physiological Sigh's, The Observer Self's) at 130-200% text: Finish and Go again whole or the screen says it goes on below (and only then), side by side where both fit; scrolled until Go again is whole, both are held at the bottom, taking their taps, never over the words; at 100% where they always were",
      wrong.length === 0 && cued >= 3 && held >= 3 && paired >= 10, `${cued} cued, ${held} held, ${paired} side by side; ${wrong.join(' | ')}`);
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
    await page.waitForTimeout(500);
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
    // (Round 14: the note no longer goes, but says 'Answers cleared.' with an Undo for a while.)
    check("'Start again' clears it: the first step, empty, and the note saying so, with Undo", await ov(page).getByText('Locate the feeling', { exact: true }).isVisible() && await input.inputValue() === '' && await note.count() === 1 && /^Answers cleared\.\s*Undo$/.test((await note.textContent()).trim()));
    await ov(page).locator('.back-btn').click();
    await page.waitForTimeout(150);
    await openExercise(page, 'Soften and Allow');
    check("… and stays cleared when it is opened again (no note, no Undo)", await input.inputValue() === '' && await note.count() === 0);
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

  // ── A written exercise opened again with what was written says so on its first screen: 'You're back
  //    where you left off' and 'Start again' come straight under the title, whole and taking their
  //    own tap, as it opens (nothing scrolled), at 200% text on a 360x640 phone too. With the layout
  //    capture's text size.
  {
    const C = require('../layout/capture.cjs');
    const runs = [];
    for (const title of ['5-4-3-2-1 Grounding', 'Leaves on a Stream', 'Thought Labeling', 'Name the Story', 'Make Room', 'Soften and Allow', 'Coming Back to Now', 'One Small Step']) {
      for (const [w, h, text] of [[360, 640, 2], [320, 640, 1.5], [412, 915, 2], [360, 640, 1]]) runs.push({ title, w, h, text });
    }
    const late = [];
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      const s = C.sceneApi(c);
      const where = `${r.title} ${r.w}x${r.h} ${Math.round(r.text * 100)}%`;
      try {
        await s.load();
        await s.openExercise(r.title);
        await s.wait(300);
        await s.ov().locator('textarea, input[type="text"], input:not([type])').first().fill('Something kept');
        await s.wait(100);
        await s.ov().locator('.back-btn').click();
        await s.wait(300);
        await s.openExercise(r.title);
        await s.wait(400);
        const m = await s.page.evaluate(() => {
          const sc = document.querySelector('.exercise-modal .exercise-scroll');
          const v = sc.getBoundingClientRect();
          const said = [...sc.querySelectorAll('p')].find(p => /where you left off/.test(p.textContent));
          const again = [...sc.querySelectorAll('button')].find(b => b.textContent.trim() === 'Start again');
          const seen = el => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            return r.top >= v.top - 0.5 && r.bottom <= v.bottom + 0.5 && !!hit && (hit === el || el.contains(hit));
          };
          return { scrollTop: sc.scrollTop, said: seen(said), again: seen(again) };
        });
        if (m.scrollTop !== 0 || !m.said || !m.again) late.push(`${where}: ${JSON.stringify(m)}`);
      } catch (e) {
        late.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("the eight written exercises opened again (100% and 200% text on 360x640, 150% on 320x640, 200% on 412x915): 'You're back where you left off' and 'Start again' are whole on the first screen", late.length === 0, late.slice(0, 4).join('; '));
  }

  // ── Round 14, the written exercises' endings (with the layout capture's text size and stand-in
  //    phone, real touchscreen taps, in Android's fonts):
  //    - Values Compass: with three areas chosen, the other five are drawn as not to be chosen now
  //      (aria-disabled, no card behind them, never disabled) and a tap on one chooses nothing and
  //      takes none off, but says why in a status line straight above Continue ("You can choose up
  //      to 3. …"); taking one of the three off clears it and the others can be chosen again.
  //    - 'Start again' on a reopened written exercise (all nine): every answer cleared at once, and in
  //      the note's place 'Answers cleared.' with 'Undo', in a status, Undo on the spot Start again
  //      was, with focus on it; Undo puts every answer back as it was (the step too), with focus on
  //      the exercise's title and 'You're back where you left off' again. A quick second tap where
  //      Start again was takes nothing (Undo 200ms after it, Start again 300ms and 1200ms after
  //      Undo), one 1600ms after Undo is taken; a new answer takes Undo away (nothing else moves),
  //      and so do 10 seconds, focus then going from Undo to the title; 'Answers cleared.' and Undo's
  //      room (unseen, not read out or reached) stay until the closing screen (round 15: the note
  //      going took 48-146px from above everything under it, so a tap meant for one card or row
  //      landed on another), so the first card or field under it stays within 1px across the first
  //      answer and across the 10 seconds, and a second tap 250ms after the first answer, where the
  //      next card was, chooses that card.
  //    - Values Compass: the line saying why a fourth area is not chosen is seen where the tap was
  //      seen: where its place above Continue is below the screen, it is held at the bottom of the
  //      screen (round 15), the cards not moving.
  //    - Name the Story: 'I practiced the phrase' opens a closing screen (as Thought Labeling's) with
  //      the phrase and what to do with it, and Finish; the practice counted once, Finish leaving,
  //      and the next opening new.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const scene = async (w, h, k) => {
      const c = await C.openScene(browser, { id: 'x', w, h, text: k }, {});
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c);
      await s.load();
      await c.page.evaluate(() => document.fonts.ready);
      return { c, s, page: c.page };
    };
    // A finger's tap at the middle of what a locator finds, or at a point.
    const touch = async (page, at) => {
      if (typeof at.boundingBox === 'function') {
        await at.evaluate(el => el.scrollIntoView({ block: 'nearest' }));
        await page.waitForTimeout(80);
        const b = await at.boundingBox();
        at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }
      await page.touchscreen.tap(at.x, at.y);
      return at;
    };
    const leave = async s => { await s.ov().locator('.back-btn').evaluate(e => e.click()); await s.wait(300); };

    // Values Compass at three areas.
    const vc = [];
    for (const [w, h, k] of [[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 2], [393, 851, 0.85]]) {
      const where = `${w}x${h} ${Math.round(k * 100)}%`;
      const { c, s, page } = await scene(w, h, k);
      try {
        await s.openExercise('Values Compass');
        for (const d of ['Relationships', 'Health', 'Work & Career']) await touch(page, s.ov().locator('.domain-card', { hasText: d }));
        await s.wait(450); // (the cards' look changes over a short transition)
        const state = () => page.evaluate(() => {
          const cards = [...document.querySelectorAll('.exercise-modal .domain-card')];
          const status = document.querySelector('.exercise-modal .values-full');
          const next = status && status.nextElementSibling;
          return {
            chosen: cards.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.querySelector('.domain-name').textContent.replace(/\u00ad/g, '')),
            shut: cards.filter(b => b.getAttribute('aria-disabled') === 'true').map(b => b.querySelector('.domain-name').textContent.replace(/\u00ad/g, '')),
            disabled: cards.filter(b => b.disabled).length,
            behind: cards.filter(b => b.getAttribute('aria-disabled') === 'true').map(b => getComputedStyle(b).backgroundColor),
            role: status && status.getAttribute('role'), said: status ? status.textContent : null,
            aboveContinue: !!next && next.tagName === 'BUTTON' && /^Continue/.test(next.textContent) && status.getBoundingClientRect().bottom <= next.getBoundingClientRect().top + 0.5,
          };
        });
        const three = await state();
        if (three.chosen.length !== 3 || three.shut.length !== 5 || three.disabled || three.behind.some(b => b !== 'rgba(0, 0, 0, 0)')) vc.push(`${where}, three chosen: ${JSON.stringify(three)}`);
        await touch(page, s.ov().locator('.domain-card', { hasText: 'Family' }));
        await s.wait(250);
        const fourth = await state();
        if (JSON.stringify(fourth.chosen) !== JSON.stringify(three.chosen)) vc.push(`${where}: a tap on Family changed what is chosen: ${fourth.chosen.join(', ')}`);
        if (fourth.role !== 'status' || fourth.said !== "You can choose up to 3. To choose this one, first tap one you've chosen to take it off." || !fourth.aboveContinue) vc.push(`${where}: after a tap on Family: ${JSON.stringify(fourth)}`);
        if (w === 360 && k === 2) await page.screenshot({ path: `${OUT}/e14-values-fourth-360-200.png` });
        await touch(page, s.ov().locator('.domain-card', { hasText: 'Health' }));
        await s.wait(250);
        const off = await state();
        if (off.said !== '' || off.shut.length || off.chosen.length !== 2) vc.push(`${where}: Health taken off: ${JSON.stringify(off)}`);
        await touch(page, s.ov().locator('.domain-card', { hasText: 'Family' }));
        await s.wait(250);
        const family = await state();
        if (!family.chosen.includes('Family') || family.said !== '') vc.push(`${where}: Family then: ${JSON.stringify(family)}`);
      } catch (e) {
        vc.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("Values Compass with three areas chosen (360x640 at 100% and 200%, 320x640 at 130%, 412x915 at 200%, 393x851 at 85%): the other five drawn as not to be chosen now (aria-disabled, no card behind them, not disabled); a tap on one chooses nothing and takes none off, and a status straight above Continue says why; one of the three taken off, that goes and the others can be chosen",
      vc.length === 0, vc.slice(0, 4).join(' | '));

    // 'Start again' and Undo.
    const WRITTEN = ['5-4-3-2-1 Grounding', 'Leaves on a Stream', 'Thought Labeling', 'Name the Story', 'Make Room', 'Soften and Allow', 'Coming Back to Now', 'One Small Step', 'Values Compass'];
    const answered = async (s, title) => {
      if (title === 'Values Compass') {
        await s.ov().locator('.domain-card', { hasText: 'Health' }).evaluate(e => e.click());
        await s.ov().getByRole('button', { name: /^Continue with/ }).evaluate(e => e.click());
        await s.wait(100);
      }
      await s.ov().locator('textarea, input[type="text"], input:not([type])').first().fill('Something kept');
      await s.wait(100);
    };
    // Everything the exercise shows a person, the note aside: its fields, what is chosen, its words.
    const shown = page => page.evaluate(() => {
      const sc = document.querySelector('.exercise-modal .exercise-scroll').cloneNode(true);
      sc.querySelectorAll('.draft-note').forEach(n => n.remove());
      const live = document.querySelector('.exercise-modal .exercise-scroll');
      return JSON.stringify({ fields: [...live.querySelectorAll('textarea, input')].map(f => f.value), pressed: [...live.querySelectorAll('[aria-pressed]')].map(b => b.getAttribute('aria-pressed')), words: sc.textContent.replace(/\s+/g, ' ') });
    });
    const note = page => page.evaluate(() => {
      const n = document.querySelector('.exercise-modal .draft-note');
      if (!n) return null;
      const b = n.querySelector('button'), r = b.getBoundingClientRect(), a = document.activeElement;
      return { role: n.getAttribute('role'), said: n.querySelector('p').textContent, button: b.textContent, at: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
        // Undo once its time is over: its room alone, not seen, read out or reached.
        unseen: getComputedStyle(b).visibility === 'hidden' && b.getAttribute('aria-hidden') === 'true' && b.tabIndex === -1,
        focus: a === b ? 'the button' : a && a.classList.contains('exercise-title') ? 'the title' : a ? a.tagName.toLowerCase() + (a.className ? '.' + String(a.className).split(' ')[0] : '') : 'none' };
    });
    const undo = [];
    {
      const { c, s, page } = await scene(360, 640, 1);
      for (const title of WRITTEN) {
        try {
          await s.openExercise(title);
          await s.wait(300);
          await answered(s, title);
          await leave(s);
          await s.openExercise(title);
          await s.wait(500);
          const kept = await shown(page);
          const before = await note(page);
          await touch(page, s.ov().getByRole('button', { name: 'Start again' }));
          await s.wait(150);
          const cleared = await note(page), empty = await shown(page);
          if (!cleared || cleared.role !== 'status' || cleared.said !== 'Answers cleared.' || cleared.button !== 'Undo' || JSON.stringify(cleared.at) !== JSON.stringify(before.at) || cleared.focus !== 'the button') undo.push(`${title}: after Start again ${JSON.stringify({ before, cleared })}`);
          if (empty === kept || /Something kept/.test(empty)) undo.push(`${title}: Start again did not clear it`);
          await s.wait(600);
          await touch(page, s.ov().getByRole('button', { name: 'Undo' }));
          await s.wait(200);
          const back = await note(page), restored = await shown(page);
          if (restored !== kept) undo.push(`${title}: Undo did not put every answer back (${restored.slice(0, 120)} … not ${kept.slice(0, 120)} …)`);
          if (!back || !/where you left off/.test(back.said) || back.button !== 'Start again' || back.focus !== 'the title') undo.push(`${title}: after Undo ${JSON.stringify(back)}`);
          await leave(s);
          await s.openExercise(title);
          await s.wait(300);
          if (await shown(page) !== kept) undo.push(`${title}: after Undo, left and opened again, not as it was`);
          // Cleared for good this time, by a new answer given while Undo shows: Undo goes, its room and
          // 'Answers cleared.' stay (round 15), so nothing below moves.
          await s.ov().getByRole('button', { name: 'Start again' }).evaluate(e => e.click());
          await s.wait(150);
          await answered(s, title);
          const spent = await note(page);
          // (Its size and place across: the answer's field may have scrolled the screen.)
          const room = a => a && [a[0], a[2], a[3]].join();
          if (!spent || spent.said !== 'Answers cleared.' || !spent.unseen || room(spent.at) !== room(before.at)) undo.push(`${title}: after a new answer: ${JSON.stringify(spent)}`);
          await leave(s);
        } catch (e) {
          undo.push(`${title}: ${String(e.message).split('\n')[0]}`);
          await leave(s).catch(() => {});
        }
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("'Start again' on each of the nine written exercises opened again (360x640): every answer cleared, and in the note's place 'Answers cleared.' with Undo (a status), on the spot Start again was, focused; Undo puts every answer and the step back as they were (still so when left and opened again), with focus on the exercise's title and the note as before; a new answer takes Undo away, its room and 'Answers cleared.' staying",
      undo.length === 0, undo.slice(0, 4).join(' | '));

    // Quick second taps, and the 10 seconds, at large text too.
    const quick = [];
    for (const [w, h, k] of [[360, 640, 1], [360, 640, 2], [412, 915, 2], [320, 640, 1.3]]) {
      const where = `${w}x${h} ${Math.round(k * 100)}%`;
      const { c, s, page } = await scene(w, h, k);
      try {
        await s.openExercise('Soften and Allow');
        await s.ov().locator('.label-input').fill('A tight band across my chest');
        await leave(s);
        await s.openExercise('Soften and Allow');
        await s.wait(700);
        const kept = await shown(page);
        const at = await touch(page, s.ov().getByRole('button', { name: 'Start again' }));
        await s.wait(200);
        await page.touchscreen.tap(at.x, at.y);
        await s.wait(150);
        if ((await note(page) || {}).button !== 'Undo') quick.push(`${where}: a second tap 200ms after Start again was taken: ${JSON.stringify(await note(page))}`);
        await s.wait(500);
        await page.touchscreen.tap(at.x + 4, at.y);
        await s.wait(300);
        if (await shown(page) !== kept) quick.push(`${where}: Undo 700ms after Start again not taken`);
        await page.touchscreen.tap(at.x, at.y);
        await s.wait(900);
        await page.touchscreen.tap(at.x, at.y);
        await s.wait(150);
        if (await shown(page) !== kept || (await note(page) || {}).button !== 'Start again') quick.push(`${where}: a tap 300ms or 1200ms after Undo, where it was, started it again`);
        await s.wait(450);
        await page.touchscreen.tap(at.x, at.y);
        await s.wait(200);
        if ((await note(page) || {}).button !== 'Undo') quick.push(`${where}: Start again 1600ms after Undo not taken`);
        // Left to itself, focused, Undo goes after 10 seconds (its room and 'Answers cleared.' stay),
        // and focus to the title.
        await s.wait(10200);
        const gone = await page.evaluate(() => ({ title: !!document.activeElement && document.activeElement.classList.contains('exercise-title'), value: document.querySelector('.exercise-modal .label-input').value }));
        const after = await note(page);
        if (!after || !after.unseen || after.said !== 'Answers cleared.' || !gone.title || gone.value !== '') quick.push(`${where}: 10 seconds after Start again: ${JSON.stringify({ ...gone, note: after })}`);
      } catch (e) {
        quick.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("… a quick second tap where Start again was (200ms) or where Undo was (300ms, 1200ms) takes nothing, Undo 700ms after Start again and Start again 1600ms after Undo are taken; left alone, Undo goes after 10 seconds (its room staying, unseen and unreachable) with focus on the title (360x640 at 100% and 200%, 412x915 at 200%, 320x640 at 130%)",
      quick.length === 0, quick.slice(0, 4).join(' | '));

    // Values Compass: the line saying why a fourth is not chosen, on the screen as the tap is made
    // (round 15: its place above Continue was below the screen, so nothing seemed to happen). A
    // finger's tap on each of the five dimmed cards with the card near the top, in the middle and near
    // the bottom of the screen, and on the fourth card with the screen not scrolled where it is in
    // view: the line whole in the exercise's screen, the card where it was, three still chosen. Where
    // the whole step is on the screen, the line is in its place above Continue.
    const seenAt = [];
    let fourthTaps = 0;
    for (const [w, h, k] of [[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 2], [320, 568, 2], [360, 780, 1.5], [393, 851, 0.85], [412, 915, 0.9]]) {
      const where = `${w}x${h} ${Math.round(k * 100)}%`;
      const { c, s, page } = await scene(w, h, k);
      const card = name => page.evaluate(name => {
        const b = [...document.querySelectorAll('.exercise-modal .domain-card')].find(e => e.querySelector('.domain-name').textContent.replace(/\u00ad/g, '') === name);
        const r = b.getBoundingClientRect();
        return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, top: r.top, bottom: r.bottom };
      }, name);
      const after = () => page.evaluate(() => {
        const sc = document.querySelector('.exercise-modal .exercise-scroll'), v = sc.getBoundingClientRect();
        const line = sc.querySelector('.values-full'), r = line.getBoundingClientRect();
        const cont = [...sc.querySelectorAll('button')].find(b => /^Continue/.test(b.textContent)).getBoundingClientRect();
        return { said: line.textContent, whole: r.height > 0 && r.top >= v.top - 0.5 && r.bottom <= v.bottom + 0.5, box: [Math.round(r.top), Math.round(r.bottom)], view: [Math.round(v.top), Math.round(v.bottom)],
          inPlace: r.bottom <= cont.top + 0.5 && cont.top - r.bottom < 16, chosen: [...sc.querySelectorAll('.domain-card[aria-pressed="true"]')].length, fits: sc.scrollHeight <= sc.clientHeight + 1 };
      });
      try {
        await s.openExercise('Values Compass');
        await s.wait(300);
        // The first three, and the fourth card where it is in view as the step opens.
        const names = ['Relationships', 'Health', 'Work & Career', 'Personal Growth'];
        const opened = await Promise.all(names.map(card));
        const view = await page.evaluate(() => { const v = document.querySelector('.exercise-modal .exercise-scroll').getBoundingClientRect(); return [v.top, v.bottom]; });
        const unscrolled = opened.every(b => b.top >= view[0] && b.bottom <= view[1]);
        for (const d of names.slice(0, 3)) {
          if (unscrolled) await page.touchscreen.tap((await card(d)).x, (await card(d)).y);
          else await touch(page, s.ov().locator('.domain-card', { hasText: d }));
          await s.wait(300);
        }
        await s.wait(300);
        const cases = [];
        if (unscrolled) cases.push({ name: 'Personal Growth', at: null });
        for (const name of ['Personal Growth', 'Fun & Creativity', 'Community', 'Family', 'Meaning & Spirit']) for (const at of [0.2, 0.5, 0.8]) cases.push({ name, at });
        for (const { name, at } of cases) {
          // The line cleared first (an area taken off and put back), then the card put where it is to be.
          if ((await after()).said) {
            for (let i = 0; i < 2; i++) {
              await page.evaluate(() => [...document.querySelectorAll('.exercise-modal .domain-card')].find(e => e.textContent.includes('Health')).click());
              await s.wait(120);
            }
          }
          if (at !== null) {
            await page.evaluate(([name, at]) => {
              const sc = document.querySelector('.exercise-modal .exercise-scroll'), v = sc.getBoundingClientRect();
              const b = [...sc.querySelectorAll('.domain-card')].find(e => e.querySelector('.domain-name').textContent.replace(/\u00ad/g, '') === name).getBoundingClientRect();
              sc.scrollTop += (b.top + b.bottom) / 2 - (v.top + at * (v.bottom - v.top));
            }, [name, at]);
            await s.wait(150);
          }
          const b = await card(name);
          if (b.top < view[0] || b.bottom > view[1]) continue; // (not wholly on the screen there: the scroll ends first)
          if ((await after()).said) seenAt.push(`${where}: the line still showed before the tap on ${name}`);
          await page.touchscreen.tap(b.x, b.y);
          await s.wait(300);
          fourthTaps++;
          const m = await after(), moved = (await card(name)).top - b.top;
          const what = `${where}, ${name} ${at === null ? 'as the step opened' : `${Math.round(at * 100)}% down`}`;
          if (!m.said || !m.whole) seenAt.push(`${what}: the line ${m.said ? `at ${m.box} on a screen ${m.view}` : 'not shown'}`);
          if (Math.abs(moved) > 0.5) seenAt.push(`${what}: the card moved ${Math.round(moved)}px`);
          if (m.chosen !== 3) seenAt.push(`${what}: ${m.chosen} chosen`);
          if (m.fits && !m.inPlace) seenAt.push(`${what}: the step fits the screen but the line is not in its place above Continue`);
          if (w === 360 && k === 1 && at === null) await page.screenshot({ path: `${OUT}/e15-values-fourth-held-360-100.png` });
        }
      } catch (e) {
        seenAt.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("Values Compass: a finger's tap on a dimmed fourth area (each of the five, near the top, in the middle and near the bottom of the screen, and the fourth card as the step opens where it is in view) shows why at once, the line whole on the screen (held at its bottom where its place above Continue is below it), the card not moving and three still chosen (360x640 at 100% and 200%, 320x640 at 130%, 412x915 at 200%, 320x568 at 200%, 360x780 at 150%, 393x851 at 85%, 412x915 at 90%)",
      seenAt.length === 0 && fourthTaps >= 80, `${fourthTaps} taps; ${seenAt.slice(0, 5).join(' | ')}`);

    // After 'Start again', nothing moves (round 15): Values Compass, the first answer given while Undo
    // shows and a second tap 250ms later where the next card was (it chooses that card); left alone
    // for 11 seconds, the screen at its top; and 5-4-3-2-1, the first letter typed in the first field.
    const still = [];
    for (const [w, h, k] of [[360, 640, 1], [360, 640, 2], [393, 851, 0.85], [412, 915, 0.85], [360, 640, 1.3], [393, 851, 0.9]]) {
      const where = `${w}x${h} ${Math.round(k * 100)}%`;
      const { c, s, page } = await scene(w, h, k);
      const tops = () => page.evaluate(() => {
        const sc = document.querySelector('.exercise-modal .exercise-scroll');
        const out = { scroll: sc.scrollTop };
        for (const e of sc.querySelectorAll('.exercise-rationale, .domain-card, .sense-input')) {
          const name = e.classList.contains('exercise-rationale') ? 'ACT card' : e.classList.contains('sense-input') ? `field ${Object.keys(out).filter(k => k.startsWith('field')).length + 1}` : e.querySelector('.domain-name').textContent.replace(/\u00ad/g, '');
          const r = e.getBoundingClientRect();
          out[name] = { top: r.top, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
        }
        return out;
      });
      const moved = (a, b, names) => names.map(n => [n, b[n].top - a[n].top]).filter(([, d]) => Math.abs(d) > 1).map(([n, d]) => `${n} ${Math.round(d)}px`);
      const reopenCleared = async (title, keep) => {
        await s.openExercise(title);
        await s.wait(300);
        await keep();
        await leave(s);
        await s.openExercise(title);
        await s.ov().locator('.draft-note').waitFor();
        await s.wait(600);
        await touch(page, s.ov().getByRole('button', { name: 'Start again' }));
        await s.wait(700);
      };
      try {
        // The first answer, then a second tap where Health was.
        await reopenCleared('Values Compass', () => s.ov().locator('.domain-card', { hasText: 'Relationships' }).evaluate(e => e.click()));
        await page.evaluate(() => { const r = document.querySelector('.exercise-modal .domain-card'), sc = r.closest('.exercise-scroll'); const v = sc.getBoundingClientRect(), b = r.getBoundingClientRect(); if (b.bottom + b.height + 12 > v.bottom) sc.scrollTop += b.top - v.top - 8; });
        await s.wait(200);
        const a = await tops();
        await page.touchscreen.tap(a.Relationships.x, a.Relationships.y);
        await s.wait(250);
        const b = await tops();
        await page.touchscreen.tap(a.Health.x, a.Health.y);
        await s.wait(300);
        const chosen = await page.evaluate(() => [...document.querySelectorAll('.exercise-modal .domain-card[aria-pressed="true"]')].map(e => e.querySelector('.domain-name').textContent.replace(/\u00ad/g, '')));
        const m1 = moved(a, b, ['ACT card', 'Relationships', 'Health']);
        if (m1.length) still.push(`${where}, Values Compass, the first answer: ${m1.join(', ')} (scrolled ${Math.round(a.scroll)})`);
        if (JSON.stringify(chosen) !== JSON.stringify(['Relationships', 'Health'])) still.push(`${where}, Values Compass: a second tap 250ms after the first answer, where Health was, left ${JSON.stringify(chosen)}`);
        const n = await note(page);
        if (!n || n.said !== 'Answers cleared.' || !n.unseen) still.push(`${where}, Values Compass, after the first answer: ${JSON.stringify(n)}`);
        await leave(s);
        // Left alone: the 10 seconds run out, the screen at its top.
        await reopenCleared('Values Compass', () => s.ov().locator('.domain-card', { hasText: 'Relationships' }).evaluate(e => e.click()));
        const t0 = await tops();
        await s.wait(10600);
        const t1 = await tops();
        const m2 = moved(t0, t1, ['ACT card', 'Relationships', 'Health']);
        if (m2.length || t0.scroll !== 0) still.push(`${where}, Values Compass, 10s after Start again: ${m2.join(', ') || 'nothing moved'} (scrolled ${Math.round(t0.scroll)})`);
        await leave(s);
        // 5-4-3-2-1: the first letter in the first field.
        await reopenCleared('5-4-3-2-1 Grounding', () => s.ov().locator('.sense-input').first().fill('The lamp'));
        const field = s.ov().locator('.sense-input').first();
        await touch(page, field);
        await s.wait(200);
        const g0 = await tops();
        await page.keyboard.type('T');
        await s.wait(250);
        const g1 = await tops();
        const m3 = moved(g0, g1, ['field 1', 'field 2']);
        if (m3.length) still.push(`${where}, 5-4-3-2-1, the first letter: ${m3.join(', ')}`);
        await leave(s);
      } catch (e) {
        still.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("After 'Start again', nothing under the note moves (within 1px): not at the first answer, given while Undo shows (Values Compass, and a second tap 250ms later where Health was chooses Health; 5-4-3-2-1's first letter), nor when Undo's 10 seconds run out with the screen at its top; 'Answers cleared.' stays, Undo's room unseen (360x640 at 100%, 130% and 200%, 393x851 at 85% and 90%, 412x915 at 85%)",
      still.length === 0, still.slice(0, 5).join(' | '));

    // Name the Story's closing screen.
    const story = [];
    for (const [w, h, k] of [[360, 640, 1], [360, 640, 2], [412, 915, 1.3]]) {
      const where = `${w}x${h} ${Math.round(k * 100)}%`;
      const { c, s, page } = await scene(w, h, k);
      try {
        await s.openExercise('Name the Story');
        await s.ov().locator('.label-input').fill("The I'm not good enough story");
        await touch(page, s.ov().getByRole('button', { name: 'I practiced the phrase' }));
        await s.ov().locator('.completion-screen').waitFor();
        await s.wait(500);
        const end = await page.evaluate(() => {
          const cs = document.querySelector('.exercise-modal .completion-screen');
          const finish = cs.querySelector('.main-action .btn-primary');
          return { phrase: (cs.querySelector('.label-box-text') || {}).textContent, msg: /Whenever that story shows up/.test(cs.textContent), finish: finish && finish.textContent, intro: /Our minds tell familiar stories/.test(document.querySelector('.exercise-modal .exercise-scroll').textContent) };
        });
        if (end.phrase !== `"Oh, there goes the I'm not good enough story again."` || !end.msg || end.finish !== 'Finish' || end.intro) story.push(`${where}: ${JSON.stringify(end)}`);
        if (await practised(page, 'name-the-story') !== 1) story.push(`${where}: counted ${await practised(page, 'name-the-story')} times on its closing screen`);
        if (w === 360 && k === 2) await page.screenshot({ path: `${OUT}/e14-story-end-360-200.png` });
        await s.ov().locator('.completion-screen .main-action .btn-primary').evaluate(e => e.click());
        await s.wait(300);
        if (await s.ov().count() !== 0 || await practised(page, 'name-the-story') !== 1) story.push(`${where}: after Finish: open ${await s.ov().count()}, counted ${await practised(page, 'name-the-story')}`);
        await s.openExercise('Name the Story');
        if (await s.ov().locator('.draft-note').count() || await s.ov().locator('.label-input').inputValue() !== '') story.push(`${where}: opened again, not new`);
      } catch (e) {
        story.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check("Name the Story: 'I practiced the phrase' opens its closing screen, with the phrase and what to do with it, and Finish in its bar; the practice counted once, Finish leaving, the next opening new (360x640 at 100% and 200%, 412x915 at 130%)",
      story.length === 0, story.slice(0, 4).join(' | '));

    // Name the Story's phrase, as the story is written (round 17): the thought alone is named as a
    // story too; a story that says it is one gets no second 'story'; the phrase gives its own 'the'
    // and full stop. The same on the practice and on the closing screen.
    const ROWS = [
      ["The I'm not good enough story", "the I'm not good enough story"],
      ["I'm not good enough", "the I'm not good enough story"],
      ['the story where I fail', 'the story where I fail'],
      ["I can't cope.", "the I can't cope story"],
      ['The worst will happen!', 'the worst will happen story'],
      ['  The Something bad will happen story  ', 'the Something bad will happen story'],
      ['Catastrophizing?', 'the Catastrophizing story'],
      ['The story.', 'the story'],
    ];
    const phrases = [];
    {
      const { c, s, page } = await scene(360, 640, 1);
      for (const [typed, named] of ROWS) {
        try {
          await s.openExercise('Name the Story');
          await s.ov().locator('.label-input').fill(typed);
          await s.wait(150);
          const want = `"Oh, there goes ${named} again."`;
          const practice = await s.ov().locator('.label-box-text').first().textContent();
          await touch(page, s.ov().getByRole('button', { name: 'I practiced the phrase' }));
          await s.ov().locator('.completion-screen').waitFor();
          const end = await s.ov().locator('.completion-screen .label-box-text').textContent();
          if (practice !== want || end !== want) phrases.push(`'${typed}': practice ${practice}, closing ${end}, not ${want}`);
          await s.ov().locator('.completion-screen .main-action .btn-primary').evaluate(e => e.click());
          await s.wait(300);
        } catch (e) {
          phrases.push(`'${typed}': ${String(e.message).split('\n')[0]}`);
        }
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
    check(`Name the Story's practice phrase names the story as a story however it is written (${ROWS.length} ways: "I'm not good enough" gives "Oh, there goes the I'm not good enough story again.", 'the story where I fail' no second 'story', "I can't cope." no stray full stop, "The I'm not good enough story" as before), the same on the practice and the closing screen`,
      phrases.length === 0, phrases.slice(0, 4).join(' | '));
  }

  // ── No word split without a hyphen: every exercise's title, and the Values Compass's areas on
  //    their cards, at 130% text on 320x640 and at 200% on 320x640, 360x640 and 412x915, in the
  //    test browser's fonts and in Android's (Roboto, android-fonts.cjs). A word wider than its line
  //    breaks only with a hyphen drawn at the end of the line (where it may: useHyphenated, or where
  //    the browser hyphenates it), or after a dash; and a word that fits on a line of its own is never
  //    hyphenated ('Box' over 'Breathing', not 'Box Breath-' over 'ing').
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const TITLES = ['Box Breathing', 'Physiological Sigh', '4-7-8 Breathing', '5-4-3-2-1 Grounding', 'Brief Body Scan', 'Leaves on a Stream', 'Thought Labeling',
      'Name the Story', 'Make Room', 'Soften and Allow', 'Values Compass', 'The Observer Self', 'Coming Back to Now', 'One Small Step'];
    // Each word of the elements' text that is on more than one line, as laid out (word-breaks.cjs).
    const { breaks } = require('./word-breaks.cjs');
    const runs = [];
    for (const [w, h, text] of [[320, 640, 1.3], [320, 640, 2], [360, 640, 2], [412, 915, 2]]) for (const android of [false, true]) runs.push({ w, h, text, android });
    const split = [], over = [];
    let words = 0, hyphenated = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      if (r.android) await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c);
      const where = `${r.w}x${r.h} ${Math.round(r.text * 100)}%${r.android ? ' (Android fonts)' : ''}`;
      try {
        await s.load();
        await s.page.evaluate(() => document.fonts.ready);
        for (const title of TITLES) {
          await s.openExercise(title);
          await s.wait(250);
          for (const b of await s.page.evaluate(breaks, '.exercise-modal .exercise-title, .exercise-modal .domain-name')) {
            words++;
            if (b.shown.includes('-|')) hyphenated++;
            if (b.bare) split.push(`${where}, ${title}: '${b.shown}' (a line ${b.line}px)`);
            if (b.fits) over.push(`${where}, ${title}: '${b.shown}' hyphenated, but it fits on a line (${b.line}px)`);
          }
          if (title === 'Values Compass' && r.w === 320 && r.text === 2 && r.android) await s.page.screenshot({ path: `${OUT}/e10-values-cards-320-200.png` });
          if (title === 'Physiological Sigh' && r.w === 360 && r.text === 2 && r.android) await s.page.screenshot({ path: `${OUT}/e10-sigh-title-360-200.png` });
          await s.tap(s.ov().locator('.back-btn'), 'Close exercise');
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
    check("at 130% text on 320x640 and 200% on 320x640, 360x640 and 412x915, in the test fonts and Android's: no word of an exercise's title or a Values Compass area's name is split without a hyphen ('Relationship|s', 'Physiologic|al')",
      split.length === 0 && hyphenated >= 20, [`${words} words broken, ${hyphenated} with a hyphen`, ...split.slice(0, 4)].join('; '));
    check('… and a word that fits on a line of its own is not hyphenated', over.length === 0, over.slice(0, 4).join('; '));
  }


  // ── The written exercises' short answers (Thought Labeling's thought, Name the Story's story,
  //    Soften and Allow's where and what, Values Compass's intentions, One Small Step's when and where,
  //    5-4-3-2-1 Grounding's things noticed, the thought for a leaf) wrap and grow: each is one line
  //    tall, as the text field it was, at normal text size; its placeholder is whole (on one line in
  //    Android's fonts on 320-412 wide phones at 200%, all but One Small Step's); a long answer shows whole, a line
  //    taller for each line it wraps onto, nothing scrolled out of sight sideways, also where the
  //    browser cannot size a field to its words (sized by script); it is kept, exactly as written, when
  //    the exercise is left and opened again, and shows whole then. Enter never starts a new line: in
  //    Thought Labeling it notices the thought, as before; in Leaves on a Stream it puts the thought on
  //    a leaf, as before, the keyboard staying up for the next; in Values Compass and Grounding it goes
  //    on to the next field, then puts the keyboard away; elsewhere it puts the keyboard away. A pasted
  //    line break becomes a space.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const LONG = {
      'Thought Labeling': 'I am going to say something stupid in the meeting and everyone will realise I do not belong there',
      'Name the Story': "The I'm not good enough and everyone will find out story",
      'Soften and Allow': 'A tight band right across my chest and up into my throat',
      'Soften and Allow, describe': 'Heavy, grey, about the size of a fist, and pulsing',
      'Values Compass': 'I want to listen properly to the people I love, even when I am tired',
      'One Small Step': 'Tomorrow at 9am at the library, before lunch, at the table by the window',
      '5-4-3-2-1 Grounding': 'The blue mug on my desk with the chipped handle',
      'Leaves on a Stream': 'I am going to mess this up and everyone will see I do not know what I am doing',
    };
    // Whose placeholder is on one line at 200% in Android's fonts too (the others wrap there).
    const SHORT_EXAMPLE = ['Thought Labeling', 'Name the Story', 'Soften and Allow', 'Soften and Allow, describe', 'Values Compass', '5-4-3-2-1 Grounding', 'Leaves on a Stream'];
    // The field's box against what is in it, and the height of a one-line text field with its class.
    const field = (page, sel) => page.locator(sel).first().evaluate(e => {
      const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      const probe = document.createElement('input');
      probe.className = e.className;
      probe.style.cssText = 'position: absolute; visibility: hidden; left: 0; top: 0';
      e.parentElement.appendChild(probe);
      const one = probe.getBoundingClientRect().height;
      probe.remove();
      const inner = e.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const line = parseFloat(cs.lineHeight) || inner;
      return { tag: e.tagName, h: Math.round(r.height * 10) / 10, one: Math.round(one * 10) / 10, cut: e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1 || e.scrollLeft > 0,
        right: Math.round(r.right), vw: innerWidth, value: e.value, ph: e.placeholder, fontPx: parseFloat(cs.fontSize), inner };
    });
    const steps = [
      ['Thought Labeling', '.label-input', async () => {}],
      ['Name the Story', '.label-input', async () => {}],
      ['Soften and Allow', '.label-input', async () => {}],
      ['Soften and Allow, describe', '.label-input', async s => { await s.ov().locator('.label-input').fill('Chest'); await s.tap(s.btn('I found it', s.ov())); await s.wait(150); await s.ov().locator('.label-input').fill(''); }],
      ['Values Compass', '.intention-input', async s => {
        for (const d of ['Relationships', 'Health']) await s.tap(s.ov().locator('.domain-card', { hasText: d }), d);
        await s.tap(s.ov().getByRole('button', { name: /^Continue with/ }));
        await s.wait(150);
      }],
      ['One Small Step', '#oss-when', async () => {}],
      ['5-4-3-2-1 Grounding', '.sense-input', async () => {}],
      ['Leaves on a Stream', '.thought-input', async () => {}],
    ];
    const runs = [];
    for (const [w, h, text] of [[320, 640, 2], [360, 640, 2], [412, 915, 2], [320, 640, 1.3], [360, 640, 1]]) {
      for (const android of [true, false]) runs.push({ w, h, text, android, script: false });
    }
    runs.push({ w: 360, h: 640, text: 2, android: true, script: true }, { w: 360, h: 640, text: 1, android: true, script: true }, { w: 320, h: 640, text: 1.3, android: false, script: true });
    const wrong = [];
    let grown = 0, checked = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      if (r.android) await c.page.addInitScript(AF.init, AF.css);
      // A WebView older than Chrome 123: no field-sizing, so the app sizes the fields itself.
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
        for (const [name, sel, reach] of steps) {
          const title = name.replace(/, .*/, '');
          if (!name.includes(', ')) await s.openExercise(title);
          await reach(s);
          await s.wait(150);
          const at = `${where}, ${name}`;
          const empty = await field(page, `.exercise-modal ${sel}`);
          checked++;
          if (empty.tag !== 'TEXTAREA') wrong.push(`${at}: a ${empty.tag}, not a field that wraps`);
          if (empty.cut) wrong.push(`${at}: the placeholder '${empty.ph}' is cut`);
          if (Math.abs(empty.h - empty.one) > 1 && (r.text === 1 || (r.android && r.text === 2 && SHORT_EXAMPLE.includes(name))))
            wrong.push(`${at}: empty, ${empty.h}px tall, not one line as a text field (${empty.one}px)`);
          const input = s.ov().locator(sel).first();
          await input.fill(LONG[name]);
          await s.wait(100);
          const full = await field(page, `.exercise-modal ${sel}`);
          if (full.cut) wrong.push(`${at}: the answer is cut (${full.h}px tall)`);
          if (full.right > full.vw) wrong.push(`${at}: runs off the screen (${full.right} > ${full.vw})`);
          if (full.h > empty.h + 1) grown++;
          else if (r.text >= 1.3) wrong.push(`${at}: a long answer does not wrap onto more lines (${full.h}px, empty ${empty.h}px)`);
          if (r.w === 360 && r.text === 2 && r.android && !r.script && name === 'Values Compass') await page.screenshot({ path: `${OUT}/e11-values-intention-360-200.png` });
          if (r.w === 360 && r.text === 2 && r.android && !r.script && name === 'Thought Labeling') await page.screenshot({ path: `${OUT}/e11-thought-360-200.png` });
          // Kept as written, and whole, when opened again.
          if (['Thought Labeling', 'Values Compass', 'Soften and Allow, describe', 'One Small Step', '5-4-3-2-1 Grounding', 'Leaves on a Stream'].includes(name)) {
            await s.tap(s.ov().locator('.back-btn'), 'Close exercise');
            await s.wait(300);
            await s.openExercise(title);
            await s.wait(250);
            const again = await field(page, `.exercise-modal ${sel}`);
            if (again.value !== LONG[name]) wrong.push(`${at}: opened again, '${again.value}' (written: '${LONG[name]}')`);
            if (again.cut || Math.abs(again.h - full.h) > 1) wrong.push(`${at}: opened again, ${again.h}px tall (was ${full.h}px)${again.cut ? ', cut' : ''}`);
            await s.tap(s.ov().getByRole('button', { name: 'Start again' }), 'Start again');
            await s.wait(150);
            await reach(s);
            await s.wait(150);
            await input.fill(LONG[name]);
          }
          // Enter, and a pasted line break, never make a second line.
          if (r.w === 360 && r.text === 1 && !r.script) {
            await input.fill('First part\nsecond part');
            if (await input.inputValue() !== 'First part second part') wrong.push(`${at}: a pasted line break kept: ${JSON.stringify(await input.inputValue())}`);
            await input.fill('My answer');
            await input.focus();
            await page.keyboard.press('End');
            await page.keyboard.press('Enter');
            await s.wait(150);
            const after = await page.evaluate(sel => {
              const field = document.querySelector(`.exercise-modal ${sel}`);
              return { focused: document.activeElement && document.activeElement.id, still: document.activeElement === field, own: field.enterKeyHint,
                hint: [...document.querySelectorAll('.exercise-modal .answer-field')].map(t => t.enterKeyHint) };
            }, sel);
            if (name === 'Thought Labeling') {
              const noticed = await s.ov().getByText('Step 1').count() > 0;
              if (!noticed) wrong.push(`${at}: Enter did not notice the thought`);
              if (await input.inputValue() !== 'My answer') wrong.push(`${at}: Enter changed the thought: ${JSON.stringify(await input.inputValue())}`);
              if (after.own !== 'done') wrong.push(`${at}: the keyboard's key is '${after.own}', not Done`);
            } else if (name === 'Values Compass') {
              if (await input.inputValue() !== 'My answer') wrong.push(`${at}: Enter added a line: ${JSON.stringify(await input.inputValue())}`);
              if (after.focused !== 'intention-health') wrong.push(`${at}: Enter went to '${after.focused}', not the next intention`);
              if (after.hint.join(',') !== 'next,done') wrong.push(`${at}: the keyboard's keys are ${after.hint.join(',')}, not next then done`);
              await page.keyboard.type('Walk');
              await page.keyboard.press('Enter');
              await s.wait(100);
              const last = await page.evaluate(() => ({ focused: document.activeElement && document.activeElement.tagName, value: document.getElementById('intention-health').value }));
              if (last.value !== 'Walk' || last.focused === 'TEXTAREA') wrong.push(`${at}: Enter on the last intention: ${JSON.stringify(last)}`);
            } else if (name === 'Leaves on a Stream') {
              const leaf = await s.ov().locator('.leaf', { hasText: 'My answer' }).count();
              if (!leaf) wrong.push(`${at}: Enter did not put the thought on a leaf`);
              if (await input.inputValue() !== '' || !after.still) wrong.push(`${at}: after Enter the field holds ${JSON.stringify(await input.inputValue())}${after.still ? '' : ' and the keyboard went away'}`);
              if (after.own !== 'done') wrong.push(`${at}: the keyboard's key is '${after.own}', not Done`);
            } else if (name === '5-4-3-2-1 Grounding') {
              if (await input.inputValue() !== 'My answer') wrong.push(`${at}: Enter added a line: ${JSON.stringify(await input.inputValue())}`);
              if (after.focused !== 'sense-0-1') wrong.push(`${at}: Enter went to '${after.focused}', not the next thing`);
              if (after.hint.length !== 15 || after.hint.slice(0, 14).some(h => h !== 'next') || after.hint[14] !== 'done') wrong.push(`${at}: the keyboard's keys are ${after.hint.join(',')}, not next then done`);
              await page.locator('#sense-4-0').focus();
              await page.keyboard.press('Enter');
              await s.wait(100);
              if (await page.evaluate(() => document.activeElement && document.activeElement.tagName) === 'TEXTAREA') wrong.push(`${at}: Enter on the last thing left the keyboard up`);
            } else {
              if (await input.inputValue() !== 'My answer') wrong.push(`${at}: Enter added a line: ${JSON.stringify(await input.inputValue())}`);
              if (after.still) wrong.push(`${at}: Enter left the keyboard up`);
              if (after.own !== 'done') wrong.push(`${at}: the keyboard's key is '${after.own}', not Done`);
            }
            // Enter with nothing written notices nothing.
            if (name === 'Thought Labeling') {
              await s.ov().getByRole('button', { name: 'Notice another thought' }).click();
              await s.wait(100);
              await input.focus();
              await page.keyboard.press('Enter');
              await s.wait(100);
              if (await s.ov().getByText('Step 1').count() > 0 || await input.inputValue() !== '') wrong.push(`${at}: Enter with nothing written: ${JSON.stringify(await input.inputValue())}`);
            }
          }
          const next = steps[steps.findIndex(x => x[0] === name) + 1];
          if (!next || !next[0].startsWith(title)) {
            await s.tap(s.ov().locator('.back-btn'), 'Close exercise');
            await s.wait(300);
          }
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("the written exercises' short answers (One Small Step's when and where, Grounding's things and the thought for a leaf too), at 100-200% text on 320-412 wide phones, in the test fonts and Android's, and where the field is sized by script: one line tall at normal size as before, the placeholder whole, a long answer whole on as many lines as it takes, kept as written when opened again; Enter adds no line (it notices the thought in Thought Labeling, puts the thought on a leaf, goes on to the next field in Values Compass and Grounding)",
      wrong.length === 0 && grown >= checked * 0.6, [`${checked} fields, ${grown} grew`, ...wrong.slice(0, 6)].join('; '));
  }

  // ── The first letter typed into an empty answer field changes nothing around it: the field keeps
  //    its height (at large text on a narrow phone its example can take two lines, and a short answer
  //    only one), so nothing under it moves, and Grounding's tick and Leaves on a Stream's + stay where
  //    they are, on the field's first line; nor does taking the letter out again, and the tick and +
  //    stay put as the answer wraps onto more lines. Every short answer of the written exercises
  //    (Thought Labeling, Name the Story, both of Soften and Allow's, Values Compass's intentions, One
  //    Small Step's when and where, three of Grounding's and the thought for a leaf), typed as a person
  //    types (keys, not filled in), at 320x640 and 360x640 at 100%, 170% and 200% text in Android's
  //    fonts and the test browser's, and where the field is sized by script.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const LONG = 'The blue mug on my desk with the chipped handle and the tea gone cold';
    const values = async s => {
      for (const d of ['Relationships', 'Health']) await s.tap(s.ov().locator('.domain-card', { hasText: d }), d);
      await s.tap(s.ov().getByRole('button', { name: /^Continue with/ }));
      await s.wait(150);
    };
    // Each exercise, how to reach its fields, and the fields (with the control beside each, if any).
    const FLOWS = [
      ['Thought Labeling', null, [['.label-input']]],
      ['Name the Story', null, [['.label-input']]],
      ['Soften and Allow', null, [['.label-input']]],
      ['Soften and Allow', async s => { await s.ov().locator('.label-input').fill('Chest'); await s.tap(s.btn('I found it', s.ov())); await s.wait(150); await s.ov().locator('.label-input').fill(''); await s.wait(100); }, [['.label-input']]],
      ['Values Compass', values, [['#intention-relationships'], ['#intention-health']]],
      ['One Small Step', null, [['#oss-when']]],
      ['5-4-3-2-1 Grounding', null, [['#sense-0-0', '.sense-check'], ['#sense-2-1', '.sense-check'], ['#sense-4-0', '.sense-check']]],
      ['Leaves on a Stream', null, [['.thought-input', '.thought-add-btn']]],
    ];
    const at = (page, sel, ctl) => page.evaluate(({ sel, ctl }) => {
      const f = document.querySelector(`.exercise-modal ${sel}`);
      const row = f.parentElement;
      const c = ctl && row.querySelector(ctl);
      const r = f.getBoundingClientRect();
      // What comes after the field's row on the screen (the next row, or the next thing below).
      let below = row.nextElementSibling || row.parentElement.nextElementSibling;
      while (below && !below.getClientRects().length) below = below.nextElementSibling;
      const round = x => Math.round(x * 100) / 100;
      return { h: round(r.height), top: round(r.top), ctl: c ? round(c.getBoundingClientRect().top) : null, below: below ? round(below.getBoundingClientRect().top) : null };
    }, { sel, ctl });
    const runs = [];
    for (const w of [320, 360]) for (const text of [1, 1.7, 2]) for (const android of [true, false]) runs.push({ w, text, android });
    runs.push({ w: 320, text: 2, android: true, script: true }, { w: 360, text: 1.7, android: false, script: true });
    const moved = [];
    let typed = 0, twoLineExamples = 0, wrapped = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: 640, text: r.text }, {});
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
      const where = `${r.w}x640 ${Math.round(r.text * 100)}%${r.android ? ' (Android fonts)' : ''}${r.script ? ' (sized by script)' : ''}`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        let open = null;
        for (const [title, reach, fields] of FLOWS) {
          if (open !== title || !reach) {
            if (open) { await s.tap(s.ov().locator('.back-btn'), 'Close exercise'); await s.wait(300); }
            await s.openExercise(title);
            await s.wait(200);
            open = title;
          }
          if (reach) await reach(s);
          for (const [sel, ctl] of fields) {
            const name = `${where}, ${title} ${sel}`;
            const field = s.ov().locator(sel).first();
            await field.evaluate(e => e.scrollIntoView({ block: 'center' }));
            await s.wait(80);
            const empty = await at(page, sel, ctl);
            // The example on two lines or more: taller than the field with one letter in a copy of it.
            if (await field.evaluate(e => { const c = e.cloneNode(); c.value = 'a'; c.style.cssText = `position: absolute; visibility: hidden; width: ${e.offsetWidth}px`; e.after(c); const h = c.offsetHeight; c.remove(); return h < e.offsetHeight - 4; })) twoLineExamples++;
            await field.focus();
            await page.keyboard.type('a');
            await s.wait(120);
            const letter = await at(page, sel, ctl);
            await page.keyboard.press('Backspace');
            await s.wait(120);
            const cleared = await at(page, sel, ctl);
            typed++;
            const moves = (a, b) => [
              Math.abs(a.h - b.h) > 0.5 && `the field ${a.h} -> ${b.h}px tall`,
              a.ctl !== null && Math.abs((a.ctl - a.top) - (b.ctl - b.top)) > 0.5 && `${ctl} ${Math.round((b.ctl - b.top - a.ctl + a.top) * 100) / 100}px`,
              a.below !== null && Math.abs((a.below - a.top) - (b.below - b.top)) > 0.5 && `what is below ${Math.round((b.below - b.top - a.below + a.top) * 100) / 100}px`,
            ].filter(Boolean);
            const m1 = moves(empty, letter), m2 = moves(empty, cleared);
            if (m1.length) moved.push(`${name}: the first letter moved ${m1.join(', ')}`);
            if (m2.length) moved.push(`${name}: taking it out again moved ${m2.join(', ')}`);
            // A long answer: the field grows, the tick or + stays beside its first line.
            if (ctl) {
              await field.fill(LONG);
              await s.wait(120);
              const long = await at(page, sel, ctl);
              if (long.h > empty.h + 4) wrapped++;
              if (Math.abs((long.ctl - long.top) - (empty.ctl - empty.top)) > 0.5) moved.push(`${name}: a long answer moved ${ctl} ${Math.round((long.ctl - long.top - empty.ctl + empty.top) * 100) / 100}px`);
              await field.fill('');
            }
            await page.evaluate(() => document.activeElement && document.activeElement.blur());
            if (r.w === 320 && r.text === 2 && r.android && !r.script && sel === '.thought-input') await page.screenshot({ path: `${OUT}/e12-leaves-field-320-200.png` });
          }
        }
      } catch (e) {
        moved.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < runs.length) await one(runs[next++]); }));
    check("the first letter typed into an empty answer field (every short answer of the written exercises, Grounding's and the thought for a leaf included), and taking it out again, change neither the field's height nor what is below it, nor where Grounding's tick and Leaves on a Stream's + are; they stay beside the first line as an answer wraps (320x640 and 360x640, 100-200% text, Android's fonts and the test browser's, and sized by script)",
      moved.length === 0 && typed === runs.length * 11 && twoLineExamples >= 8 && wrapped >= runs.length, [`${typed} fields typed in, ${twoLineExamples} with an example on two lines, ${wrapped} long answers wrapped`, ...moved.slice(0, 6)].join('; '));
  }

  // ── No answer field in the written exercises scrolls sideways, with its placeholder or with a long
  //    answer: every field of Thought Labeling, Name the Story, Make Room (each step), Soften and Allow
  //    (both), Coming Back to Now, One Small Step, Values Compass, 5-4-3-2-1 Grounding and Leaves on a
  //    Stream, at 320, 360 and 412 wide and 100%, 130% and 200% text, in Android's fonts and the test
  //    browser's: what is in it wraps inside it, and it stays on the screen.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const LONG = 'Tomorrow morning before work, at the kitchen table by the window, with a cup of tea and my phone in another room';
    const next = async s => { await s.ov().getByRole('button', { name: /^Next:/ }).evaluate(e => e.click()); await s.wait(150); };
    // Each exercise: how to reach each screen with fields after the first (the fields on it are written in first).
    const FLOWS = [
      ['Thought Labeling', []],
      ['Name the Story', []],
      ['Make Room', [next, next, next]],
      ['Soften and Allow', [async s => { await s.tap(s.btn('I found it', s.ov())); await s.wait(150); }]],
      ['Coming Back to Now', []],
      ['One Small Step', []],
      ['Values Compass', [], async s => {
        for (const d of ['Relationships', 'Health']) await s.tap(s.ov().locator('.domain-card', { hasText: d }), d);
        await s.tap(s.ov().getByRole('button', { name: /^Continue with/ }));
        await s.wait(150);
      }],
      ['5-4-3-2-1 Grounding', []],
      ['Leaves on a Stream', []],
    ];
    // Each field: whether what is in it, or its placeholder (in a copy of it, as what is written: a
    // field's own scroll width leaves its placeholder out), goes out of sight sideways.
    const fields = (page, when) => page.evaluate(when => [...document.querySelectorAll('.exercise-modal textarea, .exercise-modal input[type="text"], .exercise-modal input:not([type])')].map(e => {
      const r = e.getBoundingClientRect();
      let sideways = e.scrollWidth > e.clientWidth + 1 || e.scrollLeft > 0;
      if (!e.value) {
        const copy = e.cloneNode();
        copy.value = e.placeholder;
        copy.style.cssText = `position: absolute; visibility: hidden; left: 0; top: 0; width: ${e.offsetWidth}px`;
        e.parentNode.appendChild(copy);
        sideways = sideways || copy.scrollWidth > copy.clientWidth + 1;
        copy.remove();
      }
      return { what: e.id || e.getAttribute('aria-label') || e.className.split(' ').filter(c => c !== 'answer-field')[0], tag: e.tagName, when,
        sideways, off: r.right > innerWidth + 0.5 || r.left < -0.5 };
    }), when);
    const runs = [];
    for (const [w, h] of [[320, 640], [360, 640], [412, 915]]) for (const text of [1, 1.3, 2]) for (const android of [true, false]) runs.push({ w, h, text, android });
    const wrong = [];
    let seen = 0;
    const one = async r => {
      const c = await C.openScene(browser, { id: 'x', w: r.w, h: r.h, text: r.text }, {});
      if (r.android) await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const where = `${r.w}x${r.h} ${Math.round(r.text * 100)}%${r.android ? ' (Android fonts)' : ''}`;
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        for (const [title, then, first] of FLOWS) {
          await s.openExercise(title);
          if (first) await first(s);
          for (let screen = 0; screen <= then.length; screen++) {
            await s.wait(100);
            const before = await fields(page, 'its placeholder');
            if (!before.length) wrong.push(`${where}, ${title} screen ${screen + 1}: no field`);
            const boxes = s.ov().locator('textarea, input[type="text"], input:not([type])');
            for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).fill(LONG);
            await s.wait(100);
            const after = await fields(page, 'a long answer');
            for (const f of [...before, ...after]) {
              seen++;
              if (f.sideways || f.off) wrong.push(`${where}, ${title}: '${f.what}' (${f.tag.toLowerCase()}) with ${f.when} ${f.sideways ? 'scrolls sideways' : 'runs off the screen'}`);
            }
            if (screen < then.length) await then[screen](s);
          }
          await s.tap(s.ov().locator('.back-btn'), 'Close exercise');
          await s.wait(300);
        }
      } catch (e) {
        wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    };
    let at = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (at < runs.length) await one(runs[at++]); }));
    check("no answer field of the nine written exercises (every step) scrolls sideways or runs off the screen, with its placeholder or a long answer, at 320, 360 and 412 wide and 100%, 130% and 200% text (Android's fonts and the test browser's)",
      wrong.length === 0 && seen >= runs.length * 60, [`${seen} fields looked at`, ...wrong.slice(0, 6)].join('; '));
  }

  check('no page errors', errors.length === 0, errors.join('; '));
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log('FAILED', e.message.split('\n')[0]); process.exit(1); });
