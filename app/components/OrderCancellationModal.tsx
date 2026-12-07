import { useState } from 'react';
import { useDialog } from '~/hooks/useDialog';

interface OrderCancellationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  orderInfo: {
    customerName: string;
    orderItems: string;
  };
}

export default function OrderCancellationModal({ 
  isOpen, 
  onClose, 
  onConfirm, 
  orderInfo 
}: OrderCancellationModalProps) {
  const [reason, setReason] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const predefinedReasons = [
    '재료 소진',
    '기계 고장',
    '주문 오류',
    '고객 요청',
    '기타'
  ];

  const handleSubmit = async () => {
    const finalReason = reason === '기타' ? customReason : reason;
    
    if (!finalReason.trim()) {
      setError('취소 사유를 선택하거나 입력해주세요.');
      return;
    }

    setIsSubmitting(true);
    setError('');
    try {
      await onConfirm(finalReason);
      handleClose();
    } catch (err) {
      console.error('주문 취소 처리 실패:', err);
      setError('주문 취소에 실패했습니다. 다시 시도해주세요.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    setReason('');
    setCustomReason('');
    setIsSubmitting(false);
    setError('');
    onClose();
  };

  const dialogProps = useDialog(isOpen, isSubmitting ? undefined : handleClose);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black bg-opacity-50 p-4">
      <div
        {...dialogProps}
        aria-labelledby="order-cancel-title"
        className="flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-canvas shadow-xl focus:outline-none"
      >
        {/* 헤더 */}
        <div className="flex shrink-0 items-center justify-between border-b border-hairline px-5 py-4 sm:px-6">
          <h2 id="order-cancel-title" className="text-xl font-bold text-ink">주문 취소</h2>
          <button
            onClick={handleClose}
            className="flex h-11 w-11 items-center justify-center rounded-full text-mute transition-colors hover:bg-surface-soft hover:text-ink"
            disabled={isSubmitting}
            aria-label="닫기"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {/* 주문 정보 */}
          <div className="mb-5 rounded-2xl bg-surface-soft p-4">
            <div className="text-sm text-mute mb-1">고객명</div>
            <div className="font-bold text-ink mb-3">{orderInfo.customerName}</div>
            <div className="text-sm text-mute mb-1">주문 내용</div>
            <div className="text-body">{orderInfo.orderItems}</div>
          </div>

          {/* 취소 사유 선택 */}
          <div className="mb-5">
            <label className="block text-sm font-bold text-body mb-3">
              취소 사유를 선택해주세요
            </label>
            <div className="space-y-2">
              {predefinedReasons.map((reasonOption) => (
                <label
                  key={reasonOption}
                  className="flex cursor-pointer items-center rounded-2xl border border-hairline p-3 transition-colors hover:bg-surface-soft"
                >
                  <input
                    type="radio"
                    name="cancellation-reason"
                    value={reasonOption}
                    checked={reason === reasonOption}
                    onChange={(e) => setReason(e.target.value)}
                    className="h-4 w-4 accent-primary"
                    disabled={isSubmitting}
                  />
                  <span className="ml-3 text-body font-medium">{reasonOption}</span>
                </label>
              ))}
            </div>
          </div>

          {/* 기타 사유 입력 */}
          {reason === '기타' && (
            <div className="mb-5">
              <label className="block text-sm font-bold text-body mb-2">
                상세 취소 사유
              </label>
              <textarea
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="취소 사유를 상세히 입력해주세요..."
                className="w-full resize-none rounded-2xl border border-hairline bg-field px-4 py-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-focus-outer"
                rows={3}
                disabled={isSubmitting}
              />
            </div>
          )}

          {error && (
            <div role="alert" className="mb-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
              {error}
            </div>
          )}

          {/* 안내 메시지 */}
          <div className="rounded-2xl bg-yellow-50 p-3">
            <p className="text-xs text-yellow-700">
              <strong>주의:</strong> 주문을 취소하면 고객에게 취소 사유와 함께 알림이 전송됩니다.
            </p>
          </div>
        </div>

        {/* 버튼 */}
        <div className="flex shrink-0 gap-3 border-t border-hairline bg-canvas px-5 py-4 sm:px-6">
          <button
            onClick={handleClose}
            className="flex-1 px-4 py-3 bg-secondary-bg text-body rounded-2xl font-bold hover:bg-secondary-pressed transition-colors"
            disabled={isSubmitting}
          >
            돌아가기
          </button>
          <button
            onClick={handleSubmit}
            disabled={isSubmitting || (!reason || (reason === '기타' && !customReason.trim()))}
            className="flex-1 px-4 py-3 bg-danger text-white rounded-2xl font-bold hover:bg-danger-pressed disabled:bg-secondary-bg disabled:text-ash disabled:cursor-not-allowed transition-colors"
          >
            {isSubmitting ? (
              <div className="flex items-center justify-center">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                처리중...
              </div>
            ) : (
              '주문 취소'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
