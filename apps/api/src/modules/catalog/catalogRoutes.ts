import { isValidCoordinates } from '@facmart/shared';
import type { AppConfig } from '../../config/env.ts';
import type { FacMartDatabase } from '../../db/database.ts';
import { HttpError, type HttpRouter } from '../../http/router.ts';
import { saveValidatedImageBase64 } from '../../security/upload.ts';
import { assertSellerCapability, assertVerifiedSeller, requireRole } from '../auth/authService.ts';
import type { CatalogService } from './catalogService.ts';

export function registerCatalogRoutes(
  router: HttpRouter,
  catalogService: CatalogService,
  config: AppConfig,
  database: FacMartDatabase
): void {
  router.get('/api/categories', async () => {
    return { items: await catalogService.listCategories() };
  });

  router.get('/api/products', async (ctx) => {
    const num = (key: string): number | undefined => {
      const raw = ctx.query.get(key);
      if (raw === null || raw === '') return undefined;
      const n = Number(raw);
      return Number.isFinite(n) ? n : undefined;
    };

    return catalogService.searchProducts({
      q: ctx.query.get('q') ?? undefined,
      categoryId: ctx.query.get('categoryId') ?? undefined,
      brand: ctx.query.get('brand') ?? undefined,
      location: ctx.query.get('location') ?? undefined,
      minPricePaise: num('minPricePaise'),
      maxPricePaise: num('maxPricePaise'),
      lat: num('lat'),
      lng: num('lng'),
      radiusKm: num('radiusKm'),
      limit: num('limit'),
      offset: num('offset'),
    });
  });

  router.get('/api/products/:id', async (ctx) => {
    const qty = Number(ctx.query.get('qty') ?? 1);
    const latRaw = ctx.query.get('lat');
    const lngRaw = ctx.query.get('lng');
    const lat = latRaw !== null ? Number(latRaw) : undefined;
    const lng = lngRaw !== null ? Number(lngRaw) : undefined;
    return catalogService.getProductDetail(ctx.params.id!, { qty, lat, lng });
  });

  router.post('/api/products', async (ctx) => {
    const auth = requireRole(ctx, ['seller', 'admin']);
    if (auth.role === 'seller') await assertSellerCapability(database, auth, 'inventory');
    const body = await ctx.readJson();
    return { status: 201, body: { product: await catalogService.createProduct(body, auth) } };
  });

  router.get('/api/part-finder', async (ctx) => {
    return {
      items: await catalogService.partFinder({
        machineModel: ctx.query.get('machineModel') ?? undefined,
        oemCode: ctx.query.get('oemCode') ?? undefined,
        keyword: ctx.query.get('keyword') ?? undefined,
        categoryId: ctx.query.get('categoryId') ?? undefined,
      }),
    };
  });

  router.get('/api/suppliers/nearby', async (ctx) => {
    const lat = Number(ctx.query.get('lat') ?? 21.1045);
    const lng = Number(ctx.query.get('lng') ?? 78.9835);
    if (!isValidCoordinates(lat, lng)) {
      throw new HttpError(400, 'INVALID_COORDINATES', 'Valid lat and lng are required');
    }
    const radiusKm = Number(ctx.query.get('radiusKm') ?? 50);
    return {
      items: await catalogService.discoverNearbySuppliers({
        lat,
        lng,
        radiusKm,
        sellerType: ctx.query.get('sellerType') ?? undefined,
        supportsEmergency: ctx.query.get('supportsEmergency') === 'true',
      }),
    };
  });

  router.get('/api/seller/listings', async (ctx) => {
    const auth = requireRole(ctx, ['seller']);
    const sellerId = await assertSellerCapability(database, auth, 'inventory');
    return { items: await catalogService.getSellerListings(sellerId) };
  });

  router.post('/api/seller/listings', async (ctx) => {
    const auth = requireRole(ctx, ['seller']);
    const sellerId = await assertSellerCapability(database, auth, 'inventory');
    const body = await ctx.readJson();
    return {
      status: 201,
      body: { listing: await catalogService.upsertSellerListing(sellerId, body) },
    };
  });

  router.post('/api/seller/inventory/import', async (ctx) => {
    const auth = requireRole(ctx, ['seller']);
    const sellerId = await assertSellerCapability(database, auth, 'inventory');
    const body = (await ctx.readJson()) as { csvText?: string };
    return {
      status: 201,
      body: await catalogService.importImperfectInventory(
        sellerId,
        body?.csvText ?? '',
        auth.userId
      ),
    };
  });

  router.post('/api/factory/surplus/import', async (ctx) => {
    const auth = requireRole(ctx, ['factory']);
    const body = (await ctx.readJson()) as { csvText?: string };
    return {
      status: 201,
      body: await catalogService.importFactorySurplus(auth.userId, body?.csvText ?? ''),
    };
  });

  router.post('/api/uploads/image', async (ctx) => {
    const auth = requireRole(ctx, ['customer', 'seller', 'admin', 'factory']);
    if (auth.role === 'seller') {
      await assertVerifiedSeller(database, auth.sellerId);
    }
    const body = (await ctx.readJson()) as { imageBase64?: string };
    if (!body?.imageBase64 || typeof body.imageBase64 !== 'string') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'imageBase64 field is required');
    }
    try {
      const saved = saveValidatedImageBase64(
        body.imageBase64,
        config.uploadDir,
        config.maxUploadBytes
      );
      return { status: 201, body: saved };
    } catch (err) {
      throw new HttpError(400, 'INVALID_UPLOAD', (err as Error).message);
    }
  });
}
