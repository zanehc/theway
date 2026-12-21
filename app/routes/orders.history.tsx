import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useOutletContext, useNavigate, useNavigation, useSearchParams } from "@remix-run/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "~/lib/supabase";
import { markOwnOrderAction, useNotifications } from "~/contexts/NotificationContext";
import OrderStatusProgress from "~/components/orders/OrderStatusProgress";
import OrderItemBadges from "~/components/orders/OrderItemBadges";
import OrderHistoryList, {
  OrderHistorySkeleton,
  formatWon,
  getOrderNotes,
  getOrderNumber,
  isActiveStatus,
  type HistoryOrder,
  type OrderRowHandlers,
} from "~/components/orders/OrderHistoryList";
import OrderCancellationModal from "~/components/OrderCancellationModal";
import OrderDashboard from "~/components/dashboard/OrderDashboard";
import type { OrderStatus } from "~/types";

const PAGE_SIZE = 20;
const REFRESH_DEBOUNCE_MS = 250;
type DashboardPeriod = "today" | "week" | "month" | "all";
type StatusFilter = "all" | "active" | "done" | "cancelled";

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "active", label: "진행 중" },
  { key: "done", label: "픽업완료" },
  { key: "cancelled", label: "취소" },
];

function matchesStatusFilter(status: string, filter: StatusFilter) {
  if (filter === "active") return isActiveStatus(status);
  if (filter === "done") return status === "completed";
  if (filter === "cancelled") return status === "cancelled";
  return true;
}

// Last list shown in this browser session. Coming back to the tab paints it at once
// and refreshes in the background instead of showing a skeleton every time.
let historyCache: { userId: string; isAdmin: boolean; orders: HistoryOrder[] } | null = null;

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const error = url.searchParams.get('error');
  const success = url.searchParams.get('success');
  return json({ error, success });
}

function AdminActions({
  order,
  isEditing,
  onCancel,
  onStatusChange,
}: {
  order: HistoryOrder;
  isEditing: boolean;
  onCancel: (order: HistoryOrder) => void;
  onStatusChange: (order: HistoryOrder, status: OrderStatus) => void;
}) {
  if (!isActiveStatus(order.status)) {
    return (
      <span className="block rounded-xl bg-surface-card px-3 py-2 text-center text-xs font-bold text-ash">
        처리완료
      </span>
    );
  }

  const actionButtonClass = "min-h-11 rounded-xl px-2 py-2 text-[13px] font-black transition-colors";

  return (
    <div className="grid grid-cols-5 gap-1.5">
      <button
        onClick={() => onCancel(order)}
        className={`${actionButtonClass} col-start-1 bg-red-100 text-red-800 hover:bg-red-200`}
      >
        취소
      </button>
      {order.status === 'pending' && isEditing ? (
        <button
          type="button"
          disabled
          className={`${actionButtonClass} col-start-2 cursor-not-allowed bg-yellow-100 text-yellow-800`}
        >
          수정중
        </button>
      ) : order.status === 'pending' && (
        <button
          onClick={() => onStatusChange(order, 'preparing')}
          className={`${actionButtonClass} col-start-2 bg-blue-100 text-blue-800 hover:bg-blue-200`}
        >
          제조시작
        </button>
      )}
      {order.status === 'preparing' && (
        <button
          onClick={() => onStatusChange(order, 'ready')}
          className={`${actionButtonClass} col-start-3 bg-green-100 text-green-800 hover:bg-green-200`}
        >
          제조완료
        </button>
      )}
      {order.status === 'ready' && (
        <button
          onClick={() => onStatusChange(order, 'completed')}
          className={`${actionButtonClass} col-start-4 bg-surface-card text-ink hover:bg-secondary-bg`}
        >
          픽업완료
        </button>
      )}
    </div>
  );
}

export default function OrdersHistoryPage() {
  const { error, success } = useLoaderData<typeof loader>();
  const outletContext = useOutletContext<{ user: any; userRole: string | null; userProfile?: { name: string; church_group: string } | null; authChecked?: boolean }>();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const user = outletContext?.user || null;
  const userId: string = user?.id || '';
  const userRole = outletContext?.userRole || null;
  const isAdmin = userRole === 'admin' || userRole === 'staff';
  const authChecked = outletContext?.authChecked ?? true;
  const profileName = outletContext?.userProfile?.name?.trim() || '';
  const profileChurchGroup = outletContext?.userProfile?.church_group?.trim() || '';
  const displayName = profileName
    || user?.user_metadata?.name
    || user?.email?.split('@')[0]
    || '';
  const fetchLimit = isAdmin ? 200 : 50;

  const [orders, setOrders] = useState<HistoryOrder[]>([]);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isWide, setIsWide] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [mineOnly, setMineOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [cancellationModal, setCancellationModal] = useState<{ isOpen: boolean; order: HistoryOrder | null }>({ isOpen: false, order: null });
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [editingOrderIds, setEditingOrderIds] = useState<Set<string>>(new Set());
  const { addToast } = useNotifications();
  const requestedTab = searchParams.get('tab');
  const activeTab = isAdmin && requestedTab === 'dashboard' ? 'dashboard' : 'list';
  const requestedPeriod = searchParams.get('period');
  const dashboardPeriod: DashboardPeriod = requestedPeriod === 'week' || requestedPeriod === 'month' || requestedPeriod === 'all'
    ? requestedPeriod
    : 'today';

  const requestSeq = useRef(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ordersRef = useRef<HistoryOrder[]>([]);
  ordersRef.current = orders;

  useEffect(() => { setMounted(true); }, []);

  // Only one of the two layouts is mounted; a hidden copy would still render every order.
  useEffect(() => {
    const query = window.matchMedia('(min-width: 640px)');
    const sync = () => setIsWide(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  const getAccessToken = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token || null;
  }, []);

  // 'initial' shows the skeleton, 'manual' spins the refresh button, 'silent' swaps the list in place.
  const loadOrders = useCallback(async (mode: 'initial' | 'manual' | 'silent') => {
    if (!userId) return;
    const seq = ++requestSeq.current;
    if (mode === 'initial') setLoading(true);
    if (mode === 'manual') setRefreshing(true);

    try {
      const token = await getAccessToken();
      if (!token) throw new Error('로그인 세션을 확인하지 못했습니다.');
      const res = await fetch(`/api/orders/history?limit=${fetchLimit}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `주문 내역 조회 실패 (${res.status})`);
      if (seq !== requestSeq.current) return; // a newer request owns the list now

      const result: HistoryOrder[] = body.orders || [];
      historyCache = { userId, isAdmin, orders: result };
      setOrders(result);
      setLoadError('');
    } catch (err) {
      if (seq !== requestSeq.current) return;
      // A failed background refresh keeps the list that is already on screen.
      if (mode !== 'silent' || ordersRef.current.length === 0) {
        setLoadError(err instanceof Error ? err.message : '주문 내역을 불러오지 못했습니다.');
      }
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [userId, isAdmin, fetchLimit, getAccessToken]);

  // Realtime, notification and visibility events often arrive together; fold them into one request.
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      loadOrders('silent');
    }, REFRESH_DEBOUNCE_MS);
  }, [loadOrders]);

  useEffect(() => () => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
  }, []);

  useEffect(() => {
    if (!mounted || !authChecked) return;
    if (!userId) {
      historyCache = null;
      requestSeq.current++;
      setOrders([]);
      setLoading(false);
      return;
    }

    if (historyCache && historyCache.userId === userId && historyCache.isAdmin === isAdmin) {
      setOrders(historyCache.orders);
      setLoading(false);
      loadOrders('silent');
    } else {
      loadOrders('initial');
    }
  }, [mounted, authChecked, userId, isAdmin, loadOrders]);

  // 알림 수신, 앱 복귀 시 목록 갱신
  useEffect(() => {
    if (!mounted || !userId) return;

    const handleVisible = () => {
      if (document.visibilityState === 'visible') scheduleRefresh();
    };

    window.addEventListener('theway:order-notification', scheduleRefresh);
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      window.removeEventListener('theway:order-notification', scheduleRefresh);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [mounted, userId, scheduleRefresh]);

  // 주문 테이블 실시간 구독 - 관리자 액션 시 고객 화면 즉각 반영
  useEffect(() => {
    if (!mounted || !userId) return;

    const channel = supabase
      .channel(`orders-history-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          const row = (payload.new || payload.old) as any;
          // 관리자/스태프는 모든 변경 반영. 고객은 본인 주문, 같은 목장 주문, 이미 목록에 있는 주문만 반영
          const relevant =
            isAdmin ||
            row?.user_id === userId ||
            Boolean(profileChurchGroup && row?.church_group?.trim?.() === profileChurchGroup) ||
            ordersRef.current.some((order) => order.id === row?.id);
          if (relevant) scheduleRefresh();
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [mounted, userId, isAdmin, profileChurchGroup, scheduleRefresh]);

  useEffect(() => {
    if (!mounted || !isAdmin) return;

    const syncPresenceState = (channel: ReturnType<typeof supabase.channel>) => {
      const state = channel.presenceState();
      const nextIds = new Set<string>();

      Object.values(state).forEach((metas) => {
        (metas as any[]).forEach((meta) => {
          const orderId = typeof meta?.orderId === 'string' ? meta.orderId : '';
          if (orderId) nextIds.add(orderId);
        });
      });

      setEditingOrderIds(nextIds);
    };

    const channel = supabase
      .channel('order-editing')
      .on('presence', { event: 'sync' }, () => {
        syncPresenceState(channel);
      })
      .on('broadcast', { event: 'order-editing' }, ({ payload }) => {
        const orderId = typeof payload?.orderId === 'string' ? payload.orderId : '';
        const state = payload?.state;
        if (!orderId) return;

        setEditingOrderIds(prev => {
          const next = new Set(prev);
          if (state === 'start') {
            next.add(orderId);
          } else if (state === 'end') {
            next.delete(orderId);
          }
          return next;
        });
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [mounted, isAdmin]);

  const setActiveTab = (tab: 'list' | 'dashboard') => {
    const next = new URLSearchParams(searchParams);
    if (tab === 'dashboard' && isAdmin) {
      next.set('tab', 'dashboard');
      if (!next.get('period')) next.set('period', dashboardPeriod);
    } else {
      next.delete('tab');
    }
    setSearchParams(next, { replace: true });
  };

  const setDashboardPeriod = (period: DashboardPeriod) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'dashboard');
    next.set('period', period);
    setSearchParams(next, { replace: true });
  };

  const requestAdminOrderUpdate = useCallback(async (payload: Record<string, unknown>) => {
    const token = await getAccessToken();
    if (!token) throw new Error('로그인 세션을 확인하지 못했습니다.');
    // 내가 바꾼 상태는 호출한 쪽의 토스트로 알린다. 같은 일로 오는 알림은 이 화면에 다시 띄우지 않는다.
    if (payload.intent === 'updateStatus' && typeof payload.orderId === 'string') {
      markOwnOrderAction(payload.orderId);
    }
    const res = await fetch('/api/admin-orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '주문 업데이트에 실패했습니다.');
    return data.order;
  }, [getAccessToken]);

  const handleStatusChange = useCallback(async (order: HistoryOrder, newStatus: OrderStatus) => {
    try {
      await requestAdminOrderUpdate({ intent: 'updateStatus', orderId: order.id, status: newStatus });
      addToast('주문 상태가 업데이트되었습니다.', 'success');
      await loadOrders('silent');
    } catch {
      addToast('상태 변경에 실패했습니다.', 'error');
    }
  }, [requestAdminOrderUpdate, addToast, loadOrders]);

  const handleCustomerCancel = useCallback(async (orderId: string) => {
    setCancellingId(orderId);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('로그인 세션을 확인하지 못했습니다.');
      markOwnOrderAction(orderId);
      const res = await fetch('/api/cancel-order', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '취소에 실패했습니다.');
      addToast('주문이 취소되었습니다.', 'warning');
      await loadOrders('silent');
    } catch (err) {
      addToast(err instanceof Error ? err.message : '취소에 실패했습니다.', 'error');
    } finally {
      setCancelConfirmId(null);
      setCancellingId(null);
    }
  }, [getAccessToken, addToast, loadOrders]);

  const handleCancelConfirm = async (reason: string) => {
    if (!cancellationModal.order) return;
    try {
      await requestAdminOrderUpdate({ intent: 'updateStatus', orderId: cancellationModal.order.id, status: 'cancelled', cancellationReason: reason });
      addToast(`주문이 취소되었습니다. (사유: ${reason})`, 'warning');
      await loadOrders('silent');
    } catch {
      addToast('주문 취소에 실패했습니다.', 'error');
    }
  };

  const handleQuickOrder = useCallback((order: HistoryOrder) => {
    try {
      const orderItems = (order.order_items || []).map((item: any) => ({
        menu_id: item.menu_id,
        quantity: item.quantity,
        notes: item.notes ?? null,
      }));
      localStorage.setItem('quickOrderItems', JSON.stringify(orderItems));
      navigate('/orders/new');
    } catch {
      addToast('빠른주문 처리에 실패했습니다.', 'error');
    }
  }, [navigate, addToast]);

  const handleEditOrder = useCallback((order: HistoryOrder) => {
    if (order.status !== 'pending') {
      addToast('제조가 시작된 주문은 수정할 수 없습니다.', 'warning');
      return;
    }

    localStorage.setItem('editOrder', JSON.stringify({
      id: order.id,
      orderNumber: getOrderNumber(order),
      customerName: order.customer_name,
      churchGroup: order.church_group,
      notes: getOrderNotes(order),
      items: order.order_items || [],
      couponPercent: order.coupon?.discount_percent ?? null,
      discountAmount: Number(order.discount_amount || 0),
    }));
    navigate('/orders/new');
  }, [navigate, addToast]);

  const openAdminCancel = useCallback((order: HistoryOrder) => {
    setCancellationModal({ isOpen: true, order });
  }, []);

  const rowHandlers = useMemo<OrderRowHandlers>(() => ({
    onReorder: handleQuickOrder,
    onEdit: handleEditOrder,
    onCancel: handleCustomerCancel,
    onAdminStatus: handleStatusChange,
    onAdminCancel: openAdminCancel,
  }), [handleQuickOrder, handleEditOrder, handleCustomerCancel, handleStatusChange, openAdminCancel]);

  const isOwnOrder = useCallback(
    (order: HistoryOrder) => Boolean(order.user_id && order.user_id === userId),
    [userId]
  );
  const canEditOrder = useCallback(
    (order: HistoryOrder) => isOwnOrder(order) || Boolean(
      profileName &&
      profileChurchGroup &&
      order.customer_name?.trim() === profileName &&
      order.church_group?.trim() === profileChurchGroup
    ),
    [isOwnOrder, profileName, profileChurchGroup]
  );

  // 목장 주문이 섞여 있을 때만 "내 주문만" 선택지를 보여 준다.
  const hasOthersOrders = useMemo(
    () => !isAdmin && orders.some((order) => !isOwnOrder(order)),
    [orders, isAdmin, isOwnOrder]
  );
  const scopedOrders = useMemo(
    () => (mineOnly && hasOthersOrders ? orders.filter(isOwnOrder) : orders),
    [orders, mineOnly, hasOthersOrders, isOwnOrder]
  );
  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = { all: scopedOrders.length, active: 0, done: 0, cancelled: 0 };
    for (const order of scopedOrders) {
      if (isActiveStatus(order.status)) counts.active += 1;
      else if (order.status === 'completed') counts.done += 1;
      else if (order.status === 'cancelled') counts.cancelled += 1;
    }
    return counts;
  }, [scopedOrders]);
  const filteredOrders = useMemo(
    () => (statusFilter === 'all' ? scopedOrders : scopedOrders.filter((order) => matchesStatusFilter(order.status, statusFilter))),
    [scopedOrders, statusFilter]
  );
  const visibleOrders = useMemo(() => filteredOrders.slice(0, visibleCount), [filteredOrders, visibleCount]);
  const remainingCount = filteredOrders.length - visibleOrders.length;

  const changeStatusFilter = (filter: StatusFilter) => {
    setStatusFilter(filter);
    setVisibleCount(PAGE_SIZE);
  };

  if (navigation.state === "loading" && navigation.location?.pathname && navigation.location.pathname !== "/orders/history") {
    return <OrderHistorySkeleton />;
  }

  if (!mounted || !authChecked) return <OrderHistorySkeleton />;

  if (!user) {
    return (
      <div className="min-h-screen bg-canvas pb-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="text-center py-20">
            <div className="mb-6">
              <svg className="mx-auto h-16 w-16 text-stone" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 11V7a4 4 0 00-8 0v4M8 11v6a2 2 0 002 2h4a2 2 0 002-2v-6M8 11h8" />
              </svg>
            </div>
            <h3 className="text-lg font-semibold text-ink mb-2">최근 주문을 확인하려면 로그인이 필요합니다</h3>
            <p className="text-mute mb-6">홈탭에서 로그인 후 최근 주문 내역을 확인해보세요.</p>
            <button onClick={() => navigate('/')}
              className="inline-flex items-center px-6 py-3 border border-transparent text-base font-medium rounded-2xl text-white bg-primary hover:bg-primary-pressed transition-colors">
              홈으로 가기
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) return <OrderHistorySkeleton />;

  const chipClass = (selected: boolean) =>
    `inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-bold transition-colors ${
      selected
        ? 'border-primary bg-primary text-white'
        : 'border-hairline bg-surface-soft text-body hover:bg-surface-card'
    }`;

  return (
    <div className="min-h-screen bg-canvas pb-20">
      {error && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-2xl shadow-large animate-slide-in">
          {error}
        </div>
      )}
      {success && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-green-100 border border-green-400 text-green-700 px-4 py-3 rounded-2xl shadow-large animate-slide-in">
          {success}
        </div>
      )}

      <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
        {/* 제목 줄: 제목 + (관리자) 탭 + 새로고침 */}
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 flex-1 truncate text-lg font-black text-ink sm:text-xl">
            {isAdmin ? '전체 주문 내역' : '주문 내역'}
          </h1>
          {isAdmin && (
            <div className="inline-flex shrink-0 rounded-full border border-hairline bg-surface-soft p-0.5">
              {([['list', '목록'], ['dashboard', '대시보드']] as const).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  aria-pressed={activeTab === tab}
                  className={`h-8 rounded-full px-3 text-xs font-bold transition-colors ${
                    activeTab === tab ? 'bg-primary text-white' : 'text-body hover:bg-surface-card'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {activeTab === 'list' && hasOthersOrders && (
            <button
              type="button"
              onClick={() => { setMineOnly((value) => !value); setVisibleCount(PAGE_SIZE); }}
              aria-pressed={mineOnly}
              className={chipClass(mineOnly)}
            >
              {mineOnly && (
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                </svg>
              )}
              내 주문만
            </button>
          )}
          {activeTab === 'list' && (
            <button
              type="button"
              onClick={() => loadOrders('manual')}
              disabled={refreshing}
              aria-label="주문 내역 새로고침"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-soft text-body hover:bg-surface-card disabled:opacity-60"
            >
              <svg className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </button>
          )}
        </div>

        {activeTab === 'dashboard' ? (
          <div className="mt-4">
            <OrderDashboard initialPeriod={dashboardPeriod} onPeriodChange={setDashboardPeriod} />
          </div>
        ) : (
          <>
            <p className="mt-0.5 truncate text-xs text-mute">
              {isAdmin
                ? `최근 ${orders.length}건${statusCounts.active > 0 ? ` · 진행 중 ${statusCounts.active}건` : ''}`
                : [displayName, profileChurchGroup].filter(Boolean).join(' · ')}
            </p>

            {orders.length > 0 && (
              <div className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
                {STATUS_FILTERS.map(({ key, label }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => changeStatusFilter(key)}
                    aria-pressed={statusFilter === key}
                    className={chipClass(statusFilter === key)}
                  >
                    {label}
                    <span className={`tabular-nums ${statusFilter === key ? 'text-white/80' : 'text-ash'}`}>{statusCounts[key]}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-3">
              {loadError ? (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-5 text-center">
                  <div className="text-sm font-bold text-red-700">{loadError}</div>
                  <button
                    type="button"
                    onClick={() => loadOrders('initial')}
                    className="mt-3 min-h-11 rounded-xl bg-danger px-4 text-sm font-bold text-white"
                  >
                    다시 불러오기
                  </button>
                </div>
              ) : orders.length === 0 ? (
                <div className="rounded-2xl border border-hairline bg-surface-soft px-4 py-12 text-center">
                  <p className="text-sm font-bold text-ink">아직 주문 내역이 없습니다</p>
                  {!isAdmin && (
                    <button
                      type="button"
                      onClick={() => navigate('/orders/new')}
                      className="mt-4 min-h-11 rounded-xl bg-primary px-5 text-sm font-black text-white hover:bg-primary-pressed"
                    >
                      첫 주문 하러 가기
                    </button>
                  )}
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="rounded-2xl border border-hairline bg-surface-soft px-4 py-10 text-center">
                  <p className="text-sm text-mute">조건에 맞는 주문이 없습니다.</p>
                  <button
                    type="button"
                    onClick={() => { changeStatusFilter('all'); setMineOnly(false); }}
                    className="mt-3 h-9 rounded-full border border-hairline bg-canvas px-4 text-xs font-bold text-body"
                  >
                    전체 보기
                  </button>
                </div>
              ) : (
                <>
                  {!isWide ? (
                    /* 모바일: 묶음별 압축 목록 */
                    <OrderHistoryList
                      orders={filteredOrders}
                      visibleCount={visibleCount}
                      totalsIncomplete={orders.length >= fetchLimit}
                      groupBy={isAdmin ? 'day' : 'month'}
                      isAdmin={isAdmin}
                      viewerId={userId}
                      viewerName={profileName}
                      viewerGroup={profileChurchGroup}
                      editingOrderIds={editingOrderIds}
                      handlers={rowHandlers}
                    />
                  ) : (
                  /* 데스크탑: 2행 테이블 */
                  <div className="overflow-x-auto rounded-3xl border border-hairline bg-surface-soft p-4">
                    <table className="min-w-full table-fixed border-separate border-spacing-y-1">
                      <colgroup>
                        <col className="w-[15%]" />
                        <col className="w-[15%]" />
                        <col className="w-[15%]" />
                        <col className={isAdmin ? 'w-[55%]' : 'w-[40%]'} />
                        {!isAdmin && <col className="w-[15%]" />}
                      </colgroup>
                      <thead>
                        <tr className="bg-surface-card text-body text-xs">
                          <th className="px-3 py-2 text-center rounded-l-xl">번호</th>
                          <th className="px-3 py-2 text-center">주문인</th>
                          <th className="px-3 py-2 text-center">주문시간</th>
                          <th className={`px-3 py-2 text-center ${isAdmin ? 'rounded-r-xl' : ''}`}>주문메뉴 / 주문상태</th>
                          {!isAdmin && (
                            <th className="px-3 py-2 text-center rounded-r-xl">빠른주문</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleOrders.map((order, idx) => {
                          const rowBg = order.status === 'cancelled'
                            ? 'bg-red-50'
                            : idx % 2 === 1
                              ? 'bg-surface-card'
                              : 'bg-canvas';
                          const createdAt = new Date(order.created_at);
                          const canCancel = order.status === 'pending' && isOwnOrder(order);
                          const canEdit = order.status === 'pending' && canEditOrder(order);
                          return (
                            <tr key={order.id} className={order.status === 'cancelled' ? 'opacity-70' : ''}>
                              {/* 번호 */}
                              <td className={`px-3 py-3 text-center align-middle rounded-l-xl ${rowBg}`}>
                                <span className="font-bold text-body text-xs">
                                  #{getOrderNumber(order)}
                                </span>
                              </td>
                              {/* 주문인 */}
                              <td className={`px-3 py-3 text-center align-middle ${rowBg}`}>
                                <div className="font-bold text-ink text-sm">{order.customer_name}</div>
                                <div className="text-body text-xs mt-0.5">{order.church_group}</div>
                                {order.status === 'cancelled' && (
                                  <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-black text-red-700 mt-1">취소됨</span>
                                )}
                              </td>
                              {/* 시간 */}
                              <td className={`px-3 py-3 text-center align-middle ${rowBg}`}>
                                <div className="text-body text-xs">{createdAt.toLocaleDateString('ko-KR')}</div>
                                <div className="text-body text-xs mt-0.5">{createdAt.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</div>
                              </td>
                              {/* 주문메뉴 (1행) / 주문상태 (2행) */}
                              <td className={`px-3 py-2 align-middle ${isAdmin ? 'rounded-r-xl' : ''} ${rowBg}`}>
                                <div className="mb-2">
                                  <OrderItemBadges items={order.order_items} orderId={order.id} />
                                  <span className="mt-2 block text-center text-sm font-black text-ink">{formatWon(order.total_amount)}</span>
                                </div>
                                {getOrderNotes(order) && (
                                  <div className="mx-auto mb-1.5 max-w-md rounded-lg border border-hairline bg-surface-soft px-2 py-1 text-left">
                                    <span className="text-[11px] font-bold text-body">요청사항: </span>
                                    <span className="text-[11px] text-body">{getOrderNotes(order)}</span>
                                  </div>
                                )}
                                <div className="border-t border-hairline mb-1.5" />
                                <div className="flex justify-center">
                                  <OrderStatusProgress
                                    status={order.status}
                                    className="max-w-[520px]"
                                  />
                                </div>
                                {isAdmin && (
                                  <div className="mx-auto mt-2 max-w-[520px]">
                                    <AdminActions
                                      order={order}
                                      isEditing={Boolean(order.is_editing) || editingOrderIds.has(order.id)}
                                      onCancel={openAdminCancel}
                                      onStatusChange={handleStatusChange}
                                    />
                                  </div>
                                )}
                              </td>
                              {/* 액션 */}
                              {!isAdmin && (
                                <td className={`px-3 py-3 text-center align-middle rounded-r-xl ${rowBg}`}>
                                  <div className="flex flex-col items-center gap-1.5">
                                    {canCancel && (
                                      cancelConfirmId === order.id ? (
                                        <div className="flex items-center gap-1">
                                          <span className="text-xs font-bold text-red-700">취소할까요?</span>
                                          <button
                                            onClick={() => handleCustomerCancel(order.id)}
                                            disabled={cancellingId === order.id}
                                            className="min-h-9 rounded-lg bg-danger px-3 text-xs font-black text-white hover:bg-danger-pressed disabled:opacity-60"
                                          >
                                            {cancellingId === order.id ? '처리중' : '주문 취소'}
                                          </button>
                                          <button
                                            onClick={() => setCancelConfirmId(null)}
                                            className="min-h-9 rounded-lg bg-surface-card px-3 text-xs font-bold text-body hover:bg-secondary-bg"
                                          >
                                            아니오
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          onClick={() => setCancelConfirmId(order.id)}
                                          className="min-h-9 w-full rounded-lg bg-surface-card px-3 text-xs font-bold text-body hover:bg-secondary-bg"
                                        >
                                          주문 취소
                                        </button>
                                      )
                                    )}
                                    {canEdit && (
                                      <button
                                        onClick={() => handleEditOrder(order)}
                                        className="min-h-9 w-full rounded-lg bg-secondary-bg px-3 text-xs font-black text-ink hover:bg-secondary-pressed"
                                      >
                                        수정
                                      </button>
                                    )}
                                    <button
                                      onClick={() => handleQuickOrder(order)}
                                      className="min-h-9 w-full rounded-lg bg-primary px-3 text-xs font-black text-white hover:bg-primary-pressed"
                                    >
                                      빠른주문
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  )}

                  {remainingCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                      className="mt-4 min-h-11 w-full rounded-2xl border border-hairline bg-surface-soft text-sm font-bold text-body hover:bg-surface-card"
                    >
                      이전 주문 더 보기 <span className="tabular-nums text-ash">{remainingCount}건</span>
                    </button>
                  ) : orders.length >= fetchLimit && (
                    <p className="mt-4 text-center text-xs text-ash">최근 {fetchLimit}건까지 표시됩니다.</p>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>

      {cancellationModal.order && (
        <OrderCancellationModal
          isOpen={cancellationModal.isOpen}
          onClose={() => setCancellationModal({ isOpen: false, order: null })}
          onConfirm={handleCancelConfirm}
          orderInfo={{
            customerName: cancellationModal.order.customer_name || '',
            orderItems: cancellationModal.order.order_items
              ?.map((item: any) => `${item.menu?.name} x ${item.quantity}`)
              .join(', ') || ''
          }}
        />
      )}
    </div>
  );
}
