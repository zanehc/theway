// 잔 단위 옵션(연하게, 물·얼음 양, 차의 핫/아이스)과 order_items.notes 문자열 사이의 변환.
// 주문 화면, 주문 확인 시트, AI 주문이 같은 규칙을 쓴다(서버·브라우저 공용).

export type ItemOptions = {
  strength?: "light";
  water?: "more" | "less";
  ice?: "more" | "less";
  temperature?: "hot" | "ice";
};

export const isCoffeeCategory = (category: string) => category === "ice coffee" || category === "hot coffee";
/** 따뜻한 커피에는 얼음 옵션이 없다. */
export const hasIceOption = (category: string) => category === "ice coffee";
export const isTeaCategory = (category: string) => category === "tea";

/** 메뉴 종류에 없는 옵션은 버린다(예: 음료의 "연하게", 따뜻한 커피의 얼음). */
export function optionsForCategory(options: ItemOptions | undefined, category: string): ItemOptions {
  const out: ItemOptions = {};
  if (!options) return out;
  if (isTeaCategory(category) && options.temperature) out.temperature = options.temperature;
  if (isCoffeeCategory(category)) {
    if (options.strength === "light") out.strength = "light";
    if (options.water) out.water = options.water;
    if (hasIceOption(category) && options.ice) out.ice = options.ice;
  }
  return out;
}

export function buildItemNotes(opts?: ItemOptions, category?: string): string | undefined {
  const parts: string[] = [];
  // 차: 핫/아이스 구분을 항상 기록 (선택이 없으면 기본 핫)
  if (category === "tea") {
    parts.push(opts?.temperature === "ice" ? "아이스" : "핫");
  }
  if (!opts) return parts.length ? parts.join(", ") : undefined;
  if (opts.strength === "light") parts.push("연하게");
  if (opts.water === "more") parts.push("물 많게");
  if (opts.water === "less") parts.push("물 적게");
  if (opts.ice === "more") parts.push("얼음 많게");
  if (opts.ice === "less") parts.push("얼음 적게");
  return parts.length ? parts.join(", ") : undefined;
}

export function parseItemNotes(notes?: string | null): ItemOptions {
  const options: ItemOptions = {};
  if (!notes) return options;
  const parts = notes.split(",").map((part) => part.trim());
  if (parts.includes("연하게")) options.strength = "light";
  if (parts.includes("물 많게")) options.water = "more";
  if (parts.includes("물 적게")) options.water = "less";
  if (parts.includes("얼음 많게")) options.ice = "more";
  if (parts.includes("얼음 적게")) options.ice = "less";
  if (parts.includes("아이스")) options.temperature = "ice";
  else if (parts.includes("핫")) options.temperature = "hot";
  return options;
}
