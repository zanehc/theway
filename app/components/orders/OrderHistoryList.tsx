import { memo, useMemo, useState } from "react";
import type { OrderStatus } from "~/types";
import OrderItemBadges, { groupOrderItems } from "./OrderItemBadges";
import { orderSteps } from "./orderUtils";

// Dense order list for phones: orders are grouped by day, each order is a two-line row
// that opens to show the full breakdown. Wider screens keep the table in orders.history.tsx.

export type HistoryOrder = {
  id: string;
  order_number?: string | null;
  user_id?: string | null;
  customer_name?: string | null;
  church_group?: string | null;
  total_amount?: number | null;
  discount_amount?: number | null;
  /** 이 주문에 쓴 쿠폰 (수정 화면이 같은 할인율로 다시 계산하는 데 쓴다) */
  coupon?: { discount_percent: number } | null;
  status: OrderStatus;
  notes?: string | null;
  cancellation_reason?: string | null;
  created_at: string;
  is_editing?: boolean;
  order_items?: any[];
};

export type OrderRowHandlers = {
  onReorder: (order: HistoryOrder) => void;
  onEdit: (order: HistoryOrder) => void;
  onCancel: (orderId: string) => Promise<void>;
  onAdminStatus: (order: HistoryOrder, status: OrderStatus) => Promise<void>;
  onAdminCancel: (order: HistoryOrder) => void;
};

const STATUS_CHIP: Record<OrderStatus, { label: string; className: string }> = {
  pending: { label: "주문완료", className: "bg-yellow-100 text-yellow-800" },
  preparing: { label: "제조중", className: "bg-blue-100 text-blue-800" },
  ready: { label: "제조완료", className: "bg-green-100 text-green-800" },
  completed: { label: "픽업완료", className: "bg-secondary-bg text-mute" },
  cancelled: { label: "취소됨", className: "bg-red-100 text-red-700" },
};

const ADMIN_NEXT_STEP: Partial<Record<OrderStatus, { status: OrderStatus; label: string; className: string }>> = {
  pending: { status: "preparing", label: "제조시작", className: "bg-blue-100 text-blue-800 hover:bg-blue-200" },
  preparing: { status: "ready", label: "제조완료", className: "bg-green-100 text-green-800 hover:bg-green-200" },
  ready: { status: "completed", label: "픽업완료", className: "bg-primary text-white hover:bg-primary-pressed" },
};

export function isActiveStatus(status: string) {
  return status === "pending" || status === "preparing" || status === "ready";
}

export function formatWon(amount?: number | null) {
  return `₩${Number(amount || 0).toLocaleString("ko-KR")}`;
}

export function getOrderNumber(order: { order_number?: string | null; id?: string }) {
  return order.order_number || order.id?.slice(-6) || "";
}

export function getOrderNotes(order: { notes?: string | null }) {
  return typeof order.notes === "string" ? order.notes.trim() : "";
}

function formatTime(date: Date) {
  return date.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

type OrderGroup = {
  key: string;
  title: string;
  subtitle: string;
  orders: HistoryOrder[];
  count: number;
  amount: number;
};

export type GroupBy = "day" | "month";

function describeGroup(date: Date, groupBy: GroupBy, now: Date) {
  const otherYear = date.getFullYear() !== now.getFullYear();
  if (groupBy === "month") {
    return {
      key: `${date.getFullYear()}-${date.getMonth() + 1}`,
      title: otherYear ? `${date.getFullYear()}년 ${date.getMonth() + 1}월` : `${date.getMonth() + 1}월`,
      subtitle: "",
    };
  }

  const key = dayKey(date);
  const dateLabel = date.toLocaleDateString("ko-KR", {
    ...(otherYear ? { year: "numeric" as const } : {}),
    month: "long",
    day: "numeric",
    weekday: "short",
  });
  const relative = relativeDayLabel(date, now);
  return { key, title: relative || dateLabel, subtitle: relative ? dateLabel : "" };
}

function relativeDayLabel(date: Date, now: Date) {
  const key = dayKey(date);
  if (key === dayKey(now)) return "오늘";
  if (key === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return "어제";
  return "";
}

// Totals cover every order of the group, also the ones still hidden behind "더 보기".
function groupOrders(orders: HistoryOrder[], groupBy: GroupBy): OrderGroup[] {
  const now = new Date();
  const groups: OrderGroup[] = [];
  const byKey = new Map<string, OrderGroup>();

  for (const order of orders) {
    const description = describeGroup(new Date(order.created_at), groupBy, now);
    let group = byKey.get(description.key);
    if (!group) {
      group = { ...description, orders: [], count: 0, amount: 0 };
      byKey.set(description.key, group);
      groups.push(group);
    }
    group.orders.push(order);
    if (order.status !== "cancelled") {
      group.count += 1;
      group.amount += Number(order.total_amount || 0);
    }
  }

  return groups;
}

/**
 * Month groups span many days, so each row carries its own day: today's rows show the time
 * (they are the ones being watched), older rows the date. The exact time is in the detail panel.
 */
function RowTime({ date, groupBy }: { date: Date; groupBy: GroupBy }) {
  const className = "shrink-0 text-xs tabular-nums text-mute";
  if (groupBy === "day") return <span className={className}>{formatTime(date)}</span>;

  const now = new Date();
  if (dayKey(date) === dayKey(now)) {
    return (
      <span className={className}>
        <span className="max-[359px]:hidden">오늘 </span>
        {formatTime(date)}
      </span>
    );
  }
  const weekday = date.toLocaleDateString("ko-KR", { weekday: "short" });
  return (
    <span className={className}>
      {date.getFullYear() !== now.getFullYear() && `${String(date.getFullYear()).slice(2)}.`}
      {date.getMonth() + 1}.{date.getDate()}({weekday})
    </span>
  );
}

function StatusChip({ status }: { status: OrderStatus }) {
  const chip = STATUS_CHIP[status] || { label: status, className: "bg-secondary-bg text-mute" };
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-black leading-4 ${chip.className}`}>
      {chip.label}
    </span>
  );
}

function StepBar({ status }: { status: OrderStatus }) {
  const current = orderSteps.findIndex((step) => step.key === status);
  return (
    <span className="mt-2 grid grid-cols-4 gap-1" role="img" aria-label={`진행 단계: ${STATUS_CHIP[status]?.label || status}`}>
      {orderSteps.map((step, index) => (
        <span key={step.key} className="block min-w-0">
          <span className={`block h-1.5 rounded-full ${index <= current ? "bg-primary" : "bg-secondary-bg"}`} />
          <span className={`mt-1 block truncate text-center text-[10px] leading-3 ${index === current ? "font-black text-ink" : index < current ? "font-bold text-mute" : "font-bold text-ash"}`}>
            {step.label}
          </span>
        </span>
      ))}
    </span>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={`h-3.5 w-3.5 shrink-0 text-ash transition-transform max-[339px]:hidden ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
    </svg>
  );
}

type OrderRowProps = {
  order: HistoryOrder;
  isAdmin: boolean;
  /** Viewer placed this order: may cancel it while it is still pending. */
  isOwn: boolean;
  /** Viewer may edit this order while it is still pending. */
  canEdit: boolean;
  showGroup: boolean;
  isEditing: boolean;
  groupBy: GroupBy;
  handlers: OrderRowHandlers;
};

const OrderRow = memo(function OrderRow({ order, isAdmin, isOwn, canEdit, showGroup, isEditing, groupBy, handlers }: OrderRowProps) {
  const [open, setOpen] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [busy, setBusy] = useState(false);

  const items = useMemo(() => groupOrderItems(order.order_items || []), [order.order_items]);
  const createdAt = useMemo(() => new Date(order.created_at), [order.created_at]);
  const notes = getOrderNotes(order);
  const active = isActiveStatus(order.status);
  const cancelled = order.status === "cancelled";
  const pending = order.status === "pending";
  const discount = Number(order.discount_amount || 0);
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
  const nextStep = ADMIN_NEXT_STEP[order.status];
  const detailId = `order-detail-${order.id}`;
  // Staff tick drinks off while making them, so active orders keep the tappable badges.
  const showBadges = isAdmin && active;

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } finally {
      setBusy(false);
      setConfirmingCancel(false);
    }
  };

  return (
    <li className={cancelled ? "bg-red-50/60" : ""}>
      <div className="flex gap-2 px-3 pb-2.5 pt-2.5">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={detailId}
          className="min-w-0 flex-1 text-left"
        >
          <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
            <RowTime date={createdAt} groupBy={groupBy} />
            <span className="max-w-[7.5em] shrink-0 truncate text-[13px] font-bold text-ink">{order.customer_name}</span>
            {showGroup && order.church_group && (
              <span className="min-w-0 truncate text-xs text-mute">{order.church_group}</span>
            )}
            <StatusChip status={order.status} />
            <Chevron open={open} />
          </span>
          {!showBadges && (
            <span className={`mt-1 block text-[13px] leading-[18px] ${open ? "" : "line-clamp-2"} ${cancelled ? "text-mute" : "text-body"}`}>
              {items.length === 0 && "메뉴 없음"}
              {items.map((item, index) => (
                <span key={item.key}>
                  {index > 0 && <span className="text-ash"> · </span>}
                  <span className={cancelled ? "" : "font-semibold text-ink"}>{item.name}</span>
                  <span className={`font-bold ${cancelled ? "" : "text-link"}`}> ×{item.quantity}</span>
                  {item.notes && <span className="text-mute">({item.notes})</span>}
                </span>
              ))}
            </span>
          )}
          {notes && !open && !showBadges && (
            <span className="mt-0.5 block truncate text-[11px] leading-4 text-mute">
              <span className="font-bold">요청</span> {notes}
            </span>
          )}
          {active && !isAdmin && <StepBar status={order.status} />}
        </button>

        <div className="flex shrink-0 flex-col items-end justify-between gap-1.5">
          <span className={`text-sm font-black tabular-nums ${cancelled ? "text-mute line-through" : "text-ink"}`}>
            {formatWon(order.total_amount)}
          </span>
          {!isAdmin && (
            <button
              type="button"
              onClick={() => handlers.onReorder(order)}
              className="inline-flex h-9 items-center rounded-full bg-primary/10 px-3 text-xs font-black text-link hover:bg-primary/20"
            >
              다시 주문
            </button>
          )}
        </div>
      </div>

      {showBadges && (
        <div className="px-3 pb-2.5">
          <OrderItemBadges items={order.order_items} orderId={order.id} compact />
          {notes && (
            <p className="mt-2 rounded-lg bg-yellow-50 px-2.5 py-1.5 text-xs leading-relaxed text-yellow-800">
              <span className="font-black">요청</span> {notes}
            </p>
          )}
        </div>
      )}

      {open && (
        <div id={detailId} className="mx-3 mb-2.5 rounded-xl bg-canvas px-3 py-2.5 text-xs text-body">
          <dl className="space-y-1">
            <div className="flex justify-between gap-3">
              <dt className="text-mute">주문번호</dt>
              <dd className="font-bold tabular-nums text-ink">#{getOrderNumber(order)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-mute">주문 시각</dt>
              <dd className="tabular-nums">
                {createdAt.toLocaleDateString("ko-KR", { year: "numeric", month: "numeric", day: "numeric", weekday: "short" })} {formatTime(createdAt)}
              </dd>
            </div>
            {order.church_group && (
              <div className="flex justify-between gap-3">
                <dt className="text-mute">주문자</dt>
                <dd className="truncate">{order.customer_name} · {order.church_group}</dd>
              </div>
            )}
          </dl>

          <ul className="mt-2 space-y-1 border-t border-hairline pt-2">
            {items.map((item) => (
              <li key={item.key}>
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 text-ink">
                    {item.name} <span className="font-bold text-link">×{item.quantity}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{formatWon(item.amount)}</span>
                </div>
                {item.notes && <div className="text-[11px] text-mute">└ {item.notes}</div>}
              </li>
            ))}
          </ul>

          <div className="mt-2 space-y-1 border-t border-hairline pt-2">
            {discount > 0 && (
              <div className="flex justify-between gap-3">
                <span className="text-mute">쿠폰 할인</span>
                <span className="font-bold tabular-nums text-link">-{formatWon(discount)}</span>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <span className="text-mute">합계 · {totalQuantity}개</span>
              <span className="font-black tabular-nums text-ink">{formatWon(order.total_amount)}</span>
            </div>
          </div>

          {notes && !showBadges && (
            <p className="mt-2 border-t border-hairline pt-2 leading-relaxed">
              <span className="font-bold text-ink">요청사항</span> {notes}
            </p>
          )}
          {cancelled && order.cancellation_reason && (
            <p className="mt-2 border-t border-hairline pt-2 leading-relaxed text-red-700">
              <span className="font-bold">취소 사유</span> {order.cancellation_reason}
            </p>
          )}
        </div>
      )}

      {/* 고객: 본인이 넣은 접수 대기 주문만 취소·수정 */}
      {!isAdmin && pending && (isOwn || canEdit) && (
        <div className="px-3 pb-3">
          {confirmingCancel ? (
            <div className="flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2">
              <span className="min-w-0 flex-1 text-xs font-bold text-red-700">이 주문을 취소할까요?</span>
              <button
                type="button"
                onClick={() => setConfirmingCancel(false)}
                className="h-9 shrink-0 rounded-lg bg-canvas px-3 text-xs font-bold text-body"
              >
                아니오
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => handlers.onCancel(order.id))}
                className="h-9 shrink-0 rounded-lg bg-danger px-3 text-xs font-black text-white hover:bg-danger-pressed disabled:opacity-60"
              >
                {busy ? "처리중" : "주문 취소"}
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              {isOwn && (
                <button
                  type="button"
                  onClick={() => setConfirmingCancel(true)}
                  className="h-10 flex-1 rounded-xl border border-hairline bg-canvas text-xs font-bold text-body hover:bg-surface-card"
                >
                  주문 취소
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => handlers.onEdit(order)}
                  className="h-10 flex-1 rounded-xl bg-secondary-bg text-xs font-black text-ink hover:bg-secondary-pressed"
                >
                  주문 수정
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 관리자·스태프: 다음 단계 한 번에 */}
      {isAdmin && active && (
        <div className="flex gap-2 px-3 pb-3">
          <button
            type="button"
            onClick={() => handlers.onAdminCancel(order)}
            className="min-h-11 shrink-0 rounded-xl bg-red-100 px-4 text-xs font-black text-red-800 hover:bg-red-200"
          >
            취소
          </button>
          {pending && isEditing ? (
            <button
              type="button"
              disabled
              className="min-h-11 flex-1 cursor-not-allowed rounded-xl bg-yellow-100 text-[13px] font-black text-yellow-800"
            >
              고객이 수정 중
            </button>
          ) : nextStep && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => handlers.onAdminStatus(order, nextStep.status))}
              className={`min-h-11 flex-1 rounded-xl text-[13px] font-black transition-colors disabled:opacity-60 ${nextStep.className}`}
            >
              {busy ? "처리중" : nextStep.label}
            </button>
          )}
        </div>
      )}
    </li>
  );
});

export default function OrderHistoryList({
  orders,
  visibleCount,
  totalsIncomplete,
  groupBy,
  isAdmin,
  viewerId,
  viewerName,
  viewerGroup,
  editingOrderIds,
  handlers,
}: {
  /** Every order that matches the current filter, newest first. */
  orders: HistoryOrder[];
  /** How many of them to render; the rest wait behind "더 보기". */
  visibleCount: number;
  /** The oldest group may continue beyond what was loaded, so its total is left out. */
  totalsIncomplete: boolean;
  groupBy: GroupBy;
  isAdmin: boolean;
  viewerId: string;
  viewerName: string;
  viewerGroup: string;
  editingOrderIds: Set<string>;
  handlers: OrderRowHandlers;
}) {
  const groups = useMemo(() => groupOrders(orders, groupBy), [orders, groupBy]);
  let remaining = visibleCount;

  return (
    <div className="space-y-4">
      {groups.map((group, groupIndex) => {
        if (remaining <= 0) return null;
        const shown = group.orders.slice(0, remaining);
        remaining -= shown.length;
        const hideTotal = totalsIncomplete && groupIndex === groups.length - 1;

        return (
          <section key={group.key} aria-label={group.subtitle || group.title}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1">
              <h3 className="min-w-0 truncate text-[13px] font-black text-ink">
                {group.title}
                {group.subtitle && <span className="ml-1.5 text-xs font-semibold text-mute">{group.subtitle}</span>}
              </h3>
              {!hideTotal && (
                <span className="shrink-0 text-xs tabular-nums text-mute">
                  {group.count > 0 ? (
                    <>
                      {group.count}건 · <span className="font-bold text-body">{formatWon(group.amount)}</span>
                    </>
                  ) : (
                    "취소만 있음"
                  )}
                </span>
              )}
            </div>
            <ul className="divide-y divide-hairline overflow-hidden rounded-2xl border border-hairline bg-surface-soft">
              {shown.map((order) => {
                const isOwn = Boolean(order.user_id && order.user_id === viewerId);
                const sameProfile = Boolean(
                  viewerName &&
                  viewerGroup &&
                  order.customer_name?.trim() === viewerName &&
                  order.church_group?.trim() === viewerGroup
                );
                return (
                  <OrderRow
                    key={order.id}
                    order={order}
                    isAdmin={isAdmin}
                    isOwn={isOwn}
                    canEdit={isOwn || sameProfile}
                    showGroup={isAdmin || (order.church_group?.trim() || "") !== viewerGroup}
                    isEditing={Boolean(order.is_editing) || editingOrderIds.has(order.id)}
                    groupBy={groupBy}
                    handlers={handlers}
                  />
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function OrderHistorySkeleton() {
  return (
    <div className="min-h-screen bg-canvas pb-20" aria-busy="true" aria-label="주문 내역을 불러오는 중">
      <div className="mx-auto max-w-7xl animate-pulse px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
        <div className="h-6 w-24 rounded bg-secondary-bg" />
        <div className="mt-2 h-3.5 w-48 rounded bg-secondary-bg" />
        <div className="mt-4 flex gap-2">
          {[56, 72, 76, 52].map((width, index) => (
            <div key={index} className="h-9 rounded-full bg-secondary-bg" style={{ width }} />
          ))}
        </div>
        {[3, 4].map((rows, groupIndex) => (
          <div key={groupIndex} className="mt-5">
            <div className="mb-2 h-3.5 w-32 rounded bg-secondary-bg" />
            <div className="divide-y divide-hairline rounded-2xl border border-hairline bg-surface-soft">
              {Array.from({ length: rows }).map((_, index) => (
                <div key={index} className="flex gap-3 px-3 py-3">
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-2/5 rounded bg-secondary-bg" />
                    <div className="h-3.5 w-4/5 rounded bg-secondary-bg" />
                  </div>
                  <div className="h-9 w-16 rounded-full bg-secondary-bg" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
