import crypto from 'node:crypto';
import {
  calculateDeliveryFeePaise,
  cleanString,
  validateRfqInput,
  validateRfqQuoteInput,
  type Order,
  type RfqQuote,
  type RfqRequest,
} from '@facmart/shared';
import type { FacMartDatabase } from '../../db/database.ts';
import { HttpError, type AuthUserContext } from '../../http/router.ts';
import { assertVerifiedSeller } from '../auth/authService.ts';
import type { NotificationService } from '../notifications/notificationService.ts';

interface RfqRow {
  id: string;
  buyer_id: string;
  buyer_name?: string;
  title: string;
  category_id: string | null;
  product_id: string | null;
  part_specs: string;
  quantity: number;
  target_price_paise: number | null;
  delivery_city: string;
  needed_by_date: string;
  status: RfqRequest['status'];
  quote_count?: number | string;
  created_at: string;
}

interface RfqQuoteRow {
  id: string;
  rfq_id: string;
  seller_id: string;
  seller_name?: string;
  seller_city?: string;
  unit_price_paise: number;
  total_price_paise: number;
  lead_time_days: number;
  notes: string;
  status: RfqQuote['status'];
  created_at: string;
}

function mapRfq(r: RfqRow): RfqRequest {
  return {
    id: r.id,
    buyerId: r.buyer_id,
    buyerName: r.buyer_name,
    title: r.title,
    categoryId: r.category_id,
    productId: r.product_id,
    partSpecs: r.part_specs,
    quantity: Number(r.quantity),
    targetPricePaise: r.target_price_paise !== null ? Number(r.target_price_paise) : null,
    deliveryCity: r.delivery_city,
    neededByDate: r.needed_by_date,
    status: r.status,
    quoteCount: r.quote_count !== undefined ? Number(r.quote_count) : undefined,
    createdAt: r.created_at,
  };
}

function mapRfqQuote(q: RfqQuoteRow): RfqQuote {
  return {
    id: q.id,
    rfqId: q.rfq_id,
    sellerId: q.seller_id,
    sellerName: q.seller_name,
    sellerCity: q.seller_city,
    unitPricePaise: Number(q.unit_price_paise),
    totalPricePaise: Number(q.total_price_paise),
    leadTimeDays: Number(q.lead_time_days),
    notes: q.notes,
    status: q.status,
    createdAt: q.created_at,
  };
}

export class RfqService {
  private database: FacMartDatabase;
  private notifications: NotificationService;

  constructor(database: FacMartDatabase, notifications: NotificationService) {
    this.database = database;
    this.notifications = notifications;
  }

  async createRfq(buyerId: string, rawInput: unknown): Promise<RfqRequest> {
    const validated = validateRfqInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid RFQ details', validated.errors);
    }
    const data = validated.data;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    await this.database.run(
      `INSERT INTO rfqs (
        id, buyer_id, title, category_id, product_id, part_specs, quantity,
        target_price_paise, delivery_city, needed_by_date, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      [
        id,
        buyerId,
        data.title,
        data.categoryId,
        data.productId,
        data.partSpecs,
        data.quantity,
        data.targetPricePaise,
        data.deliveryCity,
        data.neededByDate,
        now,
      ]
    );

    const sellers = await this.database.all<{ user_id: string }>(
      `SELECT user_id FROM seller_profiles WHERE verification_status = 'verified' LIMIT 50`
    );

    this.notifications.enqueueMany(
      sellers.map((s) => ({
        userId: s.user_id,
        type: 'rfq',
        title: `New Bulk RFQ: ${data.title}`,
        body: `Qty ${data.quantity} needed in ${data.deliveryCity} by ${data.neededByDate}.`,
        referenceId: id,
      }))
    );

    const row = await this.database.get<RfqRow>(
      `SELECT r.*, u.name AS buyer_name, 0 AS quote_count
       FROM rfqs r JOIN users u ON u.id = r.buyer_id WHERE r.id = ?`,
      [id]
    );

    return mapRfq(row!);
  }

  async listRfqs(auth: AuthUserContext): Promise<RfqRequest[]> {
    let where = '';
    const args: string[] = [];

    if (auth.role === 'admin') {
      where = '1=1';
    } else if (auth.role === 'seller') {
      await assertVerifiedSeller(this.database, auth.sellerId);
      where = `r.status IN ('open', 'quoted')`;
    } else {
      where = `r.buyer_id = ?`;
      args.push(auth.userId);
    }

    const rows = await this.database.all<RfqRow>(
      `SELECT r.*, u.name AS buyer_name, COUNT(q.id) AS quote_count
       FROM rfqs r
       JOIN users u ON u.id = r.buyer_id
       LEFT JOIN rfq_quotes q ON q.rfq_id = r.id
       WHERE ${where}
       GROUP BY r.id, u.name
       ORDER BY r.created_at DESC
       LIMIT 50`,
      args
    );

    return rows.map(mapRfq);
  }

  async listRfqQuotes(auth: AuthUserContext, rfqId: string): Promise<RfqQuote[]> {
    const rfq = await this.database.get<{ id: string; buyer_id: string }>(
      `SELECT id, buyer_id FROM rfqs WHERE id = ?`,
      [rfqId]
    );

    if (!rfq) throw new HttpError(404, 'RFQ_NOT_FOUND', 'RFQ not found');

    if (auth.role === 'seller') {
      const sellerId = await assertVerifiedSeller(this.database, auth.sellerId);
      const rows = await this.database.all<RfqQuoteRow>(
        `SELECT q.*, sp.business_name AS seller_name, sp.city AS seller_city
         FROM rfq_quotes q
         JOIN seller_profiles sp ON sp.id = q.seller_id
         WHERE q.rfq_id = ? AND q.seller_id = ?`,
        [rfqId, sellerId]
      );
      return rows.map(mapRfqQuote);
    }

    if (auth.role !== 'admin' && rfq.buyer_id !== auth.userId) {
      throw new HttpError(403, 'FORBIDDEN', 'Cannot view quotes for another buyer RFQ');
    }

    const rows = await this.database.all<RfqQuoteRow>(
      `SELECT q.*, sp.business_name AS seller_name, sp.city AS seller_city
       FROM rfq_quotes q
       JOIN seller_profiles sp ON sp.id = q.seller_id
       WHERE q.rfq_id = ?
       ORDER BY q.unit_price_paise ASC`,
      [rfqId]
    );
    return rows.map(mapRfqQuote);
  }

  async submitRfqQuote(
    sellerIdInput: string | null,
    rfqId: string,
    rawInput: unknown
  ): Promise<RfqQuote> {
    const sellerId = await assertVerifiedSeller(this.database, sellerIdInput);
    const validated = validateRfqQuoteInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid quote details', validated.errors);
    }
    const data = validated.data;

    const rfq = await this.database.get<{
      id: string;
      buyer_id: string;
      title: string;
      quantity: number;
      status: string;
    }>(`SELECT id, buyer_id, title, quantity, status FROM rfqs WHERE id = ?`, [rfqId]);

    if (!rfq) throw new HttpError(404, 'RFQ_NOT_FOUND', 'RFQ not found');
    if (rfq.status !== 'open' && rfq.status !== 'quoted') {
      throw new HttpError(409, 'RFQ_CLOSED', 'This RFQ is no longer accepting quotes');
    }

    const totalPricePaise = data.unitPricePaise * Number(rfq.quantity);
    const now = new Date().toISOString();

    const existing = await this.database.get<{ id: string }>(
      `SELECT id FROM rfq_quotes WHERE rfq_id = ? AND seller_id = ?`,
      [rfqId, sellerId]
    );

    const quoteId = existing?.id ?? crypto.randomUUID();
    await this.database.transaction(async (tx) => {
      if (existing) {
        await tx.run(
          `UPDATE rfq_quotes
           SET unit_price_paise = ?, total_price_paise = ?, lead_time_days = ?, notes = ?, status = 'pending'
           WHERE id = ?`,
          [data.unitPricePaise, totalPricePaise, data.leadTimeDays, data.notes, quoteId]
        );
      } else {
        await tx.run(
          `INSERT INTO rfq_quotes (
            id, rfq_id, seller_id, unit_price_paise, total_price_paise, lead_time_days, notes, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
          [
            quoteId,
            rfqId,
            sellerId,
            data.unitPricePaise,
            totalPricePaise,
            data.leadTimeDays,
            data.notes,
            now,
          ]
        );
      }
      await tx.run(`UPDATE rfqs SET status = 'quoted' WHERE id = ? AND status = 'open'`, [rfqId]);
    });

    this.notifications.enqueueMany([
      {
        userId: rfq.buyer_id,
        type: 'rfq',
        title: `New Quote for ${rfq.title}`,
        body: `A supplier submitted a quote for ${rfq.quantity} units.`,
        referenceId: rfqId,
      },
    ]);

    const row = await this.database.get<RfqQuoteRow>(
      `SELECT q.*, sp.business_name AS seller_name, sp.city AS seller_city
       FROM rfq_quotes q
       JOIN seller_profiles sp ON sp.id = q.seller_id
       WHERE q.id = ?`,
      [quoteId]
    );

    return mapRfqQuote(row!);
  }

  async acceptRfqQuote(
    buyerId: string,
    rfqId: string,
    quoteId: string,
    rawShipping: unknown
  ): Promise<Order> {
    const shippingObj = (rawShipping && typeof rawShipping === 'object' ? rawShipping : {}) as Record<
      string,
      unknown
    >;
    const shippingAddress = cleanString(shippingObj.shippingAddress, 300);
    const shippingCity = cleanString(shippingObj.shippingCity, 80);
    const shippingPincode = cleanString(shippingObj.shippingPincode, 12);

    if (shippingAddress.length < 5 || shippingCity.length < 2 || shippingPincode.length < 4) {
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        'Valid shippingAddress, shippingCity, and shippingPincode are required'
      );
    }

    let sellerUserId = '';
    const order = await this.database.transaction(async (tx) => {
      const rfq = await tx.get<RfqRow>(`SELECT * FROM rfqs WHERE id = ?`, [rfqId]);
      if (!rfq) throw new HttpError(404, 'RFQ_NOT_FOUND', 'RFQ not found');
      if (rfq.buyer_id !== buyerId) {
        throw new HttpError(403, 'FORBIDDEN', 'Only the RFQ creator can accept a quote');
      }

      const awarded = await tx.run(
        `UPDATE rfqs SET status = 'awarded' WHERE id = ? AND status IN ('open', 'quoted')`,
        [rfqId]
      );
      if (Number(awarded.changes) === 0) {
        throw new HttpError(409, 'RFQ_ALREADY_AWARDED', 'RFQ has already been finalized');
      }

      const quote = await tx.get<RfqQuoteRow & { seller_user_id: string; seller_name: string }>(
        `SELECT q.*, sp.user_id AS seller_user_id, sp.business_name AS seller_name
         FROM rfq_quotes q
         JOIN seller_profiles sp ON sp.id = q.seller_id
         WHERE q.id = ? AND q.rfq_id = ?`,
        [quoteId, rfqId]
      );
      if (!quote) throw new HttpError(404, 'QUOTE_NOT_FOUND', 'Quote not found');

      sellerUserId = quote.seller_user_id;
      const now = new Date().toISOString();

      await tx.run(`UPDATE rfq_quotes SET status = 'accepted' WHERE id = ?`, [quoteId]);
      await tx.run(`UPDATE rfq_quotes SET status = 'rejected' WHERE rfq_id = ? AND id != ?`, [
        rfqId,
        quoteId,
      ]);

      const subtotalPaise = Number(quote.total_price_paise);
      const gstRatePercent = 18;
      const gstPaise = Math.round((subtotalPaise * gstRatePercent) / 100);
      const deliveryFeePaise = calculateDeliveryFeePaise(subtotalPaise, 1);
      const totalPaise = subtotalPaise + gstPaise + deliveryFeePaise;

      const orderId = crypto.randomUUID();
      const orderNumber = `FM-RFQ-${Date.now().toString(36).toUpperCase()}`;

      await tx.run(
        `INSERT INTO orders (
          id, order_number, buyer_id, seller_id, status, payment_status, payment_reference,
          subtotal_paise, gst_paise, delivery_fee_paise, total_paise,
          shipping_address, shipping_city, shipping_pincode, rfq_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'confirmed', 'pending', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          orderNumber,
          buyerId,
          quote.seller_id,
          subtotalPaise,
          gstPaise,
          deliveryFeePaise,
          totalPaise,
          shippingAddress,
          shippingCity,
          shippingPincode,
          rfqId,
          now,
          now,
        ]
      );

      const orderItemId = crypto.randomUUID();
      await tx.run(
        `INSERT INTO order_items (
          id, order_id, listing_id, product_id, product_name, sku,
          quantity, unit_price_paise, gst_rate_percent, line_total_paise
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderItemId,
          orderId,
          rfq.product_id ?? 'RFQ-CUSTOM',
          rfq.title,
          rfq.product_id ? `RFQ-${rfq.product_id.slice(0, 8)}` : 'RFQ-CUSTOM',
          rfq.quantity,
          quote.unit_price_paise,
          gstRatePercent,
          subtotalPaise + gstPaise,
        ]
      );

      return {
        id: orderId,
        orderNumber,
        buyerId,
        sellerId: quote.seller_id,
        sellerName: quote.seller_name,
        status: 'confirmed',
        paymentStatus: 'pending',
        paymentReference: null,
        subtotalPaise,
        gstPaise,
        deliveryFeePaise,
        totalPaise,
        shippingAddress,
        shippingCity,
        shippingPincode,
        rfqId,
        items: [
          {
            id: orderItemId,
            orderId,
            listingId: '',
            productId: rfq.product_id ?? 'RFQ-CUSTOM',
            productName: rfq.title,
            sku: 'RFQ-CUSTOM',
            quantity: Number(rfq.quantity),
            unitPricePaise: Number(quote.unit_price_paise),
            gstRatePercent,
            lineTotalPaise: subtotalPaise + gstPaise,
          },
        ],
        createdAt: now,
        updatedAt: now,
      } satisfies Order;
    });

    if (sellerUserId) {
      this.notifications.enqueueMany([
        {
          userId: sellerUserId,
          type: 'rfq',
          title: `Quote Accepted — Order ${order.orderNumber}`,
          body: `Your RFQ quote was accepted. Order ${order.orderNumber} is ready for fulfillment.`,
          referenceId: order.id,
        },
      ]);
    }

    return order;
  }

  async cancelRfq(auth: AuthUserContext, rfqId: string): Promise<RfqRequest> {
    const rfq = await this.database.get<{ id: string; buyer_id: string; status: string }>(
      `SELECT id, buyer_id, status FROM rfqs WHERE id = ?`,
      [rfqId]
    );

    if (!rfq) throw new HttpError(404, 'RFQ_NOT_FOUND', 'RFQ not found');
    if (auth.role !== 'admin' && rfq.buyer_id !== auth.userId) {
      throw new HttpError(403, 'FORBIDDEN', 'Only the RFQ creator or admin can cancel an RFQ');
    }

    const res = await this.database.run(
      `UPDATE rfqs SET status = 'cancelled' WHERE id = ? AND status IN ('open', 'quoted')`,
      [rfqId]
    );
    if (Number(res.changes) === 0) {
      throw new HttpError(409, 'RFQ_CLOSED', 'Awarded or closed RFQs cannot be cancelled');
    }

    const updated = await this.database.get<RfqRow>(
      `SELECT r.*, u.name AS buyer_name,
              (SELECT COUNT(*) FROM rfq_quotes q WHERE q.rfq_id = r.id) AS quote_count
       FROM rfqs r JOIN users u ON u.id = r.buyer_id WHERE r.id = ?`,
      [rfqId]
    );

    return mapRfq(updated!);
  }
}
