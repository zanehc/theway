-- 되돌리기: supabase/migrations/20261214120000_users_select_own_or_admin.sql
-- 주의: 다시 적용하면 로그인 없이도 모든 사용자의 이메일을 읽을 수 있게 된다. 긴급 복구용으로만 쓴다.
-- 실행 후 migration 기록도 지운다:
--   DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261214120000';

BEGIN;

DROP POLICY IF EXISTS "Anyone can view users" ON public.users;
CREATE POLICY "Anyone can view users" ON public.users
  FOR SELECT
  TO public
  USING (true);

COMMIT;
