-- 되돌리기: supabase/migrations/20261214150000_orders_server_only_writes.sql
-- 주의: 다시 적용하면 로그인한 사용자가 REST 로 임의 금액의 주문을 만들고,
--       본인 주문에 품목을 계속 추가할 수 있게 된다. 긴급 복구용으로만 쓴다.
-- (서버 코드는 service role 로 넣으므로 되돌리지 않아도 주문은 된다.)
-- 실행 후 migration 기록도 지운다:
--   DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261214150000';

BEGIN;

GRANT INSERT, DELETE ON public.orders TO authenticated;
GRANT INSERT, DELETE ON public.order_items TO authenticated;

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

DROP POLICY IF EXISTS "Users can create order items" ON public.order_items;
CREATE POLICY "Users can create order items" ON public.order_items
  FOR INSERT
  TO public
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.orders
      WHERE orders.id = order_items.order_id
        AND orders.user_id = auth.uid()
    )
  );

COMMIT;
