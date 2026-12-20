import type { FormEvent } from 'react';
import { supabase } from './supabase';

const AUTH_STORAGE_KEY = 'theway-cafe-auth-token';
// Same key as DEVICE_TOKEN_STORAGE_KEY in app/hooks/useNativePush.ts (not imported to keep this module light).
const DEVICE_TOKEN_STORAGE_KEY = 'theway-device-token';

/** Stops native push to this device for the signed-in user. Best effort, never blocks logout for long. */
async function unregisterDeviceToken() {
  let deviceToken: string | null = null;
  try { deviceToken = window.localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY); } catch { /* storage unavailable */ }
  if (!deviceToken) return;
  const accessToken = await getAccessToken();
  if (!accessToken) return;
  try {
    await Promise.race([
      fetch('/api/device-token', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: deviceToken }),
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch { /* offline: the server prunes the token when FCM rejects it */ }
  try { window.localStorage.removeItem(DEVICE_TOKEN_STORAGE_KEY); } catch { /* storage unavailable */ }
}

/** Stops web push to this browser for the signed-in user (the browser's own subscription stays for the next login). */
async function unregisterWebPush() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return;
    const accessToken = await getAccessToken();
    if (!accessToken) return;
    await fetch('/api/push-subscribe', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
  } catch { /* offline: the next person to sign in on this browser takes the subscription over */ }
}

export async function signOutAndClearSession() {
  // 로그아웃한 사람에게 이 기기로 알림이 계속 가지 않도록, 세션을 지우기 전에 앱 토큰과 브라우저 구독을 해제한다.
  if (typeof window !== 'undefined') {
    await Promise.all([
      unregisterDeviceToken(),
      Promise.race([unregisterWebPush(), new Promise<void>((resolve) => setTimeout(resolve, 1500))]),
    ]);
  }

  // 스토리지를 먼저 지워서 redirect 후 getSession()이 null을 반환하도록 보장
  if (typeof window !== 'undefined') {
    try { window.localStorage.removeItem(AUTH_STORAGE_KEY); } catch {}
    try {
      Object.keys(window.sessionStorage).forEach((key) => {
        if (key.startsWith('user_role_')) window.sessionStorage.removeItem(key);
      });
    } catch {}
  }

  // signOut은 2초 안에 안 끝나면 건너뜀 (네트워크 지연 대비)
  try {
    await Promise.race([
      supabase.auth.signOut({ scope: 'local' }),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]);
  } catch {}
}

/** 현재 로그인 세션의 access token (없으면 null). 서버 API 호출 시 Authorization 헤더에 싣는다. */
export async function getAccessToken(): Promise<string | null> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token || null;
  } catch {
    return null;
  }
}

/**
 * fetcher.Form 의 onSubmit 에 연결한다.
 * 폼 전송에는 Authorization 헤더를 붙일 수 없어서, 전송 직전에 access token 을 폼 필드로 추가한다.
 * 서버 action 은 requireRole(request, roles, formData.get('accessToken')) 로 검증한다.
 */
export function submitWithAccessToken(fetcher: {
  submit: (target: FormData, options: { method: 'post'; action?: string; encType?: 'multipart/form-data' | 'application/x-www-form-urlencoded' }) => void;
}) {
  return async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const token = await getAccessToken();
    if (token) formData.set('accessToken', token);
    fetcher.submit(formData, {
      method: 'post',
      action: form.getAttribute('action') || undefined,
      encType: form.enctype === 'multipart/form-data' ? 'multipart/form-data' : 'application/x-www-form-urlencoded',
    });
  };
}
