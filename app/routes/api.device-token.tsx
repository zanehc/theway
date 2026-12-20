import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { requireUser } from "~/lib/auth.server";

// App push tokens (FCM). POST: register this device for the signed-in user. DELETE: unregister on logout.
// The browser equivalent is /api/push-subscribe.

function readToken(value: unknown) {
  return typeof value === "string" && value.length >= 20 && value.length <= 4096 ? value : null;
}

export async function action({ request }: ActionFunctionArgs) {
  const auth = await requireUser(request);
  if (!auth.ok) return json({ error: auth.message }, { status: auth.status });

  const body = await request.json().catch(() => ({}));
  const token = readToken(body?.token);
  if (!token) return json({ error: "기기 토큰이 올바르지 않습니다." }, { status: 400 });

  if (request.method === "DELETE") {
    const { error } = await auth.db
      .from("device_tokens")
      .delete()
      .eq("token", token)
      .eq("user_id", auth.user.id);
    if (error) {
      console.error("Device token delete failed:", error);
      return json({ error: "알림 해제에 실패했습니다." }, { status: 500 });
    }
    return json({ success: true });
  }

  if (request.method !== "POST") {
    return json({ error: "지원하지 않는 요청입니다." }, { status: 405 });
  }

  const platform = body?.platform;
  if (platform !== "ios" && platform !== "android") {
    return json({ error: "지원하지 않는 기기입니다." }, { status: 400 });
  }

  // A token belongs to one device. If someone else signed in on this phone before,
  // the row moves to the current user so the previous account stops getting its alerts.
  const { error } = await auth.db.from("device_tokens").upsert(
    { token, user_id: auth.user.id, platform, updated_at: new Date().toISOString() },
    { onConflict: "token" }
  );
  if (error) {
    console.error("Device token save failed:", error);
    return json({ error: "알림 등록에 실패했습니다." }, { status: 500 });
  }

  // The app got a new token: the one it had before would show every alert a second time.
  const previousToken = readToken(body?.previousToken);
  if (previousToken && previousToken !== token) {
    const { error: previousError } = await auth.db
      .from("device_tokens")
      .delete()
      .eq("token", previousToken)
      .eq("user_id", auth.user.id);
    if (previousError) console.error("Previous device token delete failed:", previousError);
  }

  // This phone now gets app push, so its browser subscription (from before the app was installed)
  // would show every alert twice. Rows saved before `platform` existed are matched by push service;
  // a desktop browser caught by that saves itself again, marked desktop, the next time it opens the site.
  const phonePushService = platform === "ios" ? "https://web.push.apple.com/%" : "https://fcm.googleapis.com/%";
  const [marked, unmarked] = await Promise.all([
    auth.db.from("push_subscriptions").delete().eq("user_id", auth.user.id).eq("platform", platform),
    auth.db
      .from("push_subscriptions")
      .delete()
      .eq("user_id", auth.user.id)
      .is("platform", null)
      .like("endpoint", phonePushService),
  ]);
  // 42703 / PGRST204: the platform column (migration 20261220120000) is not there yet.
  for (const result of [marked, unmarked]) {
    if (result.error && result.error.code !== "42703" && result.error.code !== "PGRST204") {
      console.error("Browser subscription cleanup failed:", result.error);
    }
  }

  return json({ success: true });
}
