import { useState, useEffect } from "react";
import { supabase } from "~/lib/supabase";
import { startOAuthLogin } from "~/lib/oauth";
import { AppleSignInButton } from "~/components/AppleSignInButton";
import { Link, useNavigate, useOutletContext } from "@remix-run/react";
import { SignupForm } from "~/components/SignupForm";
import { signOutAndClearSession } from "~/lib/authClient";
import { ThemeToggle } from "~/components/ThemeToggle";
import TheWayAiChat from "~/components/TheWayAiChat";

function LegalLinks() {
  return (
    <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-mute">
      <Link to="/terms" className="underline">이용약관</Link>
      <Link to="/privacy" className="underline">개인정보처리방침</Link>
      <Link to="/account-deletion" className="underline">계정 삭제 안내</Link>
    </nav>
  );
}

export default function OtherPage() {
  // root.tsx에서 관리하는 인증 상태를 사용
  const outletContext = useOutletContext<{ user: any; userRole: string | null; userProfile?: { name: string; church_group: string } | null }>();
  const contextUser = outletContext?.user || null;
  const contextProfile = outletContext?.userProfile || null;

  const [user, setUser] = useState<any>(contextUser);
  const [userData, setUserData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSignup, setShowSignup] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotPasswordEmail, setForgotPasswordEmail] = useState("");
  const [forgotPasswordLoading, setForgotPasswordLoading] = useState(false);
  const [forgotPasswordError, setForgotPasswordError] = useState<string | null>(null);
  const [forgotPasswordSuccess, setForgotPasswordSuccess] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [showAnnouncementForm, setShowAnnouncementForm] = useState(false);
  const [showAiChat, setShowAiChat] = useState(false);
  const [announcementMessage, setAnnouncementMessage] = useState("");
  const [announcementSending, setAnnouncementSending] = useState(false);
  const [announcementResult, setAnnouncementResult] = useState<string | null>(null);
  const [announcementError, setAnnouncementError] = useState<string | null>(null);
  const navigate = useNavigate();
  const displayName = userData?.name?.trim()
    || contextProfile?.name?.trim()
    || user?.user_metadata?.name
    || user?.email?.split('@')[0]
    || '';

  // 클라이언트 마운트 확인
  useEffect(() => {
    setMounted(true);
  }, []);

  // context에서 user가 변경되면 로컬 상태도 업데이트
  useEffect(() => {
    console.log('📱 기타탭 - Context 동기화:', contextUser?.email || 'null');
    setUser(contextUser);
  }, [contextUser]);

  // 마운트 시 세션 재확인 (탭 이동 후 세션 유실 방지)
  useEffect(() => {
    if (!mounted) return;

    const checkSession = async () => {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        console.log('📱 기타탭 - 세션 확인:', session?.user?.email || 'null', error?.message || '');

        if (session?.user && !user) {
          console.log('📱 기타탭 - 세션에서 사용자 복구:', session.user.email);
          setUser(session.user);
        }
      } catch (err) {
        console.error('📱 기타탭 - 세션 확인 실패:', err);
      }
    };

    checkSession();
  }, [mounted]);

  // 사용자 정보 및 역할 로드
  useEffect(() => {
    const loadUserData = async () => {
      if (user) {
        try {
          const { data: userData, error: userError } = await supabase
            .from('users')
            .select('role, name, email')
            .eq('id', user.id)
            .single();

          if (!userError && userData) {
            setUserData(userData);
          }
        } catch (err) {
          console.error('사용자 데이터 로드 실패:', err);
        }
      } else {
        setUserData(null);
      }
    };
    loadUserData();
  }, [user]);

  // 로그인/로그아웃 이벤트 리스닝 (로컬 로그인 시 즉시 반영을 위해)
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log('📱 기타탭 - 인증 상태 변경:', event, session?.user?.email || 'null');
      if (event === 'SIGNED_IN' && session?.user) {
        setUser(session.user);
      } else if (event === 'SIGNED_OUT') {
        setUser(null);
        setUserData(null);
      } else if (event === 'TOKEN_REFRESHED' && session?.user) {
        console.log('📱 기타탭 - 토큰 갱신됨');
        setUser(session.user);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError(null);

      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        if (error.message.includes('Invalid login credentials')) {
          setError('아이디 또는 비밀번호를 확인해주세요.');
        } else {
          setError(error.message);
        }
      } else {
        // 로그인 성공 시 홈으로 이동
        navigate("/");
      }
    } catch (err) {
      setError("로그인 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  // 구글 로그인
  const handleGoogleLogin = async () => {
    setLoading(true);
    setError(null);

    try {
      const error = await startOAuthLogin('google', { onCancel: () => setLoading(false) });

      if (error) {
        setError(`구글 로그인 실패: ${error}`);
        setLoading(false);
      }
      // 성공 시 자동으로 리다이렉트
    } catch (err) {
      setError('구글 로그인 중 오류가 발생했습니다.');
      setLoading(false);
    }
  };

  // 카카오 로그인
  const handleKakaoLogin = async () => {
    setLoading(true);
    setError(null);

    try {
      const error = await startOAuthLogin('kakao', { onCancel: () => setLoading(false) });

      if (error) {
        setError(`카카오 로그인 실패: ${error}`);
        setLoading(false);
      }
      // 성공 시 자동으로 리다이렉트
    } catch (err) {
      setError('카카오 로그인 중 오류가 발생했습니다.');
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOutAndClearSession();
    } finally {
      window.location.replace("/");
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setForgotPasswordLoading(true);
      setForgotPasswordError(null);
      setForgotPasswordSuccess(false);

      const { error } = await supabase.auth.resetPasswordForEmail(forgotPasswordEmail, {
        redirectTo: `${window.location.origin}/auth/reset-password`,
      });

      if (error) {
        setForgotPasswordError(error.message);
      } else {
        setForgotPasswordSuccess(true);
        setForgotPasswordEmail("");
      }
    } catch (err) {
      setForgotPasswordError("비밀번호 재설정 이메일 전송 중 오류가 발생했습니다.");
    } finally {
      setForgotPasswordLoading(false);
    }
  };

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    const message = announcementMessage.trim();
    if (!message) {
      setAnnouncementError("공지 내용을 입력해주세요.");
      return;
    }

    try {
      setAnnouncementSending(true);
      setAnnouncementError(null);
      setAnnouncementResult(null);

      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        setAnnouncementError("로그인 세션이 만료되었습니다. 다시 로그인해주세요.");
        return;
      }

      const res = await fetch("/api/admin-announcements", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setAnnouncementError(data.error || "공지 알림 발송에 실패했습니다.");
        return;
      }

      setAnnouncementResult(`회원 ${data.recipientCount || 0}명에게 공지 알림을 보냈습니다.`);
      setAnnouncementMessage("");
      setShowAnnouncementForm(false);
    } catch (err) {
      setAnnouncementError("공지 알림 발송 중 오류가 발생했습니다.");
    } finally {
      setAnnouncementSending(false);
    }
  };

  if (user) {
    return (
      <div className="min-h-screen bg-canvas pb-20">
        <div className="max-w-md mx-auto px-4 py-8">
          <div className="bg-canvas rounded-2xl  p-6">
            <h1 className="text-2xl font-bold text-ink mb-6 text-center">기타</h1>

            <div className="space-y-4">
              <div className="text-center">
                <p className="text-mute mb-2">현재 로그인된 사용자</p>
                <p className="font-semibold text-ink">{displayName}</p>
                {user.email && <p className="mt-1 text-xs text-mute">{user.email}</p>}
              </div>

              <button
                onClick={() => navigate("/mypage")}
                className="w-full bg-primary text-white py-3 px-4 rounded-2xl font-bold hover:bg-primary-pressed transition-colors"
              >
                마이페이지
              </button>
              {userData?.role === 'admin' && (
                <>
                  <p className="pt-2 text-left text-xs font-bold text-mute">관리자 메뉴</p>
                  <button
                    onClick={() => setShowAiChat(true)}
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-primary bg-canvas px-4 text-sm font-black text-link transition-colors hover:bg-secondary-bg"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z" />
                    </svg>
                    더웨이AI
                  </button>
                  <button
                    onClick={() => navigate("/admin/activity")}
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-hairline bg-secondary-bg px-4 text-sm font-black text-ink transition-colors hover:bg-secondary-pressed"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                    이용 현황 · 사용자 조회
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => navigate("/admin/orders")} className="min-h-12 w-full rounded-2xl border border-hairline bg-secondary-bg px-4 text-sm font-bold text-ink transition-colors hover:bg-secondary-pressed">
                      주문 관리
                    </button>
                    <button onClick={() => navigate("/admin/menus")} className="min-h-12 w-full rounded-2xl border border-hairline bg-secondary-bg px-4 text-sm font-bold text-ink transition-colors hover:bg-secondary-pressed">
                      메뉴 수정
                    </button>
                    <button onClick={() => navigate("/admin/news")} className="min-h-12 w-full rounded-2xl border border-hairline bg-secondary-bg px-4 text-sm font-bold text-ink transition-colors hover:bg-secondary-pressed">
                      교회소식 관리
                    </button>
                    <button onClick={() => navigate("/admin/coupons")} className="min-h-12 w-full rounded-2xl border border-hairline bg-secondary-bg px-4 text-sm font-bold text-ink transition-colors hover:bg-secondary-pressed">
                      쿠폰 발급
                    </button>
                    <button onClick={() => navigate("/admin/reports")} className="min-h-12 w-full rounded-2xl border border-hairline bg-secondary-bg px-4 text-sm font-bold text-ink transition-colors hover:bg-secondary-pressed">
                      매출 보고
                    </button>
                    <button
                      onClick={() => {
                        setShowAnnouncementForm((value) => !value);
                        setAnnouncementError(null);
                        setAnnouncementResult(null);
                      }}
                      aria-expanded={showAnnouncementForm}
                      className="min-h-12 w-full rounded-2xl border border-hairline bg-secondary-bg px-4 text-sm font-bold text-ink transition-colors hover:bg-secondary-pressed"
                    >
                      공지알람 보내기
                    </button>
                  </div>
                  {showAnnouncementForm && (
                    <form onSubmit={handleSendAnnouncement} className="rounded-2xl border border-hairline bg-surface-soft p-4 text-left">
                      <label htmlFor="announcement-message" className="mb-2 block text-sm font-bold text-ink">
                        공지 내용
                      </label>
                      <textarea
                        id="announcement-message"
                        value={announcementMessage}
                        onChange={(event) => setAnnouncementMessage(event.target.value)}
                        maxLength={500}
                        rows={4}
                        className="w-full resize-none rounded-2xl border border-hairline bg-field px-4 py-3 text-base font-medium text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer sm:text-sm"
                        placeholder="회원들에게 보낼 공지 내용을 입력하세요"
                      />
                      <div className="mt-2 flex items-center justify-between gap-3">
                        <span className="text-xs font-bold text-mute">{announcementMessage.trim().length}/500</span>
                        <button
                          type="submit"
                          disabled={announcementSending || !announcementMessage.trim()}
                          className="min-h-11 rounded-2xl bg-primary px-5 text-sm font-black text-white hover:bg-primary-pressed disabled:cursor-not-allowed disabled:bg-surface-card disabled:text-ash"
                        >
                          {announcementSending ? "발송 중..." : "발송"}
                        </button>
                      </div>
                    </form>
                  )}
                  {announcementError && (
                    <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
                      {announcementError}
                    </div>
                  )}
                  {announcementResult && (
                    <div className="rounded-2xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-bold text-green-700">
                      {announcementResult}
                    </div>
                  )}
                </>
              )}
              <ThemeToggle />
              <button
                onClick={handleLogout}
                className="w-full bg-secondary-bg text-body py-3 px-4 rounded-2xl font-bold hover:bg-secondary-pressed transition-colors"
              >
                로그아웃
              </button>
              <LegalLinks />
            </div>
          </div>
        </div>
        {userData?.role === 'admin' && (
          <TheWayAiChat isOpen={showAiChat} onClose={() => setShowAiChat(false)} />
        )}
      </div>
    );
  }

  if (showSignup) {
    return (
      <div className="min-h-screen bg-canvas pb-20">
        <div className="max-w-md mx-auto px-4 py-8">
          <div className="bg-canvas rounded-2xl  p-6">
            <h1 className="text-2xl font-bold text-ink mb-6 text-center">회원가입</h1>
            <SignupForm onSwitchToLogin={() => setShowSignup(false)} />
          </div>
        </div>
      </div>
    );
  }

  if (showForgotPassword) {
    return (
      <div className="min-h-screen bg-canvas pb-20">
        <div className="max-w-md mx-auto px-4 py-8">
          <div className="bg-canvas rounded-2xl  p-6">
            <h1 className="text-2xl font-bold text-ink mb-6 text-center">비밀번호 찾기</h1>

            {forgotPasswordSuccess ? (
              <div className="text-center">
                <div className="text-green-600 mb-4">
                  <svg className="w-16 h-16 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <p className="text-lg font-semibold">이메일이 전송되었습니다!</p>
                </div>
                <p className="text-mute mb-4">
                  입력하신 이메일 주소로 비밀번호 재설정 링크를 보냈습니다.
                  이메일을 확인하여 비밀번호를 재설정해주세요.
                </p>
                <button
                  onClick={() => {
                    setShowForgotPassword(false);
                    setForgotPasswordSuccess(false);
                  }}
                  className="w-full bg-primary text-white py-3 px-4 rounded-2xl font-bold hover:bg-primary-pressed transition-colors"
                >
                  로그인으로 돌아가기
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div>
                  <label htmlFor="forgotPasswordEmail" className="block text-sm font-medium text-body mb-2">
                    이메일 주소
                  </label>
                  <input
                    type="email"
                    id="forgotPasswordEmail"
                    value={forgotPasswordEmail}
                    onChange={(e) => setForgotPasswordEmail(e.target.value)}
                    required
                    className="w-full px-3 py-2 border border-hairline rounded-2xl focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent"
                    placeholder="가입한 이메일 주소를 입력하세요"
                  />
                </div>

                {forgotPasswordError && (
                  <div className="text-red-600 text-sm">{forgotPasswordError}</div>
                )}

                <button
                  type="submit"
                  disabled={forgotPasswordLoading}
                  className="w-full bg-primary text-white py-3 px-4 rounded-2xl font-bold hover:bg-primary-pressed transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {forgotPasswordLoading ? "전송 중..." : "비밀번호 재설정 이메일 보내기"}
                </button>

                <button
                  type="button"
                  onClick={() => setShowForgotPassword(false)}
                  className="w-full text-mute hover:text-body text-sm font-medium"
                >
                  ← 로그인으로 돌아가기
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas pb-20">
      <div className="max-w-md mx-auto px-4 py-8">
        <div className="bg-canvas rounded-2xl  p-6">
          <h1 className="text-2xl font-bold text-ink mb-6 text-center">로그인</h1>

          {error && (
            <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-2xl mb-4 text-sm">
              {error}
            </div>
          )}

          {/* 소셜 로그인 버튼 */}
          <div className="space-y-3 mb-6">
            {/* 구글 로그인 버튼 */}
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="w-full flex items-center justify-center gap-3 bg-canvas border-2 border-hairline text-body py-3 px-4 rounded-2xl font-medium hover:bg-canvas hover:border-ash transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <svg className="w-6 h-6" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              <span>{loading ? '연결 중...' : '구글로 로그인'}</span>
            </button>

            {/* 카카오 로그인 버튼 */}
            <button
              type="button"
              onClick={handleKakaoLogin}
              disabled={loading}
              className="w-full flex items-center justify-center gap-3 bg-[#FEE500] border-2 border-[#FEE500] text-[#000000] py-3 px-4 rounded-2xl font-medium hover:bg-[#FDD835] hover:border-[#FDD835] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 3c-4.97 0-9 2.69-9 6 0 2.34 1.95 4.38 4.78 5.51l-.88 4.49 4.51-2.84c.61.08 1.24.13 1.89.13 4.97 0 9-2.69 9-6s-4.03-6-9.3-6z"
                  fill="#000000"
                />
              </svg>
              <span className="font-semibold">{loading ? '연결 중...' : '카카오로 로그인'}</span>
            </button>

            <AppleSignInButton disabled={loading} onError={setError} />
          </div>

          {/* 구분선 */}
          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-hairline"></div>
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="px-2 bg-canvas text-mute">또는</span>
            </div>
          </div>

          {/* 이메일/비밀번호 로그인 */}
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-body mb-2">
                이메일
              </label>
              <input
                type="email"
                id="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full px-3 py-2 border border-hairline rounded-2xl focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent"
                placeholder="이메일을 입력하세요"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-body mb-2">
                비밀번호
              </label>
              <input
                type="password"
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full px-3 py-2 border border-hairline rounded-2xl focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent"
                placeholder="비밀번호를 입력하세요"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-primary text-white py-3 px-4 rounded-2xl font-bold hover:bg-primary-pressed transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? "로그인 중..." : "로그인"}
            </button>
          </form>

          <div className="mt-6 space-y-3">
            <button
              onClick={() => setShowForgotPassword(true)}
              className="w-full text-mute hover:text-body text-sm font-medium"
            >
              비밀번호를 잊으셨나요?
            </button>

            <div className="text-center">
              <span className="text-mute text-sm">계정이 없으신가요? </span>
              <button
                onClick={() => setShowSignup(true)}
                className="text-mute hover:text-body text-sm font-medium"
              >
                회원가입
              </button>
            </div>

            <ThemeToggle />
            <LegalLinks />
          </div>
        </div>
      </div>
    </div>
  );
} 
