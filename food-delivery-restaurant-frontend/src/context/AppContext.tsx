'use client';

import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  MenuItem, MenuItemImage, Category, ItemAvailability,
  Refund, Complaint, ComplaintType, ComplaintStatus,
  Offer,
} from '@/data/mockData';
import type { Order } from '@/types/order';
import { Delivery, DeliveryStage } from '@/types/delivery';
import { syncExistingPushSubscription, unsubscribeFromWebPush } from '@/lib/webPush';
import {
  RegistrationStatus,
  RegistrationStatusResponse,
  OwnerRegisterRequest,
  RegistrationSubmitRequest,
  apiRegisterOwner,
  apiLogin,
  apiLogout,
  apiRefreshToken,
  apiGetMe,
  apiSubmitRegistration,
  apiGetRegistrationStatus,
  apiCreateCategory,
  apiGetCategories,
  apiDeleteCategory,
  apiUpdateCategoryAvailability,
  CategoryResponse,
  MenuItemCreateRequest,
  apiCreateMenuItem,
  apiUpdateMenuItem,
  apiDeleteMenuItem,
  DeleteMenuItemResponse,
  MenuItemUpdateRequest,
  apiGetMenuItems,
  apiUpdateMenuItemAvailability,
  MenuItemAvailability,
  MenuItemResponse,
  API_BASE_URL,
  getAuthToken,
  getValidAuthToken,
  apiGetOrder,
  apiGetOrders,
  apiGetOffers,
  mapBackendOfferToFrontend,
  apiGetDelivery,
  apiAcceptOrder,
  apiRejectOrder,
  apiPreparingOrder,
  apiReadyOrder,
  mapBackendOrderToFrontend,
  apiGetDeliveries,
  BackendDelivery,
  mapBackendDeliveryToFrontend,
  apiGetComplaints,
  apiUpdateComplaintStatus,
  apiGetRefunds,
  apiSubmitRefundRequest,
  apiGetOrderSettings,
  apiPauseOrders,
  apiResumeOrders,
  apiGetRestaurantAvailability,
  apiGetUnreadNotificationCount,
  apiGetRealtimeToken,
  OrderSettingsResponse,
  PauseOrdersInput,
  RestaurantAvailabilityResponse,
} from '@/services/api';

export type Page = 'dashboard' | 'orders' | 'menu' | 'delivery' | 'earnings' | 'refunds' | 'analytics' | 'offers' | 'reviews' | 'notifications' | 'settings';
export type AuthView = 'login' | 'signup' | 'wizard' | 'status' | 'register';
export type RealtimeConnectionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING';

export interface OwnerSession {
  id: string;
  name: string;
  email: string;
  phone: string;
  profile_image_url?: string | null;
}

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
  title?: string;
}

export interface RefundModalDefaults {
  orderId?: string;
  complaintId?: string;
  suggestedAmount?: number;
  defaultReason?: string;
}

interface AppState {
  currentPage: Page;
  setPage: (p: Page) => void;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  authView: AuthView;
  setAuthView: (v: AuthView) => void;
  owner: OwnerSession | null;
  registrationStatus: RegistrationStatus;
  statusDetails: RegistrationStatusResponse | null;
  setRegistrationStatus: (status: RegistrationStatus) => void;
  login: (statusOverride?: RegistrationStatus) => Promise<void>;
  enterDashboard: () => void;
  logout: () => Promise<void>;
  registerOwner: (payload: OwnerRegisterRequest) => Promise<void>;
  submitRegistration: (payload: RegistrationSubmitRequest) => Promise<void>;
  refreshToken: () => Promise<void>;
  isOnline: boolean;
  realtimeConnectionStatus: RealtimeConnectionStatus;
  toggleOnline: () => void;
  goOfflineFor: (minutes: number) => void;
  offlineUntil: Date | null;
  offlineReason: string;
  setOfflineReason: (r: string) => void;
  orderSettings: OrderSettingsResponse | null;
  isOrderSettingsLoading: boolean;
  loadOrderSettings: () => Promise<OrderSettingsResponse | null>;
  availability: RestaurantAvailabilityResponse | null;
  isAvailabilityLoading: boolean;
  loadAvailability: () => Promise<RestaurantAvailabilityResponse | null>;
  pauseOnlineOrders: (payload: PauseOrdersInput) => Promise<boolean>;
  resumeOnlineOrders: () => Promise<boolean>;
  settingsInitialTab: 'profile' | 'hours' | 'status' | 'account' | 'payouts' | null;
  setSettingsInitialTab: (tab: 'profile' | 'hours' | 'status' | 'account' | 'payouts' | null) => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
  orders: Order[];
  loadOrders: () => Promise<void>;
  deliveries: Delivery[];
  loadDeliveries: () => Promise<void>;
  addOrder: (o: Order) => void;
  updateOrderStatus: (id: string, status: Order['status']) => Promise<void>;
  selectedOrderId: string | null;
  setSelectedOrderId: (id: string | null) => void;
  viewOrder: (id: string) => void;
  menuItems: MenuItem[];
  updateMenuItem: (id: string, updates: Partial<MenuItem>) => Promise<MenuItem | void> | void;
  removeMenuItem: (id: string) => Promise<DeleteMenuItemResponse>;
  updateMenuItemAvailability: (id: string, availability: ItemAvailability) => Promise<MenuItem>;
  addMenuItem: (item: MenuItem) => void;
  createMenuItem: (payload: MenuItemCreateRequest) => Promise<MenuItem>;
  loadMenuItems: () => Promise<void>;
  offers: Offer[];
  setOffers: React.Dispatch<React.SetStateAction<Offer[]>>;
  loadOffers: () => Promise<void>;
  categories: Category[];
  loadCategories: () => Promise<void>;
  reorderCategories: (newOrder: Category[]) => void;
  addCategory: (name: string, visible?: boolean) => Promise<Category>;
  deleteCategory: (id: string) => Promise<void>;
  toggleCategoryVisible: (id: string) => Promise<void>;
  toasts: Toast[];
  addToast: (t: Omit<Toast, 'id'>) => void;
  removeToast: (id: string) => void;
  soundEnabled: boolean;
  toggleSound: () => void;
  newOrderCount: number;
  clearNewOrderCount: () => void;
  unreadNotificationCount: number;
  setUnreadNotificationCount: React.Dispatch<React.SetStateAction<number>>;
  loadUnreadNotificationCount: () => Promise<void>;
  addNotification: (n: { type: string; title: string; message: string }) => void;
  // Shared Refunds & Complaints State
  refunds: Refund[];
  setRefunds: React.Dispatch<React.SetStateAction<Refund[]>>;
  complaints: Complaint[];
  setComplaints: React.Dispatch<React.SetStateAction<Complaint[]>>;
  loadComplaints: () => Promise<void>;
  loadRefunds: () => Promise<void>;
  selectedRefundId: string | null;
  setSelectedRefundId: (id: string | null) => void;
  refundModalOpen: boolean;
  refundModalDefaults: RefundModalDefaults | null;
  openRefundModal: (defaults?: RefundModalDefaults) => void;
  closeRefundModal: () => void;
  createRefund: (params: {
    orderId: string;
    amount: number;
    reason: string;
    reasonNote?: string;
    refundType: 'FULL' | 'PARTIAL';
    complaintId?: string;
    complaintResolution?: string;
  }) => Promise<any>;
  retryRefund: (refundId: string) => void;
  viewRefund: (refundId: string) => void;
  viewComplaint: (complaintId: string) => void;
  highlightedComplaintId: string | null;
  setHighlightedComplaintId: (id: string | null) => void;
  updateComplaint: (id: string, updates: Partial<Complaint>) => void;
  completedRefundsTotal: number;
  pendingRefundsCount: number;
  failedRefundsCount: number;
}

const AppContext = createContext<AppState | null>(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

function normalizeMenuItemImages(
  response: Pick<MenuItemResponse, 'image_url' | 'images'>
): MenuItemImage[] {
  if (Array.isArray(response.images) && response.images.length > 0) {
    return [...response.images]
      .filter((img) => Boolean(img?.image_url))
      .sort((a, b) => a.display_order - b.display_order);
  }
  if (response.image_url) {
    return [
      {
        id: 'primary',
        image_url: response.image_url,
        display_order: 0,
        is_primary: true,
      },
    ];
  }
  return [];
}

function mapBackendMenuItemToFrontend(
  it: MenuItemResponse,
  categoryName: string
): MenuItem {
  const images = normalizeMenuItemImages(it);
  const coverUrl = images[0]?.image_url || it.image_url || undefined;
  return {
    id: it.id,
    category_id: it.category_id,
    name: it.name,
    description: it.description || '',
    price: Number(it.base_price),
    category: categoryName,
    prepTime: it.preparation_time_minutes,
    availability: (it.availability_status as ItemAvailability) || 'AVAILABLE',
    image: coverUrl || 'placeholder',
    image_url: coverUrl,
    images,
    rating: 5.0,
    totalOrders: 0,
    foodType: (it.food_type as any) || 'VEG',
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [currentPage, setCurrentPage] = useState<Page>('dashboard');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [authView, setAuthView] = useState<AuthView>('login');
  const [owner, setOwner] = useState<OwnerSession | null>(null);
  const [registrationStatus, setStatusState] = useState<RegistrationStatus>('NOT_STARTED');
  const [statusDetails, setStatusDetails] = useState<RegistrationStatusResponse | null>(null);

  const [isOnline, setIsOnline] = useState(true);
  const [realtimeConnectionStatus, setRealtimeConnectionStatus] =
    useState<RealtimeConnectionStatus>('DISCONNECTED');
  const [offlineUntil, setOfflineUntil] = useState<Date | null>(null);
  const [offlineReason, setOfflineReason] = useState('');
  const [orderSettings, setOrderSettings] = useState<OrderSettingsResponse | null>(null);
  const [isOrderSettingsLoading, setIsOrderSettingsLoading] = useState(false);
  const [availability, setAvailability] = useState<RestaurantAvailabilityResponse | null>(null);
  const [isAvailabilityLoading, setIsAvailabilityLoading] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'profile' | 'hours' | 'status' | 'account' | 'payouts' | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [newOrderCount, setNewOrderCount] = useState(0);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);

  // Shared Refunds & Complaints State
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [selectedRefundId, setSelectedRefundId] = useState<string | null>(null);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundModalDefaults, setRefundModalDefaults] = useState<RefundModalDefaults | null>(null);
  const [highlightedComplaintId, setHighlightedComplaintId] = useState<string | null>(null);

  const addToast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setToasts((prev) => [...prev, { ...t, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 4500);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  // Dark mode
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Restore offline timer
  useEffect(() => {
    if (offlineUntil) {
      const timer = setInterval(() => {
        if (new Date() >= offlineUntil) {
          setIsOnline(true);
          setOfflineUntil(null);
          setOfflineReason('');
        }
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [offlineUntil]);

  // Restore authenticated session & application status on mount
  useEffect(() => {
    let isMounted = true;

    async function checkSession() {
      try {
        let me;
        try {
          me = await apiGetMe();
        } catch {
          // If access token is expired, attempt refresh via 30-day cookie
          const refresh = await apiRefreshToken().catch(() => null);
          if (refresh?.access_token) {
            me = await apiGetMe().catch(() => null);
          }
        }

        if (!isMounted || !me) {
          if (isMounted) {
            setIsAuthenticated(false);
            setAuthView('login');
          }
          return;
        }

        setOwner({
          id: me.id,
          name: me.name,
          email: me.email,
          phone: me.phone || '',
          profile_image_url: me.profile_image_url ?? null,
        });

        try {
          const statusRes = await apiGetRegistrationStatus();
          if (!isMounted) return;
          setStatusState(statusRes.status);
          setStatusDetails(statusRes);

          if (statusRes.status === 'APPROVED') {
            setIsAuthenticated(true);
            setCurrentPage('dashboard');
          } else if (statusRes.status === 'NOT_STARTED') {
            setIsAuthenticated(false);
            setAuthView('wizard');
          } else {
            setIsAuthenticated(false);
            setAuthView('status');
          }
        } catch {
          // If status fetch fails, keep default wizard if owner is logged in
          if (isMounted) {
            setStatusState('NOT_STARTED');
            setAuthView('wizard');
          }
        }
      } catch {
        if (isMounted) {
          setIsAuthenticated(false);
          setAuthView('login');
        }
      } finally {
        if (isMounted) {
          setIsAuthLoading(false);
        }
      }
    }

    checkSession();

    const handleSessionExpired = () => {
      setIsAuthenticated(false);
      setOwner(null);
      setStatusState('NOT_STARTED');
      setStatusDetails(null);
      setAuthView('login');
      addToast({
        type: 'info',
        title: 'Session Expired',
        message: 'Your session has expired. Please sign in again.',
      });
    };

    window.addEventListener('auth:session_expired', handleSessionExpired);

    return () => {
      isMounted = false;
      window.removeEventListener('auth:session_expired', handleSessionExpired);
    };
  }, [addToast]);

  // Load deliveries from backend REST
  const loadDeliveries = useCallback(async () => {
    try {
      const res = await apiGetDeliveries();
      if (res && Array.isArray(res.deliveries)) {
        const mapped = res.deliveries.map(mapBackendDeliveryToFrontend);
        setDeliveries(mapped);
      }
    } catch (err) {
      console.error("Failed to load deliveries:", err);
    }
  }, []);

  // Load orders with associated delivery details from backend REST
  const loadOrders = useCallback(async () => {
    try {
      const [res, deliveryRes] = await Promise.all([
        apiGetOrders(),
        apiGetDeliveries().catch(() => ({ deliveries: [] as BackendDelivery[], total: 0 })),
      ]);
      if (res && Array.isArray(res.orders)) {
        const deliveriesByOrderId = new Map(
          (deliveryRes.deliveries ?? []).map((delivery) => [delivery.order_id, delivery])
        );
        const mappedDb = res.orders.map((order) =>
          mapBackendOrderToFrontend(order, deliveriesByOrderId.get(order.order_id))
        );
        setOrders((prev) => {
          // Merge mappedDb with any optimistic placed orders that haven't shown up in DB yet (keep for 60s)
          const dbIds = new Set(mappedDb.map((o) => o.id));
          const recentOptimistic = prev.filter(
            (o) => !dbIds.has(o.id) && Date.now() - new Date(o.placedAt).getTime() < 60000
          );
          return [...recentOptimistic, ...mappedDb];
        });
        const newCount = mappedDb.filter((o) => o.status === 'PLACED').length;
        setNewOrderCount((prev) => Math.max(newCount, prev));
      }
      if (deliveryRes && Array.isArray(deliveryRes.deliveries)) {
        setDeliveries(deliveryRes.deliveries.map(mapBackendDeliveryToFrontend));
      }
    } catch (err) {
      console.error("Failed to load orders:", err);
    }
  }, []);

  const loadComplaints = useCallback(async () => {
    try {
      const res = await apiGetComplaints();
      if (res && Array.isArray(res.items)) {
        const seenIds = new Set<number>();
        const uniqueItems = res.items.filter((bc) => {
          if (seenIds.has(bc.complaint_id)) return false;
          seenIds.add(bc.complaint_id);
          return true;
        });

        const mapped: Complaint[] = uniqueItems.map((bc) => {
          const orderIdStr = String(bc.order_id);
          return {
            id: String(bc.complaint_id),
            order_id: orderIdStr,
            orderShortId: `#ORD-${orderIdStr.padStart(4, '0')}`,
            customerName: `Customer #${bc.customer_id}`,
            type: (bc.category as ComplaintType) || 'OTHER',
            description: bc.description,
            status: (bc.status as ComplaintStatus) || 'OPEN',
            createdAt: bc.created_at,
            resolution: bc.resolution_note || bc.rejection_reason || null,
            resolvedAt: bc.resolved_at || (bc.status === 'REJECTED' ? bc.updated_at : null) || null,
          };
        });
        setComplaints(mapped);
      }
    } catch (err) {
      console.error("Failed to load complaints:", err);
    }
  }, []);

  const loadRefunds = useCallback(async () => {
    try {
      const res = await apiGetRefunds({ limit: 100, offset: 0 });

      if (!res || !Array.isArray(res.items)) {
        throw new Error('Invalid refund list response');
      }

      const mapped: Refund[] = res.items.map((refund) => ({
        id: String(refund.refund_id),
        payment_id: '',
        order_id: String(refund.order_id),
        order_short_id: `#ORD-${String(refund.order_id).padStart(4, '0')}`,
        customer_name: 'Customer',
        amount: Number(refund.amount),
        reason: refund.reason || 'Refund request',
        status: refund.status,
        refund_reference: refund.execution_reference || '',
        payment_method: refund.destination_method || '',
        original_amount: 0,
        refund_type: 'PARTIAL',
        created_at: refund.created_at,
        updated_at: refund.updated_at,
        completed_at: refund.completed_at,
        failed_reason: refund.failure_reason || undefined,
        rejection_reason: refund.rejection_reason || undefined,
        complaint_id: refund.complaint_id,
        complaintId: refund.complaint_id
          ? String(refund.complaint_id)
          : null,
      }));

      setRefunds(mapped);
    } catch (err) {
      console.error('Failed to load refunds:', err);
    }
  }, []);

  // Load unread notification count from backend
  const loadUnreadNotificationCount = useCallback(async () => {
    try {
      const res = await apiGetUnreadNotificationCount();
      if (typeof res?.unread_count === 'number') {
        setUnreadNotificationCount(res.unread_count);
      }
    } catch (err) {
      console.warn('Failed to load unread notification count:', err);
    }
  }, []);

  // Update order status with optimistic update and background API synchronization
  const updateOrderStatus = useCallback(async (id: string, status: Order['status']) => {
    const actionApiMap: Partial<Record<Order['status'], (orderId: string | number) => Promise<any>>> = {
      ACCEPTED: apiAcceptOrder,
      REJECTED: apiRejectOrder,
      PREPARING: apiPreparingOrder,
      READY_FOR_PICKUP: apiReadyOrder,
    };

    const labelMap: Record<Order['status'], string> = {
      PLACED: 'Order Placed',
      ACCEPTED: 'Order Accepted',
      PREPARING: 'Preparation Started',
      READY_FOR_PICKUP: 'Ready for Pickup',
      PICKED_UP: 'Picked Up',
      DELIVERED: 'Delivered',
      COMPLETED: 'Completed',
      REJECTED: 'Order Rejected',
      CANCELLED: 'Order Cancelled',
      FAILED: 'Order Failed',
      REFUNDED: 'Order Refunded',
    };

    // 1. Instant Optimistic Update (0ms latency) - moves order card immediately
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        return {
          ...o,
          status,
          timeline: [...o.timeline, { status, timestamp: new Date().toISOString(), label: labelMap[status] || status }],
        };
      })
    );

    const apiFn = actionApiMap[status];
    if (apiFn) {
      try {
        await apiFn(id);
        // 2. Background sync with backend
        void loadOrders();
        return;
      } catch (err) {
        console.error(`Failed to update order ${id} to ${status}:`, err);
        // Rollback on error
        void loadOrders();
        throw err;
      }
    }
  }, [loadOrders]);

  // Sound alert player for incoming order notifications
  const playNotificationSound = useCallback(() => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } catch {
      // Audio playback blocked or unsupported
    }
  }, [soundEnabled]);

  const restaurantId = statusDetails?.restaurant_id;

  // Realtime Gateway Socket.IO connection
  useEffect(() => {
    if (!restaurantId || !isAuthenticated) {
      setRealtimeConnectionStatus('DISCONNECTED');
      return;
    }

    const MANUAL_RETRY_BASE_DELAY_MS = 1000;
    const MANUAL_RETRY_MAX_DELAY_MS = 30000;
    const ERROR_LOG_COOLDOWN_MS = 30000;

    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let manualRetryAttempt = 0;
    let lastErrorLogs: Record<string, { message: string; timestamp: number }> = {};

    const logRateLimitedError = (
      category: 'token' | 'connect_error' | 'join_room',
      message: string
    ) => {
      const now = Date.now();
      const previous = lastErrorLogs[category];

      if (
        previous &&
        previous.message === message &&
        now - previous.timestamp < ERROR_LOG_COOLDOWN_MS
      ) {
        return;
      }

      lastErrorLogs[category] = { message, timestamp: now };
      console.error(message);
    };

    setRealtimeConnectionStatus('CONNECTING');

    // Realtime Gateway URL (port 16005)
    const gatewayUrl =
      process.env.NEXT_PUBLIC_REALTIME_GATEWAY_URL ||
      (typeof window !== 'undefined'
        ? `${window.location.protocol}//${window.location.hostname}:16005`
        : 'http://localhost:16005');

    const socket: Socket = io(gatewayUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30000,
      randomizationFactor: 0.5,
      autoConnect: false,

      auth: async (callback) => {
        try {
          const response = await apiGetRealtimeToken();

          if (disposed) return;

          if (String(response.restaurant_id) !== String(restaurantId)) {
            throw new Error('Restaurant authorization mismatch');
          }

          callback({
            token: response.token,
          });
        } catch (error) {
          if (disposed) return;

          const reason =
            error instanceof Error ? error.message : 'Unknown token error';
          logRateLimitedError(
            'token',
            `Failed to obtain realtime token: ${reason}`
          );
          setRealtimeConnectionStatus('RECONNECTING');

          callback({
            token: '',
          });
        }
      },
    });

    const scheduleReconnect = (initialDelayMs?: number) => {
      if (
        disposed ||
        retryTimer !== null ||
        socket.connected ||
        socket.active
      ) {
        return;
      }

      setRealtimeConnectionStatus('RECONNECTING');

      const baseDelay =
        manualRetryAttempt === 0 && initialDelayMs !== undefined
          ? initialDelayMs
          : MANUAL_RETRY_BASE_DELAY_MS;

      const exponentialDelay = Math.min(
        MANUAL_RETRY_MAX_DELAY_MS,
        baseDelay * Math.pow(2, manualRetryAttempt)
      );

      // Bounded randomized jitter (+/- 25%, clamped to [1000ms, 30000ms])
      const jitterFactor = 0.75 + Math.random() * 0.5;
      const delay = Math.min(
        MANUAL_RETRY_MAX_DELAY_MS,
        Math.max(
          MANUAL_RETRY_BASE_DELAY_MS,
          Math.round(exponentialDelay * jitterFactor)
        )
      );

      manualRetryAttempt += 1;

      retryTimer = setTimeout(() => {
        retryTimer = null;

        if (!disposed && !socket.connected && !socket.active) {
          setRealtimeConnectionStatus('RECONNECTING');
          socket.connect();
        }
      }, delay);
    };

    socket.on('connect', () => {
      if (disposed) return;

      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }

      const connectedSocketId = socket.id;
      console.log('Connected to Realtime Gateway:', connectedSocketId);

      socket.timeout(5000).emit(
        'join_room',
        { room: `restaurant:${restaurantId}` },
        (
          error: Error | null,
          response?: {
            status: string;
            joined?: string;
            message?: string;
          }
        ) => {
          if (
            disposed ||
            !socket.connected ||
            socket.id !== connectedSocketId
          ) {
            return;
          }

          if (error || response?.status !== 'ok') {
            const reason =
              error?.message ||
              response?.message ||
              response?.status ||
              'Unknown room join failure';
            logRateLimitedError(
              'join_room',
              `Failed to join restaurant room: ${reason}`
            );
            setRealtimeConnectionStatus('RECONNECTING');

            socket.disconnect();
            scheduleReconnect();
            return;
          }

          manualRetryAttempt = 0;
          lastErrorLogs = {};

          console.log('Joined authorized restaurant room:', response.joined);
          setRealtimeConnectionStatus('CONNECTED');
          window.dispatchEvent(
            new CustomEvent('restaurant:realtime_ready')
          );

          // Recover updates missed during disconnection
          void loadOrders();
          void loadDeliveries();
        }
      );
    });

    socket.on('disconnect', (reason) => {
      if (disposed) return;

      console.warn('Realtime Gateway disconnected:', reason);
      setRealtimeConnectionStatus('RECONNECTING');

      // Server-initiated disconnection, including token expiry
      if (reason === 'io server disconnect') {
        scheduleReconnect(MANUAL_RETRY_BASE_DELAY_MS);
      }
    });

    socket.on('connect_error', (error) => {
      if (disposed) return;

      const message = error?.message || 'Unknown connection error';
      logRateLimitedError(
        'connect_error',
        `Realtime connection error: ${message}`
      );
      setRealtimeConnectionStatus('RECONNECTING');

      // Retry authentication failures manually.
      // Network failures are handled by Socket.IO.
      if (!socket.active) {
        scheduleReconnect();
      }
    });

    // Listen for incoming order events
    socket.on('order_placed', (orderData) => {
      console.log('New order received live:', orderData);
      // 1. Play alert chime immediately
      playNotificationSound();
      // 2. Increment notification count immediately
      setUnreadNotificationCount((prev) => prev + 1);
      // 3. Dispatch window event so order lists and notification hooks refresh
      window.dispatchEvent(new CustomEvent('restaurant:notification_event', { detail: orderData }));

      // 4. Instant Optimistic UI Update (0ms latency!)
      const rawOrderId = orderData?.order_id || orderData?.id;
      const orderId = rawOrderId ? String(rawOrderId) : '';

      if (orderId) {
        const shortId = `#ORD-${orderId.includes('-') ? orderId.split('-')[0] : orderId.padStart(4, '0')}`;
        const rawItems = Array.isArray(orderData?.items) ? orderData.items : [];
        const optimisticOrder: Order = {
          id: orderId,
          shortId,
          customerName: orderData?.customer_name || (orderData?.customer_id ? `Customer #${orderData.customer_id}` : 'Customer'),
          customerPhone: orderData?.customer_phone || undefined,
          status: 'PLACED',
          items: rawItems.map((it: any, idx: number) => ({
            id: String(it.order_item_id || it.id || idx),
            name: it.name || `Item #${idx + 1}`,
            quantity: Number(it.quantity) || 1,
            price: Number(it.unit_price || it.price) || 0,
          })),
          subtotal: Number(orderData?.subtotal) || Number(orderData?.total_amount) || 0,
          taxes: Number(orderData?.gst_amount) || 0,
          deliveryFee: Number(orderData?.delivery_charge) || 0,
          packagingFee: 0,
          discount: Number(orderData?.discount_amount) || 0,
          total: Number(orderData?.total_amount) || Number(orderData?.total) || 0,
          paymentStatus: 'PENDING',
          paymentMethod: orderData?.payment_method || 'Online Payment',
          placedAt: orderData?.created_at || new Date().toISOString(),
          updatedAt: orderData?.updated_at || new Date().toISOString(),
          timeline: [
            {
              status: 'PLACED',
              timestamp: orderData?.created_at || new Date().toISOString(),
              label: 'Order Placed',
            },
          ],
        };

        // Instantly prepend into orders state so the "New" tab renders it in 0ms!
        setOrders((prev) => {
          if (prev.some((o) => o.id === orderId)) return prev;
          return [optimisticOrder, ...prev];
        });
        setNewOrderCount((prev) => prev + 1);

        // 5. Fast single-order fetch to enrich exact line items and customer details from DB in ~15ms
        apiGetOrder(orderId)
          .then((fullOrder) => {
            if (fullOrder && fullOrder.order_id) {
              const mapped = mapBackendOrderToFrontend(fullOrder);
              setOrders((prev) =>
                prev.map((o) =>
                  o.id === orderId
                    ? {
                      ...mapped,
                      items: mapped.items.length > 0 ? mapped.items : o.items,
                      customerName: mapped.customerName || o.customerName,
                    }
                    : o
                )
              );
            }
          })
          .catch((err) => {
            console.warn('Single-order fast fetch skipped, loadOrders will handle:', err);
          });
      }

      // 6. Background synchronization with backend (non-blocking)
      void loadOrders();
      addToast({
        type: 'success',
        title: '🔔 New Order Received!',
        message: `Order #${orderId || ''} received.`,
      });
    });

    // Listen for order status updates from other clients/customer
    socket.on('order_status_updated', (data) => {
      console.log('Order status update received live:', data);
      const orderId = String(data?.order_id || data?.id || '');
      const rawStatus = (data?.status || '').toUpperCase();
      const statusMap: Record<string, Order['status']> = {
        ORDERED: 'PLACED',
        PLACED: 'PLACED',
        ACCEPTED: 'ACCEPTED',
        PREPARING: 'PREPARING',
        READY_FOR_PICKUP: 'READY_FOR_PICKUP',
        READY: 'READY_FOR_PICKUP',
        PICKED_UP: 'PICKED_UP',
        DELIVERED: 'DELIVERED',
        COMPLETED: 'COMPLETED',
        REJECTED: 'REJECTED',
        CANCELLED: 'CANCELLED',
        FAILED: 'CANCELLED',
        REFUNDED: 'CANCELLED',
      };
      const newStatus = statusMap[rawStatus];
      if (orderId && newStatus) {
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, status: newStatus } : o))
        );
      }
      void loadOrders();
    });

    // Listen for delivery updates
    socket.on('delivery_partner_assigned', (data) => {
      window.dispatchEvent(new CustomEvent('restaurant:notification_event', { detail: data }));
      void loadDeliveries();
      void loadOrders();
    });

    // Listen for rider location updates
    socket.on('rider_location_updated', (data) => {
      if (disposed) return;

      if (!data?.order_id) return;

      window.dispatchEvent(
        new CustomEvent('restaurant:rider_location_updated', {
          detail: {
            order_id: String(data.order_id),
          },
        })
      );
    });

    // Establish connection after registering all event listeners
    socket.connect();

    // Cleanup on unmount, logout or restaurant switch
    return () => {
      disposed = true;

      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }

      socket.removeAllListeners();
      socket.disconnect();
      setRealtimeConnectionStatus('DISCONNECTED');
    };
  }, [
    restaurantId,
    isAuthenticated,
    playNotificationSound,
    setUnreadNotificationCount,
    loadOrders,
    loadDeliveries,
    addToast,
  ]);

  // Synchronize granted Web Push subscriptions and handle SW navigation messages
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!isAuthenticated || registrationStatus !== 'APPROVED') return;

    void syncExistingPushSubscription();

    const params = new URLSearchParams(window.location.search);
    const requestedPage = params.get('page');
    const requestedOrderId = params.get('order_id');
    const validPages: Page[] = [
      'dashboard',
      'orders',
      'menu',
      'delivery',
      'earnings',
      'refunds',
      'analytics',
      'offers',
      'reviews',
      'notifications',
      'settings',
    ];
    if (requestedPage && validPages.includes(requestedPage as Page)) {
      setCurrentPage(requestedPage as Page);
      if (requestedOrderId) {
        setSelectedOrderId(requestedOrderId);
      }
      params.delete('page');
      params.delete('order_id');
      const remaining = params.toString();
      const nextUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }

    if (!('serviceWorker' in navigator)) return;

    const handleSwMessage = (event: MessageEvent) => {
      const payload = event.data as {
        type?: string;
        page?: string;
        orderId?: string | null;
      } | null;
      if (!payload?.type) return;

      if (payload.type === 'PUSH_SUBSCRIPTION_CHANGED') {
        void syncExistingPushSubscription();
        return;
      }

      if (payload.type === 'PUSH_NAVIGATE' && payload.page && validPages.includes(payload.page as Page)) {
        setCurrentPage(payload.page as Page);
        if (payload.orderId) {
          setSelectedOrderId(payload.orderId);
        }
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [isAuthenticated, registrationStatus]);

  // Silent token refresh using backend /api/v1/auth/refresh
  const refreshToken = useCallback(async () => {
    try {
      await apiRefreshToken();
    } catch {
      // ignore
    }
  }, []);

  // Set registration status helper
  const setRegistrationStatus = useCallback((status: RegistrationStatus) => {
    setStatusState(status);
    setStatusDetails((prev) => ({
      ...prev,
      status,
      application_id: prev?.application_id || 'APP-782941',
      restaurant_name: prev?.restaurant_name || 'Vigo Feast Restaurant',
      rejection_reason:
        status === 'REJECTED'
          ? 'FSSAI certificate expired and business PAN name mismatch. Please re-upload verified documents.'
          : undefined,
    }));
    if (status === 'APPROVED') {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('nfd_just_received_approval', 'true');
        try {
          localStorage.removeItem('nfd_approved_banner_dismissed');
        } catch { }
      }
      setIsAuthenticated(true);
      setCurrentPage('dashboard');
    }
  }, []);

  // Step 1: Owner Signup attached to POST /api/v1/auth/register-owner
  const registerOwner = useCallback(
    async (payload: OwnerRegisterRequest) => {
      const res = await apiRegisterOwner(payload);
      const newOwner: OwnerSession = {
        id: res.owner_id,
        name: payload.name,
        email: payload.email,
        phone: payload.phone,
      };
      setOwner(newOwner);
      setStatusState('NOT_STARTED');
      // Auto-login & route straight into Restaurant Registration Wizard
      setAuthView('wizard');
      addToast({
        type: 'success',
        title: 'Account created!',
        message: 'Welcome! Complete your restaurant registration to start receiving orders.',
      });
    },
    [addToast]
  );

  // Step 2: Login attached to backend /api/v1/auth/me & /api/v1/restaurants/registration/status
  const login = useCallback(
    async (statusOverride?: RegistrationStatus) => {
      // 1. Fetch authenticated owner details from backend
      try {
        const me = await apiGetMe();
        setOwner({
          id: me.id,
          name: me.name,
          email: me.email,
          phone: me.phone || '',
          profile_image_url: me.profile_image_url ?? null,
        });
      } catch {
        // ignore if not yet available
      }

      // 2. Fetch real registration application status from backend
      let realStatus: RegistrationStatus = 'NOT_STARTED';
      let realDetails: RegistrationStatusResponse | null = null;
      try {
        realDetails = await apiGetRegistrationStatus();
        realStatus = realDetails.status;
      } catch {
        // if no application found yet
      }

      const effectiveStatus = statusOverride ?? realStatus;

      setStatusState(effectiveStatus);
      setStatusDetails(realDetails || { status: effectiveStatus });

      if (effectiveStatus === 'APPROVED') {
        setIsAuthenticated(true);
        setCurrentPage('dashboard');
        addToast({
          type: 'success',
          title: 'Welcome back!',
          message: 'Logged in to Vigo Feast Partner Dashboard',
        });
      } else if (effectiveStatus === 'NOT_STARTED') {
        setIsAuthenticated(false);
        setAuthView('wizard');
      } else {
        // SUBMITTED, UNDER_REVIEW, or REJECTED
        setIsAuthenticated(false);
        setAuthView('status');
      }
    },
    [addToast]
  );

  // Transition from APPROVED status card to full Dashboard
  const enterDashboard = useCallback(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('nfd_dashboard_entered', 'true');
      sessionStorage.setItem('nfd_just_received_approval', 'true');
    }
    setIsAuthenticated(true);
    setCurrentPage('dashboard');
    addToast({
      type: 'success',
      title: 'Welcome to Vigo Feast Partner!',
      message: 'Your restaurant has been verified.',
    });
  }, [addToast]);

  // Step 3: Logout attached to POST /api/v1/auth/logout
  const logout = useCallback(async () => {
    // Unsubscribe active browser push token before revoking auth credentials
    await Promise.race([
      unsubscribeFromWebPush().catch(() => false),
      new Promise<void>((resolve) => setTimeout(resolve, 600)),
    ]);

    // Optimistic UI clear - immediately return to login view
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('nfd_dashboard_entered');
      sessionStorage.removeItem('nfd_access_token');
    }
    setIsAuthenticated(false);
    setOwner(null);
    setStatusState('NOT_STARTED');
    setStatusDetails(null);
    setAuthView('login');
    addToast({
      type: 'info',
      title: 'Logged out',
      message: 'You have been safely signed out.',
    });

    // Fire backend session revocation
    try {
      await apiLogout();
    } catch {
      // ignore
    }
  }, [addToast]);

  // Step 4: Submit Registration Wizard attached to POST /api/v1/restaurants/registration/submit
  const submitRegistration = useCallback(
    async (payload: RegistrationSubmitRequest) => {
      const res = await apiSubmitRegistration(payload);

      let realDetails: RegistrationStatusResponse | null = null;
      try {
        realDetails = await apiGetRegistrationStatus();
      } catch {
        // fallback
      }

      setStatusState('SUBMITTED');
      setStatusDetails(
        realDetails || {
          status: 'SUBMITTED',
          application_id: res.application_id,
          restaurant_id: res.restaurant_id,
          restaurant_name: payload.restaurant.name,
          submitted_at: new Date().toISOString(),
        }
      );
      setAuthView('status');
      addToast({
        type: 'success',
        title: 'Registration Submitted',
        message: 'Your restaurant registration was submitted for verification.',
      });
    },
    [addToast]
  );

  const loadAvailability = useCallback(async (): Promise<RestaurantAvailabilityResponse | null> => {
    setIsAvailabilityLoading(true);
    try {
      const data = await apiGetRestaurantAvailability();
      setAvailability(data);
      setIsOnline(data.is_accepting_orders);
      if (data.is_paused) {
        setOfflineUntil(data.paused_until ? new Date(data.paused_until) : null);
        setOfflineReason(data.reason);
      } else {
        setOfflineUntil(null);
        setOfflineReason(data.status === 'OFFLINE' ? data.reason : '');
      }
      return data;
    } catch (err) {
      console.warn('Could not load restaurant availability:', err);
      return null;
    } finally {
      setIsAvailabilityLoading(false);
    }
  }, []);

  const loadOrderSettings = useCallback(async (): Promise<OrderSettingsResponse | null> => {
    setIsOrderSettingsLoading(true);
    try {
      const data = await apiGetOrderSettings();
      setOrderSettings(data);
      void loadAvailability();
      return data;
    } catch (err) {
      console.warn('Could not load order settings:', err);
      return null;
    } finally {
      setIsOrderSettingsLoading(false);
    }
  }, [loadAvailability]);

  const pauseOnlineOrders = useCallback(
    async (payload: PauseOrdersInput): Promise<boolean> => {
      setIsOrderSettingsLoading(true);
      try {
        const data = await apiPauseOrders(payload);
        setOrderSettings(data);
        await loadAvailability();
        addToast({
          type: 'info',
          title: 'Orders Paused',
          message: payload.reason || 'Online ordering is temporarily paused.',
        });
        return true;
      } catch (err: any) {
        addToast({
          type: 'error',
          title: 'Pause Failed',
          message: err?.message || 'Could not pause orders.',
        });
        return false;
      } finally {
        setIsOrderSettingsLoading(false);
      }
    },
    [addToast, loadAvailability]
  );

  const resumeOnlineOrders = useCallback(async (): Promise<boolean> => {
    setIsOrderSettingsLoading(true);
    try {
      const data = await apiResumeOrders();
      setOrderSettings(data);
      const avail = await loadAvailability();
      const isAccepting = avail?.is_accepting_orders ?? false;
      addToast({
        type: isAccepting ? 'success' : 'info',
        title: isAccepting ? 'Orders Resumed' : 'Pause Lifted',
        message: isAccepting
          ? 'You are now accepting online orders.'
          : 'Pause cleared, but store is currently offline based on schedule.',
      });
      return true;
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Resume Failed',
        message: err?.message || 'Could not resume orders.',
      });
      return false;
    } finally {
      setIsOrderSettingsLoading(false);
    }
  }, [addToast, loadAvailability]);


  const toggleOnline = useCallback(() => {
    if (orderSettings?.is_paused) {
      void resumeOnlineOrders();
    } else {
      // Toggle pause: compute 60 min by default if clicked directly
      const now = new Date();
      const until = new Date(now.getTime() + 60 * 60 * 1000);
      void pauseOnlineOrders({ reason: offlineReason || null, paused_until: until.toISOString() });
    }
  }, [orderSettings, offlineReason, resumeOnlineOrders, pauseOnlineOrders]);

  const goOfflineFor = useCallback(
    (minutes: number) => {
      const now = new Date();
      let paused_until: string;
      if (minutes === 0) {
        // Rest of day in IST
        const formatter = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Kolkata',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        });
        const istDateStr = formatter.format(now);
        paused_until = `${istDateStr}T23:59:59+05:30`;
      } else {
        const targetDate = new Date(now.getTime() + minutes * 60 * 1000);
        const istOffsetMs = 5.5 * 60 * 60 * 1000;
        const istTime = new Date(targetDate.getTime() + istOffsetMs);
        const pad = (n: number) => String(n).padStart(2, '0');
        const y = istTime.getUTCFullYear();
        const m = pad(istTime.getUTCMonth() + 1);
        const d = pad(istTime.getUTCDate());
        const h = pad(istTime.getUTCHours());
        const min = pad(istTime.getUTCMinutes());
        const s = pad(istTime.getUTCSeconds());
        paused_until = `${y}-${m}-${d}T${h}:${min}:${s}+05:30`;
      }
      void pauseOnlineOrders({ reason: offlineReason || null, paused_until });
    },
    [offlineReason, pauseOnlineOrders]
  );

  const addOrder = useCallback((o: Order) => {
    setOrders((prev) => [o, ...prev]);
  }, []);



  const updateMenuItem = useCallback(async (id: string, updates: Partial<MenuItem>): Promise<MenuItem | void> => {
    try {
      let categoryId = updates.category_id;
      if (!categoryId && updates.category) {
        const found = categories.find(
          (c) => c.name.trim().toLowerCase() === updates.category!.trim().toLowerCase()
        );
        if (found) categoryId = found.id;
      }

      const payload: MenuItemUpdateRequest = {};
      if (categoryId) payload.category_id = categoryId;
      if (updates.category) payload.category_name = updates.category;
      if (updates.name !== undefined) payload.name = updates.name;
      if (updates.description !== undefined) payload.description = updates.description;
      if (updates.price !== undefined) payload.base_price = updates.price;
      if (updates.foodType !== undefined) payload.food_type = updates.foodType;
      if (updates.prepTime !== undefined) payload.preparation_time_minutes = updates.prepTime;

      // Support local optimistic-only updates (e.g. toggling availability or syncing updated images)
      if (Object.keys(payload).length === 0) {
        setMenuItems((prev) =>
          prev.map((m) => {
            if (m.id !== id) return m;
            const next = { ...m, ...updates };
            if (updates.images !== undefined) {
              const coverUrl = updates.images[0]?.image_url;
              next.image = coverUrl || 'placeholder';
              next.image_url = coverUrl;
            }
            return next;
          })
        );
        return;
      }

      const response = await apiUpdateMenuItem(id, payload);

      const catMap = new Map(categories.map((c) => [c.id, c.name]));
      const resolvedCategory = catMap.get(response.category_id) || updates.category || 'Uncategorized';

      setMenuItems((prev) =>
        prev.map((m) =>
          m.id === id
            ? (() => {
              const nextImages = updates.images ?? normalizeMenuItemImages(response);
              const resolvedCover = nextImages[0]?.image_url || response.image_url || updates.image_url || m.image_url;
              return {
                ...m,
                ...updates,
                name: response.name,
                description: response.description || '',
                price: Number(response.base_price),
                category: resolvedCategory,
                category_id: response.category_id,
                prepTime: response.preparation_time_minutes,
                foodType: (response.food_type as any) || m.foodType,
                images: nextImages.length > 0 ? nextImages : m.images,
                image: updates.images !== undefined ? (nextImages[0]?.image_url || 'placeholder') : (resolvedCover || m.image),
                image_url: updates.images !== undefined ? nextImages[0]?.image_url : resolvedCover,
              };
            })()
            : m
        )
      );
    } catch (err) {
      console.error('Failed to update menu item in database:', err);
      throw err;
    }
  }, [categories]);

  const removeMenuItem = useCallback(async (id: string): Promise<DeleteMenuItemResponse> => {
    try {
      const response = await apiDeleteMenuItem(id);
      setMenuItems((prev) => prev.filter((item) => item.id !== id));
      return response;
    } catch (err) {
      console.error('Failed to delete menu item from database:', err);
      throw err;
    }
  }, []);

  const updateMenuItemAvailability = useCallback(async (id: string, availability: ItemAvailability): Promise<MenuItem> => {
    const response = await apiUpdateMenuItemAvailability(id, availability as MenuItemAvailability);
    const resolvedAvailability = (response.availability_status as ItemAvailability) || availability;
    setMenuItems((prev) => prev.map((item) => (item.id === id ? { ...item, availability: resolvedAvailability } : item)));

    const existing = menuItems.find((m) => m.id === id);
    if (existing) {
      return { ...existing, availability: resolvedAvailability };
    }
    return {
      ...mapBackendMenuItemToFrontend(response, ''),
      availability: resolvedAvailability,
    };
  }, [menuItems]);

  const reorderCategories = useCallback((newOrder: Category[]) => {
    setCategories(newOrder);
  }, []);

  const addMenuItem = useCallback((item: MenuItem) => {
    setMenuItems((prev) => [item, ...prev]);
  }, []);

  const loadMenuItems = useCallback(async () => {
    try {
      const apiItems = await apiGetMenuItems();
      if (Array.isArray(apiItems)) {
        const catMap = new Map(categories.map((c) => [c.id, c.name]));
        const mappedDb: MenuItem[] = apiItems.map((it) =>
          mapBackendMenuItemToFrontend(it, catMap.get(it.category_id) || 'Uncategorized')
        );
        setMenuItems(mappedDb);
      }
    } catch {
      // Keep existing menu items if backend is not reachable yet
    }
  }, [categories]);

  // Fetch categories and items from backend database for the authenticated owner's restaurant
  const loadCategories = useCallback(async () => {
    try {
      const [apiCats, apiItems] = await Promise.all([
        apiGetCategories().catch(() => [] as CategoryResponse[]),
        apiGetMenuItems().catch(() => [] as MenuItemResponse[]),
      ]);

      const catMap = new Map((apiCats || []).map((c) => [c.id, c.name]));
      const mappedDb: MenuItem[] = (apiItems || []).map((it) =>
        mapBackendMenuItemToFrontend(it, catMap.get(it.category_id) || 'Uncategorized')
      );

      setCategories(
        (apiCats || []).map((c) => ({
          id: c.id,
          name: c.name,
          visible: c.is_active,
          itemCount: mappedDb.filter(
            (item) => item.category.toLowerCase() === c.name.toLowerCase()
          ).length,
        }))
      );

      setMenuItems(mappedDb);
    } catch {
      // Keep existing categories if database is not reachable yet
    }
  }, []);

  const createMenuItem = useCallback(
    async (payload: MenuItemCreateRequest): Promise<MenuItem> => {
      const res = await apiCreateMenuItem(payload);
      const matchedCategory = categories.find((c) => c.id === res.category_id);
      const newItem = mapBackendMenuItemToFrontend(
        res,
        matchedCategory?.name || payload.category_name || 'Main Course'
      );

      setMenuItems((prev) => [newItem, ...prev]);
      return newItem;
    },
    [categories]
  );

  // Keep category item counts synchronized when items are added, edited, or deleted
  useEffect(() => {
    setCategories((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((cat) => {
        const count = menuItems.filter(
          (item) =>
            (item.category_id && item.category_id === cat.id) ||
            item.category.trim().toLowerCase() === cat.name.trim().toLowerCase()
        ).length;
        if (count !== cat.itemCount) {
          changed = true;
          return { ...cat, itemCount: count };
        }
        return cat;
      });
      return changed ? next : prev;
    });
  }, [menuItems]);

  const categoriesRef = useRef<Category[]>(categories);
  categoriesRef.current = categories;
  const menuItemsRef = useRef<MenuItem[]>(menuItems);
  menuItemsRef.current = menuItems;

  const loadOffers = useCallback(async () => {
    try {
      const categoryMap: Record<string, string> = {};
      categoriesRef.current.forEach((c) => {
        categoryMap[c.id] = c.name;
      });
      const itemMap: Record<string, string> = {};
      menuItemsRef.current.forEach((m) => {
        itemMap[m.id] = m.name;
      });

      const res = await apiGetOffers();
      if (res && Array.isArray(res.offers)) {
        const mapped = res.offers.map((bo) =>
          mapBackendOfferToFrontend(bo, categoryMap, itemMap)
        );
        setOffers(mapped);
      }
    } catch (err) {
      console.warn('Failed to load offers in AppContext:', err);
    }
  }, []);

  const viewOrder = useCallback((id: string) => {
    setSelectedOrderId(id);
    setCurrentPage('orders');
  }, []);

  const openRefundModal = useCallback((defaults?: RefundModalDefaults) => {
    setRefundModalDefaults(defaults || null);
    setRefundModalOpen(true);
  }, []);

  const closeRefundModal = useCallback(() => {
    setRefundModalOpen(false);
    setRefundModalDefaults(null);
  }, []);

  useEffect(() => {
    const handleComplaintStatusChanged = () => {
      void loadComplaints();
    };

    window.addEventListener(
      "complaint-status-changed",
      handleComplaintStatusChanged
    );

    return () => {
      window.removeEventListener(
        "complaint-status-changed",
        handleComplaintStatusChanged
      );
    };
  }, [loadComplaints]);

  const updateComplaint = useCallback(
    async (id: string, updates: Partial<Complaint>) => {
      // Optimistically update local state
      setComplaints((prev) =>
        prev.map((c) => (c.id === id ? { ...c, ...updates } : c))
      );

      try {
        if (updates.status && ['UNDER_REVIEW', 'RESOLVED', 'REJECTED'].includes(updates.status)) {
          await apiUpdateComplaintStatus(id, {
            status: updates.status as 'UNDER_REVIEW' | 'RESOLVED' | 'REJECTED',
            note: updates.resolution || undefined,
          });
          await loadComplaints();
        }
      } catch (err) {
        console.error(`Failed to update complaint ${id}:`, err);
        await loadComplaints();
        throw err;
      }
    },
    [loadComplaints]
  );

  const addNotification = useCallback(
    (n: { type: string; title: string; message: string }) => {
      setUnreadNotificationCount((p) => p + 1);
      addToast({ type: 'info', title: n.title, message: n.message });
    },
    [addToast]
  );

  const createRefund = useCallback(
    async ({
      orderId,
      amount,
      reason,
      reasonNote,
      complaintId,
    }: {
      orderId: string;
      amount: number;
      reason: string;
      reasonNote?: string;
      refundType: 'FULL' | 'PARTIAL';
      complaintId?: string;
      complaintResolution?: string;
    }) => {
      if (!complaintId) {
        throw new Error('A resolved complaint ID is required to create a refund.');
      }
      const combinedReason = [reason.trim(), reasonNote?.trim()]
        .filter(Boolean)
        .join(' — ')
        .slice(0, 255);

      const res = await apiSubmitRefundRequest({
        order_id: Number(String(orderId).replace(/\D/g, '')),
        complaint_id: Number(complaintId),
        amount,
        reason: combinedReason,
        destination_method: 'ORIGINAL_PAYMENT_METHOD',
        idempotency_key: crypto.randomUUID(),
      });

      await loadRefunds();
      return res;
    },
    [loadRefunds]
  );

  const retryRefund = useCallback(
    (_refundId: string) => {
      addToast({
        type: 'warning',
        title: 'Retry Unavailable',
        message: 'Refund execution integration is not available. Real payment gateway re-execution cannot be triggered.',
      });
    },
    [addToast]
  );

  const viewRefund = useCallback((refundId: string) => {
    setSelectedRefundId(refundId);
    setCurrentPage('refunds');
  }, []);

  const viewComplaint = useCallback((complaintId: string) => {
    setHighlightedComplaintId(complaintId);
    setCurrentPage('reviews');
  }, []);

  // Computed totals for statistics
  const completedRefundsTotal = useMemo(
    () =>
      refunds
        .filter((r) => r.status === 'COMPLETED')
        .reduce((sum, r) => sum + Number(r.amount || 0), 0),
    [refunds]
  );

  const pendingRefundsCount = useMemo(
    () => refunds.filter((r) => r.status === 'PENDING').length,
    [refunds]
  );

  const failedRefundsCount = useMemo(
    () => refunds.filter((r) => r.status === 'FAILED').length,
    [refunds]
  );

  useEffect(() => {
    if (isAuthenticated) {
      void loadCategories();
      void loadOrders();
      void loadDeliveries();
      void loadComplaints();
      void loadRefunds();
      void loadOrderSettings();
      void loadAvailability();
      void loadOffers();
    }
  }, [
    isAuthenticated,
    loadCategories,
    loadOrders,
    loadDeliveries,
    loadComplaints,
    loadRefunds,
    loadOrderSettings,
    loadAvailability,
    loadOffers,
  ]);

  // Boundary timer: automatically refetch when next_change_at boundary occurs
  useEffect(() => {
    if (!availability?.next_change_at) return;
    const changeTime = new Date(availability.next_change_at).getTime();
    const delay = changeTime - Date.now() + 1000; // 1s buffer
    if (delay <= 0) {
      void loadAvailability();
      return;
    }
    if (delay < 24 * 60 * 60 * 1000) {
      const timer = setTimeout(() => {
        void loadAvailability();
      }, delay);
      return () => clearTimeout(timer);
    }
  }, [availability?.next_change_at, loadAvailability]);

  // Periodic poll fallback every 60 seconds
  useEffect(() => {
    if (!isAuthenticated) return;
    const interval = setInterval(() => {
      void loadAvailability();
    }, 60000);
    return () => clearInterval(interval);
  }, [isAuthenticated, loadAvailability]);

  // Refresh on window focus
  useEffect(() => {
    if (!isAuthenticated) return;
    const onFocus = () => {
      void loadAvailability();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [isAuthenticated, loadAvailability]);


  const addCategory = useCallback(
    async (name: string, visible: boolean = true): Promise<Category> => {
      const trimmed = name.trim();
      if (!trimmed) {
        throw new Error('Category name cannot be empty');
      }

      // POST /menu/categories sends ONLY { "name": trimmed } - backend derives restaurant from session
      const res = await apiCreateCategory({ name: trimmed });
      const newCat: Category = {
        id: res.id,
        name: res.name,
        visible: res.is_active,
        itemCount: 0,
      };

      setCategories((prev) => {
        const exists = prev.some(
          (c) => c.id === newCat.id || c.name.toLowerCase() === newCat.name.toLowerCase()
        );
        if (exists) return prev;
        return [...prev, newCat];
      });

      return newCat;
    },
    []
  );

  const deleteCategory = useCallback(async (id: string): Promise<void> => {
    try {
      await apiDeleteCategory(id);
      setCategories((prev) => prev.filter((c) => c.id !== id));
      setMenuItems((prev) => prev.filter((m) => m.category_id !== id));
    } catch (err) {
      console.error('Failed to delete category:', err);
      throw err;
    }
  }, []);

  const toggleCategoryVisible = useCallback(async (id: string): Promise<void> => {
    const targetCat = categoriesRef.current.find((c) => c.id === id);
    if (!targetCat) return;

    const nextVisible = !targetCat.visible;
    const targetAvailability: ItemAvailability = nextVisible ? 'AVAILABLE' : 'TEMP_UNAVAILABLE';

    const matchesCategory = (item: MenuItem) =>
      (item.category_id && item.category_id === targetCat.id) ||
      item.category.trim().toLowerCase() === targetCat.name.trim().toLowerCase();

    const previousItemAvailability = new Map<string, ItemAvailability>();
    for (const item of menuItemsRef.current) {
      if (matchesCategory(item)) {
        previousItemAvailability.set(item.id, item.availability);
      }
    }

    // Optimistic update for category visibility and all items in that category
    setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, visible: nextVisible } : c)));
    setMenuItems((prev) =>
      prev.map((item) => (matchesCategory(item) ? { ...item, availability: targetAvailability } : item))
    );

    try {
      const response = await apiUpdateCategoryAvailability(id, nextVisible);
      const syncedAvailability = (response.availability_status as ItemAvailability) || targetAvailability;
      setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, visible: response.is_active } : c)));
      setMenuItems((prev) =>
        prev.map((item) => (matchesCategory(item) ? { ...item, availability: syncedAvailability } : item))
      );
    } catch (err) {
      // Roll back optimistic state on API error
      setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, visible: targetCat.visible } : c)));
      setMenuItems((prev) =>
        prev.map((item) =>
          previousItemAvailability.has(item.id)
            ? { ...item, availability: previousItemAvailability.get(item.id)! }
            : item
        )
      );
      console.error('Failed to update category availability:', err);
      throw err;
    }
  }, []);

  const toggleDarkMode = useCallback(() => setDarkMode((p) => !p), []);
  const toggleSound = useCallback(() => setSoundEnabled((p) => !p), []);
  const clearNewOrderCount = useCallback(() => setNewOrderCount(0), []);

  const setPage = useCallback((p: Page) => {
    setCurrentPage(p);
    if (p === 'orders') setNewOrderCount(0);
  }, []);

  return (
    <AppContext.Provider
      value={{
        currentPage,
        setPage,
        isAuthenticated,
        isAuthLoading,
        authView,
        setAuthView,
        owner,
        registrationStatus,
        statusDetails,
        setRegistrationStatus,
        login,
        enterDashboard,
        logout,
        registerOwner,
        submitRegistration,
        refreshToken,
        isOnline,
        realtimeConnectionStatus,
        toggleOnline,
        goOfflineFor,
        offlineUntil,
        offlineReason,
        setOfflineReason,
        orderSettings,
        isOrderSettingsLoading,
        loadOrderSettings,
        availability,
        isAvailabilityLoading,
        loadAvailability,
        pauseOnlineOrders,
        resumeOnlineOrders,
        settingsInitialTab,
        setSettingsInitialTab,
        darkMode,
        toggleDarkMode,
        orders,
        loadOrders,
        deliveries,
        loadDeliveries,
        addOrder,
        updateOrderStatus,
        selectedOrderId,
        setSelectedOrderId,
        viewOrder,
        menuItems,
        updateMenuItem,
        removeMenuItem,
        updateMenuItemAvailability,
        addMenuItem,
        createMenuItem,
        loadMenuItems,
        offers,
        setOffers,
        loadOffers,
        categories,
        loadCategories,
        reorderCategories,
        addCategory,
        deleteCategory,
        toggleCategoryVisible,
        toasts,
        addToast,
        removeToast,
        soundEnabled,
        toggleSound,
        newOrderCount,
        clearNewOrderCount,
        unreadNotificationCount,
        setUnreadNotificationCount,
        loadUnreadNotificationCount,
        addNotification,
        // Shared Refunds & Complaints State
        refunds,
        setRefunds,
        complaints,
        setComplaints,
        loadComplaints,
        loadRefunds,
        selectedRefundId,
        setSelectedRefundId,
        refundModalOpen,
        refundModalDefaults,
        openRefundModal,
        closeRefundModal,
        createRefund,
        retryRefund,
        viewRefund,
        viewComplaint,
        highlightedComplaintId,
        setHighlightedComplaintId,
        updateComplaint,
        completedRefundsTotal,
        pendingRefundsCount,
        failedRefundsCount,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
