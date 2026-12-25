export type UserRole = 'customer' | 'seller' | 'factory' | 'admin';

export type SellerType =
  | 'local_shop'
  | 'industrial_supplier'
  | 'repair_shop'
  | 'factory_store';

export type VerificationStatus = 'pending' | 'verified' | 'rejected' | 'suspended';

export type OrderStatus =
  | 'pending_payment'
  | 'confirmed'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';

export type RfqStatus = 'open' | 'quoted' | 'awarded' | 'closed' | 'cancelled';

export type EmergencyUrgency = 'high' | 'critical';

export type EmergencyStatus = 'open' | 'responded' | 'accepted' | 'resolved' | 'cancelled';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface BulkPricingTier {
  minQty: number;
  unitPricePaise: number;
}

export interface UserPublic {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

export interface SellerProfile {
  id: string;
  userId: string;
  businessName: string;
  sellerType: SellerType;
  gstNumber: string | null;
  address: string;
  city: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  verificationStatus: VerificationStatus;
  rating: number;
  reviewCount: number;
  supportsEmergency: boolean;
  createdAt: string;
}

export interface FactoryProfile {
  id: string;
  userId: string;
  companyName: string;
  industryType: string;
  gstNumber: string | null;
  address: string;
  city: string;
  lat: number;
  lng: number;
  verificationStatus: VerificationStatus;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  description: string;
}

export interface ProductSpecMap {
  [key: string]: string | number | boolean;
}

export interface Product {
  id: string;
  sku: string;
  oemCode: string | null;
  name: string;
  brand: string;
  categoryId: string;
  categoryName?: string;
  description: string;
  unit: string;
  gstRatePercent: number;
  compatibleMachines: string[];
  specs: ProductSpecMap;
  imageUrl: string | null;
  location?: string;
  createdAt: string;
}

export interface SellerListing {
  id: string;
  productId: string;
  sellerId: string;
  sellerName?: string;
  sellerType?: SellerType;
  sellerCity?: string;
  sellerRating?: number;
  sellerVerified?: boolean;
  sellerLat?: number;
  sellerLng?: number;
  unitPricePaise: number;
  bulkTiers: BulkPricingTier[];
  stockQty: number;
  minOrderQty: number;
  dispatchHours: number;
  warrantyMonths: number;
  isActive: boolean;
  updatedAt: string;
}

export interface RankedSellerOffer extends SellerListing {
  effectiveUnitPricePaise: number;
  distanceKm: number | null;
  comparisonScore: number;
}

export interface PartFinderResult {
  product: Product;
  matchScore: number;
  matchedFields: string[];
  lowestPricePaise: number | null;
  offerCount: number;
}

export interface CartItemView {
  id: string;
  listingId: string;
  productId: string;
  productName: string;
  productImageUrl: string | null;
  sku: string;
  sellerId: string;
  sellerName: string;
  quantity: number;
  stockQty: number;
  minOrderQty: number;
  baseUnitPricePaise: number;
  effectiveUnitPricePaise: number;
  gstRatePercent: number;
  lineSubtotalPaise: number;
  lineGstPaise: number;
  lineTotalPaise: number;
  bulkTiers: BulkPricingTier[];
}

export interface CartSummary {
  items: CartItemView[];
  subtotalPaise: number;
  gstPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  sellerCount: number;
}

export interface OrderItem {
  id: string;
  orderId: string;
  listingId: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPricePaise: number;
  gstRatePercent: number;
  lineTotalPaise: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  buyerId: string;
  buyerName?: string;
  sellerId: string;
  sellerName?: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentReference: string | null;
  subtotalPaise: number;
  gstPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  shippingAddress: string;
  shippingCity: string;
  shippingPincode: string;
  rfqId: string | null;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface RfqRequest {
  id: string;
  buyerId: string;
  buyerName?: string;
  title: string;
  categoryId: string | null;
  productId: string | null;
  partSpecs: string;
  quantity: number;
  targetPricePaise: number | null;
  deliveryCity: string;
  neededByDate: string;
  status: RfqStatus;
  quoteCount?: number;
  createdAt: string;
}

export interface RfqQuote {
  id: string;
  rfqId: string;
  sellerId: string;
  sellerName?: string;
  sellerCity?: string;
  unitPricePaise: number;
  totalPricePaise: number;
  leadTimeDays: number;
  notes: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
}

export interface EmergencyAlert {
  id: string;
  requesterId: string;
  requesterName?: string;
  title: string;
  machineModel: string;
  partCode: string;
  description: string;
  imageUrl: string | null;
  urgency: EmergencyUrgency;
  lat: number | null;
  lng: number | null;
  radiusKm: number;
  city: string;
  status: EmergencyStatus;
  acceptedResponseId: string | null;
  distanceKm?: number | null;
  responseCount?: number;
  createdAt: string;
  manufacturer?: string;
  requiredQuantity?: number;
  technicalSpecs?: string;
  factoryName?: string;
  deliveryAddress?: string;
  requiredBy?: string | null;
  priority?: 'critical' | 'high' | 'medium';
}

export interface EmergencyResponse {
  id: string;
  alertId: string;
  sellerId: string;
  sellerName?: string;
  sellerPhone?: string;
  sellerCity?: string;
  quotedPricePaise: number;
  etaMinutes: number;
  message: string;
  distanceKm?: number | null;
  status: 'offered' | 'accepted' | 'declined';
  createdAt: string;
  verifiedQuantity?: number | null;
  stockCondition?: 'new' | 'surplus' | 'refurbished' | 'used' | null;
  afterHoursAvailable?: boolean;
  pickupAvailable?: boolean;
}

export interface NotificationItem {
  id: string;
  userId: string;
  type: 'order' | 'rfq' | 'emergency' | 'verification' | 'system';
  title: string;
  body: string;
  referenceId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: UserPublic;
  sellerProfile?: SellerProfile | null;
  factoryProfile?: FactoryProfile | null;
}

export interface SellerTeamMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
  canManageInventory: boolean;
  canManageEmergency: boolean;
  canManageOrders: boolean;
  status: 'active' | 'disabled';
  createdAt: string;
}

export interface SellerTeamInvitation {
  id: string;
  name: string;
  email: string;
  expiresAt: number;
  accepted: boolean;
  createdAt: string;
}

export interface ParsedInventoryRow {
  lineNumber: number;
  rawName: string;
  code: string | null;
  oemCode: string | null;
  brand: string | null;
  categoryId: string | null;
  categoryName: string | null;
  subcategory: string | null;
  description: string | null;
  unit: string | null;
  gstRatePercent: number | null;
  minOrderQty: number;
  hsnCode: string | null;
  location: string | null;
  imageUrl: string | null;
  isExplicitCatalogSku: boolean;
  quantity: number;
  unitPricePaise: number;
  specsNote: string;
}

export interface InventoryImportSummary {
  importedCount: number;
  matchedCatalogCount: number;
  createdCatalogCount: number;
  skippedRows: Array<{ lineNumber: number; reason: string }>;
}

export interface BuyerAddress {
  id: string;
  userId: string;
  label: string;
  recipientName: string;
  phone: string;
  addressLine: string;
  city: string;
  pincode: string;
  isDefault: boolean;
  createdAt: string;
}

export interface OrderInvoice {
  invoiceNumber: string;
  issuedAt: string;
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentReference: string | null;
  sellerName: string;
  sellerGstNumber: string | null;
  sellerAddress: string;
  sellerCity: string;
  sellerPincode: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  shippingAddress: string;
  shippingCity: string;
  shippingPincode: string;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  gstPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  items: OrderItem[];
}

export interface OrderDeliveryTracking {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  sellerName: string;
  shippingAddress: string;
  shippingCity: string;
  driverName: string;
  driverPhone: string;
  vehicleNumber: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  currentLat: number;
  currentLng: number;
  distanceKm?: number;
  etaMinutes: number;
  estimatedArrivalAt?: string;
  trackingNote: string;
  updatedAt: string;
}

export interface UpdateDeliveryTrackingInput {
  currentLat: number;
  currentLng: number;
  driverName?: string;
  driverPhone?: string;
  vehicleNumber?: string;
  etaMinutes?: number;
  trackingNote?: string;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: Record<string, string>;
  };
}
