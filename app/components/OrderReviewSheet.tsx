import type { Menu, Coupon } from "~/types";
import type { ReactNode } from "react";
import { useDialog } from "~/hooks/useDialog";
import type { ItemOptions } from "~/lib/orderOptions";

export type { ItemOptions };

/** 주문 확인 화면에 보여 주는 입금 계좌 (AI 주문 카드도 같은 값을 쓴다). */
export const PAYMENT_ACCOUNT = { account: "카카오뱅크 3333-29-6621229", owner: "Cafe 이음 (편도영)" };

export type ReviewCartItem = {
  menu: Menu;
  quantity: number;
  total_price: number;
  options?: ItemOptions[];
  /** 판매 중지 메뉴를 주문 수정에서 남겨 둘 때: 원래 주문에 있던 수량까지만 담을 수 있다 */
  maxQuantity?: number;
};

/** 쿠폰 할인 공식 (서버 orderPricing.server.ts, DB 함수 create_order_with_items / update_order_items 와 같음) */
export function couponDiscountAmount(subtotal: number, discountPercent: number) {
  if (!Number.isFinite(discountPercent) || discountPercent <= 0) return 0;
  return Math.min(subtotal, Math.round((subtotal * discountPercent) / 100));
}

/** 주문 수정 화면: 이 주문에 이미 쓴 쿠폰. 할인율이 있으면 같은 공식으로, 없으면 원래 할인 금액까지 유지 */
export type AppliedOrderCoupon = { discountPercent: number | null; discountAmount: number };

export function appliedCouponDiscount(subtotal: number, coupon: AppliedOrderCoupon | null | undefined) {
  if (!coupon) return 0;
  if (coupon.discountPercent != null) return couponDiscountAmount(subtotal, coupon.discountPercent);
  return Math.min(subtotal, Math.max(0, coupon.discountAmount || 0));
}

type Props = {
  cart: ReviewCartItem[];
  isOpen: boolean;
  isSubmitting: boolean;
  notes: string;
  customerName: string;
  churchGroup: string;
  onClose: () => void;
  onUpdateQuantity: (menuId: string, qty: number) => void;
  onUpdateOptions: (menuId: string, index: number, opts: ItemOptions) => void;
  onNotesChange: (notes: string) => void;
  onSubmit: () => void;
  /** 버튼 문구의 동사 ("주문하기", "수정 저장"). 금액은 할인 뒤 금액으로 앞에 붙는다 */
  submitVerb?: string;
  submittingLabel?: string;
  /** 주문 수정: 이 주문에 쓴 쿠폰 (고를 수 없고 할인만 유지) */
  appliedCoupon?: AppliedOrderCoupon | null;
  coupons?: Coupon[];
  selectedCouponId?: string;
  onSelectCoupon?: (couponId: string) => void;
};

const isCoffee = (category: string) => category === "ice coffee" || category === "hot coffee";
// 따뜻한 커피에는 얼음 옵션을 보여주지 않는다.
const hasIce = (category: string) => category === "ice coffee";
const isTea = (category: string) => category === "tea";

function OptionButton({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-10 rounded-xl border px-3 text-xs font-black transition-colors ${
        active
          ? "border-primary bg-primary text-white"
          : "border-hairline-soft bg-canvas text-body hover:border-ash"
      }`}
    >
      {children}
    </button>
  );
}

function LightToggle({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className={`flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors ${
        checked ? "justify-end bg-primary" : "justify-start bg-stone"
      }`}
    >
      <span className="h-6 w-6 rounded-full bg-white shadow" />
    </button>
  );
}

export default function OrderReviewSheet({
  cart,
  isOpen,
  isSubmitting,
  notes,
  customerName,
  churchGroup,
  onClose,
  onUpdateQuantity,
  onUpdateOptions,
  onNotesChange,
  onSubmit,
  submitVerb = "주문하기",
  submittingLabel,
  appliedCoupon,
  coupons = [],
  selectedCouponId = "",
  onSelectCoupon,
}: Props) {
  const dialogProps = useDialog(isOpen, isSubmitting ? undefined : onClose);

  if (!isOpen) return null;

  const totalAmount = cart.reduce((sum, item) => sum + item.total_price, 0);

  const couponLabel = (c: Coupon) =>
    `${c.discount_percent}% 할인${c.description ? ` · ${c.description}` : c.target_type === "group" ? " · 목장 쿠폰" : ""}`;

  const selectedCoupon = coupons.find((c) => c.id === selectedCouponId) || null;
  const discountAmount = appliedCoupon
    ? appliedCouponDiscount(totalAmount, appliedCoupon)
    : selectedCoupon
    ? couponDiscountAmount(totalAmount, selectedCoupon.discount_percent)
    : 0;
  const finalAmount = totalAmount - discountAmount;
  const hasDiscount = discountAmount > 0;

  const getCupOptions = (item: ReviewCartItem, index: number) => item.options?.[index] || {};

  const updateOption = (item: ReviewCartItem, index: number, next: ItemOptions) => {
    onUpdateOptions(item.menu.id, index, { ...getCupOptions(item, index), ...next });
  };

  const setWater = (item: ReviewCartItem, index: number, value?: "more" | "less") => {
    onUpdateOptions(item.menu.id, index, { ...getCupOptions(item, index), water: value });
  };

  const setIce = (item: ReviewCartItem, index: number, value?: "more" | "less") => {
    onUpdateOptions(item.menu.id, index, { ...getCupOptions(item, index), ice: value });
  };

  const setTemperature = (item: ReviewCartItem, index: number, value: "hot" | "ice") => {
    onUpdateOptions(item.menu.id, index, { ...getCupOptions(item, index), temperature: value });
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <div
        {...dialogProps}
        aria-labelledby="order-review-title"
        className="flex max-h-[calc(100dvh-1rem)] w-full flex-col overflow-hidden rounded-t-[28px] bg-canvas shadow-2xl focus:outline-none sm:max-w-2xl sm:rounded-[28px]"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-hairline px-5 py-4 sm:px-6">
          <div>
            <h2 id="order-review-title" className="text-xl font-black text-ink">주문 확인</h2>
            <p className="mt-0.5 text-xs font-bold text-mute">
              {customerName}{churchGroup ? ` · ${churchGroup}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="주문 확인 닫기"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-soft text-xl font-black text-mute hover:bg-secondary-bg hover:text-ink disabled:opacity-50"
          >
            ×
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          <div className="mb-4 rounded-2xl bg-surface-soft p-4">
            {/* 쿠폰 선택 (사용 가능한 쿠폰이 없어도 영역은 항상 노출) */}
            {onSelectCoupon && (
              <div className="mb-3">
                <label className="mb-1.5 block text-sm font-black text-body">쿠폰</label>
                {coupons.length > 0 ? (
                  <select
                    value={selectedCouponId}
                    onChange={(event) => onSelectCoupon(event.target.value)}
                    className="h-11 w-full rounded-xl border border-hairline bg-canvas px-4 text-base font-bold text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer sm:text-sm"
                  >
                    <option value="">쿠폰 미사용</option>
                    {coupons.map((c) => (
                      <option key={c.id} value={c.id}>
                        {couponLabel(c)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="w-full rounded-xl border border-hairline bg-surface-soft px-4 py-2.5 text-sm font-bold text-mute">
                    사용 가능한 쿠폰이 없습니다
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between">
              <span className="text-sm font-black text-body">총 결제금액</span>
              {hasDiscount ? (
                <div className="text-right">
                  <span className="block text-sm font-bold text-red-600 line-through">
                    ₩{totalAmount.toLocaleString()}
                  </span>
                  <span className="block text-lg font-black text-ink">
                    ₩{finalAmount.toLocaleString()}
                  </span>
                </div>
              ) : (
                <span className="text-lg font-black text-ink">₩{totalAmount.toLocaleString()}</span>
              )}
            </div>

            {appliedCoupon && (hasDiscount || appliedCoupon.discountPercent != null) && (
              <div className="mt-2 flex items-center justify-between rounded-xl bg-primary/10 px-3 py-2">
                <span className="text-xs font-black text-link">
                  {appliedCoupon.discountPercent != null
                    ? `이 주문에 쓴 쿠폰 ${appliedCoupon.discountPercent}% 유지`
                    : "이 주문에 쓴 쿠폰 할인 유지"}
                </span>
                <span className="text-xs font-black text-link">
                  -₩{discountAmount.toLocaleString()} 할인
                </span>
              </div>
            )}

            {hasDiscount && !appliedCoupon && selectedCoupon && (
              <div className="mt-2 flex items-center justify-between rounded-xl bg-primary/10 px-3 py-2">
                <span className="text-xs font-black text-link">
                  쿠폰 {selectedCoupon.discount_percent}% 적용
                </span>
                <span className="text-xs font-black text-link">
                  -₩{discountAmount.toLocaleString()} 할인
                </span>
              </div>
            )}

            <div className="mt-3 rounded-2xl border border-primary/20 bg-canvas px-4 py-3">
              <div className="text-xs font-black text-link">입금 계좌</div>
              <div className="mt-1 text-sm font-black text-ink">{PAYMENT_ACCOUNT.account}</div>
              <div className="mt-0.5 text-xs font-bold text-mute">예금주: {PAYMENT_ACCOUNT.owner}</div>
            </div>
          </div>

          <div className="space-y-3">
            {cart.map((item) => (
              <div key={item.menu.id} className="rounded-2xl border border-hairline-soft bg-canvas p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-black leading-tight text-ink">{item.menu.name}</h3>
                    <p className="mt-1 text-sm font-bold text-mute">
                      ₩{item.menu.price.toLocaleString()} · 소계 ₩{item.total_price.toLocaleString()}
                    </p>
                    {item.maxQuantity !== undefined && (
                      <p className="mt-1 text-xs font-black text-red-600">
                        판매 중지 메뉴 · 기존 {item.maxQuantity}잔까지만 남길 수 있어요
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1 rounded-full bg-surface-soft p-1">
                    <button
                      type="button"
                      onClick={() => onUpdateQuantity(item.menu.id, item.quantity - 1)}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-canvas text-base font-black text-body hover:bg-secondary-bg"
                      aria-label={`${item.menu.name} 수량 줄이기`}
                    >
                      -
                    </button>
                    <span className="w-8 text-center text-sm font-black text-ink">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => onUpdateQuantity(item.menu.id, item.quantity + 1)}
                      disabled={item.maxQuantity !== undefined && item.quantity >= item.maxQuantity}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-canvas text-base font-black text-body hover:bg-secondary-bg disabled:cursor-not-allowed disabled:opacity-30"
                      aria-label={`${item.menu.name} 수량 늘리기`}
                    >
                      +
                    </button>
                  </div>
                </div>

                {isTea(item.menu.category) && (
                  <div className="mt-4 space-y-3">
                    {Array.from({ length: item.quantity }, (_, index) => {
                      const cupOptions = getCupOptions(item, index);
                      return (
                        <div key={`${item.menu.id}-${index}`} className="space-y-3 rounded-2xl bg-surface-soft p-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm font-black text-ink">{index + 1}번 옵션</span>
                            <div className="grid grid-cols-2 gap-2">
                              <OptionButton
                                active={cupOptions.temperature !== "ice"}
                                onClick={() => setTemperature(item, index, "hot")}
                              >
                                🔥 핫
                              </OptionButton>
                              <OptionButton
                                active={cupOptions.temperature === "ice"}
                                onClick={() => setTemperature(item, index, "ice")}
                              >
                                🧊 아이스
                              </OptionButton>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {isCoffee(item.menu.category) && (
                  <div className="mt-4 space-y-3">
                    {Array.from({ length: item.quantity }, (_, index) => {
                      const cupOptions = getCupOptions(item, index);
                      return (
                        <div key={`${item.menu.id}-${index}`} className="space-y-3 rounded-2xl bg-surface-soft p-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm font-black text-ink">{index + 1}번 옵션</span>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-body">연하게</span>
                              <LightToggle
                                checked={cupOptions.strength === "light"}
                                onChange={() => updateOption(item, index, { strength: cupOptions.strength === "light" ? undefined : "light" })}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="mb-2 text-sm font-black text-body">물</div>
                            <div className="grid grid-cols-3 gap-2">
                              <OptionButton active={!cupOptions.water} onClick={() => setWater(item, index, undefined)}>보통</OptionButton>
                              <OptionButton active={cupOptions.water === "more"} onClick={() => setWater(item, index, "more")}>많게</OptionButton>
                              <OptionButton active={cupOptions.water === "less"} onClick={() => setWater(item, index, "less")}>적게</OptionButton>
                            </div>
                          </div>
                          {hasIce(item.menu.category) && (
                            <div>
                              <div className="mb-2 text-sm font-black text-body">얼음</div>
                              <div className="grid grid-cols-3 gap-2">
                                <OptionButton active={!cupOptions.ice} onClick={() => setIce(item, index, undefined)}>보통</OptionButton>
                                <OptionButton active={cupOptions.ice === "more"} onClick={() => setIce(item, index, "more")}>많게</OptionButton>
                                <OptionButton active={cupOptions.ice === "less"} onClick={() => setIce(item, index, "less")}>적게</OptionButton>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="mt-4">
            <label className="mb-1.5 block text-sm font-black text-body">요청사항</label>
            <textarea
              value={notes}
              onChange={(event) => onNotesChange(event.target.value)}
              rows={3}
              className="w-full resize-none rounded-2xl border border-hairline bg-surface-soft px-4 py-3 text-base font-medium text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer sm:text-sm"
              placeholder="전체 주문 요청사항"
            />
          </div>
        </div>

        <div className="shrink-0 border-t border-hairline bg-canvas px-5 py-4 sm:px-6">
          <button
            type="button"
            onClick={onSubmit}
            disabled={cart.length === 0 || isSubmitting}
            className="h-14 w-full rounded-2xl bg-primary text-base font-black text-white transition-colors hover:bg-primary-pressed disabled:cursor-not-allowed disabled:bg-surface-card disabled:text-ash"
          >
            {isSubmitting
              ? (submittingLabel || "주문 처리 중...")
              : `₩${finalAmount.toLocaleString()} ${submitVerb}`}
          </button>
        </div>
      </div>
    </div>
  );
}
