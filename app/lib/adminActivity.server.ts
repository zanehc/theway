// 관리자 "이용 현황" 조회 (app/routes/admin.activity.*, admin.users.$id).
//
// service role 클라이언트는 RLS 를 우회해 모든 사용자의 기록을 읽는다. 그래서 이 파일의 함수는
// requireRole(request, ["admin"]) 를 통과한 API 라우트(api.admin-activity.tsx)에서만 부른다.
//
// 새로 모으는 기록은 없다. 앱이 이미 저장하는 것만 보여 준다:
// 가입(users), 로그인 방식·마지막 로그인(auth.users), 주문·품목·취소(orders, order_items),
// 쿠폰 발급·사용(coupons), 보낸 알림(notifications), 알림 받는 기기(device_tokens, push_subscriptions).
// 푸시 토큰·구독 주소 같은 값은 화면으로 내보내지 않는다.
import type { SupabaseClient, User as AuthUser } from "@supabase/supabase-js";

export type ActivityType =
  | "users"
  | "active"
  | "orders"
  | "cancelled"
  | "coupons"
  | "notifications"
  | "devices";

export const ACTIVITY_TYPES: ActivityType[] = [
  "users",
  "active",
  "orders",
  "cancelled",
  "coupons",
  "notifications",
  "devices",
];

/** 기간이 의미 없는(전체 기간 목록인) 종류 */
export const ALL_TIME_TYPES: ActivityType[] = ["users", "devices"];

export const PERIODS = [7, 30, 90, 365, 0] as const; // 0 = 전체 기간
export type Period = (typeof PERIODS)[number];

export function isActivityType(v: string | null): v is ActivityType {
  return !!v && (ACTIVITY_TYPES as string[]).includes(v);
}

export function parsePeriod(v: string | null): Period {
  const n = Number(v);
  return (PERIODS as readonly number[]).includes(n) ? (n as Period) : 30;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** ISO 시각 → 한국 날짜(YYYY-MM-DD) */
export function kstDate(iso: string): string {
  return new Date(new Date(iso).getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export function isKstDate(v: string | null): v is string {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00+09:00`));
}

function kstDayRange(date: string): [string, string] {
  const start = new Date(`${date}T00:00:00+09:00`);
  return [start.toISOString(), new Date(start.getTime() + DAY_MS).toISOString()];
}

function recentKstDates(n: number): string[] {
  const base = new Date(`${kstDate(new Date().toISOString())}T00:00:00+09:00`).getTime();
  return Array.from({ length: n }, (_, i) => kstDate(new Date(base - (n - 1 - i) * DAY_MS).toISOString()));
}

/** 최근 n개월의 한국 기준 월(YYYY-MM, 오래된 것부터) */
function recentKstMonths(n: number): string[] {
  const [y, m] = kstDate(new Date().toISOString()).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/** 조회 구간 [from, to). date 가 있으면 그날 하루, 없으면 최근 period 일(0 이면 전체). */
function range(period: Period, date?: string): { from: string | null; to: string | null } {
  if (date) {
    const [from, to] = kstDayRange(date);
    return { from, to };
  }
  return { from: period ? new Date(Date.now() - period * DAY_MS).toISOString() : null, to: null };
}

function inRange(iso: string | null | undefined, r: { from: string | null; to: string | null }) {
  if (!iso) return false;
  if (r.from && iso < r.from) return false;
  if (r.to && iso >= r.to) return false;
  return true;
}

// ---------------------------------------------------------------- 사람

export type LoginProvider = "google" | "kakao" | "apple" | "email" | "unknown";

export interface Person {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  church_group: string | null;
  created_at: string | null;
  /** 가입할 때 쓴 로그인 방식과 연결된 다른 방식 */
  providers: LoginProvider[];
  last_sign_in_at: string | null;
  /** 알림 받는 기기 수 (토큰 값은 보내지 않는다) */
  devices: { ios: number; android: number; web: number };
}

function toProvider(v: unknown): LoginProvider {
  return v === "google" || v === "kakao" || v === "apple" || v === "email" ? v : "unknown";
}

function providersOf(u: AuthUser | undefined): LoginProvider[] {
  if (!u) return [];
  const list = Array.isArray(u.app_metadata?.providers) ? u.app_metadata.providers : [u.app_metadata?.provider];
  const out = Array.from(new Set(list.map(toProvider))).filter((p) => p !== "unknown");
  return out.length ? out : ["unknown"];
}

async function listAuthUsers(db: SupabaseClient): Promise<Map<string, AuthUser>> {
  const map = new Map<string, AuthUser>();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) map.set(u.id, u);
    if (data.users.length < 1000) break;
  }
  return map;
}

type DeviceRow = { user_id: string | null; platform?: string | null; created_at: string; updated_at?: string | null };

async function loadDevices(db: SupabaseClient) {
  const [tokens, subs] = await Promise.all([
    db.from("device_tokens").select("user_id, platform, created_at, updated_at"),
    db.from("push_subscriptions").select("user_id, created_at"),
  ]);
  if (tokens.error) throw tokens.error;
  if (subs.error) throw subs.error;
  const app = (tokens.data ?? []) as DeviceRow[];
  const web = ((subs.data ?? []) as DeviceRow[]).map((s) => ({ ...s, platform: "web" }));
  return [...app, ...web];
}

export async function loadPeople(db: SupabaseClient): Promise<Map<string, Person>> {
  const [usersRes, authUsers, devices] = await Promise.all([
    db.from("users").select("id, name, email, role, church_group, created_at"),
    listAuthUsers(db),
    loadDevices(db),
  ]);
  if (usersRes.error) throw usersRes.error;

  const deviceCount = new Map<string, Person["devices"]>();
  for (const d of devices) {
    if (!d.user_id) continue;
    const c = deviceCount.get(d.user_id) ?? { ios: 0, android: 0, web: 0 };
    if (d.platform === "ios") c.ios++;
    else if (d.platform === "android") c.android++;
    else c.web++;
    deviceCount.set(d.user_id, c);
  }

  const map = new Map<string, Person>();
  for (const u of usersRes.data ?? []) {
    const a = authUsers.get(u.id);
    map.set(u.id, {
      id: u.id,
      name: u.name ?? null,
      email: u.email ?? a?.email ?? null,
      role: u.role ?? null,
      church_group: u.church_group ?? null,
      created_at: u.created_at ?? a?.created_at ?? null,
      providers: providersOf(a),
      last_sign_in_at: a?.last_sign_in_at ?? null,
      devices: deviceCount.get(u.id) ?? { ios: 0, android: 0, web: 0 },
    });
  }
  // 프로필(users 행)을 만들기 전에 멈춘 로그인 계정도 사람 목록에 넣는다.
  for (const [id, a] of authUsers) {
    if (map.has(id)) continue;
    map.set(id, {
      id,
      name: null,
      email: a.email ?? null,
      role: null,
      church_group: null,
      created_at: a.created_at ?? null,
      providers: providersOf(a),
      last_sign_in_at: a.last_sign_in_at ?? null,
      devices: deviceCount.get(id) ?? { ios: 0, android: 0, web: 0 },
    });
  }
  return map;
}

// ---------------------------------------------------------------- 기록

export interface ActivityEvent {
  at: string;
  userId: string | null;
  /** 계정이 없는 주문(비회원)의 주문자 이름 등 */
  who?: string | null;
  /** 무엇을: 주문 품목, 취소 사유, 알림 문구 등 */
  detail: string;
  /** 보조 정보: 금액, 상태, 목장 등 */
  meta?: string;
}

const STATUS_LABEL: Record<string, string> = {
  pending: "대기",
  preparing: "제조중",
  ready: "제조완료",
  completed: "픽업완료",
  cancelled: "취소",
};

const NOTIFICATION_LABEL: Record<string, string> = {
  new_order: "새 주문",
  group_order: "목장 주문",
  order_status: "주문 상태",
  order_confirmation: "주문 접수",
  order_cancelled: "주문 취소",
  announcement: "공지",
};

const won = (n: number | string | null | undefined) => `₩${Math.round(Number(n) || 0).toLocaleString("ko-KR")}`;

type OrderRow = {
  id: string;
  user_id: string | null;
  customer_name: string | null;
  church_group: string | null;
  total_amount: number | string | null;
  status: string;
  payment_method: string | null;
  payment_status: string | null;
  cancellation_reason: string | null;
  order_number: string | null;
  discount_amount: number | string | null;
  created_at: string;
  updated_at: string | null;
  order_items?: Array<{ quantity: number; menu: { name: string } | null }> | null;
};

const ORDER_SELECT =
  "id, user_id, customer_name, church_group, total_amount, status, payment_method, payment_status, cancellation_reason, order_number, discount_amount, created_at, updated_at, order_items(quantity, menu:menus(name))";

function itemsText(o: OrderRow): string {
  const items = (o.order_items ?? []).map((i) => `${i.menu?.name ?? "삭제된 메뉴"} ${i.quantity}`);
  return items.length ? items.join(", ") : "품목 없음";
}

function orderMeta(o: OrderRow): string {
  return [
    won(o.total_amount),
    STATUS_LABEL[o.status] ?? o.status,
    o.payment_method === "transfer" ? "계좌이체" : o.payment_method === "cash" ? "현금" : null,
    o.payment_status === "confirmed" ? "결제확인" : "결제대기",
    Number(o.discount_amount) > 0 ? `쿠폰 -${won(o.discount_amount)}` : null,
    o.church_group,
    o.order_number ? `#${o.order_number}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

async function loadOrders(
  db: SupabaseClient,
  opts: { from?: string | null; to?: string | null; userId?: string; limit: number; dateColumn?: "created_at" | "updated_at"; cancelledOnly?: boolean }
): Promise<OrderRow[]> {
  const column = opts.dateColumn ?? "created_at";
  let q = db.from("orders").select(ORDER_SELECT).order(column, { ascending: false }).limit(opts.limit);
  if (opts.from) q = q.gte(column, opts.from);
  if (opts.to) q = q.lt(column, opts.to);
  if (opts.userId) q = q.eq("user_id", opts.userId);
  if (opts.cancelledOnly) q = q.eq("status", "cancelled");
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as unknown as OrderRow[];
}

type CouponRow = {
  id: string;
  discount_percent: number;
  target_type: string;
  target_user_id: string | null;
  target_church_group: string | null;
  description: string | null;
  used_at: string | null;
  used_by_user_id: string | null;
  created_by: string | null;
  created_at: string;
};

function couponEvents(rows: CouponRow[], people: Map<string, Person>, r: { from: string | null; to: string | null }, userId?: string) {
  const events: ActivityEvent[] = [];
  for (const c of rows) {
    const target =
      c.target_type === "group"
        ? `${c.target_church_group ?? "?"} 목장 전체`
        : people.get(c.target_user_id ?? "")?.name || "개인";
    const about = `${c.discount_percent}% 쿠폰${c.description ? ` (${c.description})` : ""}`;
    if (inRange(c.created_at, r) && (!userId || c.target_user_id === userId)) {
      events.push({
        at: c.created_at,
        userId: c.target_type === "user" ? c.target_user_id : null,
        who: c.target_type === "group" ? `${c.target_church_group ?? "?"} 목장` : null,
        detail: `${about} 발급`,
        meta: `대상: ${target}${c.created_by ? ` · 발급: ${people.get(c.created_by)?.name ?? "관리자"}` : ""}`,
      });
    }
    if (c.used_at && inRange(c.used_at, r) && (!userId || c.used_by_user_id === userId)) {
      events.push({ at: c.used_at, userId: c.used_by_user_id, detail: `${about} 사용`, meta: `대상: ${target}` });
    }
  }
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

async function loadCoupons(db: SupabaseClient): Promise<CouponRow[]> {
  const { data, error } = await db
    .from("coupons")
    .select("id, discount_percent, target_type, target_user_id, target_church_group, description, used_at, used_by_user_id, created_by, created_at")
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) throw error;
  return (data ?? []) as CouponRow[];
}

async function loadNotifications(
  db: SupabaseClient,
  opts: { from?: string | null; to?: string | null; userId?: string; limit: number }
): Promise<ActivityEvent[]> {
  let q = db
    .from("notifications")
    .select("user_id, type, message, created_at")
    .order("created_at", { ascending: false })
    .limit(opts.limit);
  if (opts.from) q = q.gte("created_at", opts.from);
  if (opts.to) q = q.lt("created_at", opts.to);
  if (opts.userId) q = q.eq("user_id", opts.userId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((n) => ({
    at: n.created_at,
    userId: n.user_id,
    detail: n.message ?? "",
    meta: NOTIFICATION_LABEL[n.type] ?? n.type,
  }));
}

const PLATFORM_LABEL: Record<string, string> = { ios: "iPhone 앱", android: "Android 앱", web: "웹 브라우저 알림" };

function deviceEvents(rows: DeviceRow[], userId?: string): ActivityEvent[] {
  return rows
    .filter((d) => !userId || d.user_id === userId)
    .map((d) => ({
      at: d.updated_at ?? d.created_at,
      userId: d.user_id,
      detail: PLATFORM_LABEL[d.platform ?? "web"] ?? d.platform ?? "기기",
      meta: `등록 ${d.created_at.slice(0, 10)}`,
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** 사용자별 건수 (많은 순) */
function countByUser(events: ActivityEvent[]) {
  const map = new Map<string, { key: string; userId: string | null; who: string | null; count: number; last: string }>();
  for (const e of events) {
    const key = e.userId ?? `who:${e.who ?? "-"}`;
    const cur = map.get(key);
    if (cur) {
      cur.count++;
      if (e.at > cur.last) cur.last = e.at;
    } else {
      map.set(key, { key, userId: e.userId, who: e.who ?? null, count: 1, last: e.at });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || b.last.localeCompare(a.last));
}

/** 주문 기록의 메뉴별 수량 */
function countMenus(orders: OrderRow[]) {
  const map = new Map<string, number>();
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    for (const i of o.order_items ?? []) {
      const name = i.menu?.name ?? "삭제된 메뉴";
      map.set(name, (map.get(name) ?? 0) + (i.quantity || 0));
    }
  }
  return Array.from(map, ([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
}

/** 화면에 필요한 사람 정보만 남긴다 */
function pick(people: Map<string, Person>, ids: Array<string | null | undefined>): Record<string, Person> {
  const out: Record<string, Person> = {};
  for (const id of ids) {
    if (id && people.has(id)) out[id] = people.get(id)!;
  }
  return out;
}

// ---------------------------------------------------------------- 요약

export async function loadOverview(db: SupabaseClient, period: Period) {
  const r = range(period);
  const months = recentKstMonths(12);
  // 막대: 7·30일은 최근 14일 일별, 그보다 길면 최근 12개월 월별
  const chartFrom = new Date(`${months[0]}-01T00:00:00+09:00`).toISOString();
  const earliest = r.from && r.from < chartFrom ? r.from : r.from ? chartFrom : null;

  const [people, orders, coupons, notifications, devices] = await Promise.all([
    loadPeople(db),
    loadOrders(db, { from: earliest, limit: 5000 }),
    loadCoupons(db),
    loadNotifications(db, { from: earliest, limit: 10000 }),
    loadDevices(db),
  ]);

  const list = Array.from(people.values());
  const ordersIn = orders.filter((o) => inRange(o.created_at, r));
  const live = ordersIn.filter((o) => o.status !== "cancelled");
  const cancelledIn = orders.filter((o) => o.status === "cancelled" && inRange(o.updated_at ?? o.created_at, r));
  const notifIn = notifications.filter((n) => inRange(n.at, r));
  const couponIn = couponEvents(coupons, people, r);

  const days = recentKstDates(14).map((date) => ({ date, orders: 0, signups: 0, notifications: 0 }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const o of orders) {
    const d = byDate.get(kstDate(o.created_at));
    if (d) d.orders++;
  }
  for (const p of list) {
    const d = p.created_at ? byDate.get(kstDate(p.created_at)) : undefined;
    if (d) d.signups++;
  }
  for (const n of notifications) {
    const d = byDate.get(kstDate(n.at));
    if (d) d.notifications++;
  }
  const monthly = months.map((month) => ({ date: month, orders: 0, signups: 0, notifications: 0 }));
  const byMonth = new Map(monthly.map((m) => [m.date, m]));
  for (const o of orders) {
    const m = byMonth.get(kstDate(o.created_at).slice(0, 7));
    if (m) m.orders++;
  }
  for (const p of list) {
    const m = p.created_at ? byMonth.get(kstDate(p.created_at).slice(0, 7)) : undefined;
    if (m) m.signups++;
  }
  for (const n of notifications) {
    const m = byMonth.get(kstDate(n.at).slice(0, 7));
    if (m) m.notifications++;
  }

  return {
    period,
    totalUsers: list.length,
    newUsers: list.filter((p) => inRange(p.created_at, r)).length,
    admins: list.filter((p) => p.role === "admin").length,
    staff: list.filter((p) => p.role === "staff").length,
    activeUsers: list.filter((p) => inRange(p.last_sign_in_at, r)).length,
    orders: ordersIn.length,
    orderers: new Set(ordersIn.map((o) => o.user_id ?? `who:${o.customer_name}`)).size,
    revenue: live.reduce((s, o) => s + (Number(o.total_amount) || 0), 0),
    cancelled: cancelledIn.length,
    couponsIssued: couponIn.filter((e) => e.detail.endsWith("발급")).length,
    couponsUsed: couponIn.filter((e) => e.detail.endsWith("사용")).length,
    notifications: notifIn.length,
    notified: new Set(notifIn.map((n) => n.userId)).size,
    appDevices: devices.filter((d) => d.platform === "ios" || d.platform === "android").length,
    webDevices: devices.filter((d) => d.platform === "web").length,
    providers: (["kakao", "google", "apple", "email"] as LoginProvider[]).map((p) => ({
      provider: p,
      count: list.filter((x) => x.providers[0] === p).length,
    })),
    daily: days,
    monthly,
  };
}

// ---------------------------------------------------------------- 상세 내역

export async function loadActivity(db: SupabaseClient, type: ActivityType, period: Period, date?: string) {
  const people = await loadPeople(db);

  if (type === "users" || type === "active") {
    const r = range(period, date);
    const list = Array.from(people.values())
      .filter((p) => type === "users" || inRange(p.last_sign_in_at, r))
      .sort((a, b) =>
        type === "users"
          ? (b.created_at ?? "").localeCompare(a.created_at ?? "")
          : (b.last_sign_in_at ?? "").localeCompare(a.last_sign_in_at ?? "")
      );
    return { type, period, date: date ?? null, people: list };
  }

  const r = range(period, date);
  let events: ActivityEvent[] = [];
  let menus: Array<{ label: string; count: number }> | undefined;
  const LIMIT = 500;

  if (type === "orders" || type === "cancelled") {
    const orders = await loadOrders(db, {
      from: r.from,
      to: r.to,
      limit: LIMIT,
      dateColumn: type === "cancelled" ? "updated_at" : "created_at",
      cancelledOnly: type === "cancelled",
    });
    events = orders.map((o) => ({
      at: type === "cancelled" ? o.updated_at ?? o.created_at : o.created_at,
      userId: o.user_id,
      who: o.user_id ? null : o.customer_name,
      detail: type === "cancelled" ? `취소 사유: ${o.cancellation_reason || "적지 않음"}` : itemsText(o),
      meta: type === "cancelled" ? `${itemsText(o)} · ${orderMeta(o)}` : orderMeta(o),
    }));
    if (type === "orders") menus = countMenus(orders);
  } else if (type === "coupons") {
    events = couponEvents(await loadCoupons(db), people, r).slice(0, LIMIT);
  } else if (type === "notifications") {
    events = await loadNotifications(db, { from: r.from, to: r.to, limit: LIMIT });
  } else if (type === "devices") {
    events = deviceEvents(await loadDevices(db));
  }

  return {
    type,
    period,
    date: date ?? null,
    events,
    truncated: events.length >= LIMIT,
    byUser: countByUser(events),
    menus,
    people: pick(people, events.map((e) => e.userId)),
  };
}

// ---------------------------------------------------------------- 사용자 한 명

export async function loadUserActivity(db: SupabaseClient, userId: string) {
  const people = await loadPeople(db);
  const person = people.get(userId);
  if (!person) return null;

  const all = { from: null, to: null };
  const [orders, coupons, notifications, devices] = await Promise.all([
    loadOrders(db, { userId, limit: 200 }),
    loadCoupons(db),
    loadNotifications(db, { userId, limit: 100 }),
    loadDevices(db),
  ]);

  const live = orders.filter((o) => o.status !== "cancelled");
  return {
    person,
    stats: {
      orders: orders.length,
      spent: live.reduce((s, o) => s + (Number(o.total_amount) || 0), 0),
      cancelled: orders.length - live.length,
      lastOrderAt: orders[0]?.created_at ?? null,
    },
    orders: orders.map((o) => ({
      at: o.created_at,
      userId,
      detail: itemsText(o),
      meta: orderMeta(o) + (o.status === "cancelled" && o.cancellation_reason ? ` · 사유: ${o.cancellation_reason}` : ""),
    })),
    menus: countMenus(orders),
    coupons: couponEvents(coupons, people, all, userId),
    notifications,
    devices: deviceEvents(devices, userId),
  };
}
