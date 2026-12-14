import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { requireRole } from "~/lib/auth.server";
import {
  ALL_TIME_TYPES,
  isActivityType,
  isKstDate,
  loadActivity,
  loadOverview,
  loadUserActivity,
  parsePeriod,
} from "~/lib/adminActivity.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 관리자 이용 현황 API.
 *   ?view=overview&period=30             요약 숫자와 최근 14일 막대
 *   ?view=list&type=orders&period=30     숫자를 눌렀을 때의 상세 내역 (date=YYYY-MM-DD 로 하루만)
 *   ?view=user&id=<uuid>                 사용자 한 명의 기록
 * 모든 사용자의 기록을 service role 로 읽으므로, 무엇보다 먼저 요청자가 관리자인지 서버에서 확인한다.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const auth = await requireRole(request, ["admin"]);
  if (!auth.ok) {
    return json({ error: auth.message }, { status: auth.status, headers: { "Cache-Control": "no-store" } });
  }

  const params = new URL(request.url).searchParams;
  const view = params.get("view") ?? "overview";
  const period = parsePeriod(params.get("period"));
  const headers = { "Cache-Control": "private, no-store" };

  try {
    if (view === "overview") {
      return json(await loadOverview(auth.db, period), { headers });
    }
    if (view === "list") {
      const type = params.get("type");
      if (!isActivityType(type)) return json({ error: "알 수 없는 내역입니다." }, { status: 400, headers });
      const date = params.get("date");
      const day = isKstDate(date) && !ALL_TIME_TYPES.includes(type) ? date : undefined;
      return json(await loadActivity(auth.db, type, period, day), { headers });
    }
    if (view === "user") {
      const id = params.get("id") ?? "";
      if (!UUID.test(id)) return json({ error: "잘못된 사용자입니다." }, { status: 400, headers });
      const data = await loadUserActivity(auth.db, id);
      if (!data) return json({ error: "사용자를 찾을 수 없습니다." }, { status: 404, headers });
      return json(data, { headers });
    }
    return json({ error: "알 수 없는 요청입니다." }, { status: 400, headers });
  } catch (error) {
    console.error("[admin-activity] failed:", error);
    return json({ error: "이용 현황을 불러오지 못했습니다." }, { status: 500, headers });
  }
}
