-- ============================================================
-- users: 누구나 읽을 수 있던 SELECT 정책 제거
-- "Anyone can view users" (USING true) 때문에 로그인하지 않은 공개 키 요청으로도
-- 전체 사용자의 이메일·이름·목장·역할을 읽을 수 있었다.
--
-- 남는 SELECT 정책 (그대로 둔다):
--   "Users can view own profile"  USING (id = auth.uid())
--   "Admins can view all users"   USING (is_admin(auth.uid()))   -- is_admin 은 SECURITY DEFINER
-- 서버 API 는 service role 로 읽으므로 영향이 없고, 클라이언트(브라우저·앱)에서 users 를 읽는
-- 곳은 모두 본인 행만 읽는다. 다른 사람의 이름이 필요한 화면은 orders.customer_name 을 쓴다.
--
-- 되돌리기: supabase/sql/rollback_20261214120000_users_select_own_or_admin.sql
-- ============================================================

BEGIN;

DROP POLICY IF EXISTS "Anyone can view users" ON public.users;

COMMIT;
