import { Link } from "@remix-run/react";
import type { ReactNode } from "react";
import type { LegalSection } from "~/lib/legal";

/** Plain readable layout shared by /terms, /privacy and /account-deletion (public, no login). */
export function LegalPage({
  title,
  intro,
  sections,
  children,
}: {
  title: string;
  intro?: ReactNode;
  sections?: LegalSection[];
  children?: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-canvas px-4 py-8 pb-28">
      <article className="max-w-2xl mx-auto text-body">
        <Link to="/other" className="text-sm text-mute underline">
          ← 기타로 돌아가기
        </Link>
        <h1 className="mt-4 text-2xl font-bold text-ink">{title}</h1>
        {intro && <div className="mt-3 text-sm leading-relaxed text-mute">{intro}</div>}
        {sections?.map((section) => (
          <section key={section.title} className="mt-6">
            <h2 className="text-base font-semibold text-ink">{section.title}</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed">{section.body}</p>
          </section>
        ))}
        {children}
        <nav className="mt-10 flex flex-wrap gap-4 text-sm text-mute">
          <Link to="/terms" className="underline">이용약관</Link>
          <Link to="/privacy" className="underline">개인정보처리방침</Link>
          <Link to="/account-deletion" className="underline">계정 삭제 안내</Link>
        </nav>
      </article>
    </div>
  );
}
