import crypto from 'node:crypto';
import {
  cleanString,
  normalizePhoneNumber,
  validateLoginInput,
  validateOtpRequestInput,
  validateOtpVerifyInput,
  validateRegisterInput,
  validateResetPasswordInput,
} from '@facmart/shared';
import type {
  AuthSession,
  FactoryProfile,
  SellerProfile,
  SellerType,
  UserPublic,
  UserRole,
} from '@facmart/shared';
import type { AppConfig } from '../../config/env.ts';
import type { FacMartDatabase } from '../../db/database.ts';
import { HttpError, type AuthUserContext, type RequestContext } from '../../http/router.ts';
import {
  hashPassword,
  sha256Hex,
  signToken,
  verifyPassword,
  verifyToken,
} from '../../security/crypto.ts';

interface UserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  password_hash: string;
  role: UserRole;
  is_active: number;
  created_at: string;
}

interface SellerRow {
  id: string;
  user_id: string;
  business_name: string;
  seller_type: SellerType;
  gst_number: string | null;
  address: string;
  city: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  verification_status: 'pending' | 'verified' | 'rejected' | 'suspended';
  rating: number;
  review_count: number;
  supports_emergency: number;
  created_at: string;
}

interface FactoryRow {
  id: string;
  user_id: string;
  company_name: string;
  industry_type: string;
  gst_number: string | null;
  address: string;
  city: string;
  lat: number;
  lng: number;
  verification_status: 'pending' | 'verified' | 'rejected' | 'suspended';
  created_at: string;
}

export function mapUser(row: UserRow): UserPublic {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

export function mapSellerProfile(row: SellerRow): SellerProfile {
  return {
    id: row.id,
    userId: row.user_id,
    businessName: row.business_name,
    sellerType: row.seller_type,
    gstNumber: row.gst_number,
    address: row.address,
    city: row.city,
    state: row.state,
    pincode: row.pincode,
    lat: row.lat,
    lng: row.lng,
    verificationStatus: row.verification_status,
    rating: row.rating,
    reviewCount: row.review_count,
    supportsEmergency: Boolean(row.supports_emergency),
    createdAt: row.created_at,
  };
}

export function mapFactoryProfile(row: FactoryRow): FactoryProfile {
  return {
    id: row.id,
    userId: row.user_id,
    companyName: row.company_name,
    industryType: row.industry_type,
    gstNumber: row.gst_number,
    address: row.address,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    verificationStatus: row.verification_status,
    createdAt: row.created_at,
  };
}

export function requireAuth(ctx: RequestContext): AuthUserContext {
  if (!ctx.auth) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Authentication is required');
  }
  return ctx.auth;
}

export function requireRole(ctx: RequestContext, roles: UserRole[]): AuthUserContext {
  const auth = requireAuth(ctx);
  if (!roles.includes(auth.role)) {
    throw new HttpError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  }
  return auth;
}

/** Shared guard ensuring seller operations require an admin-verified seller profile. */
export async function assertVerifiedSeller(
  database: FacMartDatabase,
  sellerId: string | null
): Promise<string> {
  if (!sellerId) {
    throw new HttpError(403, 'SELLER_PROFILE_MISSING', 'Seller profile not found');
  }
  const seller = await database.get<{ verification_status: string }>(
    `SELECT verification_status FROM seller_profiles WHERE id = ?`,
    [sellerId]
  );
  if (!seller) {
    throw new HttpError(403, 'SELLER_PROFILE_MISSING', 'Seller profile not found');
  }
  if (seller.verification_status !== 'verified') {
    throw new HttpError(
      403,
      'SELLER_NOT_VERIFIED',
      `Seller account status is '${seller.verification_status}'. Admin verification is required.`
    );
  }
  return sellerId;
}

export async function assertSellerCapability(
  database: FacMartDatabase,
  auth: AuthUserContext,
  capability: 'inventory' | 'emergency' | 'orders'
): Promise<string> {
  if (auth.role !== 'seller' || !auth.sellerId) {
    throw new HttpError(403, 'SELLER_PROFILE_MISSING', 'Seller workspace is required');
  }
  const owner = await database.get<{ user_id: string }>(
    `SELECT user_id FROM seller_profiles WHERE id = ?`, [auth.sellerId]
  );
  if (owner?.user_id === auth.userId) return auth.sellerId;
  const column = capability === 'inventory'
    ? 'can_manage_inventory'
    : capability === 'emergency'
      ? 'can_manage_emergency'
      : 'can_manage_orders';
  const member = await database.get<{ allowed: number }>(
    `SELECT ${column} AS allowed FROM seller_team_members
     WHERE seller_id = ? AND user_id = ? AND status = 'active'`,
    [auth.sellerId, auth.userId]
  );
  if (!member || !member.allowed) {
    throw new HttpError(403, 'SELLER_PERMISSION_REQUIRED', `Seller owner has not granted ${capability} access`);
  }
  return auth.sellerId;
}

export class AuthService {
  private database: FacMartDatabase;
  private config: AppConfig;

  constructor(database: FacMartDatabase, config: AppConfig) {
    this.database = database;
    this.config = config;
  }

  async resolveAuthContext(authorizationHeader: string | undefined): Promise<AuthUserContext | null> {
    if (!authorizationHeader) return null;
    const [scheme, token] = authorizationHeader.split(' ');
    if (scheme !== 'Bearer' || !token) return null;

    const payload = verifyToken(token, this.config.authTokenSecret, 'access');
    if (!payload) return null;

    const user = await this.database.get<{ id: string; role: UserRole; is_active: number }>(
      `SELECT id, role, is_active FROM users WHERE id = ?`,
      [payload.sub]
    );

    if (!user || !user.is_active) return null;

    let seller =
      user.role === 'seller'
        ? await this.database.get<{ id: string }>(`SELECT id FROM seller_profiles WHERE user_id = ?`, [
            user.id,
          ])
        : undefined;

    let sellerTeamRole: AuthUserContext['sellerTeamRole'] = seller ? 'owner' : null;
    if (user.role === 'seller' && !seller) {
      seller = await this.database.get<{ id: string }>(
        `SELECT sp.id FROM seller_team_members stm
         JOIN seller_profiles sp ON sp.id = stm.seller_id
         WHERE stm.user_id = ? AND stm.status = 'active'`,
        [user.id]
      );
      if (seller) sellerTeamRole = 'member';
    }

    const factory =
      user.role === 'factory'
        ? await this.database.get<{ id: string }>(
            `SELECT id FROM factory_profiles WHERE user_id = ?`,
            [user.id]
          )
        : undefined;

    return {
      userId: user.id,
      role: user.role,
      sellerId: seller?.id ?? null,
      factoryId: factory?.id ?? null,
      sellerTeamRole,
    };
  }

  private async issueSession(userRow: UserRow): Promise<AuthSession> {
    const accessToken = signToken(
      { sub: userRow.id, role: userRow.role, typ: 'access' },
      this.config.authTokenSecret,
      this.config.accessTokenTtlSeconds
    );
    const refreshToken = signToken(
      { sub: userRow.id, role: userRow.role, typ: 'refresh' },
      this.config.refreshTokenSecret,
      this.config.refreshTokenTtlSeconds
    );
    const expiresAt = Math.floor(Date.now() / 1000) + this.config.refreshTokenTtlSeconds;
    await this.database.run(
      `INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        userRow.id,
        sha256Hex(refreshToken),
        expiresAt,
        new Date().toISOString(),
      ]
    );

    const profiles = await this.getProfiles(userRow.id, userRow.role);
    return {
      accessToken,
      refreshToken,
      expiresInSeconds: this.config.accessTokenTtlSeconds,
      user: mapUser(userRow),
      ...profiles,
    };
  }

  private async getProfiles(
    userId: string,
    role: UserRole
  ): Promise<{ sellerProfile: SellerProfile | null; factoryProfile: FactoryProfile | null }> {
    let sellerProfile: SellerProfile | null = null;
    let factoryProfile: FactoryProfile | null = null;

    if (role === 'seller') {
      const row = await this.database.get<SellerRow>(
        `SELECT sp.* FROM seller_profiles sp
         LEFT JOIN seller_team_members stm ON stm.seller_id = sp.id AND stm.user_id = ? AND stm.status = 'active'
         WHERE sp.user_id = ? OR stm.user_id = ?
         ORDER BY CASE WHEN sp.user_id = ? THEN 0 ELSE 1 END
         LIMIT 1`,
        [userId, userId, userId, userId]
      );
      if (row) sellerProfile = mapSellerProfile(row);
    } else if (role === 'factory') {
      const row = await this.database.get<FactoryRow>(
        `SELECT * FROM factory_profiles WHERE user_id = ?`,
        [userId]
      );
      if (row) factoryProfile = mapFactoryProfile(row);
    }
    return { sellerProfile, factoryProfile };
  }

  async register(rawInput: unknown): Promise<AuthSession> {
    const validated = validateRegisterInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid registration details', validated.errors);
    }
    const data = validated.data;

    const existingEmail = await this.database.get<{ id: string }>(
      `SELECT id FROM users WHERE email = ?`,
      [data.email]
    );
    if (existingEmail) {
      throw new HttpError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }

    const existingPhone = await this.database.get<{ id: string }>(
      `SELECT id FROM users WHERE phone = ?`,
      [data.phone]
    );
    if (existingPhone) {
      throw new HttpError(409, 'PHONE_EXISTS', 'An account with this mobile number already exists');
    }

    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(data.password);

    const userRow = await this.database.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO users (id, name, email, phone, password_hash, role, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        [userId, data.name, data.email, data.phone, passwordHash, data.role, now]
      );

      if (data.role === 'seller') {
        await tx.run(
          `INSERT INTO seller_profiles (
            id, user_id, business_name, seller_type, gst_number, address, city, state, pincode,
            lat, lng, verification_status, supports_emergency, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
          [
            crypto.randomUUID(),
            userId,
            data.businessName!,
            data.sellerType!,
            data.gstNumber ?? null,
            data.address!,
            data.city!,
            data.state ?? 'Maharashtra',
            data.pincode ?? '440016',
            data.lat!,
            data.lng!,
            data.supportsEmergency ? 1 : 0,
            now,
          ]
        );
      } else if (data.role === 'factory') {
        await tx.run(
          `INSERT INTO factory_profiles (
            id, user_id, company_name, industry_type, gst_number, address, city, lat, lng,
            verification_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?)`,
          [
            crypto.randomUUID(),
            userId,
            data.businessName!,
            data.industryType!,
            data.gstNumber ?? null,
            data.address!,
            data.city!,
            data.lat!,
            data.lng!,
            now,
          ]
        );
      }

      return (await tx.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [userId]))!;
    });

    return this.issueSession(userRow);
  }

  async login(rawInput: unknown): Promise<AuthSession> {
    const validated = validateLoginInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid login credentials', validated.errors);
    }
    const { identifier, isEmail, password } = validated.data;

    const userRow = isEmail
      ? await this.database.get<UserRow>(`SELECT * FROM users WHERE email = ?`, [identifier])
      : await this.database.get<UserRow>(`SELECT * FROM users WHERE phone = ?`, [identifier]);

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid credentials or password');
    }
    if (!userRow.is_active) {
      throw new HttpError(403, 'ACCOUNT_DISABLED', 'Your account has been disabled');
    }

    return this.issueSession(userRow);
  }

  private hashOtpCode(challengeId: string, otp: string): string {
    return sha256Hex(`${challengeId}:${otp}:${this.config.authTokenSecret}`);
  }

  private async issueOtpChallenge(
    userId: string,
    identifier: string,
    purpose: 'login_otp' | 'reset_password',
    ttlSeconds: number
  ): Promise<{ otp: string; expiresInSeconds: number }> {
    const otp = String(crypto.randomInt(100_000, 1_000_000));
    const challengeId = crypto.randomUUID();
    const nowSec = Math.floor(Date.now() / 1000);
    const codeHash = this.hashOtpCode(challengeId, otp);

    await this.database.transaction(async (tx) => {
      await tx.run(
        `UPDATE otp_challenges
         SET consumed_at = ?
         WHERE identifier = ? AND purpose = ? AND consumed_at IS NULL`,
        [nowSec, identifier, purpose]
      );

      await tx.run(
        `INSERT INTO otp_challenges (
          id, user_id, identifier, purpose, code_hash, attempts, max_attempts, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, 5, ?, ?)`,
        [
          challengeId,
          userId,
          identifier,
          purpose,
          codeHash,
          nowSec + ttlSeconds,
          new Date().toISOString(),
        ]
      );
    });

    if (this.config.nodeEnv !== 'production') {
      console.log(`[auth:${purpose}] OTP for ${identifier}: ${otp}`);
    }
    return { otp, expiresInSeconds: ttlSeconds };
  }

  private async verifyAndConsumeOtp(
    identifier: string,
    purpose: 'login_otp' | 'reset_password',
    otp: string
  ): Promise<UserRow> {
    const nowSec = Math.floor(Date.now() / 1000);

    const outcome = await this.database.transaction(
      async (
        tx
      ): Promise<
        | { kind: 'ok'; user: UserRow }
        | { kind: 'missing' }
        | { kind: 'locked' }
        | { kind: 'bad_otp' }
      > => {
        const challenge = await tx.get<{
          id: string;
          user_id: string;
          code_hash: string;
          attempts: number;
          max_attempts: number;
          expires_at: number;
        }>(
          `SELECT id, user_id, code_hash, attempts, max_attempts, expires_at
           FROM otp_challenges
           WHERE identifier = ? AND purpose = ? AND consumed_at IS NULL
           ORDER BY created_at DESC
           LIMIT 1`,
          [identifier, purpose]
        );

        if (!challenge || Number(challenge.expires_at) <= nowSec) {
          return { kind: 'missing' };
        }
        if (Number(challenge.attempts) >= Number(challenge.max_attempts)) {
          return { kind: 'locked' };
        }

        const expectedBuf = Buffer.from(challenge.code_hash, 'utf8');
        const providedBuf = Buffer.from(this.hashOtpCode(challenge.id, otp), 'utf8');
        const matches =
          expectedBuf.length === providedBuf.length &&
          crypto.timingSafeEqual(expectedBuf, providedBuf);

        if (!matches) {
          const nextAttempts = Number(challenge.attempts) + 1;
          await tx.run(
            `UPDATE otp_challenges
             SET attempts = ?, consumed_at = CASE WHEN ? >= max_attempts THEN ? ELSE consumed_at END
             WHERE id = ?`,
            [nextAttempts, nextAttempts, nowSec, challenge.id]
          );
          return { kind: nextAttempts >= Number(challenge.max_attempts) ? 'locked' : 'bad_otp' };
        }

        const consumed = await tx.run(
          `UPDATE otp_challenges
           SET consumed_at = ?
           WHERE id = ? AND consumed_at IS NULL`,
          [nowSec, challenge.id]
        );
        if (Number(consumed.changes) !== 1) {
          return { kind: 'missing' };
        }

        const user = await tx.get<UserRow>(`SELECT * FROM users WHERE id = ? AND is_active = 1`, [
          challenge.user_id,
        ]);
        if (!user) return { kind: 'missing' };
        return { kind: 'ok', user };
      }
    );

    if (outcome.kind === 'locked') {
      throw new HttpError(429, 'OTP_MAX_ATTEMPTS', 'Too many invalid OTP attempts. Request a new OTP.');
    }
    if (outcome.kind === 'missing') {
      throw new HttpError(401, 'OTP_EXPIRED', 'OTP is invalid or has expired');
    }
    if (outcome.kind === 'bad_otp') {
      throw new HttpError(401, 'INVALID_OTP', 'Incorrect 6-digit OTP');
    }

    return outcome.user;
  }

  async requestLoginOtp(rawInput: unknown): Promise<{
    sent: boolean;
    phone: string;
    expiresInSeconds: number;
    devOtp?: string;
  }> {
    const validated = validateOtpRequestInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Valid mobile number is required', validated.errors);
    }
    const { phone } = validated.data;

    const userRow = await this.database.get<{ id: string; is_active: number }>(
      `SELECT id, is_active FROM users WHERE phone = ?`,
      [phone]
    );

    if (!userRow) {
      throw new HttpError(
        404,
        'ACCOUNT_NOT_REGISTERED',
        'Mobile number is not registered. Please create an account.'
      );
    }
    if (!userRow.is_active) {
      throw new HttpError(403, 'ACCOUNT_DISABLED', 'Your account has been disabled');
    }

    const issued = await this.issueOtpChallenge(userRow.id, phone, 'login_otp', 300);
    return {
      sent: true,
      phone,
      expiresInSeconds: issued.expiresInSeconds,
      ...(this.config.nodeEnv !== 'production' ? { devOtp: issued.otp } : {}),
    };
  }

  async verifyLoginOtp(rawInput: unknown): Promise<AuthSession> {
    const validated = validateOtpVerifyInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Valid phone and 6-digit OTP required', validated.errors);
    }
    const userRow = await this.verifyAndConsumeOtp(
      validated.data.phone,
      'login_otp',
      validated.data.otp
    );
    return this.issueSession(userRow);
  }

  async forgotPassword(rawInput: unknown): Promise<{
    sent: boolean;
    expiresInSeconds: number;
    devOtp?: string;
  }> {
    const rawObj = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Record<
      string,
      unknown
    >;
    const rawId = cleanString(rawObj.identifier ?? rawObj.email ?? rawObj.phone, 160);
    if (!rawId) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Email or mobile number is required');
    }

    const isEmail = rawId.includes('@');
    const identifier = isEmail ? rawId.toLowerCase() : normalizePhoneNumber(rawId);

    const userRow = isEmail
      ? await this.database.get<{ id: string; is_active: number }>(
          `SELECT id, is_active FROM users WHERE email = ?`,
          [identifier]
        )
      : await this.database.get<{ id: string; is_active: number }>(
          `SELECT id, is_active FROM users WHERE phone = ?`,
          [identifier]
        );

    if (!userRow || !userRow.is_active) {
      return { sent: true, expiresInSeconds: 600 };
    }

    const issued = await this.issueOtpChallenge(userRow.id, identifier, 'reset_password', 600);
    return {
      sent: true,
      expiresInSeconds: issued.expiresInSeconds,
      ...(this.config.nodeEnv !== 'production' ? { devOtp: issued.otp } : {}),
    };
  }

  async resetPassword(rawInput: unknown): Promise<{ ok: boolean }> {
    const validated = validateResetPasswordInput(rawInput);
    if (!validated.valid) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid reset password request', validated.errors);
    }
    const { identifier, otp, newPassword } = validated.data;
    const userRow = await this.verifyAndConsumeOtp(identifier, 'reset_password', otp);

    const newHash = hashPassword(newPassword);
    const nowSec = Math.floor(Date.now() / 1000);
    await this.database.transaction(async (tx) => {
      await tx.run(`UPDATE users SET password_hash = ? WHERE id = ?`, [newHash, userRow.id]);
      await tx.run(
        `UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
        [nowSec, userRow.id]
      );
    });

    return { ok: true };
  }

  async refresh(rawRefreshToken: unknown): Promise<AuthSession> {
    if (typeof rawRefreshToken !== 'string' || !rawRefreshToken) {
      throw new HttpError(400, 'INVALID_TOKEN', 'Refresh token is required');
    }
    const payload = verifyToken(rawRefreshToken, this.config.refreshTokenSecret, 'refresh');
    if (!payload) {
      throw new HttpError(401, 'INVALID_TOKEN', 'Invalid or expired refresh token');
    }

    const hash = sha256Hex(rawRefreshToken);
    const nowSec = Math.floor(Date.now() / 1000);

    const outcome = await this.database.transaction(
      async (tx): Promise<{ kind: 'ok'; user: UserRow } | { kind: 'reused' }> => {
        const stored = await tx.get<{
          id: string;
          user_id: string;
          revoked_at: number | null;
          expires_at: number;
        }>(`SELECT id, user_id, revoked_at, expires_at FROM refresh_tokens WHERE token_hash = ?`, [
          hash,
        ]);

        if (!stored) {
          throw new HttpError(401, 'INVALID_TOKEN', 'Refresh token not recognized');
        }

        if (stored.revoked_at !== null) {
          await tx.run(
            `UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
            [nowSec, stored.user_id]
          );
          return { kind: 'reused' };
        }

        if (Number(stored.expires_at) <= nowSec) {
          throw new HttpError(401, 'INVALID_TOKEN', 'Refresh token has expired');
        }

        const rotated = await tx.run(
          `UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`,
          [nowSec, stored.id]
        );
        if (Number(rotated.changes) !== 1) {
          throw new HttpError(401, 'INVALID_TOKEN', 'Refresh token already rotated');
        }

        const user = await tx.get<UserRow>(`SELECT * FROM users WHERE id = ? AND is_active = 1`, [
          stored.user_id,
        ]);

        if (!user) {
          throw new HttpError(401, 'UNAUTHORIZED', 'Account not found or inactive');
        }
        return { kind: 'ok', user };
      }
    );

    if (outcome.kind === 'reused') {
      throw new HttpError(401, 'TOKEN_REUSE_DETECTED', 'Refresh token reuse detected; sessions revoked');
    }

    return this.issueSession(outcome.user);
  }

  async logout(rawRefreshToken: unknown): Promise<void> {
    if (typeof rawRefreshToken !== 'string' || !rawRefreshToken) return;
    const hash = sha256Hex(rawRefreshToken);
    await this.database.run(`UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ?`, [
      Math.floor(Date.now() / 1000),
      hash,
    ]);
  }

  async getMe(userId: string): Promise<{
    user: UserPublic;
    sellerProfile: SellerProfile | null;
    factoryProfile: FactoryProfile | null;
  }> {
    const userRow = await this.database.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [userId]);
    if (!userRow) {
      throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
    }
    return {
      user: mapUser(userRow),
      ...(await this.getProfiles(userRow.id, userRow.role)),
    };
  }

  async updateSellerProfile(
    auth: AuthUserContext,
    rawInput: unknown
  ): Promise<SellerProfile> {
    if (auth.role !== 'seller' || !auth.sellerId) {
      throw new HttpError(403, 'FORBIDDEN', 'Seller account required');
    }
    const owner = await this.database.get<{ user_id: string }>(
      `SELECT user_id FROM seller_profiles WHERE id = ?`, [auth.sellerId]
    );
    if (!owner || owner.user_id !== auth.userId) {
      throw new HttpError(403, 'SELLER_OWNER_REQUIRED', 'Only the seller owner can edit store settings');
    }
    if (!rawInput || typeof rawInput !== 'object') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid seller profile payload');
    }
    const input = rawInput as Record<string, unknown>;
    const current = await this.database.get<SellerRow>(
      `SELECT * FROM seller_profiles WHERE id = ?`,
      [auth.sellerId]
    );
    if (!current) {
      throw new HttpError(404, 'SELLER_PROFILE_MISSING', 'Seller profile not found');
    }

    const businessName =
      input.businessName !== undefined ? cleanString(input.businessName, 140) : current.business_name;
    const address = input.address !== undefined ? cleanString(input.address, 250) : current.address;
    const city = input.city !== undefined ? cleanString(input.city, 80) : current.city;
    const pincode = input.pincode !== undefined ? cleanString(input.pincode, 12) : current.pincode;
    const gstNumber =
      input.gstNumber !== undefined
        ? cleanString(input.gstNumber, 20).toUpperCase() || null
        : current.gst_number;
    const supportsEmergency =
      input.supportsEmergency !== undefined
        ? Boolean(input.supportsEmergency)
        : Boolean(current.supports_emergency);

    const sellerType =
      input.sellerType === 'local_shop' ||
      input.sellerType === 'industrial_supplier' ||
      input.sellerType === 'repair_shop' ||
      input.sellerType === 'factory_store'
        ? input.sellerType
        : current.seller_type;

    if (businessName.length < 2 || address.length < 5 || city.length < 2 || pincode.length < 4) {
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        'Business name, address, city, and valid pincode are required'
      );
    }

    await this.database.run(
      `UPDATE seller_profiles
       SET business_name = ?, seller_type = ?, gst_number = ?, address = ?, city = ?, pincode = ?, supports_emergency = ?
       WHERE id = ?`,
      [
        businessName,
        sellerType,
        gstNumber,
        address,
        city,
        pincode,
        supportsEmergency ? 1 : 0,
        auth.sellerId,
      ]
    );

    const updated = await this.database.get<SellerRow>(
      `SELECT * FROM seller_profiles WHERE id = ?`,
      [auth.sellerId]
    );
    return mapSellerProfile(updated!);
  }
}
