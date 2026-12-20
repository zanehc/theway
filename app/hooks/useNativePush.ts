import { useEffect } from "react";
import { useNavigate } from "@remix-run/react";
import { getAccessToken } from "~/lib/authClient";
import { registerPlugin } from "@capacitor/core";
import type { FirebaseMessagingPlugin } from "@capacitor-firebase/messaging";
import { hasPlugin, nativePlatform } from "~/lib/native";

// Bound by name to the native plugin. Importing "@capacitor-firebase/messaging" itself would pull
// its web fallback, which needs the full Firebase JS SDK; browsers use usePushSubscription instead.
const FirebaseMessaging = registerPlugin<FirebaseMessagingPlugin>("FirebaseMessaging");

/** Last FCM token this device registered, so logout can unregister it. */
export const DEVICE_TOKEN_STORAGE_KEY = "theway-device-token";

/**
 * Android notification channels. The ids and the sound name must match what the server sends
 * (app/lib/push.ts) and the file in android/app/src/main/res/raw/new_order.wav.
 * A channel's sound cannot change after it is created on a device; use a new id instead.
 */
const ANDROID_CHANNELS = [
  { id: "general", name: "알림", description: "주문 상태, 공지, 쿠폰", importance: 4 as const },
  {
    id: "new_order",
    name: "새 주문 (봉사자)",
    description: "카페 봉사자에게 오는 새 주문·취소 알림",
    importance: 5 as const,
    sound: "new_order",
  },
];

async function registerToken(token: string) {
  const accessToken = await getAccessToken();
  if (!accessToken) return;
  // When this install's token changes, the server drops the old one so alerts do not arrive twice.
  let previousToken: string | null = null;
  try { previousToken = localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY); } catch { /* storage unavailable */ }
  const res = await fetch("/api/device-token", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      token,
      platform: nativePlatform(),
      ...(previousToken && previousToken !== token ? { previousToken } : {}),
    }),
  });
  if (res.ok) {
    try { localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token); } catch { /* storage unavailable */ }
  }
}

/**
 * Native push (FCM on both platforms) for the app shell. The browser version is
 * usePushSubscription; each one does nothing where the other applies.
 */
export function useNativePush(userId: string | undefined) {
  const navigate = useNavigate();

  useEffect(() => {
    if (!userId || !hasPlugin("FirebaseMessaging")) return;

    let cancelled = false;
    const removers: Array<() => void> = [];

    (async () => {
      // Tapping a notification opens the page it is about (same `url` field the web push uses).
      const tapped = await FirebaseMessaging.addListener("notificationActionPerformed", (event) => {
        const url = (event.notification.data as { url?: unknown } | undefined)?.url;
        if (typeof url === "string" && url.startsWith("/")) navigate(url);
      });
      removers.push(() => tapped.remove());

      const refreshed = await FirebaseMessaging.addListener("tokenReceived", ({ token }) => {
        registerToken(token).catch(() => {});
      });
      removers.push(() => refreshed.remove());

      if (cancelled) return;

      let { receive } = await FirebaseMessaging.checkPermissions();
      if (receive === "prompt" || receive === "prompt-with-rationale") {
        ({ receive } = await FirebaseMessaging.requestPermissions());
      }
      if (receive !== "granted" || cancelled) return;

      if (nativePlatform() === "android") {
        for (const channel of ANDROID_CHANNELS) {
          await FirebaseMessaging.createChannel(channel).catch(() => {});
        }
      }

      const { token } = await FirebaseMessaging.getToken();
      if (token && !cancelled) await registerToken(token);
    })().catch((error) => {
      console.error("Native push setup failed:", error);
    });

    return () => {
      cancelled = true;
      removers.forEach((remove) => remove());
    };
  }, [userId, navigate]);
}
