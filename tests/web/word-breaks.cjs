// How the words of some elements break across lines, as laid out: for the checks that no word is
// split without a hyphen ('Physiologic|al', 'decomp|ress.', 'presence|.').
//
//   const { breaks } = require('./word-breaks.cjs');
//   for (const b of await page.evaluate(breaks, '.home-greeting, .featured-title')) ...
//
// Runs in the page. For each word (a run of characters with no space) of the elements matched that
// is on more than one line: where it breaks ('|'), with '-|' where a hyphen is drawn there (a box of
// the next character's at the end of the line before: a soft hyphen taken, or the browser's own);
// `bare`, a break with no hyphen drawn and not after a dash or '/'; `slash`, a break at a place the
// app made after a '/' ('Before/' over 'After': a zero-width space, U+200B, after the '/', which is
// left out of `shown`, as soft hyphens are); `fits`, a word hyphenated or broken at such a place that
// would have fitted whole on a line of its own; the element's line width; and the element's class.
function breaks(sel) {
  const out = [];
  const range = document.createRange();
  for (const el of document.querySelectorAll(sel)) {
    if (!el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    const line = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (tw.nextNode()) {
      const n = tw.currentNode;
      for (const m of n.textContent.matchAll(/\S+/g)) {
        let prev = null, shown = '', bare = false, hyphen = false, slash = false;
        for (let i = 0; i < m[0].length; i++) {
          range.setStart(n, m.index + i);
          range.setEnd(n, m.index + i + 1);
          const rs = [...range.getClientRects()].filter(r => r.height > 0);
          const r = rs[rs.length - 1];
          if (r && prev !== null && r.top > prev + r.height / 2) {
            const drawn = m[0][i - 1] === '\u00AD' || rs.some(x => x.width > 0 && Math.abs(x.top - prev) < 1);
            const made = m[0][i - 1] === '\u200B' && m[0][i - 2] === '/';
            if (drawn) hyphen = true;
            else if (made) slash = true;
            else if (!/[-–—/]/.test(m[0][i - 1])) bare = true;
            shown += drawn ? '-|' : '|';
          }
          if (m[0][i] !== '\u00AD' && m[0][i] !== '\u200B') shown += m[0][i];
          if (r) prev = r.top;
        }
        if (!shown.includes('|')) continue;
        let fits = false;
        if (hyphen || slash) {
          const probe = document.createElement('span');
          probe.style.cssText = 'position: absolute; visibility: hidden; white-space: nowrap';
          probe.textContent = m[0].replace(/[\u00AD\u200B]/g, '');
          el.appendChild(probe);
          fits = probe.getBoundingClientRect().width <= line;
          probe.remove();
        }
        out.push({ shown, bare, slash, fits, line: Math.round(line), cls: String(el.className) });
      }
    }
  }
  return out;
}

module.exports = { breaks };
