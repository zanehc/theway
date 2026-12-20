import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { requireUser } from "~/lib/auth.server";

// POST: 구독 저장  DELETE: 구독 제거(로그아웃)
// 브라우저가 보내는 platform: 폰 브라우저(ios/android)인지 PC(desktop)인지. 앱 푸시와 겹치는지 가리는 데 쓴다.
const WEB_PLATFORMS = ["ios", "android", "desktop"] as const;
type WebPlatform = (typeof WEB_PLATFORMS)[number];

function isMissingColumn(error: { code?: string; message?: string }) {
  return error.code === "PGRST204" || error.code === "42703";
}

export async function action({ request }: ActionFunctionArgs) {
  const auth = await requireUser(request);
  if (!auth.ok) return json({ error: auth.message }, { status: auth.status });

  const userId = auth.user.id;
  const supabase = auth.db;

  if (request.method === "DELETE") {
    const { endpoint } = await request.json().catch(() => ({}));
    if (!endpoint) return json({ error: "endpoint가 없습니다." }, { status: 400 });

    const { error } = await supabase
      .from("push_subscriptions")
      .delete()
      .eq("user_id", userId)
      .eq("endpoint", endpoint);

    if (error) {
      console.error("Push unsubscribe error:", error);
      return json({ error: "구독 해제에 실패했습니다." }, { status: 500 });
    }
    return json({ success: true });
  }

  // POST
  const body = await request.json().catch(() => null);
  const { endpoint, keys } = body || {};
  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    return json({ error: "구독 정보가 올바르지 않습니다." }, { status: 400 });
  }
  const platform = WEB_PLATFORMS.includes(body.platform) ? (body.platform as WebPlatform) : null;

  // 브라우저 하나는 지금 로그인한 한 사람의 것이다. 전에 로그인했던 계정에 남은 구독을 지우지 않으면
  // 두 계정이 함께 받는 알림이 이 브라우저에 두 번 온다.
  const { error: othersError } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", endpoint)
    .neq("user_id", userId);
  if (othersError) console.error("Push subscription cleanup error:", othersError);

  // 같은 폰에 앱이 깔려 있으면 앱 푸시가 온다. 폰 브라우저까지 받으면 알림이 두 번 뜬다.
  if (platform === "ios" || platform === "android") {
    const { data: appTokens } = await supabase
      .from("device_tokens")
      .select("token")
      .eq("user_id", userId)
      .eq("platform", platform)
      .limit(1);
    if (appTokens?.length) {
      await supabase.from("push_subscriptions").delete().eq("user_id", userId).eq("endpoint", endpoint);
      return json({ success: true, skipped: "app" });
    }
  }

  const row = { user_id: userId, endpoint, p256dh: keys.p256dh, auth: keys.auth };
  let { error } = await supabase
    .from("push_subscriptions")
    .upsert({ ...row, platform }, { onConflict: "user_id,endpoint" });
  if (error && isMissingColumn(error)) {
    // platform 컬럼(20261220120000 마이그레이션)이 아직 없는 DB
    ({ error } = await supabase.from("push_subscriptions").upsert(row, { onConflict: "user_id,endpoint" }));
  }

  if (error) {
    console.error("Push subscribe error:", error);
    return json({ error: "구독 저장에 실패했습니다." }, { status: 500 });
  }

  return json({ success: true });
}
