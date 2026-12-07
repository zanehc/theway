// Helpers for code that runs both in ordinary browsers and inside the iOS/Android app shell.
//
// The app shell loads this same web bundle from Vercel, so:
// - every native call must check that it is running in the app (isNativeApp), and
// - must check that the installed app build has the plugin (hasPlugin): screens update with
//   every deploy, but plugins only arrive with a store update, so an older install may lack one.
// Plugin modules are imported lazily so browsers never download or run them.
import { Capacitor } from "@capacitor/core";

/** Custom URL scheme registered by the native projects (AndroidManifest.xml, Info.plist). */
export const APP_URL_SCHEME = "com.theway.cafe";

export function isNativeApp(): boolean {
  return typeof window !== "undefined" && Capacitor.isNativePlatform();
}

export function nativePlatform(): "ios" | "android" | "web" {
  if (!isNativeApp()) return "web";
  const platform = Capacitor.getPlatform();
  return platform === "ios" || platform === "android" ? platform : "web";
}

export function hasPlugin(name: string): boolean {
  return isNativeApp() && Capacitor.isPluginAvailable(name);
}

/** Opens a page outside the app: the in-app system browser in the app, a new tab elsewhere. */
export async function openExternal(url: string) {
  if (hasPlugin("Browser")) {
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Copies text to the clipboard (Android's WebView does not reliably allow navigator.clipboard). */
export async function copyText(text: string) {
  if (hasPlugin("Clipboard")) {
    const { Clipboard } = await import("@capacitor/clipboard");
    await Clipboard.write({ string: text });
    return;
  }
  await navigator.clipboard.writeText(text);
}

/** Matches the status bar text color to the page theme (the device setting may differ). */
export async function syncStatusBar(theme: "light" | "dark") {
  if (!hasPlugin("StatusBar")) return;
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    // Style.Dark = light text, for the dark theme.
    await StatusBar.setStyle({ style: theme === "dark" ? Style.Dark : Style.Light });
  } catch {
    // Cosmetic only.
  }
}

/**
 * Hands a file to the system share sheet in the app (e.g. an .ics event, which the user can
 * then open in Calendar). Returns false outside the app, where the caller should download it.
 */
export async function shareFile(filename: string, contents: string, title: string): Promise<boolean> {
  if (!hasPlugin("Filesystem") || !hasPlugin("Share")) return false;
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
    import("@capacitor/filesystem"),
    import("@capacitor/share"),
  ]);
  const { uri } = await Filesystem.writeFile({
    path: filename,
    data: contents,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });
  try {
    await Share.share({ title, files: [uri] });
  } catch (error) {
    // Closing the share sheet rejects; that is not an error for the user.
    if (!/cancel/i.test(String(error))) throw error;
  }
  return true;
}
