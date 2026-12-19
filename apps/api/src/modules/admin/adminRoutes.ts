import crypto from 'node:crypto';
import { cleanString } from '@facmart/shared';
import type { FacMartDatabase } from '../../db/database.ts';
import { HttpError, type HttpRouter } from '../../http/router.ts';
import { mapSellerProfile, requireRole } from '../auth/authService.ts';
import type { NotificationService } from '../notifications/notificationService.ts';

export function registerAdminRoutes(
  router: HttpRouter,
  database: FacMartDatabase,
  notifications: NotificationService
): void {
  router.get('/api/admin/overview', async (ctx) => {
    requireRole(ctx, ['admin']);

    const scalar = async (sql: string): Promise<number> => {
      const row = await database.get<{ val: number | string | null }>(sql);
      return Number(row?.val ?? 0);
    };

    const sellersRaw = await database.all<Parameters<typeof mapSellerProfile>[0]>(
      `SELECT * FROM seller_profiles ORDER BY created_at DESC`
    );

    const categories = await database.all(
      `SELECT id, name, slug, parent_id AS "parentId", description FROM categories ORDER BY name ASC`
    );

    return {
      metrics: {
        totalUsers: await scalar(`SELECT COUNT(*) AS val FROM users`),
        totalSellers: await scalar(`SELECT COUNT(*) AS val FROM seller_profiles`),
        pendingSellers: await scalar(
          `SELECT COUNT(*) AS val FROM seller_profiles WHERE verification_status = 'pending'`
        ),
        totalFactories: await scalar(`SELECT COUNT(*) AS val FROM factory_profiles`),
        totalProducts: await scalar(`SELECT COUNT(*) AS val FROM products`),
        totalOrders: await scalar(`SELECT COUNT(*) AS val FROM orders`),
        openEmergencyAlerts: await scalar(
          `SELECT COUNT(*) AS val FROM emergency_alerts WHERE status IN ('open', 'responded')`
        ),
        gmvPaise: await scalar(
          `SELECT COALESCE(SUM(total_paise), 0) AS val FROM orders WHERE status != 'cancelled'`
        ),
      },
      sellers: sellersRaw.map(mapSellerProfile),
      categories,
    };
  });

  router.patch('/api/admin/sellers/:id/verify', async (ctx) => {
    requireRole(ctx, ['admin']);
    const body = (await ctx.readJson()) as { status?: string };
    const status = body?.status;
    if (status !== 'verified' && status !== 'rejected' && status !== 'suspended') {
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        'Status must be verified, rejected, or suspended'
      );
    }

    const seller = await database.get<Parameters<typeof mapSellerProfile>[0]>(
      `SELECT * FROM seller_profiles WHERE id = ?`,
      [ctx.params.id!]
    );
    if (!seller) {
      throw new HttpError(404, 'SELLER_NOT_FOUND', 'Seller not found');
    }

    await database.run(`UPDATE seller_profiles SET verification_status = ? WHERE id = ?`, [
      status,
      seller.id,
    ]);

    notifications.enqueueMany([
      {
        userId: seller.user_id,
        type: 'verification',
        title: `Seller Verification Update: ${status.toUpperCase()}`,
        body:
          status === 'verified'
            ? 'Your FacMart seller account is verified. You can now publish listings and quote RFQs.'
            : `Your seller verification status was updated to ${status}.`,
        referenceId: seller.id,
      },
    ]);

    const updated = await database.get<Parameters<typeof mapSellerProfile>[0]>(
      `SELECT * FROM seller_profiles WHERE id = ?`,
      [seller.id]
    );

    return { seller: mapSellerProfile(updated!) };
  });

  router.post('/api/admin/categories', async (ctx) => {
    requireRole(ctx, ['admin']);
    const body = (await ctx.readJson()) as {
      name?: string;
      slug?: string;
      description?: string;
      parentId?: string | null;
    };
    const name = cleanString(body?.name, 80);
    const slug = cleanString(body?.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), 80);
    const description = cleanString(body?.description, 300);

    if (name.length < 2 || slug.length < 2) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Category name and slug are required');
    }

    const existing = await database.get<{ id: string }>(`SELECT id FROM categories WHERE slug = ?`, [
      slug,
    ]);
    if (existing) {
      throw new HttpError(409, 'CATEGORY_EXISTS', 'Category slug already exists');
    }

    const id = `cat-${crypto.randomUUID().slice(0, 8)}`;
    await database.run(
      `INSERT INTO categories (id, name, slug, parent_id, description)
       VALUES (?, ?, ?, ?, ?)`,
      [id, name, slug, body?.parentId ?? null, description]
    );

    return {
      status: 201,
      body: { category: { id, name, slug, parentId: body?.parentId ?? null, description } },
    };
  });
}
