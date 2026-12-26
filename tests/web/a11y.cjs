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
//   focus moved after a finger's tap shows no ring;
// - (round 17) the SOS pill is among the first things read everywhere; SOS keeps what it opens over
//   (Settings, the history, Voice & sounds) under it; and focus put back quietly stays quiet when the
//   app goes to the background and back (run in a browser with a window: under xvfb-run, or skipped).
// Screenshots go to the folder given as the first argument, or to the system's temp folder.
const OUT = process.argv[2] || require('os').tmpdir();
const C = require('../layout/capture.cjs');
const AF = require('./android-fonts.cjs');
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);

const MEDITATIONS = [{ id: '1790000000001', title: 'Evening unwind', prompt: 'Stress about work', minutes: 5, createdAt: new Date(Date.UTC(2026, 10, 1)).toISOString(), segments: [{ text: 'Let yourself settle.', pause: 1 }, { text: 'Breathe out slowly.', pause: 1 }] }];
const day = 86400000;
const CHECKINS = [1, 2].map(i => { const at = new Date(Date.now() - i * day); return { id: String(at.getTime()), at: at.toISOString(), level: 5, feeling: 'Caught in anxious thoughts', focus: ['defusion'] }; });

// A year of check-ins every fifth day (the history in several months, an old one to go to).
const OLD_CHECKINS = Array.from({ length: 70 }, (_, i) => { const at = new Date(Date.now() - (i + 1) * 5 * day); return { id: String(at.getTime()), at: at.toISOString(), level: (i % 9) + 1, feeling: 'Caught in anxious thoughts', focus: ['defusion', 'grounding'] }; });

// What a screen reader's swipes go through, in order: Chrome's accessibility tree in tree order (its
// children as Chrome gives them, aria-owns taken into account), as TalkBack's linear navigation
// follows it. A control, a heading, a field and the like is one stop (what is inside it is read with
// it); words in an element that holds only words are one stop with them ('🌬️ Breathe'), as Chrome
// on Android gives such an element as one; other words are a stop each.
async function stops(cdp) {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const byId = new Map(nodes.map(n => [n.nodeId, n]));
  const UNIT = ['button', 'link', 'textbox', 'slider', 'switch', 'heading', 'image', 'checkbox', 'combobox', 'toggleButton', 'tab', 'status', 'radio', 'spinButton', 'searchBox', 'listBox', 'menuItem'];
  const text = n => (n && !n.ignored && n.role?.value === 'StaticText' ? (n.name?.value || '').trim() : '');
  const out = [];
  const walk = id => {
    const n = byId.get(id);
    if (!n) return;
    const role = n.role?.value;
    if (!n.ignored && UNIT.includes(role)) {
      if ((n.name?.value || '').trim()) out.push(`${role}: ${n.name.value.trim().slice(0, 40)}`);
      return;
    }
    const kids = (n.childIds || []).map(c => byId.get(c)).filter(c => c && !(c.ignored && !(c.childIds || []).length));
    if (role !== 'StaticText' && kids.length > 1 && kids.every(c => c.role?.value === 'StaticText' || c.role?.value === 'InlineTextBox')) {
      const words = kids.map(text).filter(Boolean).join(' ');
      if (words) out.push(`text: ${words.slice(0, 40)}`);
      return;
    }
    if (text(n)) { out.push(`text: ${text(n).slice(0, 40)}`); return; }
    for (const c of n.childIds || []) walk(c);
  };
  walk(nodes[0].nodeId);
  return out;
}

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
      // The SOS pill is read as part of the screen on top (aria-owns, on its top bar).
      inTop: !!top && (top.contains(a) || (!!a.id && [top, ...top.querySelectorAll('[aria-owns]')].some(e => (e.getAttribute('aria-owns') || '').split(' ').includes(a.id)))),
      focus: a === document.body ? 'BODY' : `${a.tagName.toLowerCase()} "${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40)}"`,
      ring: a !== document.body && a.matches(':focus-visible') && getComputedStyle(a).outlineStyle !== 'none',
      full: !!box && box.width >= innerWidth - 1,
    };
  });
  return { ...at, below, pill };
}

// Round 17 (r17-03): the app going to the background and back, in a browser with a window (only there
// does the page lose focus as another comes in front): here where there is a display, else under
// xvfb-run (this file again, with --app-switch); null where neither is there. Its check's line.
async function appSwitch() {
  if (!process.env.DISPLAY) {
    const { spawnSync } = require('child_process');
    if (spawnSync('sh', ['-c', 'command -v xvfb-run'], { encoding: 'utf8' }).status !== 0) return null;
    const r = spawnSync('xvfb-run', ['-a', process.execPath, __filename, OUT, '--app-switch'], { encoding: 'utf8', env: process.env, timeout: 600000 });
    const lines = (r.stdout || '').split('\n').filter(l => /^(PASS|FAIL)/.test(l));
    return lines.length ? lines : [`FAIL  (round 17) the app going to the background and back: nothing from the run under xvfb-run (${(r.stderr || String(r.error || '')).trim().split('\n').slice(-2).join(' ')})`];
  }
  const browser = await chromium.launch({ headless: false });
  const bad = [], errs = [];
  let n = 0;
  for (const [w, h, text] of [[360, 640, 1], [360, 640, 2], [412, 915, 0.85]]) {
    const size = `${w}x${h} ${Math.round(text * 100)}%`;
    const c = await C.openScene(browser, { id: 'z', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE } } } });
    await c.page.addInitScript(AF.init, AF.css);
    const s = C.sceneApi(c), page = c.page;
    const cdp = await c.context.newCDPSession(page);
    const pause = ms => page.waitForTimeout(ms);
    const touch = async (loc, wait = 700) => {
      const b = await loc.boundingBox();
      if (!b) throw new Error(`nothing to tap: ${loc}`);
      const bar = await loc.evaluate(e => (e.closest('.screen') ? document.querySelector('.app > .nav').getBoundingClientRect().top : innerHeight));
      const p = { x: b.x + b.width / 2, y: Math.min(b.y + Math.min(b.height / 2, 20), bar - 10), radiusX: 12, radiusY: 12, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await pause(60);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await pause(wait);
    };
    const key = async (code, k) => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code: k === 'Enter' ? 'Enter' : '', windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
      if (k === 'Enter') await cdp.send('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k === 'Enter' ? 'Enter' : '', windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    };
    const now = () => page.evaluate(() => {
      const a = document.activeElement, cs = a !== document.body ? getComputedStyle(a) : null;
      return { focus: a === document.body ? 'BODY' : (a.textContent || '').trim().slice(0, 30), ring: !!cs && a.matches(':focus-visible') && cs.outlineStyle !== 'none', page: document.hasFocus() };
    });
    try {
      await s.load();
      await page.evaluate(() => document.fonts.ready);
      await pause(300);
      await s.tab('Toolbox');
      const card = page.locator('.toolbox-list .exercise-card').filter({ has: page.locator('.exercise-card-title', { hasText: 'Thought Labeling' }) }).first();
      await card.evaluate(e => e.scrollIntoView({ block: 'center' }));
      await pause(250);
      await touch(card);
      // Typed on the soft keyboard (keyCode 229 and its text), then its Done (Enter), then the phone's Back.
      const field = page.locator('#thought');
      await field.evaluate(e => e.scrollIntoView({ block: 'center' }));
      await pause(200);
      await touch(field, 300);
      for (const ch of 'I fail') { await key(229, 'Unidentified'); await cdp.send('Input.insertText', { text: ch }); await pause(30); }
      await key(13, 'Enter');
      await pause(300);
      await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false }));
      await pause(700);
      const quiet = await now();
      // Another app in front (focus emulation off, so the page loses focus as a phone's would), then this one.
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
      const other = await c.context.newPage();
      await other.bringToFront();
      await pause(400);
      const gone = await now();
      await page.bringToFront();
      await pause(400);
      const again = await now();
      await other.close();
      // A keyboard's Tab then, and Shift+Tab back to the card: their rings.
      await page.keyboard.press('Tab');
      await pause(200);
      const tabbed = await now();
      await page.keyboard.press('Shift+Tab');
      await pause(200);
      const back = await now();
      n++;
      if (!/Thought Labeling/.test(quiet.focus) || quiet.ring) bad.push(`${size}: after the phone's Back ${JSON.stringify(quiet)}`);
      if (gone.page) bad.push(`${size}: the page kept focus with another in front (what this checks)`);
      if (!/Thought Labeling/.test(again.focus) || again.ring || !again.page) bad.push(`${size}: back in front ${JSON.stringify(again)}`);
      if (!tabbed.ring || /Thought Labeling/.test(tabbed.focus) || !/Thought Labeling/.test(back.focus) || !back.ring) bad.push(`${size}: a keyboard's Tab then ${JSON.stringify(tabbed)}, Shift+Tab ${JSON.stringify(back)}`);
    } catch (e) {
      bad.push(`${size}: ${String(e.message).split('\n')[0]}`);
    }
    errs.push(...c.errors);
    await c.context.close();
  }
  await browser.close();
  const ok = bad.length === 0 && n === 3 && errs.length === 0;
  return [`${ok ? 'PASS' : 'FAIL'}  (round 17) Typed in Thought Labeling on the soft keyboard (keyCode 229, Enter), then the phone's Back: the card has focus with no ring, and still none when the app has gone to the background and come back (another page in front, in a browser with a window; ${n} sizes, 360x640 100% and 200%, 412x915 85%); a keyboard's Tab and Shift+Tab then show rings${ok ? '' : ' — ' + [...bad, ...errs].slice(0, 4).join('; ')}`];
}

(async () => {
  if (process.argv.includes('--app-switch')) {
    const lines = await appSwitch();
    console.log(lines.join('\n'));
    process.exit(lines.every(l => l.startsWith('PASS')) ? 0 : 1);
  }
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
        // SOS from its pill over Voice & sounds (Settings behind it), closed: Voice & sounds again
        // (round 17: it stays under SOS), focus on the pill; back from it, Settings, focus on 'Open
        // Voice & sounds'; Settings closed, what opened it. Then Settings and Voice & sounds again,
        // back, and closed.
        for (const sosBy of ['back', 'button']) {
          const label = `from ${from}: SOS over Voice & sounds closed by ${sosBy === 'back' ? "the phone's Back" : 'Close SOS'}`;
          const y = await at();
          await touch(opener);
          await page.locator('#open-voice').evaluate(e => e.scrollIntoView({ block: 'center' }));
          await pause(200);
          await touch(page.locator('#open-voice'));
          await touch(page.locator('.sos-fab'));
          if (sosBy === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Close SOS' }));
          const m = await now();
          if (m.layers !== 1 || !/SOS: I need help/.test(m.focus) || m.ring) r16.nested.push(`${size} ${label}: ${JSON.stringify(m)}, not Voice & sounds with focus on the pill`);
          if (sosBy === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Go back' }));
          await focusOn(r16.nested, `${label}, then Voice & sounds closed`, /Open Voice/);
          if (sosBy === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Go back' }));
          await closedOn(r16.nested, `${label}, then Settings closed`, want, y);
          r16n.nested++;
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

  // Round 16 (r16-05, r16-06, r16-07): what a screen reader is told where focus stays put, and where
  // focus goes on the tabs. Each screen over the tabs that speaks (an exercise, SOS, the player) has one
  // visually hidden live node of its own (role=status), there from the start; what is written into it
  // is recorded as it is written (a MutationObserver), with the count's ticks beside it.
  // - Breathing (Box Breathing, 4-7-8, the Toolbox Sigh, SOS's Sigh): each breath as it starts, with
  //   its length ('Hold, 7 seconds'; the Sigh's names alone), how far through on Begin and as it
  //   changes ('Cycle 2 of 4', 'Sigh 2 of 3'), 'Paused', and on Resume the breath again with how far
  //   through; one full cycle and into the next; never on a tick of the count; focus on Pause all the
  //   while; nothing while SOS is over the exercise, and 'Paused' back from it; taken away on Stop.
  // - Steps that keep their button (SOS grounding's Next, the Brief Body Scan's and The Observer Self's
  //   Continue and Back, Make Room's Next and Back): after each, the node starts with the new step's
  //   heading (the words with focus on the first step: none there, and none after 'Begin body scan').
  // - The player: no live node holds the line the app is speaking; while the voice is prepared, the
  //   status node says 'Preparing the voice…', and the words on the screen are not read a second time.
  // - The check-in (r16-06): after every step change, forward and '← Back', focus is on the new step's
  //   question, or the results' first heading ('That sounds really hard right now' after a hard
  //   check-in), never on the page, with no scroll and no ring; 'Do a check-in' gives the check-in's
  //   question, and the phone's Back from the results and from the Toolbox (a chip focused) gives
  //   Home's first words, Home's scroll as it opens. Headings on every tab and step. The Toolbox's
  //   chips say which is on (pressed), without their emoji; the tab bar says which tab is showing.
  // - Small labels (r16-07): Leaves on a Stream's + waits, dimmed, saying 'Write a thought first.',
  //   while the field is blank, does nothing, and nothing moves as the first letter comes or a leaf is
  //   placed, which is said with how many so far; Meditate's delete question is read as one, with
  //   'Keep <title>' focused.
  const r16b = { breath: [], steps: [], player: [], checkin: [], tabs: [], labels: [] };
  const r16bn = { breath: 0, steps: 0, player: 0, checkin: 0, tabs: 0, labels: 0 };
  const recorder = () => {
    window.__said = [];
    window.__ticks = 0;
    new MutationObserver(rs => {
      for (const r of rs) {
        const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        if (!el || !el.closest) continue;
        const live = el.closest('.exercise-overlay > p.sr-only[role="status"]');
        if (live && r.type === 'childList') window.__said.push({ at: performance.now(), layer: live.parentElement.dataset.layer, words: live.textContent, ticks: window.__ticks });
        else if (el.closest('.breathing-countdown')) window.__ticks++;
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  };
  await Promise.all([[360, 640, 1], [360, 640, 2], [393, 851, 0.85]].map(async ([w, h, text]) => {
    const size = `${w}x${h} ${Math.round(text * 100)}%`;
    const c = await C.openScene(browser, { id: 't', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: '416 555 0199' }, 'ac-meditations': MEDITATIONS } } });
    await c.page.addInitScript(AF.init, AF.css);
    await c.page.addInitScript(recorder);
    const s = C.sceneApi(c), page = c.page;
    const cdp = await c.context.newCDPSession(page);
    const pause = ms => page.waitForTimeout(ms);
    const said = () => page.evaluate(() => window.__said.map(x => ({ ...x })));
    const forget = () => page.evaluate(() => { window.__said = []; window.__ticks = 0; });
    // The top screen's live node, and where focus is.
    const nodeNow = () => page.evaluate(() => {
      const layers = [...document.querySelectorAll('.app > .exercise-overlay')];
      const p = layers[layers.length - 1]?.querySelector(':scope > p.sr-only[role="status"]');
      return p ? p.textContent : null;
    });
    const focusNow = () => page.evaluate(() => {
      const a = document.activeElement;
      return a === document.body ? 'BODY' : `${a.tagName.toLowerCase()} "${(a.getAttribute('aria-label') || a.textContent || '').trim().replace(/[\u00AD\u200B]/g, '').slice(0, 50)}"`;
    });
    const ringNow = () => page.evaluate(() => { const a = document.activeElement; return a !== document.body && a.matches(':focus-visible') && getComputedStyle(a).outlineStyle !== 'none'; });
    const waitSaid = async (n, ms) => { const end = Date.now() + ms; while (Date.now() < end && (await said()).length < n) await pause(50); return said(); };
    const touch = async (loc, wait = 700) => {
      const b = await loc.boundingBox();
      if (!b) throw new Error(`nothing to tap: ${loc}`);
      const bar = await loc.evaluate(e => (e.closest('.screen') ? document.querySelector('.app > .nav').getBoundingClientRect().top : innerHeight));
      const p = { x: b.x + b.width / 2, y: Math.min(b.y + b.height / 2, bar - 10), radiusX: 12, radiusY: 12, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await pause(60);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await pause(wait);
    };
    // (A tap whose button may be below the screen at large text: brought into view first, as a person
    // scrolls to it.)
    const press = async (loc, wait = 700) => { await loc.evaluate(e => e.scrollIntoView({ block: 'nearest' })); await pause(80); await touch(loc, wait); };
    const phoneBack = async () => { await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false })); await pause(650); };
    try {
      await s.load();
      await page.evaluate(() => document.fonts.ready);
      await pause(300);

      // ── Breathing: the three Toolbox exercises, a cycle and into the next, at 8 times the speed.
      for (const [title, breaths, rounds, unit] of [
        ['Box Breathing', ['Breathe in, 4 seconds', 'Hold, 4 seconds', 'Breathe out, 4 seconds', 'Hold, 4 seconds'], 4, 'Cycle'],
        ['4-7-8 Breathing', ['Breathe in, 4 seconds', 'Hold, 7 seconds', 'Breathe out slowly, 8 seconds'], 4, 'Cycle'],
        ['Physiological Sigh', ['First inhale', 'Top-up inhale', 'Long exhale'], 5, 'Sigh'],
      ]) {
        const where = `${size} ${title}`;
        await s.openExercise(title);
        await pause(300);
        await s.ticks({ scale: 8 });
        if (await nodeNow() !== '') r16b.breath.push(`${where}: before Begin the node says '${await nodeNow()}'`);
        await forget();
        await press(s.btn('Begin', s.ov()), 100);
        const want = [`${breaths[0]}. ${unit} 1 of ${rounds}`, ...breaths.slice(1), `${breaths[0]}. ${unit} 2 of ${rounds}`];
        const got = (await waitSaid(want.length, 8000)).slice(0, want.length);
        if (got.map(g => g.words).join(' | ') !== want.join(' | ')) r16b.breath.push(`${where}: said '${got.map(g => g.words).join(' | ')}', not '${want.join(' | ')}'`);
        // Never on a tick: each breath is said once, though the count ticks in it.
        const ticks = got.length ? got[got.length - 1].ticks - got[0].ticks : 0;
        if (ticks < want.length) r16b.breath.push(`${where}: the count ticked only ${ticks} times while it was said (what this checks)`);
        if (got.some(g => g.layer !== 'exercise')) r16b.breath.push(`${where}: said in ${got.map(g => g.layer).join(',')}`);
        if (!/Pause/.test(await focusNow())) r16b.breath.push(`${where}: focus on ${await focusNow()} while it runs, not Pause`);
        await s.ticks({ scale: 1 });
        await forget();
        await press(s.btn('Pause', s.ov()), 400);
        const paused = await nodeNow();
        await press(s.btn('Resume', s.ov()), 400);
        const shown = (await s.ov().locator('.breathing-words > .breathing-running .breathing-phase-label').textContent()).trim();
        const resumed = await nodeNow();
        if (paused !== 'Paused' || !resumed.startsWith(`${shown},`) && resumed.split('.')[0] !== shown || !resumed.endsWith(`${unit} 2 of ${rounds}`)) r16b.breath.push(`${where}: Pause said '${paused}', Resume '${resumed}' (shown: '${shown}')`);
        if (!/Pause/.test(await focusNow())) r16b.breath.push(`${where}: focus on ${await focusNow()} after Resume`);
        await press(s.btn('Stop', s.ov()), 400);
        if (await nodeNow() !== '') r16b.breath.push(`${where}: after Stop the node says '${await nodeNow()}'`);
        await s.ticks({ scale: 1 });
        await s.tap(s.page.getByRole('button', { name: 'Close exercise' }));
        await pause(500);
        r16bn.breath++;
      }
      // Box Breathing under SOS: nothing said in it while SOS is over it; 'Paused' back from it.
      {
        const where = `${size} Box Breathing under SOS`;
        await s.openExercise('Box Breathing');
        await pause(300);
        await s.ticks({ scale: 4 });
        await press(s.btn('Begin', s.ov()), 1200);
        await touch(page.locator('.sos-fab'), 150);
        await forget();
        await pause(2400);
        const under = (await said()).filter(x => x.layer === 'exercise');
        if (under.length) r16b.breath.push(`${where}: said in the exercise under SOS: ${under.map(x => `'${x.words}'`).join(', ')}`);
        await touch(page.getByRole('button', { name: 'Close SOS' }), 900);
        if (await nodeNow() !== 'Paused') r16b.breath.push(`${where}: back from SOS the node says '${await nodeNow()}'`);
        await s.ticks({ scale: 1 });
        await s.tap(s.page.getByRole('button', { name: 'Close exercise' }));
        await pause(500);
        r16bn.breath++;
      }
      // SOS's Sigh, from its first breath, then the grounding's prompts after each Next.
      {
        const where = `${size} SOS`;
        await s.tab('Home');
        await forget();
        await touch(page.locator('.sos-fab'), 100);
        // (The first breath at its own speed: it is said once SOS has been open a moment, within it.)
        await waitSaid(1, 3000);
        await s.ticks({ scale: 8 });
        const want = ['First inhale. Sigh 1 of 3', 'Top-up inhale', 'Long exhale', 'First inhale. Sigh 2 of 3'];
        const got = (await waitSaid(want.length, 8000)).slice(0, want.length);
        if (got.map(g => g.words).join(' | ') !== want.join(' | ') || got.some(g => g.layer !== 'sos')) r16b.breath.push(`${where}: said '${got.map(g => `${g.layer}: ${g.words}`).join(' | ')}', not '${want.join(' | ')}'`);
        if (!/This feeling will pass/.test(await focusNow())) r16b.breath.push(`${where}: focus on ${await focusNow()} while it breathes`);
        r16bn.breath++;
        await s.ticks({ scale: 1 });
        await press(page.getByRole('button', { name: 'Skip breathing' }));
        if (await nodeNow() !== '' || !/Look around/.test(await focusNow())) r16b.steps.push(`${where}: the first prompt: the node says '${await nodeNow()}', focus on ${await focusNow()}`);
        for (let i = 1; i < 5; i++) {
          await press(page.getByRole('button', { name: 'Next', exact: true }));
          const heading = (await page.locator('.sos-overlay [data-step-heading]').first().textContent()).trim();
          const now = await nodeNow(), f = await focusNow();
          if (!now.startsWith(heading) || !/"Next"/.test(f)) r16b.steps.push(`${where}: after Next ${i}, the node says '${now}' (the prompt: '${heading}'), focus on ${f}`);
          if (await ringNow()) r16b.steps.push(`${where}: a ring after Next ${i}`);
          r16bn.steps++;
        }
        await press(page.getByRole('button', { name: 'Next', exact: true }));
        if (await nodeNow() !== '' || !/Make room for it/.test(await focusNow())) r16b.steps.push(`${where}: after the last Next, the node says '${await nodeNow()}', focus on ${await focusNow()}`);
        await touch(page.getByRole('button', { name: 'Close SOS' }), 900);
      }

      // ── Steps: the Brief Body Scan, The Observer Self, Make Room.
      const stepCheck = async (where, wantStart, wantFocus) => {
        const now = await nodeNow(), f = await focusNow();
        r16bn.steps++;
        if (wantStart === '' ? now !== '' : !now.startsWith(wantStart)) r16b.steps.push(`${where}: the node says '${now.slice(0, 60)}', not ${wantStart === '' ? 'nothing' : `'${wantStart}…'`}`);
        if (!wantFocus.test(f)) r16b.steps.push(`${where}: focus on ${f}, not ${wantFocus}`);
        if (await ringNow()) r16b.steps.push(`${where}: a ring on ${f}`);
      };
      {
        const where = `${size} Brief Body Scan`;
        await s.openExercise('Brief Body Scan');
        await press(s.btn('Begin body scan', s.ov()));
        await stepCheck(`${where}, after 'Begin body scan'`, '', /Feet/);
        const main = s.ov().locator('.step-action .btn-primary'), back = s.ov().getByRole('button', { name: 'Back', exact: true });
        await press(main); await stepCheck(`${where}, Continue to 2`, 'Hips & belly. Shift your attention', /Continue/);
        await press(main); await stepCheck(`${where}, Continue to 3`, 'Chest & shoulders. Bring awareness', /Continue/);
        await press(back); await stepCheck(`${where}, Back to 2`, 'Hips & belly. Shift your attention', /"Back"/);
        await press(back); await stepCheck(`${where}, Back to 1 (Back goes)`, '', /Feet/);
        await s.tap(s.page.getByRole('button', { name: 'Close exercise' }));
        await pause(500);
      }
      {
        const where = `${size} The Observer Self`;
        await s.openExercise('The Observer Self');
        await pause(300);
        const main = s.ov().locator('.step-action .btn-primary'), back = s.ov().getByRole('button', { name: 'Back', exact: true });
        await press(main); await stepCheck(`${where}, Continue to 2`, 'You have had thousands of thoughts today.', /Continue/);
        await press(main); await stepCheck(`${where}, Continue to 3`, 'There is a part of you', /Continue/);
        await press(back); await stepCheck(`${where}, Back to 2`, 'You have had thousands of thoughts today.', /"Back"/);
        await press(back); await stepCheck(`${where}, Back to 1 (Back goes)`, '', /Close your eyes/);
        await s.tap(s.page.getByRole('button', { name: 'Close exercise' }));
        await pause(500);
      }
      {
        const where = `${size} Make Room`;
        await s.openExercise('Make Room');
        await pause(300);
        const main = s.ov().locator('.btn-primary', { hasText: /^(Next|Complete)/ }), back = s.ov().getByRole('button', { name: 'Back', exact: true });
        await press(main); await stepCheck(`${where}, Next to Allow`, 'Allow. Allow the bodily sensations', /Next: Turn toward/);
        await press(main); await stepCheck(`${where}, Next to Turn toward`, 'Turn toward. Instead of escaping', /Next: Engage/);
        await press(back); await stepCheck(`${where}, Back to Allow`, 'Allow. Allow the bodily sensations', /"Back"/);
        await press(back); await stepCheck(`${where}, Back to Notice (Back goes)`, '', /Notice the thought/);
        await s.tap(s.page.getByRole('button', { name: 'Close exercise' }));
        await pause(500);
      }

      // ── Leaves on a Stream's +, and what is said as a leaf is placed.
      {
        const where = `${size} Leaves on a Stream`;
        await s.openExercise('Leaves on a Stream');
        await pause(300);
        const add = s.ov().locator('.thought-add-btn');
        const look = () => add.evaluate(b => {
          const d = b.getAttribute('aria-describedby');
          const sc = document.querySelector('.exercise-modal .exercise-scroll');
          const at = sel => { const e = document.querySelector(sel); return e ? Math.round((e.getBoundingClientRect().top + sc.scrollTop) * 10) / 10 : null; };
          return { waits: b.getAttribute('aria-disabled'), dim: getComputedStyle(b).opacity, need: d ? document.getElementById(d)?.textContent : null, focusable: b.tabIndex >= 0 && !b.disabled,
            row: at('.thought-input-row'), stream: at('.stream-wrap'), count: at('.exercise-modal .thought-input-row ~ p'), done: at('.exercise-modal .thought-input-row ~ .btn-primary'), leaves: document.querySelectorAll('.leaf').length };
        });
        const blank = await look();
        if (blank.waits !== 'true' || blank.dim !== '0.4' || blank.need !== 'Write a thought first.' || !blank.focusable) r16b.labels.push(`${where}: with the field blank, + ${JSON.stringify(blank)}`);
        const { nodes } = await cdp.send('Accessibility.getFullAXTree');
        const ax = nodes.find(n => !n.ignored && n.name?.value === 'Add leaf');
        const axDesc = ax?.description?.value, axDisabled = (ax?.properties || []).find(p => p.name === 'disabled')?.value.value;
        if (axDesc !== 'Write a thought first.' || axDisabled !== true) r16b.labels.push(`${where}: + in the tree: description '${axDesc}', disabled ${axDisabled}`);
        await press(add, 400);
        const after = await look();
        if (after.leaves || await nodeNow() !== '') r16b.labels.push(`${where}: a tap on the waiting + placed ${after.leaves} leaves, said '${await nodeNow()}'`);
        await s.ov().locator('.thought-input').fill('W');
        await pause(150);
        const typed = await look();
        if (typed.waits !== null || typed.dim !== '1' || typed.need !== null || typed.row !== blank.row || typed.stream !== blank.stream) r16b.labels.push(`${where}: with one letter typed, + ${JSON.stringify(typed)} (blank: ${JSON.stringify(blank)})`);
        await press(add, 400);
        const one = await look(), oneSaid = await nodeNow();
        await s.ov().locator('.thought-input').fill('What if');
        await pause(150);
        await press(add, 400);
        const two = await look(), twoSaid = await nodeNow();
        if (oneSaid !== 'Placed on the stream. 1 thought so far.' || twoSaid !== 'Placed on the stream. 2 thoughts so far.') r16b.labels.push(`${where}: said '${oneSaid}', then '${twoSaid}'`);
        if (one.waits !== 'true' || one.row !== blank.row || two.row !== blank.row || two.count !== one.count || two.done !== one.done) r16b.labels.push(`${where}: after each leaf: ${JSON.stringify({ one, two })}`);
        if (!/Add leaf/.test(await focusNow())) r16b.labels.push(`${where}: focus on ${await focusNow()} after adding, not +`);
        r16bn.labels++;
        await s.tap(s.page.getByRole('button', { name: 'Close exercise' }));
        await pause(500);
      }

      // ── The player: the line not live; 'Preparing the voice…' in the status node.
      {
        const where = `${size} the player`;
        await s.tab('Meditate');
        await s.phone(() => { window.__phone.config.lineMs = 1e8; });
        await s.hold('NeuralVoice.startSession');
        const play = page.locator('.saved-med .saved-med-main', { hasText: 'Evening unwind' });
        await play.evaluate(e => e.scrollIntoView({ block: 'center' }));
        await pause(150);
        await touch(play, 900);
        const prep = await page.evaluate(() => {
          const shown = document.querySelector('.player-caption .player-status');
          return { node: document.querySelector('.player-overlay > p.sr-only[role="status"]')?.textContent, shown: shown?.textContent, hidden: shown?.closest('[aria-hidden="true"]') === shown, live: !!document.querySelector('.player-caption').closest('[aria-live], [role="status"], [role="alert"], [role="log"]') };
        });
        if (!/^Preparing the voice…/.test(prep.node || '') || prep.node !== prep.shown || !prep.hidden || prep.live) r16b.player.push(`${where}: while preparing ${JSON.stringify(prep)}`);
        await s.release('NeuralVoice.startSession');
        await s.until(() => window.__phone.session && window.__phone.session.status === 'playing');
        await pause(500);
        const lines = [];
        for (let i = 0; i < 2; i++) {
          const now = await page.evaluate(() => {
            const line = document.querySelector('.player-caption > span');
            const lives = [...document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="log"], [role="timer"], [role="marquee"]')].filter(e => !e.closest('[inert], [aria-hidden="true"]'));
            return { line: line.textContent, inLive: !!line.closest('[aria-live], [role="status"], [role="alert"], [role="log"]'), said: lives.map(e => e.textContent).filter(t => t.includes(line.textContent)), node: document.querySelector('.player-overlay > p.sr-only[role="status"]').textContent };
          });
          const { nodes } = await cdp.send('Accessibility.getFullAXTree');
          const axLive = nodes.filter(n => !n.ignored && (n.properties || []).some(p => p.name === 'live' && p.value.value !== 'off') && (n.name?.value || '').includes(now.line));
          if (now.inLive || now.said.length || now.node !== '' || axLive.length) r16b.player.push(`${where}: line ${i + 1} ('${now.line.slice(0, 30)}') ${JSON.stringify({ ...now, ax: axLive.length })}`);
          lines.push(now.line);
          await page.getByRole('button', { name: 'Next line' }).click();
          await pause(600);
        }
        if (lines[0] === lines[1]) r16b.player.push(`${where}: 'Next line' did not change the line (what this checks)`);
        r16bn.player++;
        await s.tap(page.getByRole('button', { name: 'Close meditation' }));
        await pause(500);
      }

      // ── Meditate's delete question.
      {
        const where = `${size} Meditate's delete question`;
        await s.tab('Meditate');
        const row = page.locator('.saved-med', { hasText: 'Evening unwind' });
        await row.evaluate(e => e.scrollIntoView({ block: 'center' }));
        await pause(200);
        await touch(row.locator('.saved-med-remove'), 900);
        const { nodes } = await cdp.send('Accessibility.getFullAXTree');
        const focused = nodes.find(n => !n.ignored && n.role?.value !== 'RootWebArea' && (n.properties || []).some(p => p.name === 'focused' && p.value.value));
        const group = nodes.find(n => !n.ignored && n.role?.value === 'group' && n.name?.value === 'Delete Evening unwind?');
        const del = nodes.find(n => !n.ignored && n.role?.value === 'button' && n.name?.value === 'Delete Evening unwind');
        const fn = focused?.name?.value || '';
        if (!fn.startsWith('Keep') || !fn.includes('Evening unwind') || !group || !del) r16b.labels.push(`${where}: focused '${fn}', the group ${!!group}, Delete ${!!del}`);
        r16bn.labels++;
        await touch(row.getByRole('button', { name: /^Keep/ }), 700);
      }
    } catch (e) {
      r16b.breath.push(`${size}: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of c.errors) errors.push(e);
    await c.context.close();
  }));

  // The check-in and the tabs (r16-06), at 360x640 100% and 200%, with no check-ins yet (Home offers
  // 'Do a check-in').
  await Promise.all([[360, 640, 1], [360, 640, 2]].map(async ([w, h, text]) => {
    const size = `${w}x${h} ${Math.round(text * 100)}%`;
    const c = await C.openScene(browser, { id: 'k', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE } } } });
    await c.page.addInitScript(AF.init, AF.css);
    const s = C.sceneApi(c), page = c.page;
    const cdp = await c.context.newCDPSession(page);
    const pause = ms => page.waitForTimeout(ms);
    const touch = async (loc, wait = 750) => {
      await loc.evaluate(e => e.scrollIntoView({ block: 'nearest' }));
      await pause(80);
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
      const a = document.activeElement, cs = a !== document.body ? getComputedStyle(a) : null;
      return {
        focus: a === document.body ? 'BODY' : `${a.tagName.toLowerCase()} "${(a.getAttribute('aria-label') || a.textContent || '').trim().replace(/[\u00AD\u200B]/g, '').slice(0, 50)}"`,
        heading: a !== document.body && a.getAttribute('role') === 'heading',
        ring: !!cs && a.matches(':focus-visible') && cs.outlineStyle !== 'none', scroll: Math.round(document.querySelector('.screen').scrollTop),
      };
    });
    // After a step change: focus on `want` (a heading), the step at its top, no ring.
    const on = async (where, want, scroll = 0) => {
      const m = await now();
      r16bn.checkin++;
      if (!want.test(m.focus) || !m.heading) r16b.checkin.push(`${size} ${where}: focus on ${m.focus}${m.heading ? '' : ' (not a heading)'}, not ${want}`);
      if (Math.abs(m.scroll - scroll) > 1) r16b.checkin.push(`${size} ${where}: the tab's scroll is ${m.scroll}, not ${scroll}`);
      if (m.ring) r16b.checkin.push(`${size} ${where}: a ring on ${m.focus}`);
    };
    const setLevel = n => page.locator('.intensity-slider').evaluate((el, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, n);
    const answer = i => touch(page.locator('.options-stack .option-btn').nth(i), 900);
    const Q = ['Right now, I feel', "What's showing up most", 'What I need most right now'];
    try {
      await s.load();
      await page.evaluate(() => document.fonts.ready);
      await pause(300);
      const headings = async () => (await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n => !n.ignored && n.role?.value === 'heading').map(n => n.name?.value);
      const homeHeads = await headings();
      if (!homeHeads.some(n => /Ease into rest|Start with presence|How are you doing|Time to decompress/.test(n))) r16b.checkin.push(`${size}: Home's headings: ${JSON.stringify(homeHeads)}`);
      for (const [level, results] of [[9, /That sounds really hard right now/], [5, /Here's what might help/]]) {
        const where = `level ${level}`;
        if (level === 9) {
          // From Home's 'Do a check-in' (there while there are no check-ins this week): its question.
          await touch(page.getByRole('button', { name: 'Do a check-in' }));
          await on(`${where}: 'Do a check-in'`, /How strong is your anxiety/);
        } else {
          // From the tab bar: focus stays on its button.
          await touch(page.locator('.nav-tab', { hasText: 'Check-In' }));
          const m = await now();
          r16bn.checkin++;
          if (!/Check-In/.test(m.focus) || m.ring) r16b.checkin.push(`${size} ${where}: after the tab bar's Check-In, ${JSON.stringify(m)}`);
        }
        await setLevel(level);
        await touch(page.getByRole('button', { name: 'Continue', exact: true }));
        await on(`${where}: Continue`, new RegExp(Q[0]));
        await answer(1); await on(`${where}: the first answer`, new RegExp(Q[1]));
        await touch(page.getByRole('button', { name: 'Back', exact: true })); await on(`${where}: '← Back' to the first question`, new RegExp(Q[0]));
        await touch(page.getByRole('button', { name: 'Back', exact: true })); await on(`${where}: '← Back' to the level`, /How strong is your anxiety/);
        await touch(page.getByRole('button', { name: 'Continue', exact: true }));
        await on(`${where}: Continue again`, new RegExp(Q[0]));
        await answer(level === 9 ? 0 : 1); await on(`${where}: the first answer again`, new RegExp(Q[1]));
        await answer(1); await on(`${where}: the second answer`, new RegExp(Q[2]));
        // The phone's Back on a question steps back too.
        await phoneBack(); await on(`${where}: the phone's Back to the second question`, new RegExp(Q[1]));
        await answer(1); await on(`${where}: the second answer again`, new RegExp(Q[2]));
        await answer(0); await on(`${where}: the last answer (the results)`, results);
        const heads = await headings();
        if (!heads.includes("Here's what might help") || (level === 9) !== heads.includes('That sounds really hard right now')) r16b.checkin.push(`${size} ${where}: the results' headings ${JSON.stringify(heads)}`);
        // The phone's Back from the results: Home's first words, Home at its top.
        await phoneBack();
        const m = await now();
        r16bn.checkin++;
        if (!/^div "Good /.test(m.focus) || m.scroll !== 0 || m.ring) r16b.checkin.push(`${size} ${where}: the phone's Back from the results: ${JSON.stringify(m)}`);
      }
      const ckHeads = await headings();

      // The Toolbox: the chips say which is on, without their emoji; the tab bar says which tab shows.
      await touch(page.locator('.nav-tab', { hasText: 'Toolbox' }));
      const navNow = await now();
      if (!/Toolbox/.test(navNow.focus)) r16b.tabs.push(`${size}: after a tap on the tab bar's Toolbox, focus on ${navNow.focus}`);
      await touch(page.locator('.filter-chip', { hasText: 'Ground' }));
      const ax = (await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n => !n.ignored && n.role?.value === 'button');
      const chips = ax.filter(n => ['All', 'Breathe', 'Ground', 'Defuse', 'Accept', 'Values', 'Mindful', 'Act'].includes(n.name?.value));
      const pressed = Object.fromEntries(chips.map(n => [n.name.value, (n.properties || []).find(p => p.name === 'pressed')?.value.value]));
      const emoji = (await page.locator('.filter-chip').evaluateAll(bs => bs.map(b => b.textContent))).length !== 8 ? ['(no chips)']
        : ax.filter(n => /^\W*(🌬|🌿|🍃|🌊|🧭|☁|🌱)\W*(Breathe|Ground|Defuse|Accept|Values|Mindful|Act)$/u.test(n.name?.value || '')).map(n => n.name.value);
      if (chips.length !== 8 || pressed.Ground !== 'true' || Object.entries(pressed).some(([k, v]) => k !== 'Ground' && v !== 'false') || emoji.length) r16b.tabs.push(`${size}: the chips ${JSON.stringify(pressed)} (${chips.length}), with emoji: ${JSON.stringify(emoji)}`);
      const current = await page.evaluate(() => [...document.querySelectorAll('.nav-tab')].map(b => `${b.textContent.trim()}:${b.getAttribute('aria-current')}`).join(' '));
      if (current !== 'Home:null Check-In:null Meditate:null Toolbox:page') r16b.tabs.push(`${size}: the tab bar says ${current}`);
      const toolboxHead = (await cdp.send('Accessibility.getFullAXTree')).nodes.some(n => !n.ignored && n.role?.value === 'heading' && n.name?.value === 'Toolbox');
      if (!toolboxHead) r16b.tabs.push(`${size}: the Toolbox's title is not a heading`);
      // The phone's Back with a chip focused: Home, focus on its first words, Home at its top.
      const chipFocused = await page.evaluate(() => document.activeElement.classList.contains('filter-chip'));
      await phoneBack();
      const back = await now();
      r16bn.tabs++;
      if (!chipFocused || !/^div "Good /.test(back.focus) || back.scroll !== 0 || back.ring) r16b.tabs.push(`${size}: the phone's Back from the Toolbox (a chip ${chipFocused ? '' : 'not '}focused): ${JSON.stringify(back)}`);
      // Meditate's title, and the check-in's question, are headings too.
      await touch(page.locator('.nav-tab', { hasText: 'Meditate' }));
      const medHead = (await cdp.send('Accessibility.getFullAXTree')).nodes.some(n => !n.ignored && n.role?.value === 'heading' && n.name?.value === 'Meditate');
      await touch(page.locator('.nav-tab', { hasText: 'Check-In' }));
      const ckHead = (await cdp.send('Accessibility.getFullAXTree')).nodes.some(n => !n.ignored && n.role?.value === 'heading' && /How strong is your anxiety/.test(n.name?.value || ''));
      const tabFocus = await now();
      if (!medHead || !ckHead || !/Check-In/.test(tabFocus.focus)) r16b.tabs.push(`${size}: Meditate's title a heading ${medHead}, the check-in's question ${ckHead}; after the tab bar's Check-In, focus on ${tabFocus.focus}`);
      r16bn.tabs++;
    } catch (e) {
      r16b.checkin.push(`${size}: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of c.errors) errors.push(e);
    await c.context.close();
  }));
  check(`(round 16) Breathing is said as it goes, for a screen reader (${r16bn.breath} runs at 360x640 100% and 200%, 393x851 85%: Box Breathing, 4-7-8, the Toolbox Sigh, SOS's Sigh, and Box Breathing under SOS): each breath as it starts with its length, how far through on Begin and as it changes, 'Paused' and on Resume the breath again, through a full cycle into the next; never on a tick of the count; focus on Pause throughout; nothing under SOS, 'Paused' back from it; nothing after Stop`,
    r16b.breath.length === 0 && r16bn.breath >= 15, r16b.breath.slice(0, 6).join('; '));
  check(`(round 16) Steps whose button stays say the new step's words (${r16bn.steps} step changes: SOS grounding's Next, the Brief Body Scan's and The Observer Self's Continue and Back, Make Room's Next and Back): the live node starts with the new step's heading and focus stays on the button, no ring; nothing said on a first step (after 'Begin body scan', the first prompt, Back going), where focus is on its words`,
    r16b.steps.length === 0 && r16bn.steps >= 45, r16b.steps.slice(0, 6).join('; '));
  check(`(round 16) The player (${r16bn.player} sizes): no live node holds the line the app is speaking; while the voice is prepared, the player's status node says 'Preparing the voice…' and the words on the screen are not read out again`,
    r16b.player.length === 0 && r16bn.player === 3, r16b.player.slice(0, 4).join('; '));
  check(`(round 16) The check-in for a screen reader (${r16bn.checkin} step changes at 360x640 100% and 200%, levels 9 and 5): after 'Do a check-in', Continue, each answer, '← Back' and the phone's Back, focus is on the new step's question (a heading), and on the results on 'That sounds really hard right now' after a hard check-in, else 'Here's what might help'; never on the page; the tab at its top, no ring; the phone's Back from the results: Home's first words`,
    r16b.checkin.length === 0 && r16bn.checkin >= 48, r16b.checkin.slice(0, 6).join('; '));
  check(`(round 16) The tabs for a screen reader (${r16bn.tabs} checks): the Toolbox's chips say which is on (pressed) and are named without their emoji, the tab bar says which tab shows (aria-current), the tabs' titles are headings, a tap on the tab bar keeps focus on its button, and the phone's Back from the Toolbox with a chip focused gives Home's first words with Home at its top`,
    r16b.tabs.length === 0 && r16bn.tabs === 4, r16b.tabs.slice(0, 6).join('; '));
  check(`(round 16) Small labels (${r16bn.labels} checks): Leaves on a Stream's + waits dimmed while the field is blank, saying 'Write a thought first.', still reachable and doing nothing; nothing moves as the first letter comes or a leaf is placed, which is said with how many so far; Meditate's delete question is a group 'Delete <title>?' with 'Keep <title>' focused and 'Delete <title>'`,
    r16b.labels.length === 0 && r16bn.labels === 6, r16b.labels.slice(0, 6).join('; '));

  // Round 17 (r17-01): the SOS pill in a screen reader's order. It is among the first 3 stops on each
  // tab, and in Settings, the history, Voice & sounds (from Meditate and from Settings), the player,
  // exercises and Welcome, read there in the screen's top bar (Close or Back, then the pill, then the
  // title: one swipe back from the title, which has focus as the screen opens). It is the first thing
  // on the page, and the only screen that has it read in it (aria-owns) is the one on top.
  const r17 = { order: [], keep: [], away: [] };
  const r17n = { order: 0, keep: 0, away: 0 };
  await Promise.all([[360, 640, 1], [360, 640, 2]].map(async ([w, h, text]) => {
    const size = `${w}x${h} ${Math.round(text * 100)}%`;
    for (const first of [false, true]) {
      const c = await C.openScene(browser, { id: 'o', w, h, text }, { seed: { storage: first ? {} : { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: '416 555 0199' }, 'ac-meditations': MEDITATIONS, 'ac-checkins': [...CHECKINS, ...OLD_CHECKINS] } } });
      await c.page.addInitScript(AF.init, AF.css);
      const s = C.sceneApi(c), page = c.page;
      const cdp = await c.context.newCDPSession(page);
      const pause = ms => page.waitForTimeout(ms);
      // Where the pill is in the order now (1 for first), and that the stop after it is the title
      // with focus (`title`, on a screen over the tabs).
      const look = async (where, title) => {
        const st = await stops(cdp);
        const i = st.findIndex(x => /^button: SOS: I need help/.test(x));
        const dom = await page.evaluate(() => {
          const app = document.querySelector('.app'), layers = [...app.children].filter(e => e.matches('.exercise-overlay')), top = layers[layers.length - 1];
          const owners = [...document.querySelectorAll('[aria-owns]')];
          const a = document.activeElement;
          return {
            firstChild: app.firstElementChild?.id, owners: owners.length,
            ownedByTopBar: top ? owners.length === 1 && owners[0] === top.querySelector('.exercise-top-bar') && owners[0].getAttribute('aria-owns') === 'sos-pill' : owners.length === 0,
            focus: a === document.body ? 'BODY' : (a.getAttribute('aria-label') || a.textContent || '').trim().replace(/[\u00AD\u200B]/g, '').slice(0, 30),
          };
        });
        r17n.order++;
        // (The next words: a decorative emoji alone, Welcome's 🌿, is passed over.)
        const after = (st.slice(i + 1).find(x => /\p{L}/u.test(x.replace(/^\w+: /, ''))) || '').replace(/^\w+: /, '').replace(/[\u00AD\u200B]/g, '');
        if (i < 0 || i > 2) r17.order.push(`${size} ${where}: the pill is stop ${i + 1} of ${st.length} (${st.slice(0, Math.max(3, i + 1)).join(' | ')})`);
        if (dom.firstChild !== 'sos-pill' || !dom.ownedByTopBar) r17.order.push(`${size} ${where}: ${JSON.stringify(dom)}`);
        if (title && (!title.test(after) || !title.test(dom.focus))) r17.order.push(`${size} ${where}: after the pill '${after}', focus on '${dom.focus}', not ${title}`);
      };
      try {
        await s.load();
        await page.evaluate(() => document.fonts.ready);
        await pause(400);
        if (first) {
          await look('Welcome', /Welcome/);
        } else {
          await s.phone(() => { window.__phone.config.lineMs = 1e8; });
          for (const name of ['Home', 'Check-In', 'Meditate', 'Toolbox']) {
            await s.tap(page.getByRole('button', { name, exact: true }));
            await pause(400);
            await look(name);
          }
          for (const title of ['Box Breathing', 'Thought Labeling', 'Soften and Allow']) {
            await s.openExercise(title);
            await pause(600);
            await look(`${title} (an exercise)`, new RegExp(title));
            await s.tap(page.getByRole('button', { name: 'Close exercise' }));
            await pause(500);
          }
          await s.tab('Meditate');
          await s.tap(page.locator('.saved-med .saved-med-main', { hasText: 'Evening unwind' }));
          await pause(700);
          await look('the player', /Evening unwind/);
          await s.tap(page.locator('.player-voice-btn'));
          await pause(700);
          await look('Voice & sounds over the player', /Voice & sounds/);
          await s.tap(page.getByRole('button', { name: 'Back to the meditation' }));
          await pause(500);
          await s.tap(page.getByRole('button', { name: 'Close meditation' }));
          await pause(500);
          await s.tap(page.locator('.voice-card'));
          await pause(700);
          await look('Voice & sounds (from Meditate)', /Voice & sounds/);
          await s.tap(page.getByRole('button', { name: 'Go back' }));
          await pause(500);
          await s.tab('Home');
          await s.tap(page.getByRole('button', { name: 'Settings', exact: true }));
          await pause(700);
          await look('Settings', /^Settings$/);
          await page.locator('#open-voice').evaluate(e => e.scrollIntoView({ block: 'center' }));
          await s.tap(page.locator('#open-voice'));
          await pause(700);
          await look('Voice & sounds (from Settings)', /Voice & sounds/);
          await s.tap(page.getByRole('button', { name: 'Go back' }));
          await pause(500);
          await s.tap(page.getByRole('button', { name: 'Go back' }));
          await pause(500);
          const hist = page.getByRole('button', { name: 'View check-in history' });
          await hist.evaluate(e => e.scrollIntoView({ block: 'center' }));
          await s.tap(hist);
          await pause(700);
          await look('the history', /Check-in history/);
          // Scrolled down, 'Go to a month' comes in the bar too: the pill still third, the title next.
          await page.evaluate(() => { const sc = document.querySelector('[data-layer="history"] .exercise-scroll'); sc.scrollTop = sc.scrollHeight / 2; });
          await pause(500);
          if (!await page.locator('.history-to-picker').count()) r17.order.push(`${size}: the history scrolled down shows no 'Go to a month' (what this checks)`);
          const st = await stops(cdp);
          const i = st.findIndex(x => /^button: SOS: I need help/.test(x));
          r17n.order++;
          if (i < 0 || i > 2) r17.order.push(`${size} the history scrolled down: the pill is stop ${i + 1} (${st.slice(0, 4).join(' | ')})`);
        }
      } catch (e) {
        r17.order.push(`${size}${first ? ' Welcome' : ''}: ${String(e.message).split('\n')[0]}`);
      }
      for (const e of c.errors) errors.push(e);
      await c.context.close();
    }
  }));
  check(`(round 17) The SOS pill in a screen reader's order (${r17n.order} screens at 360x640 100% and 200%: the four tabs, Box Breathing, Thought Labeling, Soften and Allow, the player, Voice & sounds over it, from Meditate and from Settings, Settings, the history, scrolled down too, Welcome): among the first 3 stops, first on the page, read in the top bar of the screen on top and in no other screen, and on a screen over the tabs just before the title, which has focus`,
    r17.order.length === 0 && r17n.order >= 30, r17.order.slice(0, 6).join('; '));

  // Round 17 (r17-02): SOS over Settings, the history and Voice & sounds (from Settings and from
  // Meditate's card) leaves them under it, out of the tree and inert; Close SOS and the phone's Back
  // show them again where they were (their scroll, what was typed), with focus on the pill, no ring; a
  // sample that was playing stops as SOS opens, and the sounds with it (again as Voice & sounds
  // shows); one Back closes one screen, and focus then goes back to what opened it. Voice & sounds
  // over the player closes with the player.
  await Promise.all([[360, 640, 1], [360, 640, 2], [320, 640, 1.3], [412, 915, 0.85]].map(async ([w, h, text]) => {
    const size = `${w}x${h} ${Math.round(text * 100)}%`;
    const c = await C.openScene(browser, { id: 'q', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: '416 555 0199' }, 'ac-meditations': MEDITATIONS, 'ac-checkins': [...CHECKINS, ...OLD_CHECKINS] } } });
    await c.page.addInitScript(AF.init, AF.css);
    const s = C.sceneApi(c), page = c.page;
    const cdp = await c.context.newCDPSession(page);
    const pause = ms => page.waitForTimeout(ms);
    const touch = async (loc, wait = 700) => {
      const b = await loc.boundingBox();
      if (!b) throw new Error(`nothing to tap: ${loc}`);
      const bar = await loc.evaluate(e => (e.closest('.screen') ? document.querySelector('.app > .nav').getBoundingClientRect().top : innerHeight));
      const p = { x: b.x + b.width / 2, y: Math.min(b.y + b.height / 2, bar - 10), radiusX: 12, radiusY: 12, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await pause(60);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await pause(wait);
    };
    const phoneBack = async () => { await page.evaluate(() => window.__phone.emit('App', 'backButton', { canGoBack: false })); await pause(700); };
    const now = () => page.evaluate(() => {
      const layers = [...document.querySelectorAll('.app > .exercise-overlay')];
      const a = document.activeElement, cs = a !== document.body ? getComputedStyle(a) : null;
      return {
        layers: layers.map(e => e.dataset.layer).join(','),
        scroll: layers.map(e => Math.round(e.querySelector('.exercise-scroll')?.scrollTop ?? -1)),
        tab: Math.round(document.querySelector('.screen').scrollTop),
        under: layers.slice(0, -1).every(e => e.hasAttribute('inert') && e.getAttribute('aria-hidden') === 'true'),
        focus: a === document.body ? 'BODY' : `${a.tagName.toLowerCase()} "${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 40)}"`,
        ring: !!cs && a.matches(':focus-visible') && cs.outlineStyle !== 'none',
        playing: window.__phone.playing, sounds: window.__phone.preview, stop: !!document.querySelector('.voice-listen'),
      };
    });
    // SOS opened over `kind` as it is now, then closed by `by`: it is under SOS, out of the tree, and
    // back as it was, with focus on the pill.
    const overAndBack = async (where, kind, by, extra = async () => ({})) => {
      const before = await now(), was = await extra();
      await touch(page.locator('.sos-fab'));
      const over = await now();
      const v = await readerView(page, cdp);
      r17n.keep++;
      if (over.layers !== `${kind},sos` || !over.under || v.below.length || !/This feeling will pass/.test(over.focus)) r17.keep.push(`${size} ${where}: under SOS ${JSON.stringify({ ...over, below: v.below.slice(0, 3) })}`);
      if (by === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Close SOS' }), 900);
      const back = await now(), is = await extra();
      if (back.layers !== kind || Math.abs(back.scroll[0] - before.scroll[0]) > 1 || back.tab !== before.tab || !/SOS: I need help/.test(back.focus) || back.ring || JSON.stringify(is) !== JSON.stringify(was)) {
        r17.keep.push(`${size} ${where}, SOS closed by ${by === 'back' ? "the phone's Back" : 'Close SOS'}: ${JSON.stringify({ before: { ...before, ...was }, after: { ...back, ...is } })}`);
      }
      return { over, back };
    };
    // Then closed, one screen at a time: focus on `want`, the tab's scroll as it was, no ring.
    const closesTo = async (where, want, layers, tab) => {
      const m = await now();
      r17n.keep++;
      if (m.layers !== layers || !want.test(m.focus) || m.ring || m.tab !== tab) r17.keep.push(`${size} ${where}: ${JSON.stringify(m)}, not ${want} over '${layers}'`);
    };
    try {
      await s.load();
      await page.evaluate(() => document.fonts.ready);
      await s.phone(() => { Object.assign(window.__phone.config, { lineMs: 1e8, playLineMs: 60000, prepareLineMs: 10 }); });
      await pause(300);

      // Settings scrolled to the phone field, half a number typed in it.
      for (const by of ['button', 'back']) {
        await touch(page.getByRole('button', { name: 'Settings', exact: true }));
        const field = page.getByRole('textbox', { name: 'Phone number' });
        await field.evaluate(e => { e.scrollIntoView({ block: 'center' }); });
        await pause(250);
        await field.fill('416-555-01');
        const value = () => field.inputValue();
        await overAndBack('Settings at the phone field', 'settings', by, async () => ({ value: await value() }));
        // Once more, then the phone's Back: Settings again; again: Home, focus on Settings' button.
        await overAndBack('Settings at the phone field (again)', 'settings', 'back');
        await phoneBack();
        await closesTo(`Settings closed by the phone's Back after SOS (${by})`, /^button "Settings"/, '', 0);
      }

      // The history at an old month (the picker), and scrolled by hand.
      const hist = page.getByRole('button', { name: 'View check-in history' });
      for (const how of ['picker', 'scroll']) {
        await hist.evaluate(e => e.scrollIntoView({ block: 'center' }));
        await pause(200);
        const tab = (await now()).tab;
        await touch(hist);
        if (how === 'picker') await page.locator('#history-jump').selectOption({ index: 6 });
        else await page.evaluate(() => { const sc = document.querySelector('[data-layer="history"] .exercise-scroll'); sc.scrollTop = sc.scrollHeight * 0.4; });
        await pause(500);
        const at = (await now()).scroll[0];
        if (at < 500) r17.keep.push(`${size}: the history ${how === 'picker' ? 'at an old month' : 'scrolled'} is at ${at} (what this checks)`);
        await overAndBack(`the history (${how === 'picker' ? 'at an old month' : 'scrolled'})`, 'history', how === 'picker' ? 'button' : 'back');
        await phoneBack();
        await closesTo(`the history closed after SOS (${how})`, /View check-in history/, '', tab);
      }

      // Voice & sounds from Settings and from Meditate's card, a sample playing as SOS opens.
      for (const from of ['Settings', 'Meditate']) for (const by of ['button', 'back']) {
        const where = `Voice & sounds from ${from}`;
        if (from === 'Settings') {
          await s.tab('Home');
          await page.evaluate(() => { document.querySelector('.screen').scrollTop = 0; });
          await touch(page.getByRole('button', { name: 'Settings', exact: true }));
          await page.locator('#open-voice').evaluate(e => e.scrollIntoView({ block: 'center' }));
          await pause(200);
          await touch(page.locator('#open-voice'));
        } else {
          await s.tab('Meditate');
          await page.evaluate(() => { document.querySelector('.screen').scrollTop = 0; });
          await touch(page.locator('.voice-card'));
        }
        const jenny = page.locator('.voice-pick', { hasText: 'Jenny' });
        await jenny.evaluate(e => e.scrollIntoView({ block: 'center' }));
        await pause(200);
        await touch(jenny, 900);
        const playing = await now();
        if (!playing.playing || !playing.stop || !playing.sounds) r17.keep.push(`${size} ${where}: no sample playing before SOS (what this checks): ${JSON.stringify(playing)}`);
        const { over, back } = await overAndBack(`${where}, a sample playing`, 'voice', by);
        if (over.playing || over.stop || over.sounds || back.playing || back.stop || !back.sounds) r17.keep.push(`${size} ${where}: the sample and sounds under SOS ${JSON.stringify({ playing: over.playing, stop: over.stop, sounds: over.sounds })}, back from it ${JSON.stringify({ playing: back.playing, stop: back.stop, sounds: back.sounds })}`);
        if (from === 'Settings') {
          if (by === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Go back' }));
          await closesTo(`${where}: back from it after SOS`, /Open Voice/, 'settings', 0);
          if (by === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Go back' }));
          await closesTo(`${where}: Settings closed after SOS`, /^button "Settings"/, '', 0);
        } else {
          if (by === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Go back' }));
          await closesTo(`${where}: closed after SOS`, /Voice & sounds/, '', 0);
        }
      }

      // Settings from Meditate's 'Add API key' (at the key field), SOS over it and closed: still there;
      // the phone's Back: Meditate, focus on 'Add API key'; then Settings from Home: at its top.
      {
        await s.tab('Meditate');
        const add = page.getByRole('button', { name: 'Add API key' });
        await add.evaluate(e => e.scrollIntoView({ block: 'center' }));
        await pause(200);
        const tab = (await now()).tab;
        await touch(add, 900);
        const at = (await now()).scroll[0];
        await overAndBack("Settings from 'Add API key' (at the key field)", 'settings', 'button');
        await phoneBack();
        await closesTo("Settings from 'Add API key' closed by the phone's Back after SOS", /Add API key/, '', tab);
        await s.tab('Home');
        await page.evaluate(() => { document.querySelector('.screen').scrollTop = 0; });
        await touch(page.getByRole('button', { name: 'Settings', exact: true }), 900);
        const top = (await now()).scroll[0];
        r17n.keep++;
        if (at < 200 || top !== 0) r17.keep.push(`${size}: Settings from 'Add API key' at ${at}; then from Home at ${top}, not its top`);
        await phoneBack();
      }

      // Voice & sounds over the player: SOS closes both, as their voice cannot go on under it.
      for (const by of ['button', 'back']) {
        await s.tab('Meditate');
        const play = page.locator('.saved-med .saved-med-main', { hasText: 'Evening unwind' });
        await play.evaluate(e => e.scrollIntoView({ block: 'center' }));
        await pause(200);
        await touch(play, 900);
        await touch(page.locator('.player-voice-btn'));
        await touch(page.locator('.sos-fab'));
        const over = await now();
        if (by === 'back') await phoneBack(); else await touch(page.getByRole('button', { name: 'Close SOS' }), 900);
        r17n.keep++;
        const m = await now();
        if (over.layers !== 'sos' || over.sounds || m.layers !== '' || !/SOS: I need help/.test(m.focus) || m.ring) r17.keep.push(`${size} SOS over Voice & sounds over the player (closed by ${by}): ${JSON.stringify({ over, after: m })}`);
      }
    } catch (e) {
      r17.keep.push(`${size}: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of c.errors) errors.push(e);
    await c.context.close();
  }));
  check(`(round 17) SOS over Settings (at the phone field, a number half typed), the history (at an old month, and scrolled) and Voice & sounds (from Settings and from Meditate, a sample playing) (${r17n.keep} checks at 360x640 100% and 200%, 320x640 130%, 412x915 85%): the screen stays under SOS, inert and out of the tree; Close SOS and the phone's Back show it again with its scroll and what was typed, focus on the pill, no ring; the sample and the sounds stop as SOS opens, the sounds again as Voice & sounds shows; one Back closes one screen, then focus on what opened it; Voice & sounds over the player closes with it`,
    r17.keep.length === 0 && r17n.keep >= 100, r17.keep.slice(0, 6).join('; '));

  // Round 17 (r17-08): the check-in kept while another tab shows, and what answers, cards and badges
  // are read as, at 360x640 100% and 200%, with no check-in this week (Home offers 'Do a check-in'),
  // two older ones in the history, and practices done today.
  // - 'Do a check-in' on a check-in left at its first or its second question: focus on that question
  //   (a heading), not on '← Back'; no ring, the tab at its top. A tap on the tab bar keeps focus on
  //   its button.
  // - Each question is a heading that starts 'Question N of 3.'; the answers are named without their
  //   emoji; back at an answered question its answers say which was chosen (pressed: true for it,
  //   false for the rest), and on a question not yet answered no answer has a pressed state. SOS's
  //   'How are you now?' answers are named without their emoji too.
  // - A card done today is named 'Done today. <title> …', with no tick and no emoji in its name (Home
  //   and the Toolbox), one not done starts with its title; no emoji is read on Home (the month's
  //   chip), the Toolbox, the check-in's steps and results (its icon), the history's category pills,
  //   an exercise (the pill in its top bar) and its closing screen (the icon), SOS's 'How are you
  //   now?' or Welcome (its icon).
  const r17l = [];
  let r17ln = 0;
  const PICT = /\p{Extended_Pictographic}|\u2713/u;
  const OLDER = [10, 20].map(i => { const at = new Date(Date.now() - i * day); return { id: String(at.getTime()), at: at.toISOString(), level: 6, feeling: 'Caught in anxious thoughts', focus: ['defusion', 'grounding'] }; });
  // Each element's own node in the accessibility tree: its role, name and pressed state.
  const axOf = async (cdp, sel) => {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: sel });
    const out = [];
    for (const nodeId of nodeIds) {
      const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
      const n = nodes[0] || {};
      out.push({ role: n.role?.value, ignored: !!n.ignored, name: (n.name?.value || '').replace(/[\u00AD\u200B]/g, '').replace(/\s+/g, ' ').trim(), pressed: (n.properties || []).find(p => p.name === 'pressed')?.value.value });
    }
    return out;
  };
  // What is read with an emoji (or the tick) in it, anywhere on the page.
  const readEmoji = async cdp => (await cdp.send('Accessibility.getFullAXTree')).nodes
    .filter(n => !n.ignored && n.role?.value !== 'InlineTextBox' && PICT.test(n.name?.value || '')).map(n => `${n.role?.value} '${n.name.value.trim().slice(0, 40)}'`);
  await Promise.all([[360, 640, 1], [360, 640, 2]].map(async ([w, h, text]) => {
    const size = `${w}x${h} ${Math.round(text * 100)}%`;
    const c = await C.openScene(browser, { id: 'l', w, h, text }, { seed: { storage: { 'ac-settings': { ...C.PHONE, contactName: 'Sam', contactPhone: '416 555 0199' }, 'ac-checkins': OLDER } } });
    await c.page.addInitScript(AF.init, AF.css);
    const s = C.sceneApi(c), page = c.page;
    const cdp = await c.context.newCDPSession(page);
    const pause = ms => page.waitForTimeout(ms);
    const touch = async (loc, wait = 750) => {
      await loc.evaluate(e => e.scrollIntoView({ block: 'nearest' }));
      await pause(80);
      const b = await loc.boundingBox();
      if (!b) throw new Error(`nothing to tap: ${loc}`);
      const bar = await loc.evaluate(e => (e.closest('.screen') ? document.querySelector('.app > .nav').getBoundingClientRect().top : innerHeight));
      const p = { x: b.x + b.width / 2, y: Math.min(b.y + b.height / 2, bar - 10), radiusX: 12, radiusY: 12, force: 1, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await pause(60);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await pause(wait);
    };
    const now = () => page.evaluate(() => {
      const a = document.activeElement, cs = a !== document.body ? getComputedStyle(a) : null;
      return {
        focus: a === document.body ? 'BODY' : `${a.tagName.toLowerCase()}${a.classList.contains('q-text') ? '.q-text' : ''} "${(a.getAttribute('aria-label') || a.textContent || '').trim().replace(/[\u00AD\u200B]/g, '').slice(0, 60)}"`,
        heading: a !== document.body && a.getAttribute('role') === 'heading',
        ring: !!cs && a.matches(':focus-visible') && cs.outlineStyle !== 'none', scroll: Math.round(document.querySelector('.screen').scrollTop),
      };
    });
    const noEmoji = async where => {
      const e = await readEmoji(cdp);
      r17ln++;
      if (e.length) r17l.push(`${size} ${where}: read with an emoji: ${e.slice(0, 3).join(', ')}`);
    };
    const Q = ['Right now, I feel…', "What's showing up most?", 'What I need most right now…'];
    // The question's heading, and its answers: named without emoji, pressed as `chosen` says (the
    // index of the chosen one, or null for none pressed).
    const question = async (where, i, chosen) => {
      const [hd] = await axOf(cdp, '.q-text');
      const answers = await axOf(cdp, '.options-stack .option-btn');
      const words = await page.locator('.options-stack .option-text').allTextContents();
      r17ln++;
      if (!hd || hd.role !== 'heading' || hd.name !== `Question ${i + 1} of 3. ${Q[i]}`) r17l.push(`${size} ${where}: the question is read as ${JSON.stringify(hd)}`);
      const bad = answers.filter((a, k) => a.name !== words[k] || PICT.test(a.name) || (chosen === null ? a.pressed !== undefined : a.pressed !== String(k === chosen)));
      if (answers.length < 4 || bad.length) r17l.push(`${size} ${where}: the answers are read as ${JSON.stringify(bad.length ? bad : answers)}`);
    };
    // Focus on the question `i` after 'Do a check-in' (a heading), no ring, the tab at its top.
    const onQuestion = async (where, i) => {
      const m = await now();
      r17ln++;
      if (!m.focus.startsWith(`div.q-text "Question ${i + 1} of 3. ${Q[i]}`) || !m.heading || m.ring || m.scroll !== 0) r17l.push(`${size} ${where}: ${JSON.stringify(m)}`);
    };
    // The practices' cards: one done today named 'Done today. <title> …', one not done '<title> …';
    // with no tick or emoji in either. How many were done.
    const cards = async where => {
      const dom = await page.locator('.exercise-card').evaluateAll(cs => cs.map(c => ({ done: !!c.querySelector('.exercise-card-tick'), title: c.querySelector('.exercise-card-title').lastChild.textContent.replace(/[\u00AD\u200B]/g, '') })));
      const ax = await axOf(cdp, '.exercise-card');
      dom.forEach((d, k) => {
        const name = ax[k]?.name || '';
        r17ln++;
        if (!name.startsWith(d.done ? `Done today. ${d.title}` : d.title) || PICT.test(name)) r17l.push(`${size} ${where}: the card ${d.title}${d.done ? ' (done)' : ''} is read as '${name.slice(0, 70)}'`);
      });
      return dom.filter(d => d.done).length;
    };
    try {
      await s.load();
      // Practices done today, as the page counts the day.
      await page.evaluate(() => {
        const d = new Date(), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        localStorage.setItem('ac-history', JSON.stringify({ [k]: ['physiological-sigh', '4-7-8', 'box-breathing', 'soften-allow', '5-4-3-2-1', 'leaves-on-stream', 'body-scan'] }));
      });
      await page.reload();
      await page.waitForSelector('.app');
      await page.evaluate(() => document.fonts.ready);
      await pause(400);
      await cards('Home');
      if (!await page.locator('.streak-chip').count()) r17l.push(`${size}: Home shows no month's chip (what this checks)`);
      await noEmoji('Home');
      await touch(page.locator('.nav-tab', { hasText: 'Toolbox' }));
      const done = await cards('the Toolbox');
      if (done < 5) r17l.push(`${size}: the Toolbox shows ${done} cards done today, not the 7 seeded`);
      await noEmoji('the Toolbox');

      // The check-in: the first question, a first visit.
      await touch(page.locator('.nav-tab', { hasText: 'Check-In' }));
      await noEmoji('the check-in\'s level');
      await touch(page.getByRole('button', { name: 'Continue', exact: true }));
      await question('the first question', 0, null);
      await noEmoji('the first question');
      // Left there by the tab bar; 'Do a check-in': the same question, with focus.
      await touch(page.locator('.nav-tab', { hasText: 'Home' }));
      await touch(page.getByRole('button', { name: 'Do a check-in' }), 900);
      await onQuestion("'Do a check-in', the check-in left at its first question", 0);
      await question("the first question, after 'Do a check-in'", 0, null);
      await touch(page.locator('.options-stack .option-btn').nth(1), 900);
      await question('the second question', 1, null);
      // '← Back': the first question's answers say which was chosen.
      await touch(page.getByRole('button', { name: 'Back', exact: true }), 900);
      await question("the first question after '← Back'", 0, 1);
      await touch(page.locator('.options-stack .option-btn').nth(1), 900);
      await question('the second question again', 1, null);
      // Left at the second question; 'Do a check-in': it, with focus.
      await touch(page.locator('.nav-tab', { hasText: 'Home' }));
      await touch(page.getByRole('button', { name: 'Do a check-in' }), 900);
      await onQuestion("'Do a check-in', the check-in left at its second question", 1);
      // Left again; back by the tab bar: focus stays on its button.
      await touch(page.locator('.nav-tab', { hasText: 'Home' }));
      await touch(page.locator('.nav-tab', { hasText: 'Check-In' }));
      const m = await now();
      r17ln++;
      if (!/^button "Check-In/.test(m.focus) || m.ring) r17l.push(`${size}: back to the kept check-in by the tab bar, focus on ${JSON.stringify(m)}`);
      await question('the second question, back by the tab bar', 1, null);
      await touch(page.locator('.options-stack .option-btn').nth(0), 900);
      await question('the third question', 2, null);
      await touch(page.locator('.options-stack .option-btn').nth(0), 900);
      await page.locator('.results-wrap').waitFor();
      await noEmoji("the check-in's results");

      // The history's category pills.
      await touch(page.locator('.nav-tab', { hasText: 'Home' }));
      await touch(page.getByRole('button', { name: 'View check-in history' }));
      const pills = await page.locator('.history-item .badge-cat').count();
      const st = await stops(cdp);
      r17ln++;
      if (!pills || !st.some(x => /^text: Defuse$/i.test(x))) r17l.push(`${size}: the history's pills (${pills}) are not read as 'Defuse': ${JSON.stringify(st.filter(x => /Defuse/i.test(x)).slice(0, 3))}`);
      await noEmoji('the history');
      await touch(page.getByRole('button', { name: 'Go back' }));

      // An exercise's top bar, and its closing screen.
      await touch(page.locator('.nav-tab', { hasText: 'Toolbox' }));
      await touch(page.locator('.toolbox-list .exercise-card').filter({ has: page.locator('.exercise-card-title', { hasText: 'Name the Story' }) }).first(), 900);
      const bar = (await stops(cdp)).slice(0, 4);
      r17ln++;
      if (!bar.some(x => /^text: Defuse$/i.test(x))) r17l.push(`${size}: Name the Story's top bar is read as ${JSON.stringify(bar)}`);
      await noEmoji('Name the Story');
      await page.locator('.exercise-modal .label-input').fill("I'm not good enough");
      await pause(300);
      await touch(page.getByRole('button', { name: 'I practiced the phrase' }), 900);
      await page.locator('.exercise-modal .completion-screen').waitFor();
      await noEmoji("Name the Story's closing screen");
      await touch(page.getByRole('button', { name: 'Finish', exact: true }));

      // SOS's 'How are you now?'.
      await touch(page.locator('.sos-fab'), 900);
      await touch(page.getByRole('button', { name: 'Skip breathing' }));
      for (let i = 0; i < 5; i++) await touch(page.getByRole('button', { name: 'Next', exact: true }));
      await touch(page.getByRole('button', { name: 'Continue', exact: true }), 900);
      const how = await axOf(cdp, '.sos-options .option-btn');
      r17ln++;
      if (JSON.stringify(how.map(a => [a.name, a.pressed ?? null])) !== JSON.stringify([['A little calmer', null], ['About the same — go again', null], ["I'm still really struggling", null]])) r17l.push(`${size}: SOS's answers are read as ${JSON.stringify(how)}`);
      await noEmoji("SOS's 'How are you now?'");
    } catch (e) {
      r17l.push(`${size}: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of c.errors) errors.push(e);
    await c.context.close();
    // Welcome, on a first start: its icon is not read.
    const f = await C.openScene(browser, { id: 'l', w, h, text }, { seed: { storage: {} } });
    try {
      const fs2 = C.sceneApi(f);
      const fcdp = await f.context.newCDPSession(f.page);
      await fs2.load();
      await f.page.waitForTimeout(400);
      const e = await readEmoji(fcdp);
      r17ln++;
      if (!await f.page.locator('.welcome-icon').count() || e.length) r17l.push(`${size} Welcome: read with an emoji: ${e.join(', ')}`);
    } catch (e) {
      r17l.push(`${size} Welcome: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of f.errors) errors.push(e);
    await f.context.close();
  }));
  check(`(round 17) The check-in kept, and answers, cards and pills, for a screen reader (${r17ln} checks at 360x640 100% and 200%): 'Do a check-in' on a check-in left at its first or second question puts focus on that question (a heading), no ring, the tab at its top, and a tap on the tab bar keeps it on its button; each question is read 'Question N of 3. …', its answers without their emoji, and back at an answered question with the chosen one pressed and the rest not (none pressed on a first visit); SOS's answers without emoji; a card done today read 'Done today. <title> …', with no tick or emoji; no emoji read on Home, the Toolbox, the check-in, its results, the history's pills, an exercise's top bar and closing screen, SOS's 'How are you now?' or Welcome`,
    r17l.length === 0 && r17ln >= 60, r17l.slice(0, 6).join('; '));

  // Round 17 (r17-03): focus put back quietly (no ring) after typing and the phone's Back stays quiet
  // when the app goes to the background and comes back (another app, the lock screen), which takes
  // focus from the page and gives it back. In a browser with a window (headed: under xvfb-run where
  // there is no display), as only there does the page lose focus; a keyboard's Tab afterwards still
  // shows rings.
  const away = await appSwitch();
  if (away === null) console.log("NOTE  (round 17) the app going to the background and back: skipped, as there is no display and no xvfb-run to run a browser with a window");
  else for (const r of away) results.push(r);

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
