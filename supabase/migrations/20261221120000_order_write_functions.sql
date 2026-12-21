-- ============================================================
-- 주문 생성·수정을 DB 함수 하나(한 트랜잭션)로 묶는다.
--
-- 전:
--   * 생성: orders insert → order_items insert → (알림) → 쿠폰 소진 이 각각 따로 실행됐다.
--     품목 저장이 실패하면 품목 없는 주문이 남고, 쿠폰 소진이 늦게 실패하면(동시에 같은 쿠폰 사용)
--     할인된 주문은 남은 채 쿠폰만 "이미 사용됨" 으로 끝났다.
--   * 수정: 품목 delete → insert → orders update 가 따로 실행돼, 중간에 실패하면 품목이 비거나
--     합계가 품목과 어긋날 수 있었다. 쿠폰 할인도 다시 적용하지 않아 total_amount 가 할인 전 합계가 됐다.
--   * 판매 중지(menus.is_available = false) 메뉴도 금액 계산을 통과했다.
--
-- 후:
--   * public.create_order_with_items(...)  주문+품목+쿠폰 소진을 한 번에. 하나라도 실패하면 전부 되돌린다.
--   * public.update_order_items(...)       주문 행을 잠그고(pending 확인) 품목 교체 + 합계·할인 다시 계산.
--   * 금액은 여기서 메뉴 가격으로 다시 계산한다(서버 orderPricing.server.ts 와 같은 공식).
--       품목 = 메뉴 가격 × 수량, 할인 = min(소계, round(소계 × 쿠폰% / 100)), 합계 = 소계 − 할인
--   * 판매 중지 메뉴: 새 주문에는 넣을 수 없다. 수정에서는 원래 주문에 있던 수량까지만 남길 수 있다
--     (새로 추가하거나 수량을 늘리면 거부).
--   * 주문번호는 기존 트리거(set_order_number)가 orders insert 때 그대로 붙인다.
--   * 알림·푸시는 이 함수가 커밋된 뒤 서버 코드가 보낸다(저장 실패 시 알림 없음).
--
-- 권한: service_role 만 실행할 수 있다. anon·authenticated·PUBLIC 은 EXECUTE 불가.
--   SECURITY INVOKER 로 둔다: 실행 권한이 잘못 열려도 일반 사용자는 RLS·테이블 권한
--   (20261214150000 에서 INSERT/DELETE 회수)에 막혀 아무것도 쓰지 못한다.
--
-- 순서: 이 마이그레이션(함수 추가만, 기존 동작 변화 없음)을 먼저 적용하고, 그 뒤 함수를 부르는 코드를 배포한다.
-- 되돌리기: supabase/sql/rollback_20261221120000_order_write_functions.sql (코드를 먼저 되돌린 뒤에)
-- ============================================================

BEGIN;

-- 화면이 보낸 품목 [{menu_id, quantity, notes}] 을 메뉴 가격으로 계산한다. 가격 필드는 쓰지 않는다.
CREATE OR REPLACE FUNCTION public.order_price_items(p_items jsonb)
RETURNS TABLE (
  ord bigint,
  menu_id uuid,
  quantity integer,
  unit_price numeric,
  total_price numeric,
  notes text,
  is_available boolean
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  r record;
  v_menu_id uuid;
  v_qty integer;
  v_menu record;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'order_items_invalid';
  END IF;

  FOR r IN SELECT e, t.ord AS n FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(e, ord) LOOP
    BEGIN
      v_menu_id := NULLIF(btrim(r.e->>'menu_id'), '')::uuid;
      v_qty := COALESCE(NULLIF(r.e->>'quantity', '')::integer, 1);
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'order_items_invalid';
    END;

    IF v_menu_id IS NULL OR v_qty < 1 OR v_qty > 99 THEN
      RAISE EXCEPTION 'order_items_invalid';
    END IF;

    SELECT m.id, m.price, m.is_available INTO v_menu FROM public.menus m WHERE m.id = v_menu_id;
    IF NOT FOUND OR v_menu.price IS NULL OR v_menu.price < 0 THEN
      RAISE EXCEPTION 'menu_not_found';
    END IF;

    ord := r.n;
    menu_id := v_menu_id;
    quantity := v_qty;
    unit_price := v_menu.price;
    total_price := v_menu.price * v_qty;
    notes := NULLIF(left(btrim(COALESCE(r.e->>'notes', '')), 200), '');
    is_available := COALESCE(v_menu.is_available, false);
    RETURN NEXT;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_order_with_items(
  p_user_id uuid,
  p_customer_name text,
  p_church_group text,
  p_payment_method text,
  p_notes text,
  p_coupon_id uuid,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_subtotal numeric;
  v_discount numeric := 0;
  v_coupon public.coupons%ROWTYPE;
  v_order public.orders%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR btrim(COALESCE(p_customer_name, '')) = '' THEN
    RAISE EXCEPTION 'order_owner_invalid';
  END IF;

  IF EXISTS (SELECT 1 FROM public.order_price_items(p_items) WHERE NOT is_available) THEN
    RAISE EXCEPTION 'menu_unavailable';
  END IF;

  SELECT SUM(total_price) INTO v_subtotal FROM public.order_price_items(p_items);

  IF p_coupon_id IS NOT NULL THEN
    -- 같은 쿠폰을 동시에 쓰는 두 주문 중 하나만 통과하도록 행을 잠근다.
    SELECT * INTO v_coupon FROM public.coupons WHERE id = p_coupon_id FOR UPDATE;
    IF NOT FOUND OR NOT v_coupon.is_active OR NOT (
      (v_coupon.target_type = 'user' AND v_coupon.target_user_id = p_user_id)
      OR (v_coupon.target_type = 'group' AND v_coupon.target_church_group = p_church_group)
    ) THEN
      RAISE EXCEPTION 'coupon_unavailable';
    END IF;
    v_discount := LEAST(v_subtotal, round(v_subtotal * v_coupon.discount_percent / 100.0));
  END IF;

  INSERT INTO public.orders (
    user_id, customer_name, church_group, total_amount, payment_method, notes,
    coupon_id, discount_amount, status, payment_status
  ) VALUES (
    p_user_id, btrim(p_customer_name), NULLIF(btrim(COALESCE(p_church_group, '')), ''),
    v_subtotal - v_discount, p_payment_method, NULLIF(btrim(COALESCE(p_notes, '')), ''),
    p_coupon_id, v_discount, 'pending', 'pending'
  )
  RETURNING * INTO v_order;

  INSERT INTO public.order_items (order_id, menu_id, quantity, unit_price, total_price, notes)
  SELECT v_order.id, i.menu_id, i.quantity, i.unit_price, i.total_price, i.notes
  FROM public.order_price_items(p_items) i
  ORDER BY i.ord;

  IF p_coupon_id IS NOT NULL THEN
    UPDATE public.coupons
       SET is_active = false, used_at = now(), used_by_user_id = p_user_id, used_by_order_id = v_order.id
     WHERE id = p_coupon_id;
  END IF;

  RETURN to_jsonb(v_order) || jsonb_build_object('subtotal', v_subtotal);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_order_items(
  p_order_id uuid,
  p_notes text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_subtotal numeric;
  v_discount numeric := 0;
  v_percent integer;
BEGIN
  -- 관리자가 같은 순간 상태를 바꾸는 것과 겹치지 않게 주문 행을 잠근다.
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found';
  END IF;
  IF v_order.status <> 'pending' THEN
    RAISE EXCEPTION 'order_not_editable';
  END IF;

  -- 판매 중지 메뉴는 원래 주문에 있던 수량까지만 남길 수 있다.
  IF EXISTS (
    SELECT 1
    FROM (
      SELECT i.menu_id, SUM(i.quantity) AS qty
      FROM public.order_price_items(p_items) i
      WHERE NOT i.is_available
      GROUP BY i.menu_id
    ) n
    WHERE n.qty > COALESCE((
      SELECT SUM(oi.quantity) FROM public.order_items oi
      WHERE oi.order_id = p_order_id AND oi.menu_id = n.menu_id
    ), 0)
  ) THEN
    RAISE EXCEPTION 'menu_unavailable';
  END IF;

  SELECT SUM(total_price) INTO v_subtotal FROM public.order_price_items(p_items);

  -- 이 주문에 쓴 쿠폰 할인을 같은 공식으로 다시 적용한다(쿠폰은 이미 소진된 상태, 다시 소진하지 않음).
  IF v_order.coupon_id IS NOT NULL THEN
    SELECT discount_percent INTO v_percent FROM public.coupons WHERE id = v_order.coupon_id;
  END IF;
  IF v_percent IS NOT NULL THEN
    v_discount := LEAST(v_subtotal, round(v_subtotal * v_percent / 100.0));
  ELSIF COALESCE(v_order.discount_amount, 0) > 0 THEN
    -- 쿠폰 행이 지워진 경우: 원래 할인 금액을 넘지 않게 유지
    v_discount := LEAST(v_subtotal, v_order.discount_amount);
  END IF;

  DELETE FROM public.order_items WHERE order_id = p_order_id;

  INSERT INTO public.order_items (order_id, menu_id, quantity, unit_price, total_price, notes)
  SELECT p_order_id, i.menu_id, i.quantity, i.unit_price, i.total_price, i.notes
  FROM public.order_price_items(p_items) i
  ORDER BY i.ord;

  UPDATE public.orders
     SET total_amount = v_subtotal - v_discount,
         discount_amount = v_discount,
         notes = NULLIF(btrim(COALESCE(p_notes, '')), ''),
         updated_at = now()
   WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN to_jsonb(v_order) || jsonb_build_object('subtotal', v_subtotal);
END;
$$;

REVOKE ALL ON FUNCTION public.order_price_items(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_order_with_items(uuid, text, text, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_order_items(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.order_price_items(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_order_with_items(uuid, text, text, text, text, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_order_items(uuid, text, jsonb) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
