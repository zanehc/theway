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
  return json({ success: true });
}
