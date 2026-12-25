import type {
  AuthSession,
  BuyerAddress,
  CartSummary,
  Category,
  EmergencyAlert,
  EmergencyResponse,
  InventoryImportSummary,
  NotificationItem,
  Order,
  OrderDeliveryTracking,
  OrderInvoice,
  OrderStatus,
  PaginatedResult,
  PartFinderResult,
  Product,
  RankedSellerOffer,
  RfqQuote,
  RfqRequest,
  SellerListing,
  SellerProfile,
  SellerTeamInvitation,
  SellerTeamMember,
  UpdateDeliveryTrackingInput,
} from './types.ts';
import type {
  CartAddInput,
  CheckoutInput,
  CreateEmergencyAlertInput,
  CreateEmergencyResponseInput,
  CreateProductInput,
  CreateRfqInput,
  CreateRfqQuoteInput,
  RegisterInput,
  UpsertListingInput,
} from './validation.ts';

export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: Record<string, string>;

  constructor(status: number, code: string, message: string, details?: Record<string, string>) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiClientConfig {
  baseUrl: string;
  getToken?: () => string | null;
  onUnauthorized?: () => void;
}

export class FacMartApiClient {
  private baseUrl: string;
  private getToken: () => string | null;
  private onUnauthorized?: () => void;
  private readCache = new Map<string, { expiresAt: number; value: unknown }>();
  private inFlightGets = new Map<string, Promise<unknown>>();

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.getToken = config.getToken ?? (() => null);
    this.onUnauthorized = config.onUnauthorized;
  }

  clearCache(): void {
    this.readCache.clear();
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const method = (init.method ?? 'GET').toUpperCase();
    if (method !== 'GET') {
      this.readCache.clear();
    }
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    const token = this.getToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    const text = await res.text();
    const parsed = text ? JSON.parse(text) : null;

    if (!res.ok) {
      if (res.status === 401 && this.onUnauthorized) {
        this.onUnauthorized();
      }
      const err = parsed?.error;
      throw new ApiClientError(
        res.status,
        err?.code ?? 'API_ERROR',
        err?.message ?? `Request failed (${res.status})`,
        err?.details
      );
    }
    return parsed as T;
  }

  private cachedGet<T>(path: string, ttlMs: number): Promise<T> {
    const now = Date.now();
    const cached = this.readCache.get(path);
    if (cached && cached.expiresAt > now) {
      return Promise.resolve(cached.value as T);
    }
    const pending = this.inFlightGets.get(path);
    if (pending) {
      return pending as Promise<T>;
    }
    const promise = this.request<T>(path)
      .then((value) => {
        if (this.readCache.size > 80) {
          const oldestKey = this.readCache.keys().next().value;
          if (oldestKey) this.readCache.delete(oldestKey);
        }
        this.readCache.set(path, { expiresAt: Date.now() + ttlMs, value });
        return value;
      })
      .finally(() => {
        this.inFlightGets.delete(path);
      });
    this.inFlightGets.set(path, promise);
    return promise;
  }

  private query(params: Record<string, string | number | boolean | undefined | null>): string {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    const str = qs.toString();
    return str ? `?${str}` : '';
  }

  // Health / runtime capabilities
  health(): Promise<{
    status: string;
    service: string;
    environment?: string;
    demoMode?: boolean;
    googleMapsApiKey?: string | null;
    database: string;
    pendingJobs: number;
    timestamp: string;
  }> {
    return this.request('/health');
  }

  // Auth
  register(input: RegisterInput): Promise<AuthSession> {
    return this.request('/api/auth/register', { method: 'POST', body: JSON.stringify(input) });
  }

  login(input: { email?: string; identifier?: string; password: string }): Promise<AuthSession> {
    return this.request('/api/auth/login', { method: 'POST', body: JSON.stringify(input) });
  }

  requestLoginOtp(input: {
    phone: string;
    role?: 'customer' | 'seller';
  }): Promise<{ sent: boolean; phone: string; expiresInSeconds: number; devOtp?: string }> {
    return this.request('/api/auth/otp/request', { method: 'POST', body: JSON.stringify(input) });
  }

  verifyLoginOtp(input: { phone: string; otp: string }): Promise<AuthSession> {
    return this.request('/api/auth/otp/verify', { method: 'POST', body: JSON.stringify(input) });
  }

  forgotPassword(input: {
    identifier: string;
  }): Promise<{ sent: boolean; expiresInSeconds: number; devOtp?: string }> {
    return this.request('/api/auth/password/forgot', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  resetPassword(input: {
    identifier: string;
    otp: string;
    newPassword: string;
  }): Promise<{ ok: boolean }> {
    return this.request('/api/auth/password/reset', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  me(): Promise<Omit<AuthSession, 'accessToken' | 'refreshToken' | 'expiresInSeconds'>> {
    return this.request('/api/auth/me');
  }

  // Catalog & Part Finder
  getCategories(): Promise<{ items: Category[] }> {
    return this.cachedGet('/api/categories', 5 * 60_000);
  }

  searchProducts(params: {
    q?: string;
    categoryId?: string;
    brand?: string;
    location?: string;
    minPricePaise?: number;
    maxPricePaise?: number;
    lat?: number;
    lng?: number;
    radiusKm?: number;
    limit?: number;
    offset?: number;
  }): Promise<
    PaginatedResult<
      Product & {
        lowestPricePaise: number | null;
        lowestListingId?: string | null;
        lowestMinOrderQty?: number | null;
        offerCount: number;
      }
    >
  > {
    return this.cachedGet(`/api/products${this.query(params)}`, 15_000);
  }

  getProductDetail(
    productId: string,
    params?: { qty?: number; lat?: number; lng?: number }
  ): Promise<{ product: Product; offers: RankedSellerOffer[] }> {
    return this.cachedGet(
      `/api/products/${encodeURIComponent(productId)}${this.query(params ?? {})}`,
      15_000
    );
  }

  createProduct(input: CreateProductInput): Promise<{ product: Product }> {
    return this.request('/api/products', { method: 'POST', body: JSON.stringify(input) });
  }

  uploadImage(imageBase64: string): Promise<{
    filename: string;
    mimeType: string;
    urlPath: string;
    sizeBytes: number;
  }> {
    return this.request('/api/uploads/image', {
      method: 'POST',
      body: JSON.stringify({ imageBase64 }),
    });
  }

  partFinder(params: {
    machineModel?: string;
    oemCode?: string;
    keyword?: string;
    categoryId?: string;
  }): Promise<{ items: PartFinderResult[] }> {
    return this.request(`/api/part-finder${this.query(params)}`);
  }

  // Geo supplier discovery
  discoverSuppliers(params: {
    lat: number;
    lng: number;
    radiusKm?: number;
    sellerType?: string;
    supportsEmergency?: boolean;
  }): Promise<{ items: Array<SellerProfile & { distanceKm: number; activeListingCount: number }> }> {
    return this.request(`/api/suppliers/nearby${this.query(params)}`);
  }

  // Seller Inventory
  getMyListings(): Promise<{ items: Array<SellerListing & { productName: string; sku: string }> }> {
    return this.request('/api/seller/listings');
  }

  updateSellerProfile(input: {
    businessName?: string;
    sellerType?: 'local_shop' | 'industrial_supplier' | 'repair_shop' | 'factory_store';
    gstNumber?: string | null;
    address?: string;
    city?: string;
    pincode?: string;
    supportsEmergency?: boolean;
  }): Promise<{ sellerProfile: SellerProfile }> {
    return this.request('/api/seller/profile', {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  getSellerTeam(): Promise<{ members: SellerTeamMember[]; invitations: SellerTeamInvitation[] }> {
    return this.request('/api/seller/team');
  }

  createSellerTeamInvitation(input: {
    name: string;
    email: string;
    phone: string;
    canManageInventory?: boolean;
    canManageEmergency?: boolean;
    canManageOrders?: boolean;
  }): Promise<{ inviteToken: string; expiresAt: number }> {
    return this.request('/api/seller/team/invitations', { method: 'POST', body: JSON.stringify(input) });
  }

  updateSellerTeamMemberStatus(memberId: string, enabled: boolean): Promise<{ ok: boolean; status: string }> {
    return this.request(`/api/seller/team/${encodeURIComponent(memberId)}/status`, {
      method: 'PATCH', body: JSON.stringify({ enabled }),
    });
  }

  acceptSellerTeamInvitation(input: { inviteToken: string; password: string }): Promise<AuthSession> {
    return this.request('/api/seller/team/accept', { method: 'POST', body: JSON.stringify(input) });
  }

  upsertListing(input: UpsertListingInput): Promise<{ listing: SellerListing }> {
    return this.request('/api/seller/listings', { method: 'POST', body: JSON.stringify(input) });
  }

  importInventoryCsv(csvText: string): Promise<InventoryImportSummary> {
    return this.request('/api/seller/inventory/import', {
      method: 'POST',
      body: JSON.stringify({ csvText }),
    });
  }

  importFactorySurplusCsv(csvText: string): Promise<InventoryImportSummary> {
    return this.request('/api/factory/surplus/import', {
      method: 'POST',
      body: JSON.stringify({ csvText }),
    });
  }

  // Cart & Checkout
  getCart(): Promise<CartSummary> {
    return this.request('/api/cart');
  }

  addToCart(input: CartAddInput): Promise<CartSummary> {
    return this.request('/api/cart/items', { method: 'POST', body: JSON.stringify(input) });
  }

  updateCartItem(itemId: string, quantity: number): Promise<CartSummary> {
    return this.request(`/api/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    });
  }

  removeCartItem(itemId: string): Promise<CartSummary> {
    return this.request(`/api/cart/items/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
  }

  checkout(input: CheckoutInput): Promise<{
    orders: Order[];
    paymentIntent: { reference: string; amountPaise: number };
  }> {
    return this.request('/api/checkout', { method: 'POST', body: JSON.stringify(input) });
  }

  confirmDemoPayment(input: {
    paymentReference: string;
    status: 'paid' | 'failed';
  }): Promise<{ orders: Order[] }> {
    return this.request('/api/payments/demo-confirm', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  // Addresses
  listAddresses(): Promise<{ items: BuyerAddress[] }> {
    return this.request('/api/addresses');
  }

  createAddress(input: {
    label: string;
    recipientName: string;
    phone: string;
    addressLine: string;
    city: string;
    pincode: string;
    isDefault?: boolean;
  }): Promise<{ address: BuyerAddress }> {
    return this.request('/api/addresses', { method: 'POST', body: JSON.stringify(input) });
  }

  deleteAddress(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/addresses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // Orders & Invoices
  listOrders(params?: { limit?: number; offset?: number }): Promise<PaginatedResult<Order>> {
    return this.request(`/api/orders${this.query(params ?? {})}`);
  }

  getOrderInvoice(orderId: string): Promise<{ invoice: OrderInvoice }> {
    return this.request(`/api/orders/${encodeURIComponent(orderId)}/invoice`);
  }

  getInvoicePdfToken(orderId: string): Promise<{ token: string; expiresInSeconds: number }> {
    return this.request(`/api/orders/${encodeURIComponent(orderId)}/invoice/token`, {
      method: 'POST',
    });
  }

  getInvoicePdfUrl(orderId: string, dlToken?: string): string {
    const qs = dlToken ? `?dlToken=${encodeURIComponent(dlToken)}` : '';
    return `${this.baseUrl}/api/orders/${encodeURIComponent(orderId)}/invoice/pdf${qs}`;
  }

  async downloadInvoicePdfBlob(orderId: string): Promise<Blob> {
    const headers = new Headers();
    const token = this.getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(this.getInvoicePdfUrl(orderId), { headers });
    if (!res.ok) {
      let msg = `Failed to download invoice PDF (${res.status})`;
      try {
        const err = (await res.json()) as { error?: { message?: string } };
        if (err.error?.message) msg = err.error.message;
      } catch {
        // ignore non-json error body
      }
      throw new ApiClientError(res.status, 'PDF_DOWNLOAD_ERROR', msg);
    }
    return res.blob();
  }

  updateOrderStatus(orderId: string, status: OrderStatus): Promise<{ order: Order }> {
    return this.request(`/api/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  listLiveDeliveryTracking(): Promise<{ items: OrderDeliveryTracking[] }> {
    return this.request('/api/orders/tracking/live');
  }

  getOrderTracking(orderId: string): Promise<{ tracking: OrderDeliveryTracking }> {
    return this.request(`/api/orders/${encodeURIComponent(orderId)}/tracking`);
  }

  updateOrderTracking(
    orderId: string,
    input: UpdateDeliveryTrackingInput
  ): Promise<{ tracking: OrderDeliveryTracking }> {
    return this.request(`/api/orders/${encodeURIComponent(orderId)}/tracking`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  // RFQs
  listRfqs(): Promise<{ items: RfqRequest[] }> {
    return this.request('/api/rfqs');
  }

  createRfq(input: CreateRfqInput): Promise<{ rfq: RfqRequest }> {
    return this.request('/api/rfqs', { method: 'POST', body: JSON.stringify(input) });
  }

  listRfqQuotes(rfqId: string): Promise<{ items: RfqQuote[] }> {
    return this.request(`/api/rfqs/${encodeURIComponent(rfqId)}/quotes`);
  }

  submitRfqQuote(rfqId: string, input: CreateRfqQuoteInput): Promise<{ quote: RfqQuote }> {
    return this.request(`/api/rfqs/${encodeURIComponent(rfqId)}/quotes`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  acceptRfqQuote(
    rfqId: string,
    quoteId: string,
    shipping: { shippingAddress: string; shippingCity: string; shippingPincode: string }
  ): Promise<{ order: Order }> {
    return this.request(
      `/api/rfqs/${encodeURIComponent(rfqId)}/quotes/${encodeURIComponent(quoteId)}/accept`,
      { method: 'POST', body: JSON.stringify(shipping) }
    );
  }

  cancelRfq(rfqId: string): Promise<{ rfq: RfqRequest }> {
    return this.request(`/api/rfqs/${encodeURIComponent(rfqId)}/cancel`, { method: 'POST' });
  }

  // Emergency Spare-Part Alerts
  listEmergencyAlerts(params?: { lat?: number; lng?: number }): Promise<{ items: EmergencyAlert[] }> {
    return this.request(`/api/emergency-alerts${this.query(params ?? {})}`);
  }

  createEmergencyAlert(input: CreateEmergencyAlertInput): Promise<{ alert: EmergencyAlert }> {
    return this.request('/api/emergency-alerts', { method: 'POST', body: JSON.stringify(input) });
  }

  listEmergencyResponses(alertId: string): Promise<{ items: EmergencyResponse[] }> {
    return this.request(`/api/emergency-alerts/${encodeURIComponent(alertId)}/responses`);
  }

  respondEmergencyAlert(
    alertId: string,
    input: CreateEmergencyResponseInput
  ): Promise<{ response: EmergencyResponse }> {
    return this.request(`/api/emergency-alerts/${encodeURIComponent(alertId)}/responses`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  acceptEmergencyResponse(alertId: string, responseId: string): Promise<{ alert: EmergencyAlert }> {
    return this.request(
      `/api/emergency-alerts/${encodeURIComponent(alertId)}/responses/${encodeURIComponent(
        responseId
      )}/accept`,
      { method: 'POST' }
    );
  }

  updateEmergencyAlertStatus(
    alertId: string,
    status: 'resolved' | 'cancelled'
  ): Promise<{ alert: EmergencyAlert }> {
    return this.request(`/api/emergency-alerts/${encodeURIComponent(alertId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  // Notifications
  listNotifications(): Promise<{ items: NotificationItem[]; unreadCount: number }> {
    return this.request('/api/notifications');
  }

  markNotificationRead(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
  }

  // Admin
  adminOverview(): Promise<{
    metrics: {
      totalUsers: number;
      totalSellers: number;
      pendingSellers: number;
      totalFactories: number;
      totalProducts: number;
      totalOrders: number;
      openEmergencyAlerts: number;
      gmvPaise: number;
    };
    sellers: SellerProfile[];
    categories: Category[];
  }> {
    return this.request('/api/admin/overview');
  }

  adminVerifySeller(
    sellerId: string,
    status: 'verified' | 'rejected' | 'suspended'
  ): Promise<{ seller: SellerProfile }> {
    return this.request(`/api/admin/sellers/${encodeURIComponent(sellerId)}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  adminCreateCategory(input: {
    name: string;
    slug: string;
    description: string;
    parentId?: string | null;
  }): Promise<{ category: Category }> {
    return this.request('/api/admin/categories', { method: 'POST', body: JSON.stringify(input) });
  }
}
