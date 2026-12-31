const { chromium } = require('playwright');
// Screenshots go to the folder given as the first argument, or to the system's temp folder.
const OUT = process.argv[2] || require('os').tmpdir();
const URL = process.env.APP_URL || 'http://localhost:4173/';
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
const SCRIPT = 'TITLE: Evening Unwind\n' + Array.from({ length: 8 }, (_, i) => `This is spoken line number ${['one','two','three','four','five','six','seven','eight'][i]}.\n[pause 2]`).join('\n');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let lastBody = null;
  await page.route('https://api.anthropic.com/v1/messages*', async route => {
    if (route.request().method() !== 'POST') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    lastBody = JSON.parse(route.request().postData());
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
        content: [{ type: 'text', text: SCRIPT }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } }) });
  });
  await page.addInitScript(() => {
    window.__spoken = [];
    window.speechSynthesis.speak = u => { window.__spoken.push({ text: u.text, rate: Math.round(u.rate * 100) / 100 }); setTimeout(() => u.onend && u.onend(new Event('end')), 400); };
    window.speechSynthesis.cancel = () => {};
  });
  const spoken = () => page.evaluate(() => window.__spoken);
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('ac-settings')));
  const caption = t => page.locator('.player-caption').getByText(t);
  const panel = page.locator('.voice-panel');

  await page.goto(URL);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('ac-settings', JSON.stringify({ onboarded: true, voiceChoice: 'emma', speechSpeed: 0.65, anthropicKey: 'sk-ant-test' })); });
  await page.reload();
  await page.getByRole('button', { name: 'Meditate', exact: true }).click();

  // ── Voice & sounds opens straight from the Meditate tab
  check('Meditate shows the voice and sounds in use', await page.locator('.voice-card').getByText('Automatic · no background sounds').isVisible());
  await page.screenshot({ path: `${OUT}/v01-meditate.png` });
  await page.locator('.voice-card').click();
  await panel.waitFor();
  check('Voice & sounds opens directly, not inside Settings', await panel.getByText('Voice & sounds').first().isVisible() && await page.getByText('Daily reminder').count() === 0);
  check('a voice this build lacks shows as Automatic', (await panel.locator('.voice-row.selected .voice-name').textContent()).includes('Automatic'));
  check('fine controls are visible without digging', await panel.getByLabel('Softness').isVisible() && await panel.getByLabel('Room').isVisible() && await panel.getByLabel('Speaking speed').isVisible() && await panel.getByLabel('Silences between lines').isVisible());
  await page.screenshot({ path: `${OUT}/v02-panel-top.png` });

  await panel.locator('.voice-pick', { hasText: 'Phone voice' }).click();
  await page.waitForTimeout(700);
  let s = await spoken();
  check('tapping a voice selects it and plays a sample', s.length === 1 && s[0].rate === 0.65 && (await panel.locator('.voice-row.selected .voice-name').textContent()).includes('Phone voice'), JSON.stringify(s));

  await panel.getByLabel('Speaking speed').fill('0.9');
  await panel.getByLabel('Softness').fill('0.6');
  await panel.getByLabel('Room').fill('0');
  await panel.getByLabel('Silences between lines').fill('1.4');
  let st = await stored();
  check('sliders save fine-grained values', st.speechSpeed === 0.9 && st.voiceSoftness === 0.6 && st.voiceSpace === 0 && st.pauseScale === 1.4, JSON.stringify([st.speechSpeed, st.voiceSoftness, st.voiceSpace, st.pauseScale]));
  check('slider shows what the value means', await panel.getByText('90% of natural').isVisible() && await panel.getByText('1.4× as long').isVisible() && await panel.getByText('Medium · 60%').isVisible());
  await page.evaluate(() => { window.__spoken = []; });
  await panel.getByRole('button', { name: 'Play a sample' }).click();
  await page.waitForTimeout(600);
  s = await spoken();
  check('Play a sample uses the new speed', s.length === 1 && s[0].rate === 0.9, JSON.stringify(s));
  await panel.getByRole('button', { name: 'Very slow', exact: true }).click();
  st = await stored();
  check('quick pace sets speed and silences together', st.speechSpeed === 0.75 && st.pauseScale === 2);
  await panel.getByRole('button', { name: 'Calm', exact: true }).click();

  // ── Background sound layers
  await panel.getByRole('switch', { name: 'Rain' }).click();
  await panel.getByRole('switch', { name: 'Singing bowls' }).click();
  st = await stored();
  check('layers switch on independently', st.sounds.rain.on && st.sounds.bowls.on && !st.sounds.ocean, JSON.stringify(st.sounds));
  await panel.locator('#sound-rain').fill('0.8');
  st = await stored();
  check('each layer has its own volume', st.sounds.rain.volume === 0.8 && st.sounds.bowls.volume === 0.5, JSON.stringify(st.sounds));
  await panel.getByRole('switch', { name: 'Rain' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/v03-panel-sounds.png` });
  await panel.getByRole('switch', { name: 'Singing bowls' }).click();
  st = await stored();
  check('a layer switches off and keeps its volume', !st.sounds.bowls.on && st.sounds.bowls.volume === 0.5);
  await panel.locator('.back-btn').click();
  check('Meditate summary names the sounds', await page.locator('.voice-card').getByText('Phone voice · Rain').isVisible());

  // ── Player: clock, seek, start over, sounds, voice panel
  await page.evaluate(() => { window.__spoken = []; });
  await page.getByText('Leaves on a Stream').click();
  await page.locator('.player-caption span:not(.player-status)').first().waitFor({ timeout: 5000 });
  const first = await page.locator('.player-caption').textContent();
  const timeText = async () => (await page.locator('.player-time span').first().textContent());
  await page.waitForTimeout(2600);
  const t1 = await timeText();
  check('clock moves while playing', t1 !== '0:00', t1);
  await page.screenshot({ path: `${OUT}/v04-player.png` });
  const max = Number(await page.locator('.player-seek').getAttribute('max'));
  await page.locator('.player-seek').fill(String(Math.round(max / 2)));
  await page.waitForTimeout(900);
  const mid = await page.locator('.player-caption').textContent();
  const tMid = await timeText();
  const [mm, ss] = tMid.split(':').map(Number);
  check('seek bar jumps into the meditation', mid !== first && Math.abs(mm * 60 + ss - max / 2) < 40, `${tMid} of ${max}s`);
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.waitForTimeout(700);
  check('Start over returns to the first line', (await page.locator('.player-caption').textContent()) === first);

  await page.locator('.player-sounds').getByRole('button', { name: 'Ocean', exact: true }).click();
  st = await stored();
  check('sound layers toggle from the player', st.sounds.ocean.on === true && await page.locator('.player-sounds .chip.selected').count() === 2);

  // move a few lines in, then change the voice speed from the player
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next line' }).click();
  await page.waitForTimeout(500);
  const before = await page.locator('.player-caption').textContent();
  await page.evaluate(() => { window.__spoken = []; });
  await page.locator('.player-voice-btn').click();
  await panel.waitFor();
  check('opening Voice & sounds pauses the meditation', await panel.getByText('Your meditation is paused').isVisible());
  await page.waitForTimeout(900);
  check('nothing is spoken while the panel is open', (await spoken()).length === 0, JSON.stringify(await spoken()));
  await panel.getByLabel('Speaking speed').fill('1');
  await page.evaluate(() => { window.__spoken = []; });
  await panel.locator('.back-btn').click();
  await page.waitForTimeout(900);
  s = await spoken();
  check('back in the player it carries on from the same sentence at the new speed', s.length >= 1 && s[0].rate === 1 && s[0].text.trim() === before.trim(), JSON.stringify(s.slice(0, 2)) + ' vs ' + before);

  // unchanged settings: resumes rather than restarting
  await page.locator('.player-voice-btn').click();
  await panel.waitFor();
  await panel.locator('.back-btn').click();
  await page.waitForTimeout(300);
  check('closing the panel unchanged resumes playback', await page.getByRole('button', { name: 'Pause', exact: true }).isVisible());

  // ── Resume where you left off
  const leftAt = await page.locator('.player-caption').textContent();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const pausedAt = await page.locator('.player-caption').textContent();
  await page.getByRole('button', { name: 'Close meditation' }).click();
  await page.getByText('Leaves on a Stream').click();
  const reopenedAt = Date.now();
  await page.locator('.player-resumed').waitFor({ timeout: 5000 });
  await page.locator('.player-caption span:not(.player-status)').first().waitFor({ timeout: 5000 });
  check('reopening picks up where you left off', (await page.locator('.player-caption').textContent()) === pausedAt, `${pausedAt} / was ${leftAt}`);
  await page.screenshot({ path: `${OUT}/v05-player-resumed.png` });
  // (It comes where the meditation was tapped: a tap there within LONG_HOLD_MS (1500ms) of that one is
  // held, as starting again cannot be undone.)
  await page.waitForTimeout(Math.max(0, 1600 - (Date.now() - reopenedAt)));
  await page.getByRole('button', { name: 'Start from the beginning' }).click();
  await page.waitForTimeout(700);
  check('can start from the beginning instead', (await page.locator('.player-caption').textContent()) === first && await page.locator('.player-resumed').count() === 0);
  await page.getByRole('button', { name: 'Close meditation' }).click();

  // ── Make your own: fuller setup
  await page.getByText('Racing thoughts').click();
  await page.getByRole('group', { name: 'Length' }).getByRole('button', { name: '15 min' }).click();
  await page.getByRole('group', { name: 'Practice' }).getByRole('button', { name: 'Body scan' }).click();
  await page.getByRole('group', { name: 'Guidance' }).getByRole('button', { name: 'More silence' }).click();
  await page.getByRole('group', { name: "I'll be" }).getByRole('button', { name: 'Lying down' }).click();
  await page.getByRole('group', { name: 'End by bringing me' }).getByRole('button', { name: 'Toward sleep' }).click();
  await page.locator('#med-notes').fill('mention the sea');
  await page.locator('#med-notes').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/v06-make-your-own.png` });
  await page.getByRole('button', { name: 'Create meditation' }).click();
  await caption('This is spoken line number one.').waitFor({ timeout: 15000 });
  const ask = lastBody.messages[0].content;
  check('the request carries the whole setup', /Length: 15 minutes/.test(ask) && /Racing thoughts/.test(ask) && /body scan/i.test(ask) && /long silences/.test(ask) && /Lying down/.test(ask) && /drift toward sleep/.test(ask) && /mention the sea/.test(ask), ask.replace(/\n/g, ' | '));
  check('the request gives a word and silence budget', /about 760 spoken words/.test(ask) && /about 575 seconds/.test(ask), ask.split('\n')[0]);
  check('the prompt asks for a proper settling-in', /Settling in/.test(lastBody.system) && lastBody.output_config.effort === 'medium');
  await page.getByRole('button', { name: 'Close meditation' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Meditate', exact: true }).click();
  check('setup choices are remembered', await page.getByRole('group', { name: 'Practice' }).getByRole('button', { name: 'Body scan' }).getAttribute('aria-pressed') === 'true' && await page.getByRole('group', { name: 'Length' }).getByRole('button', { name: '15 min' }).getAttribute('aria-pressed') === 'true');

  // ── Settings no longer hides the voice options
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await page.getByRole('button', { name: /settings/i }).first().click();
  check('Settings has no voice list, only a way in', await page.locator('.voice-row').count() === 0 && await page.getByRole('button', { name: 'Open Voice & sounds' }).isVisible());
  await page.getByRole('button', { name: 'Open Voice & sounds' }).click();
  await panel.waitFor();
  await panel.locator('.back-btn').click();
  check('closing it from Settings returns to Settings', await page.getByText('Daily reminder', { exact: true }).isVisible());

  // ── Round 15 (r15-05): nothing in Voice & sounds moves when a sound is switched on or off, or while a
  // slider is dragged. Each sound's Volume slider is always laid out, dimmed, 'Off' and taking no input
  // while its sound is off; each slider's head is as tall whatever its value. With real touches (CDP,
  // radius 1 and 16), from Settings, the Meditate card and the player, in Android's fonts, at 360x640
  // 100% and 200%, 320x640 130%, 412x915 200%, 393x851 and 412x915 85%: a switch tapped, then the next
  // switch where it was 300, 700 or 1000ms later: the next sound on, the first sound's volume as it
  // was, and no switch moved by either tap (nor by 'Turn all sounds off'). At 200% every slider dragged
  // from end to end stays where it was on the screen.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const touch = async (cdp, x, y, r) => {
      const p = { x, y, radiusX: r, radiusY: r, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await new Promise(res => setTimeout(res, 40));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const SIZES = [[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 2], [393, 851, 0.85], [412, 915, 0.85]];
    const wrong = [], moved = [], offState = [], dragged = [];
    let pairs = 0, drags = 0;
    for (const [w, h, text] of SIZES) for (const way of ['Settings', 'Meditate', 'the player']) {
      const size = `${w}x${h} ${Math.round(text * 100)}% from ${way}`;
      const c = await C.openScene(browser, { id: 'v', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, sounds: {} }, 'ac-meditations': C.MEDITATIONS.slice(0, 1) } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), sp = c.page;
      try {
        await s.load();
        await sp.evaluate(() => document.fonts.ready);
        const cdp = await c.context.newCDPSession(sp);
        if (way === 'Settings') {
          await s.tap(sp.getByRole('button', { name: 'Settings', exact: true }));
          await sp.locator('#open-voice').waitFor();
          await sp.locator('#open-voice').evaluate(e => e.scrollIntoView({ block: 'center' }));
          await sp.waitForTimeout(200);
          await s.tap(sp.locator('#open-voice'));
        } else {
          await s.tab('Meditate');
          if (way === 'Meditate') await s.tap(sp.locator('.voice-card'));
          else {
            await s.phone(() => { window.__phone.config.lineMs = 1e8; });
            const play = sp.locator('.saved-med .saved-med-main').first();
            await play.evaluate(e => e.scrollIntoView({ block: 'center' }));
            await sp.waitForTimeout(200);
            await s.tap(play);
            await sp.locator('.player-voice-btn').waitFor();
            await sp.waitForTimeout(900);
            await s.tap(sp.locator('.player-voice-btn'));
          }
        }
        await sp.locator('.voice-panel').waitFor();
        await sp.waitForTimeout(900);
        const state = () => sp.evaluate(() => {
          const panel = document.querySelector('.voice-panel');
          const sw = [...panel.querySelectorAll('.sound-row [role="switch"]')];
          const stored = JSON.parse(localStorage.getItem('ac-settings')).sounds || {};
          const LAYERS = { Rain: 'rain', Ocean: 'ocean', Stream: 'stream', Wind: 'wind', 'Singing bowls': 'bowls', Drone: 'drone', 'Brown noise': 'brown', 'Pink noise': 'pink', 'White noise': 'white' };
          const ids = sw.map(b => LAYERS[b.getAttribute('aria-label')]);
          return {
            tops: sw.map(b => Math.round(b.getBoundingClientRect().top * 10) / 10),
            on: sw.map(b => b.getAttribute('aria-checked') === 'true'),
            ids,
            volumes: ids.map(id => (stored[id] ? stored[id].volume : null)),
            centres: sw.map(b => { const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }),
            sliders: sw.map(b => {
              const i = b.closest('.sound-row').querySelector('input.slider');
              return i ? { disabled: i.disabled, aria: i.getAttribute('aria-disabled'), text: i.closest('.slider-row').querySelector('.slider-value').textContent.match(/(?:Off|\d+%)$/)?.[0], valuetext: i.getAttribute('aria-valuetext') } : null;
            }),
          };
        });
        const same = (a, b) => a.every((t, i) => Math.abs(t - b[i]) <= 0.5);
        // (Off: every Volume slider laid out, disabled, 'Off'; a touch on one changes nothing.)
        let st = await state();
        if (st.sliders.some(x => !x || !x.disabled || x.aria !== 'true' || x.text !== 'Off' || x.valuetext !== 'Off')) offState.push(`${size}: ${JSON.stringify(st.sliders[0])}`);
        for (const r of [16, 1]) {
          for (const [k, gap] of [[0, 300], [2, 700], [4, 1000]]) {
            await sp.locator('.voice-panel .sound-row [role="switch"]').nth(k + 1).evaluate(e => e.scrollIntoView({ block: 'center' }));
            await sp.waitForTimeout(200);
            const before = await state();
            const [x1, y1] = before.centres[k], [x2, y2] = before.centres[k + 1];
            await touch(cdp, x1, y1, r);
            await sp.waitForTimeout(gap);
            const mid = await state();
            await touch(cdp, x2, y2, r);
            await sp.waitForTimeout(250);
            const after = await state();
            pairs++;
            const at = `${size}, radius ${r}: ${before.ids[k]} then ${before.ids[k + 1]} where it was ${gap}ms later`;
            if (!after.on[k] || !after.on[k + 1] || after.volumes[k] !== 0.5) wrong.push(`${at}: on ${JSON.stringify(after.on.slice(k, k + 2))}, ${before.ids[k]}'s volume ${after.volumes[k]}`);
            if (!same(before.tops, mid.tops) || !same(mid.tops, after.tops)) moved.push(`${at}: switch tops ${JSON.stringify(before.tops)} -> ${JSON.stringify(mid.tops)} -> ${JSON.stringify(after.tops)}`);
          }
          st = await state();
          await sp.locator('.voice-panel').getByRole('button', { name: 'Turn all sounds off' }).evaluate(e => e.click());
          await sp.waitForTimeout(250);
          const off = await state();
          if (off.on.some(Boolean) || !same(st.tops, off.tops)) moved.push(`${size}: 'Turn all sounds off' ${off.on.some(Boolean) ? 'left a sound on' : `moved the switches ${JSON.stringify(st.tops)} -> ${JSON.stringify(off.tops)}`}`);
        }
        // At 200%: every slider dragged end to end, from Settings (a sound on, for its Volume).
        if (text === 2 && way === 'Settings') {
          await sp.locator('.voice-panel .sound-row [role="switch"]').first().evaluate(e => e.click());
          await sp.waitForTimeout(200);
          for (const id of ['voice-softness', 'voice-speed', 'voice-pauses', 'voice-space', 'sound-rain']) {
            const input = sp.locator(`#${id}`);
            await input.evaluate(e => e.scrollIntoView({ block: 'center' }));
            await sp.waitForTimeout(200);
            const box = await input.boundingBox();
            const y = box.y + box.height / 2, from = box.x + 6, to = box.x + box.width - 6;
            const seen = [];
            const now = () => input.evaluate(e => ({ top: Math.round(e.getBoundingClientRect().top * 10) / 10, value: Number(e.value), min: Number(e.min), max: Number(e.max) }));
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y, radiusX: 8, radiusY: 8, force: 1, id: 1 }] });
            await sp.waitForTimeout(60);
            seen.push(await now());
            for (let i = 1; i <= 24; i++) {
              await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + (to - from) * i / 24, y, radiusX: 8, radiusY: 8, force: 1, id: 1 }] });
              await sp.waitForTimeout(30);
              seen.push(await now());
            }
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            drags++;
            const tops = seen.map(q => q.top), values = seen.map(q => q.value);
            if (Math.max(...tops) - Math.min(...tops) > 0.5 || values[0] > seen[0].min + 0.11 || values[values.length - 1] < seen[0].max - 0.11) {
              dragged.push(`${size} #${id}: tops ${[...new Set(tops)].join('/')}, values ${values[0]}..${values[values.length - 1]}`);
            }
            await sp.waitForTimeout(300);
          }
        }
        if (c.errors.length) wrong.push(`${size}: page errors ${c.errors.join('; ')}`);
      } catch (e) {
        wrong.push(`${size}: ${e.message.split('\n')[0]}`);
      }
      await c.context.close();
    }
    check(`Voice & sounds: with every sound off, each sound's Volume slider is still laid out, dimmed and disabled (aria-disabled), showing and read as 'Off' (${SIZES.length * 3} openings)`, offState.length === 0, offState.slice(0, 6).join(' | '));
    check(`Voice & sounds: a sound switched on, then the next switch tapped where it was 300, 700 or 1000ms later (real touches, radius 16 and 1; from Settings, the Meditate card and the player; 360x640 100% and 200%, 320x640 130%, 412x915 200%, 393x851 and 412x915 85%, Android's fonts) turns the next sound on and leaves the first one's volume as it was (${pairs} pairs)`, pairs > 100 && wrong.length === 0, wrong.slice(0, 6).join(' | '));
    check(`Voice & sounds: no switch moves when a sound is switched on or off, or when 'Turn all sounds off' is tapped (${pairs} pairs)`, pairs > 100 && moved.length === 0, moved.slice(0, 6).join(' | '));
    check(`Voice & sounds at 200% (360x640, 412x915): Softness, Speaking speed, Silences between lines, Room echo and a sound's Volume, each dragged from end to end with a finger, stay where they are on the screen, the value following the finger (${drags} drags)`, drags === 10 && dragged.length === 0, dragged.join(' | '));
  }

  // ── Round 16 (r16-03): nothing in Voice & sounds moves while a sample is prepared, starts, plays or
  // ends. Every voice row keeps the place of its Stop at the end of the name's first line (the ✓ of
  // the chosen voice sits there), beside the row's button, not over it; 'Preparing the sample…' is the
  // sample button's own label (its room kept by unseen copies of every label it has) and is read from
  // one screen-reader-only status, there from the start; Automatic's line under the voices keeps the
  // height of all it can say until a voice is picked. With the phone's sample stretched to 5s (and
  // 0.8s to prepare), real touches (CDP, radius 16), Android's fonts, at 360x640 100% and 200%,
  // 320x640 130%, 412x915 200% and 85%, from Settings, the Meditate card and the player:
  //  - voice k tapped, then voice k+1 where it was 300, 1000 and 2500ms later (on its words, and at its
  //    right end, where the Stop shows): voice k+1 chosen, and no row moved;
  //  - Softness, Speaking speed and Room echo let go of, with Ruth and with Automatic (not yet tried on
  //    the device from Settings, so the sample tries it): every row, slider, chip, switch and button
  //    stays within 1px from letting go until 1s after the sample ends; the button reads 'Preparing the
  //    sample…', then 'Stop the sample', then 'Play a sample', and the status says 'Preparing the
  //    sample…' only until it plays.
  // And at 360x640 100% and 200% from the Meditate card: a sample that couldn't start says so under
  // the voices and in the status; letting go of a slider then, failing or not, moves nothing.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const PREPARING = 'Preparing the sample…', FAILED = "That voice couldn't start on this device. Try another one.";
    const touch = async (cdp, x, y, r = 16) => {
      const p = { x, y, radiusX: r, radiusY: r, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await new Promise(res => setTimeout(res, 50));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    // Where everything is, what the sample button and the status say, and whether a sample is under way.
    const look = sp => sp.evaluate(() => {
      const p = document.querySelector('.voice-panel');
      const top = e => Math.round(e.getBoundingClientRect().top * 10) / 10;
      const rows = [...p.querySelectorAll('.voice-row')];
      const btn = [...p.querySelectorAll('.btn-outline')].find(b => /sample/.test(b.textContent));
      const status = p.querySelectorAll('[role="status"]');
      return {
        tops: [...p.querySelectorAll('.voice-row, input.slider, .chip, .btn, .sound-row [role=switch]')].map(top),
        rows: rows.map(r => { const b = r.getBoundingClientRect(); return { name: r.querySelector('.voice-name').textContent, top: top(r), x: b.left, w: b.width, cy: b.top + b.height / 2, chosen: r.querySelector('.voice-pick').getAttribute('aria-pressed') === 'true' }; }),
        label: btn ? [...btn.querySelectorAll('span')].filter(s => !s.closest('[aria-hidden="true"]') && !s.querySelector('span')).map(s => s.textContent).join('') : null,
        status: status.length === 1 ? status[0].textContent : `${status.length} status nodes`,
        statusHidden: status.length === 1 && status[0].getBoundingClientRect().width <= 1 && status[0].getBoundingClientRect().height <= 1,
        busy: !!p.querySelector('.voice-listen'),
        foot: [...p.querySelectorAll('.steady-words-now')].map(e => e.textContent).join(' | '),
        overlaps: rows.filter(r => { const s = r.querySelector('.voice-listen'); if (!s) return false; const a = r.querySelector('.voice-pick').getBoundingClientRect(), b = s.getBoundingClientRect(); return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1; }).length,
      };
    });
    const SIZES = [[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 2], [412, 915, 0.85]];
    const jobs = [];
    for (const [w, h, text] of SIZES) for (const way of ['Settings', 'Meditate', 'the player']) jobs.push({ w, h, text, way });
    const wrong = [], moved = [], said = [], failing = [];
    let pairs = 0, releases = 0, openings = 0, failChecks = 0;
    const one = async ({ w, h, text, way }) => {
      const size = `${w}x${h} ${Math.round(text * 100)}% from ${way}`;
      // From Settings, Automatic not yet tried on this device; from the Meditate card and the player, Ruth.
      const seed = way === 'Settings' ? { ...C.PHONE, sounds: {}, voiceChoice: 'auto', voiceBench: null } : { ...C.PHONE, sounds: {} };
      const c = await C.openScene(browser, { id: 'v', w, h, text }, { seed: { storage: { 'ac-settings': seed, 'ac-meditations': C.MEDITATIONS.slice(0, 1) } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), sp = c.page;
      try {
        await s.load();
        await sp.evaluate(() => document.fonts.ready);
        const cdp = await c.context.newCDPSession(sp);
        if (way === 'Settings') {
          await s.tap(sp.getByRole('button', { name: 'Settings', exact: true }));
          await sp.locator('#open-voice').waitFor();
          await sp.locator('#open-voice').evaluate(e => e.scrollIntoView({ block: 'center' }));
          await sp.waitForTimeout(200);
          await s.tap(sp.locator('#open-voice'));
        } else {
          await s.tab('Meditate');
          if (way === 'Meditate') await s.tap(sp.locator('.voice-card'));
          else {
            await s.phone(() => { window.__phone.config.lineMs = 1e8; });
            const play = sp.locator('.saved-med .saved-med-main').first();
            await play.evaluate(e => e.scrollIntoView({ block: 'center' }));
            await sp.waitForTimeout(200);
            await s.tap(play);
            await sp.locator('.player-voice-btn').waitFor();
            await sp.waitForTimeout(900);
            await s.tap(sp.locator('.player-voice-btn'));
          }
        }
        await sp.locator('.voice-panel').waitFor();
        await sp.waitForTimeout(900);
        openings++;
        // The status node: one, unseen, there from the start (the same node at the end).
        await sp.evaluate(() => { document.querySelector('.voice-panel [role="status"]').dataset.first = '1'; });
        await s.phone(() => { window.__phone.config.playLineMs = 5000; window.__phone.config.prepareLineMs = 800; });
        // A sample just asked for: until it has begun, then until it has ended.
        const settle = async () => {
          for (let i = 0; i < 20 && !(await look(sp)).busy; i++) await sp.waitForTimeout(50);
          for (let i = 0; i < 150 && (await look(sp)).busy; i++) await sp.waitForTimeout(100);
          await sp.waitForTimeout(300);
        };
        // Let go of a slider; every 100ms until 1s after the sample has ended.
        const release = async (id, voice, fails = false) => {
          const input = sp.locator(`#${id}`);
          await input.evaluate(e => e.scrollIntoView({ block: 'center' }));
          await sp.waitForTimeout(250);
          const box = await input.boundingBox();
          const y = box.y + box.height / 2, x0 = box.x + box.width * 0.3;
          const before = await look(sp);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y, radiusX: 8, radiusY: 8, force: 1, id: 1 }] });
          for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + i * 6, y, radiusX: 8, radiusY: 8, force: 1, id: 1 }] }); await sp.waitForTimeout(30); }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          const t0 = Date.now(), seen = [before.label];
          let worst = 0, began = false, endedAt = null, statusWhilePlaying = '', last = before;
          while (Date.now() - t0 < 15000) {
            await sp.waitForTimeout(100);
            const n = last = await look(sp);
            worst = Math.max(worst, ...n.tops.map((t, i) => Math.abs(t - before.tops[i])));
            if (seen[seen.length - 1] !== n.label) seen.push(n.label);
            if (n.label === 'Stop the sample' && n.status) statusWhilePlaying = n.status;
            if (n.busy) began = true;
            if (began && !n.busy && endedAt === null) endedAt = Date.now();
            if (endedAt !== null && Date.now() - endedAt > 1000) break;
            if (n.label === 'Preparing the sample…' && n.status !== PREPARING) said.push(`${size}, ${voice}, #${id}: while preparing the status says '${n.status}'`);
          }
          releases++;
          const at = `${size}, ${voice}, #${id} let go of`;
          if (worst > 1) moved.push(`${at}: something moved ${worst.toFixed(1)}px`);
          if (endedAt === null) wrong.push(`${at}: the sample did not play and end (labels ${seen.join(' / ')})`);
          const labels = fails ? 'Play a sample / Preparing the sample… / Play a sample' : 'Play a sample / Preparing the sample… / Stop the sample / Play a sample';
          if (seen.join(' / ') !== labels) said.push(`${at}: the sample button read ${seen.join(' / ')}`);
          if (statusWhilePlaying) said.push(`${at}: while it plays the status still says '${statusWhilePlaying}'`);
          if (fails && (last.status !== FAILED || !last.foot.includes(FAILED))) failing.push(`${at}: after it failed again, the status '${last.status}', under the voices '${last.foot}'`);
        };
        for (const id of ['voice-softness', 'voice-speed', 'voice-space']) await release(id, way === 'Settings' ? 'Automatic' : 'Ruth');
        // The other voice picked (Ruth, or Automatic), then the same again.
        const other = way === 'Settings' ? 'Ruth' : 'Automatic';
        await sp.locator('.voice-panel .voice-row').filter({ has: sp.locator('.voice-name', { hasText: new RegExp(`^${other}$`) }) }).locator('.voice-pick').evaluate(e => { e.scrollIntoView({ block: 'center' }); e.click(); });
        await settle();
        for (const id of ['voice-softness', 'voice-speed', 'voice-space']) await release(id, other);
        // Voice k tapped, then voice k+1 where it was.
        for (const [k, gap, fx] of [[0, 300, 0.4], [2, 1000, 0.4], [4, 2500, 0.4], [6, 1000, 0.93]]) {
          await sp.locator('.voice-panel .voice-row').nth(k + 1).evaluate(e => e.scrollIntoView({ block: 'center' }));
          await sp.waitForTimeout(250);
          const b = await look(sp);
          await touch(cdp, b.rows[k].x + b.rows[k].w * fx, b.rows[k].cy);
          await sp.waitForTimeout(gap);
          const m = await look(sp);
          await touch(cdp, b.rows[k + 1].x + b.rows[k + 1].w * fx, b.rows[k + 1].cy);
          await sp.waitForTimeout(250);
          const a = await look(sp);
          pairs++;
          const at = `${size}: ${b.rows[k].name} tapped, then ${b.rows[k + 1].name} where it was ${gap}ms later (${Math.round(fx * 100)}% across)`;
          const chosen = a.rows.filter(r => r.chosen).map(r => r.name);
          if (chosen.join() !== b.rows[k + 1].name || !m.busy) wrong.push(`${at}: chosen ${JSON.stringify(chosen)}${m.busy ? '' : ' (no sample under way after the first tap)'}`);
          const shift = Math.max(...b.rows.map((r, i) => Math.max(Math.abs(m.rows[i].top - r.top), Math.abs(a.rows[i].top - r.top))));
          if (shift > 1) moved.push(`${at}: a row moved ${shift.toFixed(1)}px`);
          if (m.overlaps || a.overlaps) wrong.push(`${at}: the Stop is over its row's button`);
        }
        await settle();
        // A sample that couldn't start (from the Meditate card at 360x640).
        if (way === 'Meditate' && w === 360) {
          await s.phone(() => { window.__phone.config.prepareLineFails = true; });
          await sp.locator('.voice-panel .voice-row').filter({ has: sp.locator('.voice-name', { hasText: /^Clara$/ }) }).locator('.voice-pick').evaluate(e => { e.scrollIntoView({ block: 'center' }); e.click(); });
          await settle();
          const f = await look(sp);
          if (!f.foot.includes(FAILED) || f.status !== FAILED) failing.push(`${size}: after a failed sample, under the voices '${f.foot}', status '${f.status}'`);
          for (const fails of [true, false]) {
            await s.phone(x => { window.__phone.config.prepareLineFails = x; }, fails);
            await release('voice-softness', `Clara ${fails ? 'failing again' : 'working again'}`, fails);
          }
          failChecks++;
        }
        const end = await look(sp);
        if (!end.statusHidden || !(await sp.evaluate(() => document.querySelector('.voice-panel [role="status"]').dataset.first === '1'))) wrong.push(`${size}: the status is not one unseen node kept from the start (${end.status})`);
        if (c.errors.length) wrong.push(`${size}: page errors ${c.errors.join('; ')}`);
      } catch (e) {
        wrong.push(`${size}: ${e.message.split('\n')[0]}`);
      }
      await c.context.close();
    };
    let next = 0;
    await Promise.all(Array.from({ length: 5 }, async () => { while (next < jobs.length) await one(jobs[next++]); }));
    check(`Voice & sounds: a voice tapped, then the next voice where it was 300, 1000 or 2500ms later, on its words or at its right end where the Stop shows (a 5s sample; real touches, radius 16; from Settings, the Meditate card and the player; 360x640 100% and 200%, 320x640 130%, 412x915 200% and 85%, Android's fonts): the next voice is chosen, and the Stop is beside the row's button, never over it (${pairs} pairs)`,
      openings === jobs.length && pairs === 4 * jobs.length && wrong.length === 0, wrong.slice(0, 6).join(' | '));
    check(`Voice & sounds: nothing moves (every voice row, slider, chip, switch and button within 1px) while a voice's sample is prepared, starts, plays or ends: voices tapped in turn, and Softness, Speaking speed and Room echo let go of with Ruth and with Automatic (not yet tried on the device, from Settings), from letting go until 1s after the 5s sample ends (${releases} releases, ${pairs} pairs)`,
      releases >= 6 * jobs.length && moved.length === 0, moved.slice(0, 6).join(' | '));
    check(`Voice & sounds: while a sample is prepared the sample button reads 'Preparing the sample…' (then 'Stop the sample', then 'Play a sample'), and one unseen status node, there from the start, says 'Preparing the sample…' until it plays (${releases} releases)`,
      releases >= 6 * jobs.length && said.length === 0, said.slice(0, 6).join(' | '));
    check(`Voice & sounds (360x640 100% and 200%): a sample that couldn't start says so under the voices and in the status, and a slider let go of after it (failing again, or working) moves nothing`,
      failChecks === 2 && failing.length === 0, failing.join(' | '));
  }

  // ── Round 17 (r17-06, the notes' AK). Voice & sounds, in Android's fonts:
  //  - AK1: a screen reader is told which voice Automatic uses, in the one status node, once the sample
  //    is over (never while it is prepared or plays, so TalkBack does not talk over the voice): after
  //    Automatic is picked, or tries the device for the first time; not after a slider's replay; gone
  //    when another voice is picked. Automatic's row is described by the line under the voices.
  //  - AK2: the room the line under the voices keeps is the tallest of what it can say on this phone
  //    (from NeuralVoice.info(): with 8000MB, the untried sentence and Ruth, Jenny and the phone voice;
  //    with 2000MB, the low-memory sentence and the phone voice; with Ruth's model missing, no Ruth; with
  //    the memory unknown, everything), at 320x640, 360x640 and 412x915 at 200% and 360x640 at 100%.
  //  - AK3: the playing voice's round Stop never touches the letters of the voice's description: at
  //    320x640, 320x568 and 360x640, 85%, 90% and 100% text, every row with its sample held, at 3x
  //    pixels, the dot's ink (a shot with the description's letters transparent) shares no pixel and no
  //    pixel's side or corner with the letters' ink (a shot with the dot hidden); the dot at most 26px,
  //    its Stop 44px square, centred on the name's first line as before.
  {
    const C = require('../layout/capture.cjs');
    const AF = require('./android-fonts.cjs');
    const UNTRIED = 'Automatic picks a voice the first time it speaks.';
    const LOW = "This device doesn't have enough memory for the natural voices, so Automatic uses the phone voice.";
    const uses = v => `On this device Automatic uses ${v}.`;
    const scene = async (v, settings, info, dpr = 1) => {
      const b = dpr === 1 ? browser : { newContext: o => browser.newContext({ ...o, deviceScaleFactor: dpr }) };
      const c = await C.openScene(b, { id: 'v', ...v }, { seed: { storage: { 'ac-settings': { ...C.PHONE, sounds: {}, ...settings } } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c);
      await s.load();
      await c.page.evaluate(() => document.fonts.ready);
      // (What NeuralVoice.info() says from now on: Voice & sounds asks as it opens.)
      if (info) await c.page.evaluate(i => { window.__phone.config.info = i; }, info);
      return { c, s, page: c.page };
    };
    const openFrom = async ({ s, page }, way) => {
      if (way === 'Settings') {
        await s.tap(page.getByRole('button', { name: 'Settings', exact: true }));
        await page.locator('#open-voice').waitFor();
        await page.locator('#open-voice').evaluate(e => e.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(200);
        await s.tap(page.locator('#open-voice'));
      } else {
        await s.tab('Meditate');
        await s.tap(page.locator('.voice-card'));
      }
      await page.locator('.voice-panel').waitFor();
      await page.waitForTimeout(700);
    };

    // AK1.
    const said = [];
    let runs = 0;
    for (const text of [1, 2]) for (const way of ['Meditate', 'Settings']) {
      const where = `360x640 ${text * 100}% from ${way}`;
      // From the Meditate card Ruth is chosen (the device tried); from Settings, Automatic, not yet tried.
      const sc = await scene({ w: 360, h: 640, text }, way === 'Settings' ? { voiceChoice: 'auto', voiceBench: null } : {});
      const { page, s, c } = sc;
      try {
        await openFrom(sc, way);
        await s.phone(() => { window.__phone.config.playLineMs = 1500; window.__phone.config.prepareLineMs = 400; });
        // Every write to the status: its text, and whether a sample was under way then.
        await page.evaluate(() => {
          const st = document.querySelector('.voice-panel [role="status"]');
          window.__st = { node: st, log: [] };
          new MutationObserver(() => window.__st.log.push({ text: st.textContent, busy: !!document.querySelector('.voice-panel .voice-listen') }))
            .observe(st, { childList: true, characterData: true, subtree: true });
        });
        const log = () => page.evaluate(() => window.__st.log.splice(0));
        const state = () => page.evaluate(() => {
          const p = document.querySelector('.voice-panel');
          const auto = [...p.querySelectorAll('.voice-row')].find(r => r.querySelector('.voice-name').textContent === 'Automatic').querySelector('.voice-pick');
          const id = auto.getAttribute('aria-describedby'), line = id && document.getElementById(id);
          return { status: window.__st.node.textContent, same: p.querySelector('[role="status"]') === window.__st.node, busy: !!p.querySelector('.voice-listen'),
            described: id, line: line ? line.textContent : null, others: [...p.querySelectorAll('.voice-pick[aria-describedby]')].length };
        });
        const settle = async () => {
          for (let i = 0; i < 20 && !(await state()).busy; i++) await page.waitForTimeout(50);
          for (let i = 0; i < 100 && (await state()).busy; i++) await page.waitForTimeout(100);
          await page.waitForTimeout(300);
        };
        const pick = async name => {
          await page.locator('.voice-panel .voice-row').filter({ has: page.locator('.voice-name', { hasText: new RegExp(`^${name}$`) }) }).locator('.voice-pick')
            .evaluate(e => { e.scrollIntoView({ block: 'center' }); e.click(); });
        };
        const release = async id => {
          const input = page.locator(`#${id}`);
          await input.evaluate(e => e.scrollIntoView({ block: 'center' }));
          await input.fill(await input.evaluate(e => String(Math.min(Number(e.max), Number(e.value) + Number(e.step)))));
          await input.dispatchEvent('pointerup');
        };
        // (Writes while a sample is under way may only be 'Preparing the sample…' or nothing.)
        const overVoice = l => l.filter(x => x.busy && x.text !== '' && x.text !== 'Preparing the sample…');
        let l, m;
        if (way === 'Settings') {
          // The first sample with Automatic tries the device: said once it is over.
          await release('voice-softness');
          await settle();
          l = await log(); m = await state();
          if (overVoice(l).length || m.status !== uses('Ruth') || m.line !== uses('Ruth')) said.push(`${where}, Softness let go of (the first try): ${JSON.stringify({ l, m })}`);
        } else {
          await pick('Automatic');
          await settle();
          l = await log(); m = await state();
          if (overVoice(l).length || m.status !== uses('Ruth') || m.line !== uses('Ruth')) said.push(`${where}, Automatic picked: ${JSON.stringify({ l, m })}`);
        }
        if (!m.described || m.line !== m.status || m.others !== 1) said.push(`${where}: Automatic's row is described by ${m.described} ('${m.line}'), ${m.others} rows described`);
        // A slider's replay says nothing new, and takes what was said away.
        await release('voice-speed');
        await settle();
        l = await log(); m = await state();
        if (overVoice(l).length || m.status !== '' || l.some(x => x.text === uses('Ruth'))) said.push(`${where}, Speaking speed let go of: ${JSON.stringify({ l, m })}`);
        // Automatic picked again and its sample stopped: said once it stops.
        await pick('Automatic');
        await page.waitForTimeout(700);
        const playing = await state();
        await page.locator('.voice-panel .voice-listen').evaluate(e => e.click());
        await page.waitForTimeout(300);
        l = await log(); m = await state();
        if (!playing.busy || overVoice(l).length || m.status !== uses('Ruth')) said.push(`${where}, Automatic picked, then its Stop: ${JSON.stringify({ playing, l, m })}`);
        // Another voice picked: gone.
        await pick('Ruth');
        await settle();
        l = await log(); m = await state();
        if (m.status !== '' || l.some(x => x.text === uses('Ruth')) || m.described !== null) said.push(`${where}, Ruth picked: ${JSON.stringify({ l, m })}`);
        if (!m.same) said.push(`${where}: the status node was replaced`);
        if (c.errors.length) said.push(`${where}: page errors ${c.errors.join('; ')}`);
        runs++;
      } catch (e) {
        said.push(`${where}: ${e.message.split('\n')[0]}`);
      }
      await c.context.close();
    }
    check(`Voice & sounds (r17-06): which voice Automatic uses is said in the one status node once the sample is over, never over it ('Preparing the sample…' or nothing while it plays): after Automatic is picked, after its first try of the device (from Settings), and when its sample is stopped; not after a slider's replay, and gone when Ruth is picked; Automatic's row is described by the line under the voices (360x640 100% and 200%, from the Meditate card and Settings)`,
      runs === 4 && said.length === 0, said.slice(0, 6).join(' | '));

    // AK2.
    const room = [];
    let rooms = 0;
    const CASES = [
      [{}, [UNTRIED, uses('Ruth'), uses('Jenny'), uses('Phone voice')], '8000MB, every model'],
      [{ ramMb: 2000 }, [UNTRIED, LOW, uses('Phone voice')], '2000MB'],
      [{ supertonic: false }, [UNTRIED, uses('Jenny'), uses('Phone voice')], "8000MB, no Ruth's model"],
      [{ ramMb: null }, [UNTRIED, LOW, uses('Ruth'), uses('Jenny'), uses('Phone voice')], 'memory unknown'],
    ];
    for (const [w, h, text] of [[320, 640, 2], [360, 640, 2], [412, 915, 2], [360, 640, 1]]) for (const [info, can, what] of CASES) {
      const where = `${w}x${h} ${text * 100}%, ${what}`;
      const sc = await scene({ w, h, text }, { voiceChoice: 'auto', voiceBench: null }, info);
      const { page, c } = sc;
      try {
        await openFrom(sc, 'Meditate');
        const m = await page.evaluate(() => {
          const p = document.querySelector('.voice-panel .steady-words');
          const spans = [...p.querySelectorAll('.steady-words-room')];
          // Each sentence's own height, in its place (laid from the top, not stretched to the room).
          const heights = spans.map(x => { x.style.alignSelf = 'start'; const hh = x.getBoundingClientRect().height; x.style.alignSelf = ''; return hh; });
          return { room: p.getBoundingClientRect().height, texts: spans.map(x => x.textContent), heights, now: p.querySelector('.steady-words-now').textContent };
        });
        rooms++;
        const tallest = Math.max(...m.heights);
        const sameSet = m.texts.length === can.length && can.every(t => m.texts.includes(t));
        if (!sameSet || Math.abs(m.room - tallest) > 0.5 || m.now !== UNTRIED) room.push(`${where}: room ${m.room.toFixed(1)} for ${JSON.stringify(m.texts.map((t, i) => [t, Math.round(m.heights[i])]))}`);
      } catch (e) {
        room.push(`${where}: ${e.message.split('\n')[0]}`);
      }
      await c.context.close();
    }
    check(`Voice & sounds (r17-06): before Automatic has tried the device, the line under the voices keeps the room of the tallest of what it can say on this phone, no more: with 8000MB the untried sentence and Ruth, Jenny and the phone voice; with 2000MB the low-memory sentence and the phone voice; without Ruth's model no Ruth; everything where the memory is not known (320x640, 360x640 and 412x915 at 200%, 360x640 at 100%)`,
      rooms === 16 && room.length === 0, room.slice(0, 6).join(' | '));

    // AK3.
    const touching = [];
    let rows = 0;
    for (const [w, h, text] of [[320, 640, 0.85], [320, 640, 0.9], [320, 640, 1], [320, 568, 0.85], [320, 568, 0.9], [360, 640, 0.85], [360, 640, 0.9], [360, 640, 1]]) {
      const where = `${w}x${h} ${Math.round(text * 100)}%`;
      const DPR = 3;
      const sc = await scene({ w, h, text }, {}, null, DPR);
      const { page, s, c } = sc;
      try {
        await openFrom(sc, 'Meditate');
        for (const name of ['NeuralVoice.prepare', 'NeuralVoice.play', 'TextToSpeech.speak', 'NeuralVoice.benchmark']) await s.hold(name);
        const n = await page.locator('.voice-panel .voice-row').count();
        for (let k = 0; k < n; k++) {
          const row = page.locator('.voice-panel .voice-row').nth(k);
          await row.evaluate(e => e.scrollIntoView({ block: 'center' }));
          await row.locator('.voice-pick').evaluate(e => e.click());
          await page.waitForTimeout(200);
          const g = await row.evaluate(r => {
            const d = r.querySelector('.voice-listen-dot'), b = r.querySelector('.voice-listen');
            if (!d) return null;
            const rr = r.getBoundingClientRect(), dd = d.getBoundingClientRect(), bb = b.getBoundingClientRect();
            // (Placed as before round 17: in the row's padding box, inside its border, its middle at the
            // middle of the name's first line, 10px + 0.6em of its own size down.)
            const fs = parseFloat(getComputedStyle(b).fontSize), cs = getComputedStyle(r);
            const top = rr.top + parseFloat(cs.borderTopWidth), right = rr.right - parseFloat(cs.borderRightWidth);
            return { name: r.querySelector('.voice-name').textContent, clip: { x: rr.left, y: rr.top, width: rr.width, height: rr.height },
              dot: dd.width, round: Math.abs(dd.width - dd.height) < 0.1, stop: [bb.width, bb.height], right: Math.round((right - bb.right) * 100) / 100,
              centred: Math.abs((bb.top + bb.bottom) / 2 - (dd.top + dd.bottom) / 2) < 0.6, at: Math.round((bb.top - top - (10 + 0.6 * fs - 22)) * 100) / 100 };
          });
          if (!g) { touching.push(`${where}, row ${k}: no Stop while its sample is held`); continue; }
          const shot = async (dot, letters) => {
            await row.evaluate((r, [dot, letters]) => { r.querySelector('.voice-listen-dot').style.visibility = dot ? '' : 'hidden'; r.querySelector('.voice-detail').style.color = letters ? '' : 'transparent'; }, [dot, letters]);
            return (await page.screenshot({ clip: g.clip })).toString('base64');
          };
          const [dotOnly, lettersOnly, neither] = [await shot(true, false), await shot(false, true), await shot(false, false)];
          await row.evaluate(r => { r.querySelector('.voice-listen-dot').style.visibility = ''; r.querySelector('.voice-detail').style.color = ''; });
          const touch = await page.evaluate(async ([a, b, z]) => {
            const read = async b64 => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const x = cv.getContext('2d'); x.drawImage(img, 0, 0); return { d: x.getImageData(0, 0, img.width, img.height).data, W: img.width, H: img.height }; };
            const A = await read(a), B = await read(b), Z = await read(z), { W, H } = Z;
            const ink = (P, i) => Math.abs(P.d[i] - Z.d[i]) + Math.abs(P.d[i + 1] - Z.d[i + 1]) + Math.abs(P.d[i + 2] - Z.d[i + 2]) > 40;
            const letters = new Uint8Array(W * H);
            for (let p = 0; p < W * H; p++) if (ink(B, p * 4)) letters[p] = 1;
            let n = 0;
            for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
              if (!ink(A, (y * W + x) * 4)) continue;
              for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < H && xx >= 0 && xx < W && letters[yy * W + xx]) n++; }
            }
            return n;
          }, [dotOnly, lettersOnly, neither]);
          rows++;
          if (touch || g.dot > 26.01 || !g.round || Math.abs(g.stop[0] - 44) > 0.1 || Math.abs(g.stop[1] - 44) > 0.1 || Math.abs(g.right) > 0.6 || !g.centred || Math.abs(g.at) > 0.6) {
            touching.push(`${where}, ${g.name}: ${touch} pixels touching, ${JSON.stringify({ ...g, clip: undefined })}`);
          }
        }
      } catch (e) {
        touching.push(`${where}: ${e.message.split('\n')[0]}`);
      }
      await c.context.close();
    }
    check(`Voice & sounds (r17-06): the playing voice's round Stop never touches its description's letters (every voice's sample held, 320x640, 320x568 and 360x640 at 85%, 90% and 100%, Android's fonts, at 3x pixels: no pixel of the dot on or beside one of the letters'); the dot at most 26px, its Stop 44px square at the row's right end, centred on the name's first line (${rows} rows)`,
      rows >= 100 && touching.length === 0, touching.slice(0, 6).join(' | '));
  }

  check('no page errors', errors.length === 0, errors.join('; '));
  console.log(results.join('\n'));
  await browser.close();
})().catch(e => { console.log(results.join('\n')); console.error('SCRIPT FAILED:', e.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
