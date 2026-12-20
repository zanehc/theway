import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { requireUser } from "~/lib/auth.server";
import {
  DAILY_CHAT_LIMIT,
  MAX_MESSAGE_LENGTH,
  confirmAiOrder,
  parseOrderHistory,
  readAiOrderRemaining,
  runAiOrderChat,
  takeAiOrderChat,
} from "~/lib/aiOrder.server";

// AI 주문: 로그인한 주문자 전용.
// 대화(intent: "chat")는 주문서(초안)만 돌려주고, 실제 주문은 주문자가 카드의 [주문하기]를 눌러
// 보내는 intent: "confirm" 에서만 만들어진다. 주문자는 항상 검증된 토큰의 사용자 본인이다.
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  const auth = await requireUser(request);
  if (!auth.ok) {
    return json({ error: auth.message }, { status: auth.status });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }

  const noStore = { headers: { "Cache-Control": "no-store" } };

  if (body.intent === "confirm") {
    const result = await confirmAiOrder(auth.db, auth.user, {
      draft: body.draft,
      couponId: body.couponId,
      expectedSubtotal: body.expectedSubtotal,
    });
    if (!result.ok) {
      return json({ error: result.error, draft: result.draft }, { status: result.status, ...noStore });
    }
    return json(
      {
        orderId: result.orderId,
        orderNumber: result.orderNumber,
        totalAmount: result.totalAmount,
        discountAmount: result.discountAmount,
      },
      noStore,
    );
  }

  // 채팅을 열 때 오늘 남은 대화 횟수를 보여 주기 위한 조회(횟수를 쓰지 않는다).
  if (body.intent === "quota") {
    const remaining = await readAiOrderRemaining(auth.db, auth.user.id);
    return json({ remaining, limit: DAILY_CHAT_LIMIT }, noStore);
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return json({ error: "주문하실 내용을 입력해 주세요." }, { status: 400 });
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return json({ error: `메시지가 너무 깁니다. ${MAX_MESSAGE_LENGTH}자 이내로 적어 주세요.` }, { status: 400 });
  }

  // 한 사람당 하루 DAILY_CHAT_LIMIT 회. [주문하기](confirm)는 AI 를 부르지 않으므로 세지 않는다.
  const quota = await takeAiOrderChat(auth.db, auth.user.id);
  if (!quota.ok) {
    return json({ error: quota.error, remaining: 0, limit: DAILY_CHAT_LIMIT }, { status: 429, ...noStore });
  }

  const result = await runAiOrderChat(auth.db, auth.user.id, {
    history: parseOrderHistory(body.history),
    message,
  });
  if (!result.ok) {
    // 답을 받지 못한 대화는 횟수에서 빼 준다.
    await quota.refund();
    return json(
      { error: result.error, remaining: quota.remaining + 1, limit: DAILY_CHAT_LIMIT },
      { status: result.status, ...noStore },
    );
  }
  return json(
    { reply: result.reply, draft: result.draft, remaining: quota.remaining, limit: DAILY_CHAT_LIMIT },
    noStore,
  );
}
