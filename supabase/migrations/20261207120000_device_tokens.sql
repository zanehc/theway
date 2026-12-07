-- ============================================================
-- Native app push tokens (FCM, both Android and iOS)
-- 앱(Capacitor)에서 받은 FCM 토큰. 웹 푸시는 push_subscriptions 를 그대로 쓴다.
-- 등록/해제는 /api/device-token, 발송은 app/lib/push.ts 가 service role 로 처리한다.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.device_tokens (
  token text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('ios', 'android')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS device_tokens_user_id_idx ON public.device_tokens (user_id);

-- 정책 없음: anon/authenticated 는 접근 불가, service role 만 사용한다.
ALTER TABLE public.device_tokens ENABLE ROW LEVEL SECURITY;

COMMIT;
