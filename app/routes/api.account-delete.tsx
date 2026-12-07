import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { requireUser } from "~/lib/auth.server";

// 회원 탈퇴 (App Store 5.1.1(v), Play 계정 삭제 정책). 공개 안내: /account-deletion
//
// - 주문 행은 매출 집계를 위해 남기되 이름을 '탈퇴회원'으로 바꾸고 user_id 를 끊는다.
// - public.users 를 지우면 notifications, push_subscriptions, device_tokens, 본인 대상 쿠폰이
//   외래키 CASCADE 로 함께 지워진다(쿠폰의 used_by/created_by 는 SET NULL).
// - public.users 는 auth.users 와 외래키로 연결돼 있지 않아 로그인 계정은 따로 지운다.
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "지원하지 않는 요청입니다." }, { status: 405 });
  }

  const auth = await requireUser(request);
  if (!auth.ok) return json({ error: auth.message }, { status: auth.status });

  const body = await request.json().catch(() => ({}));
  if (body?.confirm !== "탈퇴") {
    return json({ error: "탈퇴 확인 문구가 없습니다." }, { status: 400 });
  }

  const { db, user } = auth;

  const { data: profile, error: profileError } = await db
    .from("users")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Account delete profile lookup failed:", profileError);
    return json({ error: "회원 정보를 확인하지 못했습니다." }, { status: 500 });
  }

  // 마지막 관리자가 사라지면 아무도 카페를 관리할 수 없다.
  if (profile?.role === "admin") {
    const { count, error } = await db
      .from("users")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin");
    if (error) {
      console.error("Account delete admin count failed:", error);
      return json({ error: "관리자 수를 확인하지 못했습니다." }, { status: 500 });
    }
    if ((count ?? 0) <= 1) {
      return json(
        { error: "마지막 관리자는 탈퇴할 수 없습니다. 다른 관리자를 먼저 지정해주세요." },
        { status: 409 }
      );
    }
  }

  const { error: ordersError } = await db
    .from("orders")
    .update({ customer_name: "탈퇴회원", user_id: null })
    .eq("user_id", user.id);
  if (ordersError) {
    console.error("Account delete order anonymize failed:", ordersError);
    return json({ error: "주문 기록 정리에 실패했습니다." }, { status: 500 });
  }

  const { error: userRowError } = await db.from("users").delete().eq("id", user.id);
  if (userRowError) {
    console.error("Account delete users row failed:", userRowError);
    return json({ error: "회원 정보 삭제에 실패했습니다." }, { status: 500 });
  }

  const { error: authError } = await db.auth.admin.deleteUser(user.id);
  if (authError) {
    console.error("Account delete auth user failed:", authError);
    return json({ error: "로그인 계정 삭제에 실패했습니다. 다시 시도해주세요." }, { status: 500 });
  }

  return json({ success: true });
}
