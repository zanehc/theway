import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { requireRole } from "~/lib/auth.server";
import { applyAiAction, parseAttachments, parseHistory, runAiChat } from "~/lib/aiAssistant.server";

// 더웨이AI: 관리자 전용. 대화(intent: "chat")는 변경 "제안"만 돌려주고,
// 실제 저장은 관리자가 [적용]을 눌러 보내는 intent: "apply" 에서만 일어난다.
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  const auth = await requireRole(request, ["admin"]);
  if (!auth.ok) {
    return json({ error: auth.message }, { status: auth.status });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }

  if (body.intent === "apply") {
    const actions = Array.isArray(body.actions) ? body.actions.slice(0, 20) : [];
    if (actions.length === 0) {
      return json({ error: "적용할 변경이 없습니다." }, { status: 400 });
    }
    const results = [];
    for (const item of actions) {
      results.push(await applyAiAction(auth.db, item));
    }
    return json({ results }, { headers: { "Cache-Control": "no-store" } });
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  const attachments = parseAttachments(body.attachments);
  if (!attachments.ok) {
    return json({ error: attachments.error }, { status: 400 });
  }
  if (!message && attachments.value.length === 0) {
    return json({ error: "요청 내용을 입력해 주세요." }, { status: 400 });
  }

  const result = await runAiChat(auth.db, {
    history: parseHistory(body.history),
    message: message || "첨부한 자료를 확인하고 앱에 반영할 내용을 제안해 주세요.",
    attachments: attachments.value,
  });

  if (!result.ok) {
    return json({ error: result.error }, { status: result.status });
  }
  return json(
    { reply: result.reply, proposals: result.proposals },
    { headers: { "Cache-Control": "no-store" } },
  );
}
