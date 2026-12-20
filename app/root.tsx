import type { LinksFunction, MetaFunction, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
} from "@remix-run/react";
import { useState, useEffect } from "react";
import tailwindHref from "./tailwind.css?url";
import BottomNavigation from "./components/BottomNavigation";
import AiOrderChat from "./components/AiOrderChat";
import { NotificationProvider } from "./contexts/NotificationContext";
import { GlobalToast } from "./components/GlobalToast";
import { supabase } from "./lib/supabase";
import ChurchGroupModal from "./components/ChurchGroupModal";
import { usePushSubscription } from "./hooks/usePushSubscription";
import { useNativePush } from "./hooks/useNativePush";
import { NativeBridge } from "./components/NativeBridge";
import { applyTheme, getThemeChoice, themeInitScript } from "./lib/theme";
import { BootSplash } from "./components/BootSplash";
import { bootSplashScript, markAuthReady } from "./lib/bootSplash";

type UserProfile = {
  name: string;
  church_group: string;
};

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: tailwindHref },
  // Paperlogy 는 public/fonts 에서 직접 제공한다. 본문(Regular)과 제목(Bold)만 먼저 받아 둔다.
  { rel: "preload", href: "/fonts/Paperlogy-4Regular.woff2", as: "font", type: "font/woff2", crossOrigin: "anonymous" },
  { rel: "preload", href: "/fonts/Paperlogy-7Bold.woff2", as: "font", type: "font/woff2", crossOrigin: "anonymous" },
  // 시작 로딩 화면의 작은 안내 문구(app/components/BootSplash.tsx)
  { rel: "preload", href: "/fonts/Paperlogy-5Medium.woff2", as: "font", type: "font/woff2", crossOrigin: "anonymous" },
];

export const meta: MetaFunction = () => {
  return [
    { title: "길을여는교회 이음카페" },
    { name: "description", content: "길을여는교회 이음카페 주문 및 관리 시스템" },
  ];
};

export async function loader({ request }: LoaderFunctionArgs) {
  return json({
    ENV: {
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
      VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
    },
  });
}

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [showChurchGroupModal, setShowChurchGroupModal] = useState(false);
  const [isClient, setIsClient] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  // userRole 은 프로필 조회 전까지 낙관적으로 'customer' 라서, 실제 역할이 확인됐는지를 따로 알려준다.
  // (관리자 화면이 새로고침 직후 관리자를 튕겨내지 않도록 admin.tsx 가 이 값을 기다린다)
  const [roleResolved, setRoleResolved] = useState(false);

  // 세션 확인이 끝나면 시작 로딩 화면이 물러날 수 있다(첫 화면 준비와 함께).
  useEffect(() => {
    if (authChecked) markAuthReady();
  }, [authChecked]);

  usePushSubscription(user?.id);
  useNativePush(user?.id);

  // Safari 호환성을 위해 항상 useLoaderData 호출
  const loaderData = useLoaderData<typeof loader>();

  // 환경 변수 처리 - 서버/클라이언트 분리
  let ENV: any = {};

  if (typeof window === 'undefined') {
    // 서버에서는 loader 데이터 사용
    ENV = loaderData?.ENV || {};
  } else if (isClient) {
    // 클라이언트에서 하이드레이션 완료 후 window.__ENV 사용
    ENV = (window as any).__ENV || {};
  }

  // '기기 설정'을 따르는 동안에는 기기의 라이트/다크 전환을 바로 반영한다.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncWithDevice = () => {
      if (getThemeChoice() === "system") applyTheme("system");
    };
    media.addEventListener("change", syncWithDevice);
    return () => media.removeEventListener("change", syncWithDevice);
  }, []);

  useEffect(() => {
    setIsClient(true);

    const normalizeProfile = (data: any): UserProfile => ({
      name: typeof data?.name === 'string' ? data.name : '',
      church_group: typeof data?.church_group === 'string' ? data.church_group : '',
    });

    const isProfileComplete = (profile: UserProfile | null) =>
      Boolean(profile?.name.trim() && profile?.church_group.trim());

    const loadUserProfile = async (authUser: any) => {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      let data: any = null;
      let error: any = null;

      if (token) {
        try {
          const res = await fetch('/api/profile-load', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          });
          const result = await res.json().catch(() => ({}));
          if (res.ok) {
            data = result.user;
          } else {
            error = result.error || 'profile-load failed';
          }
        } catch (err) {
          error = err;
        }
      }

      if (error) {
        console.error('🔐 Root - 프로필 조회 실패:', error);
        const fallbackProfile = {
          name: authUser.user_metadata?.name || authUser.email?.split('@')[0] || '',
          church_group: '',
        };
        setUserProfile(fallbackProfile);
        setShowChurchGroupModal(!isProfileComplete(fallbackProfile));
        setRoleResolved(true);
        return;
      }

      const role = typeof data?.role === 'string' ? data.role : 'customer';
      setUserRole(role);
      setRoleResolved(true);
      try { sessionStorage.setItem(`user_role_${authUser.id}`, role); } catch {}

      const profile = normalizeProfile(data || {
        name: authUser.user_metadata?.name || authUser.email?.split('@')[0] || '',
        church_group: authUser.user_metadata?.church_group || '',
      });
      setUserProfile(profile);
      setShowChurchGroupModal(!isProfileComplete(profile));
    };

    const getInitialUser = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const initialUser = session?.user || null;
        setUser(initialUser);

        if (initialUser) {
          // 캐시된 역할 즉시 적용 (없으면 낙관적으로 'customer')
          let cachedRole: string | null = null;
          try { cachedRole = sessionStorage.getItem(`user_role_${initialUser.id}`); } catch {}
          setUserRole(cachedRole || 'customer');
          if (cachedRole) setRoleResolved(true);

          // 세션 확인 즉시 authChecked=true → 최근주문 바로 로딩 가능
          setAuthChecked(true);

          // 역할 캐시가 있어도 프로필은 반드시 조회해야 주문 자동 입력과 초기 팝업이 동작함
          loadUserProfile(initialUser);
        } else {
          setUserRole(null);
          setUserProfile(null);
          setShowChurchGroupModal(false);
          setRoleResolved(true);
          setAuthChecked(true);
        }
      } catch {
        setUser(null);
        setUserRole(null);
        setUserProfile(null);
        setShowChurchGroupModal(false);
        setRoleResolved(true);
        setAuthChecked(true);
      }
    };

    getInitialUser();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {

        if (event === 'SIGNED_OUT') {
          // SIGNED_OUT은 무시: Supabase v2는 탭전환·네트워크 오류 시 가짜 SIGNED_OUT을 발생시킴
          // 명시적 로그아웃은 signOutAndClearSession() + window.location.replace('/') 로 처리
          return;
        }

        // 세션 없는 이벤트는 무시 (탭 이동 등 INITIAL_SESSION 이벤트에서 세션 없을 수 있음)
        if (!session?.user) {
          return;
        }

        // 로그인/세션 갱신/초기 세션 처리
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') {
          setUser(session.user);
          setAuthChecked(true);

          // 캐시 확인 → 있으면 역할만 즉시 적용하고, 프로필은 계속 조회
          let cachedRole: string | null = null;
          try {
            cachedRole = sessionStorage.getItem(`user_role_${session.user.id}`);
          } catch (e) {}

          if (cachedRole) {
            setUserRole(cachedRole);
            setRoleResolved(true);
          }

          // 캐시 미스: 낙관적으로 'customer' 즉시 설정 후 DB에서 실제 역할 + 프로필 확인
          if (!cachedRole) {
            setUserRole('customer');
          }

          loadUserProfile(session.user);
        }
      }
    );

    return () => {
      subscription.unsubscribe();
    };
  }, []);


  return (
    <html lang="ko" className="h-full bg-surface-soft" suppressHydrationWarning>
      <head suppressHydrationWarning>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#f8f8f8" suppressHydrationWarning />
        {/* 저장된 테마를 첫 페인트 전에 적용 (깜빡임 방지) */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {/* 로그인·약관 화면은 시작 로딩 화면 없이 바로 보인다 */}
        <script dangerouslySetInnerHTML={{ __html: bootSplashScript }} />
        <Meta />
        <Links />
        {/* 환경 변수를 가장 먼저 설정 (다른 스크립트보다 앞서 실행) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `window.__ENV = ${JSON.stringify(loaderData?.ENV || {})};`,
          }}
        />
      </head>
      <body className="h-full min-h-screen bg-surface-soft text-body" suppressHydrationWarning>
        <BootSplash />
        <NotificationProvider userId={user?.id} userRole={userRole}>
          <div className="app-container">
            <div className="main-content pb-24">
              <Outlet context={{ user, userRole, userProfile, authChecked, roleResolved }} />
            </div>
            <div id="modal-root" />
            {isClient && <BottomNavigation user={user} />}
            {/* 모든 탭 우측 하단의 AI 주문 버튼. 세션 확인 전에는 로그인 안내가 잘못 뜨지 않게 기다린다. */}
            {isClient && authChecked && <AiOrderChat user={user} />}
          </div>
          {isClient && <GlobalToast />}
          {isClient && <NativeBridge />}
          {isClient && showChurchGroupModal && user && (
            <ChurchGroupModal
              userId={user.id}
              email={user.email || ''}
              initialName={userProfile?.name || user.user_metadata?.name || user.email?.split('@')[0] || ''}
              initialChurchGroup={userProfile?.church_group || ''}
              onSaved={(profile) => {
                setUserProfile(profile);
                setShowChurchGroupModal(false);
              }}
            />
          )}
        </NotificationProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}


export function HydrateFallback() {
  return <p>Loading...</p>;
}
