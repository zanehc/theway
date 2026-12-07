import { useState, useEffect } from "react";
import { supabase } from "~/lib/supabase";
import { useNavigate } from "@remix-run/react";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    // 재설정 메일 링크가 어떤 형식으로 오든 세션을 만든다.
    // 1) ?token_hash=...&type=recovery  메일 템플릿이 {{ .TokenHash }} 를 쓰는 경우. 어느 브라우저에서 열어도 된다
    //    (앱에서 요청하고 메일 앱이 외부 브라우저로 열어도 동작).
    // 2) ?code=...                       기본 PKCE 링크. 재설정을 요청한 바로 그 브라우저에서만 교환된다.
    // 3) #access_token=...&type=recovery 예전(implicit) 링크.
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    const tokenHash = params.get('token_hash');
    const code = params.get('code');
    const accessToken = params.get('access_token') || hashParams.get('access_token');
    const refreshToken = params.get('refresh_token') || hashParams.get('refresh_token');
    const type = params.get('type') || hashParams.get('type');
    const linkError = params.get('error_description') || hashParams.get('error_description');

    const establishSession = async () => {
      if (linkError) {
        setError('재설정 링크가 만료되었거나 이미 사용되었습니다. 다시 요청해주세요.');
        return;
      }
      if (tokenHash && type === 'recovery') {
        const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
        if (error) setError('재설정 링크가 만료되었거나 이미 사용되었습니다. 다시 요청해주세요.');
        return;
      }
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          console.error('Recovery code exchange failed:', error);
          setError('이 링크는 재설정을 요청한 브라우저(또는 앱)에서만 열 수 있습니다. 메일 링크를 길게 눌러 같은 브라우저에서 열거나, 다시 요청해주세요.');
        }
        return;
      }
      if (accessToken && type === 'recovery') {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken || '',
        });
        if (error) setError('세션 설정 중 오류가 발생했습니다: ' + error.message);
        return;
      }
      setError('유효하지 않은 비밀번호 재설정 링크입니다.');
    };

    establishSession();
  }, []);

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (password !== passwordConfirm) {
      setError('비밀번호가 일치하지 않습니다.');
      return;
    }

    if (password.length < 6) {
      setError('비밀번호는 최소 6자리 이상이어야 합니다.');
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const { error } = await supabase.auth.updateUser({
        password: password
      });

      if (error) {
        setError(error.message);
      } else {
        setSuccess(true);
        // 3초 후 홈으로 이동
        setTimeout(() => {
          navigate("/");
        }, 3000);
      }
    } catch (err) {
      setError('비밀번호 재설정 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-canvas rounded-2xl  p-6">
          <div className="text-center">
            <div className="text-green-600 mb-4">
              <svg className="w-16 h-16 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <p className="text-lg font-semibold">비밀번호가 성공적으로 변경되었습니다!</p>
            </div>
            <p className="text-mute mb-4">
              새로운 비밀번호로 로그인할 수 있습니다.
              잠시 후 홈 페이지로 이동합니다.
            </p>
            <button
              onClick={() => navigate("/")}
              className="w-full bg-primary text-white py-3 px-4 rounded-2xl font-bold hover:bg-primary-pressed transition-colors"
            >
              홈으로 이동
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-canvas rounded-2xl  p-6">
        <h1 className="text-2xl font-bold text-ink mb-6 text-center">새 비밀번호 설정</h1>
        
        {error && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-2xl mb-4 text-sm">
            {error}
          </div>
        )}
        
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div>
            <label htmlFor="password" className="block text-sm font-medium text-body mb-2">
              새 비밀번호
            </label>
            <input
              type="password"
              id="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              className="w-full px-3 py-2 border border-hairline rounded-2xl focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent"
              placeholder="새 비밀번호를 입력하세요 (최소 6자)"
            />
          </div>
          
          <div>
            <label htmlFor="passwordConfirm" className="block text-sm font-medium text-body mb-2">
              새 비밀번호 확인
            </label>
            <input
              type="password"
              id="passwordConfirm"
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              required
              minLength={6}
              className="w-full px-3 py-2 border border-hairline rounded-2xl focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent"
              placeholder="새 비밀번호를 다시 입력하세요"
            />
          </div>
          
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-primary text-white py-3 px-4 rounded-2xl font-bold hover:bg-primary-pressed transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? "비밀번호 변경 중..." : "비밀번호 변경"}
          </button>
        </form>
        
        <div className="mt-6 text-center">
          <button
            onClick={() => navigate("/other")}
            className="text-mute hover:text-body text-sm font-medium"
          >
            로그인 페이지로 돌아가기
          </button>
        </div>
      </div>
    </div>
  );
} 