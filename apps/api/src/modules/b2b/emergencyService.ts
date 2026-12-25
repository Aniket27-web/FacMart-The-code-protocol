import crypto from 'node:crypto';
import {
  calculateDistanceKm,
  validateEmergencyAlertInput,
  validateEmergencyResponseInput,
  type EmergencyAlert,
  type EmergencyResponse,
} from '@facmart/shared';
import type { FacMartDatabase } from '../../db/database.ts';
import { HttpError, type AuthUserContext } from '../../http/router.ts';
import { assertSellerCapability, assertVerifiedSeller } from '../auth/authService.ts';
import type { NotificationService } from '../notifications/notificationService.ts';

interface EmergencyAlertRow {
  id: string;
  requester_id: string;
  requester_name?: string;
  title: string;
  machine_model: string;
  part_code: string;
  description: string;
  image_url: string | null;
  urgency: EmergencyAlert['urgency'];
  lat: number;
  lng: number;
  radius_km: number;
  city: string;
  status: EmergencyAlert['status'];
  accepted_response_id: string | null;
  response_count?: number | string;
  created_at: string;
  manufacturer?: string;
  required_quantity?: number;
  technical_specs?: string;
  factory_name?: string;
  delivery_address?: string;
  required_by?: string | null;
  priority?: EmergencyAlert['priority'];
}

interface EmergencyResponseRow {
  id: string;
  alert_id: string;
  seller_id: string;
  seller_name?: string;
  seller_phone?: string;
  seller_city?: string;
  seller_lat?: number;
  seller_lng?: number;
  quoted_price_paise: number;
  eta_minutes: number;
  message: string;
  status: EmergencyResponse['status'];
  created_at: string;
  verified_quantity?: number | null;
  stock_condition?: EmergencyResponse['stockCondition'];
  after_hours_available?: number;
  pickup_available?: number;
}

function mapEmergencyResponse(
  r: EmergencyResponseRow,
  alertCoords: { lat: number; lng: number }
): EmergencyResponse {
  return {
    id: r.id,
    alertId: r.alert_id,
    sellerId: r.seller_id,
    sellerName: r.seller_name,
    // Supplier contact details become visible only after the buyer accepts this exact offer.
    sellerPhone: r.status === 'accepted' ? r.seller_phone : undefined,
    sellerCity: r.seller_city,
    quotedPricePaise: Number(r.quoted_price_paise),
    etaMinutes: Number(r.eta_minutes),
    message: r.message,
    distanceKm:
      typeof r.seller_lat === 'number' && typeof r.seller_lng === 'number'
        ? calculateDistanceKm(alertCoords, { lat: Number(r.seller_lat), lng: Number(r.seller_lng) })
        : null,
    status: r.status,
    createdAt: r.created_at,
    verifiedQuantity: r.verified_quantity == null ? null : Number(r.verified_quantity),
    stockCondition: r.stock_condition ?? null,
    afterHoursAvailable: Boolean(r.after_hours_available),
    pickupAvailable: Boolean(r.pickup_available),
  };
}

function mapEmergencyAlert(
  row: EmergencyAlertRow,
  opts: { hideLocation?: boolean; distanceKm?: number | null } = {}
): EmergencyAlert {
  const hide = Boolean(opts.hideLocation);
  return {
    id: row.id,
    requesterId: row.requester_id,
    requesterName: hide ? undefined : row.requester_name,
    title: row.title,
    machineModel: row.machine_model,
    partCode: row.part_code,
    description: row.description,
    imageUrl: row.image_url ?? null,
    urgency: row.urgency,
    lat: hide ? null : Number(row.lat),
    lng: hide ? null : Number(row.lng),
    radiusKm: Number(row.radius_km),
    city: row.city,
    status: row.status,
    acceptedResponseId: row.accepted_response_id,
    distanceKm: opts.distanceKm,
    responseCount: row.response_count !== undefined ? Number(row.response_count) : undefined,
    createdAt: row.created_at,
    manufacturer: row.manufacturer ?? '',
    requiredQuantity: Number(row.required_quantity ?? 1),
    technicalSpecs: row.technical_specs ?? '',
    factoryName: row.factory_name ?? '',
    deliveryAddress: hide ? '' : row.delivery_address ?? '',
    requiredBy: row.required_by ?? null,
    priority: row.priority ?? row.urgency,
  };
}

export class EmergencyService {
  private database: FacMartDatabase;
  private notifications: NotificationService;

  constructor(database: FacMartDatabase, notifications: NotificationService) {
    this.database = database;
    this.notifications = notifications;
  }

  async createEmergencyAlert(requesterId: string, rawInput: unknown): Promise<EmergencyAlert> {
    const validated = validateEmergencyAlertInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid emergency alert', validated.errors);
    }
    const data = validated.data;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    await this.database.run(
      `INSERT INTO emergency_alerts (
        id, requester_id, title, machine_model, part_code, description, image_url, urgency,
        lat, lng, radius_km, city, manufacturer, required_quantity, technical_specs, factory_name,
        delivery_address, required_by, priority, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      [
        id,
        requesterId,
        data.title,
        data.machineModel,
        data.partCode,
        data.description,
        data.imageUrl ?? null,
        data.urgency,
        data.lat,
        data.lng,
        data.radiusKm,
        data.city,
        data.manufacturer ?? '',
        data.requiredQuantity ?? 1,
        data.technicalSpecs ?? '',
        data.factoryName ?? '',
        data.deliveryAddress ?? '',
        data.requiredBy ?? null,
        data.priority ?? data.urgency,
        now,
      ]
    );

    const sellers = await this.database.all<{
      id: string;
      user_id: string;
      lat: number;
      lng: number;
      supports_emergency: number;
    }>(
      `SELECT id, user_id, lat, lng, supports_emergency
       FROM seller_profiles
       WHERE verification_status = 'verified'`
    );

    const nearby = sellers
      .map((s) => ({
        ...s,
        km: calculateDistanceKm(
          { lat: data.lat, lng: data.lng },
          { lat: Number(s.lat), lng: Number(s.lng) }
        ),
      }))
      .filter((s) => s.km <= data.radiusKm || (Number(s.supports_emergency) === 1 && s.km <= 150));

    this.notifications.enqueueMany(nearby.map((s) => ({
        userId: s.user_id,
        type: 'emergency',
        title: `[${data.urgency.toUpperCase()}] Emergency request needs seller response`,
        body: `${data.machineModel} (${data.partCode || 'part'}) in ${data.city}: ${data.title}. Team backups will be notified if the owner does not acknowledge.`,
        referenceId: id,
      })));

    for (const seller of nearby) {
      const members = await this.database.all<{ user_id: string }>(
        `SELECT user_id FROM seller_team_members WHERE seller_id = ? AND status = 'active' AND can_manage_emergency = 1`,
        [seller.id]
      );
      if (members.length === 0) continue;
      await this.database.run(
        `INSERT INTO seller_emergency_settings (seller_id, updated_at) VALUES (?, ?)
         ON CONFLICT(seller_id) DO NOTHING`,
        [seller.id, now]
      );
      const settings = await this.database.get<{ backup_delay_seconds: number }>(
        `SELECT backup_delay_seconds FROM seller_emergency_settings WHERE seller_id = ?`, [seller.id]
      );
      const delayMs = Math.max(0, Number(settings?.backup_delay_seconds ?? 120)) * 1000;
      const timer = setTimeout(async () => {
        const claim = await this.database.get<{ id: string }>(
          `SELECT id FROM emergency_team_claims WHERE alert_id = ? AND seller_id = ?`, [id, seller.id]
        );
        const stillOpen = await this.database.get<{ id: string }>(
          `SELECT id FROM emergency_alerts WHERE id = ? AND status IN ('open', 'responded')`, [id]
        );
        if (!claim && stillOpen) {
          this.notifications.enqueueMany(members.map((member) => ({
            userId: member.user_id,
            type: 'emergency' as const,
            title: `[${data.urgency.toUpperCase()}] Backup needed for seller emergency`,
            body: `Seller owner has not acknowledged ${data.title}. Review the stock requirement now.`,
            referenceId: id,
          })));
        }
      }, delayMs);
      timer.unref?.();
    }

    const row = await this.database.get<EmergencyAlertRow>(
      `SELECT a.*, u.name AS requester_name, 0 AS response_count
       FROM emergency_alerts a JOIN users u ON u.id = a.requester_id WHERE a.id = ?`,
      [id]
    );

    return mapEmergencyAlert(row!);
  }

  async listEmergencyAlerts(
    auth: AuthUserContext,
    coords?: { lat?: number; lng?: number }
  ): Promise<EmergencyAlert[]> {
    let where = '';
    const args: string[] = [];
    let sellerGeo: { lat: number; lng: number; supportsEmergency: boolean } | null = null;

    if (auth.role === 'admin') {
      where = '1=1';
    } else if (auth.role === 'seller') {
      const sellerId = await assertSellerCapability(this.database, auth, 'emergency');
      await assertVerifiedSeller(this.database, sellerId);
      const sellerRow = await this.database.get<{
        lat: number;
        lng: number;
        supports_emergency: number;
      }>(`SELECT lat, lng, supports_emergency FROM seller_profiles WHERE id = ?`, [sellerId]);
      sellerGeo = {
        lat: Number(sellerRow!.lat),
        lng: Number(sellerRow!.lng),
        supportsEmergency: Boolean(sellerRow!.supports_emergency),
      };
      where = `a.status IN ('open', 'responded')`;
    } else {
      where = `a.requester_id = ?`;
      args.push(auth.userId);
    }

    const rows = await this.database.all<EmergencyAlertRow>(
      `SELECT a.*, u.name AS requester_name, COUNT(r.id) AS response_count
       FROM emergency_alerts a
       JOIN users u ON u.id = a.requester_id
       LEFT JOIN emergency_responses r ON r.alert_id = a.id
       WHERE ${where}
       GROUP BY a.id, u.name
       ORDER BY a.created_at DESC
       LIMIT 50`,
      args
    );

    const hasViewerCoords =
      typeof coords?.lat === 'number' &&
      typeof coords?.lng === 'number' &&
      Number.isFinite(coords.lat) &&
      Number.isFinite(coords.lng);

    const mapped: EmergencyAlert[] = [];
    for (const row of rows) {
      const refCoords = sellerGeo
        ? { lat: sellerGeo.lat, lng: sellerGeo.lng }
        : hasViewerCoords
        ? { lat: coords!.lat!, lng: coords!.lng! }
        : null;
      const dist = refCoords
        ? calculateDistanceKm(refCoords, { lat: Number(row.lat), lng: Number(row.lng) })
        : null;

      // Sellers only see alerts within alert radius (or 150km if emergency-enabled) and NEVER receive raw factory GPS coords
      if (sellerGeo && dist !== null) {
        const maxRange = sellerGeo.supportsEmergency
          ? Math.max(Number(row.radius_km), 150)
          : Number(row.radius_km);
        if (dist > maxRange) continue;
      }

      mapped.push(
        mapEmergencyAlert(row, {
          hideLocation: auth.role === 'seller',
          distanceKm: dist,
        })
      );
    }

    return mapped;
  }

  async listEmergencyResponses(
    auth: AuthUserContext,
    alertId: string
  ): Promise<EmergencyResponse[]> {
    const alert = await this.database.get<{
      id: string;
      requester_id: string;
      lat: number;
      lng: number;
    }>(`SELECT id, requester_id, lat, lng FROM emergency_alerts WHERE id = ?`, [alertId]);

    if (!alert) throw new HttpError(404, 'ALERT_NOT_FOUND', 'Emergency alert not found');

    const alertCoords = { lat: Number(alert.lat), lng: Number(alert.lng) };

    if (auth.role === 'seller') {
      const sellerId = await assertSellerCapability(this.database, auth, 'emergency');
      await assertVerifiedSeller(this.database, sellerId);
      const rows = await this.database.all<EmergencyResponseRow>(
        `SELECT r.*, sp.business_name AS seller_name, u.phone AS seller_phone, sp.city AS seller_city,
                sp.lat AS seller_lat, sp.lng AS seller_lng
         FROM emergency_responses r
         JOIN seller_profiles sp ON sp.id = r.seller_id
         JOIN users u ON u.id = sp.user_id
         WHERE r.alert_id = ? AND r.seller_id = ?`,
        [alertId, sellerId]
      );
      return rows.map((r) => mapEmergencyResponse(r, alertCoords));
    }

    if (auth.role !== 'admin' && alert.requester_id !== auth.userId) {
      throw new HttpError(403, 'FORBIDDEN', 'Cannot view responses for another user alert');
    }

    const rows = await this.database.all<EmergencyResponseRow>(
      `SELECT r.*, sp.business_name AS seller_name, u.phone AS seller_phone, sp.city AS seller_city,
              sp.lat AS seller_lat, sp.lng AS seller_lng
       FROM emergency_responses r
       JOIN seller_profiles sp ON sp.id = r.seller_id
       JOIN users u ON u.id = sp.user_id
       WHERE r.alert_id = ?
       ORDER BY r.eta_minutes ASC`,
      [alertId]
    );

    return rows.map((r) => mapEmergencyResponse(r, alertCoords));
  }

  async respondEmergencyAlert(
    sellerIdInput: string | null,
    alertId: string,
    rawInput: unknown
  ): Promise<EmergencyResponse> {
    const sellerId = await assertVerifiedSeller(this.database, sellerIdInput);
    const validated = validateEmergencyResponseInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid emergency response', validated.errors);
    }
    const data = validated.data;

    // Auth context is resolved for each request, so team membership and permission revocation take effect immediately.

    const alert = await this.database.get<{
      id: string;
      requester_id: string;
      title: string;
      status: string;
      lat: number;
      lng: number;
    }>(`SELECT id, requester_id, title, status, lat, lng FROM emergency_alerts WHERE id = ?`, [
      alertId,
    ]);

    if (!alert) throw new HttpError(404, 'ALERT_NOT_FOUND', 'Emergency alert not found');
    if (alert.status !== 'open' && alert.status !== 'responded') {
      throw new HttpError(409, 'ALERT_CLOSED', 'Emergency alert is no longer accepting responses');
    }

    const existing = await this.database.get<{ id: string }>(
      `SELECT id FROM emergency_responses WHERE alert_id = ? AND seller_id = ?`,
      [alertId, sellerId]
    );

    const responseId = existing?.id ?? crypto.randomUUID();
    const now = new Date().toISOString();

    await this.database.transaction(async (tx) => {
      if (existing) {
        await tx.run(
          `UPDATE emergency_responses
             SET quoted_price_paise = ?, eta_minutes = ?, message = ?, verified_quantity = ?,
                 stock_condition = ?, after_hours_available = ?, pickup_available = ?, status = 'offered'
           WHERE id = ?`,
          [data.quotedPricePaise, data.etaMinutes, data.message, data.verifiedQuantity ?? null,
            data.stockCondition ?? null, data.afterHoursAvailable ?? false, data.pickupAvailable ?? false, responseId]
        );
      } else {
        await tx.run(
          `INSERT INTO emergency_responses (
            id, alert_id, seller_id, quoted_price_paise, eta_minutes, message, verified_quantity,
            stock_condition, after_hours_available, pickup_available, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'offered', ?)`,
          [
            responseId,
            alertId,
            sellerId,
            data.quotedPricePaise,
            data.etaMinutes,
            data.message,
            data.verifiedQuantity ?? null,
            data.stockCondition ?? null,
            data.afterHoursAvailable ?? false,
            data.pickupAvailable ?? false,
            now,
          ]
        );
      }
      await tx.run(`UPDATE emergency_alerts SET status = 'responded' WHERE id = ? AND status = 'open'`, [
        alertId,
      ]);
    });

    this.notifications.enqueueMany([
      {
        userId: alert.requester_id,
        type: 'emergency',
        title: `Supplier Responded: ${alert.title}`,
        body: `ETA ${data.etaMinutes} mins — ${data.message}`,
        referenceId: alertId,
      },
    ]);

    const row = await this.database.get<EmergencyResponseRow>(
      `SELECT r.*, sp.business_name AS seller_name, u.phone AS seller_phone, sp.city AS seller_city,
              sp.lat AS seller_lat, sp.lng AS seller_lng
       FROM emergency_responses r
       JOIN seller_profiles sp ON sp.id = r.seller_id
       JOIN users u ON u.id = sp.user_id
       WHERE r.id = ?`,
      [responseId]
    );

    return mapEmergencyResponse(row!, { lat: Number(alert.lat), lng: Number(alert.lng) });
  }

  async acceptEmergencyResponse(
    requesterId: string,
    alertId: string,
    responseId: string
  ): Promise<EmergencyAlert> {
    let sellerUserId = '';
    const updated = await this.database.transaction(async (tx) => {
      const alert = await tx.get<EmergencyAlertRow>(
        `SELECT * FROM emergency_alerts WHERE id = ?`,
        [alertId]
      );

      if (!alert) throw new HttpError(404, 'ALERT_NOT_FOUND', 'Emergency alert not found');
      if (alert.requester_id !== requesterId) {
        throw new HttpError(403, 'FORBIDDEN', 'Only the alert creator can accept a response');
      }

      const claimed = await tx.run(
        `UPDATE emergency_alerts
         SET status = 'accepted', accepted_response_id = ?
         WHERE id = ? AND status IN ('open', 'responded')`,
        [responseId, alertId]
      );

      if (Number(claimed.changes) === 0) {
        throw new HttpError(409, 'ALERT_ALREADY_ACCEPTED', 'An offer has already been accepted');
      }

      const resp = await tx.get<{ id: string; seller_user_id: string }>(
        `SELECT r.id, sp.user_id AS seller_user_id
         FROM emergency_responses r
         JOIN seller_profiles sp ON sp.id = r.seller_id
         WHERE r.id = ? AND r.alert_id = ?`,
        [responseId, alertId]
      );

      if (!resp) throw new HttpError(404, 'RESPONSE_NOT_FOUND', 'Emergency response not found');
      sellerUserId = resp.seller_user_id;

      await tx.run(`UPDATE emergency_responses SET status = 'accepted' WHERE id = ?`, [responseId]);
      await tx.run(
        `UPDATE emergency_responses SET status = 'declined' WHERE alert_id = ? AND id != ?`,
        [alertId, responseId]
      );

      return (await tx.get<EmergencyAlertRow>(
        `SELECT a.*, u.name AS requester_name
         FROM emergency_alerts a JOIN users u ON u.id = a.requester_id WHERE a.id = ?`,
        [alertId]
      ))!;
    });

    if (sellerUserId) {
      this.notifications.enqueueMany([
        {
          userId: sellerUserId,
          type: 'emergency',
          title: `Emergency Dispatch Confirmed: ${updated.title}`,
          body: `Requester accepted your offer. Dispatch immediately to ${updated.city}.`,
          referenceId: alertId,
        },
      ]);
    }

    return mapEmergencyAlert(updated);
  }

  async updateAlertStatus(
    auth: AuthUserContext,
    alertId: string,
    status: 'resolved' | 'cancelled'
  ): Promise<EmergencyAlert> {
    const alert = await this.database.get<{ id: string; requester_id: string; status: string }>(
      `SELECT id, requester_id, status FROM emergency_alerts WHERE id = ?`,
      [alertId]
    );

    if (!alert) throw new HttpError(404, 'ALERT_NOT_FOUND', 'Emergency alert not found');
    if (auth.role !== 'admin' && alert.requester_id !== auth.userId) {
      throw new HttpError(403, 'FORBIDDEN', 'Only the alert creator or admin can update status');
    }
    if (alert.status === 'resolved' || alert.status === 'cancelled') {
      throw new HttpError(409, 'ALERT_CLOSED', 'Alert is already finalized');
    }

    await this.database.run(`UPDATE emergency_alerts SET status = ? WHERE id = ?`, [
      status,
      alertId,
    ]);

    const updated = await this.database.get<EmergencyAlertRow>(
      `SELECT a.*, u.name AS requester_name
       FROM emergency_alerts a JOIN users u ON u.id = a.requester_id WHERE a.id = ?`,
      [alertId]
    );

    return mapEmergencyAlert(updated!);
  }
}
