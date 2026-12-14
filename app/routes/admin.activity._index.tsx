import { Link, useSearchParams } from "@remix-run/react";
import type { ReactNode } from "react";
import {
  ACTIVITY_LABEL,
  AdminHeader,
  AdminPage,
  Chip,
  ChipRow,
  LoadError,
  PERIOD_OPTIONS,
  Panel,
  parsePeriodParam,
  periodLabel,
  won,
  useAdminApi,
  type ActivityType,
} from "~/components/admin/ActivityBits";
import type { loadOverview } from "~/lib/adminActivity.server";

type Overview = Awaited<ReturnType<typeof loadOverview>>;
type Day = Overview["daily"][number];

const PROVIDER_LABEL: Record<string, string> = { kakao: "카카오", google: "구글", apple: "Apple", email: "이메일" };

// 관리자 이용 현황: 요약 숫자를 누르면 누가 언제 무엇을 했는지 상세 내역으로 간다.
export default function AdminActivityOverview() {
  const [params] = useSearchParams();
  const period = parsePeriodParam(params.get("period"));
  const { data, error, stale, reload } = useAdminApi<Overview>(`view=overview&period=${period}`);
  const q = period === 30 ? "" : `?period=${period}`;
  // 짧은 기간은 최근 14일 일별, 긴 기간은 최근 12개월 월별 막대
  const monthlyChart = period === 0 || period > 30;

  const cards: Array<{ type: ActivityType; value: string; sub: string; icon: ReactNode }> = data
    ? [
        {
          type: "users",
          value: data.totalUsers.toLocaleString("ko-KR"),
          sub: `신규 ${data.newUsers}명 · 관리자 ${data.admins}명`,
          icon: <Icon d="M17 20h5v-2a3 3 0 00-5.36-1.86M17 20H7m10 0v-2c0-.66-.13-1.28-.36-1.86M7 20H2v-2a3 3 0 015.36-1.86M7 20v-2c0-.66.13-1.28.36-1.86m0 0a5 5 0 019.28 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />,
        },
        {
          type: "active",
          value: data.activeUsers.toLocaleString("ko-KR"),
          sub: "마지막 로그인 기준",
          icon: <Icon d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />,
        },
        {
          type: "orders",
          value: data.orders.toLocaleString("ko-KR"),
          sub: `${data.orderers}명 · ${won(data.revenue)}`,
          icon: <Icon d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />,
        },
        {
          type: "cancelled",
          value: data.cancelled.toLocaleString("ko-KR"),
          sub: "취소 사유 포함",
          icon: <Icon d="M6 18L18 6M6 6l12 12" />,
        },
        {
          type: "coupons",
          value: `${data.couponsIssued}/${data.couponsUsed}`,
          sub: "발급 / 사용",
          icon: <Icon d="M15 5v2m0 4v2m0 4v2M5 5a2 2 0 00-2 2v3a2 2 0 110 4v3a2 2 0 002 2h14a2 2 0 002-2v-3a2 2 0 110-4V7a2 2 0 00-2-2H5z" />,
        },
        {
          type: "notifications",
          value: data.notifications.toLocaleString("ko-KR"),
          sub: `${data.notified}명에게`,
          icon: <Icon d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 00-4-5.66V5a2 2 0 10-4 0v.34A6 6 0 006 11v3.2c0 .53-.21 1.04-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />,
        },
        {
          type: "devices",
          value: (data.appDevices + data.webDevices).toLocaleString("ko-KR"),
          sub: `앱 ${data.appDevices} · 웹 ${data.webDevices}`,
          icon: <Icon d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />,
        },
      ]
    : [];

  return (
    <AdminPage>
      <AdminHeader title="이용 현황" sub={`${periodLabel(period)} · 숫자를 누르면 누가 언제 무엇을 했는지 볼 수 있습니다`} />

      <ChipRow label="기간">
        {PERIOD_OPTIONS.map((p) => (
          <Chip key={p.value} to={p.value === 30 ? "/admin/activity" : `/admin/activity?period=${p.value}`} active={p.value === period}>
            {p.label}
          </Chip>
        ))}
      </ChipRow>

      {error && !data ? (
        <LoadError message={error} onRetry={reload} />
      ) : !data ? (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" role="status" aria-label="불러오는 중">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="h-[104px] animate-pulse rounded-2xl bg-secondary-bg" />
          ))}
        </div>
      ) : (
        <div aria-busy={stale} className={stale ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <div className="mb-3 grid grid-cols-2 gap-2.5 sm:mb-4 lg:grid-cols-4">
            {cards.map((c) => (
              <Link
                key={c.type}
                to={`/admin/activity/${c.type}${q}`}
                className="group min-w-0 rounded-2xl border border-hairline-soft bg-surface-card p-3.5 transition-colors hover:border-primary sm:p-4"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-mute">
                  <span className="truncate text-xs font-bold sm:text-sm">{ACTIVITY_LABEL[c.type]}</span>
                  <span className="shrink-0 text-link">{c.icon}</span>
                </div>
                <p className="flex items-center gap-1 text-2xl font-black tabular-nums text-ink">
                  {c.value}
                  <svg className="h-4 w-4 text-ash group-hover:text-link" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </p>
                <p className="mt-0.5 truncate text-[11px] text-mute sm:text-xs">{c.sub}</p>
              </Link>
            ))}
            <div className="min-w-0 rounded-2xl border border-hairline-soft bg-surface-card p-3.5 sm:p-4">
              <p className="mb-1.5 truncate text-xs font-bold text-mute sm:text-sm">가입 방식</p>
              <ul className="space-y-0.5 text-xs">
                {data.providers.map((p) => (
                  <li key={p.provider} className="flex justify-between gap-2">
                    <span className="text-body">{PROVIDER_LABEL[p.provider]}</span>
                    <span className="font-bold tabular-nums text-ink">{p.count}명</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {(
            [
              ["주문", "orders", "orders"],
              ["가입", "signups", "users"],
              ["보낸 알림", "notifications", "notifications"],
            ] as const
          ).map(([label, key, type]) => (
            <Panel key={key} title={`${monthlyChart ? "월별" : "일별"} ${label} (${monthlyChart ? "최근 12개월" : "최근 14일"})`}>
              <BarChart
                days={monthlyChart ? data.monthly : data.daily}
                valueKey={key}
                type={type}
                monthly={monthlyChart}
                period={period}
              />
            </Panel>
          ))}
        </div>
      )}
    </AdminPage>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
    </svg>
  );
}

/** 일별 막대는 누르면 그날 하루의 상세 내역으로, 월별 막대는 그 기간의 내역으로 (가입은 전체 사용자 목록으로) */
function BarChart({
  days,
  valueKey,
  type,
  monthly,
  period,
}: {
  days: Day[];
  valueKey: "orders" | "signups" | "notifications";
  type: ActivityType;
  monthly: boolean;
  period: number;
}) {
  const max = Math.max(...days.map((d) => d[valueKey]), 1);
  const total = days.reduce((s, d) => s + d[valueKey], 0);
  if (total === 0) {
    return <p className="py-6 text-center text-sm text-mute">{monthly ? "최근 12개월" : "최근 14일"} 동안 기록이 없습니다.</p>;
  }
  return (
    <div className="flex h-36 items-end gap-[3px] sm:gap-1.5">
      {days.map((d, i) => {
        const val = d[valueKey];
        const [y, m, day] = d.date.split("-");
        const href =
          type === "users"
            ? "/admin/activity/users"
            : monthly
              ? `/admin/activity/${type}?period=${period}`
              : `/admin/activity/${type}?date=${d.date}`;
        const label = monthly ? `${y}년 ${Number(m)}월 ${val}건` : `${Number(m)}월 ${Number(day)}일 ${val}건`;
        return (
          <Link key={d.date} to={href} aria-label={label} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className="text-[10px] tabular-nums text-body sm:text-xs">{val > 0 ? val : ""}</span>
            <span className="flex w-full flex-1 items-end">
              <span
                className="block w-full rounded-sm bg-primary group-hover:opacity-80"
                style={{ height: `${val > 0 ? Math.max(Math.round((val / max) * 100), 4) : 0}%` }}
              />
            </span>
            <span className="w-full truncate text-center text-[10px] tabular-nums text-mute sm:text-xs">
              {monthly ? (
                <>{Number(m)}월</>
              ) : (
                <>
                  {i === 0 || day === "01" ? <span className="hidden sm:inline">{Number(m)}/</span> : null}
                  {Number(day)}
                </>
              )}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
