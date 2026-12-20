import Anthropic from "@anthropic-ai/sdk";

/**
 * AI 호출 공용 창구 (더웨이AI, AI 주문이 함께 쓴다).
 *
 * - 모델은 Claude Sonnet 5.5 하나로 고정한다. 다른 모델로 넘기는 fallback 은 쓰지 않는다.
 * - API 키는 여러 개를 순서대로 쓴다. 앞의 키가 한도(요청 한도·월 사용 한도·잔액)에 걸리면
 *   다음 키로 넘어가고, 걸린 키는 한동안 건너뛴다. 모델은 그대로이고 키만 바뀐다.
 */

export const AI_MODEL = "claude-sonnet-5-5";

/** 먼저 쓰는 순서. CLAUDE321 이 한도에 닿으면 CLAUDE123 으로 넘어간다. */
const KEY_ENV_NAMES = ["CLAUDE321", "CLAUDE123", "ANTHROPIC_API_KEY"] as const;

const MINUTE = 60_000;
const SHORT_COOLDOWN = MINUTE; // 분당 요청 한도: 금방 풀린다
const LONG_COOLDOWN = 60 * MINUTE; // 월 사용 한도·잔액 부족·키 오류: 사람이 손봐야 풀린다

type KeySlot = { name: string; key: string };

/** 서버 인스턴스가 살아 있는 동안만 기억한다(서버리스에서는 인스턴스마다 따로). */
const cooldownUntil = new Map<string, number>();
const clients = new Map<string, Anthropic>();

function getAiKeys(): KeySlot[] {
  const slots: KeySlot[] = [];
  for (const name of KEY_ENV_NAMES) {
    const key = process.env[name]?.trim();
    if (key && !slots.some((slot) => slot.key === key)) slots.push({ name, key });
  }
  return slots;
}

export function hasAiKey(): boolean {
  return getAiKeys().length > 0;
}

export class AiKeyMissingError extends Error {
  constructor() {
    super("AI API key is not configured");
  }
}

function clientFor(slot: KeySlot): Anthropic {
  let client = clients.get(slot.key);
  if (!client) {
    client = new Anthropic({ apiKey: slot.key });
    clients.set(slot.key, client);
  }
  return client;
}

/** 이 키로는 당분간 안 되는 오류면 건너뛸 시간(ms)을, 키와 무관한 오류면 null 을 돌려준다. */
function keyCooldownFor(error: unknown): number | null {
  if (error instanceof Anthropic.RateLimitError) {
    // 월 사용 한도(spend cap)도 429 로 온다. 이 경우는 기다려도 금방 풀리지 않는다.
    if (
      error instanceof Anthropic.EnforcedSpendLimitReachedError ||
      error instanceof Anthropic.ContractSpendLimitReachedError
    ) {
      return LONG_COOLDOWN;
    }
    const retryAfter = Number(error.headers?.get("retry-after"));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      return Math.min(Math.max(retryAfter * 1000, SHORT_COOLDOWN), LONG_COOLDOWN);
    }
    return SHORT_COOLDOWN;
  }
  if (
    error instanceof Anthropic.PaymentRequiredError ||
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return LONG_COOLDOWN;
  }
  // 선불 잔액이 바닥나면 400 invalid_request_error 로 오는 경우가 있어 문구로 구분한다.
  if (error instanceof Anthropic.BadRequestError && /credit balance/i.test(error.message)) {
    return LONG_COOLDOWN;
  }
  return null;
}

/** 일시적인 서버·통신 오류. 다음 키로 한 번 더 시도해 볼 만하다(키를 쉬게 하지는 않는다). */
function isTransient(error: unknown): boolean {
  return error instanceof Anthropic.APIConnectionError || error instanceof Anthropic.InternalServerError;
}

/**
 * messages.create 를 키 순서대로 시도한다.
 * 마지막 키만 SDK 기본 재시도를 쓰고, 앞의 키는 재시도 없이 바로 다음 키로 넘긴다
 * (한도에 걸린 키에서 기다리느라 사용자를 붙잡아 두지 않기 위해서).
 */
export async function createAiMessage(
  params: Anthropic.MessageCreateParamsNonStreaming,
): Promise<Anthropic.Message> {
  const keys = getAiKeys();
  if (keys.length === 0) throw new AiKeyMissingError();

  const now = Date.now();
  const ready = keys.filter((slot) => (cooldownUntil.get(slot.name) ?? 0) <= now);
  // 모든 키가 쉬는 중이면 그래도 순서대로 다시 두드려 본다(한도가 풀렸을 수 있다).
  const order = ready.length > 0 ? ready : keys;

  let lastError: unknown;
  for (const [index, slot] of order.entries()) {
    const isLast = index === order.length - 1;
    try {
      const message = await clientFor(slot).messages.create(params, isLast ? undefined : { maxRetries: 0 });
      cooldownUntil.delete(slot.name);
      return message;
    } catch (error) {
      const cooldown = keyCooldownFor(error);
      if (cooldown === null && !(isTransient(error) && !isLast)) throw error;
      if (cooldown !== null) cooldownUntil.set(slot.name, Date.now() + cooldown);
      const status = error instanceof Anthropic.APIError ? error.status : "network";
      console.warn(
        `[ai] ${slot.name} failed (${status})${cooldown !== null ? `, resting ${Math.round(cooldown / MINUTE)}m` : ""}` +
          (isLast ? "; no key left" : "; trying the next key"),
      );
      lastError = error;
    }
  }
  throw lastError;
}
