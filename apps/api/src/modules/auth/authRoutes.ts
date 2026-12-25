import type { HttpRouter } from '../../http/router.ts';
import type { RateLimiter } from '../../security/rateLimit.ts';
import { HttpError } from '../../http/router.ts';
import { requireAuth, type AuthService } from './authService.ts';

export function registerAuthRoutes(
  router: HttpRouter,
  authService: AuthService,
  authLimiter: RateLimiter
): void {
  const enforceAuthRateLimit = (clientIp: string) => {
    const check = authLimiter.check(`auth:${clientIp}`);
    if (!check.allowed) {
      throw new HttpError(
        429,
        'RATE_LIMITED',
        `Too many authentication attempts. Try again in ${check.resetInSeconds}s`
      );
    }
  };

  router.post('/api/auth/register', async (ctx) => {
    enforceAuthRateLimit(ctx.clientIp);
    const body = await ctx.readJson();
    return { status: 201, body: await authService.register(body) };
  });

  router.post('/api/auth/login', async (ctx) => {
    enforceAuthRateLimit(ctx.clientIp);
    const body = await ctx.readJson();
    return authService.login(body);
  });

  router.post('/api/auth/otp/request', async (ctx) => {
    enforceAuthRateLimit(ctx.clientIp);
    const body = await ctx.readJson();
    return authService.requestLoginOtp(body);
  });

  router.post('/api/auth/otp/verify', async (ctx) => {
    enforceAuthRateLimit(ctx.clientIp);
    const body = await ctx.readJson();
    return authService.verifyLoginOtp(body);
  });

  router.post('/api/auth/password/forgot', async (ctx) => {
    enforceAuthRateLimit(ctx.clientIp);
    const body = await ctx.readJson();
    return authService.forgotPassword(body);
  });

  router.post('/api/auth/password/reset', async (ctx) => {
    enforceAuthRateLimit(ctx.clientIp);
    const body = await ctx.readJson();
    return authService.resetPassword(body);
  });

  router.post('/api/auth/refresh', async (ctx) => {
    enforceAuthRateLimit(ctx.clientIp);
    const body = (await ctx.readJson()) as { refreshToken?: string };
    return authService.refresh(body?.refreshToken);
  });

  router.post('/api/auth/logout', async (ctx) => {
    const body = (await ctx.readJson()) as { refreshToken?: string };
    await authService.logout(body?.refreshToken);
    return { ok: true };
  });

  router.get('/api/auth/me', async (ctx) => {
    const auth = requireAuth(ctx);
    return authService.getMe(auth.userId);
  });

  router.patch('/api/seller/profile', async (ctx) => {
    const auth = requireAuth(ctx);
    const body = await ctx.readJson();
    return { sellerProfile: await authService.updateSellerProfile(auth, body) };
  });
}
