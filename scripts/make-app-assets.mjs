/* eslint-env node */
// Renders the source images for the native app icon and splash screen into assets/.
// `npm run cap:assets` runs this and then lets @capacitor/assets cut every iOS/Android size.
//
// Inputs:  assets/logo-mark.svg (brown symbol mark from the church logo guideline)
//          public/fonts/Paperlogy-7Bold.woff2 (the app's own typeface, for the "이음카페" wordmark)
// Needs Google Chrome for rendering; set CHROME to its binary if it is not in the default place.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const chrome =
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// Brand colors from the logo guideline. The sub color is used on dark backgrounds,
// where the main brown is too dark to read.
const BROWN = '#9F5423';
const BROWN_ON_DARK = '#C48A54';
// Page backgrounds of the light / dark themes (--c-surface-soft in app/tailwind.css),
// so the splash blends into the first screen.
const LIGHT_BG = '#f8f8f8';
const DARK_BG = '#181818';

const markSvg = readFileSync(join(root, 'assets/logo-mark.svg'), 'utf8')
  .replace(/<\?xml[^>]*\?>/, '')
  .replace(/<!--[\s\S]*?-->/, '')
  .replace(/fill="#[0-9A-Fa-f]{6}"/, 'fill="currentColor"');
const fontBase64 = readFileSync(join(root, 'public/fonts/Paperlogy-7Bold.woff2')).toString('base64');

/**
 * @param {object} o
 * @param {number} o.size        canvas width and height in px
 * @param {string} o.background  CSS color, or 'transparent'
 * @param {string} o.color       color of the mark and text
 * @param {number} o.markWidth   width of the mark in px (0 = no mark)
 * @param {string} [o.text]      wordmark shown under the mark
 * @param {number} [o.lift]      px to move the content up; a triangle looks low when centered by its box
 */
function page({ size, background, color, markWidth, text, lift = 0 }) {
  return `<!doctype html><meta charset="utf-8"><style>
    @font-face { font-family: Paperlogy; font-weight: 700;
      src: url(data:font/woff2;base64,${fontBase64}) format('woff2'); }
    html, body { margin: 0; width: ${size}px; height: ${size}px; background: ${background}; }
    body { display: flex; flex-direction: column; align-items: center; justify-content: center;
      color: ${color}; transform: translateY(-${lift}px); }
    svg { width: ${markWidth}px; display: block; }
    p { margin: ${Math.round(markWidth * 0.2)}px 0 0; font: 700 ${Math.round(markWidth * 0.3)}px Paperlogy;
      letter-spacing: 0.04em; line-height: 1; }
  </style>${markWidth ? markSvg : ''}${text ? `<p>${text}</p>` : ''}`;
}

const images = {
  // iOS app icon (and the legacy Android icon): mark only, the name is shown under the icon.
  'icon-only.png': { size: 1024, background: '#ffffff', color: BROWN, markWidth: 640, lift: 30 },
  // Android adaptive icon: the launcher masks the foreground, so the mark stays inside the
  // central safe circle (61% of the canvas).
  'icon-foreground.png': { size: 1024, background: 'transparent', color: BROWN, markWidth: 460, lift: 20 },
  'icon-background.png': { size: 1024, background: '#ffffff', color: BROWN, markWidth: 0 },
  // Splash screens are cropped to each screen from the center, so the content stays small.
  'splash.png': { size: 2732, background: LIGHT_BG, color: BROWN, markWidth: 520, text: '이음카페' },
  'splash-dark.png': { size: 2732, background: DARK_BG, color: BROWN_ON_DARK, markWidth: 520, text: '이음카페' },
};

const work = mkdtempSync(join(tmpdir(), 'app-assets-'));
try {
  for (const [name, options] of Object.entries(images)) {
    const html = join(work, `${name}.html`);
    writeFileSync(html, page(options));
    execFileSync(
      chrome,
      [
        '--headless=new',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        `--window-size=${options.size},${options.size}`,
        '--default-background-color=00000000',
        '--virtual-time-budget=2000',
        `--screenshot=${join(root, 'assets', name)}`,
        pathToFileURL(html).href,
      ],
      { stdio: 'ignore' },
    );
    console.log(`assets/${name}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
