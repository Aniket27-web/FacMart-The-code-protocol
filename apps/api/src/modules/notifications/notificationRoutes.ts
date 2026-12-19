import { HttpError, type HttpRouter } from '../../http/router.ts';
import { requireAuth } from '../auth/authService.ts';
import type { NotificationService } from './notificationService.ts';

export function registerNotificationRoutes(
  router: HttpRouter,
  notifications: NotificationService
): void {
  router.get('/api/notifications', async (ctx) => {
    const auth = requireAuth(ctx);
    return notifications.listForUser(auth.userId);
  });

  router.patch('/api/notifications/:id/read', async (ctx) => {
    const auth = requireAuth(ctx);
    const ok = await notifications.markRead(auth.userId, ctx.params.id!);
    if (!ok) {
      throw new HttpError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
    }
    return { ok: true };
  });
}
