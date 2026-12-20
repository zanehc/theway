import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "@remix-run/react";
import { useDialog } from "~/hooks/useDialog";
import { getAccessToken } from "~/lib/authClient";
import { useNotifications } from "~/contexts/NotificationContext";
import ModalPortal from "~/components/ModalPortal";
import { PAYMENT_ACCOUNT } from "~/components/OrderReviewSheet";
import type { Coupon } from "~/types";

// 서버(app/lib/aiOrder.server.ts)가 돌려주는 주문서. [주문하기] 때 그대로 되돌려 보내면 서버가 다시 검증한다.
type DraftLine = {
  menu_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  options: Record<string, string>;
  option_label: string;
};
type Draft = { id: string; lines: DraftLine[]; notes: string; subtotal: number; cups: number };

type DraftState = "pending" | "ordering" | "ordered" | "cancelled" | "replaced";
type DraftStatus = { state: DraftState; message?: string; total?: number; orderNumber?: string | null };

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  draft?: Draft;
  isError?: boolean;
};

const EXAMPLES = [
  "아이스 아메리카노 2잔 주세요",
  "아아 하나는 연하게, 따뜻한 라떼 하나요",
  "지난번에 주문한 걸로 주세요",
];

// 로그인·약관처럼 주문과 무관한 화면에서는 버튼을 숨긴다.
const HIDDEN_PATHS = ["/login", "/auth", "/forgot-password", "/terms", "/privacy", "/account-deletion"];

const MAX_INPUT_LENGTH = 500;
const newId = () => Math.random().toString(36).slice(2);
const won = (amount: number) => `₩${amount.toLocaleString()}`;

const couponLabel = (coupon: Coupon) =>
  `${coupon.discount_percent}% 할인${coupon.description ? ` · ${coupon.description}` : coupon.target_type === "group" ? " · 목장 쿠폰" : ""}`;

// 주문 화면·서버(orderPricing.server.ts)와 같은 할인 규칙
const discountFor = (subtotal: number, coupon: Coupon | null) =>
  coupon ? Math.min(subtotal, Math.round((subtotal * coupon.discount_percent) / 100)) : 0;

const DRAFT_STATE_LABEL: Record<DraftState, string> = {
  pending: "주문자 확인을 기다리는 중",
  ordering: "주문자 확인을 기다리는 중",
  ordered: "주문 완료",
  cancelled: "주문자가 취소함",
  replaced: "새 주문서로 바뀜",
};

function describeDraft(draft: Draft) {
  const lines = draft.lines
    .map((line) => `${line.name} ×${line.quantity}${line.option_label ? ` (${line.option_label})` : ""}`)
    .join(", ");
  return `${lines}${draft.notes ? ` / 요청사항: ${draft.notes}` : ""} / 합계 ${won(draft.subtotal)}`;
}

/** 모든 탭 우측 하단에 뜨는 AI 주문 버튼과, 눌렀을 때 열리는 채팅. */
export default function AiOrderChat({ user }: { user: { id: string } | null }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { addToast } = useNotifications();

  const [isOpen, setIsOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draftStatus, setDraftStatus] = useState<Record<string, DraftStatus>>({});
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [couponId, setCouponId] = useState("");
  // 오늘 남은 대화 횟수(하루 한도는 서버가 정한다). null: 아직 모름.
  const [quota, setQuota] = useState<{ remaining: number; limit: number } | null>(null);
  const [fabLift, setFabLift] = useState(0);

  const listRef = useRef<HTMLDivElement>(null);
  const orderLockRef = useRef(false);
  const isOrdering = Object.values(draftStatus).some((status) => status.state === "ordering");
  const isBusy = isSending || isOrdering;
  const noChatsLeft = quota !== null && quota.remaining <= 0;
  const close = () => setIsOpen(false);
  const dialogProps = useDialog(isOpen, isBusy ? undefined : close);

  const userId = user?.id ?? null;

  // 다른 사람으로 로그인하면 이전 대화를 넘겨주지 않는다.
  useEffect(() => {
    setTurns([]);
    setDraftStatus({});
    setCoupons([]);
    setCouponId("");
  }, [userId]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, isSending, draftStatus, isOpen]);

  // 새 주문 화면(모바일)에는 하단에 주문 패널이 떠 있으므로, 버튼이 [주문보기]를 가리지 않게 그 위로 올린다.
  useEffect(() => {
    const panel = document.querySelector<HTMLElement>(".mobile-order-panel");
    if (!panel) {
      setFabLift(0);
      return;
    }
    const measure = () => setFabLift(panel.offsetHeight > 0 ? panel.offsetHeight + 8 : 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [location.pathname]);

  const loadCoupons = async () => {
    const token = await getAccessToken();
    if (!token) return;
    try {
      const response = await fetch("/api/my-coupons", { headers: { Authorization: `Bearer ${token}` } });
      const data = await response.json().catch(() => ({}));
      const next: Coupon[] = response.ok && Array.isArray(data.coupons) ? data.coupons : [];
      setCoupons(next);
      setCouponId((current) => (next.some((coupon) => coupon.id === current) ? current : ""));
    } catch {
      setCoupons([]);
    }
  };

  const readQuota = (data: unknown) => {
    const body = data as { remaining?: unknown; limit?: unknown } | null;
    if (typeof body?.remaining === "number" && typeof body?.limit === "number") {
      setQuota({ remaining: body.remaining, limit: body.limit });
    }
  };

  const loadQuota = async () => {
    const token = await getAccessToken();
    if (!token) return;
    try {
      const response = await fetch("/api/ai-order", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ intent: "quota" }),
      });
      if (response.ok) readQuota(await response.json().catch(() => null));
    } catch {
      // 횟수를 못 읽어도 대화는 할 수 있다. 한도는 서버가 지킨다.
    }
  };

  // 쓸 수 있는 쿠폰과 오늘 남은 대화 횟수는 채팅을 열 때마다 새로 확인한다(그사이 바뀌었을 수 있다).
  useEffect(() => {
    if (isOpen && userId) {
      loadCoupons();
      loadQuota();
    }
  }, [isOpen, userId]);

  if (HIDDEN_PATHS.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`))) {
    return null;
  }

  const stateOf = (draft: Draft): DraftState => draftStatus[draft.id]?.state ?? "pending";

  const post = async (payload: unknown) => {
    const token = await getAccessToken();
    const response = await fetch("/api/ai-order", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  };

  // 이전 대화를 서버로 보낼 때, 주문서 내용과 그 상태를 글로 붙여 AI 가 흐름을 알 수 있게 한다.
  const historyForServer = () =>
    turns
      .filter((turn) => !turn.isError)
      .map((turn) => ({
        role: turn.role,
        text: turn.draft
          ? `${turn.text}\n\n[주문서: ${describeDraft(turn.draft)} — 상태: ${DRAFT_STATE_LABEL[stateOf(turn.draft)]}]`
          : turn.text,
      }));

  const send = async (text: string) => {
    const message = text.trim().slice(0, MAX_INPUT_LENGTH);
    if (!message || isBusy || noChatsLeft) return;

    const history = historyForServer();
    setTurns((prev) => [...prev, { id: newId(), role: "user", text: message }]);
    setInput("");
    setIsSending(true);

    try {
      const { ok, status, data } = await post({ intent: "chat", message, history });
      readQuota(data);
      if (!ok) {
        throw new Error(
          data?.error ||
            (status === 504 ? "응답이 너무 늦어 중단됐어요. 다시 한 번 말씀해 주세요." : "요청을 처리하지 못했습니다."),
        );
      }
      const draft: Draft | undefined = data.draft || undefined;
      if (draft) {
        // 새 주문서가 나오면 앞의 확인 대기 주문서는 더 이상 주문할 수 없게 한다(카드는 하나만 유효).
        setDraftStatus((prev) => {
          const next = { ...prev };
          for (const turn of turns) {
            if (turn.draft && (next[turn.draft.id]?.state ?? "pending") === "pending") {
              next[turn.draft.id] = { state: "replaced" };
            }
          }
          return next;
        });
      }
      setTurns((prev) => [...prev, { id: newId(), role: "assistant", text: data.reply || "", draft }]);
    } catch (error) {
      setTurns((prev) => [
        ...prev,
        {
          id: newId(),
          role: "assistant",
          text: error instanceof Error ? error.message : "요청을 처리하지 못했습니다.",
          isError: true,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const confirmOrder = async (turnId: string, draft: Draft) => {
    // 같은 주문서가 두 번 들어가지 않게 응답이 올 때까지 잠근다.
    if (orderLockRef.current || stateOf(draft) !== "pending") return;
    orderLockRef.current = true;
    setDraftStatus((prev) => ({ ...prev, [draft.id]: { state: "ordering" } }));

    try {
      const { ok, data } = await post({
        intent: "confirm",
        draft: {
          lines: draft.lines.map((line) => ({ menu_id: line.menu_id, quantity: line.quantity, options: line.options })),
          notes: draft.notes,
        },
        expectedSubtotal: draft.subtotal,
        couponId: couponId || undefined,
      });

      if (!ok) {
        const message = data?.error || "주문하지 못했습니다. 잠시 후 다시 시도해 주세요.";
        const fresh: Draft | undefined = data?.draft || undefined;
        if (fresh) {
          // 가격이 바뀐 경우: 새 금액의 주문서로 바꿔 보여 주고 다시 확인받는다.
          setTurns((prev) => prev.map((turn) => (turn.id === turnId ? { ...turn, draft: fresh } : turn)));
          setDraftStatus((prev) => ({ ...prev, [fresh.id]: { state: "pending", message } }));
        } else {
          setDraftStatus((prev) => ({ ...prev, [draft.id]: { state: "pending", message } }));
        }
        return;
      }

      setDraftStatus((prev) => ({
        ...prev,
        [draft.id]: { state: "ordered", total: data.totalAmount, orderNumber: data.orderNumber },
      }));
      setCouponId("");
      addToast("주문이 접수되었습니다. 진행 상황은 최근주문에서 확인하세요.", "success");
      if (couponId) loadCoupons();
    } catch {
      setDraftStatus((prev) => ({
        ...prev,
        [draft.id]: { state: "pending", message: "연결이 끊겨 주문 결과를 확인하지 못했어요. 최근주문에서 확인한 뒤 다시 시도해 주세요." },
      }));
    } finally {
      orderLockRef.current = false;
    }
  };

  const cancelDraft = (draft: Draft) =>
    setDraftStatus((prev) => ({ ...prev, [draft.id]: { state: "cancelled" } }));

  const selectedCoupon = coupons.find((coupon) => coupon.id === couponId) || null;

  const renderDraft = (turn: ChatTurn, draft: Draft) => {
    const status = draftStatus[draft.id];
    const state = status?.state ?? "pending";
    const active = state === "pending" || state === "ordering";
    const discount = active ? discountFor(draft.subtotal, selectedCoupon) : 0;
    const total = draft.subtotal - discount;

    return (
      <div className={`mt-2 rounded-2xl border bg-canvas p-3 ${active ? "border-primary/40" : "border-hairline"}`}>
        <div className="flex items-center justify-between">
          <p className="text-sm font-black text-ink">주문서</p>
          <p className="text-xs font-bold text-mute">{draft.cups}잔</p>
        </div>

        <ul className={`mt-2 space-y-2 ${active || state === "ordered" ? "" : "opacity-60"}`}>
          {draft.lines.map((line) => (
            <li key={`${line.menu_id}-${line.option_label}`} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-bold text-ink">
                  {line.name} <span className="text-mute">×{line.quantity}</span>
                </p>
                {line.option_label && <p className="text-xs font-medium text-body">{line.option_label}</p>}
              </div>
              <p className="shrink-0 text-sm font-bold text-ink">{won(line.line_total)}</p>
            </li>
          ))}
        </ul>

        {draft.notes && (
          <p className="mt-2 break-words rounded-xl bg-surface-soft px-3 py-2 text-xs text-body">
            <span className="font-bold text-ink">요청사항</span> {draft.notes}
          </p>
        )}

        {active && coupons.length > 0 && (
          <div className="mt-3">
            <label htmlFor={`ai-order-coupon-${draft.id}`} className="mb-1 block text-xs font-black text-body">쿠폰</label>
            <select
              id={`ai-order-coupon-${draft.id}`}
              value={couponId}
              onChange={(event) => setCouponId(event.target.value)}
              disabled={state === "ordering"}
              className="h-11 w-full rounded-xl border border-hairline bg-canvas px-3 text-base font-bold text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer sm:text-sm"
            >
              <option value="">쿠폰 미사용</option>
              {coupons.map((coupon) => (
                <option key={coupon.id} value={coupon.id}>{couponLabel(coupon)}</option>
              ))}
            </select>
          </div>
        )}

        {state !== "ordered" && (
          <div className="mt-3 flex items-center justify-between border-t border-hairline pt-3">
            <span className="text-sm font-black text-body">합계</span>
            {discount > 0 ? (
              <span className="text-right">
                <span className="block text-xs font-bold text-mute line-through">{won(draft.subtotal)}</span>
                <span className="block text-base font-black text-ink">{won(total)}</span>
              </span>
            ) : (
              <span className="text-base font-black text-ink">{won(draft.subtotal)}</span>
            )}
          </div>
        )}

        {active && (
          <>
            <p className="mt-2 text-xs leading-relaxed text-mute">
              입금 계좌 <span className="font-bold text-body">{PAYMENT_ACCOUNT.account}</span> · 예금주 {PAYMENT_ACCOUNT.owner}
            </p>
            {status?.message && (
              <p role="alert" className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                {status.message}
              </p>
            )}
            <div className="mt-3 grid grid-cols-[1fr_2fr] gap-2">
              <button
                type="button"
                onClick={() => cancelDraft(draft)}
                disabled={state === "ordering"}
                className="min-h-12 rounded-xl bg-secondary-bg text-sm font-bold text-body hover:bg-secondary-pressed disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => confirmOrder(turn.id, draft)}
                disabled={state === "ordering"}
                className="min-h-12 rounded-xl bg-primary text-sm font-black text-white hover:bg-primary-pressed disabled:opacity-60"
              >
                {state === "ordering" ? "주문하는 중..." : `${won(total)} 주문하기`}
              </button>
            </div>
          </>
        )}

        {state === "ordered" && (
          <div className="mt-3 border-t border-hairline pt-3">
            <p className="text-sm font-black text-green-700">
              주문 완료{status?.orderNumber ? ` · ${status.orderNumber}` : ""} · {won(status?.total ?? draft.subtotal)}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-mute">
              입금 계좌 <span className="font-bold text-body">{PAYMENT_ACCOUNT.account}</span> · 예금주 {PAYMENT_ACCOUNT.owner}
            </p>
            <button
              type="button"
              onClick={() => {
                close();
                navigate("/orders/history");
              }}
              className="mt-3 min-h-11 w-full rounded-xl border border-primary bg-canvas text-sm font-black text-link hover:bg-secondary-bg"
            >
              주문내역 보기
            </button>
          </div>
        )}
        {state === "cancelled" && <p className="mt-2 text-xs font-bold text-mute">취소한 주문서예요. 주문되지 않았습니다.</p>}
        {state === "replaced" && <p className="mt-2 text-xs font-bold text-mute">아래 새 주문서로 바뀌었어요.</p>}
      </div>
    );
  };

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="AI 주문 열기"
          style={{ bottom: `calc(var(--bottom-nav-height) + 16px + ${fabLift}px)` }}
          className="fixed right-4 z-[65] flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-full bg-primary text-white shadow-[0_6px_20px_rgba(0,0,0,0.28)] transition-transform hover:bg-primary-pressed active:scale-95 focus:outline-none focus-visible:ring-4 focus-visible:ring-focus-outer"
        >
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h8M8 14h5m8-2c0 4.4-4 8-9 8a9.9 9.9 0 01-4-.8L3 20l1.3-3.9A7.4 7.4 0 013 12c0-4.4 4-8 9-8s9 3.6 9 8z" />
          </svg>
          <span className="text-[10px] font-black leading-none">AI주문</span>
        </button>
      )}

      {isOpen && (
        <ModalPortal>
          {/* 바깥(어두운 배경)을 누르면 닫힌다. 키보드로는 Esc(useDialog)와 닫기 버튼을 쓴다. */}
          <div
            role="presentation"
            className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 sm:justify-end sm:p-6"
            onClick={(event) => {
              if (event.target === event.currentTarget && !isBusy) close();
            }}
          >
            <div
              {...dialogProps}
              aria-labelledby="ai-order-title"
              className="flex h-[100dvh] w-full flex-col bg-canvas outline-none sm:h-[min(680px,calc(100dvh-3rem))] sm:w-[400px] sm:overflow-hidden sm:rounded-2xl sm:border sm:border-hairline sm:shadow-large"
            >
              <header className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] sm:pt-3">
                <div className="min-w-0">
                  <h2 id="ai-order-title" className="text-lg font-black text-ink">AI 주문</h2>
                  <p className="truncate text-xs text-mute">말로 주문하면 주문서를 만들어 드려요</p>
                </div>
                <button
                  type="button"
                  onClick={close}
                  disabled={isBusy}
                  aria-label="닫기"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-2xl font-bold text-mute hover:bg-secondary-bg hover:text-ink disabled:opacity-40"
                >
                  ×
                </button>
              </header>

              {!user ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-surface-soft px-6 text-center">
                  <p className="text-base font-black text-ink">로그인하면 AI로 주문할 수 있어요</p>
                  <p className="text-sm leading-relaxed text-body">
                    주문자 이름과 목장을 확인해야 해서, 로그인한 뒤에 이용할 수 있습니다.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      navigate("/other");
                    }}
                    className="h-12 w-full max-w-xs rounded-2xl bg-primary text-sm font-black text-white hover:bg-primary-pressed"
                  >
                    로그인하기
                  </button>
                </div>
              ) : (
                <>
                  <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto bg-surface-soft px-4 py-4" aria-live="polite">
                    {turns.length === 0 && (
                      <div className="rounded-2xl border border-hairline bg-canvas p-4">
                        <p className="text-sm font-bold text-ink">무엇을 드릴까요?</p>
                        <p className="mt-1 text-sm leading-relaxed text-body">
                          드시고 싶은 메뉴와 수량을 편하게 적어 주세요. 주문서를 만들어 보여 드리고,{" "}
                          <span className="font-bold text-ink">주문하기</span>를 눌러야 실제로 주문됩니다.
                          {quota ? ` 대화는 하루 ${quota.limit}번까지 할 수 있어요.` : ""}
                        </p>
                        <div className="mt-3 flex flex-col gap-2">
                          {EXAMPLES.map((example) => (
                            <button
                              key={example}
                              type="button"
                              onClick={() => setInput(example)}
                              className="min-h-11 rounded-xl border border-hairline bg-surface-soft px-3 text-left text-sm font-medium text-body hover:bg-secondary-bg"
                            >
                              {example}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {turns.map((turn) => (
                      <div key={turn.id} className={turn.role === "user" ? "flex justify-end" : "flex justify-start"}>
                        <div className={turn.role === "user" ? "max-w-[85%]" : "w-full max-w-[92%]"}>
                          <div
                            className={
                              turn.role === "user"
                                ? "rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-white"
                                : turn.isError
                                  ? "rounded-2xl rounded-bl-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-800"
                                  : "rounded-2xl rounded-bl-md border border-hairline bg-canvas px-4 py-2.5 text-sm text-ink"
                            }
                            role={turn.isError ? "alert" : undefined}
                          >
                            <p className="whitespace-pre-wrap break-words leading-relaxed">{turn.text}</p>
                          </div>
                          {turn.draft && renderDraft(turn, turn.draft)}
                        </div>
                      </div>
                    ))}

                    {isSending && (
                      <div className="flex justify-start" role="status">
                        <div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-hairline bg-canvas px-4 py-3 text-sm text-mute">
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-hairline border-t-primary" aria-hidden="true" />
                          주문서를 준비하고 있어요
                        </div>
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      send(input);
                    }}
                    className="border-t border-hairline bg-canvas px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3"
                  >
                    {quota && (
                      <p className={`mb-2 px-1 text-xs ${noChatsLeft ? "font-bold text-ink" : "text-mute"}`} role="status">
                        {noChatsLeft
                          ? `오늘 대화 ${quota.limit}회를 모두 사용했어요. 위 주문서는 그대로 주문할 수 있고, 새 주문은 새 주문 화면에서 해 주세요.`
                          : `오늘 남은 대화 ${quota.remaining}회 (하루 ${quota.limit}회)`}
                      </p>
                    )}
                    <div className="flex items-end gap-2">
                      <textarea
                        value={input}
                        onChange={(event) => setInput(event.target.value)}
                        onKeyDown={(event) => {
                          // 한글 조합 중 Enter 는 전송하지 않는다. 휴대폰에서는 Enter 가 줄바꿈이고 [보내기]로 전송한다.
                          const isTouch = window.matchMedia("(pointer: coarse)").matches;
                          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && !isTouch) {
                            event.preventDefault();
                            send(input);
                          }
                        }}
                        rows={1}
                        maxLength={MAX_INPUT_LENGTH}
                        placeholder="예: 아아 2잔, 유자차 1잔"
                        aria-label="AI 주문에 보낼 내용"
                        disabled={noChatsLeft}
                        className="max-h-32 min-h-11 flex-1 resize-none rounded-xl border border-hairline bg-field px-3 py-2.5 text-base text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer disabled:bg-secondary-bg disabled:text-ash"
                      />
                      <button
                        type="submit"
                        disabled={isBusy || noChatsLeft || !input.trim()}
                        className="h-11 shrink-0 rounded-xl bg-primary px-4 text-sm font-black text-white hover:bg-primary-pressed disabled:bg-secondary-bg disabled:text-ash"
                      >
                        보내기
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
