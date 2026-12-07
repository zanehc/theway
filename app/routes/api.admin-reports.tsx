import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { requireRole } from "~/lib/auth.server";
import { getSalesStatistics } from "~/lib/database";

type Period = "today" | "week" | "month";
const PERIODS: Period[] = ["today", "week", "month"];

// 통계는 실시간성이 중요하므로 1분만 캐시한다.
const CACHE_MS = 60_000;
const cache = new Map<Period, { data: unknown; timestamp: number }>();

export async function loader({ request }: LoaderFunctionArgs) {
  // 매출 데이터는 관리자만 볼 수 있다. 캐시를 읽기 전에 먼저 권한을 확인한다.
  const auth = await requireRole(request, ["admin"]);
  if (!auth.ok) {
    return json({ error: auth.message }, { status: auth.status });
  }

  const requested = new URL(request.url).searchParams.get("period") as Period | null;
  const period: Period = requested && PERIODS.includes(requested) ? requested : "today";

  const cached = cache.get(period);
  if (cached && Date.now() - cached.timestamp < CACHE_MS) {
    return json(cached.data);
  }

  try {
    const stats = await getSalesStatistics(period);
    const data = { period, ...stats };
    cache.set(period, { data, timestamp: Date.now() });
    return json(data);
  } catch (error) {
    console.error("Reports API error:", error);
    return json({ error: "매출 통계를 불러오지 못했습니다." }, { status: 500 });
  }
}
