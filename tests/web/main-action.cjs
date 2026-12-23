// A screen's main action at any size (MainAction): Welcome's 'Get started', the check-in's first
// step, every exercise's first step and closing screen, and the player's closing screen, as each
// opens, on four widths (320, 360, 393, 412), eight heights (568-915) and six text sizes (100-200%),
// in the test browser's fonts and in Android's (Roboto and Noto Serif, android-fonts.cjs):
// - the main button, and the button after it (an end screen's 'Go again' or 'Play again'), are whole
//   on the screen (above the tab bar on a tab), or the screen says it goes on below (the fade with
//   its arrow), and says so only then;
// - the fade covers no line of words that is whole on the screen, a button's label included (it
//   fades only what the screen's edge, or the held bar, already cuts); it is solid only over the
//   main button's cut label, and over anything else stops short of solid (a ghost of what it cuts
//   shows); neither arrow (below the screen, under the bar) is on any letter, and each is in the
//   screen's right-hand margin, as large as half the text's height (10px at least, 16px at most);
// - nothing is cut through at the top of the screen as it opens: no line of words (a title, a
//   subtitle, the ACT line), no picture and no card (on a closing screen, a card's edge under its
//   last line may be, as long as no line in it is cut).
// The grid is sampled, evenly: Welcome and the check-in's first step on every one of its 192 sizes,
// in the test fonts where the width's, height's and text size's places in their lists add up to an
// even number and in Android's where odd; each exercise (first step and closing screen) and the
// player's closing screen on eight of them, together every width, height and text size, the fonts
// taking turns; and every one of them at 360x640 and 320x640 at 100% and 360x640 at 200% too; and
// every closing screen at 393x786 at 150% and 412x915 at 180% (Android's own text steps) in Android's
// fonts.
// Screenshots of what goes wrong go to the folder given as the first argument.
const { chromium } = require('playwright');
const C = require('../layout/capture.cjs');
const AF = require('./android-fonts.cjs');
const OUT = process.argv[2] || require('os').tmpdir();
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);

const W = [320, 360, 393, 412];
const H = [568, 600, 640, 690, 732, 780, 851, 915];
const T = [1, 1.15, 1.3, 1.5, 1.7, 2];

// Runs in the page: what is wrong with the screen as it is now. `wrap`: the main action's selector
// (the last one on the page), or null on a screen without one (`scroller` then).
function judge({ wrap: wrapSel, scroller, edges }) {
  const out = [];
  const wrap = wrapSel ? [...document.querySelectorAll(wrapSel)].pop() || null : null;
  const sc = wrap ? wrap.closest('.exercise-scroll, .screen, .player-end') : [...document.querySelectorAll(scroller)].pop();
  if (!sc) return { out: ['no screen'] };
  const floor = parseFloat(getComputedStyle(sc).getPropertyValue('--floor')) || 0;
  const s = sc.getBoundingClientRect();
  const top = s.top + sc.clientTop, bottom = top + sc.clientHeight - floor;
  const r1 = v => Math.round(v);
  // Every line of words a person sees in the scroll area, with its letters' band (the middle 70%
  // of the line's own box), and every picture and box with a background or border.
  const lines = [], boxes = [];
  const range = document.createRange();
  const seen = c => !/^transparent$|rgba\([^)]*,\s*0(\.0+)?\)$/.test(c);
  for (const el of sc.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || cs.display === 'none') continue;
    const up = parseFloat(cs.getPropertyValue('--float-up')) || 0;
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width <= 0) continue;
        lines.push({ text: n.textContent.trim().slice(0, 28), left: r.left, right: r.right, top: r.top, bottom: r.bottom,
          g0: r.top + 0.15 * r.height - up, g1: r.bottom - 0.15 * r.height, inWrap: !!wrap && wrap.contains(el), el });
      }
    }
    const r = el.getBoundingClientRect();
    const drawn = /^(IMG|svg|INPUT|TEXTAREA|CANVAS)$/.test(el.tagName) || seen(cs.backgroundColor) ||
      ['Top', 'Bottom'].some(k => parseFloat(cs[`border${k}Width`]) > 0 && seen(cs[`border${k}Color`]));
    if (drawn && r.height > 0 && r.height < 0.8 * (bottom - top) && !(wrap && wrap.contains(el))) boxes.push({ name: el.className || el.tagName, top: r.top - up, bottom: r.bottom });
  }
  // Nothing cut through at the top.
  for (const l of lines) if (l.g0 < top - 0.5 && l.g1 > top + 0.5) out.push(`'${l.text}' cut at the top (${r1(top - l.g0)}px of its letters above, ${r1(l.g1 - top)}px below)`);
  for (const b of boxes) {
    if (!(b.top < top - 1 && b.bottom > top + 1)) continue;
    // (On a closing screen a card may be cut through its edge: all its lines on one side of the top.)
    const inside = lines.filter(l => l.top >= b.top - 0.5 && l.bottom <= b.bottom + 0.5);
    if (edges && inside.length && (inside.every(l => l.bottom <= top + 0.5) || inside.every(l => l.top >= top - 0.5))) continue;
    out.push(`${b.name} cut at the top (${r1(top - b.top)}px above)`);
  }
  const m = {};
  if (wrap) {
    const main = wrap.querySelector('.main-action-bar .btn-primary'), r = main.getBoundingClientRect();
    const more = wrap.dataset.more || '';
    const cue = wrap.querySelector('.more-below');
    const cued = more === 'below' && getComputedStyle(cue).display !== 'none';
    const isWhole = x => x.top >= top - 0.5 && x.bottom <= bottom + 0.5;
    const whole = isWhole(r);
    // The bar's last button (an end screen's 'Go again'), where it has one after the main one.
    const after = [...wrap.querySelectorAll('.main-action-bar button')].filter(b => getComputedStyle(b).visibility === 'visible').pop();
    const lr = after && after !== main ? after.getBoundingClientRect() : null;
    const allWhole = whole && (!lr || isWhole(lr));
    Object.assign(m, { main: `${r1(r.top - top)}-${r1(r.bottom - top)} of ${r1(bottom - top)}`, pinned: wrap.hasAttribute('data-pin'), more, scrolled: r1(sc.scrollTop) });
    if (lr) m.next = `${r1(lr.top - top)}-${r1(lr.bottom - top)}`;
    if (!whole && !cued) out.push(`the main button is not whole (${m.main}) and nothing says the screen goes on`);
    if (whole && lr && !isWhole(lr) && lr.top > top && !cued) out.push(`'${after.textContent.trim()}' is not whole (${m.next}) and nothing says the screen goes on (the main button ${m.main})`);
    if (allWhole && cued) out.push(`the screen says it goes on below though its buttons are whole (${m.main}${lr ? `, ${m.next}` : ''})`);
    // Solid only over the main button's cut label; over anything else, short of solid (its last
    // colour see-through).
    if (cued) {
      const label = lines.filter(l => l.inWrap && main.contains(l.el));
      const cutMain = label.some(l => l.top < bottom - 0.5 && l.bottom > bottom + 0.5);
      const stops = getComputedStyle(cue).backgroundImage.match(/rgba?\([^)]*\)/g) || [];
      const end = stops.pop() || '';
      const solid = /^rgb\(/.test(end) || /,\s*1\)$/.test(end);
      m.fadeEnd = end;
      if (solid !== cutMain) out.push(`the fade ends ${solid ? 'solid' : 'short of solid'} (${end}) though ${cutMain ? "it is over the main button's cut label" : "the main button's label is not what it cuts"}`);
    }
    // The fade and the arrow: below the screen (.more-below and its ::after) or under the held bar
    // (the bar's ::before and ::after).
    const arrows = [];
    const sr = s.right;
    const arrow = (host, rect) => {
      const a = getComputedStyle(host, '::after');
      if (a.content === 'none' || a.display === 'none') return;
      const w = parseFloat(a.width), h = parseFloat(a.height), right = parseFloat(a.right), bot = parseFloat(a.bottom);
      const grow = (Math.SQRT2 - 1) * Math.max(w, h) / 2; // turned 45°
      const box = { left: rect.right - right - w - grow, right: rect.right - right + grow, top: rect.bottom - bot - h - grow, bottom: rect.bottom - bot + grow };
      arrows.push(box);
      // In the screen's right-hand 24px, and as large as half the text's height (10-16px).
      const size = Math.min(16, Math.max(10, 0.5 * parseFloat(getComputedStyle(host).fontSize)));
      if (box.left < sr - 24 || box.right > sr) out.push(`the arrow is out of the screen's right-hand margin (${r1(box.left - sr)} to ${r1(box.right - sr)})`);
      if (Math.abs(w - size) > 0.5) out.push(`the arrow is ${w}px, not ${size}px, at this text size`);
    };
    let fade = null, edge = bottom;
    if (cued) {
      const c = cue.getBoundingClientRect();
      fade = { top: c.top, bottom: c.bottom };
      arrow(cue, c);
    } else if (more === 'under') {
      const bar = wrap.querySelector('.main-action-bar'), b = bar.getBoundingClientRect();
      const h = parseFloat(getComputedStyle(bar, '::before').height) || 0;
      fade = { top: b.top - h, bottom: b.top };
      edge = b.top;
      arrow(bar, b);
    }
    if (fade) {
      m.fade = `${r1(fade.top - top)}-${r1(fade.bottom - top)}`;
      for (const l of lines) {
        const wholeLine = l.top >= top - 0.5 && l.bottom <= edge + 0.5;
        if (wholeLine && l.g1 > fade.top + 0.5 && l.g0 < fade.bottom - 0.5) out.push(`the fade (${m.fade}) is over '${l.text}', whole on the screen at ${r1(l.top - top)}-${r1(l.bottom - top)}`);
      }
    }
    for (const a of arrows) for (const l of lines) {
      if (l.right > a.left && l.left < a.right && l.g1 > a.top && l.g0 < a.bottom) out.push(`the arrow is on '${l.text}'`);
    }
  }
  return { out, m };
}

// How to reach each exercise's closing screen (null: it has none of its own; its end is on its last step).
const click = (s, loc) => loc.evaluate(e => e.click());
const EXERCISES = [
  ['Box Breathing', async s => { await s.ticks({ scale: 60 }); await click(s, s.ov().getByRole('button', { name: /^Begin/ })); }],
  ['Physiological Sigh', async s => { await s.ticks({ scale: 60 }); await click(s, s.ov().getByRole('button', { name: /^Begin/ })); }],
  ['4-7-8 Breathing', async s => { await s.ticks({ scale: 60 }); await click(s, s.ov().getByRole('button', { name: /^Begin/ })); }],
  ['5-4-3-2-1 Grounding', async s => { await click(s, s.ov().getByRole('button', { name: /^(I'm done noticing|Complete grounding)$/ })); }],
  ['Brief Body Scan', async s => {
    await click(s, s.btn('Begin body scan', s.ov()));
    for (let i = 0; i < 7; i++) { await s.wait(60); await click(s, s.ov().locator('.step-action .btn-primary')); }
  }],
  ['Leaves on a Stream', async s => {
    await s.ov().locator('.thought-input').fill('I will mess this up');
    await click(s, s.ov().getByRole('button', { name: 'Add leaf' }));
    await click(s, s.btn('Complete practice', s.ov()));
  }],
  ['Thought Labeling', async s => {
    await s.ov().locator('.label-input').fill('I am going to say something stupid in the meeting');
    await click(s, s.btn('Notice it', s.ov()));
    await click(s, s.ov().getByRole('button', { name: /^Finish/ }));
  }],
  ['Name the Story', null],
  ['Make Room', async s => {
    await s.ov().locator('.step-reflection').fill('My mind keeps saying I will panic on the train.');
    for (const n of [/^Next: Allow/, /^Next: Turn toward/, /^Next: Engage/]) { await click(s, s.ov().getByRole('button', { name: n })); await s.wait(60); }
    await click(s, s.btn('Complete', s.ov()));
  }],
  ['Soften and Allow', async s => {
    const input = s.ov().locator('.label-input');
    await input.fill('A tight band across my chest');
    await click(s, s.btn('I found it', s.ov()));
    await s.wait(60);
    await input.fill('Heavy, grey, pulsing');
    await click(s, s.btn('Continue', s.ov()));
    await s.wait(60);
    await click(s, s.btn("I've taken 3 breaths", s.ov()));
    await s.wait(60);
    await click(s, s.btn('Complete practice', s.ov()));
  }],
  ['Values Compass', async s => {
    for (const d of ['Relationships', 'Personal Growth']) await click(s, s.ov().locator('.domain-card', { hasText: d }));
    await click(s, s.ov().getByRole('button', { name: /^Continue with/ }));
    await s.wait(60);
    await s.ov().locator('.intention-input').first().fill('Listen properly to the people I love');
    await click(s, s.btn('Set my compass', s.ov()));
  }],
  ['The Observer Self', async s => {
    for (let i = 0; i < 7; i++) { await s.wait(60); await click(s, s.ov().locator('.step-action .btn-primary')); }
  }],
  ['Coming Back to Now', async s => {
    await s.ov().locator('.anchor-textarea').first().fill('Lying in bed with the light off, phone in my hand');
    await click(s, s.btn('Anchor complete', s.ov()));
  }],
  ['One Small Step', async s => {
    const t = s.ov().locator('.form-textarea');
    await t.nth(0).fill('Calling the clinic to book the appointment');
    await t.nth(1).fill('Because I value looking after my health');
    await t.nth(2).fill('Write down what I want to say, then call');
    await s.ov().locator('.form-input').fill('Tomorrow at 9:30');
    await click(s, s.btn('I commit to this step', s.ov()));
  }],
];

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const wrong = {};
  const add = (what, where, out) => { if (out.length) (wrong[what] = wrong[what] || []).push(`${where}: ${out.slice(0, 3).join('; ')}`); };
  const counts = { cued: 0, pinned: 0, under: 0, runs: 0 };
  const tally = m => { counts.runs++; if (m.more === 'below') counts.cued++; if (m.more === 'under') counts.under++; if (m.pinned) counts.pinned++; };

  // The work: one item per screen (or exercise) and size.
  const items = [];
  W.forEach((w, wi) => H.forEach((h, hi) => T.forEach((k, ki) => {
    const android = (wi + hi + ki) % 2 === 1;
    items.push({ kind: 'welcome', w, h, k, android });
    items.push({ kind: 'checkin', w, h, k, android });
  })));
  const fixed = [[360, 640, 1], [320, 640, 1], [360, 640, 2]];
  [...EXERCISES.map(e => e[0]), 'player'].forEach((title, e) => {
    const sizes = Array.from({ length: 8 }, (_, j) => [W[j % 4], H[(j + e) % 8], T[(j * 5 + e) % 6], (j + e) % 2 === 1]);
    for (const [w, h, k] of fixed) if (!sizes.some(x => x[0] === w && x[1] === h && x[2] === k)) sizes.push([w, h, k, false]);
    // Android's own text steps on the phones where an end screen's Finish once opened below the screen.
    if (title === 'player' || EXERCISES[e][1]) sizes.push([393, 786, 1.5, true], [412, 915, 1.8, true]);
    for (const [w, h, k, android] of sizes) items.push({ kind: title === 'player' ? 'player' : 'exercise', title, w, h, k, android });
  });
  // Grouped by page set-up (Welcome's, not yet started; everything else's; the text size; the
  // fonts), one page for each group.
  const groups = new Map();
  for (const it of items) {
    const key = `${it.kind === 'welcome' ? 'w' : 'a'}|${it.k}|${it.android}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  const queue = [...groups.values()].sort((a, b) => b.length - a.length);

  const one = async (page, s, it) => {
    const where = `${it.title ? it.title + ' ' : ''}${it.w}x${it.h} ${Math.round(it.k * 100)}%${it.android ? ' (Android fonts)' : ''}`;
    await page.setViewportSize({ width: it.w, height: it.h });
    if (it.kind === 'welcome') {
      await page.reload();
      await page.locator('.welcome-overlay .main-action').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await s.wait(250);
      const j = await page.evaluate(judge, { wrap: '.welcome-overlay .main-action' });
      tally(j.m);
      add('Welcome', where, j.out);
    } else if (it.kind === 'checkin') {
      await click(s, page.locator('.nav-tab', { hasText: 'Home' }));
      await page.locator('.checkin-wrap').waitFor({ state: 'detached' });
      await click(s, page.locator('.nav-tab', { hasText: 'Check-In' }));
      await page.locator('.checkin-wrap .main-action').waitFor();
      await s.wait(200);
      const j = await page.evaluate(judge, { wrap: '.checkin-wrap .main-action' });
      tally(j.m);
      add("The check-in's first step", where, j.out);
    } else if (it.kind === 'player') {
      await s.tab('Meditate');
      await s.phone(() => { window.__phone.config.lineMs = 1e8; });
      await click(s, page.locator('.saved-med-main', { hasText: 'Panic, Right Now' }));
      await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
      await s.phone(() => window.__phone.session.seek(999));
      await page.locator('.player-end .main-action').waitFor();
      await s.wait(400);
      const j = await page.evaluate(judge, { wrap: '.player-end .main-action', edges: true });
      tally(j.m);
      add("The player's closing screen", where, j.out);
      await click(s, page.getByRole('button', { name: 'Close meditation' }));
      await page.locator('.player-overlay').waitFor({ state: 'detached' });
    } else {
      const [title, finish] = EXERCISES.find(e => e[0] === it.title);
      await s.openExercise(title);
      await s.wait(450);
      const first = await page.evaluate(judge, { wrap: '.exercise-modal .exercise-scroll .main-action', scroller: '.exercise-modal .exercise-scroll' });
      if (first.m.main) tally(first.m);
      add("An exercise's first step", where, first.out);
      if (finish) {
        await finish(s);
        await page.locator('.exercise-modal .completion-screen').waitFor({ timeout: 15000 });
        await s.ticks({ scale: 1 });
        await s.wait(450);
        const end = await page.evaluate(judge, { wrap: '.exercise-modal .completion-screen .main-action', edges: true });
        tally(end.m);
        add("An exercise's closing screen", where, end.out);
        if (end.out.length) await page.screenshot({ path: `${OUT}/ma-${title.replace(/\W+/g, '')}-${it.w}x${it.h}-${Math.round(it.k * 100)}${it.android ? 'a' : ''}.png` });
      }
      await click(s, s.ov().locator('.back-btn'));
      await page.locator('.exercise-modal').waitFor({ state: 'detached' });
    }
  };

  const worker = async () => {
    while (queue.length) {
      const group = queue.shift();
      let c = null, s = null;
      for (const it of group) {
        try {
          if (!c) {
            c = await C.openScene(browser, { id: 'm', w: it.w, h: it.h, text: it.k },
              it.kind === 'welcome' ? { seed: { storage: { 'ac-settings': { ...C.PHONE, onboarded: false } } } } : {});
            if (it.android) await c.page.addInitScript(AF.init, AF.css);
            s = C.sceneApi(c);
            await s.load();
            await c.page.evaluate(() => document.fonts.ready);
          }
          await one(c.page, s, it);
        } catch (e) {
          add('Runs', `${it.kind} ${it.title || ''} ${it.w}x${it.h} ${it.k}${it.android ? 'a' : ''}`, [String(e.message).split('\n')[0]]);
          // The rest of the group afresh.
          if (c) { for (const e of c.errors) errors.push(e); await c.context.close(); }
          c = null;
        }
      }
      if (c) { for (const e of c.errors) errors.push(e); await c.context.close(); }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));

  const say = what => (wrong[what] || []);
  check(`Welcome on 192 sizes (320-412 wide, 568-915 high, 100-200% text): 'Get started' whole, or the screen says it goes on; the fade on no whole line, the arrow on no letter; nothing cut at the top`, say('Welcome').length === 0, `${say('Welcome').length} wrong: ${say('Welcome').slice(0, 4).join(' | ')}`);
  check("… the check-in's first step on the same sizes: Continue whole above the tab bar, or the screen says it goes on", say("The check-in's first step").length === 0, `${say("The check-in's first step").length} wrong: ${say("The check-in's first step").slice(0, 4).join(' | ')}`);
  check("… every exercise's first step (eleven sizes each, thirteen where it has a closing screen): nothing cut at the top as it opens; where it has a main action (The Observer Self, the Brief Body Scan), it whole or the screen saying it goes on, its fade on no whole line and its arrows on no letter", say("An exercise's first step").length === 0, `${say("An exercise's first step").length} wrong: ${say("An exercise's first step").slice(0, 4).join(' | ')}`);
  check("… every exercise's closing screen (thirteen of them, thirteen sizes each): Finish and 'Go again' whole, or the screen says it goes on; the fade on no whole line, the arrow on no letter; nothing cut at the top but a card's edge", say("An exercise's closing screen").length === 0, `${say("An exercise's closing screen").length} wrong: ${say("An exercise's closing screen").slice(0, 4).join(' | ')}`);
  check("… the player's closing screen (thirteen sizes): the same", say("The player's closing screen").length === 0, say("The player's closing screen").slice(0, 4).join(' | '));
  check('… every screen reached (and the sweep sees the main button held and the screen saying it goes on below, each many times)', say('Runs').length === 0 && counts.cued >= 40 && counts.pinned >= 100, `${JSON.stringify(counts)} ${say('Runs').slice(0, 4).join(' | ')}`);
  check('no page errors', errors.length === 0, errors.slice(0, 4).join('; '));
  console.log(results.join('\n'));
  await browser.close();
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log('FAILED', e.message.split('\n')[0]); process.exit(1); });
