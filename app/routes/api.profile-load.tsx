import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { getMetadataName, requireUser } from "~/lib/auth.server";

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

export async function loader({ request }: LoaderFunctionArgs) {
  const auth = await requireUser(request);
  if (!auth.ok) {
    return json({ error: auth.message, user: null }, { status: auth.status });
  }

  // 이메일·이름은 요청 값이 아니라 검증된 토큰의 값만 쓴다 (남의 이메일로 프로필을 조회하지 못하게).
  const userId = auth.user.id;
  const email = auth.user.email || "";
  const metadataName = getMetadataName(auth.user);
  const db = auth.db;

  // 1) 현재 UUID로 row 탐색
  const { data: byId } = await db
    .from("users")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (isCompleteProfile(byId) || byId?.role === "admin" || byId?.role === "staff") {
    return json({ user: byId }, { headers: { "Cache-Control": "no-store" } });
  }

  // 2) 이메일로 row 탐색 (다른 OAuth 제공자로 가입한 동일인)
  if (email) {
    const { data: byEmail, error: emailError } = await db
      .from("users")
      .select("*")
      .eq("email", email)
      .limit(10);

    if (emailError) {
      console.error("[profile-load] lookup-by-email error:", emailError);
    }

    const emailProfile = pickBestProfile(byEmail, userId);
    if (isCompleteProfile(emailProfile)) {
      return json({ user: emailProfile }, { headers: { "Cache-Control": "no-store" } });
    }
  }

  // 3) 이름으로 row 탐색 (카카오 등 이메일이 없거나 제공자별 email이 다른 경우)
  if (metadataName) {
    const { data: byName } = await db
      .from("users")
      .select("*")
      .eq("name", metadataName)
      .limit(2);

    const completeMatches = (byName || []).filter(isCompleteProfile);
    if (completeMatches.length === 1) {
      return json({ user: completeMatches[0] }, { headers: { "Cache-Control": "no-store" } });
    }
  }

  return json({ user: byId || null }, { headers: { "Cache-Control": "no-store" } });
}
