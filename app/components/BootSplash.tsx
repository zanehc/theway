import { useEffect, useState } from "react";
import { useLocation } from "@remix-run/react";
import markSvgSource from "../../assets/logo-mark.svg?raw";
import {
  isBootReady,
  isSplashRoute,
  markPageReady,
  needsPageReady,
  startBootSplashTimer,
  subscribeBootReady,
} from "~/lib/bootSplash";
import { hasPlugin, nativePlatform } from "~/lib/native";

// The church symbol mark, colored by the theme (currentColor) like the native splash image.
const markSvg = markSvgSource
  .replace(/<\?xml[^>]*\?>/, "")
  .replace(/<!--[\s\S]*?-->/, "")
  .replace(/fill="#[0-9A-Fa-f]{6}"/, 'fill="currentColor"')
  .replace("<svg ", '<svg aria-hidden="true" focusable="false" ');

/** Waits for the splash text's web fonts (preloaded in root.tsx), but never longer than 800ms. */
function fontsReady(): Promise<void> {
  const ready = document.fonts?.ready?.then(() => undefined) ?? Promise.resolve();
  return Promise.race([ready, new Promise<void>((resolve) => setTimeout(resolve, 800))]);
}

/**
 * Hands over from the native splash to this screen. On iOS both show the same picture at the same
 * place, so the native one is removed instantly; Android 12+ draws its own system splash (mark only),
 * so it cross-fades instead. Older app builds hide their splash by themselves after 1.2s.
 */
async function hideNativeSplash(onSplashRoute: boolean) {
  if (!hasPlugin("SplashScreen")) return;
  try {
    const { SplashScreen } = await import("@capacitor/splash-screen");
    const seamless = onSplashRoute && nativePlatform() === "ios";
    await SplashScreen.hide({ fadeOutDuration: seamless ? 0 : 200 });
  } catch {
    // The native splash also hides itself after launchShowDuration.
  }
}

/**
 * Loading screen between the native splash and the first screen (see app/lib/bootSplash.ts).
 * Rendered on the server so it is on screen from the first paint, before any script runs.
 */
export function BootSplash() {
  const { pathname } = useLocation();
  const [phase, setPhase] = useState<"show" | "leaving" | "gone">("show");

  // Only the first page load gets the loading screen; later navigations keep it gone.
  useEffect(() => {
    const onSplashRoute = isSplashRoute(window.location.pathname);
    let cancelled = false;

    fontsReady().then(() => {
      if (cancelled) return;
      requestAnimationFrame(() => requestAnimationFrame(() => hideNativeSplash(onSplashRoute)));
    });

    if (!onSplashRoute) {
      setPhase("gone");
      return () => {
        cancelled = true;
      };
    }

    if (!needsPageReady(window.location.pathname)) markPageReady();
    startBootSplashTimer();

    let raf1 = 0;
    let raf2 = 0;
    let doneTimer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setPhase((current) => (current === "show" ? "leaving" : current));
          doneTimer = setTimeout(() => setPhase("gone"), 320);
        });
      });
    };

    let unsubscribe: (() => void) | null = null;
    if (isBootReady()) {
      finish();
    } else {
      unsubscribe = subscribeBootReady(() => {
        if (!isBootReady()) return;
        unsubscribe?.();
        unsubscribe = null;
        finish();
      });
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (doneTimer) clearTimeout(doneTimer);
    };
  }, []);

  // The user moved on (e.g. tapped through) before the first screen reported ready.
  useEffect(() => {
    if (phase === "show" && !needsPageReady(pathname)) markPageReady();
  }, [pathname, phase]);

  if (phase === "gone") return null;

  return (
    <div
      id="boot-splash"
      className={`boot-splash${phase === "leaving" ? " leaving" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="이음카페 불러오는 중"
    >
      <div className="bs-stage">
        <div className="bs-content">
          <div className="bs-mark" dangerouslySetInnerHTML={{ __html: markSvg }} />
          <p className="bs-cafe">이음카페</p>
          <p className="bs-tag">줄은 짧게, 교제는 길게</p>
          <p className="bs-sub">
            미리 주문하고, 준비되면 알림으로
            <span className="bs-progress" aria-hidden="true">
              <span className="bs-progress-bar" />
            </span>
          </p>
        </div>
        <p className="bs-church">길을여는교회</p>
      </div>
    </div>
  );
}
