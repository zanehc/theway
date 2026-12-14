import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireUser } from "~/lib/auth.server";

function isCompleteProfile(profile: any) {
  return Boolean(
    typeof profile?.name === "string" &&
    profile.name.trim() &&
    typeof profile?.church_group === "string" &&
    profile.church_group.trim()
  );
}

function pickBestProfile(rows: any[] | null | undefined, userId: string) {
  const profiles = rows || [];
  return (
    profiles.find((profile) => profile.id === userId) ||
    profiles.find(isCompleteProfile) ||
    profiles[0] ||
    null
  );
}

async function insertCurrentProfile(
  db: SupabaseClient,
  payload: { userId: string; email: string; name: string; churchGroup: string }
) {
  const { error } = await db
    .from("users")
    .insert({
      id: payload.userId,
      email: payload.email,
      name: payload.name,
      church_group: payload.churchGroup,
      role: "customer",
      updated_at: new Date().toISOString(),
    });

  if (error) {
    console.warn("[profile-save] insert current profile skipped:", error.code, error.message);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  const auth = await requireUser(request);
  if (!auth.ok) {
    return json({ error: auth.message }, { status: auth.status });
  }

  // 이메일은 요청 값이 아니라 검증된 토큰의 값만 쓴다 (남의 이메일로 프로필을 덮어쓰지 못하게).
  const userId = auth.user.id;
  const email = auth.user.email || "";
  const db = auth.db;

  let body: { name?: string; church_group?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: "잘못된 요청 형식입니다." }, { status: 400 });
  }

  const name = body.name?.trim();
  const churchGroup = body.church_group?.trim();

  if (!name || !churchGroup) {
    return json({ error: "이름과 소속 목장을 모두 입력해주세요." }, { status: 400 });
  }

  // 1) 현재 UUID로 row 존재 여부 확인
  const { data: existingById } = await db
    .from("users")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (existingById) {
    // 현재 UUID로 row가 있으면 바로 UPDATE (role 건드리지 않음)
    const { error } = await db
      .from("users")
      .update({ name, church_group: churchGroup, updated_at: new Date().toISOString() })
      .eq("id", userId);
    if (error) {
      console.error("[profile-save] update-by-id error:", error);
      return json({ error: `저장에 실패했습니다. (${error.code})` }, { status: 500 });
    }
    return json({ success: true, name, church_group: churchGroup });
  }

  // 2) 현재 UUID로 row 없음 → 이메일로 기존 row 탐색 (다른 OAuth 제공자로 가입한 동일인)
  if (email) {
    const { data: existingByEmail, error: emailLookupError } = await db
      .from("users")
      .select("id, name, church_group")
      .eq("email", email)
      .limit(10);

    if (emailLookupError) {
      console.error("[profile-save] lookup-by-email error:", emailLookupError);
      return json({ error: `저장에 실패했습니다. (${emailLookupError.code})` }, { status: 500 });
    }

    const emailProfile = pickBestProfile(existingByEmail, userId);
    if (emailProfile) {
      console.log("[profile-save] found existing row by email, updating:", emailProfile.id);
      const { error } = await db
        .from("users")
        .update({ name, church_group: churchGroup, updated_at: new Date().toISOString() })
        .eq("id", emailProfile.id);
      if (error) {
        console.error("[profile-save] update-by-email error:", error);
        return json({ error: `저장에 실패했습니다. (${error.code})` }, { status: 500 });
      }
      if (emailProfile.id !== userId) {
        await insertCurrentProfile(db, {
          userId,
          email,
          name,
          churchGroup,
        });
      }
      return json({ success: true, name, church_group: churchGroup });
    }
  }

  // 3) 이름으로도 탐색 — 이메일 없는 경우(카카오 등) 또는 이메일 불일치 시
  const { data: existingByName, error: nameLookupError } = await db
    .from("users")
    .select("id, name, church_group")
    .eq("name", name)
    .limit(10);

  if (nameLookupError) {
    console.error("[profile-save] lookup-by-name error:", nameLookupError);
    return json({ error: `저장에 실패했습니다. (${nameLookupError.code})` }, { status: 500 });
  }

  const nameProfile = pickBestProfile(existingByName, userId);
  if (nameProfile) {
    console.log("[profile-save] found existing row by name, updating and linking current auth id:", nameProfile.id);
    const { error } = await db
      .from("users")
      .update({ church_group: churchGroup, updated_at: new Date().toISOString() })
      .eq("id", nameProfile.id);
    if (error) {
      console.error("[profile-save] update-by-name error:", error);
      return json({ error: `저장에 실패했습니다. (${error.code})` }, { status: 500 });
    }

    if (nameProfile.id !== userId) {
      await insertCurrentProfile(db, {
        userId,
        email,
        name,
        churchGroup,
      });
    }

    return json({ success: true, name, church_group: churchGroup });
  }

  // 4) 완전 신규 유저 → INSERT
  // 이메일 가입자는 인증 전에 users 행을 만들 수 없으므로, 가입 때 동의한 약관 값은
  // 검증된 토큰의 user_metadata 에서 옮긴다.
  const metadata = auth.user.user_metadata || {};
  const { error: insertError } = await db
    .from("users")
    .insert({
      id: userId,
      email,
      name,
      church_group: churchGroup,
      role: "customer",
      terms_service: metadata.terms_service === true,
      terms_privacy: metadata.terms_privacy === true,
      terms_location: metadata.terms_location === true,
      terms_promo: metadata.terms_promo === true,
      updated_at: new Date().toISOString(),
    });

  if (insertError) {
    console.error("[profile-save] insert error:", insertError.code, insertError.message, insertError.details);
    return json({ error: `저장에 실패했습니다. (${insertError.code ?? insertError.message})` }, { status: 500 });
  }

  return json({ success: true, name, church_group: churchGroup });
}
