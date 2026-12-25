import { HttpError, type HttpRouter } from '../../http/router.ts';
import { requireRole } from '../auth/authService.ts';
import type { SellerTeamService } from './sellerTeamService.ts';

export function registerSellerTeamRoutes(router: HttpRouter, service: SellerTeamService): void {
  router.get('/api/seller/team', async (ctx) => {
    const auth = requireRole(ctx, ['seller']);
    return service.list(auth);
  });

  router.post('/api/seller/team/invitations', async (ctx) => {
    const auth = requireRole(ctx, ['seller']);
    const body = await ctx.readJson();
    return { status: 201, body: await service.invite(auth, body) };
  });

  router.patch('/api/seller/team/:memberId/status', async (ctx) => {
    const auth = requireRole(ctx, ['seller']);
    const body = (await ctx.readJson()) as { enabled?: boolean };
    if (typeof body?.enabled !== 'boolean') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'enabled must be true or false');
    }
    return service.setMemberStatus(auth, ctx.params.memberId!, body.enabled);
  });

  router.post('/api/seller/team/accept', async (ctx) => {
    const body = await ctx.readJson();
    return service.accept(body);
  });
}
