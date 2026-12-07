import type { MetaFunction } from "@remix-run/node";
import { Link } from "@remix-run/react";
import { LegalPage } from "~/components/LegalPage";
import { PRIVACY_OFFICER, SERVICE_NAME } from "~/lib/legal";

export const meta: MetaFunction = () => [{ title: `계정 삭제 안내 | ${SERVICE_NAME}` }];

// Play Console 데이터 보안 양식의 "계정 삭제 URL". 로그인 없이 볼 수 있어야 한다.
export default function AccountDeletionPage() {
  return (
    <LegalPage title="계정 삭제 안내" intro={`${SERVICE_NAME} 앱(iPhone·Android)과 웹사이트는 같은 계정을 씁니다.`}>
      <section className="mt-6">
        <h2 className="text-base font-semibold text-ink">직접 삭제하기</h2>
        <ol className="mt-2 list-decimal pl-5 text-sm leading-relaxed space-y-1">
          <li>앱 또는 웹사이트에 로그인합니다.</li>
          <li>
            아래 탭의 <strong>마이페이지</strong>로 이동합니다. (
            <Link to="/mypage" className="underline">바로 가기</Link>)
          </li>
          <li>맨 아래 <strong>회원 탈퇴</strong>를 누르고 확인하면 즉시 삭제됩니다.</li>
        </ol>
      </section>
      <section className="mt-6">
        <h2 className="text-base font-semibold text-ink">삭제되는 정보</h2>
        <p className="mt-2 text-sm leading-relaxed">
          회원 정보(이름, 이메일, 소속 목장), 로그인 계정, 알림 기록, 기기 알림 토큰과 브라우저 푸시 구독,
          발급받은 미사용 쿠폰. 삭제 후에는 되돌릴 수 없습니다.
        </p>
      </section>
      <section className="mt-6">
        <h2 className="text-base font-semibold text-ink">보관되는 정보</h2>
        <p className="mt-2 text-sm leading-relaxed">
          카페 매출 집계를 위해 주문 기록(메뉴, 수량, 금액, 시각)은 남기되, 이름을 &lsquo;탈퇴회원&rsquo;으로 바꾸고
          계정과의 연결을 끊어 누구의 주문인지 알 수 없게 합니다.
        </p>
      </section>
      <section className="mt-6">
        <h2 className="text-base font-semibold text-ink">로그인할 수 없는 경우</h2>
        <p className="mt-2 text-sm leading-relaxed">
          {PRIVACY_OFFICER.name}({PRIVACY_OFFICER.contact})에 가입한 이메일과 이름을 알려 주시면 본인 확인 후 삭제해 드립니다.
        </p>
      </section>
    </LegalPage>
  );
}
