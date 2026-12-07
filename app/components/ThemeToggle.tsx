import { useEffect, useState } from "react";
import { getThemeChoice, setThemeChoice, type ThemeChoice } from "~/lib/theme";

const OPTIONS: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "기기 설정" },
  { value: "light", label: "라이트" },
  { value: "dark", label: "다크" },
];

export function ThemeToggle() {
  // 서버 렌더와 첫 클라이언트 렌더를 맞추기 위해 저장된 값은 마운트 후에 읽는다.
  const [choice, setChoice] = useState<ThemeChoice>("system");

  useEffect(() => {
    setChoice(getThemeChoice());
  }, []);

  const select = (value: ThemeChoice) => {
    setChoice(value);
    setThemeChoice(value);
  };

  return (
    <div>
      <p id="theme-toggle-label" className="mb-2 text-sm font-bold text-mute">
        화면 테마
      </p>
      <div
        role="radiogroup"
        aria-labelledby="theme-toggle-label"
        className="grid grid-cols-3 gap-1 rounded-2xl border border-hairline-soft bg-surface-soft p-1"
      >
        {OPTIONS.map((option) => {
          const selected = choice === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => select(option.value)}
              className={`h-11 rounded-xl text-sm font-bold transition-colors ${
                selected
                  ? "bg-primary text-white"
                  : "text-body hover:bg-secondary-bg"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
