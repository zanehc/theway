import type { FormEvent } from 'react';
import { supabase } from './supabase';

const AUTH_STORAGE_KEY = 'theway-cafe-auth-token';

export async function signOutAndClearSession() {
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
