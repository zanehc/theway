import { useParams } from "@remix-run/react";
import type { ReactNode } from "react";
import {
  AdminHeader,
  AdminPage,
  Empty,
  EventRow,
  ListSkeleton,
  LoadError,
  Panel,
  RankBars,
  RoleBadge,
  deviceText,
  formatKst,
  providerText,
  useAdminApi,
  won,
} from "~/components/admin/ActivityBits";
import type { loadUserActivity } from "~/lib/adminActivity.server";

type UserActivity = NonNullable<Awaited<ReturnType<typeof loadUserActivity>>>;

// 사용자 한 명: 계정 정보와 주문 · 쿠폰 · 알림 · 기기 기록
export default function AdminUserDetail() {
  const { id = "" } = useParams();
  const { data, error, reload } = useAdminApi<UserActivity>(`view=user&id=${encodeURIComponent(id)}`);
  const shown = data && data.person.id === id ? data : null;

  if (error && !shown) {
    return (
      <AdminPage>
        <AdminHeader title="사용자" back="/admin/activity/users" backLabel="전체 사용자" />
        <LoadError message={error} onRetry={reload} />
      </AdminPage>
    );
  }
  if (!shown) {
    return (
      <AdminPage>
        <AdminHeader title="사용자" back="/admin/activity/users" backLabel="전체 사용자" />
        <ListSkeleton rows={8} />
      </AdminPage>
    );
  }

  const { person, stats, orders, menus, coupons, notifications, devices } = shown;
  const facts: Array<[string, ReactNode]> = [
    ["로그인", providerText(person)],
    ["이메일", person.email ?? "-"],
    ["목장", person.church_group || "-"],
    ["가입", formatKst(person.created_at, true)],
    ["마지막 로그인", formatKst(person.last_sign_in_at, true)],
    ["알림 기기", deviceText(person)],
  ];

  return (
    <AdminPage>
      <AdminHeader title={person.name || person.email || "사용자"} sub="전체 기간 기록" back="/admin/activity/users" backLabel="전체 사용자" />

      <Panel title="계정" right={<RoleBadge person={person} />}>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {facts.map(([k, v]) => (
            <div key={k} className="flex min-w-0 gap-3">
              <dt className="w-24 shrink-0 text-mute">{k}</dt>
              <dd className="min-w-0 break-all font-medium text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <div className="mb-3 grid grid-cols-2 gap-2 text-center sm:mb-4 sm:grid-cols-4">
        {[
          ["주문", `${stats.orders}`],
          ["결제 금액", won(stats.spent)],
          ["취소", `${stats.cancelled}`],
          ["받은 알림", `${notifications.length}`],
        ].map(([k, v]) => (
          <div key={k} className="min-w-0 rounded-2xl border border-hairline-soft bg-surface-card px-1 py-2.5">
            <p className="truncate text-base font-black tabular-nums text-ink sm:text-lg">{v}</p>
            <p className="truncate text-[11px] text-mute">{k}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-x-4 lg:grid-cols-2">
        <Panel title={`주문 (${orders.length})`}>
          {orders.length === 0 ? (
            <Empty>주문 기록이 없습니다.</Empty>
          ) : (
            <ul className="divide-y divide-hairline-soft">
              {orders.map((e, i) => (
                <EventRow key={i} event={e} hidePerson />
              ))}
            </ul>
          )}
        </Panel>
        <div>
          <Panel title="자주 주문한 메뉴">
            {menus.length === 0 ? <Empty>주문한 메뉴가 없습니다.</Empty> : <RankBars rows={menus} unit="개" />}
          </Panel>
          <Panel title={`쿠폰 (${coupons.length})`}>
            {coupons.length === 0 ? (
              <Empty>개인에게 발급되거나 사용한 쿠폰이 없습니다.</Empty>
            ) : (
              <ul className="divide-y divide-hairline-soft">
                {coupons.map((e, i) => (
                  <EventRow key={i} event={e} hidePerson />
                ))}
              </ul>
            )}
          </Panel>
          <Panel title={`알림 받는 기기 (${devices.length})`}>
            {devices.length === 0 ? (
              <Empty>등록된 기기가 없습니다.</Empty>
            ) : (
              <ul className="divide-y divide-hairline-soft">
                {devices.map((e, i) => (
                  <EventRow key={i} event={e} hidePerson />
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <Panel title={`받은 알림 (최근 ${notifications.length}건)`}>
        {notifications.length === 0 ? (
          <Empty>알림 기록이 없습니다.</Empty>
        ) : (
          <ul className="divide-y divide-hairline-soft">
            {notifications.map((e, i) => (
              <EventRow key={i} event={e} hidePerson />
            ))}
          </ul>
        )}
      </Panel>
    </AdminPage>
  );
}
