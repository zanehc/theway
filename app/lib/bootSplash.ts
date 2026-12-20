// Loading screen shown while the app starts, continuing the native splash without a visible seam.
//
// Sequence in the app: native splash (assets/splash*.png) -> #boot-splash, drawn by the web page at
// exactly the same size and position, plus a progress bar -> first screen (300ms fade).
// In a browser the same loading screen covers the first load instead of a blank page.
//
// The screen leaves when the session check (root.tsx) and the first screen's own data are done,
// or after BOOT_SPLASH_TIMEOUT_MS at the latest. Pages that show their own UI right away
// (login, OAuth callback, legal pages) skip it.

export const BOOT_SPLASH_TIMEOUT_MS = 4500;

const SKIP_PREFIXES = [
  "/login",
  "/auth",
  "/forgot-password",
  "/privacy",
  "/terms",
  "/account-deletion",
];

export function isSplashRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return true;
  return !SKIP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Only the home screen reports its own readiness; other screens wait for the session check. */
export function needsPageReady(pathname: string | null | undefined): boolean {
  return pathname === "/";
}

/**
 * Inline <head> script: decides before the first paint whether the loading screen is shown,
 * so skipped pages never flash it. ES5 for old WebViews.
 */
export const bootSplashScript = `(function(){var r=document.documentElement,p=location.pathname||"/",s=${JSON.stringify(
  SKIP_PREFIXES
)};for(var i=0;i<s.length;i++){if(p===s[i]||p.indexOf(s[i]+"/")===0){r.setAttribute("data-boot-splash","off");return;}}
if(/Android.*IeumCafeApp/.test(navigator.userAgent))r.setAttribute("data-boot-splash","android");})();`;

let authReady = false;
let pageReady = false;
let timedOut = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  for (const fn of Array.from(listeners)) fn();
};

export function isBootReady(): boolean {
  return timedOut || (authReady && pageReady);
}

export function startBootSplashTimer(ms = BOOT_SPLASH_TIMEOUT_MS): void {
  if (timer !== null || isBootReady()) return;
  timer = setTimeout(() => {
    timer = null;
    if (timedOut) return;
    timedOut = true;
    emit();
  }, ms);
}

function clearTimerIfDone(): void {
  if (isBootReady() && timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

export function markAuthReady(): void {
  if (authReady) return;
  authReady = true;
  clearTimerIfDone();
  emit();
}

export function markPageReady(): void {
  if (pageReady) return;
  pageReady = true;
  clearTimerIfDone();
  emit();
}

export function subscribeBootReady(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
