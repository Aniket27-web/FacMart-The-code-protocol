import { isValidOrderStatus } from '@facmart/shared';
import { HttpError, type HttpRouter } from '../../http/router.ts';
import { requireAuth } from '../auth/authService.ts';
import { buildInvoicePdf } from './invoicePdf.ts';
import type { OrderService } from './orderService.ts';

export function registerOrderRoutes(router: HttpRouter, orderService: OrderService): void {
  router.get('/api/cart', async (ctx) => {
    const auth = requireAuth(ctx);
    return orderService.getCart(auth.userId);
  });

  router.post('/api/cart/items', async (ctx) => {
    const auth = requireAuth(ctx);
    const body = await ctx.readJson();
    return { status: 201, body: await orderService.addToCart(auth.userId, body) };
  });

  router.patch('/api/cart/items/:id', async (ctx) => {
    const auth = requireAuth(ctx);
    const body = (await ctx.readJson()) as { quantity?: number };
    return orderService.updateCartItem(auth.userId, ctx.params.id!, body?.quantity ?? 0);
  });

  router.delete('/api/cart/items/:id', async (ctx) => {
    const auth = requireAuth(ctx);
    return orderService.removeCartItem(auth.userId, ctx.params.id!);
  });

  router.post('/api/checkout', async (ctx) => {
    const auth = requireAuth(ctx);
    const body = await ctx.readJson();
    return { status: 201, body: await orderService.checkout(auth.userId, body) };
  });

  router.post('/api/payments/webhook', async (ctx) => {
    const body = await ctx.readJson();
    const sigHeader = ctx.req.headers['x-facmart-signature'];
    const signature = typeof sigHeader === 'string' ? sigHeader : undefined;
    return orderService.processPaymentWebhook(body, signature);
  });

  router.post('/api/payments/demo-confirm', async (ctx) => {
    const auth = requireAuth(ctx);
    const body = await ctx.readJson();
    return orderService.confirmDemoPayment(auth.userId, body);
  });

  router.get('/api/orders/tracking/live', async (ctx) => {
    const auth = requireAuth(ctx);
    return { items: await orderService.listLiveDeliveryTracking(auth) };
  });

  router.get('/api/orders', async (ctx) => {
    const auth = requireAuth(ctx);
    const limit = ctx.query.get('limit') ? Number(ctx.query.get('limit')) : undefined;
    const offset = ctx.query.get('offset') ? Number(ctx.query.get('offset')) : undefined;
    return orderService.listOrders(auth, { limit, offset });
  });

  router.get('/api/orders/:id/tracking', async (ctx) => {
    const auth = requireAuth(ctx);
    return { tracking: await orderService.getOrderTracking(auth, ctx.params.id!) };
  });

  router.patch('/api/orders/:id/tracking', async (ctx) => {
    const auth = requireAuth(ctx);
    const body = await ctx.readJson();
    return { tracking: await orderService.updateOrderTracking(auth, ctx.params.id!, body) };
  });

  router.get('/api/orders/:id/invoice', async (ctx) => {
    const auth = requireAuth(ctx);
    return { invoice: await orderService.getOrderInvoice(auth, ctx.params.id!) };
  });

  router.post('/api/orders/:id/invoice/token', async (ctx) => {
    const auth = requireAuth(ctx);
    const token = await orderService.issueInvoiceDownloadToken(auth, ctx.params.id!);
    return { token, expiresInSeconds: 120 };
  });

  router.get('/api/orders/:id/invoice/pdf', async (ctx) => {
    const dlToken = ctx.query.get('dlToken');
    const auth = dlToken
      ? orderService.verifyInvoiceDownloadToken(dlToken, ctx.params.id!)
      : requireAuth(ctx);
    const invoice = await orderService.getOrderInvoice(auth, ctx.params.id!);
    const pdf = buildInvoicePdf(invoice);
    const safeNumber = invoice.invoiceNumber.replace(/[^A-Za-z0-9._-]/g, '_');
    return {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="FACMART-${safeNumber}.pdf"`,
        'Cache-Control': 'no-store',
      },
      rawBody: pdf,
    };
  });

  router.get('/api/addresses', async (ctx) => {
    const auth = requireAuth(ctx);
    return { items: await orderService.listAddresses(auth.userId) };
  });

  router.post('/api/addresses', async (ctx) => {
    const auth = requireAuth(ctx);
    const body = await ctx.readJson();
    return { status: 201, body: { address: await orderService.createAddress(auth.userId, body) } };
  });

  router.delete('/api/addresses/:id', async (ctx) => {
    const auth = requireAuth(ctx);
    const ok = await orderService.deleteAddress(auth.userId, ctx.params.id!);
    if (!ok) throw new HttpError(404, 'ADDRESS_NOT_FOUND', 'Address not found');
    return { ok: true };
  });

  router.patch('/api/orders/:id/status', async (ctx) => {
    const auth = requireAuth(ctx);
    const body = (await ctx.readJson()) as { status?: unknown };
    if (!isValidOrderStatus(body?.status)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Valid order status is required');
    }
    return { order: await orderService.updateOrderStatus(auth, ctx.params.id!, body.status) };
  });
}
