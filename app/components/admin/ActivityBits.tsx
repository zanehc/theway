// 관리자 "이용 현황" 화면들의 공용 조각 (admin.activity._index, admin.activity.$type, admin.users.$id).
import { Link } from "@remix-run/react";
import { useEffect, useState, type ReactNode } from "react";
import { getAccessToken } from "~/lib/authClient";
import type { ActivityEvent, ActivityType, LoginProvider, Person } from "~/lib/adminActivity.server";

export type { ActivityEvent, ActivityType, Person };

export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  users: "전체 사용자",
  active: "접속한 사용자",
  orders: "주문",
  cancelled: "주문 취소",
  coupons: "쿠폰",
  notifications: "보낸 알림",
  devices: "알림 받는 기기",
};

export const ACTIVITY_TABS: ActivityType[] = ["users", "active", "orders", "cancelled", "coupons", "notifications", "devices"];
export const ALL_TIME: ActivityType[] = ["users", "devices"];

export const PERIOD_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 7, label: "7일" },
  { value: 30, label: "30일" },
  { value: 90, label: "90일" },
  { value: 365, label: "1년" },
  { value: 0, label: "전체" },
];

export function periodLabel(period: number): string {
  return period ? `최근 ${PERIOD_OPTIONS.find((p) => p.value === period)?.label ?? `${period}일`}` : "전체 기간";
}

export function parsePeriodParam(v: string | null): number {
  const n = Number(v);
  return PERIOD_OPTIONS.some((p) => p.value === n) && v !== null && v !== "" ? n : 30;
}

export const won = (n: number) => `₩${Math.round(n || 0).toLocaleString("ko-KR")}`;

export function formatKst(iso: string | null | undefined, withYear = false): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    ...(withYear ? { year: "2-digit" as const } : {}),
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** 관리자 API 를 로그인 토큰과 함께 부른다. 서버가 관리자인지 다시 확인한다. */
export function useAdminApi<T>(query: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    (async () => {
      try {
        const token = await getAccessToken();
        const res = await fetch(`/api/admin-activity?${query}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        });
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(body.error || "이용 현황을 불러오지 못했습니다.");
          return;
        }
        setData(body as T);
        setLoadedQuery(query);
      } catch {
        if (!cancelled) setError("이용 현황을 불러오지 못했습니다. 네트워크 상태를 확인해 주세요.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [query, reloadKey]);

  return { data, error, stale: loadedQuery !== query, reload: () => setReloadKey((k) => k + 1) };
}

export function AdminPage({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-surface-soft pb-24">
      <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}

export function AdminHeader({
  title,
  sub,
  back = "/other",
  backLabel,
}: {
  title: string;
  sub?: string;
  back?: string | null;
  backLabel?: string;
}) {
  return (
    <div className="mb-4 sm:mb-6">
      {back && (
        <Link to={back} className="mb-2 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-mute hover:text-ink">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          {backLabel ?? (back === "/other" ? "기타" : "뒤로")}
        </Link>
      )}
      <h1 className="text-2xl font-black tracking-tight text-ink sm:text-3xl">{title}</h1>
      {sub && <p className="mt-1 text-sm font-medium text-mute">{sub}</p>}
    </div>
  );
}

export function Panel({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-3 min-w-0 rounded-2xl border border-hairline-soft bg-surface-card p-4 sm:mb-4 sm:p-5">
      {(title || right) && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-bold text-ink">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-mute">{children}</p>;
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <p role="alert" className="text-base font-bold text-ink">{message}</p>
      <button onClick={onRetry} className="min-h-11 rounded-2xl bg-primary px-6 text-sm font-bold text-white hover:bg-primary-pressed">
        다시 시도
      </button>
    </div>
  );
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2" role="status" aria-label="불러오는 중">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-2xl bg-secondary-bg" />
      ))}
    </div>
  );
}

/** 가로로 넘기는 선택 칩 줄 (휴대폰에서 줄바꿈 없이 옆으로 밀린다) */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="-mx-4 mb-3 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <div className="flex w-max gap-1.5">{children}</div>
    </nav>
  );
}

export function Chip({ to, active, children }: { to: string; active?: boolean; children: ReactNode }) {
  return (
    <Link
      to={to}
      replace
      preventScrollReset
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-9 items-center whitespace-nowrap rounded-full border px-3 text-sm font-bold transition-colors ${
        active ? "border-primary bg-primary text-white" : "border-hairline bg-surface-card text-body hover:border-primary"
      }`}
    >
      {children}
    </Link>
  );
}

const PROVIDER_LABEL: Record<LoginProvider, string> = {
  kakao: "카카오",
  google: "구글",
  apple: "Apple",
  email: "이메일",
  unknown: "알 수 없음",
};

export function providerText(person: Pick<Person, "providers"> | null | undefined): string {
  if (!person?.providers.length) return "로그인 방식 모름";
  return person.providers.map((p) => PROVIDER_LABEL[p]).join("·");
}

export function deviceText(person: Pick<Person, "devices">): string {
  const d = person.devices;
  const parts = [d.ios && `iPhone ${d.ios}`, d.android && `Android ${d.android}`, d.web && `웹 ${d.web}`].filter(Boolean);
  return parts.length ? parts.join(" · ") : "없음";
}

function Badge({ tone, children }: { tone: "gray" | "blue" | "green" | "yellow"; children: ReactNode }) {
  const cls = {
    gray: "bg-secondary-bg text-body",
    blue: "bg-blue-100 text-blue-800",
    green: "bg-green-100 text-green-800",
    yellow: "bg-yellow-100 text-yellow-800",
  }[tone];
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${cls}`}>{children}</span>;
}

export function RoleBadge({ person }: { person: Pick<Person, "role"> | null | undefined }) {
  if (!person) return <Badge tone="gray">탈퇴/비회원</Badge>;
  if (person.role === "admin") return <Badge tone="blue">관리자</Badge>;
  if (person.role === "staff") return <Badge tone="green">봉사자</Badge>;
  if (!person.role) return <Badge tone="yellow">프로필 미완성</Badge>;
  return null;
}

/** 사람 한 줄: 이름, 역할, 목장 · 로그인 방식 · 이메일. 누르면 사용자 상세로 */
export function PersonLine({ person, who }: { person: Person | null | undefined; who?: string | null }) {
  const name = person?.name || person?.email || who || "알 수 없는 사용자";
  const body = (
    <span className="flex min-w-0 flex-col">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-sm font-bold text-ink">{name}</span>
        {person ? <RoleBadge person={person} /> : <Badge tone="gray">{who ? "비회원 주문" : "탈퇴/알 수 없음"}</Badge>}
      </span>
      {person && (
        <span className="truncate text-xs text-mute">
          {[person.church_group || "목장 없음", providerText(person), person.name ? person.email : null].filter(Boolean).join(" · ")}
        </span>
      )}
    </span>
  );
  if (!person) return body;
  return (
    <Link to={`/admin/users/${person.id}`} className="min-w-0 rounded-lg hover:underline">
      {body}
    </Link>
  );
}

export function EventRow({ event, person, hidePerson = false }: { event: ActivityEvent; person?: Person; hidePerson?: boolean }) {
  return (
    <li className="py-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 break-words text-sm font-medium text-ink">{event.detail || "-"}</p>
          {event.meta && <p className="line-clamp-2 break-words text-[11px] text-mute">{event.meta}</p>}
        </div>
        <time dateTime={event.at} className="shrink-0 pt-0.5 text-[11px] tabular-nums text-mute">
          {formatKst(event.at)}
        </time>
      </div>
      {!hidePerson && (
        <div className="mt-1">
          <PersonLine person={person} who={event.who} />
        </div>
      )}
    </li>
  );
}

/** 많은 순 막대 목록 (메뉴별 수량 등) */
export function RankBars({ rows, unit, limit = 10 }: { rows: Array<{ label: string; count: number }>; unit: string; limit?: number }) {
  const max = rows[0]?.count || 1;
  return (
    <ul className="space-y-2">
      {rows.slice(0, limit).map((r) => (
        <li key={r.label} className="text-sm">
          <div className="mb-0.5 flex justify-between gap-2">
            <span className="truncate text-ink">{r.label}</span>
            <span className="shrink-0 tabular-nums text-body">
              {r.count.toLocaleString("ko-KR")}
              {unit}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-secondary-bg">
            <div className="h-1.5 rounded-full bg-primary" style={{ width: `${(r.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
