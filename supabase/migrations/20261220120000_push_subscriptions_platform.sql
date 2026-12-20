-- 브라우저 푸시 구독이 폰 브라우저의 것인지 PC 브라우저의 것인지 기록한다.
-- 같은 폰에 앱이 설치되면 앱 푸시(device_tokens)와 브라우저 푸시가 함께 와서 알림이 두 번 뜬다.
-- 서버는 이 값으로 폰 브라우저 구독만 골라 정리한다(app/routes/api.device-token.tsx, api.push-subscribe.tsx).
-- 값: 'ios' | 'android' | 'desktop'. 이 컬럼이 생기기 전에 저장된 행은 NULL 이다.

BEGIN;

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS platform text
  CHECK (platform IS NULL OR platform IN ('ios', 'android', 'desktop'));

COMMIT;
