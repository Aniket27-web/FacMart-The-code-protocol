import crypto from 'node:crypto';
import {
  cleanString,
  normalizePhoneNumber,
  validateRegisterInput,
  type AuthSession,
} from '@facmart/shared';
import type { FacMartDatabase } from '../../db/database.ts';
import { HttpError, type AuthUserContext } from '../../http/router.ts';
import { hashPassword, sha256Hex } from '../../security/crypto.ts';
import type { AuthService } from '../auth/authService.ts';

interface TeamMemberRow {
  id: string;
  user_id: string;
  name: string;
  email: string;
  phone: string;
  can_manage_inventory: number;
  can_manage_emergency: number;
  can_manage_orders: number;
  status: 'active' | 'disabled';
  created_at: string;
}

function mapMember(row: TeamMemberRow) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    canManageInventory: Boolean(row.can_manage_inventory),
    canManageEmergency: Boolean(row.can_manage_emergency),
    canManageOrders: Boolean(row.can_manage_orders),
    status: row.status,
    createdAt: row.created_at,
  };
}

export class SellerTeamService {
  constructor(
    private readonly database: FacMartDatabase,
    private readonly auth: AuthService
  ) {}

  private requireSeller(auth: AuthUserContext): string {
    if (auth.role !== 'seller' || !auth.sellerId) {
      throw new HttpError(403, 'SELLER_PROFILE_MISSING', 'Seller workspace is required');
    }
    return auth.sellerId;
  }

  private async requireOwner(auth: AuthUserContext): Promise<string> {
    const sellerId = this.requireSeller(auth);
    const owner = await this.database.get<{ user_id: string }>(
      `SELECT user_id FROM seller_profiles WHERE id = ?`,
      [sellerId]
    );
    if (!owner || owner.user_id !== auth.userId) {
      throw new HttpError(403, 'SELLER_OWNER_REQUIRED', 'Only the seller account owner can manage team access');
    }
    return sellerId;
  }

  async list(auth: AuthUserContext) {
    const sellerId = this.requireSeller(auth);
    const members = await this.database.all<TeamMemberRow>(
      `SELECT stm.*, u.name, u.email, u.phone
       FROM seller_team_members stm JOIN users u ON u.id = stm.user_id
       WHERE stm.seller_id = ? ORDER BY stm.created_at ASC`,
      [sellerId]
    );
    const invitations = await this.database.all<{
      id: string;
      name: string;
      email: string;
      expires_at: number;
      consumed_at: number | null;
      created_at: string;
    }>(
      `SELECT id, name, email, expires_at, consumed_at, created_at
       FROM seller_team_invites WHERE seller_id = ? ORDER BY created_at DESC LIMIT 50`,
      [sellerId]
    );
    const incentive = await this.database.get<{ total_paise: number | string; count: number | string }>(
      `SELECT COALESCE(SUM(bonus_amount_paise), 0) AS total_paise, COUNT(*) AS count
       FROM emergency_night_incentives WHERE seller_id = ? AND status = 'accrued'`,
      [sellerId]
    );
    return {
      members: members.map(mapMember),
      invitations: invitations.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        expiresAt: Number(row.expires_at),
        accepted: row.consumed_at !== null,
        createdAt: row.created_at,
      })),
      accruedNightBonusPaise: Number(incentive?.total_paise ?? 0),
      accruedNightBonusCount: Number(incentive?.count ?? 0),
    };
  }

  async getEmergencySettings(auth: AuthUserContext) {
    const sellerId = this.requireSeller(auth);
    await this.database.run(
      `INSERT INTO seller_emergency_settings (seller_id, updated_at) VALUES (?, ?)
       ON CONFLICT(seller_id) DO NOTHING`,
      [sellerId, new Date().toISOString()]
    );
    const settings = await this.database.get<{
      backup_delay_seconds: number;
      night_start_hour_ist: number;
      night_end_hour_ist: number;
      night_bonus_percent_basis_points: number;
    }>(`SELECT * FROM seller_emergency_settings WHERE seller_id = ?`, [sellerId]);
    return {
      backupDelaySeconds: Number(settings!.backup_delay_seconds),
      nightStartHourIst: Number(settings!.night_start_hour_ist),
      nightEndHourIst: Number(settings!.night_end_hour_ist),
      nightBonusPercent: Number(settings!.night_bonus_percent_basis_points) / 100,
    };
  }

  async updateEmergencySettings(auth: AuthUserContext, raw: unknown) {
    const sellerId = await this.requireOwner(auth);
    if (!raw || typeof raw !== 'object') throw new HttpError(400, 'VALIDATION_ERROR', 'Emergency settings are required');
    const input = raw as Record<string, unknown>;
    const delay = Number(input.backupDelaySeconds);
    if (!Number.isInteger(delay) || delay < 0 || delay > 3600) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Backup delay must be between 0 and 3600 seconds');
    }
    await this.database.run(
      `INSERT INTO seller_emergency_settings (seller_id, backup_delay_seconds, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(seller_id) DO UPDATE SET backup_delay_seconds = excluded.backup_delay_seconds, updated_at = excluded.updated_at`,
      [sellerId, delay, new Date().toISOString()]
    );
    return this.getEmergencySettings(auth);
  }

  async invite(auth: AuthUserContext, raw: unknown) {
    const sellerId = await this.requireOwner(auth);
    if (!raw || typeof raw !== 'object') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invitation details are required');
    }
    const input = raw as Record<string, unknown>;
    const name = cleanString(input.name, 100);
    const email = cleanString(input.email, 254).toLowerCase();
    const phone = normalizePhoneNumber(input.phone);
    const passwordCheck = validateRegisterInput({
      name,
      email,
      phone,
      password: 'InviteOnly1',
      role: 'customer',
    });
    if (!passwordCheck.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid team member details', passwordCheck.errors);
    }

    const existingUser = await this.database.get<{ id: string }>(
      `SELECT id FROM users WHERE email = ? OR phone = ?`,
      [email, phone]
    );
    if (existingUser) throw new HttpError(409, 'TEAM_USER_EXISTS', 'This email or phone already belongs to an account');

    const pending = await this.database.get<{ id: string }>(
      `SELECT id FROM seller_team_invites WHERE seller_id = ? AND email = ? AND consumed_at IS NULL AND expires_at > ?`,
      [sellerId, email, Math.floor(Date.now() / 1000)]
    );
    if (pending) throw new HttpError(409, 'INVITE_ALREADY_EXISTS', 'An active invitation already exists for this email');

    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();
    const expiresAt = Math.floor(Date.now() / 1000) + 24 * 60 * 60;
    await this.database.run(
      `INSERT INTO seller_team_invites (
        id, seller_id, invited_by, name, email, phone, token_hash,
        can_manage_inventory, can_manage_emergency, can_manage_orders, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(), sellerId, auth.userId, name, email, phone, sha256Hex(token),
        input.canManageInventory === false ? 0 : 1,
        input.canManageEmergency === false ? 0 : 1,
        input.canManageOrders === true ? 1 : 0,
        expiresAt, now,
      ]
    );
    return { inviteToken: token, expiresAt };
  }

  async accept(raw: unknown): Promise<AuthSession> {
    if (!raw || typeof raw !== 'object') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invitation token and password are required');
    }
    const input = raw as Record<string, unknown>;
    const token = typeof input.inviteToken === 'string' ? input.inviteToken.trim() : '';
    const password = typeof input.password === 'string' ? input.password : '';
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      throw new HttpError(400, 'INVALID_INVITATION', 'Invitation token is invalid');
    }
    const valid = validateRegisterInput({
      name: 'Invited Member',
      email: 'member@placeholder.invalid',
      phone: '+919999999999',
      password,
      role: 'customer',
    });
    if (!valid.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Choose a valid password', valid.errors);
    }

    const row = await this.database.transaction(async (tx) => {
      const invite = await tx.get<{
        id: string; seller_id: string; name: string; email: string; phone: string;
        can_manage_inventory: number; can_manage_emergency: number; can_manage_orders: number;
        expires_at: number; consumed_at: number | null;
      }>(`SELECT * FROM seller_team_invites WHERE token_hash = ?`, [sha256Hex(token)]);
      if (!invite || invite.consumed_at !== null || Number(invite.expires_at) <= Math.floor(Date.now() / 1000)) {
        throw new HttpError(410, 'INVITATION_EXPIRED', 'Invitation is invalid, expired, or already used');
      }
      const duplicate = await tx.get<{ id: string }>(
        `SELECT id FROM users WHERE email = ? OR phone = ?`,
        [invite.email, invite.phone]
      );
      if (duplicate) throw new HttpError(409, 'TEAM_USER_EXISTS', 'This email or phone already belongs to an account');
      const consumed = await tx.run(
        `UPDATE seller_team_invites SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND expires_at > ?`,
        [Math.floor(Date.now() / 1000), invite.id, Math.floor(Date.now() / 1000)]
      );
      if (!consumed.changes) throw new HttpError(409, 'INVITATION_ALREADY_USED', 'Invitation was already accepted');

      const userId = crypto.randomUUID();
      const now = new Date().toISOString();
      await tx.run(
        `INSERT INTO users (id, name, email, phone, password_hash, role, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 'seller', 1, ?)`,
        [userId, invite.name, invite.email, invite.phone, hashPassword(password), now]
      );
      await tx.run(
        `INSERT INTO seller_team_members (
          id, seller_id, user_id, can_manage_inventory, can_manage_emergency,
          can_manage_orders, status, added_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'active', (SELECT invited_by FROM seller_team_invites WHERE id = ?), ?)`,
        [crypto.randomUUID(), invite.seller_id, userId, invite.can_manage_inventory,
          invite.can_manage_emergency, invite.can_manage_orders, invite.id, now]
      );
      return { email: invite.email, password };
    });

    return this.auth.login({ identifier: row.email, password: row.password });
  }

  async setMemberStatus(auth: AuthUserContext, memberId: string, enabled: boolean) {
    const sellerId = await this.requireOwner(auth);
    const result = await this.database.run(
      `UPDATE seller_team_members SET status = ? WHERE id = ? AND seller_id = ?`,
      [enabled ? 'active' : 'disabled', memberId, sellerId]
    );
    if (!result.changes) throw new HttpError(404, 'TEAM_MEMBER_NOT_FOUND', 'Team member not found');
    return { ok: true, status: enabled ? 'active' : 'disabled' };
  }
}
