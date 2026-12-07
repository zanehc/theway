// 서버 라우트 공용 인증/권한 검사.
// service role 클라이언트는 RLS 를 우회하므로, 이 파일의 검사를 통과한 뒤에만 사용한다.
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { UserRole } from "~/types";

export type AuthResult =
  | { ok: true; user: User; token: string; db: SupabaseClient }
  | { ok: false; status: number; message: string };

function createServiceClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * 요청의 access token 을 Supabase Auth 서버에 보내 서명·만료를 검증한다.
 * 토큰 payload 를 직접 디코드해서 믿으면 누구나 sub/email 을 위조할 수 있으므로 반드시 이 함수를 거친다.
 *
 * 토큰은 Authorization 헤더에서 읽고, 헤더를 붙일 수 없는 폼 전송은 formToken 으로 받는다.
 */
export async function requireUser(
  request: Request,
  formToken?: FormDataEntryValue | null
): Promise<AuthResult> {
  const headerToken = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  const token = headerToken || (typeof formToken === "string" ? formToken : "");
  if (!token) {
    return { ok: false, status: 401, message: "인증 정보가 없습니다." };
  }

  const db = createServiceClient();
  if (!db) {
    return { ok: false, status: 500, message: "서버 설정 오류입니다." };
  }

  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) {
    return { ok: false, status: 401, message: "로그인이 만료되었습니다. 다시 로그인해주세요." };
  }

  return { ok: true, user: data.user, token, db };
}

/** 검증된 사용자의 users.role 이 roles 중 하나인지 확인한다. */
export async function requireRole(
  request: Request,
  roles: UserRole[],
  formToken?: FormDataEntryValue | null
): Promise<AuthResult> {
  const auth = await requireUser(request, formToken);
  if (!auth.ok) return auth;

  const { data, error } = await auth.db
    .from("users")
    .select("role")
    .eq("id", auth.user.id)
    .maybeSingle();

  if (error) {
    console.error("[auth] role lookup failed:", error);
    return { ok: false, status: 500, message: "권한 확인에 실패했습니다." };
  }
  if (!data || !roles.includes(data.role)) {
    return { ok: false, status: 403, message: "관리자 권한이 필요합니다." };
  }

  return auth;
}

/** OAuth 제공자가 준 표시 이름 (검증된 토큰의 user_metadata 에서만 읽는다). */
export function getMetadataName(user: User): string {
  const metadata = user.user_metadata || {};
  const name = metadata.full_name || metadata.name || metadata.nickname;
  return typeof name === "string" ? name.trim() : "";
}
