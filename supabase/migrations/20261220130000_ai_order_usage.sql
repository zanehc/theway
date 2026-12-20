-- AI 주문: 한 사람이 하루에 쓴 대화 횟수 (app/lib/aiOrder.server.ts 의 DAILY_CHAT_LIMIT).
-- 서버 인스턴스가 여러 개라 메모리로는 셀 수 없어 DB 에 둔다. day 는 한국 날짜.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ai_order_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day date NOT NULL,
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);

-- 정책 없음: anon/authenticated 는 접근 불가, service role 만 사용한다.
ALTER TABLE public.ai_order_usage ENABLE ROW LEVEL SECURITY;

-- 한도 확인과 증가를 한 문장으로 처리한다(동시에 여러 번 보내도 한도를 넘지 못한다).
-- 쓴 뒤의 횟수를 돌려주고, 이미 한도에 닿아 있으면 NULL 을 돌려준다.
CREATE OR REPLACE FUNCTION public.use_ai_order_chat(p_user_id uuid, p_day date, p_limit integer)
RETURNS integer
LANGUAGE sql
SET search_path = public
AS $$
  INSERT INTO public.ai_order_usage AS usage (user_id, day, count)
  SELECT p_user_id, p_day, 1
  WHERE p_limit >= 1
  ON CONFLICT (user_id, day) DO UPDATE
    SET count = usage.count + 1, updated_at = now()
    WHERE usage.count < p_limit
  RETURNING usage.count;
$$;

REVOKE ALL ON FUNCTION public.use_ai_order_chat(uuid, date, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.use_ai_order_chat(uuid, date, integer) TO service_role;

COMMIT;
