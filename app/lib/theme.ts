// 화면 테마(VS Code Light Modern / Dark Modern) 선택과 적용.
// 색상 값 자체는 app/tailwind.css 의 :root / [data-theme="dark"] 변수에 있다.
import { syncStatusBar } from "./native";

export type ThemeChoice = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "theway-theme";

// 브라우저 주소창/상태바 색 — 각 테마의 페이지 배경(--c-surface-soft)과 맞춘다.
const THEME_COLOR = { light: "#f8f8f8", dark: "#181818" } as const;

export function getThemeChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(choice: ThemeChoice) {
  const dark =
    choice === "dark" ||
    (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const resolved = dark ? "dark" : "light";
  document.documentElement.dataset.theme = resolved;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLOR[resolved]);
  // 앱에서는 상태바 글자색도 페이지 테마에 맞춘다(기기 설정과 다를 수 있음).
  syncStatusBar(resolved);
}

export function setThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === "system") {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, choice);
    }
  } catch {
    // 저장이 막힌 환경(사생활 보호 모드 등)에서도 현재 화면에는 적용한다.
  }
  applyTheme(choice);
}

// <head> 에 인라인으로 넣어 첫 페인트 전에 실행한다(테마 깜빡임 방지).
// applyTheme 과 같은 규칙을 번들 로딩 전에 수행해야 해서 문자열로 따로 둔다.
export const themeInitScript = `(function(){var d=false;try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY
)});d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);}catch(e){}document.documentElement.dataset.theme=d?"dark":"light";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",d?${JSON.stringify(
  THEME_COLOR.dark
)}:${JSON.stringify(THEME_COLOR.light)});})();`;
