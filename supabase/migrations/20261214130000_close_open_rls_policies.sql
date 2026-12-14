-- ============================================================
-- 공개 키만으로 로그인 없이 되던 일을 막는다.
--   orders      : 전체 조회 / 상태·결제상태 수정 / 남의 user_id 로 생성
--   order_items : 전체 조회 / 아무 주문에나 품목 추가
--   church_news : 추가·수정·삭제 (이름은 "Authenticated users can ..." 이지만 조건이 true)
--   users       : 임의 행 생성(역할 포함) / 아무 행 수정
-- 그리고 anon·authenticated 에 필요 없는 테이블 권한(TRUNCATE 등)을 거둔다.
--
-- 앱은 이렇게 동작하므로 막아도 된다 (조사 결과):
--   * 관리자·직원 화면, 주문 내역, 주문 취소, 주문 수정, 대시보드, 매출, 쿠폰, 알림 발송,
--     교회소식 저장은 모두 서버 API 가 service role 로 읽고 쓴다 (RLS 우회, 서버에서 권한 확인).
--   * 주문 생성은 서버가 "사용자 토큰" 으로 orders/order_items 를 넣는다
--     → "Users can create orders" / "Users can create order items" / "Users can view own orders" 로 계속 된다.
--   * 브라우저가 직접 쓰는 곳: 가입 폼의 본인 users 행 insert(세션 있을 때만),
--     orders·notifications 실시간 구독, 교회소식 읽기, 본인 role 읽기.
--
-- 주문번호 트리거(set_order_number → build_daily_order_number)는 SECURITY INVOKER 였다.
-- 주문 생성이 사용자 토큰으로 돌기 때문에, 전체 조회 정책을 지우면 오늘 주문의 MAX 를
-- 본인 주문으로만 계산해 order_number(UNIQUE)가 겹쳐 주문이 실패한다.
-- → set_order_number 를 SECURITY DEFINER 로 바꿔 전체 주문을 보고 번호를 매기게 한다.
--
-- 되돌리기: supabase/sql/rollback_20261214130000_close_open_rls_policies.sql
-- ============================================================

BEGIN;

-- ---------- 주문번호 트리거 ----------
ALTER FUNCTION public.set_order_number() SECURITY DEFINER;
ALTER FUNCTION public.set_order_number() SET search_path = public;
-- 번호 계산 함수는 트리거(정의자 권한)에서만 부른다. 공개 RPC 로는 부르지 못하게 한다.
REVOKE EXECUTE ON FUNCTION public.build_daily_order_number(timestamptz) FROM PUBLIC, anon, authenticated;

-- ---------- orders ----------
DROP POLICY IF EXISTS "Anyone can view orders" ON public.orders;
DROP POLICY IF EXISTS "Anyone can update orders" ON public.orders;
DROP POLICY IF EXISTS "Anyone can create orders" ON public.orders;

-- 본인 주문만, 그리고 새 주문은 접수 대기·결제 대기 상태로만 만들 수 있다.
DROP POLICY IF EXISTS "Users can create orders" ON public.orders;
CREATE POLICY "Users can create orders" ON public.orders
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND user_id = auth.uid()
    AND status = 'pending'
    AND payment_status = 'pending'
  );

-- 주문 내역 화면(/api/orders/history)은 같은 목장 주문을 함께 보여준다.
-- 실시간 구독(orders.history.tsx)이 그 주문의 변경도 받도록 같은 범위만 읽기 허용한다.
-- (API 가 이미 보여주는 것보다 넓히지 않는다. 목장이 비어 있으면 아무것도 매칭하지 않는다.)
DROP POLICY IF EXISTS "Users can view church group orders" ON public.orders;
CREATE POLICY "Users can view church group orders" ON public.orders
  FOR SELECT
  TO authenticated
  USING (
    NULLIF(btrim(church_group), '') IS NOT NULL
    AND btrim(church_group) = (
      SELECT NULLIF(btrim(u.church_group), '')
      FROM public.users u
      WHERE u.id = auth.uid()
    )
  );
-- 남는 정책: "Users can view own orders", "Admins can view all orders", "Admins can update all orders"

-- ---------- order_items ----------
DROP POLICY IF EXISTS "Anyone can view order items" ON public.order_items;
DROP POLICY IF EXISTS "Anyone can create order items" ON public.order_items;
-- 남는 정책: "Users can view own order items", "Users can create order items"(본인 주문에만),
--            "Admins can view all order items", "Admins can update all order items"

-- ---------- church_news ----------
DROP POLICY IF EXISTS "Authenticated users can insert church_news" ON public.church_news;
DROP POLICY IF EXISTS "Authenticated users can update church_news" ON public.church_news;
DROP POLICY IF EXISTS "Authenticated users can delete church_news" ON public.church_news;

CREATE POLICY "Admins can insert church_news" ON public.church_news
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins can update church_news" ON public.church_news
  FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins can delete church_news" ON public.church_news
  FOR DELETE TO authenticated
  USING (public.is_admin(auth.uid()));
-- 남는 정책: "Anyone can read church_news" (홈 화면 공개 읽기)

-- ---------- users ----------
DROP POLICY IF EXISTS "Anyone can create users" ON public.users;
DROP POLICY IF EXISTS "Anyone can update users" ON public.users;
-- 남는 정책: "Users can insert own profile"(본인 id, customer 만), "Users can update own profile"
--            (역할 변경은 prevent_self_role_escalation 트리거가 막음), 관리자 조회·수정

-- ---------- 테이블 권한 ----------
-- TRUNCATE 는 RLS 를 받지 않는다. 앱은 TRUNCATE/REFERENCES/TRIGGER 를 쓰지 않는다.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON
  public.orders, public.order_items, public.users, public.church_news, public.menus,
  public.notifications, public.coupons, public.push_subscriptions, public.device_tokens
  FROM anon, authenticated;

-- 로그인하지 않은 요청은 어떤 테이블에도 쓸 일이 없다 (읽기는 menus·church_news 공개 정책만 통과).
REVOKE INSERT, UPDATE, DELETE ON
  public.orders, public.order_items, public.users, public.church_news, public.menus,
  public.notifications, public.coupons, public.push_subscriptions, public.device_tokens
  FROM anon;

COMMIT;
