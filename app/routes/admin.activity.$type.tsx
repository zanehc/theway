import { useParams, useSearchParams } from "@remix-run/react";
import {
  ACTIVITY_LABEL,
  ACTIVITY_TABS,
  ALL_TIME,
  AdminHeader,
  AdminPage,
  Chip,
  ChipRow,
  Empty,
  EventRow,
  ListSkeleton,
  LoadError,
  PERIOD_OPTIONS,
  Panel,
  PersonLine,
  RankBars,
  deviceText,
  formatKst,
  parsePeriodParam,
  periodLabel,
  useAdminApi,
  type ActivityEvent,
  type ActivityType,
  type Person,
} from "~/components/admin/ActivityBits";

type PeopleResult = { type: "users" | "active"; people: Person[] };
type EventResult = {
  type: ActivityType;
  events: ActivityEvent[];
  truncated: boolean;
  byUser: Array<{ key: string; userId: string | null; who: string | null; count: number; last: string }>;
  menus?: Array<{ label: string; count: number }>;
  people: Record<string, Person>;
};

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

// 요약 숫자를 눌렀을 때: 사용자별 집계와 전체 내역(누가 · 언제 · 무엇을)
export default function AdminActivityDetail() {
  const { type: rawType = "" } = useParams();
  const [params] = useSearchParams();
  const type = (ACTIVITY_TABS as string[]).includes(rawType) ? (rawType as ActivityType) : null;
  const period = parsePeriodParam(params.get("period"));
  const allTime = type ? ALL_TIME.includes(type) : false;
  const date = !allTime && isDate(params.get("date")) ? params.get("date") : null;

  const query = `view=list&type=${type ?? ""}&period=${period}${date ? `&date=${date}` : ""}`;
  const { data, error, stale, reload } = useAdminApi<PeopleResult | EventResult>(query);

  if (!type) {
    return (
      <AdminPage>
        <AdminHeader title="이용 현황" back="/admin/activity" backLabel="이용 현황" />
        <Empty>알 수 없는 내역입니다.</Empty>
      </AdminPage>
    );
  }

  const link = (t: ActivityType, p = period, d: string | null = date) => {
    const qs = new URLSearchParams();
    if (p !== 30) qs.set("period", String(p));
    if (d && !ALL_TIME.includes(t)) qs.set("date", d);
    const s = qs.toString();
    return `/admin/activity/${t}${s ? `?${s}` : ""}`;
  };
  const dayTitle = date ? ` · ${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일` : "";
  const sub = allTime ? "전체 기간" : date ? "이날 하루의 기록" : periodLabel(period);
  const shown = data && data.type === type ? data : null;

  return (
    <AdminPage>
      <AdminHeader
        title={`${ACTIVITY_LABEL[type]}${dayTitle}`}
        sub={sub}
        back={period === 30 ? "/admin/activity" : `/admin/activity?period=${period}`}
        backLabel="이용 현황"
      />

      <ChipRow label="내역 종류">
        {ACTIVITY_TABS.map((t) => (
          <Chip key={t} to={link(t)} active={t === type}>
            {ACTIVITY_LABEL[t]}
          </Chip>
        ))}
      </ChipRow>
      {!allTime && (
        <ChipRow label="기간">
          {date ? (
            <Chip to={link(type, period, null)}>날짜 해제 ✕</Chip>
          ) : (
            PERIOD_OPTIONS.map((p) => (
              <Chip key={p.value} to={link(type, p.value)} active={p.value === period}>
                {p.label}
              </Chip>
            ))
          )}
        </ChipRow>
      )}

      {error && !shown ? (
        <LoadError message={error} onRetry={reload} />
      ) : !shown ? (
        <ListSkeleton />
      ) : (
        <div aria-busy={stale} className={stale ? "opacity-60 transition-opacity" : "transition-opacity"}>
          {"events" in shown ? <EventList data={shown} /> : <PeopleList people={shown.people} type={shown.type} />}
        </div>
      )}
    </AdminPage>
  );
}

function PeopleList({ people, type }: { people: Person[]; type: "users" | "active" }) {
  if (people.length === 0) return <Empty>사용자가 없습니다.</Empty>;
  return (
    <Panel title={`${people.length}명`}>
      <ul className="divide-y divide-hairline-soft">
        {people.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
            <PersonLine person={p} />
            <span className="shrink-0 text-right text-[11px] leading-tight text-mute">
              {type === "users" ? <>가입 {formatKst(p.created_at, true)}</> : <>접속 {formatKst(p.last_sign_in_at, true)}</>}
              <br />
              {type === "users" ? <>접속 {formatKst(p.last_sign_in_at, true)}</> : <>기기 {deviceText(p)}</>}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function EventList({ data }: { data: EventResult }) {
  const { events, byUser, people, menus, truncated } = data;
  if (events.length === 0) return <Empty>기록이 없습니다.</Empty>;
  return (
    <>
      <div className="grid gap-x-4 lg:grid-cols-2">
        <Panel title={`사용자별 (${byUser.length}명)`}>
          <ul className="divide-y divide-hairline-soft">
            {byUser.slice(0, 50).map((u) => (
              <li key={u.key} className="flex items-center justify-between gap-3 py-2.5">
                <PersonLine person={u.userId ? people[u.userId] : undefined} who={u.who} />
                <span className="shrink-0 text-right">
                  <span className="block text-sm font-bold tabular-nums text-ink">{u.count}건</span>
                  <span className="block text-[11px] text-mute">최근 {formatKst(u.last)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        {menus && menus.length > 0 && (
          <Panel title="많이 주문한 메뉴">
            <RankBars rows={menus} unit="개" limit={12} />
          </Panel>
        )}
      </div>

      <Panel title={`전체 내역 (${truncated ? `최근 ${events.length}건` : `${events.length}건`})`}>
        <ul className="divide-y divide-hairline-soft">
          {events.map((e, i) => (
            <EventRow key={i} event={e} person={e.userId ? people[e.userId] : undefined} />
          ))}
        </ul>
      </Panel>
    </>
  );
}
