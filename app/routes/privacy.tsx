import type { MetaFunction } from "@remix-run/node";
import { LegalPage } from "~/components/LegalPage";
import { LEGAL_EFFECTIVE_DATE, PRIVACY_SECTIONS, SERVICE_NAME } from "~/lib/legal";

export const meta: MetaFunction = () => [{ title: `개인정보처리방침 | ${SERVICE_NAME}` }];

// App Store Connect / Play Console 등록정보의 개인정보처리방침 URL.
export default function PrivacyPage() {
  return (
    <LegalPage
      title="개인정보처리방침"
      intro={`${SERVICE_NAME}(이하 "이음카페")는 이용자의 개인정보를 소중히 다루며, 웹사이트와 iPhone·Android 앱에 같은 방침을 적용합니다. 시행일: ${LEGAL_EFFECTIVE_DATE}`}
      sections={PRIVACY_SECTIONS}
    />
  );
}
