import { useState, useEffect } from 'react';
import { supabase } from '~/lib/supabase';
import { fetchOrderHistoryForCurrentUser } from '~/lib/orderHistoryClient';
import type { UserOrderHistory } from '~/types';
import { useNavigate, useOutletContext } from '@remix-run/react';
import { useNotifications } from '~/contexts/NotificationContext';
import { signOutAndClearSession } from '~/lib/authClient';
import { useDialog } from '~/hooks/useDialog';

interface User {
  id: string;
  email: string;
  name: string;
  church_group?: string | null;
  role: string;
}

const PROFILE_TIMEOUT_MS = 2200;
const ORDER_HISTORY_TIMEOUT_MS = 3500;
const CACHE_TTL_MS = 60_000;

function getOrderNumber(order: any) {
  return order.order_number || order.id?.slice(-8) || '';
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(fallback), timeoutMs);

    promise
      .then((value) => {
        window.clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        window.clearTimeout(timer);
        console.warn('MyPage request timed out or failed:', error);
        resolve(fallback);
      });
  });
}

function buildFallbackUser(authUser: any): User {
  return {
    id: authUser.id,
    email: authUser.email || '',
    name: authUser.user_metadata?.name || authUser.email?.split('@')[0] || '',
    church_group: null,
    role: 'customer',
  };
}

const emptyOrderHistory: UserOrderHistory = {
  orders: [],
  total_orders: 0,
  total_spent: 0,
  recent_orders: [],
};

function getStoredAuthUser() {
  if (typeof window === 'undefined') return null;

  try {
    const storedSession = window.localStorage.getItem('theway-cafe-auth-token');
    if (!storedSession) return null;

    const parsed = JSON.parse(storedSession);
    return parsed?.user?.id ? parsed.user : null;
  } catch (error) {
    console.warn('MyPage stored session parse failed:', error);
    return null;
  }
}

function getProfileCacheKey(userId: string) {
  return `mypage_profile_${userId}`;
}

function getOrdersCacheKey(userId: string) {
  return `mypage_orders_${userId}`;
}

function readSessionCache<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!parsed?.savedAt || Date.now() - parsed.savedAt > CACHE_TTL_MS) {
      window.sessionStorage.removeItem(key);
      return null;
    }

    return parsed.value as T;
  } catch (error) {
    console.warn('MyPage cache read failed:', error);
    return null;
  }
}

function writeSessionCache<T>(key: string, value: T) {
  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), value }));
  } catch (error) {
    console.warn('MyPage cache write failed:', error);
  }
}

async function getAccessToken() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
}

async function fetchUserProfileFast(authUser: any): Promise<User | null> {
  const token = await getAccessToken();
  if (!token) return null;

  const res = await fetch('/api/profile-load', {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    console.warn('MyPage profile fetch failed:', res.status);
    return null;
  }

  const result = await res.json().catch(() => ({}));
  const data = result.user;
  if (!data) return null;

  return {
    id: String(data.id || authUser.id),
    email: String(data.email || authUser.email || ''),
    name: String(data.name || ''),
    church_group: typeof data.church_group === 'string' ? data.church_group : null,
    role: String(data.role || 'customer'),
  };
}

function toOrderHistory(orders: any[]): UserOrderHistory {
  return {
    orders,
    total_orders: orders.length,
    total_spent: orders
      .filter((order) => order.status !== 'cancelled')
      .reduce((sum, order) => sum + Number(order.total_amount || 0), 0),
    recent_orders: orders.slice(0, 5),
  };
}

export default function MyPage() {
  const navigate = useNavigate();
  const { addToast } = useNotifications();
  const { user: contextUser } = useOutletContext<{ user: any; userRole: string | null; authChecked?: boolean }>();
  // 첫 렌더는 서버와 같아야 하므로(하이드레이션) localStorage 는 여기서 읽지 않고 아래 effect 에서 읽는다.
  const [authUser, setAuthUser] = useState<any>(contextUser || null);
  const [user, setUser] = useState<User | null>(contextUser ? buildFallbackUser(contextUser) : null);
  const [sessionChecked, setSessionChecked] = useState(Boolean(contextUser));
  const [name, setName] = useState('');
  const [churchGroup, setChurchGroup] = useState('');
  const [loading, setLoading] = useState(false);
  const [orderHistory, setOrderHistory] = useState<UserOrderHistory | null>(null);
  const [activeTab, setActiveTab] = useState<'profile' | 'orders' | 'password'>('profile');

  // 비밀번호 변경 관련 상태
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  // 구글/카카오 계정은 앱에 비밀번호가 없으므로 이메일 가입 계정에만 변경 탭을 보여준다.
  const authProviders: string[] = authUser?.app_metadata?.providers ?? (authUser?.app_metadata?.provider ? [authUser.app_metadata.provider] : []);
  const canChangePassword = authProviders.includes('email');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  useEffect(() => {
    let isCancelled = false;

    const resolveUser = async () => {
      try {
        if (contextUser) {
          if (!isCancelled) {
            setAuthUser(contextUser);
            setUser((currentUser) => currentUser || buildFallbackUser(contextUser));
          }
          return;
        }

        const storedUser = getStoredAuthUser();
        if (storedUser && !isCancelled) {
          setAuthUser(storedUser);
          setUser((currentUser) => currentUser || buildFallbackUser(storedUser));
        }

        const sessionResult = await withTimeout(
          supabase.auth.getSession(),
          PROFILE_TIMEOUT_MS,
          { data: { session: null }, error: null }
        );
        if (!isCancelled) {
          const sessionUser = sessionResult.data.session?.user || storedUser || null;
          setAuthUser(sessionUser);
          if (sessionUser) {
            setUser((currentUser) => currentUser || buildFallbackUser(sessionUser));
          }
        }
      } catch (error) {
        console.error('❌ MyPage: session check failed:', error);
        if (!isCancelled) {
          setAuthUser(null);
        }
      } finally {
        if (!isCancelled) setSessionChecked(true);
      }
    };

    resolveUser();
    return () => {
      isCancelled = true;
    };
  }, [contextUser]);

  useEffect(() => {
    if (authUser) {
      fetchUserData(authUser);
    } else {
      setUser(null);
      setOrderHistory(null);
    }
  }, [authUser]);

  const fetchUserData = async (authUser: any) => {
    const fallbackUser = buildFallbackUser(authUser);
    setUser((currentUser) => currentUser || fallbackUser);
    setName((currentName) => currentName || fallbackUser.name);

    const cachedProfile = readSessionCache<User>(getProfileCacheKey(authUser.id));
    if (cachedProfile) {
      setUser({ ...cachedProfile, email: cachedProfile.email || authUser.email || '' });
      setName(cachedProfile.name || '');
      setChurchGroup(cachedProfile.church_group || '');
    }

    const cachedOrders = readSessionCache<UserOrderHistory>(getOrdersCacheKey(authUser.id));
    if (cachedOrders) {
      setOrderHistory(cachedOrders);
    }

    try {
      console.log('🔄 MyPage: fetching user data for', authUser.id);

      const profilePromise = withTimeout(
        fetchUserProfileFast(authUser),
        PROFILE_TIMEOUT_MS,
        null
      );

      const orderHistoryPromise = fetchOrderHistoryForCurrentUser(authUser.id, {
        limit: 20,
        timeoutMs: ORDER_HISTORY_TIMEOUT_MS,
      });

      const [userData, orderResult] = await Promise.all([
        profilePromise,
        orderHistoryPromise,
      ]);

      if (userData) {
        console.log('🔄 MyPage: user data found/created:', userData);
        setUser({ ...userData, email: userData.email || authUser.email });
        setName(userData.name || '');
        setChurchGroup(userData.church_group || '');
        writeSessionCache(getProfileCacheKey(authUser.id), userData);
      } else {
        setUser(fallbackUser);
        setName(fallbackUser.name);
        setChurchGroup('');
      }

      const history = toOrderHistory(orderResult.orders || []);
      setOrderHistory(history);
      writeSessionCache(getOrdersCacheKey(authUser.id), history);
    } catch (error) {
      console.error('❌ MyPage: Error fetching user data:', error);
      setUser(fallbackUser);
      setName(fallbackUser.name);
      setChurchGroup('');
      setOrderHistory((currentHistory) => currentHistory || emptyOrderHistory);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    console.log('🔄 MyPage handleSubmit called');

    const userId = user?.id || authUser?.id;
    if (!userId) {
      console.error('❌ No user found');
      addToast('사용자 정보를 불러올 수 없습니다. 다시 로그인해주세요.', 'error');
      return;
    }

    setLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        addToast('로그인 세션이 만료됐습니다. 다시 로그인해주세요.', 'error');
        return;
      }

      const res = await fetch('/api/profile-save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          church_group: churchGroup.trim(),
          email: user?.email || authUser?.email || '',
        }),
      });

      const result = await res.json().catch(() => ({}));
      console.log('🔄 updateUser result:', result);

      if (res.ok && result.success) {
        console.log('✅ Update successful, refreshing user data');
        if (authUser) await fetchUserData(authUser);
        addToast('정보가 성공적으로 수정되었습니다!', 'success');
      } else {
        console.error('❌ Update failed:', result.error);
        addToast('정보 수정에 실패했습니다. 다시 시도해주세요.', 'error');
      }
    } catch (error) {
      console.error('❌ Error updating user:', error);
      addToast('정보 수정 중 오류가 발생했습니다. 다시 시도해주세요.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOutAndClearSession();
    window.location.replace('/');
  };

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const closeDelete = () => {
    if (deleting) return;
    setDeleteOpen(false);
    setDeleteConfirm('');
  };
  const deleteDialog = useDialog(deleteOpen, closeDelete);

  const handleDeleteAccount = async () => {
    if (deleteConfirm.trim() !== '탈퇴') return;
    setDeleting(true);
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/account-delete', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token ?? ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: '탈퇴' }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        addToast(result.error || '회원 탈퇴에 실패했습니다.', 'error');
        setDeleting(false);
        return;
      }
      await signOutAndClearSession();
      window.location.replace('/?success=' + encodeURIComponent('회원 탈퇴가 완료되었습니다.'));
    } catch {
      addToast('회원 탈퇴 중 오류가 발생했습니다.', 'error');
      setDeleting(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');
    
    if (newPassword !== confirmPassword) {
      setPasswordError('새 비밀번호가 일치하지 않습니다.');
      return;
    }
    
    if (newPassword.length < 6) {
      setPasswordError('새 비밀번호는 최소 6자 이상이어야 합니다.');
      return;
    }
    
    setPasswordLoading(true);
    try {
      // 현재 비밀번호 확인
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: authUser?.email || user?.email || '',
        password: currentPassword,
      });
      
      if (signInError) {
        setPasswordError('현재 비밀번호가 올바르지 않습니다.');
        return;
      }
      
      // 새 비밀번호로 변경
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword
      });
      
      if (updateError) {
        setPasswordError('비밀번호 변경에 실패했습니다: ' + updateError.message);
        return;
      }
      
      setPasswordSuccess('비밀번호가 성공적으로 변경되었습니다.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      
      // 3초 후 성공 메시지 제거
      setTimeout(() => setPasswordSuccess(''), 3000);
      
    } catch (error) {
      setPasswordError('비밀번호 변경 중 오류가 발생했습니다.');
    } finally {
      setPasswordLoading(false);
    }
  };

  const getStatusLabel = (status: string) => {
    const statusMap: { [key: string]: string } = {
      'pending': '대기',
      'preparing': '제조중',
      'ready': '완료',
      'completed': '픽업완료',
      'cancelled': '취소',
    };
    return statusMap[status] || status;
  };

  const getStatusColor = (status: string) => {
    const colorMap: { [key: string]: string } = {
      'pending': 'bg-yellow-100 text-yellow-800',
      'preparing': 'bg-blue-100 text-blue-800',
      'ready': 'bg-green-100 text-green-800',
      'completed': 'bg-surface-card text-ink',
      'cancelled': 'bg-red-100 text-error',
    };
    return colorMap[status] || 'bg-secondary-bg text-body';
  };

  if (!authUser && !sessionChecked) {
    return (
      <div className="min-h-screen bg-surface-soft flex items-center justify-center" role="status" aria-label="불러오는 중">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (!authUser) {
    return (
      <div className="min-h-screen bg-surface-soft pb-20">
        <div className="max-w-md mx-auto px-4 py-20 text-center">
          <div className="bg-canvas rounded-2xl p-6 border border-hairline-soft">
            <h1 className="text-xl font-bold text-ink mb-3">로그인이 필요합니다</h1>
            <p className="text-mute mb-6">마이페이지는 로그인 후 이용할 수 있습니다.</p>
            <button
              onClick={() => navigate('/other')}
              className="w-full bg-primary text-white px-4 py-3 rounded-2xl font-bold hover:bg-primary-pressed"
            >
              로그인하러 가기
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-soft pb-20">
      {/* 뒤로가기 버튼 */}
      <div className="bg-canvas  border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center h-16">
            <button
              onClick={() => navigate(-1)}
              className="flex items-center text-mute hover:text-ink"
            >
              <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
              뒤로가기
            </button>
            <h1 className="ml-4 text-xl font-bold text-ink">마이페이지</h1>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-canvas rounded-2xl shadow">
          {/* 탭 네비게이션 */}
          <div className="border-b border-hairline-soft">
            <nav className="-mb-px flex space-x-8 px-6">
              <button
                onClick={() => setActiveTab('profile')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  activeTab === 'profile'
                    ? 'border-primary text-link'
                    : 'border-transparent text-mute hover:text-body hover:border-hairline'
                }`}
              >
                프로필
              </button>
              <button
                onClick={() => setActiveTab('orders')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  activeTab === 'orders'
                    ? 'border-primary text-link'
                    : 'border-transparent text-mute hover:text-body hover:border-hairline'
                }`}
              >
                주문 내역
              </button>
              {canChangePassword && <button
                onClick={() => setActiveTab('password')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  activeTab === 'password'
                    ? 'border-primary text-link'
                    : 'border-transparent text-mute hover:text-body hover:border-hairline'
                }`}
              >
                비밀번호 변경
              </button>}
            </nav>
          </div>

          {/* 탭 콘텐츠 */}
          <div className="p-6">
            {activeTab === 'profile' && (
              <div>
                <h2 className="text-lg font-medium text-ink mb-6">프로필 정보</h2>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-body">이메일</label>
                    <input
                      type="email"
                      value={user?.email || ''}
                      disabled
                      className="mt-1 block w-full rounded-2xl border border-hairline bg-surface-soft px-3 py-3 text-base text-mute"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-body">이름</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1 block w-full rounded-2xl border border-hairline bg-field px-3 py-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-body">소속 목장</label>
                    <input
                      type="text"
                      value={churchGroup}
                      onChange={(e) => setChurchGroup(e.target.value)}
                      className="mt-1 block w-full rounded-2xl border border-hairline bg-field px-3 py-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
                    />
                  </div>
                  <div className="flex justify-end space-x-3">
                    <button
                      type="submit"
                      disabled={loading}
                      className="bg-primary text-white px-4 py-2 rounded-2xl hover:bg-primary-pressed disabled:opacity-50"
                    >
                      {loading ? '저장 중...' : '저장'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {activeTab === 'orders' && (
              <div>
                <h2 className="text-lg font-medium text-ink mb-6">주문 내역</h2>
                {orderHistory ? (
                  <div className="space-y-4">
                    {orderHistory.orders.map((order) => (
                      <div key={order.id} className="border rounded-2xl p-4">
                        <div className="flex justify-between items-start mb-2">
                          <div>
                            <p className="font-medium text-ink">
                              주문 #{getOrderNumber(order)}
                            </p>
                            <p className="text-sm text-mute">
                              {new Date(order.created_at).toLocaleDateString('ko-KR')}
                            </p>
                          </div>
                          <span className={`px-2 py-1 text-xs font-medium rounded-full ${getStatusColor(order.status)}`}>
                            {getStatusLabel(order.status)}
                          </span>
                        </div>
                        <div className="text-sm text-mute">
                          <p>총 금액: {order.total_amount.toLocaleString()}원</p>
                                                     {order.order_items && (
                             <div className="mt-2">
                               {order.order_items.map((item, index) => (
                                 <p key={index} className="text-mute">
                                   {item.menu?.name || '메뉴명 없음'} x {item.quantity}
                                 </p>
                               ))}
                             </div>
                           )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-mute">주문 내역이 없습니다.</p>
                )}
              </div>
            )}

            {activeTab === 'password' && canChangePassword && (
              <div>
                <h2 className="text-lg font-medium text-ink mb-6">비밀번호 변경</h2>
                <form onSubmit={handlePasswordChange} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-body">현재 비밀번호</label>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="mt-1 block w-full rounded-2xl border border-hairline bg-field px-3 py-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-body">새 비밀번호</label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="mt-1 block w-full rounded-2xl border border-hairline bg-field px-3 py-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-body">새 비밀번호 확인</label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="mt-1 block w-full rounded-2xl border border-hairline bg-field px-3 py-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
                      required
                    />
                  </div>
                  {passwordError && (
                    <p className="text-red-600 text-sm">{passwordError}</p>
                  )}
                  {passwordSuccess && (
                    <p className="text-green-600 text-sm">{passwordSuccess}</p>
                  )}
                  <div className="flex justify-end space-x-3">
                    <button
                      type="submit"
                      disabled={passwordLoading}
                      className="bg-primary text-white px-4 py-2 rounded-2xl hover:bg-primary-pressed disabled:opacity-50"
                    >
                      {passwordLoading ? '변경 중...' : '비밀번호 변경'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>

        {/* 로그아웃 버튼 */}
        <div className="mt-6">
          <button
            onClick={handleLogout}
            className="w-full bg-surface-dark text-white px-4 py-2 rounded-2xl hover:bg-charcoal"
          >
            로그아웃
          </button>
        </div>

        {/* 회원 탈퇴 (스토어 정책상 앱 안에서 직접 할 수 있어야 한다) */}
        <div className="mt-8 text-center">
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="text-sm text-mute underline hover:text-danger"
          >
            회원 탈퇴
          </button>
        </div>

        {deleteOpen && (
          <div className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/40 p-4" onClick={closeDelete}>
            <div
              {...deleteDialog}
              aria-labelledby="delete-account-title"
              className="w-full max-w-md rounded-2xl bg-canvas p-6 shadow-large outline-none"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 id="delete-account-title" className="text-lg font-bold text-ink">회원 탈퇴</h2>
              <ul className="mt-3 list-disc pl-5 text-sm leading-relaxed text-body space-y-1">
                <li>회원 정보, 로그인 계정, 알림 기록, 미사용 쿠폰이 즉시 삭제되며 되돌릴 수 없습니다.</li>
                <li>지난 주문은 매출 집계를 위해 이름 없이(&lsquo;탈퇴회원&rsquo;) 남습니다.</li>
                <li>같은 이메일로 다시 가입할 수 있지만 이전 기록은 연결되지 않습니다.</li>
              </ul>
              <label className="mt-4 block text-sm font-medium text-body" htmlFor="delete-account-confirm">
                계속하려면 <strong className="text-ink">탈퇴</strong>라고 입력하세요.
              </label>
              <input
                id="delete-account-confirm"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                autoComplete="off"
                className="mt-1 block w-full rounded-2xl border border-hairline bg-field px-3 py-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
              />
              <div className="mt-5 flex gap-3">
                <button
                  type="button"
                  onClick={closeDelete}
                  disabled={deleting}
                  className="flex-1 rounded-2xl border border-hairline px-4 py-3 text-body disabled:opacity-50"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={handleDeleteAccount}
                  disabled={deleting || deleteConfirm.trim() !== '탈퇴'}
                  className="flex-1 rounded-2xl bg-danger px-4 py-3 font-semibold text-white disabled:opacity-50"
                >
                  {deleting ? '처리 중...' : '탈퇴하기'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
} 
