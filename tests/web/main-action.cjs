// A screen's main action at any size (MainAction): Welcome's 'Get started', the check-in's first
// step, every exercise's first step and closing screen, and the player's closing screen, as each
// opens, on four widths (320, 360, 393, 412), eight heights (568-915) and six text sizes (100-200%),
// in the test browser's fonts and in Android's (Roboto and Noto Serif, android-fonts.cjs):
// - the main button, and the button after it (an end screen's 'Go again' or 'Play again'), are whole
//   on the screen (above the tab bar on a tab), or the screen says it goes on below (the fade with
//   its arrow), and says so only then;
// - the fade covers no line of words that is whole on the screen, a button's label included (it
//   fades only what the screen's edge, or the held bar, already cuts), nor letters that are whole on
//   the screen where only the room their line keeps under them is cut; it is solid only over the
//   main button's label where its letters are cut (measured from the font's outline sizes in a
//   canvas, for the words on each line alone: a line with no 'g', 'p' or 'y' ends higher than its
//   paragraph's others), and over anything else stops short of solid (a ghost of what it cuts shows); neither
//   arrow (below the screen, under the bar) is on any letter, and each is in the screen's right-hand
//   margin, as large as half the text's height (10px at least, 16px at most); where the arrow below
//   the screen would end a whole line like a caret on its last word (right after it, beside its
//   letters), a line runs across the bottom of the screen and the arrow ends that;
// - nothing is cut through at the top of the screen as it opens: no line of words (a title, a
//   subtitle, the ACT line), no picture and no card (on a closing screen, a card's padding and border
//   under its last line may be, as long as no line in it is cut and none is hidden above the screen
//   while others in it show).
// The grid is sampled, evenly: Welcome and the check-in's first step on every one of its 192 sizes,
// in the test fonts where the width's, height's and text size's places in their lists add up to an
// even number and in Android's where odd; each exercise (first step and closing screen) and the
// player's closing screen on eight of them, together every width, height and text size, the fonts
// taking turns; and every one of them at 360x640 and 320x640 at 100% and 360x640 at 200% too; and
// every closing screen at 393x786 at 150% and 412x915 at 180% (Android's own text steps) in Android's
// fonts. And where round 9 found the arrow ending a line like a caret, or a solid fade over a whole
// 'Continue', Welcome and the check-in on eleven more sizes; where round 10 found the fade over a
// whole line with no 'g', 'p' or 'y' in a paragraph that has them (or the arrow after it like a
// caret), Welcome on 44 more sizes and the check-in on 14 (every height of eight windows 5-6px tall
// at 150-200%, and seventeen sizes besides), in Android's fonts; and every closing screen on the ten
// sizes at 130-170% where its ACT card opened cut between its lines, at 412x915 at 100%, and on a
// sweep of heights from 781 to 964 at 393 and 412 wide at 100% (every 6px for One Small Step's and
// Coming Back to Now's, every 30px for the others); and the eight written exercises' closing screens
// opened again with what was written kept (round 15: the note under the title going as the closing
// screen came left it scrolled 9px into the title at 85%), at 85% and 90% on 393-432 wide phones and
// 100% and 200% on 360x640, each counting the practice once. And Welcome as it opens while Android's fonts
// are still coming in, reload after reload: the same as once laid out afresh.
// And the check-in's three questions (round 14), each as it opens and then on 45 sizes (320-432 wide,
// 568-960 high) as the window changes, at their top, half way and at their end, at 85-200% text in
// Android's fonts and 100%, 150% and 200% in the test fonts: every answer whole above the tab bar,
// or the screen says it goes on below with the same cue (the fade or line, and its arrow), and only
// then; the fade over no answer's words that are whole on the screen, never solid.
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
// (the last one on the page), or null on a screen without one (`scroller` then); or, with `answers`
// (the selector of a list of answers to choose from, a check-in question's), the selector of the
// sign that the screen goes on that the list has instead (MoreBelow). `scrolled`: scrolled by hand
// to where it is, so what the top of the screen cuts is not looked at.
function judge({ wrap: wrapSel, scroller, edges, answers: answersSel, scrolled }) {
  const out = [];
  const wrap = wrapSel ? [...document.querySelectorAll(wrapSel)].pop() || null : null;
  const sc = wrap ? wrap.closest('.exercise-scroll, .screen, .player-end') : [...document.querySelectorAll(scroller)].pop();
  if (!sc) return { out: ['no screen'] };
  const floor = parseFloat(getComputedStyle(sc).getPropertyValue('--floor')) || 0;
  const s = sc.getBoundingClientRect();
  const top = s.top + sc.clientTop, bottom = top + sc.clientHeight - floor;
  const r1 = v => Math.round(v);
  // Every line of words a person sees in the scroll area, with its letters' band (the middle 70%
  // of the line's own box) and its letters as drawn (from the font's outline sizes for the words on
  // that line alone, gathered a character at a time, in a canvas in the same font: l0 to l1; a line
  // with no 'g', 'p' or 'y' ends higher than the one above it with), and every picture and box with
  // a background or border.
  const lines = [], boxes = [];
  const range = document.createRange(), ch = document.createRange();
  const seen = c => !/^transparent$|rgba\([^)]*,\s*0(\.0+)?\)$/.test(c);
  const ctx = document.createElement('canvas').getContext('2d');
  for (const el of sc.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || cs.display === 'none') continue;
    const up = parseFloat(cs.getPropertyValue('--float-up')) || 0;
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      // The node's characters by the line they are on (each drawn character's box, its middle).
      const on = [];
      for (let i = 0; i < n.data.length; i++) {
        ch.setStart(n, i); ch.setEnd(n, i + 1);
        const c = [...ch.getClientRects()].find(c => c.height > 0);
        if (c) on.push({ ch: n.data[i], mid: (c.top + c.bottom) / 2 });
      }
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width <= 0) continue;
        const t = on.filter(c => c.mid > r.top && c.mid < r.bottom).map(c => c.ch).join('').trim() || n.data.trim();
        const f = ctx.measureText(cs.textTransform === 'uppercase' ? t.toUpperCase() : t);
        const u = r.height / (f.fontBoundingBoxAscent + f.fontBoundingBoxDescent), base = r.top + f.fontBoundingBoxAscent * u;
        lines.push({ text: t.slice(0, 28), left: r.left, right: r.right, top: r.top, bottom: r.bottom,
          g0: r.top + 0.15 * r.height - up, g1: r.bottom - 0.15 * r.height, l0: base - f.actualBoundingBoxAscent * u, l1: base + f.actualBoundingBoxDescent * u,
          inWrap: !!wrap && wrap.contains(el), el });
      }
    }
    const r = el.getBoundingClientRect();
    const drawn = /^(IMG|svg|INPUT|TEXTAREA|CANVAS)$/.test(el.tagName) || seen(cs.backgroundColor) ||
      ['Top', 'Bottom'].some(k => parseFloat(cs[`border${k}Width`]) > 0 && seen(cs[`border${k}Color`]));
    if (drawn && r.height > 0 && r.height < 0.8 * (bottom - top) && !(wrap && wrap.contains(el))) boxes.push({ name: el.className || el.tagName, top: r.top - up, bottom: r.bottom });
  }
  // Nothing cut through at the top.
  if (!scrolled) for (const l of lines) if (l.g0 < top - 0.5 && l.g1 > top + 0.5) out.push(`'${l.text}' cut at the top (${r1(top - l.g0)}px of its letters above, ${r1(l.g1 - top)}px below)`);
  for (const b of boxes) {
    if (scrolled || !(b.top < top - 1 && b.bottom > top + 1)) continue;
    // (On a closing screen a card may be cut through its edge: all its lines on one side of the top.)
    const inside = lines.filter(l => l.top >= b.top - 0.5 && l.bottom <= b.bottom + 0.5);
    if (edges && inside.length && (inside.every(l => l.bottom <= top + 0.5) || inside.every(l => l.top >= top - 0.5))) continue;
    out.push(`${b.name} cut at the top (${r1(top - b.top)}px above)`);
  }
  const m = {};
  if (wrap) {
    const answers = answersSel ? [...sc.querySelectorAll(answersSel)] : null;
    const main = answers ? null : wrap.querySelector('.main-action-bar .btn-primary');
    const more = wrap.dataset.more || '';
    const cue = wrap.querySelector('.more-below');
    const cued = more === 'below' && getComputedStyle(cue).display !== 'none';
    const isWhole = x => x.top >= top - 0.5 && x.bottom <= bottom + 0.5;
    if (answers) {
      // Every answer whole above the tab bar (those scrolled past above aside), or the screen says it
      // goes on; and says so only then.
      const cut = answers.filter(b => { const r = b.getBoundingClientRect(); return r.top > top && r.bottom > bottom + 1; });
      const at = b => { const r = b.getBoundingClientRect(); return `${r1(r.top - top)}-${r1(r.bottom - top)} of ${r1(bottom - top)}`; };
      Object.assign(m, { answers: `${answers.length - cut.length} of ${answers.length} whole`, more, scrolled: r1(sc.scrollTop) });
      if (cut.length && !cued) out.push(`'${cut[0].textContent.trim()}' is not whole above the tab bar (${at(cut[0])}) and nothing says the screen goes on`);
      if (!cut.length && cued) out.push(`the screen says it goes on below though every answer is whole above the tab bar (the last ${at(answers[answers.length - 1])})`);
    } else {
      const r = main.getBoundingClientRect();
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
    }
    // Solid only over the main button's label where its letters are cut (not where only the room
    // its line keeps under them is); over anything else (a list of answers has no main button),
    // short of solid (its last colour see-through).
    if (cued) {
      const label = main ? lines.filter(l => l.inWrap && main.contains(l.el)) : [];
      const cutMain = label.some(l => l.l0 < bottom - 0.5 && l.l1 > bottom + 0.5);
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
      // (Its box turned, and the V that is drawn of it: from its middle down to its point.)
      const box = { left: rect.right - right - w - grow, right: rect.right - right + grow, top: rect.bottom - bot - h - grow, bottom: rect.bottom - bot + grow,
        vTop: rect.bottom - bot - h / 2 - parseFloat(a.borderRightWidth), vBottom: rect.bottom - bot - h / 2 + Math.SQRT1_2 * h };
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
    // (Where a line runs across the bottom of the screen, its 1px is not the fade.)
    const ruled = cued && (() => {
      const c = cue.getBoundingClientRect(), cs = getComputedStyle(cue);
      return /inset/.test(cs.boxShadow) && /rgb\(125, 131, 142\)/.test(cs.boxShadow) && c.left <= s.left + 0.5 && c.right >= s.right - 0.5 && Math.abs(c.bottom - bottom) < 0.5;
    })();
    if (ruled) m.ruled = true;
    if (fade) {
      m.fade = `${r1(fade.top - top)}-${r1(fade.bottom - top)}`;
      if (ruled) fade.bottom -= 1;
      for (const l of lines) {
        const wholeLine = l.top >= top - 0.5 && l.bottom <= edge + 0.5;
        if (wholeLine && l.g1 > fade.top + 0.5 && l.g0 < fade.bottom - 0.5) out.push(`the fade (${m.fade}) is over '${l.text}', whole on the screen at ${r1(l.top - top)}-${r1(l.bottom - top)}`);
        // Nor over the letters of a line, or a button's label, that are whole on the screen where only
        // the room its line keeps under them is cut.
        else if (fade.bottom > fade.top && l.l0 >= top - 0.5 && l.l1 <= edge + 0.5 && l.l1 > fade.top + 0.5 && l.l0 < fade.bottom - 0.5) out.push(`the fade (${m.fade}) is over the letters of '${l.text}', whole on the screen at ${r1(l.l0 - top)}-${r1(l.l1 - top)}`);
      }
    }
    for (const a of arrows) for (const l of lines) {
      if (l.right > a.left && l.left < a.right && l.g1 > a.top && l.g0 < a.bottom) out.push(`the arrow is on '${l.text}'`);
    }
    // The arrow below the screen never ends a line of words whole on the screen like a caret on its
    // last word (right after its end, its V beside the line's letters): there, a line runs across the
    // bottom of the screen, and the arrow ends that.
    if (cued && arrows.length) {
      const a = arrows[0];
      const ends = lines.filter(l => l.l0 >= top - 0.5 && l.l1 <= bottom + 0.5 && l.right <= a.left + 1 && a.left - l.right <= 12 && l.l1 > a.vTop && l.l0 < a.vBottom);
      if (ends.length && !ruled) out.push(`the arrow (${r1(a.left)}-${r1(a.right)} x ${r1(a.vTop - top)}-${r1(a.vBottom - top)}) ends '${ends[0].text}' like a caret, with no line across the bottom`);
    }
  }
  return { out, m };
}

// Runs in the page: the check-in question showing, judged (`judge`, put in the page as __judge) at
// its top and scrolled to each of `positions` (parts of the way to its end), each once the screen has
// drawn what it says there; then back at its top.
async function sweepAnswers(positions) {
  const sc = document.querySelector('.screen');
  const frames = n => new Promise(r => { const f = k => (k ? requestAnimationFrame(() => f(k - 1)) : r()); f(n); });
  await frames(3);
  const out = [];
  for (const p of positions) {
    sc.scrollTop = Math.round(p * (sc.scrollHeight - sc.clientHeight));
    await frames(3);
    out.push({ p, ...window.__judge({ wrap: '.checkin-wrap .more-cue', answers: '.checkin-wrap .option-btn', scrolled: p > 0 }) });
  }
  if (sc.scrollTop) { sc.scrollTop = 0; await frames(2); }
  return out;
}

// The check-in's questions (round 14: at large text a question could open with one or a few answers
// showing and the rest wholly under the tab bar, where the list looked finished): each question as it
// opens, at a size of its own in each run (QOPEN, in turn), then on every size of QW x QH as the
// window changes to it, at its top, scrolled half way and scrolled to its end; at 85-200% text in
// Android's fonts, and 100%, 150% and 200% in the test browser's.
const QW = [320, 360, 393, 412, 432];
const QH = [568, 600, 640, 690, 732, 780, 851, 915, 960];
const QT = [0.85, 0.9, 1, 1.15, 1.3, 1.5, 1.7, 2];
const QOPEN = [[360, 640], [412, 915], [320, 640], [393, 851], [360, 780], [432, 960], [320, 568], [412, 892], [360, 592], [393, 732], [320, 600]];
const QUESTIONS = ['Right now, I feel', "What's showing up most?", 'What I need most right now'];

// How to reach each exercise's closing screen.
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
  ['Name the Story', async s => {
    await s.ov().locator('.label-input').fill("The I'm not good enough story");
    await click(s, s.btn('I practiced the phrase', s.ov()));
  }],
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
  const counts = { cued: 0, pinned: 0, under: 0, ruled: 0, runs: 0 };
  const asked = { judged: 0, opened: 0, cued: 0, ruled: 0, ends: 0 };
  const tally = m => { counts.runs++; if (m.more === 'below') counts.cued++; if (m.more === 'under') counts.under++; if (m.pinned) counts.pinned++; if (m.ruled) counts.ruled++; };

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
  // Where the arrow once ended a whole line like a caret on its last word ('10 · Overwhelming', 'Just
  // notice.', Welcome's lines), and where the fade once went solid over a Continue whose letters were
  // whole above the tab bar: Welcome and the check-in, in Android's fonts.
  for (const [w, h, k] of [[320, 640, 1.3], [360, 700, 1.5], [393, 700, 1.5], [393, 851, 2], [412, 851, 2], [320, 640, 2], [360, 568, 1.3], [393, 568, 1.3], [320, 600, 1.3], [393, 732, 1.85], [320, 873, 1.85]]) {
    for (const kind of ['welcome', 'checkin']) items.push({ kind, w, h, k, android: true });
  }
  // Where round 10 found the fade over a whole line with no 'g', 'p' or 'y' in a paragraph that has
  // them, the letters of the paragraph's other lines taken for its own ('this device.', 'treatment.',
  // 'answer. Just notice.' with the arrow after it like a caret): Welcome and the check-in in
  // Android's fonts, every height of each window, and the sizes the checker found besides.
  const span = (kind, w, h0, h1, k) => { for (let h = h0; h <= h1; h++) items.push({ kind, w, h, k, android: true }); };
  span('checkin', 320, 581, 585, 1.8);
  span('checkin', 320, 632, 637, 2);
  for (const [w, h, k] of [[393, 602, 1.5], [360, 642, 1.5], [360, 808, 2], [412, 642, 1.8], [393, 750, 1.8], [412, 750, 1.8]]) span('welcome', w, h, h + 4, k);
  for (const [w, h, k] of [[320, 574, 1.3], [384, 602, 1.5], [412, 602, 1.5], [340, 644, 1.5], [384, 714, 1.7], [393, 714, 1.7], [412, 714, 1.7], [340, 756, 1.85], [393, 770, 1.85], [412, 770, 1.85], [320, 805, 1.85], [320, 756, 2], [340, 861, 2], [320, 917, 2]]) {
    items.push({ kind: 'welcome', w, h, k, android: true });
  }
  for (const [w, h, k] of [[340, 637, 2], [320, 595, 1.85], [360, 567, 2]]) items.push({ kind: 'checkin', w, h, k, android: true });
  // Closing screens on the phones where they once opened with the ACT card cut between its lines
  // (only its last line or two at the top), in Android's fonts, and at 412x915 at 100% in both
  // fonts; and a sweep of heights at 393 and 412 wide at 100%, the fonts taking turns: every 6px
  // from 781 and 784 to 964 (412x916 and 412x940 among them) for the two whose pages end before
  // their top can reach the top of the screen on most of those heights (One Small Step's and Coming
  // Back to Now's), every 30px for the others (at 100% they fit on all but the shortest, or nearly).
  const ends = [[360, 800, 1.3], [393, 851, 1.3], [384, 854, 1.3], [393, 873, 1.3], [320, 915, 1.3], [340, 869, 1.3], [340, 800, 1.3], [384, 846, 1.3],
    [393, 891, 1.5], [411, 891, 1.7], [412, 915, 1, true], [412, 915, 1, false]];
  for (const [title, finish] of EXERCISES) {
    if (!finish) continue;
    for (const [w, h, k, android = true] of ends) items.push({ kind: 'exercise', title, w, h, k, android, ends: true });
    const step = ['One Small Step', 'Coming Back to Now'].includes(title) ? 1 : 5;
    for (let i = 0; i <= 30; i += step) items.push({ kind: 'exercise', title, w: 393, h: 781 + 6 * i, k: 1, android: i % 2 === 1, ends: true }, { kind: 'exercise', title, w: 412, h: 784 + 6 * i, k: 1, android: i % 2 === 0, ends: true });
  }
  // Closing screens of written exercises opened again with what was written kept ('You're back where
  // you left off' and 'Start again' under the title, which go as the closing screen comes): at
  // Android's Small text (85%) and 90% on 393-432 wide phones, where Name the Story's and One Small
  // Step's once opened scrolled 9px into the exercise's title (round 15), in Android's fonts and the
  // test browser's, and at 100% and 200% on 360x640.
  const REOPEN = ['5-4-3-2-1 Grounding', 'Leaves on a Stream', 'Thought Labeling', 'Name the Story', 'Make Room', 'Soften and Allow', 'Coming Back to Now', 'One Small Step'];
  for (const title of REOPEN) {
    for (const [w, h, k, android] of [[393, 851, 0.85, true], [393, 851, 0.85, false], [412, 915, 0.85, true], [432, 960, 0.85, true], [393, 851, 0.9, true], [412, 915, 0.9, false], [360, 640, 1, true], [360, 640, 2, true]]) {
      items.push({ kind: 'exercise', title, w, h, k, android, ends: true, reopen: true });
    }
  }
  // The check-in's questions: one run for each text size, in Android's fonts and at three of them in
  // the test browser's.
  QT.forEach((k, n) => items.push({ kind: 'questions', w: 360, h: 640, k, android: true, n }));
  [1, 1.5, 2].forEach((k, n) => items.push({ kind: 'questions', w: 360, h: 640, k, android: false, n: n + QT.length }));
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
    const where = `${it.title ? it.title + ' ' : ''}${it.reopen ? 'opened again ' : ''}${it.w}x${it.h} ${Math.round(it.k * 100)}%${it.android ? ' (Android fonts)' : ''}`;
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
    } else if (it.kind === 'questions') {
      await click(s, page.locator('.nav-tab', { hasText: 'Home' }));
      await page.locator('.checkin-wrap').waitFor({ state: 'detached' });
      await click(s, page.locator('.nav-tab', { hasText: 'Check-In' }));
      await page.locator('.checkin-wrap .main-action').waitFor();
      await page.evaluate(`window.__judge = ${judge}`);
      const fonts = it.android ? ' (Android fonts)' : '';
      const take = (runs, at) => {
        for (const j of runs) {
          asked.judged++;
          if (j.m.more === 'below') asked.cued++;
          if (j.m.ruled) asked.ruled++;
          if (j.p === 1 && !j.m.more) asked.ends++;
          add("The check-in's questions", `${at}${j.p ? `, scrolled ${j.p === 1 ? 'to the end' : 'half way'}` : ''} ${Math.round(it.k * 100)}%${fonts} (${j.m.answers})`, j.out);
        }
      };
      const sizes = QW.flatMap(w => QH.map(h => [w, h]));
      await s.wait(700);
      for (let q = 0; q < 3; q++) {
        // The question opens at a size of its own: the one before it answered there.
        const [ow, oh] = QOPEN[(it.n * 3 + q) % QOPEN.length];
        await page.setViewportSize({ width: ow, height: oh });
        await s.wait(150);
        await click(s, q === 0 ? page.locator('.checkin-wrap .main-action .btn-primary') : page.locator('.checkin-wrap .option-btn').first());
        await page.locator('.q-text', { hasText: QUESTIONS[q] }).waitFor();
        await s.wait(100);
        asked.opened++;
        take(await page.evaluate(sweepAnswers, [0]), `Q${q + 1} as it opens at ${ow}x${oh}`);
        // Then every size, as the window changes to it.
        for (const [w, h] of (q % 2 ? [...sizes].reverse() : sizes)) {
          await page.setViewportSize({ width: w, height: h });
          take(await page.evaluate(sweepAnswers, [0, 0.5, 1]), `Q${q + 1} at ${w}x${h}`);
        }
        await s.wait(500);
      }
      // On to the results (the check-in saved), so the tab opens on a new one for what comes next.
      await click(s, page.locator('.checkin-wrap .option-btn').first());
      await page.locator('.results-wrap').waitFor();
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
      if (it.reopen) {
        // Something written, left with the round button, and opened again: it carries on from there.
        await s.ov().locator('textarea, input[type="text"], input:not([type])').first().fill('Something kept');
        await s.wait(60);
        await click(s, s.ov().locator('.back-btn'));
        await page.locator('.exercise-modal').waitFor({ state: 'detached' });
        await s.openExercise(title);
        await s.ov().locator('.draft-note').waitFor();
        await s.wait(300);
      }
      const practices = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('ac-history') || '{}')).flat().length);
      const before = it.reopen ? await practices() : 0;
      if (!it.ends) {
        await s.wait(450);
        const first = await page.evaluate(judge, { wrap: '.exercise-modal .exercise-scroll .main-action', scroller: '.exercise-modal .exercise-scroll' });
        if (first.m.main) tally(first.m);
        add("An exercise's first step", where, first.out);
      }
      if (finish) {
        await finish(s);
        await page.locator('.exercise-modal .completion-screen').waitFor({ timeout: 15000 });
        await s.ticks({ scale: 1 });
        await s.wait(450);
        const end = await page.evaluate(judge, { wrap: '.exercise-modal .completion-screen .main-action', edges: true });
        tally(end.m);
        add("An exercise's closing screen", where, end.out);
        // (Opened again: the closing screen counts the practice once, as a first opening's does.)
        if (it.reopen && (await practices()) !== before + 1) add("An exercise's closing screen", where, [`${(await practices()) - before} practices counted at its closing screen, not 1`]);
        if (end.out.length) await page.screenshot({ path: `${OUT}/ma-${title.replace(/\W+/g, '')}-${it.w}x${it.h}-${Math.round(it.k * 100)}${it.android ? 'a' : ''}.png` });
      }
      await click(s, s.ov().locator('.back-btn'));
      await page.locator('.exercise-modal').waitFor({ state: 'detached' });
      if (it.reopen && (await practices()) !== before + 1) add("An exercise's closing screen", where, [`${(await practices()) - before} practices counted once left, not 1`]);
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

  // Welcome as it opens while fonts are still coming in (the checks' Android fonts, put in the page as
  // it loads; on a phone the app loads none of its own): on every reload it says what it says once
  // laid out afresh (the fade, solid or not, and the line across the bottom), at the two sizes where
  // it once kept what it had worked out in the fonts it was first drawn in.
  const late = [];
  await Promise.all([[340, 588, 1.3], [340, 798, 1.7]].map(async ([w, h, k]) => {
    const c = await C.openScene(browser, { id: 'm', w, h, text: k }, { seed: { storage: { 'ac-settings': { ...C.PHONE, onboarded: false } } } });
    await c.page.addInitScript(AF.init, AF.css);
    const s = C.sceneApi(c);
    const state = () => c.page.evaluate(() => {
      const ma = document.querySelector('.welcome-overlay .main-action');
      return `${ma.dataset.more || 'nothing'}, fade ${ma.style.getPropertyValue('--fade') || 'none'}${ma.hasAttribute('data-solid') ? ', solid' : ''}${ma.hasAttribute('data-short') ? ', ruled' : ''}`;
    });
    try {
      await s.load();
      for (let i = 0; i < 6; i++) {
        await c.page.reload();
        await c.page.locator('.welcome-overlay .main-action').waitFor();
        await c.page.evaluate(() => document.fonts.ready);
        await s.wait(250);
        const first = await state();
        await c.page.setViewportSize({ width: w, height: h + 1 });
        await s.wait(100);
        await c.page.setViewportSize({ width: w, height: h });
        await s.wait(150);
        const again = await state();
        if (first !== again) late.push(`${w}x${h} ${Math.round(k * 100)}%, reload ${i + 1}: ${first}; laid out afresh, ${again}`);
      }
    } catch (e) {
      late.push(`${w}x${h} ${Math.round(k * 100)}%: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of c.errors) errors.push(e);
    await c.context.close();
  }));

  const say = what => (wrong[what] || []);
  check(`Welcome on 192 sizes (320-412 wide, 568-915 high, 100-200% text) and 55 more in Android's fonts (among them every height of 393x602-606 and 360x642-646 at 150%, 412x642-646, 393x750-754 and 412x750-754 at 180%, 360x808-812 at 200%, where 'this device.' and 'treatment.' were faded whole): 'Get started' whole, or the screen says it goes on; the fade on no whole line and on no letters whole on the screen, solid only over a label whose letters are cut; the arrow on no letter, and where it would end a whole line like a caret, a line across the bottom that it ends; nothing cut at the top`, say('Welcome').length === 0, `${say('Welcome').length} wrong: ${say('Welcome').slice(0, 4).join(' | ')}`);
  check("… the check-in's first step on the same sizes and 25 more: Continue whole above the tab bar, or the screen says it goes on (not solid over a 'Continue' whose letters are whole above the tab bar, as at 320x640 130%, 360x700 and 393x700 150%; 'answer. Just notice.' not faded, nor the arrow after it like a caret, at 320x581-585 180% and 320x632-637 200%)", say("The check-in's first step").length === 0, `${say("The check-in's first step").length} wrong: ${say("The check-in's first step").slice(0, 4).join(' | ')}`);
  check("… every exercise's first step (eleven sizes each, thirteen where it has a closing screen): nothing cut at the top as it opens; where it has a main action (The Observer Self, the Brief Body Scan), it whole or the screen saying it goes on, its fade on no whole line and its arrows on no letter", say("An exercise's first step").length === 0, `${say("An exercise's first step").length} wrong: ${say("An exercise's first step").slice(0, 4).join(' | ')}`);
  check("… every exercise's closing screen (thirteen of them, Name the Story's since round 14: the sampled thirteen sizes, ten at 130-170% where the ACT card once opened cut between its lines, 412x915 at 100% in both fonts, and 393 and 412 wide at 100% every 30px from 781 and 784 to 964, every 6px for One Small Step's and Coming Back to Now's; and the eight written ones opened again with what was written kept, at 85% and 90% on 393-432 wide phones and at 100% and 200% on 360x640, each counting the practice once): Finish and 'Go again' whole, or the screen says it goes on; the fade on no whole line, the arrow on no letter; nothing cut at the top but a card's padding and border under its last line (no card showing some of its lines with others above the screen)", say("An exercise's closing screen").length === 0, `${say("An exercise's closing screen").length} wrong: ${say("An exercise's closing screen").slice(0, 4).join(' | ')}`);
  check("… the player's closing screen (thirteen sizes): the same", say("The player's closing screen").length === 0, say("The player's closing screen").slice(0, 4).join(' | '));
  check('… every screen reached (and the sweep sees the main button held and the screen saying it goes on below, each many times, with the line across the bottom at least ten times)', say('Runs').length === 0 && counts.cued >= 40 && counts.pinned >= 100 && counts.ruled >= 10, `${JSON.stringify(counts)} ${say('Runs').slice(0, 4).join(' | ')}`);
  check("Welcome as it opens while Android's fonts come in (340x588 at 130%, 340x798 at 170%, six reloads each): the fade, solid or not, and the line across the bottom as when laid out afresh", late.length === 0, late.slice(0, 4).join(' | '));
  check(`the check-in's questions (Q1-Q3) as each opens (${asked.opened} times, at sizes in turn from 320x568 to 432x960), then on ${QW.length * QH.length} sizes (320-432 wide, 568-960 high) as the window changes, at their top, scrolled half way and to their end, at 85-200% text in Android's fonts and 100%, 150% and 200% in the test fonts: every answer whole above the tab bar, or the screen says it goes on below, and only then (gone at the end); its fade on no line whole on the screen (no answer's words a person reads to choose it), never solid; its arrow in the right-hand margin, on no letter, and where it would end a whole line like a caret, a line across the bottom that it ends`,
    say("The check-in's questions").length === 0 && asked.cued >= 300 && asked.ruled >= 30 && asked.ends >= 300,
    `${JSON.stringify(asked)}; ${say("The check-in's questions").length} wrong: ${say("The check-in's questions").slice(0, 4).join(' | ')}`);
  check('no page errors', errors.length === 0, errors.slice(0, 4).join('; '));
  console.log(results.join('\n'));
  await browser.close();
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log('FAILED', e.message.split('\n')[0]); process.exit(1); });
