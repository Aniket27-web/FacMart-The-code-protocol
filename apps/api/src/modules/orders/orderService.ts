import crypto from 'node:crypto';
import {
  calculateDeliveryFeePaise,
  calculateLinePricing,
  canTransitionOrder,
  clampToNagpurBounds,
  estimateNagpurDeliveryEta,
  interpolateNagpurCoords,
  normalizePagination,
  resolveNagpurAddressCoords,
  validateAddressInput,
  validateCartItemInput,
  validateCheckoutInput,
  validateDeliveryTrackingUpdate,
  type BuyerAddress,
  type CartItemView,
  type CartSummary,
  type Order,
  type OrderDeliveryTracking,
  type OrderInvoice,
  type OrderItem,
  type OrderStatus,
  type PaginatedResult,
  type PaymentStatus,
} from '@facmart/shared';
import type { AppConfig } from '../../config/env.ts';
import type { DbClient, FacMartDatabase } from '../../db/database.ts';
import { HttpError, type AuthUserContext } from '../../http/router.ts';
import { signToken, verifyPaymentSignature, verifyToken } from '../../security/crypto.ts';
import type { NotificationService } from '../notifications/notificationService.ts';

interface CartJoinedRow {
  cart_item_id: string;
  listing_id: string;
  quantity: number;
  product_id: string;
  product_name: string;
  product_image_url: string | null;
  sku: string;
  gst_rate_percent: number;
  seller_id: string;
  seller_name: string;
  seller_user_id: string;
  unit_price_paise: number;
  bulk_tiers_json: string;
  stock_qty: number;
  min_order_qty: number;
  is_active: number;
  verification_status: string;
}

interface OrderRow {
  id: string;
  order_number: string;
  buyer_id: string;
  buyer_name?: string;
  seller_id: string;
  seller_name?: string;
  seller_user_id?: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  payment_reference: string | null;
  subtotal_paise: number;
  gst_paise: number;
  delivery_fee_paise: number;
  total_paise: number;
  shipping_address: string;
  shipping_city: string;
  shipping_pincode: string;
  rfq_id: string | null;
  created_at: string;
  updated_at: string;
}

interface OrderItemRow {
  id: string;
  order_id: string;
  listing_id: string;
  product_id: string;
  product_name: string;
  sku: string;
  quantity: number;
  unit_price_paise: number;
  gst_rate_percent: number;
  line_total_paise: number;
}

export class OrderService {
  private database: FacMartDatabase;
  private config: AppConfig;
  private notifications: NotificationService;

  constructor(
    database: FacMartDatabase,
    config: AppConfig,
    notifications: NotificationService
  ) {
    this.database = database;
    this.config = config;
    this.notifications = notifications;
  }

  private async fetchCartRows(userId: string, db: DbClient = this.database): Promise<CartJoinedRow[]> {
    return db.all<CartJoinedRow>(
      `SELECT ci.id AS cart_item_id, ci.listing_id, ci.quantity,
              p.id AS product_id, p.name AS product_name, p.image_url AS product_image_url,
              p.sku, p.gst_rate_percent,
              sp.id AS seller_id, sp.business_name AS seller_name, sp.user_id AS seller_user_id,
              sp.verification_status,
              sl.unit_price_paise, sl.bulk_tiers_json, sl.stock_qty, sl.min_order_qty, sl.is_active
       FROM cart_items ci
       JOIN seller_listings sl ON sl.id = ci.listing_id
       JOIN products p ON p.id = sl.product_id
       JOIN seller_profiles sp ON sp.id = sl.seller_id
       WHERE ci.user_id = ?
       ORDER BY ci.updated_at DESC`,
      [userId]
    );
  }

  private async fetchOrderRows(
    whereClause: string,
    args: Array<string | number>,
    limitSql = '',
    db: DbClient = this.database
  ): Promise<OrderRow[]> {
    return db.all<OrderRow>(
      `SELECT o.*, sp.business_name AS seller_name, sp.user_id AS seller_user_id, u.name AS buyer_name
       FROM orders o
       JOIN seller_profiles sp ON sp.id = o.seller_id
       JOIN users u ON u.id = o.buyer_id
       WHERE ${whereClause}
       ORDER BY o.created_at DESC
       ${limitSql}`,
      args
    );
  }

  private async hydrateOrders(rows: OrderRow[], db: DbClient = this.database): Promise<Order[]> {
    if (rows.length === 0) return [];
    const orderIds = rows.map((r) => r.id);
    const placeholders = orderIds.map(() => '?').join(',');
    const itemRows = await db.all<OrderItemRow>(
      `SELECT id, order_id, listing_id, product_id, product_name, sku, quantity,
              unit_price_paise, gst_rate_percent, line_total_paise
       FROM order_items
       WHERE order_id IN (${placeholders})`,
      orderIds
    );

    const itemsByOrder = new Map<string, OrderItem[]>();
    for (const i of itemRows) {
      const list = itemsByOrder.get(i.order_id) ?? [];
      list.push({
        id: i.id,
        orderId: i.order_id,
        listingId: i.listing_id,
        productId: i.product_id,
        productName: i.product_name,
        sku: i.sku,
        quantity: Number(i.quantity),
        unitPricePaise: Number(i.unit_price_paise),
        gstRatePercent: Number(i.gst_rate_percent),
        lineTotalPaise: Number(i.line_total_paise),
      });
      itemsByOrder.set(i.order_id, list);
    }

    return rows.map((row) => ({
      id: row.id,
      orderNumber: row.order_number,
      buyerId: row.buyer_id,
      buyerName: row.buyer_name,
      sellerId: row.seller_id,
      sellerName: row.seller_name,
      status: row.status,
      paymentStatus: row.payment_status,
      paymentReference: row.payment_reference,
      subtotalPaise: Number(row.subtotal_paise),
      gstPaise: Number(row.gst_paise),
      deliveryFeePaise: Number(row.delivery_fee_paise),
      totalPaise: Number(row.total_paise),
      shippingAddress: row.shipping_address,
      shippingCity: row.shipping_city,
      shippingPincode: row.shipping_pincode,
      rfqId: row.rfq_id,
      items: itemsByOrder.get(row.id) ?? [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async getCart(userId: string): Promise<CartSummary> {
    const rows = await this.fetchCartRows(userId);
    const items: CartItemView[] = [];
    const sellerIds = new Set<string>();
    let subtotalPaise = 0;
    let gstPaise = 0;

    for (const row of rows) {
      const bulkTiers = JSON.parse(row.bulk_tiers_json);
      const pricing = calculateLinePricing(
        Number(row.unit_price_paise),
        bulkTiers,
        Number(row.quantity),
        Number(row.gst_rate_percent)
      );
      sellerIds.add(row.seller_id);
      subtotalPaise += pricing.subtotalPaise;
      gstPaise += pricing.gstPaise;

      items.push({
        id: row.cart_item_id,
        listingId: row.listing_id,
        productId: row.product_id,
        productName: row.product_name,
        productImageUrl: row.product_image_url,
        sku: row.sku,
        sellerId: row.seller_id,
        sellerName: row.seller_name,
        quantity: Number(row.quantity),
        stockQty: Number(row.stock_qty),
        minOrderQty: Number(row.min_order_qty),
        baseUnitPricePaise: Number(row.unit_price_paise),
        effectiveUnitPricePaise: pricing.unitPricePaise,
        gstRatePercent: Number(row.gst_rate_percent),
        lineSubtotalPaise: pricing.subtotalPaise,
        lineGstPaise: pricing.gstPaise,
        lineTotalPaise: pricing.totalPaise,
        bulkTiers,
      });
    }

    const deliveryFeePaise = calculateDeliveryFeePaise(subtotalPaise, sellerIds.size);
    return {
      items,
      subtotalPaise,
      gstPaise,
      deliveryFeePaise,
      totalPaise: subtotalPaise + gstPaise + deliveryFeePaise,
      sellerCount: sellerIds.size,
    };
  }

  async addToCart(userId: string, rawInput: unknown): Promise<CartSummary> {
    const validated = validateCartItemInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid cart item', validated.errors);
    }
    const { listingId, quantity } = validated.data;

    const listing = await this.database.get<{
      id: string;
      stock_qty: number;
      min_order_qty: number;
      is_active: number;
      verification_status: string;
    }>(
      `SELECT sl.id, sl.stock_qty, sl.min_order_qty, sl.is_active, sp.verification_status
       FROM seller_listings sl
       JOIN seller_profiles sp ON sp.id = sl.seller_id
       WHERE sl.id = ?`,
      [listingId]
    );

    if (!listing || !listing.is_active || listing.verification_status !== 'verified') {
      throw new HttpError(404, 'LISTING_UNAVAILABLE', 'Seller offer is not currently available');
    }

    const existing = await this.database.get<{ id: string; quantity: number }>(
      `SELECT id, quantity FROM cart_items WHERE user_id = ? AND listing_id = ?`,
      [userId, listingId]
    );

    const nextQty = Number(existing?.quantity ?? 0) + quantity;
    if (nextQty < Number(listing.min_order_qty)) {
      throw new HttpError(
        400,
        'BELOW_MOQ',
        `Minimum order quantity for this offer is ${listing.min_order_qty}`
      );
    }
    if (nextQty > Number(listing.stock_qty)) {
      throw new HttpError(
        409,
        'INSUFFICIENT_STOCK',
        `Only ${listing.stock_qty} units currently available`
      );
    }

    const now = new Date().toISOString();
    if (existing) {
      await this.database.run(`UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ?`, [
        nextQty,
        now,
        existing.id,
      ]);
    } else {
      await this.database.run(
        `INSERT INTO cart_items (id, user_id, listing_id, quantity, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), userId, listingId, nextQty, now]
      );
    }

    return this.getCart(userId);
  }

  async updateCartItem(userId: string, cartItemId: string, quantity: number): Promise<CartSummary> {
    const qty = Math.floor(Number(quantity));
    if (!Number.isFinite(qty) || qty < 1 || qty > 100_000) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Quantity must be between 1 and 100,000');
    }

    const item = await this.database.get<{ id: string; stock_qty: number; min_order_qty: number }>(
      `SELECT ci.id, sl.stock_qty, sl.min_order_qty
       FROM cart_items ci
       JOIN seller_listings sl ON sl.id = ci.listing_id
       WHERE ci.id = ? AND ci.user_id = ?`,
      [cartItemId, userId]
    );

    if (!item) {
      throw new HttpError(404, 'CART_ITEM_NOT_FOUND', 'Cart item not found');
    }
    if (qty < Number(item.min_order_qty)) {
      throw new HttpError(400, 'BELOW_MOQ', `Minimum order quantity is ${item.min_order_qty}`);
    }
    if (qty > Number(item.stock_qty)) {
      throw new HttpError(409, 'INSUFFICIENT_STOCK', `Only ${item.stock_qty} units available`);
    }

    await this.database.run(
      `UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      [qty, new Date().toISOString(), cartItemId, userId]
    );

    return this.getCart(userId);
  }

  async removeCartItem(userId: string, cartItemId: string): Promise<CartSummary> {
    await this.database.run(`DELETE FROM cart_items WHERE id = ? AND user_id = ?`, [
      cartItemId,
      userId,
    ]);
    return this.getCart(userId);
  }

  async checkout(
    buyerId: string,
    rawInput: unknown
  ): Promise<{
    orders: Order[];
    paymentIntent: { reference: string; amountPaise: number };
  }> {
    const validated = validateCheckoutInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid checkout details', validated.errors);
    }
    const input = validated.data;

    return this.database.transaction(async (tx) => {
      const cartRows = await this.fetchCartRows(buyerId, tx);
      if (cartRows.length === 0) {
        throw new HttpError(400, 'EMPTY_CART', 'Your shopping cart is empty');
      }

      const bySeller = new Map<string, CartJoinedRow[]>();
      for (const row of cartRows) {
        if (!row.is_active || row.verification_status !== 'verified') {
          throw new HttpError(
            409,
            'LISTING_UNAVAILABLE',
            `Offer for ${row.product_name} is no longer active`
          );
        }
        if (Number(row.quantity) < Number(row.min_order_qty)) {
          throw new HttpError(
            400,
            'BELOW_MOQ',
            `${row.product_name} requires minimum quantity ${row.min_order_qty}`
          );
        }

        const dec = await tx.run(
          `UPDATE seller_listings
           SET stock_qty = stock_qty - ?, updated_at = ?
           WHERE id = ? AND is_active = 1 AND stock_qty >= ?`,
          [row.quantity, new Date().toISOString(), row.listing_id, row.quantity]
        );

        if (Number(dec.changes) === 0) {
          throw new HttpError(
            409,
            'INSUFFICIENT_STOCK',
            `Insufficient stock for ${row.product_name}`
          );
        }

        const bucket = bySeller.get(row.seller_id) ?? [];
        bucket.push(row);
        bySeller.set(row.seller_id, bucket);
      }

      const paymentReference = `PAY-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
      const now = new Date().toISOString();
      const createdOrderIds: string[] = [];
      let totalPayablePaise = 0;

      for (const [sellerId, sellerLines] of bySeller.entries()) {
        let subtotalPaise = 0;
        let gstPaise = 0;
        const preparedLines = sellerLines.map((line) => {
          const bulkTiers = JSON.parse(line.bulk_tiers_json);
          const pricing = calculateLinePricing(
            Number(line.unit_price_paise),
            bulkTiers,
            Number(line.quantity),
            Number(line.gst_rate_percent)
          );
          subtotalPaise += pricing.subtotalPaise;
          gstPaise += pricing.gstPaise;
          return { line, pricing };
        });

        const deliveryFeePaise = calculateDeliveryFeePaise(subtotalPaise, 1);
        const orderTotalPaise = subtotalPaise + gstPaise + deliveryFeePaise;
        totalPayablePaise += orderTotalPaise;

        const orderId = crypto.randomUUID();
        const orderNumber = `FM-${Date.now().toString(36).toUpperCase()}-${crypto
          .randomBytes(2)
          .toString('hex')
          .toUpperCase()}`;

        await tx.run(
          `INSERT INTO orders (
            id, order_number, buyer_id, seller_id, status, payment_status, payment_reference,
            subtotal_paise, gst_paise, delivery_fee_paise, total_paise,
            shipping_address, shipping_city, shipping_pincode, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'pending_payment', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            orderId,
            orderNumber,
            buyerId,
            sellerId,
            paymentReference,
            subtotalPaise,
            gstPaise,
            deliveryFeePaise,
            orderTotalPaise,
            input.shippingAddress,
            input.shippingCity,
            input.shippingPincode,
            now,
            now,
          ]
        );

        for (const { line, pricing } of preparedLines) {
          await tx.run(
            `INSERT INTO order_items (
              id, order_id, listing_id, product_id, product_name, sku,
              quantity, unit_price_paise, gst_rate_percent, line_total_paise
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              crypto.randomUUID(),
              orderId,
              line.listing_id,
              line.product_id,
              line.product_name,
              line.sku,
              line.quantity,
              pricing.unitPricePaise,
              line.gst_rate_percent,
              pricing.totalPaise,
            ]
          );
        }

        createdOrderIds.push(orderId);
      }

      await tx.run(
        `INSERT INTO payment_intents (reference, buyer_id, amount_paise, method, status, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?)`,
        [paymentReference, buyerId, totalPayablePaise, input.paymentMethod, now]
      );

      await tx.run(`DELETE FROM cart_items WHERE user_id = ?`, [buyerId]);

      const placeholders = createdOrderIds.map(() => '?').join(',');
      const orderRows = await this.fetchOrderRows(`o.id IN (${placeholders})`, createdOrderIds, '', tx);

      return {
        orders: await this.hydrateOrders(orderRows, tx),
        paymentIntent: {
          reference: paymentReference,
          amountPaise: totalPayablePaise,
        },
      };
    });
  }

  private async finalizePaymentIntent(
    reference: string,
    buyerId: string | null,
    status: 'paid' | 'failed'
  ): Promise<{ orders: Order[] }> {
    const sellerNotifications: Array<{
      userId: string;
      type: 'order';
      title: string;
      body: string;
      referenceId: string;
    }> = [];

    const orders = await this.database.transaction(async (tx) => {
      const intent = buyerId
        ? await tx.get<{ reference: string; buyer_id: string; amount_paise: number; status: string }>(
            `SELECT * FROM payment_intents WHERE reference = ? AND buyer_id = ?`,
            [reference, buyerId]
          )
        : await tx.get<{ reference: string; buyer_id: string; amount_paise: number; status: string }>(
            `SELECT * FROM payment_intents WHERE reference = ?`,
            [reference]
          );

      if (!intent) {
        throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Payment reference not found');
      }

      const orderRows = await this.fetchOrderRows(`o.payment_reference = ?`, [intent.reference], '', tx);

      if (intent.status !== 'pending') {
        return this.hydrateOrders(orderRows, tx);
      }

      const updatedIntent = await tx.run(
        `UPDATE payment_intents SET status = ? WHERE reference = ? AND status = 'pending'`,
        [status, intent.reference]
      );

      if (Number(updatedIntent.changes) === 0) {
        return this.hydrateOrders(orderRows, tx);
      }

      const now = new Date().toISOString();
      if (status === 'paid') {
        await tx.run(
          `UPDATE orders
           SET payment_status = 'paid', status = 'confirmed', updated_at = ?
           WHERE payment_reference = ? AND status = 'pending_payment'`,
          [now, intent.reference]
        );

        for (const o of orderRows) {
          if (o.seller_user_id) {
            sellerNotifications.push({
              userId: o.seller_user_id,
              type: 'order',
              title: `New Paid Order ${o.order_number}`,
              body: `Order ${o.order_number} confirmed for ${o.shipping_city}. Prepare dispatch.`,
              referenceId: o.id,
            });
          }
        }
      } else {
        for (const o of orderRows) {
          if (o.status === 'pending_payment') {
            await this.restoreOrderStock(o.id, tx);
            await tx.run(
              `UPDATE orders
               SET payment_status = 'failed', status = 'cancelled', updated_at = ?
               WHERE id = ? AND status = 'pending_payment'`,
              [now, o.id]
            );
          }
        }
      }

      const refreshed = await this.fetchOrderRows(`o.payment_reference = ?`, [intent.reference], '', tx);
      return this.hydrateOrders(refreshed, tx);
    });

    this.notifications.enqueueMany(sellerNotifications);
    return { orders };
  }

  /** Trusted server-to-server PSP webhook authenticated via HMAC signature. */
  async processPaymentWebhook(
    rawInput: unknown,
    signatureHeader: string | undefined
  ): Promise<{ orders: Order[] }> {
    if (!rawInput || typeof rawInput !== 'object') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid webhook payload');
    }
    const input = rawInput as { paymentReference?: string; status?: 'paid' | 'failed' };
    if (
      !input.paymentReference ||
      (input.status !== 'paid' && input.status !== 'failed') ||
      !signatureHeader
    ) {
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        'paymentReference, status, and X-FacMart-Signature header are required'
      );
    }

    const intent = await this.database.get<{
      reference: string;
      buyer_id: string;
      amount_paise: number;
    }>(`SELECT reference, buyer_id, amount_paise FROM payment_intents WHERE reference = ?`, [
      input.paymentReference,
    ]);

    if (!intent) {
      throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Payment reference not found');
    }

    const validSig = verifyPaymentSignature(
      intent.reference,
      Number(intent.amount_paise),
      intent.buyer_id,
      signatureHeader,
      this.config.paymentWebhookSecret
    );
    if (!validSig) {
      throw new HttpError(403, 'INVALID_PAYMENT_SIGNATURE', 'Payment webhook signature mismatch');
    }

    return this.finalizePaymentIntent(intent.reference, null, input.status);
  }

  /** Development/test-only checkout confirmation; strictly blocked in production. */
  async confirmDemoPayment(buyerId: string, rawInput: unknown): Promise<{ orders: Order[] }> {
    if (this.config.nodeEnv === 'production') {
      throw new HttpError(
        403,
        'DISABLED_IN_PRODUCTION',
        'Demo payment confirmation is disabled in production; use payment gateway webhook'
      );
    }
    if (!rawInput || typeof rawInput !== 'object') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid payment payload');
    }
    const input = rawInput as { paymentReference?: string; status?: 'paid' | 'failed' };
    if (!input.paymentReference || (input.status !== 'paid' && input.status !== 'failed')) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'paymentReference and status are required');
    }
    return this.finalizePaymentIntent(input.paymentReference, buyerId, input.status);
  }

  private async restoreOrderStock(orderId: string, db: DbClient = this.database): Promise<void> {
    const items = await db.all<{ listing_id: string | null; quantity: number }>(
      `SELECT listing_id, quantity FROM order_items WHERE order_id = ?`,
      [orderId]
    );

    for (const item of items) {
      if (!item.listing_id) continue;
      await db.run(`UPDATE seller_listings SET stock_qty = stock_qty + ? WHERE id = ?`, [
        item.quantity,
        item.listing_id,
      ]);
    }
  }

  async listOrders(
    auth: AuthUserContext,
    rawParams: { limit?: number; offset?: number }
  ): Promise<PaginatedResult<Order>> {
    const { limit, offset } = normalizePagination(rawParams.limit, rawParams.offset, 50);

    let where = '';
    const args: Array<string | number> = [];

    if (auth.role === 'admin') {
      where = '1=1';
    } else if (auth.role === 'seller') {
      if (!auth.sellerId) return { items: [], total: 0, limit, offset };
      where = 'o.seller_id = ?';
      args.push(auth.sellerId);
    } else {
      where = 'o.buyer_id = ?';
      args.push(auth.userId);
    }

    const countRow = await this.database.get<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM orders o WHERE ${where}`,
      args
    );

    const rows = await this.fetchOrderRows(where, [...args, limit, offset], 'LIMIT ? OFFSET ?');
    return {
      items: await this.hydrateOrders(rows),
      total: Number(countRow?.cnt ?? 0),
      limit,
      offset,
    };
  }

  async updateOrderStatus(
    auth: AuthUserContext,
    orderId: string,
    nextStatus: OrderStatus
  ): Promise<Order> {
    const now = new Date().toISOString();
    const result = await this.database.transaction(async (tx) => {
      const orderRow = (await this.fetchOrderRows(`o.id = ?`, [orderId], '', tx))[0];
      if (!orderRow) {
        throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found');
      }

      const isBuyer = orderRow.buyer_id === auth.userId;
      const isSeller = auth.role === 'seller' && orderRow.seller_id === auth.sellerId;
      const isAdmin = auth.role === 'admin';

      if (!isBuyer && !isSeller && !isAdmin) {
        throw new HttpError(403, 'FORBIDDEN', 'You cannot modify this order');
      }

      if (isBuyer && !isAdmin) {
        if (
          nextStatus !== 'cancelled' ||
          (orderRow.status !== 'pending_payment' && orderRow.status !== 'confirmed')
        ) {
          throw new HttpError(403, 'FORBIDDEN', 'Buyers may only cancel orders before packing');
        }
      }

      if (!canTransitionOrder(orderRow.status, nextStatus)) {
        throw new HttpError(
          409,
          'INVALID_STATUS_TRANSITION',
          `Cannot transition order from '${orderRow.status}' to '${nextStatus}'`
        );
      }

      const nextPaymentStatus =
        nextStatus === 'cancelled' && orderRow.payment_status === 'paid'
          ? 'refunded'
          : orderRow.payment_status;

      const updated = await tx.run(
        `UPDATE orders
         SET status = ?, payment_status = ?, updated_at = ?
         WHERE id = ? AND status = ?`,
        [nextStatus, nextPaymentStatus, now, orderId, orderRow.status]
      );

      if (Number(updated.changes) === 0) {
        throw new HttpError(409, 'ORDER_CONFLICT', 'Order status was updated concurrently');
      }

      if (nextStatus === 'cancelled') {
        await this.restoreOrderStock(orderId, tx);
      }

      const existingDelivery = await tx.get<{
        origin_lat: number;
        origin_lng: number;
        dest_lat: number;
        dest_lng: number;
      }>(
        `SELECT origin_lat, origin_lng, dest_lat, dest_lng FROM order_deliveries WHERE order_id = ?`,
        [orderId]
      );
      if (existingDelivery) {
        const step = this.deliveryStepForStatus(nextStatus);
        const dest = { lat: Number(existingDelivery.dest_lat), lng: Number(existingDelivery.dest_lng) };
        const nextPos = interpolateNagpurCoords(
          { lat: Number(existingDelivery.origin_lat), lng: Number(existingDelivery.origin_lng) },
          dest,
          step.progress
        );
        const eta = estimateNagpurDeliveryEta(nextPos, dest, nextStatus);
        await tx.run(
          `UPDATE order_deliveries
           SET current_lat = ?, current_lng = ?, eta_minutes = ?, tracking_note = ?, updated_at = ?
           WHERE order_id = ?`,
          [nextPos.lat, nextPos.lng, eta.etaMinutes, step.note, now, orderId]
        );
      }

      const refreshed = await this.fetchOrderRows(`o.id = ?`, [orderId], '', tx);
      return {
        order: (await this.hydrateOrders(refreshed, tx))[0]!,
        buyerId: orderRow.buyer_id,
        orderNumber: orderRow.order_number,
      };
    });

    this.notifications.enqueueMany([
      {
        userId: result.buyerId,
        type: 'order',
        title: `Order ${result.orderNumber} ${nextStatus}`,
        body: `Your order status is now '${nextStatus}'.`,
        referenceId: orderId,
      },
    ]);

    return result.order;
  }

  // --- Buyer Delivery Addresses ---

  async listAddresses(userId: string): Promise<BuyerAddress[]> {
    const rows = await this.database.all<{
      id: string;
      user_id: string;
      label: string;
      recipient_name: string;
      phone: string;
      address_line: string;
      city: string;
      pincode: string;
      is_default: number;
      created_at: string;
    }>(
      `SELECT id, user_id, label, recipient_name, phone, address_line, city, pincode, is_default, created_at
       FROM buyer_addresses
       WHERE user_id = ?
       ORDER BY is_default DESC, created_at DESC`,
      [userId]
    );

    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      label: r.label,
      recipientName: r.recipient_name,
      phone: r.phone,
      addressLine: r.address_line,
      city: r.city,
      pincode: r.pincode,
      isDefault: Boolean(r.is_default),
      createdAt: r.created_at,
    }));
  }

  async createAddress(userId: string, rawInput: unknown): Promise<BuyerAddress> {
    const validated = validateAddressInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid address details', validated.errors);
    }
    const data = validated.data;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    await this.database.transaction(async (tx) => {
      if (data.isDefault) {
        await tx.run(`UPDATE buyer_addresses SET is_default = 0 WHERE user_id = ?`, [userId]);
      }
      await tx.run(
        `INSERT INTO buyer_addresses (
          id, user_id, label, recipient_name, phone, address_line, city, pincode, is_default, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          userId,
          data.label,
          data.recipientName,
          data.phone,
          data.addressLine,
          data.city,
          data.pincode,
          data.isDefault ? 1 : 0,
          now,
        ]
      );
    });

    return {
      id,
      userId,
      label: data.label,
      recipientName: data.recipientName,
      phone: data.phone,
      addressLine: data.addressLine,
      city: data.city,
      pincode: data.pincode,
      isDefault: data.isDefault,
      createdAt: now,
    };
  }

  async deleteAddress(userId: string, addressId: string): Promise<boolean> {
    const res = await this.database.run(
      `DELETE FROM buyer_addresses WHERE id = ? AND user_id = ?`,
      [addressId, userId]
    );
    return Number(res.changes) > 0;
  }

  // --- GST Invoice Generation ---

  async getOrderInvoice(auth: AuthUserContext, orderId: string): Promise<OrderInvoice> {
    const row = await this.database.get<
      OrderRow & {
        seller_gst_number: string | null;
        seller_address: string;
        seller_city: string;
        seller_pincode: string;
        buyer_email: string;
        buyer_phone: string;
      }
    >(
      `SELECT o.*,
              sp.business_name AS seller_name, sp.gst_number AS seller_gst_number,
              sp.address AS seller_address, sp.city AS seller_city, sp.pincode AS seller_pincode,
              u.name AS buyer_name, u.email AS buyer_email, u.phone AS buyer_phone
       FROM orders o
       JOIN seller_profiles sp ON sp.id = o.seller_id
       JOIN users u ON u.id = o.buyer_id
       WHERE o.id = ?`,
      [orderId]
    );

    if (!row) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    const isOwner = row.buyer_id === auth.userId;
    const isSeller = auth.role === 'seller' && row.seller_id === auth.sellerId;
    const isAdmin = auth.role === 'admin';
    if (!isOwner && !isSeller && !isAdmin) {
      throw new HttpError(403, 'FORBIDDEN', 'You do not have permission to access this invoice');
    }

    const hydrated = (await this.hydrateOrders([row]))[0]!;
    const gstPaise = Number(row.gst_paise);
    const cgstPaise = Math.floor(gstPaise / 2);
    const sgstPaise = gstPaise - cgstPaise;

    return {
      invoiceNumber: `INV-${row.order_number}`,
      issuedAt: row.created_at,
      orderId: row.id,
      orderNumber: row.order_number,
      status: row.status,
      paymentStatus: row.payment_status,
      paymentReference: row.payment_reference,
      sellerName: row.seller_name ?? 'FacMart Verified Seller',
      sellerGstNumber: row.seller_gst_number,
      sellerAddress: row.seller_address,
      sellerCity: row.seller_city,
      sellerPincode: row.seller_pincode,
      buyerName: row.buyer_name ?? 'FacMart Buyer',
      buyerEmail: row.buyer_email,
      buyerPhone: row.buyer_phone,
      shippingAddress: row.shipping_address,
      shippingCity: row.shipping_city,
      shippingPincode: row.shipping_pincode,
      subtotalPaise: Number(row.subtotal_paise),
      cgstPaise,
      sgstPaise,
      gstPaise,
      deliveryFeePaise: Number(row.delivery_fee_paise),
      totalPaise: Number(row.total_paise),
      items: hydrated.items,
    };
  }

  // --- Nagpur Live Delivery Tracking ---

  private deliveryStepForStatus(status: OrderStatus): {
    progress: number;
    etaMinutes: number;
    note: string;
  } {
    switch (status) {
      case 'pending_payment':
        return { progress: 0.05, etaMinutes: 55, note: 'Awaiting payment confirmation at Nagpur store' };
      case 'confirmed':
        return { progress: 0.15, etaMinutes: 45, note: 'Rider assigned at Nagpur MIDC dispatch hub' };
      case 'packed':
        return { progress: 0.35, etaMinutes: 30, note: 'Spare parts packed — departing Nagpur hub' };
      case 'shipped':
        return { progress: 0.68, etaMinutes: 16, note: 'In transit on Nagpur MIDC delivery corridor' };
      case 'delivered':
        return { progress: 1, etaMinutes: 0, note: 'Delivered to Nagpur factory / buyer gate' };
      case 'cancelled':
        return { progress: 0, etaMinutes: 0, note: 'Order cancelled' };
    }
  }

  private async ensureOrderDelivery(
    orderId: string,
    db: DbClient = this.database
  ): Promise<OrderDeliveryTracking> {
    const row = await db.get<{
      id: string;
      order_number: string;
      status: OrderStatus;
      shipping_address: string;
      shipping_city: string;
      shipping_pincode: string;
      seller_name: string;
      seller_lat: number;
      seller_lng: number;
      driver_name: string | null;
      driver_phone: string | null;
      vehicle_number: string | null;
      origin_lat: number | null;
      origin_lng: number | null;
      dest_lat: number | null;
      dest_lng: number | null;
      current_lat: number | null;
      current_lng: number | null;
      eta_minutes: number | null;
      tracking_note: string | null;
      delivery_updated_at: string | null;
    }>(
      `SELECT o.id, o.order_number, o.status, o.shipping_address, o.shipping_city, o.shipping_pincode,
              sp.business_name AS seller_name, sp.lat AS seller_lat, sp.lng AS seller_lng,
              od.driver_name, od.driver_phone, od.vehicle_number,
              od.origin_lat, od.origin_lng, od.dest_lat, od.dest_lng,
              od.current_lat, od.current_lng, od.eta_minutes, od.tracking_note,
              od.updated_at AS delivery_updated_at
       FROM orders o
       JOIN seller_profiles sp ON sp.id = o.seller_id
       LEFT JOIN order_deliveries od ON od.order_id = o.id
       WHERE o.id = ?`,
      [orderId]
    );

    if (!row) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    if (row.driver_name && row.current_lat !== null && row.current_lng !== null) {
      const origin = clampToNagpurBounds(Number(row.origin_lat), Number(row.origin_lng));
      const dest = clampToNagpurBounds(Number(row.dest_lat), Number(row.dest_lng));
      const current = clampToNagpurBounds(Number(row.current_lat), Number(row.current_lng));
      const computed = estimateNagpurDeliveryEta(current, dest, row.status);
      const etaMinutes =
        row.eta_minutes !== null && row.status !== 'delivered' && row.status !== 'cancelled'
          ? Number(row.eta_minutes)
          : computed.etaMinutes;
      return {
        orderId: row.id,
        orderNumber: row.order_number,
        status: row.status,
        sellerName: row.seller_name,
        shippingAddress: row.shipping_address,
        shippingCity: row.shipping_city,
        driverName: row.driver_name,
        driverPhone: row.driver_phone!,
        vehicleNumber: row.vehicle_number!,
        originLat: origin.lat,
        originLng: origin.lng,
        destLat: dest.lat,
        destLng: dest.lng,
        currentLat: current.lat,
        currentLng: current.lng,
        distanceKm: computed.distanceKm,
        etaMinutes,
        estimatedArrivalAt: new Date(Date.now() + etaMinutes * 60_000).toISOString(),
        trackingNote: row.tracking_note ?? '',
        updatedAt: row.delivery_updated_at ?? new Date().toISOString(),
      };
    }

    const origin = clampToNagpurBounds(Number(row.seller_lat), Number(row.seller_lng));
    const dest = resolveNagpurAddressCoords(row.shipping_address, row.shipping_pincode);
    const step = this.deliveryStepForStatus(row.status);
    const current = interpolateNagpurCoords(origin, dest, step.progress);
    const computedEta = estimateNagpurDeliveryEta(current, dest, row.status);

    const riders = [
      { name: 'Rajesh Meshram', phone: '+919822401101', vehicle: 'MH-31-FM-4021' },
      { name: 'Sunil Waghmare', phone: '+919823402202', vehicle: 'MH-31-FM-7814' },
      { name: 'Prakash Dhurve', phone: '+919821403303', vehicle: 'MH-40-FM-2295' },
    ];
    const riderIdx =
      row.order_number.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % riders.length;
    const rider = riders[riderIdx]!;
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO order_deliveries (
        order_id, driver_name, driver_phone, vehicle_number,
        origin_lat, origin_lng, dest_lat, dest_lng,
        current_lat, current_lng, eta_minutes, tracking_note, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (order_id) DO NOTHING`,
      [
        row.id,
        rider.name,
        rider.phone,
        rider.vehicle,
        origin.lat,
        origin.lng,
        dest.lat,
        dest.lng,
        current.lat,
        current.lng,
        computedEta.etaMinutes,
        step.note,
        now,
      ]
    );

    return {
      orderId: row.id,
      orderNumber: row.order_number,
      status: row.status,
      sellerName: row.seller_name,
      shippingAddress: row.shipping_address,
      shippingCity: row.shipping_city,
      driverName: rider.name,
      driverPhone: rider.phone,
      vehicleNumber: rider.vehicle,
      originLat: origin.lat,
      originLng: origin.lng,
      destLat: dest.lat,
      destLng: dest.lng,
      currentLat: current.lat,
      currentLng: current.lng,
      distanceKm: computedEta.distanceKm,
      etaMinutes: computedEta.etaMinutes,
      estimatedArrivalAt: computedEta.estimatedArrivalAt,
      trackingNote: step.note,
      updatedAt: now,
    };
  }

  async listLiveDeliveryTracking(auth: AuthUserContext): Promise<OrderDeliveryTracking[]> {
    const orders = await this.listOrders(auth, { limit: 25, offset: 0 });
    const out: OrderDeliveryTracking[] = [];
    for (const order of orders.items) {
      if (order.status === 'cancelled') continue;
      out.push(await this.ensureOrderDelivery(order.id));
    }
    return out;
  }

  async getOrderTracking(auth: AuthUserContext, orderId: string): Promise<OrderDeliveryTracking> {
    const row = await this.database.get<{ buyer_id: string; seller_id: string }>(
      `SELECT buyer_id, seller_id FROM orders WHERE id = ?`,
      [orderId]
    );
    if (!row) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }
    const isBuyer = row.buyer_id === auth.userId;
    const isSeller = auth.role === 'seller' && row.seller_id === auth.sellerId;
    const isAdmin = auth.role === 'admin';
    if (!isBuyer && !isSeller && !isAdmin) {
      throw new HttpError(403, 'FORBIDDEN', 'You do not have permission to track this order');
    }
    return this.ensureOrderDelivery(orderId);
  }

  async updateOrderTracking(
    auth: AuthUserContext,
    orderId: string,
    rawInput: unknown
  ): Promise<OrderDeliveryTracking> {
    const row = await this.database.get<{ seller_id: string; status: OrderStatus }>(
      `SELECT seller_id, status FROM orders WHERE id = ?`,
      [orderId]
    );
    if (!row) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }
    const isSeller = auth.role === 'seller' && row.seller_id === auth.sellerId;
    const isAdmin = auth.role === 'admin';
    if (!isSeller && !isAdmin) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Only the fulfilling seller or admin can update live delivery location'
      );
    }

    const validated = validateDeliveryTrackingUpdate(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid delivery GPS coordinates', validated.errors);
    }
    const data = validated.data;
    const existing = await this.ensureOrderDelivery(orderId);
    const computedEta = estimateNagpurDeliveryEta(
      { lat: data.currentLat, lng: data.currentLng },
      { lat: existing.destLat, lng: existing.destLng },
      row.status
    );
    const now = new Date().toISOString();

    await this.database.run(
      `UPDATE order_deliveries
       SET current_lat = ?, current_lng = ?,
           driver_name = ?, driver_phone = ?, vehicle_number = ?,
           eta_minutes = ?, tracking_note = ?, updated_at = ?
       WHERE order_id = ?`,
      [
        data.currentLat,
        data.currentLng,
        data.driverName ?? existing.driverName,
        data.driverPhone ?? existing.driverPhone,
        data.vehicleNumber ?? existing.vehicleNumber,
        data.etaMinutes ?? computedEta.etaMinutes,
        data.trackingNote ?? existing.trackingNote,
        now,
        orderId,
      ]
    );

    return this.ensureOrderDelivery(orderId);
  }

  async issueInvoiceDownloadToken(auth: AuthUserContext, orderId: string): Promise<string> {
    await this.getOrderInvoice(auth, orderId);
    return signToken(
      {
        sub: auth.userId,
        role: auth.role,
        sellerId: auth.sellerId,
        factoryId: auth.factoryId,
        orderId,
        typ: 'invoice_dl',
      },
      this.config.authTokenSecret,
      120
    );
  }

  verifyInvoiceDownloadToken(token: string, orderId: string): AuthUserContext {
    const payload = verifyToken(token, this.config.authTokenSecret, 'invoice_dl');
    if (!payload || payload.orderId !== orderId) {
      throw new HttpError(401, 'INVALID_TOKEN', 'Invalid or expired invoice download token');
    }
    return {
      userId: payload.sub,
      role: payload.role,
      sellerId: payload.sellerId ?? null,
      factoryId: payload.factoryId ?? null,
    };
  }
}
