import { useState } from 'react';
import { supabase } from '~/lib/supabase';
import { startOAuthLogin } from '~/lib/oauth';
import { AppleSignInButton } from '~/components/AppleSignInButton';
import { SIGNUP_CONSENT } from '~/lib/legal';


interface SignupFormProps {
  onSwitchToLogin: () => void;
}

export function SignupForm({ onSwitchToLogin }: SignupFormProps) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [churchGroup, setChurchGroup] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [terms, setTerms] = useState({
    service: false,
    privacy: false,
    location: false,
    promo: false,
  });
  const [modal, setModal] = useState<{type: null | 'service' | 'privacy' | 'promo'}>({type: null});

  // 위치정보는 수집하지 않으므로 동의를 받지 않는다(terms_location 은 항상 false로 저장).
  const allRequiredAgreed = terms.service && terms.privacy;
  const handleAllRequired = (checked: boolean) => {
    setTerms(t => ({
      ...t,
      service: checked,
      privacy: checked,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    // 필수 약관 체크
    if (!terms.service || !terms.privacy) {
      setError('필수 약관에 모두 동의해야 회원가입이 가능합니다.');
      return;
    }

    if (!email.trim() || !name.trim() || !password.trim() || !passwordConfirm.trim() || !churchGroup.trim()) {
      setError('모든 필수 정보를 입력해주세요.');
      return;
    }
    if (password !== passwordConfirm) {
      setError('비밀번호가 일치하지 않습니다.');
      return;
    }

    // 이메일 형식 검사
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      setError('이메일 형식으로 작성해 주세요.');
      return;
    }
    // 비밀번호 길이 검사
    if (password.length < 6) {
      setError('비밀번호는 최소 6자리 이상이어야 합니다.');
      return;
    }

    setLoading(true);
    try {
      console.log('회원가입 시작:', email.trim());
      
      // 1. Supabase Auth에 사용자 생성 (이메일 확인 비활성화)
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            name: name.trim(),
            church_group: churchGroup.trim(),
            terms_service: terms.service,
            terms_privacy: terms.privacy,
            terms_location: terms.location,
            terms_promo: terms.promo,
            role: 'customer',
          },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      console.log('Auth signup 결과:', { data, error });

      if (error) {
        console.error('Auth signup 에러:', error);
        if (error.message.includes('User already registered') || error.message.includes('already registered')) {
          setError('아이디가 중복입니다.');
        } else {
          setError(`회원가입 실패: ${error.message}`);
        }
        return;
      }

      // 2. users 테이블에 사용자 정보 저장
      const userId = data.user?.id;
      if (userId) {
        // 이메일 인증 전에는 세션이 없다(로그인 전 요청은 DB 가 막는다).
        // 그때는 여기서 저장하지 않고, 인증 후 첫 로그인에서 프로필 저장(/api/profile-save)이
        // 가입 때 남긴 정보(user_metadata)로 행을 만든다.
        const { error: insertError } = !data.session ? { error: null } : await supabase.from('users').insert({
          id: userId,
          email: email.trim(),
          name: name.trim(),
          church_group: churchGroup.trim(),
          terms_service: terms.service,
          terms_privacy: terms.privacy,
          terms_location: terms.location,
          terms_promo: terms.promo,
          role: 'customer',
          created_at: new Date().toISOString(),
        });

        if (insertError) {
          console.error('users 테이블 저장 에러:', insertError);
          if (insertError.code === '23505' || (insertError.message && insertError.message.includes('duplicate key'))) {
            setError('이미 등록된 정보가 있습니다.');
          } else if (insertError.code === '23502' || (insertError.message && insertError.message.includes('null value'))) {
            setError('필수 정보를 모두 입력해 주세요.');
          } else if (insertError.code === '23503' || (insertError.message && insertError.message.includes('foreign key'))) {
            setError('시스템 오류가 발생했습니다. 관리자에게 문의해 주세요.');
          } else {
            setError('회원 정보 저장 중 오류가 발생했습니다: ' + (insertError.message || '알 수 없는 오류'));
          }
          return;
        }

        console.log('회원가입 완료:', { userId, email: email.trim() });
        
        // 3. 회원가입 완료 후 자동 로그인
        console.log('자동 로그인 시도:', email.trim());
        const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password: password,
        });

        if (signInError) {
          console.error('자동 로그인 에러:', signInError);
          setSuccess('회원가입이 완료되었습니다! 로그인 버튼을 클릭하여 로그인하세요.');
        } else {
          console.log('자동 로그인 성공:', signInData);
          setSuccess('회원가입이 완료되었습니다! 자동으로 로그인되었습니다.');
          
          // 성공 시 폼 초기화
          setEmail('');
          setName('');
          setPassword('');
          setPasswordConfirm('');
          setChurchGroup('');
          setTerms({
            service: false,
            privacy: false,
            location: false,
            promo: false,
          });

          // 2초 후 페이지 새로고침
          setTimeout(() => {
            window.location.reload();
          }, 2000);
        }
      } else {
        setError('사용자 ID를 생성할 수 없습니다.');
      }
    } catch (err) {
      console.error('회원가입 예외:', err);
      setError('회원가입 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignup = async () => {
    setLoading(true);
    setError('');

    try {
      const error = await startOAuthLogin('google', { onCancel: () => setLoading(false) });

      if (error) {
        setError(`구글 회원가입 실패: ${error}`);
        setLoading(false);
      }
      // 성공 시 자동으로 Google 로그인 페이지로 리다이렉트됨
    } catch (err) {
      setError('구글 회원가입 중 오류가 발생했습니다.');
      setLoading(false);
    }
  };

  const handleKakaoSignup = async () => {
    setLoading(true);
    setError('');

    try {
      const error = await startOAuthLogin('kakao', { onCancel: () => setLoading(false) });

      if (error) {
        setError(`카카오 회원가입 실패: ${error}`);
        setLoading(false);
      }
      // 성공 시 자동으로 카카오 로그인 페이지로 리다이렉트됨
    } catch (err) {
      setError('카카오 회원가입 중 오류가 발생했습니다.');
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-6">
      {error && (
        <div className="bg-red-100 border border-red-400 text-red-700 px-3 sm:px-4 py-2 sm:py-3 rounded-2xl text-xs sm:text-sm">{error}</div>
      )}
      {success && (
        <div className="bg-green-100 border border-green-400 text-green-700 px-3 sm:px-4 py-2 sm:py-3 rounded-2xl text-xs sm:text-sm">{success}</div>
      )}

      {/* 소셜 회원가입 버튼 (위쪽) */}
      <div className="space-y-3">
        {/* 구글로 회원가입 버튼 */}
        <button
          type="button"
          onClick={handleGoogleSignup}
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 sm:gap-3 bg-canvas border-2 border-hairline text-body py-2.5 sm:py-3 px-4 sm:px-6 rounded-2xl font-medium hover:bg-canvas hover:border-ash transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed text-sm sm:text-base"
        >
          <svg className="w-5 h-5 sm:w-6 sm:h-6" viewBox="0 0 24 24">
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
          <span>{loading ? '연결 중...' : '구글로 회원가입'}</span>
        </button>

        {/* 카카오로 회원가입 버튼 */}
        <button
          type="button"
          onClick={handleKakaoSignup}
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 sm:gap-3 bg-[#FEE500] border-2 border-[#FEE500] text-[#000000] py-2.5 sm:py-3 px-4 sm:px-6 rounded-2xl font-medium hover:bg-[#FDD835] hover:border-[#FDD835] transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed text-sm sm:text-base"
        >
          <svg className="w-5 h-5 sm:w-6 sm:h-6" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 3c-4.97 0-9 2.69-9 6 0 2.34 1.95 4.38 4.78 5.51l-.88 4.49 4.51-2.84c.61.08 1.24.13 1.89.13 4.97 0 9-2.69 9-6s-4.03-6-9.3-6z"
              fill="#000000"
            />
          </svg>
          <span className="font-semibold">{loading ? '연결 중...' : '카카오로 회원가입'}</span>
        </button>

        <AppleSignInButton label="Apple로 회원가입" disabled={loading} onError={setError} />
      </div>

      {/* 구분선 */}
      <div className="relative my-4 sm:my-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-hairline"></div>
        </div>
        <div className="relative flex justify-center text-xs sm:text-sm">
          <span className="px-2 bg-canvas text-mute">또는</span>
        </div>
      </div>

      {/* 이메일/비밀번호 회원가입 (아래쪽) */}
      <div>
        <label className="block text-xs sm:text-sm font-bold text-body mb-1 sm:mb-2">이메일</label>
        <input type="email" value={email} onChange={e => setEmail(e.target.value)} className="w-full px-3 sm:px-4 py-3 border border-hairline rounded-2xl text-base sm:text-lg font-medium bg-field text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent transition-all duration-300" placeholder="이메일을 입력하세요" required />
      </div>
      <div>
        <label className="block text-xs sm:text-sm font-bold text-body mb-1 sm:mb-2">이름</label>
        <input type="text" value={name} onChange={e => setName(e.target.value)} className="w-full px-3 sm:px-4 py-3 border border-hairline rounded-2xl text-base sm:text-lg font-medium bg-field text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent transition-all duration-300" placeholder="이름을 입력하세요" required />
      </div>
      <div>
        <label className="block text-xs sm:text-sm font-bold text-body mb-1 sm:mb-2">비밀번호</label>
        <input type="password" value={password} onChange={e => setPassword(e.target.value)} className="w-full px-3 sm:px-4 py-3 border border-hairline rounded-2xl text-base sm:text-lg font-medium bg-field text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent transition-all duration-300" placeholder="비밀번호를 입력하세요" required />
      </div>
      <div>
        <label className="block text-xs sm:text-sm font-bold text-body mb-1 sm:mb-2">비밀번호 확인</label>
        <input type="password" value={passwordConfirm} onChange={e => setPasswordConfirm(e.target.value)} className="w-full px-3 sm:px-4 py-3 border border-hairline rounded-2xl text-base sm:text-lg font-medium bg-field text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent transition-all duration-300" placeholder="비밀번호를 다시 입력하세요" required />
      </div>
      <div>
        <label className="block text-xs sm:text-sm font-bold text-body mb-1 sm:mb-2">소속 목장</label>
        <input type="text" value={churchGroup} onChange={e => setChurchGroup(e.target.value)} className="w-full px-3 sm:px-4 py-3 border border-hairline rounded-2xl text-base sm:text-lg font-medium bg-field text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer focus:border-transparent transition-all duration-300" placeholder="소속 목장명을 입력하세요" required />
      </div>
      <div className="mb-4 sm:mb-6">
        <label className="block font-bold mb-2 text-sm sm:text-base">약관 동의</label>
        <div className="space-y-2">
          <label className="flex items-center mb-2">
            <input
              type="checkbox"
              checked={allRequiredAgreed}
              onChange={e => handleAllRequired(e.target.checked)}
            />
            <span className="ml-2 text-ink font-bold text-sm sm:text-base cursor-pointer">전체 동의 (필수)</span>
          </label>
          <label className="flex items-center">
            <input type="checkbox" checked={terms.service} onChange={e => setTerms(t => ({...t, service: e.target.checked}))} required />
            <span className="ml-2 text-body font-medium text-xs sm:text-base cursor-pointer underline" onClick={() => setModal({type: 'service'})}>[필수] 서비스 이용약관 동의</span>
          </label>
          <label className="flex items-center">
            <input type="checkbox" checked={terms.privacy} onChange={e => setTerms(t => ({...t, privacy: e.target.checked}))} required />
            <span className="ml-2 text-body font-medium text-xs sm:text-base cursor-pointer underline" onClick={() => setModal({type: 'privacy'})}>[필수] 개인정보 수집 및 이용 동의</span>
          </label>
          <label className="flex items-center">
            <input type="checkbox" checked={terms.promo} onChange={e => setTerms(t => ({...t, promo: e.target.checked}))} />
            <span className="ml-2 text-body font-medium text-xs sm:text-base cursor-pointer underline" onClick={() => setModal({type: 'promo'})}>[선택] 프로모션 정보 수신 동의</span>
          </label>
        </div>
      </div>
      {modal.type && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4" onClick={() => setModal({type: null})}>
          <div className="bg-canvas rounded-2xl sm:rounded-2xl p-4 sm:p-8 shadow-large w-full max-w-sm sm:max-w-lg max-h-[80vh] overflow-y-auto animate-scale-in relative" onClick={e => e.stopPropagation()}>
            <button
              className="absolute top-3 right-3 sm:top-4 sm:right-4 text-ash hover:text-body text-xl sm:text-2xl font-bold"
              onClick={() => setModal({type: null})}
              aria-label="닫기"
            >
              ×
            </button>
            <h2 className="text-lg sm:text-xl font-black text-ink mb-3 sm:mb-4 text-center">{modal.type === 'service' ? '서비스 이용약관' : modal.type === 'privacy' ? '개인정보 수집 및 이용 동의' : '프로모션 정보 수신 동의'}</h2>
            <pre className="whitespace-pre-wrap text-body text-xs sm:text-base leading-relaxed">{SIGNUP_CONSENT[modal.type]}</pre>
          </div>
        </div>
      )}
      <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
        <button type="submit" disabled={loading} className="flex-1 bg-primary hover:bg-primary-pressed text-white border-2 border-primary-pressed py-2 sm:py-3 px-3 sm:px-4 rounded-2xl font-bold transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed text-sm sm:text-base">
          {loading ? '회원가입 중...' : '회원가입'}
        </button>
        <button type="button" onClick={onSwitchToLogin} className="px-4 sm:px-6 py-2 sm:py-3 border-2 border-stone text-mute bg-canvas rounded-2xl font-medium hover:bg-canvas transition-colors text-sm sm:text-base">
          취소
        </button>
      </div>
    </form>
  );
}
