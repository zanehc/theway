import { useEffect, useRef } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 모달/바텀시트 공용 동작: 열리면 포커스를 안으로 옮기고 Tab 이 밖으로 새지 않게 하며,
 * Esc 로 닫고, 뒤 화면 스크롤을 잠근다. 닫히면 원래 포커스로 돌아간다.
 *
 * 반환값을 모달 패널 요소에 펼쳐 넣는다: <div {...dialogProps} aria-labelledby="...">
 * onClose 를 주지 않으면 Esc 로 닫히지 않는다(반드시 입력해야 하는 모달용).
 */
export function useDialog<T extends HTMLElement = HTMLDivElement>(isOpen: boolean, onClose?: () => void) {
  const ref = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // 포털로 그리는 모달은 한 프레임 뒤에야 DOM 에 붙으므로, 아직 없으면 다음 프레임에 다시 시도한다.
    let focusFrame = 0;
    if (ref.current) {
      ref.current.focus();
    } else {
      focusFrame = requestAnimationFrame(() => ref.current?.focus());
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const panel = ref.current;
      if (!panel) return;

      if (event.key === "Escape") {
        onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = panel.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (!panel.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [isOpen]);

  return { ref, role: "dialog" as const, "aria-modal": true as const, tabIndex: -1 };
}
