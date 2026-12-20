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

const BROWN = '#9F5423';
const splashCss = readFileSync(join(root, 'app/boot-splash.css'), 'utf8');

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

function iconPage({ size, background, markWidth, lift = 0 }) {
  return `<!doctype html><style>
    html, body { margin: 0; width: ${size}px; height: ${size}px; background: ${background}; }
    body { display: flex; align-items: center; justify-content: center;
      color: ${BROWN}; transform: translateY(-${lift}px); }
    svg { width: ${markWidth}px; display: block; }
  </style>${markWidth ? markSvg : ''}`;
}

function splashPage({ theme, part }) {
  const identity = `<div class="bs-mark">${markSvg}</div>
    <p class="bs-church">길을여는교회</p><p class="bs-cafe">이음카페</p>`;
  const message = `<div class="bs-message"><p class="bs-tag">${TAGLINE}</p><p class="bs-sub">${SUBLINE}</p></div>`;
  // Android positions the two parts independently, at 4 pixels per dp.
  const androidCss = `
    [data-theme] .boot-splash { background: transparent; }
    body .bs-stage { transform: none; }
    .bs-stage .bs-message { margin-top: 0; }
    .bs-stage .bs-sub { font-size: 54px; }`;
  return `<!doctype html><html lang="ko" data-theme="${theme}"><meta charset="utf-8">
    <style>${fonts}
      html, body { margin: 0; height: 100%; overflow: hidden; }
      ${splashCss}
      body .bs-stage { --u: 1px; }
      ${part ? androidCss : ''}
    </style>
    <body class="boot-splash"><div class="bs-stage">
      ${part === 'branding' ? '' : identity}
      ${part === 'icon' ? '' : message}
    </div></body></html>`;
}

const images = {
  // iOS app icon (and the legacy Android icon): mark only, the name is shown under the icon.
  'icon-only.png': { size: 1024, background: '#ffffff', markWidth: 640, lift: 30 },
  // Android adaptive icon: the launcher masks the foreground, so the mark stays inside the
  // central safe circle (61% of the canvas).
  'icon-foreground.png': { size: 1024, background: 'transparent', markWidth: 460, lift: 20 },
  'icon-background.png': { size: 1024, background: '#ffffff', markWidth: 0 },
  'splash.png': { size: 2732, theme: 'light' },
  'splash-dark.png': { size: 2732, theme: 'dark' },
};

const androidRes = join(root, 'android/app/src/main/res');
const work = mkdtempSync(join(tmpdir(), 'app-assets-'));
try {
  const outputs = Object.entries(images).map(([name, options]) => [join(root, 'assets', name), options]);
  for (const [directory, theme] of [
    ['drawable-xxxhdpi', 'light'],
    ['drawable-night-xxxhdpi', 'dark'],
  ]) {
    // The center icon is 288dp with a 192dp circular safe area. The bottom image is 200x80dp.
    outputs.push([join(androidRes, directory, 'splash_icon.png'), { size: 1152, theme, part: 'icon' }]);
    outputs.push([join(androidRes, directory, 'splash_branding.png'), { size: 800, height: 320, theme, part: 'branding' }]);
  }
  for (const [output, options] of outputs) {
    mkdirSync(dirname(output), { recursive: true });
    const html = join(work, 'asset.html');
    writeFileSync(html, options.theme ? splashPage(options) : iconPage(options));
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
