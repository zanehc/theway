import type { SupabaseClient } from "@supabase/supabase-js";

// 주문 금액은 여기서만 계산한다. 화면이 보낸 unit_price / total_price / total_amount 는 쓰지 않는다.
// 화면 계산(orders.new.tsx, OrderReviewSheet.tsx)과 같은 규칙:
//   품목 금액 = 메뉴 가격 × 수량 (옵션은 가격에 영향 없음)
//   할인 = min(소계, round(소계 × 쿠폰 할인율 / 100)), 최종 = 소계 - 할인
// 실제 저장은 DB 함수(create_order_with_items / update_order_items, 마이그레이션 20261221120000)가
// 같은 공식으로 다시 계산해 한 트랜잭션으로 한다. 여기서는 저장 전에 잘못된 요청을 안내 문구와 함께 걸러낸다.
//
// 판매 중지(is_available = false) 메뉴:
//   새 주문에는 넣을 수 없다. 주문 수정에서는 원래 주문에 있던 수량까지만 남길 수 있다
//   (keepUnavailable 에 메뉴별 원래 수량을 넘긴다).

const MAX_QUANTITY_PER_ITEM = 99;
const MAX_ITEMS_PER_ORDER = 200;

export class OrderPricingError extends Error {}

export type PricedOrderItem = {
  menu_id: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  notes?: string;
};

export const UNAVAILABLE_MENU_MESSAGE = "판매가 중지된 메뉴가 있습니다. 해당 메뉴를 빼고 다시 주문해주세요.";

export async function priceOrderItems(
  rawItems: unknown,
  serviceClient: SupabaseClient,
  options: { keepUnavailable?: Map<string, number> } = {}
): Promise<{ items: PricedOrderItem[]; subtotal: number }> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new OrderPricingError("주문 항목을 입력해주세요.");
  }
  if (rawItems.length > MAX_ITEMS_PER_ORDER) {
    throw new OrderPricingError("한 번에 주문할 수 있는 수량을 넘었습니다.");
  }

  const requested = rawItems.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const menuId = typeof item.menu_id === "string" ? item.menu_id.trim() : "";
    const quantity = Number(item.quantity ?? 1);
    if (!menuId || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_ITEM) {
      throw new OrderPricingError("주문 항목이 올바르지 않습니다.");
    }
    const notes = typeof item.notes === "string" && item.notes.trim()
      ? item.notes.trim().slice(0, 200)
      : undefined;
    return { menuId, quantity, notes };
  });

  const menuIds = Array.from(new Set(requested.map((r) => r.menuId)));
  const { data: menus, error } = await serviceClient
    .from("menus")
    .select("id, price, is_available")
    .in("id", menuIds);

  if (error) {
    throw new Error(`menus_select - ${error.message}`);
  }

  const priceById = new Map(
    (menus || []).map((m: { id: string; price: number | string }) => [m.id, Number(m.price)])
  );
  const unavailable = new Set(
    (menus || []).filter((m: { is_available: boolean | null }) => m.is_available !== true).map((m: { id: string }) => m.id)
  );

  // 판매 중지 메뉴는 (수정일 때) 원래 수량까지만 허용
  const requestedByMenu = new Map<string, number>();
  for (const { menuId, quantity } of requested) {
    requestedByMenu.set(menuId, (requestedByMenu.get(menuId) ?? 0) + quantity);
  }
  for (const [menuId, quantity] of requestedByMenu) {
    if (unavailable.has(menuId) && quantity > (options.keepUnavailable?.get(menuId) ?? 0)) {
      throw new OrderPricingError(UNAVAILABLE_MENU_MESSAGE);
    }
  }

  const items = requested.map(({ menuId, quantity, notes }) => {
    const unitPrice = priceById.get(menuId);
    if (unitPrice === undefined || !Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new OrderPricingError("주문할 수 없는 메뉴가 있습니다. 메뉴를 다시 담아주세요.");
    }
    return {
      menu_id: menuId,
      quantity,
      unit_price: unitPrice,
      total_price: unitPrice * quantity,
      notes,
    };
  });

  const subtotal = items.reduce((sum, item) => sum + item.total_price, 0);
  return { items, subtotal };
}

export function couponDiscount(subtotal: number, discountPercent: number) {
  const percent = Number(discountPercent);
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.min(subtotal, Math.round((subtotal * percent) / 100));
}

// DB 함수가 RAISE 한 오류(message 가 아래 키)를 화면 문구로 바꾼다. 해당하지 않으면 null.
const ORDER_WRITE_ERROR_MESSAGES: Record<string, string> = {
  order_items_invalid: "주문 항목이 올바르지 않습니다.",
  menu_not_found: "주문할 수 없는 메뉴가 있습니다. 메뉴를 다시 담아주세요.",
  menu_unavailable: UNAVAILABLE_MENU_MESSAGE,
  coupon_unavailable: "사용할 수 없는 쿠폰입니다. 다시 확인해주세요.",
  order_not_found: "수정할 주문을 찾지 못했습니다.",
  order_not_editable: "제조가 시작된 주문은 수정할 수 없습니다.",
};

export function orderWriteErrorMessage(error: unknown): string | null {
  const message = error && typeof error === "object" && "message" in error
    ? String((error as { message?: unknown }).message ?? "")
    : "";
  return ORDER_WRITE_ERROR_MESSAGES[message] ?? null;
}
