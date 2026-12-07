import { useEffect, useState } from "react";
import { getAccessToken } from "~/lib/authClient";
import { ReportsSkeleton } from "~/components/LoadingSkeleton";

type Period = "today" | "week" | "month";

type ReportData = {
  period: Period;
  totalRevenue: number;
  totalOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  menuStats: { name: string; quantity: number; revenue: number }[];
  statusStats: Record<"pending" | "preparing" | "ready" | "completed" | "cancelled", number>;
};

// 매출 데이터는 로그인 토큰이 있어야 받을 수 있으므로(서버 loader 는 토큰을 볼 수 없다)
// 화면이 뜬 뒤 /api/admin-reports 를 인증 헤더와 함께 호출한다.
export default function Reports() {
  const [selectedPeriod, setSelectedPeriod] = useState<Period>("today");
  const [report, setReport] = useState<ReportData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);

    (async () => {
      try {
        const token = await getAccessToken();
        const res = await fetch(`/api/admin-reports?period=${selectedPeriod}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setLoadError(data.error || "매출 통계를 불러오지 못했습니다.");
          return;
        }
        setReport(data);
      } catch {
        if (!cancelled) setLoadError("매출 통계를 불러오지 못했습니다. 네트워크 상태를 확인해 주세요.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedPeriod, reloadKey]);

  if (loadError && !report) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface-soft px-6 pb-20 text-center">
        <p role="alert" className="text-base font-bold text-ink">{loadError}</p>
        <button
          onClick={() => setReloadKey((key) => key + 1)}
          className="min-h-11 rounded-2xl bg-primary px-6 text-sm font-bold text-white hover:bg-primary-pressed"
        >
          다시 시도
        </button>
      </div>
    );
  }

  if (!report) {
    return <ReportsSkeleton />;
  }

  const { totalRevenue, totalOrders, pendingOrders, cancelledOrders, menuStats, statusStats } = report;
  // 기간을 바꾼 직후에는 이전 기간 숫자가 잠깐 남아 있으므로 흐리게 표시한다.
  const isRefreshing = report.period !== selectedPeriod && !loadError;

  const getPeriodLabel = (p: string) => {
    switch (p) {
      case 'today': return '오늘';
      case 'week': return '이번 주';
      case 'month': return '이번 달';
      default: return '오늘';
    }
  };

  const getPeriodDateRange = (p: string) => {
    const now = new Date();
    switch (p) {
      case 'week':
        const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        return `${weekAgo.toLocaleDateString('ko-KR')} ~ ${now.toLocaleDateString('ko-KR')}`;
      case 'month':
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        return `${monthStart.toLocaleDateString('ko-KR')} ~ ${now.toLocaleDateString('ko-KR')}`;
      default:
        return now.toLocaleDateString('ko-KR');
    }
  };

  return (
    <div className="min-h-screen bg-surface-soft pb-20">
      
      <main className="max-w-7xl mx-auto px-4 sm:px-8 lg:px-12 py-6 sm:py-12">
        <div className="mb-6 animate-fade-in sm:mb-12">
          <h1 className="mb-2 text-3xl font-black tracking-tight text-ink sm:mb-4 sm:text-5xl">매출 보고</h1>
          <p className="text-sm font-medium text-mute sm:text-2xl">매출 현황과 통계를 확인하세요</p>
        </div>

        {/* 기간 선택 */}
        <div className="bg-surface-card rounded-[32px] p-4 sm:p-8 mb-6 sm:mb-12 border border-hairline-soft animate-slide-up">
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <span className="w-full text-sm font-bold text-body sm:w-auto sm:text-xl">기간 선택</span>
            {(['today', 'week', 'month'] as Period[]).map((p) => (
              <button
                key={p}
                onClick={() => setSelectedPeriod(p)}
                aria-pressed={selectedPeriod === p}
                className={`min-h-11 rounded-2xl px-4 text-sm font-bold transition-colors sm:px-8 sm:py-4 sm:text-lg ${
                  selectedPeriod === p 
                    ? 'bg-primary text-white'
                    : 'bg-secondary-bg text-body hover:bg-secondary-pressed'
                }`}
              >
                {getPeriodLabel(p)}
              </button>
            ))}
            <span className="w-full text-sm font-medium text-mute sm:ml-6 sm:w-auto sm:text-lg">
              {getPeriodDateRange(selectedPeriod)}
            </span>
          </div>
        </div>

        {/* 주요 통계 */}
        <div aria-busy={isRefreshing} className={`grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-8 mb-6 sm:mb-12 transition-opacity ${isRefreshing ? 'opacity-50' : ''}`}>
          <div className="bg-surface-card rounded-[32px] p-4 sm:p-8 border border-hairline-soft flex items-center transition-all duration-300 hover:-translate-y-2  animate-slide-up">
            <div className="p-4 bg-primary rounded-2xl ">
              <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1" />
              </svg>
            </div>
            <div className="ml-6">
              <p className="text-lg font-bold text-mute mb-2">총 매출</p>
              <p className="text-2xl font-black text-ink sm:text-4xl">₩{totalRevenue.toLocaleString()}</p>
            </div>
          </div>

          <div className="bg-surface-card rounded-[32px] p-4 sm:p-8 border border-hairline-soft flex items-center transition-all duration-300 hover:-translate-y-2  animate-slide-up" style={{animationDelay: '0.1s'}}>
            <div className="p-4 bg-secondary-bg rounded-2xl ">
              <svg className="w-10 h-10 text-ink" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
              </svg>
            </div>
            <div className="ml-6">
              <p className="text-lg font-bold text-mute mb-2">총 주문</p>
              <p className="text-2xl font-black text-ink sm:text-4xl">{totalOrders}</p>
            </div>
          </div>

          <div className="bg-surface-card rounded-[32px] p-4 sm:p-8 border border-hairline-soft flex items-center transition-all duration-300 hover:-translate-y-2  animate-slide-up" style={{animationDelay: '0.2s'}}>
            <div className="p-4 bg-secondary-bg rounded-2xl ">
              <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div className="ml-6">
              <p className="text-lg font-bold text-mute mb-2">진행중</p>
              <p className="text-2xl font-black text-ink sm:text-4xl">{pendingOrders}</p>
            </div>
          </div>
        </div>

        {/* 주문 상태별 통계 */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-8 mb-6 sm:mb-12">
          <div className="bg-surface-card rounded-[32px] p-4 sm:p-8 border border-hairline-soft animate-slide-up">
            <h3 className="text-2xl font-black text-ink mb-6">주문 상태별 통계</h3>
            <div className="space-y-4">
              <div className="flex justify-between items-center p-4 bg-canvas rounded-2xl ">
                <div className="flex items-center">
                  <div className="w-4 h-4 bg-yellow-400 rounded-full mr-3"></div>
                  <span className="text-lg font-bold text-ink">대기</span>
                </div>
                <span className="text-2xl font-black text-ink">{statusStats.pending}</span>
              </div>
              <div className="flex justify-between items-center p-4 bg-canvas rounded-2xl ">
                <div className="flex items-center">
                  <div className="w-4 h-4 bg-blue-400 rounded-full mr-3"></div>
                  <span className="text-lg font-bold text-ink">제조중</span>
                </div>
                <span className="text-2xl font-black text-ink">{statusStats.preparing}</span>
              </div>
              <div className="flex justify-between items-center p-4 bg-canvas rounded-2xl ">
                <div className="flex items-center">
                  <div className="w-4 h-4 bg-green-400 rounded-full mr-3"></div>
                  <span className="text-lg font-bold text-ink">완료</span>
                </div>
                <span className="text-2xl font-black text-ink">{statusStats.ready}</span>
              </div>
              <div className="flex justify-between items-center p-4 bg-canvas rounded-2xl ">
                <div className="flex items-center">
                  <div className="w-4 h-4 bg-ash rounded-full mr-3"></div>
                  <span className="text-lg font-bold text-ink">픽업완료</span>
                </div>
                <span className="text-2xl font-black text-ink">{statusStats.completed}</span>
              </div>
              <div className="flex justify-between items-center p-4 bg-canvas rounded-2xl ">
                <div className="flex items-center">
                  <div className="w-4 h-4 bg-red-400 rounded-full mr-3"></div>
                  <span className="text-lg font-bold text-ink">취소</span>
                </div>
                <span className="text-2xl font-black text-ink">{statusStats.cancelled}</span>
              </div>
            </div>
          </div>

          {/* 메뉴별 판매 통계 */}
          <div className="bg-surface-card rounded-[32px] p-4 sm:p-8 border border-hairline-soft animate-slide-up">
            <h3 className="text-2xl font-black text-ink mb-6">메뉴별 판매 통계</h3>
            {menuStats.length > 0 ? (
              <div className="space-y-4 max-h-80 overflow-y-auto">
                {menuStats.map((menu: any, index: number) => (
                  <div key={index} className="bg-canvas rounded-2xl p-4 ">
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-lg font-bold text-ink">{menu.name}</span>
                      <span className="text-lg font-black text-mute">₩{menu.revenue.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between items-center text-sm text-mute">
                      <span>판매 수량: {menu.quantity}개</span>
                      <span>평균 단가: ₩{(menu.revenue / menu.quantity).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8">
                <p className="text-ash text-lg">판매 데이터가 없습니다.</p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
} 
