import { useEffect } from "react";
import { APP_URL_SCHEME, hasPlugin } from "~/lib/native";

const HANDLED_LAUNCH_URL_KEY = "theway-handled-launch-url";

/** com.theway.cafe://auth/callback?code=... -> /auth/callback?code=... (null for anything else). */
function toAppPath(url: string): string | null {
  const prefix = `${APP_URL_SCHEME}://`;
  if (!url.startsWith(prefix)) return null;
  const path = "/" + url.slice(prefix.length);
  return path.startsWith("/auth/callback") ? path : null;
}

async function openFromAppUrl(url: string) {
  const path = toAppPath(url);
  if (!path) return;
  if (hasPlugin("Browser")) {
    const { Browser } = await import("@capacitor/browser");
    await Browser.close().catch(() => {});
  }
  // A full load: /auth/callback reads the code from the URL on mount.
  window.location.replace(path);
}

/** Closes the top-most modal the same way the Esc key does (see useDialog). */
function closeOpenDialog(): boolean {
  if (!document.querySelector('[aria-modal="true"]')) return false;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  return true;
}

/**
 * App-shell glue that has no UI: OAuth return links and the Android back button.
 * Renders nothing and does nothing in ordinary browsers.
 */
export function NativeBridge() {
  useEffect(() => {
    if (!hasPlugin("App")) return;

    let cancelled = false;
    const removers: Array<() => void> = [];

    (async () => {
      const { App } = await import("@capacitor/app");
      if (cancelled) return;

      // The app was already running when the login page sent the user back.
      const urlOpen = await App.addListener("appUrlOpen", ({ url }) => {
        openFromAppUrl(url);
      });
      removers.push(() => urlOpen.remove());

      // The OS killed the app while the login page was open, then started it with the link.
      // The launch URL stays the same for the whole run, so handle it only once.
      const launch = await App.getLaunchUrl();
      let handled: string | null = null;
      try { handled = sessionStorage.getItem(HANDLED_LAUNCH_URL_KEY); } catch { /* storage unavailable */ }
      if (launch?.url && launch.url !== handled) {
        try { sessionStorage.setItem(HANDLED_LAUNCH_URL_KEY, launch.url); } catch { /* storage unavailable */ }
        openFromAppUrl(launch.url);
      }

      // Android back button: close a modal, else go back, else leave the app from the home screen.
      const back = await App.addListener("backButton", ({ canGoBack }) => {
        if (closeOpenDialog()) return;
        if (canGoBack && window.location.pathname !== "/") {
          window.history.back();
        } else {
          App.exitApp();
        }
      });
      removers.push(() => back.remove());
    })();

    return () => {
      cancelled = true;
      removers.forEach((remove) => remove());
    };
  }, []);

  return null;
}
