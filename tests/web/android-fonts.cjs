// The fonts an Android phone draws the app in, for checks whose outcome depends on how wide and how
// tall the words are: Roboto for the app's sans-serif (system-ui), in the weights Android has
// (100, 300, 400, 500, 700, 900), and Noto Serif for its serif (Android maps Georgia and Times New
// Roman to serif, which is Noto Serif), in its Regular and Bold. From @fontsource (devDependencies),
// Latin only, put in the page as it loads, before the app's own styles are worked out.
//
//   await page.addInitScript(ANDROID_FONTS.init, ANDROID_FONTS.css);
//   ... await page.evaluate(() => document.fonts.ready);
const fs = require('fs');
const path = require('path');

const FILES = path.join(__dirname, '..', '..', 'node_modules', '@fontsource');
const face = (family, pkg, file, weight) =>
  `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:block;` +
  `src:url(data:font/woff2;base64,${fs.readFileSync(path.join(FILES, pkg, 'files', file)).toString('base64')}) format('woff2');}`;

let css = '';
for (const w of [100, 300, 400, 500, 700, 900]) css += face('Android Roboto', 'roboto', `roboto-latin-${w}-normal.woff2`, w);
for (const w of [400, 700]) css += face('Android Noto Serif', 'noto-serif', `noto-serif-latin-${w}-normal.woff2`, w);
css += ":root{--font-sans:'Android Roboto' !important;--font-serif:'Android Noto Serif' !important;}" +
  "body,button,input,select,textarea{font-family:'Android Roboto'}";

// Runs in the page: adds the fonts as soon as there is a <head>, ahead of the app's style sheet.
function init(css) {
  const add = () => {
    const s = document.createElement('style');
    s.dataset.androidFonts = '';
    s.textContent = css;
    document.head.prepend(s);
  };
  if (document.head) add();
  else new MutationObserver((_, o) => { if (document.head) { o.disconnect(); add(); } }).observe(document.documentElement || document, { childList: true, subtree: true });
}

module.exports = { css, init };
