const { chromium } = require('playwright');
// The Toolbox breathing exercises: Box Breathing ends on its completion screen and is counted, the
// check-in still completes, SOS opens. And the count in the middle of the circle (where large text on
// a short screen leaves no room for it under the words): it is sized to the ring around the circle
// at rest, so it is larger than the circle while the circle is small, and the circle's edge must not
// run through its strokes. In every exercise that puts it there (the Sigh at 360x640 and 320x640 at
// 200% text; Box Breathing and 4-7-8 where they do), in Android's fonts and the test browser's, on
// every count of a whole breath with the circle drawn at rest on the breath out (reduced motion, so it
// is at rest there): no pixel of the edge shares a side with a pixel of the digit (it breaks round
// them, with a halo in the circle's fill as it shows on the page, which is that colour). Where the count is
// under the words (100% and 130% text) and in SOS (inside the edge), it has no halo.
const C = require('../layout/capture.cjs');
const AF = require('./android-fonts.cjs');
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);

(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 360, height: 740 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(process.env.APP_URL || 'http://localhost:4173/');
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true })); });
  await p.reload();
  await p.getByRole('button', { name: 'Toolbox', exact: true }).click();
  await p.getByText('Box Breathing').first().click();
  await p.getByText('Skip the breath-holds').click();
  await p.getByRole('button', { name: 'Begin', exact: true }).click();
  await p.getByText('Nicely done.').waitFor({ timeout: 45000 });
  check('breathing ends on a completion screen', true);
  await p.getByRole('button', { name: 'Finish', exact: true }).click();
  check('practice recorded', (await p.evaluate(() => localStorage.getItem('ac-history'))).includes('box-breathing'));
  // Each check-in step is read before it is answered: it takes no tap for a moment (CheckIn.tsx).
  await p.getByRole('button', { name: 'Check-In', exact: true }).click(); await p.waitForTimeout(750);
  await p.getByRole('button', { name: 'Continue' }).click(); await p.waitForTimeout(750);
  await p.getByText('Caught in anxious thoughts').click(); await p.waitForTimeout(750);
  await p.getByText('Racing or looping thoughts').click(); await p.waitForTimeout(750);
  await p.getByText('To get distance from my thoughts').click();
  await p.getByText("Here's what might help").waitFor({ timeout: 3000 });
  check('check-in still completes', true);
  await p.getByRole('button', { name: /SOS/ }).click();
  await p.getByText('This feeling will pass.').waitFor({ timeout: 3000 });
  check('SOS opens', true);
  await p.close();

  // ── The count in the ring.
  const open = async (w, h, text, android, reduce) => {
    const c = await C.openScene(b, { id: 'r', w, h, text }, { seed: { storage: { 'ac-settings': { onboarded: true } } } });
    if (android) await c.page.addInitScript(AF.init, AF.css);
    if (reduce) await c.page.emulateMedia({ reducedMotion: 'reduce' });
    c.page.on('pageerror', e => errs.push(e.message));
    const s = C.sceneApi(c);
    await s.load();
    await c.page.evaluate(() => document.fonts.ready);
    return { c, s, page: c.page };
  };
  // The count as it is drawn now: its halo against the circle's fill over the page, and whether the
  // circle's edge touches its strokes (pixels of the edge's colour next to pixels of the digit's).
  const look = async page => {
    const m = await page.evaluate(() => {
      const count = document.querySelector('.breathing-stage > .breathing-countdown'), circle = document.querySelector('.breathing-circle');
      if (!count) return null;
      const rgb = s => (s.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
      const fill = rgb(getComputedStyle(circle).backgroundColor), page = rgb(getComputedStyle(document.querySelector('.exercise-overlay')).backgroundColor);
      const a = fill.length > 3 ? fill[3] : 1;
      const onPage = [0, 1, 2].map(i => fill[i] * a + page[i] * (1 - a));
      const shadow = getComputedStyle(count).textShadow;
      // Its colours, each as 0-255 (color(srgb r g b) from color-mix, or rgb()).
      const halos = shadow === 'none' ? [] : [...shadow.matchAll(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)\)|rgba?\(([\d.]+), ([\d.]+), ([\d.]+)/g)]
        .map(x => x[1] !== undefined ? [x[1], x[2], x[3]].map(v => v * 255) : [x[4], x[5], x[6]].map(Number));
      const r = document.querySelector('.breathing-ring-wrap').getBoundingClientRect();
      return { shown: !count.classList.contains('is-hidden'), digit: count.textContent, circle: Math.round(circle.getBoundingClientRect().width),
        halos, haloOff: halos.length ? Math.max(...halos.map(h => Math.max(...h.map((v, i) => Math.abs(v - onPage[i]))))) : null,
        edge: (getComputedStyle(circle).boxShadow.match(/rgb\(([^)]*)\)/) || [, ''])[1].split(',').map(Number), ink: rgb(getComputedStyle(count).color),
        clip: { x: Math.floor(r.left), y: Math.floor(r.top), width: Math.ceil(r.width), height: Math.ceil(r.height) } };
    });
    if (!m || !m.shown) return m;
    const png = await page.screenshot({ clip: m.clip });
    m.touching = await page.evaluate(async ([b64, edge, ink]) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const cv = document.createElement('canvas');
      cv.width = img.width; cv.height = img.height;
      const g = cv.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data, W = img.width, H = img.height;
      const near = (p, c, t) => Math.hypot(d[p] - c[0], d[p + 1] - c[1], d[p + 2] - c[2]) < t;
      const digit = new Uint8Array(W * H), line = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) { if (near(i * 4, ink, 45)) digit[i] = 1; else if (near(i * 4, edge, 30)) line[i] = 1; }
      // An edge pixel sharing a side with a stroke's.
      let n = 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (line[i] && (digit[i - 1] || digit[i + 1] || digit[i - W] || digit[i + W])) n++;
      }
      return n;
    }, [png.toString('base64'), m.edge, m.ink]);
    return m;
  };

  {
    const EXERCISES = [
      ['Physiological Sigh', [[360, 640, 2], [320, 640, 2]], 'both'],
      ['Box Breathing', [[320, 640, 1.7], [340, 600, 1.7]], 'one'],
      ['4-7-8 Breathing', [[360, 640, 1.7], [320, 640, 1.5]], 'one'],
    ];
    const wrong = [], seen = [];
    for (const [title, sizes, need] of EXERCISES) {
      for (const android of [true, false]) {
        let inRing = 0;
        for (const [w, h, text] of sizes) {
          const where = `${title}, ${w}x${h} at ${Math.round(text * 100)}%, ${android ? "Android's fonts" : 'test fonts'}`;
          const { c, s, page } = await open(w, h, text, android, true);
          try {
            await s.openExercise(title);
            await s.tap(s.btn('Begin', s.ov()));
            await page.waitForTimeout(150);
            if (!(await page.evaluate(() => !!document.querySelector('.breathing-stage > .breathing-countdown')))) continue;
            inRing++;
            // Every count of a whole breath (a sigh, or a cycle), each frozen while it is looked at.
            await s.ticks({ scale: 8 });
            const counts = [];
            let last = null;
            const end = Date.now() + 15000;
            while (Date.now() < end) {
              const now = await page.evaluate(() => `${document.querySelector('.breathing-stage > .breathing-countdown')?.textContent}|${document.querySelector('.breathing-phase-label')?.textContent}`);
              if (now !== last) {
                await s.ticks({ frozen: true });
                await page.waitForTimeout(40);
                const m = await look(page);
                await s.ticks({ frozen: false });
                last = now;
                if (!m || !m.shown) continue;
                const key = `${now}@${m.circle}`; // (Box Breathing holds twice: full, and at rest)
                if (counts.some(x => x.startsWith(key + ':'))) break; // round again
                counts.push(`${key}:${m.touching}`);
                if (m.touching > 0 || m.haloOff === null || m.haloOff > 1.5 || m.halos.length < 2) wrong.push(`${where}: ${JSON.stringify({ count: now, circle: m.circle, touching: m.touching, haloOff: m.haloOff, halos: m.halos.length })}`);
              }
              await page.waitForTimeout(15);
            }
            seen.push(`${where}: ${counts.length} counts`);
            if (counts.length < 4) wrong.push(`${where}: only ${counts.length} counts seen`);
          } catch (e) {
            wrong.push(`${where}: ${String(e.message).split('\n')[0]}`);
          } finally {
            await c.context.close();
          }
        }
        if (need === 'both' ? inRing < sizes.length : inRing < 1) wrong.push(`${title} (${android ? "Android's fonts" : 'test fonts'}): the count was in the ring at ${inRing} of the sizes`);
      }
    }
    check("The count in the ring (the Sigh at 360x640 and 320x640 at 200%, Box Breathing and 4-7-8 where they put it there; Android's fonts and the test browser's; every count of a breath, the circle at rest on the breath out): the circle's edge touches none of the digit's strokes, broken round them by a halo in the circle's fill as it shows on the page",
      wrong.length === 0, wrong.length ? wrong.join(' | ') : seen.join('; '));
  }

  // Where the count is under the words, and in SOS, no halo.
  {
    const wrong = [];
    for (const text of [1, 1.3]) {
      const { c, s, page } = await open(360, 640, text, true, false);
      await s.openExercise('Physiological Sigh');
      await s.tap(s.btn('Begin', s.ov()));
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => ({ inRing: !!document.querySelector('.breathing-stage > .breathing-countdown'),
        shadows: [...document.querySelectorAll('.breathing-countdown')].map(e => getComputedStyle(e).textShadow) }));
      if (m.inRing || m.shadows.some(x => x !== 'none')) wrong.push(`360x640 at ${text * 100}%: ${JSON.stringify(m)}`);
      await c.context.close();
    }
    {
      const { c, s, page } = await open(360, 640, 2, true, false);
      await s.tap(page.locator('.sos-fab'));
      await page.getByText('This feeling will pass.').waitFor();
      await page.waitForTimeout(1400);
      const m = await page.evaluate(() => ({ inRing: !!document.querySelector('.sos-overlay .breathing-stage > .breathing-countdown'),
        shadows: [...document.querySelectorAll('.sos-overlay .breathing-countdown')].map(e => getComputedStyle(e).textShadow) }));
      if (!m.inRing || m.shadows.some(x => x !== 'none')) wrong.push(`SOS at 200%: ${JSON.stringify(m)}`);
      await c.context.close();
    }
    check('The Sigh at 100% and 130% text (the count under the words) and SOS at 200% (the count inside the edge): no halo on the count', wrong.length === 0, wrong.join(' | '));
  }

  check('no page errors', errs.length === 0, JSON.stringify(errs));
  console.log(results.join('\n'));
  await b.close();
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log('FAILED', e.message.split('\n')[0]); process.exit(1); });
