// 새 주문을 실제로 넣는 단 하나의 경로. 주문 화면(orders.new.tsx)과 AI 주문(api.ai-order.tsx)이 함께 쓴다.
// 호출하기 전에 access token 을 검증해 user 를 얻어야 하고, db 는 service role 클라이언트여야 한다
// (일반 사용자는 RLS 때문에 orders / order_items 에 직접 쓰지 못한다).
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createOrder, getCouponById, redeemCoupon, OrderCreationError } from "~/lib/database";
import { priceOrderItems, couponDiscount, OrderPricingError } from "~/lib/orderPricing.server";

function getSupabaseErrorDetail(error: unknown) {
  if (error && typeof error === "object") {
    const code = "code" in error ? (error as { code?: string }).code : null;
    const message = "message" in error ? (error as { message?: string }).message : null;
    return [code, message].filter(Boolean).join(": ");
  }

  return String(error);
}

async function ensureOrderUserProfile(
  client: SupabaseClient,
  payload: { userId: string; email: string; name: string; churchGroup: string }
) {
  const { data: existingProfile, error: selectError } = await client
    .from("users")
    .select("id, name, church_group")
    .eq("id", payload.userId)
    .maybeSingle();

  if (selectError) {
    throw new Error(`users_select - ${getSupabaseErrorDetail(selectError)}`);
  }

  if (existingProfile) {
    const needsProfileUpdate =
      existingProfile.name !== payload.name ||
      existingProfile.church_group !== payload.churchGroup;

    if (needsProfileUpdate) {
      const { error: updateError } = await client
        .from("users")
        .update({
          name: payload.name,
          church_group: payload.churchGroup,
          updated_at: new Date().toISOString(),
        })
        .eq("id", payload.userId);

      if (updateError) {
        throw new Error(`users_update - ${getSupabaseErrorDetail(updateError)}`);
      }
    }

    return;
  }

  // User doesn't exist by ID — insert a new row
  const { error: insertError } = await client
    .from("users")
    .insert({
      id: payload.userId,
      email: payload.email || null,
      name: payload.name,
      church_group: payload.churchGroup,
      role: "customer",
      updated_at: new Date().toISOString(),
    });

  if (!insertError) return;

  if (insertError.code !== "23505") {
    throw new Error(`users_insert - ${getSupabaseErrorDetail(insertError)}`);
  }

  // 23505: unique constraint — could be email conflict when the same person uses multiple
  // OAuth providers (e.g. Google + Kakao). Verify if our UUID actually has a row now.
  const { data: verifyProfile } = await client
    .from("users")
    .select("id")
    .eq("id", payload.userId)
    .maybeSingle();

  if (verifyProfile) return;

  // Email unique constraint conflict: this UUID has no row yet.
  // Insert with a placeholder email unique to this UUID so the FK constraint is satisfied.
  const { error: retryError } = await client
    .from("users")
    .insert({
      id: payload.userId,
      email: `${payload.userId}@oauth-multi-provider.internal`,
      name: payload.name,
      church_group: payload.churchGroup,
      role: "customer",
      updated_at: new Date().toISOString(),
    });

  if (retryError && retryError.code !== "23505") {
    throw new Error(`users_insert - ${getSupabaseErrorDetail(retryError)}`);
  }
}

export type PlaceOrderInput = {
  /** [{ menu_id, quantity, notes? }] — 화면이 보낸 가격은 쓰지 않는다. */
  items: unknown;
  paymentMethod: "cash" | "transfer";
  notes?: string;
  couponId?: string;
  /** users 테이블에 이름·목장이 아직 없을 때만 쓰는 화면 입력값 */
  submittedName?: string;
  submittedChurchGroup?: string;
};

export type PlaceOrderResult =
  | {
      ok: true;
      orderId: string;
      orderNumber: string | null;
      subtotal: number;
      discountAmount: number;
      totalAmount: number;
    }
  | { ok: false; status: number; error: string; step?: string };

export async function placeOrder(db: SupabaseClient, user: User, input: PlaceOrderInput): Promise<PlaceOrderResult> {
  try {
    // 금액은 서버가 메뉴 가격으로 계산한다 (화면이 보낸 가격은 쓰지 않음).
    const priced = await priceOrderItems(input.items, db);
    const subtotal = priced.subtotal;

    const { data: profile } = await db
      .from("users")
      .select("name, church_group")
      .eq("id", user.id)
      .maybeSingle();

    const customerName = typeof profile?.name === "string" && profile.name.trim()
      ? profile.name.trim()
      : input.submittedName?.trim();
    const churchGroup = typeof profile?.church_group === "string" && profile.church_group.trim()
      ? profile.church_group.trim()
      : input.submittedChurchGroup?.trim();

    if (!customerName || !churchGroup) {
      return { ok: false, status: 400, error: "이름과 소속 목장을 먼저 입력해주세요." };
    }

    // 쿠폰 검증 및 할인 적용
    let discountAmount = 0;
    let appliedCouponId: string | undefined;
    const couponId = input.couponId?.trim();
    if (couponId) {
      const coupon = await getCouponById(couponId, db);
      const matchesUser = coupon?.target_type === "user" && coupon.target_user_id === user.id;
      const matchesGroup = coupon?.target_type === "group" && coupon.target_church_group === churchGroup;

      if (!coupon || !coupon.is_active || (!matchesUser && !matchesGroup)) {
        return { ok: false, status: 400, error: "사용할 수 없는 쿠폰입니다. 다시 확인해주세요." };
      }

      discountAmount = couponDiscount(subtotal, coupon.discount_percent);
      appliedCouponId = coupon.id;
    }

    const totalAmount = subtotal - discountAmount;

    // Use service role client for profile ensure so RLS doesn't block
    // multi-OAuth users (e.g. same person using both Google and Kakao).
    await ensureOrderUserProfile(db, {
      userId: user.id,
      email: user.email || "",
      name: customerName,
      churchGroup,
    });

    const order = await createOrder(
      {
        user_id: user.id,
        customer_name: customerName,
        church_group: churchGroup,
        payment_method: input.paymentMethod,
        notes: input.notes?.trim() || undefined,
        total_amount: totalAmount,
        coupon_id: appliedCouponId,
        discount_amount: discountAmount,
        items: priced.items,
      },
      db
    );

    // 1회용 쿠폰 소진 (주문 생성 후)
    if (appliedCouponId) {
      const redeemed = await redeemCoupon(appliedCouponId, user.id, order.id, db);
      if (!redeemed) {
        console.warn("⚠️ Coupon already used at redemption time:", appliedCouponId);
      }
    }

    return {
      ok: true,
      orderId: order.id,
      orderNumber: typeof order.order_number === "string" ? order.order_number : null,
      subtotal,
      discountAmount,
      totalAmount,
    };
  } catch (error) {
    if (error instanceof OrderPricingError) {
      return { ok: false, status: 400, error: error.message };
    }
    console.error("Create order error:", error);
    // DB 오류 원문은 위 서버 로그에만 남기고 화면에는 내보내지 않는다.
    return {
      ok: false,
      status: 400,
      error: "주문 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      step: error instanceof OrderCreationError ? error.step : undefined,
    };
  }
}
