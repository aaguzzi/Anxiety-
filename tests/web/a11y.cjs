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
