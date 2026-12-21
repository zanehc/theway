import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getMetadataName, requireUser } from "~/lib/auth.server";

const ORDER_SELECT = `
  id,
  order_number,
  user_id,
  customer_name,
  church_group,
  total_amount,
  status,
  payment_status,
  payment_method,
  notes,
  discount_amount,
  coupon:coupons!orders_coupon_id_fkey (discount_percent),
  cancellation_reason,
  created_at,
  order_items (
    id,
    menu_id,
    quantity,
    unit_price,
    total_price,
    notes,
    menu:menus (id, name, price, category, is_available)
  )
`;

function normalizeProfileValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function isCompleteProfile(profile: any) {
  return Boolean(normalizeProfileValue(profile?.name) && normalizeProfileValue(profile?.church_group));
}

async function resolveUserProfile(
  serviceClient: SupabaseClient,
  user: User
) {
  const userId = user.id;
  const email = user.email || "";
  const metadataName = getMetadataName(user);

  const { data: byId, error: byIdError } = await serviceClient
    .from("users")
    .select("role, name, church_group")
    .eq("id", userId)
    .maybeSingle();

  if (byIdError) {
    return { profile: null, error: byIdError };
  }
  if (isCompleteProfile(byId) || byId?.role === "admin" || byId?.role === "staff") {
    return { profile: byId, error: null };
  }

  if (email) {
    const { data: byEmail, error: byEmailError } = await serviceClient
      .from("users")
      .select("role, name, church_group")
      .eq("email", email)
      .maybeSingle();

    if (byEmailError) {
      return { profile: byId, error: null };
    }
    if (isCompleteProfile(byEmail)) {
      return { profile: { ...byId, ...byEmail, role: byId?.role || byEmail?.role }, error: null };
    }
  }

  if (metadataName) {
    const { data: byName } = await serviceClient
      .from("users")
      .select("role, name, church_group")
      .eq("name", metadataName)
      .limit(2);

    const completeMatches = (byName || []).filter(isCompleteProfile);
    if (completeMatches.length === 1) {
      const match = completeMatches[0];
      return { profile: { ...byId, ...match, role: byId?.role || match?.role }, error: null };
    }
  }

  return { profile: byId, error: null };
}

function sortOrdersByCreatedAtDesc(orders: any[]) {
  return [...orders].sort((a, b) => {
    const aTime = new Date(a.created_at || 0).getTime();
    const bTime = new Date(b.created_at || 0).getTime();
    return bTime - aTime;
  });
}

function mergeOrdersById(orderGroups: any[][], limit: number) {
  const merged = new Map<string, any>();

  for (const orders of orderGroups) {
    for (const order of orders) {
      if (order?.id && !merged.has(order.id)) {
        merged.set(order.id, order);
      }
    }
  }

  return sortOrdersByCreatedAtDesc(Array.from(merged.values())).slice(0, limit);
}

const EDIT_LOCK_WINDOW_MS = 10 * 60 * 1000;

// Edit locks are short-lived, so one time-window query (run alongside the order query)
// replaces a second round trip keyed by the pending order ids.
async function fetchEditingOrderIds(serviceClient: SupabaseClient) {
  const since = new Date(Date.now() - EDIT_LOCK_WINDOW_MS).toISOString();
  const { data, error } = await serviceClient
    .from("notifications")
    .select("order_id, type, created_at")
    .in("type", ["order_editing_start", "order_editing_end"])
    .gte("created_at", since)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[orders/history] edit lock lookup failed:", error);
    return new Set<string>();
  }

  const latestTypeByOrder = new Map<string, string>();
  const rows = (data || []) as Array<{ order_id?: string | null; type?: string | null }>;
  for (const row of rows) {
    if (row.order_id && !latestTypeByOrder.has(row.order_id)) {
      latestTypeByOrder.set(row.order_id, row.type || "");
    }
  }

  const editing = new Set<string>();
  latestTypeByOrder.forEach((type, orderId) => {
    if (type === "order_editing_start") editing.add(orderId);
  });
  return editing;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const requestedLimit = Number(url.searchParams.get("limit") || 30);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(Math.floor(requestedLimit), 1), 200)
    : 30;
  const auth = await requireUser(request);
  if (!auth.ok) {
    return json({ error: auth.message, orders: [] }, { status: auth.status });
  }

  const userId = auth.user.id;
  const serviceClient = auth.db;

  // Supabase is in another region than the server, so every sequential query costs a full
  // round trip. The profile lookup and the user's own orders do not depend on each other.
  const [{ profile, error: profileError }, ownResult] = await Promise.all([
    resolveUserProfile(serviceClient, auth.user),
    serviceClient
      .from("orders")
      .select(ORDER_SELECT)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit),
  ]);

  if (profileError) {
    console.error("[orders/history] users 테이블 조회 실패:", profileError);
    return json({ error: "역할 확인에 실패했습니다.", orders: [] }, { status: 500 });
  }

  const isAdmin = profile?.role === "admin" || profile?.role === "staff";

  // 관리자/스태프: 전체 주문 조회 (service role, RLS 우회)
  if (isAdmin) {
    const [{ data, error }, editingIds] = await Promise.all([
      serviceClient
        .from("orders")
        .select(ORDER_SELECT)
        .order("created_at", { ascending: false })
        .limit(limit),
      fetchEditingOrderIds(serviceClient),
    ]);

    if (error) {
      console.error("Admin order history error:", error);
      return json({ error: "주문 내역을 불러오지 못했습니다.", orders: [] }, { status: 500 });
    }

    const orders = (data || []).map((order: any) => ({
      ...order,
      is_editing: order.status === "pending" && editingIds.has(order.id),
    }));
    return json({ orders, isAdmin: true }, { headers: { "Cache-Control": "no-store" } });
  }

  const { data: ownOrders, error: ownOrdersError } = ownResult;

  if (ownOrdersError) {
    console.error("API get own order history error:", ownOrdersError);
    return json({ error: "주문 내역을 불러오지 못했습니다.", orders: [] }, { status: 500 });
  }

  const churchGroup = normalizeProfileValue(profile?.church_group);
  let matchedOrders: any[] = [];

  // 같은 목장 소속이면 누가 주문했든 그 목장의 모든 주문을 함께 조회한다.
  if (churchGroup) {
    const { data, error } = await serviceClient
      .from("orders")
      .select(ORDER_SELECT)
      .eq("church_group", churchGroup)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      console.error("API get matched order history error:", error);
      return json({ error: "주문 내역을 불러오지 못했습니다.", orders: [] }, { status: 500 });
    }

    matchedOrders = data || [];
  }

  return json(
    {
      orders: mergeOrdersById([ownOrders || [], matchedOrders], limit),
      isAdmin: false,
      matchByProfile: Boolean(churchGroup),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
