/* eslint-env node */
// Renders the source images for the native app icon and splash screen into assets/.
// `npm run cap:assets` runs this and then lets @capacitor/assets cut every iOS/Android size.
//
// Inputs:  assets/logo-mark.svg (brown symbol mark from the church logo guideline)
//          public/fonts/Paperlogy-7Bold.woff2, -5Medium.woff2 (the app's own typeface, for the splash text)
// Needs Google Chrome for rendering; set CHROME to its binary if it is not in the default place.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

// Marketing line on the splash: ordering ahead means less waiting in line after the
// service and more time with each other. The cafe's name 이음 means "connecting".
const TAGLINE = '줄은 짧게, 교제는 길게';
const SUBLINE = '미리 주문하고, 준비되면 알림으로';

const markSvg = readFileSync(join(root, 'assets/logo-mark.svg'), 'utf8')
  .replace(/<\?xml[^>]*\?>/, '')
  .replace(/<!--[\s\S]*?-->/, '')
  .replace(/fill="#[0-9A-Fa-f]{6}"/, 'fill="currentColor"');
const font = (file, weight) =>
  `@font-face { font-family: Paperlogy; font-weight: ${weight}; src: url(data:font/woff2;base64,${readFileSync(
    join(root, 'public/fonts', file),
  ).toString('base64')}) format('woff2'); }`;
const fonts = font('Paperlogy-7Bold.woff2', 700) + font('Paperlogy-5Medium.woff2', 500);

/**
 * @param {object} o
 * @param {number} o.size        canvas width (and height unless o.height is set) in px
 * @param {number} [o.height]    canvas height in px
 * @param {string} o.background  CSS color, or 'transparent'
 * @param {string} o.color       color of the mark and text
 * @param {string} [o.muted]     color of the secondary text
 * @param {number} o.markWidth   width of the mark in px (0 = no mark)
 * @param {'splash'|'branding'} [o.text] splash: cafe name, tagline and church name around the mark;
 *                               branding: the tagline alone (Android 12+ branding image)
 * @param {number} [o.lift]      px to move the content up; a triangle looks low when centered by its box
 */
function page({ size, height = size, background, color, muted = color, markWidth, text, lift = 0 }) {
  const m = markWidth;
  let body = markWidth ? markSvg : '';
  let css = '';
  if (text === 'splash') {
    body += `<p class="cafe">이음카페</p><p class="tag">${TAGLINE}</p><p class="sub">${SUBLINE}</p>
      <p class="church">길을여는교회</p>`;
    css = `
      .cafe { margin-top: ${Math.round(m * 0.17)}px; font: 700 ${Math.round(m * 0.3)}px Paperlogy; letter-spacing: 0.06em; }
      .tag { margin-top: ${Math.round(m * 0.2)}px; font: 700 ${Math.round(m * 0.15)}px Paperlogy; color: ${muted}; }
      .sub { margin-top: ${Math.round(m * 0.06)}px; font: 500 ${Math.round(m * 0.1)}px Paperlogy; color: ${muted}; opacity: 0.75; }
      .church { position: absolute; bottom: ${Math.round(height * 0.085)}px; left: 0; right: 0; text-align: center;
        font: 700 ${Math.round(m * 0.11)}px Paperlogy; letter-spacing: 0.12em; opacity: 0.85; }`;
  } else if (text === 'branding') {
    body += `<p class="tag">${TAGLINE}</p>`;
    css = `.tag { font: 700 ${Math.round(height * 0.26)}px Paperlogy; }`;
  }
  return `<!doctype html><meta charset="utf-8"><style>${fonts}
    html, body { margin: 0; width: ${size}px; height: ${height}px; background: ${background}; }
    body { display: flex; flex-direction: column; align-items: center; justify-content: center;
      color: ${color}; transform: translateY(-${lift}px); }
    svg { width: ${markWidth}px; display: block; }
    p { margin: 0; line-height: 1.2; white-space: nowrap; }${css}
  </style>${body}`;
}

// Secondary text: a softer brown that still reads on each background.
const MUTED = '#6E4A33';
const MUTED_ON_DARK = '#D9C2AC';

const images = {
  // iOS app icon (and the legacy Android icon): mark only, the name is shown under the icon.
  'icon-only.png': { size: 1024, background: '#ffffff', color: BROWN, markWidth: 640, lift: 30 },
  // Android adaptive icon: the launcher masks the foreground, so the mark stays inside the
  // central safe circle (61% of the canvas).
  'icon-foreground.png': { size: 1024, background: 'transparent', color: BROWN, markWidth: 460, lift: 20 },
  'icon-background.png': { size: 1024, background: '#ffffff', color: BROWN, markWidth: 0 },
  // Splash screens are cropped to each screen from the center (a portrait phone shows about the
  // middle 1200px of the width), so the content stays inside that band.
  'splash.png': {
    size: 2732, background: LIGHT_BG, color: BROWN, muted: MUTED, markWidth: 480, text: 'splash', lift: 60,
  },
  'splash-dark.png': {
    size: 2732, background: DARK_BG, color: BROWN_ON_DARK, muted: MUTED_ON_DARK, markWidth: 480, text: 'splash',
    lift: 60,
  },
};

// Android 12+ draws its own splash: the mark (vector res/drawable/splash_icon.xml) on a plain color,
// with no room for text, so the tagline goes in the branding image at the bottom
// (200x80dp at xxxhdpi, only read from values-v31).
const androidRes = join(root, 'android/app/src/main/res');
const branding = { size: 800, height: 320, background: 'transparent', markWidth: 0, text: 'branding' };
const work = mkdtempSync(join(tmpdir(), 'app-assets-'));
try {
  const outputs = Object.entries(images).map(([name, options]) => [join(root, 'assets', name), options]);
  for (const [directory, muted] of [
    ['drawable-xxxhdpi', MUTED],
    ['drawable-night-xxxhdpi', MUTED_ON_DARK],
  ]) {
    outputs.push([join(androidRes, directory, 'splash_branding.png'), { ...branding, color: muted }]);
  }
  for (const [output, options] of outputs) {
    mkdirSync(dirname(output), { recursive: true });
    const html = join(work, 'asset.html');
    writeFileSync(html, page(options));
    execFileSync(
      chrome,
      [
        '--headless=new',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        `--window-size=${options.size},${options.height ?? options.size}`,
        '--default-background-color=00000000',
        '--virtual-time-budget=2000',
        `--screenshot=${output}`,
        pathToFileURL(html).href,
      ],
      { stdio: 'ignore' },
    );
    console.log(output);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
