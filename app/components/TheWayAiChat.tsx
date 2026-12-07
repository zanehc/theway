import { useEffect, useRef, useState } from "react";
import { useDialog } from "~/hooks/useDialog";
import { getAccessToken } from "~/lib/authClient";
import ModalPortal from "~/components/ModalPortal";

// 서버(app/lib/aiAssistant.server.ts)가 돌려주는 제안. action 은 [적용] 때 그대로 되돌려 보낸다.
type Proposal = { id: string; summary: string; details: string[]; action: unknown };
type ProposalState = "pending" | "applying" | "applied" | "failed" | "dismissed";

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  files?: string[];
  proposals?: Proposal[];
  isError?: boolean;
};

type Attachment = { name: string; mediaType: string; data: string; size: number };

const MAX_FILES = 4;
const MAX_TOTAL_BYTES = 3 * 1024 * 1024;
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/gif,text/plain,text/csv,.md";

const EXAMPLES = [
  "첨부한 주보 내용으로 교회소식을 갱신해줘",
  "레몬수 1,000원 메뉴를 추가해줘",
  "아이스 아메리카노 가격을 2,500원으로 바꿔줘",
];

const newId = () => Math.random().toString(36).slice(2);

function mediaTypeOf(file: File): string | null {
  if (file.type === "application/pdf" || file.type.startsWith("image/")) return file.type;
  if (file.type === "text/plain" || file.type === "text/csv" || file.type === "text/markdown") return file.type;
  if (/\.(md|txt)$/i.test(file.name)) return "text/plain";
  if (/\.csv$/i.test(file.name)) return "text/csv";
  return null;
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function TheWayAiChat({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [proposalStates, setProposalStates] = useState<Record<string, { state: ProposalState; message?: string }>>({});
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogProps = useDialog(isOpen, isSending ? undefined : onClose);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, isSending, proposalStates]);

  if (!isOpen) return null;

  const stateOf = (proposal: Proposal) => proposalStates[proposal.id]?.state ?? "pending";

  const post = async (payload: unknown) => {
    const token = await getAccessToken();
    const response = await fetch("/api/admin-ai", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        data?.error ||
          (response.status === 413
            ? "첨부 파일이 너무 큽니다. 합쳐서 3MB 이하로 올려 주세요."
            : response.status === 504
              ? "처리 시간이 너무 길어 중단됐습니다. 요청을 나눠서 다시 보내 주세요."
              : "요청을 처리하지 못했습니다."),
      );
    }
    return data;
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    setNotice(null);
    const next = [...attachments];
    for (const file of Array.from(fileList)) {
      const mediaType = mediaTypeOf(file);
      if (!mediaType) {
        setNotice("PDF, 이미지, 텍스트 파일만 첨부할 수 있습니다. 한글(HWP)·워드 문서는 PDF로 저장해서 올려 주세요.");
        continue;
      }
      if (next.length >= MAX_FILES) {
        setNotice(`첨부 파일은 최대 ${MAX_FILES}개까지 보낼 수 있습니다.`);
        break;
      }
      if (next.reduce((sum, item) => sum + item.size, 0) + file.size > MAX_TOTAL_BYTES) {
        setNotice("첨부 파일은 합쳐서 3MB 이하여야 합니다.");
        continue;
      }
      try {
        next.push({ name: file.name, mediaType, data: await readAsBase64(file), size: file.size });
      } catch {
        setNotice(`"${file.name}" 파일을 읽지 못했습니다.`);
      }
    }
    setAttachments(next);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // 이전 대화를 서버로 보낼 때, 제안이 적용됐는지 여부를 함께 적어 AI 가 흐름을 알 수 있게 한다.
  const historyForServer = () =>
    turns
      .filter((turn) => !turn.isError)
      .map((turn) => {
        let text = turn.text;
        if (turn.files?.length) text += `\n\n[첨부했던 파일: ${turn.files.join(", ")}]`;
        if (turn.proposals?.length) {
          const lines = turn.proposals.map((proposal) => {
            const state = stateOf(proposal);
            const label = state === "applied" ? "적용됨" : state === "dismissed" ? "관리자가 취소함" : "아직 적용 안 됨";
            return `- ${proposal.summary}: ${label}`;
          });
          text += `\n\n[이 답변에서 낸 제안의 현재 상태]\n${lines.join("\n")}`;
        }
        return { role: turn.role, text };
      });

  const send = async (text: string) => {
    const message = text.trim();
    if (isSending || (!message && attachments.length === 0)) return;

    const history = historyForServer();
    const files = attachments;
    setTurns((prev) => [
      ...prev,
      { id: newId(), role: "user", text: message || "첨부한 자료를 반영해 주세요.", files: files.map((file) => file.name) },
    ]);
    setInput("");
    setAttachments([]);
    setNotice(null);
    setIsSending(true);

    try {
      const data = await post({
        intent: "chat",
        message,
        history,
        attachments: files.map(({ name, mediaType, data: base64 }) => ({ name, mediaType, data: base64 })),
      });
      setTurns((prev) => [
        ...prev,
        { id: newId(), role: "assistant", text: data.reply || "", proposals: data.proposals || [] },
      ]);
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

  const applyProposals = async (proposals: Proposal[]) => {
    const targets = proposals.filter((proposal) => ["pending", "failed"].includes(stateOf(proposal)));
    if (targets.length === 0) return;
    setProposalStates((prev) => ({
      ...prev,
      ...Object.fromEntries(targets.map((proposal) => [proposal.id, { state: "applying" as const }])),
    }));
    try {
      const data = await post({ intent: "apply", actions: targets.map((proposal) => proposal.action) });
      const results: { ok: boolean; message: string }[] = data.results || [];
      setProposalStates((prev) => ({
        ...prev,
        ...Object.fromEntries(
          targets.map((proposal, index) => [
            proposal.id,
            results[index]?.ok
              ? { state: "applied" as const, message: results[index].message }
              : { state: "failed" as const, message: results[index]?.message || "적용하지 못했습니다." },
          ]),
        ),
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "적용하지 못했습니다.";
      setProposalStates((prev) => ({
        ...prev,
        ...Object.fromEntries(targets.map((proposal) => [proposal.id, { state: "failed" as const, message }])),
      }));
    }
  };

  const dismissProposal = (proposal: Proposal) =>
    setProposalStates((prev) => ({ ...prev, [proposal.id]: { state: "dismissed" } }));

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
        <div
          {...dialogProps}
          aria-labelledby="theway-ai-title"
          className="flex h-[100dvh] w-full flex-col bg-canvas outline-none sm:h-[min(720px,90dvh)] sm:max-w-lg sm:rounded-2xl sm:border sm:border-hairline sm:shadow-large"
        >
          <header className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] sm:pt-3">
            <div className="min-w-0">
              <h2 id="theway-ai-title" className="text-lg font-black text-ink">더웨이AI</h2>
              <p className="truncate text-xs text-mute">카페 메뉴와 교회소식을 대신 정리해 드려요</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSending}
              aria-label="닫기"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-2xl font-bold text-mute hover:bg-secondary-bg hover:text-ink disabled:opacity-40"
            >
              ×
            </button>
          </header>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto bg-surface-soft px-4 py-4" aria-live="polite">
            {turns.length === 0 && (
              <div className="rounded-2xl border border-hairline bg-canvas p-4">
                <p className="text-sm font-bold text-ink">무엇을 도와드릴까요?</p>
                <p className="mt-1 text-sm leading-relaxed text-body">
                  주보 PDF나 사진을 올리거나 말로 요청하면, 메뉴와 교회소식에 반영할 내용을 정리해서 보여드립니다.
                  내용을 확인하고 <span className="font-bold text-ink">적용</span>을 눌러야 실제로 바뀝니다.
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
                <p className="mt-3 text-xs leading-relaxed text-mute">
                  화면 구성이나 새 기능 추가처럼 앱 자체를 바꾸는 요청은 받지 않습니다.
                </p>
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
                    {turn.files && turn.files.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {turn.files.map((name) => (
                          <li key={name} className="truncate rounded-lg bg-primary-pressed px-2 py-1 text-xs">
                            첨부: {name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {turn.proposals && turn.proposals.length > 0 && (
                    <div className="mt-2 space-y-2">
                      {turn.proposals.map((proposal) => {
                        const state = stateOf(proposal);
                        const message = proposalStates[proposal.id]?.message;
                        return (
                          <div key={proposal.id} className="rounded-2xl border border-hairline bg-canvas p-3">
                            <p className="text-sm font-black text-ink">{proposal.summary}</p>
                            <ul className="mt-1 space-y-0.5">
                              {proposal.details.map((line, index) => (
                                <li key={index} className="break-words text-xs leading-relaxed text-body">{line}</li>
                              ))}
                            </ul>
                            {state === "applied" && (
                              <p className="mt-2 text-xs font-bold text-green-700">적용됨 · {message}</p>
                            )}
                            {state === "dismissed" && <p className="mt-2 text-xs font-bold text-mute">취소한 제안</p>}
                            {state === "failed" && (
                              <p role="alert" className="mt-2 text-xs font-bold text-red-700">{message}</p>
                            )}
                            {(state === "pending" || state === "failed" || state === "applying") && (
                              <div className="mt-3 grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => dismissProposal(proposal)}
                                  disabled={state === "applying"}
                                  className="min-h-11 rounded-xl bg-secondary-bg text-sm font-bold text-body hover:bg-secondary-pressed disabled:opacity-50"
                                >
                                  취소
                                </button>
                                <button
                                  type="button"
                                  onClick={() => applyProposals([proposal])}
                                  disabled={state === "applying"}
                                  className="min-h-11 rounded-xl bg-primary text-sm font-black text-white hover:bg-primary-pressed disabled:opacity-60"
                                >
                                  {state === "applying" ? "적용 중..." : state === "failed" ? "다시 적용" : "적용"}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {turn.proposals.filter((proposal) => stateOf(proposal) === "pending").length > 1 && (
                        <button
                          type="button"
                          onClick={() => applyProposals(turn.proposals!)}
                          className="min-h-11 w-full rounded-xl border border-primary bg-canvas text-sm font-black text-link hover:bg-secondary-bg"
                        >
                          남은 제안 모두 적용
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isSending && (
              <div className="flex justify-start" role="status">
                <div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-hairline bg-canvas px-4 py-3 text-sm text-mute">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-hairline border-t-primary" aria-hidden="true" />
                  자료를 확인하고 있어요. 주보처럼 긴 자료는 1분쯤 걸릴 수 있습니다.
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
            {notice && (
              <p role="alert" className="mb-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                {notice}
              </p>
            )}
            {attachments.length > 0 && (
              <ul className="mb-2 flex flex-wrap gap-2">
                {attachments.map((file, index) => (
                  <li key={`${file.name}-${index}`} className="flex max-w-full items-center gap-1 rounded-full border border-hairline bg-surface-soft py-1 pl-3 pr-1 text-xs text-body">
                    <span className="truncate">{file.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== index))}
                      aria-label={`${file.name} 첨부 취소`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-base font-bold text-mute hover:bg-secondary-bg hover:text-ink"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPT}
                multiple
                className="hidden"
                onChange={(event) => handleFiles(event.target.files)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSending}
                aria-label="파일 첨부 (PDF, 이미지, 텍스트)"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-hairline bg-surface-soft text-body hover:bg-secondary-bg disabled:opacity-50"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.17 7l-6.59 6.59a2 2 0 102.83 2.83l6.41-6.59a4 4 0 00-5.66-5.66l-6.41 6.59a6 6 0 108.49 8.49L20.5 13" />
                </svg>
              </button>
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
                maxLength={4000}
                placeholder="요청을 입력하세요"
                aria-label="더웨이AI에게 보낼 요청"
                className="max-h-32 min-h-11 flex-1 resize-none rounded-xl border border-hairline bg-field px-3 py-2.5 text-base text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
              />
              <button
                type="submit"
                disabled={isSending || (!input.trim() && attachments.length === 0)}
                className="h-11 shrink-0 rounded-xl bg-primary px-4 text-sm font-black text-white hover:bg-primary-pressed disabled:bg-secondary-bg disabled:text-ash"
              >
                보내기
              </button>
            </div>
          </form>
        </div>
      </div>
    </ModalPortal>
  );
}
