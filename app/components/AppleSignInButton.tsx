import { useEffect, useState } from "react";
import { canSignInWithApple, signInWithApple } from "~/lib/oauth";

/**
 * "Apple로 로그인" — shown only in the iOS app, where App Store guideline 4.8 requires it
 * next to Google/Kakao. Renders nothing in browsers and on Android.
 * Styled per Apple's guidelines (black button, Apple logo, same size as the other buttons).
 */
export function AppleSignInButton({
  label = "Apple로 로그인",
  disabled,
  onError,
}: {
  label?: string;
  disabled?: boolean;
  onError: (message: string) => void;
}) {
  // Decided after mount: the server render cannot know it is inside the app.
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setAvailable(canSignInWithApple());
  }, []);

  if (!available) return null;

  const handleClick = async () => {
    setLoading(true);
    try {
      const result = await signInWithApple();
      if ("path" in result) {
        window.location.assign(result.path);
        return;
      }
      if ("error" in result) onError(`Apple 로그인 실패: ${result.error}`);
    } catch {
      onError("Apple 로그인 중 오류가 발생했습니다.");
    }
    setLoading(false);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled || loading}
      // Apple's button colors are fixed brand colors (like Kakao's yellow), not theme tokens.
      className="w-full flex items-center justify-center gap-2 sm:gap-3 bg-[#000000] border-2 border-hairline text-[#ffffff] py-2.5 sm:py-3 px-4 sm:px-6 rounded-2xl font-medium transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed text-sm sm:text-base"
    >
      <svg aria-hidden="true" className="w-5 h-5 sm:w-6 sm:h-6" viewBox="0 0 814 1000" fill="currentColor">
        <path d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76 0-103.7 40.8-165.9 40.8s-105-57.8-155.5-127.4C46 790.7 0 663 0 541.8c0-207.8 135.4-317.9 269-317.9 70.6 0 129.5 46.4 170.8 46.4 39.5 0 107.2-49.1 185.2-49.1 29.6 0 108.2 2.6 168.6 75.5zm-174.3-57.4c-10.9 49.1-38.2 97.8-71.4 128.1-32.6 29.6-69.5 48.4-107.2 48.4-1.3 0-2.6 0-3.9-.2-.7-5.1-1-10.3-1-15.5 0-40.5 18.6-91.9 52-124.8 32.8-32.3 85.2-55.6 131.3-57.2 1.3 0 2.6-.1 3.9-.1.9 6.7 1.4 13.6 1.4 20.5-.6 0-3.7.3-5.1.8z" />
      </svg>
      <span className="font-semibold">{loading ? "연결 중..." : label}</span>
    </button>
  );
}
