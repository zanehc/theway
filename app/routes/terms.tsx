import type { MetaFunction } from "@remix-run/node";
import { LegalPage } from "~/components/LegalPage";
import { LEGAL_EFFECTIVE_DATE, SERVICE_NAME, TERMS_SECTIONS } from "~/lib/legal";

export const meta: MetaFunction = () => [{ title: `이용약관 | ${SERVICE_NAME}` }];

export default function TermsPage() {
  return (
    <LegalPage
      title="이용약관"
      intro={`${SERVICE_NAME} 서비스 이용약관입니다. 시행일: ${LEGAL_EFFECTIVE_DATE}`}
      sections={TERMS_SECTIONS}
    />
  );
}
