import type {
  BulkPricingTier,
  EmergencyUrgency,
  OrderStatus,
  ProductSpecMap,
  SellerType,
  UpdateDeliveryTrackingInput,
  UserRole,
} from './types.ts';
import { isWithinNagpurBounds } from './business.ts';

export type ValidationResult<T> =
  | { valid: true; data: T }
  | { valid: false; errors: Record<string, string> };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9]{10,15}$/;

export function normalizePhoneNumber(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/[\s()-]/g, '');
  if (/^[0-9]{10}$/.test(cleaned)) return `+91${cleaned}`;
  if (/^91[0-9]{10}$/.test(cleaned)) return `+${cleaned}`;
  return cleaned;
}

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value);
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8 || password.length > 128) {
    return 'Password must be 8 to 128 characters';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number';
  }
  return null;
}

export function cleanString(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isValidCoordinates(lat: unknown, lng: unknown): boolean {
  return (
    isFiniteNumber(lat) &&
    isFiniteNumber(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function normalizePagination(
  rawLimit: unknown,
  rawOffset: unknown,
  maxLimit = 100
): { limit: number; offset: number } {
  const parsedLimit = Number(rawLimit);
  const parsedOffset = Number(rawOffset);
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit >= 1
      ? Math.min(Math.floor(parsedLimit), maxLimit)
      : 20;
  const offset =
    Number.isFinite(parsedOffset) && parsedOffset >= 0 ? Math.floor(parsedOffset) : 0;
  return { limit, offset };
}

export interface RegisterInput {
  name: string;
  email: string;
  phone: string;
  password: string;
  role: Exclude<UserRole, 'admin'>;
  businessName?: string;
  sellerType?: SellerType;
  industryType?: string;
  gstNumber?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  lat?: number;
  lng?: number;
  supportsEmergency?: boolean;
}

export function validateRegisterInput(raw: unknown): ValidationResult<RegisterInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid request payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const name = cleanString(input.name, 100);
  const email = cleanString(input.email, 160).toLowerCase();
  const phone = normalizePhoneNumber(input.phone);
  const password = typeof input.password === 'string' ? input.password : '';
  const role = input.role;

  if (name.length < 2) errors.name = 'Name must be at least 2 characters';
  if (!EMAIL_RE.test(email)) errors.email = 'Valid email is required';
  if (!PHONE_RE.test(phone)) errors.phone = 'Valid 10-15 digit phone number is required';
  const pwErr = validatePasswordStrength(password);
  if (pwErr) errors.password = pwErr;
  if (role !== 'customer' && role !== 'seller' && role !== 'factory') {
    errors.role = 'Role must be customer, seller, or factory';
  }

  const out: RegisterInput = {
    name,
    email,
    phone,
    password,
    role: (role as Exclude<UserRole, 'admin'>) || 'customer',
  };

  if (role === 'seller' || role === 'factory') {
    const businessName = cleanString(input.businessName, 140);
    const address = cleanString(input.address, 250);
    const city = cleanString(input.city, 80);
    const state = cleanString(input.state, 80);
    const pincode = cleanString(input.pincode, 12);
    const gstNumber = cleanString(input.gstNumber, 20);
    const lat = input.lat === undefined ? 21.1045 : Number(input.lat);
    const lng = input.lng === undefined ? 78.9835 : Number(input.lng);

    if (businessName.length < 2) errors.businessName = 'Business name is required';
    if (address.length < 5) errors.address = 'Business address is required';
    if (city.length < 2) errors.city = 'City is required';
    if (!isValidCoordinates(lat, lng)) errors.location = 'Valid latitude and longitude required';

    out.businessName = businessName;
    out.address = address;
    out.city = city;
    out.state = state || 'Maharashtra';
    out.pincode = pincode || '440016';
    out.gstNumber = gstNumber || undefined;
    out.lat = lat;
    out.lng = lng;

    if (role === 'seller') {
      const sellerType = input.sellerType;
      if (
        sellerType !== 'local_shop' &&
        sellerType !== 'industrial_supplier' &&
        sellerType !== 'repair_shop' &&
        sellerType !== 'factory_store'
      ) {
        errors.sellerType =
          'Seller type must be local_shop, industrial_supplier, repair_shop, or factory_store';
      } else {
        out.sellerType = sellerType;
      }
      out.supportsEmergency = Boolean(input.supportsEmergency);
    } else {
      const industryType = cleanString(input.industryType, 100);
      if (industryType.length < 2) errors.industryType = 'Industry type is required for factories';
      out.industryType = industryType;
    }
  }

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, data: out };
}

export interface LoginInput {
  identifier: string;
  isEmail: boolean;
  password: string;
}

export function validateLoginInput(raw: unknown): ValidationResult<LoginInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid request payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const rawIdentifier = cleanString(input.identifier ?? input.email, 160);
  const password = typeof input.password === 'string' ? input.password : '';

  const isEmail = rawIdentifier.includes('@');
  const identifier = isEmail ? rawIdentifier.toLowerCase() : normalizePhoneNumber(rawIdentifier);

  if (isEmail) {
    if (!EMAIL_RE.test(identifier)) errors.identifier = 'Valid email is required';
  } else if (!PHONE_RE.test(identifier)) {
    errors.identifier = 'Valid email or 10-15 digit mobile number is required';
  }
  if (password.length < 1) errors.password = 'Password is required';

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, data: { identifier, isEmail, password } };
}

export function validateOtpRequestInput(
  raw: unknown
): ValidationResult<{ phone: string; role?: 'customer' | 'seller' }> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid OTP request payload' } };
  }
  const input = raw as Record<string, unknown>;
  const phone = normalizePhoneNumber(input.phone);
  const errors: Record<string, string> = {};
  if (!PHONE_RE.test(phone)) errors.phone = 'Valid 10-15 digit mobile number is required';
  const role =
    input.role === 'customer' || input.role === 'seller' ? input.role : undefined;
  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, data: { phone, role } };
}

export function validateOtpVerifyInput(
  raw: unknown
): ValidationResult<{ phone: string; otp: string }> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid OTP verify payload' } };
  }
  const input = raw as Record<string, unknown>;
  const phone = normalizePhoneNumber(input.phone);
  const otp = cleanString(input.otp, 10).replace(/\s+/g, '');
  const errors: Record<string, string> = {};
  if (!PHONE_RE.test(phone)) errors.phone = 'Valid mobile number is required';
  if (!/^[0-9]{6}$/.test(otp)) errors.otp = '6-digit OTP is required';
  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, data: { phone, otp } };
}

export function validateResetPasswordInput(
  raw: unknown
): ValidationResult<{ identifier: string; isEmail: boolean; otp: string; newPassword: string }> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid reset password payload' } };
  }
  const input = raw as Record<string, unknown>;
  const rawIdentifier = cleanString(input.identifier, 160);
  const isEmail = rawIdentifier.includes('@');
  const identifier = isEmail ? rawIdentifier.toLowerCase() : normalizePhoneNumber(rawIdentifier);
  const otp = cleanString(input.otp, 10).replace(/\s+/g, '');
  const newPassword = typeof input.newPassword === 'string' ? input.newPassword : '';
  const errors: Record<string, string> = {};

  if (isEmail && !EMAIL_RE.test(identifier)) errors.identifier = 'Valid email is required';
  if (!isEmail && !PHONE_RE.test(identifier)) {
    errors.identifier = 'Valid email or mobile number is required';
  }
  if (!/^[0-9]{6}$/.test(otp)) errors.otp = '6-digit OTP is required';
  const pwErr = validatePasswordStrength(newPassword);
  if (pwErr) errors.newPassword = pwErr;

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, data: { identifier, isEmail, otp, newPassword } };
}

export interface CreateProductInput {
  sku: string;
  oemCode: string | null;
  name: string;
  brand: string;
  categoryId: string;
  description: string;
  unit: string;
  gstRatePercent: number;
  compatibleMachines: string[];
  specs: ProductSpecMap;
  imageUrl: string | null;
  location?: string | null;
}

export function validateProductInput(raw: unknown): ValidationResult<CreateProductInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid product payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const sku = cleanString(input.sku, 64).toUpperCase();
  const oemCode = cleanString(input.oemCode, 64) || null;
  const name = cleanString(input.name, 160);
  const brand = cleanString(input.brand, 80);
  const categoryId = cleanString(input.categoryId, 64);
  const description = cleanString(input.description, 2000);
  const unit = cleanString(input.unit, 32) || 'piece';
  const gstRatePercent = input.gstRatePercent === undefined ? 18 : Number(input.gstRatePercent);

  if (sku.length < 3) errors.sku = 'SKU must be at least 3 characters';
  if (name.length < 3) errors.name = 'Product name must be at least 3 characters';
  if (brand.length < 2) errors.brand = 'Brand is required';
  if (!categoryId) errors.categoryId = 'Category is required';
  if (!Number.isFinite(gstRatePercent) || gstRatePercent < 0 || gstRatePercent > 28) {
    errors.gstRatePercent = 'GST rate must be between 0 and 28';
  }

  const compatibleMachines = Array.isArray(input.compatibleMachines)
    ? input.compatibleMachines
        .map((m) => cleanString(m, 80))
        .filter(Boolean)
        .slice(0, 30)
    : [];

  const specs: ProductSpecMap = {};
  if (input.specs && typeof input.specs === 'object' && !Array.isArray(input.specs)) {
    for (const [k, v] of Object.entries(input.specs as Record<string, unknown>).slice(0, 25)) {
      const key = cleanString(k, 50);
      if (!key) continue;
      if (typeof v === 'string') specs[key] = cleanString(v, 120);
      else if (typeof v === 'number' && Number.isFinite(v)) specs[key] = v;
      else if (typeof v === 'boolean') specs[key] = v;
    }
  }

  const imageUrl = cleanString(input.imageUrl, 400) || null;
  if (
    imageUrl &&
    !imageUrl.startsWith('/uploads/') &&
    !imageUrl.startsWith('/parts/') &&
    !/^https?:\/\//.test(imageUrl)
  ) {
    errors.imageUrl = 'Image URL must be an uploaded path, /parts/ asset, or http(s) URL';
  }

  const location = cleanString(input.location, 120) || 'Hingna MIDC, Nagpur';

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return {
    valid: true,
    data: {
      sku,
      oemCode,
      name,
      brand,
      categoryId,
      description,
      unit,
      gstRatePercent,
      compatibleMachines,
      specs,
      imageUrl,
      location,
    },
  };
}

export interface UpsertListingInput {
  productId: string;
  unitPricePaise: number;
  bulkTiers: BulkPricingTier[];
  stockQty: number;
  minOrderQty: number;
  dispatchHours: number;
  warrantyMonths: number;
  isActive: boolean;
}

export function validateListingInput(raw: unknown): ValidationResult<UpsertListingInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid listing payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const productId = cleanString(input.productId, 64);
  const unitPricePaise = Math.round(Number(input.unitPricePaise));
  const stockQty = Math.floor(Number(input.stockQty));
  const minOrderQty = input.minOrderQty === undefined ? 1 : Math.floor(Number(input.minOrderQty));
  const dispatchHours = input.dispatchHours === undefined ? 24 : Math.floor(Number(input.dispatchHours));
  const warrantyMonths = input.warrantyMonths === undefined ? 6 : Math.floor(Number(input.warrantyMonths));
  const isActive = input.isActive === undefined ? true : Boolean(input.isActive);

  if (!productId) errors.productId = 'Product ID is required';
  if (!Number.isFinite(unitPricePaise) || unitPricePaise < 100) {
    errors.unitPricePaise = 'Unit price must be at least 100 paise (INR 1)';
  }
  if (!Number.isFinite(stockQty) || stockQty < 0 || stockQty > 1_000_000) {
    errors.stockQty = 'Stock quantity must be between 0 and 1,000,000';
  }
  if (!Number.isFinite(minOrderQty) || minOrderQty < 1 || minOrderQty > 10_000) {
    errors.minOrderQty = 'Minimum order quantity must be at least 1';
  }
  if (!Number.isFinite(dispatchHours) || dispatchHours < 1 || dispatchHours > 720) {
    errors.dispatchHours = 'Dispatch hours must be between 1 and 720';
  }
  if (!Number.isFinite(warrantyMonths) || warrantyMonths < 0 || warrantyMonths > 120) {
    errors.warrantyMonths = 'Warranty months must be between 0 and 120';
  }

  const bulkTiers: BulkPricingTier[] = [];
  if (Array.isArray(input.bulkTiers)) {
    for (const rawTier of input.bulkTiers.slice(0, 10)) {
      if (!rawTier || typeof rawTier !== 'object') continue;
      const t = rawTier as Record<string, unknown>;
      const minQty = Math.floor(Number(t.minQty));
      const tierPrice = Math.round(Number(t.unitPricePaise));
      if (!Number.isFinite(minQty) || minQty < 2 || !Number.isFinite(tierPrice) || tierPrice < 100) {
        errors.bulkTiers = 'Bulk tiers require minQty >= 2 and unitPricePaise >= 100';
        break;
      }
      bulkTiers.push({ minQty, unitPricePaise: tierPrice });
    }
    bulkTiers.sort((a, b) => a.minQty - b.minQty);
  }

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return {
    valid: true,
    data: {
      productId,
      unitPricePaise,
      bulkTiers,
      stockQty,
      minOrderQty,
      dispatchHours,
      warrantyMonths,
      isActive,
    },
  };
}

export interface CartAddInput {
  listingId: string;
  quantity: number;
}

export function validateCartItemInput(raw: unknown): ValidationResult<CartAddInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid cart item payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const listingId = cleanString(input.listingId, 64);
  const quantity = Math.floor(Number(input.quantity));
  if (!listingId) errors.listingId = 'Listing ID is required';
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 100_000) {
    errors.quantity = 'Quantity must be between 1 and 100,000';
  }
  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, data: { listingId, quantity } };
}

export interface CheckoutInput {
  shippingAddress: string;
  shippingCity: string;
  shippingPincode: string;
  paymentMethod: 'upi' | 'card' | 'netbanking' | 'credit_terms';
}

export function validateCheckoutInput(raw: unknown): ValidationResult<CheckoutInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid checkout payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const shippingAddress = cleanString(input.shippingAddress, 300);
  const shippingCity = cleanString(input.shippingCity, 80);
  const shippingPincode = cleanString(input.shippingPincode, 12);
  const paymentMethod = input.paymentMethod;

  if (shippingAddress.length < 5) errors.shippingAddress = 'Shipping address is required';
  if (shippingCity.length < 2) errors.shippingCity = 'Shipping city is required';
  if (!/^[A-Za-z0-9\-\s]{4,10}$/.test(shippingPincode)) {
    errors.shippingPincode = 'Valid postal pincode is required';
  }
  if (
    paymentMethod !== 'upi' &&
    paymentMethod !== 'card' &&
    paymentMethod !== 'netbanking' &&
    paymentMethod !== 'credit_terms'
  ) {
    errors.paymentMethod = 'Invalid payment method';
  }

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return {
    valid: true,
    data: {
      shippingAddress,
      shippingCity,
      shippingPincode,
      paymentMethod: paymentMethod as CheckoutInput['paymentMethod'],
    },
  };
}

export interface CreateRfqInput {
  title: string;
  categoryId: string | null;
  productId: string | null;
  partSpecs: string;
  quantity: number;
  targetPricePaise: number | null;
  deliveryCity: string;
  neededByDate: string;
}

export function validateRfqInput(raw: unknown): ValidationResult<CreateRfqInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid RFQ payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const title = cleanString(input.title, 160);
  const categoryId = cleanString(input.categoryId, 64) || null;
  const productId = cleanString(input.productId, 64) || null;
  const partSpecs = cleanString(input.partSpecs, 2000);
  const quantity = Math.floor(Number(input.quantity));
  const targetPricePaise =
    input.targetPricePaise === null || input.targetPricePaise === undefined || input.targetPricePaise === ''
      ? null
      : Math.round(Number(input.targetPricePaise));
  const deliveryCity = cleanString(input.deliveryCity, 80);
  const neededByDate = cleanString(input.neededByDate, 30);

  if (title.length < 4) errors.title = 'RFQ title must be at least 4 characters';
  if (partSpecs.length < 5) errors.partSpecs = 'Part specifications are required';
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 1_000_000) {
    errors.quantity = 'Quantity must be at least 1';
  }
  if (targetPricePaise !== null && (!Number.isFinite(targetPricePaise) || targetPricePaise < 100)) {
    errors.targetPricePaise = 'Target price must be at least 100 paise';
  }
  if (deliveryCity.length < 2) errors.deliveryCity = 'Delivery city is required';
  if (!/^\d{4}-\d{2}-\d{2}/.test(neededByDate)) {
    errors.neededByDate = 'Valid YYYY-MM-DD needed-by date is required';
  }

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return {
    valid: true,
    data: {
      title,
      categoryId,
      productId,
      partSpecs,
      quantity,
      targetPricePaise,
      deliveryCity,
      neededByDate,
    },
  };
}

export interface CreateRfqQuoteInput {
  unitPricePaise: number;
  leadTimeDays: number;
  notes: string;
}

export function validateRfqQuoteInput(raw: unknown): ValidationResult<CreateRfqQuoteInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid quote payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const unitPricePaise = Math.round(Number(input.unitPricePaise));
  const leadTimeDays = Math.floor(Number(input.leadTimeDays));
  const notes = cleanString(input.notes, 1000);

  if (!Number.isFinite(unitPricePaise) || unitPricePaise < 100) {
    errors.unitPricePaise = 'Unit price must be at least 100 paise';
  }
  if (!Number.isFinite(leadTimeDays) || leadTimeDays < 1 || leadTimeDays > 180) {
    errors.leadTimeDays = 'Lead time must be 1 to 180 days';
  }

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, data: { unitPricePaise, leadTimeDays, notes } };
}

export interface CreateEmergencyAlertInput {
  title: string;
  machineModel: string;
  partCode: string;
  description: string;
  imageUrl?: string | null;
  urgency: EmergencyUrgency;
  lat: number;
  lng: number;
  radiusKm: number;
  city: string;
  manufacturer?: string;
  requiredQuantity?: number;
  technicalSpecs?: string;
  factoryName?: string;
  deliveryAddress?: string;
  requiredBy?: string | null;
  priority?: 'critical' | 'high' | 'medium';
}

export function validateEmergencyAlertInput(
  raw: unknown
): ValidationResult<CreateEmergencyAlertInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid emergency alert payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const title = cleanString(input.title, 140);
  const machineModel = cleanString(input.machineModel, 100);
  const partCode = cleanString(input.partCode, 80);
  const description = cleanString(input.description, 1500);
  const imageUrl = cleanString(input.imageUrl, 400) || null;
  const urgency = input.urgency === 'critical' ? 'critical' : input.urgency === 'high' ? 'high' : null;
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  const radiusKm = input.radiusKm === undefined ? 50 : Number(input.radiusKm);
  const city = cleanString(input.city, 80);
  const manufacturer = cleanString(input.manufacturer, 100);
  const requiredQuantity = input.requiredQuantity === undefined ? 1 : Number(input.requiredQuantity);
  const technicalSpecs = cleanString(input.technicalSpecs, 1200);
  const factoryName = cleanString(input.factoryName, 160);
  const deliveryAddress = cleanString(input.deliveryAddress, 300);
  const requiredBy = input.requiredBy == null || input.requiredBy === '' ? null : cleanString(input.requiredBy, 40);
  const validPriority = input.priority === 'medium' || input.priority === 'high' || input.priority === 'critical';
  const priority: CreateEmergencyAlertInput['priority'] =
    input.priority === undefined
      ? (urgency ?? 'critical')
      : validPriority
        ? (input.priority as 'critical' | 'high' | 'medium')
        : (urgency ?? 'critical');

  if (title.length < 4) errors.title = 'Alert title is required';
  if (machineModel.length < 2) errors.machineModel = 'Machine model is required';
  if (description.length < 5) errors.description = 'Breakdown description is required';
  if (
    imageUrl &&
    !imageUrl.startsWith('/uploads/') &&
    !imageUrl.startsWith('/parts/') &&
    !/^https?:\/\//.test(imageUrl)
  ) {
    errors.imageUrl = 'Image URL must be an uploaded path or http(s) URL';
  }
  if (!urgency) errors.urgency = 'Urgency must be high or critical';
  if (!isValidCoordinates(lat, lng)) errors.location = 'Valid GPS coordinates are required';
  if (!Number.isFinite(radiusKm) || radiusKm < 1 || radiusKm > 500) {
    errors.radiusKm = 'Radius must be between 1 and 500 km';
  }
  if (city.length < 2) errors.city = 'City is required';
  if (!Number.isInteger(requiredQuantity) || requiredQuantity < 1 || requiredQuantity > 100000) {
    errors.requiredQuantity = 'Quantity must be between 1 and 100,000';
  }
  if (input.priority !== undefined && !validPriority) errors.priority = 'Priority must be critical, high, or medium';
  if (requiredBy && !Number.isFinite(Date.parse(requiredBy))) {
    errors.requiredBy = 'Required delivery time is invalid';
  }

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return {
    valid: true,
    data: {
      title,
      machineModel,
      partCode,
      description,
      imageUrl,
      urgency: urgency as EmergencyUrgency,
      lat,
      lng,
      radiusKm,
      city,
      manufacturer,
      requiredQuantity,
      technicalSpecs,
      factoryName,
      deliveryAddress,
      requiredBy,
      priority,
    },
  };
}

export interface CreateEmergencyResponseInput {
  quotedPricePaise: number;
  etaMinutes: number;
  message: string;
  verifiedQuantity?: number | null;
  stockCondition?: 'new' | 'surplus' | 'refurbished' | 'used' | null;
  afterHoursAvailable?: boolean;
  pickupAvailable?: boolean;
}

export function validateEmergencyResponseInput(
  raw: unknown
): ValidationResult<CreateEmergencyResponseInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid emergency response payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const quotedPricePaise = Math.round(Number(input.quotedPricePaise));
  const etaMinutes = Math.floor(Number(input.etaMinutes));
  const message = cleanString(input.message, 800);
  const verifiedQuantity = input.verifiedQuantity === undefined || input.verifiedQuantity === null
    ? null
    : Number(input.verifiedQuantity);
  const validCondition = ['new', 'surplus', 'refurbished', 'used'].includes(String(input.stockCondition));
  const stockCondition = validCondition
    ? input.stockCondition as CreateEmergencyResponseInput['stockCondition']
    : null;

  if (!Number.isFinite(quotedPricePaise) || quotedPricePaise < 100) {
    errors.quotedPricePaise = 'Quoted price must be at least 100 paise';
  }
  if (!Number.isFinite(etaMinutes) || etaMinutes < 5 || etaMinutes > 2880) {
    errors.etaMinutes = 'ETA must be between 5 and 2880 minutes';
  }
  if (message.length < 3) errors.message = 'Response message is required';
  if (verifiedQuantity !== null && (!Number.isInteger(verifiedQuantity) || verifiedQuantity < 0 || verifiedQuantity > 100000)) {
    errors.verifiedQuantity = 'Verified quantity must be between 0 and 100,000';
  }
  if (input.stockCondition !== undefined && input.stockCondition !== null && !validCondition) {
    errors.stockCondition = 'Stock condition must be new, surplus, refurbished, or used';
  }

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, data: {
    quotedPricePaise, etaMinutes, message, verifiedQuantity, stockCondition,
    afterHoursAvailable: input.afterHoursAvailable === true,
    pickupAvailable: input.pickupAvailable === true,
  } };
}

export interface CreateAddressInput {
  label: string;
  recipientName: string;
  phone: string;
  addressLine: string;
  city: string;
  pincode: string;
  isDefault: boolean;
}

export function validateAddressInput(raw: unknown): ValidationResult<CreateAddressInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid address payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const label = cleanString(input.label, 60) || 'Factory Gate';
  const recipientName = cleanString(input.recipientName, 100);
  const phone = normalizePhoneNumber(input.phone);
  const addressLine = cleanString(input.addressLine, 300);
  const city = cleanString(input.city, 80) || 'Nagpur';
  const pincode = cleanString(input.pincode, 12);
  const isDefault = Boolean(input.isDefault);

  if (recipientName.length < 2) errors.recipientName = 'Recipient name is required';
  if (!PHONE_RE.test(phone)) errors.phone = 'Valid 10-15 digit phone is required';
  if (addressLine.length < 5) errors.addressLine = 'Address line is required';
  if (city.length < 2) errors.city = 'City is required';
  if (!/^[A-Za-z0-9\-\s]{4,10}$/.test(pincode)) errors.pincode = 'Valid pincode is required';

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return {
    valid: true,
    data: { label, recipientName, phone, addressLine, city, pincode, isDefault },
  };
}

export function isValidOrderStatus(status: unknown): status is OrderStatus {
  return (
    status === 'pending_payment' ||
    status === 'confirmed' ||
    status === 'packed' ||
    status === 'shipped' ||
    status === 'delivered' ||
    status === 'cancelled'
  );
}

export function validateDeliveryTrackingUpdate(
  raw: unknown
): ValidationResult<UpdateDeliveryTrackingInput> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: { body: 'Invalid tracking payload' } };
  }
  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const currentLat = Number(input.currentLat);
  const currentLng = Number(input.currentLng);
  if (!isWithinNagpurBounds(currentLat, currentLng)) {
    errors.location = 'Delivery GPS coordinates must lie within Nagpur service bounds (20.85–21.30 N, 78.80–79.28 E)';
  }

  const out: UpdateDeliveryTrackingInput = { currentLat, currentLng };
  if (input.driverName !== undefined) {
    const name = cleanString(input.driverName, 80);
    if (name.length < 2) errors.driverName = 'Driver name must be at least 2 characters';
    else out.driverName = name;
  }
  if (input.driverPhone !== undefined) {
    const phone = normalizePhoneNumber(input.driverPhone);
    if (!PHONE_RE.test(phone)) errors.driverPhone = 'Valid driver phone is required';
    else out.driverPhone = phone;
  }
  if (input.vehicleNumber !== undefined) {
    const veh = cleanString(input.vehicleNumber, 24).toUpperCase();
    if (veh.length < 4) errors.vehicleNumber = 'Valid vehicle number is required';
    else out.vehicleNumber = veh;
  }
  if (input.etaMinutes !== undefined) {
    const eta = Math.floor(Number(input.etaMinutes));
    if (!Number.isFinite(eta) || eta < 0 || eta > 1440) {
      errors.etaMinutes = 'ETA must be between 0 and 1440 minutes';
    } else {
      out.etaMinutes = eta;
    }
  }
  if (input.trackingNote !== undefined) {
    out.trackingNote = cleanString(input.trackingNote, 200);
  }

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, data: out };
}
