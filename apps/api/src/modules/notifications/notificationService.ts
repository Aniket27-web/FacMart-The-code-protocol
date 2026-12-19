import crypto from 'node:crypto';
import type { NotificationItem } from '@facmart/shared';
import type { FacMartDatabase } from '../../db/database.ts';
import type { BackgroundJobQueue } from '../../jobs/queue.ts';

interface NotificationRow {
  id: string;
  user_id: string;
  type: NotificationItem['type'];
  title: string;
  body: string;
  reference_id: string | null;
  is_read: number;
  created_at: string;
}

function mapNotification(row: NotificationRow): NotificationItem {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    body: row.body,
    referenceId: row.reference_id,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
  };
}

export class NotificationService {
  private database: FacMartDatabase;
  private queue: BackgroundJobQueue;

  constructor(database: FacMartDatabase, queue: BackgroundJobQueue) {
    this.database = database;
    this.queue = queue;
  }

  async createSync(input: {
    userId: string;
    type: NotificationItem['type'];
    title: string;
    body: string;
    referenceId?: string | null;
  }): Promise<NotificationItem> {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    await this.database.run(
      `INSERT INTO notifications (id, user_id, type, title, body, reference_id, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [id, input.userId, input.type, input.title, input.body, input.referenceId ?? null, createdAt]
    );

    return {
      id,
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      referenceId: input.referenceId ?? null,
      isRead: false,
      createdAt,
    };
  }

  enqueueMany(
    items: Array<{
      userId: string;
      type: NotificationItem['type'];
      title: string;
      body: string;
      referenceId?: string | null;
    }>
  ): void {
    if (items.length === 0) return;
    this.queue.enqueue('notifications-batch', async () => {
      const sql = `INSERT INTO notifications (id, user_id, type, title, body, reference_id, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`;
      const now = new Date().toISOString();
      await this.database.transaction(async (tx) => {
        for (const item of items) {
          await tx.run(sql, [
            crypto.randomUUID(),
            item.userId,
            item.type,
            item.title,
            item.body,
            item.referenceId ?? null,
            now,
          ]);
        }
      });
    });
  }

  async listForUser(userId: string): Promise<{ items: NotificationItem[]; unreadCount: number }> {
    const rows = await this.database.all<NotificationRow>(
      `SELECT id, user_id, type, title, body, reference_id, is_read, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId]
    );

    const unreadRow = await this.database.get<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0`,
      [userId]
    );

    return {
      items: rows.map(mapNotification),
      unreadCount: Number(unreadRow?.cnt ?? 0),
    };
  }

  async markRead(userId: string, notificationId: string): Promise<boolean> {
    const result = await this.database.run(
      `UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`,
      [notificationId, userId]
    );
    return Number(result.changes) > 0;
  }
}
