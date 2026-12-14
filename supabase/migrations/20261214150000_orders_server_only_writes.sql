-- ============================================================
-- 주문 금액을 사용자가 정하지 못하게 한다.
--
-- 전: 로그인한 사용자가 REST 로 직접
--   * orders 를 임의의 total_amount / discount_amount 로 만들 수 있었고
--     ("Users can create orders": 본인 user_id + pending 만 확인),
--   * 본인 주문이면 상태와 상관없이 order_items 를 계속 넣을 수 있었다
--     ("Users can create order items": 본인 주문인지 만 확인, 가격 확인 없음).
--
-- 후: 일반 사용자(authenticated/anon)는 orders·order_items 를 만들지도 지우지도 못한다.
--   주문 생성·수정은 서버(/orders/new action)가 토큰을 확인하고 메뉴 가격·쿠폰으로 금액을
--   계산한 뒤 service role 로 넣는다(app/lib/orderPricing.server.ts). service role 은 RLS 를 받지 않는다.
--   orders/order_items UPDATE 는 원래도 관리자 정책뿐이라 일반 사용자는 못 한다(그대로).
--   조회 정책(본인·같은 목장·관리자)과 실시간 구독은 바뀌지 않는다.
--
-- 순서: 서버가 service role 로 넣는 코드를 먼저 배포한 뒤에 적용한다
--   (이 규칙이 먼저 들어가면 사용자 토큰으로 넣던 옛 서버 코드는 주문 생성이 실패한다).
--
-- 되돌리기: supabase/sql/rollback_20261214150000_orders_server_only_writes.sql
-- ============================================================

BEGIN;

DROP POLICY IF EXISTS "Users can create orders" ON public.orders;
DROP POLICY IF EXISTS "Users can create order items" ON public.order_items;

-- 정책이 없으면 RLS 로 이미 막히지만, 테이블 권한도 함께 거둔다(나중에 열린 정책이 생겨도 쓰기 불가).
-- UPDATE 는 "Admins can update all orders / order items" 정책 때문에 남긴다.
REVOKE INSERT, DELETE ON public.orders FROM anon, authenticated;
REVOKE INSERT, DELETE ON public.order_items FROM anon, authenticated;

COMMIT;
