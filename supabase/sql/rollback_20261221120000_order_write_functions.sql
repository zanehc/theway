-- 되돌리기: supabase/migrations/20261221120000_order_write_functions.sql
-- 주의: 주문 생성·수정 코드가 이 함수들을 부른다(app/lib/database.ts createOrder, orders.new.tsx updateOrder).
--       코드를 먼저 이 마이그레이션 이전 커밋으로 되돌려 배포한 뒤에 실행한다. 순서를 바꾸면 주문이 막힌다.
-- 행은 건드리지 않는다(함수만 지운다).
-- 실행 후 migration 기록도 지운다:
--   DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261221120000';

BEGIN;

DROP FUNCTION IF EXISTS public.update_order_items(uuid, text, jsonb);
DROP FUNCTION IF EXISTS public.create_order_with_items(uuid, text, text, text, text, uuid, jsonb);
DROP FUNCTION IF EXISTS public.order_price_items(jsonb);

COMMIT;

NOTIFY pgrst, 'reload schema';
