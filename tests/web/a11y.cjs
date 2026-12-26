const { chromium } = require('playwright');
// Screen readers and the screens over the tabs (lib/layers.ts), measured the way TalkBack meets them
// in a WebView: Chrome's accessibility tree (CDP Accessibility.getFullAXTree) and document.activeElement.
// - every screen that covers the tabs (SOS from each tab and from inside an exercise, an exercise,
//   the player, Settings, the history, Voice & sounds, Welcome) is a dialog, aria-modal, named; while
//   it shows, nothing of the tab, the tab bar or a screen under it is in the tree, the SOS pill is
//   (where it shows), and focus is inside the screen on top: on its title as it opens (SOS: the
//   step's heading), and after every step change (SOS's steps, Begin and Stop, 'Notice it', Back
//   going on a first step, the last step's button, 'Play again');
// - closing it puts focus back on what opened it (the SOS pill, the exercise's card, the meditation's
//   play button, Voice & sounds' card, the player's 'Voice & sounds', Settings' and the history's
//   buttons), or on the tab's first words where that is gone (Welcome's 'Get started');
// - a script's (a screen reader's) click on a tab button under SOS does nothing;
// - nothing a sighted person sees changes: the tab's and the screen's scroll stay as they were, and
//   focus moved after a finger's tap shows no ring.
// Screenshots go to the folder given as the first argument, or to the system's temp folder.
const OUT = process.argv[2] || require('os').tmpdir();
const C = require('../layout/capture.cjs');
const AF = require('./android-fonts.cjs');
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);

const MEDITATIONS = [{ id: '1790000000001', title: 'Evening unwind', prompt: 'Stress about work', minutes: 5, createdAt: new Date(Date.UTC(2026, 10, 1)).toISOString(), segments: [{ text: 'Let yourself settle.', pause: 1 }, { text: 'Breathe out slowly.', pause: 1 }] }];
const day = 86400000;
const CHECKINS = [1, 2].map(i => { const at = new Date(Date.now() - i * day); return { id: String(at.getTime()), at: at.toISOString(), level: 5, feeling: 'Caught in anxious thoughts', focus: ['defusion'] }; });

// Where each node of the page is: the tab ('screen'), the tab bar ('nav'), the n-th screen over the
// tabs ('layer n'), or none of them (the SOS pill); from the DOM as CDP has it.
async function regions(cdp) {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const map = new Map();
  let n = 0, layers = 0;
  const cls = node => { const a = node.attributes || []; const i = a.indexOf('class'); return i >= 0 ? ` ${a[i + 1]} ` : ''; };
  const walk = (node, region, inApp) => {
    let r = region;
    if (node.nodeType === 1 && inApp) {
      const c = cls(node);
      if (c.includes(' screen ')) r = 'screen';
      else if (c.includes(' nav ')) r = 'nav';
      else if (c.includes(' exercise-overlay ')) r = `layer ${n++}`;
    }
    map.set(node.backendNodeId, r);
    const app = node.nodeType === 1 && cls(node).includes(' app ');
    for (const ch of node.children || []) walk(ch, r, app);
    layers = n;
  };
  walk(root, null, false);
  return { map, layers };
}

// What a screen reader is given now: the nodes of the tree (not ignored) that belong to the tab, the
// tab bar or a screen under the one on top; whether the SOS pill is in it; and where focus is.
async function readerView(page, cdp) {
  const { map, layers } = await regions(cdp);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const below = [];
  let pill = false;
  for (const node of nodes) {
    if (node.ignored || !node.backendDOMNodeId) continue;
    const r = map.get(node.backendDOMNodeId);
    const name = node.name?.value ?? '';
    if (node.role?.value === 'button' && /^SOS: I need help/.test(name)) pill = true;
    if (!r || r === `layer ${layers - 1}`) continue;
    if (['StaticText', 'InlineTextBox'].includes(node.role?.value) && !name.trim()) continue;
    below.push(`${r}: ${node.role?.value} "${name.slice(0, 30)}"`);
  }
  const at = await page.evaluate(() => {
    const app = document.querySelector('.app');
    const layers = [...app.children].filter(e => e.matches('.exercise-overlay'));
    const top = layers[layers.length - 1] || null;
    const a = document.activeElement;
    const box = top?.getBoundingClientRect();
    return {
      layers: layers.length,
      dialog: !!top && top.getAttribute('role') === 'dialog' && top.getAttribute('aria-modal') === 'true' && !!document.getElementById(top.getAttribute('aria-labelledby') || '-')?.textContent.trim(),
      // The SOS pill is read as part of the screen on top (aria-owns).
      inTop: !!top && (top.contains(a) || (!!a.id && (top.getAttribute('aria-owns') || '').split(' ').includes(a.id))),
      focus: a === document.body ? 'BODY' : `${a.tagName.toLowerCase()} "${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40)}"`,
      ring: a !== document.body && a.matches(':focus-visible') && getComputedStyle(a).outlineStyle !== 'none',
      full: !!box && box.width >= innerWidth - 1,
    };
  });
  return { ...at, below, pill };
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const SIZES = [[360, 640, 1], [360, 640, 2], [412, 915, 0.85]];
  const wrong = { modal: [], steps: [], back: [], click: [], still: [] };
  let views = 0, stepsSeen = 0, backs = 0;

  for (const [w, h, text] of SIZES) {
    const size = `${w}x${h} ${Math.round(text * 100)}%`;
    const c = await C.openScene(browser, { id: 'a', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: '416 555 0199' }, 'ac-meditations': MEDITATIONS, 'ac-checkins': CHECKINS } } });
    await c.page.addInitScript(AF.init, AF.css);
    const s = C.sceneApi(c), page = c.page;
    const cdp = await c.context.newCDPSession(page);
    const pause = ms => page.waitForTimeout(ms);
    // A layer as it shows now: modal for the reader, focus in it, on `want` where given.
    const expect = async (where, want, { pill = true } = {}) => {
      const v = await readerView(page, cdp);
      views++;
      if (!v.dialog || !v.full) wrong.modal.push(`${size} ${where}: the screen on top is not a named modal dialog over the whole screen`);
      if (v.below.length) wrong.modal.push(`${size} ${where}: under it, in the tree: ${v.below.slice(0, 4).join('; ')} (${v.below.length})`);
      if (pill && !v.pill) wrong.modal.push(`${size} ${where}: the SOS pill is not in the tree`);
      if (!v.inTop || (want && !want.test(v.focus))) wrong.steps.push(`${size} ${where}: focus on ${v.focus}${want ? `, not ${want}` : ''}`);
      if (v.ring) wrong.still.push(`${size} ${where}: a focus ring after a tap, on ${v.focus}`);
      return v;
    };
    const focusIs = async (where, want) => {
      const f = await page.evaluate(() => { const a = document.activeElement; return a === document.body ? 'BODY' : `${a.tagName.toLowerCase()} "${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40)}"`; });
      backs++;
      if (!want.test(f)) wrong.back.push(`${size} ${where}: focus on ${f}, not ${want}`);
    };
    const tap = async loc => { await loc.click(); await pause(700); };
    const tabScroll = () => page.evaluate(() => document.querySelector('.screen').scrollTop);
    const pillTap = () => tap(page.locator('.sos-fab'));
    try {
      await s.load();
      await page.evaluate(() => document.fonts.ready);
      await pause(300);

      // SOS from every tab, through its steps, and closed (Close SOS and Done) back onto the pill.
      for (const [name, scroll] of [['Home', 200], ['Check-In', 0], ['Meditate', 300], ['Toolbox', 400]]) {
        await tap(page.getByRole('button', { name, exact: true }));
        await page.evaluate(y => { document.querySelector('.screen').scrollTop = y; }, scroll);
        await pause(100);
        const before = await tabScroll();
        await pillTap();
        await expect(`SOS over ${name}`, /This feeling will pass/, { pill: false });
        // A screen reader's (a script's) click on a tab button under SOS does nothing.
        await page.evaluate(() => [...document.querySelectorAll('.nav-tab')].find(b => !b.classList.contains('active')).click());
        await pause(300);
        if (await page.locator('.nav-tab.active .nav-label').textContent() !== name) wrong.click.push(`${size}: a script's click on a tab under SOS over ${name} changed the tab`);
        if (name === 'Home') {
          await tap(page.getByRole('button', { name: 'Skip breathing' }));
          await expect('SOS grounding (after Skip breathing)', /Look around/, { pill: false });
          for (let i = 0; i < 5; i++) await tap(page.getByRole('button', { name: 'Next', exact: true }));
          await expect('SOS Make room for it (after the last Next)', /Make room for it/, { pill: false });
          await tap(page.getByRole('button', { name: 'Continue', exact: true }));
          await expect('SOS How are you now? (after Continue)', /How are you now/, { pill: false });
          await tap(page.getByRole('button', { name: /A little calmer/ }));
          await expect('SOS You rode the wave (after A little calmer)', /You rode the wave/, { pill: false });
          stepsSeen += 4;
          await tap(page.getByRole('button', { name: 'Done', exact: true }));
        } else if (name === 'Check-In') {
          await tap(page.getByRole('button', { name: 'Get help', exact: true }));
          await expect("SOS Get help (after 'Get help', which goes)", /You don't have to do this alone/, { pill: false });
          await tap(page.getByRole('button', { name: 'Breathe again' }));
          await expect('SOS breathing again (after Breathe again)', /This feeling will pass/, { pill: false });
          stepsSeen += 2;
          await tap(page.getByRole('button', { name: 'Close SOS' }));
        } else {
          await tap(page.getByRole('button', { name: 'Close SOS' }));
        }
        await pause(500);
        await focusIs(`SOS over ${name} closed`, /SOS: I need help/);
        if (Math.abs(await tabScroll() - before) > 1) wrong.still.push(`${size}: ${name}'s scroll moved with SOS opening and closing`);
      }

      // An exercise (Toolbox): its title as it opens; Thought Labeling's 'Notice it', its Finish
      // (the end screen), Finish (back to the card); SOS over it; Box Breathing's Begin and Stop;
      // the Brief Body Scan's 'Begin body scan', Back going on its first step, Complete.
      await tap(page.getByRole('button', { name: 'Toolbox', exact: true }));
      const openCard = async title => {
        const card = page.locator('.exercise-card', { hasText: title }).first();
        await card.evaluate(e => e.scrollIntoView({ block: 'center' }));
        await pause(150);
        const y = await tabScroll();
        await tap(card);
        return y;
      };
      let y = await openCard('Thought Labeling');
      await expect('Thought Labeling opened', /Thought Labeling/);
      await page.locator('#thought').fill('I will fail');
      await page.locator('.exercise-title').click(); // the keyboard put away: focus off the field
      await tap(page.getByRole('button', { name: 'Notice it' }));
      await expect("Thought Labeling after 'Notice it'", /Step 1|having the thought/);
      // SOS over the exercise: the exercise is under it, out of the tree; closed, focus on the pill.
      await pillTap();
      await expect('SOS over an exercise', /This feeling will pass/, { pill: false });
      await tap(page.getByRole('button', { name: 'Close SOS' }));
      await pause(500);
      await focusIs('SOS over an exercise closed', /SOS: I need help/);
      await expect('the exercise again after SOS', null);
      await tap(page.getByRole('button', { name: /^Finish \(/ }));
      await expect('Thought Labeling end screen', /Nicely done/);
      await tap(page.getByRole('button', { name: 'Finish', exact: true }));
      await pause(400);
      await focusIs('Thought Labeling finished', /Thought Labeling/);
      if (Math.abs(await tabScroll() - y) > 1) wrong.still.push(`${size}: the Toolbox's scroll moved with an exercise opening and closing`);
      stepsSeen += 2;

      y = await openCard('Box Breathing');
      await expect('Box Breathing opened', /Box Breathing/);
      await tap(page.getByRole('button', { name: 'Begin', exact: true }));
      await expect('Box Breathing after Begin', /Pause/);
      await tap(page.getByRole('button', { name: 'Stop', exact: true }));
      await expect('Box Breathing after Stop', /Begin/);
      stepsSeen += 2;
      await tap(page.getByRole('button', { name: 'Close exercise' }));
      await focusIs('Box Breathing closed', /Box Breathing/);

      await openCard('Brief Body Scan');
      await expect('Body Scan opened', /Body Scan/);
      await tap(page.getByRole('button', { name: 'Begin body scan' }));
      await expect("Body Scan after 'Begin body scan'", /Feet/);
      await page.getByRole('button', { name: 'Continue' }).click();
      await pause(700);
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await pause(700);
      await expect('Body Scan back on its first step (Back goes)', /Feet/);
      for (let i = 0; i < 7; i++) { await page.locator('.step-action .btn-primary').click(); await pause(600); }
      await expect('Body Scan end screen (after Complete)', /Well done/);
      stepsSeen += 3;
      await tap(page.getByRole('button', { name: 'Finish', exact: true }));
      await focusIs('Body Scan finished', /Body Scan/);

      // The player (Meditate): its title; Voice & sounds over it, and back; its end screen as the
      // meditation ends, and 'Play again'; closed, the play button.
      await tap(page.getByRole('button', { name: 'Meditate', exact: true }));
      await s.phone(() => { window.__phone.config.lineMs = 1e8; });
      const play = page.locator('.saved-med .saved-med-main', { hasText: 'Evening unwind' });
      await play.evaluate(e => e.scrollIntoView({ block: 'center' }));
      await pause(150);
      y = await tabScroll();
      await tap(play);
      await expect('the player opened', /Evening unwind/);
      await tap(page.locator('.player-voice-btn'));
      await expect('Voice & sounds over the player', /Voice & sounds/);
      await tap(page.getByRole('button', { name: 'Back to the meditation' }));
      await focusIs('Voice & sounds closed over the player', /Voice & sounds/);
      await expect('the player again', /Voice & sounds/);
      await s.phone(() => { window.__phone.config.lineMs = 50; });
      await page.getByRole('button', { name: 'Next line' }).click();
      await page.getByText('Welcome back.').waitFor();
      await pause(400);
      await expect('the player at its end (what had focus gone)', /Welcome back/);
      await s.phone(() => { window.__phone.config.lineMs = 1e8; });
      await tap(page.getByRole('button', { name: 'Play again' }));
      await expect("the player after 'Play again'", /Evening unwind/);
      stepsSeen += 2;
      await tap(page.getByRole('button', { name: 'Close meditation' }));
      await focusIs('the player closed', /Evening unwind/);
      if (Math.abs(await tabScroll() - y) > 1) wrong.still.push(`${size}: Meditate's scroll moved with the player opening and closing`);
      // Voice & sounds from its card.
      await tap(page.locator('.voice-card'));
      await expect('Voice & sounds from Meditate', /Voice & sounds/);
      await page.evaluate(() => [...document.querySelectorAll('.nav-tab')][0].click());
      await pause(300);
      if (await page.locator('.nav-tab.active .nav-label').textContent() !== 'Meditate') wrong.click.push(`${size}: a script's click on Home's tab under Voice & sounds changed the tab`);
      await tap(page.getByRole('button', { name: 'Go back' }));
      await focusIs('Voice & sounds closed to Meditate', /Voice & sounds/);

      // Settings and the history (Home), and Voice & sounds from Settings.
      await tap(page.getByRole('button', { name: 'Home', exact: true }));
      await tap(page.getByRole('button', { name: 'Settings', exact: true }));
      await expect('Settings opened', /Settings/);
      await page.locator('#open-voice').evaluate(e => e.scrollIntoView({ block: 'center' }));
      await tap(page.locator('#open-voice'));
      await expect('Voice & sounds from Settings', /Voice & sounds/);
      await tap(page.getByRole('button', { name: 'Go back' }));
      await expect('Settings back from Voice & sounds', /Open Voice/);
      await tap(page.getByRole('button', { name: 'Go back' }));
      await focusIs('Settings closed', /Settings/);
      const hist = page.getByRole('button', { name: 'View check-in history' });
      await hist.evaluate(e => e.scrollIntoView({ block: 'center' }));
      await pause(150);
      await tap(hist);
      await expect('the history opened', /Check-in history/);
      await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
      await pause(400);
      await focusIs("the history closed (the phone's Back)", /View check-in history/);
    } catch (e) {
      wrong.steps.push(`${size}: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of c.errors) errors.push(e);
    await c.context.close();
  }

  // Round 16 (r16-02): focus going back as a screen closes, with a finger and the phone's Back (no
  // scroll, no ring) and with a keyboard (the opener brought into view, its ring shown): after typing
  // in a field (Enter, the soft keyboard's keyCode 229), after Voice & sounds opened from Settings
  // once, twice or three times and gone back from each way, round after round in one load, after SOS
  // took Voice & sounds' place, from the daily-habit prompt as from the Settings button, and after
  // SOS over an exercise (and Voice & sounds over the player) closed each way and the screen closed
  // each way. The taps are a finger's (CDP touches), and the keyboard is up while a field has focus
  // (the web view shortened).
  const r16 = { typed: [], nested: [], under: [], keys: [] };
  const r16n = { typed: 0, nested: 0, under: 0, keys: 0 };
  // (The four sizes at once, each in its own window.)
  await Promise.all([[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 0.85]].map(async ([w, h, text]) => {
    const size = `${w}x${h} ${Math.round(text * 100)}%`;
    const c = await C.openScene(browser, { id: 'r', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: '416 555 0199' }, 'ac-meditations': MEDITATIONS, 'ac-checkins': CHECKINS } } });
    await c.page.addInitScript(AF.init, AF.css);
    const s = C.sceneApi(c), page = c.page;
    const cdp = await c.context.newCDPSession(page);
    const pause = ms => page.waitForTimeout(ms);
    // A finger's tap on what `loc` finds: its middle, or above the tab bar where that covers it.
    const touch = async (loc, wait = 650) => {
      const b = await loc.boundingBox();
      if (!b) throw new Error(`nothing to tap: ${loc}`);
      const bar = await loc.evaluate(e => (e.closest('.screen') ? document.querySelector('.app > .nav').getBoundingClientRect().top : innerHeight));
      const p = { x: b.x + b.width / 2, y: Math.min(b.y + b.height / 2, bar - 10), radiusX: 12, radiusY: 12, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await pause(60);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await pause(wait);
    };
    const phoneBack = async () => { await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false })); await pause(650); };
    const now = () => page.evaluate(() => {
      const a = document.activeElement, cs = a && a !== document.body ? getComputedStyle(a) : null, nav = document.querySelector('.app > .nav').getBoundingClientRect().top;
      const r = a.getBoundingClientRect();
      return {
        focus: a === document.body ? 'BODY' : `${a.tagName.toLowerCase()} "${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40)}"`,
        ring: !!cs && a.matches(':focus-visible') && cs.outlineStyle !== 'none',
        scroll: Math.round(document.querySelector('.screen').scrollTop), layers: document.querySelectorAll('.app > .exercise-overlay').length,
        inView: r.top >= -1 && r.bottom <= nav + 1,
      };
    });
    // Where it should be after a close: focus on `want`, the tab's scroll as it was, no ring.
    const closedOn = async (list, where, want, scroll) => {
      const m = await now();
      if (m.layers || !want.test(m.focus)) list.push(`${size} ${where}: focus on ${m.focus}${m.layers ? `, ${m.layers} screens still open` : ''}, not ${want}`);
      if (Math.abs(m.scroll - scroll) > 1) list.push(`${size} ${where}: the tab's scroll ${scroll} -> ${m.scroll}`);
      if (m.ring) list.push(`${size} ${where}: a focus ring on ${m.focus}`);
    };
    const focusOn = async (list, where, want) => {
      const m = await now();
      if (!want.test(m.focus)) list.push(`${size} ${where}: focus on ${m.focus}, not ${want}`);
      if (m.ring) list.push(`${size} ${where}: a focus ring on ${m.focus}`);
    };
    // The tab scrolled so that `loc` is `frac` of the way down the screen; the scroll, as it is then.
    const place = async (loc, frac) => {
      await loc.evaluate((e, f) => { const sc = document.querySelector('.screen'), r = e.getBoundingClientRect(); sc.scrollTop += r.top + Math.min(r.height / 2, 30) - innerHeight * f; }, frac);
      await pause(250);
      return page.evaluate(() => Math.round(document.querySelector('.screen').scrollTop));
    };
    const key = async (code, k) => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code: k === 'Enter' ? 'Enter' : '', windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
      if (k === 'Enter') await cdp.send('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k === 'Enter' ? 'Enter' : '', windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    };
    // Typing in a field with the soft keyboard up: each character a keyCode 229 keydown and its text,
    // then (`enter`) the keyboard's Done, an Enter keydown; the keyboard then put away.
    const type = async (field, chars, enter) => {
      await field.evaluate(e => e.scrollIntoView({ block: 'center' }));
      await pause(200);
      await touch(field, 300);
      if (!await field.evaluate(e => e === document.activeElement)) throw new Error(`the field ${field} did not take focus`);
      await page.setViewportSize({ width: w, height: Math.round(h * 0.55) });
      await pause(300);
      for (const ch of chars) {
        await key(229, 'Unidentified');
        await cdp.send('Input.insertText', { text: ch });
        await pause(30);
      }
      if (enter) await key(13, 'Enter');
      await pause(250);
      await page.setViewportSize({ width: w, height: h });
      await pause(350);
    };
    try {
      await s.load();
      await page.evaluate(() => document.fonts.ready);
      await s.phone(() => { window.__phone.config.lineMs = 1e8; });
      await pause(300);
      const card = title => page.locator('.toolbox-list .exercise-card').filter({ has: page.locator('.exercise-card-title', { hasText: title }) }).first();
      const tabTo = async name => { await touch(page.locator('.nav-tab', { hasText: name })); await page.evaluate(() => { document.querySelector('.screen').scrollTop = 0; }); await pause(200); };

      // Typing, then the phone's Back: Thought Labeling's field (its card 45% and 80% down the
      // Toolbox), and Settings' phone field (opened by the Settings button and by the daily-habit
      // prompt 45% and 80% down Home).
      for (const frac of [0.45, 0.8]) for (const enter of [true, false]) {
        const where = `Thought Labeling (its card ${frac * 100}% down), ${enter ? "typing then Enter (the keyboard's Done)" : 'typing (keyCode 229)'}, the phone's Back`;
        // (A fresh start each time: the exercise keeps what was written, Enter's 'Notice it' too.)
        await page.reload();
        await page.waitForSelector('.app');
        await page.evaluate(() => document.fonts.ready);
        await pause(300);
        await tabTo('Toolbox');
        const y = await place(card('Thought Labeling'), frac);
        await touch(card('Thought Labeling'));
        // (Without Enter the keyboard is still up: the phone's first Back puts it away, unseen by the app.)
        await type(page.locator('#thought'), 'I fail', enter);
        await phoneBack();
        await closedOn(r16.typed, where, /Thought Labeling/, y);
        r16n.typed++;
      }
      await s.phone(() => { window.__phone.config.lineMs = 1e8; });
      await tabTo('Home');
      const prompt = page.locator('.reminder-prompt');
      if (!await prompt.count()) r16.typed.push(`${size}: Home shows no daily-habit prompt`);
      for (const [opener, want, frac] of [[page.getByRole('button', { name: 'Settings', exact: true }), /^button "Settings"/, null], [prompt, /Make it a daily habit/, 0.45], [prompt, /Make it a daily habit/, 0.8]]) {
        for (const enter of [true, false]) {
          const where = `Settings (from ${frac === null ? 'its button' : `the daily-habit prompt ${frac * 100}% down`}), the phone field: ${enter ? 'typing then Enter' : 'typing (keyCode 229)'}, the phone's Back`;
          const y = frac === null ? await page.evaluate(() => { document.querySelector('.screen').scrollTop = 0; return 0; }) : await place(opener, frac);
          await touch(opener);
          await type(page.getByRole('textbox', { name: 'Phone number' }), ' ', enter);
          await phoneBack();
          await closedOn(r16.typed, where, want, y);
          r16n.typed++;
        }
      }

      // Settings, then Voice & sounds 1, 2 and 3 times (back from it by its 'Go back' and by the
      // phone's Back, in turn), then Settings closed by the phone's Back and by its own 'Go back': round
      // after round in this one load, from the Settings button and from the daily-habit prompt; and
      // with SOS taking Voice & sounds' place before.
      const voiceTrip = async (opener, want, y, visits, firstWay, closeBy, label) => {
        await touch(opener);
        for (let i = 0; i < visits; i++) {
          const open = page.locator('#open-voice');
          await open.evaluate(e => e.scrollIntoView({ block: 'center' }));
          await pause(200);
          await touch(open);
          const way = (i % 2 === 0) === (firstWay === 'button') ? 'button' : 'back';
          if (way === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Go back' }));
          await focusOn(r16.nested, `${label}: Settings back from Voice & sounds (visit ${i + 1}, ${way === 'back' ? "the phone's Back" : 'its Go back'})`, /Open Voice/);
        }
        if (closeBy === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Go back' }));
        await closedOn(r16.nested, `${label}: Settings closed by ${closeBy === 'back' ? "the phone's Back" : 'its Go back'}`, want, y);
        r16n.nested++;
      };
      for (const [opener, want, frac] of [[page.getByRole('button', { name: 'Settings', exact: true }), /^button "Settings"/, null], [prompt, /Make it a daily habit/, 0.6]]) {
        const from = frac === null ? 'the Settings button' : 'the daily-habit prompt';
        const at = async () => (frac === null ? page.evaluate(() => { document.querySelector('.screen').scrollTop = 0; return 0; }) : place(opener, frac));
        // (Each a round trip after the one before, in this one load.)
        for (const visits of frac === null ? [1, 2, 3] : [1, 2]) for (const closeBy of ['back', 'button']) {
          await voiceTrip(opener, want, await at(), visits, closeBy === 'back' ? 'button' : 'back', closeBy, `from ${from}, ${visits} visit${visits > 1 ? 's' : ''}`);
        }
        // SOS from its pill over Voice & sounds (Settings under it), closed: focus on the pill; then
        // Settings and Voice & sounds again, back, and closed.
        for (const sosBy of ['back', 'button']) {
          const y = await at();
          await touch(opener);
          await page.locator('#open-voice').evaluate(e => e.scrollIntoView({ block: 'center' }));
          await pause(200);
          await touch(page.locator('#open-voice'));
          await touch(page.locator('.sos-fab'));
          if (sosBy === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Close SOS' }));
          await closedOn(r16.nested, `from ${from}: SOS over Voice & sounds closed by ${sosBy === 'back' ? "the phone's Back" : 'Close SOS'}`, /SOS: I need help/, y);
          await voiceTrip(opener, want, await at(), 1, 'button', sosBy, `from ${from}, after SOS over Voice & sounds`);
        }
      }

      // SOS over an exercise, closed by the phone's Back and by Close SOS (focus on the pill), then the
      // exercise closed by the phone's Back, by its own button and by a script's click: the card.
      // Voice & sounds over the player in the same way, then the player: its play button. SOS from the
      // pill over the player closes the player: closed, the pill.
      await tabTo('Toolbox');
      for (const first of ['back', 'button']) for (const closeBy of ['back', 'button', 'click']) {
        const where = `Soften and Allow, SOS over it closed by ${first === 'back' ? "the phone's Back" : 'Close SOS'}, then the exercise closed by ${closeBy === 'back' ? "the phone's Back" : closeBy === 'button' ? 'its own button' : "a script's click"}`;
        const y = await place(card('Soften and Allow'), 0.6);
        await touch(card('Soften and Allow'));
        await touch(page.locator('.sos-fab'));
        if (first === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Close SOS' }));
        await focusOn(r16.under, `${where}: SOS closed`, /SOS: I need help/);
        if (closeBy === 'back') await phoneBack();
        else if (closeBy === 'button') await touch(page.getByRole('button', { name: 'Close exercise' }));
        else { await page.evaluate(() => document.querySelector('[aria-label="Close exercise"]').click()); await pause(650); }
        await closedOn(r16.under, where, /Soften and Allow/, y);
        r16n.under++;
      }
      await tabTo('Meditate');
      const play = page.locator('.saved-med .saved-med-main', { hasText: 'Evening unwind' });
      for (const first of ['back', 'button']) for (const closeBy of ['back', 'button', 'click']) {
        const where = `the player, Voice & sounds over it closed by ${first === 'back' ? "the phone's Back" : 'its own button'}, then the player closed by ${closeBy === 'back' ? "the phone's Back" : closeBy === 'button' ? 'its own button' : "a script's click"}`;
        const y = await place(play, 0.6);
        await touch(play);
        await touch(page.locator('.player-voice-btn'));
        if (first === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Back to the meditation' }));
        await focusOn(r16.under, `${where}: Voice & sounds closed`, /Voice & sounds/);
        if (closeBy === 'back') await phoneBack();
        else if (closeBy === 'button') await touch(page.getByRole('button', { name: 'Close meditation' }));
        else { await page.evaluate(() => document.querySelector('[aria-label="Close meditation"]').click()); await pause(650); }
        await closedOn(r16.under, where, /Evening unwind/, y);
        r16n.under++;
      }
      for (const first of ['back', 'button']) {
        const y = await place(play, 0.6);
        await touch(play);
        await touch(page.locator('.sos-fab'));
        if (first === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Close SOS' }));
        await closedOn(r16.under, `SOS over the player (which it closes), closed by ${first === 'back' ? "the phone's Back" : 'Close SOS'}`, /SOS: I need help/, y);
        r16n.under++;
      }

      // A keyboard: Tab to Thought Labeling's card, Enter; the Toolbox scrolled away meanwhile; Tab
      // to the exercise's close button, Enter: focus on the card, brought into view, its ring shown.
      await tabTo('Toolbox');
      await place(card('Thought Labeling'), 0.5);
      await card('Thought Labeling').evaluate(e => {
        const cards = [...document.querySelectorAll('.toolbox-list .exercise-card')];
        cards[cards.indexOf(e) - 1].focus({ preventScroll: true });
      });
      await page.keyboard.press('Tab');
      await pause(200);
      const onCard = await page.evaluate(() => (document.activeElement.textContent || '').includes('Thought Labeling'));
      await page.keyboard.press('Enter');
      await pause(700);
      await page.evaluate(() => { document.querySelector('.screen').scrollTop = 0; });
      let tabs = 0;
      while (tabs++ < 40 && await page.evaluate(() => document.activeElement.getAttribute('aria-label') !== 'Close exercise')) await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await pause(700);
      const k = await now();
      r16n.keys++;
      if (!onCard || !/Thought Labeling/.test(k.focus) || !k.inView || !k.ring || k.layers) r16.keys.push(`${size}: Tab to the card ${onCard ? 'reached it' : 'did not reach it'}; after the close: ${JSON.stringify(k)}`);
    } catch (e) {
      r16.typed.push(`${size}: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of c.errors) errors.push(e);
    await c.context.close();
  }));
  check(`(round 16) Typing in a field, then the phone's Back (${r16n.typed} closes at 360x640 100% and 200%, 320x640 130%, 412x915 85%: Thought Labeling's field with its card 45% and 80% down the Toolbox, Settings' phone field opened by the Settings button and by the daily-habit prompt 45% and 80% down Home; the soft keyboard's keys, keyCode 229, with Enter or not): focus back on the opener, the tab's scroll as it was, no ring`,
    r16.typed.length === 0 && r16n.typed >= 40, r16.typed.slice(0, 6).join('; '));
  check(`(round 16) Settings after Voice & sounds 1, 2 and 3 times (each way back), closed by the phone's Back and by its own Go back, round after round in one load, from the Settings button and from the daily-habit prompt, and after SOS took Voice & sounds' place (${r16n.nested} closes): focus on 'Open Voice & sounds' after each visit, and on what opened Settings at the end, the tab's scroll as it was, no ring`,
    r16.nested.length === 0 && r16n.nested >= 56, r16.nested.slice(0, 6).join('; '));
  check(`(round 16) SOS over an exercise and Voice & sounds over the player, closed by the phone's Back and by their own buttons, then the exercise or the player closed by the phone's Back, its own button and a script's click (${r16n.under} closes): focus on the card or the play button, the tab's scroll as it was, no ring; SOS over the player: the pill`,
    r16.under.length === 0 && r16n.under >= 40, r16.under.slice(0, 6).join('; '));
  check(`(round 16) A keyboard's Tab and Enter on a card, then on the exercise's close button with the Toolbox scrolled away: focus back on the card, brought into view, with its ring (${r16n.keys} sizes)`,
    r16.keys.length === 0 && r16n.keys === 4, r16.keys.slice(0, 4).join('; '));

  // Welcome, on a first start: its title has focus, the tab is out of the tree; 'Get started', the
  // tab's first words.
  for (const [w, h, text] of [[360, 640, 1], [360, 640, 2]]) {
    const size = `${w}x${h} ${Math.round(text * 100)}%`;
    const c = await C.openScene(browser, { id: 'w', w, h, text }, { seed: { storage: {} } });
    const s = C.sceneApi(c), page = c.page;
    const cdp = await c.context.newCDPSession(page);
    try {
      await s.load();
      await page.waitForTimeout(400);
      const v = await readerView(page, cdp);
      views++;
      if (!v.dialog || v.below.length || !v.pill || !/Welcome/.test(v.focus)) wrong.modal.push(`${size} Welcome: ${JSON.stringify({ ...v, below: v.below.slice(0, 3) })}`);
      // SOS from Welcome, and closed: Welcome again, focus on the pill.
      await page.locator('.sos-fab').click();
      await page.waitForTimeout(700);
      const sos = await readerView(page, cdp);
      views++;
      if (!sos.dialog || sos.below.length || !/This feeling will pass/.test(sos.focus)) wrong.modal.push(`${size} SOS over Welcome: ${JSON.stringify({ ...sos, below: sos.below.slice(0, 3) })}`);
      await page.getByRole('button', { name: 'Close SOS' }).click();
      await page.waitForTimeout(800);
      const again = await readerView(page, cdp);
      backs++;
      if (!/SOS: I need help/.test(again.focus) || again.below.length || !again.inTop) wrong.back.push(`${size}: SOS closed over Welcome: focus on ${again.focus} ${JSON.stringify(again.below.slice(0, 3))}`);
      await page.getByRole('button', { name: 'Get started' }).click();
      await page.waitForTimeout(600);
      const f = await page.evaluate(() => ({ inTab: !!document.activeElement.closest('.screen'), text: document.activeElement.textContent.trim().slice(0, 30) }));
      backs++;
      if (!f.inTab) wrong.back.push(`${size}: after 'Get started', focus not on the tab's first words: ${JSON.stringify(f)}`);
    } catch (e) {
      wrong.modal.push(`${size} Welcome: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of c.errors) errors.push(e);
    await c.context.close();
  }

  check(`Every screen over the tabs is a named modal dialog (${views} views at 360x640 100% and 200%, 412x915 85%: SOS from each tab and over an exercise, an exercise, the player, Settings, the history, Voice & sounds from Meditate, the player and Settings, Welcome): nothing of the tab, the tab bar or a screen under it in the accessibility tree, the SOS pill in it where it shows`,
    wrong.modal.length === 0 && views >= 60, wrong.modal.slice(0, 6).join('; '));
  check(`Focus is inside the screen on top as it opens (its title; SOS: the step's heading) and after every step change (${stepsSeen} changes: SOS's Skip breathing, last Next, Continue, 'A little calmer', 'Get help', 'Breathe again'; 'Notice it', the end screen; Begin, Stop; 'Begin body scan', Back going, Complete)`,
    wrong.steps.length === 0 && stepsSeen >= 40, wrong.steps.slice(0, 6).join('; '));
  check(`Closing a screen puts focus back on what opened it (${backs} closes: the SOS pill, an exercise's card, a meditation's play button, Voice & sounds' card and the player's button, Settings' and the history's buttons), or on the tab's first words after Welcome`,
    wrong.back.length === 0 && backs >= 30, wrong.back.slice(0, 6).join('; '));
  check("A script's (a screen reader's) click on a tab button under SOS does nothing", wrong.click.length === 0, wrong.click.slice(0, 4).join('; '));
  check("Nothing a sighted person sees changes: the tab's scroll is kept through a screen opening and closing over it, and focus moved after a tap shows no ring",
    wrong.still.length === 0, wrong.still.slice(0, 6).join('; '));
  check('No page errors', errors.length === 0, errors.slice(0, 3).join('; '));

  console.log(results.join('\n'));
  await browser.close();
  process.exit(results.every(r => r.startsWith('PASS')) ? 0 : 1);
})();
