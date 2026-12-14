import type { SupabaseClient } from "@supabase/supabase-js";

// 주문 금액은 여기서만 계산한다. 화면이 보낸 unit_price / total_price / total_amount 는 쓰지 않는다.
// 화면 계산(orders.new.tsx, OrderReviewSheet.tsx)과 같은 규칙:
//   품목 금액 = 메뉴 가격 × 수량 (옵션은 가격에 영향 없음)
//   할인 = min(소계, round(소계 × 쿠폰 할인율 / 100)), 최종 = 소계 - 할인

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

export async function priceOrderItems(
  rawItems: unknown,
  serviceClient: SupabaseClient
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
    .select("id, price")
    .in("id", menuIds);

  if (error) {
    throw new Error(`menus_select - ${error.message}`);
  }

  const priceById = new Map(
    (menus || []).map((m: { id: string; price: number | string }) => [m.id, Number(m.price)])
  );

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
