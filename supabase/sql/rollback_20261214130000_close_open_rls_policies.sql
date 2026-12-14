-- 되돌리기: supabase/migrations/20261214130000_close_open_rls_policies.sql
-- 주의: 다시 적용하면 로그인 없이 주문 조회·수정, 교회소식 쓰기, users 행 생성이 다시 열린다.
-- 긴급 복구용으로만 쓴다. 실행 후 migration 기록도 지운다:
--   DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261214130000';

BEGIN;

-- 주문번호 트리거를 원래(SECURITY INVOKER)대로
ALTER FUNCTION public.set_order_number() SECURITY INVOKER;
ALTER FUNCTION public.set_order_number() RESET search_path;
GRANT EXECUTE ON FUNCTION public.build_daily_order_number(timestamptz) TO PUBLIC, anon, authenticated;

-- orders
DROP POLICY IF EXISTS "Users can view church group orders" ON public.orders;
DROP POLICY IF EXISTS "Users can create orders" ON public.orders;
CREATE POLICY "Users can create orders" ON public.orders
  FOR INSERT TO public
  WITH CHECK ((auth.uid() IS NOT NULL) AND (user_id = auth.uid()));
CREATE POLICY "Anyone can view orders" ON public.orders FOR SELECT TO public USING (true);
CREATE POLICY "Anyone can update orders" ON public.orders FOR UPDATE TO public USING (true);
CREATE POLICY "Anyone can create orders" ON public.orders FOR INSERT TO public WITH CHECK (true);

-- order_items
CREATE POLICY "Anyone can view order items" ON public.order_items FOR SELECT TO public USING (true);
CREATE POLICY "Anyone can create order items" ON public.order_items FOR INSERT TO public WITH CHECK (true);

-- church_news
DROP POLICY IF EXISTS "Admins can insert church_news" ON public.church_news;
DROP POLICY IF EXISTS "Admins can update church_news" ON public.church_news;
DROP POLICY IF EXISTS "Admins can delete church_news" ON public.church_news;
CREATE POLICY "Authenticated users can insert church_news" ON public.church_news FOR INSERT TO public WITH CHECK (true);
CREATE POLICY "Authenticated users can update church_news" ON public.church_news FOR UPDATE TO public USING (true);
CREATE POLICY "Authenticated users can delete church_news" ON public.church_news FOR DELETE TO public USING (true);

-- users
CREATE POLICY "Anyone can create users" ON public.users FOR INSERT TO public WITH CHECK (true);
CREATE POLICY "Anyone can update users" ON public.users FOR UPDATE TO public USING (true);

-- 테이블 권한 (Supabase 기본값으로)
GRANT TRUNCATE, REFERENCES, TRIGGER ON
  public.orders, public.order_items, public.users, public.church_news, public.menus,
  public.notifications, public.coupons, public.push_subscriptions, public.device_tokens
  TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON
  public.orders, public.order_items, public.users, public.church_news, public.menus,
  public.notifications, public.coupons, public.push_subscriptions, public.device_tokens
  TO anon;

COMMIT;
