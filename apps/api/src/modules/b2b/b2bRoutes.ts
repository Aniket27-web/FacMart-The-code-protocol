import { HttpError, type HttpRouter } from '../../http/router.ts';
import { requireAuth, requireRole } from '../auth/authService.ts';
import type { EmergencyService } from './emergencyService.ts';
import type { RfqService } from './rfqService.ts';

export function registerB2BRoutes(
  router: HttpRouter,
  rfqService: RfqService,
  emergencyService: EmergencyService
): void {
  // RFQs
  router.get('/api/rfqs', async (ctx) => {
    const auth = requireAuth(ctx);
    return { items: await rfqService.listRfqs(auth) };
  });

  router.post('/api/rfqs', async (ctx) => {
    const auth = requireRole(ctx, ['factory', 'customer']);
    const body = await ctx.readJson();
    return { status: 201, body: { rfq: await rfqService.createRfq(auth.userId, body) } };
  });

  router.get('/api/rfqs/:id/quotes', async (ctx) => {
    const auth = requireAuth(ctx);
    return { items: await rfqService.listRfqQuotes(auth, ctx.params.id!) };
  });

  router.post('/api/rfqs/:id/quotes', async (ctx) => {
    const auth = requireRole(ctx, ['seller']);
    const body = await ctx.readJson();
    return {
      status: 201,
      body: { quote: await rfqService.submitRfqQuote(auth.sellerId, ctx.params.id!, body) },
    };
  });

  router.post('/api/rfqs/:id/quotes/:quoteId/accept', async (ctx) => {
    const auth = requireRole(ctx, ['factory', 'customer']);
    const body = await ctx.readJson();
    return {
      status: 201,
      body: {
        order: await rfqService.acceptRfqQuote(
          auth.userId,
          ctx.params.id!,
          ctx.params.quoteId!,
          body
        ),
      },
    };
  });

  router.post('/api/rfqs/:id/cancel', async (ctx) => {
    const auth = requireRole(ctx, ['factory', 'customer', 'admin']);
    return { rfq: await rfqService.cancelRfq(auth, ctx.params.id!) };
  });

  // Emergency Alerts
  router.get('/api/emergency-alerts', async (ctx) => {
    const auth = requireAuth(ctx);
    const latRaw = ctx.query.get('lat');
    const lngRaw = ctx.query.get('lng');
    return {
      items: await emergencyService.listEmergencyAlerts(auth, {
        lat: latRaw !== null ? Number(latRaw) : undefined,
        lng: lngRaw !== null ? Number(lngRaw) : undefined,
      }),
    };
  });

  router.post('/api/emergency-alerts', async (ctx) => {
    const auth = requireRole(ctx, ['factory', 'customer', 'admin']);
    const body = await ctx.readJson();
    return {
      status: 201,
      body: { alert: await emergencyService.createEmergencyAlert(auth.userId, body) },
    };
  });

  router.get('/api/emergency-alerts/:id/responses', async (ctx) => {
    const auth = requireAuth(ctx);
    return { items: await emergencyService.listEmergencyResponses(auth, ctx.params.id!) };
  });

  router.post('/api/emergency-alerts/:id/responses', async (ctx) => {
    const auth = requireRole(ctx, ['seller']);
    const body = await ctx.readJson();
    return {
      status: 201,
      body: {
        response: await emergencyService.respondEmergencyAlert(
          auth.sellerId,
          ctx.params.id!,
          body
        ),
      },
    };
  });

  router.post('/api/emergency-alerts/:id/responses/:responseId/accept', async (ctx) => {
    const auth = requireRole(ctx, ['factory', 'customer', 'admin']);
    return {
      alert: await emergencyService.acceptEmergencyResponse(
        auth.userId,
        ctx.params.id!,
        ctx.params.responseId!
      ),
    };
  });

  router.patch('/api/emergency-alerts/:id/status', async (ctx) => {
    const auth = requireRole(ctx, ['factory', 'customer', 'admin']);
    const body = (await ctx.readJson()) as { status?: string };
    if (body?.status !== 'resolved' && body?.status !== 'cancelled') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Status must be resolved or cancelled');
    }
    return { alert: await emergencyService.updateAlertStatus(auth, ctx.params.id!, body.status) };
  });
}
