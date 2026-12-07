import { useState } from 'react';
import { supabase } from '~/lib/supabase';
import { useDialog } from '~/hooks/useDialog';

interface ChurchGroupModalProps {
  userId: string;
  email?: string;
  initialName?: string;
  initialChurchGroup?: string;
  onSaved: (profile: { name: string; church_group: string }) => void;
}

export default function ChurchGroupModal({
  userId,
  email = '',
  initialName = '',
  initialChurchGroup = '',
  onSaved
}: ChurchGroupModalProps) {
  const [name, setName] = useState(initialName);
  const [churchGroup, setChurchGroup] = useState(initialChurchGroup);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // 반드시 입력해야 하는 모달이라 Esc 로 닫히지 않게 onClose 는 주지 않는다.
  const dialogProps = useDialog(true);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('이름을 입력해주세요.');
      return;
    }
    if (!churchGroup.trim()) {
      setError('소속 목장을 입력해주세요.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        setError('로그인 세션이 만료됐습니다. 다시 로그인해주세요.');
        return;
      }

      const res = await fetch('/api/profile-save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: name.trim(), church_group: churchGroup.trim() }),
      });

      let result: any = {};
      try {
        result = await res.json();
      } catch {
        console.error('[profile-save] JSON parse error, status:', res.status);
        setError(`저장에 실패했습니다. (HTTP ${res.status})`);
        return;
      }

      if (!res.ok || !result.success) {
        console.error('[profile-save] error:', result);
        setError(result.error || '저장에 실패했습니다. 다시 시도해주세요.');
        return;
      }

      onSaved({ name: name.trim(), church_group: churchGroup.trim() });
    } catch (err) {
      console.error('[profile-save] unexpected error:', err);
      setError('오류가 발생했습니다. 다시 시도해주세요.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/50 px-4">
      <div
        {...dialogProps}
        aria-labelledby="profile-modal-title"
        className="w-full max-w-sm rounded-3xl bg-canvas p-8 shadow-2xl focus:outline-none"
      >
        <div className="mb-6 text-center">
          <div className="mb-3 text-4xl">⛪</div>
          <h2 id="profile-modal-title" className="text-xl font-black text-ink">프로필 입력</h2>
          <p className="mt-2 text-sm text-mute">
            주문 시 자동 입력을 위해<br />이름과 소속 목장을 알려주세요
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="profile-modal-name" className="mb-1.5 block text-sm font-bold text-body">
              이름 *
            </label>
            <input
              id="profile-modal-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-12 w-full rounded-2xl border border-hairline bg-field px-4 text-base font-medium text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
              placeholder="예: 홍길동"
              autoFocus
            />
          </div>

          <div>
            <label htmlFor="profile-modal-group" className="mb-1.5 block text-sm font-bold text-body">
              소속 목장 *
            </label>
            <input
              id="profile-modal-group"
              type="text"
              value={churchGroup}
              onChange={(e) => setChurchGroup(e.target.value)}
              className="h-12 w-full rounded-2xl border border-hairline bg-field px-4 text-base font-medium text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
              placeholder="예: 1목장, 청년부 등"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !name.trim() || !churchGroup.trim()}
            className="h-12 w-full rounded-2xl bg-primary font-bold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? '저장 중...' : '저장하기'}
          </button>
        </form>
      </div>
    </div>
  );
}
