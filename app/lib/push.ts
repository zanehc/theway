// One place that sends push notifications: web push (browsers, push_subscriptions) and
// FCM (the iOS/Android app, device_tokens). Server only; does nothing in the browser.
//
// Not named .server.ts because app/lib/database.ts (shared with the client) calls it from
// createOrder. Everything server-only is loaded lazily inside sendPush.
//
// Env:
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY  web push (optional)
//   FIREBASE_SERVICE_ACCOUNT              app push: the service-account JSON of Firebase
//                                         project theway-ieum-cafe, raw or base64 (optional)
import type { SupabaseClient } from "@supabase/supabase-js";

export type PushChannel = "general" | "new_order";

export type PushPayload = {
  title: string;
  body: string;
  /** Path opened when the notification is tapped. */
  url: string;
  /** Notifications with the same tag replace each other. */
  tag?: string;
  orderId?: string;
  /**
   * new_order: staff alerts. Android plays the cafe sound on its own channel; iOS plays the
   * same sound and marks the alert Time Sensitive so it breaks through Focus.
   * Must match ANDROID_CHANNELS in app/hooks/useNativePush.ts.
   */
  channel?: PushChannel;
};

const isServer = typeof window === "undefined";

/** Sends to every browser and app the users are signed in on. Never throws. */
export async function sendPush(
  db: SupabaseClient,
  userIds: string[],
  payload: PushPayload
): Promise<{ attempted: number }> {
  if (!isServer) return { attempted: 0 };
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (ids.length === 0) return { attempted: 0 };

  const [web, app] = await Promise.all([
    sendWebPush(db, ids, payload).catch((error) => {
      console.error("Web push failed:", error);
      return 0;
    }),
    sendAppPush(db, ids, payload).catch((error) => {
      console.error("App push failed:", error);
      return 0;
    }),
  ]);
  return { attempted: web + app };
}

// ── Web push ─────────────────────────────────────────────────

type WebPush = typeof import("web-push");
let webPushReady: Promise<WebPush | null> | null = null;

function loadWebPush() {
  webPushReady ??= (async () => {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    if (!publicKey || !privateKey) return null;
    const mod = await import("web-push");
    // CommonJS package: under Node ESM the API sits on `default` (the old senders used it that way).
    const webpush = (mod as unknown as { default?: WebPush }).default ?? mod;
    webpush.setVapidDetails("mailto:admin@theway-cafe.com", publicKey, privateKey);
    return webpush;
  })();
  return webPushReady;
}

async function sendWebPush(db: SupabaseClient, userIds: string[], payload: PushPayload) {
  const webpush = await loadWebPush();
  if (!webpush) return 0;

  const { data: subs, error } = await db
    .from("push_subscriptions")
    .select("user_id, endpoint, p256dh, auth")
    .in("user_id", userIds);
  if (error) {
    console.error("Push subscription lookup failed:", error);
    return 0;
  }
  if (!subs?.length) return 0;

  // One browser gets each alert once, even if its subscription is saved under two of the recipients.
  const targets = Array.from(new Map(subs.map((sub) => [sub.endpoint, sub])).values());

  // Same fields public/sw.js reads.
  const message = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url,
    tag: payload.tag,
    orderId: payload.orderId,
  });

  await Promise.all(
    targets.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          message
        );
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // The browser dropped the subscription; stop sending to it.
          await db.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
        } else {
          console.error("Web push send error:", status ?? err);
        }
      }
    })
  );
  return targets.length;
}

// ── App push (FCM HTTP v1) ───────────────────────────────────

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

function readServiceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const text = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const parsed = JSON.parse(text) as Partial<ServiceAccount>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) return null;
    return parsed as ServiceAccount;
  } catch {
    console.error("FIREBASE_SERVICE_ACCOUNT is not valid JSON");
    return null;
  }
}

let cachedAccessToken: { value: string; expiresAt: number } | null = null;

function base64url(data: ArrayBuffer | Uint8Array | string) {
  const buf = typeof data === "string" ? Buffer.from(data) : Buffer.from(data as ArrayBuffer);
  return buf.toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/** OAuth access token for FCM from the service account (signed JWT grant), cached ~55 min. */
async function getAccessToken(account: ServiceAccount) {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.value;
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );
  const pem = account.private_key.replace(/\\n/g, "\n");
  const der = Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, Buffer.from(`${header}.${claims}`));
  const assertion = `${header}.${claims}.${base64url(signature)}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !body.access_token) {
    throw new Error(`FCM auth failed (${res.status})`);
  }
  cachedAccessToken = {
    value: body.access_token,
    expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
  };
  return body.access_token;
}

function buildFcmMessage(token: string, payload: PushPayload) {
  const urgent = payload.channel === "new_order";
  const data: Record<string, string> = { url: payload.url };
  if (payload.tag) data.tag = payload.tag;
  if (payload.orderId) data.orderId = payload.orderId;
  // APNs rejects ids longer than 64 bytes.
  const collapseId = payload.tag && Buffer.byteLength(payload.tag) <= 64 ? payload.tag : null;

  return {
    token,
    notification: { title: payload.title, body: payload.body },
    data,
    android: {
      priority: "HIGH",
      notification: {
        channel_id: payload.channel ?? "general",
        // Channels decide the sound on Android 8+; this covers older versions.
        sound: urgent ? "new_order" : "default",
        icon: "ic_stat_notify",
        ...(payload.tag ? { tag: payload.tag } : {}),
      },
    },
    apns: {
      headers: {
        "apns-priority": "10",
        // iOS shows alerts with the same id as one. A phone can hold several tokens (each reinstall
        // makes a new one and the old ones keep working), and without this every token adds a banner.
        ...(collapseId ? { "apns-collapse-id": collapseId } : {}),
      },
      payload: {
        aps: {
          sound: urgent ? "new_order.wav" : "default",
          "interruption-level": urgent ? "time-sensitive" : "active",
          ...(payload.tag ? { "thread-id": payload.tag } : {}),
        },
      },
    },
  };
}

/** FCM error codes that mean the token will never work again. */
function isDeadToken(status: number, body: unknown) {
  if (status === 404) return true;
  const details = (body as { error?: { status?: string; details?: Array<{ errorCode?: string }> } })?.error;
  const codes = [details?.status, ...(details?.details ?? []).map((d) => d.errorCode)];
  if (codes.includes("UNREGISTERED")) return true;
  // A malformed token comes back as INVALID_ARGUMENT naming the registration token.
  return status === 400 && codes.includes("INVALID_ARGUMENT") && /registration token/i.test(JSON.stringify(body));
}

async function sendAppPush(db: SupabaseClient, userIds: string[], payload: PushPayload) {
  const account = readServiceAccount();
  if (!account) return 0;

  const { data: rows, error } = await db.from("device_tokens").select("token").in("user_id", userIds);
  if (error) {
    console.error("Device token lookup failed:", error);
    return 0;
  }
  if (!rows?.length) return 0;

  const accessToken = await getAccessToken(account);
  const endpoint = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`;
  const dead: string[] = [];

  await Promise.all(
    rows.map(async ({ token }) => {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: buildFcmMessage(token, payload) }),
        });
        if (res.ok) return;
        const body = await res.json().catch(() => null);
        if (isDeadToken(res.status, body)) dead.push(token);
        else console.error("FCM send error:", res.status, JSON.stringify(body)?.slice(0, 300));
      } catch (err) {
        console.error("FCM send error:", err);
      }
    })
  );

  if (dead.length) {
    await db.from("device_tokens").delete().in("token", dead);
  }
  return rows.length;
}
