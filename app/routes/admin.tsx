import { Outlet, useOutletContext, useNavigate } from "@remix-run/react";
import { useEffect } from "react";

type RootContext = {
  user: any;
  userRole: string | null;
  authChecked?: boolean;
  roleResolved?: boolean;
};

// 화면 접근 안내용 가드. 실제 권한은 서버(app/lib/auth.server.ts)가 요청마다 다시 검사한다.
export default function AdminLayout() {
  const { user, userRole, authChecked, roleResolved } = useOutletContext<RootContext>();
  const navigate = useNavigate();

  // 세션 확인과 실제 역할 조회가 끝나기 전에는 판정하지 않는다.
  // (그 전에는 user 가 null 이거나 역할이 임시값 'customer' 라서 관리자도 튕겨 나간다)
  const ready = Boolean(authChecked && roleResolved);

  useEffect(() => {
    if (!ready) return;
    if (!user) {
      navigate('/login', { replace: true });
    } else if (userRole !== 'admin') {
      navigate('/', { replace: true });
    }
  }, [ready, user, userRole, navigate]);

  if (!ready) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center" role="status" aria-label="권한 확인 중">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  // redirect 진행 중에는 아무것도 렌더링하지 않음
  if (!user || userRole !== 'admin') return null;

  return <Outlet context={{ user, userRole }} />;
}
